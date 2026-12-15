import type { Point } from '../view/types.js';
import type { PageRect, TextComment } from './comment.js';
import type { MarkingState } from './history.js';
import type { Markup, MarkupKind } from './markup.js';
import { fieldsOnPage, NAME_FIELD_KINDS, type NameFields, type PageName } from './page-names.js';
import { LIGATURES, oddChars, type PageLook, type ScanKind, scanKindOf } from './redact-scan.js';
import type { PdfTextItem } from './text-select.js';

/**
 * Schwärzen (PW12), the pure part: the marks the planner sets (rectangles drawn, or every hit of a search term), where
 * a term stands on a page (from pdf.js's text items and from what pdf.js draws, `drawnTextOf`), which texts lie under
 * the marks, how many pixels a page's picture gets, the bars drawn into those pixels, what the planner is told before
 * saving (with the pages not marked on which a redacted text still stands: `ExtraPage`), and the marking file of the
 * new PDF and its name. Writing the PDF and its self-check are `@lv-studio/pdf-aendern`'s (`writeRedacted`, `verifyRedacted`); the
 * page's picture is drawn by pdf.js in the viewer.
 *
 * Marks are part of the marking state (`MarkingState.redactions`), so undo covers adding and removing them and the
 * marking file of the open PDF keeps them for later — as rectangles only: a mark's term (`begriff`) is held in memory
 * and never written, because the term itself is what is to be hidden (`marking-file.ts`). A mark read back from a file
 * is a plain area.
 *
 * A mark of a term covers a whole text run of pdf.js (the item the term stands in, often a word or a line of a title
 * block): where a letter sits inside a run is not in the text content, and a bar cut by an estimate could leave the
 * edge of a letter standing. More is blackened rather than less. Even a whole run's box is only what pdf.js reports: what
 * the font paints may stand beside it, so the view proves each picture in pixels (`redact-pixels.ts`, `PlannedPicture`'s
 * `pixelProof`) and grows the bars where it must.
 */

/** A rectangle to blacken on a page (page units, y up); with `begriff`, one hit of a search term redacted everywhere. */
export interface RedactionMark {
  id: string;
  seite: number;
  rechteck: PageRect;
  /** The search term this mark is a hit of; missing: an area drawn (or a single hit marked as an area). Never stored in a file. */
  begriff?: string;
  /**
   * Where a term's hit is, when not in the page's text: `anmerkung`, an annotation (its words, or the text its appearance
   * draws: the rectangle is the annotation's); `ohne-ort`, drawn by the page where no text run shows it (a pattern, more
   * often than the text runs hold it): there is no place for a bar, so the page is blackened as a whole unless the
   * planner takes it over (`redactionPlan`); the rectangle is the page's box. In memory only, like `begriff`; an
   * `ohne-ort` mark is never written into a marking file.
   */
  ort?: 'anmerkung' | 'ohne-ort';
}

/** How far every bar reaches beyond its mark, in page units (2 pt ≈ 0,7 mm), so the soft edge of a glyph is under the bar too. */
export const REDACTION_PAD = 2;
/** The resolution a redacted page is drawn at, in dpi, unless the pixels would be too many. */
export const REDACTION_DPI = 200;
/** The most pixels a redacted page's picture gets (an A0 sheet then has about 144 dpi). */
export const REDACTION_MAX_PIXELS = 32_000_000;
/** The longest side of a picture in pixels (browsers do not draw larger canvases). */
export const REDACTION_MAX_SIDE = 16_384;
/** How strongly the picture is compressed (JPEG quality 0…1). */
export const REDACTION_JPEG_QUALITY = 0.9;
/** The kinds of marking whose words stand on the plan at their place: dropped from the new marking file when that place is blackened. */
export const WORDED_KINDS: readonly MarkupKind[] = ['text', 'legende', 'stempel'];

/* ---------- matching a term ---------- */

/*
 * The same matching and the same reading of drawn text as `@lv-studio/pdf-aendern`'s `terms.ts` and `drawn.ts` (its
 * writer's gate and its self-check), kept here as a copy of a few lines so that what loads plaene does not reach
 * pdf-aendern (the standalone Wandler's guard, `tool-frame.test.ts`); `redact.test.ts` proves the two agree, case by
 * case. Both sides of a match are folded to letters and digits: case folded both ways (upper, then lower: „ı“ and
 * „İ“ as „i“, „ſ“ as „s“, „ß“ and „ẞ“ as „ss“, „ς“ as „σ“), letters with a stroke as their base letter („ø“ → „o“),
 * no diacritics (combining or drawn as a glyph of their own: „Mu¨ller“ is „Müller“), compatibility forms undone
 * (ligatures, no-break and thin spaces, fullwidth), no white space, punctuation, hyphens, soft hyphens or invisible
 * characters. Letters of neighbouring words can so form a term („Kim“ in „Ski mit“): for a redaction that is the safe
 * side, and the planner sees every hit.
 */

const SPACING_MODIFIERS = /[\u02B9-\u02FF]/gu;

/** Letters NFKD does not take apart, as the letters they are read as (pdf-aendern's `STROKED`). */
const STROKED: Readonly<Record<string, string>> = { ø: 'o', ł: 'l', đ: 'd', ħ: 'h', ŧ: 't', ƀ: 'b', ɨ: 'i', æ: 'ae', œ: 'oe', ß: 'ss', ς: 'σ' };
const STROKED_ANY = new RegExp(`[${Object.keys(STROKED).join('')}]`, 'gu');

/** One character as the matching sees it: letters and digits, folded case, no diacritics; may be empty or several. */
export const foldChar = (ch: string): string =>
  ch
    .normalize('NFKD')
    .replace(SPACING_MODIFIERS, '')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .toLowerCase()
    .normalize('NFKD')
    .replace(SPACING_MODIFIERS, '')
    .replace(/\p{M}/gu, '')
    .replace(STROKED_ANY, (c) => STROKED[c] ?? c)
    .replace(/[^\p{L}\p{N}]/gu, '');

/** A text as the matching sees it (`foldChar` of each character, joined). */
export const foldText = foldChar;

/** A term as typed, tidied: NFC, white space collapsed, trimmed. */
export const tidyTerm = (s: string): string => s.normalize('NFC').replace(/\s+/gu, ' ').trim();

/** Whether `text` contains `term`; a term that folds to nothing is contained nowhere. */
export function containsTerm(text: string, term: string): boolean {
  const t = foldText(term);
  return t !== '' && foldText(text).includes(t);
}

/** The first of `terms` that `text` contains, or `null`. */
export const termIn = (text: string, terms: readonly string[]): string | null => terms.find((t) => containsTerm(text, t)) ?? null;

/** The shortest term redacted everywhere (pdf-aendern's `MIN_TERM_CHARS`): three letters or digits; a shorter place is redacted as an area. */
export const MIN_TERM_CHARS = 3;

/** Whether a typed term is too short to redact everywhere. */
export const termTooShort = (term: string): boolean => foldText(term).length < MIN_TERM_CHARS;

/** The shortest text of an area looked for beyond the redacted pages, and in binary data (pdf-aendern's `BYTE_CHECK_MIN_CHARS`). */
export const BYTE_CHECK_MIN_CHARS = 4;

/* ---------- the text pdf.js draws ---------- */

/** pdf.js's operator codes read here (pdf-aendern's `PDFJS_OPS`). */
export const PDFJS_OPS = { showText: 44, showSpacedText: 45, nextLineShowText: 46, nextLineSetSpacingShowText: 47, beginAnnotation: 80, endAnnotation: 81 } as const;

/** How the drawn text is read: every annotation, its appearance drawn (`getOperatorList` options). */
export const DRAWN_TEXT_OPTIONS = { intent: 'any', annotationMode: 1 } as const;

export interface DrawnAnnotation {
  id: string;
  rect: number[];
  text: string;
}

/** The text a page draws: its own content, and each annotation's appearance apart. */
export interface DrawnText {
  content: string;
  annotations: DrawnAnnotation[];
}

export interface OperatorListLike {
  fnArray: ArrayLike<number>;
  argsArray: ArrayLike<unknown>;
}

const isOpList = (v: unknown): v is OperatorListLike => !!v && typeof v === 'object' && 'fnArray' in v && 'argsArray' in v;

function glyphs(v: unknown, depth = 0): string {
  if (depth > 4 || !v || typeof v !== 'object') return '';
  if (Array.isArray(v)) return v.map((x) => glyphs(x, depth + 1)).join('');
  const u = (v as { unicode?: unknown }).unicode;
  return typeof u === 'string' ? u : '';
}

function nestedLists(v: unknown, out: OperatorListLike[], depth = 0): void {
  if (depth > 6 || !v || typeof v !== 'object' || ArrayBuffer.isView(v)) return;
  if (isOpList(v)) {
    out.push(v);
    return;
  }
  if (Array.isArray(v)) for (const x of v) nestedLists(x, out, depth + 1);
}

/**
 * The text pdf.js would paint, from a page's operator list (read with `DRAWN_TEXT_OPTIONS`): every glyph's `unicode`, in
 * drawing order, the page's own and each annotation's appearance apart (between `beginAnnotation` and `endAnnotation`),
 * operator lists nested in arguments (a pattern's) included. Text outside the crop box or under a clip is in it too.
 */
export function drawnTextOf(list: OperatorListLike, depth = 0): DrawnText {
  const out: DrawnText = { content: '', annotations: [] };
  let open: DrawnAnnotation | null = null;
  const show = new Set<number>([PDFJS_OPS.showText, PDFJS_OPS.showSpacedText, PDFJS_OPS.nextLineShowText, PDFJS_OPS.nextLineSetSpacingShowText]);
  for (let i = 0; i < list.fnArray.length; i += 1) {
    const fn = list.fnArray[i] as number;
    const args = list.argsArray[i];
    if (fn === PDFJS_OPS.beginAnnotation) {
      const a = Array.isArray(args) ? args : [];
      open = { id: String(a[0] ?? ''), rect: Array.isArray(a[1]) || ArrayBuffer.isView(a[1]) ? Array.from(a[1] as ArrayLike<number>) : [], text: '' };
      continue;
    }
    if (fn === PDFJS_OPS.endAnnotation) {
      if (open) out.annotations.push(open);
      open = null;
      continue;
    }
    let text = show.has(fn) ? glyphs(args) : '';
    if (depth < 4) {
      const inner: OperatorListLike[] = [];
      nestedLists(args, inner);
      for (const l of inner) {
        const d = drawnTextOf(l, depth + 1);
        text += d.content + d.annotations.map((x) => x.text).join('');
      }
    }
    if (text === '') continue;
    if (open) open.text += text;
    else out.content += text;
  }
  if (open) out.annotations.push(open);
  return out;
}

/** The words of an area's text the marking file is checked for: runs of letters and digits of at least `BYTE_CHECK_MIN_CHARS` characters. */
export const areaWords = (texts: readonly string[]): string[] => [...new Set(texts.flatMap((t) => t.split(/[^\p{L}\p{N}]+/u)).filter((w) => foldText(w).length >= BYTE_CHECK_MIN_CHARS))];

/* ---------- the marks in the marking state ---------- */

export const redactionsOf = (s: MarkingState): readonly RedactionMark[] => s.redactions ?? [];

/** The state with `marks` as its marks (none left: the field goes). */
export function withRedactions(s: MarkingState, marks: readonly RedactionMark[]): MarkingState {
  if (marks.length > 0) return { ...s, redactions: marks };
  if (s.redactions === undefined) return s;
  const { redactions: _, ...rest } = s;
  return rest;
}

/** The state with `marks` added. */
export const addRedactions = (s: MarkingState, marks: readonly RedactionMark[]): MarkingState => (marks.length === 0 ? s : withRedactions(s, [...redactionsOf(s), ...marks]));

/** The state without the mark `id`. */
export const removeRedaction = (s: MarkingState, id: string): MarkingState => withRedactions(s, redactionsOf(s).filter((m) => m.id !== id));

/** The state without every mark of the term `term`. */
export const removeRedactionTerm = (s: MarkingState, term: string): MarkingState => withRedactions(s, redactionsOf(s).filter((m) => m.begriff !== term));

/** The terms redacted everywhere, in the order they were marked. */
export const redactionTerms = (marks: readonly RedactionMark[]): string[] => [...new Set(marks.flatMap((m) => (m.begriff ? [m.begriff] : [])))];

/** The pages with a mark, ascending. */
export const redactionPages = (marks: readonly RedactionMark[]): number[] => [...new Set(marks.map((m) => m.seite))].sort((a, b) => a - b);

/** A normalised rectangle (x0 < x1, y0 < y1) by two corners. */
export const markRect = (a: Point, b: Point): PageRect => ({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });

/** Whether a rectangle has an area worth a bar (both sides at least a point). */
export const markHasArea = (r: PageRect): boolean => r.x1 - r.x0 >= 1 && r.y1 - r.y0 >= 1;

/** `r` grown by `pad` on every side. */
export const padRect = (r: PageRect, pad: number): PageRect => ({ x0: Math.min(r.x0, r.x1) - pad, y0: Math.min(r.y0, r.y1) - pad, x1: Math.max(r.x0, r.x1) + pad, y1: Math.max(r.y0, r.y1) + pad });

/** Whether two rectangles share area or touch. */
export const rectsMeet = (a: PageRect, b: PageRect): boolean => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;

const inRect = (p: Point, r: PageRect): boolean => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1;

/** The bars of one page: its marks grown by `REDACTION_PAD` (an `ohne-ort` hit has no place for a bar). */
export const barsOn = (marks: readonly RedactionMark[], page: number): PageRect[] => marks.filter((m) => m.seite === page && m.ort !== 'ohne-ort').map((m) => padRect(m.rechteck, REDACTION_PAD));

/* ---------- where text stands ---------- */

/**
 * The rectangle a text item of pdf.js covers (page units, axis-parallel): its run from the baseline's start along its
 * direction by its width, from a little below the baseline (descenders) to a little above its height (accents), turned
 * as the run is turned. `null` for an item without text or position.
 */
export function itemBox(item: PdfTextItem): PageRect | null {
  const t = item.transform;
  const s = item.str ?? '';
  if (!t || t.length < 6 || s.trim() === '') return null;
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = t;
  if (![a, b, c, d, e, f].every(Number.isFinite)) return null;
  const along = Math.hypot(a, b);
  const up = Math.hypot(c, d);
  if (!(along > 0) && !(up > 0)) return null;
  const ux = along > 0 ? a / along : d / up;
  const uy = along > 0 ? b / along : -c / up;
  const vx = up > 0 ? c / up : -uy;
  const vy = up > 0 ? d / up : ux;
  const h = typeof item.height === 'number' && item.height > 0 ? item.height : up > 0 ? up : along;
  // without a width (pdf.js always gives one), a wide guess: one height per character
  const w = typeof item.width === 'number' && item.width > 0 ? item.width : h * [...s].length;
  const lo = -0.35 * h;
  const hi = 1.1 * h;
  const corners = [
    [e + vx * lo, f + vy * lo],
    [e + ux * w + vx * lo, f + uy * w + vy * lo],
    [e + vx * hi, f + vy * hi],
    [e + ux * w + vx * hi, f + uy * w + vy * hi],
  ];
  const xs = corners.map((p) => p[0] as number);
  const ys = corners.map((p) => p[1] as number);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/**
 * The items of a page in reading order by their place: lines from top to bottom (a baseline within half a line's height
 * of the line's first is the same line), each from left to right. A CAD export that writes each glyph with its own
 * position, last letter first, reads so as it is seen. Items without a position keep their drawing order at the end.
 */
export function readingOrder(items: readonly PdfTextItem[]): number[] {
  return orderByPlace(
    items,
    items.map((_, i) => i),
    0,
  );
}

/** An item's height (pdf.js's, else the length of its up vector), at least 1. */
const heightOf = (it: PdfTextItem): number => (typeof it.height === 'number' && it.height > 0 ? it.height : Math.max(1, Math.hypot(it.transform?.[2] ?? 0, it.transform?.[3] ?? 0)));

/**
 * The items `which` of a page in reading order along the writing direction `deg` (degrees, 0 = left to right, 90 = bottom
 * to top): the positions turned back by `deg`, then as `readingOrder` — lines across the direction from top to bottom,
 * each along it. Items without a position keep their drawing order at the end.
 */
export function orderByPlace(items: readonly PdfTextItem[], which: readonly number[], deg: number): number[] {
  const cos = Math.cos((deg * Math.PI) / 180);
  const sin = Math.sin((deg * Math.PI) / 180);
  const placed: { i: number; x: number; y: number; h: number }[] = [];
  const rest: number[] = [];
  for (const i of which) {
    const it = items[i] as PdfTextItem;
    const t = it.transform;
    const px = t?.[4];
    const py = t?.[5];
    if (!t || typeof px !== 'number' || typeof py !== 'number' || !Number.isFinite(px) || !Number.isFinite(py)) rest.push(i);
    else placed.push({ i, x: px * cos + py * sin, y: -px * sin + py * cos, h: heightOf(it) });
  }
  placed.sort((a, b) => b.y - a.y || a.x - b.x);
  const out: number[] = [];
  let line: typeof placed = [];
  const flush = () => {
    out.push(...line.sort((a, b) => a.x - b.x).map((p) => p.i));
    line = [];
  };
  for (const p of placed) {
    const first = line[0];
    if (first && Math.abs(first.y - p.y) > first.h / 2) flush();
    line.push(p);
  }
  flush();
  return [...out, ...rest];
}

/** Each character folded once (`foldChar` is the same for the same character). */
const CHAR_FOLDS = new Map<string, string>();
const foldOne = (ch: string): string => {
  let c = CHAR_FOLDS.get(ch);
  if (c === undefined) {
    c = foldChar(ch);
    if (CHAR_FOLDS.size < 65_536) CHAR_FOLDS.set(ch, c);
  }
  return c;
};

/** The folded text of `items` in the order `order`, and for each folded character the item it comes from. */
function foldRuns(items: readonly PdfTextItem[], order: readonly number[]): { text: string; owner: number[] } {
  const parts: string[] = [];
  const owner: number[] = [];
  for (const i of order) {
    // folded character by character (the same as folding the whole text), so each character knows its run
    for (const ch of items[i]?.str ?? '') {
      const c = foldOne(ch);
      parts.push(c);
      for (let k = 0; k < c.length; k += 1) owner.push(i);
    }
  }
  return { text: parts.join(''), owner };
}

/** The step writing directions are grouped by (`directionOf`), in degrees. */
export const DIRECTION_STEP = 5;

/**
 * The writing direction of an item in degrees (0 = left to right, 90 = bottom to top, 180 = mirrored or upside down …),
 * from its transform, rounded to `DIRECTION_STEP` and brought into 0…355; `null` without a position.
 */
export function directionOf(item: PdfTextItem): number | null {
  const t = item.transform;
  if (!t || t.length < 6) return null;
  const [a = 0, b = 0, c = 0, d = 0] = t;
  const ang = Math.hypot(a, b) > 0 ? Math.atan2(b, a) : Math.hypot(c, d) > 0 ? Math.atan2(-c, d) : Number.NaN;
  if (!Number.isFinite(ang)) return null;
  const deg = Math.round((ang * 180) / Math.PI / DIRECTION_STEP) * DIRECTION_STEP;
  return ((deg % 360) + 360) % 360;
}

/** A page's items with text grouped by their writing direction (`directionOf`); items without a position are in no group. */
export function directionGroups(items: readonly PdfTextItem[]): Map<number, number[]> {
  const out = new Map<number, number[]>();
  items.forEach((it, i) => {
    if (foldText(it.str ?? '') === '') return;
    const d = directionOf(it);
    if (d === null) return;
    const g = out.get(d);
    if (g) g.push(i);
    else out.set(d, [i]);
  });
  return out;
}

/** How far below a run the next line of a column may stand, in the run's heights (baseline to baseline). */
export const COLUMN_NEXT_LINE = 1.6;

/**
 * The page's text read in columns: each run joined with the run directly below it that overlaps it along its direction
 * (the next baseline between half a line and `COLUMN_NEXT_LINE` lines further, the nearest one, then the one overlapping
 * most), and that one with the one below it, and so on — so a name wrapped in a table cell reads whole, even when the cell
 * beside it is drawn between its two lines. Each chain from a run with none above it; runs of each writing direction apart.
 */
export function columnChains(items: readonly PdfTextItem[]): number[][] {
  const chains: number[][] = [];
  for (const [deg, group] of directionGroups(items)) {
    const cos = Math.cos((deg * Math.PI) / 180);
    const sin = Math.sin((deg * Math.PI) / 180);
    const runs = group.map((i) => {
      const it = items[i] as PdfTextItem;
      const t = it.transform as number[];
      const x = (t[4] as number) * cos + (t[5] as number) * sin;
      const y = -(t[4] as number) * sin + (t[5] as number) * cos;
      const w = typeof it.width === 'number' && it.width > 0 ? it.width : heightOf(it) * [...(it.str ?? '')].length;
      return { i, x0: x, x1: x + w, y, h: heightOf(it) };
    });
    const byY = [...runs].sort((a, b) => a.y - b.y);
    const ys = byY.map((r) => r.y);
    // the first index in `byY` whose baseline is at least `y`
    const from = (y: number): number => {
      let lo = 0;
      let hi = ys.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if ((ys[mid] as number) < y) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };
    const next = new Map<number, number>();
    const hasAbove = new Set<number>();
    for (const a of runs) {
      let best: (typeof runs)[number] | null = null;
      let bestOverlap = 0;
      for (let k = from(a.y - COLUMN_NEXT_LINE * a.h); k < byY.length; k += 1) {
        const b = byY[k] as (typeof runs)[number];
        if (b.y > a.y - a.h / 2) break;
        const overlap = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
        if (overlap <= 0 || b.i === a.i) continue;
        if (!best || b.y > best.y + 1e-6 || (Math.abs(b.y - best.y) <= 1e-6 && overlap > bestOverlap)) {
          best = b;
          bestOverlap = overlap;
        }
      }
      if (best) {
        next.set(a.i, best.i);
        hasAbove.add(best.i);
      }
    }
    for (const a of runs) {
      if (hasAbove.has(a.i) || !next.has(a.i)) continue;
      const chain = [a.i];
      const seen = new Set(chain);
      for (let n = next.get(a.i); n !== undefined && !seen.has(n); n = next.get(n)) {
        chain.push(n);
        seen.add(n);
      }
      chains.push(chain);
    }
  }
  return chains;
}

interface FoldedRuns {
  drawing: { text: string; owner: number[] };
  /** Every reading searched: drawing order, reading order by place, each writing direction by place, each column chain. */
  readings: { text: string; owner: number[] }[];
  /** The orders of the items the readings are made of, in the same order. */
  orders: number[][];
}

/**
 * A page's runs folded in every reading the search uses: drawing order; reading order by place; when the page has more
 * than one writing direction or another than left to right, each direction's runs by place along it; and each column
 * chain (`columnChains`). Read once per list of items (the search runs on every key).
 */
const FOLDED = new WeakMap<readonly PdfTextItem[], FoldedRuns>();
function foldedRuns(items: readonly PdfTextItem[]): FoldedRuns {
  let f = FOLDED.get(items);
  if (!f) {
    const orders = [items.map((_, i) => i), readingOrder(items)];
    const groups = directionGroups(items);
    if (groups.size > 1 || (groups.size === 1 && !groups.has(0))) for (const [deg, group] of groups) orders.push(orderByPlace(items, group, deg));
    for (const chain of columnChains(items)) orders.push(chain);
    const readings = orders.map((o) => foldRuns(items, o));
    f = { drawing: readings[0] as { text: string; owner: number[] }, readings, orders };
    FOLDED.set(items, f);
  }
  return f;
}

/** The sign an unreadable character stands as in a reading with wildcards (`wildOccurrences`): no letter folds to it. */
const WILD = '\u0000';

/** The folded text of `items` in `order` as `foldRuns`, but each of `odd` standing between two letters of its item as `WILD`. */
function foldRunsOdd(items: readonly PdfTextItem[], order: readonly number[], odd: string): { text: string; owner: number[] } {
  const parts: string[] = [];
  const owner: number[] = [];
  for (const i of order) {
    const s = [...(items[i]?.str ?? '')];
    s.forEach((ch, k) => {
      const wild = k > 0 && k + 1 < s.length && odd.includes(ch) && /\p{L}/u.test(s[k - 1] as string) && /\p{L}/u.test(s[k + 1] as string);
      const c = wild ? WILD : foldOne(ch);
      parts.push(c);
      for (let n = 0; n < c.length; n += 1) owner.push(i);
    });
  }
  return { text: parts.join(''), owner };
}

/**
 * Hits of a term (folded, `key`) where ONE unreadable character (`odd`, `oddChars`: a glyph its font does not map to
 * letters, standing between two letters) takes the place of a ligature of the term (ff, fi, fl, ffi, ffl, ft, st —
 * `LIGATURES`): „Ho?nger“ is a hit of „Hofinger“. Every reading of the page as `termOccurrences` reads it. The risk is
 * on the safe side: a word that only resembles the term there (another letter under the unreadable glyph) is barred
 * too, and the planner sees each hit in the list.
 */
function wildOccurrences(items: readonly PdfTextItem[], key: string, odd: string): number[][] {
  const patterns = new Set<string>();
  for (const lig of LIGATURES) for (let j = key.indexOf(lig); j >= 0; j = key.indexOf(lig, j + 1)) patterns.add(`${key.slice(0, j)}${WILD}${key.slice(j + lig.length)}`);
  if (patterns.size === 0) return [];
  const out: number[][] = [];
  for (const order of foldedRuns(items).orders) {
    const { text, owner } = foldRunsOdd(items, order, odd);
    if (!text.includes(WILD)) continue;
    for (const p of patterns) for (let at = text.indexOf(p); at >= 0; at = text.indexOf(p, at + 1)) out.push([...new Set(owner.slice(at, at + p.length))].sort((a, b) => a - b));
  }
  return out;
}

/** A page's drawn text folded, once per reading. */
const FOLDED_DRAWN = new WeakMap<DrawnText, string>();
function foldedDrawn(d: DrawnText): string {
  let f = FOLDED_DRAWN.get(d);
  if (f === undefined) {
    f = [...d.content].map(foldOne).join('');
    FOLDED_DRAWN.set(d, f);
  }
  return f;
}

/** How often `key` (folded) stands in `text` (folded), overlapping hits counted. */
export function countFolded(text: string, key: string): number {
  if (key === '') return 0;
  let n = 0;
  for (let at = text.indexOf(key); at >= 0; at = text.indexOf(key, at + 1)) n += 1;
  return n;
}

/**
 * Every hit of `term` in a page's items: for each, the items it spans (ascending). The items are read as one text in
 * pdf.js's drawing order — so a hit across two runs, or over a line's end with a hyphen, is found — and again in reading
 * order by their place (`readingOrder`), by place along each writing direction (`orderByPlace`: a vertical label drawn
 * glyph by glyph) and down each column (`columnChains`: a name wrapped in a table cell); a hit found several ways counts
 * once. Case, compatibility forms and white space do not count, as in `containsTerm`. `odd`: the page's unreadable
 * characters (`oddChars`); one of them may stand for a ligature of the term (`wildOccurrences`).
 */
export function termOccurrences(items: readonly PdfTextItem[], term: string, odd = ''): number[][] {
  const key = foldText(term);
  if (key === '') return [];
  const seen = new Map<string, number[]>();
  const folded = foldedRuns(items);
  for (const { text, owner } of folded.readings) {
    for (let at = text.indexOf(key); at >= 0; at = text.indexOf(key, at + 1)) {
      const span = [...new Set(owner.slice(at, at + key.length))].sort((a, b) => a - b);
      seen.set(span.join(','), span);
    }
  }
  if (odd !== '') for (const span of wildOccurrences(items, key, odd)) seen.set(span.join(','), span);
  return [...seen.values()];
}

/** How often `term` stands in a page's items read in drawing order (the order pdf.js draws them in). */
export const termCountInRuns = (items: readonly PdfTextItem[], term: string): number => countFolded(foldedRuns(items).drawing.text, foldText(term));

/** How often `term` stands in what a page draws (its own content, in drawing order). */
export const termCountDrawn = (drawn: DrawnText, term: string): number => countFolded(foldedDrawn(drawn), foldText(term));

/**
 * Every place `term` stands on a page: the boxes of the text items its hits span (`termOccurrences`: across runs, in
 * drawing and in reading order). One box per item, however many hits it has.
 */
export function termBoxes(items: readonly PdfTextItem[], term: string, odd = ''): PageRect[] {
  const hit = new Set(termOccurrences(items, term, odd).flat());
  return [...hit]
    .sort((a, b) => a - b)
    .map((i) => itemBox(items[i] as PdfTextItem))
    .filter((b): b is PageRect => b !== null);
}

/** Every string in a plain value (pdf.js's annotation data: its text, author, rich text, a field's value …), nested. */
function stringsIn(v: unknown, out: string[], depth = 0): string[] {
  if (depth > 6) return out;
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) stringsIn(x, out, depth + 1);
  else if (v && typeof v === 'object' && !ArrayBuffer.isView(v)) for (const x of Object.values(v)) stringsIn(x, out, depth + 1);
  return out;
}

/**
 * The places of a page's annotations (as pdf.js's `getAnnotations` gives them) any of whose words hold `term`: their
 * rectangles. A hit in a note, a free text or a form field's value is a hit like one in the page's text: marked, the
 * page becomes a picture and its annotations go.
 */
export function annotationHits(annotations: readonly unknown[], term: string): PageRect[] {
  const out: PageRect[] = [];
  for (const a of annotations) {
    const rect = (a as { rect?: unknown }).rect;
    if (!Array.isArray(rect) || rect.length !== 4 || !rect.every((x) => typeof x === 'number' && Number.isFinite(x))) continue;
    if (!stringsIn(a, []).some((s) => containsTerm(s, term))) continue;
    const [x0, y0, x1, y1] = rect as number[];
    out.push({ x0: Math.min(x0 as number, x1 as number), y0: Math.min(y0 as number, y1 as number), x1: Math.max(x0 as number, x1 as number), y1: Math.max(y0 as number, y1 as number) });
  }
  return out;
}

/** What the one search reads of a page: its text runs, its annotations (pdf.js's `getAnnotations`) and what it draws. */
export interface SearchPage {
  page: number;
  items: readonly PdfTextItem[];
  annotations?: readonly unknown[];
  drawn?: DrawnText | null;
  /** The page's box (page units), the rectangle of a hit without a place. */
  box?: PageRect | null;
  /** The characters pdf.js reads for codes its font does not map (pdf-aendern's `unreadableChars`), for `oddChars`. */
  unreadable?: string;
}

/**
 * One hit of the one search: `text`, in the page's text runs (`items`, their box `rect`); `anmerkung`, in an annotation's
 * words or its appearance (its rectangle); `ohne-ort`, drawn by the page more often than its text runs hold it (in a
 * pattern, for instance): the tool cannot show where, and it may be visible.
 */
export interface TermFind {
  page: number;
  how: 'text' | 'anmerkung' | 'ohne-ort';
  rect: PageRect | null;
  /** The items it spans (`text` only). */
  items: number[];
  /** The text it stands in, for the list (the runs, or the annotation's words). */
  snippet: string;
}

const union = (boxes: readonly PageRect[]): PageRect | null =>
  boxes.length === 0 ? null : { x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)), x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)) };

/** A text shortened round the place `term` stands in it, for a list. */
function around(text: string, term: string, reach = 40): string {
  const s = text.replace(/\s+/gu, ' ').trim();
  if (s.length <= 2 * reach + term.length) return s;
  const at = Math.max(0, s.toLocaleLowerCase('de').indexOf(term.toLocaleLowerCase('de').slice(0, 3)));
  const from = Math.max(0, at - reach);
  const to = Math.min(s.length, at + term.length + reach);
  return `${from > 0 ? '…' : ''}${s.slice(from, to).trim()}${to < s.length ? '…' : ''}`;
}

/** A page's unreadable characters between letters (`oddChars`), read once per list of items and `extra`. */
const ODD = new WeakMap<readonly PdfTextItem[], Map<string, string>>();
export function oddOf(items: readonly PdfTextItem[], extra = ''): string {
  let m = ODD.get(items);
  if (!m) {
    m = new Map();
    ODD.set(items, m);
  }
  let o = m.get(extra);
  if (o === undefined) {
    o = oddChars(items, extra);
    m.set(extra, o);
  }
  return o;
}

/**
 * The one search (PW12): every hit of `term` on every page, from the same sources and with the same matching as the
 * redaction — the text runs (`termOccurrences`, across runs, in drawing and reading order), each annotation's words
 * (`annotationHits`) and what its appearance draws, and the page's drawn text beyond its runs (`ohne-ort`). The search
 * panel lists them, „Alle Treffer schwärzen“ marks them (`marksOfFinds`). Pure.
 */
export function findTerm(pages: readonly SearchPage[], term: string): TermFind[] {
  const t = tidyTerm(term);
  const key = foldText(t);
  if (key === '') return [];
  const out: TermFind[] = [];
  for (const p of pages) {
    for (const span of termOccurrences(p.items, t, oddOf(p.items, p.unreadable))) {
      const boxes = span.map((i) => itemBox(p.items[i] as PdfTextItem)).filter((b): b is PageRect => b !== null);
      out.push({ page: p.page, how: 'text', rect: union(boxes), items: span, snippet: around(span.map((i) => p.items[i]?.str ?? '').join(' '), t) });
    }
    const hitIds = new Set<string>();
    for (const a of p.annotations ?? []) {
      const [r] = annotationHits([a], t);
      if (!r) continue;
      hitIds.add(String((a as { id?: unknown }).id));
      out.push({ page: p.page, how: 'anmerkung', rect: r, items: [], snippet: around(stringsIn(a, []).find((s) => containsTerm(s, t)) ?? '', t) });
    }
    for (const a of p.drawn?.annotations ?? []) {
      if (hitIds.has(a.id) || !containsTerm(a.text, t)) continue;
      hitIds.add(a.id);
      const [r] = annotationHits([{ rect: a.rect, text: a.text }], t);
      out.push({ page: p.page, how: 'anmerkung', rect: r ?? null, items: [], snippet: around(a.text, t) });
    }
    const extra = p.drawn ? termCountDrawn(p.drawn, t) - termCountInRuns(p.items, t) : 0;
    if (extra > 0) out.push({ page: p.page, how: 'ohne-ort', rect: null, items: [], snippet: '' });
  }
  return out;
}

/**
 * The marks of the finds of `term` (`findTerm`), to blacken it everywhere: each text run a hit spans (its box, once per
 * run), each annotation hit (its rectangle, `anmerkung`), and per page a hit without a place (`ohne-ort`, the page's
 * box). `id` makes each mark's id.
 */
export function marksOfFinds(pages: readonly SearchPage[], finds: readonly TermFind[], term: string, id: () => string): RedactionMark[] {
  const t = tidyTerm(term);
  const out: RedactionMark[] = [];
  for (const p of pages) {
    const own = finds.filter((f) => f.page === p.page);
    const runs = [...new Set(own.filter((f) => f.how === 'text').flatMap((f) => f.items))].sort((a, b) => a - b);
    for (const i of runs) {
      const b = itemBox(p.items[i] as PdfTextItem);
      if (b) out.push({ id: id(), seite: p.page, rechteck: b, begriff: t });
    }
    // an annotation without a rectangle pdf.js gives: its page's box (the page becomes a picture; the bar covers all)
    for (const f of own) if (f.how === 'anmerkung') out.push({ id: id(), seite: p.page, rechteck: f.rect ?? p.box ?? { x0: 0, y0: 0, x1: 0, y1: 0 }, begriff: t, ort: 'anmerkung' });
    if (own.some((f) => f.how === 'ohne-ort')) out.push({ id: id(), seite: p.page, rechteck: p.box ?? { x0: 0, y0: 0, x1: 0, y1: 0 }, begriff: t, ort: 'ohne-ort' });
  }
  return out;
}

/* ---------- a term of several words whose words stand singly ---------- */

/**
 * The words of a term of two or more words that the single-words check looks for: those of at least `MIN_TERM_CHARS`
 * letters or digits — a shorter one („Al“, „Dr.“, „Li“) stands on too many pages to count. A term of one word: none;
 * a term of several words of which only one is long enough („Al Sayed“): that one („Sayed“).
 */
export function termWords(term: string): string[] {
  const all = tidyTerm(term).split(' ').filter((w) => foldText(w) !== '');
  if (all.length < 2) return [];
  return [...new Set(all.filter((w) => foldText(w).length >= MIN_TERM_CHARS))];
}

/** Whether every word of `words` (at least one) stands in `text` and `term` does not (folded as `containsTerm` folds). */
export const wordsSingly = (text: string, term: string, words: readonly string[] = termWords(term)): boolean => words.length >= 1 && !containsTerm(text, term) && words.every((w) => containsTerm(text, w));

/** A page on which a term of several words was not found, but each of its words was (`termWords`). */
export interface SplitPage {
  page: number;
  term: string;
  words: string[];
}

/** The key of the planner's word that a page's single words are not the term meant (`waved`). */
export const splitKey = (page: number, term: string): string => `woerter:${page}:${tidyTerm(term)}`;

/**
 * The honest fallback of the search for a term of two or more words: every page where the term was found nowhere (no
 * hit of any kind, `finds`) but each of its words (`termWords`: those of three letters or more, at least one) stands
 * somewhere on it — in its text runs or in what it draws. The tool cannot tell whether the words there are the term
 * split in a way it cannot join; the planner is asked.
 */
export function splitPages(pages: readonly SearchPage[], term: string, finds: readonly TermFind[] = findTerm(pages, term)): SplitPage[] {
  const t = tidyTerm(term);
  const words = termWords(t);
  if (words.length === 0) return [];
  const found = new Set(finds.map((f) => f.page));
  const out: SplitPage[] = [];
  for (const p of pages) {
    if (found.has(p.page)) continue;
    const text = `${foldedRuns(p.items).drawing.text} ${p.drawn ? foldedDrawn(p.drawn) : ''}`;
    if (words.every((w) => text.includes(foldText(w)))) out.push({ page: p.page, term: t, words });
  }
  return out;
}

/** The runs of a page that hold one of `words` (their item indices, ascending): what „Wörter einzeln schwärzen“ marks. */
export const wordRuns = (items: readonly PdfTextItem[], words: readonly string[]): number[] => [...new Set(words.flatMap((w) => termOccurrences(items, w).flat()))].sort((a, b) => a - b);

/** The texts of the items a page's bars touch (their whole runs), tidied, without repeats. */
export function textsUnder(items: readonly PdfTextItem[], bars: readonly PageRect[]): string[] {
  const out = new Set<string>();
  for (const it of items) {
    const box = itemBox(it);
    if (box && bars.some((b) => rectsMeet(b, box))) {
      const t = tidyTerm(it.str ?? '');
      if (t !== '') out.add(t);
    }
  }
  return [...out];
}

/* ---------- the picture ---------- */

export interface Raster {
  /** pdf.js's scale (1 = 72 dpi). */
  scale: number;
  dpi: number;
  width: number;
  height: number;
  /** The resolution is below `REDACTION_DPI` because the page is large. */
  capped: boolean;
}

/** The picture's size for a page of `width` × `height` points as pdf.js shows it: `REDACTION_DPI`, or less for a large sheet. */
export function rasterFor(width: number, height: number, dpi = REDACTION_DPI): Raster {
  const wanted = dpi / 72;
  const byPixels = Math.sqrt(REDACTION_MAX_PIXELS / Math.max(1, width * height));
  const bySide = REDACTION_MAX_SIDE / Math.max(1, width, height);
  const scale = Math.min(wanted, byPixels, bySide);
  return { scale, dpi: scale * 72, width: Math.max(1, Math.ceil(width * scale)), height: Math.max(1, Math.ceil(height * scale)), capped: scale < wanted };
}

/** A rectangle of pixels: from (x, y) on, `w` × `h`. */
export interface PixelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The bars in the picture's pixels: each rectangle's corners through pdf.js's view (`transform`, the viewport of the
 * picture: page units → pixels, y down, turned), rounded outward and grown by one more pixel, kept inside the picture.
 */
export function pixelBoxes(bars: readonly PageRect[], transform: readonly number[], width: number, height: number): PixelBox[] {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = transform;
  const out: PixelBox[] = [];
  for (const r of bars) {
    const pts = [
      [r.x0, r.y0],
      [r.x1, r.y0],
      [r.x0, r.y1],
      [r.x1, r.y1],
    ].map(([x = 0, y = 0]) => [a * x + c * y + e, b * x + d * y + f] as const);
    const x0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p[0]))) - 1);
    const y0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p[1]))) - 1);
    const x1 = Math.min(width, Math.ceil(Math.max(...pts.map((p) => p[0]))) + 1);
    const y1 = Math.min(height, Math.ceil(Math.max(...pts.map((p) => p[1]))) + 1);
    if (x1 > x0 && y1 > y0) out.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }
  return out;
}

/** Paint `boxes` solid black (opaque) into RGBA pixels of `width` × `height`; the number of pixels painted (each once). */
export function blackenPixels(data: Uint8ClampedArray | Uint8Array, width: number, height: number, boxes: readonly PixelBox[]): number {
  let painted = 0;
  for (let y = 0; y < height; y += 1) {
    const row = boxes.filter((b) => y >= b.y && y < b.y + b.h);
    if (row.length === 0) continue;
    for (let x = 0; x < width; x += 1) {
      if (!row.some((b) => x >= b.x && x < b.x + b.w)) continue;
      const i = (y * width + x) * 4;
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      data[i + 3] = 255;
      painted += 1;
    }
  }
  return painted;
}

/* ---------- before saving: what the planner is told and asked ---------- */

/** What leaves a page that is kept unchanged (pdf-aendern's `PageExtras`). */
export interface PageExtrasIn {
  attachments: string[];
  media: number;
  actions: number;
  pageData: string[];
}

/** What `@lv-studio/pdf-aendern`'s `redactionFacts` read from the PDF, as far as the summary asks. */
export interface RedactionFactsIn {
  /** `unreadable`: the characters pdf.js reads for codes a composite font does not map to text, between two letters (pdf-aendern's font walk). */
  pages: { annotations: number; extras?: PageExtrasIn; unreadable?: string }[];
  outline: { index: number; title: string; page: number | null; depth: number }[];
  labels: string[] | null;
  info: { key: string; value: string }[];
  xmp: boolean;
  documentParts: string[];
}

/**
 * One line of the list the planner checks: a bookmark, a page label of the PDF, a page name of the marking file, or
 * another entry of the new marking file (`eintrag`: one that shares a word with a text of a redacted area).
 */
export interface RedactionChoice {
  key: string;
  kind: 'lesezeichen' | 'seitenname' | 'name' | 'eintrag';
  text: string;
  /** The page it belongs to (1-based), or `null`. */
  page: number | null;
  /** It holds a redacted text (a term, or a text under a bar): it goes, the planner cannot keep it. */
  holds: string | null;
  /** A word of a redacted area's text it shares (`areaWords`): proposed to go. */
  word?: string;
  /** Dropped unless the planner keeps it: it holds a text, shares a word, or (a page name) it was read from a field under a bar. */
  dropFirst: boolean;
}

/** Where a redacted text was found on a page, and how. */
export interface FoundOnPage {
  /** The redacted text; empty: something the check cannot read (the page is blackened as a whole). */
  text: string;
  /**
   * `text`: in the page's text runs (a bar is drawn over them); `anmerkung`: in an annotation (a picture is drawn
   * without them, and they go); `daten`: in what the page carries but does not draw (names, strings, font files,
   * metadata: they go with the page); `ohne-ort`: drawn where the tool cannot show it (a pattern, a Type 3 glyph, a soft
   * mask, drawn more often than the runs hold it, read from the content differently, a place that cannot be read) —
   * it may be visible, so the page is blackened as a whole unless the planner takes it over (`redactionPlan`).
   */
  how: 'text' | 'anmerkung' | 'daten' | 'ohne-ort';
  /** For `daten` and `ohne-ort`: where, in words (pdf-aendern's `TermHit.where`). */
  where?: string;
}

/** A hit on a page that may become a picture, with the place of a text run (`cover.ts` of pdf-aendern: `PlannedHit`). */
export interface PageHit extends FoundOnPage {
  /** For `text`: the box of the run it stands in. */
  place?: PageRect | null;
}

/** A page not marked on which a redacted text still stands: redacted as well (a picture), or — an area's text only — kept knowingly. */
export interface ExtraPage {
  page: number;
  /** Its key in the planner's choices (`keep[key] === true`: kept as it is). */
  key: string;
  found: FoundOnPage[];
  /** The bars on it when it is redacted: the runs of its text that hold the found texts. */
  bars: PageRect[];
  /** Only texts of areas stand there: the planner may keep the page as it is. A term's page and an unreadable page are always redacted. */
  choosable: boolean;
}

export interface RedactionSummary {
  /** The pages with a mark (1-based). */
  marked: number[];
  /** Every page that may become a picture: the marked ones and the extra ones (which do is the planner's choice: `redactedPagesOf`). */
  pages: number[];
  terms: string[];
  /** The texts under the bars of the areas (whole runs). */
  areaTexts: string[];
  /** Pages not marked on which a term or an area's text (of at least `BYTE_CHECK_MIN_CHARS` characters) still stands. */
  extra: ExtraPage[];
  /** Every hit of the redacted texts on each page that may become a picture (`pages`), by any source. */
  pageHits: { page: number; hits: PageHit[] }[];
  /** Texts under the bars shorter than `BYTE_CHECK_MIN_CHARS`: looked for on the redacted pages only. */
  shortAreaTexts: number;
  /** Annotations on the marked pages: removed. */
  annotations: number;
  /**
   * The redacted texts: no bookmark, label, kept information entry, untouched page or marking file may hold them (the
   * writer and the check refuse otherwise): the terms, and the texts under the bars of at least `BYTE_CHECK_MIN_CHARS`.
   */
  forbidden: string[];
  /** The words of the areas' texts (`areaWords`): an entry of the marking file or the file name with one is proposed to go. */
  words: string[];
  choices: RedactionChoice[];
  /** A text found in the document information: saving with it kept is refused. */
  info: { key: string; holds: string } | null;
  /** The source has document information at all, and XMP metadata (never carried). */
  hasInfo: boolean;
  xmp: boolean;
  /** The document-level parts not carried (keys, see pdf-aendern's `documentParts`). */
  documentParts: string[];
  /** Each page not marked: what leaves it besides its look (attachments, media, actions, page data). */
  extras: ({ page: number } & PageExtrasIn)[];
  /** Pages among the marked ones without any text (a scan): redacted by area alone. */
  withoutText: number[];
  /** Markings and calibrations kept on the marked pages (measuring there works only freehand afterwards). */
  kept: { markups: number; calibrations: number };
  /** The new PDF's name; `holds`: the open PDF's name held a redacted text or word, so the name is neutral. */
  outName: { name: string; holds: string | null };
  /**
   * Pages on which a term of several words was not found but each of its words stands singly (`splitPages`), and
   * whether bars cover every run holding one of the words there (`covered`: „Wörter einzeln schwärzen“ was chosen).
   */
  split: (SplitPage & { covered: boolean })[];
  /** Every scanned page of the document (`scanKindOf`): with an invisible text layer, or without text. */
  scans: { page: number; kind: ScanKind }[];
  /** Every page whose text holds characters the search cannot read between letters (`oddChars`), with them. */
  unreadable: { page: number; chars: string }[];
  /**
   * The pages the planner looks at herself before saving (fifth review): for a term, every scanned page on which no
   * term was found, and every page with characters the search cannot read; for areas alone, every scanned page but the
   * marked ones. Each is decided (`uncheckedState`): looked at, blackened as a whole, or her own area set there.
   */
  unchecked: UncheckedPage[];
}

/** A page the planner looks at before saving (`RedactionSummary.unchecked`). */
export interface UncheckedPage {
  page: number;
  /** Its key in the planner's choices: `true` she looked and the text is not there; `false` blacken it whole. */
  key: string;
  /** A scan with an invisible text layer, a scan without text, or characters the search cannot read. */
  why: 'textschicht' | 'ohne-text' | 'zeichen';
  /** Her own area stands on it: decided. */
  area: boolean;
}

/** The key of the planner's decision on a page she looks at (`UncheckedPage.key`). */
export const uncheckedKey = (page: number): string => `ansehen:${page}`;

/** How a page she looks at stands: her own area on it, looked at (the text is not there), blackened as a whole, or still open. */
export const uncheckedState = (u: UncheckedPage, keep: Readonly<Record<string, boolean>>): 'bereich' | 'angesehen' | 'ganz' | 'offen' =>
  u.area ? 'bereich' : keep[u.key] === true ? 'angesehen' : keep[u.key] === false ? 'ganz' : 'offen';

/** The pages she still has to decide on (`uncheckedState` `offen`), ascending. */
export const uncheckedOpen = (s: Pick<RedactionSummary, 'unchecked'>, keep: Readonly<Record<string, boolean>>): number[] => s.unchecked.filter((u) => uncheckedState(u, keep) === 'offen').map((u) => u.page);

/** Where a hit stands that only the invisible text layer of a scan holds. */
export const SCAN_LAYER_WHERE = 'in der unsichtbaren Textschicht eines Scans';

/** Where a term stands that the host's text recognition read in the image of a scanned page. */
export const SCAN_READ_WHERE = 'im Bild des Scans, von der Texterkennung gelesen';

/**
 * A hit of pdf-aendern's `redactionScan`: a redacted text in what a page not marked would carry, or in what a marked
 * page draws; `drawn` says what draws it when it is in a content stream of the page (pdf-aendern's `DrawnBy`).
 */
export interface ScanHitIn {
  page: number;
  text: string;
  where: string;
  drawn?: 'page' | 'form' | 'pattern' | 'glyph' | 'mask';
}

/** Where a text drawn without a text run stands, in words, by what draws it. */
const DRAWN_WHERE: Record<string, string> = { pattern: 'in einem Muster', glyph: 'in einer Glyphe, die Buchstaben zeichnet', mask: 'in einer Maske' };

/** The words for a text drawn by the page more often than its text runs hold it. */
export const DRAWN_BEYOND_RUNS = 'im gezeichneten Inhalt, ohne Textstück';

/**
 * Every hit of `forbidden` on one page, by every source (see `FoundOnPage`): the text runs (with their boxes), the
 * annotations (their words, as marked, and what their appearances draw), the drawn text beyond the runs, and the
 * structure (`scan`, pdf-aendern's `redactionScan`). `odd`: the page's unreadable characters (`oddChars`).
 *
 * On a scan with an invisible text layer (`layer`), a hit in its text runs has no reliable place: what the reader sees is
 * the IMAGE, and the layer may lie beside the image's words (a crop or a straightening after the OCR). So such a hit
 * is one without a place (`ohne-ort`, `SCAN_LAYER_WHERE`): the page is blackened as a whole unless the planner takes
 * it over with her own areas and looks at the result picture — and the invisible text, which paints nothing, proves
 * nothing about the picture.
 */
function hitsOnPage(page: number, items: readonly PdfTextItem[], drawn: DrawnText | undefined, scan: readonly ScanHitIn[], forbidden: readonly string[], marks: readonly RedactionMark[], odd = '', layer = false): PageHit[] {
  const out: PageHit[] = [];
  // her own areas on the page: what she drew looking at the image. A run of the layer under them is covered by them;
  // a run an area of hers touches is that area's text (whole runs, `textsUnder`) and is barred whole, as on any page
  const own = layer ? barsOn(marks.filter((m) => m.seite === page && !m.begriff), page) : [];
  const terms = new Set(redactionTerms(marks));
  for (const t of forbidden) {
    const boxes = termBoxes(items, t, odd);
    const unsure = layer ? boxes.filter((b) => !rectCovered(b, own) && (terms.has(t) || !own.some((o) => rectsMeet(o, b)))) : [];
    if (unsure.length > 0) out.push({ text: t, how: 'ohne-ort', where: SCAN_LAYER_WHERE });
    for (const b of boxes) if (!unsure.includes(b)) out.push({ text: t, how: 'text', place: b });
    if (drawn && termCountDrawn(drawn, t) > termCountInRuns(items, t)) out.push({ text: t, how: 'ohne-ort', where: DRAWN_BEYOND_RUNS });
    if (drawn?.annotations.some((a) => containsTerm(a.text, t))) out.push({ text: t, how: 'anmerkung' });
  }
  for (const m of marks) {
    if (m.seite !== page || !m.begriff || !m.ort) continue;
    out.push(m.ort === 'anmerkung' ? { text: m.begriff, how: 'anmerkung' } : { text: m.begriff, how: 'ohne-ort', where: DRAWN_BEYOND_RUNS });
  }
  for (const h of scan) {
    if (h.page !== page) continue;
    if (h.text === '') out.push({ text: '', how: 'ohne-ort', where: h.where });
    else if (h.drawn === 'pattern' || h.drawn === 'glyph' || h.drawn === 'mask') out.push({ text: h.text, how: 'ohne-ort', where: DRAWN_WHERE[h.drawn] });
    // drawn by the page or a form: a run holds it, or it is read from the content differently than the runs read it
    else if (h.drawn) {
      if (termBoxes(items, h.text, odd).length === 0) out.push({ text: h.text, how: 'ohne-ort', where: h.where });
    } else if (!out.some((f) => f.text === h.text)) out.push({ text: h.text, how: 'daten', where: h.where });
  }
  const seen = new Set<string>();
  return out.filter((h) => {
    const k = `${h.text}\u0000${h.how}\u0000${h.where ?? ''}\u0000${h.place ? [h.place.x0, h.place.y0, h.place.x1, h.place.y1].join(',') : ''}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export interface SummaryInput {
  marks: readonly RedactionMark[];
  /** Every page's text items (1-based page, all pages of the PDF). */
  texts: readonly { page: number; items: readonly PdfTextItem[] }[];
  facts: RedactionFactsIn;
  state: MarkingState;
  /** The open PDF's file name. */
  name?: string;
  /** What pdf.js draws on each page (`drawnTextOf`), annotations' appearances included. */
  drawn?: readonly { page: number; drawn: DrawnText }[];
  /** Where the structure of each page not marked still holds a redacted text (pdf-aendern's `redactionScan`). */
  scan?: readonly ScanHitIn[];
  /** What each page draws besides its words (`pageLookOf` of its operator list), to tell scanned pages (`scanKindOf`); missing: none is told. */
  looks?: readonly { page: number; look: PageLook }[];
}

/** Whether a page's name was read from a field of `fields` that lies under one of its `bars` (`box`: the page's box). */
function nameFieldUnderBar(fields: NameFields | undefined, box: PageRect | null, bars: readonly PageRect[]): boolean {
  if (!fields || !box || bars.length === 0) return false;
  const on = fieldsOnPage(fields, box);
  return on !== null && NAME_FIELD_KINDS.some((k) => {
    const f = on[k];
    return f !== undefined && bars.some((b) => rectsMeet(b, f));
  });
}

/** The bars of the areas alone (no term's hit): what lies under them are the areas' texts. */
const areaBarsOn = (marks: readonly RedactionMark[], page: number): PageRect[] => barsOn(marks.filter((m) => !m.begriff), page);

/** What saving will do and drop, and what the planner may still choose (see `RedactionSummary`). Pure. */
export function redactionSummary(input: SummaryInput, pageBox: (page: number) => PageRect | null = () => null): RedactionSummary {
  const { marks, texts, facts, state } = input;
  const marked = redactionPages(marks);
  const isMarked = new Set(marked);
  const terms = redactionTerms(marks);
  const under = new Set<string>();
  for (const p of marked) {
    const items = texts.find((t) => t.page === p)?.items ?? [];
    for (const t of textsUnder(items, areaBarsOn(marks, p))) under.add(t);
  }
  const areaTexts = [...under];
  const longArea = areaTexts.filter((t) => foldText(t).length >= BYTE_CHECK_MIN_CHARS);
  const forbidden = [...new Set([...terms, ...longArea])];
  const words = areaWords(longArea);
  // every hit of a redacted text on every page, by every source: on the pages not marked it makes them extra pages
  const extra: ExtraPage[] = [];
  const pageHits: { page: number; hits: PageHit[] }[] = [];
  const pageCount = Math.max(facts.pages.length, ...texts.map((t) => t.page), 0);
  // the scanned pages, and the pages with characters the search cannot read
  const scans: { page: number; kind: ScanKind }[] = [];
  const unreadable: { page: number; chars: string }[] = [];
  for (let p = 1; p <= pageCount; p += 1) {
    const items = texts.find((t) => t.page === p)?.items ?? [];
    const kind = scanKindOf(input.looks?.find((l) => l.page === p)?.look, items, pageBox(p));
    if (kind) scans.push({ page: p, kind });
    const chars = oddOf(items, facts.pages[p - 1]?.unreadable ?? '');
    if (chars !== '') unreadable.push({ page: p, chars });
  }
  for (let p = 1; p <= pageCount; p += 1) {
    const items = texts.find((t) => t.page === p)?.items ?? [];
    const drawn = input.drawn?.find((d) => d.page === p)?.drawn;
    const layer = scans.some((s) => s.page === p && s.kind === 'textschicht');
    const hits = hitsOnPage(p, items, drawn, input.scan ?? [], forbidden, marks, unreadable.find((u) => u.page === p)?.chars ?? '', layer);
    if (isMarked.has(p)) {
      pageHits.push({ page: p, hits });
      continue;
    }
    if (hits.length === 0) continue;
    pageHits.push({ page: p, hits });
    const found = [...new Map(hits.map(({ place: _, ...f }) => [`${f.text}\u0000${f.how}`, f as FoundOnPage])).values()];
    const bars = hits.flatMap((h) => (h.how === 'text' && h.place ? [padRect(h.place, REDACTION_PAD)] : []));
    extra.push({ page: p, key: `seite:${p}`, found, bars, choosable: found.every((f) => f.text !== '' && !terms.includes(f.text)) });
  }
  const choices: RedactionChoice[] = [];
  // a whole redacted text: it goes; a word of an area's text: proposed to go, the planner may keep it
  const judged = (text: string) => {
    const holds = termIn(text, forbidden);
    const word = holds === null ? termIn(text, words) : null;
    return { holds, ...(word !== null ? { word } : {}), dropFirst: holds !== null || word !== null };
  };
  for (const o of facts.outline) choices.push({ key: `lesezeichen:${o.index}`, kind: 'lesezeichen', text: o.title, page: o.page === null ? null : o.page + 1, ...judged(o.title) });
  for (const [i, l] of (facts.labels ?? []).entries()) {
    // a label that is only the page's number tells nothing
    if (l === String(i + 1)) continue;
    choices.push({ key: `seitenname:${i}`, kind: 'seitenname', text: l, page: i + 1, ...judged(l) });
  }
  for (const n of state.pageNames ?? []) {
    const all = [n.name, n.plannummer ?? '', n.titel ?? '', n.index ?? ''].join(' ');
    const holds = termIn(all, forbidden);
    const word = termIn(all, words) ?? undefined;
    const read = isMarked.has(n.seite) && nameFieldUnderBar(state.nameFields, pageBox(n.seite), barsOn(marks, n.seite));
    choices.push({ key: `name:${n.seite}`, kind: 'name', text: n.name, page: n.seite, holds, ...(word && !holds ? { word } : {}), dropFirst: holds !== null || read || word !== undefined });
  }
  for (const e of markingEntries(state, forbidden, words)) if (e.holds === null && e.word !== null) choices.push({ key: e.key, kind: 'eintrag', text: e.label, page: e.page, holds: null, word: e.word, dropFirst: true });
  // a term of several words whose words stand singly on a page: listed, with whether bars cover them there
  const searchPages: SearchPage[] = Array.from({ length: pageCount }, (_, k) => ({ page: k + 1, items: texts.find((t) => t.page === k + 1)?.items ?? [], drawn: input.drawn?.find((d) => d.page === k + 1)?.drawn ?? null }));
  const split = terms.flatMap((term) =>
    splitPages(searchPages, term).map((sp) => {
      const items = searchPages[sp.page - 1]?.items ?? [];
      const bars = barsOn(marks, sp.page);
      const boxes = wordRuns(items, sp.words).map((i) => itemBox(items[i] as PdfTextItem));
      return { ...sp, covered: boxes.length > 0 && boxes.every((b) => b !== null && rectCovered(b, bars)) };
    }),
  );
  const infoHit = facts.info.map((e) => ({ key: e.key, holds: termIn(e.value, forbidden) })).find((e) => e.holds !== null);
  const nameHolds = input.name ? termIn(input.name.replace(/\.pdf$/i, ''), [...forbidden, ...words]) : null;
  // the pages she looks at herself: for a term, the scans on which no term was found and the pages with characters the
  // search cannot read; for areas alone, the scans but the marked pages (the text of an area may stand in their image)
  const termHit = (p: number) => (pageHits.find((h) => h.page === p)?.hits ?? []).some((h) => terms.includes(h.text));
  const ownArea = (p: number) => marks.some((m) => m.seite === p && !m.begriff);
  const unchecked: UncheckedPage[] = [];
  for (let p = 1; p <= pageCount; p += 1) {
    const scan = scans.find((s) => s.page === p);
    const why: UncheckedPage['why'] | null =
      terms.length > 0 ? (scan ? (termHit(p) ? null : scan.kind) : unreadable.some((u) => u.page === p) ? 'zeichen' : null) : scan && !isMarked.has(p) && !extra.some((e) => e.page === p) ? scan.kind : null;
    if (why) unchecked.push({ page: p, key: uncheckedKey(p), why, area: ownArea(p) });
  }
  return {
    marked,
    pages: [...new Set([...marked, ...extra.map((e) => e.page)])].sort((a, b) => a - b),
    terms,
    areaTexts,
    extra,
    pageHits,
    shortAreaTexts: areaTexts.length - longArea.length,
    annotations: marked.reduce((n, p) => n + (facts.pages[p - 1]?.annotations ?? 0), 0),
    forbidden,
    words,
    choices,
    info: infoHit ? { key: infoHit.key, holds: infoHit.holds as string } : null,
    hasInfo: facts.info.length > 0,
    xmp: facts.xmp,
    documentParts: facts.documentParts,
    extras: facts.pages.flatMap((x, i) => (x.extras && !isMarked.has(i + 1) ? [{ page: i + 1, ...x.extras }] : [])),
    withoutText: marked.filter((p) => (texts.find((t) => t.page === p)?.items ?? []).every((i) => (i.str ?? '').trim() === '')),
    kept: { markups: state.markups.filter((m) => isMarked.has(m.seite)).length, calibrations: [...state.calibrations.keys()].filter((p) => isMarked.has(p)).length },
    outName: { name: redactedPdfName(input.name ?? 'Dokument.pdf', nameHolds ? [nameHolds] : []), holds: nameHolds },
    split,
    scans,
    unreadable,
    unchecked,
  };
}

/** How a page of `RedactionSummary.split` stands: its words barred, waved through by the planner (`waved[splitKey]`), or still open. */
export const splitState = (sp: { page: number; term: string; covered: boolean }, waved: Readonly<Record<string, boolean>>): 'geschwaerzt' | 'nicht-gemeint' | 'offen' =>
  sp.covered ? 'geschwaerzt' : waved[splitKey(sp.page, sp.term)] === true ? 'nicht-gemeint' : 'offen';

/** Whether a choice goes: held texts always, the others as the planner chose (`keep`: key → kept), else as proposed. */
export const choiceDropped = (c: RedactionChoice, keep: Readonly<Record<string, boolean>>): boolean => (c.holds !== null ? true : keep[c.key] !== undefined ? !keep[c.key] : c.dropFirst);

/** Whether an extra page is redacted: always, unless it is choosable and the planner keeps it (`keep[key] === true`). */
export const extraRedacted = (e: ExtraPage, keep: Readonly<Record<string, boolean>>): boolean => !e.choosable || keep[e.key] !== true;

/** The pages written as pictures, as the planner chose: the marked ones, the extra ones not kept, and those she looked at and chose to blacken as a whole. */
export const redactedPagesOf = (s: RedactionSummary, keep: Readonly<Record<string, boolean>>): number[] =>
  [...new Set([...s.marked, ...s.extra.filter((e) => extraRedacted(e, keep)).map((e) => e.page), ...(s.unchecked ?? []).filter((u) => uncheckedState(u, keep) === 'ganz').map((u) => u.page)])].sort((a, b) => a - b);

/** The texts of areas the planner keeps on pages not redacted, with their page (for the writer's `keep` and the check's `kept`). */
export const keptElsewhereOf = (s: RedactionSummary, keep: Readonly<Record<string, boolean>>): { text: string; page: number }[] =>
  s.extra.filter((e) => !extraRedacted(e, keep)).flatMap((e) => [...new Set(e.found.map((f) => f.text))].map((text) => ({ text, page: e.page })));

/** The bars of a page as it is written: its marks', and every run of its text that holds a redacted text. */
export function barsForPage(s: RedactionSummary, marks: readonly RedactionMark[], page: number): PageRect[] {
  const out = [...barsOn(marks, page), ...(s.pageHits.find((h) => h.page === page)?.hits ?? []).flatMap((h) => (h.how === 'text' && h.place ? [padRect(h.place, REDACTION_PAD)] : []))];
  const seen = new Set<string>();
  return out.filter((r) => {
    const k = [r.x0, r.y0, r.x1, r.y1].join(',');
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/* ---------- the plan of the pictures, and the rule they keep ---------- */

/**
 * One page written as a picture, as planned (pdf-aendern's `PlannedPage`, `cover.ts`, which the writer checks again):
 * its bars, every hit on it, and whether it is blackened as a whole.
 */
export interface PlannedPicture {
  page: number;
  /** Blackened as a whole: one black area, nothing of the page drawn. */
  whole: boolean;
  bars: PageRect[];
  hits: PageHit[];
  /** The planner's own areas on this page. */
  own: PageRect[];
  /** The planner said she looked at the result picture of this page, drawn with her areas instead of blackened whole. */
  looked: boolean;
  /** A hit on it has no place for a bar (`ohne-ort`). */
  unplaced: boolean;
  /** The planner takes such a page over with her own areas (`keep["eigene:<page>"]`); it is written so only once she looked. */
  takenOver: boolean;
  /**
   * Every pixel the page's text runs under its bars paint lies under a burnt bar, proven on two drawings of the page
   * (`proveCover`, `PagePixelProof`); `true` too for a page on which no text stands under a bar or hit. The writer
   * refuses a picture page with a text hit without it (pdf-aendern's `unprovenPages`), unless she looked at her own areas.
   */
  pixelProof: boolean;
  /** The proof compared two drawings of this page and they hold (what the words may say „in Bildpunkten geprüft“ of). */
  pixelChecked: boolean;
  /** Bars the proof added over glyph pixels standing beyond the runs' boxes (page units); burnt in with `bars`. */
  grown: PageRect[];
  /** Why the proof failed (the page is then blackened as a whole, as for a hit without a place); `null`: it did not. */
  overhang: PixelProofFailure | null;
  /** The page is a scan (`scanKindOf`): its invisible text proves nothing about its picture, so it is never „in Bildpunkten geprüft“. */
  scan?: ScanKind | null;
  /** She looked at it and chose to blacken it as a whole (`uncheckedState` `ganz`), or the host's recognition read a term in its image. */
  wholeAsked?: boolean;
}

/** Why a page's pixel proof failed: text beyond its bars that growing would spread over too much of the page, a hit whose text operators could not be told apart, or no drawing. */
/**
 * Why a page's picture is not proven: text beyond its bars too large to cover (`zu-gross`), its pixels not tied to the
 * text (`nicht-zuordenbar`), or — only where the host has a text recognition (PW15) — a redacted text that the
 * recognition reads in the result picture outside the bars (`erkannt`).
 */
export type PixelProofFailure = 'zu-gross' | 'nicht-zuordenbar' | 'erkannt';

/** The pixel proof of one page (see `PlannedPicture.pixelProof`), as the view's drawing made it. */
export interface PagePixelProof {
  covered: boolean;
  /** Bars grown over glyph pixels beyond the runs' boxes (page units); also when not covered, for the picture shown. */
  grown: PageRect[];
  why: PixelProofFailure | null;
  /** The two drawings were compared (`false`: nothing of the page's text stood under a bar, or the proof was refused before drawing). */
  checked?: boolean;
}

/** The key of the planner's choice to take a page with a hit without a place over with her own areas. */
export const takeOverKey = (page: number): string => `eigene:${page}`;

/**
 * The pages written as pictures (`redactedPagesOf`), each as it will be written — **the one place the rule of the
 * pictures is made**: a page with a hit that has no place for a bar (`ohne-ort`) is blackened as a whole, unless the
 * planner drew her own areas on it and chose to take it over (`takeOverKey`); then it is drawn with her areas and its
 * bars, and it may be written only once she said she looked at that result picture (`looked`). Every other hit is
 * covered by its bar — as a rectangle (`uncoveredHits`) and in pixels: `proof` is the pixel proof of each page as the
 * view drew it (`PagePixelProof`); a page with a text hit is proven (`pixelProof`) only with one that covers, its grown
 * bars are burnt in too, and a page whose proof failed (`overhang`) is blackened as a whole like a hit without a place,
 * with the same way to take it over. `uncoveredHits` and `unprovenPages` say what a plan leaves open; the writer asks
 * pdf-aendern's copies again. `recognisedLeak` (PW15, only with the host's text recognition): the recognition read a
 * redacted text in the page's result picture outside its bars (`recognisedLeaks`) — the page then goes the same way, its
 * reason `erkannt`, whether or not it has a text hit (a scan has none).
 *
 * Scanned pages (fifth review): a page she looked at and chose to blacken (`uncheckedState` `ganz`) is blackened as a
 * whole; a scanned page the summary keeps on which the host's recognition read a term in the IMAGE (`seenOnScan`: the
 * terms) is not kept: it goes like a hit without a place (`SCAN_READ_WHERE`) — whole, or her own areas and the picture
 * looked at. A scan's picture is never „in Bildpunkten geprüft“ (`pixelChecked`): its invisible text proves nothing.
 */
export function redactionPlan(
  s: RedactionSummary,
  marks: readonly RedactionMark[],
  keep: Readonly<Record<string, boolean>>,
  looked: (page: number) => boolean = () => false,
  proof: (page: number) => PagePixelProof | null | undefined = () => null,
  recognisedLeak: (page: number) => boolean = () => false,
  seenOnScan: (page: number) => readonly string[] | null | undefined = () => null,
): PlannedPicture[] {
  const unchecked = s.unchecked ?? [];
  const seen = unchecked.flatMap((u) => {
    const terms = u.why !== 'zeichen' ? (seenOnScan(u.page) ?? []) : [];
    return terms.length > 0 ? [{ page: u.page, terms }] : [];
  });
  const pages = [...new Set([...redactedPagesOf(s, keep), ...seen.map((x) => x.page)])].sort((a, b) => a - b);
  return pages.map((page) => {
    const read = seen.find((x) => x.page === page)?.terms ?? [];
    const hits: PageHit[] = [...(s.pageHits.find((h) => h.page === page)?.hits ?? []), ...read.map((text) => ({ text, how: 'ohne-ort' as const, where: SCAN_READ_WHERE }))];
    const own = marks.filter((m) => m.seite === page && !m.begriff).map((m) => m.rechteck);
    const unplaced = hits.some((h) => h.how === 'ohne-ort');
    const p = proof(page) ?? null;
    const textHits = hits.some((h) => h.how === 'text');
    const overhang = textHits && p !== null && !p.covered ? (p.why ?? 'nicht-zuordenbar') : recognisedLeak(page) ? 'erkannt' : null;
    const takenOver = (unplaced || overhang !== null) && own.length > 0 && keep[takeOverKey(page)] === true;
    const u = unchecked.find((x) => x.page === page);
    const wholeAsked = (u !== undefined && uncheckedState(u, keep) === 'ganz') || read.length > 0;
    const scan = s.scans?.find((x) => x.page === page)?.kind ?? null;
    return {
      page,
      whole: ((unplaced || overhang !== null) && !takenOver) || (u !== undefined && uncheckedState(u, keep) === 'ganz'),
      bars: barsForPage(s, marks, page),
      hits,
      own,
      looked: takenOver && looked(page),
      unplaced,
      takenOver,
      pixelProof: !textHits || p?.covered === true,
      pixelChecked: scan === null && p?.checked === true && p.covered && overhang === null,
      grown: p?.grown ?? [],
      overhang,
      scan,
      wholeAsked,
    };
  });
}

/**
 * What the words may say of each page of a plan about the pixel proof (fourth review): the pages written as a picture
 * whose two drawings were compared and hold (`proven`), those blackened as a whole (`whole`), and those taken over
 * with her own areas and looked at (`looked`; `lookedChecked`: those among them whose found text was still compared).
 */
export function proofPages(plan: readonly PlannedPicture[]): { proven: number[]; whole: number[]; looked: number[]; lookedChecked: number[] } {
  const taken = plan.filter((p) => !p.whole && p.takenOver && p.looked);
  return {
    proven: plan.filter((p) => !p.whole && !p.takenOver && p.pixelChecked).map((p) => p.page),
    whole: plan.filter((p) => p.whole).map((p) => p.page),
    looked: taken.map((p) => p.page),
    lookedChecked: taken.filter((p) => p.pixelChecked).map((p) => p.page),
  };
}

/**
 * The pages of `plan` written as pictures with a text hit whose pixels are not proven under the bars (pdf-aendern's
 * `unprovenPages`, the same lines): not blackened as a whole, not proven, and not her own areas she looked at.
 */
export const unprovenPages = (plan: readonly { page: number; whole: boolean; hits: readonly { how: string }[]; own: readonly PageRect[]; looked: boolean; pixelProof?: boolean }[]): number[] =>
  plan.filter((p) => !p.whole && p.hits.some((h) => h.how === 'text') && p.pixelProof !== true && !(p.looked && p.own.length > 0)).map((p) => p.page);

/** Whether `r` lies wholly within the union of `bars` (pdf-aendern's `rectCovered`). */
export function rectCovered(r: PageRect, bars: readonly PageRect[]): boolean {
  const x0 = Math.min(r.x0, r.x1);
  const x1 = Math.max(r.x0, r.x1);
  const y0 = Math.min(r.y0, r.y1);
  const y1 = Math.max(r.y0, r.y1);
  if (![x0, x1, y0, y1].every(Number.isFinite)) return false;
  const near = bars.filter((b) => b.x0 < x1 && b.x1 > x0 && b.y0 < y1 && b.y1 > y0);
  if (near.length === 0) return false;
  // the rectangle cut at every edge of a bar: each cell must lie inside some bar
  const xs = [...new Set([x0, x1, ...near.flatMap((b) => [b.x0, b.x1]).filter((x) => x > x0 && x < x1)])].sort((a, b) => a - b);
  const ys = [...new Set([y0, y1, ...near.flatMap((b) => [b.y0, b.y1]).filter((y) => y > y0 && y < y1)])].sort((a, b) => a - b);
  for (let i = 0; i + 1 < xs.length; i += 1)
    for (let j = 0; j + 1 < ys.length; j += 1) {
      const cx = ((xs[i] as number) + (xs[i + 1] as number)) / 2;
      const cy = ((ys[j] as number) + (ys[j + 1] as number)) / 2;
      if (!near.some((b) => cx >= b.x0 && cx <= b.x1 && cy >= b.y0 && cy <= b.y1)) return false;
    }
  return true;
}

/** A hit a plan leaves uncovered (pdf-aendern's `UncoveredHit`). */
export interface UncoveredHit {
  page: number;
  text: string;
  why: 'ohne-ort' | 'ohne-balken';
}

/**
 * The hits of `plan` nothing covers (pdf-aendern's `uncoveredHits`, the same lines): on a page not blackened as a whole,
 * a run no bar covers, or a hit without a place where the planner did not look at the picture with her own areas.
 * Annotations and what the page carries but does not draw go with the page. Empty: the plan may be written.
 */
export function uncoveredHits(plan: readonly { page: number; whole: boolean; bars: readonly PageRect[]; hits: readonly { text: string; how: string; place?: PageRect | null }[]; own: readonly PageRect[]; looked: boolean }[]): UncoveredHit[] {
  const out: UncoveredHit[] = [];
  for (const p of plan) {
    if (p.whole) continue;
    for (const h of p.hits) {
      if (h.how === 'anmerkung' || h.how === 'daten') continue;
      if (h.how === 'text' && h.place && rectCovered(h.place, p.bars)) continue;
      if (h.how === 'ohne-ort' && p.looked && p.own.length > 0) continue;
      out.push({ page: p.page, text: h.text, why: h.how === 'text' ? 'ohne-balken' : 'ohne-ort' });
    }
  }
  return out;
}

/**
 * A short key of a picture's bytes (its length and a 53-bit hash): the picture the planner looked at is the one that
 * is written (`looked` holds this key). Not a protection against anyone, an identity of bytes.
 */
export function imageKey(bytes: Uint8Array): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i] as number;
    h1 = Math.imul(h1 ^ b, 2654435761);
    h2 = Math.imul(h2 ^ b, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${bytes.length}:${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
}

/** What leaves the pages kept unchanged, as the planner chose: attachments (their names), media, actions. */
export function untouchedRemovedOf(s: RedactionSummary, keep: Readonly<Record<string, boolean>>): { attachments: string[]; media: number; actions: number; pageData: number } {
  const redacted = new Set(redactedPagesOf(s, keep));
  const out = { attachments: [] as string[], media: 0, actions: 0, pageData: 0 };
  for (const e of s.extras) {
    if (redacted.has(e.page)) continue;
    out.attachments.push(...e.attachments);
    out.media += e.media;
    out.actions += e.actions;
    out.pageData += e.pageData.length > 0 ? 1 : 0;
  }
  return out;
}

/* ---------- the marking file of the new PDF ---------- */

export interface RedactedMarkings {
  state: MarkingState;
  dropped: { comments: number; markups: number; pageNames: number; regions: number; columns: number; comparisons: number; calibrations: number };
}

/** Keys whose values are the tool's own words (kinds, states, dates, ids), not the planner's: not searched. */
const NOT_TEXT = new Set(['id', 'art', 'status', 'datum', 'ausPdf', 'farbe', 'linie', 'form', 'menge', 'fang', 'symbol', 'wie', 'offen', 'seite', 'ausWerkzeugen']);

/** Every text of an entry of the marking file, nested (any field the planner wrote or the tool read: names, notes, units, values, options, quotes, replies, initials). */
export function textsOf(v: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 8 || v === null || v === undefined) return out;
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) textsOf(x, out, depth + 1);
  else if (v instanceof Map) for (const x of v.values()) textsOf(x, out, depth + 1);
  else if (typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!NOT_TEXT.has(k)) textsOf(x, out, depth + 1);
  return out;
}

/** An entry of the marking file and what it holds of the redacted texts (a whole text: it goes; a word only: proposed to go). */
export interface MarkingEntry {
  key: string;
  /** How the planner recognises it. */
  label: string;
  page: number | null;
  holds: string | null;
  word: string | null;
}

/** The entries of a marking state (but page names: `name:` choices of their own) and what each holds of `forbidden` and `words`. */
export function markingEntries(s: MarkingState, forbidden: readonly string[], words: readonly string[]): MarkingEntry[] {
  const out: MarkingEntry[] = [];
  const add = (key: string, label: string, page: number | null, v: unknown) => {
    const all = textsOf(v).join('\n');
    out.push({ key, label: label || key, page, holds: termIn(all, forbidden), word: termIn(all, words) });
  };
  for (const m of s.markups) add(`eintrag:markierung:${m.id}`, m.bezeichnung || m.notiz, m.seite, m);
  for (const c of s.comments) add(`eintrag:kommentar:${c.id}`, c.titel || c.text || c.zitat, c.seite, c);
  for (const c of s.columns ?? []) add(`eintrag:spalte:${c.id}`, c.name, null, c);
  for (const r of s.regions ?? []) add(`eintrag:ausschnitt:${r.id}`, r.name, r.seite, r);
  for (const c of s.comparisons ?? []) add(`eintrag:vergleich:${c.id}`, c.dokument, c.seite, c);
  for (const [page, c] of s.calibrations) add(`eintrag:massstab:${page}`, c.satz, page, c);
  return out;
}

/**
 * The marking state for the redacted PDF (same pages, same numbers): without the marks and the working copy of the
 * pages, without the link of a taken-over marking to the source's annotation (`ausPdf`: annotations get new ids or are
 * gone), and without what would carry a redacted text — every text field of an entry counts (`textsOf`: names, notes,
 * OZ, room, layer, column names, units, values and options, tool names, region names, comparison documents, quotes,
 * titles, texts, replies, initials):
 * - a comment whose quoted passage or pin lies under a bar; a marking of words (Text, Legende, Stempel) one of whose
 *   points lies under a bar;
 * - any entry that holds a term or a text of an area (`opts.areaTexts`, at least `BYTE_CHECK_MIN_CHARS` characters);
 * - any entry that shares a word of an area's text (`areaWords`), unless the planner keeps it (`opts.keep[key]`);
 * - a page name the planner drops (`dropNames`: pages) or that holds a term or an area's text.
 * Measuring markings and calibrations of a redacted page otherwise stay: the page keeps its size and its numbers.
 */
export function redactedMarkings(s: MarkingState, marks: readonly RedactionMark[], dropNames: readonly number[] = [], opts: { areaTexts?: readonly string[]; keep?: Readonly<Record<string, boolean>> } = {}): RedactedMarkings {
  const long = (opts.areaTexts ?? []).filter((t) => foldText(t).length >= BYTE_CHECK_MIN_CHARS);
  const forbidden = [...new Set([...redactionTerms(marks), ...long])];
  const words = areaWords(long);
  const keep = opts.keep ?? {};
  const entries = new Map(markingEntries(s, forbidden, words).map((e) => [e.key, e]));
  const goes = (key: string): boolean => {
    const e = entries.get(key);
    return !!e && (e.holds !== null || (e.word !== null && keep[key] !== true));
  };
  const bars = (page: number) => barsOn(marks, page);
  const dropped = { comments: 0, markups: 0, pageNames: 0, regions: 0, columns: 0, comparisons: 0, calibrations: 0 };
  const columns = (s.columns ?? []).filter((c) => {
    const out = goes(`eintrag:spalte:${c.id}`);
    if (out) dropped.columns += 1;
    return !out;
  });
  const columnIds = new Set(columns.map((c) => c.id));
  const markups: Markup[] = [];
  for (const m of s.markups) {
    const underBar = WORDED_KINDS.includes(m.art) && m.punkte.some((p) => bars(m.seite).some((b) => inRect(p, b)));
    if (underBar || goes(`eintrag:markierung:${m.id}`)) {
      dropped.markups += 1;
      continue;
    }
    const { ausPdf: _, werte, ...rest } = m;
    const kept = werte ? Object.fromEntries(Object.entries(werte).filter(([k]) => columnIds.has(k))) : undefined;
    markups.push({ ...rest, ...(kept && Object.keys(kept).length > 0 ? { werte: kept } : {}) });
  }
  const comments: TextComment[] = [];
  for (const c of s.comments) {
    const b = bars(c.seite);
    const underBar = c.rechtecke.some((r) => b.some((x) => rectsMeet(x, r))) || (c.punkt !== undefined && b.some((x) => inRect(c.punkt as Point, x)));
    if (underBar || goes(`eintrag:kommentar:${c.id}`)) {
      dropped.comments += 1;
      continue;
    }
    const { ausPdf: _, ...rest } = c;
    comments.push(rest);
  }
  const names = new Set(dropNames);
  const pageNames = (s.pageNames ?? []).filter((n: PageName) => {
    const out = names.has(n.seite) || termIn(textsOf(n).join('\n'), forbidden) !== null;
    if (out) dropped.pageNames += 1;
    return !out;
  });
  const regions = (s.regions ?? []).filter((r) => {
    const out = goes(`eintrag:ausschnitt:${r.id}`);
    if (out) dropped.regions += 1;
    return !out;
  });
  const comparisons = (s.comparisons ?? []).filter((c) => {
    const out = goes(`eintrag:vergleich:${c.id}`);
    if (out) dropped.comparisons += 1;
    return !out;
  });
  const calibrations = new Map(
    [...s.calibrations].filter(([page]) => {
      const out = goes(`eintrag:massstab:${page}`);
      if (out) dropped.calibrations += 1;
      return !out;
    }),
  );
  const state: MarkingState = {
    markups,
    calibrations,
    comments,
    ...(columns.length > 0 ? { columns } : {}),
    ...(regions.length > 0 ? { regions } : {}),
    ...(comparisons.length > 0 ? { comparisons } : {}),
    ...(pageNames.length > 0 ? { pageNames } : {}),
    ...(s.nameFields ? { nameFields: s.nameFields } : {}),
  };
  return { state, dropped };
}

/** The neutral name of a redacted PDF whose own name held a redacted text. */
export const NEUTRAL_PDF_NAME = 'Dokument_geschwaerzt.pdf';

/**
 * „Grundriss EG_geschwaerzt.pdf“: the proposed name of the redacted PDF — or `NEUTRAL_PDF_NAME` when the open PDF's
 * name holds one of `texts` (a term, a text or a word of a redacted area): a file name travels with the file.
 */
export const redactedPdfName = (pdfName: string, texts: readonly string[] = []): string => (termIn(pdfName.replace(/\.pdf$/i, ''), texts) !== null ? NEUTRAL_PDF_NAME : `${pdfName.replace(/\.pdf$/i, '')}_geschwaerzt.pdf`);
