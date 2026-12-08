import { defineSurface } from './surface.js';

export const pdfKommentareSurface = defineSurface('pdf-kommentare', {
  page: 'punkte',
  fileLoad: { accept: '.pdf,.csv,.xlsx' },
});
