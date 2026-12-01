/**
 * The surface state of the shared LV grid (`lv-grid.tsx`), pure: row
 * height and text size, the title view, column widths set by hand, which columns fit, and the switch
 * „Prüfmarken“. Nothing of
 * it belongs to the project; it is remembered in the browser under `lvs.grid.<id>` (the frame:
 * `lvs.grid.frame`). A stored value that does not fit the limits is repaired on reading, never thrown
 * away as a whole.
 *
 * The title view („Titelansicht“) has three states: only the Titel (`titel`),
 * Titel that open one by one (`einzeln`: opening one closes the others), the whole LV open (`offen`).
 */
import { fitColumns, type LvColumn } from '@lv-studio/app-state';
import type { CheckMark, CheckMarkField, Position } from '@lv-studio/lv-model';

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

/** The presets: „dicht“, „normal“ (the start; narrow, as in Excel), „weit“. */
export const GRID_PRESETS = {
  dicht: { rowHeight: 20, textSize: 12 },
  normal: { rowHeight: 20, textSize: 13 },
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

/** Any stored value made into a valid surface: what fits is kept, what does not is brought into the limits. */
export function repairSurface(raw: unknown): GridSurface {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const textSize = clamp(num(r.textSize) ?? GRID_START.textSize, GRID_LIMITS.textSize);
  const rowHeight = clamp(Math.max(num(r.rowHeight) ?? GRID_START.rowHeight, textSize + GRID_LIMITS.rowOverText), GRID_LIMITS.rowHeight);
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

/** One step bigger or smaller: the row by 2 px, the text by 1 px; the row grows with the text. */
export function stepSurface(s: GridSurface, what: 'row' | 'text', direction: 1 | -1): GridSurface {
  if (what === 'row') return repairSurface({ ...s, rowHeight: s.rowHeight + 2 * direction });
  const textSize = clamp(s.textSize + direction, GRID_LIMITS.textSize);
  return repairSurface({ ...s, textSize, rowHeight: Math.max(s.rowHeight, textSize + GRID_LIMITS.rowOverText) });
}

/** Whether a step can be taken (the button is off at the limit). */
export function canStep(s: GridSurface, what: 'row' | 'text', direction: 1 | -1): boolean {
  const next = stepSurface(s, what, direction);
  return what === 'row' ? next.rowHeight !== s.rowHeight : next.textSize !== s.textSize;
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
