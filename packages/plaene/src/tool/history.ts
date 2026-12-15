import type { Calibration } from '../quantities/calibration.js';
import type { MarkupColumn } from './columns.js';
import type { TextComment } from './comment.js';
import type { PageComparison } from './compare.js';
import type { Markup } from './markup.js';
import type { NameFields, PageName } from './page-names.js';
import type { PagePlan } from './page-plan.js';
import type { RecognisedPage } from './recognised.js';
import type { RedactionMark } from './redact.js';
import type { Region } from './region.js';

/**
 * Undo and redo of what the planner drew on one PDF: its markings, the calibration of each page, the
 * regions with their own scale and the text comments of the comment view, as one state. Pure: every step keeps the state it replaced;
 * nothing is copied deeper than needed (the states are never changed in place).
 *
 * A run of small edits of one thing (typing a Betreff letter by letter) is one step: `record` with the
 * same `merge` key replaces the present state instead of adding one. `saved` is the state last written
 * to a file, so the tool knows whether there is something unsaved.
 */

export interface MarkingState {
  markups: readonly Markup[];
  /** The calibration of each page that has one, by page number. */
  calibrations: ReadonlyMap<number, Calibration>;
  /** The text comments (Hervorheben, Unterstreichen, Durchstreichen, Notiz, Text) with their replies. */
  comments: readonly TextComment[];
  /** The planner's own columns of the list (Text, Zahl, Auswahl, Formel), in their order; missing = none. Their values are on the markings. */
  columns?: readonly MarkupColumn[];
  /** The regions (Ausschnitte) with a scale of their own, of every page (`region.ts`); missing = none. */
  regions?: readonly Region[];
  /** The comparisons with a second page, one per page at most (`compare.ts`, PW7); missing = none. */
  comparisons?: readonly PageComparison[];
  /**
   * The working copy of the pages (Seiten bearbeiten, PW10, `page-plan.ts`): the pages the new PDF will have, in their
   * order and turn; missing = the PDF's own pages as they are. Part of the state so undo covers it; it is never
   * written into the marking file (it is the PDF's, written by „Speichern als …“).
   */
  pagePlan?: PagePlan;
  /**
   * The pages' names (Seiten benennen, PW11, `page-names.ts`), by the page of this PDF, in page order; missing = none.
   * Undo and the marking file carry them; a new PDF written from the pages gets them as bookmarks and page labels.
   */
  pageNames?: readonly PageName[];
  /** The fields of the title block the names are read from, with the box of the page size they belong to; missing = none. */
  nameFields?: NameFields;
  /**
   * The marks to blacken (Schwärzen, PW12, `redact.ts`), pending until „Schwärzen und speichern als …“; missing = none.
   * Undo covers them; the marking file keeps their rectangles, never a mark's term.
   */
  redactions?: readonly RedactionMark[];
  /**
   * The text recognised on scanned pages (Texterkennung, PW15, `recognised.ts`), one entry per page, in page order;
   * missing = none. Undo covers it (a recognition, a correction, „Erkannten Text verwerfen“), and the marking file keeps
   * it so it need not be read again.
   */
  recognised?: readonly RecognisedPage[];
}

export interface MarkingHistory {
  past: readonly MarkingState[];
  present: MarkingState;
  future: readonly MarkingState[];
  /** The state last saved (or loaded, or the empty start). */
  saved: MarkingState;
  /** The merge key of the last step, if it had one. */
  lastMerge: string | null;
}

/** How many steps back undo reaches. */
export const HISTORY_LIMIT = 200;

export const EMPTY_MARKINGS: MarkingState = { markups: [], calibrations: new Map(), comments: [] };

export function startHistory(state: MarkingState = EMPTY_MARKINGS): MarkingHistory {
  return { past: [], present: state, future: [], saved: state, lastMerge: null };
}

/**
 * A new state. With `merge`, a step right after one with the same key replaces it (so undo takes the
 * whole run back at once). A state identical to the present one changes nothing.
 */
export function record(h: MarkingHistory, next: MarkingState, merge?: string): MarkingHistory {
  if (next === h.present) return h;
  if (merge !== undefined && merge === h.lastMerge && h.past.length > 0) return { ...h, present: next, future: [] };
  const past = [...h.past, h.present];
  return { ...h, past: past.length > HISTORY_LIMIT ? past.slice(past.length - HISTORY_LIMIT) : past, present: next, future: [], lastMerge: merge ?? null };
}

export const canUndo = (h: MarkingHistory): boolean => h.past.length > 0;
export const canRedo = (h: MarkingHistory): boolean => h.future.length > 0;

export function undo(h: MarkingHistory): MarkingHistory {
  const back = h.past[h.past.length - 1];
  if (!back) return h;
  return { ...h, past: h.past.slice(0, -1), present: back, future: [h.present, ...h.future], lastMerge: null };
}

export function redo(h: MarkingHistory): MarkingHistory {
  const [next, ...rest] = h.future;
  if (!next) return h;
  return { ...h, past: [...h.past, h.present], present: next, future: rest, lastMerge: null };
}

/** The present state is now the saved one. */
export function markSaved(h: MarkingHistory): MarkingHistory {
  return { ...h, saved: h.present, lastMerge: null };
}

/** Whether something changed since the last save (or load, or the start). */
export const isUnsaved = (h: MarkingHistory): boolean => h.present !== h.saved;

/* ---------- small changes of a state ---------- */

/** The state with `markups` in place of its markings. */
export const withMarkups = (s: MarkingState, markups: readonly Markup[]): MarkingState => ({ ...s, markups });

/** The state with one marking changed (by id). */
export function changeMarkup(s: MarkingState, id: string, change: (m: Markup) => Markup): MarkingState {
  return withMarkups(
    s,
    s.markups.map((m) => (m.id === id ? change(m) : m)),
  );
}

/** The state without the marking `id`. */
export const removeMarkup = (s: MarkingState, id: string): MarkingState => withMarkups(s, s.markups.filter((m) => m.id !== id));

/** The state with `comments` in place of its comments. */
export const withComments = (s: MarkingState, comments: readonly TextComment[]): MarkingState => (comments === s.comments ? s : { ...s, comments });

/** The state with page `page` calibrated by `cal`. */
export function withCalibration(s: MarkingState, page: number, cal: Calibration): MarkingState {
  return { ...s, calibrations: new Map(s.calibrations).set(page, cal) };
}

/** The state without the calibration of page `page`; its regions stay as they are, each with its own scale. */
export function withoutCalibration(s: MarkingState, page: number): MarkingState {
  if (!s.calibrations.has(page)) return s;
  const calibrations = new Map(s.calibrations);
  calibrations.delete(page);
  return { ...s, calibrations };
}
