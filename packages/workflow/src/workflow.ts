import { type BlockDefinition, type BlockId, blockById, blockEntry, PORT_KINDS, type PortKind } from './catalogue.js';
import { isBuilt } from './block-status.js';
import { names } from './families.js';
import { OUTPUT_NODE_ID, INPUT_NODE_ID, WORKFLOW_NODE_ID } from './nodes.js';
import { type Plug, hasPlugList, plugKinds, plugLabel, plugLabels, readPlugs } from './plug.js';
import { plugRoleProblem } from './plug-role.js';
import { outputKinds, inputKinds, sharedKinds, PORT_NAME } from './ports.js';
import type { SettingKey } from './setting-lock.js';

/**
 * A workflow: block instances and the connections between them.
 *
 * Instances, not definitions — the same block can appear twice (two room
 * lists, two checks) with different settings. The graph is kept acyclic and
 * type-checked here, so the editor can refuse a bad connection *with a reason*
 * instead of letting the planner build something that cannot run.
 */

export interface BlockInstance {
  /** Unique within the workflow. */
  id: string;
  /** Catalogue id. */
  definition: string;
  /** Overrides the definition name when the planner renames the instance. */
  label?: string;
  /** Block-specific settings; shape is the block's business. */
  config: Record<string, unknown>;
  /**
   * The format of the block's result files per output (`lv` → `x83`, a table → `csv` …),
   * outside `config`: choosing a format changes the download, not the run. Optional; without it the
   * defaults of `RESULT_FORMATS` (app-state) apply.
   */
  resultFormats?: Partial<Record<PortKind, string>>;
  /**
   * „aktualisieren aus“: the block passes its kept output (`frozenOutput`)
   * on instead of running. Outside `config`: freezing changes no setting, so no fingerprint.
   */
  frozen?: boolean;
  /** What a frozen block passes on: its output when it was frozen, as JSON (bytes in base64). */
  frozenOutput?: { at: string; json: string };
  /** A Prüfpunkt ◆ at the block's output: open until confirmed; a change before it reopens it. */
  checkpoint?: Checkpoint;
  /**
   * Schätzpreise the planner confirmed, on the Schätzpreise block, by position key.
   * A confirmation holds for the price it was given for: a run that proposes another price opens it
   * again. Outside `config`: confirming changes no run, so no fingerprint. Optional; older files lack it.
   */
  priceConfirmations?: Record<string, PriceConfirmation>;
  /**
   * The Schätzpreise in the LV of the last run, on the main LV: which position took
   * which estimate from which Schätzpreise block (plain id). Kept so the LV still shows them as
   * Schätzpreise after the file is opened again, before the next run. Outside `config`, optional.
   */
  estimateFills?: EstimateFill[];
  /**
   * The proposals of a Schätzpreise block's last run: its payload without `kind` and
   * `block`, kept so its page and the Preisauffächerung show them after the file is opened again,
   * before the next run. Outside `config`, optional; a run replaces it.
   */
  estimateProposals?: Record<string, unknown>;
  /**
   * The setting groups locked in the Baukasten: the window „Eigenschaften“ shows them read
   * only. Outside `config`: locking changes no run, so no fingerprint. Optional; older files lack it.
   * Read it through `isSettingLocked`/`lockedSettingsOf` (`setting-lock.ts`), never directly.
   */
  lockedSettings?: SettingKey[];
}

/** A Prüfpunkt: confirmed by whom and when, for the state of everything before it then (`basis`). */
export interface Checkpoint {
  confirmed?: { at: string; by: string; basis: string };
}

/** One confirmed Schätzpreis: the price confirmed, by whom and when. */
export interface PriceConfirmation {
  unitPrice: number;
  at: string;
  by: string;
}

/** One Schätzpreis in an LV: the position, its price and the Schätzpreise block it came from. */
export interface EstimateFill {
  positionKey: string;
  unitPrice: number;
  /** The Schätzpreise block's plain id (block ids are unique on every level). */
  block: string;
}

/**
 * A wire from one block's output to another block's input. The ports are named because
 * two blocks can share more than one kind — the BIM block gives rooms and an element list, the
 * surface trades take both — and each kind is its own wire, drawn and removed on its own. Wires
 * join only ports of the same kind, so `fromPort` and `toPort` are equal today; both are kept
 * because a Workflow node names its outer ports apart from the inner ones.
 */
export interface Connection {
  from: string;
  to: string;
  fromPort: PortKind;
  toPort: PortKind;
  /**
   * From an Eingang: the plug the wire leaves from, where that plug holds a file of the Ablage
   * (KA3). Such a wire carries only that file's data; a wire without it carries everything of its
   * kind that the Eingang hands on.
   */
  plug?: number;
}

/** A connection as an older file wrote it: without ports it carried every kind both sides share. */
export interface StoredConnection {
  from: string;
  to: string;
  fromPort?: string;
  toPort?: string;
  plug?: number;
}

/** Where a node sits on the Baukasten plane, in plane pixels from the top left. */
export interface NodePosition {
  x: number;
  y: number;
}

export interface Workflow {
  id: string;
  name: string;
  blocks: BlockInstance[];
  connections: Connection[];
  /**
   * Where the planner put each node, by instance id. Missing for a node nobody
   * moved: the layout places it. It travels with the workflow, so a project opens on another
   * computer as it was left.
   */
  positions?: Record<string, NodePosition>;
}

export function emptyWorkflow(name: string): Workflow {
  return { id: 'workflow', name, blocks: [], connections: [] };
}

export function instanceLabel(instance: BlockInstance): string {
  return instance.label ?? blockById(instance.definition)?.name ?? instance.definition;
}

/**
 * The definition of an instance, with the ports this instance has. For a catalogue block that is
 * its definition; a Workflow node and its Eingang and Ausgang take their ports from their
 * configuration, so every function that asks here — connecting, running, drawing — sees them.
 */
export function definitionOf(
  instance: BlockInstance,
  find: (id: string) => BlockDefinition | undefined = blockById,
): BlockDefinition | undefined {
  const def = find(instance.definition);
  return def ? withPortsOf(def, instance) : undefined;
}

/**
 * Whether a block on `workflow` misses its input wire: it takes something and nothing is wired into
 * it, so it shows „Eingang fehlt“ (⊗) before a run. Never a Workflow node: the engine runs a node
 * whatever its Eingang got (`run.ts`), so an Eingang with no wire is optional — „Positionen“ and
 * „Texte“ of a new project pass on what their own blocks make. Their inner blocks speak for
 * themselves.
 */
export function inputWireMissing(workflow: Workflow, block: BlockInstance): boolean {
  if (block.definition === WORKFLOW_NODE_ID) return false;
  const def = definitionOf(block);
  return !!def && def.inputs.length > 0 && !workflow.connections.some((c) => c.to === block.id);
}

/** The workflow inside a Workflow node, or `null` for any other block (or a broken one). */
export function innerWorkflow(instance: BlockInstance): Workflow | null {
  if (instance.definition !== WORKFLOW_NODE_ID) return null;
  const w = instance.config.workflow as Workflow | undefined;
  return w && Array.isArray(w.blocks) && Array.isArray(w.connections) ? w : null;
}

function withPortsOf(def: BlockDefinition, instance: BlockInstance): BlockDefinition {
  // Eingang and Ausgang show their plugs: the kinds of those that took one, with their names.
  if (def.id === INPUT_NODE_ID) {
    const plugs = readPlugs(instance.config);
    return { ...def, outputs: plugKinds(plugs), ...labelsOf('outputLabels', plugs) };
  }
  // An Ausgang placed by hand without a plug list keeps the definition's: every kind.
  if (def.id === OUTPUT_NODE_ID) {
    if (!hasPlugList(instance.config)) return def;
    const plugs = readPlugs(instance.config);
    return { ...def, inputs: plugKinds(plugs), ...labelsOf('inputLabels', plugs) };
  }
  if (def.id !== WORKFLOW_NODE_ID) return def;
  const inside = innerWorkflow(instance);
  if (!inside) return { ...def, inputs: [], outputs: [] };
  const from = (id: string) => inside.blocks.filter((b) => b.definition === id);
  // A plug that holds a file of the Ablage takes no cable from outside: the node does not offer it.
  const named = (id: string) => from(id).flatMap((b) => (hasPlugList(b.config) ? readPlugs(b.config).filter((p) => !p.source) : []));
  const kinds = (id: string) => [...new Set(from(id).flatMap((b) => boundaryKinds(inside, b)))];
  return {
    ...def,
    inputs: kinds(INPUT_NODE_ID),
    outputs: kinds(OUTPUT_NODE_ID),
    ...labelsOf('inputLabels', named(INPUT_NODE_ID)),
    ...labelsOf('outputLabels', named(OUTPUT_NODE_ID)),
  };
}

function labelsOf<K extends 'inputLabels' | 'outputLabels'>(key: K, plugs: readonly Plug[]): Partial<Record<K, Partial<Record<PortKind, string>>>> {
  const labels = plugLabels(plugs);
  return labels ? ({ [key]: labels } as Partial<Record<K, Partial<Record<PortKind, string>>>>) : {};
}

/**
 * The kinds an Eingang hands in or an Ausgang hands out: its plugs that took a kind, and for an
 * Ausgang placed by hand without a plug list the kinds of the wires that reach it.
 */
function boundaryKinds(wf: Workflow, b: BlockInstance): PortKind[] {
  if (b.definition === INPUT_NODE_ID) return plugKinds(readPlugs(b.config).filter((p) => !p.source));
  if (hasPlugList(b.config) || b.definition !== OUTPUT_NODE_ID) return plugKinds(readPlugs(b.config));
  return wf.connections.filter((c) => c.to === b.id).map((c) => c.toPort);
}

/**
 * What a workflow gives out: every kind that reaches one of its Ausgänge on this level,
 * empty without one. It is what the workflow will hand on as a node once it is laid into the
 * palette; a run collects the values themselves (`RunReport.workflowOutput`).
 */
export function workflowOutputKinds(workflow: Workflow): PortKind[] {
  return [
    ...new Set(
      workflow.blocks.filter((b) => b.definition === OUTPUT_NODE_ID).flatMap((b) => boundaryKinds(workflow, b)),
    ),
  ];
}

/** Next free instance id for a definition: `flaechengewerke`, `flaechengewerke-2`, … */
export function nextInstanceId(workflow: Workflow, definition: string): string {
  if (!workflow.blocks.some((block) => block.id === definition)) return definition;
  let n = 2;
  while (workflow.blocks.some((block) => block.id === `${definition}-${n}`)) n += 1;
  return `${definition}-${n}`;
}

export function addBlock(
  workflow: Workflow,
  definition: string,
  config: Record<string, unknown> = {},
): { workflow: Workflow; instance: BlockInstance } {
  const instance: BlockInstance = {
    id: nextInstanceId(workflow, definition),
    definition,
    config,
  };
  return {
    workflow: { ...workflow, blocks: [...workflow.blocks, instance] },
    instance,
  };
}

/** Remove a block, every connection that touched it, and its position. */
export function removeBlock(workflow: Workflow, instanceId: string): Workflow {
  const { [instanceId]: _, ...nodePositions } = workflow.positions ?? {};
  return {
    ...workflow,
    blocks: workflow.blocks.filter((block) => block.id !== instanceId),
    connections: workflow.connections.filter(
      (connection) => connection.from !== instanceId && connection.to !== instanceId,
    ),
    ...(workflow.positions ? { positions: nodePositions } : {}),
  };
}

/** Put a node at `pos` (never left of or above the plane). An unknown id changes nothing. */
export function setPosition(workflow: Workflow, instanceId: string, pos: NodePosition): Workflow {
  if (!workflow.blocks.some((b) => b.id === instanceId)) return workflow;
  const x = Math.max(0, Math.round(pos.x));
  const y = Math.max(0, Math.round(pos.y));
  return { ...workflow, positions: { ...workflow.positions, [instanceId]: { x, y } } };
}

/** Positions as a file wrote them: only finite numbers, only for blocks that are there. */
function readNodePositions(blocks: readonly BlockInstance[], bare: unknown): Record<string, NodePosition> | undefined {
  if (typeof bare !== 'object' || bare === null || Array.isArray(bare)) return undefined;
  const ids = new Set(blocks.map((b) => b.id));
  const out: Record<string, NodePosition> = {};
  for (const [id, p] of Object.entries(bare as Record<string, unknown>)) {
    const q = p as { x?: unknown; y?: unknown } | null;
    if (ids.has(id) && typeof q?.x === 'number' && typeof q.y === 'number' && Number.isFinite(q.x) && Number.isFinite(q.y)) {
      out[id] = { x: q.x, y: q.y };
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function definitionsOf(
  workflow: Workflow,
  from: string,
  to: string,
  find: (id: string) => BlockDefinition | undefined = blockById,
) {
  const source = workflow.blocks.find((block) => block.id === from);
  const target = workflow.blocks.find((block) => block.id === to);
  return {
    sourceDef: source ? definitionOf(source, find) : undefined,
    targetDef: target ? definitionOf(target, find) : undefined,
  };
}

/**
 * Is the wire there? From IN, a wire that names plug `plug` is one of its own (NE14: two offers are two
 * wires into the Preisspiegel): it is there when a wire from that plug, or one without a plug (it carries
 * every plug of its kind), is. Otherwise a wire of the kind between the two is the wire.
 */
function exists(workflow: Workflow, from: string, to: string, port: PortKind, plug?: number | null): boolean {
  return workflow.connections.some(
    (c) => c.from === from && c.to === to && c.fromPort === port && (plug === undefined || plug === null || c.plug === undefined || c.plug === plug),
  );
}

/**
 * The plug of the IN `source` a new wire of `kind` leaves from (NE14, as `plugOfNewWires` in app-state
 * gives it one): the first plug of that kind holding a file of the Ablage that no wire leaves yet, else
 * its plug of that kind without a file (a cable from outside), else none. Null for any other block.
 */
export function plugOfNewWire(workflow: Workflow, source: BlockInstance, kind: PortKind): number | null {
  if (source.definition !== INPUT_NODE_ID) return null;
  const plugs = readPlugs(source.config);
  const free = plugs.findIndex((p, i) => p.kind === kind && !!p.source && !workflow.connections.some((c) => c.from === source.id && c.plug === i));
  if (free >= 0) return free;
  const cable = plugs.findIndex((p) => p.kind === kind && !p.source);
  return cable >= 0 ? cable : null;
}

/** The plugs of IN a wire carries: the one it names, else every plug of its kind. Empty from any other block. */
export function plugsOfWire(workflow: Workflow, connection: Connection): number[] {
  const source = workflow.blocks.find((b) => b.id === connection.from);
  if (source?.definition !== INPUT_NODE_ID) return [];
  if (connection.plug !== undefined) return [connection.plug];
  return readPlugs(source.config).flatMap((p, i) => (p.kind === connection.fromPort ? [i] : []));
}

/**
 * Why the plugs `plugs` of the IN `source` do not fit the input `kind` of `targetDef` by their Rolle (NE14):
 * the input asks for one (`inputRoles`) and a plug has another, or none where one is required. Null: fits,
 * or nothing is asked, or the wire does not come from IN.
 */
function roleProblem(source: BlockInstance, targetDef: BlockDefinition, kind: PortKind, plugs: readonly number[]): string | null {
  if (source.definition !== INPUT_NODE_ID) return null;
  const asked = targetDef.inputRoles?.[kind];
  if (!asked) return null;
  const all = readPlugs(source.config);
  for (const i of plugs) {
    const p = all[i];
    if (!p) continue;
    const problem = plugRoleProblem(asked, p.role ?? null, plugLabel(p) ?? PORT_NAME[kind], targetDef.name, PORT_NAME[kind]);
    if (problem) return problem;
  }
  return null;
}

/**
 * Why a connection cannot be made, in the planner's words. `null` means it can.
 *
 * With `port`, the question is about that one wire. Without, about the two blocks: it can be made
 * while at least one kind both share is not wired yet, and `connect()` then wires each of them.
 */
export function connectionProblem(
  workflow: Workflow,
  from: string,
  to: string,
  port?: PortKind,
  /** From IN: the plug the wire leaves from; without it the plug a new wire takes (`plugOfNewWire`). */
  plug?: number,
): string | null {
  if (from === to) return 'Ein Baustein kann nicht mit sich selbst verbunden werden.';

  const source = workflow.blocks.find((block) => block.id === from);
  const target = workflow.blocks.find((block) => block.id === to);
  if (!source || !target) return 'Baustein nicht im Workflow.';

  const sourceDef = definitionOf(source);
  const targetDef = definitionOf(target);
  if (!sourceDef || !targetDef) return 'Baustein ist im Baukasten nicht bekannt.';

  const outbound = outputKinds(sourceDef);
  const inbound = inputKinds(targetDef);
  if (port !== undefined) {
    if (!outbound.includes(port)) return `„${sourceDef.name}“ hat keinen Ausgang ${PORT_NAME[port]}.`;
    if (!inbound.includes(port)) {
      return inbound.length === 0
        ? `„${targetDef.name}“ nimmt nichts entgegen.`
        : `„${targetDef.name}“ nimmt ${PORT_NAME[port]} nicht entgegen, sondern ${names(inbound)}.`;
    }
    const at = source.definition === INPUT_NODE_ID ? (plug ?? plugOfNewWire(workflow, source, port)) : null;
    if (exists(workflow, from, to, port, at)) return 'Diese Verbindung besteht bereits.';
    // NE14: the Rolle of IN's plug, where the input asks for one.
    const role = roleProblem(source, targetDef, port, at === null ? [] : [at]);
    if (role) return role;
  } else {
    const shared = sharedKinds(sourceDef, targetDef);
    if (shared.length === 0) {
      if (outbound.length === 0) {
        return `„${sourceDef.name}“ gibt nichts weiter.`;
      }
      if (inbound.length === 0) {
        return `„${targetDef.name}“ nimmt nichts entgegen.`;
      }
      return `„${sourceDef.name}“ liefert ${names(outbound)}, „${targetDef.name}“ erwartet ${names(inbound)}.`;
    }
    const atOf = (kind: PortKind) => (source.definition === INPUT_NODE_ID ? (plug ?? plugOfNewWire(workflow, source, kind)) : null);
    const open = shared.filter((kind) => !exists(workflow, from, to, kind, atOf(kind)));
    if (open.length === 0) {
      return 'Diese Verbindung besteht bereits.';
    }
    for (const kind of open) {
      const at = atOf(kind);
      const role = roleProblem(source, targetDef, kind, at === null ? [] : [at]);
      if (role) return role;
    }
  }

  if (wouldCycle(workflow, from, to)) {
    return 'Das ergäbe einen Kreis: der Workflow läuft von Quelle zu Ergebnis.';
  }

  return null;
}

/** Does adding from → to close a loop? Walks forward from `to`. */
function wouldCycle(workflow: Workflow, from: string, to: string): boolean {
  const seen = new Set<string>();
  const stack = [to];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    if (current === from) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const connection of workflow.connections) {
      if (connection.from === current) stack.push(connection.to);
    }
  }
  return false;
}

/**
 * Wire `from` into `to`: with `port` that one kind, without every kind both share that is not
 * wired yet — one connection each. A refused wire leaves the workflow unchanged.
 */
export function connect(workflow: Workflow, from: string, to: string, port?: PortKind, plug?: number): Workflow {
  if (connectionProblem(workflow, from, to, port, plug) !== null) return workflow;
  const { sourceDef, targetDef } = definitionsOf(workflow, from, to);
  if (!sourceDef || !targetDef) return workflow;
  const source = workflow.blocks.find((b) => b.id === from);
  const kinds = port !== undefined ? [port] : sharedKinds(sourceDef, targetDef);
  const fresh = kinds.flatMap((kind): Connection[] => {
    if (plug !== undefined) return exists(workflow, from, to, kind, plug) ? [] : [{ from, to, fromPort: kind, toPort: kind, plug }];
    if (!exists(workflow, from, to, kind)) return [{ from, to, fromPort: kind, toPort: kind }];
    // From IN a second wire of the kind into the same block leaves from the next plug that holds a file (NE14).
    const at = source ? plugOfNewWire(workflow, source, kind) : null;
    const file = at !== null && source ? readPlugs(source.config)[at]?.source : undefined;
    return file && at !== null && !exists(workflow, from, to, kind, at) ? [{ from, to, fromPort: kind, toPort: kind, plug: at }] : [];
  });
  return { ...workflow, connections: [...workflow.connections, ...fresh] };
}

/** Remove the wire of one kind, or without `port` every wire between the two blocks. */
export function disconnect(
  workflow: Workflow,
  from: string,
  to: string,
  port?: PortKind,
): Workflow {
  return {
    ...workflow,
    connections: workflow.connections.filter(
      (c) => !(c.from === from && c.to === to && (port === undefined || c.fromPort === port)),
    ),
  };
}

/** Why a wire that exists does not fit (any more), or `null`. An older file can hold one. */
export function wireProblem(workflow: Workflow, connection: Connection): string | null {
  const { sourceDef, targetDef } = definitionsOf(workflow, connection.from, connection.to);
  if (!sourceDef || !targetDef) return null;
  if (connection.fromPort !== connection.toPort) {
    return `Ausgang ${PORT_NAME[connection.fromPort]} passt nicht auf Eingang ${PORT_NAME[connection.toPort]}.`;
  }
  if (!outputKinds(sourceDef).includes(connection.fromPort)) {
    return `„${sourceDef.name}“ hat keinen Ausgang ${PORT_NAME[connection.fromPort]}.`;
  }
  if (!inputKinds(targetDef).includes(connection.toPort)) {
    return `„${targetDef.name}“ nimmt ${PORT_NAME[connection.toPort]} nicht entgegen.`;
  }
  // NE14: a plug of IN whose Rolle was changed after the wire was drawn.
  const source = workflow.blocks.find((b) => b.id === connection.from);
  return source ? roleProblem(source, targetDef, connection.toPort, plugsOfWire(workflow, connection)) : null;
}

/** What a connection carries — shown on the edge and in the inspector. Empty when it does not fit. */
export function connectionKinds(workflow: Workflow, connection: Connection): PortKind[] {
  return wireProblem(workflow, connection) === null ? [connection.fromPort] : [];
}

function isKind(v: unknown): v is PortKind {
  return typeof v === 'string' && (PORT_KINDS as readonly string[]).includes(v);
}

/**
 * Connections as a file wrote them, with ports. A connection without ports, from an older file,
 * carried every kind both blocks shared, so it becomes one wire per kind they share **today**: a
 * Kostenberechnung wired into the Kostenabgleich arrives on `costs`, where the older file carried
 * it as `list`. A connection that shares no kind today is **kept**, on the first
 * output and the first input of its blocks, so `workflowIssues()` reports it and the planner
 * removes it — a wire that vanishes on loading is a change nobody made.
 *
 * `finde` looks a block up; the default is the catalogue with the registered own blocks. A project
 * brings copies of its own blocks, and the app passes them here before they are registered.
 */
/**
 * `rooms`, `products` and `costs` were merged into the one Datenart Liste (KA2); `gaeb` into the LV
 * and `register` into the Dokument (KA3).
 */
export function asList(port: unknown): unknown {
  if (port === 'rooms' || port === 'products' || port === 'costs') return 'list';
  if (port === 'gaeb') return 'lv';
  if (port === 'register') return 'pdf';
  return port;
}

export function readConnections(
  blocks: readonly BlockInstance[],
  connections: readonly StoredConnection[],
  find: (id: string) => BlockDefinition | undefined = blockById,
): Connection[] {
  const wf: Workflow = { id: '', name: '', blocks: blocks.map(blockNamesToEnglish), connections: [] };
  const out: Connection[] = [];
  const add = (c: Connection) => {
    const duplicate = out.some(
      (x) =>
        x.from === c.from && x.to === c.to && x.fromPort === c.fromPort && x.toPort === c.toPort && x.plug === c.plug,
    );
    if (!duplicate) out.push(c);
  };
  for (const stored of connections) {
    // The kinds merged into the one Liste (KA2), the LV and the Dokument (KA3) read as today's, so an
    // older palette keeps its wire.
    const c = { ...stored, fromPort: asList(stored.fromPort), toPort: asList(stored.toPort) };
    if (isKind(c.fromPort) && isKind(c.toPort)) {
      const plug = typeof stored.plug === 'number' && Number.isInteger(stored.plug) && stored.plug >= 0 ? { plug: stored.plug } : {};
      add({ ...moved(wf, { from: c.from, to: c.to, fromPort: c.fromPort, toPort: c.toPort }, find), ...plug });
      continue;
    }
    const { sourceDef, targetDef } = definitionsOf(wf, c.from, c.to, find);
    const shared = sourceDef && targetDef ? sharedKinds(sourceDef, targetDef) : [];
    if (shared.length > 0) {
      for (const kind of shared) add({ from: c.from, to: c.to, fromPort: kind, toPort: kind });
      continue;
    }
    const fromPort = (sourceDef ? outputKinds(sourceDef)[0] : undefined) ?? 'list';
    const toPort = (targetDef ? inputKinds(targetDef)[0] : undefined) ?? fromPort;
    add({ from: c.from, to: c.to, fromPort, toPort });
  }
  return out;
}

/**
 * Outputs that changed their kind when four blocks got their family: the
 * Preisspiegel gives prices instead of findings, LV-Morph and „GAEB → LV“ give an LV, the
 * AVA-Datenaustausch (an Ausgabe) gives nothing on a wire.
 */
export const MOVED_OUTPUTS: Readonly<Partial<Record<BlockId, { was: PortKind; now: PortKind | null }>>> = {
  preisspiegel: { was: 'findings', now: 'prices' },
  'lv-morph': { was: 'findings', now: 'lv' },
  'gaeb-tabelle': { was: 'list', now: 'lv' },
  'ava-austausch': { was: 'findings', now: null },
};

/**
 * A wire saved on an output that changed its kind moves to the new kind where the block on the
 * other end takes it. Otherwise it stays as it was, and `workflowIssues()` names it — a wire that
 * vanishes on loading is a change nobody made.
 */
function moved(
  wf: Workflow,
  c: Connection,
  find: (id: string) => BlockDefinition | undefined,
): Connection {
  const quelle = wf.blocks.find((b) => b.id === c.from);
  const u = quelle ? blockEntry(MOVED_OUTPUTS, quelle.definition) : undefined;
  if (!u?.now || c.fromPort !== u.was || c.toPort !== u.was) return c;
  const { sourceDef, targetDef } = definitionsOf(wf, c.from, c.to, find);
  if (!sourceDef || !targetDef || outputKinds(sourceDef).includes(u.was)) return c;
  if (!outputKinds(sourceDef).includes(u.now) || !inputKinds(targetDef).includes(u.now)) return c;
  return { ...c, fromPort: u.now, toPort: u.now };
}

/** A workflow as a file wrote it, its connections given ports, its fields under today's names. */
export function readWorkflow<
  W extends { blocks: BlockInstance[]; connections: readonly StoredConnection[]; positions?: unknown },
>(
  stored: W,
  find?: (id: string) => BlockDefinition | undefined,
): ParsedWorkflow<W> {
  const workflow = workflowNamesToEnglish(stored);
  const { positions: bare, ...rest } = workflow;
  const nodePositions = readNodePositions(workflow.blocks, bare);
  const parsed = {
    ...rest,
    ...(nodePositions ? { positions: nodePositions } : {}),
    // A Workflow node's inner workflow is read the same way.
    blocks: workflow.blocks.map((b) => {
      const inside = innerWorkflow(b);
      return inside ? { ...b, config: { ...b.config, workflow: readWorkflow(inside, find) } } : b;
    }),
    connections: readConnections(workflow.blocks, workflow.connections, find),
  };
  return parsed as unknown as ParsedWorkflow<W>;
}

type ParsedWorkflow<W> = Omit<W, 'connections' | 'positions'> & {
  connections: Connection[];
  positions?: Record<string, NodePosition>;
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * `from` becomes `to`, only where `from` is there and `to` is not: a file read twice, or one that
 * already has the new name, comes out the same (format step).
 */
export function renameKey<T extends Record<string, unknown>>(o: T, from: string, to: string): T {
  if (!Object.hasOwn(o, from) || Object.hasOwn(o, to)) return o;
  const { [from]: value, ...rest } = o;
  return { ...rest, [to]: value } as T;
}

/**
 * A block as a file wrote it, under today's names: the `arten` of an Eingang or Ausgang (before
 * gbn/18 and lvprojekt/3) are its `kinds`, and the inner workflow of a Workflow node is read the
 * same way. Other blocks' settings are left alone: their keys are their own.
 */
export function blockNamesToEnglish<B extends BlockInstance>(b: B): B {
  // „GAEB auch ohne Mengen“ lived at the block for a few hours (08.11.2026, replaced by the warning
  // before the download): a file that saved it is read without it.
  if (Object.hasOwn(b, 'allowMissingQuantity')) {
    const { allowMissingQuantity: _, ...rest } = b as B & { allowMissingQuantity?: unknown };
    return blockNamesToEnglish(rest as B);
  }
  if (!isRecord(b.config)) return b;
  let config = b.config;
  if (b.definition === INPUT_NODE_ID || b.definition === OUTPUT_NODE_ID) config = renameKey(config, 'arten', 'kinds');
  if (b.definition === WORKFLOW_NODE_ID && isRecord(config.workflow)) {
    config = { ...config, workflow: workflowNamesToEnglish(config.workflow) };
  }
  return config === b.config ? b : { ...b, config };
}

/**
 * A workflow as a file wrote it, under today's names (`positionen` → `positions`, the `arten` of
 * its Eingang and Ausgang → `kinds`), nested workflows too. Idempotent; anything that is not a
 * workflow comes back as it was.
 */
export function workflowNamesToEnglish<W>(w: W): W {
  if (!isRecord(w)) return w;
  const out = renameKey(w, 'positionen', 'positions');
  if (!Array.isArray(out.blocks)) return out as W;
  const blocks = out.blocks.map((b: unknown) =>
    isRecord(b) && typeof b.definition === 'string' ? blockNamesToEnglish(b as unknown as BlockInstance) : b,
  );
  return { ...out, blocks } as W;
}

/**
 * Blocks in execution order (topological). Returns `null` if the graph has a
 * cycle, which `connect` prevents but a hand-edited file could still contain.
 */
export function executionOrder(workflow: Workflow): BlockInstance[] | null {
  const incoming = new Map<string, number>();
  for (const block of workflow.blocks) incoming.set(block.id, 0);
  for (const connection of workflow.connections) {
    incoming.set(connection.to, (incoming.get(connection.to) ?? 0) + 1);
  }

  const ready = workflow.blocks.filter((block) => (incoming.get(block.id) ?? 0) === 0);
  const order: BlockInstance[] = [];

  while (ready.length > 0) {
    const current = ready.shift() as BlockInstance;
    order.push(current);
    for (const connection of workflow.connections) {
      if (connection.from !== current.id) continue;
      const left = (incoming.get(connection.to) ?? 0) - 1;
      incoming.set(connection.to, left);
      if (left === 0) {
        const next = workflow.blocks.find((block) => block.id === connection.to);
        if (next) ready.push(next);
      }
    }
  }

  return order.length === workflow.blocks.length ? order : null;
}

/** Column index per block for the graph layout: distance from the nearest source. */
export function graphColumns(workflow: Workflow): Map<string, number> {
  const columns = new Map<string, number>();
  const order = executionOrder(workflow) ?? workflow.blocks;
  for (const block of order) {
    const feeders = workflow.connections
      .filter((connection) => connection.to === block.id)
      .map((connection) => columns.get(connection.from) ?? 0);
    columns.set(block.id, feeders.length === 0 ? 0 : Math.max(...feeders) + 1);
  }
  return columns;
}

export type IssueLevel = 'blocker' | 'hinweis';

export interface WorkflowIssue {
  level: IssueLevel;
  blockId?: string;
  text: string;
  hint: string;
}

/**
 * What stands between this workflow and a result.
 *
 * The design shows this as a banner above the editor, and the honest version
 * of that banner distinguishes *cannot run yet* from *worth knowing*.
 */
export function workflowIssues(workflow: Workflow): WorkflowIssue[] {
  const issues: WorkflowIssue[] = [];

  for (const block of workflow.blocks) {
    const definition = definitionOf(block);
    if (!definition) {
      issues.push({
        level: 'blocker',
        blockId: block.id,
        text: `Unbekannter Baustein „${block.definition}“`,
        hint: 'Er steht nicht im Baukasten. Entfernen oder das passende Werkzeug installieren.',
      });
      continue;
    }
    if (!isBuilt(definition)) {
      issues.push({
        level: 'blocker',
        blockId: block.id,
        text: `„${definition.name}“ ist noch nicht verfügbar`,
        hint: 'Der Baustein lässt sich einplanen und verbinden, aber noch nicht ausführen.',
      });
    }
    const needsInput = definition.inputs.length > 0;
    const hasInput = workflow.connections.some((connection) => connection.to === block.id);
    if (needsInput && !hasInput) {
      const offen = block.definition === OUTPUT_NODE_ID && !hasPlugList(block.config);
      issues.push({
        level: 'hinweis',
        blockId: block.id,
        text: `„${instanceLabel(block)}“ hat keine Quelle`,
        hint: offen
          ? 'Was hier ankommt, gibt der Workflow nach außen weiter. Ohne Verbindung gibt er nichts.'
          : `Erwartet ${names(definition.inputs)}. Ohne Verbindung bleibt der Baustein leer.`,
      });
    }
  }

  for (const connection of workflow.connections) {
    const problem = wireProblem(workflow, connection);
    if (problem === null) continue;
    const from = workflow.blocks.find((b) => b.id === connection.from);
    const to = workflow.blocks.find((b) => b.id === connection.to);
    issues.push({
      level: 'hinweis',
      blockId: connection.to,
      text: `Verbindung „${from ? instanceLabel(from) : connection.from}“ → „${to ? instanceLabel(to) : connection.to}“ passt nicht`,
      hint: `${problem} Über sie kommt nichts an; bitte lösen und passend neu ziehen.`,
    });
  }

  // A Workflow node reports what stands in its way inside, with the path.
  for (const block of workflow.blocks) {
    if (block.definition !== WORKFLOW_NODE_ID) continue;
    const inside = innerWorkflow(block);
    if (!inside) {
      issues.push({
        level: 'blocker',
        blockId: block.id,
        text: `„${instanceLabel(block)}“ hat keinen Inhalt`,
        hint: 'Der Workflow ist nicht lesbar. Löschen oder neu zusammenfassen.',
      });
      continue;
    }
    for (const i of workflowIssues(inside)) {
      issues.push({
        ...i,
        blockId: i.blockId ? `${block.id}/${i.blockId}` : block.id,
        text: `In „${instanceLabel(block)}“: ${i.text}`,
      });
    }
  }

  if (executionOrder(workflow) === null) {
    issues.push({
      level: 'blocker',
      text: 'Der Workflow enthält einen Kreis',
      hint: 'Eine Verbindung führt zurück auf einen früheren Baustein. Bitte auflösen.',
    });
  }

  return issues;
}

/** True when every block in the chain exists and can actually run. */
export function isRunnable(workflow: Workflow): boolean {
  return !workflowIssues(workflow).some((issue) => issue.level === 'blocker');
}

/**
 * The default workflow: room list (a Liste of Räume) → surface trades → LV.
 *
 * The one chain that works end to end today, and the one the demo opens with.
 */
export function defaultWorkflow(): Workflow {
  return {
    id: 'workflow',
    name: 'Vom Raum zum Leistungsverzeichnis',
    blocks: [
      { id: 'liste', definition: 'liste', config: { listType: 'raeume' } },
      { id: 'flaechengewerke', definition: 'flaechengewerke', config: {} },
      { id: 'lv', definition: 'lv', config: {} },
    ],
    connections: [
      { from: 'liste', to: 'flaechengewerke', fromPort: 'list', toPort: 'list' },
      { from: 'flaechengewerke', to: 'lv', fromPort: 'positions', toPort: 'positions' },
    ],
  };
}
