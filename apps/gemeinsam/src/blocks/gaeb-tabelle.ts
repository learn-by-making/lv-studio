import { defineSurface } from './surface.js';

export const gaebTabelleSurface = defineSurface('gaeb-tabelle', {
  // A reading block holds one file; a new one replaces the old.
  fileLoad: { accept: '.x81,.X81,.x82,.X82,.x83,.X83,.x84,.X84,.x86,.X86,.xml,.XML', replace: true },
});
