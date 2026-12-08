import { defineSurface } from './surface.js';

export const modellListeSurface = defineSurface('modell-liste', {
  // The model is loaded and its spaces mapped on the page Quellen, as for „BIM / IFC-Raumdaten“ before.
  page: 'quellen',
  stations: ['quellen'],
  fileLoad: { accept: '.ifc', source: 'bim' },
});
