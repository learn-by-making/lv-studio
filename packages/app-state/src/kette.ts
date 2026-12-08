/**
 * Small pure helpers the store actions and the demo loader share: putting a
 * block into a chain (wired by `connectionProblem()` only), proposing column
 * mappings from headings, and base64 for files kept in a project.
 */
import { OLD_LV_KINDS, type PhaseKey } from '@lv-studio/stapel';
import {
  addBlock,
  addWorkflowKindWired,
  blockById,
  type BlockInstance,
  blockOf,
  changeBlockAt,
  changeWorkflowAtPath,
  connect,
  connectionProblem,
  definitionOf,
  findBlock,
  INPUT_NODE_ID,
  inputKinds,
  isKindGraph,
  kindNodeOf,
  nextInstanceIdIn,
  OUTPUT_NODE_ID,
  outputKinds,
  renameBlockOnLevel,
  templateKindOf,
  type Workflow,
  type WorkflowKind,
  workflowAtPath,
} from '@lv-studio/workflow';
import { behaviourOf } from './blocks/index.js';
import { modelRowsOf } from './liste-read.js';

/**
 * The first instance of `definition` on any level (a block inside a Workflow node counts),
 * added and wired on the top level when the chain has none.
 * The feeder is the last block that may connect into it, else it feeds the
 * first block that takes its output — never a wire `connectionProblem()` refuses.
 */
export function blockInsert(
  workflow: Workflow,
  definition: string,
  match?: (b: BlockInstance) => boolean,
): { workflow: Workflow; instanceId: string } {
  const there = match ? workflow.blocks.find(match) : blockOf(workflow, definition);
  if (there) return { workflow, instanceId: there.id };
  const { workflow: mit, instance } = addBlock(workflow, definition);
  let next = mit;
  const own = behaviourOf(definition);
  // Present, even as an empty list, the preferred neighbours replace the generic feeder.
  const fixed = own?.wireFrom !== undefined || own?.wireTo !== undefined;
  if (fixed || knownNeighbours(workflow, definition)) {
    // The module blocks carry tagged payloads that only some blocks
    // read: wire them to those, in both directions, and to nothing else.
    for (const b of workflow.blocks) {
      if (
        onlyFrom(definition).includes(b.definition) ||
        onlyAfter(b.definition).includes(definition)
      ) {
        next = connect(next, b.id, instance.id);
      }
      if (
        onlyAfter(definition).includes(b.definition) ||
        onlyFrom(b.definition).includes(definition)
      ) {
        next = connect(next, instance.id, b.id);
      }
    }
    if (fixed) {
      return { workflow: next, instanceId: instance.id };
    }
  }
  // A „Liste“ takes its table from IN on its file port (KA3), never from the list block before it:
  // it is laid in as a source, wired to what reads it.
  const feeder = tableOnly(definition)
    ? undefined
    : [...workflow.blocks].reverse().find((b) => connectionProblem(next, b.id, instance.id) === null);
  if (feeder) next = connect(next, feeder.id, instance.id);
  else {
    const consumer = workflow.blocks.find(
      (b) => !tableOnly(b.definition) && connectionProblem(next, instance.id, b.id) === null,
    );
    if (consumer) next = connect(next, instance.id, consumer.id);
  }
  return { workflow: next, instanceId: instance.id };
}

/** A block that takes a Liste only on its file port, from IN (KA3: „Liste“): a source when laid in. */
function tableOnly(definition: string): boolean {
  const def = blockById(definition);
  return def !== undefined && def.inputs.length === 0 && inputKinds(def).length > 0 && inputKinds(def).every((k) => k === 'list');
}

/**
 * The workflow kind a block of `definition` belongs in, in the LV track's graph (`lvprojekt/4`):
 * the one its behaviour names (a block no template holds), else where its template is
 * (`templateKindOf`), else where its catalogue phase went (`OLD_LV_KINDS`), else into Mengen.
 */
export function kindForBlock(definition: string): WorkflowKind {
  const phase = blockById(definition)?.phase as PhaseKey | undefined;
  return (
    behaviourOf(definition)?.kind ??
    templateKindOf(definition) ??
    (phase ? OLD_LV_KINDS[phase] : undefined) ??
    (phase === 'grundlagen' ? 'planning' : phase === 'vergabe' ? 'output' : 'quantities')
  );
}

/**
 * Inside a Workflow node: an input of the new block that nothing feeds comes from the node's
 * Eingang where that carries the kind, an output that nothing takes goes to its Ausgang where that
 * carries it. Every wire through `connect`, so `connectionProblem()` decides.
 */
function wiredToBoundary(level: Workflow, id: string): Workflow {
  const block = level.blocks.find((b) => b.id === id);
  const def = block ? definitionOf(block) : undefined;
  if (!def) return level;
  let next = level;
  const input = level.blocks.find((b) => b.definition === INPUT_NODE_ID);
  const output = level.blocks.find((b) => b.definition === OUTPUT_NODE_ID);
  for (const kind of inputKinds(def)) {
    if (input && !next.connections.some((c) => c.to === id && c.toPort === kind)) next = connect(next, input.id, id, kind);
  }
  for (const kind of outputKinds(def)) {
    if (output && !next.connections.some((c) => c.from === id && c.fromPort === kind)) next = connect(next, id, output.id, kind);
  }
  return next;
}

/**
 * `blockInsert` for the LV track's graph of workflow kinds: the first
 * block of `definition` on any level (inside `node` when given) is the one; else it is added inside
 * the node of its kind (`kindForBlock`, or `node`), with an id free on every level
 * (`nextInstanceIdIn`), wired on that level like `blockInsert` does and to the node's
 * Eingang and Ausgang. A missing node of the kind is added and wired by `KIND_WIRES`. A graph
 * without workflow kinds (a flat chain) gets `blockInsert`.
 */
export function blockInsertIn(
  root: Workflow,
  definition: string,
  options: { node?: string; match?: (b: BlockInstance) => boolean } = {},
): { workflow: Workflow; instanceId: string; node: string | null } {
  if (!options.node && !isKindGraph(root)) return { ...blockInsert(root, definition, options.match), node: null };
  const is = options.match ?? ((b: BlockInstance) => b.definition === definition);
  const found = options.node ? findBlock(workflowAtPath(root, [options.node]), is) : findBlock(root, is);
  if (found) return { workflow: root, instanceId: found.block.id, node: options.node ?? found.path[0] ?? null };
  let workflow = root;
  let node = options.node ?? kindNodeOf(root, kindForBlock(definition))?.id;
  if (!node) {
    const added = addWorkflowKindWired(workflow, kindForBlock(definition));
    workflow = added.workflow;
    node = added.id;
    const inTemplate = workflowAtPath(workflow, [node]).blocks.find(is);
    if (inTemplate) return { workflow, instanceId: inTemplate.id, node };
  }
  const r = blockInsert(workflowAtPath(workflow, [node]), definition, is);
  const id = nextInstanceIdIn(workflow, definition);
  const inside = wiredToBoundary(renameBlockOnLevel(r.workflow, r.instanceId, id), id);
  return { workflow: changeWorkflowAtPath(workflow, [node], () => inside), instanceId: id, node };
}

/**
 * The „Liste“ of one Listenart (KA2): the one there is, else a new one put in like `blockInsertIn`
 * puts any block, with the Listenart in its config. Loading a room list, door list or fixtures
 * through the page Quellen puts it in, so the chain reads what was loaded.
 */
export function listInsertIn(root: Workflow, listType: string): { workflow: Workflow; instanceId: string; node: string | null } {
  return insertWithChoice(root, 'liste', 'listType', listType);
}

/**
 * The „Modell → Liste“ of one choice of rows (KA2.3: Räume, Türen, Bauteile): the one there is,
 * else a new one put in like `blockInsertIn` puts any block, with the rows in its config. Taking
 * the rooms or an element list of the loaded model into the chain puts it in.
 */
export function modelListInsertIn(root: Workflow, rows: string): { workflow: Workflow; instanceId: string; node: string | null } {
  // A block without `rows` reads Räume (`modelRowsOf`), so it is the one for Räume.
  return insertWithChoice(root, 'modell-liste', 'rows', rows, (config) => modelRowsOf(config));
}

/**
 * The block of `definition` whose choice (`read`, else config `key`) is `value`, else a new one
 * with it (`blockInsertIn`); the choice is written into the config where it was not.
 */
function insertWithChoice(
  root: Workflow,
  definition: string,
  key: string,
  value: string,
  read: (config: Readonly<Record<string, unknown>>) => unknown = (config) => config[key],
): { workflow: Workflow; instanceId: string; node: string | null } {
  const match = (b: BlockInstance) => b.definition === definition && read(b.config) === value;
  const r = blockInsertIn(root, definition, { match });
  const rid = r.node ? `${r.node}/${r.instanceId}` : r.instanceId;
  const workflow = changeBlockAt(r.workflow, rid, (b) =>
    b.config[key] === value ? b : { ...b, config: { ...b.config, [key]: value } },
  );
  return { ...r, workflow };
}

/** The blocks a block of `definition` (any stored id) takes its input from, by its `wireFrom`. */
function onlyFrom(definition: string): readonly string[] {
  return behaviourOf(definition)?.wireFrom ?? [];
}

/** The blocks a block of `definition` (any stored id) hands its output to, by its `wireTo`. */
function onlyAfter(definition: string): readonly string[] {
  return behaviourOf(definition)?.wireTo ?? [];
}

/** A block (e.g. `lv`) that a module block already in the chain wants as a neighbour. */
function knownNeighbours(workflow: Workflow, definition: string): boolean {
  return workflow.blocks.some(
    (b) =>
      onlyFrom(b.definition).includes(definition) ||
      onlyAfter(b.definition).includes(definition),
  );
}

/** Wire `from` → `to` when both are there, not yet wired, and the connection is allowed. */
export function connectBlocks(workflow: Workflow, from: string, to: string): Workflow {
  if (workflow.connections.some((c) => c.from === from && c.to === to)) return workflow;
  if (!workflow.blocks.some((b) => b.id === from) || !workflow.blocks.some((b) => b.id === to)) {
    return workflow;
  }
  return connectionProblem(workflow, from, to) === null ? connect(workflow, from, to) : workflow;
}

export { columnsProposal, DOOR_WORDS, FIXTURE_WORDS } from './column-words.js';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_VALUE = new Map([...B64].map((c, i) => [c, i]));

/** Base64 → bytes without `atob`/`Buffer`, so it runs the same in the browser and in Node. */
export function base64ToBytes(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let n = 0;
  for (const c of clean) {
    value = (value << 6) | (B64_VALUE.get(c) ?? 0);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[n++] = (value >> bits) & 0xff;
    }
  }
  return out.subarray(0, n);
}

/** Bytes → base64, the inverse of `base64ZuBytes`. */
export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] as number;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += B64[(n >> 18) & 63];
    out += B64[(n >> 12) & 63];
    out += b === undefined ? '=' : B64[(n >> 6) & 63];
    out += c === undefined ? '=' : B64[n & 63];
  }
  return out;
}
