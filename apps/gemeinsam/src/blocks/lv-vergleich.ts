import { defineSurface } from './surface.js';

export const lvVergleichSurface = defineSurface('lv-vergleich', {
  // NE8.4: links, rechts and the Befunde on its own page (`LvComparisonPage`).
  page: 'lv-vergleich',
  // A GAEB file is loaded at IN (into the Ablage, on a plug wired into its lv port).
  fileLoad: { accept: '.x81,.X81,.x82,.X82,.x83,.X83,.x84,.X84,.x86,.X86,.xml,.XML' },
});
