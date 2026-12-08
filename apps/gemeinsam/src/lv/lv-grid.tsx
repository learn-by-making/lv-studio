/**
 * The LV grid as a shared part: head, Titel, positions, the sum,
 * the cursor cell and its editor, column widths that give way, the grip of a row that can be moved —
 * on the shared table `lvTable(binding)`, with the LV table of the layout Stapel as the reference for behaviour.
 * Above it the two views „Tabelle | Baum“ as two buttons, „Langtext“
 * (the column, in Tabelle) and „Langtexte auf/zu“, then the three title views, row height / text size,
 * the Eingabemodus (Menge or EP down one column), „n entfallene entfernen“ when there are
 * any, and the switch „Prüfmarken“. Baum is the classic LV: Titel to fold, OZ, Kurztext,
 * Menge, Einheit, EP, GP; a double-click (or Enter) opens the position window, where the position is
 * edited. Liste, Inhalt, Gliederung, Vorschau, the second LV and the Zettel are not in the frame.
 * No column of row numbers: the OZ is enough. A value that is 0 is drawn like a
 * missing one (the dash): there is no 0 in an LV. „Grund / Quelle“ is offered
 * for every value by hand and may stay empty.
 * The row parts (Rechenweg, Werte von Hand, Konflikte, Preis, Quelle) are not rows under a position:
 * they stand in the window „Eigenschaften“ for the cursor row (`LvRowDetails`, `LvGridProperties`).
 *
 * A grid is made once per layout with `lvGrid(setup)`; the words come from the layout (`LvGridSetup.words`).
 * Like every shared part it writes no class, no colour and no word of its own. The attribute contract:
 *
 * - root `section[data-lv-grid]` with `data-lv-grid-view` (tabelle | baum), `data-lv-grid-fold` (titel | einzeln | offen), `data-lv-grid-marks` (on | off),
 *   `data-lv-grid-row-height` and `data-lv-grid-text-size` (px) and the custom properties
 *   `--lv-grid-row` and `--lv-grid-text`
 * - `[data-lv-grid-bar]` the bar; `[data-lv-grid-views]` with `button[data-lv-grid-view-button="tabelle|baum"]`,
 *   `button[data-lv-grid-long-column]` and `button[data-lv-grid-all-long]` (aria-pressed);
 *   `[data-lv-grid-folds]` with `button[data-lv-grid-fold-button]`,
 *   `button[data-lv-grid-typing-button]` (aria-pressed), `button[data-lv-grid-gone]` with its question
 *   `[data-lv-grid-gone-question]`, `button[data-lv-grid-marks-button]` „Prüfmarken“ (aria-pressed)
 * - the Eingabemodus: `[data-lv-grid-typing]` (start: `data-lv-grid-typing="start"`, running: `="running"`),
 *   in the cell of the mode `input[data-lv-grid-typing-input]`
 * - the position window: `[data-lv-grid-window]` (role dialog) with `[data-lv-grid-window-field]` per field
 * - `[data-lv-grid-scroll]` the box that scrolls; `table[data-lv-grid-table]` (focusable: keys, paste)
 * - `th[data-lv-grid-col]` (key) with `data-n` (figures), `[data-lv-grid-resize]` the edge to drag,
 *   `button[data-lv-grid-more]` „+ n Spalten“ (aria-expanded), `[data-lv-grid-hidden]` its list with
 *   `button[data-lv-grid-show]`, `button[data-lv-grid-unshow]` on a column shown on purpose
 * - `tr[data-lv-grid-row]` = `titel` | `position` | `dokument` | `langtext` | `summe`; a title row carries `data-closed`
 *   and `button[data-lv-grid-toggle]`; a position row `data-key`, `data-r`, `data-cur` (cursor row),
 *   `aria-selected` (marked), `data-conflict`, `data-drop` (before | after), `data-kind`
 * - `td[data-lv-grid-cell]` (column key) with `data-n`, `data-cur` (the current cell), `data-missing` (the
 *   layout's sign for a missing value stands in it, `[data-lv-grid-missing]`, named „fehlt“ by
 *   `missingName`), `data-editing`; a title's or the sum's „n ohne Menge · n ohne Preis“ is `[data-lv-grid-gaps]`
 *   (in the same line: a Titel row is one row high); `[data-lv-grid-grip]` the grip; `[data-lv-grid-edited]` ✎;
 *   `[data-lv-grid-long]` the long text with `data-open`; `[data-lv-grid-editor]` the input;
 *   `[data-lv-grid-reason]` the reason under the editor (`input[data-reason]`), `[data-lv-grid-problem]`
 * - the Gliederung: every title and position row carries `data-lv-grid-depth` (1 Titel,
 *   2 Untertitel or a position under a Titel, 3 a position under an Untertitel), a Titel with Untertitel
 *   `data-nested`; the indentation of an OZ comes from it, never from spaces. In the bar
 *   `[data-lv-grid-outline]` with `button[data-lv-grid-outline-button]` „Gliederung“ (aria-expanded) and its
 *   panel `[data-lv-grid-outline-panel]` (role dialog, the shared page „Gliederung und Nummerierung“),
 *   `[data-lv-grid-insert]` with `button[data-lv-grid-insert-button="before|after|sub"]`; the context
 *   menu `[data-lv-grid-menu]` (role menu) with `[data-lv-grid-menu-item]`; the preview
 *   `[data-lv-grid-preview]` (its table with `td[data-lv-grid-cell="oz-new"]`, rows `data-changed` /
 *   `data-new`, the line `[data-lv-grid-preview-line]` with `[data-lv-grid-preview-drop]` and
 *   `[data-lv-grid-preview-take]`); in Baum the LV row `tr[data-lv-grid-row="lv"]` (`[data-lv-grid-sum-labels]`,
 *   `[data-lv-grid-sums]`) and the kind sign `[data-lv-grid-kind-sign]` in the OZ cell
 * - the row parts: `[data-lv-row-details]` with `[data-lv-part]` = werte | rechenweg | handwerte |
 *   konflikte | preis | quelle | text | pruefmarken; a missing value is `[data-missing]` with the layout's sign, named by `missingName`.
 * - Prüfmarken set by hand (only where the layout gives `words.marks`): an open mark is the
 *   sign `[data-check-mark]` (role img, named „Prüfmarke“ and its note) beside the value in its cell, a
 *   mark on the whole position in the OZ cell; the cell carries `data-check-marked`, a row with a mark on
 *   the whole position too. A done mark shows no sign. The key „!“ on the grid sets one on the current
 *   cell. In „Eigenschaften“ the section `[data-lv-part="pruefmarken"]`: `[data-check-mark-item]` (with
 *   `data-done`), `[data-check-mark-new]`.
 */
import {
  columnsMinWidth,
  cursorRows,
  type EditField,
  editorValue,
  type LvResult,
  type LvColumn,
  type LvPositionsRow,
  type LvRow,
  type LvTitleRow,
  lvTotal,
  NO_FILTER,
  positionsRow,
  shortTextWidth,
  sumsRuleTheTable,
  showsJustification,
  type StatusKind,
  statusRequiredAttention,
  tablesRows,
  titleOz,
  type TypingColumn,
  type TypingScope,
  typingRows,
  useStack,
  useStore,
  visibleColumns,
} from '@lv-studio/app-state';
import {
  type CheckMark,
  type CheckMarkField,
  conflictSource,
  fmt,
  gapsText,
  isLumpSumOverRooms,
  kindOf,
  longTextOf,
  type OverridableField,
  type Position,
  POSITION_KIND_LABEL,
  positionKindWord,
  type PositionKind,
  shortTextOf,
  subjectOf,
} from '@lv-studio/lv-model';
import { type OutlineInsert, type OutlinePlan, planChangesOz } from '@lv-studio/core';
import { addItem } from '@lv-studio/stapel';
import { createPortal } from 'react-dom';
import {
  type CSSProperties,
  type ReactNode,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useDesign } from '../controls/design.js';
import { Button, Field, Fields, SearchField, Segments, Tabs, TypeRow } from '../controls/kit.js';
import { LvFilter } from './lv-table-parts.js';
import {
  closedFor,
  closedForStep,
  foldDepth,
  foldStepOf,
  type GridSurface,
  type GridView,
  GRID_VIEWS,
  gridColumns,
  markFieldOf,
  markItemSource,
  markTaken,
  nextFoldStep,
  openMarksAt,
  readSurface,
  repairSurface,
  ROW_STEPS,
  type RowStep,
  rowMovable,
  rowStepOf,
  TEXT_STEPS,
  type TextStep,
  textStepOf,
  type TitleFold,
  titleClick,
  withRowStep,
  withTextStep,
  writeSurface,
} from './lv-grid-state.js';
import {
  columnData,
  comparisonFor,
  isExecutionDescription,
  longTextOpen,
  type LvTable,
  type LvTableTexts,
  lvTable,
  lvTableView,
  type LvTableView,
  type ViewPatch,
  type ViewSource,
  useLvTable,
} from './lv-table.js';
import { LongTextEditor } from './position-view.js';
import { Properties, useCursorSelects } from '../dock/properties.js';
import { select, useSelection } from '../dock/selection.js';
import { StructureEditor } from './structure.js';

/* ---------- words and setup ---------- */

/** The words of the row parts in the window „Eigenschaften“. */
export interface LvRowDetailsWords {
  values: string;
  /** The names of the facts on the tab „Position“ beside Menge, EP and GP: OZ, Positionsart, Einheit. */
  oz: string;
  kind: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  totalPrice: string;
  breakdown: string;
  noFormula: string;
  lumpSum: string;
  /** Column heads of the breakdown (the first is the subject's word, `subject`). */
  componentId: string;
  section: string;
  deduction: string;
  more: (n: number) => string;
  less: string;
  skipped: string;
  skippedNote: string;
  manualHead: string;
  fields: Record<string, string>;
  original: string;
  reason: string;
  /** A value by hand whose „Grund / Quelle“ was left empty („ohne Angabe“, as the log says). */
  noReason: string;
  when: string;
  reset: string;
  /** The section „Verlauf“ of the row parts — changes by hand and the log lines of this position. */
  historyHead: string;
  noHistory: string;
  conflictHead: (field: string) => string;
  conflictLead: string;
  fromSource: string;
  fromManual: string;
  takeSource: string;
  keepManual: string;
  kindConflictHead: string;
  kindConflictText: (source: string, manual: string) => string;
  kindSource: (word: string) => string;
  kindManual: (word: string) => string;
  priceHead: string;
  priceConflict: string;
  sourceHead: string;
  newFromSource: string;
  noPosition: string;
  /** The heading of the section „Text“ (Kurztext and Langtext of the row, read only). */
  textHead: string;
}

/** The words of the Prüfmarken set by hand, in the layout's voice. */
export interface LvGridMarkWords {
  /** The sign of an open mark („!“). */
  sign: string;
  /** Its accessible name with the notes behind it („Prüfmarke“, „Prüfmarke: Aufmaß prüfen“). */
  name: (notes: readonly string[]) => string;
  /** The section's heading in „Eigenschaften“. */
  head: string;
  /** The section without a mark. */
  none: string;
  /** Where a mark sits: the whole position or one of the values. */
  places: Record<'position' | CheckMarkField, string>;
  /** The button that sets a mark on a place („Prüfmarke setzen: Menge“). */
  set: (place: string) => string;
  /** The text field for the note of a new mark. */
  newNote: string;
  /** The text field for the note of a mark. */
  note: string;
  /** When it was set; when it was done. */
  setAt: (when: string) => string;
  doneAt: (when: string) => string;
  /** The state word of an open mark. */
  open: string;
  /** The buttons of a mark. */
  done: string;
  reopen: string;
  remove: string;
  toItem: string;
  /** Said instead of „als offenen Punkt aufnehmen“ once it was taken over. */
  inItems: string;
  /** The topic of the open item taken over from a mark. */
  itemTopic: (place: string, note: string | undefined) => string;
  /** Said when the item is in the list. */
  itemAdded: (oz: string) => string;
  /** The key „!“ on a place that already has an open mark: none is added. */
  already: (place: string) => string;
}

/** The two views and the long-text switches above the grid. */
export interface LvGridViewWords {
  group: string;
  names: Record<GridView, string>;
  tips: Record<GridView, string>;
  /** „Tabelle mit Langtext“: the column Langtext on or off. */
  longColumn: { label: string; tip: string };
  /** „Langtexte auf/zu“: every long text open, or one line each. */
  allLong: { open: string; close: string; tip: string };
}

/** The Eingabemodus (screen half): Menge or EP typed down one column. */
export interface LvGridTypingWords {
  button: string;
  tip: string;
  columns: Record<TypingColumn, string>;
  scopes: Record<TypingScope, string>;
  /** The field „Grund / Quelle“ (may stay empty). */
  reason: string;
  start: string;
  cancel: string;
  /** The line while the mode runs: column, how many rows are left, the reason (or none). */
  running: (column: string, left: number, reason: string) => string;
  end: string;
  /** The accessible name of the input in the cell. */
  input: (column: string, oz: string) => string;
}

/** The one question before every „entfallen“ position leaves the LV. */
export interface LvGridGoneWords {
  button: (n: number) => string;
  question: (n: number) => string;
  yes: string;
  no: string;
}

/** The position window (Baum: double-click or Enter). */
export interface LvGridWindowWords {
  title: (oz: string) => string;
  /** „Grund / Quelle“ for the Menge and the EP changed in the window; may stay empty. */
  reason: string;
  save: string;
  close: string;
}

/** The three ways to insert a title. */
export type OutlineInsertKind = OutlineInsert['kind'];
export const OUTLINE_INSERTS: readonly OutlineInsertKind[] = ['before', 'after', 'sub'];

/**
 * „Titel davor“, „Titel danach“, „Untertitel“ (bar and context menu), the preview with „OZ neu“ and the
 * icon „Gliederung“ that opens the shared page „Gliederung und Nummerierung“ at the bar.
 */
export interface LvGridOutlineWords {
  /** The icon „Gliederung“: its accessible name; `tip` its tooltip. */
  button: string;
  tip: string;
  /** The panel at the icon: its accessible name and its close button. */
  panel: string;
  close: string;
  /** The group of the insert buttons in the bar, and the context menu's name. */
  group: string;
  menu: string;
  insert: Record<OutlineInsertKind, string>;
  tips: Record<OutlineInsertKind, string>;
  /** No row under the cursor to insert at. */
  noTitle: string;
  preview: {
    /** The line's lead („Vorschau“). */
    head: string;
    /** The column beside „OZ“. */
    ozNew: string;
    /** An OZ that changes, in the column „OZ neu“ („→ 1.03“). */
    changed: (oz: string) => string;
    /** The column „OZ“ of a title that is new. */
    fresh: string;
    /** „2 Titel bekommen eine neue OZ, 9 Positionen mit ihnen“. */
    summary: (titles: number, positions: number) => string;
    /** Said when the mask grows an Untertitel level. */
    mask: string;
    take: string;
    drop: string;
    /** Said after „verwerfen“. */
    dropped: string;
  };
}

/** Baum as in AVA programs: the LV row on top and the sign of a position's kind. */
export interface LvGridTreeWords {
  /** The kind sign of the LV row („LV“). */
  lvRow: string;
  net: string;
  vat: (rate: number) => string;
  gross: string;
  /**
   * One letter per kind that is not a normal position (B, W, Z …) and its name for the tooltip and the
   * screen reader. A normal position carries no sign: only what differs from the rule is marked.
   */
  kindSigns: Record<Exclude<PositionKind, 'normal'>, string>;
  kindNames: Record<PositionKind, string>;
}

/** Every word and sign the grid needs beyond the `Design` — in the layout's voice. */
export interface LvGridWords {
  views: LvGridViewWords;
  /** Inserting titles and the icon „Gliederung“; without them the grid offers neither. */
  outline?: LvGridOutlineWords;
  /** The LV row and the kind signs of Baum; without them Baum draws neither. */
  tree?: LvGridTreeWords;
  typing: LvGridTypingWords;
  gone: LvGridGoneWords;
  window: LvGridWindowWords;
  /** The accessible name of the table. */
  table: string;
  cols: Record<string, string>;
  /**
   * The full name of a column whose head is a short word („ME“ → „Mengeneinheit“): its tooltip and
   * its accessible name, and the name of its editor.
   */
  colNames?: Record<string, string>;
  /** A value nobody has given: never 0. The visible word or sign (the frame: „–“). */
  missing: string;
  /**
   * The accessible name and tooltip of `missing` where it is a sign, not a word (the frame: „fehlt“), so a
   * screen reader never reads the sign. Without it the word is its own name.
   */
  missingName?: string;
  /** The switch „Prüfmarken“ at the end of the bar: its name and tooltip. */
  checkMarks: { label: string; tip: string };
  /**
   * Prüfmarken set by hand: the sign in the grid, the key „!“ and the section „Prüfmarken“
   * in „Eigenschaften“. Without them the grid draws no mark and offers none.
   */
  marks?: LvGridMarkWords;
  /** Tooltip of „—“ in a row whose kind has no quantity (Ausführungsbeschreibung, Text). */
  noQuantity: string;
  withoutGp: string;
  notInSum: string;
  edited: string;
  conflict: string;
  manual: string;
  newShort: string;
  preamble: string;
  fromRooms: (n: number, one: string, many: string) => string;
  subject: Record<string, string>;
  subjects: Record<string, string>;
  skipped: (n: number) => string;
  status: Record<StatusKind, string>;
  titleCount: (n: number) => string;
  expand: (title: string) => string;
  collapse: (title: string) => string;
  sum: string;
  noPrices: string;
  unlockAsk: (n: number) => string;
  reasonLabel: string;
  reasonHint: string;
  moreColumns: (n: number) => string;
  hiddenColumns: (names: string) => string;
  hiddenHead: string;
  hiddenNote: string;
  showColumn: string;
  hideColumn: (name: string) => string;
  resize: (name: string) => string;
  grip: string;
  noLv: string;
  noHit: string;
  partial: string;
  keys: string;
  folds: { group: string; names: Record<TitleFold, string>; tips: Record<TitleFold, string> };
  /**
   * The head of the table (the frame's): one fold button in steps (its name for the step it leads to:
   * `step` 0 the titles only, 1 … depth − 1 a level, `depth` everything), the filter, „+“ with its menu,
   * the search and the column entry in „+“.
   */
  head: {
    fold: (next: number, depth: number) => string;
    filter: string;
    search: string;
    plus: string;
    column: string;
  };
  /** The sum row's word with the LV's name („Summe LV Bodenbelag“); without it `sum`. */
  sumOf?: (lv: string) => string;
  /**
   * „Eigenschaften“ in tabs: a position's (Position · Menge · Preis · Text) and the whole table's
   * (its head, Gliederung · Spalten, the columns' lead).
   */
  propertyTabs: {
    group: string;
    position: string;
    quantity: string;
    price: string;
    text: string;
    /** `type`: the kind in the type line („Tabelle“); `head`: what the table's properties hold, on pointing at it. */
    table: { kind: string; type: string; head: string; outline: string; columns: string; columnsLead: string; display: string };
  };
  /** Row height and text size of the table, in named steps (its properties, tab „Darstellung“). */
  size: {
    row: string;
    text: string;
    rowSteps: Record<RowStep, string>;
    textSteps: Record<TextStep, string>;
  };
  /** What the table's commands say (`LvTableTexts`). */
  commands: LvTableTexts;
  parts: LvRowDetailsWords;
}

export interface LvGridSetup {
  /** Where the surface is remembered: `lvs.grid.<id>`. The frame: `frame`. */
  id: string;
  words: LvGridWords;
  /** The layout's short message; with `undo` it offers „Rückgängig“. */
  hint: (text: string, undo?: boolean) => void;
  /** The columns in order and starting width. Without: `LV_GRID_COLUMNS`. */
  columns?: readonly LvColumn[];
  /** How the layout writes a field and a price (undo labels, log). Without: the engine's paths. */
  writeField?: (key: string, field: OverridableField, value: string | number, reason: string) => void;
  writePrice?: (key: string, value: number | null, reason: string) => void | Promise<void>;
  /** A jump to a position shows the grid (the frame selects the station). */
  showTable?: (p: Position) => void;
  /** „aus n Räumen“ in the Herkunft column: the layout shows the row details (opens „Eigenschaften“). */
  openDetails?: (positionKey: string) => void;
  /** Where the surface is kept; without: `localStorage` (blocked storage is fine). */
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
}

/**
 * The grid's columns: the order of the layout Stapel; the widths near the design's table (OZ 92 ·
 * Menge 74 · ME 34 · EP 66 · GP 84), a little wider where the grip and the steps of the Gliederung
 * need it; „ME“ as narrow as its values (m², St, psch). A width dragged by hand (`GridSurface.widths`) wins.
 */
export const LV_GRID_COLUMNS: readonly LvColumn[] = [
  { k: 'oz', w: 112 },
  // No column „Art“: the headings of every level stand in „Kurztext“, as in „Baum“;
  // a position that is not a normal one carries its kind sign in the OZ cell.
  { k: 'short', w: 340, edit: 'shortText' },
  { k: 'long', w: 360, edit: 'longText' },
  { k: 'qty', w: 80, n: true, edit: 'quantity' },
  { k: 'unit', w: 40 },
  { k: 'ep', w: 72, n: true, edit: 'unitPrice' },
  { k: 'gp', w: 90, n: true },
  { k: 'kg', w: 70 },
  { k: 'sync', w: 130 },
  // „Herkunft“ is not a column of the frame grid: the breakdown is in „Eigenschaften“.
  { k: 'status', w: 120 },
];

/** Columns that never go, neither by width nor by choice. */
export const LV_GRID_FIXED: readonly string[] = ['oz', 'short', 'qty', 'unit', 'ep', 'gp'];

/** The columns of the view „Baum“, the classic LV: the fixed ones, nothing else. */
export const LV_TREE_COLUMNS: readonly string[] = LV_GRID_FIXED;

/* ---------- the model ---------- */

interface GridFit {
  width: number | null;
  /** Columns shown on purpose with „+ n Spalten“ (this session). */
  shown: string[];
  /** The list of hidden columns is open. */
  listOpen: boolean;
}

export interface LvGridModel {
  readonly setup: LvGridSetup;
  readonly table: LvTable;
  readonly view: ViewSource & { set: (p: ViewPatch) => void };
  surface(): GridSurface;
  setSurface(patch: Partial<GridSurface> | ((s: GridSurface) => Partial<GridSurface>)): void;
  fit(): GridFit;
  setFit(patch: Partial<GridFit>): void;
  /** The columns that gave way for lack of width. */
  hidden(): LvColumn[];
  /** The title view: apply it to the closed titles (`closedFor`) and remember it. */
  setFold(fold: TitleFold): void;
  /** „Tabelle“ or „Baum“; the cursor stays in its column where the other view has it. */
  setView(view: GridView): void;
  /** „Tabelle mit Langtext“ on or off; the cursor stays in its column. */
  setLongColumn(on: boolean): void;
  /** A click on a title, in the title view's way. */
  clickTitle(key: string): void;
  subscribe(listener: () => void): () => void;
  /** Run a change of the columns and keep the cursor in the column it stood in (by key). */
  keepColumn(change: () => void): void;
  /** The insert preview, the context menu and the panel „Gliederung“. */
  outline(): OutlineUi;
  setOutline(patch: Partial<OutlineUi>): void;
}

/** What the grid shows around an insert: the preview of a plan that changes OZ, the menu, the panel. */
export interface OutlineUi {
  pending: { request: OutlineInsert; plan: Extract<OutlinePlan, { ok: true }> } | null;
  /** The context menu at the pointer, for the title `title` (and from the position `from`). */
  menu: { x: number; y: number; title: string; from?: string } | null;
  /** The panel „Gliederung und Nummerierung“ at the icon is open. */
  panel: boolean;
  /** The filter line over the grid is open (the head's filter button). */
  filter?: boolean;
  /** The tab of a position in „Eigenschaften“ chosen last: a new row keeps it. */
  tab?: PositionTab;
}

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** The titles of the open LV, in order. */
function titleKeysNow(): string[] {
  const p = useStore.getState().project;
  if (!p) return [];
  const keys = p.titles.map((t) => t.key);
  for (const x of p.positions) if (!x.flags.isRemoved && !keys.includes(x.title)) keys.push(x.title);
  return keys;
}

/** Make the grid of a layout: its table (cursor, editor, keys, clipboard), its view and its surface. */
export function lvGrid(setup: LvGridSetup): LvGridModel {
  const storage = setup.storage === undefined ? defaultStorage() : setup.storage;
  const columns = setup.columns ?? LV_GRID_COLUMNS;
  const fixed = LV_GRID_FIXED.filter((k) => columns.some((c) => c.k === k));
  const view = lvTableView({ cur: { r: 0, c: 1 } });
  let surface = readSurface(storage, setup.id);
  let fit: GridFit = { width: null, shown: [], listOpen: false };
  let outline: OutlineUi = { pending: null, menu: null, panel: false, filter: false };
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const l of listeners) l();
  };
  const visible = () => {
    const a = view.getState();
    const all = visibleColumns(columns, a.colOn, a.narrow, columnData(), fixed);
    if (surface.view === 'baum') return all.filter((c) => LV_TREE_COLUMNS.includes(c.k));
    return surface.longColumn ? all : all.filter((c) => c.k !== 'long');
  };
  const fitted = () => gridColumns(visible(), fit.width, surface.widths, fit.shown);
  const table = lvTable({
    view,
    set: view.set,
    // The table's commands walk the columns that are drawn: the ones that gave way are not in it.
    get columns() {
      const keep = new Set(fitted().cols.map((c) => c.k));
      return columns.filter((c) => keep.has(c.k));
    },
    fixed,
    // The Gliederung: titles with their depth, a Titel holding only Untertitel, a title without positions.
    outline: true,
    texts: setup.words.commands,
    hint: setup.hint,
    // „Grund / Quelle“ is offered for every value by hand and never has to be filled.
    reasonOptional: true,
    ...(setup.writeField ? { writeField: setup.writeField } : {}),
    ...(setup.writePrice ? { writePrice: setup.writePrice } : {}),
    showTable: (p) => {
      setup.showTable?.(p);
      return {};
    },
  });
  const model: LvGridModel = {
    setup,
    table,
    view,
    surface: () => surface,
    setSurface(patch) {
      const next = repairSurface({ ...surface, ...(typeof patch === 'function' ? patch(surface) : patch) });
      surface = next;
      writeSurface(storage, setup.id, next);
      tell();
    },
    fit: () => fit,
    setFit(patch) {
      fit = { ...fit, ...patch };
      tell();
    },
    hidden: () => fitted().hidden,
    setFold(fold) {
      const rows = table.rows();
      const current = rows[view.getState().cur.r]?.title ?? null;
      model.setSurface({ fold });
      view.set({ closed: closedFor(fold, titleKeysNow(), current), editing: null, unlockAsk: null });
    },
    setView(next) {
      model.keepColumn(() => model.setSurface({ view: next }));
      view.set({ editing: null, unlockAsk: null });
    },
    setLongColumn(on) {
      model.keepColumn(() => model.setSurface({ longColumn: on }));
    },
    clickTitle(key) {
      view.set((a) => ({ closed: titleClick(surface.fold, a.closed, titleKeysNow(), key) }));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    keepColumn(change) {
      const key = table.cols()[view.getState().cur.c]?.k;
      change();
      const c = table.cols().findIndex((x) => x.k === key);
      view.set((a) => ({ cur: { r: a.cur.r, c: c >= 0 ? c : Math.min(a.cur.c, Math.max(0, table.cols().length - 1)) } }));
    },
    outline: () => outline,
    setOutline(patch) {
      outline = { ...outline, ...patch };
      tell();
    },
  };
  return model;
}

function useGrid(grid: LvGridModel): { surface: GridSurface; fit: GridFit } {
  const surface = useSyncExternalStore(grid.subscribe, grid.surface, grid.surface);
  const fit = useSyncExternalStore(grid.subscribe, grid.fit, grid.fit);
  return { surface, fit };
}

/* ---------- signs ---------- */

function Sign({ d }: { d: string }) {
  return (
    <svg data-lv-grid-sign="" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d={d} />
    </svg>
  );
}

/* ---------- the bar ---------- */

/** The views' signs in the head: Tabelle a sheet with a head row, Baum a stem with branches. */
const VIEW_SIGN: Record<GridView, string> = {
  tabelle: 'M3 4h14v12H3z M3 8h14 M8 8v8',
  baum: 'M4 3v12 M4 6h5 M4 12h5 M11 4h6v4h-6z M11 10h6v4h-6z',
};

/**
 * ONE button for the titles, in steps: only the titles → level 1 → level 2 → … → everything open,
 * then back. It replaces the three title views; the window „Gliederung“ gives the overview.
 */
function FoldStepButton({ grid }: { grid: LvGridModel }) {
  const w = grid.setup.words.head;
  const closed = useSyncExternalStore(grid.view.subscribe, () => grid.view.getState().closed);
  // The titles themselves (a stable reference), their keys derived here: a selector that maps would loop.
  const titles = useStore((s) => s.project?.titles);
  const keys = useMemo(() => titles?.map((t) => t.key) ?? NO_KEYS, [titles]);
  const depth = foldDepth(keys);
  const next = nextFoldStep(keys, closed);
  return (
    <button
      type="button"
      data-lv-grid-fold-step={foldStepOf(keys, closed)}
      aria-label={w.fold(next, depth)}
      title={w.fold(next, depth)}
      disabled={keys.length === 0}
      onClick={() => {
        // The step decides alone: a click on a title then opens or closes that one only.
        if (grid.surface().fold !== 'offen') grid.setSurface({ fold: 'offen' });
        grid.view.set({ closed: closedForStep(keys, next), editing: null, unlockAsk: null });
      }}
    >
      <Sign d="M4 5h12 M7 10h9 M10 15h6 M4 8l2 2-2 2" />
    </button>
  );
}

const NO_KEYS: string[] = [];

/** The filter: opens the line with the Gewerk and the kind of change over the grid. */
function FilterButton({ grid }: { grid: LvGridModel }) {
  const w = grid.setup.words.head;
  const open = useOutline(grid).filter === true;
  return (
    <button type="button" data-lv-grid-filter-button="" aria-pressed={open} aria-label={w.filter} title={w.filter} onClick={() => grid.setOutline({ filter: !open })}>
      <Sign d="M3 4h14l-5.5 6.5V16l-3-1.5v-4z" />
    </button>
  );
}

/**
 * The search in the head: the kit's one field with the magnifier (Strg+F puts the focus in it,
 * `openSearch`). Typing searches the table, the hits stand after it; Escape or an empty field ends it.
 */
function GridSearch({ grid }: { grid: LvGridModel }) {
  const w = grid.setup.words.head;
  const { texts } = useDesign();
  const search = useSyncExternalStore(grid.view.subscribe, () => grid.view.getState().search);
  const hits = useStore((s) => (search ? cursorRows(s, {}, grid.table.filter()).length : null));
  return (
    <SearchField
      label={w.search}
      value={search ?? ''}
      onChange={(v) => grid.table.binding.set((x) => ({ search: v === '' ? null : v, cur: { r: 0, c: x.cur.c } }))}
      onEscape={() => grid.table.binding.set({ search: null })}
      {...(hits === null ? {} : { count: texts.lvTable.hit(hits) })}
      inputData={{ 'data-search': '', 'aria-keyshortcuts': 'Control+F' }}
      data={{ 'data-lv-grid-search': '' }}
    />
  );
}

/**
 * „+“: Titel davor, Titel danach, Untertitel at the cursor row, and a column („+ n Spalten“ in the head).
 * The menu carries where its button stands on screen (`--lv-grid-plus-x`, `--lv-grid-plus-y`: its left
 * edge and its foot), for a layout whose bar scrolls and would cut a menu hung from the button; it
 * closes when a box around the button scrolls or the window changes size, so it never stands apart.
 */
function PlusMenu({ grid }: { grid: LvGridModel }) {
  const w = grid.setup.words;
  const [open, setOpen] = useState<{ x: number; y: number } | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(null);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null);
    };
    const moved = (e: Event) => {
      if (e.type === 'resize' || (e.target instanceof Node && box.current && e.target !== box.current && e.target.contains(box.current))) setOpen(null);
    };
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', esc);
    window.addEventListener('scroll', moved, true);
    window.addEventListener('resize', moved);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', esc);
      window.removeEventListener('scroll', moved, true);
      window.removeEventListener('resize', moved);
    };
  }, [open]);
  const hidden = grid.hidden().length + (grid.fit().shown.length > 0 ? 1 : 0);
  const toggle = (button: HTMLElement) => {
    const at = button.getBoundingClientRect();
    setOpen(open ? null : { x: at.left, y: at.bottom });
  };
  const place = open ? ({ '--lv-grid-plus-x': `${open.x}px`, '--lv-grid-plus-y': `${open.y}px` } as CSSProperties) : undefined;
  return (
    <span data-lv-grid-plus="" ref={box}>
      <button
        type="button"
        data-lv-grid-plus-button=""
        aria-haspopup="menu"
        aria-expanded={open !== null}
        aria-label={w.head.plus}
        title={w.head.plus}
        onClick={(e) => toggle(e.currentTarget)}
      >
        <Sign d="M10 4v12 M4 10h12" />
      </button>
      {open ? (
        <div data-lv-grid-plus-menu="" role="menu" aria-label={w.head.plus} style={place} onClickCapture={() => setTimeout(() => setOpen(null), 0)}>
          <InsertButtons grid={grid} />
          <button
            type="button"
            role="menuitem"
            data-lv-grid-plus-column=""
            disabled={hidden === 0}
            onClick={() => grid.setFit({ listOpen: true })}
          >
            {w.head.column}
          </button>
        </div>
      ) : null}
    </span>
  );
}

/** „Prüfmarken“: missing quantities and prices highlighted; remembered with the surface. */
function MarksButton({ grid }: { grid: LvGridModel }) {
  const w = grid.setup.words.checkMarks;
  const { surface } = useGrid(grid);
  return (
    <button
      type="button"
      data-lv-grid-marks-button=""
      aria-pressed={surface.marks}
      title={w.tip}
      onClick={() => grid.setSurface((s) => ({ marks: !s.marks }))}
    >
      {w.label}
    </button>
  );
}

/** A missing value: the layout's word or sign; where it is a sign, its name is said instead („fehlt“). */
function MissingSign({ w }: { w: Pick<LvGridWords, 'missing' | 'missingName'> }) {
  const { classes } = useDesign();
  const name = w.missingName ?? w.missing;
  return name === w.missing ? (
    <span data-lv-grid-missing="" className={classes.warning}>
      {w.missing}
    </span>
  ) : (
    <span data-lv-grid-missing="" className={classes.warning} role="img" aria-label={name} title={name}>
      {w.missing}
    </span>
  );
}

/** An open Prüfmarke: the layout's sign, named „Prüfmarke“ with its notes; the notes are its tooltip. */
function MarkSign({ w, marks }: { w: LvGridMarkWords; marks: readonly CheckMark[] }) {
  const notes = marks.map((m) => m.note).filter((n): n is string => !!n);
  const name = w.name(notes);
  return (
    <span data-check-mark="" role="img" aria-label={name} title={name}>
      {w.sign}
    </span>
  );
}

/** The open marks of a place as the grid draws them: a space and the sign, or nothing. */
function markSignOf(w: LvGridWords, p: Position, field: CheckMarkField | undefined): ReactNode {
  if (!w.marks) return null;
  const open = openMarksAt(p, field);
  return open.length > 0 ? (
    <>
      {' '}
      <MarkSign w={w.marks} marks={open} />
    </>
  ) : null;
}

/**
 * Set a Prüfmarke on the grid's current cell (the key „!“): on its value where the column has one
 * (Menge, EP, Kurztext, Langtext, Einheit), else on the whole position. Without a note and without a
 * dialog; the note is written in „Eigenschaften“. A place that has an open mark gets no second one by
 * the key. One log line and one undo step (the store's `markSet`).
 */
export function markCurrentCell(grid: LvGridModel): LvResult | null {
  const w = grid.setup.words.marks;
  const t = grid.table;
  const a = t.view();
  const p = t.rows()[a.cur.r];
  if (!w || !p) return null;
  const field = markFieldOf(t.cols()[a.cur.c]?.k);
  if (openMarksAt(p, field).length > 0) {
    const r: LvResult = { ok: false, grund: w.already(w.places[field ?? 'position']) };
    report(grid, r);
    return r;
  }
  const r = useStore.getState().markSet(p.key, field ? { field } : {});
  report(grid, r);
  return r;
}

/**
 * The cursor row is the store's selected position too (`selected`), so a command that acts on „the
 * position under the cursor“ (the palette's „Prüfmarke setzen“) acts on the grid's cursor row.
 */
function useCursorIsSelected(table: LvTable): void {
  useEffect(() => {
    const view = table.binding.view;
    const keep = () => {
      const p = table.rows()[view.getState().cur.r];
      const s = useStore.getState();
      if (p && s.selected !== p.key) s.select(p.key);
    };
    keep();
    let last = view.getState().cur;
    return view.subscribe(() => {
      const cur = view.getState().cur;
      if (cur === last) return;
      last = cur;
      keep();
    });
  }, [table]);
}

/* ---------- the grid ---------- */

/** What is being dragged: rows (by key) or a title. Not view state: it lives for one gesture. */
const drag: { keys: string[]; title: string | null } = { keys: [], title: null };

/**
 * The views as two buttons side by side (one on, the other off), then „Langtext“
 * (the column, only in Tabelle) and „Langtexte auf/zu“. Words, not signs: a choice is read at once.
 */
function ViewButtons({ grid }: { grid: LvGridModel }) {
  const w = grid.setup.words.views;
  const { surface } = useGrid(grid);
  const allLong = useSyncExternalStore(grid.view.subscribe, () => grid.view.getState().allLong);
  return (
    <>
      <div role="group" aria-label={w.group} data-lv-grid-views="">
        {GRID_VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={surface.view === v}
            title={w.tips[v]}
            data-lv-grid-view-button={v}
            aria-label={w.names[v]}
            onClick={() => grid.setView(v)}
          >
            <Sign d={VIEW_SIGN[v]} />
            <span data-lv-grid-view-word="">{w.names[v]}</span>
          </button>
        ))}
      </div>
      <div role="group" aria-label={w.longColumn.label} data-lv-grid-long-texts="">
        {surface.view === 'tabelle' ? (
          <button
            type="button"
            aria-pressed={surface.longColumn}
            title={w.longColumn.tip}
            data-lv-grid-long-column=""
            onClick={() => grid.setLongColumn(!surface.longColumn)}
          >
            {w.longColumn.label}
          </button>
        ) : null}
        <button
          type="button"
          aria-pressed={allLong}
          title={w.allLong.tip}
          data-lv-grid-all-long={allLong ? 'auf' : 'zu'}
          onClick={() => grid.view.set((a) => ({ allLong: !a.allLong, open: a.allLong ? {} : a.open }))}
        >
          {allLong ? w.allLong.close : w.allLong.open}
        </button>
      </div>
    </>
  );
}

/** The column of the grid a typing mode writes into. */
const TYPING_COLUMN_KEY: Record<TypingColumn, string> = { menge: 'qty', ep: 'ep' };

/**
 * Put the cursor on a row of the running Eingabemodus, in its column: the row is opened if a Titel
 * hides it (`jumpTo`).
 */
function typingGo(grid: LvGridModel, key: string, column: TypingColumn): void {
  const t = grid.table;
  let r = t.rows().findIndex((p) => p.key === key);
  if (r < 0) {
    t.jumpTo(key);
    r = t.rows().findIndex((p) => p.key === key);
  }
  const c = t.cols().findIndex((x) => x.k === TYPING_COLUMN_KEY[column]);
  if (r >= 0) grid.view.set({ cur: { r, c: c >= 0 ? c : grid.view.getState().cur.c }, editing: null, unlockAsk: null, sel: [] });
}

/** End the running mode: one log line; the grid gets the keys back. */
function typingStop(grid: LvGridModel): void {
  const r = useStore.getState().typingEnd();
  if (r.ok && r.text) grid.setup.hint(r.text);
  else if (!r.ok && r.grund) grid.setup.hint(r.grund);
  document.querySelector<HTMLElement>('[data-lv-grid-table]')?.focus();
}

/** The button of the Eingabemodus: opens its start line; pressed while the mode runs. */
function TypingButton({ grid, open, setOpen }: { grid: LvGridModel; open: boolean; setOpen: (b: boolean) => void }) {
  const w = grid.setup.words.typing;
  const running = useStore((s) => s.typing !== null);
  return (
    <button
      type="button"
      data-lv-grid-typing-button=""
      aria-pressed={open || running}
      aria-expanded={open}
      title={w.tip}
      disabled={running}
      onClick={() => setOpen(!open)}
    >
      {w.button}
    </button>
  );
}

/**
 * The start line of the Eingabemodus: Menge or EP, only the rows whose value is missing or all, and
 * one „Grund / Quelle“ that may stay empty. While it runs: what it types, how many rows are left, and
 * „Beenden“ (Escape in the cell does the same).
 */
function TypingLine({ grid, open, setOpen }: { grid: LvGridModel; open: boolean; setOpen: (b: boolean) => void }) {
  const w = grid.setup.words.typing;
  const typing = useStore((s) => s.typing);
  const project = useStore((s) => s.project);
  const cur = useSyncExternalStore(grid.view.subscribe, () => grid.view.getState().cur);
  const [column, setColumn] = useState<TypingColumn>('menge');
  const [scope, setScope] = useState<TypingScope>('fehlt');
  const [reason, setReason] = useState('');
  // biome-ignore lint/correctness/useExhaustiveDependencies: the rows left change with the project, the mode and the cursor
  const left = useMemo(() => {
    if (!typing) return 0;
    const rows = typingRows(useStore.getState());
    const here = grid.table.rows()[cur.r]?.key;
    const at = rows.findIndex((p) => p.key === here);
    return at < 0 ? rows.length : rows.length - at;
  }, [typing, project, cur, grid]);
  if (typing) {
    return (
      <div data-lv-grid-typing="running" role="status">
        <span>{w.running(w.columns[typing.column], left, typing.reason)}</span>
        <button type="button" data-lv-grid-typing-end="" onClick={() => typingStop(grid)}>
          {w.end}
        </button>
      </div>
    );
  }
  if (!open) return null;
  const start = () => {
    const r = useStore.getState().typingStart(column, reason, scope);
    if (!r.ok) {
      grid.setup.hint(r.grund ?? '');
      return;
    }
    setOpen(false);
    setReason('');
    // Every row of the mode can be reached: the Titel open, no filter, no search.
    grid.view.set({ closed: {}, search: null, filter: 'alle', gewerk: null });
    const first = useStore.getState().typingNext(null);
    if (first) typingGo(grid, first, column);
  };
  return (
    <div data-lv-grid-typing="start" role="group" aria-label={w.button}>
      <span role="group" aria-label={w.button}>
        {(['menge', 'ep'] as const).map((c) => (
          <button key={c} type="button" aria-pressed={column === c} data-lv-grid-typing-column={c} onClick={() => setColumn(c)}>
            {w.columns[c]}
          </button>
        ))}
      </span>
      <span role="group" aria-label={w.button}>
        {(['fehlt', 'alle'] as const).map((x) => (
          <button key={x} type="button" aria-pressed={scope === x} data-lv-grid-typing-scope={x} onClick={() => setScope(x)}>
            {w.scopes[x]}
          </button>
        ))}
      </span>
      <label>
        <span>{w.reason}</span>
        <input
          data-lv-grid-typing-reason=""
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              start();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setOpen(false);
            }
          }}
        />
      </label>
      <button type="button" data-lv-grid-typing-start="" onClick={start}>
        {w.start}
      </button>
      <button type="button" onClick={() => setOpen(false)}>
        {w.cancel}
      </button>
    </div>
  );
}

/** The input of the Eingabemodus in its cell: Enter writes and goes on, Tab skips, Escape ends. */
function TypingInput({ grid, p, column }: { grid: LvGridModel; p: Position; column: TypingColumn }) {
  const w = grid.setup.words.typing;
  const { classes } = useDesign();
  const [value, setValue] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  const write = (input: string) => {
    const r = useStore.getState().typingWrite(p.key, input);
    if (!r.ok) {
      setProblem(r.grund);
      return;
    }
    if (r.next) typingGo(grid, r.next, column);
    else typingStop(grid);
  };
  return (
    <>
      <input
        ref={ref}
        data-lv-grid-typing-input=""
        data-lv-grid-editor=""
        aria-label={w.input(w.columns[column], p.oz)}
        inputMode="decimal"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setProblem(null);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            write(value);
          } else if (e.key === 'Tab') {
            e.preventDefault();
            write('');
          } else if (e.key === 'Escape') {
            e.preventDefault();
            typingStop(grid);
          }
        }}
      />
      {problem ? (
        <span data-lv-grid-problem="" role="alert" className={classes.warning}>
          {problem}
        </span>
      ) : null}
    </>
  );
}

/**
 * „n entfallene entfernen“ („Tabula rasa“): shown only while the LV has positions
 * that are „entfallen“; one question in the bar, then one undo step (the engine's `removeGonePositions`).
 */
function GoneButton({ grid }: { grid: LvGridModel }) {
  const w = grid.setup.words.gone;
  const n = useStore((s) => (s.project ? s.gonePositionCount() : 0));
  const [asking, setAsking] = useState(false);
  if (n === 0) return null;
  if (!asking) {
    return (
      <button type="button" data-lv-grid-gone="" onClick={() => setAsking(true)}>
        {w.button(n)}
      </button>
    );
  }
  return (
    <span data-lv-grid-gone-question="" role="group" aria-label={w.question(n)}>
      <span>{w.question(n)}</span>
      <button
        type="button"
        data-lv-grid-gone-yes=""
        onClick={() => {
          setAsking(false);
          report(grid, useStore.getState().removeGonePositions());
        }}
      >
        {w.yes}
      </button>
      <button type="button" data-lv-grid-gone-no="" onClick={() => setAsking(false)}>
        {w.no}
      </button>
    </span>
  );
}

/* ---------- titles inserted from the grid, the icon „Gliederung“ ---------- */

/**
 * Grids whose table takes the keyboard focus back at their next drawing: after an insert was taken,
 * dropped, written at once or refused, the button or menu item that had the focus is gone (the
 * preview gives way to the table again), and without this the keys would go nowhere.
 */
const refocus = new WeakSet<LvGridModel>();

/** Where a grid's rows stood scrolled when its table gave way to the preview; given back when it returns. */
const scrolledAt = new WeakMap<LvGridModel, { top: number; left: number }>();

function useOutline(grid: LvGridModel): OutlineUi {
  return useSyncExternalStore(grid.subscribe, grid.outline, grid.outline);
}

/**
 * Insert a title: planned on a copy first (`planOutline`). A plan that changes an OZ waits as the
 * preview „OZ neu“ until „übernehmen“; one that changes none is written at once. A refusal says why.
 */
export function requestOutline(grid: LvGridModel, request: OutlineInsert): void {
  const plan = useStore.getState().planOutline(request);
  if (!plan.ok) {
    refocus.add(grid);
    grid.setOutline({ menu: null });
    grid.setup.hint(plan.grund);
    return;
  }
  if (planChangesOz(plan)) {
    grid.view.set({ editing: null, unlockAsk: null });
    grid.setOutline({ pending: { request, plan }, menu: null, panel: false });
    return;
  }
  takeOutline(grid, request);
}

/** „übernehmen“ (or a plan without a changed OZ): one log line, one undo step; the new title is shown open. */
export function takeOutline(grid: LvGridModel, request: OutlineInsert): void {
  const r = useStore.getState().insertOutline(request);
  refocus.add(grid);
  grid.setOutline({ pending: null, menu: null });
  report(grid, r);
  const key = r.ok ? r.keys[0] : undefined;
  if (!key) return;
  grid.view.set((a) => {
    const closed = { ...a.closed };
    for (const k of Object.keys(closed)) if (k === key || key.startsWith(`${k}.`)) delete closed[k];
    return { closed };
  });
}

/** „verwerfen“: nothing is written, LV and mask stay as they were. */
export function dropOutline(grid: LvGridModel): void {
  refocus.add(grid);
  grid.setOutline({ pending: null });
  const w = grid.setup.words.outline;
  if (w) grid.setup.hint(w.preview.dropped);
}

/** The bar's insert: at the cursor row's title; „Untertitel“ from the cursor row on. */
function insertAtCursor(grid: LvGridModel, kind: OutlineInsertKind): void {
  const w = grid.setup.words.outline;
  const p = grid.table.rows()[grid.view.getState().cur.r];
  if (!p) {
    if (w) grid.setup.hint(w.noTitle);
    return;
  }
  requestOutline(grid, kind === 'sub' ? { kind, title: p.title, from: p.key } : { kind, title: p.title });
}

/** „Titel davor“, „Titel danach“, „Untertitel“ in the bar: at the cursor row. */
function InsertButtons({ grid }: { grid: LvGridModel }) {
  const w = grid.setup.words.outline;
  const { pending } = useOutline(grid);
  const hasProject = useStore((s) => s.project !== null);
  if (!w) return null;
  return (
    <div role="group" aria-label={w.group} data-lv-grid-insert="">
      {OUTLINE_INSERTS.map((k) => (
        <button
          key={k}
          type="button"
          data-lv-grid-insert-button={k}
          title={w.tips[k]}
          disabled={pending !== null || !hasProject}
          onClick={() => insertAtCursor(grid, k)}
        >
          {w.insert[k]}
        </button>
      ))}
    </div>
  );
}

/** The context menu of a row (right click): the three inserts at that row. */
function OutlineMenu({ grid }: { grid: LvGridModel }) {
  const w = grid.setup.words.outline;
  const { menu } = useOutline(grid);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const away = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) grid.setOutline({ menu: null });
    };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [menu, grid]);
  if (!w || !menu) return null;
  const go = (k: OutlineInsertKind) =>
    requestOutline(grid, k === 'sub' && menu.from ? { kind: k, title: menu.title, from: menu.from } : { kind: k, title: menu.title });
  return (
    <div
      ref={ref}
      data-lv-grid-menu=""
      role="menu"
      aria-label={w.menu}
      style={{ left: `${menu.x}px`, top: `${menu.y}px` }}
      onKeyDown={(e) => {
        const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
        const at = items.indexOf(document.activeElement as HTMLElement);
        if (e.key === 'Escape') {
          e.preventDefault();
          grid.setOutline({ menu: null });
          document.querySelector<HTMLElement>('[data-lv-grid-table]')?.focus();
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
        }
      }}
    >
      {OUTLINE_INSERTS.map((k) => (
        <button key={k} type="button" role="menuitem" data-lv-grid-menu-item={k} title={w.tips[k]} onClick={() => go(k)}>
          {w.insert[k]}
        </button>
      ))}
      <GoneButton grid={grid} />
    </div>
  );
}

/** Open the context menu of a row at the pointer (only where the layout gives the words). */
function openMenu(grid: LvGridModel, e: React.MouseEvent, title: string, from?: string): void {
  if (!grid.setup.words.outline || grid.outline().pending) return;
  e.preventDefault();
  grid.setOutline({ menu: { x: e.clientX, y: e.clientY, title, ...(from ? { from } : {}) } });
}

/**
 * The preview of an insert that changes OZ: the LV as it would be, „OZ“ and „OZ neu“
 * side by side, a changed one with its arrow and bold, a new title said so; under it how many change,
 * „verwerfen“ and „übernehmen“. Nothing is written before „übernehmen“; Escape is „verwerfen“.
 */
function OutlinePreview({ grid }: { grid: LvGridModel }) {
  const w = grid.setup.words;
  const o = w.outline;
  const { classes } = useDesign();
  const { pending } = useOutline(grid);
  const project = useStore((s) => s.project);
  const lvOptions = useStore((s) => s.lvOptions);
  const sourceValues = useStore((s) => s.sourceValues);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[data-lv-grid-preview-take]')?.focus();
  }, []);
  if (!o || !pending || !project) return null;
  const { plan, request } = pending;
  const rows = tablesRows(
    {
      project: { ...project, titles: plan.lv.titles, positions: plan.lv.positions },
      lvOptions: { ...lvOptions, mask: plan.mask ?? lvOptions.mask },
      sourceValues,
    },
    {},
    NO_FILTER,
    { outline: true },
  );
  const oldPosition = new Map(plan.positions.map((x) => [x.key, x.oz]));
  const oldTitle = new Map(plan.titles.map((x) => [x.keyNew ?? x.key, x.key]));
  return (
    <div
      ref={ref}
      data-lv-grid-preview=""
      role="region"
      aria-label={o.preview.head}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          dropOutline(grid);
        }
      }}
    >
      <div data-lv-grid-scroll="">
        <table data-lv-grid-table="" data-lv-grid-preview-table="" aria-label={o.preview.head}>
          <colgroup>
            <col data-lv-grid-col-width="oz" />
            <col data-lv-grid-col-width="oz" />
            <col />
            <col data-lv-grid-col-width="gp" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col" data-lv-grid-col="oz">
                {w.cols.oz ?? 'oz'}
              </th>
              <th scope="col" data-lv-grid-col="oz-new">
                {o.preview.ozNew}
              </th>
              <th scope="col" data-lv-grid-col="short">
                {w.cols.short ?? 'short'}
              </th>
              <th scope="col" data-lv-grid-col="gp" data-n="">
                {w.cols.gp ?? 'gp'}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              if (row.type === 'summe') return null;
              if (row.type === 'titel') {
                const key = row.key.slice(2);
                const fresh = plan.added.includes(key);
                const old = oldTitle.get(key) ?? key;
                const changed = fresh || old !== key;
                return (
                  <tr
                    key={row.key}
                    data-lv-grid-row="titel"
                    data-lv-grid-depth={row.depth}
                    data-new={fresh ? '' : undefined}
                    data-changed={changed ? '' : undefined}
                  >
                    <td data-lv-grid-cell="oz">{fresh ? <span className={classes.quiet}>{o.preview.fresh}</span> : titleOz(old)}</td>
                    <td data-lv-grid-cell="oz-new">{changed ? <span className={classes.strong}>{o.preview.changed(row.oz)}</span> : row.oz}</td>
                    <td data-lv-grid-cell="titel">
                      <span className={classes.strong}>{row.text}</span>
                    </td>
                    <td data-lv-grid-cell="gp" data-n="">
                      {row.sum === null ? '' : fmt(row.sum)}
                    </td>
                  </tr>
                );
              }
              const old = oldPosition.get(row.key);
              return (
                <tr key={row.key} data-lv-grid-row="position" data-lv-grid-depth={row.depth} data-changed={old ? '' : undefined}>
                  <td data-lv-grid-cell="oz">{old ?? row.oz}</td>
                  <td data-lv-grid-cell="oz-new">{old ? <span className={classes.strong}>{o.preview.changed(row.oz)}</span> : row.oz}</td>
                  <td data-lv-grid-cell="short">{row.shortText}</td>
                  <td data-lv-grid-cell="gp" data-n="">
                    {noValue(row.totalPrice) ? '' : fmt(row.totalPrice)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div data-lv-grid-preview-line="" role="status">
        <span>
          <span className={classes.strong}>{o.preview.head}</span> {o.preview.summary(plan.titles.length, plan.positions.length)}
          {plan.mask ? <> · {o.preview.mask}</> : null}
        </span>
        <button type="button" data-lv-grid-preview-drop="" onClick={() => dropOutline(grid)}>
          {o.preview.drop}
        </button>
        <button type="button" data-lv-grid-preview-take="" onClick={() => takeOutline(grid, request)}>
          {o.preview.take}
        </button>
      </div>
    </div>
  );
}

/** Baum's LV row on top: the LV's name, Netto, MwSt (the export's rate) and Brutto. */
function TreeLvRow({ grid, cols }: { grid: LvGridModel; cols: LvColumn[] }) {
  const w = grid.setup.words;
  const t = w.tree;
  const { classes } = useDesign();
  const s = useStore();
  const gewerk = useSyncExternalStore(grid.view.subscribe, () => grid.view.getState().gewerk);
  if (!t) return null;
  const total = lvTotal(s, gewerk ?? null);
  const rate = s.exportState?.pdfVat ?? 19;
  const vat = total.net === null ? null : Math.round(total.net * rate) / 100;
  const gross = total.net === null || vat === null ? null : total.net + vat;
  const money = (v: number | null) => (v === null ? <MissingSign w={w} /> : fmt(v));
  return (
    <tr data-lv-grid-row="lv">
      {cols.map((c) => {
        switch (c.k) {
          case 'oz':
            return (
              <td key={c.k} data-lv-grid-cell="oz">
                <span data-lv-grid-kind-sign="lv">{t.lvRow}</span>
              </td>
            );
          case 'short':
            return (
              <td key={c.k} data-lv-grid-cell="short">
                <span className={classes.strong}>{s.project?.name ?? ''}</span>
              </td>
            );
          case 'ep':
            return (
              <td key={c.k} data-lv-grid-cell="ep" data-lv-grid-sum-labels="">
                <div>{t.net}</div>
                <div>{t.vat(rate)}</div>
                <div>{t.gross}</div>
              </td>
            );
          case 'gp':
            return (
              <td key={c.k} data-lv-grid-cell="gp" data-n="" data-lv-grid-sums="">
                <div>{money(total.net)}</div>
                <div>{money(vat)}</div>
                <div className={classes.strong}>{money(gross)}</div>
              </td>
            );
          default:
            return <td key={c.k} data-lv-grid-cell={c.k} />;
        }
      })}
    </tr>
  );
}

/**
 * The LV grid with its bar. `width` fixes the measured width (tests, print); without it the grid
 * measures its box.
 */
export function LvGrid({ grid, width, barTarget }: { grid: LvGridModel; width?: number; barTarget?: HTMLElement | null }) {
  const { surface } = useGrid(grid);
  useCursorSelects(grid.table);
  useCursorIsSelected(grid.table);
  const project = useStore((s) => s.project?.name ?? null);
  const [typingOpen, setTypingOpen] = useState(false);
  const outlineUi = useOutline(grid);
  const { pending } = outlineUi;
  const root = useRef<HTMLElement>(null);
  // After an insert the table takes the keys again (its children are drawn by now).
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs whenever the outline state changed
  useEffect(() => {
    if (!refocus.has(grid) || pending) return;
    refocus.delete(grid);
    root.current?.querySelector<HTMLElement>('[data-lv-grid-table]')?.focus({ preventScroll: true });
  }, [outlineUi, grid, pending]);
  // A new LV starts in the remembered title view (when another LV is opened, not on every change).
  useEffect(() => {
    if (project === null) return;
    grid.view.set({ closed: closedFor(grid.surface().fold, titleKeysNow(), null) });
  }, [project, grid]);
  const style = { '--lv-grid-row': `${surface.rowHeight}px`, '--lv-grid-text': `${surface.textSize}px` } as CSSProperties;
  // The table's head: views, Langtext, the fold in steps, filter, „+“, search; Eingabemodus and Prüfmarken.
  // In the frame it stands in the head of the middle (`barTarget`), else above the grid.
  const bar = (
    <div data-lv-grid-bar="" data-lv-grid-head={barTarget ? '' : undefined}>
      <ViewButtons grid={grid} />
      <FoldStepButton grid={grid} />
      <FilterButton grid={grid} />
      <PlusMenu grid={grid} />
      <GridSearch grid={grid} />
      <span data-lv-grid-bar-space="" />
      <TypingButton grid={grid} open={typingOpen} setOpen={setTypingOpen} />
      <MarksButton grid={grid} />
    </div>
  );
  return (
    <section
      ref={root}
      data-lv-grid=""
      data-lv-grid-view={surface.view}
      data-lv-grid-fold={surface.fold}
      data-lv-grid-marks={surface.marks ? 'on' : 'off'}
      data-lv-grid-row-height={surface.rowHeight}
      data-lv-grid-text-size={surface.textSize}
      data-lv-grid-preview-open={pending ? '' : undefined}
      style={style}
    >
      {barTarget ? createPortal(bar, barTarget) : bar}
      {pending ? (
        <OutlinePreview grid={grid} />
      ) : (
        <>
          <TypingLine grid={grid} open={typingOpen} setOpen={setTypingOpen} />
          <GridBody grid={grid} width={width} />
        </>
      )}
      <OutlineMenu grid={grid} />
      <PositionWindowDialog grid={grid} />
    </section>
  );
}

function GridBody({ grid, width }: { grid: LvGridModel; width: number | undefined }) {
  const w = grid.setup.words;
  const { classes } = useDesign();
  const { rows, columns: cols, view: a } = useLvTable(grid.table);
  const { surface, fit } = useGrid(grid);
  const runReport = useStore((s) => s.runReport);
  const tree = surface.view === 'baum';
  // The rows of a running Eingabemodus: in its column the current cell is an input.
  const typing = useStore((s) => s.typing);
  const project = useStore((s) => s.project);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the rows of the mode change with the project
  const typingKeys = useMemo(() => (typing ? new Set(typingRows(useStore.getState()).map((p) => p.key)) : null), [typing, project]);
  const box = useRef<HTMLDivElement | null>(null);
  const observer = useRef<ResizeObserver | null>(null);

  // The width the table has to fill: given, or its box measured (columns make room instead of a scroll bar).
  useEffect(() => {
    if (width !== undefined && grid.fit().width !== width) grid.setFit({ width });
  }, [width, grid]);
  const measure = useCallback(
    (el: HTMLDivElement | null) => {
      // The rows give way (the preview „OZ neu“): remember where they stood; when they come back, stand there again.
      if (!el && box.current) scrolledAt.set(grid, { top: box.current.scrollTop, left: box.current.scrollLeft });
      const was = el ? scrolledAt.get(grid) : undefined;
      if (el && was) {
        scrolledAt.delete(grid);
        el.scrollTop = was.top;
        el.scrollLeft = was.left;
      }
      box.current = el;
      observer.current?.disconnect();
      observer.current = null;
      if (!el || width !== undefined || typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(() => {
        const px = Math.floor(el.clientWidth);
        if (px > 0 && px !== grid.fit().width) grid.setFit({ width: px });
      });
      ro.observe(el);
      observer.current = ro;
    },
    [grid, width],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolls whenever the current cell changes
  useEffect(() => {
    box.current?.querySelector('[data-lv-grid-cell][data-cur]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [a.cur]);
  useEffect(() => {
    // Keep the cursor on a real row when rows go away (delete, collapse).
    const n = grid.table.rows().length;
    if (n > 0 && a.cur.r >= n) grid.view.set({ cur: { r: n - 1, c: a.cur.c } });
  });

  const filtered = a.filter !== 'alle' || a.gewerk !== null;
  const filterOpen = useOutline(grid).filter === true;
  const searchAndFilter =
    a.search !== null || filtered || filterOpen ? (
      <LvFilter table={grid.table} />
    ) : null;
  const positions = rows.filter((r) => r.type !== 'summe');
  if (positions.length === 0) {
    return (
      <div data-lv-grid-empty="">
        {searchAndFilter}
        <p className={classes.quiet}>{a.search !== null || filtered ? w.noHit : w.noLv}</p>
      </div>
    );
  }
  const blocking = runReport?.skipped.filter((x) => !x.upstream) ?? [];
  const hidden = grid.hidden();
  const gpIdx = cols.findIndex((c) => c.k === 'gp');
  return (
    <>
      {blocking.length > 0 ? (
        <div data-lv-grid-partial="">
          <details>
            <summary className={classes.strong}>
              {w.partial} ({blocking.length})
            </summary>
            <ul>
              {blocking.map((b) => (
                <li key={b.id}>
                  {b.label}: {b.reason}
                </li>
              ))}
            </ul>
          </details>
        </div>
      ) : null}
      {searchAndFilter}
      <div ref={measure} data-lv-grid-scroll="">
        <table
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the grid takes the keys of a spreadsheet (arrows, Enter, Tab, Entf, Strg+C/X/V/D/A/F)
          tabIndex={0}
          data-lv-grid-table=""
          aria-label={w.table}
          title={w.keys}
          style={{ minWidth: `${columnsMinWidth(cols, surface.widths)}px` }}
          onKeyDown={(e) => onGridKey(grid, e)}
          onPaste={(e) => {
            grid.table.insertFrom(e.nativeEvent);
          }}
        >
          <colgroup>
            {cols.map((c) => (
              // The long text takes what is left, unless its edge was dragged; the short text gives way down to its least width.
              <col
                key={c.k}
                style={
                  c.k === 'long' && surface.widths.long == null
                    ? undefined
                    : { width: `${c.k === 'short' ? shortTextWidth(cols, fit.width, surface.widths) : (surface.widths[c.k] ?? c.w)}px` }
                }
              />
            ))}
          </colgroup>
          <thead>
            <tr
              data-lv-grid-head-row=""
              title={w.propertyTabs.table.head}
              onClick={(e) => {
                // A click in the head row (not on its buttons or edges) shows the whole table in „Eigenschaften“.
                if (!(e.target as HTMLElement).closest('button, [data-lv-grid-resize], input')) select({ kind: 'table' });
              }}
            >
              {cols.map((c) => (
                <HeadCell key={c.k} grid={grid} c={c} hidden={c.k === 'short' ? hidden : []} />
              ))}
            </tr>
          </thead>
          <tbody>
            {tree ? <TreeLvRow grid={grid} cols={cols} /> : null}
            {rows.map((row) =>
              row.type === 'titel' ? (
                <TitleRow key={row.key} grid={grid} row={row} cols={cols} gpIdx={gpIdx} filtered={filtered || a.search !== null} />
              ) : row.type === 'position' ? (
                <PositionRow
                  key={row.key}
                  grid={grid}
                  row={row}
                  cols={cols}
                  tree={tree}
                  typing={typing && typingKeys?.has(row.key) ? typing.column : null}
                  movable={!tree && rowMovable(row.p, filtered || !!a.search)}
                />
              ) : tree && w.tree ? null : (
                <SumRow key={row.key} grid={grid} row={row} cols={cols} gpIdx={gpIdx} />
              ),
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Arrows, Enter, Tab, Entf, +, Strg+C/X/D/A/F on the grid; Alt + arrow moves the cursor row in its title. */
function onGridKey(grid: LvGridModel, e: ReactKeyboardEvent<HTMLDivElement>): void {
  const native = e.nativeEvent;
  const t = grid.table;
  if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    const target = e.target as HTMLElement;
    if (target.closest('input,textarea,select')) return;
    const rows = t.rows();
    const a = t.view();
    const p = rows[a.cur.r];
    const up = e.key === 'ArrowUp';
    const next = rows[a.cur.r + (up ? -1 : 1)];
    e.preventDefault();
    if (!p || !next || next.title !== p.title || !rowMovable(p, a.filter !== 'alle' || a.gewerk !== null || !!a.search)) return;
    t.move([p.key], up ? { title: p.title, before: next.key } : { title: p.title, after: next.key }, false);
    const r = t.rows().findIndex((x) => x.key === p.key);
    if (r >= 0) grid.view.set((x) => ({ cur: { r, c: x.cur.c } }));
    return;
  }
  // In Baum, Enter opens the position window of the cursor row (as the double-click does).
  if (grid.surface().view === 'baum' && e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if ((e.target as HTMLElement).closest('input,textarea,select')) return;
    const p = t.rows()[t.view().cur.r];
    e.preventDefault();
    if (p) grid.view.set({ focus: p.key, editing: null, unlockAsk: null });
    return;
  }
  if (t.keyCtrl(native) || t.keyCell(native)) return;
  // „!“ sets a Prüfmarke on the current cell: free in the grid and in the browser, and it is the sign itself.
  if (e.key === '!' && !e.ctrlKey && !e.metaKey && !e.altKey && grid.setup.words.marks) {
    if ((e.target as HTMLElement).closest('input,textarea,select')) return;
    e.preventDefault();
    markCurrentCell(grid);
  }
}

function HeadCell({ grid, c, hidden }: { grid: LvGridModel; c: LvColumn; hidden: LvColumn[] }) {
  const w = grid.setup.words;
  const { fit } = useGrid(grid);
  const name = w.cols[c.k] ?? c.k;
  const full = w.colNames?.[c.k];
  const shownOnPurpose = fit.shown.includes(c.k);
  const names = hidden.map((h) => w.cols[h.k] ?? h.k).join(', ');
  return (
    <th data-lv-grid-col={c.k} data-n={c.n ? '' : undefined} scope="col" title={full} aria-label={full}>
      {name}
      {shownOnPurpose ? (
        <button
          type="button"
          data-lv-grid-unshow={c.k}
          aria-label={w.hideColumn(name)}
          title={w.hideColumn(name)}
          onClick={() => grid.setFit({ shown: fit.shown.filter((k) => k !== c.k) })}
        >
          ×
        </button>
      ) : null}
      {hidden.length > 0 ? (
        <>
          <button
            type="button"
            data-lv-grid-more=""
            aria-haspopup="true"
            aria-expanded={fit.listOpen}
            title={w.hiddenColumns(names)}
            onClick={() => grid.setFit({ listOpen: !fit.listOpen })}
          >
            {w.moreColumns(hidden.length)}
          </button>
          {fit.listOpen ? (
            <div data-lv-grid-hidden="" role="group" aria-label={w.hiddenHead}>
              <p>{w.hiddenHead}</p>
              {hidden.map((h) => (
                <button
                  key={h.k}
                  type="button"
                  data-lv-grid-show={h.k}
                  onClick={() => grid.setFit({ shown: [...fit.shown, h.k], listOpen: hidden.length > 1 })}
                >
                  {w.cols[h.k] ?? h.k} · {w.showColumn}
                </button>
              ))}
              <p>{w.hiddenNote}</p>
            </div>
          ) : null}
        </>
      ) : null}
      <span
        data-lv-grid-resize=""
        role="separator"
        aria-orientation="vertical"
        aria-label={w.resize(name)}
        onPointerDown={(e) => startResize(grid, e, c)}
        onDoubleClick={() =>
          grid.setSurface((s) => {
            const widths = { ...s.widths };
            delete widths[c.k];
            return { widths };
          })
        }
      />
    </th>
  );
}

function startResize(grid: LvGridModel, e: React.PointerEvent, c: LvColumn): void {
  e.preventDefault();
  e.stopPropagation();
  const start = e.clientX;
  const current = (e.currentTarget.parentElement as HTMLElement | null)?.getBoundingClientRect().width || (grid.surface().widths[c.k] ?? c.w);
  let width = current;
  const move = (ev: PointerEvent) => {
    width = Math.max(48, Math.round(current + ev.clientX - start));
    grid.setSurface((s) => ({ widths: { ...s.widths, [c.k]: width } }));
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

function TitleRow({ grid, row, cols, gpIdx, filtered }: { grid: LvGridModel; row: LvTitleRow; cols: LvColumn[]; gpIdx: number; filtered: boolean }) {
  const w = grid.setup.words;
  const { classes } = useDesign();
  const key = row.key.slice(2);
  const [dropHere, setDropHere] = useState(false);
  const nameSpan = (gpIdx > 0 ? gpIdx : cols.length) - 1;
  const after = gpIdx > 0 ? cols.length - gpIdx - 1 : 0;
  // „n ohne Menge · n ohne Preis“ only while „Prüfmarken“ is on: off, the dash in the cells is enough.
  // Everything in one line: a Titel row is one row high.
  const marksOn = useSyncExternalStore(grid.subscribe, grid.surface, grid.surface).marks;
  const gaps = marksOn ? gapsText(row.luecken) : '';
  return (
    <tr
      data-lv-grid-row="titel"
      data-title={key}
      data-lv-grid-depth={row.depth}
      data-nested={row.nested ? '' : undefined}
      data-closed={row.to ? '' : undefined}
      onContextMenu={(e) => openMenu(grid, e, key)}
      data-drop={dropHere ? 'before' : undefined}
      draggable={!filtered}
      onDragStart={() => {
        drag.title = key;
      }}
      onDragOver={(e) => {
        if (drag.title || drag.keys.length > 0) {
          e.preventDefault();
          if (drag.title && !dropHere) setDropHere(true);
        }
      }}
      onDragLeave={() => setDropHere(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDropHere(false);
        if (drag.title && drag.title !== key) {
          const index = (useStore.getState().project?.titles ?? []).findIndex((t) => t.key === key);
          grid.table.report(useStore.getState().moveTitle(drag.title, Math.max(0, index)), true);
        } else if (drag.keys.length > 0) {
          grid.table.move(drag.keys, { title: key, index: 0 }, e.altKey);
        }
        drag.title = null;
        drag.keys = [];
      }}
      onDragEnd={() => {
        drag.title = null;
        setDropHere(false);
      }}
    >
      <td data-lv-grid-cell="oz">
        <button
          type="button"
          data-lv-grid-toggle=""
          aria-expanded={!row.to}
          aria-label={row.to ? w.expand(row.text) : w.collapse(row.text)}
          onClick={() => grid.clickTitle(key)}
        >
          {row.to ? '▸' : '▾'}
        </button>{' '}
        {row.oz}
      </td>
      <td colSpan={Math.max(1, nameSpan)} data-lv-grid-cell="titel" title={w.titleCount(row.count)}>
        <span className={classes.strong}>{row.text}</span>
        {row.sums.ofWhich ? <span className={classes.quiet}> · {row.sums.ofWhich}</span> : null}
        {row.sums.notInSum ? <span> · {row.sums.notInSum}</span> : null}
        {gaps ? (
          <span className={classes.quiet}>
            {' · '}
            <span data-lv-grid-gaps="">{gaps}</span>
          </span>
        ) : null}
      </td>
      {gpIdx > 0 ? (
        <td data-lv-grid-cell="gp" data-n="" data-missing={row.sum === null ? '' : undefined}>
          {row.sum === null ? <span className={classes.quiet}>{w.noPrices}</span> : fmt(row.sum)}
        </td>
      ) : null}
      {after > 0 ? <td colSpan={after} /> : null}
    </tr>
  );
}

function SumRow({ grid, row, cols, gpIdx }: { grid: LvGridModel; row: Extract<LvRow, { type: 'summe' }>; cols: LvColumn[]; gpIdx: number }) {
  const w = grid.setup.words;
  const { classes } = useDesign();
  const nameSpan = (gpIdx > 0 ? gpIdx : cols.length) - 1;
  const after = gpIdx > 0 ? cols.length - gpIdx - 1 : 0;
  // „n ohne Menge · n ohne Preis“ only while „Prüfmarken“ is on: off, the dash in the cells is enough.
  const marksOn = useSyncExternalStore(grid.subscribe, grid.surface, grid.surface).marks;
  const gaps = marksOn ? gapsText(row.luecken) : '';
  const lvName = useStore((s) => s.project?.name ?? null);
  return (
    <tr data-lv-grid-row="summe">
      <td data-lv-grid-cell="oz" />
      <td colSpan={Math.max(1, nameSpan)} data-lv-grid-cell="summe">
        <span className={classes.strong}>{w.sumOf && lvName ? w.sumOf(lvName) : w.sum}</span>
        {gaps ? (
          <span className={classes.quiet}>
            {' · '}
            <span data-lv-grid-gaps="">{gaps}</span>
          </span>
        ) : null}
        {row.sums.ofWhich ? <span className={classes.quiet}> · {row.sums.ofWhich}</span> : null}
        {row.sums.notInSum ? <span> · {row.sums.notInSum}</span> : null}
      </td>
      {gpIdx > 0 ? (
        <td data-lv-grid-cell="gp" data-n="" data-missing={row.net === null ? '' : undefined}>
          {row.net === null ? <span className={classes.quiet}>{w.noPrices}</span> : <span className={classes.strong}>{fmt(row.net)}</span>}
        </td>
      ) : null}
      {after > 0 ? <td colSpan={after} /> : null}
    </tr>
  );
}

function PositionRow({
  grid,
  row,
  cols,
  movable,
  tree,
  typing,
}: {
  grid: LvGridModel;
  row: LvPositionsRow;
  cols: LvColumn[];
  movable: boolean;
  /** The view „Baum“: no cell is edited in place, a double-click opens the position window. */
  tree: boolean;
  /** The column of a running Eingabemodus, when this row is one of its rows. */
  typing: TypingColumn | null;
}) {
  const w = grid.setup.words;
  const { classes } = useDesign();
  const a = useSyncExternalStore(grid.view.subscribe, grid.view.getState);
  const [drop, setDrop] = useState<'before' | 'after' | null>(null);
  const p = row.p;
  const hasConflict = Object.keys(p.conflicts).length > 0 || p.priceConflict !== undefined || p.kindConflict !== undefined;
  const dragProps = {
    onDragOver: (e: React.DragEvent) => {
      if (drag.keys.length === 0) return;
      e.preventDefault();
      const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const to = e.clientY > box.top + box.height / 2 ? 'after' : 'before';
      if (drop !== to) setDrop(to);
    },
    onDragLeave: () => setDrop(null),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const keys = drag.keys.filter((k) => k !== p.key);
      drag.keys = [];
      const to = drop;
      setDrop(null);
      if (keys.length > 0) grid.table.move(keys, to === 'after' ? { title: p.title, after: p.key } : { title: p.title, before: p.key }, e.altKey);
    },
  };
  const common = {
    'data-key': p.key,
    'data-r': row.r,
    'data-lv-grid-depth': row.depth,
    'data-check-marked': w.marks && openMarksAt(p, undefined).length > 0 ? '' : undefined,
    'data-kind': row.kind,
    'data-cur': a.cur.r === row.r ? '' : undefined,
    'data-conflict': hasConflict ? '' : undefined,
    'data-drop': drop ?? undefined,
    'aria-selected': a.sel.includes(p.key),
  };
  if (kindOf(p) === 'dokument') {
    return (
      <tr data-lv-grid-row="dokument" {...common} {...dragProps} onContextMenu={(e) => openMenu(grid, e, p.title, p.key)}>
        <td data-lv-grid-cell="oz">
          <span className={`${classes.quiet} ${classes.small}`}>{w.preamble}</span>
        </td>
        <td colSpan={Math.max(1, cols.length - 1)} data-lv-grid-cell="dokument" onDoubleClick={() => grid.table.startEdit(p, 'longText')}>
          <div className={classes.strong}>{shortTextOf(p)}</div>
          {longTextOf(p) ? <div>{longTextOf(p)}</div> : null}
        </td>
      </tr>
    );
  }
  // Without the column Langtext, an open long text is a row of its own under the position.
  const longRow = !cols.some((c) => c.k === 'long') && longTextOpen(p, a);
  return (
    <>
      <tr data-lv-grid-row="position" {...common} {...dragProps} onContextMenu={(e) => openMenu(grid, e, p.title, p.key)}>
        {cols.map((col, ci) => (
          <Cell key={col.k} grid={grid} row={row} col={col} ci={ci} a={a} movable={movable} tree={tree} typing={typing} />
        ))}
      </tr>
      {longRow ? (
        <tr data-lv-grid-row="langtext" data-key={p.key} data-lv-grid-depth={row.depth}>
          <td data-lv-grid-cell="oz" />
          <td colSpan={Math.max(1, cols.length - 1)} data-lv-grid-cell="langtext">
            {row.longText || '—'}
          </td>
        </tr>
      ) : null}
    </>
  );
}

/** A 0 is no value in an LV: it is drawn like a missing one, the dash. */
const noValue = (n: number | null | undefined): boolean => n === null || n === undefined || n === 0;

function Cell({
  grid,
  row,
  col,
  ci,
  a,
  movable,
  tree,
  typing,
}: {
  grid: LvGridModel;
  row: LvPositionsRow;
  col: LvColumn;
  ci: number;
  a: LvTableView;
  movable: boolean;
  tree: boolean;
  typing: TypingColumn | null;
}) {
  const w = grid.setup.words;
  const { classes } = useDesign();
  const t = grid.table;
  const p = row.p;
  const kgResult = useStore((s) => s.moduleResults.kostengruppen);
  const isCur = a.cur.r === row.r && a.cur.c === ci;
  const isEditing = a.editing?.key === p.key && a.editing.field === col.edit;
  const longOpen = (a.allLong && !isExecutionDescription(p)) || a.open[p.key]?.long === true;
  let missing = false;
  let inner: ReactNode = null;
  // The open Prüfmarken of this cell's place: a value's in its cell, the whole position's in the OZ cell.
  const markField = markFieldOf(col.k);
  const markPlace = markField !== undefined || col.k === 'oz';
  const marked = markPlace && !!w.marks && openMarksAt(p, markField).length > 0;
  const mark = marked ? markSignOf(w, p, markField) : null;
  const typingHere = typing !== null && isCur && col.k === TYPING_COLUMN_KEY[typing];
  if (typingHere && typing) {
    inner = <TypingInput key={p.key} grid={grid} p={p} column={typing} />;
  } else if (isEditing && a.editing) {
    inner = <Editor grid={grid} col={col} p={p} />;
  } else if (col.k === 'qty' && a.unlockAsk?.key === p.key) {
    inner = <span data-lv-grid-unlock="">{w.unlockAsk(p.contributions.length)}</span>;
  } else {
    switch (col.k) {
      case 'oz':
        inner = (
          <>
            {movable ? (
              <span
                data-lv-grid-grip=""
                draggable
                role="img"
                aria-label={w.grip}
                title={w.grip}
                onDragStart={(e) => {
                  drag.keys = a.sel.includes(p.key) ? t.marked() : [p.key];
                  e.dataTransfer?.setData('text/plain', p.oz);
                  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copyMove';
                }}
                onDragEnd={() => {
                  drag.keys = [];
                }}
              />
            ) : null}
            {w.tree && row.kind !== 'normal' ? (
              <span data-lv-grid-kind-sign={row.kind} role="img" aria-label={w.tree.kindNames[row.kind]} title={w.tree.kindNames[row.kind]}>
                {w.tree.kindSigns[row.kind]}
              </span>
            ) : null}
            <span className={classes.count}>{row.oz}</span>
            {mark}
          </>
        );
        break;
      case 'art': {
        const word = positionKindWord(p);
        inner = row.kind === 'normal' || !word ? null : <span data-lv-grid-kind={row.kind}>{word}</span>;
        break;
      }
      case 'short':
        inner = (
          <>
            {row.shortText ? row.shortText : <span className={classes.quiet}>{w.newShort}</span>}
            {mark}
            {row.verweise.map((v) => (
              <div key={v} className={`${classes.quiet} ${classes.small}`}>
                {v}
              </div>
            ))}
          </>
        );
        break;
      case 'long':
        inner = (
          <>
            {mark}
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: Enter on the current cell (enterCell) does the same from the keyboard */}
            <div
              data-lv-grid-long=""
              data-open={longOpen ? '' : undefined}
              onClick={() => {
                if (isCur && longOpen) t.startEdit(p, 'longText');
                else t.toggleOpen(p.key, 'long');
              }}
            >
              {row.longText || '—'}
            </div>
          </>
        );
        break;
      case 'qty':
        if (!row.withQuantityAndPrice) {
          inner = (
            <>
              <span className={classes.quiet} title={w.noQuantity}>
                —
              </span>
              {mark}
            </>
          );
        } else if (row.quantityMissing || noValue(row.quantity)) {
          missing = true;
          inner = (
            <>
              <MissingSign w={w} />
              {mark}
            </>
          );
        } else {
          inner = (
            <>
              <span className={classes.count}>{fmt(row.quantity)}</span>
              {p.overrides.quantity ? <Edited w={w} /> : null}
              {mark}
            </>
          );
        }
        break;
      case 'unit':
        inner = (
          <>
            {row.withQuantityAndPrice ? row.unit : ''}
            {mark}
          </>
        );
        break;
      case 'ep':
        if (!row.withQuantityAndPrice)
          inner = (
            <>
              <span className={classes.quiet}>—</span>
              {mark}
            </>
          );
        else {
          missing = noValue(row.unitPrice);
          inner = (
            <>
              {missing || row.unitPrice === null ? <MissingSign w={w} /> : <span className={classes.count}>{fmt(row.unitPrice)}</span>}
              {p.manualPrice ? <Edited w={w} /> : null}
              {p.priceConflict ? <span className={classes.strong}> · {w.conflict}</span> : null}
              {mark}
            </>
          );
        }
        break;
      case 'gp':
        if (!row.withQuantityAndPrice) inner = <span className={classes.quiet}>—</span>;
        else if (row.withoutTotalPrice) inner = <span className={classes.quiet}>{w.withoutGp}</span>;
        else if (noValue(row.totalPrice)) {
          missing = true;
          inner = <MissingSign w={w} />;
        } else {
          inner = (
            <>
              <span className={classes.count} data-lv-grid-in-sum={row.inSum ? undefined : 'nein'}>
                {fmt(row.totalPrice)}
              </span>
              {row.inSum ? null : <div className={`${classes.quiet} ${classes.small}`}>{w.notInSum}</div>}
            </>
          );
        }
        break;
      case 'kg': {
        const z = kgResult[0]?.ergebnis.spalte.find((x) => x.positionKey === p.key);
        inner = z?.kg ? (
          <span className={classes.count} title={z.kgName ?? undefined}>
            {z.kg}
            {z.herkunft === 'vorschlag' ? <span className={classes.quiet}>*</span> : null}
          </span>
        ) : null;
        break;
      }
      case 'sync': {
        const z = comparisonFor(p.key);
        inner = z ? <span data-lv-grid-sync={z.status}>{z.wort}</span> : null;
        break;
      }
      case 'src':
        inner = p.manual ? (
          <span className={classes.quiet}>{w.manual}</span>
        ) : (
          <>
            <button
              type="button"
              data-lv-grid-details=""
              onClick={() => {
                t.binding.set((x) => ({ cur: { r: row.r, c: x.cur.c } }));
                grid.setup.openDetails?.(p.key);
              }}
            >
              {w.fromRooms(p.contributions.length, w.subject[subjectOf(p)] ?? '', w.subjects[subjectOf(p)] ?? '')}
            </button>
            {p.skipped.length > 0 ? <span className={classes.strong}> · {w.skipped(p.skipped.length)}</span> : null}
          </>
        );
        break;
      case 'status':
        inner = row.status ? (
          <span className={statusRequiredAttention(row.status) ? classes.strong : classes.quiet} data-lv-grid-status={row.status}>
            {w.status[row.status]}
          </span>
        ) : null;
        break;
    }
  }
  return (
    <td
      data-lv-grid-cell={col.k}
      data-n={col.n ? '' : undefined}
      data-cur={isCur ? '' : undefined}
      data-missing={missing ? '' : undefined}
      data-check-marked={marked ? '' : undefined}
      data-editing={isEditing || typingHere ? '' : undefined}
      onMouseDown={(e) => {
        if (isEditing || typingHere || (e.target as HTMLElement).closest('input,textarea,button,[data-lv-grid-grip]')) return;
        if (t.view().editing) void t.commitEdit();
        if (e.shiftKey) t.mark(p.key, 'range');
        else if (e.ctrlKey || e.metaKey) t.mark(p.key, 'toggle');
        else if (e.button === 0) t.binding.set({ sel: [] });
        t.binding.set({ cur: { r: row.r, c: ci }, unlockAsk: null });
      }}
      onDoubleClick={() => {
        // Baum, the classic LV: the position window, where the position is edited.
        if (tree) {
          if (t.view().editing) t.cancelEdit();
          grid.view.set({ focus: p.key, unlockAsk: null });
          return;
        }
        if (typingHere || !col.edit) return;
        // A double-click is the second ask: the editor opens at once (as in Stapel).
        if (col.edit === 'quantity' && !p.manual && !p.overrides.quantity) t.binding.set({ unlockAsk: { key: p.key } });
        t.startEdit(p, col.edit);
      }}
    >
      {inner}
    </td>
  );
}

function Edited({ w }: { w: LvGridWords }) {
  return (
    <span data-lv-grid-edited="" title={w.edited} aria-label={w.edited} role="img">
      {' '}
      ✎
    </span>
  );
}

/** The editor in the cell; under it „Grund / Quelle“ for a Menge or an EP, which may stay empty. */
function Editor({ grid, col, p }: { grid: LvGridModel; col: LvColumn; p: Position }) {
  const w = grid.setup.words;
  const t = grid.table;
  const { classes } = useDesign();
  const ed = useSyncExternalStore(grid.view.subscribe, () => grid.view.getState().editing);
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    const l = el.value.length;
    el.setSelectionRange?.(l, l);
  }, []);
  if (!ed) return null;
  const onKeyDown = (e: ReactKeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      t.cancelEdit();
    } else if (e.key === 'Enter' && !(col.k === 'long' && (e.shiftKey || e.altKey))) {
      e.preventDefault();
      void t.commitEdit();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      void t.commitAndMove(e.shiftKey ? -1 : 1);
    }
  };
  const common = {
    ref,
    'data-lv-grid-editor': '',
    'aria-label': w.colNames?.[col.k] ?? w.cols[col.k] ?? col.k,
    value: ed.value,
    onKeyDown,
    onChange: (e: { target: { value: string } }) => grid.view.set({ editing: { ...ed, value: e.target.value, problem: undefined } }),
  };
  const withReason = showsJustification(p, ed.field as EditField);
  return (
    <>
      {col.k === 'long' ? <textarea {...common} /> : <input {...common} inputMode={col.n ? 'decimal' : undefined} />}
      {withReason ? (
        <div data-lv-grid-reason="">
          <label title={w.reasonHint}>
            <span className={classes.quiet}>{w.reasonLabel}</span>
            <input
              data-reason=""
              value={ed.reason}
              onChange={(e) => grid.view.set({ editing: { ...ed, reason: e.target.value, problem: undefined } })}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void t.commitEdit();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  t.cancelEdit();
                }
              }}
            />
          </label>
        </div>
      ) : null}
      {ed.problem ? (
        <span data-lv-grid-problem="" role="alert" className={classes.warning}>
          {ed.problem}
        </span>
      ) : null}
    </>
  );
}

/* ---------- the row parts, for the window „Eigenschaften“ ---------- */

const when = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/** The original of a quantity typed by hand is missing when the source had none (its stored 0 is a placeholder). */
export function originalQuantityMissing(p: Position): boolean {
  return p.quantityMissing === true;
}

function Missing({ w }: { w: Pick<LvGridWords, 'missing' | 'missingName'> }) {
  const { classes } = useDesign();
  const name = w.missingName ?? w.missing;
  return name === w.missing ? (
    <span data-missing="" className={classes.warning}>
      {w.missing}
    </span>
  ) : (
    <span data-missing="" className={classes.warning} role="img" aria-label={name} title={name}>
      {w.missing}
    </span>
  );
}

const NO_POSITIONS: readonly Position[] = [];

function usePosition(positionKey: string): Position | undefined {
  return useStore((s) => s.project?.positions.find((x) => x.key === positionKey));
}

function report(grid: LvGridModel, r: { ok: boolean; grund?: string; text?: string }): void {
  if (!r.ok && r.grund) grid.setup.hint(r.grund);
  else if (r.ok && r.text) grid.setup.hint(r.text, true);
}

/**
 * The facts of the row on the tab „Position“, in the kit's fields (names right, values left, every
 * one set or computed, so grey): the OZ first, Kurztext and Positionsart; Menge and Einheit; EP and GP.
 * Three groups, so a wide window sets them side by side (the layout's CSS) and a narrow one one under
 * the other. „fehlt“ where nobody gave a value, „—“ where the kind has none.
 */
export function LvRowValues({ grid, p }: { grid: LvGridModel; p: Position }) {
  const w = grid.setup.words;
  const { classes } = useDesign();
  // The same row the grid draws (app-state's `positionsRow`), also while its title is closed or a filter hides it.
  const all = useStore((s) => s.project?.positions ?? NO_POSITIONS);
  const lvOptions = useStore((s) => s.lvOptions);
  const rule = sumsRuleTheTable({ lvOptions });
  const row = positionsRow(p, 0, all, rule);
  const withValues = row.withQuantityAndPrice;
  const quantity = row.quantity;
  const total = row.totalPrice;
  const quantityMissingNow = row.quantityMissing;
  const none = <span className={classes.quiet}>—</span>;
  const short = shortTextOf(p);
  const value = (name: string, key: string, shown: ReactNode, full?: string) => (
    <Field name={name} set data={{ 'data-lv-part-value': key }}>
      {full ? <span title={full}>{shown}</span> : shown}
    </Field>
  );
  return (
    <section data-lv-part="werte" aria-label={w.parts.values}>
      <Fields data={{ 'data-lv-part-group': 'position' }}>
        {value(w.parts.oz, 'oz', <span className={classes.count}>{p.oz}</span>)}
        {value(w.parts.fields.shortText ?? w.cols.short ?? 'short', 'short', short || <span className={classes.quiet}>{w.newShort}</span>, short || undefined)}
        {value(w.parts.kind, 'kind', POSITION_KIND_LABEL[kindOf(p)])}
      </Fields>
      <Fields data={{ 'data-lv-part-group': 'menge' }}>
        {value(
          w.parts.quantity,
          'quantity',
          !withValues ? none : quantityMissingNow || noValue(quantity) ? <Missing w={w} /> : <span className={classes.count}>{fmt(Number(quantity))}</span>,
        )}
        {value(w.parts.unit, 'unit', p.unit || none)}
      </Fields>
      <Fields data={{ 'data-lv-part-group': 'preis' }}>
        {value(
          w.parts.unitPrice,
          'unitPrice',
          !withValues ? none : p.unitPrice == null || noValue(p.unitPrice) ? <Missing w={w} /> : <span className={classes.count}>{fmt(p.unitPrice)}</span>,
        )}
        {value(
          w.parts.totalPrice,
          'totalPrice',
          !withValues ? (
            none
          ) : row.withoutTotalPrice ? (
            <span className={classes.quiet}>{w.withoutGp}</span>
          ) : noValue(total) ? (
            <Missing w={w} />
          ) : (
            <span className={classes.count}>{fmt(total)}</span>
          ),
        )}
      </Fields>
    </section>
  );
}

/** The Rechenweg: the formula in words, the rows behind the quantity, what was skipped. */
export function LvRowBreakdown({ grid, p }: { grid: LvGridModel; p: Position }) {
  const w = grid.setup.words;
  const { ui, classes } = useDesign();
  const [all, setAll] = useState(false);
  if (p.manual) {
    return (
      <section data-lv-part="rechenweg" aria-label={w.parts.breakdown}>
        <ui.Subheading>{w.parts.breakdown}</ui.Subheading>
        <p className={classes.quiet}>{w.parts.noFormula}</p>
      </section>
    );
  }
  const kind = subjectOf(p);
  const shown = all ? p.contributions : p.contributions.slice(0, 12);
  const withComponent = p.contributions.some((c) => c.elementId !== undefined || c.section !== undefined);
  return (
    <section data-lv-part="rechenweg" aria-label={w.parts.breakdown}>
      <ui.Subheading>{w.parts.breakdown}</ui.Subheading>
      <p className={classes.quiet}>{p.formula || w.parts.noFormula}</p>
      {isLumpSumOverRooms(p) ? <p>{w.parts.lumpSum}</p> : null}
      {p.contributions.length > 0 ? (
        <ui.Table
          data={{ 'data-lv-part-rows': '' }}
          columns={[
            { key: 'id', label: w.subject[kind] ?? kind },
            { key: 'name', label: '' },
            ...(withComponent
              ? [
                  { key: 'element', label: w.parts.componentId },
                  { key: 'section', label: w.parts.section },
                ]
              : []),
            { key: 'quantity', label: `${w.parts.quantity} ${p.unit}`, count: true },
          ]}
          rows={shown.map((c, i) => ({
            key: `${c.subjectKind}-${c.roomId}-${i}`,
            cells: {
              id: c.roomId,
              name: `${c.roomName}${c.deduction > 0 ? ` · ${w.parts.deduction} ${fmt(c.deduction)}` : ''}`,
              element: c.elementId ?? '—',
              section: c.section ?? '—',
              quantity: fmt(c.quantity),
            },
          }))}
        />
      ) : null}
      {p.contributions.length > 12 ? (
        <ui.Button kind="link" onClick={() => setAll(!all)}>
          {all ? w.parts.less : w.parts.more(p.contributions.length)}
        </ui.Button>
      ) : null}
      {p.skipped.length > 0 ? (
        <p>
          <span className={classes.strong}>{w.parts.skipped}</span> {p.skipped.join(', ')}.{w.parts.skippedNote ? ` ${w.parts.skippedNote}` : ''}
        </p>
      ) : null}
    </section>
  );
}

/** Values typed by hand: the value, its original, the reason and when; back to the source value. */
export function LvRowManual({ grid, p }: { grid: LvGridModel; p: Position }) {
  const w = grid.setup.words;
  const { ui, classes } = useDesign();
  const fields = Object.entries(p.overrides) as [OverridableField, NonNullable<Position['overrides'][OverridableField]>][];
  if (fields.length === 0) return null;
  const field = (f: string) => w.parts.fields[f] ?? f;
  return (
    <section data-lv-part="handwerte" aria-label={w.parts.manualHead}>
      <ui.Subheading>{w.parts.manualHead}</ui.Subheading>
      {fields.map(([f, o]) => (
        <div key={f} data-lv-part-field={f}>
          <p>
            {field(f)}: {f === 'quantity' ? `${fmt(Number(o.value))} ${p.unit}` : `„${String(o.value).slice(0, 80)}“`}
          </p>
          <p className={classes.quiet}>
            {w.parts.original}{' '}
            {f === 'quantity' ? (
              originalQuantityMissing(p) ? <Missing w={w} /> : `${fmt(Number(o.original))} ${p.unit}`
            ) : (
              `„${String(o.original).slice(0, 60)}“`
            )}{' '}
            · {w.parts.reason}: {o.reason || w.parts.noReason} · {w.parts.when} {when(o.date)}
          </p>
          <ui.Button kind="link" label={`${field(f)}: ${w.parts.reset}`} onClick={() => useStore.getState().resetValue(p.key, f)}>
            {w.parts.reset}
          </ui.Button>
        </div>
      ))}
    </section>
  );
}

/**
 * „Verlauf“ of the row: what was changed by hand (`manualHistory`) and the log lines that name the
 * position — read as the position window reads them (`PositionWindow`), newest first, at most eight.
 */
export function LvRowHistory({ grid, p }: { grid: LvGridModel; p: Position }) {
  const w = grid.setup.words;
  const { ui, classes } = useDesign();
  const log = useStore((s) => s.project?.log ?? NO_LINES);
  const history = useStore((s) => s.project?.manualHistory ?? NO_CHANGES);
  const changes = history.filter((h) => h.positionKey === p.key);
  const lines = log.filter((l) => l.text.includes(p.oz)).slice(-8).reverse();
  const field = (f: string) => w.parts.fields[f] ?? f;
  return (
    <section data-lv-part="verlauf" aria-label={w.parts.historyHead}>
      <ui.Subheading>{w.parts.historyHead}</ui.Subheading>
      {changes.length === 0 && lines.length === 0 ? <p className={classes.quiet}>{w.parts.noHistory}</p> : null}
      {changes.map((h) => (
        <p key={h.id} className={classes.small} data-lv-part-change="">
          {field(h.field)}: {String(h.from)} → {String(h.to)} · {h.reason || w.parts.noReason} <span className={classes.quiet}>· {h.status}</span>
        </p>
      ))}
      {lines.map((l) => (
        <p key={l.id} className={`${classes.small} ${classes.quiet}`} data-lv-part-log="">
          {new Date(l.ts).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · {l.text}
        </p>
      ))}
    </section>
  );
}

const NO_LINES: NonNullable<ReturnType<typeof useStore.getState>['project']>['log'] = [];
const NO_CHANGES: NonNullable<ReturnType<typeof useStore.getState>['project']>['manualHistory'] = [];

/** The conflicts of the row — a field, the Positionsart — each decided here. The price conflict is in `LvRowPrice`. */
export function LvRowConflicts({ grid, p }: { grid: LvGridModel; p: Position }) {
  const w = grid.setup.words;
  const { ui, classes } = useDesign();
  const fields = Object.entries(p.conflicts) as [OverridableField, NonNullable<Position['conflicts'][OverridableField]>][];
  const k = p.kindConflict;
  if (fields.length === 0 && !k) return null;
  const st = useStore.getState;
  const kindWord = (x: PositionKind) => POSITION_KIND_LABEL[x] ?? x;
  return (
    <section data-lv-part="konflikte" aria-label={w.conflict}>
      {fields.map(([f, c]) => {
        // A source without a value reads „fehlt“, never 0.
        const show = (v: string | number | null | undefined) =>
          v == null ? <Missing w={w} /> : f === 'quantity' ? `${fmt(Number(v))} ${p.unit}` : String(v).slice(0, 120);
        const name = w.parts.fields[f] ?? f;
        return (
          <div key={f} data-lv-part-conflict={f}>
            <ui.Subheading>{w.parts.conflictHead(name)}</ui.Subheading>
            <p className={classes.quiet}>{w.parts.conflictLead}</p>
            <dl>
              <dt>{w.parts.fromSource}</dt>
              <dd data-conflict-source="">{show(conflictSource(p, f))}</dd>
              <dt>{w.parts.fromManual}</dt>
              <dd>
                {show(c.manual)}
                {p.overrides[f]?.reason ? <span className={classes.quiet}> · {p.overrides[f]?.reason}</span> : null}
              </dd>
            </dl>
            <ui.Row kind="aktionen">
              <ui.Button label={`${name}: ${w.parts.takeSource}`} onClick={() => report(grid, st().resolveConflict(p.key, f, 'source'))}>
                {w.parts.takeSource}
              </ui.Button>
              <ui.Button label={`${name}: ${w.parts.keepManual}`} onClick={() => report(grid, st().resolveConflict(p.key, f, 'manual'))}>
                {w.parts.keepManual}
              </ui.Button>
            </ui.Row>
          </div>
        );
      })}
      {k ? (
        <div data-lv-part-conflict="kind">
          <ui.Subheading>{w.parts.kindConflictHead}</ui.Subheading>
          <p>{w.parts.kindConflictText(kindWord(k.source), kindWord(k.manual))}</p>
          <ui.Row kind="aktionen">
            <ui.Button onClick={() => report(grid, st().setPositionKind([p.key], k.source))}>{w.parts.kindSource(kindWord(k.source))}</ui.Button>
            <ui.Button onClick={() => report(grid, st().setPositionKind([p.key], k.manual))}>{w.parts.kindManual(kindWord(k.manual))}</ui.Button>
          </ui.Row>
        </div>
      ) : null}
    </section>
  );
}

/** The price layer of the row: an EP by hand with its original and reason; a price conflict decided here. */
export function LvRowPrice({ grid, p }: { grid: LvGridModel; p: Position }) {
  const w = grid.setup.words;
  const { ui, classes } = useDesign();
  const m = p.manualPrice;
  const c = p.priceConflict;
  if (!m && !c) return null;
  const st = useStore.getState;
  const price = (v: number | null | undefined) => (v == null ? <Missing w={w} /> : fmt(v));
  return (
    <section data-lv-part="preis" aria-label={w.parts.priceHead}>
      <ui.Subheading>{w.parts.priceHead}</ui.Subheading>
      {m ? (
        <div data-lv-part-price="manual">
          <p className={classes.count}>
            {fmt(m.value)} · <span className={classes.quiet}>{w.parts.original}</span> {price(m.original)}
          </p>
          <p className={classes.quiet}>
            {w.parts.reason}: {m.reason || w.parts.noReason} · {w.parts.when} {when(m.date)}
          </p>
          <ui.Button kind="link" label={`${w.parts.unitPrice}: ${w.parts.reset}`} onClick={() => report(grid, st().resetManualPrice(p.key))}>
            {w.parts.reset}
          </ui.Button>
        </div>
      ) : null}
      {c ? (
        <div data-lv-part-price="conflict">
          <p>
            <span className={classes.strong}>{w.parts.priceConflict}:</span> {w.parts.fromSource} {price(c.source)} · {w.parts.fromManual} {price(c.manual)}
            {c.reason ? <span className={classes.quiet}> · {c.reason}</span> : null}
          </p>
          <ui.Row kind="aktionen">
            <ui.Button label={`${w.parts.unitPrice}: ${w.parts.takeSource}`} onClick={() => report(grid, st().resolvePriceConflict(p.key, 'source'))}>
              {w.parts.takeSource}
            </ui.Button>
            <ui.Button label={`${w.parts.unitPrice}: ${w.parts.keepManual}`} onClick={() => report(grid, st().resolvePriceConflict(p.key, 'manual'))}>
              {w.parts.keepManual}
            </ui.Button>
          </ui.Row>
        </div>
      ) : null}
    </section>
  );
}

/** Where the row's values came from, and what a new version of the source changed. */
export function LvRowSource({ grid, p }: { grid: LvGridModel; p: Position }) {
  const w = grid.setup.words;
  const { ui, classes } = useDesign();
  const sourceFile = useStore((s) => s.project?.sourceFile ?? null);
  const doorFile = useStore((s) => s.doorFile);
  const open = useStore((s) => s.sourceValues.open);
  const changes = open.filter((c) => c.key === p.key);
  const show = (v: string | number | null): ReactNode => (v == null ? <Missing w={w} /> : typeof v === 'number' ? fmt(v) : `„${String(v).slice(0, 50)}“`);
  return (
    <section data-lv-part="quelle" aria-label={w.parts.sourceHead}>
      <ui.Subheading>{w.parts.sourceHead}</ui.Subheading>
      {p.manual ? (
        <p>{w.manual}</p>
      ) : (
        <>
          <p>{sourceFile ?? '—'}</p>
          {p.contributions.some((c) => c.subjectKind === 'tuer') && doorFile ? <p>{doorFile}</p> : null}
        </>
      )}
      {changes.map((c) => (
        <p key={c.field} className={classes.quiet}>
          {c.kind === 'neu' ? (
            w.parts.newFromSource
          ) : (
            <>
              {c.field}: {show(c.before)} → {show(c.next)}
            </>
          )}
        </p>
      ))}
    </section>
  );
}

/**
 * Kurztext and Langtext of the row, read only (the view „Liste“ shows no text: in the frame it stands
 * here). While the long text of this row is being written (a double-click in Baum or Liste), its editor
 * stands here, since the frame has no Vorschau.
 */
export function LvRowText({ grid, p }: { grid: LvGridModel; p: Position }) {
  const w = grid.setup.words;
  const { ui, classes } = useDesign();
  const editing = useSyncExternalStore(grid.view.subscribe, () => grid.view.getState().editing);
  const long = longTextOf(p);
  const inEditor = editing?.key === p.key && editing.field === 'longText';
  return (
    <section data-lv-part="text" aria-label={w.parts.textHead}>
      <ui.Subheading>{w.parts.textHead}</ui.Subheading>
      <dl>
        <dt>{w.parts.fields.shortText ?? w.cols.short}</dt>
        <dd data-lv-part-text="short">{shortTextOf(p) || <span className={classes.quiet}>{w.newShort}</span>}</dd>
        <dt>{w.parts.fields.longText ?? w.cols.long}</dt>
        <dd data-lv-part-text="long">
          {inEditor ? <LongTextEditor table={grid.table} oz={p.oz} /> : long ? long : <span className={classes.quiet}>—</span>}
        </dd>
      </dl>
    </section>
  );
}

/** The note of one mark: written in place, taken on Enter or when the field is left; Escape puts it back. */
function MarkNote({ grid, p, mark }: { grid: LvGridModel; p: Position; mark: CheckMark }) {
  const w = grid.setup.words.marks as LvGridMarkWords;
  const [text, setText] = useState(mark.note ?? '');
  useEffect(() => setText(mark.note ?? ''), [mark.note]);
  const take = () => {
    if (text.trim() === (mark.note ?? '')) return;
    report(grid, useStore.getState().markNote(p.key, mark.id, text));
  };
  return (
    <label data-check-mark-note="">
      <span>{w.note}</span>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={take}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            take();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setText(mark.note ?? '');
          }
        }}
      />
    </label>
  );
}

/**
 * The section „Prüfmarken“ of the row in „Eigenschaften“: its marks, open and done, each with its
 * place, its moments, its note to write, „erledigt“ / „wieder offen“, „entfernen“ and „als offenen Punkt
 * aufnehmen“ (once: the open-items list carries the mark as its source); then a new mark with an
 * optional note. One control: the mark goes on the grid's current cell — its value
 * (Menge, EP, Kurztext, Langtext, Einheit), else the whole position; the button names which.
 */
export function LvRowMarks({ grid, p }: { grid: LvGridModel; p: Position }) {
  const w = grid.setup.words.marks;
  const { ui, classes } = useDesign();
  const [note, setNote] = useState('');
  const items = useStack((x) => x.stack?.openItems ?? null);
  const track = useStack((x) => x.activeTrack);
  const cur = useSyncExternalStore(grid.view.subscribe, () => grid.view.getState().cur);
  if (!w) return null;
  const st = useStore.getState;
  const rowHere = grid.table.rows()[cur.r]?.key === p.key;
  const cellField = rowHere ? markFieldOf(grid.table.cols()[cur.c]?.k) : undefined;
  const place = (m: Pick<CheckMark, 'field'>) => w.places[m.field ?? 'position'];
  const marks = p.marks ?? [];
  const setHere = (field: CheckMarkField | undefined) => {
    const r = st().markSet(p.key, { ...(field ? { field } : {}), ...(note.trim() ? { note } : {}) });
    report(grid, r);
    if (r.ok) setNote('');
  };
  const toItem = (m: CheckMark) => {
    const source = markItemSource(p.key, m);
    if (markTaken(useStack.getState().stack?.openItems, source)) return;
    const problem = useStack
      .getState()
      .aendere((s, when) => addItem(s, { kind: 'notiz', topic: w.itemTopic(place(m), m.note), track: track ?? null, oz: p.oz, source }, when));
    grid.setup.hint(problem ?? w.itemAdded(p.oz));
  };
  return (
    <section data-lv-part="pruefmarken" aria-label={w.head}>
      <ui.Subheading>{w.head}</ui.Subheading>
      {marks.length === 0 ? (
        <p className={classes.quiet}>{w.none}</p>
      ) : (
        <ul>
          {marks.map((m) => {
            const isDone = m.done !== undefined;
            const taken = markTaken(items, markItemSource(p.key, m));
            return (
              <li key={m.id} data-check-mark-item={m.id} data-done={isDone ? '' : undefined}>
                <p>
                  {isDone ? null : <MarkSign w={w} marks={[m]} />} <span className={classes.strong}>{place(m)}</span>{' '}
                  <span className={classes.quiet}>
                    · {isDone ? w.doneAt(when((m.done as { at: string }).at)) : w.open} · {w.setAt(when(m.at))}
                  </span>
                </p>
                <MarkNote grid={grid} p={p} mark={m} />
                <ui.Row kind="aktionen">
                  <ui.Button
                    label={`${place(m)}: ${isDone ? w.reopen : w.done}`}
                    onClick={() => report(grid, st().markDone(p.key, m.id, !isDone))}
                  >
                    {isDone ? w.reopen : w.done}
                  </ui.Button>
                  <ui.Button label={`${place(m)}: ${w.remove}`} onClick={() => report(grid, st().markRemove(p.key, m.id))}>
                    {w.remove}
                  </ui.Button>
                  <ui.Button
                    label={`${place(m)}: ${taken ? w.inItems : w.toItem}`}
                    disabled={taken || items === null}
                    onClick={() => toItem(m)}
                  >
                    {taken ? w.inItems : w.toItem}
                  </ui.Button>
                </ui.Row>
              </li>
            );
          })}
        </ul>
      )}
      <div data-check-mark-new="">
        <label>
          <span>{w.newNote}</span>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                setHere(cellField);
              }
            }}
          />
        </label>
        <ui.Row kind="aktionen">
          <ui.Button data={{ 'data-check-mark-set': cellField ?? 'position' }} onClick={() => setHere(cellField)}>
            {w.set(w.places[cellField ?? 'position'])}
          </ui.Button>
        </ui.Row>
      </div>
    </section>
  );
}

/** The fields of the position window, in order; each is written through the grid's own editor path. */
const WINDOW_FIELDS: readonly EditField[] = ['shortText', 'longText', 'quantity', 'unitPrice'];

/**
 * The position window (Baum: double-click or Enter on a position: in a classic LV a
 * double-click opens the window in which the position is edited). Kurztext, Langtext, Menge and EP to
 * edit, Einheit and GP to read, one „Grund / Quelle“ for a Menge or an EP changed here (may stay empty).
 * „Übernehmen“ writes each changed field through the grid's editor (`commitEdit`: the same checks, the
 * same log lines and undo steps as a cell); Escape or ✕ closes without writing. The position is the
 * grid's `focus`.
 */
function PositionWindowDialog({ grid }: { grid: LvGridModel }) {
  const focus = useSyncExternalStore(grid.view.subscribe, () => grid.view.getState().focus);
  const p = usePosition(focus ?? '');
  if (!focus || !p || p.flags.isRemoved) return null;
  return <PositionWindowForm key={p.key} grid={grid} p={p} />;
}

function PositionWindowForm({ grid, p }: { grid: LvGridModel; p: Position }) {
  const w = grid.setup.words;
  const { classes } = useDesign();
  const start = useMemo(() => Object.fromEntries(WINDOW_FIELDS.map((f) => [f, editorValue(p, f, fmt)])) as Record<EditField, string>, [p]);
  const [values, setValues] = useState<Record<EditField, string>>(start);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    first.current?.focus();
  }, []);
  const all = useStore((s) => s.project?.positions ?? NO_POSITIONS);
  const lvOptions = useStore((s) => s.lvOptions);
  const row = positionsRow(p, 0, all, sumsRuleTheTable({ lvOptions }));
  const withValues = row.withQuantityAndPrice;
  const close = () => {
    grid.view.set({ focus: null });
    document.querySelector<HTMLElement>('[data-lv-grid-table]')?.focus();
  };
  const save = async () => {
    for (const f of WINDOW_FIELDS) {
      if (values[f] === start[f]) continue;
      if (!withValues && (f === 'quantity' || f === 'unitPrice')) continue;
      grid.view.set({ editing: { key: p.key, field: f, value: values[f], reason: f === 'quantity' || f === 'unitPrice' ? reason : '' }, unlockAsk: null });
      const ok = await grid.table.commitEdit();
      if (!ok) {
        setProblem(grid.view.getState().editing?.problem ?? null);
        grid.view.set({ editing: null });
        return;
      }
    }
    close();
  };
  const field = (f: EditField, label: string, input: ReactNode) => (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is passed in as `input` and stands inside the label
    <label data-lv-grid-window-field={f}>
      <span>{label}</span>
      {input}
    </label>
  );
  const text = (f: EditField) => ({
    value: values[f],
    onChange: (e: { target: { value: string } }) => {
      setValues((v) => ({ ...v, [f]: e.target.value }));
      setProblem(null);
    },
  });
  const onKeyDown = (e: ReactKeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Enter' && !(e.target as HTMLElement).closest('textarea')) {
      e.preventDefault();
      void save();
    }
  };
  return (
    <div data-lv-grid-window={p.key} role="dialog" aria-label={w.window.title(p.oz)} onKeyDown={onKeyDown}>
      <div data-lv-grid-window-head="">
        <span className={classes.count}>{p.oz}</span> <span className={classes.strong}>{shortTextOf(p) || w.newShort}</span>
        <button type="button" data-lv-grid-window-close="" aria-label={w.window.close} title={w.window.close} onClick={close}>
          ×
        </button>
      </div>
      <div data-lv-grid-window-fields="">
        {field('shortText', w.cols.short ?? 'short', <input ref={first} {...text('shortText')} />)}
        {field('longText', w.cols.long ?? 'long', <textarea rows={5} {...text('longText')} />)}
        {withValues ? (
          <>
            {field(
              'quantity',
              w.cols.qty ?? 'qty',
              <span data-lv-grid-window-value="">
                <input inputMode="decimal" {...text('quantity')} />
                <span>{p.unit}</span>
                {!p.manual && p.contributions.length > 0 ? (
                  <span className={classes.quiet}>{w.fromRooms(p.contributions.length, w.subject[subjectOf(p)] ?? '', w.subjects[subjectOf(p)] ?? '')}</span>
                ) : null}
              </span>,
            )}
            {field('unitPrice', w.cols.ep ?? 'ep', <input inputMode="decimal" {...text('unitPrice')} />)}
            <div data-lv-grid-window-field="gp">
              <span>{w.cols.gp ?? 'gp'}</span>
              <span className={classes.count}>
                {row.withoutTotalPrice ? w.withoutGp : noValue(row.totalPrice) ? <Missing w={w} /> : fmt(row.totalPrice as number)}
              </span>
            </div>
            <label data-lv-grid-window-field="reason">
              <span>{w.window.reason}</span>
              <input data-reason="" value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
          </>
        ) : null}
      </div>
      {problem ? (
        <p data-lv-grid-problem="" role="alert" className={classes.warning}>
          {problem}
        </p>
      ) : null}
      <div data-lv-grid-window-actions="">
        <button type="button" data-lv-grid-window-save="" onClick={() => void save()}>
          {w.window.save}
        </button>
        <button type="button" onClick={close}>
          {w.window.close}
        </button>
      </div>
    </div>
  );
}

/** The tabs of a position in „Eigenschaften“. */
export type PositionTab = 'position' | 'menge' | 'preis' | 'text';
const POSITION_TABS: readonly PositionTab[] = ['position', 'menge', 'preis', 'text'];

/** A row of tabs at the top of „Eigenschaften“ (the kit's tabs): one open, by weight and ground, not colour. */
function PropertyTabs<T extends string>({ label, tabs, names, value, onChoose }: { label: string; tabs: readonly T[]; names: Record<T, string>; value: T; onChoose: (t: T) => void }) {
  return <Tabs label={label} tabs={tabs.map((t) => [t, names[t]] as const)} value={value} onChoose={onChoose} data={{ 'data-properties-tabs': '' }} each="data-properties-tab" />;
}

/**
 * The row parts of one position in tabs: Position (the values, OZ first, Prüfmarken, the history), Menge (the
 * breakdown, values by hand, the source), Preis (the price, conflicts), Text (the long text — in Baum
 * this is where it is read and edited). Each part stays the same shared part as before.
 *
 * Above the tabs, so every tab shows it, the type line says the kind and the OZ („Position 1.02.0010“,
 * the OZ strong); the window's head says only „Eigenschaften“, and no family plaque stands here (a
 * Kürzel only in the Baukasten, 07.12.2026).
 */
export function LvRowDetails({ grid, positionKey }: { grid: LvGridModel; positionKey: string }) {
  const w = grid.setup.words;
  const t = w.propertyTabs;
  const { classes } = useDesign();
  const p = usePosition(positionKey);
  // The tab chosen last on this grid: a new row keeps it (one moves through the LV looking at the same thing).
  const tab = useOutline(grid).tab ?? 'position';
  if (!p || p.flags.isRemoved) return <p className={classes.quiet}>{w.parts.noPosition}</p>;
  const choose = (x: PositionTab) => grid.setOutline({ tab: x });
  return (
    <div data-lv-row-details={p.key} data-properties-tab-open={tab}>
      <TypeRow kind={t.position} {...(p.oz ? { number: p.oz } : {})} data={{ 'data-lv-row-head': '' }} />
      <PropertyTabs label={t.group} tabs={POSITION_TABS} names={{ position: t.position, menge: t.quantity, preis: t.price, text: t.text }} value={tab} onChoose={choose} />
      <div role="tabpanel" data-properties-panel={tab}>
        {tab === 'position' ? (
          <>
            <LvRowValues grid={grid} p={p} />
            <LvRowMarks grid={grid} p={p} />
            <LvRowHistory grid={grid} p={p} />
          </>
        ) : tab === 'menge' ? (
          <>
            <LvRowBreakdown grid={grid} p={p} />
            <LvRowManual grid={grid} p={p} />
            <LvRowSource grid={grid} p={p} />
          </>
        ) : tab === 'preis' ? (
          <>
            <LvRowPrice grid={grid} p={p} />
            <LvRowConflicts grid={grid} p={p} />
          </>
        ) : (
          <LvRowText grid={grid} p={p} />
        )}
      </div>
    </div>
  );
}

type TableTab = 'gliederung' | 'spalten' | 'darstellung';
const TABLE_TABS: readonly TableTab[] = ['gliederung', 'spalten', 'darstellung'];

/**
 * Row height and text size of the table in named steps (kompakt · normal · weit, klein · normal ·
 * groß), as quiet as the other fields: a setting of the table, kept with its surface in this browser
 * (`lvs.grid.<id>`), not in the project. A surface stored in pixels shows its nearest step.
 */
function TableDisplay({ grid }: { grid: LvGridModel }) {
  const w = grid.setup.words.size;
  const { surface } = useGrid(grid);
  return (
    <Fields data={{ 'data-properties-display': '' }}>
      <Field name={w.row} data={{ 'data-properties-size': 'row' }}>
        <Segments
          label={w.row}
          value={rowStepOf(surface)}
          options={ROW_STEPS.map((r) => [r, w.rowSteps[r]] as const)}
          onChoose={(r) => grid.setSurface((s) => withRowStep(s, r))}
          each="data-properties-size-step"
        />
      </Field>
      <Field name={w.text} data={{ 'data-properties-size': 'text' }}>
        <Segments
          label={w.text}
          value={textStepOf(surface)}
          options={TEXT_STEPS.map((t) => [t, w.textSteps[t]] as const)}
          onChoose={(t) => grid.setSurface((s) => withTextStep(s, t))}
          each="data-properties-size-step"
        />
      </Field>
    </Fields>
  );
}

/**
 * The whole table in „Eigenschaften“ (a click in its head row): Gliederung — levels, digits, step,
 * numbering, renumbering, titles (the shared `StructureEditor`, the one place for it) —, Spalten,
 * the columns that may be shown or not, and Darstellung, row height and text size (`TableDisplay`).
 */
export function LvTableProperties({ grid, start = 'gliederung' }: { grid: LvGridModel; start?: TableTab }) {
  const t = grid.setup.words.propertyTabs.table;
  const w = grid.setup.words;
  const [tab, setTab] = useState<TableTab>(start);
  const colOn = useSyncExternalStore(grid.view.subscribe, () => grid.view.getState().colOn);
  const lvName = useStore((s) => s.project?.name ?? null);
  const fixed = new Set(LV_GRID_FIXED);
  const optional = (grid.setup.columns ?? LV_GRID_COLUMNS).filter((c) => !fixed.has(c.k));
  return (
    <div data-properties="" data-properties-kind="table">
      <TypeRow kind={t.type} {...(lvName ? { name: lvName } : {})} hint={t.head} data={{ 'data-lv-row-head': '' }} />
      <PropertyTabs label={t.kind} tabs={TABLE_TABS} names={{ gliederung: t.outline, spalten: t.columns, darstellung: t.display }} value={tab} onChoose={setTab} />
      <div role="tabpanel" data-properties-panel={tab}>
        {tab === 'gliederung' ? (
          <StructureEditor />
        ) : tab === 'darstellung' ? (
          <TableDisplay grid={grid} />
        ) : (
          <div data-properties-columns="">
            <p>{t.columnsLead}</p>
            {optional.map((c) => (
              <Button
                key={c.k}
                small
                data={{ 'data-properties-column': c.k }}
                pressed={colOn[c.k] !== false}
                onClick={() => grid.keepColumn(() => grid.view.set((a) => ({ colOn: { ...a.colOn, [c.k]: a.colOn[c.k] === false } })))}
              >
                {w.cols[c.k] ?? c.k}
              </Button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * What the window „Eigenschaften“ shows beside this grid: the row parts of the selected position
 * (the cursor row), else the shared `Properties` (a Baustein, or nothing). `properties.tsx` is left as
 * it is, so Stapel and Reiter show what they showed.
 */
export function LvGridProperties({ grid }: { grid: LvGridModel }) {
  const sel = useSelection();
  if (sel?.kind === 'table') return <LvTableProperties grid={grid} />;
  if (sel?.kind === 'position') {
    return (
      <div data-properties="" data-properties-kind="position">
        <LvRowDetails grid={grid} positionKey={sel.key} />
      </div>
    );
  }
  return <Properties table={grid.table} />;
}
