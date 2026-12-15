/**
 * Loading does not recalculate.
 *
 * A loaded input refreshes only the blocks that read it — the source block shows the new data, its
 * station view, result files and node state — and everything behind it reads „veraltet“ until the
 * planner updates (↻, „alle aktualisieren“, „LV erzeugen“). The project's LV, its positions, the
 * log's LV entries and the generated notes stay as they are. The one path stays `generateLv`: here it
 * runs with a target and `force`.
 *
 * The project remembers what was loaded since the last update (`pendingSources`, in the work state):
 * a source is added when the load leaves the project not up to date, and the list is cleared by a
 * run that leaves it up to date. „Up to date“ is one rule (`projectUpToDate`): no block reads
 * „veraltet“, and the main LV block has an output in the last run (a graph without one: only the
 * first part).
 *
 * Imports only types from the store: the store's actions call `sourceLoadedWith(get, set, …)`, and
 * refresh.ts offers it as `sourceLoaded`.
 */
import { type Project, type SourceRef, activeStand, sameSource } from '@lv-studio/lv-model';
import { changedSince, innerWorkflow, mainLvBlock, reportId, type Workflow, WORKFLOW_NODE_ID } from '@lv-studio/workflow';
import type { StoreApi } from 'zustand';
import { blockFingerprints, runMarksOf } from './node-state.js';
import { fingerprintFilesNow, sourceLabel, sourcesOfBlock } from './stands.js';
import type { StoreState } from './store.js';

type Get = () => StoreState;
type SetState = StoreApi<StoreState>['setState'];

/** Every block on every level by report id, Workflow nodes left out (they read nothing themselves). */
function leafBlocks(root: Workflow, path = ''): string[] {
  const out: string[] = [];
  for (const b of root.blocks) {
    const inside = b.definition === WORKFLOW_NODE_ID ? innerWorkflow(b) : null;
    if (inside) out.push(...leafBlocks(inside, `${path + b.id}/`));
    else out.push(path + b.id);
  }
  return out;
}

/** The report ids of the blocks that read `source`, on every level of the graph (`sourcesOfBlock`). */
export function readersOf(s: Pick<StoreState, 'workflow' | 'blockFiles'>, source: SourceRef): string[] {
  return leafBlocks(s.workflow).filter((rid) => sourcesOfBlock(s.workflow, rid, s.blockFiles).some((r) => sameSource(r, source)));
}

/** The report id of the main LV block (`mainLvBlock`), or null. */
export function mainLvRid(workflow: Workflow): string | null {
  const main = mainLvBlock(workflow);
  return main ? reportId(main.path, main.block.id) : null;
}

/** The blocks that read „veraltet“ now, by report id (the marks of `runMarksOf`, never recomputed). */
export function staleNow(s: StoreState): Set<string> {
  return new Set(runMarksOf(s.workflow, s.runFingerprints, fingerprintFilesNow(s)).changed);
}

/** Up to date: no block reads „veraltet“, and the main LV block (if any) has an output in the last run. */
export function projectUpToDate(s: StoreState): boolean {
  if (staleNow(s).size > 0) return false;
  const main = mainLvRid(s.workflow);
  return main === null || (s.runReport?.ran.includes(main) ?? false);
}

/** What `sourceLoaded` did. */
export interface SourceLoaded {
  source: SourceRef;
  /** The blocks that read the source (report ids); empty: none, and nothing ran. */
  readers: string[];
  /** The readers that ran again. The main LV block never does here: it reads „veraltet“ instead. */
  refreshed: string[];
  /** Every block that reads „veraltet“ after it (report ids). */
  stale: string[];
  /** The source is in `pendingSources` now. */
  pending: boolean;
}

/**
 * An input was loaded: run each block that reads it (`generateLv` with its report id as target and
 * `force`), and nothing else. Returns which blocks ran and which read „veraltet“ now; records the
 * source in `pendingSources` when the project is not up to date afterwards.
 */
export async function sourceLoadedWith(get: Get, set: SetState, source: SourceRef): Promise<SourceLoaded> {
  if (!get().project) return { source, readers: [], refreshed: [], stale: [], pending: false };
  const readers = readersOf(get(), source);
  const main = mainLvRid(get().workflow);
  const refreshed: string[] = [];
  for (const rid of readers) {
    // The main LV holding a file itself: running it would write the LV. It reads „veraltet“.
    if (rid === main) continue;
    await get().generateLv({ target: rid, force: true });
    if (get().runReport?.ran.includes(rid) && !get().runReport?.reused?.includes(rid)) refreshed.push(rid);
  }
  const stale = [...staleNow(get())];
  const pending = readers.length > 0 && !projectUpToDate(get());
  if (pending && !get().pendingSources.some((x) => sameSource(x, source))) {
    set({ pendingSources: [...get().pendingSources, source] });
  }
  return { source, readers, refreshed, stale, pending: get().pendingSources.some((x) => sameSource(x, source)) };
}

/** What `runOnOpen` did. */
export type OpenRun = 'full' | 'sources';

/**
 * Opening a project or switching the Gewerk: opening never
 * changes the LV. Without `pendingSources` the open track is calculated in full (module results are
 * not saved, and a full run rebuilds the saved LV). With them, only the blocks that read a
 * pending source run (forced, as `sourceLoaded` runs them); every block behind them reads „veraltet“,
 * the main LV too, and the saved LV stays as it is. A pending source nothing reads any more is no
 * reason to keep the LV: then the track is calculated in full.
 */
export async function runOnOpenWith(get: Get, set: SetState): Promise<OpenRun | null> {
  const s = get();
  if (!s.project || s.workflow.blocks.length === 0) return null;
  const readers = [...new Set(s.pendingSources.flatMap((source) => readersOf(s, source)))];
  if (readers.length === 0) {
    await get().generateLv();
    return 'full';
  }
  const main = mainLvRid(s.workflow);
  for (const rid of readers) if (rid !== main) await get().generateLv({ target: rid, force: true });
  // Nothing ran before in this session: what is behind a reader is marked as `sourceLoaded` would
  // have left it. A reader that ran shows its data; the main LV holding a file itself is marked too.
  const workflow = get().workflow;
  const all = fingerprintFilesNow(get());
  const files = (id: string) => all[id] ?? [];
  const prints = blockFingerprints(workflow, files);
  const ran = new Set(readers.filter((rid) => rid !== main));
  const behind = changedSince(workflow, Object.fromEntries(Object.entries(prints).map(([id, fp]) => [id, ran.has(id) ? `${fp}!` : fp])), files);
  // Saved with the set of what was not current: only that is marked again; a
  // block updated before saving (the main LV after its ↻) stays current. Older files: all behind.
  const saved = s.savedStale ? new Set(s.savedStale) : null;
  const marked = (id: string) =>
    saved ? saved.has(id) && !ran.has(id) : (behind.has(id) && !ran.has(id)) || (id === main && readers.includes(id));
  set({
    runFingerprints: Object.fromEntries(Object.entries(prints).map(([id, fp]) => [id, marked(id) ? '!' : fp])),
  });
  return 'sources';
}

/** After a run that was not a `sourceLoaded` run: an up-to-date project has nothing pending. */
export function settlePending(get: Get, set: SetState): void {
  if (get().pendingSources.length > 0 && projectUpToDate(get())) set({ pendingSources: [] });
}

/** A pending source with the words a message needs. */
export interface PendingSource {
  source: SourceRef;
  /** „Raumliste“, „Türliste“ … (`sourceLabel`). */
  label: string;
  /** The file it came from: the active Stand's, else the store's; null when nobody knows it. */
  fileName: string | null;
}

/** Whether the project's LV is „veraltet“, and what was loaded since the last update. */
export interface LvStaleness {
  /** The main LV block reads „veraltet“ (its mark in `runMarksOf`). */
  stale: boolean;
  pending: PendingSource[];
}

function fileNameOf(s: StoreState, source: SourceRef): string | null {
  const stand = activeStand(s.project?.stands ?? [], source)?.fileName;
  if (stand) return stand;
  switch (source.kind) {
    case 'raumliste':
      return s.project?.sourceFile ?? null;
    case 'tuerliste':
      return s.doorFile;
    case 'einbauten':
      return s.fixtureFile;
    case 'liste':
      // Since KA6 the project holds no list: only a Stand's file name names one.
      return null;
    case 'mengenfaecher':
      // Since B5.24 the Mengenfächer holds no component list: only a Stand's file name names one.
      return null;
    case 'ifc':
      return s.bim.fileName ?? s.workStateBim?.fileName ?? null;
    case 'bausteindatei':
      return source.file ?? s.blockFiles[source.block]?.at(-1)?.name ?? null;
  }
}

/** `lvStale` over a store state: the main LV's mark and the pending sources with their file names. */
export function lvStaleOf(s: StoreState): LvStaleness {
  const main = mainLvRid(s.workflow);
  return {
    stale: main !== null && staleNow(s).has(main),
    pending: s.pendingSources.map((source) => ({ source, label: sourceLabel(source), fileName: fileNameOf(s, source) })),
  };
}

/** „Raumliste (Datei.xlsx), Türliste“: the pending sources in words. */
export function pendingWords(pending: readonly PendingSource[]): string {
  return pending.map((p) => (p.fileName ? `${p.label} (${p.fileName})` : p.label)).join(', ');
}

/**
 * The question before an export of an LV that is not current, or null when it is
 * current. `runExport` refuses without `allowStale` and returns it; the export page asks it once.
 */
export function staleExportQuestion(s: StoreState): string | null {
  const lv = lvStaleOf(s);
  if (!lv.stale) return null;
  const changed = pendingWords(lv.pending);
  return `Das LV ist nicht aktuell.${changed ? ` Seit der letzten Aktualisierung geändert: ${changed}.` : ''} Trotzdem ausgeben?`;
}

/** Whether „LV erzeugen“ is offered, and whether it can run. */
export interface LvCreation {
  /** The project has an LV (positions); then ↻ updates it and „LV erzeugen“ is not offered. */
  exists: boolean;
  /** Something was loaded that a run can read: a room list, a list, a model, a file at a Baustein … */
  hasInput: boolean;
}

export function lvCreationOf(s: StoreState): LvCreation {
  const exists = (s.project?.positions.length ?? 0) > 0;
  const hasInput =
    s.rooms.length > 0 ||
    s.openings.length > 0 ||
    s.fixtures.length > 0 ||
    (s.bim.mapped?.rooms.length ?? 0) > 0 ||
    s.bim.model !== null ||
    Object.values(s.blockFiles).some((files) => files.length > 0);
  return { exists, hasInput };
}

/**
 * The project as the export record describes it (`originOf`): while the LV is „veraltet“, the source
 * facts of the run that wrote it (`lvBasis`), not those of inputs loaded afterwards.
 */
export function projectForRecord(s: StoreState, project: Project | null = s.project): Project | null {
  if (!project || !s.lvBasis || !lvStaleOf(s).stale) return project;
  const { sourceFile: _, ...rest } = project;
  return {
    ...rest,
    ...(s.lvBasis.sourceFile !== undefined ? { sourceFile: s.lvBasis.sourceFile } : {}),
    sourceRevision: s.lvBasis.sourceRevision,
  };
}
