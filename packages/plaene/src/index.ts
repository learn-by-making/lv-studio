/**
 * @lv-studio/plaene — three planned modules:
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
export * from './quantities/symbol-search.js';
export * from './quantities/room-detect.js';
export { germanNumber, readGermanNumber, scaleText } from './quantities/count.js';
export * from './register/export.js';
export * from './register/plan-list.js';
export * from './register/register.js';
export * from './tool/snap.js';
export * from './tool/markup.js';
export * from './tool/edit.js';
export * from './tool/deduction.js';
export * from './tool/region.js';
export * from './tool/circle.js';
export * from './tool/history.js';
export * from './tool/marking-file.js';
export * from './tool/comment.js';
export * from './tool/text-select.js';
export * from './tool/example.js';
export * from './tool/input.js';
export * from './tool/formula.js';
export * from './tool/columns.js';
export * from './tool/sums.js';
export * from './tool/toolbox.js';
export * from './tool/compare.js';
export * from './tool/pdf-look.js';
export * from './tool/pdf-annotations.js';
export * from './tool/pdf-foreign.js';
export * from './tool/report.js';
export * from './tool/page-plan.js';
export * from './tool/page-names.js';
export * from './tool/redact.js';
export * from './tool/redact-pixels.js';
export * from './tool/redact-scan.js';
export * from './tool/release.js';
export * from './tool/symbol-count.js';
export * from './tool/room-confirm.js';
export * from './tool/recognised.js';
export { EXAMPLE_MARKINGS_NAME, EXAMPLE_PDF_NAME, EXAMPLE_SET_NAME, exampleMarkingFile, examplePdf, exampleToolSet } from './example-plan/example.js';
export { EXAMPLE_PAGES_PDF_NAME, EXAMPLE_PAGES_PLANS, examplePagesPdf } from './example-plan/pages-example.js';
