/**
 * The source steps the demo loader takes, each one the engine's own path.
 *
 * Kept outside the layouts, so a demo is built the same way in every layout. A room list goes through `importSourceFile`, a list through
 * `loadList`, a model through `readIfc` + `adoptBimRooms` or
 * `adoptElementList`, and every LV comes out of `generateLv` — the one
 * execution path. Door and fixture lists go through `adoptDoorList` /
 * `adoptFixtureList`, a GAEB file through `importGaebFile`, and a block's file
 * through `blockFileLoad` — the demo has no path of its own.
 */
import { detect, pickSheet, readCsv, readXlsx, toTable } from '@lv-studio/import';
import type { SourceTable } from '@lv-studio/lv-model';
import { DEMO_WALL_FILE, demoWallList } from '@lv-studio/mengenfaecher';
import { addBlock, allBlocks, connect, emptyWorkflow, INPUT_NODE_ID, type PlugRole, readPlugs, type Workflow } from '@lv-studio/workflow';
import { blockInsertIn, columnsProposal, listInsertIn } from './kette.js';
import { standLoadOf } from './stands.js';
import type { GaebAs } from './module-actions.js';
import { useStore } from './store.js';

const st = () => useStore.getState();

/** One demo file: its name and bytes. */
export interface ExampleSource {
  name: string;
  bytes: Uint8Array;
}

/** A `File` for the store's import actions (Node 20+ and every browser have one). */
export function asFile(source: ExampleSource): File {
  return new File([source.bytes.slice().buffer as ArrayBuffer], source.name);
}

export function textFrom(source: ExampleSource): string {
  return new TextDecoder('utf-8').decode(source.bytes);
}

/** Rows of a workbook or a CSV, the way the store's import reads them. */
export function rowsFrom(source: ExampleSource): string[][] {
  const lower = source.name.toLowerCase();
  return lower.endsWith('.xlsx') || lower.endsWith('.xlsm')
    ? pickSheet(readXlsx(source.bytes)).rows
    : readCsv(source.bytes).rows;
}

export function tableFrom(source: ExampleSource): SourceTable {
  const rows = rowsFrom(source);
  return toTable(rows, detect(rows).headerRow);
}

/* ---------- workflows a Spur starts with (as in both apps) ---------- */

function kette(name: string, defs: string[], wires: [string, string][]): Workflow {
  let wf = emptyWorkflow(name);
  for (const d of defs) wf = addBlock(wf, d).workflow;
  for (const [a, b] of wires) wf = connect(wf, a, b);
  return wf;
}

/** Any list → Listen → LV → LV. */
export function listsWorkflow(): Workflow {
  return kette('Listen → Positionen', ['list2lv', 'lv'], [['list2lv', 'lv']]);
}

/** An LV read from GAEB: its positions are hand positions, the chain is the LV alone. */
export function templateWorkflow(): Workflow {
  return kette('LV aus Vorlage', ['lv'], []);
}

/* ---------- engine state between Spuren ---------- */

/**
 * Clear what the engine holds outside the project before a Spur is filled.
 *
 * `useStack.openTrack` loads the Spur's project; the list table, the model,
 * the door list and the notes of the Spur left behind would otherwise feed the
 * next Spur's chain. (The same reset both apps do in `resetExtras`.)
 */
export function sourcesClear(): void {
  const project = st().project;
  useStore.setState((s) => ({
    openings: project?.openings ?? [],
    doorFile: null,
    doorWarnings: [],
    fixtures: project?.fixtures ?? [],
    fixtureFile: null,
    fixtureWarnings: [],
    workStateList: null,
    workStateFans: null,
    notes: [],
    checkResult: null,
    runReport: null,
    updateState: null,
    exportState: null,
    bim: {
      ...s.bim,
      data: null,
      mapped: null,
      error: null,
      model: null,
      fileName: null,
      types: [],
      pickedType: null,
      fields: [],
      pickedFields: [],
      filters: [],
      includeUnclear: false,
      planStorey: null,
      planRoom: null,
    },
  }));
}

/**
 * Put a block into the open workflow, wired by `connectionProblem()` only. Returns its id. In the
 * LV track's graph it goes into the Workflow node of its kind, or into `node` (`blockInsertIn`).
 */
/** The „Liste“ of one Listenart (KA2), put in where it is missing; its instance id. */
export function listEnsure(listType: string): string {
  const r = listInsertIn(st().workflow, listType);
  if (r.workflow !== st().workflow) useStore.setState({ workflow: r.workflow });
  // The plain id, as `blockFileLoad` keys the files of a block.
  return r.instanceId;
}

export function blockEnsure(definition: string, node?: string): string {
  const r = blockInsertIn(st().workflow, definition, node ? { node } : {});
  if (r.workflow !== st().workflow) useStore.setState({ workflow: r.workflow });
  return r.instanceId;
}

/** Walk the chain and drop the store's toasts: a demo build is not the planner's click. */
async function calculate(): Promise<void> {
  await st().generateLv();
}

export function positionsNow(): number {
  return (st().project?.positions ?? []).filter((p) => !p.flags.isRemoved).length;
}

/* ---------- sources ---------- */

/** A room list through `importSourceFile`, then the chain. */
export async function roomListLoad(source: ExampleSource): Promise<string | null> {
  await st().importSourceFile(asFile(source));
  if (st().rooms.length === 0) return `${source.name}: keine Räume gelesen`;
  listEnsure('raeume');
  await calculate();
  return null;
}

/**
 * A list at IN, read by a „Liste“ of its Listenart, into „Listen → Positionen“ behind it (KA6), then
 * the chain. The block reads the Liste on its wire and names it, since other Listen may arrive too.
 */
export async function listLoad(source: ExampleSource, listType = 'tueren'): Promise<string | null> {
  const r = await st().inFileLoad('liste', { name: source.name, inhalt: source.bytes }, { instanceId: listEnsure(listType) });
  if (r.refused) return `${source.name}: ${r.refused}`;
  st().setBlockConfig(blockEnsure('list2lv'), { liste: source.name });
  await calculate();
  return null;
}

/**
 * Any list (KA6): at IN, read by a new „Liste“ of no Listenart, into „Listen → Positionen“ behind it,
 * which names it. Does not run the chain: the caller says `sourceLoaded` for `source`.
 */
export async function listToPositions(file: { name: string; inhalt: Uint8Array }) {
  const r = await st().inFileLoad('liste', file, { instanceId: listEnsure('andere') });
  if (!r.refused) st().setBlockConfig(blockEnsure('list2lv'), { liste: file.name });
  return r;
}

/**
 * A component list (B5.24): at IN, read by a „Liste“ of the Listenart „Bauteile“, into a Mengenfächer
 * behind it, which names it. Does not run the chain: the caller says `sourceLoaded` for `source`.
 */
export async function wallListToFan(file: { name: string; inhalt: Uint8Array }) {
  const r = await st().inFileLoad('liste', file, { instanceId: listEnsure('bauteile') });
  if (!r.refused) st().setBlockConfig(blockEnsure('mengenfaecher'), { liste: file.name });
  return r;
}

/** The fictional demo wall list (`demoWallList`) as a CSV file, the way a planner would load it. */
export function demoWallListFile(): { name: string; inhalt: Uint8Array } {
  const csv = [demoWallList.header, ...demoWallList.rows].map((row) => row.join(';')).join('\n');
  return { name: DEMO_WALL_FILE, inhalt: new TextEncoder().encode(`${csv}\n`) };
}

/** An IFC model: rooms through `readIfc` + `adoptBimRooms`, then the chain (loading alone does not run it). */
export async function modelRoomsLoad(source: ExampleSource): Promise<string | null> {
  await st().readIfc(textFrom(source), source.name);
  const bim = st().bim;
  if (bim.error) return `${source.name}: ${bim.error}`;
  if ((bim.mapped?.rooms.length ?? 0) === 0) return `${source.name}: keine Räume im Modell`;
  await st().adoptBimRooms();
  await calculate();
  return null;
}

/**
 * The doors of an IFC model as a list for „Listen → Positionen“: `readIfc`, the door
 * type with its proposed columns, `adoptElementList`, then the chain.
 */
export async function modelDoorsLoad(source: ExampleSource): Promise<string | null> {
  await st().readIfc(textFrom(source), source.name);
  const bim = st().bim;
  if (bim.error) return `${source.name}: ${bim.error}`;
  const type = bim.types.find((t) => /^ifcdoor$/i.test(t.type))?.type;
  if (!type) return `${source.name}: das Modell enthält keine Türen (IfcDoor)`;
  st().setBimType(type);
  st().setBimFields('vorschlag');
  const before = st().workflow;
  st().adoptElementList();
  if (st().workflow === before) return `${source.name}: Türliste aus dem Modell nicht übernommen`;
  await calculate();
  return null;
}

export { columnsProposal };

/** A door list into the Türliste block of a Flächen chain (relation quantities), then the chain. */
export async function doorListLoad(source: ExampleSource): Promise<string | null> {
  const r = await st().adoptDoorList(tableFrom(source), source.name, undefined, await standLoadOf(source.bytes));
  await calculate();
  return r.ok ? null : r.grund;
}

/** A fixture list into the Einbauten block, then the chain. */
export async function fixturesLoad(source: ExampleSource): Promise<string | null> {
  const r = await st().adoptFixtureList(tableFrom(source), source.name, undefined, await standLoadOf(source.bytes));
  await calculate();
  return r.ok ? null : r.grund;
}

/**
 * A GAEB file: as the LV (hand positions, an OZ already in the LV is not
 * taken twice) or as a template held by LV-Vergleich and Übernehmen.
 */
export async function gaebLoad(
  source: ExampleSource,
  as: GaebAs = 'lv',
): Promise<{ grund: string | null; hinweise: number }> {
  const r = await st().importGaebFile({ name: source.name, text: textFrom(source) }, as);
  return r.ok
    ? { grund: null, hinweise: r.meldungen?.length ?? 0 }
    : { grund: r.grund, hinweise: 0 };
}

/**
 * NE14: the plug of IN that holds the file `fileName` gets the Rolle `role`, through the store's action as the
 * planner sets it (`kitPlugs`). The reason when no IN holds the file on a plug or the store refuses.
 */
export function plugRoleSet(fileName: string, role: PlugRole): string | null {
  for (const { path, block } of allBlocks(st().workflow)) {
    if (block.definition !== INPUT_NODE_ID) continue;
    const index = readPlugs(block.config).findIndex((p) => p.source?.file === fileName);
    if (index >= 0) return st().kitPlugs(block.id, { op: 'role', index, role }, path);
  }
  return `„${fileName}“ liegt an keinem Stecker von IN.`;
}

/**
 * NE14: on the IN that holds `fileName`, the plug of the same Datenart that takes the cable from outside (the
 * LV a Workflow before hands in) gets the Rolle `role`. The reason when there is none.
 */
export function cablePlugRoleSet(fileName: string, role: PlugRole): string | null {
  for (const { path, block } of allBlocks(st().workflow)) {
    if (block.definition !== INPUT_NODE_ID) continue;
    const plugs = readPlugs(block.config);
    const kind = plugs.find((p) => p.source?.file === fileName)?.kind;
    if (!kind) continue;
    const index = plugs.findIndex((p) => p.kind === kind && !p.source);
    return index >= 0 ? st().kitPlugs(block.id, { op: 'role', index, role }, path) : `Neben „${fileName}“ nimmt kein Stecker ein Kabel.`;
  }
  return `„${fileName}“ liegt an keinem Stecker von IN.`;
}

/** A file into a block (added and wired when missing). Returns the instance id. */
export async function inBlock(
  definition: string,
  source: ExampleSource,
  options: { rolle?: string; ersetzen?: boolean; node?: string; instanceId?: string } = {},
): Promise<string> {
  const instanceId = options.instanceId ?? (options.node ? blockEnsure(definition, options.node) : undefined);
  return st().blockFileLoad(
    definition,
    {
      name: source.name,
      inhalt: source.bytes,
      ...(options.rolle ? { rolle: options.rolle } : {}),
    },
    {
      ...(options.ersetzen === undefined ? {} : { replace: options.ersetzen }),
      ...(instanceId ? { instanceId } : {}),
    },
  );
}
