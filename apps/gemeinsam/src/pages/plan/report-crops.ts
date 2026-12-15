/**
 * The pictures of „Bericht (PDF)“ (PW9): a piece of a page around one marking or comment, drawn by pdf.js into a canvas
 * of its own and handed out as a JPEG, as „Vergleichen“ draws its pages (`compare-paint.ts`). Which piece, how many
 * pixels and where the place lies in the picture are answered by `@lv-studio/plaene` (`cropAround`,
 * `reportPictureSize`, `pictureFrame`); here only pdf.js draws.
 *
 * The markings themselves are on the page drawn: the caller opens a copy of the PDF with the markings of the report
 * burnt in (the same drawings „fest eingebrannt“ writes, `@lv-studio/pdf-aendern`), so the picture shows them as the
 * written PDF does. The page's layers are drawn as the PDF sets them, not as the view hides them.
 */
import { cropAround, type PageRect, pictureFrame, type ReportPicture, reportPictureSize } from '@lv-studio/plaene';
import type { PDFDocumentProxy } from 'pdfjs-dist';

/** How strongly the pictures are compressed (JPEG quality 0…1): plans are lines on white, 0,8 keeps them sharp. */
export const REPORT_JPEG_QUALITY = 0.8;

interface ViewportLike {
  convertToViewportPoint(x: number, y: number): number[];
}

/** A rectangle of the page (page units) in the view's coordinates: its two corners through the viewport, sorted. */
const inView = (v: ViewportLike, r: PageRect): PageRect => {
  const [a = 0, b = 0] = v.convertToViewportPoint(r.x0, r.y0);
  const [c = 0, d = 0] = v.convertToViewportPoint(r.x1, r.y1);
  return { x0: Math.min(a, c), y0: Math.min(b, d), x1: Math.max(a, c), y1: Math.max(b, d) };
};

/** Why a picture could not be drawn: no 2D canvas or no JPEG from it (a test's document), or pdf.js could not draw the page. */
export type CropFailure = 'ohne-leinwand' | 'ohne-seite';

/**
 * The picture of `place` (page units, y up) on page `pageNumber` of `doc`: the piece `cropAround` gives, drawn at the
 * size `reportPictureSize` gives, as a JPEG, with where the place lies in it. The canvas is made in `owner`, never
 * shown, and emptied afterwards.
 */
export async function cropPicture(doc: PDFDocumentProxy, pageNumber: number, place: PageRect, owner: Document): Promise<ReportPicture | CropFailure> {
  let page: Awaited<ReturnType<PDFDocumentProxy['getPage']>>;
  try {
    page = await doc.getPage(pageNumber);
  } catch {
    return 'ohne-seite';
  }
  const box = (page.view ?? [0, 0, 0, 0]) as unknown as [number, number, number, number];
  const crop = cropAround(place, box);
  const one = page.getViewport({ scale: 1 }) as unknown as ViewportLike;
  if (typeof one.convertToViewportPoint !== 'function') return 'ohne-seite';
  // in the drawn view's own coordinates (y down, the page's rotation applied)
  const cropView = inView(one, crop);
  const placeView = inView(one, place);
  const size = reportPictureSize(cropView.x1 - cropView.x0, cropView.y1 - cropView.y0);
  const canvas = owner.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  try {
    if (!canvas.getContext('2d')) return 'ohne-leinwand';
    const viewport = page.getViewport({ scale: size.scale, offsetX: -cropView.x0 * size.scale, offsetY: -cropView.y0 * size.scale });
    try {
      await page.render({ canvas, viewport }).promise;
    } catch {
      return 'ohne-seite';
    }
    const blob = await new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob(resolve, 'image/jpeg', REPORT_JPEG_QUALITY);
      } catch {
        resolve(null);
      }
    });
    if (!blob) return 'ohne-leinwand';
    return { jpeg: new Uint8Array(await blob.arrayBuffer()), frame: pictureFrame(cropView, placeView) };
  } finally {
    // the pixels are in the JPEG now: give the canvas's memory back at once (a report may draw hundreds)
    canvas.width = 0;
    canvas.height = 0;
  }
}
