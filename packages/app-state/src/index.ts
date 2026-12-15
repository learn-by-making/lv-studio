/**
 * The app's state and actions, shared by every LV-Studio surface.
 *
 * Kept outside the apps, so that several UIs can run on one engine. It holds no React components; the
 * store is a zustand store, usable from React as a hook and from anywhere via
 * `useStore.getState()`.
 */

export * from './work-state.js';
export * from './output.js';
export * from './befehle-adapter.js';
export * from './examples.js';
// NE5: the guided demo, its steps as data and its progress derived.
export * from './demo.js';
export { type DemoActed, type DemoHands, type DemoRefusal, demoStateNow, performDemoAction } from './demo-now.js';
export { LINDENHOF_IDS, lindenhofWorkflow } from './example-lindenhof.js';
export { download, downloadBytes } from './download.js';
export * from './fahrplan.js';
export * from './node-state.js';
export * from './arrived.js';
export * from './block-flow.js';
export * from './model-list-page.js';
export * from './adopt-page.js';
export * from './lv-comparison-page.js';
export * from './reference-positions.js';
export * from './award-schedule-page.js';
export * from './notices.js';
export * from './ai.js';
export {
  base64ToBytes as base64Bytes,
  blockInsert,
  blockInsertIn,
  kindForBlock,
  bytesToBase64,
  columnsProposal,
} from './kette.js';
export * from './procedures/route-file.js';
export * from './lv-actions.js';
export * from './lv-table.js';
export * from './typing-mode.js';
export * from './check-marks.js';
export * from './lv-stands.js';
export * from './block-texts.js';
export * from './text-notes.js';
export * from './teil-lv-role.js';
export * from './navigation.js';
export * from './live-stack.js';
export * from './stations.js';
export * from './areas/index.js';
export * from './own-blocks/own-blocks.js';
export * from './own-blocks/own-oz-preview.js';
export * from './ava/ava-comparison.js';
export * from './ava/ava-exchange.js';
export * from './ava/index.js';
export * from './module-actions.js';
export * from './items-from-lv.js';
export {
  type BlockFile,
  type AssignedQuantitiesFindings,
  type ListPayload,
  type BimFindings,
  bimReportsOf,
  buildRunners,
  checkResultsOf,
  type ReadLv,
  type ReadPrice,
  type IfcModelSource,
  type ModelReadPayload,
  type PricesReadPayload,
  ruleSetFromConfig,
  sourceToTable,
  tableToSource,
  countText,
} from './runners.js';
export * from './own-settings/form-sheets.js';
export * from './own-settings/price-database.js';
export * from './construction/construction.js';
export * from './module-results.js';
export * from './stack-store.js';
export * from './palette-store.js';
export * from './zweites-lv.js';
export * from './reference-lvs.js';
export * from './assumptions.js';
export * from './text-change.js';
export * from './store.js';
export * from './lead-time-own.js';
export * from './file-names.js';
export * from './graph-lock.js';
export * from './result-columns.js';
export * from './refresh.js';
export * from './backup.js';
export * from './recovery.js';
// 14 Dec 2026: back to the start page, the open project closed.
export { closeOpenProject, projectUnsavedNow } from './close-project.js';
export * from './source-loaded.js';
export * from './setting-lock.js';
export * from './estimates.js';
export * from './frozen-output.js';
export * from './result-files.js';
export * from './gaeb-gate.js';
export * from './result-preview.js';
export { APP_VERSION } from './version.js';
export * from './stands.js';
export * from './loaded-stands.js';
export * from './stand-view.js';
export * from './project-folder.js';
export * from './text-file-out.js';
export { blockFileOf, folderHooks, type LinkedRead, originalBytesOf, type PlacedOutput } from './folder-hooks.js';
export {
  type DirectoryHandle,
  type FolderEntry,
  type FolderStatus,
  type FolderWritten,
  ProjectFolder,
  projectFolder,
} from './storage/folder.js';
export { type MemoryFolder, memoryFolder, memoryHandles } from './storage/memory-folder.js';
export * from './project-browser.js';
export * from './liste-read.js';
export * from './positionsfaecher.js';
export * from './mengenfaecher.js';
export * from './legends.js';
export { demoWallListFile, listToPositions, wallListToFan } from './examples-sources.js';
// KA3: IN loads everything; the Ablage is the files held at the INs.
export { type AblageEntry, ablageFileIn, ablageFileKind, ablageOf, inAt, inEnsure, inFilesInto, inFileWire, inOfBlock, plugWireFirst } from './ablage.js';
export type { InFileLoaded } from './module-actions.js';
// NF1: a click on IN or OUT lists its files by name, each opens in the preview.
export { type BoundaryFilesInput, boundaryFilesOf, isBoundary } from './boundary-files.js';
/** The behaviour record of a built-in block (`packages/app-state/src/blocks/<id>.ts`): what the screens may ask of it. */
export { behaviourOf } from './blocks/index.js';
