/**
 * The interpreter: runs a definition over its input tables. Pure and
 * deterministic — no clock, no randomness, no I/O, no evaluation of anything
 * the file says. The same definition over the same tables gives the same
 * proposals and the same report, byte for byte.
 *
 * Guarantees (decision 0043):
 * - **It never writes the LV.** It returns `PositionProposal[]` (in a
 *   `ProposalResult`), a table or findings. Core's merge in the `lv` block
 *   does the rest, with locking, manual values and the log.
 * - **Every row that goes in is accounted for.** It ends in a position, in the
 *   list, or in `verworfen` with the part and the reason. Nothing disappears.
 * - **Missing is never zero.** A row without its quantity value is left out
 *   and named; a block without a quantity rule gives `mengeFehlt`; a factor
 *   left empty gives no quantity, never a plausible one.
 * - **A missing value is not a „no".** Filters and rules judge in three
 *   verdicts; an `unklar` row is counted and named by the silent column.
 * - **Half a sentence is worse than none.** A template line whose placeholder
 *   has no value is dropped whole, and reported.
 * - **Nothing is merged that nobody decided to merge.** Without „Zusammen-
 *   fassen" every row is its own position; a value that differs inside a
 *   group is not written into its text and is reported.
 * - **A product name reaches a text only when its column is ticked.**
 * - **A check reports, it never changes.** A block with „Prüfen" yields
 *   findings only, and every finding carries the values it rests on.
 */

import { normaliseHeader } from '@lv-studio/import';
import type { Contribution, PositionKind, AlternativeRole } from '@lv-studio/lv-model';
import { looksLikeProduct } from '@lv-studio/lv-model';
import type { PositionProposal, ProposalResult, Warning } from '@lv-studio/module-api';
import { conditionsSentence, conditionSentence, assessAll } from './condition.js';
import {
  type BlockPart,
  type OwnBlock,
  type QuantityDetail,
  type RuleThen,
  PART_LABEL,
  type PartKind,
  type PartFaktor,
  type PartFilter,
  type PartGroup,
  type PartCheck,
  type PartRules,
  type PartColumns,
  type PartTemplate,
  type TitleDetail,
} from './format.js';
import {
  round,
  type Spalte,
  findColumn,
  type Tabelle,
  type Zellwert,
  numericText,
  cellText,
} from './table.js';

/* ---------------- result types ---------------- */

export interface RunMessage {
  /** `verworfen`: something is not in the result. `unklar`: look at it. `info`: how it was read. */
  kind: 'verworfen' | 'unklar' | 'info';
  text: string;
  /** „Tuerliste.csv, Zeile 5", where the message is about one row. */
  row?: string;
}

export interface PartReport {
  /** 1-based, in definition order. */
  number: number;
  kind: PartKind;
  title: string;
  /** What the part does, in one sentence. */
  description: string;
  rowsBefore: number;
  rowsAfter: number;
  messages: RunMessage[];
}

export interface DiscardedRow {
  row: string;
  /** The part that left it out (1-based); null for the output stage. */
  part: number | null;
  reason: string;
}

export interface Evidence {
  label: string;
  value: string;
}

/** A finding of an own check block. `belege` is never empty. */
export interface OwnFinding {
  id: string;
  check: string;
  severity: 'auffaellig' | 'hinweis';
  text: string;
  hint: string;
  row: string;
  evidence: Evidence[];
}

export interface NotChecked {
  check: string;
  row: string;
  /** The column that was silent. */
  silent: string;
}

export interface Run {
  block: { id: string; name: string; version: string };
  rowsIn: number;
  /** Rows that reached the output (positions or list); for a check: rows checked. */
  rowsOut: number;
  parts: PartReport[];
  discarded: DiscardedRow[];
  messages: RunMessage[];
  /** Present when the block declares `positions`. */
  positions: ProposalResult | null;
  /** The Positionsart a rule set per position key (also on the proposal as `positionsart`, gbn/10). */
  positionKinds: Record<string, PositionKind>;
  /** Present when the block declares `list`. */
  list: Tabelle | null;
  /** Present when the block checks (`pruefen`). */
  findings: OwnFinding[] | null;
  notChecked: NotChecked[];
  /** True when only the first rows ran (preview). */
  preview: boolean;
  summary: string;
}

export interface RunOptions {
  /** The office's equivalence phrase, appended where a ticked product name is written. */
  equivalent?: string;
  /** Preview: only the first n rows over all tables. */
  onlyFirstRows?: number;
}

/* ---------------- internals ---------------- */

interface Row {
  ref: string;
  source: string;
  num: number;
  table: number;
  values: Record<string, Zellwert>;
  /** How a derived value came about, per column key. */
  derivation: Record<string, string>;
  rule?: { number: number; name: string; outcome: RuleThen };
}

const INCONSISTENT = Symbol('uneinheitlich');
type GroupValue = Zellwert | typeof INCONSISTENT;

function normalisedUnit(e: string): string {
  return e
    .trim()
    .toLowerCase()
    .replace(/2$/, '²')
    .replace(/3$/, '³')
    .replace(/^stk\.?$/, 'stk');
}

function mergeColumns(target: Spalte[], fresh: readonly Spalte[]): void {
  for (const s of fresh) if (!target.some((z) => z.key === s.key)) target.push(s);
}

const pad = (n: number, w: number) => String(n).padStart(w, '0');

/* ---------------- the run ---------------- */

/**
 * Run a definition over its input tables.
 *
 * The definition is assumed valid (`bausteinLesen` / `pruefeDefinition`); a
 * part that cannot work on these tables (a column it names is not there)
 * reports that and leaves the affected rows out — it never throws.
 */
export function execute(
  block: OwnBlock,
  tables: readonly Tabelle[],
  options: RunOptions = {},
): Run {
  const messages: RunMessage[] = [];
  const discarded: DiscardedRow[] = [];
  const parts: PartReport[] = [];
  const name = `${block.name} v${block.version}`;

  // Per-table columns until „Spalten zuordnen" gives them one shape.
  const tabColumns: Spalte[][] = tables.map((t) => [...t.spalten]);
  let columns: Spalte[] = [];
  for (const s of tabColumns) mergeColumns(columns, s);
  const productColumns = new Set<string>(
    columns.filter((s) => looksLikeProduct(s.label)).map((s) => s.key),
  );

  let rows: Row[] = [];
  tables.forEach((t, ti) => {
    t.zeilen.forEach((w, i) => {
      const num = t.zeilennummern?.[i] ?? i + 1;
      rows.push({
        ref: `${t.name}, Zeile ${num}`,
        source: t.name,
        num,
        table: ti,
        values: { ...w },
        derivation: {},
      });
    });
  });
  const preview = options.onlyFirstRows !== undefined && rows.length > options.onlyFirstRows;
  if (preview) rows = rows.slice(0, options.onlyFirstRows);
  const rowsIn = rows.length;
  messages.push({
    kind: 'info',
    text: `${rowsIn} Zeile(n) aus ${tables.length} Tabelle(n) gelesen${preview ? ` (Vorschau: nur die ersten ${options.onlyFirstRows})` : ''}.`,
  });

  let template: PartTemplate | undefined;
  let group: PartGroup | undefined;
  let groupNumber = 0;
  let templateNumber = 0;
  let findings: OwnFinding[] | null = null;
  const notChecked: NotChecked[] = [];

  const discard = (z: Row, part: number | null, reason: string) =>
    discarded.push({ row: z.ref, part, reason });

  for (const [i, part] of block.teile.entries() as IterableIterator<[number, BlockPart]>) {
    const number = i + 1;
    const before = rows.length;
    const tm: RunMessage[] = [];
    let description = '';
    switch (part.art) {
      case 'spalten': {
        const r = assignColumns(part, tables, tabColumns, rows, number, tm, discard);
        rows = r.rows;
        columns = r.columns;
        productColumns.clear();
        for (const k of r.product) productColumns.add(k);
        description = `${part.felder.length} Feld(er) aus den Überschriften${part.andereBehalten ? ', übrige Spalten behalten' : ''}`;
        break;
      }
      case 'filter':
        rows = filter(part, rows, columns, number, tm, discard);
        description = `Behalten, wo ${conditionsSentence(part.bedingungen, part.verknuepfung)}${part.unklarMitnehmen ? ' (unklare mitnehmen)' : ''}`;
        break;
      case 'faktor':
        columns = applyFaktor(part, rows, columns, tm);
        description = `${part.ziel} = ${part.spalte} × ${part.faktor.label}`;
        break;
      case 'regeln':
        rows = applyRules(part, rows, columns, number, tm, discard);
        description = `${part.regeln.length} Regel(n), die erste zutreffende gilt`;
        break;
      case 'vorlage':
        template = part;
        templateNumber = number;
        description = 'Kurz- und Langtext aus der Vorlage (wirkt beim Erzeugen der Positionen)';
        break;
      case 'gruppieren':
        group = part;
        groupNumber = number;
        description =
          part.spalten.length === 0
            ? 'Nichts zusammenfassen: jede Zeile wird eine Position'
            : `Zeilen mit gleichem ${part.spalten.join(', ')} werden eine Position (${part.menge === 'anzahl' ? 'Anzahl Zeilen' : 'Summe'})`;
        break;
      case 'pruefen': {
        const r = check(block, part, rows, columns, tm);
        findings = r.findings;
        notChecked.push(...r.notChecked);
        description = `${part.pruefungen.length} Prüfung(en): ${part.pruefungen.map((p) => p.name).join(', ')}`;
        break;
      }
    }
    parts.push({
      number,
      kind: part.art,
      title: PART_LABEL[part.art],
      description,
      rowsBefore: before,
      rowsAfter: rows.length,
      messages: tm,
    });
  }

  let positions: ProposalResult | null = null;
  const positionKinds: Record<string, PositionKind> = {};
  let rowsOut = rows.length;
  if (block.ausgaenge.includes('positions')) {
    const r = buildPositions(block, rows, columns, productColumns, template, group, {
      equivalent: options.equivalent ?? '',
      discard,
    });
    positions = r.result;
    Object.assign(positionKinds, r.arten);
    rowsOut = r.rowsInPositions;
    const vb = parts.find((t) => t.number === templateNumber);
    if (vb) vb.messages.push(...r.textMessages);
    else messages.push(...r.textMessages);
    const gb = parts.find((t) => t.number === groupNumber);
    if (gb) gb.messages.push(...r.groupMessages);
    else messages.push(...r.groupMessages);
    messages.push(...r.messages);
  }

  const list: Tabelle | null = block.ausgaenge.includes('list')
    ? {
        name: block.name,
        spalten: [...columns],
        zeilen: rows.map((z) => {
          const w: Record<string, Zellwert> = {};
          for (const s of columns) w[s.key] = z.values[s.key] ?? null;
          return w;
        }),
        hinweise: [`Aus eigenem Baustein ${name}: ${rows.length} von ${rowsIn} Zeile(n).`],
        zeilennummern: rows.map((z) => z.num),
      }
    : null;

  const resultText = positions
    ? `${positions.proposals.length} Position(en)`
    : findings
      ? `${(findings as OwnFinding[]).length} Befund(e)`
      : `${rows.length} Zeile(n) in der Liste`;
  const summary = `${name}: ${rowsIn} Zeile(n) gelesen, ${discarded.length} nicht übernommen → ${resultText}${preview ? ' (Vorschau)' : ''}.`;

  if (positions) {
    positions = {
      ...positions,
      warnings: [...positions.warnings, ...warningsOut(name, discarded)],
    };
  }

  return {
    block: { id: block.id, name: block.name, version: block.version },
    rowsIn,
    rowsOut,
    parts,
    discarded,
    messages,
    positions,
    positionKinds,
    list,
    findings,
    notChecked,
    preview,
    summary,
  };
}

/* ---------------- spalten ---------------- */

function assignColumns(
  part: PartColumns,
  tables: readonly Tabelle[],
  tabColumns: readonly Spalte[][],
  rows: Row[],
  number: number,
  tm: RunMessage[],
  discard: (z: Row, part: number | null, reason: string) => void,
): { rows: Row[]; columns: Spalte[]; product: Set<string> } {
  const result: Spalte[] = [];
  const product = new Set<string>();
  // Per table: field → source column key (or null).
  const assignment: (Map<string, string> | null)[] = [];

  tables.forEach((t, ti) => {
    const own = tabColumns[ti] ?? [];
    const map = new Map<string, string>();
    const assigned = new Set<string>();
    let missing: string | null = null;
    for (const f of part.felder) {
      const names = new Set(
        [f.feld, ...f.ueberschriften].map((u) => normaliseHeader(u)).filter((u) => u !== ''),
      );
      const hit = own.filter(
        (s) => !assigned.has(s.key) && (names.has(normaliseHeader(s.label)) || names.has(s.key)),
      );
      const s = hit[0];
      if (hit.length > 1) {
        tm.push({
          kind: 'unklar',
          text: `${t.name}: „${f.feld}“ passt zu ${hit.length} Spalten (${hit.map((x) => `„${x.label}“`).join(', ')}) — die erste genommen.`,
        });
      }
      const previous = result.find((e) => e.key === f.feld);
      if (s) {
        const expected = f.einheit ?? previous?.einheit;
        if (expected && s.einheit && normalisedUnit(expected) !== normalisedUnit(s.einheit)) {
          tm.push({
            kind: 'verworfen',
            text: `${t.name}: „${s.label} [${s.einheit}]“ nicht als „${f.feld}“ übernommen — erwartet wird ${expected}. Eine andere Einheit ist eine andere Angabe.`,
          });
        } else {
          map.set(f.feld, s.key);
          assigned.add(s.key);
          if (looksLikeProduct(s.label) || looksLikeProduct(f.feld)) product.add(f.feld);
          tm.push({
            kind: 'info',
            text: `${t.name}: „${s.einheit ? `${s.label} [${s.einheit}]` : s.label}“ → ${f.feld}${s.einheit ? ` (Einheit ${s.einheit} aus der Überschrift)` : ''}.`,
          });
          if (!previous) {
            const unit = f.einheit ?? s.einheit;
            result.push({ key: f.feld, label: f.feld, ...(unit ? { einheit: unit } : {}) });
          }
          continue;
        }
      }
      if (!previous) {
        result.push({ key: f.feld, label: f.feld, ...(f.einheit ? { einheit: f.einheit } : {}) });
      }
      if (f.pflicht) missing = missing ?? f.feld;
      else
        tm.push({ kind: 'unklar', text: `${t.name}: keine Spalte für „${f.feld}“ — bleibt leer.` });
    }
    if (missing) {
      tm.push({
        kind: 'verworfen',
        text: `${t.name}: Pflichtfeld „${missing}“ nicht gefunden — die Zeilen dieser Tabelle werden nicht gelesen.`,
      });
      assignment.push(null);
    } else {
      assignment.push(map);
    }
    if (part.andereBehalten) {
      const free = own.filter(
        (s) => !assigned.has(s.key) && !result.some((e) => e.key === s.key),
      );
      mergeColumns(result, free);
      for (const s of free) if (looksLikeProduct(s.label)) product.add(s.key);
    }
  });

  const out: Row[] = [];
  for (const z of rows) {
    const map = assignment[z.table];
    if (!map) {
      discard(z, number, 'Pflichtfeld fehlt in der Tabelle');
      continue;
    }
    const values: Record<string, Zellwert> = {};
    for (const s of result) {
      const source = map.get(s.key);
      if (source !== undefined) values[s.key] = z.values[source] ?? null;
      else if (part.andereBehalten && s.key in z.values && ![...map.values()].includes(s.key)) {
        values[s.key] = z.values[s.key] ?? null;
      } else values[s.key] = null;
    }
    out.push({ ...z, values });
  }
  return { rows: out, columns: result, product };
}

/* ---------------- filter ---------------- */

function filter(
  part: PartFilter,
  rows: Row[],
  columns: readonly Spalte[],
  number: number,
  tm: RunMessage[],
  discard: (z: Row, part: number | null, reason: string) => void,
): Row[] {
  const sentence = conditionsSentence(part.bedingungen, part.verknuepfung);
  const out: Row[] = [];
  let no = 0;
  const unclear = new Map<string, number>();
  let unclearIncluded = 0;
  for (const z of rows) {
    const u = assessAll(part.bedingungen, z.values, columns, part.verknuepfung ?? 'und');
    if (u.verdict === 'ja') out.push(z);
    else if (u.verdict === 'nein') {
      no += 1;
      discard(z, number, `Auswahl „${sentence}“ trifft nicht zu`);
    } else {
      const silent = u.silent ?? '?';
      if (part.unklarMitnehmen) {
        unclearIncluded += 1;
        out.push(z);
        tm.push({ kind: 'unklar', text: `unklar mitgenommen: „${silent}“ ist leer`, row: z.ref });
      } else {
        unclear.set(silent, (unclear.get(silent) ?? 0) + 1);
        discard(z, number, `unklar: „${silent}“ ist leer — nicht mitgenommen (nicht „nein“)`);
      }
    }
  }
  tm.push({ kind: 'info', text: `Auswahl: ${sentence} — ${out.length} von ${rows.length} Zeile(n).` });
  if (no > 0) tm.push({ kind: 'verworfen', text: `${no} Zeile(n): trifft nicht zu.` });
  for (const [silent, n] of unclear) {
    tm.push({
      kind: 'unklar',
      text: `${n} Zeile(n) unklar, weil „${silent}“ leer ist — nicht mitgenommen. „Unklare mitnehmen“ ankreuzen, wenn sie dazugehören.`,
    });
  }
  if (unclearIncluded > 0) tm.push({ kind: 'unklar', text: `${unclearIncluded} unklare Zeile(n) mitgenommen.` });
  return out;
}

/* ---------------- faktor ---------------- */

function applyFaktor(
  part: PartFaktor,
  rows: Row[],
  columns: Spalte[],
  tm: RunMessage[],
): Spalte[] {
  const base = findColumn(columns, part.spalte);
  const target: Spalte = { key: part.ziel, label: part.ziel, einheit: part.einheit };
  const fresh = [...columns.filter((s) => s.key !== part.ziel), target];
  const f = part.faktor;
  if (!base) {
    for (const z of rows) z.values[target.key] = null;
    tm.push({
      kind: 'verworfen',
      text: `Spalte „${part.spalte}“ fehlt — „${part.ziel}“ bleibt für alle Zeilen leer.`,
    });
    return fresh;
  }
  if (f.value === null) {
    for (const z of rows) z.values[target.key] = null;
    tm.push({
      kind: 'verworfen',
      text: `Faktor „${f.label}“ ist leer: keine Menge „${part.ziel}“ für ${rows.length} Zeile(n). Einen Wert eintragen — einen plausiblen setzt das Programm nicht.`,
    });
    return fresh;
  }
  const open = !f.confirmed;
  const fText =
    `${f.label} ${numericText(f.value)} ${f.unit}${open ? ' (vom Planer zu bestätigen)' : ''}`.replace(
      /\s+/g,
      ' ',
    );
  const without: string[] = [];
  for (const z of rows) {
    const b = z.values[base.key];
    if (typeof b !== 'number') {
      z.values[target.key] = null;
      without.push(z.ref);
      continue;
    }
    z.values[target.key] = round(b * f.value);
    z.derivation[target.key] =
      `${base.label} ${numericText(b)}${base.einheit ? ` ${base.einheit}` : ''} × ${fText}`;
  }
  if (open) {
    tm.push({
      kind: 'unklar',
      text: `Faktor „${f.label}“ = ${numericText(f.value)} ${f.unit} ist nicht bestätigt — angewendet und so vermerkt.`,
    });
  }
  if (without.length > 0) {
    tm.push({
      kind: 'unklar',
      text: `${without.length} Zeile(n) ohne Zahl in „${base.label}“ — „${part.ziel}“ bleibt dort leer: ${without.slice(0, 8).join('; ')}${without.length > 8 ? ' …' : ''}`,
    });
  }
  return fresh;
}

/* ---------------- regeln ---------------- */

function applyRules(
  part: PartRules,
  rows: Row[],
  columns: readonly Spalte[],
  number: number,
  tm: RunMessage[],
  discard: (z: Row, part: number | null, reason: string) => void,
): Row[] {
  const out: Row[] = [];
  const hit = part.regeln.map(() => 0);
  let none = 0;
  let unclear = 0;
  for (const z of rows) {
    let set = false;
    for (let r = 0; r < part.regeln.length; r += 1) {
      const rule = part.regeln[r] as (typeof part.regeln)[number];
      const u = assessAll(rule.wenn, z.values, columns);
      if (u.verdict === 'ja') {
        hit[r] = (hit[r] ?? 0) + 1;
        out.push({
          ...z,
          rule: { number: r + 1, name: rule.name ?? `Regel ${r + 1}`, outcome: rule.dann },
        });
        set = true;
        break;
      }
      if (u.verdict === 'unklar') {
        // An earlier rule that cannot decide stops here: a later catch-all must
        // not swallow a row that may well belong to this one.
        unclear += 1;
        discard(
          z,
          number,
          `${rule.name ?? `Regel ${r + 1}`}: „${u.silent ?? '?'}“ ist leer — nicht entschieden, nicht erfunden`,
        );
        set = true;
        break;
      }
    }
    if (!set) {
      none += 1;
      discard(z, number, 'keine Regel trifft zu — Zeile gemeldet, nicht erfunden');
    }
  }
  part.regeln.forEach((r, i) => {
    tm.push({
      kind: 'info',
      text: `${r.name ?? `Regel ${i + 1}`} (${conditionsSentence(r.wenn)}): ${hit[i]} Zeile(n).`,
    });
  });
  if (none > 0) tm.push({ kind: 'verworfen', text: `${none} Zeile(n): keine Regel trifft zu.` });
  if (unclear > 0)
    tm.push({
      kind: 'unklar',
      text: `${unclear} Zeile(n): eine Regel konnte nicht entscheiden (Spalte leer).`,
    });
  return out;
}

/* ---------------- pruefen ---------------- */

function check(
  block: OwnBlock,
  part: PartCheck,
  rows: readonly Row[],
  columns: readonly Spalte[],
  tm: RunMessage[],
): { findings: OwnFinding[]; notChecked: NotChecked[] } {
  const findings: OwnFinding[] = [];
  const not: NotChecked[] = [];
  part.pruefungen.forEach((p, pi) => {
    let n = 0;
    let u = 0;
    for (const z of rows) {
      const verdict = assessAll(p.wenn, z.values, columns);
      if (verdict.verdict === 'unklar') {
        u += 1;
        not.push({ check: p.name, row: z.ref, silent: verdict.silent ?? '?' });
        continue;
      }
      if (verdict.verdict !== 'ja') continue;
      n += 1;
      const value = (name: string) => {
        const s = findColumn(columns, name);
        const v = s ? (z.values[s.key] ?? null) : null;
        return v === null ? null : cellText(v);
      };
      const text = renderRows(p.text, (nm) => {
        const v = value(nm);
        return v === null ? { value: null, reason: `„${nm}“ leer` } : { value: v };
      }).text;
      const evidence: Evidence[] = [
        { label: 'Zeile', value: z.ref },
        ...p.wenn.map((b) => {
          const s = findColumn(columns, b.spalte);
          const v = s ? (z.values[s.key] ?? null) : null;
          return {
            label: `${s?.label ?? b.spalte} (${conditionSentence(b)})`,
            value: v === null ? '(leer)' : cellText(v),
          };
        }),
      ];
      findings.push({
        id: `${block.id}:${pi + 1}:${z.source}:${z.num}`,
        check: p.name,
        severity: p.schwere ?? 'auffaellig',
        text: text || p.name,
        hint: p.hinweis,
        row: z.ref,
        evidence,
      });
    }
    tm.push({
      kind: 'info',
      text: `${p.name}: ${n} Befund(e) bei ${rows.length - u} geprüften Zeile(n)${u > 0 ? `, ${u} nicht geprüft (Spalte leer)` : ''}.`,
    });
  });
  return { findings, notChecked: not };
}

/* ---------------- templates ---------------- */

const PLACEHOLDER = /\{([^{}\n]{1,60})\}/g;

/** Which placeholders a template mentions. */
export function placeholderOf(template: string): string[] {
  return [...template.matchAll(PLACEHOLDER)].map((m) => (m[1] as string).trim());
}

type Resolution = { value: string | null; reason?: string; product?: boolean };

/**
 * Fill a template line by line. A line with a placeholder that has no value
 * is dropped whole; the reason is returned for the report.
 */
export function renderRows(
  template: string,
  resolve: (name: string) => Resolution,
  equivalent = '',
): { text: string; omitted: { row: string; reason: string }[]; productNamed: boolean } {
  const omitted: { row: string; reason: string }[] = [];
  let productNamed = false;
  const out: string[] = [];
  for (const row of template.split(/\r?\n/)) {
    let reason: string | null = null;
    let product = false;
    const filled = row.replace(PLACEHOLDER, (_, raw: string) => {
      const r = resolve(raw.trim());
      if (r.value === null || r.value.trim() === '') {
        reason = reason ?? r.reason ?? `„${raw.trim()}“ leer`;
        return '';
      }
      if (r.product) product = true;
      return r.value;
    });
    if (reason !== null) {
      omitted.push({ row, reason });
      continue;
    }
    let done = filled.replace(/[ \t]+/g, ' ').trim();
    if (done === '') continue;
    if (product) {
      productNamed = true;
      const phrase = equivalent.trim();
      if (phrase !== '' && !done.toLowerCase().includes(phrase.toLowerCase())) {
        done = `${done} ${phrase}`;
      }
    }
    out.push(done);
  }
  return { text: out.join('\n'), omitted, productNamed };
}

/* ---------------- positions ---------------- */

interface GroupMember {
  row: Row;
  quantity: number | null;
}

interface Group {
  key: string;
  title: TitleDetail;
  shortText: string;
  longText: string;
  unit: string | null;
  quantity: QuantityDetail | null;
  art: PositionKind | undefined;
  wahlGruppe: string | undefined;
  wahlRolle: AlternativeRole | undefined;
  mitGp: boolean | undefined;
  rule: string | null;
  members: GroupMember[];
  withoutQuantity: string[];
}

function buildPositions(
  block: OwnBlock,
  rows: readonly Row[],
  columns: readonly Spalte[],
  productColumns: ReadonlySet<string>,
  template: PartTemplate | undefined,
  group: PartGroup | undefined,
  o: { equivalent: string; discard: (z: Row, part: number | null, reason: string) => void },
): {
  result: ProposalResult;
  arten: Record<string, PositionKind>;
  rowsInPositions: number;
  textMessages: RunMessage[];
  groupMessages: RunMessage[];
  messages: RunMessage[];
} {
  const name = `${block.name} v${block.version}`;
  const textMessages: RunMessage[] = [];
  const groupMessages: RunMessage[] = [];
  const messages: RunMessage[] = [];
  const warnings: Warning[] = [];
  const groupColumns = (group?.spalten ?? []).map((g) => ({
    name: g,
    s: findColumn(columns, g),
  }));
  for (const g of groupColumns) {
    if (!g.s)
      groupMessages.push({
        kind: 'unklar',
        text: `Spalte „${g.name}“ zum Zusammenfassen nicht gefunden — nicht berücksichtigt.`,
      });
  }
  const combined = groupColumns.filter((g) => g.s).map((g) => g.s as Spalte);
  const byCount = group?.menge === 'anzahl';
  const identifier = template?.kennung ? findColumn(columns, template.kennung) : undefined;
  if (template?.kennung && !identifier) {
    textMessages.push({
      kind: 'unklar',
      text: `Kennungsspalte „${template.kennung}“ fehlt — Positionen werden nach Zeilennummer geschlüsselt.`,
    });
  }

  const groups = new Map<string, Group>();
  const order: string[] = [];
  const usedKeys = new Map<string, number>();

  for (const z of rows) {
    const d = z.rule?.outcome ?? {};
    const title = d.titel ?? template?.titel ?? { nummer: '01', name: block.name };
    const short = d.kurztext ?? template?.kurztext ?? '';
    const long = d.langtext ?? template?.langtext ?? '';
    const quantityDetail: QuantityDetail | null = d.menge ?? template?.menge ?? null;
    let unit = d.einheit ?? template?.einheit ?? null;
    let quantity: number | null = null;
    if (byCount) {
      quantity = 1;
      unit = unit ?? 'Stk';
    } else if (quantityDetail?.art === 'anzahl') {
      quantity = 1;
      unit = unit ?? 'Stk';
    } else if (quantityDetail?.art === 'spalte') {
      const s = findColumn(columns, quantityDetail.spalte);
      unit = unit ?? s?.einheit ?? null;
      const v = s ? (z.values[s.key] ?? null) : null;
      if (typeof v !== 'number') {
        o.discard(
          z,
          null,
          s
            ? `Menge: „${s.label}“ ${v === null ? 'ist leer' : 'ist keine Zahl'} — Zeile nicht in die Menge, nicht als 0 gezählt`
            : `Mengenspalte „${quantityDetail.spalte}“ fehlt`,
        );
        continue;
      }
      quantity = v;
    }

    const partsKey = [z.rule ? `r${z.rule.number}` : 'v', title.nummer, unit ?? ''];
    let gk: string;
    if (combined.length > 0) {
      gk = [
        ...partsKey,
        ...combined.map((s) => normaliseHeader(cellText(z.values[s.key] ?? null)) || '-'),
      ].join('|');
    } else {
      const k = identifier ? cellText(z.values[identifier.key] ?? null).trim() : '';
      gk = [...partsKey, k !== '' ? k : `z${z.table}-${z.num}`].join('|');
      const already = usedKeys.get(gk) ?? 0;
      usedKeys.set(gk, already + 1);
      if (already > 0) {
        groupMessages.push({
          kind: 'unklar',
          text: `Kennung „${k}“ kommt mehrfach vor — eigene Position mit Zusatz #${already + 1}. In der Quelle prüfen.`,
          row: z.ref,
        });
        gk = `${gk}#${already + 1}`;
      }
    }
    let g = groups.get(gk);
    if (!g) {
      g = {
        key: gk,
        title,
        shortText: short,
        longText: long,
        unit,
        quantity: quantityDetail,
        art: d.positionsart,
        wahlGruppe: d.wahlGruppe,
        wahlRolle: d.wahlRolle,
        mitGp: d.mitGp,
        rule: z.rule?.name ?? null,
        members: [],
        withoutQuantity: [],
      };
      groups.set(gk, g);
      order.push(gk);
    }
    g.members.push({ row: z, quantity });
  }

  // Titles in order of first appearance; numbers per title.
  const title: { key: string; name: string }[] = [];
  const perCounter = new Map<string, number>();
  const proposals: PositionProposal[] = [];
  const kinds: Record<string, PositionKind> = {};
  let omittedRows = 0;
  let productSuppressed = 0;
  let productNamed = false;
  let inconsistent = 0;
  let withoutUnit = 0;
  let rowsInPositions = 0;

  for (const gk of order) {
    const g = groups.get(gk) as Group;
    if (!title.some((t) => t.key === g.title.nummer)) {
      title.push({ key: g.title.nummer, name: g.title.name });
    }
    const n = (perCounter.get(g.title.nummer) ?? 0) + 1;
    perCounter.set(g.title.nummer, n);

    const values = new Map<string, GroupValue>();
    for (const s of columns) {
      const all = new Set(g.members.map((m) => cellText(m.row.values[s.key] ?? null)));
      const first = g.members[0]?.row.values[s.key] ?? null;
      values.set(s.key, all.size > 1 ? INCONSISTENT : first);
    }
    const ticks = new Set(
      (template?.produktNennen ?? []).map((p) => findColumn(columns, p)?.key ?? p),
    );
    const resolve = (nm: string): Resolution => {
      const s = findColumn(columns, nm);
      if (!s) return { value: null, reason: `keine Spalte „${nm}“` };
      const v = values.get(s.key);
      if (v === INCONSISTENT) {
        inconsistent += 1;
        return { value: null, reason: `„${s.label}“ ist in dieser Position nicht einheitlich` };
      }
      if (v === null || v === undefined) return { value: null, reason: `„${s.label}“ leer` };
      if (productColumns.has(s.key) || looksLikeProduct(s.label)) {
        if (!ticks.has(s.key)) {
          productSuppressed += 1;
          return {
            value: null,
            reason: `Produktname aus „${s.label}“ nicht angehakt — nicht ausgeschrieben`,
          };
        }
        return { value: cellText(v), product: true };
      }
      return { value: cellText(v) };
    };
    const short = renderRows(g.shortText, resolve, o.equivalent);
    const long = renderRows(g.longText, resolve, o.equivalent);
    if (short.productNamed || long.productNamed) productNamed = true;
    for (const w of [...short.omitted, ...long.omitted]) {
      omittedRows += 1;
      textMessages.push({
        kind: 'verworfen',
        text: `Pos. ${g.title.nummer}.${pad(n * 10, 4)}: Textzeile „${w.row}“ weggelassen — ${w.reason}.`,
      });
    }
    // Dropping a line with an empty placeholder is right for the long text, but a position
    // without any short text is not a usable LV entry. Say so plainly (found 22 Oct 2026 with
    // a window list where one row had no Uw value): only required fields belong in a Kurztext.
    if (short.text.trim() === '' && g.shortText.trim() !== '') {
      textMessages.push({
        kind: 'unklar',
        text: `Pos. ${g.title.nummer}.${pad(n * 10, 4)}: Position ohne Kurztext — jede Zeile der Kurztextvorlage hatte einen leeren Platzhalter. Im Kurztext nur Pflichtfelder verwenden; Wahlangaben gehören in den Langtext.`,
      });
    }

    const withQuantity = g.members.filter((m) => m.quantity !== null);
    const quantityMissing = !byCount && g.quantity === null;
    const quantity = byCount
      ? g.members.length
      : round(withQuantity.reduce((s, m) => s + (m.quantity as number), 0));
    const unit = g.unit ?? '';
    if (unit === '') withoutUnit += 1;
    rowsInPositions += g.members.length;

    const refs = g.members.map((m) => m.row.ref);
    const refText = shortRefs(refs);
    const quantityColumn =
      g.quantity?.art === 'spalte'
        ? (findColumn(columns, g.quantity.spalte)?.label ?? g.quantity.spalte)
        : null;
    const derivation =
      quantityColumn && g.quantity?.art === 'spalte'
        ? g.members
            .map((m) => {
              const s = findColumn(columns, (g.quantity as { spalte: string }).spalte);
              return s ? m.row.derivation[s.key] : undefined;
            })
            .filter((x): x is string => x !== undefined)
        : [];
    const calculation = quantityMissing
      ? 'keine Mengenangabe im Baustein — Menge fehlt'
      : byCount || g.quantity?.art === 'anzahl'
        ? `Anzahl Zeilen = ${numericText(quantity)}`
        : `Σ ${quantityColumn} = ${numericText(quantity)}${unit ? ` ${unit}` : ''}${derivation.length > 0 ? ` (${derivation.slice(0, 6).join('; ')}${derivation.length > 6 ? ' …' : ''})` : ''}`;
    const formula = `aus eigenem Baustein ${name}${g.rule ? `, ${g.rule}` : ''}, ${refText}: ${calculation}`;

    const subject = template?.gegenstand ?? 'einbau';
    const storey = findColumn(columns, 'geschoss');
    const contributions: Contribution[] = g.members.map((m) => {
      const k = identifier ? cellText(m.row.values[identifier.key] ?? null) : '';
      const q = byCount ? 1 : (m.quantity ?? 0);
      return {
        subjectKind: subject,
        roomId: k !== '' ? k : m.row.ref,
        roomName: m.row.ref,
        storey: storey ? cellText(m.row.values[storey.key] ?? null) : '',
        floorArea: null,
        perimeter: null,
        height: null,
        effectiveHeight: null,
        base: q,
        deduction: 0,
        quantity: q,
      };
    });
    const key = `eigen:${block.id}:${g.title.nummer}:${g.key}`;
    if (g.art && g.art !== 'normal') kinds[key] = g.art;
    proposals.push({
      key,
      titleKey: g.title.nummer,
      titleName: g.title.name,
      positionNumber: pad(n * 10, 4),
      unit: unit,
      shortText: short.text,
      longText: long.text,
      quantity: quantityMissing ? 0 : quantity,
      ...(quantityMissing ? { mengeFehlt: true } : {}),
      unitPrice: null,
      contributions: quantityMissing ? [] : contributions,
      skipped: quantityMissing ? ['Menge fehlt: der Baustein gibt keine Mengenangabe.'] : g.withoutQuantity,
      formula,
      // The rule's Positionsart travels with the proposal; core's merge keeps a planner's own (gbn/10).
      ...(g.art ? { positionsart: g.art } : {}),
      ...(g.art === 'wahl' && g.wahlGruppe?.trim() ? { wahlGruppe: g.wahlGruppe.trim() } : {}),
      ...(g.art === 'wahl' && g.wahlRolle ? { wahlRolle: g.wahlRolle } : {}),
      ...(g.art === 'bedarf' && g.mitGp !== undefined ? { mitGp: g.mitGp } : {}),
    });
  }

  if (combined.length > 0) {
    groupMessages.push({
      kind: 'info',
      text: `${rowsInPositions} Zeile(n) zu ${proposals.length} Position(en) zusammengefasst nach ${combined.map((s) => s.label).join(', ')}.`,
    });
  } else {
    groupMessages.push({
      kind: 'info',
      text: `Nichts zusammengefasst: ${proposals.length} Position(en), eine je Zeile.`,
    });
  }
  if (inconsistent > 0) {
    warnings.push({
      kind: 'eigenerBausteinUneinheitlich',
      text: `${name}: ${inconsistent} Angabe(n) innerhalb einer Position nicht einheitlich — nicht in den Text geschrieben`,
      hint: 'Die Spalte zu „Zusammenfassen“ nehmen, dann bekommt jede Ausführung ihre eigene Position.',
    });
  }
  if (omittedRows > 0) {
    warnings.push({
      kind: 'eigenerBausteinTextzeile',
      text: `${name}: ${omittedRows} Textzeile(n) ohne Wert weggelassen`,
      hint: 'Eine Zeile mit leerem Platzhalter sagt nichts; welche es waren, steht im Bericht des Bausteins.',
    });
  }
  if (productSuppressed > 0) {
    warnings.push({
      kind: 'eigenerBausteinProdukt',
      text: `${name}: Produktname ${productSuppressed}× nicht ausgeschrieben (Spalte nicht angehakt)`,
      hint: 'Ein Produktname gelangt nur in den Text, wenn seine Spalte in der Vorlage angehakt ist.',
    });
  }
  if (productNamed && o.equivalent.trim() === '') {
    messages.push({
      kind: 'unklar',
      text: 'Ein angehakter Produktname steht im Text, aber der Gleichwertigkeitszusatz des Büros ist leer.',
    });
  }
  if (withoutUnit > 0) {
    warnings.push({
      kind: 'eigenerBausteinEinheit',
      text: `${name}: ${withoutUnit} Position(en) ohne Einheit`,
      hint: 'Einheit in der Regel oder Vorlage angeben, oder sie in der Überschrift der Mengenspalte nennen.',
    });
  }
  return {
    result: { titles: title, proposals, warnings },
    arten: kinds,
    rowsInPositions,
    textMessages,
    groupMessages,
    messages,
  };
}

/** „Tuerliste.csv, Zeile 3, 4, 7" — one source named once. */
export function shortRefs(refs: readonly string[]): string {
  const to = new Map<string, string[]>();
  for (const r of refs) {
    const i = r.lastIndexOf(', Zeile ');
    const source = i >= 0 ? r.slice(0, i) : r;
    const num = i >= 0 ? r.slice(i + 8) : '';
    to.set(source, [...(to.get(source) ?? []), num]);
  }
  return [...to]
    .map(([q, nrs]) => {
      const shown = nrs.slice(0, 12).join(', ');
      return `${q}, Zeile ${shown}${nrs.length > 12 ? ` … (${nrs.length} Zeilen)` : ''}`;
    })
    .join('; ');
}

function warningsOut(name: string, discarded: readonly DiscardedRow[]): Warning[] {
  if (discarded.length === 0) return [];
  const reasons = new Map<string, string[]>();
  for (const v of discarded) reasons.set(v.reason, [...(reasons.get(v.reason) ?? []), v.row]);
  return [
    {
      kind: 'eigenerBausteinVerworfen',
      text: `${name}: ${discarded.length} Zeile(n) nicht übernommen`,
      hint: [...reasons]
        .slice(0, 4)
        .map(([g, z]) => `${g}: ${shortRefs(z)}`)
        .join(' · '),
    },
  ];
}
