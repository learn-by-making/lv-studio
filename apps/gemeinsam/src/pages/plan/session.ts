/**
 * One open PDF of the PDF tool, as a session that outlives the parts that show it: the document,
 * the page on screen, the tool, the selection, the markings and the text comments with their one undo
 * history, the layers, the text of each page and the text search, and „Vergleichen“ (a second page of this or another
 * open PDF over the page shown: the view here, the remembered comparison in the marking state), and the marks to blacken
 * („Schwärzen“, PW12: in the marking state with the same undo; the preview and the summary before saving beside them),
 * and „Gleiche finden“ (PW13: the frame, the search page by page and its proposals as view state; only confirming them
 * makes count marks, one undo step). The parts (canvas, strip, bar, pages, bookmarks, list, properties, layers, search)
 * read it through `usePlan` and change it through its methods; none of them keeps a copy. So the
 * standalone tool shows its windows around one session, and LV-Studio keeps a session while its page
 * is left and opened again (`PlanDesk`).
 *
 * Two readings of one file, kept apart on purpose: **the picture**, the outline, the layers and the
 * text come from pdf.js (`pdf-display.ts`); **what the plan means** — snap points, calibration,
 * lengths and areas — from LV-Studio's own vector model (`@lv-studio/plaene`), exact and testable.
 * No React and no engine here: the hooks at the end are the only bridge to the parts.
 */
import {
  type AlignResult,
  alignByPoints,
  type CompareRole,
  type CompareShow,
  comparisonOn,
  IDENTITY_SIMILARITY,
  MAX_PAIRS,
  otherRole,
  type PageComparison,
  sameSizeAlignment,
  withComparison,
  withoutComparison,
  editNameRow,
  fieldHasArea,
  fieldRunsOfPdfJs,
  fieldsReady,
  type NameFieldKind,
  type NamePage,
  type NameRow,
  namesFromRows,
  type PageName,
  proposeNames,
  rowsWithNames,
  withNameField,
  withoutNameField,
  withPageNames,
  addColumn,
  addDeduction,
  addRegion,
  addReply,
  applyTool,
  calibrateRegion,
  type CommentFilter,
  type CommentKind,
  type CommentStatus,
  type Calibration,
  calibrateScale,
  calibrateTwoPoints,
  canRedo,
  canUndo,
  changeColumn,
  changeDeduction,
  type CircleInput,
  circlePoints,
  COLUMN_KIND_WORD,
  type ColumnKind,
  type ColumnValue,
  COUNT_SYMBOLS,
  confirmCalibration,
  type DeductionMode,
  EMPTY_MARKINGS,
  type ForeignRead,
  foreignWindow,
  freeColumnName,
  freeRegionName,
  type GroupBy,
  cleanPositions,
  deletePages,
  identityPlan,
  insertPages,
  itemsOnPages,
  movePages,
  nudgePages,
  type OnPages,
  type PagePlan,
  pagesLeaving,
  type PlanSource,
  planOf,
  rotatePages,
  withPagePlan,
  isCircleKind,
  isUnsaved,
  KIND_WORD,
  makeComment,
  type MarkingHistory,
  type MarkingState,
  type Markup,
  type MarkupColumn,
  type MarkColour,
  type MarkupForm,
  type MarkupKind,
  type MarkupTool,
  markSaved,
  type Matrix,
  MIN_POINTS,
  moveColumn,
  openShownCount,
  type PageModel,
  type PageRect,
  placeRegion,
  planView,
  type Point,
  type QuantityChoice,
  readForeign,
  rectangleCorners,
  type Region,
  type RegionChange,
  record,
  redo,
  regionRect,
  regionsOf,
  removeColumn,
  removeComment,
  removeDeduction,
  removeRegion,
  renameColumn,
  renameRegion,
  resolveShownComments,
  setCommentStatus,
  type SnapKind,
  STAMP_WORDS,
  type StampWord,
  startHistory,
  takeOverForeign,
  takesHeight,
  type TextComment,
  type TextRun,
  type TextSelection,
  textRuns,
  undo,
  withCalibration,
  withComments,
  withMeasure,
  withQuantity,
  withValue,
  addRedactions,
  DRAWN_TEXT_OPTIONS,
  type DrawnText,
  drawnTextOf,
  findTerm,
  type OperatorListLike,
  markHasArea,
  markRect,
  marksOfFinds,
  oddOf,
  type PageLook,
  type PagePixelProof,
  pageLookOf,
  redactionReleased,
  type RedactionMark,
  type RedactionSummary,
  redactionsOf,
  removeRedaction,
  removeRedactionTerm,
  type SearchPage,
  type SplitPage,
  splitPages,
  termTooShort,
  tidyTerm,
  wordRuns,
  itemBox,
  confirmFound,
  countedProposals,
  findSymbol,
  MAX_FINDS,
  numberProposals,
  type PageSearch,
  type SearchStrictness,
  type SymbolFind,
  type SymbolProposal,
  symbolTemplate,
  type BoundaryRule,
  DEFAULT_GAP_M,
  DEFAULT_GAP_PAPER_MM,
  detectRoom,
  NO_GEOMETRY_ROOM,
  type RoomResult,
  roomParts,
  scaleFor,
  correctWord,
  hasRealText,
  type Pixels,
  readableItems,
  type RecognisedPage,
  recognisedOf,
  recognisedPage,
  RecognitionCancelled,
  type RecognitionProgress,
  type RecognitionTurn,
  type TextRecognition,
  UNSURE_BELOW,
  withoutRecognised,
  withRecognised,
} from '@lv-studio/plaene';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useSyncExternalStore } from 'react';
import { openPdf } from '../../pdf-display.js';

/**
 * The four modes, the same for a plan and a text PDF (8 Dec 2026): „Kommentieren“ is the
 * comment view's (text marks, notes, free text), „Markieren“ and „Messen“ are the plan view's.
 */
export type PlanMode = 'ansehen' | 'markieren' | 'messen' | 'kommentieren';
export const PLAN_MODES: readonly PlanMode[] = ['ansehen', 'markieren', 'messen', 'kommentieren'];

/** The comment tools and the kind of comment each makes. */
export type CommentTool = 'hervorheben' | 'unterstreichen' | 'durchstreichen' | 'notiz' | 'freitext';
export const COMMENT_TOOL_KIND: Readonly<Record<CommentTool, CommentKind>> = {
  hervorheben: 'hervorheben',
  unterstreichen: 'unterstreichen',
  durchstreichen: 'durchstreichen',
  notiz: 'notiz',
  freitext: 'text',
};

/**
 * `abzug` draws a deduction (Abzug) into the chosen area; it is offered only while an area on the page shown is chosen.
 * `ausschnitt` draws a region (Ausschnitt, PW6) with a scale of its own by two opposite corners.
 * `schwaerzen` marks a rectangle to blacken (Schwärzen, PW12) by two opposite corners.
 */
export type PlanTool =
  | 'auswahl'
  | 'verschieben'
  | 'zoom'
  | 'text'
  | 'wolke'
  | 'legende'
  | 'stempel'
  | 'strecke'
  | 'polylinie'
  | 'flaeche'
  | 'abzug'
  | 'umfang'
  | 'zaehlen'
  | 'winkel'
  | 'radius'
  | 'durchmesser'
  | 'kalibrieren'
  | 'ausschnitt'
  | 'schwaerzen'
  | CommentTool;

/** Whether the tool makes a comment (and which kind), or `null`. */
export const commentKindOf = (tool: PlanTool): CommentKind | null => (tool in COMMENT_TOOL_KIND ? COMMENT_TOOL_KIND[tool as CommentTool] : null);

/** The tools each mode offers, in groups (the strip draws a line between two groups). */
export const MODE_TOOLS: Readonly<Record<PlanMode, readonly (readonly PlanTool[])[]>> = {
  ansehen: [['auswahl', 'verschieben', 'zoom']],
  markieren: [
    ['auswahl', 'verschieben', 'zoom'],
    ['text', 'wolke', 'legende', 'stempel'],
    ['schwaerzen'],
  ],
  messen: [['auswahl', 'verschieben', 'zoom'], ['strecke', 'polylinie', 'flaeche', 'abzug', 'umfang', 'zaehlen', 'winkel', 'radius', 'durchmesser'], ['kalibrieren', 'ausschnitt']],
  kommentieren: [
    ['auswahl', 'verschieben', 'zoom'],
    ['hervorheben', 'unterstreichen', 'durchstreichen', 'notiz', 'freitext'],
  ],
};

/** The zoom steps of „−“ and „+“ (and of Ctrl + wheel). */
export const ZOOM_TIERS = [0.1, 0.15, 0.2, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8] as const;

/** The smallest and the largest zoom. */
export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 8;

const clampZoom = (z: number): number => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));

/** The next zoom step from `zoom` up (`1`) or down (`-1`). */
export function stepZoom(zoom: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_TIERS.find((z) => z > zoom + 1e-6) ?? ZOOM_MAX;
  return [...ZOOM_TIERS].reverse().find((z) => z < zoom - 1e-6) ?? ZOOM_MIN;
}

/** A layer of the PDF itself (an optional content group). */
export interface PdfLayer {
  id: string;
  name: string;
  visible: boolean;
}

/** One entry of the PDF's own outline („Lesezeichen“). */
export interface PlanBookmark {
  title: string;
  /** pdf.js's destination: a name or an explicit array. */
  dest: unknown;
  items: PlanBookmark[];
}

/**
 * A hit of the one search (`findTerm`, the same as the redaction's): the page, a few words around it, and where it
 * stands (page pixels at zoom 1, y down). `how`: in the page's text, in an annotation, or drawn where the tool cannot
 * show it (`ohne-ort`, no place).
 */
export interface SearchHit {
  page: number;
  snippet: string;
  rect: [number, number, number, number] | null;
  /** The box of the text runs it stands in (page units, y up; `itemBox`), to mark it for blackening; missing or `null`: unknown. */
  box?: PageRect | null;
  how?: 'text' | 'anmerkung' | 'ohne-ort';
  /** Found in recognised text of a scan (PW15): „erkannt, nicht geprüft“. */
  erkannt?: boolean;
}

/** A page drawn for the recognition (PW15): its RGBA pixels, how page units become these pixels, its resolution. */
export interface PagePicture extends Pixels {
  /** pdf.js's viewport transform at the picture's scale: page units → pixels. */
  transform: readonly number[];
  dpi: number;
}

/** Draws a page for the recognition (in the browser `canvasPictures`, `plan/recognise.ts`; a test hands in its own). */
export interface PagePictures {
  picture(doc: PDFDocumentProxy, page: number, opts?: { optionalContent?: unknown }): Promise<PagePicture | 'ohne-leinwand' | 'ohne-seite'>;
}

/** What the last recognition said: what it read, or why it stopped. */
export type RecognitionSaid =
  | { ok: true; pages: readonly number[]; words: number; unsure: number; turns: readonly { page: number; turn: RecognitionTurn }[]; stopped: boolean; skipped: readonly number[] }
  | { ok: false; reason: string; page: number | null; pages: readonly number[] };

/**
 * „Text erkennen“ (PW15) beside the recognised text (which is in the marking state, so undo and the marking file carry
 * it): which pages have no text, the reading under way, what it said, and two switches.
 */
export interface RecognitionView {
  /** The pages without text of their own (a scan), read once; `null` before. */
  textless: readonly number[] | null;
  /** The reading under way: the pages to read, how many are done, the engine's step on the page now. */
  running: { pages: readonly number[]; done: number; progress: RecognitionProgress | null } | null;
  said: RecognitionSaid | null;
  /** „Erkannten Text zeigen“: the recognised words drawn thinly over the scan. */
  show: boolean;
  /** „Erkannten Text in der Markierungsdatei speichern“ (on at the start; off: saved without it). */
  keepInFile: boolean;
}

export const RECOGNITION_START: RecognitionView = { textless: null, running: null, said: null, show: true, keepInFile: true };

/**
 * „Schwärzen“ (PW12) beside the marks (which are in the marking state, so undo covers them): the preview, the choice
 * to clear the document information, the summary read before saving and the planner's choices in it, writing, and
 * what writing said.
 */
export interface RedactView {
  /** The page shows solid bars instead of the hatched frames. */
  preview: boolean;
  /** „Dokumentinformationen leeren“ (on at the start). */
  clearInfo: boolean;
  /** What saving will do, read for the marks it was read with (stale when they changed); `null`: not asked yet. */
  check: RedactCheck | null;
  /** The PDF is being read for the summary. */
  reading: boolean;
  /** The planner's choice per line of the summary's list (key → kept); missing: as proposed. */
  keep: Readonly<Record<string, boolean>>;
  /** Writing: the page drawn now of how many; `null` while not writing. */
  writing: { done: number; of: number } | null;
  /** What saving said: written and checked, or why not. */
  said: { ok: boolean; text: string } | null;
  /**
   * The result pictures of the summary read (`check`), drawn before saving and shown: exactly the JPEGs that are written
   * (`redactAndSave` draws none of its own). `drawing` while they are drawn; `failed` when a picture could not be drawn.
   */
  results: RedactResults;
  /** The pages the planner took over with her areas and whose result picture she looked at: page → the picture's key (`imageKey`). */
  looked: Readonly<Record<number, string>>;
  /**
   * Pages on which the words of a term of several words stand singly and the planner said the term is not meant there
   * (`splitKey` → `true`), from the search or the summary. Kept while the marks change.
   */
  waved: Readonly<Record<string, boolean>>;
  /**
   * Only with the host's text recognition (PW15): what it read in the result pictures (by the picture's key: the redacted
   * texts it found outside the bars) and in the pictures of scanned pages left as they are (by page), for the texts of
   * the summary (`texts`); `failed` when a picture could not be read. Missing: not read (no recognition, or not yet).
   */
  read?: RedactRead;
}

/** What the text recognition read for the self-check of „Schwärzen“ (PW15). */
export interface RedactRead {
  /** The texts looked for (the summary's forbidden texts), as one key. */
  texts: string;
  byKey: Readonly<Record<string, { page: number; leaks: readonly string[] }>>;
  /** Scanned pages not redacted, by page: the terms read there; `null` while not read (or without a term). */
  untouched: Readonly<Record<number, readonly string[]>> | null;
  reading: boolean;
  /** Why a picture could not be read (the engine's sentence), or `null`. */
  failed: string | null;
}

/** One result picture: the page, the JPEG with the bars (and the grown bars) in its pixels, its key, the bars it was drawn with, and its pixel proof. */
export interface RedactResult {
  page: number;
  jpeg: Uint8Array;
  key: string;
  /** The bars it was drawn with, as text: a picture is drawn anew when they change. */
  bars: string;
  /** Whether every pixel of the hits' text lies under a bar (`provePictures`); missing: not proven. */
  proof?: PagePixelProof;
}

export interface RedactResults {
  images: readonly RedactResult[];
  drawing: { done: number; of: number } | null;
  failed: { why: 'ohne-leinwand' | 'ohne-seite'; page: number } | null;
}

/** The summary of „Schwärzen und speichern als …“, for the marks it was read with, and each page's picture. */
export interface RedactCheck {
  marks: readonly RedactionMark[];
  /** `null` when the PDF cannot be redacted at all (`refused` says why). */
  summary: RedactionSummary | null;
  /** Each redacted page's picture: its resolution, and whether a large sheet lowered it. */
  rasters: readonly { page: number; dpi: number; capped: boolean }[];
  /** Why saving cannot be done at all (an encrypted PDF), or `null`. */
  refused: string | null;
}

export const REDACT_START: RedactView = { preview: false, clearInfo: true, check: null, reading: false, keep: {}, writing: null, said: null, results: { images: [], drawing: null, failed: null }, looked: {}, waved: {} };

export interface Draft {
  points: readonly Point[];
  snaps: readonly (SnapKind | null)[];
}

const NO_DRAFT: Draft = { points: [], snaps: [] };

/** The filter of „Markierungen“: by layer (PF, 13 Dec 2026: no longer by Status, which is not shown for now). */
export interface MarkingFilter {
  /** A layer name (`''` = without a layer), or `null` for all. */
  layer: string | null;
}

/** Whether a marking's row passes the filter of „Markierungen“ (the list, its exports and the report show these). */
export const passesFilter = (z: { ebene: string }, f: MarkingFilter): boolean => f.layer === null || z.ebene === f.layer;

/** What the window „Markierungen“ shows: the list, the sums per group, or the planner's columns. */
export type MarkingsView = 'liste' | 'summen' | 'spalten';

/** A point set while aligning by hand: on the open page (`hier`) or on the second page (`dort`), each in its page's units. */
export interface ComparePick {
  hier: Point | null;
  dort: Point | null;
}

/**
 * „Vergleichen“ while it is shown (PW7): the view of the page's comparison (`comparisonOn` in the marking state, which
 * undo and the marking file carry). `ausrichten` collects pairs of points, each first in the old plan, then in the new
 * one; the points are not in the undo history (`undoComparePick` takes one back), the alignment they give is.
 */
export interface CompareView {
  step: 'ansehen' | 'ausrichten';
  picks: readonly ComparePick[];
  /** Both pages, or one alone. */
  show: CompareShow;
  /** How strongly the second page is drawn, 0.1…1. */
  opacity: number;
  /** Whether the plan shows the two pages over each other now, or why not (the canvas says it; `null` before its first try). */
  drawn?: CompareDrawn | null;
}

/** What the canvas could draw of a comparison: both pages over each other, or why only the open page. */
export type CompareDrawn = 'ja' | 'nicht-offen' | 'ohne-leinwand' | 'ohne-farben' | 'ohne-ansicht';

/** The point expected next while aligning: its number, in which state's plan, and on which page that is. */
export interface CompareNext {
  number: number;
  role: CompareRole;
  page: 'hier' | 'dort';
}

export interface PlanState {
  doc: PDFDocumentProxy | null;
  /** Why the PDF did not open (in words), or `null`. */
  error: string | null;
  /** Counts „Erneut versuchen“. */
  attempt: number;
  page: number;
  pages: number;
  /** Each page's vector model, or why it has none; `null` while it is read. */
  models: Readonly<Record<number, PageModel | string | null>>;
  /** The zoom (1 = 72 dpi, PDF points as CSS pixels). */
  zoom: number;
  /** The zoom was set by hand; until then the canvas fits the page into its window, also when the window changes. */
  zoomSet: boolean;
  mode: PlanMode;
  tool: PlanTool;
  /** How an area, a perimeter and a cloud are drawn; an area also „Raum per Klick“ (PW14, `room`). */
  shape: PlanShape;
  /** How a radius or diameter is drawn: by two points (centre and point; two opposite points) or by three points on the circle. */
  circleBy: CircleInput;
  stampWord: StampWord;
  symbol: string;
  snapOn: boolean;
  selected: string | null;
  /** The chosen text comment (one choice at a time: choosing a comment lets go of a marking, and back). */
  selectedComment: string | null;
  /** The chosen region (Ausschnitt) of the page shown; one choice at a time with a marking and a comment. While one is chosen, „Maßstab kalibrieren“ calibrates it. */
  selectedRegion: string | null;
  /** Where the pointer is, for the scale under it in the bar: over the plan in a region (its id) or outside every region (`null`); `null` as a whole while the pointer is off the plan. */
  pointer: { region: string | null } | null;
  /** The filter of the window „Kommentare“. */
  commentFilter: CommentFilter;
  /** The text runs of each page read so far (page units); `null` while a page's text is read. */
  pageTexts: Readonly<Record<number, readonly TextRun[] | null>>;
  /** The points of the marking being drawn (or of the calibration), and how each was set. */
  draft: Draft;
  history: MarkingHistory;
  /** Marking layers not drawn (`''` = the markings without one). */
  hiddenLayers: readonly string[];
  /** The PDF's own layers; `null` while not read. */
  pdfLayers: readonly PdfLayer[] | null;
  /** Counts each change of a PDF layer's visibility, so the page is drawn anew. */
  layerVersion: number;
  bookmarks: readonly PlanBookmark[] | null;
  filter: MarkingFilter;
  filterOpen: boolean;
  /** The window „Markierungen“: list, sums or columns. */
  markingsView: MarkingsView;
  /** „Summen“: what the markings are grouped by. */
  groupBy: GroupBy;
  /** „Summen“: the number or formula column summed (its id), or `null` for the quantity of each row. */
  sumOf: string | null;
  /**
   * The height set at the tools (PF, metres): every following Länge, Polylinie, Umfang and Fläche gets it until it is
   * changed or taken away (`null`: none). Set in the options row; a tool of the Werkzeugkasten with a height of its own
   * wins. View state of this PDF: never in the undo history or the marking file.
   */
  toolHeight: number | null;
  /**
   * The colour set at the tools (PF, finding 9), a name of the page's palette (`MARK_COLOURS`): every following marking
   * gets it until it is changed (`null`: the layout's colour of markings). A tool of the Werkzeugkasten with a colour of
   * its own wins. View state of this PDF: never in the undo history or the marking file (the markings carry theirs).
   */
  toolColour: MarkColour | null;
  /**
   * The one search; `progress`: while the pages are read the first time, pages done of how many; `split`: pages on which
   * a term of several words was not found but each of its words stands singly (`splitPages`); `unreadable`: pages whose
   * text holds characters the search cannot read between letters (`oddOf`: a font's letters not mapped), ascending.
   */
  search: { query: string; hits: readonly SearchHit[]; reading: boolean; noText: boolean; current: number | null; progress?: { done: number; of: number } | null; split?: readonly SplitPage[]; unreadable?: readonly number[] };
  /** The last sentence a part must show beside the plan (a refused calibration, an export). */
  hint: string | null;
  /** The tool of the Werkzeugkasten chosen now (a copy): the next marking of its kind gets its presets; `null`: none. */
  activeTool: MarkupTool | null;
  /** „Vergleichen“ shown (`null`: not). */
  compare: CompareView | null;
  /**
   * The PDF's own annotations as pdf.js reads them with the page (PW8, `readForeign` in plaene): shown as „aus der
   * PDF“, read only; `null` while they are read.
   */
  foreign: ForeignRead | null;
  /** „Als PDF mit Markierungen speichern“: burn the markings into the pages („fest eingebrannt“) instead of annotations. */
  burnIn: boolean;
  /** The PDF with markings is being written (the button waits). */
  writingPdf: boolean;
  /** „Seiten“ (PW10): the pages chosen in the working copy, by their position there (0-based), ascending. */
  pageSelection: readonly number[];
  /** „Seiten“: the position the keys act from (the last one clicked or reached by an arrow); `null`: none yet. */
  pageCursor: number | null;
  /** „Seiten“: a new PDF of the working copy is being written (the buttons wait). */
  writingPages: boolean;
  /** „Seiten“: the working copy last written by „Speichern als …“ and the file's name; `null`: not written yet. */
  pagesSaved: { plan: PagePlan; name: string } | null;
  /** „Seiten benennen“ (PW11) while it is open, or `null`. */
  naming: NamingView | null;
  /** „Schwärzen“ (PW12): its view beside the marks. */
  redact: RedactView;
  /** „Gleiche finden“ (PW13) while it is open, or `null`: view state, never saved. */
  symbolSearch: SymbolSearchView | null;
  /** „Raum per Klick“ (PW14) while the area tool is in that form, or `null`: view state, never saved. */
  room: RoomView | null;
  /** „Text erkennen“ (PW15): its view beside the recognised text. */
  recognition: RecognitionView;
}

/** How an area is drawn: corner by corner, by two corners, or by a click into a room (PW14). */
export type PlanShape = MarkupForm | 'raum';

/**
 * „Raum per Klick“ (PW14) while it is open: the planner's two settings, the last click and the proposal found there. The
 * proposal is view state: never in the undo history, never in the marking file, never a quantity — only `confirmRoom`
 * makes an area, as one undo step.
 */
export interface RoomView {
  /** Which lines bound a room. */
  linien: BoundaryRule;
  /** The gap set for openings, in metres in the building (used where a confirmed scale holds at the click). */
  lueckeM: number;
  /** The same in millimetres on paper (used without a confirmed scale). */
  lueckePapier: number;
  /** The last click (page units, its page), or `null` before one. */
  klick: { seite: number; punkt: Point } | null;
  /** The boundary is being searched. */
  suchen: boolean;
  /** What was found at the click, or `null` before a search. */
  ergebnis: RoomResult | null;
  /** The scale the search used at the click (metres per page unit), or `null`: none confirmed, the gap was on paper. */
  meterJeEinheit: number | null;
  /** The planner's tick per proposed deduction (by its index in `ergebnis.loecher`); missing: taken. */
  abzuege: Readonly<Record<number, boolean>>;
}

const ROOM_START: RoomView = { linien: 'dick', lueckeM: DEFAULT_GAP_M, lueckePapier: DEFAULT_GAP_PAPER_MM, klick: null, suchen: false, ergebnis: null, meterJeEinheit: null, abzuege: {} };

/** Where „Gleiche finden“ looks: the page of the frame, or every page of this PDF. */
export type SymbolScope = 'seite' | 'alle';

/**
 * „Gleiche finden“ (PW13) while it is open: the frame drawn round one symbol (two corners on the page shown), the
 * search over the pages, and the proposals with the planner's choice. Proposals are view state: never in the undo
 * history, never in the marking file, never a count — only `confirmSymbols` makes count marks, as one undo step.
 */
export interface SymbolSearchView {
  /** `rahmen`: the frame is drawn; `suchen`: the pages are searched; `vorschlaege`: the proposals (or why there are none). */
  step: 'rahmen' | 'suchen' | 'vorschlaege';
  /** The frame's first corner (page units, on the page shown), or `null`. */
  corner: Point | null;
  /** The frame drawn and its page; `null` before it is drawn. */
  frame: { seite: number; rechteck: PageRect } | null;
  scope: SymbolScope;
  strictness: SearchStrictness;
  /** The count the confirmed marks go into: a Zählen marking's id, or `null` for a new count. */
  target: string | null;
  /** While searching: pages done of how many. */
  progress: { done: number; of: number } | null;
  /** Stopped by the planner after `done` of `of` pages: the proposals are those of the pages done. */
  stopped: { done: number; of: number } | null;
  /** What the template holds: its segments, and the lines over the frame left out. */
  template: { segmente: number; abgeschnitten: number } | null;
  proposals: readonly SymbolProposal[];
  /** Pages not searched: without vector geometry (`grund` null: a scan), or whose model could not be read (the reason). */
  skipped: readonly { seite: number; grund: string | null }[];
  /** Why nothing is proposed: the template refused (its sentence), `zu-viele` (more than `MAX_FINDS` places), or `null`. */
  refusal: string | null;
  /** The planner's tick per proposal id; missing: not ticked. */
  chosen: Readonly<Record<string, boolean>>;
}

/** Which proposals „übernehmen“ takes: every one, the unmirrored ones, or those ticked; never one already counted. */
export type SymbolTake = 'alle' | 'ungespiegelt' | 'gewaehlt';

const SYMBOL_SEARCH_START: Omit<SymbolSearchView, 'target'> = {
  step: 'rahmen',
  corner: null,
  frame: null,
  scope: 'seite',
  strictness: 'normal',
  progress: null,
  stopped: null,
  template: null,
  proposals: [],
  skipped: [],
  refusal: null,
  chosen: {},
};

/**
 * „Seiten benennen“ (PW11) while it is open: the field drawn now (two corners on the plan, the first kept in `corner`)
 * or the list; the reading of the pages and the rows the planner changes before „Übernehmen“. The fields and the names
 * applied are in the marking state (undo, the marking file); the rows are not.
 */
export interface NamingView {
  step: NameFieldKind | 'liste';
  /** The first corner of the field being drawn (page units), or `null`. */
  corner: Point | null;
  /** The pages are being read. */
  reading: boolean;
  /** The proposal as the planner changes it; `null` before a reading (or when the fields are not enough). */
  rows: readonly NameRow[] | null;
}

const NAMING_START: NamingView = { step: 'plannummer', corner: null, reading: false, rows: null };

type Listener = () => void;

/** The bits of pdf.js the session uses beyond drawing (absent in a minimal stand-in). */
interface PdfExtras {
  getOutline?: () => Promise<unknown[] | null>;
  getDestination?: (id: string) => Promise<unknown[] | null>;
  getPageIndex?: (ref: unknown) => Promise<number>;
  getOptionalContentConfig?: () => Promise<OptionalContent>;
}
interface OptionalContent {
  [Symbol.iterator](): Iterator<[string, { name?: string | null; visible?: boolean }]>;
  setVisibility(id: string, visible: boolean): void;
}
interface TextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
  fontName?: string;
}

/** Why a PDF did not open, in the part's words for the time limit (`PdfTimeout`, told by name). */
function pdfReason(e: unknown, timeout: (seconds: number) => string): string {
  if (e instanceof Error && e.name === 'PdfTimeout') return timeout((e as Error & { seconds: number }).seconds);
  return e instanceof Error ? e.message : String(e);
}

let nextMarking = 1;

/** A fresh marking id. */
export const markingId = (): string => `m${Date.now().toString(36)}${nextMarking++}`;

/** A fresh deduction id. */
export const deductionId = (): string => `a${Date.now().toString(36)}${nextMarking++}`;

/** The area a deduction is drawn into: the chosen marking when it is a Fläche on the page shown, else `null`. */
export function deductionArea(s: Pick<PlanState, 'selected' | 'page' | 'history'>): Markup | null {
  const m = s.selected ? s.history.present.markups.find((x) => x.id === s.selected) : undefined;
  return m && m.art === 'flaeche' && m.seite === s.page ? m : null;
}

/** A fresh region id. */
export const regionId = (): string => `r${Date.now().toString(36)}${nextMarking++}`;

/** A fresh column id. */
export const columnId = (): string => `c${Date.now().toString(36)}${nextMarking++}`;

/** A fresh comment id. */
export const commentId = (): string => `k${Date.now().toString(36)}${nextMarking++}`;

/** A fresh comparison id. */
export const comparisonId = (): string => `v${Date.now().toString(36)}${nextMarking++}`;

/** A fresh id of a mark to blacken. */
export const redactionId = (): string => `s${Date.now().toString(36)}${nextMarking++}`;

/** The view of „Vergleichen“ as it starts: both pages, the second at full strength. */
const COMPARE_START: CompareView = { step: 'ansehen', picks: [], show: 'beide', opacity: 1 };

/** The text of one page as pdf.js reads it: its items and how page units become page pixels (for the search). */
interface PageText {
  page: number;
  items: TextItemLike[];
  /** pdf.js's styles by font name (the font family of each run). */
  styles: Record<string, { fontFamily?: string }>;
  view: ((r: number[]) => number[]) | null;
  /** The page's box (pdf.js's `view`, page units, before its turn); `null` when the page could not be read. */
  box: PageRect | null;
}

/** Today as `YYYY-MM-DD` (the stamp's date), in local time. */
export function today(now: Date = new Date()): string {
  const p = (x: number) => String(x).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** What a session needs from its desk. */
export interface PlanOwner {
  /** The person's initials for a stamp, a comment, a reply (Einstellungen → Benutzerdefiniert); '' when none are set. */
  initials(): string;
  /** Tell `l` when the initials may have changed (the desk's store); without it they are read when asked. */
  subscribe?(l: () => void): () => void;
  /** The PDFs open beside this one (the desk's sessions, this one too), for „Vergleichen“; without it only this one. */
  documents?(): readonly PlanSession[];
  /** Open a PDF beside this one without showing it („PDF einfügen …“ of a file); without it a file cannot be inserted. */
  openBeside?(name: string, bytes: Uint8Array): PlanSession;
  /** Open a PDF with its markings and show it (the result of „Speichern als …“); without it the result is only downloaded. */
  openShown?(name: string, bytes: Uint8Array, markings: MarkingState): PlanSession;
  /**
   * The text recognition the host provides (PW15: the second file „PDF-Werkzeug mit Texterkennung“); without it the plan
   * view says in one line which file reads scans, and recognised text loaded from a marking file is still used.
   */
  recognition?(): TextRecognition | null;
  /** How a page is drawn for the recognition; without it the browser's canvas (`canvasPictures`). */
  pictures?(): PagePictures | null;
}

export class PlanSession {
  readonly id: string;
  readonly name: string;
  readonly bytes: Uint8Array;
  private state: PlanState;
  private readonly listeners = new Set<Listener>();
  private readonly owner: PlanOwner;
  private optional: OptionalContent | null = null;
  /** Each page's text, read once (by the search, by the comment view's text selection). */
  private readonly pageText = new Map<number, Promise<PageText>>();
  /** What pdf.js draws on each page, annotations' appearances included (`drawnTextOf`), read once for „Schwärzen“; `null`: not readable. */
  private readonly pageDrawn = new Map<number, Promise<{ drawn: DrawnText; look: PageLook } | null>>();
  /** The characters pdf.js reads on each page for codes its fonts do not map (pdf-aendern's `unreadableChars`), read once; `null`: not readable. */
  private unmapped: Promise<ReadonlyMap<number, string> | null> | null = null;
  /** Each page's vector model, read once. */
  private readonly modelReads = new Map<number, Promise<PageModel | null>>();
  private opening = false;
  /** Words for an error while opening (the layout's voice); set by the first part that shows the session. */
  words: { error: (reason: string) => string; timeout: (seconds: number) => string } = {
    error: (r) => r,
    timeout: (s) => `${s} s`,
  };

  constructor(id: string, name: string, bytes: Uint8Array, owner: PlanOwner, markings: MarkingState = EMPTY_MARKINGS) {
    this.id = id;
    this.name = name;
    this.bytes = bytes;
    this.owner = owner;
    this.state = {
      doc: null,
      error: null,
      attempt: 0,
      page: 1,
      pages: 0,
      models: {},
      zoom: 0.5,
      zoomSet: false,
      mode: 'ansehen',
      tool: 'auswahl',
      shape: 'polygon',
      circleBy: 'zwei-punkte',
      stampWord: STAMP_WORDS[0],
      symbol: COUNT_SYMBOLS[0],
      snapOn: true,
      selected: null,
      selectedComment: null,
      selectedRegion: null,
      pointer: null,
      commentFilter: 'alle',
      pageTexts: {},
      draft: NO_DRAFT,
      history: startHistory(markings),
      hiddenLayers: [],
      pdfLayers: null,
      layerVersion: 0,
      bookmarks: null,
      filter: { layer: null },
      filterOpen: false,
      markingsView: 'liste',
      groupBy: 'betreff',
      toolHeight: null,
      toolColour: null,
      sumOf: null,
      search: { query: '', hits: [], reading: false, noText: false, current: null },
      hint: null,
      activeTool: null,
      compare: null,
      foreign: null,
      burnIn: false,
      writingPdf: false,
      pageSelection: [],
      pageCursor: null,
      writingPages: false,
      pagesSaved: null,
      naming: null,
      redact: REDACT_START,
      symbolSearch: null,
      room: null,
      recognition: RECOGNITION_START,
    };
  }

  /* ---------- the store ---------- */

  get(): PlanState {
    return this.state;
  }

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  set(patch: Partial<PlanState>): void {
    const before = this.state.history.present.recognised;
    let next = { ...this.state, ...patch };
    // the recognised text changed (a reading, a correction, „verwerfen“, undo, a loaded file): the pages' readable text
    // is read again where it changed (PW15)
    const after = next.history.present.recognised;
    const changed = after !== before ? recognisedChanged(before, after) : [];
    if (changed.length > 0) {
      const pageTexts = { ...next.pageTexts };
      for (const p of changed) delete pageTexts[p];
      next = { ...next, pageTexts };
    }
    // „Abzug“ holds only while its area is chosen on the page shown (another choice, another page, undo)
    this.state = next.tool === 'abzug' && !deductionArea(next) ? { ...next, tool: 'auswahl', draft: NO_DRAFT } : next;
    for (const l of this.listeners) l();
    if (changed.length > 0) {
      if (this.state.mode === 'kommentieren' && changed.includes(this.state.page)) this.readPageText(this.state.page);
      if (this.state.search.query.trim() !== '') void this.search(this.state.search.query);
    }
  }

  /** The markings and calibrations now. */
  get markings(): MarkingState {
    return this.state.history.present;
  }

  /** The OptionalContentConfig the page is drawn with (`null`: the PDF has no layers). */
  get optionalContent(): unknown {
    return this.optional;
  }

  initials(): string {
    return this.owner.initials().trim();
  }

  /** Listen to the owner (the initials), for `useInitialsOf`. */
  subscribeOwner = (l: Listener): (() => void) => (this.owner.subscribe ? this.owner.subscribe(l) : () => undefined);

  /* ---------- opening ---------- */

  /** Open the PDF (once; again after a failure with `retry`), then read its layers and outline. */
  open(): void {
    if (this.opening || this.state.doc) return;
    this.opening = true;
    this.set({ error: null });
    openPdf(this.bytes).then(
      (doc) => {
        this.opening = false;
        this.set({ doc, pages: doc.numPages, page: Math.min(this.state.page, doc.numPages) || 1 });
        void this.readLayers(doc);
        void this.readBookmarks(doc);
        void this.readForeign(doc);
        this.model(this.state.page);
        if (this.state.mode === 'kommentieren') this.readPageText(this.state.page);
      },
      (e: unknown) => {
        this.opening = false;
        this.set({ error: this.words.error(pdfReason(e, this.words.timeout)) });
      },
    );
  }

  retry(): void {
    this.set({ attempt: this.state.attempt + 1 });
    this.open();
  }

  /** Read the vector model of `page` (once). */
  model(page: number): void {
    void this.modelOf(page);
  }

  /** The vector model of `page`, read once (`null` when it has none: the reason is in `models`). */
  modelOf(page: number): Promise<PageModel | null> {
    const known = this.modelReads.get(page);
    if (known) return known;
    const there = this.state.models[page];
    if (there !== undefined && there !== null) return Promise.resolve(typeof there === 'object' ? there : null);
    const read = (async () => {
      if (this.state.models[page] === undefined) this.set({ models: { ...this.state.models, [page]: null } });
      const r = await planView(this.bytes, page);
      this.set({ models: { ...this.state.models, [page]: r.ok ? r.ergebnis : r.fehler } });
      return r.ok ? r.ergebnis : null;
    })();
    this.modelReads.set(page, read);
    return read;
  }

  /** The model of the page on screen, when it is there. */
  modelNow(): PageModel | null {
    const m = this.state.models[this.state.page];
    return m && typeof m === 'object' ? m : null;
  }

  private async readLayers(doc: PDFDocumentProxy): Promise<void> {
    const extra = doc as unknown as PdfExtras;
    try {
      const config = extra.getOptionalContentConfig ? await extra.getOptionalContentConfig() : null;
      const layers: PdfLayer[] = [];
      if (config) for (const [id, g] of config) layers.push({ id, name: g.name || id, visible: g.visible !== false });
      this.optional = layers.length > 0 ? config : null;
      this.set({ pdfLayers: layers });
    } catch {
      this.set({ pdfLayers: [] });
    }
  }

  private async readBookmarks(doc: PDFDocumentProxy): Promise<void> {
    const extra = doc as unknown as PdfExtras;
    const walk = (list: unknown[]): PlanBookmark[] =>
      list.map((x) => {
        const o = x as { title?: string; dest?: unknown; items?: unknown[] };
        return { title: o.title ?? '', dest: o.dest ?? null, items: walk(o.items ?? []) };
      });
    try {
      const outline = extra.getOutline ? await extra.getOutline() : null;
      this.set({ bookmarks: walk(outline ?? []) });
    } catch {
      this.set({ bookmarks: [] });
    }
  }

  /**
   * The PDF's own annotations, every page's from pdf.js's `getAnnotations` (the reader that shows the page; nothing is
   * written). Only when there are some, the library reads their names (`NM`, which pdf.js does not hand out), so the
   * tool knows the ones it wrote itself; it is loaded then, not before.
   */
  private async readForeign(doc: PDFDocumentProxy): Promise<void> {
    const pages: { page: number; annotations: unknown[] }[] = [];
    try {
      for (let i = 1; i <= doc.numPages; i += 1) {
        const page = (await doc.getPage(i)) as unknown as { getAnnotations?: () => Promise<unknown[]> };
        pages.push({ page: i, annotations: page.getAnnotations ? await page.getAnnotations() : [] });
      }
    } catch {
      // a page whose annotations cannot be read: the others are shown
    }
    let names = new Map<string, string>();
    if (pages.some((p) => p.annotations.length > 0)) {
      try {
        const { annotationNames } = await import('@lv-studio/pdf-aendern');
        names = await annotationNames(this.bytes);
      } catch {
        // without names every annotation counts as foreign; nothing is lost
      }
    }
    this.set({ foreign: readForeign(pages, names) });
  }

  /**
   * Take a foreign annotation over (`takeOverForeign` in plaene): an own comment or marking, editable, chosen, saved
   * in the marking file with where it came from (one undo step). A measurement takes its value from our calibration.
   */
  takeOver(foreignId: string): void {
    const f = this.state.foreign?.items.find((x) => x.id === foreignId);
    if (!f) return;
    const t = takeOverForeign(f, this.markings, foreignWindow(f.art) === 'kommentare' ? commentId() : markingId(), today());
    if (t.kind === 'kommentar') {
      this.applyComments((cs) => [...cs, t.comment]);
      this.selectComment(t.comment.id);
    } else {
      this.add(t.markup);
      if (t.markup.seite !== this.state.page) this.goPage(t.markup.seite);
    }
  }

  /** The page a bookmark points to, or `null` when it points to none of this PDF. */
  async bookmarkPage(b: PlanBookmark): Promise<number | null> {
    const doc = this.state.doc as unknown as PdfExtras | null;
    if (!doc) return null;
    try {
      const dest = typeof b.dest === 'string' ? ((await doc.getDestination?.(b.dest)) ?? null) : b.dest;
      if (!Array.isArray(dest) || dest.length === 0) return null;
      const ref = dest[0];
      const index = typeof ref === 'number' ? ref : doc.getPageIndex ? await doc.getPageIndex(ref) : null;
      return index === null || index < 0 || index >= this.state.pages ? null : index + 1;
    } catch {
      return null;
    }
  }

  /* ---------- the view ---------- */

  /** Show another page; an open count is finished first (its marks belong to the page they were set on). */
  goPage(page: number): void {
    const p = Math.max(1, Math.min(this.state.pages || 1, page));
    if (p === this.state.page) return;
    this.endDraft();
    // a comparison stays shown; points of an alignment begun on the page before are dropped
    const compare = this.state.compare ? { ...this.state.compare, step: 'ansehen' as const, picks: [] } : null;
    // a field's first corner belongs to the page it was set on
    const naming = this.state.naming?.corner ? { ...this.state.naming, corner: null } : this.state.naming;
    // so does the first corner of a symbol's frame; the proposals stay (they name their pages)
    const symbolSearch = this.state.symbolSearch?.corner ? { ...this.state.symbolSearch, corner: null } : this.state.symbolSearch;
    // a room's proposal belongs to the page it was found on: it goes, the settings stay
    const room = this.state.room ? { ...this.state.room, klick: null, ergebnis: null, suchen: false, abzuege: {} } : null;
    if (room) this.roomRun += 1;
    this.set({ page: p, hint: null, selectedRegion: null, pointer: null, compare, naming, symbolSearch, room });
    this.model(p);
    if (this.state.mode === 'kommentieren') this.readPageText(p);
  }

  /** A zoom set by hand (within the tiers' range). */
  setZoom(zoom: number): void {
    this.set({ zoom: clampZoom(zoom), zoomSet: true });
  }

  /** The page fitted into the window (the canvas measures it); it keeps fitting until a zoom is set by hand. */
  fitZoom(zoom: number): void {
    const z = clampZoom(zoom);
    if (z !== this.state.zoom || this.state.zoomSet) this.set({ zoom: z, zoomSet: false });
  }

  /** The mode; a tool the new mode does not offer gives way to „Auswählen“. */
  setMode(mode: PlanMode): void {
    const offered = MODE_TOOLS[mode].flat().includes(this.state.tool);
    if (!offered) {
      this.endDraft();
      this.endSymbolSearch();
      this.endRoom();
    }
    this.set({ mode, ...(offered ? {} : { tool: 'auswahl' as const, activeTool: null }) });
    if (mode === 'kommentieren') this.readPageText(this.state.page);
  }

  /**
   * The tool; its mode follows (a measuring tool switches to „Messen“). A tool of the Werkzeugkasten chosen before is let
   * go. „Schwärzen“ cannot be chosen while it is not released (`redactionReleased`): nothing changes.
   */
  setTool(tool: PlanTool): void {
    if (tool === 'schwaerzen' && !redactionReleased()) return;
    const mode = MODE_TOOLS[this.state.mode].flat().includes(tool) ? this.state.mode : (PLAN_MODES.find((m) => MODE_TOOLS[m].flat().includes(tool)) ?? this.state.mode);
    this.endDraft();
    // „Gleiche finden“ belongs to „Zählen“: another tool closes it, its proposals unconfirmed
    if (tool !== 'zaehlen') this.endSymbolSearch();
    // „Raum per Klick“ is a form of „Fläche“: another tool closes it (its proposal not taken) and draws as a polygon;
    // „Fläche“ chosen again comes back in it
    if (tool !== 'flaeche') {
      if (this.state.shape === 'raum') this.areaByRoom = true;
      this.endRoom();
    }
    const shape = tool !== 'flaeche' ? (this.state.shape === 'raum' ? ('polygon' as const) : this.state.shape) : this.areaByRoom ? ('raum' as const) : this.state.shape;
    if (tool === 'flaeche') this.areaByRoom = false;
    this.set({ tool, mode, hint: null, activeTool: null, shape, ...(tool === 'flaeche' && shape === 'raum' && !this.state.room ? { room: this.roomStart() } : {}) });
    if (mode === 'kommentieren') this.readPageText(this.state.page);
  }

  /**
   * How an area (a perimeter, a cloud, a deduction) is drawn: corner by corner, by two corners, or — an area only — by a
   * click into a room (PW14), which opens „Raum per Klick“; another form closes it, its proposal not taken.
   */
  setShape(shape: PlanShape): void {
    if (shape === 'raum' && this.state.tool !== 'flaeche') return;
    this.areaByRoom = false;
    if (shape === this.state.shape) return;
    if (shape !== 'raum') this.endRoom();
    this.set({ shape, draft: NO_DRAFT, ...(shape === 'raum' ? { room: this.roomStart(), hint: null } : {}) });
  }

  /**
   * Choose a tool of the Werkzeugkasten (or none): the drawing tool of its kind, with its symbol, and the next
   * markings drawn get its presets (`applyTool`) until another tool is chosen.
   */
  chooseTool(tool: MarkupTool | null): void {
    if (!tool) {
      if (this.state.activeTool) this.set({ activeTool: null });
      return;
    }
    this.setTool(tool.art as PlanTool);
    this.set({ activeTool: tool, ...(tool.art === 'zaehlen' && tool.symbol ? { symbol: tool.symbol } : {}) });
  }

  select(id: string | null): void {
    if (id === this.state.selected && (id === null || this.state.selectedComment === null)) return;
    const m = id ? this.markings.markups.find((x) => x.id === id) : null;
    // A marking chosen in the list shows its page.
    if (m && m.seite !== this.state.page) this.goPage(m.seite);
    this.set({ selected: m ? m.id : null, ...(m ? { selectedComment: null, selectedRegion: null } : {}) });
  }

  selectedMarking(): Markup | null {
    const id = this.state.selected;
    return id ? (this.markings.markups.find((m) => m.id === id) ?? null) : null;
  }

  /* ---------- drawing ---------- */

  /** The marking kind the tool draws, or `null` (navigation, calibration, the comment tools). */
  kindOfTool(tool: PlanTool = this.state.tool): MarkupKind | null {
    return tool === 'auswahl' || tool === 'verschieben' || tool === 'zoom' || tool === 'kalibrieren' || tool === 'abzug' || tool === 'ausschnitt' || tool === 'schwaerzen' || commentKindOf(tool) !== null
      ? null
      : (tool as MarkupKind);
  }

  /**
   * A point set with the tool on the page (page units). A tool whose marking has a fixed number of
   * points finishes by itself (Länge 2, Winkel 3, Legende 2, Text and Stempel 1, Radius and Durchmesser 2
   * or 3 as `circleBy` says, a rectangle 2 with `view`, the page's view matrix, so its sides run parallel
   * to the screen). „Abzug“ draws like an area,
   * into the chosen one.
   */
  addPoint(p: Point, snap: SnapKind | null, view?: Matrix): void {
    const { tool, shape, draft } = this.state;
    if (tool === 'kalibrieren') {
      const points = draft.points.length >= 2 ? [p] : [...draft.points, p];
      this.set({ draft: { points, snaps: points.map((_, i) => (i === points.length - 1 ? snap : (draft.snaps[i] ?? null))) }, hint: null });
      return;
    }
    if (tool === 'ausschnitt') {
      const first = draft.points[0];
      if (first) this.createRegion(regionRect(first, p));
      else this.set({ draft: { points: [p], snaps: [snap] }, hint: null });
      return;
    }
    if (tool === 'schwaerzen') {
      const first = draft.points[0];
      if (!first) {
        this.set({ draft: { points: [p], snaps: [null] }, hint: null });
        return;
      }
      this.set({ draft: NO_DRAFT });
      this.addRedactionArea(this.state.page, markRect(first, p));
      return;
    }
    if (tool === 'abzug') {
      const points = [...draft.points, p];
      const snaps = [...draft.snaps, snap];
      if (shape === 'rechteck' && points.length === 2) this.createDeduction(rectangleCorners(points[0] as Point, p, view), [snaps[0] ?? null, null, snap, null], 'rechteck');
      else this.set({ draft: { points, snaps } });
      return;
    }
    const kind = this.kindOfTool(tool);
    if (!kind) return;
    const points = [...draft.points, p];
    const snaps = [...draft.snaps, snap];
    const rectangle = (kind === 'flaeche' || kind === 'umfang' || kind === 'wolke') && shape === 'rechteck';
    if (rectangle && points.length === 2) {
      const corners = rectangleCorners(points[0] as Point, p, view);
      this.create(kind, corners, [snaps[0] ?? null, null, snap, null], { form: 'rechteck' });
      return;
    }
    const circle = circlePoints(this.state.circleBy);
    const fixed: Partial<Record<MarkupKind, number>> = { strecke: 2, winkel: 3, legende: 2, text: 1, stempel: 1, radius: circle, durchmesser: circle };
    if (fixed[kind] === points.length) {
      this.create(kind, points, snaps);
      return;
    }
    this.set({ draft: { points, snaps } });
  }

  /** Take back the last point of the draft. */
  undoPoint(): void {
    const d = this.state.draft;
    if (d.points.length > 0) this.set({ draft: { points: d.points.slice(0, -1), snaps: d.snaps.slice(0, -1) } });
  }

  cancelDraft(): void {
    if (this.state.draft.points.length > 0) this.set({ draft: NO_DRAFT });
  }

  /** Finish the draft into a marking when it has enough points (Enter, double-click, „Fertig“). */
  finish(): void {
    const kind = this.kindOfTool();
    const { points, snaps } = this.state.draft;
    if (this.state.tool === 'abzug' && points.length >= 3) {
      this.createDeduction([...points], [...snaps], 'polygon');
      return;
    }
    if (!kind || points.length < MIN_POINTS[kind]) return;
    // a circle takes exactly the points of its way: two of three points are not a centre and a point
    if (isCircleKind(kind) && points.length !== circlePoints(this.state.circleBy)) return;
    this.create(kind, [...points], [...snaps], kind === 'flaeche' || kind === 'umfang' || kind === 'wolke' ? { form: 'polygon' } : {});
  }

  /** A count is finished when the tool or the page changes; any other draft is dropped. */
  private endDraft(): void {
    if (this.state.tool === 'zaehlen') this.finish();
    this.cancelDraft();
  }

  /**
   * A new marking from the draft, named by its kind and number, selected. A Länge, Polylinie, Umfang or Fläche gets the
   * height set at the tools (`toolHeight`, PF). With a tool of the Werkzeugkasten chosen for this kind, it gets the
   * tool's presets (a height of the tool's own wins); what could not be applied is said beside the plan.
   */
  private create(kind: MarkupKind, points: Point[], snaps: (SnapKind | null)[], extra: Partial<Markup> = {}): void {
    const { page, symbol, stampWord, selected, activeTool, toolHeight, toolColour } = this.state;
    const same = this.markings.markups.filter((m) => m.art === kind).length + 1;
    // A new marking goes to the layer of the one chosen before it, so a run of markings stays together.
    const layer = this.markings.markups.find((m) => m.id === selected)?.ebene;
    const m: Markup = {
      id: markingId(),
      seite: page,
      art: kind,
      punkte: points,
      fang: snaps,
      bezeichnung: `${KIND_WORD[kind]} ${same}`,
      notiz: '',
      ...(layer ? { ebene: layer } : {}),
      ...(kind === 'zaehlen' ? { symbol } : {}),
      ...(kind === 'stempel' ? { stempel: { wort: stampWord, kuerzel: this.initials().trim(), datum: today() } } : {}),
      ...(toolHeight !== null && takesHeight(kind) ? { hoehe: toolHeight } : {}),
      ...(toolColour ? { farbe: toolColour } : {}),
      ...extra,
    };
    this.set({ draft: NO_DRAFT });
    if (activeTool && activeTool.art === kind) {
      const applied = applyTool(m, activeTool, this.columns);
      this.add(applied.markup);
      if (applied.missed.length > 0) this.set({ hint: applied.missed.join(' ') });
      return;
    }
    this.add(m);
  }

  /** A new deduction from the draft in the chosen area (one undo step); the area stays chosen, the tool stays „Abzug“. */
  private createDeduction(points: Point[], snaps: (SnapKind | null)[], form: MarkupForm): void {
    const area = deductionArea(this.state);
    this.set({ draft: NO_DRAFT });
    if (!area) return;
    this.change(area.id, (m) => addDeduction(m, { id: deductionId(), punkte: points, fang: snaps, form, modus: 'abziehen' }));
  }

  /** Switch a deduction of area `areaId` between „abziehen“ and „übermessen“ (one undo step). */
  setDeductionMode(areaId: string, id: string, modus: DeductionMode): void {
    const d = this.markings.markups.find((m) => m.id === areaId)?.abzuege?.find((x) => x.id === id);
    if (!d || (d.modus ?? 'abziehen') === modus) return;
    this.change(areaId, (m) => changeDeduction(m, id, (x) => ({ ...x, modus })));
  }

  /** Remove a deduction of area `areaId` (undo brings it back). */
  removeDeduction(areaId: string, id: string): void {
    this.change(areaId, (m) => removeDeduction(m, id));
  }

  /**
   * Set the height (Länge, Polylinie, Umfang, Fläche) of marking `id` in metres, or take it away (`null`:
   * the field was emptied or holds no number). A run of typing in the field is one undo step.
   */
  setMeasure(id: string, value: number | null): void {
    const m = this.markings.markups.find((x) => x.id === id);
    if (!m || withMeasure(m, value) === m) return;
    this.change(id, (x) => withMeasure(x, value), `${id}:mass`);
  }

  /**
   * The height at the tools (PF): every following Länge, Polylinie, Umfang and Fläche gets it until it changes; `null`
   * takes it away (a field emptied, or no number). The markings drawn before keep theirs.
   */
  setToolHeight(value: number | null): void {
    const v = value !== null && Number.isFinite(value) ? value : null;
    if (v !== this.state.toolHeight) this.set({ toolHeight: v });
  }

  /** The colour at the tools (PF, finding 9): every following marking gets it until it changes; `null`: the layout's colour. */
  setToolColour(colour: MarkColour | null): void {
    if (colour !== this.state.toolColour) this.set({ toolColour: colour });
  }

  /** Marking `id`'s own colour from the palette, or (`null`) the layout's colour of markings; one undo step. */
  setColour(id: string, colour: MarkColour | null): void {
    const m = this.markings.markups.find((x) => x.id === id);
    if (!m || (m.farbe ?? null) === colour) return;
    this.change(id, (x) => {
      if (colour) return { ...x, farbe: colour };
      const { farbe: _, ...without } = x;
      return without;
    });
  }

  /** Which quantity of marking `id` counts (Länge or Wandfläche; Fläche or Volumen); one undo step. */
  setQuantity(id: string, choice: QuantityChoice): void {
    const m = this.markings.markups.find((x) => x.id === id);
    if (!m || withQuantity(m, choice) === m) return;
    this.change(id, (x) => withQuantity(x, choice));
  }

  /* ---------- the planner's own columns, with the same undo ---------- */

  /** The columns now, in their order. */
  get columns(): readonly MarkupColumn[] {
    return this.state.history.present.columns ?? [];
  }

  /** A new column of `kind` at the end, named „Zahl 1“, „Formel 2“ …; its id. */
  addColumn(kind: ColumnKind): string {
    const id = columnId();
    const name = freeColumnName(this.columns, COLUMN_KIND_WORD[kind]);
    this.apply((s) => addColumn(s, { id, name, art: kind, ...(kind === 'auswahl' ? { optionen: [] } : {}), ...(kind === 'formel' ? { formel: '' } : {}) }));
    return id;
  }

  /** Rename column `id` (the formulas naming it follow); a name that cannot be changes nothing. A run of typing is one undo step. */
  renameColumn(id: string, name: string): void {
    this.apply((s) => renameColumn(s, id, name), `spalte:${id}:name`);
  }

  /** Change column `id`'s options, formula or unit; a run of typing in one field is one undo step. */
  changeColumn(id: string, change: Pick<MarkupColumn, 'optionen' | 'formel' | 'einheit'>): void {
    this.apply((s) => changeColumn(s, id, change), `spalte:${id}:${Object.keys(change).join(',')}`);
  }

  /** Move column `id` one place left or right. */
  moveColumn(id: string, by: -1 | 1): void {
    this.apply((s) => moveColumn(s, id, by));
  }

  /** Remove column `id` with its values (undo brings both back); a sum of it falls back to the quantity. */
  removeColumn(id: string): void {
    this.apply((s) => removeColumn(s, id));
    if (this.state.sumOf === id) this.set({ sumOf: null });
  }

  /** Set marking `markupId`'s value of column `id`, or take it away (`null`, or an empty text); a run of typing is one undo step. */
  setValue(markupId: string, id: string, value: ColumnValue | null): void {
    const m = this.markings.markups.find((x) => x.id === markupId);
    if (!m || withValue(m, id, value) === m) return;
    this.change(markupId, (x) => withValue(x, id, value), `${markupId}:wert:${id}`);
  }

  /* ---------- calibration ---------- */

  /** What „Maßstab kalibrieren“ calibrates now: the chosen region of the page shown, or (`null`) the page. */
  calibrationTarget(): Region | null {
    const id = this.state.selectedRegion;
    return (id && this.regions.find((r) => r.id === id && r.seite === this.state.page)) || null;
  }

  /** Calibrate the page — or the chosen region (`calibrationTarget`) — on the draft's two points and the known distance (metres, as typed). */
  calibrateOnPoints(metres: number | null, noCount: string): void {
    const model = this.modelNow();
    const [a, b] = this.state.draft.points;
    if (!model || !a || !b) return;
    if (metres === null || !(metres > 0)) {
      this.set({ hint: noCount });
      return;
    }
    const r = calibrateTwoPoints(model, a, b, metres);
    if (!r.ok) {
      this.set({ hint: r.fehler });
      return;
    }
    if (!this.calibrate(r.ergebnis)) return;
    this.set({ draft: NO_DRAFT, hint: null });
  }

  /** Calibrate the page — or the chosen region (`calibrationTarget`), or region `regionId` — by a declared scale 1:n. */
  calibrateByScale(n: number | null, noCount: string, regionId?: string): void {
    const model = this.modelNow();
    if (!model) return;
    if (n === null || !(n > 0)) {
      this.set({ hint: noCount });
      return;
    }
    const r = calibrateScale(model, n);
    if (!r.ok) {
      this.set({ hint: r.fehler });
      return;
    }
    if (this.calibrate(confirmCalibration(r.ergebnis), regionId)) this.set({ hint: null });
  }

  /** The calibration onto its target (one undo step); a region that refuses it says why. */
  private calibrate(cal: Calibration, regionId?: string): boolean {
    const target = regionId ?? this.calibrationTarget()?.id;
    if (target) return this.applyRegion((s) => calibrateRegion(s, target, cal));
    this.apply((s) => withCalibration(s, this.state.page, cal));
    return true;
  }

  /* ---------- regions (Ausschnitte) with a scale of their own, with the same undo ---------- */

  /** The regions now, of every page. */
  get regions(): readonly Region[] {
    return regionsOf(this.state.history.present);
  }

  /** A change of the regions (one undo step; `merge`: a drag is one step). Refused: nothing changes and the reason is said beside the plan. */
  private applyRegion(change: (s: MarkingState) => RegionChange, merge?: string): boolean {
    const r = change(this.state.history.present);
    if (!r.ok) {
      this.set({ hint: r.reason });
      return false;
    }
    this.apply(() => r.state, merge);
    // a refusal said during a drag no longer holds once a step goes through
    if (this.state.hint) this.set({ hint: null });
    return true;
  }

  /** A new region on the page shown, named „Ausschnitt n“, chosen; one overlapping another or without area is refused, with the reason. */
  private createRegion(rect: PageRect): void {
    const { page } = this.state;
    const id = regionId();
    this.set({ draft: NO_DRAFT });
    if (this.applyRegion((s) => addRegion(s, { id, seite: page, name: freeRegionName(regionsOf(s), page), rechteck: rect }))) this.selectRegion(id);
  }

  /** Choose a region (or none); one choice at a time, so a marking and a comment are let go. */
  selectRegion(id: string | null): void {
    const r = id ? this.regions.find((x) => x.id === id) : null;
    if (r && r.seite !== this.state.page) this.goPage(r.seite);
    if ((r?.id ?? null) === this.state.selectedRegion && (!r || (this.state.selected === null && this.state.selectedComment === null))) return;
    this.set({ selectedRegion: r ? r.id : null, ...(r ? { selected: null, selectedComment: null } : {}) });
  }

  selectedRegionNow(): Region | null {
    const id = this.state.selectedRegion;
    return id ? (this.regions.find((r) => r.id === id) ?? null) : null;
  }

  /** Move or resize region `id` to `rect` (`merge`: a drag is one undo step); refused when it would overlap another or have no area. */
  placeRegion(id: string, rect: PageRect, merge?: string): boolean {
    return this.applyRegion((s) => placeRegion(s, id, rect), merge);
  }

  /** Rename region `id`; a name that cannot be is refused with the reason (returned, nothing changes). A run of typing is one undo step. */
  renameRegion(id: string, name: string): string | null {
    const r = renameRegion(this.state.history.present, id, name);
    if (!r.ok) return r.reason;
    this.apply(() => r.state, `ausschnitt:${id}:name`);
    return null;
  }

  /** Delete region `id` (undo brings it back); its markings take the page's scale again. */
  removeRegion(id: string): void {
    this.apply((s) => removeRegion(s, id));
  }

  /** The pointer is over the plan in region `region` (`null`: outside every region) or, with `undefined`, off the plan; set only when it changes. */
  pointerOver(region: string | null | undefined): void {
    const now = this.state.pointer;
    if (region === undefined ? now === null : now !== null && now.region === region) return;
    this.set({ pointer: region === undefined ? null : { region } });
  }

  /** A sentence beside the plan (or none). */
  say(hint: string | null): void {
    this.set({ hint });
  }

  /* ---------- „Vergleichen“: a second page over the page shown (PW7) ---------- */

  /** The PDFs open now (the desk's), this one among them. */
  documents(): readonly PlanSession[] {
    return this.owner.documents?.() ?? [this];
  }

  /** The comparison of the page shown (from the marking state), or `null`. */
  comparisonNow(): PageComparison | null {
    return comparisonOn(this.markings, this.state.page);
  }

  /** The open PDF a comparison names (this one for one of its own pages), or `null` while that PDF is not open. */
  compareDocument(pair: PageComparison | null = this.comparisonNow()): PlanSession | null {
    if (!pair) return null;
    if (pair.dokument === this.name) return this;
    return this.documents().find((s) => s.name === pair.dokument) ?? null;
  }

  /** Show „Vergleichen“ (the page's remembered comparison, or the choice of a second page). */
  startCompare(): void {
    if (this.state.compare) return;
    this.endDraft();
    this.set({ compare: COMPARE_START, hint: null });
  }

  /** Close „Vergleichen“; the page's comparison stays remembered (in the marking file too). */
  endCompare(): void {
    if (this.state.compare) this.set({ compare: null, hint: null });
  }

  /**
   * Compare the page shown with page `page` of `doc` (one undo step). Pages of the same size are aligned by their
   * boxes; another size starts the alignment by points. The role (which is new) of a comparison before stays.
   */
  async chooseCompare(doc: PlanSession, page: number): Promise<PageComparison['wie']> {
    const at = this.state.page;
    const before = comparisonOn(this.markings, at);
    const [hier, dort] = await Promise.all([this.modelOf(at), doc.modelOf(page)]);
    const same = hier && dort ? sameSizeAlignment(hier.sichtbar, dort.sichtbar) : null;
    const pair: PageComparison = {
      id: before?.id ?? comparisonId(),
      seite: at,
      dokument: doc.name,
      andereSeite: page,
      offen: before?.offen ?? 'neu',
      ausrichtung: same ?? IDENTITY_SIMILARITY,
      wie: same ? 'gleiche-groesse' : 'ohne',
    };
    this.apply((s) => withComparison(s, pair));
    if (this.state.page === at) this.set({ compare: { ...(this.state.compare ?? COMPARE_START), step: same ? 'ansehen' : 'ausrichten', picks: [] }, hint: null });
    return pair.wie;
  }

  /** Swap which of the two pages is the new state (one undo step); points of an alignment begun are dropped. */
  swapCompareRoles(): void {
    const pair = this.comparisonNow();
    if (!pair) return;
    this.apply((s) => withComparison(s, { ...pair, offen: otherRole(pair) }));
    if (this.state.compare) this.set({ compare: { ...this.state.compare, picks: [] } });
  }

  /** Forget the comparison of the page shown (undo brings it back); „Vergleichen“ stays to choose another page. */
  removeCompare(): void {
    if (!this.comparisonNow()) return;
    this.apply((s) => withoutComparison(s, this.state.page));
    if (this.state.compare) this.set({ compare: { ...this.state.compare, step: 'ansehen', picks: [] }, hint: null });
  }

  /** Both pages or one alone. */
  setCompareShow(show: CompareShow): void {
    if (this.state.compare && this.state.compare.show !== show) this.set({ compare: { ...this.state.compare, show } });
  }

  /** The canvas tells what it could draw of the comparison (set only when it changes). */
  compareDrawn(drawn: CompareDrawn): void {
    if (this.state.compare && this.state.compare.drawn !== drawn) this.set({ compare: { ...this.state.compare, drawn } });
  }

  /** How strongly the second page is drawn (0.1…1). */
  setCompareOpacity(opacity: number): void {
    const o = Math.max(0.1, Math.min(1, opacity));
    if (this.state.compare && this.state.compare.opacity !== o) this.set({ compare: { ...this.state.compare, opacity: o } });
  }

  /** Begin aligning by points (the page needs a comparison). */
  startAlign(): void {
    if (this.state.compare && this.comparisonNow()) this.set({ compare: { ...this.state.compare, step: 'ausrichten', picks: [] }, hint: null });
  }

  /** Stop aligning; the alignment stays as it was. */
  cancelAlign(): void {
    if (this.state.compare?.step === 'ausrichten') this.set({ compare: { ...this.state.compare, step: 'ansehen', picks: [] }, hint: null });
  }

  /** The point expected next while aligning (each pair first in the old plan, then in the new one), or `null`. */
  compareNext(): CompareNext | null {
    const view = this.state.compare;
    const pair = this.comparisonNow();
    if (view?.step !== 'ausrichten' || !pair) return null;
    const last = view.picks.at(-1);
    const fresh = !last || (last.hier !== null && last.dort !== null);
    const number = fresh ? view.picks.length + 1 : view.picks.length;
    if (number > MAX_PAIRS) return null;
    const oldPage = pair.offen === 'alt' ? 'hier' : 'dort';
    const role: CompareRole = !fresh && last && last[oldPage] !== null ? 'neu' : 'alt';
    return { number, role, page: role === pair.offen ? 'hier' : 'dort' };
  }

  /** The pairs complete so far. */
  comparePairs(): { hier: Point; dort: Point }[] {
    return (this.state.compare?.picks ?? []).flatMap((x) => (x.hier && x.dort ? [{ hier: x.hier, dort: x.dort }] : []));
  }

  /**
   * A point of the alignment, in the units of the page `compareNext()` names (the part turns a click on the second
   * page back through the alignment so far). The third pair aligns at once: its result, else `null`.
   */
  comparePick(p: Point): AlignResult | null {
    const next = this.compareNext();
    const view = this.state.compare;
    if (!next || !view) return null;
    const picks = [...view.picks];
    const fresh = picks.length < next.number;
    const current: ComparePick = fresh ? { hier: null, dort: null } : { ...(picks[picks.length - 1] as ComparePick) };
    current[next.page] = p;
    if (fresh) picks.push(current);
    else picks[picks.length - 1] = current;
    this.set({ compare: { ...view, picks }, hint: null });
    return this.comparePairs().length === MAX_PAIRS ? this.align() : null;
  }

  /** Take the last point of the alignment back (the point in the new plan before the one in the old). */
  undoComparePick(): void {
    const view = this.state.compare;
    const pair = this.comparisonNow();
    const last = view?.picks.at(-1);
    if (!view || !pair || !last) return;
    const newPage = pair.offen === 'neu' ? 'hier' : 'dort';
    const rest = view.picks.slice(0, -1);
    const kept: ComparePick = { ...last, [newPage]: null };
    const picks = last[newPage] !== null && (kept.hier !== null || kept.dort !== null) ? [...rest, kept] : rest;
    this.set({ compare: { ...view, picks }, hint: null });
  }

  /** Align by the pairs complete so far (two or three): one undo step. Refused: nothing changes and the reason stands beside the plan. */
  align(): AlignResult {
    const view = this.state.compare;
    const pair = this.comparisonNow();
    const pairs = this.comparePairs();
    const r = alignByPoints(pairs);
    if (!pair || !view) return r.ok ? { ok: false, reason: '' } : r;
    if (!r.ok) {
      this.set({ hint: r.reason });
      return r;
    }
    this.apply((s) => withComparison(s, { ...pair, ausrichtung: r.transform, wie: 'punkte', paare: pairs }));
    this.set({ compare: { ...view, step: 'ansehen', picks: [] } });
    return r;
  }

  /* ---------- the markings, with undo ---------- */

  /** A change of the markings (one undo step; `merge`: a run of edits of one thing is one step). */
  apply(change: (s: MarkingState) => MarkingState, merge?: string): void {
    const history = record(this.state.history, change(this.state.history.present), merge);
    if (history !== this.state.history) this.set({ history, ...this.keepSelection(history.present) });
  }

  /** Change one marking. */
  change(id: string, change: (m: Markup) => Markup, merge?: string): void {
    this.apply((s) => ({ ...s, markups: s.markups.map((m) => (m.id === id ? change(m) : m)) }), merge);
  }

  /** Add a marking and select it. */
  add(m: Markup): void {
    this.apply((s) => ({ ...s, markups: [...s.markups, m] }));
    this.set({ selected: m.id, selectedRegion: null });
  }

  /** Remove a marking (undo brings it back). */
  remove(id: string): void {
    this.apply((s) => ({ ...s, markups: s.markups.filter((m) => m.id !== id) }));
  }

  undo(): void {
    if (!canUndo(this.state.history)) return;
    const history = undo(this.state.history);
    this.set({ history, ...this.keepSelection(history.present) });
  }

  redo(): void {
    if (!canRedo(this.state.history)) return;
    const history = redo(this.state.history);
    this.set({ history, ...this.keepSelection(history.present) });
  }

  /** Replace all markings and comments (a loaded file): one undo step, and the loaded state counts as saved. The working copy of the pages stays. */
  replace(state: MarkingState): void {
    const plan = this.state.history.present.pagePlan;
    const history = markSaved(record(this.state.history, plan ? { ...state, pagePlan: plan } : state));
    this.set({ history, selected: null, selectedComment: null, selectedRegion: null });
  }

  /** The present state was written to a file. */
  saved(): void {
    this.set({ history: markSaved(this.state.history) });
  }

  unsaved(): boolean {
    return isUnsaved(this.state.history);
  }

  private keepSelection(s: MarkingState): Partial<PlanState> {
    const id = this.state.selected;
    const c = this.state.selectedComment;
    const r = this.state.selectedRegion;
    // the pages chosen in the working copy: those still there (undo and redo change its length)
    const length = planOf(s, this.id, this.state.pages).length;
    const pages = this.state.pageSelection.filter((i) => i < length);
    const cursor = this.state.pageCursor;
    return {
      ...(id && !s.markups.some((m) => m.id === id) ? { selected: null } : {}),
      ...(c && !s.comments.some((x) => x.id === c) ? { selectedComment: null } : {}),
      ...(r && !regionsOf(s).some((x) => x.id === r) ? { selectedRegion: null } : {}),
      ...(pages.length !== this.state.pageSelection.length ? { pageSelection: pages } : {}),
      ...(cursor !== null && cursor >= length ? { pageCursor: length > 0 ? length - 1 : null } : {}),
    };
  }

  /* ---------- „Seiten“: the working copy of the pages (PW10), with the same undo ---------- */

  /** The working copy now: the pages the new PDF will have (the PDF's own pages while nothing was changed). */
  get pagePlan(): PagePlan {
    return planOf(this.state.history.present, this.id, this.state.pages);
  }

  /** The working copy as `plan` (one undo step), and the pages chosen afterwards. */
  private applyPlan(plan: PagePlan, chosen: readonly number[], cursor: number | null = chosen.at(-1) ?? null): void {
    if (!this.state.doc) return;
    this.apply((s) => withPagePlan(s, plan, this.id, this.state.pages));
    this.set({ pageSelection: cleanPositions(plan, chosen), pageCursor: cursor === null ? null : Math.min(cursor, plan.length - 1) });
  }

  /** Choose pages of the working copy (positions, 0-based); `cursor`: where the keys act from. */
  choosePages(positions: readonly number[], cursor: number | null = positions.at(-1) ?? null): void {
    const plan = this.pagePlan;
    this.set({ pageSelection: cleanPositions(plan, positions), pageCursor: cursor === null || plan.length === 0 ? null : Math.max(0, Math.min(plan.length - 1, cursor)) });
  }

  /** The chosen pages turned (90 right, -90 left). */
  turnPages(by: 90 | -90): void {
    const sel = this.state.pageSelection;
    if (sel.length > 0) this.applyPlan(rotatePages(this.pagePlan, sel, by), sel, this.state.pageCursor);
  }

  /** What stands on the chosen pages and goes with them when they are deleted (their own documents' markings). */
  leavingWithPages(positions: readonly number[] = this.state.pageSelection): OnPages {
    const plan = this.pagePlan;
    const sum: OnPages = { markups: 0, calibrations: 0, regions: 0, comments: 0, comparisons: 0 };
    for (const doc of new Set(plan.map((p) => p.doc))) {
      const state = this.sourceSession(doc)?.markings;
      const pages = pagesLeaving(plan, positions, doc);
      if (!state || pages.length === 0) continue;
      const on = itemsOnPages(state, pages);
      for (const k of Object.keys(sum) as (keyof OnPages)[]) sum[k] += on[k];
    }
    return sum;
  }

  /** The chosen pages out of the working copy (one undo step: undo brings them back, with what stands on them). */
  deletePages(): void {
    const sel = this.state.pageSelection;
    if (sel.length === 0) return;
    const plan = deletePages(this.pagePlan, sel);
    const next = Math.min(sel[0] as number, plan.length - 1);
    this.applyPlan(plan, next >= 0 ? [next] : [], next >= 0 ? next : null);
  }

  /** The chosen pages moved to stand before the page now at `before` (dragged). */
  movePagesTo(before: number, positions: readonly number[] = this.state.pageSelection): void {
    const r = movePages(this.pagePlan, positions, before);
    if (r.plan !== this.pagePlan) this.applyPlan(r.plan, r.moved);
  }

  /** The chosen pages one place earlier or later (Alt+arrow). */
  nudgePages(by: -1 | 1): void {
    const r = nudgePages(this.pagePlan, this.state.pageSelection, by);
    if (r.plan !== this.pagePlan) this.applyPlan(r.plan, r.moved, r.moved.at(by === -1 ? 0 : -1) ?? null);
  }

  /**
   * All pages of the open documents `ids`, one after the other, inserted before the page now at `before` (the end:
   * the plan's length; „zusammenführen“ is that): one undo step. A document not open yet (no pages known) is left
   * out; the ids inserted.
   */
  insertDocuments(ids: readonly string[], before: number): string[] {
    const ready = ids.filter((id) => (this.sourceSession(id)?.get().pages ?? 0) > 0);
    if (ready.length === 0) return [];
    const pages = ready.flatMap((id) => identityPlan(id, this.sourceSession(id)?.get().pages ?? 0));
    const at = Math.max(0, Math.min(this.pagePlan.length, before));
    this.applyPlan(
      insertPages(this.pagePlan, at, pages),
      pages.map((_, i) => at + i),
    );
    return ready;
  }

  /** The working copy back to the PDF's own pages (one undo step). */
  resetPages(): void {
    this.applyPlan(identityPlan(this.id, this.state.pages), []);
  }

  /** The open document `id`: this one or another of the desk. */
  sourceSession(id: string): PlanSession | null {
    if (id === this.id) return this;
    return this.owner.documents?.().find((s) => s.id === id) ?? null;
  }

  /** Open a PDF beside this one, to insert it; `null` when the host cannot. */
  openBeside(name: string, bytes: Uint8Array): PlanSession | null {
    return this.owner.openBeside?.(name, bytes) ?? null;
  }

  /** Open a written PDF with its markings and show it; `false` when the host cannot. */
  openShown(name: string, bytes: Uint8Array, markings: MarkingState): boolean {
    if (!this.owner.openShown) return false;
    this.owner.openShown(name, bytes, markings);
    return true;
  }

  /** The documents of a plan as sources of its markings (`planMarkings` in plaene). */
  planSources(plan: PagePlan = this.pagePlan): PlanSource[] {
    return [...new Set(plan.map((p) => p.doc))].map((id) => {
      const s = this.sourceSession(id);
      return { id, name: s?.name ?? id, state: s ? s.markings : null };
    });
  }

  /* ---------- „Seiten benennen“ (PW11): names from the title block, with the same undo ---------- */

  /** The names applied now, by page of this PDF. */
  get pageNames(): readonly PageName[] {
    return this.state.history.present.pageNames ?? [];
  }

  /** Open „Seiten benennen“: with a Plannummer and a Titel field the list (read at once), else the first field. */
  startNaming(): void {
    if (!this.state.doc) return;
    this.endDraft();
    const ready = fieldsReady(this.markings.nameFields);
    this.set({ naming: { ...NAMING_START, step: ready ? 'liste' : 'plannummer' }, hint: null });
    if (ready) void this.readNames();
  }

  /** Close „Seiten benennen“; the fields and the names applied stay. */
  endNaming(): void {
    if (this.state.naming) this.set({ naming: null });
  }

  /** Draw the three fields again, from the Plannummer on. */
  redrawNameFields(): void {
    if (this.state.naming) this.set({ naming: { ...this.state.naming, step: 'plannummer', corner: null } });
  }

  /** A corner of the field asked for (page units, on the page shown): the first is kept, the second gives the field. */
  async nameCorner(p: Point): Promise<void> {
    const n = this.state.naming;
    if (!n || n.step === 'liste') return;
    if (!n.corner) {
      this.set({ naming: { ...n, corner: p } });
      return;
    }
    await this.defineNameField(n.step, regionRect(n.corner, p));
  }

  /** Take back the first corner of the field being drawn. */
  cancelNameCorner(): void {
    const n = this.state.naming;
    if (n?.corner) this.set({ naming: { ...n, corner: null } });
  }

  /**
   * Field `kind` as `rect` on the page shown (one undo step), then the next field; after the Index the pages are read.
   * A rectangle without area (two clicks on one spot) is no field: its corner is let go and the field asked again.
   */
  async defineNameField(kind: NameFieldKind, rect: PageRect): Promise<boolean> {
    const page = this.state.page;
    const n = this.state.naming ?? NAMING_START;
    if (!fieldHasArea(rect)) {
      this.set({ naming: { ...n, corner: null } });
      return false;
    }
    const box = await this.pageBox(page);
    if (!box) return false;
    this.apply((s) => withNameField(s, kind, rect, page, box));
    const next: NamingView['step'] = kind === 'plannummer' ? 'titel' : kind === 'titel' ? 'index' : 'liste';
    this.set({ naming: { ...(this.state.naming ?? NAMING_START), step: next, corner: null } });
    if (next === 'liste') await this.readNames();
    return true;
  }

  /** No Index field (one taken away, as one undo step): on to the list. */
  async skipIndex(): Promise<void> {
    this.apply((s) => withoutNameField(s, 'index'));
    this.set({ naming: { ...(this.state.naming ?? NAMING_START), step: 'liste', corner: null } });
    await this.readNames();
  }

  /**
   * Read the fields on every page (pdf.js's text, read once per page) and propose the names (`proposeNames`). Pages
   * named before keep their names in the list unless `fresh` („Erneut lesen“): then the list is the reading alone.
   */
  async readNames(fresh = false): Promise<void> {
    const doc = this.state.doc;
    const n = this.state.naming;
    if (!doc || !n) return;
    if (!fieldsReady(this.markings.nameFields)) {
      this.set({ naming: { ...n, reading: false, rows: null } });
      return;
    }
    this.set({ naming: { ...n, reading: true } });
    // a scan's recognised text too (PW15): its row says „erkannt, nicht geprüft“ until the names are applied
    const texts = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => this.readableOf(doc, i + 1)));
    const pages: NamePage[] = texts.map((t) => ({ seite: t.page, box: t.box, runs: t.box ? fieldRunsOfPdfJs(t.items) : null, ...(t.erkannt ? { erkannt: true } : {}) }));
    const proposed = proposeNames(pages, this.markings.nameFields) ?? [];
    const now = this.state.naming;
    if (now) this.set({ naming: { ...now, step: 'liste', reading: false, rows: fresh ? proposed : rowsWithNames(proposed, this.markings.pageNames) } });
  }

  /** The planner changes a cell of the list (not yet applied, not in the undo history). */
  editNameRow(seite: number, field: NameFieldKind | 'name', value: string): void {
    const n = this.state.naming;
    if (!n?.rows) return;
    this.set({ naming: { ...n, rows: n.rows.map((r) => (r.seite === seite ? editNameRow(r, field, value) : r)) } });
  }

  /** „Übernehmen“: the list's names become the pages' names (one undo step); how many pages have one. */
  applyNames(): number {
    const rows = this.state.naming?.rows;
    if (!rows) return this.pageNames.length;
    this.apply((s) => withPageNames(s, namesFromRows(rows)));
    return this.pageNames.length;
  }

  /** „Namen entfernen“: no page has a name any more (one undo step); the fields stay. */
  removeNames(): void {
    this.apply((s) => withPageNames(s, []));
  }

  /** The box of page `page` (pdf.js's `view`), read with its text; `null` when the page cannot be read. */
  async pageBox(page: number): Promise<PageRect | null> {
    const doc = this.state.doc;
    return doc ? (await this.textOf(doc, page)).box : null;
  }

  /* ---------- the text comments, with the same undo ---------- */

  /** The comments now. */
  get comments(): readonly TextComment[] {
    return this.state.history.present.comments;
  }

  /** Change the list of comments (one undo step; `merge`: a run of edits of one thing is one step). */
  private applyComments(change: (cs: readonly TextComment[]) => readonly TextComment[], merge?: string): void {
    this.apply((s) => withComments(s, change(s.comments)), merge);
  }

  /** A new comment over selected text (Hervorheben, Unterstreichen, Durchstreichen) on the page shown, chosen. */
  addTextComment(kind: CommentKind, selection: TextSelection): TextComment {
    return this.addComment({ art: kind, zitat: selection.text, rechtecke: selection.rects, ...(selection.erkannt ? { ausErkennung: true } : {}) });
  }

  /** A new note pinned at `p`, or free text standing at `p` (page units) on the page shown, chosen. */
  addPointComment(kind: CommentKind, p: Point): TextComment {
    return this.addComment({ art: kind, punkt: p });
  }

  private addComment(n: { art: CommentKind; zitat?: string; rechtecke?: TextSelection['rects']; punkt?: Point; ausErkennung?: boolean }): TextComment {
    // The initials as they are now; none set: none, never made up.
    const c = makeComment(this.comments, { id: commentId(), seite: this.state.page, kuerzel: this.initials(), datum: today(), ...n });
    this.applyComments((cs) => [...cs, c]);
    this.set({ selectedComment: c.id, selected: null, selectedRegion: null });
    return c;
  }

  /** Change one comment (its title or text: `merge` keeps a run of typing one step). */
  changeComment(id: string, change: (c: TextComment) => TextComment, merge?: string): void {
    this.applyComments((cs) => cs.map((c) => (c.id === id ? change(c) : c)), merge);
  }

  /** Remove a comment (undo brings it back). */
  removeComment(id: string): void {
    this.applyComments((cs) => removeComment(cs, id));
  }

  /** Set a comment `offen` or `erledigt`. */
  setCommentStatus(id: string, status: CommentStatus): void {
    if (this.comments.find((c) => c.id === id)?.status === status) return;
    this.applyComments((cs) => setCommentStatus(cs, id, status));
  }

  /**
   * „alle als erledigt markieren“: every open comment the window's filter shows set `erledigt`, as ONE undo step; nothing
   * (no step) when none is open. The number set.
   */
  resolveShownComments(): number {
    const filter = this.state.commentFilter ?? 'alle';
    const n = openShownCount(this.comments, filter);
    if (n === 0) return 0;
    this.applyComments((cs) => resolveShownComments(cs, filter));
    return n;
  }

  /** Add a reply to a comment, with the initials now and today; an empty reply adds nothing. */
  reply(id: string, text: string): void {
    this.applyComments((cs) => addReply(cs, id, { text, kuerzel: this.initials(), datum: today() }));
  }

  /** Choose a comment (or none); it shows its page. */
  selectComment(id: string | null): void {
    const c = id ? this.comments.find((x) => x.id === id) : null;
    if (c && c.seite !== this.state.page) this.goPage(c.seite);
    this.set({ selectedComment: c ? c.id : null, ...(c ? { selected: null, selectedRegion: null } : {}) });
  }

  selectedCommentNow(): TextComment | null {
    const id = this.state.selectedComment;
    return id ? (this.comments.find((c) => c.id === id) ?? null) : null;
  }

  /** A search hit marked on the plan is let go (a click on the plan, another tool). */
  dropHit(): void {
    if (this.state.search.current !== null) this.set({ search: { ...this.state.search, current: null } });
  }

  /* ---------- layers ---------- */

  toggleMarkingLayer(layer: string): void {
    const hidden = this.state.hiddenLayers;
    this.set({ hiddenLayers: hidden.includes(layer) ? hidden.filter((l) => l !== layer) : [...hidden, layer] });
  }

  togglePdfLayer(id: string): void {
    const layers = this.state.pdfLayers;
    const l = layers?.find((x) => x.id === id);
    if (!layers || !l || !this.optional) return;
    this.optional.setVisibility(id, !l.visible);
    this.set({ pdfLayers: layers.map((x) => (x.id === id ? { ...x, visible: !x.visible } : x)), layerVersion: this.state.layerVersion + 1 });
  }

  /* ---------- „Schwärzen“ (PW12): the marks, with the same undo ---------- */

  /** The marks to blacken now. */
  get redactions(): readonly RedactionMark[] {
    return redactionsOf(this.state.history.present);
  }

  /** Change the view of „Schwärzen“ (not in the undo history). */
  setRedact(patch: Partial<RedactView>): void {
    this.set({ redact: { ...this.state.redact, ...patch } });
  }

  /** A rectangle of page `page` to blacken (one undo step); a rectangle without area (two clicks on one spot) is none. Nothing while „Schwärzen“ is not released (`redactionReleased`). */
  addRedactionArea(page: number, rect: PageRect): boolean {
    if (!redactionReleased() || !markHasArea(rect)) return false;
    this.apply((s) => addRedactions(s, [{ id: redactionId(), seite: page, rechteck: rect }]));
    this.setRedact({ said: null });
    return true;
  }

  /** Search hit `index` marked as an area of its own (its run's box): only this place, not the term elsewhere. */
  markHit(index: number): boolean {
    const hit = this.state.search.hits[index];
    return hit?.box ? this.addRedactionArea(hit.page, hit.box) : false;
  }

  /**
   * Every hit of `term` on every page marked for blackening (one undo step), from the one search (`findTerm`, the same
   * as the search panel's and the summary's): each box of a text run it stands in (across runs, in drawing and reading
   * order, folded as `containsTerm` folds), each annotation whose words hold it or whose appearance draws it (its
   * rectangle, `ort: 'anmerkung'`), and a page that draws it more often than its runs hold it (`ort: 'ohne-ort'`: no
   * place for a bar, so the page is blackened as a whole unless the planner takes it over). The term stays with its
   * marks in memory, so the self-check looks for it in the whole new file. The number of marks added (none: the term
   * stands nowhere); `zu-kurz` for a term shorter than `MIN_TERM_CHARS` (a short place is redacted as an area). Nothing
   * while „Schwärzen“ is not released (`redactionReleased`).
   */
  async markTermHits(term: string): Promise<number | 'zu-kurz'> {
    const t = tidyTerm(term);
    const doc = this.state.doc;
    if (!doc || t === '' || !redactionReleased()) return 0;
    if (termTooShort(t)) return 'zu-kurz';
    // a scan's recognised text too (PW15): its hits are marked as areas over the recognised words, and with the host's
    // recognition the self-check reads the result pictures again
    const pages = await this.searchPages(doc, undefined, true);
    // a term marked before is marked anew, so its marks are its hits now
    const marks = marksOfFinds(pages, findTerm(pages, t), t, redactionId);
    if (marks.length === 0) return 0;
    this.apply((s) => addRedactions(removeRedactionTerm(s, t), marks));
    this.setRedact({ said: null });
    return marks.length;
  }

  /**
   * „Wörter einzeln schwärzen“: on page `page`, where the words of `term` stand singly, every run holding one of `words`
   * marked as an area (its box; one undo step). The words stay elsewhere. The number of areas marked.
   */
  async markWordsSingly(page: number, words: readonly string[]): Promise<number> {
    const doc = this.state.doc;
    if (!doc || !redactionReleased()) return 0;
    const items = (await this.textOf(doc, page)).items;
    const boxes = wordRuns(items, words)
      .map((i) => itemBox(items[i] as TextItemLike))
      .filter((b): b is PageRect => b !== null && markHasArea(b));
    if (boxes.length === 0) return 0;
    this.apply((s) => addRedactions(s, boxes.map((rechteck) => ({ id: redactionId(), seite: page, rechteck }))));
    this.setRedact({ said: null });
    return boxes.length;
  }

  /** The planner's word on a page where the words of a term stand singly (`splitKey`): `true`, the term is not meant there. */
  waveSplit(key: string, notMeant: boolean): void {
    const waved = { ...this.state.redact.waved };
    if (notMeant) waved[key] = true;
    else delete waved[key];
    this.setRedact({ waved });
  }

  /**
   * What pdf.js draws on page `i` from one reading of its operator list with every annotation, read once: its drawn text
   * (`drawnTextOf`) and its look (`pageLookOf`: images, painted and invisible characters, to tell a scan); `null` when it
   * cannot be read.
   */
  private drawnOf(doc: PDFDocumentProxy, i: number): Promise<{ drawn: DrawnText; look: PageLook } | null> {
    const known = this.pageDrawn.get(i);
    if (known) return known;
    const read = (async (): Promise<{ drawn: DrawnText; look: PageLook } | null> => {
      try {
        const page = (await doc.getPage(i)) as unknown as { getOperatorList?: (o: typeof DRAWN_TEXT_OPTIONS) => Promise<OperatorListLike> };
        if (!page.getOperatorList) return null;
        const list = await page.getOperatorList(DRAWN_TEXT_OPTIONS);
        return { drawn: drawnTextOf(list), look: pageLookOf(list) };
      } catch {
        return null;
      }
    })();
    this.pageDrawn.set(i, read);
    return read;
  }

  /** What pdf.js draws on every page (read once), in page order; a page that cannot be read is left out. */
  async allDrawnTexts(): Promise<{ page: number; drawn: DrawnText }[]> {
    const doc = this.state.doc;
    if (!doc) return [];
    const all = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => this.drawnOf(doc, i + 1)));
    return all.flatMap((d, i) => (d ? [{ page: i + 1, drawn: d.drawn }] : []));
  }

  /** The look of every page (read once with its drawn text: `pageLookOf`), in page order; a page that cannot be read is left out. */
  async allPageLooks(): Promise<{ page: number; look: PageLook }[]> {
    const doc = this.state.doc;
    if (!doc) return [];
    const all = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => this.drawnOf(doc, i + 1)));
    return all.flatMap((d, i) => (d ? [{ page: i + 1, look: d.look }] : []));
  }

  /**
   * The characters pdf.js reads on each page for codes its fonts do not map to text (pdf-aendern's `unreadableChars`,
   * loaded on first use), read once: what the search and the redaction count as unreadable besides Private Use
   * characters (`oddOf`). An empty map when the PDF cannot be read so.
   */
  unmappedChars(): Promise<ReadonlyMap<number, string>> {
    this.unmapped ??= import('@lv-studio/pdf-aendern')
      .then((pdf) => pdf.unreadableChars(this.bytes))
      .then((r) => new Map((r ?? []).map((x) => [x.page, x.chars])))
      .catch(() => null);
    return this.unmapped.then((m) => m ?? new Map());
  }

  /** Take a mark away (undo brings it back). */
  removeRedaction(id: string): void {
    this.apply((s) => removeRedaction(s, id));
  }

  /** Take every mark of `term` away at once (a term is blackened everywhere or nowhere). */
  removeRedactionTerm(term: string): void {
    this.apply((s) => removeRedactionTerm(s, term));
  }

  /** Every page's text items as pdf.js reads them (read once), in page order. */
  async allPageTexts(): Promise<{ page: number; items: TextItemLike[]; box: PageRect | null }[]> {
    const doc = this.state.doc;
    if (!doc) return [];
    const pages = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => this.textOf(doc, i + 1)));
    return pages.map((p) => ({ page: p.page, items: p.items, box: p.box }));
  }

  /* ---------- „Gleiche finden“ (PW13): proposals, confirmed into count marks ---------- */

  /** Counts the searches: a newer one, „Abbrechen“ or closing ends the one running. */
  private symbolRun = 0;

  /** Open „Gleiche finden“: first the frame round one symbol. An open count is finished first; the Zählen marking chosen then is the target. */
  startSymbolSearch(): void {
    if (!this.state.doc) return;
    this.endDraft();
    const chosen = this.selectedMarking();
    this.symbolRun += 1;
    this.set({ symbolSearch: { ...SYMBOL_SEARCH_START, target: chosen?.art === 'zaehlen' ? chosen.id : null }, hint: null });
  }

  /** Close „Gleiche finden“: the proposals go, nothing is counted. */
  endSymbolSearch(): void {
    if (!this.state.symbolSearch) return;
    this.symbolRun += 1;
    this.set({ symbolSearch: null });
  }

  private setSymbol(patch: Partial<SymbolSearchView>): void {
    const v = this.state.symbolSearch;
    if (v) this.set({ symbolSearch: { ...v, ...patch } });
  }

  /** A corner of the frame (page units, on the page shown): the first is kept, the second gives the frame and starts the search. */
  async symbolCorner(p: Point): Promise<void> {
    const v = this.state.symbolSearch;
    if (v?.step !== 'rahmen') return;
    if (!v.corner) {
      this.setSymbol({ corner: p });
      return;
    }
    this.setSymbol({ corner: null, frame: { seite: this.state.page, rechteck: regionRect(v.corner, p) } });
    await this.runSymbolSearch();
  }

  /** Take back the frame's first corner. */
  cancelSymbolCorner(): void {
    if (this.state.symbolSearch?.corner) this.setSymbol({ corner: null });
  }

  /** Draw the frame anew: the proposals go. */
  reframeSymbol(): void {
    const v = this.state.symbolSearch;
    if (!v) return;
    this.symbolRun += 1;
    this.set({ symbolSearch: { ...SYMBOL_SEARCH_START, scope: v.scope, strictness: v.strictness, target: v.target } });
  }

  /** Where to look; with a frame drawn, searched again. */
  setSymbolScope(scope: SymbolScope): void {
    const v = this.state.symbolSearch;
    if (!v || v.scope === scope) return;
    this.setSymbol({ scope });
    if (v.frame) void this.runSymbolSearch();
  }

  /** How close a place must come; with a frame drawn, searched again. */
  setSymbolStrictness(strictness: SearchStrictness): void {
    const v = this.state.symbolSearch;
    if (!v || v.strictness === strictness) return;
    this.setSymbol({ strictness });
    if (v.frame) void this.runSymbolSearch();
  }

  /** The count the confirmed marks go into (a Zählen marking's id), or `null` for a new count. */
  setSymbolTarget(id: string | null): void {
    const m = id ? this.markings.markups.find((x) => x.id === id && x.art === 'zaehlen') : null;
    this.setSymbol({ target: m ? m.id : null });
  }

  /** Tick a proposal (or not). */
  chooseSymbol(id: string, on: boolean): void {
    const v = this.state.symbolSearch;
    if (v && (v.chosen[id] === true) !== on) this.setSymbol({ chosen: { ...v.chosen, [id]: on } });
  }

  /** Stop the search running: the proposals of the pages done stay, and the panel says where it stopped. */
  stopSymbolSearch(): void {
    const v = this.state.symbolSearch;
    if (v?.step !== 'suchen') return;
    this.symbolRun += 1;
    this.setSymbol({ step: 'vorschlaege', progress: null, stopped: v.progress });
  }

  /** The Zählen marking the confirmed marks go into now, or `null` (a new count). */
  symbolTarget(): Markup | null {
    const id = this.state.symbolSearch?.target;
    const m = id ? this.markings.markups.find((x) => x.id === id) : undefined;
    return m && m.art === 'zaehlen' ? m : null;
  }

  /** The proposals a count mark of the target (or of a count of its Betreff) already stands in: „schon gezählt“. */
  symbolCounted(): Set<string> {
    const v = this.state.symbolSearch;
    return v ? countedProposals(v.proposals, this.markings.markups, this.symbolTarget()) : new Set();
  }

  /**
   * Search the frame's page (or every page) for the framed symbol, page by page: between two pages the view draws
   * (progress in `progress`), and a newer search or „Abbrechen“ ends this one. A page without line work is named, not
   * passed over; more than `MAX_FINDS` places in all refuse the search.
   */
  async runSymbolSearch(): Promise<void> {
    const v = this.state.symbolSearch;
    if (!v?.frame || !this.state.doc) return;
    const run = ++this.symbolRun;
    const { seite, rechteck } = v.frame;
    const pages = v.scope === 'alle' ? Array.from({ length: this.state.pages }, (_, i) => i + 1) : [seite];
    this.setSymbol({ step: 'suchen', progress: { done: 0, of: pages.length }, stopped: null, proposals: [], skipped: [], refusal: null, chosen: {}, template: null });
    const reasonOf = (page: number): string | null => {
      const r = this.state.models[page];
      return typeof r === 'string' ? r : null;
    };
    const model = await this.modelOf(seite);
    if (run !== this.symbolRun) return;
    const t = model ? symbolTemplate(model, rechteck) : null;
    if (!t?.ok) {
      this.setSymbol({ step: 'vorschlaege', progress: null, refusal: t ? t.grund : (reasonOf(seite) ?? '') });
      return;
    }
    const template = { segmente: t.vorlage.segmente, abgeschnitten: t.vorlage.abgeschnitten };
    const done: PageSearch[] = [];
    const skipped: { seite: number; grund: string | null }[] = [];
    for (const [i, page] of pages.entries()) {
      // the view draws between two pages
      await new Promise((r) => setTimeout(r, 0));
      if (run !== this.symbolRun) return;
      const m = await this.modelOf(page);
      if (run !== this.symbolRun) return;
      if (!m) skipped.push({ seite: page, grund: reasonOf(page) });
      else {
        const r = findSymbol(t.vorlage, m, v.strictness);
        if (r.ohneGeometrie) skipped.push({ seite: page, grund: null });
        else done.push(r);
        if (r.zuViele || done.reduce((s, x) => s + x.funde.length, 0) > MAX_FINDS) {
          this.setSymbol({ step: 'vorschlaege', progress: null, proposals: [], skipped: [...skipped], refusal: 'zu-viele', template });
          return;
        }
      }
      this.setSymbol({ progress: { done: i + 1, of: pages.length }, proposals: numberProposals(done), skipped: [...skipped], template });
    }
    this.setSymbol({ step: 'vorschlaege', progress: null });
  }

  /** What a new count from „Gleiche finden“ is: named as a count drawn now, the symbol of the bar, a tool's presets when one is chosen. */
  private newCount(): Markup {
    const same = this.markings.markups.filter((m) => m.art === 'zaehlen').length + 1;
    const layer = this.selectedMarking()?.ebene;
    const m: Markup = { id: '', seite: this.state.page, art: 'zaehlen', punkte: [], fang: [], bezeichnung: `${KIND_WORD.zaehlen} ${same}`, notiz: '', symbol: this.state.symbol, ...(layer ? { ebene: layer } : {}) };
    const tool = this.state.activeTool;
    return tool && tool.art === 'zaehlen' ? applyTool(m, tool, this.columns).markup : m;
  }

  /**
   * The proposals taken as count marks „aus Symbolsuche“ (`confirmFound`), as one undo step: every one, the unmirrored
   * ones, or those ticked — never one already counted. „Gleiche finden“ closes, the count is chosen. Nothing taken: nothing
   * changes. The marks added and the counts changed or made.
   */
  confirmSymbols(take: SymbolTake): { added: number; counts: Markup[]; finds: SymbolFind[] } {
    const v = this.state.symbolSearch;
    const none = { added: 0, counts: [], finds: [] };
    if (v?.step !== 'vorschlaege') return none;
    const counted = this.symbolCounted();
    const open = v.proposals.filter((p) => !counted.has(p.id));
    const picked = take === 'alle' ? open : take === 'ungespiegelt' ? open.filter((p) => !p.fund.gespiegelt) : open.filter((p) => v.chosen[p.id] === true);
    if (picked.length === 0) return none;
    const target = this.symbolTarget();
    const finds = picked.map((p) => p.fund);
    const r = confirmFound(this.markings, { target, neu: this.newCount(), chosen: finds, id: markingId });
    this.apply(() => r.state);
    this.symbolRun += 1;
    this.set({ symbolSearch: null });
    this.select(r.counts[0] ?? null);
    const counts = r.counts.flatMap((id) => this.markings.markups.filter((m) => m.id === id));
    return { added: r.added, counts, finds };
  }

  /* ---------- „Raum per Klick“ (PW14): a proposal, taken over into an area ---------- */

  /** Counts the searches: a newer click, a page turned or closing ends the one running. */
  private roomRun = 0;
  /** „Fläche“ was left in the form „Raum per Klick“: chosen again, it comes back in it. */
  private areaByRoom = false;
  /** The settings of the last „Raum per Klick“, kept while the form is left (for this session). */
  private roomSettings: Pick<RoomView, 'linien' | 'lueckeM' | 'lueckePapier'> | null = null;

  private roomStart(): RoomView {
    return { ...ROOM_START, ...(this.roomSettings ?? {}) };
  }

  /** Close „Raum per Klick“: the proposal goes, nothing is made. */
  endRoom(): void {
    const v = this.state.room;
    if (!v) return;
    this.roomRun += 1;
    this.roomSettings = { linien: v.linien, lueckeM: v.lueckeM, lueckePapier: v.lueckePapier };
    this.set({ room: null });
  }

  private setRoom(patch: Partial<RoomView>): void {
    const v = this.state.room;
    if (v) this.set({ room: { ...v, ...patch } });
  }

  /** The confirmed scale that holds at `p` on the page shown (the page's or a region's), in metres per page unit, or `null`. */
  scaleAt(p: Point): number | null {
    const s = scaleFor({ seite: this.state.page, punkte: [p] }, this.markings.calibrations.get(this.state.page), this.regions);
    return s.ok ? s.cal.meterJeEinheit : null;
  }

  /** Whether the gap is given on paper now: at the click, or before one on the page shown (no confirmed scale there). */
  roomGapOnPaper(): boolean {
    const v = this.state.room;
    if (v?.ergebnis) return v.meterJeEinheit === null;
    const cal = this.markings.calibrations.get(this.state.page);
    return !(cal?.bestaetigt === true);
  }

  /** A click into a room (page units, on the page shown, unsnapped): the boundary around it is searched and proposed. */
  async roomClick(p: Point): Promise<void> {
    if (!this.state.room) return;
    this.setRoom({ klick: { seite: this.state.page, punkt: p }, ergebnis: null, abzuege: {} });
    await this.runRoomSearch();
  }

  /**
   * Search the boundary around the last click with the settings now (`detectRoom` in plaene), the gap in metres where a
   * confirmed scale holds at the click, else in mm on paper. The view draws first; a newer click ends this search.
   */
  async runRoomSearch(): Promise<void> {
    const v = this.state.room;
    if (!v?.klick) return;
    const run = ++this.roomRun;
    const { seite, punkt } = v.klick;
    this.setRoom({ suchen: true });
    // the view draws before the search
    await new Promise((r) => setTimeout(r, 0));
    if (run !== this.roomRun) return;
    const model = await this.modelOf(seite);
    if (run !== this.roomRun) return;
    const now = this.state.room;
    if (!now) return;
    if (!model) {
      const why = this.state.models[seite];
      this.setRoom({ suchen: false, meterJeEinheit: null, ergebnis: { ok: false, grund: typeof why === 'string' && why !== '' ? why : NO_GEOMETRY_ROOM, kleinsteLuecke: null } });
      return;
    }
    const scale = this.scaleAt(punkt);
    const ergebnis = detectRoom(model, punkt, { linien: now.linien, luecke: scale === null ? now.lueckePapier : now.lueckeM, meterJeEinheit: scale });
    this.setRoom({ suchen: false, meterJeEinheit: scale, ergebnis, abzuege: {} });
  }

  /** Which lines bound; with a click made, searched again at it. */
  setRoomLines(linien: BoundaryRule): void {
    const v = this.state.room;
    if (!v || v.linien === linien) return;
    this.setRoom({ linien });
    if (v.klick) void this.runRoomSearch();
  }

  /** The gap in the unit that holds now (`roomGapOnPaper`); with a click made, searched again at it. Not a number ≥ 0: nothing changes. */
  setRoomGap(value: number): void {
    const v = this.state.room;
    if (!v || !Number.isFinite(value) || value < 0) return;
    const paper = this.roomGapOnPaper();
    if ((paper ? v.lueckePapier : v.lueckeM) === value) return;
    this.setRoom(paper ? { lueckePapier: value } : { lueckeM: value });
    if (v.klick) void this.runRoomSearch();
  }

  /** Tick a proposed deduction (or not). */
  chooseRoomHole(index: number, on: boolean): void {
    const v = this.state.room;
    if (v && (v.abzuege[index] !== false) !== on) this.setRoom({ abzuege: { ...v.abzuege, [index]: on } });
  }

  /** Discard the proposal: nothing is made; the next click searches again. */
  discardRoom(): void {
    if (!this.state.room) return;
    this.roomRun += 1;
    this.setRoom({ klick: null, ergebnis: null, suchen: false, abzuege: {} });
  }

  /**
   * The proposal taken over as an area (`roomParts`), as one undo step: its corners, the deductions left ticked (mode
   * „abziehen“), „aus Raumerkennung“, the presets of a tool of the Werkzeugkasten chosen for areas; named and chosen like
   * an area drawn now. `edit`: then „Auswählen“, so its corners can be moved at once. The new area, or `null`.
   */
  confirmRoom(edit = false): Markup | null {
    const v = this.state.room;
    const found = v?.ergebnis;
    if (!v || !found?.ok || !v.klick || v.klick.seite !== this.state.page) return null;
    const holes = found.loecher.map((_, i) => v.abzuege[i] !== false);
    const parts = roomParts(found, holes, { luecke: v.meterJeEinheit === null ? v.lueckePapier : v.lueckeM, aufPapier: v.meterJeEinheit === null }, deductionId);
    this.roomRun += 1;
    this.setRoom({ klick: null, ergebnis: null, suchen: false, abzuege: {} });
    this.create('flaeche', parts.punkte, parts.fang, { form: parts.form, ...(parts.abzuege ? { abzuege: parts.abzuege } : {}), ...(parts.ausRaumerkennung ? { ausRaumerkennung: parts.ausRaumerkennung } : {}) });
    const made = this.selectedMarking();
    if (edit) this.setTool('auswahl');
    return made;
  }

  /* ---------- „Text erkennen“ (PW15): recognised text in the marking state, with the same undo ---------- */

  /** The host's text recognition, or `null` (the normal files of the PDF tool and of LV-Studio have none). */
  recognitionCapability(): TextRecognition | null {
    return this.owner.recognition?.() ?? null;
  }

  /** How the host draws a page for the recognition, or `null` (then the browser's canvas). */
  hostPictures(): PagePictures | null {
    return this.owner.pictures?.() ?? null;
  }

  /** The recognised text of every page now. */
  get recognised(): readonly RecognisedPage[] {
    return this.state.history.present.recognised ?? [];
  }

  /** Change the view of „Text erkennen“ (not in the undo history). */
  setRecognition(patch: Partial<RecognitionView>): void {
    this.set({ recognition: { ...this.state.recognition, ...patch } });
  }

  /** The pages without text of their own (a scan: pdf.js reads no text there), read once. */
  async textlessPages(): Promise<number[]> {
    const doc = this.state.doc;
    if (!doc) return [];
    const known = this.state.recognition.textless;
    if (known) return [...known];
    const texts = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => this.textOf(doc, i + 1)));
    const pages = texts.filter((t) => !hasRealText(t.items)).map((t) => t.page);
    this.setRecognition({ textless: pages });
    return pages;
  }

  /** Counts the readings: „Abbrechen“ or a newer one ends the one running. */
  private recognitionRun = 0;

  /**
   * „Text erkennen“: the page shown (`seite`) or every page without text not recognised yet (`ohne-text`), one after the
   * other — each drawn (`pictures`, at `recognitionRaster`'s size), read by the host's recognition, its words in page
   * units — and what was read put into the marking state as one undo step. Only a page without text of its own is read
   * (a page with text keeps its text). „Abbrechen“ keeps the pages read before it. What it did goes into
   * `recognition.said`.
   */
  async recognise(which: 'seite' | 'ohne-text', pictures: PagePictures): Promise<void> {
    const cap = this.recognitionCapability();
    const doc = this.state.doc;
    if (!cap || !doc || this.state.recognition.running) return;
    const unavailable = cap.unavailable();
    if (unavailable) {
      this.setRecognition({ said: { ok: false, reason: unavailable, page: null, pages: [] } });
      return;
    }
    const textless = await this.textlessPages();
    const shown = this.state.page;
    let pages: number[];
    if (which === 'seite') {
      if (!textless.includes(shown)) {
        this.setRecognition({ said: { ok: false, reason: 'hat-text', page: shown, pages: [] } });
        return;
      }
      pages = [shown];
    } else {
      pages = textless.filter((p) => !recognisedOf(this.markings, p));
      if (pages.length === 0) {
        this.setRecognition({ said: { ok: false, reason: textless.length === 0 ? 'keine-ohne-text' : 'alle-erkannt', page: null, pages: [] } });
        return;
      }
    }
    const run = ++this.recognitionRun;
    const mine = () => run === this.recognitionRun;
    this.setRecognition({ running: { pages, done: 0, progress: null }, said: null });
    const read: RecognisedPage[] = [];
    const skipped: number[] = [];
    let stopped = false;
    let failure: { reason: string; page: number } | null = null;
    for (const [i, p] of pages.entries()) {
      if (!mine()) {
        stopped = true;
        break;
      }
      this.setRecognition({ running: { pages, done: i, progress: null } });
      const pic = await pictures.picture(doc, p);
      if (!mine()) {
        stopped = true;
        break;
      }
      if (pic === 'ohne-leinwand') {
        failure = { reason: 'ohne-leinwand', page: p };
        break;
      }
      if (pic === 'ohne-seite') {
        skipped.push(p);
        continue;
      }
      try {
        const reading = await cap.read(pic, {
          onProgress: (progress) => {
            if (mine()) this.setRecognition({ running: { pages, done: i, progress } });
          },
        });
        const rp = recognisedPage(p, reading, pic.transform, pic.dpi, cap.engine, today());
        if (rp) read.push(rp);
        else skipped.push(p);
      } catch (e) {
        if (e instanceof RecognitionCancelled || !mine()) {
          stopped = true;
          break;
        }
        failure = { reason: e instanceof Error ? e.message : String(e), page: p };
        break;
      }
    }
    if (read.length > 0) this.apply((s) => read.reduce((x, rp) => withRecognised(x, rp), s));
    const done = read.map((r) => r.seite);
    const said: RecognitionSaid = failure
      ? { ok: false, reason: failure.reason, page: failure.page, pages: done }
      : {
          ok: true,
          pages: done,
          words: read.reduce((n, r) => n + r.woerter.length, 0),
          unsure: read.reduce((n, r) => n + r.woerter.filter((w) => w.geprueft !== true && w.sicherheit < UNSURE_BELOW).length, 0),
          turns: read.filter((r) => r.drehung !== 0).map((r) => ({ page: r.seite, turn: r.drehung })),
          stopped,
          skipped,
        };
    if (mine()) this.setRecognition({ running: null, said });
    else if (stopped && !this.state.recognition.running) this.setRecognition({ said });
  }

  /** „Abbrechen“: the reading under way stops (the pages read before stay). */
  cancelRecognition(): void {
    if (!this.state.recognition.running) return;
    this.recognitionRun += 1;
    this.recognitionCapability()?.cancel();
    this.setRecognition({ running: null });
  }

  /** „Erkannten Text verwerfen“ of `pages` (every page: `null`), one undo step. */
  discardRecognised(pages: readonly number[] | null): void {
    this.apply((s) => withoutRecognised(s, pages));
    this.setRecognition({ said: null });
  }

  /** The planner corrects word `index` of page `page` (then it is „geprüft“); an empty text takes it away. One undo step. */
  correctRecognised(page: number, index: number, text: string): void {
    this.apply((s) => correctWord(s, page, index, text));
  }

  /**
   * The one search (PW12): `query` on every page with the redaction's matching and sources (`findTerm`: the text runs,
   * across runs and in reading order, the annotations' words and appearances, the drawn text beyond the runs). Each page
   * is read once per document (text, annotations, drawn text); while that first reading runs, `progress` says how far.
   */
  async search(query: string): Promise<void> {
    const q = query.trim();
    this.set({ search: { ...this.state.search, query, current: null, ...(q === '' ? { hits: [] } : {}) } });
    if (q === '') return;
    const doc = this.state.doc;
    if (!doc) return;
    this.set({ search: { ...this.state.search, reading: true } });
    // the search reads a scan's recognised text too (PW15); its hits say so
    const pages = await this.searchPages(
      doc,
      (done, of) => {
        if (this.state.search.query === query && this.state.search.reading) this.set({ search: { ...this.state.search, progress: { done, of } } });
      },
      true,
    );
    if (this.state.search.query !== query) return;
    const views = new Map(pages.map((p) => [p.page, p.view]));
    const finds = findTerm(pages, q);
    const split = splitPages(pages, q, finds);
    const hits: SearchHit[] = finds.map((f) => {
      const p = pages.find((x) => x.page === f.page);
      const view = views.get(f.page) ?? null;
      const runs = f.items.map((i) => p?.items[i]).filter((x): x is TextItemLike => x !== undefined);
      const rect = f.how === 'text' ? unionView(runs.map((x) => rectOf(x, view))) : viewRect(f.rect, view);
      return { page: f.page, snippet: f.snippet, rect, box: f.how === 'text' ? f.rect : null, how: f.how, ...(f.how === 'text' && p?.erkannt ? { erkannt: true } : {}) };
    });
    const noText = pages.every((p) => p.items.every((i) => (i.str ?? '').trim() === ''));
    // pages whose text holds characters the search cannot read: a term may stand there unfound (fifth review, A6b)
    const unreadable = pages.filter((p) => oddOf(p.items, p.unreadable) !== '').map((p) => p.page);
    this.set({ search: { query, hits, reading: false, noText, current: null, progress: null, split, unreadable } });
  }

  /** Each page's annotations as pdf.js gives them (`getAnnotations`), read once. */
  private readonly pageAnnotations = new Map<number, Promise<unknown[]>>();

  private annotationsOf(doc: PDFDocumentProxy, i: number): Promise<unknown[]> {
    const known = this.pageAnnotations.get(i);
    if (known) return known;
    const read = (async (): Promise<unknown[]> => {
      try {
        const page = (await doc.getPage(i)) as unknown as { getAnnotations?: () => Promise<unknown[]> };
        return page.getAnnotations ? await page.getAnnotations() : [];
      } catch {
        return [];
      }
    })();
    this.pageAnnotations.set(i, read);
    return read;
  }

  /**
   * Every page as the one search reads it: its text runs, annotations and drawn text (each read once), and its view.
   * `recognised`: a page without text of its own reads its recognised words (PW15, `readableOf`) and says so.
   */
  private async searchPages(doc: PDFDocumentProxy, progress?: (done: number, of: number) => void, recognised = false): Promise<(SearchPage & { view: PageText['view']; items: TextItemLike[]; erkannt: boolean })[]> {
    let done = 0;
    const of = doc.numPages;
    const unmapped = await this.unmappedChars();
    return Promise.all(
      Array.from({ length: of }, async (_, k) => {
        const [text, annotations, drawn] = await Promise.all([recognised ? this.readableOf(doc, k + 1) : this.textOf(doc, k + 1).then((t) => ({ ...t, erkannt: false })), this.annotationsOf(doc, k + 1), this.drawnOf(doc, k + 1)]);
        done += 1;
        progress?.(done, of);
        // recognised words are the recognition's reading, not the font's: no unmapped codes there
        const unreadable = text.erkannt ? '' : (unmapped.get(k + 1) ?? '');
        return { page: k + 1, items: text.items, annotations, drawn: drawn?.drawn ?? null, box: text.box, view: text.view, erkannt: text.erkannt, ...(unreadable !== '' ? { unreadable } : {}) };
      }),
    );
  }

  /**
   * The one place a page's readable text comes from (PW15): pdf.js's text of the page, or — when it has none and was
   * recognised — the recognised words as runs flagged `erkannt` (`readableItems`). Search, text marking, comments' quotes
   * and page names read through here; the redaction's own checks read pdf.js's text (`textOf`).
   */
  private async readableOf(doc: PDFDocumentProxy, i: number): Promise<PageText & { erkannt: boolean }> {
    const t = await this.textOf(doc, i);
    const r = readableItems(t.items, recognisedOf(this.markings, i));
    return r.erkannt ? { ...t, items: r.items as TextItemLike[], styles: {}, erkannt: true } : { ...t, erkannt: false };
  }

  /** Show hit `index`: its page, marked on the plan. */
  showHit(index: number): void {
    const hit = this.state.search.hits[index];
    if (!hit) return;
    this.goPage(hit.page);
    this.set({ search: { ...this.state.search, current: index } });
  }

  /** The text of page `i` from pdf.js's `getTextContent`, read once for the search and the comments. */
  private textOf(doc: PDFDocumentProxy, i: number): Promise<PageText> {
    const known = this.pageText.get(i);
    if (known) return known;
    const read = (async (): Promise<PageText> => {
      try {
        const page = await doc.getPage(i);
        const get = (page as unknown as { getTextContent?: () => Promise<{ items: TextItemLike[]; styles?: Record<string, { fontFamily?: string }> }> }).getTextContent;
        const content = get ? await get.call(page) : { items: [] };
        const viewport = page.getViewport({ scale: 1 }) as unknown as { convertToViewportPoint?: (x: number, y: number) => number[] };
        const point = viewport.convertToViewportPoint?.bind(viewport);
        const view = point ? (r: number[]) => [...point(r[0] ?? 0, r[1] ?? 0), ...point(r[2] ?? 0, r[3] ?? 0)] : null;
        return { page: i, items: content.items.filter((x) => typeof x.str === 'string'), styles: content.styles ?? {}, view, box: boxOf(page) };
      } catch {
        return { page: i, items: [], styles: {}, view: null, box: null };
      }
    })();
    this.pageText.set(i, read);
    return read;
  }

  /** Read the text runs of `page` for the text selection (once); `pageTexts[page]` holds them. */
  readPageText(page: number): void {
    const doc = this.state.doc;
    if (!doc || this.state.pageTexts[page] !== undefined) return;
    this.set({ pageTexts: { ...this.state.pageTexts, [page]: null } });
    const asked = recognisedOf(this.markings, page);
    void this.readableOf(doc, page).then((t) => {
      // the page's recognised text changed while it was read: a newer reading fills it
      if (recognisedOf(this.markings, page) !== asked) return;
      this.set({ pageTexts: { ...this.state.pageTexts, [page]: textRuns(t.items, t.styles) } });
    });
  }
}

/** The pages whose recognised text is not the same entry in `a` and `b` (PW15). */
function recognisedChanged(a: readonly RecognisedPage[] | undefined, b: readonly RecognisedPage[] | undefined): number[] {
  const pages = new Set([...(a ?? []).map((p) => p.seite), ...(b ?? []).map((p) => p.seite)]);
  return [...pages].filter((p) => (a ?? []).find((x) => x.seite === p) !== (b ?? []).find((x) => x.seite === p));
}

/** A pdf.js page's box in page units: its `view` (the visible box), else its size at the origin, unturned. */
function boxOf(page: unknown): PageRect | null {
  const p = page as { view?: number[]; getViewport?: (o: { scale: number; rotation?: number }) => { width: number; height: number } };
  const v = p.view;
  if (Array.isArray(v) && v.length === 4 && v.every((x) => Number.isFinite(x))) return { x0: v[0] as number, y0: v[1] as number, x1: v[2] as number, y1: v[3] as number };
  const vp = p.getViewport?.({ scale: 1, rotation: 0 });
  return vp && vp.width > 0 && vp.height > 0 ? { x0: 0, y0: 0, x1: vp.width, y1: vp.height } : null;
}

/** The rectangle round several (page pixels), or `null` when none is known. */
function unionView(rects: readonly ([number, number, number, number] | null)[]): [number, number, number, number] | null {
  const known = rects.filter((r): r is [number, number, number, number] => r !== null);
  if (known.length === 0) return null;
  return [Math.min(...known.map((r) => r[0])), Math.min(...known.map((r) => r[1])), Math.max(...known.map((r) => r[2])), Math.max(...known.map((r) => r[3]))];
}

/** Where a rectangle of page units stands on its page (page pixels at zoom 1, y down). */
function viewRect(r: PageRect | null, view: ((r: number[]) => number[]) | null): [number, number, number, number] | null {
  if (!r || !view) return null;
  const [a, b, c, d] = view([r.x0, r.y0, r.x1, r.y1]);
  if ([a, b, c, d].some((v) => typeof v !== 'number' || !Number.isFinite(v))) return null;
  return [Math.min(a as number, c as number), Math.min(b as number, d as number), Math.max(a as number, c as number), Math.max(b as number, d as number)];
}

/** Where a text item stands on its page (page pixels at zoom 1), from its transform. */
function rectOf(item: TextItemLike, view: ((r: number[]) => number[]) | null): [number, number, number, number] | null {
  const t = item.transform;
  if (!t || t.length < 6 || !view) return null;
  const height = item.height && item.height > 0 ? item.height : Math.hypot(t[2] ?? 0, t[3] ?? 0);
  const x = t[4] as number;
  const y = t[5] as number;
  const [a, b, c, d] = view([x, y, x + (item.width ?? 0), y + height]);
  if ([a, b, c, d].some((v) => typeof v !== 'number' || !Number.isFinite(v))) return null;
  return [Math.min(a as number, c as number), Math.min(b as number, d as number), Math.max(a as number, c as number), Math.max(b as number, d as number)];
}

/* ---------- the desk: the open sessions ---------- */

export interface DeskState {
  sessions: readonly PlanSession[];
  current: string | null;
  /** How many parts show a session now (LV-Studio's windows follow while one does). */
  shown: number;
  initials: string;
}

/**
 * The open PDFs of one app: the standalone tool's tabs, or LV-Studio's PDF-Werkzeug, which keeps them
 * while its page is closed and opened again (for the session; they are not in the project file).
 */
export class PlanDesk implements PlanOwner {
  private state: DeskState = { sessions: [], current: null, shown: 0, initials: '' };
  private readonly listeners = new Set<Listener>();
  private next = 1;
  private readonly host: { recognition?: TextRecognition | null; pictures?: PagePictures | null };

  /**
   * `host.recognition`: the text recognition of the second files „PDF-Werkzeug mit Texterkennung“ (PW15) and „LV-Studio mit
   * Texterkennung“ (`handRecognition`); the normal files hand in none. `host.pictures`: how a page is drawn for it (a
   * test's; the browser's canvas otherwise).
   */
  constructor(host: { recognition?: TextRecognition | null; pictures?: PagePictures | null } = {}) {
    this.host = { ...host };
  }

  /**
   * Hand in the text recognition after the desk is made: LV-Studio's desk (`studioPlanDesk`) is made when its module
   * loads, so the entry of `lv-studio-texterkennung.html` hands it in before the first render. A session asks for it
   * each time it reads, so it applies to every PDF.
   */
  handRecognition(recognition: TextRecognition): void {
    this.host.recognition = recognition;
  }

  recognition(): TextRecognition | null {
    return this.host.recognition ?? null;
  }

  pictures(): PagePictures | null {
    return this.host.pictures ?? null;
  }

  get(): DeskState {
    return this.state;
  }

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  private set(patch: Partial<DeskState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  initials(): string {
    return this.state.initials;
  }

  setInitials(initials: string): void {
    if (initials !== this.state.initials) this.set({ initials });
  }

  /** The open PDFs, for a session's „Vergleichen“. */
  documents(): readonly PlanSession[] {
    return this.state.sessions;
  }

  /** Open a PDF as a new session and show it (with `markings`: they count as saved, as a loaded marking file). */
  open(name: string, bytes: Uint8Array, markings?: MarkingState): PlanSession {
    const s = new PlanSession(`pdf-${this.next++}`, name, bytes, this, markings);
    this.set({ sessions: [...this.state.sessions, s], current: s.id });
    return s;
  }

  /** Open a PDF as a new session beside the one shown, without showing it („PDF einfügen …“). */
  openBeside(name: string, bytes: Uint8Array): PlanSession {
    const s = new PlanSession(`pdf-${this.next++}`, name, bytes, this);
    this.set({ sessions: [...this.state.sessions, s] });
    return s;
  }

  /** Open a PDF with its markings and show it (the result of „Speichern als …“). */
  openShown(name: string, bytes: Uint8Array, markings: MarkingState): PlanSession {
    return this.open(name, bytes, markings);
  }

  choose(id: string): void {
    if (this.state.sessions.some((s) => s.id === id)) this.set({ current: id });
  }

  close(id: string): void {
    const list = this.state.sessions;
    const at = list.findIndex((s) => s.id === id);
    if (at < 0) return;
    const rest = list.filter((s) => s.id !== id);
    const current = this.state.current === id ? (rest[Math.min(at, rest.length - 1)]?.id ?? null) : this.state.current;
    this.set({ sessions: rest, current });
  }

  currentSession(): PlanSession | null {
    return this.state.sessions.find((s) => s.id === this.state.current) ?? null;
  }

  /** A part shows a session now (`true`) or no longer (`false`). */
  showing(on: boolean): void {
    this.set({ shown: Math.max(0, this.state.shown + (on ? 1 : -1)) });
  }
}

/** Whether undo or redo has a step now (read beside `usePlan(session, (s) => s.history)`). */
export const canUndoNow = (s: PlanSession): boolean => canUndo(s.get().history);
export const canRedoNow = (s: PlanSession): boolean => canRedo(s.get().history);

/* ---------- hooks: the parts' window on a session ---------- */

const NO_SUBSCRIBE = () => () => undefined;

/** A value of the session's state; the part draws again when it changes. Without a session: `fallback`. */
export function usePlan<T>(session: PlanSession | null, pick: (s: PlanState) => T): T | undefined {
  return useSyncExternalStore(
    session ? session.subscribe : NO_SUBSCRIBE,
    () => (session ? pick(session.get()) : undefined),
    () => (session ? pick(session.get()) : undefined),
  );
}

/** The person's initials as the session's owner has them now ('' when none are set). */
export function useInitialsOf(session: PlanSession | null): string {
  return useSyncExternalStore(
    session ? session.subscribeOwner : NO_SUBSCRIBE,
    () => session?.initials() ?? '',
    () => session?.initials() ?? '',
  );
}

/** A value of the desk's state. */
export function useDesk<T>(desk: PlanDesk, pick: (s: DeskState) => T): T {
  return useSyncExternalStore(
    desk.subscribe,
    () => pick(desk.get()),
    () => pick(desk.get()),
  );
}
