/**
 * Refresh by hand, frozen blocks and Prüfpunkte in the app 
 * One path still runs the workflow: `generateLv` (with a
 * target for ↻ on a node, without one for „alle aktualisieren“); this module asks it and keeps
 * what the graph, the tabs and the Fahrplan show: what changed, what is unchecked, which
 * Prüfpunkte are open. Every answer is by report id (`wf-x/id`).
 */
import type { SourceRef } from '@lv-studio/lv-model';
import { blockAt, confirmCheckpoint, type FingerprintFile, setCheckpoint, setFrozen } from '@lv-studio/workflow';
import { blockTextsMoved } from './block-texts.js';
import { bundleToJson } from './frozen-output.js';
import { type RunMarks, runMarksOf } from './node-state.js';
import { type LvCreation, lvCreationOf, type LvStaleness, lvStaleOf, mainLvRid, type OpenRun, runOnOpenWith, type SourceLoaded } from './source-loaded.js';
import { restoreProjectFolder } from './project-folder.js';
import { useStack } from './stack-store.js';
import { fingerprintFilesNow } from './stands.js';
import { useStore } from './store.js';

/** The marks of the open track now. */
export function runMarksNow(): RunMarks {
  const s = useStore.getState();
  const moved = blockTextsMoved(s);
  const marks = runMarksOf(s.workflow, s.runFingerprints, fingerprintFilesNow(s));
  return moved.size > 0 ? { ...marks, textMoved: moved } : marks;
}

/**
 * An input was loaded: the blocks that read `source`, on every level, run again and
 * show the new data; everything behind them reads „veraltet“; the project's LV stays as it is. The
 * planner updates by hand (↻, „alle aktualisieren“). See `sourceLoadedWith`.
 */
export function sourceLoaded(source: SourceRef): Promise<SourceLoaded> {
  return useStore.getState().sourceLoaded(source);
}

/**
 * After opening a project or switching the Gewerk: calculate in full, or, when inputs were loaded
 * since the last update (`pendingSources`), read only those and keep the saved LV. `null`: nothing
 * to run. See `runOnOpenWith`.
 */
export function runOnOpen(): Promise<OpenRun | null> {
  return runOnOpenWith(useStore.getState, useStore.setState);
}

/**
 * Open a saved project (`.lvstudio`, older `.lvprojekt`, a classic `.gbn`): the one open path for every
 * layout. `loadStack` reads the file and leaves no run; then `runOnOpen` runs as
 * on a switch of the Spur — without pending inputs the open track is calculated, with them only their
 * readers run, and what was not current when saved reads „nicht aktuell“ again. Opening is no edit:
 * the project is not dirty afterwards.
 */
export async function openProjectText(text: string, fileName?: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const r = useStack.getState().loadStack(text, fileName);
  if (!r.ok) return { ok: false, reason: r.reason };
  if (useStack.getState().activeTrack && useStore.getState().workflow.blocks.length > 0) await runOnOpen();
  useStore.setState({ dirty: false });
  // The project's kept folder, without asking: connected and checked when the browser
  // still allows it, else waiting for the one click „Projektordner verbinden“. Not awaited: opening
  // does not wait for IndexedDB.
  void restoreProjectFolder();
  return { ok: true };
}

/** „LV erzeugen“: is there an LV, and is there anything to make one from (`lvCreationOf`). */
export function lvCreation(): LvCreation {
  return lvCreationOf(useStore.getState());
}

/** ↻ on the LV page: the main LV and what is not current before it, nothing beside it. */
export async function refreshMainLv(): Promise<void> {
  const rid = mainLvRid(useStore.getState().workflow);
  if (rid) await refreshNode(rid);
  else await refreshAll();
}

/** Is the project's LV „veraltet“ (the main LV block's mark), and what was loaded since the last update. */
export function lvStale(): LvStaleness {
  return lvStaleOf(useStore.getState());
}

/** ↻ on a node: refresh it and what is stale before it, on every level. The first ↻ creates. */
export async function refreshNode(rid: string): Promise<void> {
  await useStore.getState().generateLv({ target: rid, showProgress: true });
}

/** „alle aktualisieren“: the whole workflow, as „Workflow ausführen“ always did. */
export async function refreshAll(): Promise<void> {
  await useStore.getState().generateLv({ showProgress: true });
}

/** Why freezing was refused: no output to keep yet. */
export type FreezeRefusal = 'noOutput';

/**
 * „aktualisieren aus“ on or off. On keeps the block's output of the last run in the project
 * (`frozenOutput`); without one it is refused. `lost` names ports JSON could not hold.
 */
export function setBlockFrozen(rid: string, on: boolean): { refused?: FreezeRefusal; lost?: string[] } {
  const s = useStore.getState();
  if (!on) {
    useStore.setState({ workflow: setFrozen(s.workflow, rid, false), dirty: true, saved: false });
    return {};
  }
  const out = s.runReport?.outputs.get(rid);
  if (!out) return { refused: 'noOutput' };
  const { json, lost } = bundleToJson(out);
  useStore.setState({ workflow: setFrozen(s.workflow, rid, true, { at: useStack.getState().now(), json }), dirty: true, saved: false });
  return lost.length > 0 ? { lost } : {};
}

/** Prüfpunkt ◆ on or off at a block's output. */
export function setBlockCheckpoint(rid: string, on: boolean): void {
  const s = useStore.getState();
  useStore.setState({ workflow: setCheckpoint(s.workflow, rid, on), dirty: true, saved: false });
}

/** „bestätigen“: the Prüfpunkt holds for everything before it as it is now; who and when from the stack. */
export function confirmBlockCheckpoint(rid: string): void {
  const s = useStore.getState();
  const st = useStack.getState();
  const all = fingerprintFilesNow(s);
  const files = (id: string): readonly FingerprintFile[] => all[id] ?? [];
  useStore.setState({ workflow: confirmCheckpoint(s.workflow, rid, { at: st.now(), by: st.who }, files), dirty: true, saved: false });
}

/** The confirmation of a block's Prüfpunkt (who, when), if any. */
export function checkpointConfirmation(rid: string): { at: string; by: string } | null {
  const c = blockAt(useStore.getState().workflow, rid)?.checkpoint?.confirmed;
  return c ? { at: c.at, by: c.by } : null;
}
