import { defineSurface } from './surface.js';

export const ifcAnsichtSurface = defineSurface('ifc-ansicht', {
  // NE8.1: floor plan per storey and axonometry, an element chosen into „Eigenschaften“ (`IfcViewPage`).
  page: 'ifc-ansicht',
  // The model is loaded at IN (into the Ablage, on a plug wired into the block's model port).
  fileLoad: { accept: '.ifc', replace: true },
});
