import type { ConvertedTable } from '@lv-studio/wandler';
import type { DataField, FieldKind } from './types.js';

/**
 * Lists the planner reads in as sources of the Datenliste — a Projektdatenblatt, a Terminliste per
 * Gewerk, a list of Vergaben — the way „Listen → LV" reads a list: the columns are analysed, not
 * assumed.
 *
 * Two shapes are recognised:
 *
 * - **Paare** — two columns, „Angabe | Wert" (or no heading at all): every row is a field,
 *   `{Bauherr}`, `{Zuschlagsfrist}`.
 * - **Tabelle** — a heading and several rows, e.g. one row per Gewerk: every column is a field,
 *   and the row is the one whose key column (Gewerk, Los, Vergabenummer) matches the open
 *   Vergabe. No match, or more than one, is a missing value with the reason — never the first row.
 *
 * A column's kind is read from its values (every value a date → Datum; every value a number →
 * Zahl, or Betrag when the heading says €/Betrag/Summe/Preis/Kosten), never guessed from the
 * heading alone. The values stay as the file has them; dates are kept as `JJJJ-MM-TT`.
 */

export interface SourceColumn {
  key: string;
  label: string;
  art: FieldKind;
}

export interface DataSource {
  id: string;
  /** What the list is called in the Datenliste (sheet or file name). */
  name: string;
  datei: string;
  art: 'paare' | 'tabelle';
  spalten: SourceColumn[];
  /** Values by column key; for `paare` one row per field with `label` and `wert`. */
  zeilen: Record<string, string | null>[];
  /** For `tabelle`: the column that names the Vergabe a row belongs to (`null`: none found). */
  schluessel: string | null;
  /** For `tabelle`: a row the planner fixed (index), overriding the key column. */
  zeile: number | null;
}

function fold(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '');
}

function slug(s: string): string {
  return (
    s
      .trim()
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'feld'
  );
}

/** `20.11.2026` or `2026-11-20` → `2026-11-20`; else `null`. */
function isoDate(v: string): string | null {
  const t = v.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t);
  return m ? `${m[3]}-${m[2]?.padStart(2, '0')}-${m[1]?.padStart(2, '0')}` : null;
}

function isNumber(v: string): boolean {
  return /^-?[\d.]+(,\d+)?\s*€?$/.test(v.trim()) || /^-?\d+(\.\d+)?$/.test(v.trim());
}

const MONEY = /€|eur\b|betrag|summe|preis|kosten|wert netto|wert brutto|netto|brutto/i;

/** The kind of a set of values, read from the values (and the heading only for € vs. number). */
export function kindFromValues(values: readonly string[], heading = ''): FieldKind {
  const v = values.map((x) => x.trim()).filter((x) => x !== '');
  if (v.length === 0) return 'text';
  if (v.every((x) => isoDate(x) !== null)) return 'datum';
  if (v.every(isNumber))
    return MONEY.test(heading) || v.some((x) => x.includes('€')) ? 'betrag' : 'zahl';
  if (v.some((x) => x.includes('\n'))) return 'mehrzeilig';
  return 'text';
}

function valueText(v: string | number | null | undefined): string | null {
  if (v === null || v === undefined) return null;
  const t = String(v).trim();
  return t === '' ? null : t;
}

/** A value as stored: a date as ISO, a German number as a plain decimal. */
function storedValue(v: string | null, kindValue: FieldKind): string | null {
  if (v === null) return null;
  if (kindValue === 'datum') return isoDate(v) ?? v;
  if (kindValue === 'betrag' || kindValue === 'zahl') {
    let t = v.replace(/[€\s]/g, '');
    // German lists: a comma is the decimal sign, a dot groups thousands („31.500" is 31500).
    if (t.includes(',') || /^-?\d{1,3}(\.\d{3})+$/.test(t))
      t = t.replace(/\./g, '').replace(',', '.');
    return Number.isFinite(Number(t)) ? t : v;
  }
  return v;
}

const KEY = [
  'gewerk',
  'los',
  'fachlos',
  'leistung',
  'leistungsbereich',
  'vergabenummer',
  'vergabenr',
  'vergabe',
];
const HEADER_PAIRS = ['angabe', 'feld', 'bezeichnung', 'name', 'merkmal', 'parameter'];

export interface Analysis {
  quelle: DataSource;
  /** What the analysis found, in words — shown to the planner. */
  bericht: string[];
}

/** Analyse a read table (one sheet) into a list source. */
export function analyseList(id: string, table: ConvertedTable, file: string): Analysis {
  const report: string[] = [];
  const columns = table.spalten;
  const name = table.name || file.replace(/\.[^.]+$/, '');
  if (columns.length === 2) {
    // Two columns: name | value. A heading row that is itself a pair (no „Angabe/Wert") is kept.
    const [a, b] = columns as [(typeof columns)[0], (typeof columns)[0]];
    const pairs: { label: string; wert: string | null }[] = [];
    if (!HEADER_PAIRS.includes(fold(a.label)) && a.label.trim() !== '') {
      pairs.push({ label: a.label.trim(), wert: valueText(b.label) });
    }
    for (const z of table.zeilen) {
      const label = valueText(z[a.key]);
      if (label) pairs.push({ label, wert: valueText(z[b.key]) });
    }
    const seen = new Set<string>();
    const out: SourceColumn[] = [];
    const rows: Record<string, string | null>[] = [];
    for (const p of pairs) {
      let key = slug(p.label);
      for (let i = 2; seen.has(key); i += 1) key = `${slug(p.label)}-${i}`;
      seen.add(key);
      const kindValue = kindFromValues(p.wert === null ? [] : [p.wert], p.label);
      out.push({ key, label: p.label, art: kindValue });
      rows.push({ key, wert: storedValue(p.wert, kindValue) });
    }
    report.push(
      `Zwei Spalten: als Angaben gelesen (${out.length}), jede Zeile wird ein Platzhalter wie {${out[0]?.label ?? '…'}}.`,
    );
    const empty = rows.filter((z) => z.wert === null).length;
    if (empty > 0) report.push(`${empty} Angabe(n) ohne Wert — bleiben leer.`);
    return {
      quelle: {
        id,
        name,
        datei: file,
        art: 'paare',
        spalten: out,
        zeilen: rows,
        schluessel: null,
        zeile: null,
      },
      bericht: report,
    };
  }
  const out: SourceColumn[] = columns.map((s) => ({
    key: s.key,
    label: s.label,
    art: kindFromValues(
      table.zeilen.map((z) => valueText(z[s.key]) ?? ''),
      `${s.label} ${s.einheit ?? ''}`,
    ),
  }));
  const rows = table.zeilen.map((z) =>
    Object.fromEntries(out.map((s) => [s.key, storedValue(valueText(z[s.key]), s.art)])),
  );
  const keyText = out.find((s) => KEY.includes(fold(s.label)))?.key ?? null;
  report.push(
    `Tabelle mit ${out.length} Spalten und ${rows.length} Zeilen: jede Spalte wird ein Platzhalter wie {${out[0]?.label ?? '…'}}.`,
    keyText
      ? `Die Zeile der Vergabe wird über die Spalte „${out.find((s) => s.key === keyText)?.label}“ gefunden.`
      : rows.length === 1
        ? 'Eine Zeile: sie gilt für jede Vergabe.'
        : 'Keine Spalte Gewerk/Los/Vergabenummer gefunden — die Zeile bitte wählen.',
  );
  const kinds = out.filter((s) => s.art !== 'text').map((s) => `${s.label}: ${s.art}`);
  if (kinds.length > 0) report.push(`Erkannt aus den Werten: ${kinds.join(', ')}.`);
  return {
    quelle: { id, name, datei: file, art: 'tabelle', spalten: out, zeilen: rows, schluessel: keyText, zeile: null },
    bericht: report,
  };
}

/** The key of a list field: `liste:<id>:<spalte>`. */
export function sourceFieldKey(q: DataSource, column: string): string {
  return `liste:${q.id}:${column}`;
}

/** The Datenliste fields of the read-in lists. */
export function sourceFields(sources: readonly DataSource[]): DataField[] {
  return sources.flatMap((q) =>
    q.spalten.map((s) => ({
      key: sourceFieldKey(q, s.key),
      label: s.label,
      gruppe: q.name,
      art: s.art,
      herkunft: 'liste' as const,
    })),
  );
}

/** Which row of a table belongs to the open Vergabe, and why — or why none. */
export function sourceRow(
  q: DataSource,
  award: { gewerk?: string; vergabenummer?: string },
): { index: number | null; wie: string } {
  if (q.art === 'paare') return { index: null, wie: '' };
  if (q.zeile !== null) {
    return q.zeilen[q.zeile]
      ? { index: q.zeile, wie: `Zeile ${q.zeile + 1} gewählt` }
      : { index: null, wie: 'gewählte Zeile gibt es nicht mehr' };
  }
  if (q.schluessel) {
    const targets = [award.gewerk, award.vergabenummer]
      .filter((x): x is string => !!x && x.trim() !== '')
      .map(fold);
    if (targets.length === 0)
      return { index: null, wie: 'die Vergabe hat weder Gewerk noch Vergabenummer' };
    const column = q.spalten.find((s) => s.key === q.schluessel)?.label ?? q.schluessel;
    const hits = q.zeilen
      .map((z, i) => [i, fold(z[q.schluessel as string] ?? '')] as const)
      .filter(([, v]) => targets.includes(v));
    if (hits.length === 1)
      return {
        index: hits[0]?.[0] ?? null,
        wie: `Zeile mit ${column} = „${q.zeilen[hits[0]?.[0] ?? 0]?.[q.schluessel] ?? ''}“`,
      };
    if (hits.length > 1)
      return {
        index: null,
        wie: `${hits.length} Zeilen passen (${column}) — Zeile bitte wählen`,
      };
    return {
      index: null,
      wie: `keine Zeile mit ${column} = „${award.gewerk || award.vergabenummer}“`,
    };
  }
  if (q.zeilen.length === 1) return { index: 0, wie: 'die einzige Zeile' };
  return {
    index: null,
    wie: `${q.zeilen.length} Zeilen, keine Schlüsselspalte — Zeile bitte wählen`,
  };
}

/** The values of every list field for the open Vergabe. */
export function sourceValues(
  sources: readonly DataSource[],
  award: { gewerk?: string; vergabenummer?: string },
): Record<string, { wert: string | null; wie: string }> {
  const out: Record<string, { wert: string | null; wie: string }> = {};
  for (const q of sources) {
    if (q.art === 'paare') {
      for (const z of q.zeilen) {
        out[sourceFieldKey(q, z.key as string)] = {
          wert: z.wert ?? null,
          wie: `Liste „${q.name}“ (${q.datei})`,
        };
      }
      continue;
    }
    const { index, wie: how } = sourceRow(q, award);
    for (const s of q.spalten) {
      const z = index === null ? undefined : q.zeilen[index];
      out[sourceFieldKey(q, s.key)] = { wert: z?.[s.key] ?? null, wie: `Liste „${q.name}“: ${how}` };
    }
  }
  return out;
}
