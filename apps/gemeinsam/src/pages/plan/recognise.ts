/**
 * „Text erkennen“ (PW15): how a page is drawn for the recognition in the browser. pdf.js draws the page on white,
 * without annotations, at `recognitionRaster`'s size (300 dpi; a large sheet is capped as a redacted page is: an A0 sheet
 * about 144 dpi) into a canvas made in `owner` and never shown, and hands back its pixels with the transform from page
 * units to them. The recognition itself is the host's (`TextRecognition`); this file never imports an engine.
 */
import { recognitionRaster } from '@lv-studio/plaene';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { PagePictures, PlanSession } from './session.js';

export function canvasPictures(owner: Document): PagePictures {
  return {
    async picture(doc, n) {
      let page: Awaited<ReturnType<PDFDocumentProxy['getPage']>>;
      try {
        page = await (doc as PDFDocumentProxy).getPage(n);
      } catch {
        return 'ohne-seite';
      }
      const one = page.getViewport({ scale: 1 });
      const r = recognitionRaster(one.width, one.height);
      const viewport = page.getViewport({ scale: r.scale });
      const canvas = owner.createElement('canvas');
      canvas.width = r.width;
      canvas.height = r.height;
      try {
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return 'ohne-leinwand';
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, r.width, r.height);
        try {
          // annotationMode 0: pdf.js's AnnotationMode.DISABLE, the page's content alone
          await page.render({ canvas, viewport, annotationMode: 0 } as Parameters<typeof page.render>[0]).promise;
        } catch {
          return 'ohne-seite';
        }
        const pixels = ctx.getImageData(0, 0, r.width, r.height);
        return { data: pixels.data, width: r.width, height: r.height, transform: viewport.transform, dpi: r.dpi };
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    },
  };
}

/** Read the page shown or every page without text, drawn by the host's way or the browser's canvas. */
export function recognisePages(session: PlanSession, which: 'seite' | 'ohne-text'): Promise<void> {
  return session.recognise(which, session.hostPictures() ?? canvasPictures(document));
}
