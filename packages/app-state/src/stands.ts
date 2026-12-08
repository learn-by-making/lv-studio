/**
 * The Stände of the imported inputs in the app (gbn/19).
 *
 * Every import path writes a Stand through `standApply` (room list, door list, fixtures, free list,
 * Mengenfächer, IFC, a block's file); the pure rules are in `@lv-studio/core` (`appendStand`,
 * `withFirstStand` …). Going back to an older Stand puts its stored table and mapping through the
 * same adopt path a file takes; the blocks that read the source run again and the rest reads
 * „veraltet“ until an update, where `carryManual` keeps the manual values and reports conflicts. The actions here are logged and make no undo step (like the Prüfpunkt actions).
 *
 * Staleness: `fingerprintFilesOf` gives the fingerprint the files of each block **plus** the active
 * Stand's checksum — a pseudo-file for a source block of a slot, a `stamp` on a block's real file —
 * so a Stand switched without a run makes the block „veraltet“. A Stand without a checksum adds
 * nothing, so a fingerprint stays what it was. The pseudo-file carries the slot's data stamp too
 * (`slotStampsOf`), so a change without a file (a demo list, a new mapping) is seen.
 *
 * Loading does not recalculate: after going back to a Stand only the blocks that
 * read the source run again (`sourceLoadedWith`); what is behind them reads „veraltet“ until the
 * planner updates.
 */
import {
  activateStandIn,
  appendStand,
  type AppendOutcome,
  appendLog,
  compareStands,
  contentDateFromName,
  defaultKeyColumns,
  removeStand as removeStandPure,
  setContentDate,
  type StandComparison,
  type StandFacts,
  standNumber,
  standsOfSource,
  withFirstStand,
} from '@lv-studio/core';
import { generate, parseRooms } from '@lv-studio/flaechen';
import {
  type ColumnMapping,
  type LogKind,
  type Project,
  type SlotSourceKind,
  type SourceRef,
  type SourceStand,
  type SourceTable,
  activeStand,
  sameSource,
} from '@lv-studio/lv-model';
import { sha256 } from '@lv-studio/archive';
import { detect, pickSheet, readCsv, readXlsx, toTable } from '@lv-studio/import';
import {
  type FingerprintFile,
  type Workflow,
  blockAt,
  blockWithId,
  fnv,
  filePlugs,
  holdsOneFile,
  INPUT_NODE_ID,
  innerWorkflow,
  workflowAtPath,
} from '@lv-studio/workflow';
import type { StoreApi } from 'zustand';
import { behaviourOf } from './blocks/index.js';
import { listTypeOf } from './liste-read.js';
import { folderHooks } from './folder-hooks.js';
import type { BlockFile } from './runners.js';
import type { StoreState } from './store.js';
import { projectWithWorkState } from './work-state.js';

export { compareStands, contentDateFromName, defaultKeyColumns, type StandComparison };

/** The sentence for a file whose checksum equals the active Stand's. */
export const SAME_CONTENT_TEXT = 'Die Datei ist inhaltlich gleich mit der aktuellen Version.';

/** The source a block's file is: the block itself when it holds one file, else the file's name in it. */
export function blockFileSource(definition: string, block: string, fileName: string): SourceRef {
  return holdsOneFile(definition) ? { kind: 'bausteindatei', block } : { kind: 'bausteindatei', block, file: fileName };
}

const PROJECT_SLOT: Readonly<Partial<Record<string, SlotSourceKind>>> = {
  raeume: 'raumliste',
  tueren: 'tuerliste',
  bauteile: 'einbauten',
};

/**
 * The slot of the project a block reads: its behaviour's `slot`, and for a „Liste“ of Räume,
 * Türen or Bauteile the room list, door list or fixtures it reads while it holds no file
 * (`fromProject`). So loading such a list through Quellen marks the Liste as one of its readers
 * and changes its fingerprint, as it did for Raumliste, Türliste and Einbauten. Given whether or not
 * the Liste holds a file: one that does runs again once more than it needs, never once too few.
 */
export function slotOfBlock(block: { definition: string; config?: Record<string, unknown> }): SlotSourceKind | undefined {
  if (block.definition === 'liste') return PROJECT_SLOT[listTypeOf(block.config ?? {})];
  return behaviourOf(block.definition)?.slot;
}

/**
 * The sources a block instance (by report id) reads: the slot of its type, and the files it holds.
 * A block that reads no slot and holds no file has none.
 */
export function sourcesOfBlock(workflow: Workflow, rid: string, blockFiles: Readonly<Record<string, readonly BlockFile[]>>): SourceRef[] {
  const block = blockAt(workflow, rid);
  if (!block) return [];
  const out: SourceRef[] = [];
  const slot = slotOfBlock(block);
  if (slot) out.push({ kind: slot });
  for (const f of blockFiles[block.id] ?? []) {
    const ref = blockFileSource(block.definition, block.id, f.name);
    if (!out.some((r) => sameSource(r, ref))) out.push(ref);
  }
  // KA3: the files of the Ablage that a plug of IN hands into this block are its sources too.
  const level = workflowAtPath(workflow, rid.split('/').slice(0, -1));
  for (const c of level.connections) {
    if (c.to !== block.id) continue;
    const input = level.blocks.find((b) => b.id === c.from && b.definition === INPUT_NODE_ID);
    if (!input) continue;
    for (const p of filePlugs(input.config)) {
      if (p.kind !== c.fromPort || (c.plug !== undefined && c.plug !== p.index)) continue;
      const ref = blockFileSource(INPUT_NODE_ID, input.id, p.file);
      if (!out.some((r) => sameSource(r, ref))) out.push(ref);
    }
  }
  return out;
}

/** The Stände of one source of a project, newest first; the active one has `active: true`. */
export function standsOf(project: Pick<Project, 'stands'> | null | undefined, source: SourceRef): SourceStand[] {
  return standsOfSource(project?.stands ?? [], source);
}

/** The words for a source, for the log and the messages. */
export function sourceLabel(source: SourceRef): string {
  switch (source.kind) {
    case 'raumliste':
      return 'Raumliste';
    case 'tuerliste':
      return 'Türliste';
    case 'einbauten':
      return 'Einbauten';
    case 'liste':
      return 'Liste';
    case 'mengenfaecher':
      return 'Bauteilliste';
    case 'ifc':
      return 'IFC-Modell';
    case 'bausteindatei':
      return source.file !== undefined ? `Datei „${source.file}“ im Baustein ${source.block}` : `Datei im Baustein ${source.block}`;
  }
}

const nameOf = (stand: SourceStand): string => stand.fileName ?? 'ohne Dateinamen';

/* ---------------------------------------------------------------- fingerprint */

const PSEUDO_PREFIX = 'stand:';

/** The data stamp of each slot that holds data now; a slot without data has none. */
export type SlotStamps = Readonly<Partial<Record<SlotSourceKind, string>>>;

/** What the runners of the slot blocks read (`buildRunners` in store.ts, runners.ts). */
export type SlotData = Pick<
  StoreState,
  'rooms' | 'openings' | 'fixtures' | 'bim' | 'listTable' | 'listKind' | 'listMapping' | 'listSettings' | 'fansTable' | 'fansMapping' | 'fansDerived'
>;

const stampCache = new WeakMap<object, string>();
/** A short hash of a value's JSON, kept per object: the store replaces what it changes, so equal objects are not hashed twice. */
function stampOf(value: object): string {
  const hit = stampCache.get(value);
  if (hit !== undefined) return hit;
  const out = fnv(JSON.stringify(value) ?? '');
  stampCache.set(value, out);
  return out;
}

const modelSerials = new WeakMap<object, number>();
let lastSerial = 0;
/** A parsed IFC model by identity: hashing its text would cost a frame; a new reading is a new model. */
function modelSerial(model: object): number {
  let n = modelSerials.get(model);
  if (n === undefined) {
    lastSerial += 1;
    n = lastSerial;
    modelSerials.set(model, n);
  }
  return n;
}

/**
 * The data stamp of each slot: a hash of what the slot's runner reads, so a change is
 * seen also where no file checksum exists (demo lists, tables from tools, a new mapping, the list
 * kind, list settings, the IFC selection). Computed from the data the store holds now, never stored.
 * - raumliste: the rooms (the reading of table and mapping);
 * - tuerliste / einbauten: the openings / the fixtures;
 * - liste: table, kind, mapping and settings of „Listen → LV“;
 * - mengenfaecher: table, mapping and derived columns;
 * - ifc: the rooms taken from the model and, with a model, the model (by identity) and its selection.
 */
export function slotStampsOf(s: SlotData): SlotStamps {
  const out: Partial<Record<SlotSourceKind, string>> = {};
  if (s.rooms.length > 0) out.raumliste = stampOf(s.rooms);
  if (s.openings.length > 0) out.tuerliste = stampOf(s.openings);
  if (s.fixtures.length > 0) out.einbauten = stampOf(s.fixtures);
  if (s.listTable) out.liste = fnv(`${stampOf(s.listTable)}|${s.listKind?.id ?? ''}|${stampOf(s.listMapping)}|${stampOf(s.listSettings)}`);
  if (s.fansTable) out.mengenfaecher = fnv(`${stampOf(s.fansTable)}|${s.fansMapping ? stampOf(s.fansMapping) : ''}|${stampOf(s.fansDerived)}`);
  const bimRooms = s.bim.mapped?.rooms ?? [];
  if (bimRooms.length > 0 || s.bim.model) {
    const selection = s.bim.model
      ? `${modelSerial(s.bim.model)}|${s.bim.fileName ?? ''}|${s.bim.pickedType ?? ''}|${stampOf(s.bim.pickedFields)}|${stampOf(s.bim.filters)}|${s.bim.includeUnclear}`
      : '';
    out.ifc = fnv(`${bimRooms.length > 0 ? stampOf(bimRooms) : ''}|${selection}`);
  }
  return out;
}

function sameStamps(a: SlotStamps, b: SlotStamps): boolean {
  const ka = Object.keys(a) as SlotSourceKind[];
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}

/** The pseudo-file's stamp: the active Stand's checksum, the data stamp beside it. */
function pseudoStamp(checksum: string | undefined, data: string | undefined): string | undefined {
  if (data === undefined) return checksum;
  return checksum ? `${checksum}+${data}` : `data:${data}`;
}

function blocksEverywhere(root: Workflow): { id: string; definition: string; config: Record<string, unknown> }[] {
  const out: { id: string; definition: string; config: Record<string, unknown> }[] = [];
  const walk = (w: Workflow) => {
    for (const b of w.blocks) {
      out.push({ id: b.id, definition: b.definition, config: b.config });
      const inside = innerWorkflow(b);
      if (inside) walk(inside);
    }
  };
  walk(root);
  return out;
}

const fingerprintCache = new WeakMap<
  object,
  { workflow: Workflow; stands: readonly SourceStand[]; stamps: SlotStamps; out: Record<string, FingerprintFile[]> }
>();

const NO_STAMPS: SlotStamps = Object.freeze({});

/**
 * The files each block holds as the fingerprint sees them, by plain block id: the block's own files,
 * a block file stamped with its active Stand's checksum, and for a source block of a slot a pseudo-file
 * `stand:<kind>` stamped with the active Stand's checksum and the slot's data stamp (`slotStampsOf`).
 * A slot with neither adds nothing; with only a checksum the stamp is the checksum.
 * The same inputs give the same object (the marks are kept per object).
 */
export function fingerprintFilesOf(
  workflow: Workflow,
  blockFiles: Readonly<Record<string, readonly BlockFile[]>>,
  stands: readonly SourceStand[],
  stamps: SlotStamps = NO_STAMPS,
): Record<string, FingerprintFile[]> {
  const hit = fingerprintCache.get(blockFiles);
  if (hit && hit.workflow === workflow && hit.stands === stands && sameStamps(hit.stamps, stamps)) return hit.out;
  const blocks = blocksEverywhere(workflow);
  const definitionOf = new Map(blocks.map((b) => [b.id, b.definition]));
  const out: Record<string, FingerprintFile[]> = {};
  for (const [id, list] of Object.entries(blockFiles)) {
    const definition = definitionOf.get(id);
    out[id] = list.map((f) => {
      if (definition === undefined) return f;
      const checksum = activeStand(stands, blockFileSource(definition, id, f.name))?.checksum;
      return checksum ? { ...f, stamp: checksum } : f;
    });
  }
  for (const b of blocks) {
    const slot = slotOfBlock(b);
    if (!slot) continue;
    const stamp = pseudoStamp(activeStand(stands, { kind: slot })?.checksum || undefined, stamps[slot]);
    if (!stamp) continue;
    out[b.id] = [...(out[b.id] ?? []), { name: `${PSEUDO_PREFIX}${slot}`, inhalt: '', stamp }];
  }
  fingerprintCache.set(blockFiles, { workflow, stands, stamps, out });
  return out;
}

const NO_STANDS: readonly SourceStand[] = Object.freeze([]);

/** `fingerprintFilesOf` for the open track: what every fingerprint of the store is made with. */
export function fingerprintFilesNow(s: Pick<StoreState, 'workflow' | 'blockFiles' | 'project'> & SlotData): Record<string, FingerprintFile[]> {
  return fingerprintFilesOf(s.workflow, s.blockFiles, s.project?.stands ?? NO_STANDS, slotStampsOf(s));
}

/* ---------------------------------------------------------------- one step of an import */

/**
 * What an import path does with the Stände of its source:
 * - `load`: a file was loaded (its facts; a path without the bytes gives none, and that Stand then
 *   equals nothing);
 * - `activate`: going back to the Stand `id` (`activateStand`);
 * - `remap`: the same file read with another mapping — only the active Stand's mapping changes.
 */
export type StandStep =
  | {
      kind: 'load';
      facts?: StandFacts;
      /**
       * The file's bytes as loaded, to be copied into the project folder when one is
       * connected. Never stored in the project; a step without them files nothing.
       */
      bytes?: Uint8Array;
    }
  | { kind: 'activate'; id: string }
  | { kind: 'remap' };

/**
 * The facts of a file's bytes for a `load` step: SHA-256 and size. The bytes travel with the step,
 * so the entry can file them into the project folder; text is filed as its UTF-8 bytes.
 */
export async function standLoadOf(bytes: Uint8Array | string): Promise<StandStep> {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  return { kind: 'load', facts: { checksum: await sha256(data), size: data.byteLength }, bytes: data };
}

/** The bytes a step brings to file, if any. */
export function stepBytes(step: StandStep): Uint8Array | undefined {
  return step.kind === 'load' ? step.bytes : undefined;
}

export type StandOutcome = AppendOutcome | 'activated' | 'remapped';

/** What the last import did with its source's Stände, for the caller to show. */
export interface StandNotice {
  source: SourceRef;
  outcome: StandOutcome;
  standId: string | null;
  /** German, for the message line: „Neue Version 2 …“, `SAME_CONTENT_TEXT` … */
  text: string;
}

export interface StandApplied {
  stands: SourceStand[];
  outcome: StandOutcome;
  stand: SourceStand | null;
  /** The log line to append, if any. */
  log: { kind: LogKind; text: string } | null;
  notice: StandNotice;
}

/** The project as raw data with the working state folded in: what the migration reads. */
function folded(s: StoreState): Record<string, unknown> {
  return (projectWithWorkState(s) ?? {}) as unknown as Record<string, unknown>;
}

/** The project's Stände with Stand 1 of `source` added when it has data but no Stand (the migration's Stand 1). */
export function standsWithFirst(s: StoreState, source: SourceRef): SourceStand[] {
  return withFirstStand(s.project?.stands ?? [], folded(s), source);
}

/** What the source's Stand reads with: the table, the mapping and (free list) the kind. */
export interface StandRead {
  table?: SourceTable;
  mapping?: SourceStand['mapping'];
  listKind?: string;
}

/**
 * The Stände after one import step for `source`, from the store as it is **before** the step changes
 * the data (so a source with data and no Stand gets its Stand 1 first, as the migration makes it).
 * `fileName` and the load time complete a `load`; the list sources get a content date from the name.
 */
export function standApply(s: StoreState, source: SourceRef, step: StandStep, fileName: string, read: StandRead = {}, at = new Date().toISOString()): StandApplied {
  const before = standsWithFirst(s, source);
  const label = sourceLabel(source);
  if (step.kind === 'remap') {
    const active = activeStand(before, source);
    if (!active) {
      // No Stand and no data to make Stand 1 from: nothing to say how it is read.
      return { stands: before, outcome: 'remapped', stand: null, log: null, notice: { source, outcome: 'remapped', standId: null, text: '' } };
    }
    const next: SourceStand = { ...active, ...withoutUndefined(read) };
    return {
      stands: before.map((x) => (x === active ? next : x)),
      outcome: 'remapped',
      stand: next,
      log: null,
      notice: { source, outcome: 'remapped', standId: next.id, text: `Version ${standNumber(next)} der ${label}: Zuordnung geändert` },
    };
  }
  if (step.kind === 'activate') {
    const r = activateStandIn(before, step.id);
    if (!r.ok) {
      const active = activeStand(before, source);
      return { stands: before, outcome: 'same', stand: active ?? null, log: null, notice: { source, outcome: 'same', standId: active?.id ?? null, text: 'Diese Version gibt es nicht.' } };
    }
    const n = standNumber(r.stand);
    const text = `Version ${n} (${label}) wieder aktiv: ${nameOf(r.stand)}${r.before ? `, statt Version ${standNumber(r.before)}` : ''}`;
    return { stands: r.stands, outcome: 'activated', stand: r.stand, log: { kind: 'import', text }, notice: { source, outcome: 'activated', standId: r.stand.id, text } };
  }
  const isList = source.kind !== 'ifc' && source.kind !== 'bausteindatei';
  const proposed = isList ? contentDateFromName(fileName) : undefined;
  const facts: StandFacts = withoutUndefined({
    ...(step.facts ?? {}),
    fileName,
    loadedAt: step.facts?.loadedAt ?? at,
    ...(isList ? read : {}),
    ...(proposed ? { contentDate: proposed } : {}),
  });
  const r = appendStand(before, source, facts);
  const n = standNumber(r.stand);
  if (r.outcome === 'same') {
    return { stands: before, outcome: 'same', stand: r.stand, log: null, notice: { source, outcome: 'same', standId: r.stand.id, text: SAME_CONTENT_TEXT } };
  }
  const text =
    r.outcome === 'reactivated'
      ? `Version ${n} (${label}) wieder aktiv: ${fileName} ist inhaltlich gleich mit dieser Version`
      : `Neue Version ${n} (${label}): ${fileName}`;
  return { stands: r.stands, outcome: r.outcome, stand: r.stand, log: { kind: 'import', text }, notice: { source, outcome: r.outcome, standId: r.stand.id, text } };
}

function withoutUndefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

/** The project with the Stände and the log line of a step. */
export function projectWithStands(project: Project, applied: StandApplied, at = new Date().toISOString()): Project {
  return {
    ...project,
    stands: applied.stands,
    ...(applied.log ? { log: appendLog(project.log, applied.log.kind, applied.log.text, at) } : {}),
  };
}

/** The project's active Stand of a slot with the mapping (and table, list kind) it is read with now; for `set`. */
export function remapped(s: StoreState, kind: SlotSourceKind, read: StandRead): { project?: Project } {
  const project = s.project;
  if (!project) return {};
  const applied = standApply(s, { kind }, { kind: 'remap' }, '', read);
  return applied.stands === project.stands ? {} : { project: projectWithStands(project, applied) };
}

/** The rooms a table gives with a mapping, and the warnings: the one reading of a room list. */
export function roomsRead(table: SourceTable, mapping: ColumnMapping[], settings: StoreState['settings']) {
  const parsed = parseRooms(table, mapping);
  const result = generate({ rooms: parsed.rooms, ...settings });
  return { rooms: parsed.rooms, warnings: [...parsed.warnings, ...result.warnings] };
}

/* ---------------------------------------------------------------- actions */

/**
 * Why a Stand action was refused. `no-folder`, `file-missing` and `file-changed`: going
 * back to a version whose content is only its file in the project folder, when the folder is not
 * connected, the file is gone, or it was changed outside.
 */
export type StandRefusal =
  | 'no-project'
  | 'unknown'
  | 'active'
  | 'no-content'
  | 'invalid-date'
  | 'no-folder'
  | 'file-missing'
  | 'file-changed';

export type StandResult = { ok: true; text: string } | { ok: false; reason: StandRefusal; grund: string };

const NO_CONTENT =
  'Der Inhalt dieser Version ist nicht im Projekt gespeichert. Die Datei bitte erneut laden: ist sie inhaltlich gleich, wird diese Version wieder aktiv.';

/** The refusals of going back through the project folder, with the path where there is one. */
export const FOLDER_REFUSAL = {
  noFolder: (path: string) =>
    `Der Inhalt dieser Version liegt im Projektordner (${path}), der Ordner ist nicht verbunden. Erst den Projektordner verbinden.`,
  missing: (path: string) =>
    `Die Datei dieser Version fehlt im Projektordner: ${path}. Die Datei bitte erneut laden: ist sie inhaltlich gleich, wird diese Version wieder aktiv.`,
  changed: (path: string) =>
    `Die Datei dieser Version wurde im Projektordner geändert: ${path}. Ihr Inhalt ist nicht mehr der dieser Version; die geänderte Datei lässt sich als neue Version laden.`,
  noBlock: (block: string) => `Der Baustein ${block} ist nicht mehr im Workflow.`,
} as const;

/** Files of these kinds go into a block as text, all others as bytes (as the layouts load them). */
export const BLOCK_TEXT_FILE = /\.(txt|md|x8\d|d8\d|p8\d|ids|ifc|xml|csv|json)$/i;

/** The table of a list file's bytes: an Excel workbook's sheet or a CSV, the header row found. */
export function tableOfBytes(fileName: string, bytes: Uint8Array): SourceTable | null {
  const lower = fileName.toLowerCase();
  const rows = lower.endsWith('.xlsx') || lower.endsWith('.xlsm') ? pickSheet(readXlsx(bytes)).rows : readCsv(bytes).rows;
  if (rows.length < 2) return null;
  return toTable(rows, detect(rows).headerRow);
}

export interface StandsState {
  /** What the last import did with its source's Stände (new, same, reactivated …); for the message line. */
  lastStand: StandNotice | null;
  /**
   * Go back to a Stand of a list source: its stored table and mapping go through the same adopt path
   * a file takes; then only the blocks that read the source run again (`sourceLoaded`):
   * the LV stays until the planner updates (manual values stay, differences become conflicts
   * then). Refused with the reason for a Stand whose content is not stored (a migrated Stand 1, IFC,
   * a block's file).
   */
  activateStand: (source: SourceRef, standId: string) => Promise<StandResult>;
  /**
   * Load a file's bytes through the normal entry of `source`: the room list, door list,
   * fixtures, free list, Mengenfächer, IFC model or a block's file, as if the planner had loaded it.
   * Only the blocks that read the source run. Used to go back to a version from the
   * project folder and for „als neue Version laden“. Refused with the reason when the bytes cannot
   * be read for that source.
   */
  loadInputFile: (source: SourceRef, fileName: string, bytes: Uint8Array) => Promise<StandResult>;
  /** Remove a Stand that is not active; logged with file name and date. */
  removeStand: (standId: string) => StandResult;
  /** The date of a Stand's content (`YYYY-MM-DD`), or none; logged. */
  setStandContentDate: (standId: string, date: string | undefined) => StandResult;
}

type Set = StoreApi<StoreState>['setState'];
type Get = StoreApi<StoreState>['getState'];

export function standsActions(set: Set, get: Get): StandsState {
  const refuse = (reason: StandRefusal, grund: string): StandResult => ({ ok: false, reason, grund });
  const logged = (kind: LogKind, text: string, stands: SourceStand[]) => {
    const project = get().project;
    if (!project) return;
    set({ project: { ...project, stands, log: appendLog(project.log, kind, text, new Date().toISOString()) }, dirty: true, saved: false });
  };
  return {
    lastStand: null,

    activateStand: async (source, standId) => {
      const project = get().project;
      if (!project) return refuse('no-project', 'Kein Projekt geöffnet.');
      const stand = project.stands.find((x) => x.id === standId && sameSource(x.source, source));
      if (!stand) return refuse('unknown', 'Diese Version gibt es nicht.');
      if (stand.active) return { ok: true, text: `Version ${standNumber(stand)} ist schon die aktuelle.` };
      const step: StandStep = { kind: 'activate', id: stand.id };
      const fileName = stand.fileName ?? sourceLabel(source);
      if (source.kind === 'ifc' || source.kind === 'bausteindatei') {
        // The content of a model or a block's file is not in the project: only its copy in the
        // project folder. It goes through the same entry as a load of that content.
        if (!stand.file) return refuse('no-content', NO_CONTENT);
        const read = folderHooks.readLinked ? await folderHooks.readLinked(stand) : { state: 'kein-ordner' as const };
        if (read.state === 'kein-ordner') return refuse('no-folder', FOLDER_REFUSAL.noFolder(stand.file.path));
        if (read.state === 'fehlt') return refuse('file-missing', FOLDER_REFUSAL.missing(read.path));
        if (read.state === 'geaendert') return refuse('file-changed', FOLDER_REFUSAL.changed(read.path));
        return get().loadInputFile(source, fileName, read.bytes);
      }
      const table = stand.table;
      const mapping = stand.mapping;
      if (!table) return refuse('no-content', NO_CONTENT);
      switch (source.kind) {
        case 'raumliste': {
          if (!Array.isArray(mapping)) return refuse('no-content', NO_CONTENT);
          get().roomTableAdopt(table, mapping, fileName, step);
          await get().sourceLoaded(source);
          break;
        }
        case 'tuerliste':
        case 'einbauten': {
          if (!Array.isArray(mapping)) return refuse('no-content', NO_CONTENT);
          const adopt = source.kind === 'tuerliste' ? get().adoptDoorList : get().adoptFixtureList;
          const r = await adopt(table, fileName, mapping, step);
          if (!r.ok) return refuse('no-content', r.grund);
          break;
        }
        case 'liste': {
          get().adoptList(table, fileName, { step, ...(Array.isArray(mapping) ? { mapping } : {}), ...(stand.listKind ? { listKind: stand.listKind } : {}) });
          await get().sourceLoaded(source);
          break;
        }
        case 'mengenfaecher': {
          if (!mapping || Array.isArray(mapping)) return refuse('no-content', NO_CONTENT);
          get().adoptComponentList(table, fileName, { step, mapping });
          await get().sourceLoaded(source);
          break;
        }
      }
      return { ok: true, text: get().lastStand?.text ?? `Version ${standNumber(stand)} wieder aktiv` };
    },

    loadInputFile: async (source, fileName, bytes) => {
      if (!get().project) return refuse('no-project', 'Kein Projekt geöffnet.');
      const step = await standLoadOf(bytes);
      const done = (): StandResult => ({ ok: true, text: get().lastStand?.text ?? fileName });
      const same = () => get().lastStand?.outcome === 'same';
      const asFile = () => new File([bytes.slice().buffer as ArrayBuffer], fileName);
      switch (source.kind) {
        case 'raumliste': {
          await get().importSourceFile(asFile());
          if (!same()) await get().sourceLoaded(source);
          return done();
        }
        case 'liste': {
          await get().loadList(asFile());
          if (!same()) await get().sourceLoaded(source);
          return done();
        }
        case 'tuerliste':
        case 'einbauten':
        case 'mengenfaecher': {
          let table: SourceTable | null;
          try {
            table = tableOfBytes(fileName, bytes);
          } catch (e) {
            return refuse('no-content', `${fileName}: ${e instanceof Error ? e.message : 'nicht lesbar'}`);
          }
          if (!table) return refuse('no-content', `${fileName}: keine Tabelle.`);
          if (source.kind === 'mengenfaecher') {
            get().adoptComponentList(table, fileName, { step });
            if (!same()) await get().sourceLoaded(source);
            return done();
          }
          const adopt = source.kind === 'tuerliste' ? get().adoptDoorList : get().adoptFixtureList;
          const r = await adopt(table, fileName, undefined, step);
          return r.ok ? done() : refuse('no-content', r.grund);
        }
        case 'ifc': {
          await get().readIfc(new TextDecoder().decode(bytes), fileName, { bytes });
          const error = get().bim.error;
          if (error) return refuse('no-content', `${fileName}: ${error}`);
          if (same()) return done();
          if ((get().bim.mapped?.rooms.length ?? 0) > 0) await get().adoptBimRooms();
          await get().sourceLoaded(source);
          return done();
        }
        case 'bausteindatei': {
          const block = blockWithId(get().workflow, source.block)?.block;
          if (!block) return refuse('unknown', FOLDER_REFUSAL.noBlock(source.block));
          const name = source.file ?? fileName;
          // The block holds it as it held it before: text or bytes; otherwise by its kind.
          const held = (get().blockFiles[block.id] ?? []).find((f) => f.name === name);
          const asText = held ? typeof held.inhalt === 'string' : BLOCK_TEXT_FILE.test(name);
          const file: BlockFile = {
            name,
            inhalt: asText ? new TextDecoder().decode(bytes) : bytes,
            ...(held?.rolle ? { rolle: held.rolle } : {}),
          };
          await get().blockFileLoad(block.definition, file, {
            instanceId: block.id,
            original: bytes,
            ...(source.file === undefined ? {} : { replace: false }),
          });
          if (!same()) await get().sourceLoaded(blockFileSource(block.definition, block.id, name));
          return done();
        }
      }
    },

    removeStand: (standId) => {
      const project = get().project;
      if (!project) return refuse('no-project', 'Kein Projekt geöffnet.');
      const r = removeStandPure(project.stands, standId);
      if (!r.ok) {
        return r.reason === 'active'
          ? refuse('active', 'Die aktuelle Version kann nicht entfernt werden: ihre Daten sind die des Projekts.')
          : refuse('unknown', 'Diese Version gibt es nicht.');
      }
      const s = r.removed;
      const date = s.contentDate ?? s.loadedAt?.slice(0, 10);
      const text = `Version ${standNumber(s)} (${sourceLabel(s.source)}) entfernt: ${nameOf(s)}${date ? ` vom ${date}` : ''}`;
      logged('edit', text, r.stands);
      return { ok: true, text };
    },

    setStandContentDate: (standId, date) => {
      const project = get().project;
      if (!project) return refuse('no-project', 'Kein Projekt geöffnet.');
      const r = setContentDate(project.stands, standId, date);
      if (!r.ok) {
        return r.reason === 'invalid-date'
          ? refuse('invalid-date', `„${date}“ ist kein Datum (JJJJ-MM-TT).`)
          : refuse('unknown', 'Diese Version gibt es nicht.');
      }
      const s = r.stands.find((x) => x.id === standId) as SourceStand;
      const text = `Inhaltsdatum von Version ${standNumber(s)} (${sourceLabel(s.source)}, ${nameOf(s)}): ${date ?? 'entfernt'}`;
      logged('edit', text, r.stands);
      return { ok: true, text };
    },
  };
}

/** The key columns a comparison of two Stände starts with: those of the later one (`b`). */
export function compareStandsOf(project: Pick<Project, 'stands'> | null | undefined, a: string, b: string, keyColumns?: readonly string[]): StandComparison | null {
  const x = project?.stands.find((s) => s.id === a);
  const y = project?.stands.find((s) => s.id === b);
  if (!x || !y) return null;
  return compareStands(x, y, keyColumns ?? defaultKeyColumns(y));
}
