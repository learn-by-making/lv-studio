import { type ExpectedFields, findHeaderRow } from '@lv-studio/import';
import type { LegendEntry } from '@lv-studio/lv-model';
import { columnKey, headingOf, unitFromHeading } from './table.js';
import type { CellValue, Column, ConvertedTable, Message } from './types.js';

/**
 * The Datenart „Liste“ (KA2, way A): rows with named columns plus what kind of list it is. Every
 * table that travels on a `list` wire is one: a room list, a door list, a Kostenberechnung, a list
 * of Leitfabrikate, an element list out of a model. Outside there is one Liste; inside, each
 * consumer reads the standard columns of its kind with the reader it already has and reports a
 * column that is missing or of the wrong kind by its name.
 *
 * A Liste is a `ConvertedTable` (the Wandler's table), so every reader of such a table reads it as
 * it is. Cells keep the text of the file (`null` for an empty cell): the column's kind says how a
 * reader takes it, the value is never rewritten.
 */

/** What the rows of a Liste are. Stored values German. */
export type ListType = 'raeume' | 'tueren' | 'bauteile' | 'produkte' | 'kosten' | 'termine' | 'andere';

export const LIST_TYPES: readonly ListType[] = [
  'raeume',
  'tueren',
  'bauteile',
  'produkte',
  'kosten',
  'termine',
  'andere',
];

/** The kind of a column: text, a number (with its unit) or ja/nein. Stored values German. */
export type ColumnType = 'text' | 'zahl' | 'janein';

export const COLUMN_TYPES: readonly ColumnType[] = ['text', 'zahl', 'janein'];

/** A column of a Liste: name (`label`), unit for a number (`einheit`) and kind. */
export interface ListColumn extends Column {
  type: ColumnType;
  /** Whether the planner set name, kind or unit (`true`) or the program proposed them. */
  confirmed?: boolean;
  /**
   * NE13: the Legende the planner filled for this column in the block „Liste“: what its abbreviations
   * mean. It travels beside the values and never changes them (`legendAnswer` in lv-model reads it).
   */
  legende?: LegendEntry[];
}

export interface Liste extends ConvertedTable {
  kind: 'liste';
  listType: ListType;
  spalten: ListColumn[];
}

export function isListe(value: unknown): value is Liste {
  return typeof value === 'object' && value !== null && (value as { kind?: unknown }).kind === 'liste';
}

/** What the planner set for one column, by its key: overrides the proposal. */
export interface ColumnChoice {
  label?: string;
  type?: ColumnType;
  /** The unit of a number column; empty text removes the unit. */
  einheit?: string;
}

export interface ListeOptions {
  /** Where the rows come from (file name), the Liste's name. */
  name: string;
  listType: ListType;
  /** 0-based row of the (first) heading row; without it the row is found like a room list's. */
  headerRow?: number;
  /** One or two heading rows; two are joined into one name per column. Default 1. */
  headerRows?: 1 | 2;
  /** The planner's choices per column key. */
  columns?: Readonly<Record<string, ColumnChoice>>;
  expectedFields?: ExpectedFields;
}

export interface ListeRead {
  liste: Liste;
  /** 0-based row of the (first) heading row that was used. */
  headerRow: number;
  report: Message[];
}

const YES_NO = /^(ja|nein|j|n|x|yes|no|true|false|wahr|falsch|✓|✗|-)$/i;
// German numbers only, as `cellValue` reads them: „0.01“ is a room number, not a hundredth.
const NUMBER = /^[-+]?(\d{1,3}(\.\d{3})+,\d+|\d+(,\d+)?)$/;

/** The kind the values of a column suggest: all numbers → Zahl, all ja/nein → ja/nein, else Text. */
export function proposeColumnType(values: readonly (string | null)[]): ColumnType {
  const filled = values.map((v) => (v ?? '').trim()).filter((v) => v !== '');
  if (filled.length === 0) return 'text';
  if (filled.every((v) => NUMBER.test(v.replace(/\s/g, '')))) return 'zahl';
  if (filled.every((v) => YES_NO.test(v)) && filled.some((v) => v !== '-')) return 'janein';
  return 'text';
}

/** The heading of a column from one or two heading rows; an empty upper cell takes the one before. */
function headings(rows: readonly (readonly string[])[], at: number, count: 1 | 2, width: number): string[] {
  const upper = rows[at] ?? [];
  if (count === 1) return Array.from({ length: width }, (_, i) => (upper[i] ?? '').trim());
  const lower = rows[at + 1] ?? [];
  let carried = '';
  return Array.from({ length: width }, (_, i) => {
    const top = (upper[i] ?? '').trim();
    const bottom = (lower[i] ?? '').trim();
    if (top !== '') carried = top;
    // An empty upper cell beside a filled one is a merged heading over several columns.
    const head = top !== '' ? top : bottom !== '' ? carried : '';
    if (head === '' || head === bottom) return bottom;
    return bottom === '' ? head : `${head} ${bottom}`;
  });
}

/**
 * Rows of a spreadsheet → Liste. The heading row is found (or given), one or two rows are joined
 * into the column names, a unit is read from the heading (never from the values), each column's
 * kind is proposed from its values, and the planner's choices override the proposal. An empty
 * column without heading is left out and reported; nothing else is dropped or filled in.
 */
export function listeFromRows(rows: readonly (readonly string[])[], options: ListeOptions): ListeRead {
  const report: Message[] = [];
  const count = options.headerRows ?? 1;
  let headerRow = options.headerRow;
  if (headerRow === undefined || headerRow < 0 || headerRow >= rows.length) {
    const found = findHeaderRow(rows, options.expectedFields ? { expectedFields: options.expectedFields } : {});
    headerRow = found.row;
    report.push({ art: 'info', text: found.reason });
  }
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
  const names = headings(rows, headerRow, count, width);
  const dataStart = headerRow + count;
  const body: { cells: (string | null)[]; line: number }[] = [];
  for (let r = dataStart; r < rows.length; r += 1) {
    const row = rows[r] ?? [];
    const cells = Array.from({ length: width }, (_, i) => {
      const t = (row[i] ?? '').trim();
      return t === '' ? null : t;
    });
    if (cells.every((c) => c === null)) continue;
    body.push({ cells, line: r + 1 });
  }
  if (headerRow > 0) {
    report.push({ art: 'info', text: `${headerRow} Zeile${headerRow === 1 ? '' : 'n'} über der Kopfzeile nicht gelesen.` });
  }

  const used = new Set<string>();
  const spalten: ListColumn[] = [];
  const indexes: number[] = [];
  for (let i = 0; i < width; i += 1) {
    const heading = names[i] ?? '';
    const values = body.map((b) => b.cells[i] ?? null);
    if (heading === '' && values.every((v) => v === null)) {
      report.push({ art: 'verworfen', text: `Spalte ${i + 1} ist leer und ohne Überschrift: nicht übernommen.` });
      continue;
    }
    const { label, einheit } = unitFromHeading(heading === '' ? `Spalte ${i + 1}` : heading);
    let key = columnKey(label, `spalte_${i + 1}`);
    for (let n = 2; used.has(key); n += 1) key = `${columnKey(label, `spalte_${i + 1}`)}_${n}`;
    used.add(key);
    const proposed = proposeColumnType(values);
    const choice = options.columns?.[key];
    const type = choice?.type ?? proposed;
    const unit = choice?.einheit !== undefined ? choice.einheit.trim() : einheit;
    const column: ListColumn = {
      key,
      label: choice?.label?.trim() ? choice.label.trim() : label,
      type,
      ...(type === 'zahl' && unit ? { einheit: unit } : {}),
      ...(choice ? { confirmed: true } : {}),
    };
    if (heading === '') report.push({ art: 'unklar', text: `Spalte ${i + 1} hat keine Überschrift: „${column.label}“ genannt.` });
    spalten.push(column);
    indexes.push(i);
  }
  const zeilen = body.map((b) => {
    const row: Record<string, CellValue> = {};
    spalten.forEach((s, n) => {
      row[s.key] = b.cells[indexes[n] as number] ?? null;
    });
    return row;
  });
  const liste: Liste = {
    kind: 'liste',
    listType: options.listType,
    name: options.name,
    spalten,
    zeilen,
    hinweise: [],
    zeilennummern: body.map((b) => b.line),
  };
  report.push(...typeProblems(liste));
  return { liste, headerRow, report };
}

/**
 * The Liste with the legends of its columns (NE13), by column key: each column that has a legend with
 * at least one line carries it (`legende`); a legend of a key the Liste has not is left out. The cells
 * stay exactly as they were.
 */
export function listeWithLegends<T extends Liste>(liste: T, legends: Readonly<Record<string, readonly LegendEntry[]>>): T {
  if (!liste.spalten.some((s) => (legends[s.key]?.length ?? 0) > 0)) return liste;
  return {
    ...liste,
    spalten: liste.spalten.map((s) => {
      const legend = legends[s.key];
      return legend && legend.length > 0 ? { ...s, legende: legend.map((e) => ({ ...e })) } : s;
    }),
  };
}

/** A converted table (an element list, a sheet) as a Liste: every column proposed from its values. */
export function listeFromTable(table: ConvertedTable, listType: ListType): Liste {
  return {
    ...table,
    kind: 'liste',
    listType,
    spalten: table.spalten.map((s) => ({
      ...s,
      type: proposeColumnType(table.zeilen.map((z) => cellText(z[s.key]))),
    })),
  };
}

function cellText(value: CellValue | undefined): string | null {
  if (value === null || value === undefined) return null;
  return typeof value === 'number' ? String(value).replace('.', ',') : value;
}

/** The text of a cell as the file had it (numbers of a converted table in German notation). */
export function listeCell(liste: ConvertedTable, row: number, key: string): string | null {
  return cellText(liste.zeilen[row]?.[key]);
}

/** The Liste as rows of text with its heading row on top, for a reader of plain rows. */
export function listeRows(liste: ConvertedTable): string[][] {
  return [
    liste.spalten.map(headingOf),
    ...liste.zeilen.map((z) => liste.spalten.map((s) => cellText(z[s.key]) ?? '')),
  ];
}

/** The values of one column: each distinct value with its count, and how many cells are empty. */
export function columnValues(
  liste: ConvertedTable,
  key: string,
): { distinct: { value: string; count: number }[]; empty: number } {
  const counts = new Map<string, number>();
  let empty = 0;
  for (const z of liste.zeilen) {
    const v = cellText(z[key]);
    if (v === null) empty += 1;
    else counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return { distinct: [...counts].map(([value, count]) => ({ value, count })), empty };
}

/** A column set to Zahl or ja/nein whose values are not: reported by the column's name. */
export function typeProblems(liste: Liste): Message[] {
  const out: Message[] = [];
  for (const s of liste.spalten) {
    if (s.type === 'text') continue;
    const wrong = liste.zeilen
      .map((z) => cellText(z[s.key]))
      .filter((v): v is string => v !== null && proposeColumnType([v]) !== s.type);
    if (wrong.length === 0) continue;
    const kind = s.type === 'zahl' ? 'Zahl' : 'ja/nein';
    out.push({
      art: 'unklar',
      text: `Spalte „${s.label}“ ist als ${kind} gesetzt, ${wrong.length} Wert${wrong.length === 1 ? ' ist' : 'e sind'} es nicht (z. B. „${wrong[0]}“).`,
    });
  }
  return out;
}

/**
 * The standard columns a reader needs that a Liste lacks, one German sentence each, by name. A
 * column is found when `found` names it; `wantedType` reports a column of the wrong kind.
 */
export function missingColumns(
  liste: Liste,
  wanted: readonly { name: string; found: (label: string) => boolean; type?: ColumnType }[],
): string[] {
  const out: string[] = [];
  for (const w of wanted) {
    const column = liste.spalten.find((s) => w.found(headingOf(s)));
    if (!column) out.push(`In der Liste „${liste.name}“ fehlt die Spalte „${w.name}“.`);
    else if (w.type && column.type !== w.type) {
      const kind = w.type === 'zahl' ? 'Zahl' : w.type === 'janein' ? 'ja/nein' : 'Text';
      out.push(`In der Liste „${liste.name}“ ist die Spalte „${column.label}“ keine ${kind}.`);
    }
  }
  return out;
}
