import { Page, render } from '@lv-studio/pdf';
import type { Matrix, Point } from '../view/types.js';
import type { MarkingState } from './history.js';

/**
 * Two plan states over each other (PW7): the pure part of „Vergleichen“ in the PDF tool.
 *
 * - **Aligning.** The second page („dort“, the other page) is placed onto the open page („hier“) by a similarity
 *   transform: shift, turn and one scale, never a shear or a mirror (a plan printed at another scale or turned on
 *   its sheet is still the same plan). Pages of the same size are aligned by their boxes (`sameSizeAlignment`);
 *   otherwise the planner names two or three pairs of points (`alignByPoints`): two give the transform exactly, three
 *   a least-squares fit whose residual is reported. Pairs that cannot give a transform are refused with a German
 *   reason.
 * - **Remembering.** A comparison of a page (`PageComparison`) belongs to the marking state, so undo and the marking file
 *   (version 4) carry it: the page here, the other PDF's name and page, which of the two is the new state, the
 *   transform and, aligned by hand, the pairs it came from.
 * - **Drawing.** `compositeComparison` lays two pictures of the pages (RGBA pixels, as a canvas gives them) over each
 *   other: each is turned into its darkness, tinted in its own hue (white stays white, black becomes the hue) and the
 *   two tints are multiplied. What both pages draw turns dark (the product of the two hues), what only the old one
 *   draws keeps the old hue, what only the new one draws the new hue. The hues come from the caller (the layout's
 *   tokens); a colour is never the only sign, the legend names each page in words.
 * - **Writing.** `comparisonPdf` writes the composed picture with its legend as a new one-page PDF.
 *
 * Differences never become markings by themselves: the planner sets clouds where she sees a change.
 */

/** x' = a·x − b·y + e, y' = b·x + a·y + f: a turn by atan2(b, a), a scale of √(a² + b²), a shift (e, f). */
export interface Similarity {
  a: number;
  b: number;
  e: number;
  f: number;
}

export const IDENTITY_SIMILARITY: Similarity = { a: 1, b: 0, e: 0, f: 0 };

/** A point of the other page on the open page. */
export const applySimilarity = (t: Similarity, p: Point): Point => ({ x: t.a * p.x - t.b * p.y + t.e, y: t.b * p.x + t.a * p.y + t.f });

/** The transform back: from the open page to the other page. */
export function invertSimilarity(t: Similarity): Similarity {
  const d = t.a * t.a + t.b * t.b;
  const a = t.a / d;
  const b = -t.b / d;
  return { a, b, e: -(a * t.e - b * t.f), f: -(b * t.e + a * t.f) };
}

/** The transform as a PDF matrix `[a b c d e f]` (x' = a·x + c·y + e, y' = b·x + d·y + f). */
export const similarityMatrix = (t: Similarity): Matrix => [t.a, t.b, -t.b, t.a, t.e, t.f];

/** The parts of a transform in a planner's terms: the scale factor, the turn in degrees (counter-clockwise), the shift in page units. */
export function similarityParts(t: Similarity): { scale: number; degrees: number; dx: number; dy: number } {
  const degrees = (Math.atan2(t.b, t.a) * 180) / Math.PI;
  return { scale: Math.hypot(t.a, t.b), degrees: Math.abs(degrees) < 1e-9 ? 0 : degrees, dx: t.e, dy: t.f };
}

/** A point on the open page (`hier`) and the same point on the other page (`dort`), both in their page's units. */
export interface PointPair {
  hier: Point;
  dort: Point;
}

/** How far the fitted points miss their partners, in units of the open page: the root mean square and the largest. */
export interface Residual {
  mean: number;
  max: number;
}

export type AlignResult = { ok: true; transform: Similarity; residual: Residual } | { ok: false; reason: string };

/** The fewest and the most pairs of points an alignment by hand takes. */
export const MIN_PAIRS = 2;
export const MAX_PAIRS = 3;
/** Two points of one page closer than this (page units, about 0,7 mm on paper) are one point. */
export const MIN_POINT_DISTANCE = 2;
/** A scale between the two pages beyond 1:50 or 50:1 is taken for points that do not belong together. */
const MAX_SCALE = 50;

const dist = (p: Point, q: Point): number => Math.hypot(p.x - q.x, p.y - q.y);

/**
 * The similarity transform that takes each pair's point on the other page (`dort`) onto its point on the open page
 * (`hier`). Two pairs give it exactly; three give the least-squares fit (shift, turn and one scale, no shear, no
 * mirror), and the residual says how well the three agree. Refused, with the reason in German: fewer than two or
 * more than three pairs, two points of one page that lie on each other, a scale beyond 1:50.
 */
export function alignByPoints(pairs: readonly PointPair[]): AlignResult {
  if (pairs.length < MIN_PAIRS) return { ok: false, reason: `Zum Ausrichten braucht es mindestens zwei Punktpaare, hier ${pairs.length === 1 ? 'ist es eins' : 'ist keins'}.` };
  if (pairs.length > MAX_PAIRS) return { ok: false, reason: `Ausgerichtet wird mit zwei oder drei Punktpaaren, nicht mit ${pairs.length}.` };
  for (let i = 0; i < pairs.length; i += 1) {
    for (let k = i + 1; k < pairs.length; k += 1) {
      const p = pairs[i] as PointPair;
      const q = pairs[k] as PointPair;
      if (dist(p.dort, q.dort) < MIN_POINT_DISTANCE) return { ok: false, reason: `Punkt ${i + 1} und Punkt ${k + 1} liegen im zweiten Plan aufeinander; daraus lassen sich Drehung und Maßstab nicht ablesen. Weiter auseinander liegende Punkte wählen.` };
      if (dist(p.hier, q.hier) < MIN_POINT_DISTANCE) return { ok: false, reason: `Punkt ${i + 1} und Punkt ${k + 1} liegen im offenen Plan aufeinander; daraus lassen sich Drehung und Maßstab nicht ablesen. Weiter auseinander liegende Punkte wählen.` };
    }
  }
  const n = pairs.length;
  const cf = { x: pairs.reduce((s, p) => s + p.dort.x, 0) / n, y: pairs.reduce((s, p) => s + p.dort.y, 0) / n };
  const ct = { x: pairs.reduce((s, p) => s + p.hier.x, 0) / n, y: pairs.reduce((s, p) => s + p.hier.y, 0) / n };
  let sxx = 0;
  let sxy = 0;
  let suu = 0;
  for (const p of pairs) {
    const u = { x: p.dort.x - cf.x, y: p.dort.y - cf.y };
    const v = { x: p.hier.x - ct.x, y: p.hier.y - ct.y };
    sxx += u.x * v.x + u.y * v.y;
    sxy += u.x * v.y - u.y * v.x;
    suu += u.x * u.x + u.y * u.y;
  }
  const a = sxx / suu;
  const b = sxy / suu;
  const scale = Math.hypot(a, b);
  if (!(scale > 1 / MAX_SCALE && scale < MAX_SCALE)) return { ok: false, reason: 'Die Punktpaare ergeben einen Maßstab zwischen den Plänen jenseits von 1:50; sie gehören wohl nicht zueinander.' };
  const transform: Similarity = { a, b, e: ct.x - (a * cf.x - b * cf.y), f: ct.y - (b * cf.x + a * cf.y) };
  const misses = pairs.map((p) => dist(applySimilarity(transform, p.dort), p.hier));
  return { ok: true, transform, residual: { mean: Math.sqrt(misses.reduce((s, m) => s + m * m, 0) / n), max: Math.max(...misses) } };
}

/** A page's box in its own units: `[x0, y0, x1, y1]` (the CropBox, else the MediaBox). */
export type PageBox = readonly [number, number, number, number];

/** How close two page sizes must be to count as the same, in page units (about 0,2 mm). */
export const SAME_SIZE_TOLERANCE = 0.5;

/**
 * Pages of the same size are aligned by their boxes: the other page's box is shifted onto the open page's (pages
 * drawn from one plan template differ only in content). `null` when the sizes differ: then by hand.
 */
export function sameSizeAlignment(hier: PageBox, dort: PageBox): Similarity | null {
  const w = (b: PageBox) => b[2] - b[0];
  const h = (b: PageBox) => b[3] - b[1];
  if (Math.abs(w(hier) - w(dort)) > SAME_SIZE_TOLERANCE || Math.abs(h(hier) - h(dort)) > SAME_SIZE_TOLERANCE) return null;
  return { a: 1, b: 0, e: hier[0] - dort[0], f: hier[1] - dort[1] };
}

/* ---------- the comparison of a page, in the marking state ---------- */

/** Which state the open page shows; the other page is the other one. */
export type CompareRole = 'alt' | 'neu';
export const COMPARE_ROLES: readonly CompareRole[] = ['alt', 'neu'];

/** How the other page was placed: by the same page size, by pairs of points, or not yet (a different size: as it lies). */
export type AlignmentWay = 'gleiche-groesse' | 'punkte' | 'ohne';
export const ALIGNMENT_WAYS: readonly AlignmentWay[] = ['gleiche-groesse', 'punkte', 'ohne'];

/** A page compared with a second page: the one remembered comparison of the page `seite`. */
export interface PageComparison {
  id: string;
  /** The open page. */
  seite: number;
  /** The other PDF's name (this PDF's own name when the second page is one of its own). */
  dokument: string;
  /** The page of the other PDF. */
  andereSeite: number;
  /** What the open page is: the new state (the usual case) or the old one. */
  offen: CompareRole;
  /** From the other page onto the open page. */
  ausrichtung: Similarity;
  wie: AlignmentWay;
  /** The pairs of points it was aligned by (only with `wie: 'punkte'`). */
  paare?: readonly PointPair[];
}

/** The comparison of page `page`, or `null`. */
export const comparisonOn = (s: MarkingState, page: number): PageComparison | null => s.comparisons?.find((c) => c.seite === page) ?? null;

/** The state with `c` as the comparison of its page (one per page: it replaces the one before). */
export function withComparison(s: MarkingState, c: PageComparison): MarkingState {
  const rest = (s.comparisons ?? []).filter((x) => x.seite !== c.seite);
  return { ...s, comparisons: [...rest, c].sort((x, y) => x.seite - y.seite) };
}

/** The state without the comparison of page `page`. */
export function withoutComparison(s: MarkingState, page: number): MarkingState {
  if (!comparisonOn(s, page)) return s;
  const rest = (s.comparisons ?? []).filter((x) => x.seite !== page);
  const { comparisons: _, ...without } = s;
  return rest.length > 0 ? { ...without, comparisons: rest } : without;
}

/** The role of the other page. */
export const otherRole = (c: Pick<PageComparison, 'offen'>): CompareRole => (c.offen === 'neu' ? 'alt' : 'neu');

/* ---------- drawing the two pages over each other ---------- */

/** A colour, each channel 0…255. */
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** What is shown: both pages, or one alone (to see each in its own colour, never only told by colour). */
export type CompareShow = 'beide' | 'alt' | 'neu';
export const COMPARE_SHOWS: readonly CompareShow[] = ['beide', 'alt', 'neu'];

export interface CompositeOptions {
  alt: Rgb;
  neu: Rgb;
  show: CompareShow;
  /** How strongly each page is drawn, 0…1 (1: its full hue). */
  opacityAlt: number;
  opacityNeu: number;
}

/**
 * The two pictures over each other, as RGBA pixels of the same size (a canvas's `ImageData.data`; `null` for a page
 * that is not there). Each pixel's darkness (1 − luminance, transparent counts as paper) is tinted in the page's hue
 * and the two tints are multiplied: paper stays white, a line of one page alone takes that page's hue, a line of both
 * the product of the two hues, which is dark. The result is opaque. Written into `out` when given (same length).
 */
export function compositeComparison(alt: ArrayLike<number> | null, neu: ArrayLike<number> | null, o: CompositeOptions, out?: Uint8ClampedArray): Uint8ClampedArray {
  const length = (alt ?? neu)?.length ?? 0;
  const result = out ?? new Uint8ClampedArray(length);
  const useAlt = alt && o.show !== 'neu' ? alt : null;
  const useNeu = neu && o.show !== 'alt' ? neu : null;
  const k = (opacity: number, hue: Rgb): [number, number, number] => {
    const op = Math.max(0, Math.min(1, opacity));
    return [op * (255 - hue.r), op * (255 - hue.g), op * (255 - hue.b)];
  };
  const [ar, ag, ab] = k(o.opacityAlt, o.alt);
  const [nr, ng, nb] = k(o.opacityNeu, o.neu);
  const darkness = (px: ArrayLike<number>, i: number): number => {
    const lum = 0.299 * (px[i] as number) + 0.587 * (px[i + 1] as number) + 0.114 * (px[i + 2] as number);
    return (1 - lum / 255) * ((px[i + 3] as number) / 255);
  };
  for (let i = 0; i + 3 < length; i += 4) {
    let r = 255;
    let g = 255;
    let b = 255;
    if (useAlt) {
      const d = darkness(useAlt, i);
      r = 255 - d * ar;
      g = 255 - d * ag;
      b = 255 - d * ab;
    }
    if (useNeu) {
      const d = darkness(useNeu, i);
      r = (r * (255 - d * nr)) / 255;
      g = (g * (255 - d * ng)) / 255;
      b = (b * (255 - d * nb)) / 255;
    }
    result[i] = r;
    result[i + 1] = g;
    result[i + 2] = b;
    result[i + 3] = 255;
  }
  return result;
}

/**
 * A CSS colour as the browser computes it („rgb(198, 40, 40)“, „rgba(…)“, „#c62828“) to its channels; `null` for any
 * other form (the caller then asks the canvas).
 */
export function parseCssRgb(text: string): Rgb | null {
  const s = text.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(s);
  if (hex) {
    const h = hex[1] as string;
    const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
    return { r: Number.parseInt(full.slice(0, 2), 16), g: Number.parseInt(full.slice(2, 4), 16), b: Number.parseInt(full.slice(4, 6), 16) };
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[,/]\s*[\d.]+%?\s*)?\)$/.exec(s);
  if (!rgb) return null;
  const c = [rgb[1], rgb[2], rgb[3]].map((x) => Math.max(0, Math.min(255, Math.round(Number(x)))));
  return { r: c[0] as number, g: c[1] as number, b: c[2] as number };
}

/* ---------- the comparison as a new PDF ---------- */

/** The proposed name of the written comparison: never the name of either PDF. */
export function comparisonFileName(pdfName: string, page: number): string {
  return `${pdfName.replace(/\.pdf$/i, '')}_Vergleich_Seite_${page}.pdf`;
}

/** One line of the legend under the picture; with `colour`, a box in that colour stands before it. */
export interface LegendLine {
  text: string;
  colour?: Rgb;
  bold?: boolean;
}

export interface ComparisonPdfInput {
  /** The composed picture as a JPEG. */
  jpeg: Uint8Array;
  /** The open page's size in points: the picture takes it. */
  width: number;
  height: number;
  legend: readonly LegendLine[];
  title: string;
}

/** The room the legend takes under the picture: a margin and one line per entry, in points. */
const LEGEND_LINE = 14;
const LEGEND_MARGIN = 16;

/**
 * The comparison as a new one-page PDF: the picture at the open page's size, under it the legend in words (each
 * page named with its file and page, a box in its hue before it). Written with `@lv-studio/pdf`; the originals stay
 * as they are.
 */
export function comparisonPdf(input: ComparisonPdfInput): Uint8Array {
  const band = LEGEND_MARGIN * 2 + input.legend.length * LEGEND_LINE;
  const page = new Page(1, input.width, input.height + band);
  page.image(0, 0, input.width, input.height, { jpeg: input.jpeg });
  page.line(0, input.height, input.width, input.height, { width: 0.5 });
  input.legend.forEach((line, i) => {
    const y = input.height + LEGEND_MARGIN + (i + 1) * LEGEND_LINE - 4;
    if (line.colour) page.box(LEGEND_MARGIN, y - 8, 9, 9, [line.colour.r / 255, line.colour.g / 255, line.colour.b / 255]);
    page.text(LEGEND_MARGIN + (line.colour ? 14 : 0), y, line.text, { size: 9, bold: line.bold === true });
  });
  return render([page], { title: input.title, producer: 'PDF-Werkzeug' });
}
