/**
 * What an own block reads: tables in the converters' one shape (`Tabelle` of
 * `@lv-studio/wandler`), whatever they came from — a list on the wire, a room
 * list, a file the block holds.
 *
 * Headings are read with the converters' functions: the unit comes from the
 * end of the heading (`einheitAusUeberschrift`), never from the values; a cell
 * becomes a number only when it is an unambiguous German number (`zellwert`).
 * An empty cell is `null` — nobody said anything — and stays `null`.
 */
import { normaliseHeader } from '@lv-studio/import';
import type { Room, SourceTable } from '@lv-studio/lv-model';
import {
  unitFromHeading,
  type Column,
  columnKey,
  type ConvertedTable,
  headingOf,
  type CellValue,
  cellValue,
} from '@lv-studio/wandler';

export type { Column as Spalte, ConvertedTable as Tabelle, CellValue as Zellwert };

function unique(key: string, assigned: Set<string>): string {
  let out = key;
  for (let n = 2; assigned.has(out); n += 1) out = `${key}_${n}`;
  assigned.add(out);
  return out;
}

/** A `SourceTable` (header + text rows, as the import and `list` wire carry it) → `Tabelle`. */
export function fromSourceTable(table: SourceTable, name: string): ConvertedTable {
  const assigned = new Set<string>();
  const columns: Column[] = table.header.map((h, i) => {
    const { label, einheit: unit } = unitFromHeading(h || `Spalte ${i + 1}`);
    return {
      key: unique(columnKey(label, `spalte_${i + 1}`), assigned),
      label,
      ...(unit ? { einheit: unit } : {}),
    };
  });
  const rows = table.rows.map((row) => {
    const z: Record<string, CellValue> = {};
    columns.forEach((s, i) => {
      z[s.key] = cellValue(row[i] ?? '');
    });
    return z;
  });
  return {
    name,
    spalten: columns,
    zeilen: rows,
    hinweise: [],
    zeilennummern: table.lines ?? table.rows.map((_, i) => i + 2),
  };
}

/** `Tabelle` → `SourceTable` (for the `list` wire): headings with unit, numbers in German notation. */
export function asSourceTable(t: ConvertedTable): SourceTable {
  return {
    header: t.spalten.map(headingOf),
    rows: t.zeilen.map((z) => t.spalten.map((s) => cellText(z[s.key] ?? null))),
    ...(t.zeilennummern ? { lines: [...t.zeilennummern] } : {}),
  };
}

/** The headings a room list gets as a table — the planner's words, units in brackets. */
export const ROOM_HEADINGS = [
  'Raum-Nr.',
  'Raumbezeichnung',
  'Geschoss',
  'Fläche [m²]',
  'Umfang [m]',
  'Höhe [m]',
  'Belag Boden',
  'Belag Wand',
  'Belag Decke',
  'Sockel',
  'Nutzung',
  'Bemerkung',
] as const;

/**
 * Rooms (the `rooms` wire) → `Tabelle`. An empty finish is `null`, not „":
 * a room list that says nothing about the floor has not said „no floor".
 */
export function roomsAsTable(rooms: readonly Room[], name = 'Raumliste'): ConvertedTable {
  const empty = (s: string): CellValue => (s.trim() === '' ? null : s.trim());
  const keys = [
    'raum_nr',
    'raumbezeichnung',
    'geschoss',
    'flaeche',
    'umfang',
    'hoehe',
    'belag_boden',
    'belag_wand',
    'belag_decke',
    'sockel',
    'nutzung',
    'bemerkung',
  ];
  const columns: Column[] = ROOM_HEADINGS.map((h, i) => {
    const { label, einheit: unit } = unitFromHeading(h);
    return { key: keys[i] as string, label, ...(unit ? { einheit: unit } : {}) };
  });
  const rows = rooms.map((r) => ({
    raum_nr: empty(r.number),
    raumbezeichnung: empty(r.name),
    geschoss: empty(r.storey),
    flaeche: r.floorArea,
    umfang: r.perimeter,
    hoehe: r.height,
    belag_boden: empty(r.finishFloor),
    belag_wand: empty(r.finishWall),
    belag_decke: empty(r.finishCeiling),
    sockel: empty(r.finishSkirting),
    nutzung: empty(r.usage),
    bemerkung: empty(r.note),
  }));
  return { name, spalten: columns, zeilen: rows, hinweise: [] };
}

/** German number text, deterministic (no locale lookup): 1234.5 → „1.234,5". */
export function numericText(n: number): string {
  const negative = n < 0;
  const [whole, rest] = String(Math.abs(n)).split('.');
  const grouped = (whole ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative ? '-' : ''}${grouped}${rest ? `,${rest}` : ''}`;
}

/** A cell as text: numbers in German notation, `null` as „". */
export function cellText(v: CellValue): string {
  if (v === null) return '';
  return typeof v === 'number' ? numericText(v) : v;
}

/** Round a sum to three places (0,1 + 0,2 is 0,3). */
export function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * Find a column by a name the planner wrote: the key, the key of the name, or
 * the heading compared without unit, case and punctuation.
 */
export function findColumn(columns: readonly Column[], name: string): Column | undefined {
  const exact = columns.find((s) => s.key === name);
  if (exact) return exact;
  const key = columnKey(name, '');
  const perKey = key ? columns.find((s) => s.key === key) : undefined;
  if (perKey) return perKey;
  const n = normaliseHeader(name);
  return columns.find((s) => normaliseHeader(s.label) === n);
}
