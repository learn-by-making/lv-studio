import { type XlsxWriteSheet, writeXlsx } from '@lv-studio/datei';
import { germanNumber } from '../quantities/count.js';
import { columnTable, type MarkupColumn } from './columns.js';
import { formulaNumber } from './formula.js';
import { csvField, isQuantityKind, type MarkupRow } from './markup.js';

/**
 * Sums of the markings grouped by LV position (OZ), Raum, Ebene, Betreff or Seite (PW4), what the view
 * „Summen je Position“ shows and hands out. Pure.
 *
 * - Only quantity kinds are summed (`isQuantityKind`: a Radius, a Durchmesser, a Winkel are measured, not summed).
 * - Sums only over equal units: a group whose rows have different units has **no sum**, and the reason names
 *   the units. Units are compared by `sameUnit` (m2 = m², Stk = St …); what it cannot match differs.
 * - A row without a value is counted apart and never as 0; a group whose rows all lack a value has no sum.
 * - A marking without the grouping value (no OZ, no Raum …) goes into a group named so („ohne LV-Position“).
 * - What is summed is the quantity each row counts, or the planner's number or formula column (`of`), with
 *   that column's unit.
 * - With `lv` (LV-Studio: OZ → Kurztext and unit of the open LV, built by the host; the tool alone has none)
 *   a group by OZ says the position's Kurztext and unit, whether the unit differs, or that the LV has no such
 *   OZ. Read only: nothing here writes an LV.
 */

export type GroupBy = 'oz' | 'raum' | 'ebene' | 'betreff' | 'seite';
/**
 * The groupings offered, the first the default: by Betreff, Raum, Ebene or Seite. Not by LV-Position (OZ) for now
 * (PF, 13 Dec 2026: the OZ shift during a takeoff, so a marking carries none); `oz` and the LV's columns stay here,
 * pure and tested, for when it comes back.
 */
export const GROUP_BYS: readonly GroupBy[] = ['betreff', 'raum', 'ebene', 'seite'];
export const GROUP_WORD: Record<GroupBy, string> = { oz: 'LV-Position', raum: 'Raum', ebene: 'Ebene', betreff: 'Betreff', seite: 'Seite' };

/** A position of the open LV as the sums need it: its Kurztext and unit. */
export interface LvPosition {
  kurztext: string;
  einheit: string;
}

/** The open LV's positions by OZ (handed in by LV-Studio; the tool alone has none). */
export type LvLookup = ReadonlyMap<string, LvPosition>;

/** What a group by OZ found in the open LV. */
export interface LvMatch {
  /** Whether the open LV has the OZ. */
  gefunden: boolean;
  kurztext: string;
  einheit: string;
  /** The unit of the measurements differs from the position's, they are mixed, or the OZ is not in the LV: in words; else `null`. */
  hinweis: string | null;
}

export interface GroupSum {
  /** The grouping value as given (`''`: the markings without one). */
  schluessel: string;
  /** The group's name: the value („01.02.0010“, „Seite 3“), or „ohne LV-Position“. */
  name: string;
  /** The one unit of the group's rows, or `null` when they are mixed. */
  einheit: string | null;
  /** Every unit the group's rows have (equal spellings once, in the order they appear). */
  einheiten: string[];
  /** The sum, or `null`: mixed units, or no row with a value (the reason in `grund`). */
  menge: number | null;
  /** How many measurements the group has. */
  messungen: number;
  /** How many of them have no value (counted apart, never as 0). */
  ohneWert: number;
  /** The sum in words: „Summe aus 3 Messungen: 12,4 + 8,2 + 4 = 24,60 m“. */
  formel: string;
  /** Why there is no sum, or `null`. */
  grund: string | null;
  /** Grouped by OZ with an LV at hand: what the LV says; else `null`. */
  lv: LvMatch | null;
}

export interface GroupSumOptions {
  /** The planner's columns (needed when `of` names one). */
  columns?: readonly MarkupColumn[];
  /** Sum a number or formula column (its id) instead of the quantity of each row. */
  of?: string | null;
  /** The open LV's positions by OZ (LV-Studio only). */
  lv?: LvLookup;
}

/** A unit in one spelling for comparing: case and spaces ignored, m2 = m², m3 = m³, Stk/Stck/Stück = St. */
export function normalUnit(unit: string): string {
  const u = unit.replace(/\s+/g, '').toLocaleLowerCase('de-DE');
  if (u === 'm2') return 'm²';
  if (u === 'm3') return 'm³';
  if (u === 'st' || u === 'stk' || u === 'stck' || u === 'stück') return 'st';
  return u;
}

/** Whether two units are the same after `normalUnit`; anything it cannot match counts as different. */
export const sameUnit = (a: string, b: string): boolean => normalUnit(a) === normalUnit(b);

const keyOf = (z: MarkupRow, by: GroupBy): string => (by === 'seite' ? String(z.seite) : by === 'betreff' ? z.bezeichnung.trim() : z[by].trim());
const nameOf = (key: string, by: GroupBy): string => (key === '' ? `ohne ${GROUP_WORD[by]}` : by === 'seite' ? `Seite ${key}` : key);
const amount = (v: number, unit: string): string => `${normalUnit(unit) === 'st' && Number.isInteger(v) ? germanNumber(v, 0) : germanNumber(v, 2)}${unit ? ` ${unit}` : ''}`;
const measurements = (n: number): string => (n === 1 ? '1 Messung' : `${n} Messungen`);

/** The sums per group, the groups in order (numbers as numbers, „ohne …“ last). */
export function groupSums(rows: readonly MarkupRow[], by: GroupBy, options: GroupSumOptions = {}): GroupSum[] {
  const columns = options.columns ?? [];
  const column = options.of ? columns.find((c) => c.id === options.of && (c.art === 'zahl' || c.art === 'formel')) : undefined;
  const counted = rows.filter((z) => isQuantityKind(z.art));
  const cells = column ? columnTable(counted, columns) : [];
  const at = column ? columns.indexOf(column) : -1;
  const groups = new Map<string, { value: number | null; unit: string }[]>();
  counted.forEach((z, i) => {
    const cell = cells[i]?.[at];
    const entry = column ? { value: typeof cell?.wert === 'number' ? cell.wert : null, unit: column.einheit?.trim() ?? '' } : { value: z.wert, unit: z.einheit };
    const key = keyOf(z, by);
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  });
  const order = [...groups.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b, 'de-DE', { numeric: true })));
  return order.map((key) => {
    const list = groups.get(key) as { value: number | null; unit: string }[];
    const units: string[] = [];
    for (const e of list) if (!units.some((u) => sameUnit(u, e.unit))) units.push(e.unit);
    const valued = list.filter((e) => e.value !== null).map((e) => e.value as number);
    const ohneWert = list.length - valued.length;
    const unit = units.length === 1 ? (units[0] as string) : null;
    const apart = ohneWert > 0 ? `; ${measurements(ohneWert)} ohne Wert nicht mitgezählt` : '';
    let menge: number | null = null;
    let grund: string | null = null;
    let formel = '';
    if (unit === null) grund = `Einheiten gemischt (${units.map((u) => u || 'ohne Einheit').join(', ')}): keine Summe. Addiert werden nur gleiche Einheiten.`;
    else if (valued.length === 0) grund = `Keine der ${measurements(list.length)} hat einen Wert: keine Summe.`;
    else {
      menge = valued.reduce((s, v) => s + v, 0);
      formel = `Summe aus ${measurements(valued.length)}: ${valued.map(formulaNumber).join(' + ')} = ${amount(menge, unit)}${apart}`;
    }
    return { schluessel: key, name: nameOf(key, by), einheit: unit, einheiten: units, menge, messungen: list.length, ohneWert, formel, grund, lv: by === 'oz' && options.lv && key !== '' ? lvMatch(key, unit, units, options.lv) : null };
  });
}

function lvMatch(oz: string, unit: string | null, units: readonly string[], lv: LvLookup): LvMatch {
  const p = lv.get(oz);
  if (!p) return { gefunden: false, kurztext: '', einheit: '', hinweis: `Die OZ ${oz} steht nicht im offenen LV.` };
  const said = (u: string) => u || 'ohne Einheit';
  let hinweis: string | null = null;
  if (unit === null) hinweis = `Einheiten der Messungen gemischt (${units.map(said).join(', ')}); die Position hat ${said(p.einheit)}.`;
  else if (!sameUnit(unit, p.einheit)) hinweis = `Einheit der Messung ${said(unit)}, Einheit der Position ${said(p.einheit)}: weicht ab.`;
  return { gefunden: true, kurztext: p.kurztext, einheit: p.einheit, hinweis };
}

/** A group's sum in words with its unit („24,60 m“, „3 St“); `null` when it has none. */
export const groupSumText = (g: Pick<GroupSum, 'menge' | 'einheit'>): string | null => (g.menge === null || g.einheit === null ? null : amount(g.menge, g.einheit));

const sumHeader = (by: GroupBy, withLv: boolean): string[] => [
  GROUP_WORD[by],
  ...(withLv ? ['Kurztext', 'Einheit im LV'] : []),
  'Menge',
  'Einheit',
  'Messungen',
  'davon ohne Wert',
  ...(withLv ? ['Hinweis LV'] : []),
  'Rechenweg',
  'Warum keine Summe',
];

function sumCells(g: GroupSum, withLv: boolean, value: (v: number) => string | number): (string | number | null)[] {
  return [
    g.name,
    ...(withLv ? [g.lv?.kurztext ?? '', g.lv?.einheit ?? ''] : []),
    g.menge === null ? null : value(g.menge),
    g.einheit ?? g.einheiten.join(', '),
    g.messungen,
    g.ohneWert,
    ...(withLv ? [g.lv?.hinweis ?? ''] : []),
    g.formel,
    g.grund ?? '',
  ];
}

/** Whether the sums carry the LV's columns: grouped by OZ with an LV at hand. */
const lvShown = (by: GroupBy, lv: boolean): boolean => by === 'oz' && lv;

/**
 * „Summen je Position“ as an Excel workbook: one sheet „Summen“ with the group, (with an LV) Kurztext and the
 * position's unit, the sum, its unit, the number of measurements, how many lack a value, the Rechenweg and why
 * there is no sum. A missing sum stays empty.
 */
export function groupSumsXlsx(sums: readonly GroupSum[], by: GroupBy, fileName: string, of: string, lv = false): Uint8Array {
  const withLv = lvShown(by, lv);
  const sheet: XlsxWriteSheet = {
    name: 'Summen',
    zeilen: [[`Summen je ${GROUP_WORD[by]} aus ${fileName}, summiert: ${of}`], sumHeader(by, withLv), ...sums.map((g) => sumCells(g, withLv, (v) => Math.round(v * 1000) / 1000))],
    kopfzeile: 2,
  };
  return writeXlsx([sheet]);
}

/** The same as CSV (semicolon, decimal comma, UTF-8 with BOM, as the list). */
export function groupSumsCsv(sums: readonly GroupSum[], by: GroupBy, lv = false): string {
  const withLv = lvShown(by, lv);
  const field = (v: string | number | null) => (v === null ? '' : csvField(typeof v === 'number' ? String(v) : v));
  const rows = sums.map((g) => sumCells(g, withLv, (v) => germanNumber(v, 3)).map(field).join(';'));
  return `﻿${[sumHeader(by, withLv).map(csvField).join(';'), ...rows].join('\r\n')}\r\n`;
}

/** What a sum can be taken of: the quantity of each row, or a number or formula column (by id), with its name. */
export function sumSources(columns: readonly MarkupColumn[]): { id: string | null; name: string }[] {
  return [{ id: null, name: 'Menge' }, ...columns.filter((c) => c.art === 'zahl' || c.art === 'formel').map((c) => ({ id: c.id, name: c.name }))];
}
