import { defineSurface } from './surface.js';

export const herstellertexteNeutralisierenSurface = defineSurface('herstellertexte-neutralisieren', {
  // The Neutralisieren station of the Produkte Spur.
  stations: ['neutralisieren'],
  // Several manufacturer texts per block: a new file joins the others.
  fileLoad: { accept: '.txt,.md', replace: false },
});
