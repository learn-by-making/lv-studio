import type { PortKind } from './catalogue.js';
import { OUTPUT_NODE_ID, INPUT_NODE_ID, WORKFLOW_NODE_ID } from './nodes.js';
import { hasPlugList, type Plug, readPlugs } from './plug.js';
import { PORT_NAME } from './ports.js';
import {
  type BlockInstance,
  type Connection,
  definitionOf,
  executionOrder,
  type NodePosition,
  innerWorkflow,
  instanceLabel,
  nextInstanceId,
  type Workflow,
} from './workflow.js';

/**
 * Nesting: several blocks become one Workflow node, and a Workflow node opens up
 * again. Like a subgraph in a node program, the node keeps its inside as a workflow with an Eingang
 * and an Ausgang; every wire that crossed the selection's edge now runs to the node from outside
 * and from the Eingang or to the Ausgang inside.
 *
 * Collapsing must not change what any block receives. A Workflow node has one port per kind, so
 * where two blocks inside took the same kind from different blocks outside — or two blocks outside
 * took it from different blocks inside — the node would hand each of them both. That is refused
 * with the reason; a merge nobody asked for is the kind of change that survives review.
 */

export type Nested =
  | { ok: true; workflow: Workflow; id: string }
  | { ok: false; reason: string };

function groupKey(ids: Iterable<string>): string {
  return [...new Set(ids)].sort().join('\u0000');
}

/** For each kind, every target must take it from the same set of sources; else the reason. */
function sameSources(
  wireList: readonly Connection[],
  destination: (c: Connection) => string,
  quelle: (c: Connection) => string,
  name: (id: string) => string,
): string | null {
  const perKind = new Map<PortKind, Map<string, string[]>>();
  for (const c of wireList) {
    const m = perKind.get(c.toPort) ?? new Map<string, string[]>();
    m.set(destination(c), [...(m.get(destination(c)) ?? []), quelle(c)]);
    perKind.set(c.toPort, m);
  }
  for (const [role, m] of perKind) {
    const sourceGroups = new Set([...m.values()].map(groupKey));
    if (sourceGroups.size > 1) {
      const destinations = [...m.keys()].map(name).map((n) => `„${n}“`);
      return `${destinations.join(' und ')} bekommen ${PORT_NAME[role]} aus verschiedenen Bausteinen; als ein Workflow bekämen sie alle beides. Bitte die Auswahl ändern.`;
    }
  }
  return null;
}

/** Positions of some ids, or undefined when none of them has one. */
function nodePositionsOf(w: Workflow, ids: Iterable<string>): Record<string, NodePosition> | undefined {
  const out: Record<string, NodePosition> = {};
  for (const id of ids) {
    const p = w.positions?.[id];
    if (p) out[id] = p;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function withoutDuplicates(wireList: Connection[]): Connection[] {
  const seen = new Set<string>();
  return wireList.filter((c) => {
    const k = `${c.from}\u0000${c.to}\u0000${c.fromPort}\u0000${c.toPort}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Put the blocks `ids` into one Workflow node named `name`. Refused, with the reason, when the
 * selection is empty, names a block that is not there, would merge inputs (see above) or would
 * close a loop through a block left outside.
 */
export function collapse(workflow: Workflow, ids: readonly string[], name = 'Workflow'): Nested {
  const selection = new Set(ids);
  if (selection.size === 0) return { ok: false, reason: 'Keine Bausteine ausgewählt.' };
  for (const id of selection) {
    if (!workflow.blocks.some((b) => b.id === id)) return { ok: false, reason: `Baustein „${id}“ ist nicht im Workflow.` };
  }
  const label = (id: string) => {
    const b = workflow.blocks.find((x) => x.id === id);
    return b ? instanceLabel(b) : id;
  };
  const insideBlocks = workflow.blocks.filter((b) => selection.has(b.id));
  const insideWires = workflow.connections.filter((c) => selection.has(c.from) && selection.has(c.to));
  const inbound = workflow.connections.filter((c) => !selection.has(c.from) && selection.has(c.to));
  const outbound = workflow.connections.filter((c) => selection.has(c.from) && !selection.has(c.to));

  const problem =
    sameSources(inbound, (c) => c.to, (c) => c.from, label) ??
    sameSources(outbound, (c) => c.to, (c) => c.from, label);
  if (problem) return { ok: false, reason: problem };

  const bare: Workflow = { id: `${workflow.id}/innen`, name, blocks: insideBlocks, connections: [] };
  const inputNodeId = nextInstanceId(bare, INPUT_NODE_ID);
  const outputNodeId = nextInstanceId({ ...bare, blocks: [...insideBlocks, { id: inputNodeId, definition: INPUT_NODE_ID, config: {} }] }, OUTPUT_NODE_ID);
  // One plug per kind, named after the port its first cable comes from where that has a name.
  const named = (wires: readonly Connection[], kind: (c: Connection) => PortKind): Plug[] =>
    [...new Set(wires.map(kind))].map((k) => {
      const first = wires.find((c) => kind(c) === k);
      const source = first ? workflow.blocks.find((b) => b.id === first.from) : undefined;
      const def = source ? definitionOf(source) : undefined;
      const name = def?.outputLabels?.[k];
      return { kind: k, ...(name ? { name } : {}) };
    });
  // Without a cable over the edge, one free plug: somewhere to plug in later.
  const orFree = (plugs: Plug[]): Plug[] => (plugs.length > 0 ? plugs : [{}]);
  const plugsIn = orFree(named(inbound, (c) => c.toPort));
  const plugsOut = orFree(named(outbound, (c) => c.fromPort));
  const insidePositions = nodePositionsOf(workflow, selection);
  const inside: Workflow = {
    id: bare.id,
    name,
    ...(insidePositions ? { positions: insidePositions } : {}),
    blocks: [
      { id: inputNodeId, definition: INPUT_NODE_ID, config: { plugs: plugsIn } },
      ...insideBlocks,
      { id: outputNodeId, definition: OUTPUT_NODE_ID, config: { plugs: plugsOut } },
    ],
    connections: withoutDuplicates([
      ...insideWires,
      ...inbound.map((c): Connection => ({ from: inputNodeId, to: c.to, fromPort: c.toPort, toPort: c.toPort })),
      ...outbound.map((c): Connection => ({ from: c.from, to: outputNodeId, fromPort: c.fromPort, toPort: c.fromPort })),
    ]),
  };

  const rest = workflow.blocks.filter((b) => !selection.has(b.id));
  const nodeId = nextInstanceId({ ...workflow, blocks: rest }, WORKFLOW_NODE_ID);
  const node: BlockInstance = { id: nodeId, definition: WORKFLOW_NODE_ID, label: name, config: { workflow: inside } };
  // The node takes the place of the first selected block, so the order of the list stays readable.
  const firstItem = workflow.blocks.findIndex((b) => selection.has(b.id));
  const blocks = [...workflow.blocks.slice(0, firstItem).filter((b) => !selection.has(b.id)), node, ...workflow.blocks.slice(firstItem).filter((b) => !selection.has(b.id))];
  // The node sits where the first selected block that had a position sat.
  const place = [...selection].map((id) => workflow.positions?.[id]).find(Boolean);
  const outsidePositions = { ...nodePositionsOf(workflow, rest.map((b) => b.id)), ...(place ? { [nodeId]: place } : {}) };
  const result: Workflow = {
    ...workflow,
    ...(workflow.positions || place ? { positions: outsidePositions } : {}),
    blocks,
    connections: withoutDuplicates([
      ...workflow.connections.filter((c) => !selection.has(c.from) && !selection.has(c.to)),
      ...inbound.map((c): Connection => ({ from: c.from, to: nodeId, fromPort: c.fromPort, toPort: c.toPort })),
      ...outbound.map((c): Connection => ({ from: nodeId, to: c.to, fromPort: c.fromPort, toPort: c.toPort })),
    ]),
  };
  if (executionOrder(result) === null) {
    return {
      ok: false,
      reason: 'Das ergäbe einen Kreis: ein Baustein außerhalb der Auswahl liegt zwischen zwei ausgewählten. Ihn mit auswählen oder die Auswahl verkleinern.',
    };
  }
  return { ok: true, workflow: result, id: nodeId };
}

/**
 * Open a Workflow node one level: its blocks return into this workflow, the wires through its
 * Eingang and Ausgang are joined again. A block whose id is taken outside gets the next free one;
 * `id` in the result is the node that was opened.
 */
export function expand(workflow: Workflow, nodeId: string): Nested {
  const node = workflow.blocks.find((b) => b.id === nodeId);
  if (!node) return { ok: false, reason: `Baustein „${nodeId}“ ist nicht im Workflow.` };
  if (node.definition !== WORKFLOW_NODE_ID) return { ok: false, reason: `„${instanceLabel(node)}“ ist kein Workflow.` };
  const inside = innerWorkflow(node);
  if (!inside) return { ok: false, reason: `„${instanceLabel(node)}“ enthält keinen lesbaren Workflow.` };

  const boundary = new Set(inside.blocks.filter((b) => b.definition === INPUT_NODE_ID || b.definition === OUTPUT_NODE_ID).map((b) => b.id));
  const inputs = new Set(inside.blocks.filter((b) => b.definition === INPUT_NODE_ID).map((b) => b.id));
  const outputs = new Set(inside.blocks.filter((b) => b.definition === OUTPUT_NODE_ID).map((b) => b.id));

  // Ids: taken outside (other than by the node itself) means renamed.
  let outside: Workflow = { ...workflow, blocks: workflow.blocks.filter((b) => b.id !== nodeId) };
  const newId = new Map<string, string>();
  const back: BlockInstance[] = [];
  for (const b of inside.blocks) {
    if (boundary.has(b.id)) continue;
    const id = outside.blocks.some((x) => x.id === b.id) ? nextInstanceId(outside, b.definition) : b.id;
    newId.set(b.id, id);
    const fresh = { ...b, id };
    back.push(fresh);
    outside = { ...outside, blocks: [...outside.blocks, fresh] };
  }
  const n = (id: string) => newId.get(id) ?? id;

  const inboundOutside = workflow.connections.filter((c) => c.to === nodeId);
  const outboundOutside = workflow.connections.filter((c) => c.from === nodeId);
  const inboundInside = inside.connections.filter((c) => inputs.has(c.from) && !boundary.has(c.to));
  const outboundInside = inside.connections.filter((c) => outputs.has(c.to) && !boundary.has(c.from));
  // A wire straight from the Eingang to the Ausgang hands a kind through the node unchanged.
  const through = inside.connections.filter((c) => inputs.has(c.from) && outputs.has(c.to));

  const wireList: Connection[] = [
    ...workflow.connections.filter((c) => c.from !== nodeId && c.to !== nodeId),
    ...inside.connections
      .filter((c) => !boundary.has(c.from) && !boundary.has(c.to))
      .map((c) => ({ ...c, from: n(c.from), to: n(c.to) })),
    ...inboundOutside.flatMap((a) =>
      inboundInside.filter((i) => i.fromPort === a.toPort).map((i): Connection => ({ from: a.from, to: n(i.to), fromPort: a.fromPort, toPort: i.toPort })),
    ),
    ...outboundOutside.flatMap((a) =>
      outboundInside.filter((i) => i.toPort === a.fromPort).map((i): Connection => ({ from: n(i.from), to: a.to, fromPort: i.fromPort, toPort: a.toPort })),
    ),
    ...through.flatMap((d) =>
      inboundOutside
        .filter((a) => a.toPort === d.fromPort)
        .flatMap((a) => outboundOutside.filter((r) => r.fromPort === d.toPort).map((r): Connection => ({ from: a.from, to: r.to, fromPort: a.fromPort, toPort: r.toPort }))),
    ),
  ];

  // The blocks take the node's place in the list, and on the plane: their inner arrangement is
  // kept, its top left corner where the node was.
  const idx = workflow.blocks.findIndex((b) => b.id === nodeId);
  const before = workflow.blocks.slice(0, idx);
  const after = workflow.blocks.slice(idx + 1);
  const { [nodeId]: knotenOrt, ...outsidePositions } = workflow.positions ?? {};
  const insidePlaces = back.flatMap((b) => {
    const old = [...newId].find(([, fresh]) => fresh === b.id)?.[0] ?? b.id;
    const p = inside.positions?.[old];
    return p ? [[b.id, p] as const] : [];
  });
  const minX = Math.min(...insidePlaces.map(([, p]) => p.x));
  const minY = Math.min(...insidePlaces.map(([, p]) => p.y));
  const basis = knotenOrt ?? { x: minX, y: minY };
  const nodePositions: Record<string, NodePosition> = { ...outsidePositions };
  for (const [id, p] of insidePlaces) nodePositions[id] = { x: basis.x + p.x - minX, y: basis.y + p.y - minY };
  return {
    ok: true,
    workflow: {
      ...workflow,
      blocks: [...before, ...back, ...after],
      connections: withoutDuplicates(wireList),
      ...(workflow.positions || insidePlaces.length > 0 ? { positions: nodePositions } : {}),
    },
    id: nodeId,
  };
}

/* ---------- levels: the workflow the Baukasten shows when the planner stepped into nodes ---------- */

/**
 * The part of `pfad` (ids of Workflow nodes, outermost first) that still leads somewhere: a node
 * removed or opened meanwhile ends the path there, so a stale path shows the nearest level that is
 * still there instead of nothing.
 */
export function validPath(workflow: Workflow, path: readonly string[]): string[] {
  const out: string[] = [];
  let w = workflow;
  for (const id of path) {
    const b = w.blocks.find((x) => x.id === id);
    const inside = b ? innerWorkflow(b) : null;
    if (!inside) break;
    out.push(id);
    w = inside;
  }
  return out;
}

/** The workflow at the end of `pfad` (the top level for an empty one). */
export function workflowAtPath(workflow: Workflow, path: readonly string[]): Workflow {
  let w = workflow;
  for (const id of validPath(workflow, path)) {
    const b = w.blocks.find((x) => x.id === id);
    w = (b && innerWorkflow(b)) || w;
  }
  return w;
}

/** `workflow` with the level at the end of `pfad` replaced by `aendern(level)`. Unchanged when it returns the same. */
export function changeWorkflowAtPath(workflow: Workflow, path: readonly string[], change: (w: Workflow) => Workflow): Workflow {
  const valid = validPath(workflow, path);
  const deep = (w: Workflow, rest: readonly string[]): Workflow => {
    if (rest.length === 0) return change(w);
    const [id, ...remaining] = rest;
    const b = w.blocks.find((x) => x.id === id);
    const inside = b ? innerWorkflow(b) : null;
    if (!b || !inside) return w;
    const fresh = deep(inside, remaining);
    if (fresh === inside) return w;
    return { ...w, blocks: w.blocks.map((x) => (x.id === id ? { ...x, config: { ...x.config, workflow: fresh } } : x)) };
  };
  return deep(workflow, valid);
}

/** The names along `pfad` for the path line: „Gruppe › Innen“. */
export function pathNames(workflow: Workflow, path: readonly string[]): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  let w = workflow;
  for (const id of validPath(workflow, path)) {
    const b = w.blocks.find((x) => x.id === id);
    if (!b) break;
    out.push({ id, name: instanceLabel(b) });
    w = innerWorkflow(b) ?? w;
  }
  return out;
}

/** The id a block on this level has in a run report: `gruppe/innen/baustein`. */
export function reportId(path: readonly string[], id: string): string {
  return [...path, id].join('/');
}

/* ---------- every level: finding a block wherever it sits ---------- */

/** A block and the path of Workflow nodes it sits in (empty: the top level). */
export interface FoundBlock {
  path: string[];
  block: BlockInstance;
}

/**
 * Every block on every level, the top level first and then each node's inside in the order of the
 * list. A module that looks for „its“ block asks here, so a block the planner moved into a Workflow
 * node is still found — and the top level wins where the same block sits twice.
 */
export function allBlocks(workflow: Workflow): FoundBlock[] {
  const out: FoundBlock[] = [];
  const offen: { path: string[]; w: Workflow }[] = [{ path: [], w: workflow }];
  for (let i = 0; i < offen.length; i += 1) {
    const { path, w } = offen[i] as { path: string[]; w: Workflow };
    for (const block of w.blocks) {
      out.push({ path, block });
      const inside = innerWorkflow(block);
      if (inside) offen.push({ path: [...path, block.id], w: inside });
    }
  }
  return out;
}

/** The first block on any level that `passt`, with its path. */
export function findBlock(workflow: Workflow, fits: (b: BlockInstance) => boolean): FoundBlock | undefined {
  return allBlocks(workflow).find((f) => fits(f.block));
}

/** The first block of this definition on any level. */
export function blockOf(workflow: Workflow, definition: string): BlockInstance | undefined {
  return findBlock(workflow, (b) => b.definition === definition)?.block;
}

/** Is there a block of this definition on any level? */
export function hasBlock(workflow: Workflow, definition: string): boolean {
  return blockOf(workflow, definition) !== undefined;
}

/** The block with this id on any level (the top level first), with its path. */
export function blockWithId(workflow: Workflow, id: string): FoundBlock | undefined {
  return findBlock(workflow, (b) => b.id === id);
}

/** `workflow` with the block `id` changed on the level it sits on; unchanged when there is none. */
export function changeBlock(workflow: Workflow, id: string, change: (b: BlockInstance) => BlockInstance): Workflow {
  const f = blockWithId(workflow, id);
  if (!f) return workflow;
  return changeWorkflowAtPath(workflow, f.path, (w) => ({ ...w, blocks: w.blocks.map((b) => (b.id === id ? change(b) : b)) }));
}

/**
 * Add a connection to a Workflow node from inside: a plug of one more kind on its
 * Eingang (what the node takes from outside) or its Ausgang (what it hands out). `innen` is the
 * workflow inside the node; the node's ports outside follow from it (`definitionOf`), so the wires
 * outside are judged by `connectionProblem()` like any other. A free plug takes the kind (the first
 * free one without a name of its own, else the first free one); without one a plug is added, and
 * without an Eingang or Ausgang one is added. `name` names the plug as if by hand (left out: the
 * kind's name).
 * Refused, with the reason, when the kind is there already, or the Ausgang was placed by hand and
 * takes every kind anyway.
 */
export function addPorts(
  inside: Workflow,
  direction: 'eingang' | 'ausgang',
  role: PortKind,
  name?: string,
): Nested {
  const definition = direction === 'eingang' ? INPUT_NODE_ID : OUTPUT_NODE_ID;
  const word = direction === 'eingang' ? 'IN' : 'OUT';
  const boundary = inside.blocks.filter((b) => b.definition === definition);
  const holder = boundary.find((b) => hasPlugList(b.config));
  const fresh: Plug = { kind: role, ...(name && name !== PORT_NAME[role] ? { name, renamed: true } : {}) };
  if (!holder && boundary.length > 0) {
    return { ok: false, reason: `${word} nimmt jede Art; was innen dort ankommt, gibt der Knoten außen weiter.` };
  }
  if (!holder) {
    const id = nextInstanceId(inside, definition);
    return { ok: true, workflow: { ...inside, blocks: [...inside.blocks, { id, definition, config: { plugs: [fresh] } }] }, id };
  }
  const plugs = readPlugs(holder.config);
  if (plugs.some((p) => p.kind === role)) return { ok: false, reason: `${word} hat schon ${PORT_NAME[role]}.` };
  const free = plugs.findIndex((p) => !p.kind && !p.name);
  const at = free >= 0 ? free : plugs.findIndex((p) => !p.kind);
  const next = at >= 0 ? plugs.map((p, i) => (i === at ? (p.renamed ? { kind: role, name: p.name as string, renamed: true } : fresh) : p)) : [...plugs, fresh];
  const { kinds: _, ...config } = holder.config;
  return {
    ok: true,
    workflow: { ...inside, blocks: inside.blocks.map((b) => (b.id === holder.id ? { ...b, config: { ...config, plugs: next } } : b)) },
    id: holder.id,
  };
}

/* ---------- Q40: a Workflow contains no Workflows ---------- */

/** The German reason a Workflow node is refused inside a Workflow (grilling 7 Dec 2026, Q40; NE16.7). */
export const WORKFLOW_IN_WORKFLOW =
  'Ein Workflow enthält keine Workflows: Workflows stehen nebeneinander auf der Ebene der Vergabeeinheit.';

/**
 * Whether Workflow nodes may be put on the level `path` (a Baukasten path, `[]` the top level), together with
 * the blocks `bringing` that go there with them (a selection to collapse, a palette workflow's inside): refused
 * inside a Workflow node, and anywhere a Workflow node would end up inside another. `null`: allowed.
 * The one rule every place that inserts a node asks (`addBlockToWorkflow`, `kitCollapse`, the palette).
 */
export function workflowInWorkflowProblem(path: readonly string[], bringing: readonly BlockInstance[] = []): string | null {
  if (path.length > 0) return WORKFLOW_IN_WORKFLOW;
  return bringing.some((b) => b.definition === WORKFLOW_NODE_ID) ? WORKFLOW_IN_WORKFLOW : null;
}

/**
 * Every Workflow node that stands inside another Workflow node, on every level (a project from before the rule,
 * or a file written elsewhere). Such a project opens as it is and is never changed: this only names them, so
 * the node can say it (`nodeState()`, warning `workflowImWorkflow`).
 */
export function workflowsInWorkflows(root: Workflow): FoundBlock[] {
  return allBlocks(root).filter((f) => f.path.length > 0 && f.block.definition === WORKFLOW_NODE_ID);
}
