/**
 * IFC-Ansicht — „Modell ansehen, Räume und Bauteile wählen".
 *
 * A pure scene model the apps draw themselves (SVG or canvas 2D, no WebGL):
 *
 *   const scene = sceneFromIfc(text);                       // exact prisms or reasons
 *   const plan = planView(scene, 'EG', { cutHeight: 1 });   // section polygons
 *   const axo = axoView(scene, ISOMETRIC);                  // projected, depth-sorted faces
 *   const sel = selectInScene(scene, { classes: ['IFCWALL'], storeys: ['EG'] });
 *   const lit = highlight(scene, finding.globalIds);        // BIM-Prüfung → view
 *   sceneStatistics(scene).sentence;                        // how complete the view is
 *
 * Geometry is read, never approximated (decision 0032): what cannot be drawn
 * exactly is listed with its reason, and at most shown as the file's own
 * IfcBoundingBox, labelled as such.
 */
export * from './axo.js';
export * from './geometry.js';
export * from './floor-plan.js';
export type { Affine, Bounds2, Point2, Vec3 } from './math.js';
export { insidePolygon } from './math.js';
export * from './scene.js';
export * from './selection.js';
