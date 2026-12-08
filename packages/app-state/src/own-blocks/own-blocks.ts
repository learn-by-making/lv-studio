/**
 * Own blocks without code in the store: the own library,
 * the project copies, the runner, and the actions the layouts call.
 *
 * - **One execution path.** An own block runs through `runWorkflow()` like any
 *   block: its runner (below, spread into `buildRunners`) calls the pure
 *   interpreter of `@lv-studio/eigene-bausteine` and returns proposals,
 *   a table or findings. The LV is written only by core's merge in the `lv`
 *   block.
 * - **The catalogue finds them** through `zusatzKatalogSetzen()` of
 *   `@lv-studio/workflow`, registered once when the store is created; the
 *   lookup reads the store, so a library change is visible at once.
 * - **The own library** (own settings) lives under `lv-studio:eigene-bausteine` (in memory
 *   where there is no `localStorage`), exportable as
 *   `lvstudio-bausteinbibliothek/1`. **The project copy** is
 *   `arbeitsstand.eigeneBausteine`: exactly the definitions the Spur's
 *   workflow uses, so a shared project still runs elsewhere.
 * - Nothing from a file is executed: a definition is data.
 */
import {
  type Update,
  updates,
  allInRegister,
  asBlockDefinition,
  asSourceTable,
  fromSourceTable,
  blockFromObject,
  exportBlock,
  readBlock,
  resetConfirmation,
  readLibrary,
  writeLibrary,
  readBlockId,
  blockIdOf,
  type OwnBlock,
  ownInCatalogue,
  missingInWorkflow,
  findInRegister,
  execute,
  forWorkflow,
  type ImportCheck,
  checkImport,
  inLibrary,
  isOwnBlock,
  type CatalogueEntry,
  catalogueBlock,
  type Run,
  withTierInLibrary,
  publicBundle,
  type BundleResult,
  type BundleOptions,
  type CheckOptions,
  readProjectCopies,
  type Register,
  roomsAsTable,
  type Visibility,
  type TierCheck,
  tierCheck,
  type Tabelle,
  type Sharing,
  teamFile,
  setSharing,
  test,
  preview,
} from '@lv-studio/eigene-bausteine';
import type { ProposalResult } from '@lv-studio/module-api';
import { csvToTable, excelToTable, isListe } from '@lv-studio/wandler';
import { type ListeOnWire, listenAt, listeTable, roomsFromListe } from '../liste-read.js';
import {
  addBlock,
  type Bundle,
  type Runners,
  type RunReport,
  valuesOf,
  setExtraCatalogue,
} from '@lv-studio/workflow';
import type { Read, SetState } from '../areas/typen.js';
import type { BlockFile } from '../runners.js';
import type { ModuleContext } from '../module-results.js';
import type { StoreState } from '../store.js';
import { graphLockProblem } from '../graph-lock.js';
import { type OzPreview, ozPreview } from './own-oz-preview.js';

/* ---------------- payloads ---------------- */

/** Proposals of an own block on `positions` (a tagged `ProposalResult`, merged by the `lv` block). */
export interface OwnPositionsPayload extends ProposalResult {
  kind: 'eigener-baustein';
  baustein: string;
}

/** Findings of an own check block on `findings`. Never a `CheckResult`: it changes nothing. */
export interface OwnFindingsPayload {
  kind: 'eigener-baustein-befunde';
  baustein: string;
  findings: NonNullable<Run['findings']>;
  nichtGeprueft: Run['notChecked'];
}

export interface OwnRunEntry {
  /** Workflow instance id. */
  instance: string;
  run: Run;
}

/* ---------------- the own library, outside the project ---------------- */

export const OWN_BLOCKS_KEY = 'lv-studio:eigene-bausteine';
let inTheStorage: string | null = null;

function storage(): Storage | null {
  try {
    return (globalThis as { localStorage?: Storage }).localStorage ?? null;
  } catch {
    return null;
  }
}

/** The stored library. An unreadable one starts empty and says so — it is not overwritten silently. */
export function ownLibraryFromStorage(): {
  bibliothek: OwnBlock[];
  meldung: string | null;
} {
  let text: string | null = inTheStorage;
  try {
    const s = storage();
    if (s) text = s.getItem(OWN_BLOCKS_KEY) ?? inTheStorage;
  } catch {
    /* blocked: the session copy */
  }
  if (!text) return { bibliothek: [], meldung: null };
  const r = readLibrary(text);
  return r.ok
    ? { bibliothek: r.library, meldung: null }
    : { bibliothek: [], meldung: `Gespeicherte eigene Bausteine nicht lesbar: ${r.error}` };
}

function librarySave(library: readonly OwnBlock[]): void {
  const text = writeLibrary(library);
  inTheStorage = text;
  try {
    storage()?.setItem(OWN_BLOCKS_KEY, text);
  } catch {
    /* full or blocked: the session copy stays, the export still works */
  }
}

/** For tests: forget the session copy. */
export function ownLibraryForget(): void {
  inTheStorage = null;
  try {
    storage()?.removeItem(OWN_BLOCKS_KEY);
  } catch {
    /* nothing to forget */
  }
}

/* ---------------- runs ---------------- */

/** The last report per instance, written by the runner (also when it fails), read after the run. */
const lastRuns = new Map<string, Run>();

/** The reports of the own blocks of one run, in run order; the memo is cleared. */
export function ownRunsFrom(report: RunReport): OwnRunEntry[] {
  const ids = [...report.ran, ...report.skipped.map((s) => s.id)];
  const from = ids.flatMap((id) => {
    const run = lastRuns.get(id);
    return run ? [{ instance: id, run }] : [];
  });
  lastRuns.clear();
  return from;
}

async function fileAsTable(d: BlockFile): Promise<Tabelle | string> {
  const bytes = typeof d.inhalt === 'string' ? new TextEncoder().encode(d.inhalt) : d.inhalt;
  const r = d.name.toLowerCase().endsWith('.xlsx')
    ? await excelToTable(bytes)
    : csvToTable(bytes, d.name);
  if (!r.ok) return `${d.name}: ${r.fehler}`;
  return { ...r.ergebnis, name: d.name };
}

/**
 * What an own block reads: the Listen on its `list` wire as tables, and files it holds. A block
 * that reads `rooms` takes the Listen of Räume as rooms (read by the room list's reader) and the
 * other Listen as tables; a block without it takes every Liste as a table.
 */
export async function inputTables(
  b: OwnBlock,
  inputs: Bundle,
  files: readonly BlockFile[],
): Promise<{ tabellen: Tabelle[]; probleme: string[] }> {
  const tables: Tabelle[] = [];
  const problems: string[] = [];
  if (b.eingaenge.includes('list')) {
    for (const v of valuesOf<unknown>(inputs, 'list')) {
      if (!isListe(v)) {
        problems.push(`Eine Liste „${(v as { kind?: string })?.kind ?? '?'}“ ist keine Tabelle — nicht gelesen.`);
        continue;
      }
      if (b.eingaenge.includes('rooms') && v.listType === 'raeume') continue;
      tables.push(fromSourceTable(listeTable(v), (v as ListeOnWire).note || v.name));
    }
    for (const d of files) {
      const t = await fileAsTable(d);
      if (typeof t === 'string') problems.push(t);
      else tables.push(t);
    }
  }
  if (b.eingaenge.includes('rooms')) {
    const rooms = listenAt(inputs, 'raeume').flatMap((l) => roomsFromListe(l).rooms);
    if (rooms.length > 0) tables.push(roomsAsTable(rooms));
  }
  return { tabellen: tables, probleme: problems };
}

/** The runner of one own block. */
function runnerFor(b: OwnBlock, context: ModuleContext) {
  return async ({ instance, inputs }: { instance: { id: string }; inputs: Bundle }) => {
    const { tabellen: tables, probleme: problems } = await inputTables(
      b,
      inputs,
      (context.fileList?.(instance.id) ?? []) as BlockFile[],
    );
    if (tables.length === 0) {
      throw new Error(
        `Keine Tabelle angekommen${problems.length > 0 ? ` (${problems.join(' ')})` : ''}: eine Liste verbinden oder eine Datei in den Baustein legen.`,
      );
    }
    const run = execute(b, tables, { equivalent: context.equivalent ?? '' });
    for (const p of problems) run.messages.push({ kind: 'verworfen', text: p });
    lastRuns.set(instance.id, run);
    const out: Bundle = {};
    if (run.positions) {
      if (run.positions.proposals.length === 0) {
        throw new Error(`Keine Position erzeugt: ${run.summary}`);
      }
      const payload: OwnPositionsPayload = {
        kind: 'eigener-baustein',
        baustein: blockIdOf(b),
        ...run.positions,
      };
      out.positions = [payload];
    }
    if (run.list) {
      out.list = [
        {
          kind: 'table',
          table: asSourceTable(run.list),
          note: run.list.hinweise[0] ?? b.name,
        },
      ];
    }
    if (run.findings) {
      const payload: OwnFindingsPayload = {
        kind: 'eigener-baustein-befunde',
        baustein: blockIdOf(b),
        findings: run.findings,
        nichtGeprueft: run.notChecked,
      };
      out.findings = [payload];
    }
    return out;
  };
}

/** Runners for every own block on this machine (project copies and library, all versions). */
export function ownBlocksRunners(context: ModuleContext): Runners {
  const s = context.state?.();
  if (!s) return {};
  const reg = ownRegisterFrom(s);
  return Object.fromEntries(
    allInRegister(reg).map((b) => [blockIdOf(b), runnerFor(b, context)]),
  );
}

/* ---------------- store ---------------- */

export function ownRegisterFrom(
  s: Pick<StoreState, 'ownBlockLibrary' | 'ownBlocksProject'>,
): Register {
  // Defensive: a test may hand runners a partial state.
  return { library: s.ownBlockLibrary ?? [], project: s.ownBlocksProject ?? [] };
}

export interface OwnResult {
  ok: boolean;
  text: string;
}

export interface OwnBlocksState {
  /** The own library (own settings, storage key, not the project). */
  ownBlockLibrary: OwnBlock[];
  /** The definitions the open Spur's workflow brought along (its Arbeitsstand). */
  ownBlocksProject: OwnBlock[];
  /** Reports of the own blocks of the last run. */
  ownBlockRuns: OwnRunEntry[];
  /** Why the stored library or a project copy could not be read; null when fine. */
  ownBlockMessage: string | null;

  /** The „Eigene Bausteine" section of the catalogue. */
  ownBlocksCatalogue: () => CatalogueEntry[];
  /** Updates the library offers for blocks in the workflow. */
  ownBlockUpdates: () => Update[];
  /** Instances whose definition is missing here. */
  ownBlocksMissing: () => { instance: string; id: string; version: string }[];
  /** Save a definition built in the editor. A higher version replaces only with `aktualisieren`. */
  ownBlockSave: (b: OwnBlock, update?: boolean) => OwnResult;
  /** Remove a definition from the library (project copies stay). */
  ownBlockRemove: (id: string) => void;
  /** The review page for a shared file — nothing is taken in yet. */
  ownBlockCheck: (
    text: string,
  ) => ImportCheck | { ok: false; error: string; reasons: string[] };
  /** Take a reviewed file in. Factors arrive unconfirmed. */
  ownBlockImport: (text: string, update?: boolean) => OwnResult;
  /** Read a library file (`lvstudio-bausteinbibliothek/1`); only new ids and confirmed updates are taken. */
  ownLibraryImport: (text: string) => OwnResult;
  ownBlockExport: (
    id: string,
    version?: string,
  ) => { name: string; content: string } | null;
  ownLibraryExport: () => { name: string; content: string };
  /** Put a library block into the workflow (no wire is guessed); the definition joins the project copy. */
  ownBlockInsert: (
    id: string,
    version?: string,
  ) => OwnResult & { instanceId?: string };
  /** Switch one instance to the library's newer version — the planner's decision. */
  ownBlockUpdate: (instanceId: string) => OwnResult;
  /** Editor preview over the first n rows (default 20). */
  ownBlockPreview: (b: OwnBlock, tables: readonly Tabelle[], n?: number) => Run;
  /** „Baustein testen": all rows, with the editor's validation messages. */
  ownBlockTest: (
    b: OwnBlock,
    tables: readonly Tabelle[],
  ) => ReturnType<typeof test>;

  /**
   * The preview's proposals in the open Spur's LV numbers: OZ, title and
   * new / updated / conflict, through core's merge on a copy (nothing
   * changes). Null when the run produced no positions.
   */
  ownBlockOzPreview: (b: OwnBlock, run: Run) => OzPreview | null;

  /* Teilen in drei Stufen: privat · team · öffentlich. */
  /** The check for one level (with the example table for oeffentlich). Changes nothing. */
  ownBlockStageCheck: (
    b: OwnBlock,
    stage: Visibility,
    example?: Tabelle,
    options?: CheckOptions,
  ) => TierCheck;
  /**
   * Save with a sharing level into the own library (this browser). Only the
   * level changed → the saved version is replaced in place; otherwise as
   * `eigenenBausteinSpeichern` with update.
   */
  ownBlockWithStageSave: (
    b: OwnBlock,
    stage: Visibility,
    details?: Partial<Omit<Sharing, 'sichtbarkeit'>>,
  ) => OwnResult & { block: OwnBlock };
  /** The file for the shared Ablage (`<Ablage>/12_Bausteine/…`), sharing level team. (Name kept for the apps.) */
  ownBlockTeamFile: (b: OwnBlock) => { name: string; path: string; content: string };
  /** The public ZIP (level oeffentlich) — only when `veroeffentlichungsCheck` passes. No network: the caller downloads it. */
  ownBlockCommunityPackage: (
    b: OwnBlock,
    example: Tabelle,
    options?: BundleOptions,
  ) => Promise<BundleResult>;
}

export function ownBlocksActions(set: SetState, get: Read): OwnBlocksState {
  const start = ownLibraryFromStorage();

  // The catalogue hook: lookups read the store as it is now.
  setExtraCatalogue({
    find: (id) => (isOwnBlock(id) ? catalogueBlock(ownRegisterFrom(get()), id) : undefined),
    alle: () => ownInCatalogue(ownRegisterFrom(get())).map((e) => e.block),
  });

  const librarySet = (library: OwnBlock[]) => {
    librarySave(library);
    set({ ownBlockLibrary: library });
  };

  /** The definition joins the project copy (so the Spur carries it). */
  const intoTheProject = (b: OwnBlock) => {
    const p = get().ownBlocksProject;
    if (!p.some((x) => x.id === b.id && x.version === b.version)) {
      set({ ownBlocksProject: [...p, b] });
    }
  };

  return {
    ownBlockLibrary: start.bibliothek,
    ownBlocksProject: [],
    ownBlockRuns: [],
    ownBlockMessage: start.meldung,

    ownBlocksCatalogue: () => ownInCatalogue(ownRegisterFrom(get())),
    ownBlockUpdates: () =>
      updates(get().workflow, ownRegisterFrom(get())),
    ownBlocksMissing: () => missingInWorkflow(get().workflow, ownRegisterFrom(get())),

    ownBlockSave: (b, update = false) => {
      const r = blockFromObject(b);
      if (!r.ok) return { ok: false, text: [r.error, ...r.reasons].join(' ') };
      const a = inLibrary(get().ownBlockLibrary, r.block, update);
      if (a.status === 'neu' || a.status === 'update') librarySet(a.library);
      return {
        ok: a.status === 'neu' || a.status === 'update' || a.status === 'gleich',
        text: a.text,
      };
    },

    ownBlockRemove: (id) => {
      librarySet(get().ownBlockLibrary.filter((b) => b.id !== id));
    },

    ownBlockCheck: (text) => checkImport(text, get().ownBlockLibrary),

    ownBlockImport: (text, update = false) => {
      const r = readBlock(text);
      if (!r.ok) return { ok: false, text: [r.error, ...r.reasons].join(' ') };
      // Confirmation does not travel.
      const { block } = resetConfirmation(r.block);
      const a = inLibrary(get().ownBlockLibrary, block, update);
      if (a.status === 'neu' || a.status === 'update') librarySet(a.library);
      return {
        ok: a.status === 'neu' || a.status === 'update' || a.status === 'gleich',
        text: a.text,
      };
    },

    ownLibraryImport: (text) => {
      const r = readLibrary(text);
      if (!r.ok) return { ok: false, text: [r.error, ...r.reasons].join(' ') };
      let library = get().ownBlockLibrary;
      const texts: string[] = [];
      for (const raw of r.library) {
        const a = inLibrary(library, resetConfirmation(raw).block);
        if (a.status === 'neu') library = a.library;
        texts.push(`${raw.name}: ${a.text}`);
      }
      librarySet([...library]);
      return { ok: true, text: texts.join(' ') };
    },

    ownBlockExport: (id, version) => {
      const reg = ownRegisterFrom(get());
      const b = version
        ? findInRegister(reg, blockIdOf({ id, version }))
        : (reg.library.find((x) => x.id === id) ?? reg.project.find((x) => x.id === id));
      return b ? exportBlock(b) : null;
    },

    ownLibraryExport: () => ({
      name: 'eigene-bausteine.lvbausteine.json',
      content: writeLibrary(get().ownBlockLibrary),
    }),

    ownBlockInsert: (id, version) => {
      const locked = graphLockProblem();
      if (locked) return { ok: false, text: locked };
      const reg = ownRegisterFrom(get());
      const b = version
        ? findInRegister(reg, blockIdOf({ id, version }))
        : reg.library.find((x) => x.id === id);
      if (!b) return { ok: false, text: `Baustein „${id}“ ist nicht in der Bibliothek.` };
      intoTheProject(b);
      const { workflow, instance } = addBlock(get().workflow, blockIdOf(b));
      set({ workflow });
      return {
        ok: true,
        instanceId: instance.id,
        text: `„${b.name}“ v${b.version} eingesetzt. Verbinden: ${asBlockDefinition(b).inputs.join(', ')} hinein, ${b.ausgaenge.join(', ')} heraus.`,
      };
    },

    ownBlockUpdate: (instanceId) => {
      const wf = get().workflow;
      const inst = wf.blocks.find((x) => x.id === instanceId);
      const k = inst ? readBlockId(inst.definition) : null;
      if (!inst || !k) return { ok: false, text: 'Kein eigener Baustein.' };
      const created = updates(wf, ownRegisterFrom(get())).find(
        (a) => a.instance === instanceId,
      );
      const b = created ? get().ownBlockLibrary.find((x) => x.id === k.id) : undefined;
      if (!created || !b) return { ok: false, text: 'Keine neuere Version in der Bibliothek.' };
      intoTheProject(b);
      set({
        workflow: {
          ...wf,
          blocks: wf.blocks.map((x) =>
            x.id === instanceId ? { ...x, definition: blockIdOf(b) } : x,
          ),
        },
      });
      return { ok: true, text: `„${b.name}“ von v${created.from} auf v${created.to} aktualisiert.` };
    },

    ownBlockPreview: (b, tables, n = 20) =>
      preview(b, tables, n, { equivalent: get().equivalent }),
    ownBlockTest: (b, tables) =>
      test(b, tables, { equivalent: get().equivalent }),

    ownBlockOzPreview: (b, run) => {
      if (!run.positions) return null;
      const p = get().project;
      return ozPreview(
        run.positions,
        p ? { titles: p.titles, positions: p.positions } : null,
        `eigen:${b.id}:`,
      );
    },

    ownBlockStageCheck: (b, stage, example, options) =>
      tierCheck(setSharing(b, stage), stage, example, options),

    ownBlockWithStageSave: (b, stage, details) => {
      const created = setSharing(b, stage, details);
      const r = blockFromObject(created);
      if (!r.ok) return { ok: false, text: [r.error, ...r.reasons].join(' '), block: created };
      const a = withTierInLibrary(get().ownBlockLibrary, r.block);
      if (a.status === 'neu' || a.status === 'update') librarySet([...a.library]);
      return {
        ok: a.status === 'neu' || a.status === 'update' || a.status === 'gleich',
        text: a.text,
        block: r.block,
      };
    },

    ownBlockTeamFile: (b) => {
      const d = teamFile(b);
      return { name: d.name, path: d.filePath, content: d.content };
    },

    ownBlockCommunityPackage: (b, example, options) =>
      publicBundle(b, example, options),
  };
}

/* ---------------- Arbeitsstand ---------------- */

/** What the Spur keeps: the definitions its workflow uses. */
export function ownBlocksSave(s: StoreState): OwnBlock[] | undefined {
  const list = forWorkflow(s.workflow, ownRegisterFrom(s));
  return list.length > 0 ? list : undefined;
}

/** Back into the store; unreadable copies are reported, never silently dropped. */
export function ownBlocksLoad(raw: unknown): Partial<StoreState> {
  const { blocks, problems } = readProjectCopies(raw);
  return {
    ownBlocksProject: blocks,
    ownBlockRuns: [],
    ...(problems.length > 0 ? { ownBlockMessage: problems.join(' ') } : {}),
  };
}
