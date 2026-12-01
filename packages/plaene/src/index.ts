/**
 * @lv-studio/plaene — three planned modules (decision 0031):
 * - Grundlagenregister (Spur 01): `register/*`
 * - Plan-Ansicht PDF: `ansicht/*` (render model of a page)
 * - Mengen aus PDF-Plan (Spur 04): `mengen/*` (calibration, measuring,
 *   labels, symbols, cross-check, takeoff list)
 */
export { viewMatrix, apply, gaussArea, liesIn, times } from './view/geometry.js';
export { type ViewOptions, planView, pageCount, pageModel } from './view/content.js';
export { readCMap } from './view/font.js';
export * from './view/types.js';
export * from './quantities/comparison.js';
export * from './quantities/measurement.js';
export * from './quantities/labels.js';
export * from './quantities/calibration.js';
export * from './quantities/measure.js';
export * from './quantities/symbols.js';
export { germanNumber, readGermanNumber } from './quantities/count.js';
export * from './register/export.js';
export * from './register/plan-list.js';
export * from './register/register.js';
export * from './tool/snap.js';
export * from './tool/markup.js';
export * from './tool/example.js';
export * from './tool/input.js';
