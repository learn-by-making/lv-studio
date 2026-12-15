import type { PageRect } from './comment.js';
import type { PdfTextItem } from './text-select.js';

/**
 * Scanned pages and unreadable characters for Schwärzen (PW12, fifth review), the pure part.
 *
 * Many scanners and OCR programs put the text they recognised INVISIBLY (text rendering mode 3, ISO 32000-1 9.3.6) over
 * the page's image. pdf.js reads that text like any other; but what a reader SEES on such a page is the image, and the
 * invisible layer may be misread („Musterrnann“) or lie beside the image's words. So a page is told apart as
 * - `textschicht` („Scan mit Textschicht“): an image covers most of its visible box (`SCAN_IMAGE_SHARE`) and most of
 *   the characters it paints are invisible (`SCAN_INVISIBLE_SHARE`), or
 * - `ohne-text` (a plain scan): an image covers most of its box and it shows no text at all,
 * from what the tool already reads of each page: pdf.js's operator list (`pageLookOf`: where its images are placed,
 * through the transform of each, and how many characters it paints in which rendering mode) and its text items. A page
 * whose text is visible over a full-page background image is no scan; a CAD sheet with a logo is none either.
 *
 * Characters the search cannot read (A6b): a font whose letters are not mapped to text makes pdf.js read other
 * characters than the reader sees — a Private Use character, U+FFFD, a control character, or (a composite font whose
 * ToUnicode map lacks a code) the code itself as a character, which pdf-aendern's font walk names per page
 * (`RedactionFacts.pages[].unreadable`). Such a character standing between two letters (`oddChars`) is a sign that a
 * word there may not be what the search reads.
 */

/** The share of a page's visible box its images must cover for the page to count as a scan. */
export const SCAN_IMAGE_SHARE = 0.5;
/** The share of a page's painted characters that must be invisible (rendering mode 3 or 7) for an OCR text layer. */
export const SCAN_INVISIBLE_SHARE = 0.8;

/** pdf.js's operator codes read here (`OPS` of pdf.js). */
const OP = {
  save: 10,
  restore: 11,
  transform: 12,
  setTextRenderingMode: 38,
  showText: 44,
  showSpacedText: 45,
  nextLineShowText: 46,
  nextLineSetSpacingShowText: 47,
  paintFormXObjectBegin: 74,
  paintFormXObjectEnd: 75,
  beginGroup: 76,
  endGroup: 77,
  beginAnnotation: 80,
  endAnnotation: 81,
  paintImageMaskXObject: 83,
  paintImageXObject: 85,
  paintInlineImageXObject: 86,
} as const;

/** What a page draws besides the words of its text, as far as telling a scan goes (`pageLookOf`). */
export interface PageLook {
  /** Where each image is drawn (its unit square through the transform), in page units. */
  images: PageRect[];
  /** Characters (not white space) the page's own content shows. */
  chars: number;
  /** Of them, those shown in rendering mode 3 (invisible) or 7 (clip only): nothing of them is painted. */
  invisible: number;
}

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** `m` applied first, then `n` (PDF's `cm`: the new matrix is m × CTM). */
const times = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];

const matrixOf = (v: unknown): Matrix | null => {
  if (!v || typeof v !== 'object' || !('length' in v)) return null;
  const a = Array.from(v as ArrayLike<unknown>);
  return a.length === 6 && a.every((x) => typeof x === 'number' && Number.isFinite(x)) ? (a as Matrix) : null;
};

/** The characters (not white space) of pdf.js's glyphs in a show operator's arguments. */
function shownChars(v: unknown, depth = 0): number {
  if (depth > 4 || !v || typeof v !== 'object') return 0;
  if (Array.isArray(v)) return v.reduce((n: number, x) => n + shownChars(x, depth + 1), 0);
  const u = (v as { unicode?: unknown }).unicode;
  return typeof u === 'string' ? [...u].filter((c) => c.trim() !== '').length : 0;
}

/**
 * A page's look (`PageLook`) from its operator list (pdf.js's `getOperatorList`, as read for the drawn text): the
 * transform kept through `save`/`restore`, `transform`, forms and groups; each image drawn (`paintImageXObject`, an
 * inline image, an image mask) as its unit square through it; each character shown and whether its rendering mode
 * paints nothing. Annotations' appearances do not count. Pure.
 */
export function pageLookOf(list: { fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> }): PageLook {
  const out: PageLook = { images: [], chars: 0, invisible: 0 };
  let ctm: Matrix = IDENTITY;
  let mode = 0;
  const saved: { ctm: Matrix; mode: number }[] = [];
  let annotation = 0;
  for (let i = 0; i < list.fnArray.length; i += 1) {
    const fn = list.fnArray[i] as number;
    const args = list.argsArray[i];
    const a = Array.isArray(args) ? args : [];
    if (fn === OP.beginAnnotation) annotation += 1;
    else if (fn === OP.endAnnotation) annotation = Math.max(0, annotation - 1);
    else if (fn === OP.save) saved.push({ ctm, mode });
    else if (fn === OP.restore) ({ ctm, mode } = saved.pop() ?? { ctm, mode });
    else if (fn === OP.transform) {
      const m = matrixOf(args);
      if (m) ctm = times(m, ctm);
    } else if (fn === OP.paintFormXObjectBegin || fn === OP.beginGroup) {
      saved.push({ ctm, mode });
      const m = fn === OP.paintFormXObjectBegin ? matrixOf(a[0]) : matrixOf((a[0] as { matrix?: unknown } | undefined)?.matrix);
      if (m) ctm = times(m, ctm);
    } else if (fn === OP.paintFormXObjectEnd || fn === OP.endGroup) ({ ctm, mode } = saved.pop() ?? { ctm, mode });
    else if (fn === OP.setTextRenderingMode) mode = typeof a[0] === 'number' ? a[0] : mode;
    else if (annotation > 0) continue;
    else if (fn === OP.paintImageXObject || fn === OP.paintInlineImageXObject || fn === OP.paintImageMaskXObject) {
      const pts = [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ].map(([x = 0, y = 0]) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]] as const);
      out.images.push({ x0: Math.min(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), x1: Math.max(...pts.map((p) => p[0])), y1: Math.max(...pts.map((p) => p[1])) });
    } else if (fn === OP.showText || fn === OP.showSpacedText || fn === OP.nextLineShowText || fn === OP.nextLineSetSpacingShowText) {
      const n = shownChars(args);
      out.chars += n;
      if (mode === 3 || mode === 7) out.invisible += n;
    }
  }
  return out;
}

/** The share of `box` the images cover (each clipped to the box, added up, at most 1; overlapping images count twice, which only matters for a page that is a scan anyway). */
export function imageShare(images: readonly PageRect[], box: PageRect): number {
  const area = (box.x1 - box.x0) * (box.y1 - box.y0);
  if (!(area > 0)) return 0;
  let covered = 0;
  for (const r of images) {
    const w = Math.min(r.x1, box.x1) - Math.max(r.x0, box.x0);
    const h = Math.min(r.y1, box.y1) - Math.max(r.y0, box.y0);
    if (w > 0 && h > 0) covered += w * h;
  }
  return Math.min(1, covered / area);
}

/** How a page is scanned: with an invisible text layer, without any text, or not a scan (`null`). */
export type ScanKind = 'textschicht' | 'ohne-text';

/**
 * Whether a page is a scan (see the file's comment): its images cover at least `SCAN_IMAGE_SHARE` of its visible box
 * `box`, and either it shows no text (no text item with a letter or digit, no character painted) — `ohne-text` — or at
 * least `SCAN_INVISIBLE_SHARE` of the characters it shows are invisible — `textschicht`. Without a look or a box: not
 * known, `null`. Pure.
 */
export function scanKindOf(look: PageLook | null | undefined, items: readonly PdfTextItem[], box: PageRect | null | undefined): ScanKind | null {
  if (!look || !box || imageShare(look.images, box) < SCAN_IMAGE_SHARE) return null;
  const text = items.some((i) => /[\p{L}\p{N}]/u.test(i.str ?? ''));
  if (!text && look.chars === 0) return 'ohne-text';
  return look.chars > 0 && look.invisible / look.chars >= SCAN_INVISIBLE_SHARE ? 'textschicht' : null;
}

/* ---------- characters the search cannot read ---------- */

/** Whether `ch` is a Private Use character (U+E000–U+F8FF, planes 15 and 16), U+FFFD, or a control character other than white space. */
export function unreadableChar(ch: string): boolean {
  const c = ch.codePointAt(0) ?? 0;
  if (c >= 0xe000 && c <= 0xf8ff) return true;
  if (c >= 0xf0000) return true;
  if (c === 0xfffd) return true;
  return /\p{Cc}/u.test(ch) && !/\s/u.test(ch);
}

const LETTER = /\p{L}/u;

/**
 * The characters of a page's text items the search cannot read (`unreadableChar`, or one of `extra`: what pdf-aendern's
 * font walk names for the page) that stand between two letters in one item — the sign that a font's letters there are
 * not mapped, as one string without repeats; empty: none. A Private Use bullet at a line's start is no sign. Pure.
 */
export function oddChars(items: readonly PdfTextItem[], extra = ''): string {
  const odd = new Set<string>();
  const known = new Set([...extra]);
  for (const it of items) {
    const s = [...(it.str ?? '')];
    for (let k = 1; k + 1 < s.length; k += 1) {
      const ch = s[k] as string;
      if ((unreadableChar(ch) || known.has(ch)) && LETTER.test(s[k - 1] as string) && LETTER.test(s[k + 1] as string)) odd.add(ch);
    }
  }
  return [...odd].join('');
}

/** The letters a ligature glyph stands for, longest first: one unreadable character may stand for them (`termOccurrences`). */
export const LIGATURES: readonly string[] = ['ffi', 'ffl', 'ff', 'fi', 'fl', 'ft', 'st'];
