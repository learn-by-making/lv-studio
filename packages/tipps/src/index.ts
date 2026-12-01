/**
 * @lv-studio/tipps — one catalogue of help texts for both layouts (decision 0044):
 * hover tips and first-visit popups for every Spur, step, block, view, tool,
 * status word and AI function, plus the Hilfe page model.
 *
 * Pure: no React, no DOM, no storage. What has been seen and what is switched
 * off lives in `useTipps` (packages/app-state/src/tipps-store.ts).
 */
export * from './coverage.js';
export * from './anchors.js';
export * from './help.js';
export * from './points.js';
export * from './catalogue.js';
export { BLOCK_TEXTS } from './texts-blocks.js';
export { FIXED_TIPS, type FixedTip } from './texts-fixed.js';
export { STEP_TEXTS, TRACK_TEXTS, type TipText } from './texts-tracks.js';
export * from './types.js';
export * from './behaviour.js';
