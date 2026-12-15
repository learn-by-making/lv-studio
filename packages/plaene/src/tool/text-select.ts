import type { Point } from '../view/types.js';
import type { PageRect } from './comment.js';

/**
 * Selecting text on a page by dragging over it, as in a PDF reader: the text runs of a page (as
 * pdf.js's `getTextContent` gives them, in page units) are put into lines and reading order, and a
 * drag from one point to another selects every character between them in that order. Pure: the viewer
 * hands in the runs and the two points; the quoted text and one rectangle per line come back.
 *
 * Where a character stands inside a run is not in the text content (it gives each run's start and
 * width only). The viewer may hand in `measure`, the width of a character in the run's font family
 * (the browser's measure of a similar font): the run's width is then shared in those proportions;
 * without it, evenly. Either way a selection's end inside a word can lie a little beside a letter's
 * edge; whole runs and lines are exact. Runs that do not run left to right (rotated text) are left out.
 */

/** One run of text in page units: the start of its baseline, its width and the font's height. */
export interface TextRun {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** The font family pdf.js names for the run (`serif`, `sans-serif`, …), for `measure`. */
  font?: string;
  /** Recognised on a scan (PW15, `recognised.ts`): „erkannt, nicht geprüft“. */
  erkannt?: true;
}

/** The width of one character in a font family, in any unit (only the proportions count). */
export type MeasureChar = (ch: string, font: string) => number;

/** A run as pdf.js's text content has it: the string, the transform `[a b c d e f]`, width and height. */
export interface PdfTextItem {
  str?: string;
  transform?: readonly number[];
  width?: number;
  height?: number;
  fontName?: string;
  /** Not pdf.js's: a word recognised on a scan (PW15, `recognisedItems`). */
  erkannt?: boolean;
}

/**
 * The runs of pdf.js's text items that a selection can use: horizontal, left to right, with a width and
 * some text. pdf.js gives these in the page's own units (PDF points, y up), as the vector model has them.
 */
export function textRuns(items: readonly PdfTextItem[], styles: Readonly<Record<string, { fontFamily?: string }>> = {}): TextRun[] {
  const out: TextRun[] = [];
  for (const it of items) {
    const t = it.transform;
    const text = it.str ?? '';
    if (!t || t.length < 6 || text === '' || !(typeof it.width === 'number' && it.width > 0))
      continue;
    const [a = 0, b = 0, , d = 0, e = 0, f = 0] = t;
    // left to right and upright: no rotation, no mirror
    if (!(a > 0) || Math.abs(b) > Math.abs(a) * 0.01 || !(d > 0)) continue;
    const height =
      typeof it.height === 'number' && it.height > 0 ? it.height : Math.hypot(t[2] ?? 0, d);
    const font = it.fontName ? styles[it.fontName]?.fontFamily : undefined;
    out.push({ text, x: e, y: f, width: it.width, height, ...(font ? { font } : {}), ...(it.erkannt ? { erkannt: true as const } : {}) });
  }
  return out;
}

/** One character placed on the page, or a separator between runs and lines (`width` 0). */
interface Glyph {
  ch: string;
  x0: number;
  x1: number;
  line: number;
  erkannt?: true;
}

interface Line {
  /** The baseline and the height of the line's tallest run. */
  y: number;
  height: number;
  runs: TextRun[];
}

/** The runs in lines (top to bottom, y up), each line's runs from left to right. */
export function textLines(runs: readonly TextRun[]): Line[] {
  const sorted = [...runs].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Line[] = [];
  for (const r of sorted) {
    const line = lines.find((l) => Math.abs(l.y - r.y) <= Math.min(l.height, r.height) * 0.5);
    if (line) {
      line.runs.push(r);
      line.height = Math.max(line.height, r.height);
    } else lines.push({ y: r.y, height: r.height, runs: [r] });
  }
  for (const l of lines) l.runs.sort((a, b) => a.x - b.x);
  return lines.sort((a, b) => b.y - a.y);
}

/** The characters of all lines in reading order, a space between runs with a gap and between lines. */
function glyphsOf(lines: readonly Line[], measure?: MeasureChar): Glyph[] {
  const out: Glyph[] = [];
  lines.forEach((l, li) => {
    if (li > 0) out.push({ ch: ' ', x0: Number.NaN, x1: Number.NaN, line: -1 });
    let end: number | null = null;
    for (const r of l.runs) {
      const chars = [...r.text];
      const gap = end === null ? 0 : r.x - end;
      const last = out[out.length - 1];
      if (end !== null && gap > r.height * 0.15 && last && last.ch !== ' ' && chars[0] !== ' ')
        out.push({ ch: ' ', x0: end, x1: r.x, line: li });
      const weights = measure && r.font ? chars.map((ch) => Math.max(0, measure(ch, r.font as string))) : chars.map(() => 1);
      const total = weights.reduce((a, b) => a + b, 0);
      const share = total > 0 ? weights.map((w) => (w / total) * r.width) : chars.map(() => r.width / chars.length);
      let at = r.x;
      chars.forEach((ch, i) => {
        const w = share[i] ?? 0;
        out.push({ ch, x0: at, x1: at + w, line: li, ...(r.erkannt ? { erkannt: true as const } : {}) });
        at += w;
      });
      end = r.x + r.width;
    }
  });
  return out;
}

/** The line nearest to `p` vertically: the one whose band (from below its baseline to its top) holds it, else the closest. */
function lineAt(lines: readonly Line[], p: Point): number {
  let best = 0;
  let bestD = Number.POSITIVE_INFINITY;
  lines.forEach((l, i) => {
    const bottom = l.y - l.height * 0.3;
    const top = l.y + l.height;
    const d = p.y < bottom ? bottom - p.y : p.y > top ? p.y - top : 0;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/** The caret before which `p` stands: an index into the glyphs (0 … length). */
function caretAt(glyphs: readonly Glyph[], lines: readonly Line[], p: Point): number {
  const li = lineAt(lines, p);
  let first = -1;
  let last = -1;
  for (let i = 0; i < glyphs.length; i += 1) {
    const g = glyphs[i] as Glyph;
    if (g.line !== li) continue;
    if (first < 0) first = i;
    last = i;
    if (p.x < (g.x0 + g.x1) / 2) return i;
  }
  return last < 0 ? 0 : last + 1;
}

export interface TextSelection {
  /** The selected text, its runs joined by spaces and its lines by a space, trimmed. */
  text: string;
  /** One rectangle per line the selection touches, in page units (y up). */
  rects: PageRect[];
  /** Some of it is recognised text (PW15): „erkannt, nicht geprüft“. */
  erkannt?: true;
}

/**
 * The text between a drag's start and end on a page, in reading order, and where it stands; `null` when
 * the page has no text there or the drag selects nothing but spaces.
 */
export function selectText(runs: readonly TextRun[], from: Point, to: Point, measure?: MeasureChar): TextSelection | null {
  const lines = textLines(runs);
  if (lines.length === 0) return null;
  const glyphs = glyphsOf(lines, measure);
  const a = caretAt(glyphs, lines, from);
  const b = caretAt(glyphs, lines, to);
  const [s, e] = a <= b ? [a, b] : [b, a];
  const picked = glyphs.slice(s, e);
  const text = picked
    .map((g) => g.ch)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  if (text === '') return null;
  const rects: PageRect[] = [];
  for (const [li, line] of lines.entries()) {
    const on = picked.filter((g) => g.line === li && g.ch.trim() !== '');
    if (on.length === 0) continue;
    rects.push({
      x0: Math.min(...on.map((g) => g.x0)),
      y0: line.y - line.height * 0.25,
      x1: Math.max(...on.map((g) => g.x1)),
      y1: line.y + line.height * 0.85,
    });
  }
  return picked.some((g) => g.erkannt) ? { text, rects, erkannt: true } : { text, rects };
}
