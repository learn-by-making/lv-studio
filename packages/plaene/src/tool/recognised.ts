import type { PageRect } from './comment.js';
import type { MarkingState } from './history.js';
import { findTerm, rasterFor, rectCovered } from './redact.js';
import type { Pixels } from './redact-pixels.js';
import type { PdfTextItem } from './text-select.js';

/**
 * Text recognised on a scanned page (PW15, „Texterkennung für Scans“): what a page without text says once a text
 * recognition read its picture. Pure: the recognition itself is injected through the host (`TextRecognition`, only in
 * the second file „PDF-Werkzeug mit Texterkennung“); here are its result as page data, the one merge of a page's
 * readable text, the planner's corrections and the words about it.
 *
 * - A page's readable text is its real text runs, or — only when it has none and was recognised — the recognised words
 *   as runs flagged `erkannt` (`readableItems`). Search, text marking, comments' quotes and page names read through
 *   that one place, so each knows its text is „erkannt, nicht geprüft“.
 * - Recognised words are never measured: the vector model of a page (`PageModel`, from which scales and quantities come)
 *   never holds them, so a number of a recognised word never reaches a scale or a quantity.
 * - A word below `UNSURE_BELOW` is „unsicher“; the planner may correct a word, then it is „geprüft“.
 */

/** The confidence (0 to 100) below which a recognised word is „unsicher“. */
export const UNSURE_BELOW = 60;
/** The resolution a page is drawn at for the recognition (a large sheet gets less: `recognitionRaster`). */
export const RECOGNITION_DPI = 300;
/** The characters the German model cannot return: it reads „×“ as „x“, „²“ as „?“ or „*“, „·“ as „-“. */
export const UNREADABLE_CHARS: readonly string[] = ['×', '²', '·'];

/** How far the picture was turned (clockwise) so that its text stood upright for the recognition. */
export type RecognitionTurn = 0 | 90 | 180 | 270;
export const RECOGNITION_TURNS: readonly RecognitionTurn[] = [0, 90, 180, 270];

/** A word as the recognition read it, in pixels of the picture it was handed (y down), with its line. */
export interface PixelWord {
  text: string;
  box: { x0: number; y0: number; x1: number; y1: number };
  /** 0 to 100. */
  confidence: number;
  /** The line it stands in, counted from 0 in reading order. */
  line: number;
}

/** What the recognition read on one page picture. */
export interface PictureReading {
  words: PixelWord[];
  lines: number;
  /** The turn the picture was read at (the words' boxes are already turned back to the picture as handed in). */
  turn: RecognitionTurn;
}

/** How far a reading is, for the words on screen. */
export interface RecognitionProgress {
  /** `drehung`: the turn of the text is tried; `lesen`: the picture is read (in `of` pieces). */
  step: 'vorbereiten' | 'drehung' | 'lesen';
  done: number;
  of: number;
}

/**
PDF-Werkzeug„PDF-Werkzeug mit Texterkennung“ does; the normal file and
 * LV-Studio do not). The shared parts never import an engine: they ask the session for this capability.
 */
export interface TextRecognition {
  /** The engine and its version, in words (kept with the result). */
  readonly engine: string;
  /** Why it cannot run in this browser, in words, or `null`. */
  unavailable(): string | null;
  /** Read one page picture (RGBA). Rejects with `RecognitionCancelled` after `cancel`. */
  read(picture: Pixels, opts?: { onProgress?: (p: RecognitionProgress) => void }): Promise<PictureReading>;
  /** Stop the reading under way (the engine is let go; the next reading starts it again). */
  cancel(): void;
}

/** The reason a reading stopped because the planner cancelled it. */
export class RecognitionCancelled extends Error {
  constructor() {
    super('abgebrochen');
    this.name = 'RecognitionCancelled';
  }
}

/** One recognised word on its page: page units (PDF points, y up). */
export interface RecognisedWord {
  text: string;
  rechteck: PageRect;
  /** 0 to 100. */
  sicherheit: number;
  /** Its line, from 0 in reading order. */
  zeile: number;
  /** Corrected or confirmed by the planner: then it is „geprüft“. */
  geprueft?: true;
}

/** The recognised text of one page. */
export interface RecognisedPage {
  seite: number;
  woerter: RecognisedWord[];
  zeilen: number;
  /** The turn the page was read at. */
  drehung: RecognitionTurn;
  /** The resolution of the picture that was read. */
  dpi: number;
  /** The engine and its version („Tesseract 5 (tesseract.js 7.0.0), Deutsch“). */
  verfahren: string;
  /** `YYYY-MM-DD`. */
  datum: string;
}

/** The picture's size for recognising a page of `width` × `height` points: `RECOGNITION_DPI`, capped as a redacted page is (an A0 sheet gets about 144 dpi). */
export const recognitionRaster = (width: number, height: number) => rasterFor(width, height, RECOGNITION_DPI);

/** `[a b c d e f]` mapping page units to the picture's pixels undone: pixels to page units, or `null` when it cannot be undone. */
function invert(t: readonly number[]): ((x: number, y: number) => { x: number; y: number }) | null {
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = t;
  const det = a * d - b * c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  return (x, y) => ({ x: (d * (x - e) - c * (y - f)) / det, y: (-b * (x - e) + a * (y - f)) / det });
}

const round2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * A reading of a page's picture as the page's recognised text: each word's box from pixels into page units through
 * the inverse of the picture's `transform` (pdf.js's viewport transform at the picture's scale). Words without letters
 * or digits are left out. `null` when the transform cannot be undone.
 */
export function recognisedPage(seite: number, reading: PictureReading, transform: readonly number[], dpi: number, verfahren: string, datum: string): RecognisedPage | null {
  const back = invert(transform);
  if (!back) return null;
  const woerter: RecognisedWord[] = [];
  for (const w of reading.words) {
    const text = w.text.trim();
    if (!/[\p{L}\p{N}]/u.test(text)) continue;
    const corners = [back(w.box.x0, w.box.y0), back(w.box.x1, w.box.y0), back(w.box.x0, w.box.y1), back(w.box.x1, w.box.y1)];
    const xs = corners.map((p) => p.x);
    const ys = corners.map((p) => p.y);
    woerter.push({
      text,
      rechteck: { x0: round2(Math.min(...xs)), y0: round2(Math.min(...ys)), x1: round2(Math.max(...xs)), y1: round2(Math.max(...ys)) },
      sicherheit: Math.max(0, Math.min(100, Math.round(w.confidence))),
      zeile: w.line,
    });
  }
  return { seite, woerter, zeilen: reading.lines, drehung: reading.turn, dpi: Math.round(dpi), verfahren, datum };
}

/** Whether a recognised word is „unsicher“: below `UNSURE_BELOW` and not checked by the planner. */
export const isUnsure = (w: RecognisedWord): boolean => w.geprueft !== true && w.sicherheit < UNSURE_BELOW;

/** Whether pdf.js's items of a page hold any text (a page with only white space has none: a scan). */
export const hasRealText = (items: readonly PdfTextItem[]): boolean => items.some((i) => (i.str ?? '').trim() !== '');

/**
 * The recognised words as text runs in pdf.js's form, flagged `erkannt`, in reading order: each word a run on its
 * line's baseline (the lowest edge of the line's words) with the line's height, so a selection and the search see one
 * line per recognised line.
 */
export function recognisedItems(p: RecognisedPage): PdfTextItem[] {
  const byLine = new Map<number, RecognisedWord[]>();
  for (const w of p.woerter) byLine.set(w.zeile, [...(byLine.get(w.zeile) ?? []), w]);
  const out: PdfTextItem[] = [];
  for (const line of [...byLine.keys()].sort((a, b) => a - b)) {
    const words = [...(byLine.get(line) ?? [])].sort((a, b) => a.rechteck.x0 - b.rechteck.x0);
    const base = Math.min(...words.map((w) => w.rechteck.y0));
    const height = Math.max(...words.map((w) => w.rechteck.y1)) - base;
    for (const w of words) {
      const width = w.rechteck.x1 - w.rechteck.x0;
      if (!(width > 0) || !(height > 0)) continue;
      out.push({ str: w.text, transform: [height, 0, 0, height, w.rechteck.x0, base], width, height, fontName: 'erkannt', erkannt: true });
    }
  }
  return out;
}

/**
 * The one place a page's readable text comes from: its real text runs, or, when it has none and was recognised, the
 * recognised words (`erkannt: true`). A page with some real text keeps it alone (the recognition reads only pages
 * without text).
 */
export function readableItems(real: readonly PdfTextItem[], recognised: RecognisedPage | undefined): { items: PdfTextItem[]; erkannt: boolean } {
  if (hasRealText(real) || !recognised || recognised.woerter.length === 0) return { items: [...real], erkannt: false };
  return { items: recognisedItems(recognised), erkannt: true };
}

/* ---------- in the marking state ---------- */

/** The recognised text of page `page`, or `undefined`. */
export const recognisedOf = (s: MarkingState, page: number): RecognisedPage | undefined => s.recognised?.find((r) => r.seite === page);

/** The state with `p` as its page's recognised text (replacing what was recognised there before). */
export function withRecognised(s: MarkingState, p: RecognisedPage): MarkingState {
  const rest = (s.recognised ?? []).filter((r) => r.seite !== p.seite);
  return { ...s, recognised: [...rest, p].sort((a, b) => a.seite - b.seite) };
}

/** The state without the recognised text of `pages` (all pages when `null`): „Erkannten Text verwerfen“. */
export function withoutRecognised(s: MarkingState, pages: readonly number[] | null): MarkingState {
  if (!s.recognised || s.recognised.length === 0) return s;
  const rest = pages === null ? [] : s.recognised.filter((r) => !pages.includes(r.seite));
  if (rest.length === s.recognised.length) return s;
  const { recognised: _, ...without } = s;
  return rest.length > 0 ? { ...without, recognised: rest } : without;
}

/**
 * The planner corrects word `index` of page `page`: its text becomes `text` and the word „geprüft“; an empty text takes
 * the word away. The state as it was when there is no such word.
 */
export function correctWord(s: MarkingState, page: number, index: number, text: string): MarkingState {
  const p = recognisedOf(s, page);
  const w = p?.woerter[index];
  if (!p || !w) return s;
  const t = text.trim();
  const woerter = t === '' ? p.woerter.filter((_, i) => i !== index) : p.woerter.map((x, i) => (i === index ? { ...x, text: t, geprueft: true as const } : x));
  return withRecognised(s, { ...p, woerter });
}

/** The counts said about a page's recognised text. */
export function recognitionCounts(p: RecognisedPage): { words: number; unsure: number; checked: number; turn: RecognitionTurn } {
  return { words: p.woerter.length, unsure: p.woerter.filter(isUnsure).length, checked: p.woerter.filter((w) => w.geprueft).length, turn: p.drehung };
}

/** Whether a text holds a character the recognition cannot read (so a term with one is never found in recognised text). */
export const holdsUnreadable = (text: string): boolean => UNREADABLE_CHARS.some((c) => text.includes(c));

/* ---------- „Schwärzen“ with the recognition (PW15) ---------- */

/**
 * The redacted texts the recognition reads in a page's result picture (or in the picture of a scanned page left as it
 * is) outside every bar: each of `texts` found in the recognised words with the redaction's own matcher (`findTerm`),
 * where its words' box does not lie wholly under `bars`. Empty: nothing readable outside a bar — which says only what the
 * recognition read; it can miss text.
 */
export function recognisedLeaks(words: readonly RecognisedWord[], texts: readonly string[], bars: readonly PageRect[] = []): { text: string; rect: PageRect | null }[] {
  if (words.length === 0) return [];
  const items = recognisedItems({ seite: 1, woerter: [...words], zeilen: 0, drehung: 0, dpi: 0, verfahren: '', datum: '' });
  const out: { text: string; rect: PageRect | null }[] = [];
  for (const text of texts) {
    for (const f of findTerm([{ page: 1, items }], text)) {
      if (f.rect && bars.length > 0 && rectCovered(f.rect, bars)) continue;
      out.push({ text, rect: f.rect });
    }
  }
  return out;
}

/**
 * The pages of a plan the recognition found a redacted text on outside the bars (`overhang` `erkannt`) that are written
 * with the planner's own areas, but whose result picture she has not confirmed yet: not to be written so.
 */
export const recognisedUnlooked = (plan: readonly { page: number; whole: boolean; own: readonly PageRect[]; looked: boolean; overhang: string | null }[]): number[] =>
  plan.filter((p) => !p.whole && p.overhang === 'erkannt' && !(p.looked && p.own.length > 0)).map((p) => p.page);

/** How many characters the recognised text of `pages` takes in the marking file, about (to say what keeping it costs). */
export function recognisedFileSize(pages: readonly RecognisedPage[]): number {
  // per word: its text and about 60 characters of numbers and names; per page about 120
  return pages.reduce((n, p) => n + 120 + p.woerter.reduce((m, w) => m + w.text.length + 60, 0), 0);
}
