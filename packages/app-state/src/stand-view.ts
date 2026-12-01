/**
 * The comparison of two Stände shaped for showing: counts, a label per row, and the cut at
 * a fixed number of rows per kind with the count of the rest — never a silent cut. Pure: no words
 * (the window's texts say them), no React.
 */
import type { CellChange, RowDiff, TableRow, UnkeyedReason } from '@lv-studio/core';
import type { SourceTable } from '@lv-studio/lv-model';

/** How many rows of each kind a comparison shows before it says how many more there are. */
export const STAND_ROWS_SHOWN = 50;

/** A part of a list: the rows shown and how many were left out. */
export interface Shown<T> {
  shown: T[];
  more: number;
}

/** A row as the comparison names it: by its key, or by its first filled cells. */
export interface RowLabel {
  /** The key values joined (`0.01 / EG`), or the first filled cells (`0.01 · Flur · EG`); '' for an empty row. */
  label: string;
  /** Whether `label` is the row's key (else its first cells). */
  byKey: boolean;
}

export interface ChangedRowView extends RowLabel {
  cells: CellChange[];
}

export interface UnkeyedRowView extends RowLabel {
  side: 'before' | 'after';
  reason: UnkeyedReason;
}

export interface StandComparisonView {
  keyed: boolean;
  keyColumns: string[];
  /** Key columns a version does not have (then nothing was matched by key). */
  missingKeyColumns: { before: string[]; after: string[] };
  counts: { added: number; removed: number; changed: number; unchanged: number; unkeyed: number };
  columns: { added: string[]; removed: string[] };
  /** No row and no column differs. */
  same: boolean;
  added: Shown<RowLabel>;
  removed: Shown<RowLabel>;
  changed: Shown<ChangedRowView>;
  unkeyed: Shown<UnkeyedRowView>;
}

const FIRST_CELLS = 3;

function cut<T>(rows: readonly T[], limit: number): Shown<T> {
  return { shown: rows.slice(0, limit), more: Math.max(0, rows.length - limit) };
}

/** A row's label: its key when every key cell is filled, else its first filled cells. */
export function rowLabel(row: TableRow, keyColumns: readonly string[]): RowLabel {
  const key = keyColumns.map((k) => row.cells[k] ?? '');
  if (key.length > 0 && key.every((v) => v !== '')) return { label: key.join(' / '), byKey: true };
  const first = Object.values(row.cells)
    .filter((v) => v !== '')
    .slice(0, FIRST_CELLS);
  return { label: first.join(' · '), byKey: false };
}

/** The comparison as the window shows it; `limit` rows of each kind at most. */
export function standComparisonView(diff: RowDiff, limit = STAND_ROWS_SHOWN): StandComparisonView {
  const keys = diff.keyed ? diff.keyColumns : [];
  const label = (row: TableRow) => rowLabel(row, keys);
  return {
    keyed: diff.keyed,
    keyColumns: diff.keyColumns,
    missingKeyColumns: diff.missingKeyColumns,
    counts: {
      added: diff.added.length,
      removed: diff.removed.length,
      changed: diff.changed.length,
      unchanged: diff.unchanged,
      unkeyed: diff.unkeyed.length,
    },
    columns: diff.columns,
    same: diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0 && diff.columns.added.length === 0 && diff.columns.removed.length === 0,
    added: cut(diff.added.map(label), limit),
    removed: cut(diff.removed.map(label), limit),
    changed: cut(
      diff.changed.map((c) => ({ label: c.key.join(' / '), byKey: true, cells: c.cells })),
      limit,
    ),
    unkeyed: cut(
      diff.unkeyed.map((u) => ({ ...rowLabel(u.row, []), side: u.side, reason: u.reason })),
      limit,
    ),
  };
}

/**
 * The headings a key column can be chosen from: those both tables have (trimmed, each once, in the
 * order of the later table). Without both tables there is nothing to choose.
 */
export function keyColumnChoices(before: SourceTable | undefined, after: SourceTable | undefined): string[] {
  if (!before || !after) return [];
  const inBefore = new Set(before.header.map((h) => h.trim()));
  const out: string[] = [];
  for (const h of after.header) {
    const name = h.trim();
    if (name !== '' && inBefore.has(name) && !out.includes(name)) out.push(name);
  }
  return out;
}
