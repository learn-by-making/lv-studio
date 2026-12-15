import type { PortKind } from './catalogue.js';
import { addPorts, allBlocks, type FoundBlock } from './nesting.js';
import { INPUT_NODE_ID, OUTPUT_NODE_ID, WORKFLOW_NODE_ID } from './nodes.js';
import { inputKinds, outputKinds, PORT_NAME } from './ports.js';
import { nodeRevision, TEMPLATE_UPGRADES, WORKFLOW_KINDS, type WorkflowKind, workflowKind, workflowKindNode, workflowKindOf } from './workflow-kinds.js';
import {
  type BlockInstance,
  connect,
  connectionProblem,
  definitionOf,
  emptyWorkflow,
  executionOrder,
  innerWorkflow,
  instanceLabel,
  type Workflow,
} from './workflow.js';

/**
 * The graph of a Gewerk's LV-Erstellung: one workflow whose top level holds a nested
 * Workflow node per workflow kind. These functions answer what the tabs, the „+ Workflow“ button and
 * the run need from it, on every level at once.
 */

/** The LV block (LVZ). */
export const LV_BLOCK_ID = 'lv';

/**
 * The next free id for a block of `definition`, free on **every** level of `root`: files held per
 * block (`blockFiles`) and runner files are keyed by the plain id, so two blocks with one id in two
 * Workflow nodes would share a file. Same scheme as `nextInstanceId`: `lv`, `lv-2`, …
 */
export function nextInstanceIdIn(root: Workflow, definition: string): string {
  const taken = new Set(allBlocks(root).map((f) => f.block.id));
  if (!taken.has(definition)) return definition;
  let n = 2;
  while (taken.has(`${definition}-${n}`)) n += 1;
  return `${definition}-${n}`;
}

/** Every block on every level in run order: each level in `executionOrder`, a node's inside right after the node. */
export function blocksInRunOrder(root: Workflow): FoundBlock[] {
  const out: FoundBlock[] = [];
  const walk = (w: Workflow, path: string[]) => {
    for (const block of executionOrder(w) ?? w.blocks) {
      out.push({ path, block });
      const inside = innerWorkflow(block);
      if (inside) walk(inside, [...path, block.id]);
    }
  };
  walk(root, []);
  return out;
}

/** Does the LV output of `block` feed another LV block on its level? */
function feedsAnotherLv(level: Workflow, block: BlockInstance): boolean {
  return level.connections.some(
    (c) => c.from === block.id && c.fromPort === 'lv' && level.blocks.some((b) => b.id === c.to && b.definition === LV_BLOCK_ID),
  );
}

/** The workflow at the end of a path of node ids. */
function levelAt(root: Workflow, path: readonly string[]): Workflow {
  let w = root;
  for (const id of path) w = innerWorkflow(w.blocks.find((b) => b.id === id) as BlockInstance) ?? w;
  return w;
}

/**
 * The block that makes the Gewerk's LV (the „main LV“): the LV block marked `config.main === true`;
 * else the last LV block, in run order, inside a „LV zusammenstellen“ node whose LV feeds no other
 * LV block (a part LV feeds the whole); else the last LV block anywhere. Undefined without any LV
 * block. Only this block carries the manual layer (`carryManual`).
 */
export function mainLvBlock(root: Workflow): FoundBlock | undefined {
  const all = blocksInRunOrder(root);
  const lvs = all.filter((f) => f.block.definition === LV_BLOCK_ID);
  const marked = lvs.find((f) => f.block.config.main === true);
  if (marked) return marked;
  const inAssembly = lvs.filter((f) => {
    const levelPath = f.path;
    if (levelPath.length === 0) return false;
    const parentPath = levelPath.slice(0, -1);
    const node = levelAt(root, parentPath).blocks.find((b) => b.id === levelPath[levelPath.length - 1]);
    return !!node && workflowKindOf(node) === 'lv-assembly' && !feedsAnotherLv(levelAt(root, levelPath), f.block);
  });
  return inAssembly.at(-1) ?? lvs.at(-1);
}

/** A wire the app proposes when a workflow is switched on: never made without a yes. */
export interface ConnectionProposal {
  from: string;
  to: string;
  kind: PortKind;
  /** In the planner's words. */
  reason: string;
}

/** What a block takes or gives: its ports, and for a Workflow node of a kind also its kind's. */
function kindsOf(block: BlockInstance, direction: 'takes' | 'gives'): PortKind[] {
  const def = definitionOf(block);
  const own = def ? (direction === 'takes' ? inputKinds(def) : outputKinds(def)) : [];
  const kind = workflowKindOf(block);
  const more = kind ? workflowKind(kind)[direction] : [];
  return [...new Set([...own, ...more])];
}

/** `root` with a Workflow node's inside widened by one port, so the wire can be made. */
function withPort(root: Workflow, nodeId: string, direction: 'eingang' | 'ausgang', kind: PortKind): Workflow {
  const node = root.blocks.find((b) => b.id === nodeId);
  if (!node || node.definition !== WORKFLOW_NODE_ID) return root;
  const def = definitionOf(node);
  const has = def ? (direction === 'eingang' ? inputKinds(def) : outputKinds(def)).includes(kind) : false;
  if (has) return root;
  const inside = innerWorkflow(node);
  if (!inside) return root;
  const r = addPorts(inside, direction, kind);
  if (!r.ok) return root;
  return { ...root, blocks: root.blocks.map((b) => (b.id === nodeId ? { ...b, config: { ...b.config, workflow: r.workflow } } : b)) };
}

/** Make one proposed wire: widen the nodes' ports where needed, then connect. The reason when it cannot be made. */
export function applyProposal(root: Workflow, p: Pick<ConnectionProposal, 'from' | 'to' | 'kind'>): { ok: true; workflow: Workflow } | { ok: false; reason: string } {
  const widened = withPort(withPort(root, p.from, 'ausgang', p.kind), p.to, 'eingang', p.kind);
  const problem = connectionProblem(widened, p.from, p.to, p.kind);
  if (problem) return { ok: false, reason: problem };
  return { ok: true, workflow: connect(widened, p.from, p.to, p.kind) };
}

/**
 * The wires that would fit between the block `nodeId` on the top level of `root` and the other
 * blocks there, by kind: what the others give that it takes, what it gives that they take.
 * A wire that exists already, or would close a loop, is not proposed. Each one is checked by
 * `connectionProblem()` on the graph it would be made in.
 */
export function proposeConnections(root: Workflow, nodeId: string): ConnectionProposal[] {
  const node = root.blocks.find((b) => b.id === nodeId);
  if (!node) return [];
  const out: ConnectionProposal[] = [];
  const consider = (from: BlockInstance, to: BlockInstance) => {
    const takes = kindsOf(to, 'takes');
    for (const kind of kindsOf(from, 'gives')) {
      if (!takes.includes(kind)) continue;
      if (root.connections.some((c) => c.from === from.id && c.to === to.id && c.fromPort === kind)) continue;
      const widened = withPort(withPort(root, from.id, 'ausgang', kind), to.id, 'eingang', kind);
      if (connectionProblem(widened, from.id, to.id, kind) !== null) continue;
      out.push({
        from: from.id,
        to: to.id,
        kind,
        reason: `„${instanceLabel(from)}“ gibt ${PORT_NAME[kind]}, „${instanceLabel(to)}“ nimmt ${PORT_NAME[kind]}.`,
      });
    }
  };
  for (const other of root.blocks) {
    if (other.id === nodeId) continue;
    consider(other, node);
    consider(node, other);
  }
  return out;
}

/**
 * Why the Workflow node `nodeId` may not be removed from the top level of `root`, in German; null
 * when it may. It may not when it holds the only LV blocks of the graph: without them the Gewerk
 * has no LV. Wires to it go with it; the confirmation says so, this does not refuse for them.
 */
export function removeWorkflowNodeProblem(root: Workflow, nodeId: string): string | null {
  const node = root.blocks.find((b) => b.id === nodeId);
  if (!node) return 'Diesen Workflow gibt es hier nicht.';
  if (node.definition !== WORKFLOW_NODE_ID) return `„${instanceLabel(node)}“ ist kein Workflow.`;
  const lvs = blocksInRunOrder(root).filter((f) => f.block.definition === LV_BLOCK_ID);
  const inside = lvs.filter((f) => f.path[0] === nodeId);
  if (inside.length > 0 && inside.length === lvs.length) {
    return `„${instanceLabel(node)}“ stellt das einzige LV dieses Gewerks zusammen. Erst einen anderen Workflow mit einem LV anlegen, dann diesen entfernen.`;
  }
  return null;
}

/**
 * `inside` with every block id that is taken anywhere in `root` (or twice in `inside`) replaced by
 * the next free one (`nextInstanceIdIn`), wires and positions following; nested nodes inside are
 * renamed too. `ids` maps old to new id for the caller (files held per block move with them).
 */
export function withIdsFreeIn(root: Workflow, inside: Workflow): { workflow: Workflow; ids: Map<string, string> } {
  const ids = new Map<string, string>();
  let taken: Workflow = { ...root, blocks: [...root.blocks] };
  const rename = (w: Workflow): Workflow => {
    const local = new Map<string, string>();
    const blocks = w.blocks.map((b) => {
      const base = b.id === b.definition || b.id.startsWith(`${b.definition}-`) ? b.definition : b.id;
      const fresh = allBlocks(taken).some((f) => f.block.id === b.id) || local.has(b.id) ? nextInstanceIdIn(taken, base) : b.id;
      local.set(b.id, fresh);
      if (fresh !== b.id) ids.set(b.id, fresh);
      const sub = innerWorkflow(b);
      const block: BlockInstance = { ...b, id: fresh };
      taken = { ...taken, blocks: [...taken.blocks, { ...block, config: {} }] };
      return sub ? { ...block, config: { ...b.config, workflow: rename(sub) } } : block;
    });
    const n = (id: string) => local.get(id) ?? id;
    const positions = w.positions ? Object.fromEntries(Object.entries(w.positions).map(([id, p]) => [n(id), p])) : undefined;
    return {
      ...w,
      blocks,
      connections: w.connections.map((c) => ({ ...c, from: n(c.from), to: n(c.to) })),
      ...(positions ? { positions } : {}),
    };
  };
  return { workflow: rename(inside), ids };
}

/**
 * Add a workflow of `kind` to the top level of `root` as a Workflow node with its template inside,
 * every id free on every level. Not wired: what it should take and give is proposed
 * (`proposeConnections`) and made only on a yes.
 */
export function addWorkflowKind(root: Workflow, kind: WorkflowKind): { workflow: Workflow; id: string } {
  const node = workflowKindNode(kind);
  const id = nextInstanceIdIn(root, node.id);
  const inside = withIdsFreeIn({ ...root, blocks: [...root.blocks, { ...node, id, config: {} }] }, node.config.workflow as Workflow).workflow;
  return { workflow: { ...root, blocks: [...root.blocks, { ...node, id, config: { ...node.config, workflow: inside } }] }, id };
}

/** The id an empty workflow starts from (`wf-eigen`, `wf-eigen-2`, …). */
export const EMPTY_WORKFLOW_ID = 'wf-eigen';

/** Why an empty workflow was not added. */
export const EMPTY_WORKFLOW_NAME_MISSING = 'Ein Workflow braucht einen Namen.';

/**
 * Add an empty workflow named `name` to the top level of `root`: a Workflow node with no
 * `config.kind`, its inside only an Eingang and an Ausgang, each with one free plug (as `collapse`
 * leaves them), every id free on every level. A node without a kind has no template, no auto-wiring
 * (`KIND_WIRES`), no template upgrades and no extra ports of a kind — it takes and gives what the
 * planner plugs in. A graph that holds kind nodes stays a kind graph (`isKindGraph` asks `some`).
 * The name is trimmed; an empty one is refused with the reason.
 */
export function addEmptyWorkflow(root: Workflow, name: string): { ok: true; workflow: Workflow; id: string } | { ok: false; reason: string } {
  const label = name.trim();
  if (label === '') return { ok: false, reason: EMPTY_WORKFLOW_NAME_MISSING };
  const id = nextInstanceIdIn(root, EMPTY_WORKFLOW_ID);
  const shell: Workflow = {
    ...emptyWorkflow(label),
    blocks: [
      { id: INPUT_NODE_ID, definition: INPUT_NODE_ID, config: { plugs: [{}] } },
      { id: OUTPUT_NODE_ID, definition: OUTPUT_NODE_ID, config: { plugs: [{}] } },
    ],
  };
  const node: BlockInstance = { id, definition: WORKFLOW_NODE_ID, label, config: {} };
  const inside = withIdsFreeIn({ ...root, blocks: [...root.blocks, node] }, shell).workflow;
  return { ok: true, workflow: { ...root, blocks: [...root.blocks, { ...node, config: { workflow: inside } }] }, id };
}

/**
 * A name for a new Workflow on the top level of `root` that no Workflow node there has yet: `base`, else `base 2`,
 * `base 3` … („Workflow“ from „Baustein einfügen“ on the level of the Workflows, NF2; the planner renames it).
 */
export function freeWorkflowName(root: Workflow, base: string): string {
  const taken = new Set(root.blocks.filter((b) => b.definition === WORKFLOW_NODE_ID).map((b) => instanceLabel(b).trim()));
  const label = base.trim();
  if (!taken.has(label)) return label;
  let n = 2;
  while (taken.has(`${label} ${n}`)) n += 1;
  return `${label} ${n}`;
}

/**
 * Bring the Workflow nodes on the top level of `root` up to their kind's template revision
 * (`TEMPLATE_UPGRADES`), on reading a file: a node of an older revision gets each
 * block added since, with an id free on every level and fed from its Eingang where that carries the
 * kind; a block of that definition already inside is kept as it is. The node then stores the new
 * revision, so a block the planner takes out later stays out. Nodes at their revision are returned
 * as they are (same object).
 */
export function upgradeWorkflowNodes(root: Workflow): Workflow {
  let wf = root;
  for (const node of root.blocks) {
    const kind = workflowKindOf(node);
    const inside = innerWorkflow(node);
    if (!kind || !inside) continue;
    const from = nodeRevision(node);
    const steps = TEMPLATE_UPGRADES.filter((u) => u.kind === kind && u.revision > from);
    if (steps.length === 0) continue;
    let level = inside;
    for (const step of steps) {
      if (level.blocks.some((b) => b.definition === step.definition)) continue;
      // Free on every level, the node's inside as it is now included.
      const id = nextInstanceIdIn({ ...wf, blocks: [...wf.blocks, { ...node, config: { ...node.config, workflow: level } }] }, step.definition);
      level = { ...level, blocks: [...level.blocks, { id, definition: step.definition, config: {} }] };
      // `connect` leaves the level as it is when the Eingang does not carry the kind.
      const input = level.blocks.find((b) => b.definition === INPUT_NODE_ID);
      if (input) level = connect(level, input.id, id, step.takes);
    }
    const revision = Math.max(...steps.map((s) => s.revision));
    wf = { ...wf, blocks: wf.blocks.map((b) => (b.id === node.id ? { ...b, config: { ...b.config, workflow: level, revision } } : b)) };
  }
  return wf;
}

/**
 * The wires between workflow kinds that Fassung 2 draws (the seven of a new project, plus where a
 * kind switched on later belongs). `addWorkflowKindWired` makes the ones whose other end is there.
 */
export const KIND_WIRES: readonly { from: WorkflowKind; to: WorkflowKind; kind: PortKind }[] = [
  { from: 'planning', to: 'quantities', kind: 'list' },
  { from: 'reference-lvs', to: 'positions', kind: 'positions' },
  { from: 'templates', to: 'positions', kind: 'positions' },
  { from: 'templates', to: 'texts', kind: 'text' },
  { from: 'products', to: 'texts', kind: 'text' },
  { from: 'positions', to: 'lv-assembly', kind: 'positions' },
  { from: 'quantities', to: 'lv-assembly', kind: 'positions' },
  { from: 'overarching', to: 'lv-assembly', kind: 'positions' },
  { from: 'texts', to: 'lv-assembly', kind: 'text' },
  { from: 'lv-assembly', to: 'prices', kind: 'lv' },
  { from: 'lv-assembly', to: 'cost-check', kind: 'lv' },
  { from: 'lv-assembly', to: 'output', kind: 'lv' },
  { from: 'lv-assembly', to: 'proof-lv', kind: 'lv' },
];

/** The first top-level Workflow node of `kind`. */
export function kindNodeOf(root: Workflow, kind: WorkflowKind): BlockInstance | undefined {
  return root.blocks.find((b) => workflowKindOf(b) === kind);
}

/** Does the top level hold Workflow nodes of a kind (the LV track's graph since `lvprojekt/4`)? */
export function isKindGraph(root: Workflow): boolean {
  return root.blocks.some((b) => workflowKindOf(b) !== null);
}

/**
 * `addWorkflowKind`, then the wires of `KIND_WIRES` to and from the nodes of the other kinds that are
 * there (the first node of each), each made through `applyProposal`. A wire that cannot be made is
 * left out: what is missing, „Verbindungen vorschlagen“ offers.
 */
export function addWorkflowKindWired(root: Workflow, kind: WorkflowKind): { workflow: Workflow; id: string } {
  const added = addWorkflowKind(root, kind);
  let wf = added.workflow;
  for (const w of KIND_WIRES) {
    if (w.from !== kind && w.to !== kind) continue;
    const from = w.from === kind ? added.id : kindNodeOf(wf, w.from)?.id;
    const to = w.to === kind ? added.id : kindNodeOf(wf, w.to)?.id;
    if (!from || !to || from === to) continue;
    const r = applyProposal(wf, { from, to, kind: w.kind });
    if (r.ok) wf = r.workflow;
  }
  return { workflow: wf, id: added.id };
}

/** The kind whose template holds a block of `definition`, or null (`lv` answers „LV zusammenstellen“). */
export function templateKindOf(definition: string): WorkflowKind | null {
  for (const k of WORKFLOW_KINDS) {
    if (k.template().blocks.some((b) => b.definition === definition)) return k.kind;
  }
  return null;
}

/**
 * Rename one block on one level: its id, its wires and its place. For a block just added on a level
 * whose plain id is taken on another level (`nextInstanceIdIn`).
 */
export function renameBlockOnLevel(level: Workflow, from: string, to: string): Workflow {
  if (from === to) return level;
  const positions = level.positions
    ? Object.fromEntries(Object.entries(level.positions).map(([id, p]) => [id === from ? to : id, p]))
    : undefined;
  return {
    ...level,
    blocks: level.blocks.map((b) => (b.id === from ? { ...b, id: to } : b)),
    connections: level.connections.map((c) => ({ ...c, from: c.from === from ? to : c.from, to: c.to === from ? to : c.to })),
    ...(positions ? { positions } : {}),
  };
}
