import { blackenPixels, itemBox, itemsWithOps, type PdfTextItem, type PixelBox, type PlannedPicture, pixelBoxes, proofOpKey, rasterFor, type RedactionMark, type RedactionSummary, redactionPlan } from '@lv-studio/plaene';
import { jpegFixture } from '@lv-studio/pdf-aendern/test-support';
import { type PagePixels, provePictures, type ProofPdf, type RedactionRenderer } from './redact-proof.js';

/*
 * For the tests of Schwärzen only (no part of the app imports it): the view's way to the pictures (`provePictures`) in
 * Node — pdf.js's legacy build drawing into a canvas of the `@napi-rs/canvas` package (loaded by name, so a machine
 * without it still runs the tests that need no pixels), or, without that package, white pixels of each page's shape
 * with a black box over each text item (`textBoxPixels`) and a real JPEG (then nothing a font paints beyond its runs is
 * seen: such tests say so).
 */

interface CanvasLike {
  width: number;
  height: number;
  getContext(kind: '2d'): {
    fillStyle: string;
    fillRect(x: number, y: number, w: number, h: number): void;
    getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
    putImageData(img: { data: Uint8ClampedArray }, x: number, y: number): void;
    createImageData(w: number, h: number): { data: Uint8ClampedArray };
  };
  encode(kind: 'jpeg' | 'png', quality?: number): Promise<Uint8Array>;
}

const CANVAS_PACKAGE = '@napi-rs/canvas';
/** The canvas package, or `null` when it cannot be loaded here. */
export const testCanvas = (await import(/* @vite-ignore */ CANVAS_PACKAGE).catch(() => null)) as { createCanvas: (w: number, h: number) => CanvasLike } | null;

type PdfJs = typeof import('pdfjs-dist');
let pdfjs: Promise<PdfJs> | null = null;
const lib = (): Promise<PdfJs> => {
  pdfjs ??= import('pdfjs-dist/legacy/build/pdf.mjs') as unknown as Promise<PdfJs>;
  return pdfjs;
};

/** Open `bytes` with pdf.js (as the view's `openPdf`); `close` destroys it. */
export async function openTestPdf(bytes: Uint8Array): Promise<{ doc: ProofPdf & { numPages: number }; close: () => Promise<void> }> {
  const task = (await lib()).getDocument({ data: bytes.slice(), verbosity: 0 });
  const doc = await task.promise;
  return { doc: doc as never, close: () => task.destroy() };
}

interface PageLike {
  getViewport(o: { scale: number }): { width: number; height: number; transform: number[] };
  render(p: unknown): { promise: Promise<void> };
  getTextContent(o: { includeMarkedContent: boolean }): Promise<{ items: unknown[] }>;
}

/**
 * A drawing without a canvas: white pixels of the page's shape at `scale`, and a black box over each text item pdf.js
 * reads on it (`itemBox`) — in the second drawing of the proof (`opts.optionalContent`) without the items the hidden
 * copy hides (read from its marking, `itemsWithOps`). So the two drawings differ exactly where the hidden text stands,
 * as a real drawing does for a font that paints inside its runs; what a font paints beyond them needs real pixels.
 */
export async function textBoxPixels(doc: unknown, n: number, opts?: { optionalContent?: unknown }, scale?: number): Promise<PagePixels> {
  const page = (await (doc as { getPage(n: number): Promise<PageLike> }).getPage(n)) as PageLike;
  const one = page.getViewport({ scale: 1 });
  const v = page.getViewport({ scale: scale ?? rasterFor(one.width, one.height).scale });
  const width = Math.ceil(v.width);
  const height = Math.ceil(v.height);
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const read = itemsWithOps((await page.getTextContent({ includeMarkedContent: true })).items);
  const hidden = new Set(opts?.optionalContent ? read.sections.filter((s) => s.hidden).map((s) => proofOpKey(s.op)) : []);
  const boxes = read.items.flatMap((it, i) => {
    const op = read.ops[i];
    const b = op && hidden.has(proofOpKey(op)) ? null : itemBox(it);
    return b ? [b] : [];
  });
  blackenPixels(data, width, height, pixelBoxes(boxes, v.transform, width, height));
  return { page: n, data, width, height, transform: v.transform };
}

/**
 * The renderer of the tests (see the file's comment); `burnt` keeps, per page, the last pixels handed to `jpeg` (the
 * picture as written, bars and grown bars in it), for the tests to count what is left outside the bars.
 */
export function testRenderer(): RedactionRenderer & { burnt: Map<number, PagePixels>; real: boolean } {
  const burnt = new Map<number, PagePixels>();
  const canvasLib = testCanvas;
  return {
    burnt,
    real: canvasLib !== null,
    async pixels(doc, n, opts) {
      if (!canvasLib) return textBoxPixels(doc, n, opts);
      const page = (await (doc as { getPage(n: number): Promise<PageLike> }).getPage(n)) as PageLike;
      const one = page.getViewport({ scale: 1 });
      const r = rasterFor(one.width, one.height);
      const viewport = page.getViewport({ scale: r.scale });
      const canvas = canvasLib.createCanvas(r.width, r.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, r.width, r.height);
      await page.render({ canvas, canvasContext: ctx, viewport, annotationMode: 0, ...(opts?.optionalContent ? { optionalContentConfigPromise: Promise.resolve(opts.optionalContent) } : {}) }).promise;
      return { page: n, data: ctx.getImageData(0, 0, r.width, r.height).data, width: r.width, height: r.height, transform: viewport.transform };
    },
    async jpeg(p) {
      burnt.set(p.page, { ...p, data: p.data.slice() });
      if (!canvasLib) return jpegFixture(p.height >= p.width);
      const canvas = canvasLib.createCanvas(p.width, p.height);
      const ctx = canvas.getContext('2d');
      const img = ctx.createImageData(p.width, p.height);
      img.data.set(p.data);
      ctx.putImageData(img, 0, 0);
      return new Uint8Array(await canvas.encode('jpeg', 90));
    },
  };
}

export interface TestPictures {
  /** The plan with each page's pixel proof (`redactionPlan`'s fifth argument), as the view makes it. */
  plan: PlannedPicture[];
  /** The pictures of the pages not blackened as a whole, as the writer gets them. */
  images: { page: number; jpeg: Uint8Array }[];
  /** Their pixels as written (bars and grown bars burnt in), per page. */
  burnt: Map<number, PagePixels>;
  /** The boxes burnt into each, in pixels. */
  boxes: Map<number, PixelBox[]>;
  /** A drawing failed (no page). */
  failed: string | null;
}

/**
 * The pictures of a plan as the view's `drawResults` makes them: each page the summary's plan does not blacken whole is
 * drawn and proven (`provePictures`), then the plan is made again with the proofs (a page whose proof failed is then
 * blackened as a whole, unless taken over), and the pictures of the pages it still draws are handed out.
 */
export async function testPictures(src: Uint8Array, summary: RedactionSummary, marks: readonly RedactionMark[], keep: Readonly<Record<string, boolean>>, looked: (page: number) => boolean, texts: readonly { page: number; items: readonly PdfTextItem[] }[]): Promise<TestPictures> {
  const bare = redactionPlan(summary, marks, keep, looked);
  const todo = bare.filter((p) => !p.whole);
  const render = testRenderer();
  const opened = await openTestPdf(src);
  try {
    const r = await provePictures({
      source: src,
      doc: opened.doc,
      open: openTestPdf,
      pages: todo.map((p) => ({ page: p.page, bars: p.bars, own: p.own, items: texts.find((t) => t.page === p.page)?.items ?? [], hits: p.hits, scanLayer: p.scan === 'textschicht' })),
      texts: summary.forbidden,
      render,
    });
    if (!r.ok) return { plan: bare, images: [], burnt: render.burnt, boxes: new Map(), failed: `${r.why} ${r.page}` };
    const plan = redactionPlan(summary, marks, keep, looked, (page) => r.pictures.find((p) => p.page === page)?.proof);
    const images = plan.filter((p) => !p.whole).flatMap((p) => r.pictures.filter((x) => x.page === p.page).map((x) => ({ page: x.page, jpeg: x.jpeg })));
    return { plan, images, burnt: render.burnt, boxes: new Map(r.pictures.map((p) => [p.page, p.burnt])), failed: null };
  } finally {
    await opened.close();
  }
}
