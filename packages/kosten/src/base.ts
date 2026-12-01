import { eur, fmt, provenanceLabel, parseDe, round2 } from '@lv-studio/lv-model';
import {
  unitFromHeading,
  columnKey,
  type ConvertedTable,
  type CellValue,
} from '@lv-studio/wandler';

/**
 * Shared pieces of the cost package: findings, rule values, column lookup.
 *
 * A finding here is a statement about numbers, never a change to them — the
 * same contract as `packages/check` (mirrored, not imported: this package must
 * not depend on the check block).
 */

export const severities = ['hinweis', 'auffaellig', 'fehler'] as const;
/**
 * `fehler` is reserved for a file that contradicts itself (a stated sum that
 * is not the sum of its rows) — a fact, not a judgement. A budget overrun is
 * `auffaellig`, never „falsch".
 */
export type CostSeverity = (typeof severities)[number];

export interface CostEvidence {
  label: string;
  value: string;
}

export interface CostFinding {
  id: string;
  schwere: CostSeverity;
  /** One sentence. */
  text: string;
  /** Where it is about: `kg:352`, `gewerk:Trockenbau`, `zeile:12`, `position:<key>`. */
  ort: string;
  /** The numbers behind the verdict. Never empty. */
  belege: CostEvidence[];
}

/** „Nicht geprüft" is a different answer from „nichts gefunden". */
export interface NotChecked {
  was: string;
  grund: string;
}

export function finding(
  severity: CostSeverity,
  place: string,
  text: string,
  evidenceList: CostEvidence[],
  serialNumber: number,
): CostFinding {
  if (evidenceList.length === 0) throw new Error(`Befund ohne Belege: ${text}`);
  return { id: `${place}#${serialNumber}`, schwere: severity, text, ort: place, belege: evidenceList };
}

/* ------------------------------------------------------------------ *
 * Rule values (the termine/check pattern: number + source, never wording)
 * ------------------------------------------------------------------ */

export type CostSource = 'vorbelegt' | 'eigene' | 'planer';

export interface RuleValue {
  label: string;
  /** `null` = nobody has said anything; the rule is not applied. */
  value: number | null;
  unit: string;
  source: CostSource;
  confirmed: boolean;
}

export interface CostRules {
  /** Plausibility band KB ↔ LV, ± percent. */
  toleranzProzent: RuleValue;
  /** Minimum short-text similarity (0…1) for a price candidate without OZ match. */
  mindestAehnlichkeit: RuleValue;
}

/**
 * Shipped values: placeholders, `vorbelegt` and unconfirmed. ±10 % is no norm
 * — it is a band someone has to stand behind for their project.
 */
export function defaultRules(): CostRules {
  return {
    toleranzProzent: {
      label: 'Toleranz Kostenberechnung ↔ LV',
      value: 10,
      unit: '%',
      source: 'vorbelegt',
      confirmed: false,
    },
    mindestAehnlichkeit: {
      label: 'Mindestähnlichkeit Kurztext für Schätzpreise',
      value: 0.5,
      unit: '',
      source: 'vorbelegt',
      confirmed: false,
    },
  };
}

/** „10 % (default)" */
export function ruleText(rule: RuleValue): string {
  if (rule.value === null) return `${rule.label}: nicht gesetzt — nicht angewendet`;
  // A shipped default is plainly „default“, not an open point; own and project values stay marked until confirmed.
  const state = rule.confirmed ? 'bestätigt' : rule.source === 'vorbelegt' ? null : 'vom Planer zu bestätigen';
  const source = provenanceLabel(rule.source);
  return `${fmtNumber(rule.value)}${rule.unit ? ` ${rule.unit}` : ''} (${state ? `${source}, ${state}` : source})`;
}

/* ------------------------------------------------------------------ *
 * Numbers
 * ------------------------------------------------------------------ */

export { eur, round2 };

const NUMBER = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 4 });

export function fmtNumber(n: number | null): string {
  return n === null ? '—' : NUMBER.format(n);
}

export function fmtPercent(n: number | null): string {
  if (n === null) return '—';
  const s = fmt(n);
  return `${n > 0 ? '+' : ''}${s} %`;
}

/** A cell → number, or `null` when it is not one. Text like „Preis fehlt" is `null`, not 0. */
export function numberFrom(value: CellValue | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  return parseDe(value);
}

export function textFrom(value: CellValue | undefined): string | null {
  if (value === null || value === undefined) return null;
  const t = String(value).trim();
  return t === '' ? null : t;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const middle = Math.floor(s.length / 2);
  return s.length % 2 === 1
    ? (s[middle] as number)
    : ((s[middle - 1] as number) + (s[middle] as number)) / 2;
}

/* ------------------------------------------------------------------ *
 * Columns by synonym
 * ------------------------------------------------------------------ */

export interface ColumnHit<F extends string> {
  /** Field → column key in the table. */
  zuordnung: Partial<Record<F, string>>;
  /** Columns no field took (reported, never silently dropped). */
  ungenutzt: string[];
  /** Fields found only by prefix („Betrag netto EUR" → betrag). */
  praefix: string[];
}

/**
 * Headings → fields, compared after `spaltenKey()` normalisation. Exact
 * synonyms first (in field order), then a synonym followed by `_…` as prefix.
 * A column is used by one field only.
 */
export function findColumns<F extends string>(
  table: ConvertedTable,
  synonyms: Record<F, readonly string[]>,
): ColumnHit<F> {
  const assignment: Partial<Record<F, string>> = {};
  const assigned = new Set<string>();
  const prefix: string[] = [];
  const fields = Object.keys(synonyms) as F[];
  const keyOf = new Map(table.spalten.map((s) => [s.key, columnKey(s.label)]));
  for (const pass of ['exakt', 'praefix'] as const) {
    for (const field of fields) {
      if (assignment[field]) continue;
      for (const syn of synonyms[field]) {
        const column = table.spalten.find((s) => {
          if (assigned.has(s.key)) return false;
          const k = keyOf.get(s.key) ?? s.key;
          return pass === 'exakt' ? k === syn : k.startsWith(`${syn}_`);
        });
        if (column) {
          assignment[field] = column.key;
          assigned.add(column.key);
          if (pass === 'praefix') prefix.push(`${column.label} → ${field}`);
          break;
        }
      }
    }
  }
  const unused = table.spalten.filter((s) => !assigned.has(s.key)).map((s) => s.label);
  return { zuordnung: assignment, ungenutzt: unused, praefix: prefix };
}

/** Normalised words for comparing names: lower case, umlauts folded, no punctuation. */
export function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 0);
}

/** „Stand 12.10.2026" in a header line → `12.10.2026`. */
export function stateFrom(texts: readonly string[]): string | null {
  for (const t of texts) {
    const m = /Stand\s*:?\s*(\d{1,2}\.\d{1,2}\.\d{4}|\d{4}-\d{2}-\d{2})/i.exec(t);
    if (m) return m[1] as string;
  }
  return null;
}

/**
 * The first of the top rows whose headings name every required field (after
 * `spaltenKey()`, exact or as prefix). The general header detection counts
 * text cells and can pick a data row in a sheet whose first rows are text
 * only; the field names are the stronger signal. `null` = none found.
 */
export function headerRowBySynonyms<F extends string>(
  lines: readonly (readonly string[])[],
  synonyms: Record<F, readonly string[]>,
  required: readonly F[],
  until = 30,
): number | null {
  for (let i = 0; i < Math.min(lines.length, until); i += 1) {
    const keys = (lines[i] ?? []).map((c) =>
      columnKey(unitFromHeading(c ?? '').label, ''),
    );
    const ok = required.every((field) =>
      synonyms[field].some((syn) => keys.some((k) => k === syn || k.startsWith(`${syn}_`))),
    );
    if (ok) return i;
  }
  return null;
}
