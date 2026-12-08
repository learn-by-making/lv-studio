import { defineSurface } from './surface.js';

export const baustelleneinrichtungSurface = defineSurface('baustelleneinrichtung', {
  // A block of the workflow kinds whose values have a shared page (`stationPage`).
  page: 'titel',
  stations: ['baustelleneinrichtung'],
});
