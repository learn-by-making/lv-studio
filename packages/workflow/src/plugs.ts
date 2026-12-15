import type { PortKind } from './catalogue.js';
import { changeWorkflowAtPath, validPath, workflowAtPath } from './nesting.js';
import { INPUT_NODE_ID, OUTPUT_NODE_ID } from './nodes.js';
import { hasPlugList, type Plug, plugLabel, readPlugs } from './plug.js';
import type { PlugRole } from './plug-role.js';
import { inputKinds, outputKinds, PORT_NAME } from './ports.js';
import { type BlockInstance, type Connection, connectionProblem, definitionOf, innerWorkflow, instanceLabel, type Workflow } from './workflow.js';

/**
 * Changing the plugs of Eingang and Ausgang (reading them is `plug.ts`).
 *
 * - A plug takes its kind from the **first cable** (`plugConnection`) and shows the kind's name
 *   („Räume“, „LV“), never the name of the port at the other end: one plug can carry
 *   cables from several sources. A plug of a kind the block already has is refused: one plug per
 *   kind, wires stay keyed by kind.
 * - A plug with no cable on either side — inside on its Eingang or Ausgang, outside on the Workflow
 *   node — is free again (`settlePlugs`); a name given by hand stays.
 * - The node window sets the number of plugs, adds one, removes a plug without cable and renames
 *   (`editPlugs`).
 * - Files before `lvstudio/5` carried a `kinds` list (often every kind); `plugsFromKinds` keeps the
 *   kinds with a cable inside or outside and drops the rest.
 */

/** In: the plugs a block takes on (Ausgang, a Workflow node's inputs); out: the ones it hands on. */
export type PlugSide = 'in' | 'out';

/** The boundary block that holds the plugs of `block` on `side`, or null when it has none. */
export function plugHolder(block: BlockInstance, side: PlugSide): BlockInstance | null {
  if (block.definition === INPUT_NODE_ID) return side === 'out' ? block : null;
  if (block.definition === OUTPUT_NODE_ID) return side === 'in' && hasPlugList(block.config) ? block : null;
  const inside = innerWorkflow(block);
  if (!inside) return null;
  const definition = side === 'in' ? INPUT_NODE_ID : OUTPUT_NODE_ID;
  return inside.blocks.find((b) => b.definition === definition && hasPlugList(b.config)) ?? null;
}

/** One port of a node as drawn: its kind (null: a free plug), its name, and its plug number. */
export interface PortSlot {
  kind: PortKind | null;
  /** The name shown; null for a free plug without a name (the layout says „frei“). */
  label: string | null;
  /** Its place in the plug list, or null for a block without plugs. */
  plug: number | null;
}

/**
 * The ports of `block` on `side`, in the order drawn: for an Eingang, an Ausgang and a Workflow node
 * its plugs (free ones too), for any other block its kinds with their names.
 */
export function portSlots(block: BlockInstance, side: PlugSide): PortSlot[] {
  const def = definitionOf(block);
  const kinds = def ? (side === 'in' ? inputKinds(def) : outputKinds(def)) : [];
  const labels = (side === 'in' ? def?.inputLabels : def?.outputLabels) ?? {};
  const holder = plugHolder(block, side);
  // Outside, a Workflow node does not offer the plugs of its Eingang that hold a file (KA3).
  const outside = holder !== null && holder !== block;
  const slots: PortSlot[] = holder
    ? readPlugs(holder.config).flatMap((p, i) => (outside && p.source ? [] : [{ kind: p.kind ?? null, label: plugLabel(p), plug: i }]))
    : [];
  // Kinds no plug lists (a catalogue block; a second Eingang inside a node) follow as they are.
  for (const k of kinds) {
    if (!slots.some((s) => s.kind === k)) slots.push({ kind: k, label: labels[k] ?? PORT_NAME[k], plug: null });
  }
  return slots;
}

/** The name of `block`'s port of `kind` on `side`: a plug's or a port's own name, else the kind's. */
export function portLabel(block: BlockInstance, side: PlugSide, kind: PortKind): string {
  return portSlots(block, side).find((s) => s.kind === kind)?.label ?? PORT_NAME[kind];
}

function withPlugs(block: BlockInstance, plugs: readonly Plug[]): BlockInstance {
  const { kinds: _, ...config } = block.config;
  return { ...block, config: { ...config, plugs: plugs.map((p) => ({ ...p })) } };
}

/** `level` with the plugs of `blockId` on `side` replaced (inside a Workflow node: on its Eingang or Ausgang). */
function changePlugs(level: Workflow, blockId: string, side: PlugSide, change: (plugs: Plug[]) => Plug[]): Workflow {
  return {
    ...level,
    blocks: level.blocks.map((b) => {
      if (b.id !== blockId) return b;
      const holder = plugHolder(b, side);
      if (!holder) return b;
      const fresh = withPlugs(holder, change(readPlugs(holder.config)));
      if (holder === b) return fresh;
      const inside = innerWorkflow(b) as Workflow;
      return { ...b, config: { ...b.config, workflow: { ...inside, blocks: inside.blocks.map((x) => (x.id === holder.id ? fresh : x)) } } };
    }),
  };
}

/** „OUT“, „IN“, „Der Knoten „Mengen““ — who holds the plug, for a reason. */
function holderWord(block: BlockInstance): string {
  if (block.definition === INPUT_NODE_ID) return 'IN';
  if (block.definition === OUTPUT_NODE_ID) return 'OUT';
  return `Der Knoten „${instanceLabel(block)}“`;
}

export type PlugResult = { ok: true; workflow: Workflow } | { ok: false; reason: string };

/**
 * Give plug `index` of `blockId` (on `level`) on `side` the kind `kind`; a name given by hand stays,
 * else the plug shows the kind's name. Unchanged when it has that kind already; refused when
 * it carries another kind, or another plug of the block carries `kind`.
 */
export function adoptPlug(level: Workflow, blockId: string, side: PlugSide, index: number, kind: PortKind): PlugResult {
  const block = level.blocks.find((b) => b.id === blockId);
  const holder = block ? plugHolder(block, side) : null;
  if (!block || !holder) return { ok: false, reason: 'Diesen Stecker gibt es hier nicht.' };
  const plugs = readPlugs(holder.config);
  const plug = plugs[index];
  if (!plug) return { ok: false, reason: 'Diesen Stecker gibt es hier nicht.' };
  if (plug.source && side === 'in' && block.definition !== INPUT_NODE_ID) {
    return { ok: false, reason: `Der Stecker „${plugLabel(plug)}“ liest eine Datei der Ablage und nimmt kein Kabel.` };
  }
  if (plug.kind === kind) return { ok: true, workflow: level };
  if (plug.kind) return { ok: false, reason: `Der Stecker „${plugLabel(plug)}“ trägt schon ${PORT_NAME[plug.kind]}.` };
  const other = plugs.find((p) => p.kind === kind);
  if (other) {
    return { ok: false, reason: `${holderWord(block)} hat schon einen Stecker für ${PORT_NAME[kind]} („${plugLabel(other)}“). Das Kabel dort anstecken.` };
  }
  const taken: Plug = { ...(plug.renamed && plug.name ? { kind, name: plug.name, renamed: true } : { kind }), ...(plug.role ? { role: plug.role } : {}) };
  return { ok: true, workflow: changePlugs(level, blockId, side, (all) => all.map((p, i) => (i === index ? taken : p))) };
}

/** Where a cable meets a free plug: the block holding it (or the Workflow node), which side, which plug. */
export interface PlugEnd {
  block: string;
  side: PlugSide;
  plug: number;
}

/**
 * A cable `from` → `to` of `kind` that ends on a free plug (`end`): `level` with that plug holding
 * `kind`, ready for `connect()`; refused with the reason when
 * the plug cannot take it or the wire would not fit (`connectionProblem()`). The wire itself is not
 * made here — the layout's connect action makes and logs it.
 */
export function plugConnection(level: Workflow, from: string, to: string, kind: PortKind, end: PlugEnd): PlugResult {
  const r = adoptPlug(level, end.block, end.side, end.plug, kind);
  if (!r.ok) return r;
  const problem = connectionProblem(r.workflow, from, to, kind);
  return problem ? { ok: false, reason: problem } : r;
}

/** Is a wire on `level` (or outside, on the node `nodeId` one level up) on `holder`'s plug of `kind`? */
function cabled(level: Workflow, holder: BlockInstance, kind: PortKind, outside: readonly Connection[], nodeId: string | null): boolean {
  const input = holder.definition === INPUT_NODE_ID;
  const inner = level.connections.some((c) => (input ? c.from === holder.id && c.fromPort === kind : c.to === holder.id && c.toPort === kind));
  if (inner || nodeId === null) return inner;
  return outside.some((c) => (input ? c.to === nodeId && c.toPort === kind : c.from === nodeId && c.fromPort === kind));
}

/** A plug without cable: free again, a name given by hand and its Rolle kept. */
function freed(p: Plug): Plug {
  return { ...(p.renamed && p.name ? { name: p.name, renamed: true } : {}), ...(p.role ? { role: p.role } : {}) };
}

/**
 * Every plug in `root` (every level) that has a kind but no cable on either side becomes free. Run
 * after a wire or a block is removed. Returns `root` itself when nothing changed.
 */
export function settlePlugs(root: Workflow): Workflow {
  const walk = (level: Workflow, outside: readonly Connection[], nodeId: string | null): Workflow => {
    let changed = false;
    const blocks = level.blocks.map((b) => {
      if ((b.definition === INPUT_NODE_ID || b.definition === OUTPUT_NODE_ID) && Array.isArray(b.config.plugs)) {
        const plugs = readPlugs(b.config);
        // A plug that holds a file keeps it without a cable: the file is its source.
        const next = plugs.map((p) => (p.kind && !p.source && !cabled(level, b, p.kind, outside, nodeId) ? freed(p) : p));
        if (next.every((p, i) => p === plugs[i])) return b;
        changed = true;
        return withPlugs(b, next);
      }
      const inside = innerWorkflow(b);
      if (!inside) return b;
      const fresh = walk(inside, level.connections, b.id);
      if (fresh === inside) return b;
      changed = true;
      return { ...b, config: { ...b.config, workflow: fresh } };
    });
    return changed ? { ...level, blocks } : level;
  };
  return walk(root, [], null);
}

/** The wires one level up that reach the node `path` ends in, and its id; none on the top level. */
function outsideOf(root: Workflow, path: readonly string[]): { outside: readonly Connection[]; nodeId: string | null } {
  if (path.length === 0) return { outside: [], nodeId: null };
  return { outside: workflowAtPath(root, path.slice(0, -1)).connections, nodeId: path[path.length - 1] as string };
}

/** Is plug `index` of the Eingang or Ausgang `blockId` on the level `path` cabled, inside or outside? */
export function plugInUse(root: Workflow, path: readonly string[], blockId: string, index: number): boolean {
  const valid = validPath(root, path);
  const level = workflowAtPath(root, valid);
  const holder = level.blocks.find((b) => b.id === blockId);
  const kind = holder ? readPlugs(holder.config)[index]?.kind : undefined;
  if (!holder || !kind) return false;
  const { outside, nodeId } = outsideOf(root, valid);
  return cabled(level, holder, kind, outside, nodeId);
}

/** What the node window of an Eingang or Ausgang does with its plugs. */
export type PlugEdit =
  | { op: 'add' }
  | { op: 'remove'; index: number }
  | { op: 'rename'; index: number; name: string }
  | { op: 'count'; count: number }
  /** NE14: the plug's Rolle, chosen from the fixed list; null takes it away. Only on IN. */
  | { op: 'role'; index: number; role: PlugRole | null };

/** Most plugs an Eingang or Ausgang can hold: one per kind, plus room for free ones. */
export const MAX_PLUGS = 15;

/**
 * Change the plugs of the Eingang or Ausgang `blockId` on the level `path` of `root`. A plug with a
 * cable is not removed (lowering the count removes free plugs from the end only); an empty name
 * gives the plug back its kind's name.
 */
export function editPlugs(root: Workflow, path: readonly string[], blockId: string, edit: PlugEdit): PlugResult {
  const valid = validPath(root, path);
  const level = workflowAtPath(root, valid);
  const block = level.blocks.find((b) => b.id === blockId);
  if (!block || (block.definition !== INPUT_NODE_ID && block.definition !== OUTPUT_NODE_ID)) {
    return { ok: false, reason: 'Stecker haben nur IN und OUT eines Workflows.' };
  }
  // An Ausgang placed by hand without a plug list starts its list with the kinds wired into it.
  const start = hasPlugList(block.config) ? readPlugs(block.config) : [...new Set(level.connections.filter((c) => c.to === blockId).map((c) => c.toPort))].map((kind): Plug => ({ kind }));
  const used = (i: number) => {
    // A wire from a plug that holds a file names it.
    if (level.connections.some((c) => c.from === blockId && c.plug === i)) return true;
    const kind = start[i]?.kind;
    if (!kind || start[i]?.source) return false;
    const { outside, nodeId } = outsideOf(root, valid);
    return cabled(level, block, kind, outside, nodeId);
  };
  let plugs: Plug[];
  // The old place of each plug kept, so the wires that name a plug follow it.
  let kept: number[] = start.map((_, i) => i);
  switch (edit.op) {
    case 'add':
      if (start.length >= MAX_PLUGS) return { ok: false, reason: `Mehr als ${MAX_PLUGS} Stecker hat ${block.definition === INPUT_NODE_ID ? 'IN' : 'OUT'} nicht.` };
      plugs = [...start, {}];
      break;
    case 'remove': {
      const p = start[edit.index];
      if (!p) return { ok: false, reason: 'Diesen Stecker gibt es hier nicht.' };
      if (used(edit.index)) return { ok: false, reason: `Am Stecker „${plugLabel(p)}“ hängt ein Kabel. Erst das Kabel lösen.` };
      plugs = start.filter((_, i) => i !== edit.index);
      kept = kept.filter((i) => i !== edit.index);
      break;
    }
    case 'rename': {
      const p = start[edit.index];
      if (!p) return { ok: false, reason: 'Diesen Stecker gibt es hier nicht.' };
      const name = edit.name.trim();
      const next: Plug = { ...(name ? { ...(p.kind ? { kind: p.kind } : {}), name, renamed: true } : p.kind ? { kind: p.kind } : {}), ...(p.role ? { role: p.role } : {}) };
      plugs = start.map((x, i) => (i === edit.index ? next : x));
      break;
    }
    case 'role': {
      const p = start[edit.index];
      if (!p) return { ok: false, reason: 'Diesen Stecker gibt es hier nicht.' };
      if (block.definition !== INPUT_NODE_ID) return { ok: false, reason: 'Eine Verwendung hat nur ein Stecker von IN.' };
      const { role: _, ...rest } = p;
      plugs = start.map((x, i) => (i === edit.index ? (edit.role ? { ...rest, role: edit.role } : rest) : x));
      break;
    }
    case 'count': {
      const n = Math.max(0, Math.min(MAX_PLUGS, Math.floor(edit.count)));
      plugs = [...start];
      while (plugs.length < n) {
        plugs.push({});
        kept.push(-1);
      }
      for (let i = plugs.length - 1; i >= 0 && plugs.length > n; i -= 1) {
        if (!used(i)) {
          plugs.splice(i, 1);
          kept.splice(i, 1);
        }
      }
      if (plugs.length > n) return { ok: false, reason: `An ${plugs.length} Steckern hängt ein Kabel; weniger gehen erst, wenn eines gelöst ist.` };
      break;
    }
  }
  const fresh = withPlugs(block, plugs);
  const moved = (c: Connection): Connection => {
    if (c.from !== blockId || c.plug === undefined) return c;
    const at = kept.indexOf(c.plug);
    return at === c.plug ? c : { ...c, plug: at };
  };
  return {
    ok: true,
    workflow: changeWorkflowAtPath(root, valid, (w) => ({
      ...w,
      blocks: w.blocks.map((b) => (b.id === blockId ? fresh : b)),
      connections: w.connections.map(moved),
    })),
  };
}

/**
 * The format step to `lvstudio/5`: every Eingang and Ausgang that has no plug list yet gets one
 * from its `kinds` (an Ausgang placed by hand: the kinds wired into it) — only the kinds with a cable
 * inside or outside, each by its kind's name. One without any gets one free plug. Nested nodes
 * first. Idempotent: a block with `plugs` is left alone.
 */
export function plugsFromKinds(root: Workflow): Workflow {
  const walk = (level: Workflow, parent: Workflow | null, nodeId: string | null): Workflow => {
    let changed = false;
    // Nodes first, then this level.
    let blocks = level.blocks.map((b) => {
      const inside = innerWorkflow(b);
      if (!inside) return b;
      const fresh = walk(inside, level, b.id);
      if (fresh === inside) return b;
      changed = true;
      return { ...b, config: { ...b.config, workflow: fresh } };
    });
    const here: Workflow = changed ? { ...level, blocks } : level;
    blocks = here.blocks.map((b) => {
      if ((b.definition !== INPUT_NODE_ID && b.definition !== OUTPUT_NODE_ID) || Array.isArray(b.config.plugs)) return b;
      const input = b.definition === INPUT_NODE_ID;
      const listed = Array.isArray(b.config.kinds)
        ? readPlugs(b.config).map((p) => p.kind as PortKind)
        : input
          ? []
          : [...new Set(here.connections.filter((c) => c.to === b.id).map((c) => c.toPort))];
      const outside = parent?.connections ?? [];
      const plugs = listed.filter((k) => cabled(here, b, k, outside, nodeId)).map((kind): Plug => ({ kind }));
      changed = true;
      return withPlugs(b, plugs.length > 0 ? plugs : [{}]);
    });
    return changed ? { ...here, blocks } : level;
  };
  return walk(root, null, null);
}

/**
 * The file `file` (a name in the Ablage) as the source of a plug of the Eingang `inId` on the level
 * `path`: the plug that holds this file already, else a free plug without cable, else a new one. The
 * file decides the kind (`kind`). Returns the workflow and the plug's place; refused with a German
 * reason when the Eingang has no room for another plug.
 */
export function plugFileSet(
  root: Workflow,
  path: readonly string[],
  inId: string,
  file: string,
  kind: PortKind,
  /** The plug to give the file; without: the plug that holds it, a free one, or a new one. */
  at?: number,
): { ok: true; workflow: Workflow; plug: number } | { ok: false; reason: string } {
  const valid = validPath(root, path);
  const level = workflowAtPath(root, valid);
  const block = level.blocks.find((b) => b.id === inId);
  if (!block || block.definition !== INPUT_NODE_ID) return { ok: false, reason: 'Dateien lädt nur IN.' };
  const plugs = readPlugs(block.config);
  let index = at ?? plugs.findIndex((p) => p.source?.file === file);
  if (at !== undefined) {
    const there = plugs[at];
    if (!there) return { ok: false, reason: 'Diesen Stecker gibt es hier nicht.' };
    if (there.kind && !there.source && plugInUse(root, valid, inId, at)) {
      return { ok: false, reason: `Am Stecker „${plugLabel(there)}“ hängt ein Kabel von außen; eine Datei geht nur an einen freien Stecker.` };
    }
  }
  if (index < 0) index = plugs.findIndex((p, i) => !p.kind && !p.source && !plugInUse(root, valid, inId, i));
  if (index < 0) {
    if (plugs.length >= MAX_PLUGS) return { ok: false, reason: `Mehr als ${MAX_PLUGS} Stecker hat IN nicht.` };
    index = plugs.length;
  }
  const old = plugs[index];
  // The plug's Rolle stays: it says what the plug is for, whatever file it reads (NE14).
  const next: Plug = { kind, ...(old?.renamed && old.name ? { name: old.name, renamed: true } : {}), source: { file }, ...(old?.role ? { role: old.role } : {}) };
  const all = [...plugs];
  all[index] = next;
  const fresh = withPlugs(block, all);
  return {
    ok: true,
    plug: index,
    workflow: changeWorkflowAtPath(root, valid, (w) => ({ ...w, blocks: w.blocks.map((b) => (b.id === inId ? fresh : b)) })),
  };
}

/**
 * Plug `index` of the Eingang `inId` gives up its file: free again, and every wire from it goes
 * (it carried only that file).
 */
export function plugFileClear(root: Workflow, path: readonly string[], inId: string, index: number): Workflow {
  const valid = validPath(root, path);
  return changeWorkflowAtPath(root, valid, (w) => ({
    ...w,
    blocks: w.blocks.map((b) => {
      if (b.id !== inId || b.definition !== INPUT_NODE_ID) return b;
      return withPlugs(b, readPlugs(b.config).map((p, i) => (i === index ? freed(p) : p)));
    }),
    connections: w.connections.filter((c) => !(c.from === inId && c.plug === index)),
  }));
}
