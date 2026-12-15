/**
 * The table of Offene Punkte (a table like the LV's, NF10): columns, sort by a click on a head, filter,
 * the widths dragged at a head's edge, Excel file, and the view state both layouts share (an office
 * template's columns, the pinned list).
 *
 * The points themselves are `OpenItem` of `@lv-studio/stapel` (their text is `thema`);
 * collecting, answering, ticking and reading answers back are the package's. This file only
 * shows them.
 */
import { writeXlsx } from '@lv-studio/datei';
import { pickSheet, readCsv, readXlsx } from '@lv-studio/import';
import { ALL_PHASES, type OpenItem, type ProjectStack } from '@lv-studio/stapel';
import { columnWidthAt } from '../controls/column-drag.js';

export type ColKey = 'nr' | 'spur' | 'art' | 'thema' | 'oz' | 'von' | 'antwort' | 'erledigt' | '';

export interface Col {
  label: string;
  key: ColKey;
}

export const DEFAULT_COLS: Col[] = [
  { label: 'Nr.', key: 'nr' },
  { label: 'Bereich', key: 'spur' },
  { label: 'Art', key: 'art' },
  { label: 'Punkt / Frage', key: 'thema' },
  { label: 'OZ', key: 'oz' },
  { label: 'Von', key: 'von' },
  { label: 'Antwort', key: 'antwort' },
  { label: 'Erledigt', key: 'erledigt' },
];

/**
 * The start width of a column in px. „Punkt / Frage“ and „Antwort“ have none: they share what is left, as
 * the long text in the LV does, until their edge is dragged (`ITEM_WIDTH_LEAST` the least a drag leaves).
 */
export const COL_WIDTH: Record<string, number> = {
  nr: 36,
  spur: 100,
  art: 64,
  oz: 60,
  von: 72,
  erledigt: 76,
};
export const ITEM_WIDTH_LEAST = 40;
/** The least width a column that shares what is left keeps (the table scrolls sideways instead). */
export const ITEM_FLEX_LEAST = 150;

/** A column's width after its edge was dragged by `dx` px from `start`; never below the least. */
export function draggedWidth(start: number, dx: number): number {
  return columnWidthAt(start, dx, ITEM_WIDTH_LEAST);
}

/**
 * The sort after a click on a column's head (NF10, Befund 36): the column sorted already turns
 * round (ascending ⇄ descending); another column starts ascending.
 */
export function sortByHead(sort: SortState, key: ColKey): SortState {
  return sort.key === key ? { key, dir: sort.dir > 0 ? -1 : 1 } : { key, dir: 1 };
}

/** The column head's `aria-sort`: the sorted column says its direction, every other one `none`. */
export function ariaSortOf(sort: SortState, key: ColKey): 'ascending' | 'descending' | 'none' {
  return sort.key !== key ? 'none' : sort.dir > 0 ? 'ascending' : 'descending';
}

/** Which field a heading of an office template means. Unknown stays unknown. */
export function guessKey(label: string): ColKey {
  const l = String(label || '').toLowerCase();
  if (/^(nr|lfd|nummer|#)/.test(l)) return 'nr';
  if (/antwort|rückmeldung|ergebnis|stellungnahme/.test(l)) return 'antwort';
  if (/erledigt|status|offen|ok/.test(l)) return 'erledigt';
  if (/thema|frage|punkt|beschreibung|text|inhalt/.test(l)) return 'thema';
  if (/^oz|pos/.test(l)) return 'oz';
  if (/^von|verfasser|wer|autor/.test(l)) return 'von';
  if (/^art|typ|kategorie/.test(l)) return 'art';
  if (/bereich|gewerk|lv|spur|phase/.test(l)) return 'spur';
  return '';
}

/** „04. Mengen & Preise · Bodenbelag" for a Spur id; „Projekt" for a point of the whole project. */
export function trackLabel(stack: ProjectStack | null, trackId: string | null): string {
  if (!trackId) return 'Projekt';
  const track = stack?.tracks.find((s) => s.id === trackId);
  if (!track) return trackId;
  const phase = ALL_PHASES.find((p) => p.key === track.phase);
  const trade = track.trade ? stack?.trades.find((g) => g.id === track.trade)?.name : '';
  return `${phase?.label ?? track.name}${trade ? ` · ${trade}` : ''}`;
}

export function cellValue(p: OpenItem, key: ColKey, stack: ProjectStack | null): string | number {
  switch (key) {
    case 'nr':
      return p.nr ?? 0;
    case 'spur':
      return trackLabel(stack, p.track);
    case 'erledigt':
      return p.done ? 'x' : '';
    case 'oz':
      return p.oz ?? '';
    case 'antwort':
      return p.answer ?? '';
    case 'art':
      return p.kind;
    case 'thema':
      return p.topic;
    case 'von':
      return p.by;
    case '':
      return '';
  }
}

export interface SortState {
  key: ColKey;
  dir: 1 | -1;
}

/** Filter: for each column the values kept; `null` or missing keeps all. */
export type FilterState = Partial<Record<ColKey, string[] | null>>;

export function applyView(
  points: readonly OpenItem[],
  sort: SortState,
  filter: FilterState,
  stack: ProjectStack | null,
): OpenItem[] {
  const kept = points.filter((p) =>
    Object.entries(filter).every(([k, vals]) => !vals || vals.includes(String(cellValue(p, k as ColKey, stack)))),
  );
  return [...kept].sort((a, b) => {
    const va = cellValue(a, sort.key, stack);
    const vb = cellValue(b, sort.key, stack);
    const d =
      typeof va === 'number' && typeof vb === 'number'
        ? va - vb
        : String(va).localeCompare(String(vb), 'de', { numeric: true });
    return d * sort.dir || (a.nr ?? 0) - (b.nr ?? 0);
  });
}

export function distinct(points: readonly OpenItem[], key: ColKey, stack: ProjectStack | null): string[] {
  return [...new Set(points.map((p) => String(cellValue(p, key, stack))))].sort((a, b) =>
    a.localeCompare(b, 'de', { numeric: true }),
  );
}

/**
 * The list as a real Excel file (`@lv-studio/datei`). Sorting and filters of
 * the view are not carried over — the export is the whole list.
 */
export function pointsXlsx(
  title: string,
  state: string,
  cols: readonly Col[],
  points: readonly OpenItem[],
  stack: ProjectStack | null,
): Uint8Array {
  return writeXlsx([
    {
      name: 'Offene Punkte',
      zeilen: [
        [title],
        [`Stand ${state}`],
        [],
        cols.map((c) => c.label),
        ...points.map((p) => cols.map((c) => cellValue(p, c.key, stack))),
      ],
      kopfzeile: 4,
    },
  ]);
}

export async function rowsOf(file: File): Promise<string[][]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return /\.xlsx?m?$/i.test(file.name) ? pickSheet(readXlsx(bytes)).rows : readCsv(bytes).rows;
}

/** The header row of an office template: the first row with three or more headings. */
export async function readTemplate(file: File): Promise<Col[]> {
  const rows = await rowsOf(file);
  const head = rows.find((r) => r.filter((v) => typeof v === 'string' && v.trim()).length >= 3) ?? [];
  return head.filter((v) => v != null && String(v).trim()).map((l) => ({ label: String(l).trim(), key: guessKey(l) }));
}

/** Header and data rows of a returned answer table: the first row with two or more headings is the header. */
export function headerAndRows(rows: readonly (readonly string[])[]): { header: string[]; rows: string[][] } | null {
  const hi = rows.findIndex((r) => r.filter((v) => typeof v === 'string' && v.trim()).length >= 2);
  if (hi < 0) return null;
  return { header: [...(rows[hi] ?? [])].map(String), rows: rows.slice(hi + 1).map((r) => r.map((v) => String(v ?? ''))) };
}

/* ---------- the shared view state ---------- */

export interface ItemView {
  /** Columns from an own template („Excel-Vorlage hinterlegen"); `null` is the default. */
  cols: Col[] | null;
  colsName: string;
  /** The list pinned above every page, and whether it is unfolded. */
  pinned: boolean;
  pinOpen: boolean;
}

let view: ItemView = { cols: null, colsName: '', pinned: false, pinOpen: true };
const listener = new Set<() => void>();

export const itemView = {
  get: (): ItemView => view,
  set(patch: Partial<ItemView>): void {
    view = { ...view, ...patch };
    for (const h of listener) h();
  },
  subscribe(h: () => void): () => void {
    listener.add(h);
    return () => listener.delete(h);
  },
};

export function colsOf(s: Pick<ItemView, 'cols'>): Col[] {
  return s.cols ?? DEFAULT_COLS;
}
