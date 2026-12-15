/**
 * The surface state of the shared LV grid (`lv-grid.tsx`), pure: row
 * height and text size (in named steps), the title view, column widths set by hand, which columns fit, and the switch
 * „Prüfmarken“. Nothing of
 * it belongs to the project; it is remembered in the browser under `lvs.grid.<id>` (the frame:
 * `lvs.grid.frame`). A stored value that does not fit the limits is repaired on reading, never thrown
 * away as a whole.
 *
 * The title view („Titelansicht“) has three states: only the Titel (`titel`),
 * Titel that open one by one (`einzeln`: opening one closes the others), the whole LV open (`offen`).
 */
import { columnsMinWidth, fitColumns, type LvColumn, shortTextWidth } from '@lv-studio/app-state';
import { type CheckMark, type CheckMarkField, type OzMask, type Position, titleKeyDepth } from '@lv-studio/lv-model';
import { fixedTableWidth } from '../controls/column-drag.js';

/* ---------- row height and text size ---------- */

export type TitleFold = 'titel' | 'einzeln' | 'offen';
export const TITLE_FOLDS: readonly TitleFold[] = ['titel', 'einzeln', 'offen'];

/**
 * The two views of the grid: „Tabelle“ (the grid; the long text a
 * column to switch on) and „Baum“ (the classic LV: Titel to fold, OZ, Kurztext, Menge, Einheit, EP,
 * GP; a double-click opens the position window). Liste and Inhalt are not in the frame.
 */
export type GridView = 'tabelle' | 'baum';
export const GRID_VIEWS: readonly GridView[] = ['tabelle', 'baum'];

export interface GridSurface {
  /** Row height in px. */
  rowHeight: number;
  /** Text size in px. */
  textSize: number;
  fold: TitleFold;
  /** Column widths dragged by hand (px), by column key. */
  widths: Record<string, number>;
  /** „Prüfmarken“: missing values and open Prüfmarken are highlighted; off at the start. */
  marks: boolean;
  /** „Tabelle“ or „Baum“. */
  view: GridView;
  /** „Tabelle mit Langtext“: the column Langtext is shown (off at the start). */
  longColumn: boolean;
}

/**
 * The presets: „dicht“, „normal“ (the start: the design's table, 20 px rows and 11.5 px text), „weit“.
 * The text goes in half pixels, so the design's 11.5 px can be the start.
 */
export const GRID_PRESETS = {
  dicht: { rowHeight: 18, textSize: 11 },
  normal: { rowHeight: 20, textSize: 11.5 },
  weit: { rowHeight: 32, textSize: 15 },
} as const;
export type GridPreset = keyof typeof GRID_PRESETS;

export const GRID_LIMITS = {
  rowHeight: [18, 44] as const,
  textSize: [11, 18] as const,
  /** A row is at least this much higher than its text. */
  rowOverText: 7,
  /** A column dragged by hand stays between these widths. */
  width: [40, 1200] as const,
};

export const GRID_START: GridSurface = { ...GRID_PRESETS.normal, fold: 'offen', widths: {}, marks: false, view: 'tabelle', longColumn: false };

const clamp = (n: number, [lo, hi]: readonly [number, number]) => Math.max(lo, Math.min(hi, n));
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);
/** A text size: to the half pixel. */
const half = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 2) / 2 : null);

/** Any stored value made into a valid surface: what fits is kept, what does not is brought into the limits. */
export function repairSurface(raw: unknown): GridSurface {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const textSize = clamp(half(r.textSize) ?? GRID_START.textSize, GRID_LIMITS.textSize);
  const rowHeight = clamp(Math.max(num(r.rowHeight) ?? GRID_START.rowHeight, Math.ceil(textSize + GRID_LIMITS.rowOverText)), GRID_LIMITS.rowHeight);
  const fold = TITLE_FOLDS.includes(r.fold as TitleFold) ? (r.fold as TitleFold) : GRID_START.fold;
  const widths: Record<string, number> = {};
  if (r.widths && typeof r.widths === 'object') {
    for (const [k, v] of Object.entries(r.widths as Record<string, unknown>)) {
      const w = num(v);
      if (w !== null && k) widths[k] = clamp(w, GRID_LIMITS.width);
    }
  }
  const view = GRID_VIEWS.includes(r.view as GridView) ? (r.view as GridView) : GRID_START.view;
  return { rowHeight, textSize, fold, widths, marks: r.marks === true, view, longColumn: r.longColumn === true };
}

/** The storage key of a grid. */
export const gridKey = (id: string): string => `lvs.grid.${id}`;

/** Read the remembered surface; blocked or broken storage gives the start. */
export function readSurface(storage: Pick<Storage, 'getItem'> | null | undefined, id: string): GridSurface {
  try {
    const text = storage?.getItem(gridKey(id));
    return repairSurface(text ? JSON.parse(text) : null);
  } catch {
    return repairSurface(null);
  }
}

/** Remember the surface (a blocked storage is fine: it is only not remembered). */
export function writeSurface(storage: Pick<Storage, 'setItem'> | null | undefined, id: string, s: GridSurface): void {
  try {
    storage?.setItem(gridKey(id), JSON.stringify(s));
  } catch {
    /* only not remembered */
  }
}

/*
 * The named steps of row height and text size, chosen in the table's properties („Darstellung“; the
 * maintainer, 07.12.2026: a setting of the table, not of the program, no plus and minus). The text
 * goes by size (klein 11 px and normal 11.5 px as the presets „dicht“ and „normal“, groß 13 px); a row
 * by how much higher than its text it stands (kompakt the least the grid allows, `rowOverText`; normal
 * the start's 20 px at 11.5 px; weit 4 px more), so a row step keeps its look when the text changes.
 * A stored surface in pixels is shown at its nearest step and kept as it is until a step is chosen.
 */
export type RowStep = 'kompakt' | 'normal' | 'weit';
export type TextStep = 'klein' | 'normal' | 'gross';
export const ROW_STEPS: readonly RowStep[] = ['kompakt', 'normal', 'weit'];
export const TEXT_STEPS: readonly TextStep[] = ['klein', 'normal', 'gross'];
export const TEXT_STEP_SIZE: Readonly<Record<TextStep, number>> = { klein: 11, normal: 11.5, gross: 13 };
const ROW_STEP_OVER: Readonly<Record<RowStep, number>> = { kompakt: GRID_LIMITS.rowOverText, normal: 8.5, weit: 12.5 };

/** The row height of a step over a text size (px). */
export const rowHeightOf = (step: RowStep, textSize: number): number => Math.ceil(textSize + ROW_STEP_OVER[step]);

/** The step nearest to `value` by `size`; on a tie the smaller step. */
function nearest<T extends string>(steps: readonly T[], size: (t: T) => number, value: number): T {
  let best = steps[0] as T;
  for (const t of steps) if (Math.abs(size(t) - value) < Math.abs(size(best) - value)) best = t;
  return best;
}

/** The text step the surface is at (the nearest one). */
export function textStepOf(s: GridSurface): TextStep {
  return nearest(TEXT_STEPS, (t) => TEXT_STEP_SIZE[t], s.textSize);
}

/** The row step the surface is at: the step whose row, over the surface's own text, is nearest. */
export function rowStepOf(s: GridSurface): RowStep {
  return nearest(ROW_STEPS, (r) => rowHeightOf(r, s.textSize), s.rowHeight);
}

/** The surface at a row step, over its text as it is. */
export function withRowStep(s: GridSurface, step: RowStep): GridSurface {
  return repairSurface({ ...s, rowHeight: rowHeightOf(step, s.textSize) });
}

/** The surface at a text step; the row keeps its step over the new text. */
export function withTextStep(s: GridSurface, step: TextStep): GridSurface {
  const textSize = TEXT_STEP_SIZE[step];
  return repairSurface({ ...s, textSize, rowHeight: rowHeightOf(rowStepOf(s), textSize) });
}

/** The preset the surface matches, or null. */
export function presetOf(s: GridSurface): GridPreset | null {
  for (const [k, v] of Object.entries(GRID_PRESETS) as [GridPreset, { rowHeight: number; textSize: number }][]) {
    if (v.rowHeight === s.rowHeight && v.textSize === s.textSize) return k;
  }
  return null;
}

/* ---------- the three title views ---------- */

/**
 * The closed titles a view starts with: `titel` closes every title, `offen` none, `einzeln` every
 * one but `openKey` (the title of the cursor row, if any) and the titles above it (an Untertitel is
 * seen only under its open Titel).
 */
export function closedFor(fold: TitleFold, titleKeys: readonly string[], openKey: string | null = null): Record<string, boolean> {
  if (fold === 'offen') return {};
  const closed: Record<string, boolean> = {};
  const open = (k: string) => openKey !== null && (k === openKey || openKey.startsWith(`${k}.`));
  for (const k of titleKeys) if (fold === 'titel' || !open(k)) closed[k] = true;
  return closed;
}

/**
 * A click on a title: in `einzeln` it opens that one and closes the others (a click on the open one
 * closes it); otherwise it opens or closes that one alone, as in Stapel.
 */
export function titleClick(fold: TitleFold, closed: Readonly<Record<string, boolean>>, titleKeys: readonly string[], key: string): Record<string, boolean> {
  const isClosed = closed[key] === true;
  if (fold !== 'einzeln') return { ...closed, [key]: !isClosed };
  if (!isClosed) return { ...closed, [key]: true };
  return closedFor('einzeln', titleKeys, key);
}

/* ---------- one button that folds in steps ---------- */

/** How deep the titles go: 1 with Titel only, 2 with Untertitel, … (1 without any title). */
export function foldDepth(titleKeys: readonly string[]): number {
  return Math.max(1, ...titleKeys.map((k) => titleKeyDepth(k)));
}

/**
 * The closed titles of step `step` of the one fold button: 0 every title closed (only the titles),
 * k (1 … depth − 1) the titles down to level k open and the deeper ones closed, `depth` everything open.
 */
export function closedForStep(titleKeys: readonly string[], step: number): Record<string, boolean> {
  const closed: Record<string, boolean> = {};
  for (const k of titleKeys) if (titleKeyDepth(k) > step) closed[k] = true;
  return closed;
}

/** The step the closed titles stand at now: the first that matches exactly, else everything open (`depth`). */
export function foldStepOf(titleKeys: readonly string[], closed: Readonly<Record<string, boolean>>): number {
  const depth = foldDepth(titleKeys);
  const same = (a: Readonly<Record<string, boolean>>) => titleKeys.every((k) => (a[k] === true) === (closed[k] === true));
  for (let step = 0; step <= depth; step += 1) if (same(closedForStep(titleKeys, step))) return step;
  return depth;
}

/** The next step of the button: one level further open, and after everything open back to the titles only. */
export function nextFoldStep(titleKeys: readonly string[], closed: Readonly<Record<string, boolean>>): number {
  return (foldStepOf(titleKeys, closed) + 1) % (foldDepth(titleKeys) + 1);
}

/* ---------- columns that fit ---------- */

export interface GridColumns<S extends LvColumn> {
  /** The columns drawn, in order. */
  cols: S[];
  /** The columns that gave way for lack of width (and were not shown on purpose), in order. */
  hidden: S[];
}

/**
 * The columns of a grid `width` px wide: `fitColumns` (app-state) lets the columns of `LV_GIVE_WAY`
 * go; a column the planner showed on purpose with „+ n Spalten“ (`shown`) comes back and the table
 * then scrolls sideways. OZ, Kurztext, Menge, Einheit, EP and GP are never in `LV_GIVE_WAY`.
 */
export function gridColumns<S extends LvColumn>(
  visible: readonly S[],
  width: number | null,
  widths: Readonly<Record<string, number | undefined>> = {},
  shown: readonly string[] = [],
): GridColumns<S> {
  const fitted = new Set(fitColumns(visible, width, widths).map((c) => c.k));
  return {
    cols: visible.filter((c) => fitted.has(c.k) || shown.includes(c.k)),
    hidden: visible.filter((c) => !fitted.has(c.k) && !shown.includes(c.k)),
  };
}

/** How the grid's columns are drawn in a box `box` px wide. */
export interface GridLayout {
  /** Each drawn column's width (px), in order; null for the one column that takes what is left. */
  widths: (number | null)[];
  /** The table's own width when no column takes the rest (the sum of the widths), else null: it fills its box. */
  width: number | null;
  /** The least width of the table: below it the box scrolls sideways. */
  minWidth: number;
  /** The columns whose width is not the planner's (they follow the box): Kurztext and Langtext until dragged. */
  flexible: string[];
}

/**
 * The widths of the drawn columns (NF5e). A width dragged by hand is kept exactly. The long text, while it
 * is shown and not dragged, takes what is left, and the short text gives way down to its least width
 * (`shortTextWidth`); without the long text the short text takes what is left. When both have a width of
 * their own, the table is exactly as wide as its columns, so the browser spreads no room over them and a
 * dragged edge stays under the pointer.
 */
export function gridLayout<S extends LvColumn>(cols: readonly S[], box: number | null, widths: Readonly<Record<string, number | undefined>> = {}): GridLayout {
  const has = (k: string) => cols.some((c) => c.k === k) && widths[k] == null;
  const long = has('long') ? 'long' : null;
  const short = has('short') ? 'short' : null;
  const rest = long ?? short;
  const drawn = cols.map((c) => (c.k === rest ? null : c.k === 'short' ? (shortTextWidth(cols, box, widths) ?? c.w) : (widths[c.k] ?? c.w)));
  const flexible = [short, long].filter((k): k is string => k !== null);
  return { widths: drawn, width: rest === null ? fixedTableWidth(drawn) : null, minWidth: columnsMinWidth(cols, widths), flexible };
}

/**
 * The width the OZ column needs so the OZ of a position on the deepest level is read whole (GL.4): the
 * grip, one indent step per level, the OZ's characters at the text size (tabular figures, about 0.6 em
 * each) and the cell's edge. Never below `least` (the column's own width); a width dragged by hand wins
 * over it, and the cell's tooltip carries the whole OZ in any case.
 */
export function ozColumnWidth(mask: OzMask, depth: number, textSize: number, least = 0): number {
  const levels = Math.max(1, Math.min(depth, mask.headings.length));
  const chars = mask.headings.slice(0, levels).reduce((n, d) => n + d + 1, 0) + mask.position;
  return Math.max(least, Math.ceil(20 + 12 * levels + chars * textSize * 0.58 + 6));
}

/**
 * Whether a position row may be moved by its grip: a live row of the LV, not while a filter or a
 * search hides rows around it (a move between hidden rows would land where nobody sees).
 */
export function rowMovable(p: { flags: { isRemoved?: boolean } }, filtered: boolean): boolean {
  return !p.flags.isRemoved && !filtered;
}

/* ---------- Prüfmarken set by hand ---------- */

/** The grid's columns whose value a Prüfmarke can sit on, by column key. */
const MARK_FIELD_OF_COLUMN: Readonly<Record<string, CheckMarkField>> = {
  qty: 'quantity',
  ep: 'unitPrice',
  short: 'shortText',
  long: 'longText',
  unit: 'unit',
};

/** The value a mark set on this column's cell sits on; undefined: the whole position (OZ, GP, Art …). */
export function markFieldOf(columnKey: string | undefined): CheckMarkField | undefined {
  return columnKey === undefined ? undefined : MARK_FIELD_OF_COLUMN[columnKey];
}

/** The column a mark on `field` is drawn in; a mark on the whole position stands in the OZ cell. */
export function markColumnOf(field: CheckMarkField | undefined): string {
  if (field === undefined) return 'oz';
  return Object.entries(MARK_FIELD_OF_COLUMN).find(([, f]) => f === field)?.[0] ?? 'oz';
}

/** The open marks of a position on one place: a value (`field`), or the whole position (undefined). */
export function openMarksAt(p: Pick<Position, 'marks'>, field: CheckMarkField | undefined): CheckMark[] {
  return (p.marks ?? []).filter((m) => m.done === undefined && m.field === field);
}

/**
 * The `source` of the open item taken over from a mark: the position, the mark and the moment it was
 * set, so a later mark that gets the same id is a new one. The open-items list never takes it twice.
 */
export function markItemSource(positionKey: string, mark: Pick<CheckMark, 'id' | 'at'>): string {
  return `pruefmarke:${positionKey}/${mark.id}@${mark.at}`;
}

/** Was this mark already taken over as an open item? */
export function markTaken(items: readonly { source?: string }[] | null | undefined, source: string): boolean {
  return (items ?? []).some((i) => i.source === source);
}
