import { defineSurface } from './surface.js';

export const uebernehmenBewertenSurface = defineSurface('uebernehmen-bewerten', {
  // NE8.3: the templates' positions marked on its own page (`AdoptPage`).
  page: 'uebernehmen',
  // KA2.7: chooses the templates of the Vorlagenbibliothek (Eigene Einstellungen) in its settings.
  templates: true,
  // A GAEB file is loaded at IN (into the Ablage, on a plug wired into its lv port); one held before stays.
  fileLoad: { accept: '.x81,.X81,.x82,.X82,.x83,.X83,.x84,.X84,.x86,.X86,.xml,.XML', replace: true },
});
