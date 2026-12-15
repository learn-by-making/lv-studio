/**
 * The shared actions behind the project pages: sources, rules, mappings,
 * the check, the export, blocks and workflow files. They were one copy per layout and had
 * drifted apart; here they are one.
 *
 * What a layout does *around* an action — its toast, its recalculation, making a project when
 * none is open, asking what a dropped table is — it hands in as `MotorServices`. The layout
 * registers them when it loads (`setMotor`), and the `DesignFrame` of the layout on
 * screen registers them again, so in the one app with two layouts the visible one answers.
 */
import {
  blockFileSource,
  demoWallListFile,
  fileRouteOf,
  gaebImportAs,
  graphLockProblem,
  jsonRouteOf,
  listMappingOf,
  listTableOf,
  listToPositions,
  lvCreationOf,
  lvStaleOf,
  type SourceKind,
  type StandStep,
  sourceLoaded,
  standLoadOf,
  tableKindOf,
  useStack,
  useStore,
  wallListToFan,
} from '@lv-studio/app-state';
import type { SourceRef } from '@lv-studio/lv-model';
import { appendLog } from '@lv-studio/core';
import {
  DEMO_DOOR_FILE,
  DEMO_DOOR_MAPPING,
  DEMO_FIXTURE_FILE,
  DEMO_FIXTURE_MAPPING,
  demoDoorTable,
  demoFixtureTable,
  type MeasureKey,
  type RuleKey,
} from '@lv-studio/flaechen';
import { type ColumnMapping, ownInsteadOfOffice, fmt, type SourceTable } from '@lv-studio/lv-model';
import { addBlock, blockById, hasBlock, connect, connectionProblem, freeWorkflowName, innerWorkflow, workflowAtPath, changeWorkflowAtPath, instanceLabel, isAiBlock, AI_PROFILES, type PortKind, readConnections, retiredRefusal, type Workflow, readWorkflow, inPreparation, isBuilt, INPUT_NODE_ID, removeBlock, removeWorkflowNodeProblem, WORKFLOW_NODE_ID } from '@lv-studio/workflow';
import { TEXTS_MOTOR as T } from './texts-motor.js';

export type ExportFormat = 'x83' | 'x81' | 'x82' | 'pdf' | 'pdfp' | 'csv' | 'log';
export type { SourceKind };

/** What a layout does around a shared action. */
export interface MotorServices {
  /** A short message (the layout's toast). */
  reportMessage: (text: string) => void;
  /** Walk the chain again (the layout's `regen`). */
  recalculate: () => Promise<void>;
  /** No LV without a project: make one when none is open. */
  projectEnsure: () => void;
  /** Open a `.lvstudio` (or older `.lvprojekt`) or a `.gbn`. */
  openProjectFile: (file: File) => Promise<void>;
  /** A source changed the LV outside `recalculate` (Reiter hands it on as a new revision). */
  lvChanged: () => void;
  /** A table nobody can place: ask „Was soll daraus werden?" (`null` closes the question). */
  fileQuestions: (file: File | null) => void;
}

let services: MotorServices | null = null;

export function setMotor(d: MotorServices): void {
  services = d;
}

function d(): MotorServices {
  if (!services) throw new Error('Motor ohne Dienste: das Layout muss setzeMotor aufrufen.');
  return services;
}

const st = () => useStore.getState();
const now = () => new Date().toISOString();

/* ---------- list sources the store only knows as demos ---------- */

export interface ListSource {
  table: SourceTable;
  mapping: ColumnMapping[];
  file: string;
}

type Lists = Partial<Record<'tuerliste' | 'einbauten', ListSource>>;

/** Door and fixture lists read from a real file, with their mapping (for the mapping table). */
export const useLists = (() => {
  let state: Lists = {};
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const l of listeners) l();
  };
  return {
    get: () => state,
    set(kind: 'tuerliste' | 'einbauten', source: ListSource | undefined) {
      state = { ...state, [kind]: source };
      tell();
    },
    reset() {
      state = {};
      tell();
    },
    replace(next: Lists) {
      state = { ...next };
      tell();
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
})();

/* ---------- log, toasts ---------- */

export function log(kind: 'edit' | 'import' | 'mapping' | 'reset', text: string): void {
  const project = st().project;
  if (!project) return;
  useStore.setState({ project: { ...project, log: appendLog(project.log, kind, text, now()) } });
}

/**
 * The store's „LV erzeugt" toast after a recalculation the planner did not start is noise. A loaded
 * input does not recalculate: the LV can be „nicht aktuell“ until the planner updates.
 */
export function quiet(): void {
  useStore.setState((s) => ({ toasts: s.toasts.filter((t) => t.title !== 'LV erzeugt') }));
}

/* ---------- loading an input ---------- */

/**
 * An input was loaded: the blocks that read it show the new data, everything behind them reads
 * „nicht aktuell“, the LV stays (`sourceLoaded`). A load that changed nothing (the same content as
 * the active Stand) runs nothing.
 */
export async function inputLoaded(source: SourceRef): Promise<void> {
  if (st().lastStand?.outcome === 'same' && st().lastStand?.source.kind === source.kind) return;
  await sourceLoaded(source);
  quiet();
}

type BlockFileArgs = Parameters<ReturnType<typeof useStore.getState>['blockFileLoad']>;

/** A file was put into block `instanceId` (`blockFileLoad`): `sourceLoaded` for it, unless the content was the same. */
export async function blockFileLoaded(definition: string, instanceId: string, fileName: string): Promise<void> {
  if (st().lastStand?.outcome === 'same') return;
  await sourceLoaded(blockFileSource(definition, instanceId, fileName));
  quiet();
}

/** A file into its block (`blockFileLoad`), then `blockFileLoaded`. Returns the block's id. */
export async function loadIntoBlock(definition: string, file: BlockFileArgs[1], options?: BlockFileArgs[2]): Promise<string> {
  const id = await st().blockFileLoad(definition, file, options);
  await blockFileLoaded(definition, id, file.name);
  return id;
}

/**
 * KA3: a file for a block, loaded at IN: into the Ablage, onto a plug of the IN on the block's level
 * and wired into the block (`inFileLoad`); a block without that way holds it as before. Then only
 * the blocks that read it run (`sourceLoaded`). Returns the block's id, and the German sentence when
 * a block that reads from IN got a file IN does not read.
 */
export async function loadForBlock(
  definition: string,
  file: BlockFileArgs[1],
  options?: { instanceId?: string; replace?: boolean },
): Promise<{ id: string; refused?: string }> {
  const r = await st().inFileLoad(definition, file, options);
  if (r.refused) return { id: r.instanceId, refused: r.refused };
  if (st().lastStand?.outcome !== 'same') {
    await sourceLoaded(r.source);
    quiet();
  }
  return { id: r.instanceId };
}

/** KA3: a file loaded at IN itself (its node window): into the Ablage on a plug of its own. */
export async function loadAtIn(path: readonly string[], inId: string, file: BlockFileArgs[1]): Promise<string | null> {
  const reason = await st().inFileAdd(path, inId, file);
  if (reason) return reason;
  if (st().lastStand?.outcome !== 'same') {
    await sourceLoaded(blockFileSource(INPUT_NODE_ID, inId, file.name));
    quiet();
  }
  return null;
}

/* ---------- blocks ---------- */

export function workflowHas(definition: string): boolean {
  return hasBlock(st().workflow, definition);
}

/** Put a block into the chain, wired where it belongs (the store decides where). */
export function ensureBlock(definition: string): void {
  if (!workflowHas(definition)) st().addBlockToWorkflow(definition);
}

/** A block from the catalogue; a planned one is refused with its reason (an AI preview may be placed). */
export async function addBlockNow(definition: string, options?: { level?: boolean }): Promise<string | null> {
  const def = blockById(definition);
  if (!def) return null;
  const locked = graphLockProblem();
  if (locked) return locked;
  const aiPreview = isAiBlock(definition) && AI_PROFILES[definition].stage === 'vorschau';
  if (!isBuilt(def) && !aiPreview) return T.plannedRefuse(def.name, def.description);
  // „In Vorbereitung“: built, but not in the Beta — a held one keeps running, a new one is not added.
  if (!aiPreview && inPreparation(def)) return T.preparingRefuse(def.name);
  // A retired block is not added anew; the reason is the catalogue's.
  const retired = retiredRefusal(def);
  if (retired) return retired;
  // `ebene`: the Baukasten's own catalogue adds on the level it shows; a page adds on top.
  const refused = st().addBlockToWorkflow(definition, options);
  if (refused) return refused;
  log('edit', T.log.block(T.added(def.name)));
  await d().recalculate();
  return null;
}

/**
 * A block from the create dialog, wired to the end the dialog was opened from: behind
 * the output `von` or in front of the input `nach`. Refused with the reason when the wire would not
 * fit — the same rule as everywhere (`connectionProblem`).
 */
export async function attachBlock(definition: string, port: { from?: string; to?: string; port?: PortKind } = {}, at?: { x: number; y: number }): Promise<string | null> {
  const def = blockById(definition);
  if (!def) return null;
  const locked = graphLockProblem();
  if (locked) return locked;
  const aiPreview = isAiBlock(definition) && AI_PROFILES[definition].stage === 'vorschau';
  if (!isBuilt(def) && !aiPreview) return T.plannedRefuse(def.name, def.description);
  if (!aiPreview && inPreparation(def)) return T.preparingRefuse(def.name);
  const retired = retiredRefusal(def);
  if (retired) return retired;
  // On the level the Baukasten shows.
  const path = st().kitPath;
  // An IN placed by hand starts with one free plug (as in an empty Workflow): its first cable or file gives the kind.
  const r = addBlock(workflowAtPath(st().workflow, path), definition, definition === INPUT_NODE_ID ? { plugs: [{}] } : {});
  let next = r.workflow;
  for (const [a, b] of [port.from ? [port.from, r.instance.id] : null, port.to ? [r.instance.id, port.to] : null].filter((x): x is string[] => x !== null)) {
    const problem = connectionProblem(next, a as string, b as string, port.port);
    if (problem !== null) return problem;
    next = connect(next, a as string, b as string, port.port);
  }
  useStore.setState({ workflow: changeWorkflowAtPath(st().workflow, path, () => next), selectedBlock: r.instance.id, dirty: true, saved: false });
  // Set onto the plane where it was let go („Baustein hinzufügen“, dragged, NF2).
  if (at) st().nodeMove(r.instance.id, at);
  const neighbour = next.blocks.find((x) => x.id === (port.from ?? port.to));
  log('edit', T.log.block(neighbour ? T.attached(def.name, instanceLabel(neighbour)) : T.added(def.name)));
  await d().recalculate();
  return null;
}

/**
 * „Workflow“ from „Baustein hinzufügen“ on the level of the Workflows (NF2): an empty Workflow of its own (IN and OUT
 * inside, nothing wired outside) with a free name, through the one way the plus takes too (`workflowAddEmpty`), so it
 * gets its tab like any Workflow; set where it was let go (`at`). The reason when refused, else null.
 */
export async function addOwnWorkflow(at?: { x: number; y: number }): Promise<string | null> {
  const name = freeWorkflowName(st().workflow, T.ownWorkflow);
  const r = useStack.getState().workflowAddEmpty(name);
  if (!r.ok) return r.reason;
  if (at) st().nodeMove(r.id, at);
  log('edit', T.log.block(T.added(name)));
  await d().recalculate();
  return null;
}

/**
 * Wiring, removing and renaming on the level the Baukasten shows, for the shared graph.
 * Whether a wire fits is `connectionProblem()`'s answer; refused, nothing changes.
 */
export async function connectWire(from: string, to: string, port?: PortKind): Promise<string | null> {
  const level = workflowAtPath(st().workflow, st().kitPath);
  const problem = graphLockProblem() ?? connectionProblem(level, from, to, port);
  if (problem !== null) return problem;
  const a = level.blocks.find((b) => b.id === from);
  const b = level.blocks.find((x) => x.id === to);
  st().startConnection(from);
  st().finishConnection(to, port);
  if (a && b) log('edit', T.log.block(T.connected(instanceLabel(a), instanceLabel(b))));
  await d().recalculate();
  return null;
}

export async function detachWire(from: string, to: string, port?: PortKind): Promise<void> {
  const locked = graphLockProblem();
  if (locked) return d().reportMessage(locked);
  const level = workflowAtPath(st().workflow, st().kitPath);
  const a = level.blocks.find((b) => b.id === from);
  const b = level.blocks.find((x) => x.id === to);
  st().disconnectBlocks(from, to, port);
  if (a && b) log('edit', T.log.block(T.solved(instanceLabel(a), instanceLabel(b))));
  await d().recalculate();
}

export async function removeNode(id: string): Promise<void> {
  // The lock, and for a Workflow on the top level what its tab's cross asks (the only LV stays).
  const problem = removeNodesProblem([id]);
  if (problem) return d().reportMessage(problem);
  const block = workflowAtPath(st().workflow, st().kitPath).blocks.find((b) => b.id === id);
  if (!block) return;
  st().removeBlockFromWorkflow(id);
  log('edit', T.log.block(T.removed(instanceLabel(block))));
  await d().recalculate();
}

/**
 * Why the blocks `ids` of the Baukasten's level may not be deleted together now, in German, or null: the graph's
 * lock; then, on the top level, each Workflow among them as its tab's cross asks (`removeWorkflowNodeProblem`, the
 * one authority), one after the other, so the Workflow with the last LV never goes along with the others.
 */
export function removeNodesProblem(ids: readonly string[]): string | null {
  const locked = graphLockProblem();
  if (locked) return locked;
  if (st().kitPath.length > 0) return null;
  let root = st().workflow;
  for (const id of ids) {
    if (root.blocks.find((b) => b.id === id)?.definition !== WORKFLOW_NODE_ID) continue;
    const problem = removeWorkflowNodeProblem(root, id);
    if (problem) return problem;
    root = removeBlock(root, id);
  }
  return null;
}

/**
 * Delete the blocks `ids` of the Baukasten's level at once, with their wires (the Entf key, „Löschen“ for
 * several): each as `removeNode` does, one run after. The reason when refused (`removeNodesProblem`), else null.
 * A Workflow that went was the open tab: no tab is open then, as after its cross (`removeWorkflow`).
 */
export async function removeNodes(ids: readonly string[]): Promise<string | null> {
  const problem = removeNodesProblem(ids);
  if (problem) return problem;
  const level = workflowAtPath(st().workflow, st().kitPath);
  const blocks = ids.flatMap((id) => level.blocks.filter((b) => b.id === id));
  if (blocks.length === 0) return null;
  for (const block of blocks) {
    st().removeBlockFromWorkflow(block.id);
    log('edit', T.log.block(T.removed(instanceLabel(block))));
  }
  const open = useStack.getState().activeNode;
  if (st().kitPath.length === 0 && blocks.some((b) => b.id === open)) useStack.setState({ activeNode: null });
  await d().recalculate();
  return null;
}

/** A node's own name (`label`); empty gives back the block's name. Nothing runs again. */
export function renameNode(id: string, name: string): void {
  const path = st().kitPath;
  const block = workflowAtPath(st().workflow, path).blocks.find((b) => b.id === id);
  if (!block) return;
  const old = instanceLabel(block);
  const fresh = name.trim();
  if ((block.label ?? '') === fresh || (!block.label && fresh === old)) return;
  const workflow = changeWorkflowAtPath(st().workflow, path, (w) => ({
    ...w,
    blocks: w.blocks.map((b) => {
      if (b.id !== id) return b;
      const { label: _, ...rest } = b;
      return fresh ? { ...rest, label: fresh } : rest;
    }),
  }));
  useStore.setState({ workflow, dirty: true, saved: false });
  const now = workflowAtPath(workflow, path).blocks.find((b) => b.id === id);
  log('edit', T.log.block(T.renamed(old, now ? instanceLabel(now) : fresh)));
}

/**
 * The workflow as a file of its own. Version 2 carries where the nodes sit and the
 * workflows inside Workflow nodes; a version 1 file is read the same way and has neither.
 */
export function workflowFile(): string {
  return JSON.stringify({ format: 'lvstudio-workflow', version: 2, workflow: st().workflow }, null, 2);
}

/** Every catalogue id a workflow uses, inside Workflow nodes too. */
function allDefinitions(w: Workflow): string[] {
  return w.blocks.flatMap((b) => {
    const inside = innerWorkflow(b);
    return [b.definition, ...(inside ? allDefinitions(inside) : [])];
  });
}

/** Read a workflow file. Every connection is rebuilt through `connectionProblem()`; a refused one is named. */
export async function loadWorkflowFile(text: string): Promise<string | null> {
  let wf: Workflow;
  try {
    const j = ownInsteadOfOffice(JSON.parse(text)) as { format?: string; workflow?: Workflow };
    if (j.format !== 'lvstudio-workflow' || !j.workflow || !Array.isArray(j.workflow.blocks)) return T.notWorkflow;
    wf = j.workflow;
  } catch (error) {
    return error instanceof Error ? error.message : T.notWorkflow;
  }
  const unknown = [...new Set(allDefinitions(wf).filter((id) => !blockById(id)))];
  if (unknown.length) return T.unknownBlocks(unknown.join(', '));
  // Inner workflows and positions are read as a project reads them; the top-level wires are rebuilt below.
  const read = readWorkflow({ ...wf, connections: wf.connections ?? [] });
  let next: Workflow = {
    id: st().workflow.id,
    name: wf.name ?? 'Workflow',
    blocks: read.blocks,
    connections: [],
    ...(read.positions ? { positions: read.positions } : {}),
  };
  const dropped: string[] = [];
  // A file whose wires carry no ports: each becomes one wire per kind both share.
  for (const c of readConnections(wf.blocks, wf.connections ?? [])) {
    const problem = connectionProblem(next, c.from, c.to, c.fromPort);
    if (problem === null) next = connect(next, c.from, c.to, c.fromPort);
    else dropped.push(problem);
  }
  d().projectEnsure();
  useStore.setState({ workflow: next, dirty: true, saved: false });
  log('edit', T.log.block(T.presetLoaded(next.name)));
  await d().recalculate();
  return dropped.length ? T.droppedLeft(dropped.join(' · ')) : null;
}

/* ---------- rules, units, mappings, the check ---------- */

export async function setRule(key: RuleKey, value: number | null): Promise<void> {
  const rule = st().settings.rules[key];
  st().setRuleValue(key, value);
  log('edit', T.log.rule(rule.label, value == null ? T.empty : `${fmt(value)} ${rule.unit}`));
  await d().recalculate();
}

export function confirmRule(key: RuleKey): void {
  const rule = st().settings.rules[key];
  st().confirmRule(key);
  log('edit', T.log.ruleConfirmed(rule.label));
}

export function confirmAllRules(): void {
  st().confirmAllRules();
  log('edit', T.log.rulesConfirmed);
}

export function confirmCheckRule(key: string): void {
  const rules = st().checkRules;
  const rule = rules[key as keyof typeof rules];
  if (!rule || rule.value == null) return;
  useStore.setState({ checkRules: { ...rules, [key]: { ...rule, confirmed: true } }, dirty: true, saved: false });
  log('edit', T.log.ruleConfirmed(rule.label));
}

export async function setCheckRule(key: Parameters<ReturnType<typeof st>['setCheckRule']>[0], value: number | null): Promise<void> {
  st().setCheckRule(key, value);
  await d().recalculate();
}

export async function setUnit(key: string, measure: MeasureKey): Promise<void> {
  st().setUnit(key, measure);
  await d().recalculate();
}

/** One column to one field; a field already taken elsewhere is freed, never doubled. */
function reattach(mapping: readonly ColumnMapping[], column: string, field: string): ColumnMapping[] {
  return mapping.map((m) =>
    m.column === column
      ? { ...m, field, confidence: 'manual' as const }
      : m.field === field && field !== ''
        ? { ...m, field: '', confidence: 'none' as const }
        : m,
  );
}

export async function setRoomMapping(column: string, field: string): Promise<void> {
  const project = st().project;
  if (!project) return;
  st().setMapping(reattach(project.mapping, column, field));
  log('mapping', T.log.mapping(column, field || '—'));
  // The same file read another way: an input changed.
  await sourceLoaded({ kind: 'raumliste' });
  quiet();
}

export function confirmRoomMapping(column: string): void {
  const project = st().project;
  if (!project) return;
  const entry = project.mapping.find((m) => m.column === column);
  if (!entry) return;
  st().setMapping(project.mapping.map((m) => (m.column === column ? { ...m, confidence: 'manual' as const } : m)));
  log('mapping', T.log.mapping(column, entry.field || '—'));
}

export async function runCheck(): Promise<void> {
  await st().runCheckNow();
}

/* ---------- sources ---------- */

/**
 * A door list into the Türliste block: the store's `adoptDoorList` (logged, then the chain). `step`
 * is its Stand's: the file's checksum when it was read from a file, `remap` for another mapping.
 * A file with the active Stand's content changes nothing, and the message line says so.
 */
async function applyDoors(source: ListSource, step?: StandStep): Promise<void> {
  const r = await st().adoptDoorList(source.table, source.file, source.mapping, step);
  quiet();
  if (st().lastStand?.outcome === 'same' && r.ok) {
    d().reportMessage(r.text);
    return;
  }
  useLists.set('tuerliste', source);
  if (!r.ok) d().reportMessage(r.grund);
}

/** A fixture list into the Einbauten block: the store's `adoptFixtureList`; `step` as for doors. */
async function applyFixtures(source: ListSource, step?: StandStep): Promise<void> {
  const r = await st().adoptFixtureList(source.table, source.file, source.mapping, step);
  quiet();
  if (st().lastStand?.outcome === 'same' && r.ok) {
    d().reportMessage(r.text);
    return;
  }
  useLists.set('einbauten', source);
  if (!r.ok) d().reportMessage(r.grund);
}

export async function loadDemoDoors(): Promise<void> {
  await applyDoors({ table: demoDoorTable, mapping: DEMO_DOOR_MAPPING, file: DEMO_DOOR_FILE });
}

export async function loadDemoFixtures(): Promise<void> {
  await applyFixtures({ table: demoFixtureTable, mapping: DEMO_FIXTURE_MAPPING, file: DEMO_FIXTURE_FILE });
}

export async function setListColumn(kind: 'tuerliste' | 'einbauten', column: string, field: string): Promise<void> {
  const source = useLists.get()[kind];
  if (!source) return;
  const mapping = reattach(source.mapping, column, field);
  log('mapping', T.log.mapping(column, field || '—'));
  // The same file read with another mapping: the active Stand's mapping changes, no new Stand.
  if (kind === 'tuerliste') await applyDoors({ ...source, mapping }, { kind: 'remap' });
  else await applyFixtures({ ...source, mapping }, { kind: 'remap' });
}

export async function loadDemoIfc(): Promise<void> {
  d().projectEnsure();
  await st().loadDemoIfc();
  // `adoptBimRooms` refreshes the blocks that read the model; the rest is „nicht aktuell“.
  await st().adoptBimRooms();
  quiet();
}

/** The fictional second revision of the demo room list; the store snapshots the source values itself. */
export function loadDemoUpdate(): void {
  st().loadUpdateSource();
  st().applyUpdateNow();
}

/**
 * The message after a load says what the line above the LV says: „aktuell“ only when the main
 * LV is, „muss neu gerechnet werden“ while it is „nicht aktuell“, „LV erzeugen“ while there is none.
 */
function loadedMessage(name: string, as: string): string {
  const s = useStore.getState();
  if (!lvCreationOf(s).exists) return T.filledNoLv(name, as);
  return lvStaleOf(s).stale ? T.filledStale(name, as) : T.filled(name, as);
}

/**
 * „Andere Liste“ (KA6): the table at IN, read by a „Liste“, into „Listen → Positionen“ behind it
 * (`listToPositions`); only the blocks that read it run.
 */
export async function importList(file: File): Promise<void> {
  d().projectEnsure();
  const r = await listToPositions({ name: file.name, inhalt: new Uint8Array(await file.arrayBuffer()) });
  if (r.refused) {
    d().reportMessage(`${file.name}: ${r.refused}`);
    return;
  }
  if (st().lastStand?.outcome !== 'same') {
    await sourceLoaded(r.source);
    quiet();
  }
  d().reportMessage(loadedMessage(file.name, T.kind.list));
}

/**
 * The demo wall list (B5.24): at IN, read by a „Liste“ of the Listenart „Bauteile“, into the
 * Mengenfächer behind it (`wallListToFan`); only the blocks that read it run.
 */
export async function importDemoWallList(): Promise<void> {
  d().projectEnsure();
  const file = demoWallListFile();
  const r = await wallListToFan(file);
  if (r.refused) {
    d().reportMessage(`${file.name}: ${r.refused}`);
    return;
  }
  if (st().lastStand?.outcome !== 'same') {
    await sourceLoaded(r.source);
    quiet();
  }
  d().reportMessage(loadedMessage(file.name, T.kind.wallList));
}

/**
 * A file dropped anywhere or picked: recognise it, fill the input it belongs to, and say which.
 * A table nobody can place is the first room list of an empty project; once there are rooms,
 * the layout asks „Was soll daraus werden?".
 */
export async function importFile(file: File, as?: SourceKind): Promise<void> {
  const m = d();
  m.fileQuestions(null);

  const route = fileRouteOf(file.name, as);
  if (route === 'project') return m.openProjectFile(file);
  if (route === 'json') {
    const text = await file.text();
    const json = jsonRouteOf(text);
    if (json === 'ruleset') {
      await st().importRuleSet(file);
      await m.recalculate();
      return;
    }
    if (json === 'workflow') {
      m.reportMessage((await loadWorkflowFile(text)) ?? T.workflowLoaded);
      return;
    }
    return m.openProjectFile(file);
  }
  if (route === 'bim') {
    // Read once: the text is what is read, the bytes are what the project folder keeps.
    const bytes = new Uint8Array(await file.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    m.projectEnsure();
    await st().readIfc(text, file.name, { bytes });
    // `adoptBimRooms` refreshes the blocks that read the model; the rest is „nicht aktuell“.
    if ((st().bim.mapped?.rooms.length ?? 0) > 0) await st().adoptBimRooms();
    quiet();
    m.reportMessage(loadedMessage(file.name, T.kind.bim));
    return;
  }
  if (route === 'gaeb') {
    m.projectEnsure();
    const r = await st().importGaebFile(file, gaebImportAs(st().project?.positions.length ?? 0));
    if (r.ok) {
      m.reportMessage(r.text);
      for (const x of r.meldungen ?? []) m.reportMessage(x);
    } else m.reportMessage(r.grund);
    await m.recalculate();
    return;
  }
  if (route === 'unknown') {
    m.reportMessage(T.unknown(file.name));
    return;
  }

  const kind = tableKindOf(file.name, as, !!st().project && st().rooms.length > 0);
  if (kind === 'ask') {
    m.fileQuestions(file);
    return;
  }
  if (kind === 'liste') return importList(file);
  m.projectEnsure();
  if (kind === 'tuerliste' || kind === 'einbauten') {
    const table = listTableOf(file.name, new Uint8Array(await file.arrayBuffer()));
    const mapping = listMappingOf(kind, table.header);
    // The file's checksum and size for its Stand.
    const step = await standLoadOf(new Uint8Array(await file.arrayBuffer()));
    if (kind === 'tuerliste') await applyDoors({ table, mapping, file: file.name }, step);
    else await applyFixtures({ table, mapping, file: file.name }, step);
  } else {
    await st().importSourceFile(file);
    if (!st().project) return;
    // The „Liste“ of Räume that reads it is put in by the import itself (KA2).
    // The first room list of an empty project makes no LV either: „LV erzeugen“ does.
    await inputLoaded({ kind: 'raumliste' });
  }
  m.reportMessage(loadedMessage(file.name, T.kind[kind]));
}

/* ---------- export ---------- */

type ExportDetails = Parameters<ReturnType<typeof useStore.getState>['setExport']>[0];

export async function exportNow(
  format: ExportFormat,
  details: { purpose: ExportDetails['purpose']; recipient: string; allowMissingQuantity?: boolean; allowStale?: boolean },
): Promise<void> {
  if (format === 'log') {
    st().exportLog();
    return;
  }
  st().openExport();
  if (!st().exportState) {
    d().reportMessage(T.exportEmpty);
    return;
  }
  st().setExport({
    format: format === 'pdfp' ? 'pdf' : format,
    pdfPrices: format === 'pdfp',
    purpose: details.purpose,
    recipient: details.recipient,
    ...(details.allowMissingQuantity ? { allowMissingQuantity: true } : {}),
    // Asked once on the export page when the LV is not current; never kept.
    ...(details.allowStale ? { allowStale: true } : {}),
  });
  const r = await st().runExport();
  // A GAEB file with positions without quantity is refused: the reason names them.
  if (!r.ok) d().reportMessage(r.reason);
}
