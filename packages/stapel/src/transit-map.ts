import {
  blockCode,
  definitionOf,
  executionOrder,
  INPUT_NODE_ID,
  innerWorkflow,
  instanceLabel,
  isWorkBlock,
  mainLvBlock,
  OUTPUT_NODE_ID,
  PORT_NAME,
  portLabel,
  type PortKind,
  WORKFLOW_NODE_ID,
  type Workflow,
} from '@lv-studio/workflow';
import { lastRunStates } from './last-run.js';
import { isLvTrack, type LvWorkflowNode, workflowNodesOf } from './lv-track.js';
import { phasesOf } from './phases.js';
import { type ProjectGraph, projectGraph } from './project-graph.js';
import { NODE_STATES, type OutputName, type NodeState, type PhaseKey, type ProjectStack, type Track } from './types.js';

/**
 * The Fahrplan: the project drawn like
 * a transit map. Every Spur is a **line**, its blocks in the order they run are its **stations**,
 * and a Zufluss from one Spur to the next is a **transfer**. It reads the same data as the project
 * level of the Baukasten (`projectGraph`) — one truth, two pictures: the graph to wire, the map to
 * find one's way. The same data folds into a **tree** (phase › line › station).
 *
 * The LV-Erstellung (`lvprojekt/4`): each of its Workflow nodes is a line of its own, keyed
 * `${track}#${node}`, its stations the node's blocks; the wires between the nodes are transfers
 * named by the kind they carry (`PORT_NAME`). The Zuflüsse of the Spur leave from the node that makes
 * the Gewerk's LV (`mainLvBlock`; others from the last node) and arrive at the first node. Never one
 * node per kind: Lindenhof has three nodes with an LVZ.
 *
 * Pure and read-only. A station's state is the one its Spur remembers from its last run
 * (`lastRunStates`, inside a node `node/block`), so every Spur has one, not only the open one.
 */

export interface TransitStation {
  /** The block's instance id in its Spur's workflow (unique on every level). */
  block: string;
  /** The Workflow node of the LV track that holds it; `null` on a Spur's top level. */
  node: string | null;
  label: string;
  /** The block's three-letter code. */
  code: string;
  /** The family, for the colour of the station's tag (`data-bk-family`). */
  definition: string;
  state: NodeState;
  /** An Arbeitsbaustein: a person works here; drawn as ▢. */
  workBlock: boolean;
  /** „aktualisieren aus“ (B): drawn grey. For the open Spur the screen reads the live graph. */
  frozen: boolean;
  /** A Prüfpunkt sits on it (◇); whether open or confirmed only the open Spur knows (`runMarksOf`). */
  checkpoint: boolean;
}

export interface TransitLine {
  /** The line's key: the Spur's id, or `${track}#${node}` for a Workflow node of the LV track. */
  key: string;
  track: string;
  /** The Workflow node this line is, or `null`: the line is the whole Spur. */
  node: string | null;
  label: string;
  trade: string | null;
  /** The row of its Gewerk (0 = project-wide) and the place within a crowded cell. */
  row: number;
  slot: number;
  /** How many hand-overs lie before this line: lines run left to right. */
  column: number;
  phase: string;
  phaseName: string;
  /** The line's own state: the one of its stations that most needs a look. */
  state: NodeState;
  stations: TransitStation[];
}

export interface TransitTransfer {
  /** Line keys (`TransitLine.key`). */
  from: string;
  to: string;
  /** A Zufluss's output, or the kind a wire between two Workflow nodes carries. */
  output: OutputName | PortKind;
  label: string;
  /** Hinweise to Offene Punkte: every line has it, the map may hide it. */
  quiet: boolean;
}

export interface TransitPhase {
  id: string;
  name: string;
  /** The lines of this phase (their keys), in map order. */
  lines: string[];
}

export interface TransitMap {
  lines: TransitLine[];
  transfers: TransitTransfer[];
  /** The Gewerke as rows, `null` first for the project-wide row. */
  rows: { id: string | null; name: string }[];
  /** For the tree: phase › line › station, in the project's order. */
  phases: TransitPhase[];
}

/** The worst of some states (`NODE_STATES` is worst first); planned ones do not count, none is `offen`. */
function worst(states: Iterable<NodeState>): NodeState {
  const present = new Set<NodeState>([...states].filter((x) => x !== 'geplant'));
  return NODE_STATES.find((x) => present.has(x)) ?? 'offen';
}

/**
 * The stations of one Spur: its top-level blocks in run order (a nested workflow is one station).
 * With `node`, the blocks inside that Workflow node of the LV track (without its Eingang and
 * Ausgang), each in the state the last run remembers under `node/block`; a block that was
 * fine is out of date when its node is.
 */
export function stationsOf(track: Track, node?: string): TransitStation[] {
  const top = lastRunStates(track);
  const holder = node === undefined ? undefined : track.workflow.blocks.find((b) => b.id === node);
  const w = node === undefined ? track.workflow : holder ? innerWorkflow(holder) : null;
  if (!w) return [];
  const order = (executionOrder(w) ?? w.blocks).filter((b) => b.definition !== INPUT_NODE_ID && b.definition !== OUTPUT_NODE_ID);
  const stale = node !== undefined && top.get(node) === 'veraltet';
  const stateOf = (id: string): NodeState => {
    if (node === undefined) return top.get(id) ?? 'offen';
    const remembered = track.lastRun?.nodes[`${node}/${id}`]?.state ?? 'offen';
    return stale && (remembered === 'gut' || remembered === 'warnung') ? 'veraltet' : remembered;
  };
  return order.map((b) => {
    const def = definitionOf(b);
    return {
      block: b.id,
      node: node ?? null,
      label: instanceLabel(b),
      code: blockCode(b.definition, def?.name),
      definition: b.definition,
      state: stateOf(b.id),
      workBlock: isWorkBlock(b.definition),
      frozen: b.frozen === true,
      checkpoint: b.checkpoint !== undefined,
    };
  });
}

/* ---------- lines: a Spur, or a Workflow node of the LV track ---------- */

interface LineBase {
  key: string;
  track: Track;
  node: LvWorkflowNode | null;
  label: string;
  stations: TransitStation[];
  /** The graph whose blocks are the stations (for the wires between them). */
  graph: Workflow;
}

const lineKey = (track: string, node: string | null) => (node ? `${track}#${node}` : track);

/** The lines of one Spur: one per Workflow node of an LV track (and its other top-level blocks, if any), else the Spur. */
function linesOfTrack(track: Track, title: string): LineBase[] {
  const nodes = isLvTrack(track) ? workflowNodesOf(track) : [];
  if (nodes.length === 0) return [{ key: track.id, track, node: null, label: title, stations: stationsOf(track), graph: track.workflow }];
  const lines: LineBase[] = nodes.map((n) => ({
    key: lineKey(track.id, n.id),
    track,
    node: n,
    label: n.label,
    stations: stationsOf(track, n.id),
    graph: innerWorkflow(n.block) ?? { ...track.workflow, blocks: [], connections: [] },
  }));
  // Blocks beside the nodes on the top level stay visible, as a line of the Spur itself.
  const rest = stationsOf(track).filter((st) => st.definition !== WORKFLOW_NODE_ID);
  if (rest.length > 0) lines.push({ key: track.id, track, node: null, label: title, stations: rest, graph: track.workflow });
  return lines;
}

interface ExpandedLine extends LineBase {
  trade: string | null;
  row: number;
  column: number;
  slot: number;
  phase: string;
  phaseName: string;
  state: NodeState;
}

/**
 * The lines and transfers of the whole project: the project graph, with every LV track opened up
 * into its Workflow nodes. Columns count the hand-overs before a line (Hinweise do not count; a line
 * that only collects them stands last), rows are the Gewerke, a slot separates lines of one cell.
 */
function expand(stack: ProjectStack): { graph: ProjectGraph; lines: ExpandedLine[]; transfers: TransitTransfer[] } {
  const graph = projectGraph(stack);
  const byTrack = new Map<string, LineBase[]>();
  for (const n of graph.nodes) {
    const track = stack.tracks.find((t) => t.id === n.track);
    if (track) byTrack.set(n.track, linesOfTrack(track, n.label));
  }
  const nodeLines = (id: string) => (byTrack.get(id) ?? []).filter((l) => l.node);
  /** Where a Zufluss leaves a Spur: the LV from the node that makes the Gewerk's LV, the rest from the last node. */
  const exit = (id: string, output: OutputName): string => {
    const lines = nodeLines(id);
    const track = lines[0]?.track;
    if (!track) return id;
    const main = output === 'lv' ? mainLvBlock(track.workflow)?.path[0] : undefined;
    return (lines.find((l) => l.node?.id === main) ?? lines[lines.length - 1] ?? { key: id }).key;
  };
  /** Where a Zufluss arrives: the first node (the order of the tabs). */
  const entry = (id: string): string => nodeLines(id)[0]?.key ?? id;
  const transfers: TransitTransfer[] = graph.edges.map((e) => ({ from: exit(e.from, e.output), to: entry(e.to), output: e.output, label: e.label, quiet: e.quiet }));
  for (const lines of byTrack.values()) {
    const track = lines[0]?.track;
    const isNode = new Set(lines.flatMap((l) => (l.node ? [l.node.id] : [])));
    if (!track || isNode.size === 0) continue;
    for (const c of track.workflow.connections) {
      if (!isNode.has(c.from) || !isNode.has(c.to)) continue;
      const kind = c.fromPort as PortKind;
      // Named by the plug it leaves: „Räume“, or the name the plug was given.
      const node = track.workflow.blocks.find((b) => b.id === c.from);
      const label = node ? portLabel(node, 'out', kind) : (PORT_NAME[kind] ?? kind);
      transfers.push({ from: lineKey(track.id, c.from), to: lineKey(track.id, c.to), output: kind, label, quiet: false });
    }
  }
  const all = graph.nodes.flatMap((n) => byTrack.get(n.track) ?? []);
  const feeding = (key: string) => transfers.filter((t) => t.to === key && !t.quiet);
  const ranks = new Map<string, number>();
  const rankOf = (key: string, seen: ReadonlySet<string>): number => {
    const known = ranks.get(key);
    if (known !== undefined) return known;
    if (seen.has(key)) return 0;
    const before = feeding(key).map((t) => rankOf(t.from, new Set([...seen, key])));
    const r = before.length === 0 ? 0 : Math.max(...before) + 1;
    ranks.set(key, r);
    return r;
  };
  for (const l of all) rankOf(l.key, new Set());
  const last = Math.max(0, ...ranks.values()) + 1;
  const onlyCollects = (key: string) => feeding(key).length === 0 && transfers.some((t) => t.to === key) && !transfers.some((t) => t.from === key);
  const inCell = new Map<string, number>();
  const lines = all.map((l): ExpandedLine => {
    const n = graph.nodes.find((x) => x.track === l.track.id);
    const column = onlyCollects(l.key) ? last : (ranks.get(l.key) ?? 0);
    const row = n?.row ?? 0;
    const cell = `${column}:${row}`;
    const slot = inCell.get(cell) ?? 0;
    inCell.set(cell, slot + 1);
    return {
      ...l,
      trade: l.track.trade,
      row,
      column,
      slot,
      phase: n?.phase ?? '',
      phaseName: n?.phaseName ?? '',
      state: l.node ? worst(l.stations.map((st) => st.state)) : (n?.state ?? 'offen'),
    };
  });
  return { graph, lines, transfers };
}

/* ---------- The Fahrplan of one Gewerk ---------- */

/** A block on a workflow's branch: its column (depth) and lane, so every fork shows. */
export interface RouteStation extends TransitStation {
  /** How many blocks lie before it on the longest way from a source (0: a source). */
  depth: number;
  /** Its place among the blocks of the same depth. */
  lane: number;
  /** The blocks that feed it, by id: more than one is a fork that joins here. */
  from: string[];
}

export interface RouteWorkflow {
  /** The line's key (`TransitLine.key`): the Spur, or `${track}#${node}`. */
  key: string;
  track: string;
  /** The Workflow node of the LV track this workflow is, or `null`. */
  node: string | null;
  /** The workflow's kind: it decides which station of the layout shows a block's page. */
  kind: PhaseKey;
  label: string;
  phaseName: string;
  state: NodeState;
  /** How many hand-overs lie before it (data flows to the right) and its place among parallel Spuren. */
  column: number;
  slot: number;
  /** What comes in at the Eingang (output names of other workflows, or kinds between nodes) and goes out at the Ausgang. */
  inputs: { name: OutputName | PortKind; label: string; from: string[] }[];
  outputs: { name: OutputName | PortKind; label: string; to: string[] }[];
  stations: RouteStation[];
  /** The wires inside the workflow, block to block. */
  edges: { from: string; to: string }[];
  /** The number of depths (columns of the branch) and the widest depth (lanes). */
  depths: number;
  lanes: number;
}

export interface RouteTransfer {
  /** Line keys (`RouteWorkflow.key`). */
  from: string;
  to: string;
  output: OutputName | PortKind;
  label: string;
}

export interface TradeRoute {
  trade: string | null;
  /** The Spuren of this Gewerk, parallel, in hand-over order; an LV track as its Workflow nodes. */
  workflows: RouteWorkflow[];
  /** Data from one line into another of this Gewerk (Hinweise to Offene Punkte left out). */
  transfers: RouteTransfer[];
  /** Project-wide workflows (Grundlagen, Offene Punkte …): not on the line, shown as project-wide. */
  projectWide: { track: string; label: string; state: NodeState }[];
}

/** Depth and lane for every station of a line: the branch of its workflow with all its forks. */
function routeOf(base: TransitStation[], graph: Workflow): { stations: RouteStation[]; edges: { from: string; to: string }[] } {
  const ids = new Set(base.map((s) => s.block));
  const edges = uniqEdges(graph.connections.filter((c) => ids.has(c.from) && ids.has(c.to)).map((c) => ({ from: c.from, to: c.to })));
  const into = (id: string) => edges.filter((e) => e.to === id).map((e) => e.from);
  const depth = new Map<string, number>();
  const depthOf = (id: string, seen: ReadonlySet<string>): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    if (seen.has(id)) return 0;
    const before = into(id).map((f) => depthOf(f, new Set([...seen, id])));
    const d = before.length === 0 ? 0 : Math.max(...before) + 1;
    depth.set(id, d);
    return d;
  };
  const lanes = new Map<number, number>();
  const stations = base.map((s) => {
    const d = depthOf(s.block, new Set());
    const lane = lanes.get(d) ?? 0;
    lanes.set(d, lane + 1);
    return { ...s, depth: d, lane, from: into(s.block) };
  });
  return { stations, edges };
}

/** Depth and lane for every block of a Spur (or of its Workflow node `node`): the branch with all its forks. */
export function routeStationsOf(track: Track, node?: string): { stations: RouteStation[]; edges: { from: string; to: string }[] } {
  const holder = node === undefined ? undefined : track.workflow.blocks.find((b) => b.id === node);
  const graph = holder ? (innerWorkflow(holder) ?? track.workflow) : track.workflow;
  return routeOf(stationsOf(track, node), graph);
}

function uniqEdges(edges: { from: string; to: string }[]): { from: string; to: string }[] {
  const seen = new Set<string>();
  return edges.filter((e) => {
    const k = `${e.from}>${e.to}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * The Fahrplan of one Gewerk: its workflows on one main line, each with an Eingang and an Ausgang,
 * and between them the branch of its blocks with every fork; the LV-Erstellung as its Workflow nodes.
 * Project-wide workflows are not on the line. `trade` is the open one; `null` shows the
 * project-wide workflows as the line.
 */
export function tradeRoute(stack: ProjectStack, trade: string | null): TradeRoute {
  const { graph, lines, transfers } = expand(stack);
  const title = new Map<string, string>(lines.map((l) => [l.key, l.label]));
  const mine = lines.filter((l) => l.trade === trade).sort((a, b) => a.column - b.column || a.slot - b.slot);
  const workflows = mine.map((l): RouteWorkflow => {
    const n = graph.nodes.find((x) => x.track === l.track.id);
    const { stations, edges } = routeOf(l.stations, l.graph);
    const depths = stations.length === 0 ? 0 : Math.max(...stations.map((s) => s.depth)) + 1;
    const lanes = Math.max(0, ...stations.map((s) => s.lane + 1));
    // A Workflow node's ports are what its transfers carry; a Spur keeps the ports of the project level.
    const ports = (incoming: boolean) => {
      const out = new Map<string, { name: OutputName | PortKind; label: string; lines: string[] }>();
      for (const t of transfers.filter((x) => (incoming ? x.to : x.from) === l.key)) {
        const p = out.get(t.output) ?? { name: t.output, label: t.label, lines: [] };
        const other = incoming ? t.from : t.to;
        p.lines.push(title.get(other) ?? other);
        out.set(t.output, p);
      }
      return [...out.values()];
    };
    return {
      key: l.key,
      track: l.track.id,
      node: l.node?.id ?? null,
      kind: l.track.phase,
      label: l.label,
      phaseName: l.phaseName,
      state: l.state,
      column: l.column,
      slot: l.slot,
      inputs: l.node
        ? ports(true).map((p) => ({ name: p.name, label: p.label, from: p.lines }))
        : (n?.inputs ?? []).map((p) => ({ name: p.name, label: p.label, from: p.wired.map((w) => title.get(w.track) ?? w.label) })),
      outputs: l.node
        ? ports(false).map((p) => ({ name: p.name, label: p.label, to: p.lines }))
        : (n?.outputs ?? []).map((p) => ({ name: p.name, label: p.label, to: p.wired.map((w) => title.get(w.track) ?? w.label) })),
      stations,
      edges,
      depths,
      lanes,
    };
  });
  const projectWide =
    trade === null ? [] : graph.nodes.filter((n) => n.trade === null).map((n) => ({ track: n.track, label: n.label, state: n.state }));
  const here = new Set(workflows.map((w) => w.key));
  const routeTransfers = transfers
    .filter((e) => !e.quiet && here.has(e.from) && here.has(e.to))
    .map((e) => ({ from: e.from, to: e.to, output: e.output, label: e.label }));
  return { trade: trade, workflows, transfers: routeTransfers, projectWide };
}

export function transitMap(stack: ProjectStack): TransitMap {
  const { graph, lines: expanded, transfers } = expand(stack);
  const lines = expanded.map(
    (l): TransitLine => ({
      key: l.key,
      track: l.track.id,
      node: l.node?.id ?? null,
      label: l.label,
      trade: l.trade,
      row: l.row,
      slot: l.slot,
      column: l.column,
      phase: l.phase,
      phaseName: l.phaseName,
      state: l.state,
      stations: l.stations,
    }),
  );
  const phases = phasesOf(stack)
    .sort((a, b) => a.order - b.order)
    .map((p) => ({ id: p.id, name: p.name, lines: lines.filter((l) => l.phase === p.id).map((l) => l.key) }))
    .filter((p) => p.lines.length > 0);
  return { lines, transfers, rows: graph.rows, phases };
}
