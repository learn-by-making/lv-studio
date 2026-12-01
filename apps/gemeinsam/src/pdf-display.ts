/**
 * pdf.js (Mozilla, Apache-2.0) for the **picture** of a plan page — a decision of the PDF tool.
 * What a page *means* (snap points, measuring, labels, symbols) stays with
 * LV-Studio's own vector model in `@lv-studio/plaene`; pdf.js only draws.
 *
 * No network, ever: the file goes in as bytes, the worker is embedded as text and started from a
 * blob, and nothing asks for character maps or standard fonts (a plan's fonts are embedded or
 * are the fourteen every reader has). pdf.js is loaded on first use, so a layout that never shows
 * a plan never parses it.
 */
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';

type PdfJs = typeof import('pdfjs-dist');

let loaded: Promise<PdfJs> | null = null;
/** pdf.js has arrived (the import and the worker went through), as opposed to still on its way. */
let ready = false;

/** How long a PDF may take to open before the part says it did not. */
export const PDF_TIMEOUT_MS = 30_000;

/**
 * A PDF that did not open within the time limit. Parts tell it by its `name` (they load this file
 * lazily) and say it in their own words with `seconds`.
 */
export class PdfTimeout extends Error {
  readonly seconds: number;
  constructor(ms: number) {
    super(`no answer after ${Math.round(ms / 1000)} s`);
    this.name = 'PdfTimeout';
    this.seconds = Math.round(ms / 1000);
  }
}

/**
 * pdf.js with its worker, once it went through. A load that failed is forgotten, so the next
 * attempt („Erneut versuchen“) loads pdf.js anew instead of getting the old failure back.
 */
export function pdfJs(): Promise<PdfJs> {
  if (loaded) return loaded;
  const attempt = (async () => {
    const pdf = await import('pdfjs-dist');
    const { default: quelle } = await import('pdfjs-dist/build/pdf.worker.min.mjs?raw');
    const url = URL.createObjectURL(new Blob([quelle], { type: 'text/javascript' }));
    // `workerSrc`, not a `workerPort` of our own: pdf.js then starts the module worker itself and,
    // when it fails, runs the same code on the main thread ("fake worker", `import(url)`). From
    // `file://` (origin null) a module worker from a blob does not start (only an `error` event),
    // while importing the blob on the main thread works. A port of our own left pdf.js waiting
    // for that worker forever.
    pdf.GlobalWorkerOptions.workerSrc = url;
    return pdf;
  })();
  loaded = attempt;
  attempt.then(
    () => {
      if (loaded === attempt) ready = true;
    },
    () => {
      if (loaded === attempt) loaded = null;
    },
  );
  return attempt;
}

/**
 * Open a PDF from its bytes. The bytes are copied: pdf.js takes ownership of what it is given.
 * `ownerDocument`: the document the pages are drawn in — a part in a browser window of its own (⧉)
 * passes its canvas's `ownerDocument`, so pdf.js makes its elements and loads its fonts there.
 * Gives up after `timeoutMs` with a `PdfTimeout` (never an endless „Lädt …“); if pdf.js itself had
 * not arrived by then, it is loaded anew on the next attempt.
 */
export async function openPdf(bytes: Uint8Array, ownerDocument?: Document, timeoutMs = PDF_TIMEOUT_MS): Promise<PDFDocumentProxy> {
  let task: PDFDocumentLoadingTask | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const work = (async () => {
    const pdf = await pdfJs();
    task = pdf.getDocument({
      data: bytes.slice(),
      ...(ownerDocument ? { ownerDocument } : {}),
      useSystemFonts: true,
      disableAutoFetch: true,
      disableStream: true,
      disableFontFace: false,
      verbosity: 0,
    });
    return task.promise;
  })();
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new PdfTimeout(timeoutMs)), timeoutMs);
  });
  try {
    return await Promise.race([work, late]);
  } catch (e) {
    if (e instanceof PdfTimeout) {
      void (task as PDFDocumentLoadingTask | null)?.destroy();
      if (!ready) loaded = null;
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Draw one page into a canvas at `massstab` (1 = 72 dpi, PDF points), sharp on high-density
 * screens. Returns the page's size in PDF points, so a caller can map clicks back to the page.
 */
export async function drawPage(
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  scale: number,
): Promise<{ width: number; height: number }> {
  // The canvas's own window: in a browser window of its own (⧉) its screen may differ.
  const view = canvas.ownerDocument?.defaultView ?? (typeof window === 'undefined' ? null : window);
  const density = view?.devicePixelRatio || 1;
  const peek = page.getViewport({ scale: scale * density });
  canvas.width = Math.floor(peek.width);
  canvas.height = Math.floor(peek.height);
  canvas.style.width = `${Math.floor(peek.width / density)}px`;
  canvas.style.height = `${Math.floor(peek.height / density)}px`;
  await page.render({ canvas, viewport: peek }).promise;
  const p = page.getViewport({ scale: 1 });
  return { width: p.width, height: p.height };
}
