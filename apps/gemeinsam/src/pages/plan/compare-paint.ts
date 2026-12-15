/**
 * Drawing two plan states over each other in the browser (PW7), for the screen and for the PDF it writes: both pages
 * are drawn by pdf.js into canvases of their own — the open page with the view's viewport, the second page through
 * its alignment (a transform pdf.js applies before its viewport) — and their pixels are laid over each other by
 * `compositeComparison` of `@lv-studio/plaene` (each page's darkness in its hue, the two multiplied: what both draw turns
 * dark). The two hues are the layout's: read from an element the stylesheet colours (`data-plan-compare-hue`), never
 * written here.
 *
 * Chosen over the canvas's own `multiply` blending because the same pure function, tested on pixels, then draws the
 * screen and the written PDF alike, and because a page's black would stay black under `multiply` (it has to become its
 * hue first, which a blend mode does not do).
 */
import { type CompareShow, compositeComparison, type Matrix, type PageComparison, parseCssRgb, type Rgb, similarityMatrix, times } from '@lv-studio/plaene';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';

/** The colour an element is drawn in (the layout's token on it), as channels; `null` where the browser gives none. */
export function hueOf(el: Element | null): Rgb | null {
  if (!el) return null;
  const view = el.ownerDocument?.defaultView;
  const colour = view?.getComputedStyle(el).color ?? '';
  if (colour === '') return null;
  const plain = parseCssRgb(colour);
  if (plain) return plain;
  // another form (oklch, color()): the canvas turns it into pixels
  try {
    const c = el.ownerDocument.createElement('canvas');
    c.width = 1;
    c.height = 1;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.fillStyle = colour;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return { r: r as number, g: g as number, b: b as number };
  } catch {
    return null;
  }
}

/** A matrix undone (pdf.js's viewport transforms are always invertible). */
function inverse(m: Matrix): Matrix {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

interface ViewportLike {
  width: number;
  height: number;
  transform?: number[];
}

/** What one drawing of the comparison needs: the two pages, the alignment, the open page's viewport, the colours. */
export interface CompositeJob {
  here: PDFPageProxy;
  /** The open page's viewport (with the view's offsets for the screen). */
  viewport: ViewportLike;
  other: PDFPageProxy;
  pair: PageComparison;
  hues: { alt: Rgb; neu: Rgb } | null;
  show: CompareShow;
  /** The second page's opacity, 0…1. */
  opacity: number;
  /** The canvas size in device pixels. */
  width: number;
  height: number;
  /** pdf.js's optional content of the open page (its layers), when it has some. */
  optional?: unknown;
  /** Tasks started, so a newer drawing can cancel them. */
  tasks?: RenderTask[];
}

/** A canvas of `width` × `height` in the document of `like`. */
function canvasLike(like: Document, width: number, height: number): HTMLCanvasElement {
  const c = like.createElement('canvas');
  c.width = Math.max(1, Math.floor(width));
  c.height = Math.max(1, Math.floor(height));
  return c;
}

/**
 * Draw both pages and lay them over each other: the composed pixels, or why not (`'abgebrochen'` when a newer drawing
 * took over; `'ohne-leinwand'` where the browser gives no 2D canvas — a test's document; `'ohne-farben'` when the
 * layout gives no hues; `'ohne-ansicht'` when pdf.js gives no transform).
 */
export async function composeComparison(job: CompositeJob, doc: Document): Promise<ImageData | 'abgebrochen' | 'ohne-leinwand' | 'ohne-farben' | 'ohne-ansicht'> {
  const a = canvasLike(doc, job.width, job.height);
  const b = canvasLike(doc, job.width, job.height);
  const otherView = job.other.getViewport({ scale: 1 }) as unknown as ViewportLike;
  if (!Array.isArray(job.viewport.transform) || !Array.isArray(otherView.transform)) return 'ohne-ansicht';
  // the second page through its alignment: its own view undone, onto the open page, then the open page's view
  const through = times(times(inverse(otherView.transform as Matrix), similarityMatrix(job.pair.ausrichtung)), job.viewport.transform as Matrix);
  const hereTask = job.here.render({ canvas: a, viewport: job.viewport as never, ...(job.optional ? { optionalContentConfigPromise: Promise.resolve(job.optional as never) } : {}) });
  const otherTask = job.other.render({ canvas: b, viewport: otherView as never, transform: through });
  job.tasks?.push(hereTask, otherTask);
  try {
    await Promise.all([hereTask.promise, otherTask.promise]);
  } catch {
    return 'abgebrochen';
  }
  const ca = a.getContext('2d', { willReadFrequently: true });
  const cb = b.getContext('2d', { willReadFrequently: true });
  if (!ca || !cb) return 'ohne-leinwand';
  if (!job.hues) return 'ohne-farben';
  const pa = ca.getImageData(0, 0, a.width, a.height);
  const pb = cb.getImageData(0, 0, b.width, b.height);
  const hereIsNew = job.pair.offen === 'neu';
  const alt = hereIsNew ? pb.data : pa.data;
  const neu = hereIsNew ? pa.data : pb.data;
  compositeComparison(alt, neu, { alt: job.hues.alt, neu: job.hues.neu, show: job.show, opacityAlt: hereIsNew ? job.opacity : 1, opacityNeu: hereIsNew ? 1 : job.opacity }, pa.data);
  return pa;
}

/** The largest picture the PDF gets, in pixels (about A1 at 150 dpi), and its resolution at most. */
const EXPORT_PIXELS = 12_000_000;
const EXPORT_DPI = 150;

/**
 * The comparison as one picture for the PDF: the open page at up to 150 dpi, composed as on screen, as a JPEG. Its
 * size in points (the open page's) goes with it.
 */
export async function comparisonPicture(
  hereDoc: PDFDocumentProxy,
  herePage: number,
  otherDoc: PDFDocumentProxy,
  otherPage: number,
  job: Pick<CompositeJob, 'pair' | 'hues' | 'show' | 'opacity'>,
  doc: Document,
): Promise<{ jpeg: Uint8Array; width: number; height: number } | 'ohne-leinwand' | 'ohne-farben' | 'ohne-ansicht' | 'abgebrochen'> {
  const here = await hereDoc.getPage(herePage);
  const other = await otherDoc.getPage(otherPage);
  const size = here.getViewport({ scale: 1 });
  const scale = Math.min(EXPORT_DPI / 72, Math.sqrt(EXPORT_PIXELS / (size.width * size.height)));
  const viewport = here.getViewport({ scale });
  const pixels = await composeComparison({ ...job, here, other, viewport, width: viewport.width, height: viewport.height }, doc);
  if (typeof pixels === 'string') return pixels;
  const out = canvasLike(doc, pixels.width, pixels.height);
  const ctx = out.getContext('2d');
  if (!ctx) return 'ohne-leinwand';
  ctx.putImageData(pixels, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/jpeg', 0.92));
  if (!blob) return 'ohne-leinwand';
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), width: size.width, height: size.height };
}
