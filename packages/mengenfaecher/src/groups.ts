import { fmt, parseDe, round2, type SourceTable } from '@lv-studio/lv-model';
import type { ConfirmableValue, PositionProposal, ProposalResult, Warning } from '@lv-studio/module-api';
import { guessColumns, labelOf, unitOf } from './columns.js';
import { thicknessFrom } from './factors.js';

/**
 * The Mengenfächer in groups (B5.24, 13 Dec 2026): the planner's own quantities over a table.
 *
 * A **group** is one quantity („Menge“): a name, the column of the table that holds the number, its
 * billing unit and the columns it is filtered by („Filter nach“). A **filter** is one value of such a
 * column and yields one position. Nothing is fixed: groups are added and removed, the ones a table
 * suggests (`suggestGroups`) are only a start.
 *
 * - **Two filter columns combine** (13 Dec 2026): with „Bezeichnung“ and „Geschoss“ the position
 *   is „STB-Wand 25, KG“ — one position per pair of filter values that occurs in the rows.
 * - **One filter column may divide the quantity between several columns** (`FilterColumn.columns` with
 *   more than one entry): the two faces of a wall, specified in „Schalqualität innen“ and „außen“. Each
 *   row's quantity goes to each column by its share (equal until the planner says otherwise, a
 *   placeholder that is said, never hidden), and the value in that column is the filter. This is the
 *   division („parts“) of the earlier component mapping, kept reachable.
 * - **A factor** (Dicke in m, for concrete in m³ from an area in m²) is per value of the group's first
 *   filter column; read out of the value by `thicknessFrom()` as a proposal (`vorbelegt`, unconfirmed),
 *   never invented. No factor, no quantity: the position stays „Menge fehlt“ and says why.
 * - **What no filter takes is not lost**: it is kept as the group's rest („ohne Filter“), counted and
 *   reported, with the values that would take it.
 * - **Missing is never zero**: an empty quantity cell leaves its row out of the sum, named; a position
 *   whose rows all lack it, or a group whose quantity column the table does not have, has no quantity.
 *
 * Everything here is pure; the block's config holds the groups, `packages/app-state` reads and writes it.
 */

/** One „Filter nach“ of a group: a column (or several between which the quantity is divided) and its filters. */
export interface FilterColumn {
  /** The column whose value is the filter; several: the quantity is divided between them, each a part. */
  columns: string[];
  /** The filters: values of the column(s), as the table spells them, in the planner's order. */
  values: string[];
  /** With several columns: each one's share of the quantity, summing to 1. Absent: equal parts (a placeholder). */
  shares?: number[];
  /** With several columns: the planner stands behind the division. */
  confirmed?: boolean;
}

/** A factor's name and unit: „Dicke“ in „m“. */
export interface GroupFactor {
  label: string;
  unit: string;
}

/** The factor of one value of the first filter column (`''`: the group has no filter column). */
export interface FactorValue {
  value: string;
  factor: ConfirmableValue;
  /** What the reader understood, for the planner to judge: „„25“ ohne Einheit, als 25 cm gelesen“. */
  reading: string;
}

/** One quantity of the Mengenfächer. */
export interface QuantityGroup {
  /** Stable within the block: the key of its positions. */
  id: string;
  /** What its positions are called: „Beton“, „Eckanschlüsse“. */
  name: string;
  /** The column that holds the number. */
  quantity: string;
  /** The billing unit; empty: not said yet (the group makes no position then). */
  unit: string;
  /** „Filter nach“: none (one position), one, or several that combine. */
  by: FilterColumn[];
  /** A factor the quantity is multiplied by, per value of the first filter column. */
  factor?: GroupFactor;
  factors?: FactorValue[];
}

/* ---------------------------------------------------------------- the table */

/** The columns whose values are numbers (quantities by their data), in the table's order. */
export function numberColumns(table: SourceTable): string[] {
  return guessColumns(table)
    .filter((g) => g.role === 'menge')
    .map((g) => g.column);
}

/** The column that names a row (the first identity column), or `''`. */
export function idColumn(table: SourceTable): string {
  return guessColumns(table).find((g) => g.role === 'kennzeichen')?.column ?? '';
}

/** The columns a filter may be taken from: every column that is not a number column. */
export function filterableColumns(table: SourceTable): string[] {
  const numbers = new Set(numberColumns(table));
  return table.header.filter((h) => h.trim() !== '' && !numbers.has(h));
}

const same = (a: string, b: string) => a.trim().toLocaleLowerCase('de') === b.trim().toLocaleLowerCase('de');

function cell(table: SourceTable, row: readonly string[], column: string): string {
  const at = table.header.indexOf(column);
  return at < 0 ? '' : (row[at] ?? '').trim();
}

/** The rows that carry anything at all; an empty line of a spreadsheet is no component. */
function rowsOf(table: SourceTable): { row: readonly string[]; index: number }[] {
  return table.rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => row.some((c) => (c ?? '').trim() !== ''));
}

/** Where a typed value occurs: per column of the table (number columns left out), how often, and as spelled. */
export function whereValue(
  table: SourceTable,
  typed: string,
): { column: string; count: number; value: string }[] {
  const wanted = typed.trim();
  if (wanted === '') return [];
  const out: { column: string; count: number; value: string }[] = [];
  for (const column of filterableColumns(table)) {
    let count = 0;
    let spelled = '';
    for (const { row } of rowsOf(table)) {
      const v = cell(table, row, column);
      if (v !== '' && same(v, wanted)) {
        count += 1;
        if (spelled === '') spelled = v;
      }
    }
    if (count > 0) out.push({ column, count, value: spelled });
  }
  return out;
}

/** The distinct values of a column with their counts, in the order they first occur. */
export function valuesOf(table: SourceTable, column: string): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { row } of rowsOf(table)) {
    const v = cell(table, row, column);
    if (v !== '') counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return [...counts].map(([value, count]) => ({ value, count }));
}

/* ---------------------------------------------------------------- groups */

/** A group's id not yet used among `taken`, from its name. */
export function groupId(name: string, taken: readonly string[]): string {
  const base =
    name
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'menge';
  let id = base;
  for (let n = 2; taken.includes(id); n += 1) id = `${base}-${n}`;
  return id;
}

/** A new group of one quantity column: named by its heading without the unit, the unit from the heading. */
export function groupOf(column: string, name: string, taken: readonly string[]): QuantityGroup {
  const shown = name.trim() === '' ? labelOf(column) : name.trim();
  return { id: groupId(shown, taken), name: shown, quantity: column, unit: unitOf(column) ?? '', by: [] };
}

/** The proposed factor of one value: read out of it, `vorbelegt`, never confirmed. */
function proposedFactor(value: string, factor: GroupFactor): FactorValue {
  const read = thicknessFrom(value);
  return {
    value,
    factor: { label: factor.label, value: read?.value ?? null, unit: factor.unit, source: 'vorbelegt', confirmed: false },
    reading: read ? read.reading : 'nichts gelesen',
  };
}

/**
 * What a table suggests, as a start the planner changes: one group per number column with a unit in
 * its heading (each one position, unfiltered), and, where an area column (m²) and a column whose values
 * name thicknesses exist, „Beton“ in m³ from the area times the thickness, filtered by those values —
 * only the values a thickness was read from; the rest stays „ohne Filter“. That is what the block
 * offered before its groups: the mapping of its columns and „Beton aus …“ by the first property.
 */
export function suggestGroups(table: SourceTable): QuantityGroup[] {
  const guesses = guessColumns(table);
  const quantities = guesses.filter((g) => g.role === 'menge' && g.unit !== null);
  const groups: QuantityGroup[] = [];
  const area = quantities.find((g) => g.unit === 'm²');
  const designation = guesses.find(
    (g) => g.role === 'eigenschaft' && valuesOf(table, g.column).some((v) => thicknessFrom(v.value) !== null),
  );
  if (area && designation) {
    const factor: GroupFactor = { label: 'Dicke', unit: 'm' };
    const read = valuesOf(table, designation.column).filter((v) => thicknessFrom(v.value) !== null);
    groups.push({
      id: 'beton',
      name: 'Beton',
      quantity: area.column,
      unit: 'm³',
      by: [{ columns: [designation.column], values: read.map((v) => v.value) }],
      factor,
      factors: read.map((v) => proposedFactor(v.value, factor)),
    });
  }
  for (const q of quantities) {
    groups.push(groupOf(q.column, '', groups.map((g) => g.id)));
  }
  return groups;
}

/* ------------------------------------------------------- changing a group */

/**
 * Add a typed value as a filter of a group: the program finds in which of the group's filter columns
 * it occurs and takes the table's spelling. A value in no filter column is refused with where it occurs.
 */
export function addFilter(
  group: QuantityGroup,
  table: SourceTable,
  typed: string,
): { group: QuantityGroup; column: string; value: string } | { why: string } {
  const found = whereValue(table, typed);
  if (typed.trim() === '') return { why: 'Kein Wert eingegeben.' };
  if (found.length === 0) return { why: `„${typed.trim()}“ steht in keiner Spalte.` };
  const index = group.by.findIndex((f) => f.columns.some((c) => found.some((x) => x.column === c)));
  if (index < 0) {
    return {
      why: `„${typed.trim()}“ steht in ${found.map((x) => `„${x.column}“`).join(', ')}, nicht in einer Filterspalte von „${group.name}“.`,
    };
  }
  const entry = group.by[index] as FilterColumn;
  const hit = found.find((x) => entry.columns.includes(x.column)) as { column: string; value: string };
  if (entry.values.some((v) => same(v, hit.value))) return { group, column: hit.column, value: hit.value };
  const by = group.by.map((f, i) => (i === index ? { ...f, values: [...f.values, hit.value] } : f));
  const factors =
    group.factor && index === 0 && !(group.factors ?? []).some((f) => f.value === hit.value)
      ? [...(group.factors ?? []), proposedFactor(hit.value, group.factor)]
      : group.factors;
  return { group: { ...group, by, ...(factors ? { factors } : {}) }, column: hit.column, value: hit.value };
}

/** Remove one filter (a value of the `index`-th filter column). Its factor goes with it. */
export function removeFilter(group: QuantityGroup, index: number, value: string): QuantityGroup {
  const by = group.by.map((f, i) => (i === index ? { ...f, values: f.values.filter((v) => v !== value) } : f));
  const factors = index === 0 && group.factors ? group.factors.filter((f) => f.value !== value) : group.factors;
  return { ...group, by, ...(factors ? { factors } : {}) };
}

/** Another filter column: with one already there, the two combine. A column already filtered is not added twice. */
export function addFilterColumn(group: QuantityGroup, column: string): QuantityGroup {
  if (group.by.some((f) => f.columns.includes(column))) return group;
  return { ...group, by: [...group.by, { columns: [column], values: [] }] };
}

/**
 * Divide the quantity of the `index`-th filter column with another column (the other face): each row's
 * quantity goes in equal parts to each column, a placeholder until confirmed.
 */
export function addPartColumn(group: QuantityGroup, index: number, column: string): QuantityGroup {
  if (group.by.some((f) => f.columns.includes(column))) return group;
  return {
    ...group,
    by: group.by.map((f, i) => {
      if (i !== index) return f;
      const { shares: _, ...rest } = f;
      return { ...rest, columns: [...f.columns, column], confirmed: false };
    }),
  };
}

/** Take a filter column away with its filters (and, the first one, the factors of its values). */
export function removeFilterColumn(group: QuantityGroup, index: number): QuantityGroup {
  const by = group.by.filter((_, i) => i !== index);
  if (index !== 0 || !group.factor) return { ...group, by };
  const first = by[0];
  return {
    ...group,
    by,
    factors: first ? first.values.map((v) => proposedFactor(v, group.factor as GroupFactor)) : [proposedFactor('', group.factor)],
  };
}

/** Give a group a factor („Dicke“, „m“), proposed for each value of its first filter column; `null` takes it away. */
export function setGroupFactor(group: QuantityGroup, factor: GroupFactor | null): QuantityGroup {
  const { factor: _, factors: __, ...rest } = group;
  if (!factor || factor.label.trim() === '') return rest;
  const first = group.by[0];
  const values = first ? first.values : [''];
  return { ...rest, factor, factors: values.map((v) => proposedFactor(v, factor)) };
}

/** The planner's factor for one value: hers now (`planer`), to be confirmed again; `null` empties it. */
export function setFactorValue(group: QuantityGroup, value: string, factor: number | null): QuantityGroup {
  if (!group.factor) return group;
  const entry = (group.factors ?? []).find((f) => f.value === value) ?? proposedFactor(value, group.factor);
  const next: FactorValue = {
    ...entry,
    factor: { ...entry.factor, value: factor, source: 'planer', confirmed: false },
    reading: factor === null ? 'leer' : 'von Hand',
  };
  const others = (group.factors ?? []).filter((f) => f.value !== value);
  return { ...group, factors: [...others, next] };
}

/**
 * The planner stands behind the group: every factor that has a value, and every division. An empty
 * factor stays empty and unconfirmed: a confirmed blank would claim a decision nobody made.
 */
export function confirmGroup(group: QuantityGroup): QuantityGroup {
  return {
    ...group,
    by: group.by.map((f) => (f.columns.length > 1 ? { ...f, confirmed: true } : f)),
    ...(group.factors
      ? {
          factors: group.factors.map((f) =>
            f.factor.value === null ? f : { ...f, factor: { ...f.factor, confirmed: true } },
          ),
        }
      : {}),
  };
}

/** Whether something of the group still waits for the planner's word: an unconfirmed factor or division. */
export function groupToConfirm(group: QuantityGroup): boolean {
  return (
    group.by.some((f) => f.columns.length > 1 && f.confirmed !== true) ||
    (group.factors ?? []).some((f) => f.factor.value !== null && !f.factor.confirmed)
  );
}

/* ---------------------------------------------------------------- the fan */

/** One piece of a row: its share of the quantity and the filter values it carries. */
interface Piece {
  combo: string[];
  /** Per filter column: the column the value came from (one of its `columns`). */
  from: string[];
  share: number;
}

function sharesOf(f: FilterColumn): number[] {
  const n = f.columns.length;
  if (f.shares && f.shares.length === n && f.shares.every((s) => Number.isFinite(s) && s >= 0)) return f.shares;
  return f.columns.map(() => 1 / n);
}

function piecesOf(table: SourceTable, row: readonly string[], by: readonly FilterColumn[]): Piece[] {
  let pieces: Piece[] = [{ combo: [], from: [], share: 1 }];
  for (const f of by) {
    const shares = sharesOf(f);
    const next: Piece[] = [];
    for (const p of pieces) {
      f.columns.forEach((column, i) => {
        next.push({
          combo: [...p.combo, cell(table, row, column)],
          from: [...p.from, column],
          share: p.share * (shares[i] ?? 0),
        });
      });
    }
    pieces = next;
  }
  return pieces;
}

/** One position of a group as the fan makes it. */
export interface FanPosition {
  /** The filter values, one per filter column (empty without filter columns). */
  combo: string[];
  /** The rows it takes, by index in the table. */
  rows: number[];
  /** Rows whose quantity cell is empty: left out of the sum, named. */
  missingRows: number[];
  /** The sum; `null`: no quantity (no factor, no quantity column, or every row empty). */
  quantity: number | null;
  /** The factor it is multiplied by, when the group has one and it is set. */
  factor: number | null;
  /** Why the quantity is missing, in words; `null` when it is there. */
  why: string | null;
  /** Per filter column, the columns its values came from (a divided one names both faces). */
  columns: string[][];
}

/** What no filter takes, kept: its rows, the sum before any factor, and the values that would take it. */
export interface FanRest {
  rows: number[];
  quantity: number | null;
  /** Per filter column: the values not yet a filter, with how many pieces carry them. */
  values: { index: number; value: string; count: number }[];
}

export interface GroupFan {
  group: QuantityGroup;
  /** The quantity column is not in the table. */
  noColumn: boolean;
  positions: FanPosition[];
  rest: FanRest;
}

/** A position's part of its key: its filter values in the order of the filter columns. */
const keyOf = (combo: readonly string[]) => combo.join('|');

/** The factor set for a value of the first filter column, or `null`. */
export function factorOf(group: QuantityGroup, value: string): number | null {
  return (group.factors ?? []).find((f) => f.value === value)?.factor.value ?? null;
}

/** A group over a table: one position per filter (or combination of filters), and the rest. */
export function fanOut(table: SourceTable, group: QuantityGroup): GroupFan {
  const noColumn = !table.header.includes(group.quantity);
  const buckets = new Map<string, { combo: string[]; rows: Set<number>; missing: Set<number>; sum: number; any: boolean; columns: Set<string>[] }>();
  const rest = { rows: new Set<number>(), sum: 0, any: false, values: new Map<string, { index: number; value: string; count: number }>() };

  for (const { row, index } of rowsOf(table)) {
    const raw = noColumn ? null : parseDe(cell(table, row, group.quantity));
    for (const piece of piecesOf(table, row, group.by)) {
      const taken = piece.combo.every((v, i) => v !== '' && (group.by[i] as FilterColumn).values.includes(v));
      if (!taken) {
        rest.rows.add(index);
        if (raw !== null) {
          rest.sum += raw * piece.share;
          rest.any = true;
        }
        piece.combo.forEach((v, i) => {
          if ((group.by[i] as FilterColumn).values.includes(v)) return;
          const k = `${i}\u0001${v}`;
          const known = rest.values.get(k);
          rest.values.set(k, { index: i, value: v, count: (known?.count ?? 0) + 1 });
        });
        continue;
      }
      const key = keyOf(piece.combo);
      const bucket =
        buckets.get(key) ??
        { combo: piece.combo, rows: new Set<number>(), missing: new Set<number>(), sum: 0, any: false, columns: group.by.map(() => new Set<string>()) };
      bucket.rows.add(index);
      piece.from.forEach((c, i) => {
        bucket.columns[i]?.add(c);
      });
      if (raw === null) bucket.missing.add(index);
      else {
        bucket.sum += raw * piece.share;
        bucket.any = true;
      }
      buckets.set(key, bucket);
    }
  }

  // Without filter columns the group is one position, even over no row with a number.
  if (group.by.length === 0 && buckets.size === 0) {
    buckets.set('', { combo: [], rows: new Set(), missing: new Set(), sum: 0, any: false, columns: [] });
  }

  // In the planner's order: the first filter column's values first, then the next one's.
  const rank = (combo: readonly string[]) =>
    combo.map((v, i) => (group.by[i] as FilterColumn).values.indexOf(v));
  const ordered = [...buckets.values()].sort((a, b) => {
    const ra = rank(a.combo);
    const rb = rank(b.combo);
    for (let i = 0; i < ra.length; i += 1) if ((ra[i] ?? 0) !== (rb[i] ?? 0)) return (ra[i] ?? 0) - (rb[i] ?? 0);
    return 0;
  });

  const positions = ordered.map((b): FanPosition => {
    const factorValue = group.factor ? factorOf(group, b.combo[0] ?? '') : null;
    let why: string | null = null;
    if (noColumn) why = `Spalte „${group.quantity}“ fehlt in der Tabelle`;
    else if (!b.any) why = b.rows.size === 0 ? 'keine Zeile' : `„${group.quantity}“ ist in keiner Zeile ausgefüllt`;
    else if (group.factor && factorValue === null)
      why = `${group.factor.label} für „${b.combo[0] || group.name}“ fehlt`;
    const quantity = why === null ? round2(b.sum * (factorValue ?? 1)) : null;
    return {
      combo: b.combo,
      rows: [...b.rows],
      missingRows: [...b.missing],
      quantity,
      factor: factorValue,
      why,
      columns: b.columns.map((s) => [...s]),
    };
  });

  return {
    group,
    noColumn,
    positions,
    rest: {
      rows: [...rest.rows],
      quantity: rest.any ? round2(rest.sum) : null,
      values: [...rest.values.values()],
    },
  };
}

/* ---------------------------------------------------------------- proposals */

/** The short text of a position: the group's name and its filter values. */
export function positionName(group: QuantityGroup, combo: readonly string[]): string {
  const values = combo.filter((v) => v !== '');
  return values.length === 0 ? group.name : `${group.name} ${values.join(', ')}`;
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

const FACTOR = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 6 });

/** The row's name in a breakdown: its identity column, else its line. */
function rowName(table: SourceTable, id: string, index: number): string {
  const row = table.rows[index] ?? [];
  const own = id === '' ? '' : cell(table, row, id);
  return own === '' ? `Zeile ${index + 1}` : own;
}

export interface FanSettings {
  /** The start of every key: the block and its id, so two Mengenfächer never meet in one LV. */
  keyPrefix?: string;
  titleKey?: string;
  titleName?: string;
}

/**
 * The positions of all groups over one table, as one result for the LV.
 *
 * A position without a quantity is still proposed („Menge fehlt“) with why; what no filter takes is
 * reported, never dropped quietly; a group without a unit makes no position and says so.
 */
export function quantityFanPositions(
  table: SourceTable,
  groups: readonly QuantityGroup[],
  settings: FanSettings = {},
): ProposalResult {
  const keyPrefix = settings.keyPrefix ?? 'mengenfaecher';
  const titleKey = settings.titleKey ?? '01';
  const titleName = settings.titleName ?? 'Bauteile';
  const warnings: Warning[] = [];
  const proposals: PositionProposal[] = [];
  const id = idColumn(table);
  const texts = filterableColumns(table).filter((c) => c !== id);
  let numbered = 0;

  if (rowsOf(table).length === 0) {
    warnings.push({ kind: 'leer', text: 'Die Liste enthält keine Zeilen', hint: 'Ohne Zeilen entstehen keine Positionen.' });
    return { titles: [], proposals, warnings };
  }

  for (const group of groups) {
    if (group.unit.trim() === '') {
      warnings.push({
        kind: 'einheit',
        text: `„${group.name}“ hat keine Einheit`,
        hint: 'Ohne Einheit lässt sich die Menge nicht abrechnen; die Gruppe ergibt keine Position, bis eine Einheit eingetragen ist.',
      });
      continue;
    }
    const fan = fanOut(table, group);
    if (fan.noColumn) {
      warnings.push({
        kind: 'spalteFehlt',
        text: `„${group.name}“: Spalte „${group.quantity}“ fehlt in der Tabelle`,
        hint: 'Die Menge bleibt „fehlt“, bis die Tabelle eine Spalte mit der Menge hat oder eine andere gewählt ist.',
      });
    }
    for (const f of group.by) {
      if (f.columns.length > 1 && f.confirmed !== true) {
        const shares = sharesOf(f);
        warnings.push({
          kind: 'aufteilung',
          text: `„${group.name}“ wird auf ${f.columns.length} Teile verteilt — vom Planer zu bestätigen`,
          hint: f.shares
            ? `Anteile ${shares.map((s) => fmt(round2(s * 100))).join(' / ')} %. Die Aufteilung steht im Rechenweg jeder Position.`
            : 'Gleichmäßig geteilt, weil niemand etwas anderes gesagt hat. Bei ungleichen Teilen stimmt das nicht.',
        });
      }
    }
    if (group.factor) {
      const unconfirmed = (group.factors ?? []).filter(
        (f) => f.factor.value !== null && !f.factor.confirmed && fan.positions.some((p) => (p.combo[0] ?? '') === f.value),
      );
      if (unconfirmed.length > 0) {
        warnings.push({
          kind: 'faktorUnbestaetigt',
          text: `${group.name}: ${unconfirmed.length} ${group.factor.label}-Wert(e) noch nicht bestätigt`,
          hint: `Aus dem Wert gelesen: ${unconfirmed
            .slice(0, 4)
            .map((f) => `${f.value} → ${f.reading}`)
            .join('; ')}.`,
        });
      }
    }
    if (fan.rest.rows.length > 0) {
      warnings.push({
        kind: 'ohneFilter',
        text: `${group.name}: ${fan.rest.rows.length} Zeile(n) ohne Filter`,
        hint: `Keine Position nimmt sie; Werte: ${fan.rest.values
          .slice(0, 6)
          .map((v) => v.value || 'leer')
          .join(', ')}.`,
      });
    }

    for (const p of fan.positions) {
      numbered += 1;
      const members = p.rows;
      const skipped = p.missingRows.map((r) => `${rowName(table, id, r)} („${group.quantity}“ fehlt)`);
      if (p.why) skipped.push(p.why);
      const filterLines = group.by.map((f, i) => {
        const value = p.combo[i] ?? '';
        const from = p.columns[i] ?? f.columns;
        return `${from.join(' / ')}: ${value}`;
      });
      const shared = texts
        .filter((c) => !group.by.some((f) => f.columns.includes(c)))
        .map((c) => {
          const values = new Set(members.map((r) => cell(table, table.rows[r] ?? [], c)));
          const [only] = [...values];
          return values.size === 1 && only ? `${c}: ${only}` : '';
        })
        .filter((line) => line !== '');
      const divided = group.by.filter((f) => f.columns.length > 1);
      const shareText = divided
        .map((f) =>
          f.shares
            ? ` × Anteil ${sharesOf(f).map((s) => fmt(round2(s * 100))).join(' / ')} %`
            : ` ÷ ${f.columns.length} (gleichmäßig${f.confirmed ? '' : ', vom Planer zu bestätigen'})`,
        )
        .join('');
      const factorText =
        group.factor && p.factor !== null
          ? ` × ${group.factor.label} ${FACTOR.format(p.factor)} ${group.factor.unit}${p.combo[0] ? ` (aus „${p.combo[0]}“)` : ''}`
          : '';
      const pieceQuantity = (r: number): number => {
        const raw = parseDe(cell(table, table.rows[r] ?? [], group.quantity)) ?? 0;
        const pieces = piecesOf(table, table.rows[r] ?? [], group.by).filter((x) => keyOf(x.combo) === keyOf(p.combo));
        return round2(pieces.reduce((sum, x) => sum + raw * x.share, 0) * (p.factor ?? 1));
      };
      proposals.push({
        key: `${keyPrefix}:${group.id}:${keyOf(p.combo)}`,
        titleKey,
        titleName,
        positionNumber: pad(numbered * 10, 4),
        unit: group.unit,
        shortText: positionName(group, p.combo),
        longText: [...filterLines, ...shared].join('\n'),
        quantity: p.quantity ?? 0,
        ...(p.quantity === null ? { mengeFehlt: true } : {}),
        unitPrice: null,
        contributions:
          p.quantity === null
            ? []
            : members
                .filter((r) => !p.missingRows.includes(r))
                .map((r) => {
                  const q = pieceQuantity(r);
                  return {
                    subjectKind: 'einbau' as const,
                    roomId: rowName(table, id, r),
                    roomName: positionName(group, p.combo),
                    storey: '',
                    floorArea: null,
                    perimeter: null,
                    height: null,
                    effectiveHeight: null,
                    base: q,
                    deduction: 0,
                    quantity: q,
                  };
                }),
        skipped,
        formula: `${group.name} = Spalte „${group.quantity}“${shareText}${factorText}`,
      });
    }
  }

  return {
    titles: proposals.length > 0 ? [{ key: titleKey, name: titleName }] : [],
    proposals,
    warnings,
  };
}

/* ---------------------------------------------------------------- reading a config */

const isText = (v: unknown): v is string => typeof v === 'string';

function readFilterColumn(value: unknown): FilterColumn | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  const columns = Array.isArray(v.columns) ? v.columns.filter(isText).filter((c) => c !== '') : [];
  if (columns.length === 0) return null;
  const values = Array.isArray(v.values) ? v.values.filter(isText) : [];
  const shares =
    Array.isArray(v.shares) && v.shares.length === columns.length && v.shares.every((s) => typeof s === 'number' && Number.isFinite(s))
      ? (v.shares as number[])
      : undefined;
  return { columns, values, ...(shares ? { shares } : {}), ...(v.confirmed === true ? { confirmed: true } : {}) };
}

function readFactorValue(value: unknown): FactorValue | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  const f = v.factor as Record<string, unknown> | undefined;
  if (!isText(v.value) || typeof f !== 'object' || f === null) return null;
  const number = typeof f.value === 'number' && Number.isFinite(f.value) ? f.value : null;
  const source = f.source === 'planer' ? 'planer' : 'vorbelegt';
  return {
    value: v.value,
    factor: {
      label: isText(f.label) ? f.label : '',
      value: number,
      unit: isText(f.unit) ? f.unit : '',
      source,
      // Confirmed only with a value: a confirmed blank would claim a decision nobody made.
      confirmed: number !== null && f.confirmed === true,
    },
    reading: isText(v.reading) ? v.reading : '',
  };
}

/**
 * The groups a config stores (`groups`), well-formed only; `undefined` when it stores none (or not as
 * a list), so the caller falls back to the suggestion. A group without a name or a quantity column is
 * left out, never guessed; an older shape of this block's config (before B5.24 it kept nothing) reads
 * as none.
 */
export function readGroups(value: unknown): QuantityGroup[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: QuantityGroup[] = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue;
    const g = item as Record<string, unknown>;
    if (!isText(g.name) || g.name.trim() === '' || !isText(g.quantity) || g.quantity === '') continue;
    const id = isText(g.id) && g.id !== '' && !out.some((x) => x.id === g.id) ? g.id : groupId(g.name, out.map((x) => x.id));
    const by = Array.isArray(g.by) ? g.by.map(readFilterColumn).filter((f): f is FilterColumn => f !== null) : [];
    const factorRaw = g.factor as Record<string, unknown> | undefined;
    const factor =
      typeof factorRaw === 'object' && factorRaw !== null && isText(factorRaw.label) && factorRaw.label !== ''
        ? { label: factorRaw.label, unit: isText(factorRaw.unit) ? factorRaw.unit : '' }
        : undefined;
    const factors = factor && Array.isArray(g.factors) ? g.factors.map(readFactorValue).filter((f): f is FactorValue => f !== null) : undefined;
    out.push({
      id,
      name: g.name,
      quantity: g.quantity,
      unit: isText(g.unit) ? g.unit : '',
      by,
      ...(factor ? { factor, factors: factors ?? [] } : {}),
    });
  }
  return out;
}
