import { defineSurface } from './surface.js';

export const listeSurface = defineSurface('liste', {
  // Listenart, heading rows and the columns with kind and unit (`ListePage`).
  page: 'liste-spalten',
  // KA3: „Datei laden“ loads the table at IN (into the Ablage, on a plug wired into this block).
  fileLoad: { accept: '.xlsx,.xlsm,.csv', replace: true },
});
