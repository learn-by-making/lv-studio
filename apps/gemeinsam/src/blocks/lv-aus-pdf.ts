import { defineSurface } from './surface.js';

export const lvAusPdfSurface = defineSurface('lv-aus-pdf', {
  // The LV as read and the reader's report (`PdfLvPage`).
  page: 'lv-aus-pdf',
  // KA3: „Datei laden“ loads the PDF at IN (into the Ablage, on a plug wired into this block).
  fileLoad: { accept: '.pdf,.PDF', replace: true },
});
