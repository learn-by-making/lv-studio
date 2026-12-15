import { defineSurface } from './surface.js';

export const preisdatenbankUebernehmenSurface = defineSurface('preisdatenbank-uebernehmen', {
  // NE8.5: its own page by the rule (`PriceAdoptionPage`): what goes into the Preisdatenbank, with its origin.
  page: 'preisdatenbank-uebernehmen',
});
