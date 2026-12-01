import type { SourceTable } from '@lv-studio/lv-model';

/**
 * Comparing two Stände of a read table: the header and text rows as the reader handed
 * them over, before any mapping, so one comparison serves every kind of list.
 *
 * The contract:
 *  - columns are matched by heading text, never by position: a moved column is no change;
 *  - with key columns, rows with the same key are the same row; a key that is empty or occurs
 *    more than once is never matched by guessing — those rows are named with the reason and
 *    compared by whole-row content only, so they can only be added or removed;
 *  - without key columns (or when a key column is missing from a version) rows are matched by
 *    whole-row content as a multiset: added and removed, never changed;
 *  - the row position is never an identity, and cells are compared as trimmed text: „1,50" and
 *    „1,5" differ in the file, and that is all this says about them.
 *
 * Nothing throws. Reasons are codes; the words belong to whoever shows them.
 */

/** One row of a version: its place there (for showing, never for matching) and its cells by column. */
export interface TableRow {
  /** 0-based index among the data rows of its own table. */
  index: number;
  /** Trimmed cells by column name (see `RowDiff.columns` for how a repeated heading is named). */
  cells: Record<string, string>;
}

export interface CellChange {
  column: string;
  before: string;
  after: string;
}

export interface RowChange {
  /** The key values, in the order of the key columns. */
  key: string[];
  before: TableRow;
  after: TableRow;
  /** Each column both versions have whose text differs. */
  cells: CellChange[];
}

/** Why a row could not be matched by key: its key is empty, or not unique in one of the versions. */
export type UnkeyedReason = 'missing-key' | 'duplicate-key';

export interface UnkeyedRow {
  side: 'before' | 'after';
  row: TableRow;
  reason: UnkeyedReason;
}

export interface RowDiff {
  /** Whether rows were matched by key. False without key columns or when one is missing. */
  keyed: boolean;
  keyColumns: string[];
  /** Key columns a version does not have; when any is named here no row was matched by key. */
  missingKeyColumns: { before: string[]; after: string[] };
  /** Columns only one version has. Rows are compared over the columns both have. */
  columns: { added: string[]; removed: string[] };
  added: TableRow[];
  removed: TableRow[];
  changed: RowChange[];
  /** Rows found the same in both versions (by key, or by content where no key could be used). */
  unchanged: number;
  /** Rows whose key could not be used, with the reason; they appear in added/removed/unchanged by content. */
  unkeyed: UnkeyedRow[];
}

/**
 * Column names of a header: the trimmed heading, and for its n-th repetition „heading (n)", so the
 * n-th „Bem." of one version meets the n-th „Bem." of the other.
 */
function columnNames(header: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return header.map((h) => {
    const text = h.trim();
    const n = (seen.get(text) ?? 0) + 1;
    seen.set(text, n);
    return n === 1 ? text : `${text} (${n})`;
  });
}

/** Cells beyond the header have no heading to be matched by and are left out; a short row reads as empty cells. */
function readRows(table: SourceTable, names: readonly string[]): TableRow[] {
  return table.rows.map((row, index) => {
    const cells: Record<string, string> = {};
    names.forEach((name, i) => {
      cells[name] = (row[i] ?? '').trim();
    });
    return { index, cells };
  });
}

const contentOf = (row: TableRow, common: readonly string[]): string => JSON.stringify(common.map((c) => row.cells[c] ?? ''));

/** Whole-row content as a multiset: equal rows pair up in order, the rest are added or removed. */
function matchByContent(
  before: readonly TableRow[],
  after: readonly TableRow[],
  common: readonly string[],
): { added: TableRow[]; removed: TableRow[]; unchanged: number } {
  const pool = new Map<string, TableRow[]>();
  for (const row of before) {
    const k = contentOf(row, common);
    const list = pool.get(k);
    if (list) list.push(row);
    else pool.set(k, [row]);
  }
  const matched = new Set<TableRow>();
  const added: TableRow[] = [];
  for (const row of after) {
    const partner = pool.get(contentOf(row, common))?.shift();
    if (partner) matched.add(partner);
    else added.push(row);
  }
  return { added, removed: before.filter((r) => !matched.has(r)), unchanged: matched.size };
}

/** Compare two versions of a read table. `keyColumns` are headings; empty means no key. */
export function diffRows(before: SourceTable, after: SourceTable, keyColumns: readonly string[]): RowDiff {
  const namesBefore = columnNames(before.header);
  const namesAfter = columnNames(after.header);
  const inBefore = new Set(namesBefore);
  const inAfter = new Set(namesAfter);
  const common = namesBefore.filter((c) => inAfter.has(c));
  const columns = {
    added: namesAfter.filter((c) => !inBefore.has(c)),
    removed: namesBefore.filter((c) => !inAfter.has(c)),
  };
  const rowsBefore = readRows(before, namesBefore);
  const rowsAfter = readRows(after, namesAfter);
  const keys = keyColumns.map((k) => k.trim());
  const missingKeyColumns = {
    before: keys.filter((k) => !inBefore.has(k)),
    after: keys.filter((k) => !inAfter.has(k)),
  };
  const base = { keyColumns: keys, missingKeyColumns, columns };

  if (keys.length === 0 || missingKeyColumns.before.length > 0 || missingKeyColumns.after.length > 0) {
    return { ...base, keyed: false, changed: [], unkeyed: [], ...matchByContent(rowsBefore, rowsAfter, common) };
  }

  const keyOf = (row: TableRow): string[] => keys.map((k) => row.cells[k] ?? '');
  const complete = (key: readonly string[]) => key.every((part) => part !== '');
  const counts = (rows: readonly TableRow[]) => {
    const out = new Map<string, number>();
    for (const row of rows) {
      const key = keyOf(row);
      if (complete(key)) out.set(JSON.stringify(key), (out.get(JSON.stringify(key)) ?? 0) + 1);
    }
    return out;
  };
  const countBefore = counts(rowsBefore);
  const countAfter = counts(rowsAfter);
  // A key is usable only when it is unique in both versions: a duplicate on one side leaves its
  // partner on the other side without a single row to be compared with.
  const reasonFor = (row: TableRow): UnkeyedReason | null => {
    const key = keyOf(row);
    if (!complete(key)) return 'missing-key';
    const k = JSON.stringify(key);
    return (countBefore.get(k) ?? 0) > 1 || (countAfter.get(k) ?? 0) > 1 ? 'duplicate-key' : null;
  };

  const unkeyed: UnkeyedRow[] = [];
  const keyedBefore = new Map<string, TableRow>();
  const looseBefore: TableRow[] = [];
  for (const row of rowsBefore) {
    const reason = reasonFor(row);
    if (reason) {
      unkeyed.push({ side: 'before', row, reason });
      looseBefore.push(row);
    } else keyedBefore.set(JSON.stringify(keyOf(row)), row);
  }

  const added: TableRow[] = [];
  const changed: RowChange[] = [];
  const looseAfter: TableRow[] = [];
  const seen = new Set<string>();
  let unchanged = 0;
  for (const row of rowsAfter) {
    const reason = reasonFor(row);
    if (reason) {
      unkeyed.push({ side: 'after', row, reason });
      looseAfter.push(row);
      continue;
    }
    const key = keyOf(row);
    const k = JSON.stringify(key);
    const old = keyedBefore.get(k);
    if (!old) {
      added.push(row);
      continue;
    }
    seen.add(k);
    const cells = common
      .filter((c) => old.cells[c] !== row.cells[c])
      .map((c) => ({ column: c, before: old.cells[c] ?? '', after: row.cells[c] ?? '' }));
    if (cells.length > 0) changed.push({ key, before: old, after: row, cells });
    else unchanged += 1;
  }
  const removed = [...keyedBefore].filter(([k]) => !seen.has(k)).map(([, row]) => row);

  const loose = matchByContent(looseBefore, looseAfter, common);
  return {
    ...base,
    keyed: true,
    added: [...added, ...loose.added].sort((a, b) => a.index - b.index),
    removed: [...removed, ...loose.removed].sort((a, b) => a.index - b.index),
    changed,
    unchanged: unchanged + loose.unchanged,
    unkeyed,
  };
}
