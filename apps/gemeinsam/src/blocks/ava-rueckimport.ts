import { defineSurface } from './surface.js';

export const avaRueckimportSurface = defineSurface('ava-rueckimport', {
  page: 'ava',
  stations: ['rueckimport'],
  fileLoad: { accept: '.x82,.X82,.x84,.X84,.x86,.X86' },
});
