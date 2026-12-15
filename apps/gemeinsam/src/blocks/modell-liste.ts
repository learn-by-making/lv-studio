import { defineSurface } from './surface.js';

export const modellListeSurface = defineSurface('modell-liste', {
  // NE8.2: its own page by the rule (Zeilen, Spalten; the Liste right, `ModelListPage`).
  page: 'modell-liste',
  stations: ['quellen'],
  // The model is loaded at IN (into the Ablage, on a plug wired into the block's model port).
  fileLoad: { accept: '.ifc', replace: true },
});
