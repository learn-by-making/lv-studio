import { defineSurface } from './surface.js';

export const schaetzpreiseSurface = defineSurface('schaetzpreise', {
  page: 'auffaecherung',
  stations: ['schaetzpreise'],
  fileLoad: { accept: '.xlsx,.csv,.x82,.X82' },
});
