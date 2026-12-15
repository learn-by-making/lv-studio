import { defineSurface } from './surface.js';

export const vergabeterminplanSurface = defineSurface('vergabeterminplan', {
  // NE8.6: its own page by the rule (`AwardSchedulePage`): the dates per Los.
  page: 'vergabeterminplan',
  // A Bauzeitenplan is loaded at IN (a table becomes a Liste, a plan from Bauablauf-Studio Termine).
  fileLoad: { accept: '.xlsx,.xlsm,.csv,.json', replace: true },
});
