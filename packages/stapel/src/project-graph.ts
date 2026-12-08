import { definitionOf, outputKinds, type PortKind, type WorkflowKind } from '@lv-studio/workflow';
import { lastRunStateOfTrack, lastRunStates, lastRunTally } from './last-run.js';
import { isLvTrack, workflowNodesOf } from './lv-track.js';
import { processPhaseOfTrack, outputLabel, phasesOf } from './phases.js';
import { connectInflow, disconnectInflow, trackTitle, inflowProblem } from './stack.js';
import type { OutputName, Result, NodeState, ProjectStack, Track, When } from './types.js';
import { DEFAULT_INFLOWS } from './templates.js';

/**
 * The project level of the Baukasten:
 * every Spur is one large workflow node, its ports are the named outputs it gives and the ones it
 * takes, and a wire between two of them is a `Zufluss`. One source for the project graph (to wire)
 * and the Fahrplan (to navigate). Pure: the screen only draws this and calls `connectSpuren` /
 * `disconnectSpuren`, which go through `zuflussProblem` like every other Zufluss.
 *
 * A port is named by the output it carries ('lv', 'mengen' …): an input takes the output of the
 * same name, so a Zufluss needs no extra field and older files read unchanged.
 */

export interface ProjectPortSource {
  track: string;
  label: string;
}

export interface ProjectPort {
  /** The output's name (`AusgangName`), the same on both ends of a wire. */
  name: OutputName;
  label: string;
  /** Inputs: where it comes from (empty: not wired). Outputs: where it goes. */
  wired: ProjectPortSource[];
}

/** A Workflow node inside an LV track: the workflows the LV-Erstellung is made of. */
export interface ProjectNested {
  id: string;
  label: string;
  /** Its kind (`config.kind`); null for a node made by collapsing blocks. */
  kind: WorkflowKind | null;
  /** The state its last run remembers for the node. */
  state: NodeState;
}

export interface ProjectNode {
  track: string;
  label: string;
  /** The project's phase (`ProcessPhase.id`) and its name, shown on the node. */
  phase: string;
  phaseName: string;
  /**
   * The column: how many hand-overs lie before this workflow (sources 0), so every wire runs
   * left to right like a line on a transit map. Hinweise do not count — every workflow hands them
   * to Offene Punkte, which therefore stands in the last column.
   */
  column: number;
  /** The Gewerk (`null`: project-wide) and its place: the row. */
  trade: string | null;
  row: number;
  /** Several workflows of one phase and Gewerk sit side by side: the place within that cell. */
  slot: number;
  state: NodeState;
  tally: Record<NodeState, number>;
  /** When the last run was made (ISO), if one is remembered. */
  ranAt: string | null;
  inputs: ProjectPort[];
  outputs: ProjectPort[];
  /** The Workflow nodes of an LV track, in the order of the tabs; empty for every other Spur. */
  nested: ProjectNested[];
}

export interface ProjectEdge {
  from: string;
  to: string;
  output: OutputName;
  label: string;
  /** A wire every workflow has (Hinweise to Offene Punkte): the screen may hide it. */
  quiet: boolean;
}

export interface ProjectGraph {
  nodes: ProjectNode[];
  edges: ProjectEdge[];
  /** The Gewerke in order, `null` first for the project-wide row (its name is the screen's word). */
  rows: { id: string | null; name: string }[];
}

/** The output every workflow hands to Offene Punkte. */
const QUIET: OutputName = 'hinweise';

const uniq = <T>(xs: readonly T[]): T[] => [...new Set(xs)];

/** The kinds at a Workflow node's Ausgang that a Spur can hand on, by the output they become. */
// A Liste at the Ausgang of a Planung is its room list (KA2: rooms travel as a Liste of Räume).
const OUTPUT_OF_KIND: Partial<Record<PortKind, OutputName>> = { lv: 'lv', list: 'raeume', model: 'modell', text: 'texte' };

/**
 * What the Workflow nodes of an LV track give at their Ausgang and no other node takes: the
 * loose ends of the LV-Erstellung, as outputs of the Spur where an output of that name exists.
 */
function looseNodeOutputs(track: Track): OutputName[] {
  if (!isLvTrack(track)) return [];
  const nodes = workflowNodesOf(track);
  return nodes.flatMap((n) => {
    const def = definitionOf(n.block);
    const given = def ? outputKinds(def) : [];
    return given
      .filter((k) => !track.workflow.connections.some((c) => c.from === n.id && c.fromPort === k))
      .flatMap((k) => (OUTPUT_OF_KIND[k] ? [OUTPUT_OF_KIND[k] as OutputName] : []));
  });
}

/** The outputs a Spur gives: by the standard wiring of its kind, by wires, by what it published and its nodes' loose ends. */
function outputsOf(stack: ProjectStack, track: Track): OutputName[] {
  return uniq([
    ...DEFAULT_INFLOWS.filter((r) => r.from === track.phase).map((r) => r.output),
    ...stack.inflows.filter((z) => z.from.track === track.id).map((z) => z.from.output),
    ...stack.outputs.filter((a) => a.track === track.id).map((a) => a.name),
    ...looseNodeOutputs(track),
  ]);
}

/** The inputs a Spur takes: by the standard wiring of its kind and by wires. */
function inputsOf(stack: ProjectStack, track: Track): OutputName[] {
  return uniq([
    ...DEFAULT_INFLOWS.filter((r) => r.to === track.phase).map((r) => r.output),
    ...stack.inflows.filter((z) => z.to.track === track.id).map((z) => z.from.output),
  ]);
}

export function projectGraph(stack: ProjectStack): ProjectGraph {
  const phaseList = phasesOf(stack).sort((a, b) => a.order - b.order);
  const title = (id: string) => {
    const s = stack.tracks.find((x) => x.id === id);
    return s ? trackTitle(stack, s) : id;
  };
  const order = new Map(phaseList.map((p, i) => [p.id, i]));
  const feeding = (id: string) => stack.inflows.filter((z) => z.to.track === id && z.from.output !== QUIET);
  const ranks = new Map<string, number>();
  const rankOf = (id: string, seen: ReadonlySet<string>): number => {
    const known = ranks.get(id);
    if (known !== undefined) return known;
    if (seen.has(id)) return 0;
    const before = feeding(id).map((z) => rankOf(z.from.track, new Set([...seen, id])));
    const r = before.length === 0 ? 0 : Math.max(...before) + 1;
    ranks.set(id, r);
    return r;
  };
  for (const trk of stack.tracks) rankOf(trk.id, new Set());
  const last = Math.max(0, ...ranks.values()) + 1;
  // A workflow that only collects Hinweise (Offene Punkte) stands after everything else.
  const onlyCollects = (id: string) =>
    feeding(id).length === 0 && stack.inflows.some((z) => z.to.track === id) && !stack.inflows.some((z) => z.from.track === id);
  const columnOf = (id: string) => (onlyCollects(id) ? last : (ranks.get(id) ?? 0));
  const tracks = [...stack.tracks].sort(
    (a, b) => (order.get(processPhaseOfTrack(stack, a).id) ?? 0) - (order.get(processPhaseOfTrack(stack, b).id) ?? 0),
  );
  const nodes = tracks.map((track): ProjectNode => {
    const phase = processPhaseOfTrack(stack, track);
    return {
      track: track.id,
      label: trackTitle(stack, track),
      phase: phase.id,
      phaseName: phase.name,
      column: columnOf(track.id),
      trade: track.trade,
      row: track.trade === null ? 0 : stack.trades.findIndex((g) => g.id === track.trade) + 1,
      slot: 0,
      state: lastRunStateOfTrack(track),
      tally: lastRunTally(track),
      ranAt: track.lastRun?.at ?? null,
      inputs: inputsOf(stack, track).map((name) => ({
        name,
        label: outputLabel(name),
        wired: stack.inflows
          .filter((z) => z.to.track === track.id && z.from.output === name)
          .map((z) => ({ track: z.from.track, label: title(z.from.track) })),
      })),
      outputs: outputsOf(stack, track).map((name) => ({
        name,
        label: outputLabel(name),
        wired: stack.inflows
          .filter((z) => z.from.track === track.id && z.from.output === name)
          .map((z) => ({ track: z.to.track, label: title(z.to.track) })),
      })),
      nested: isLvTrack(track)
        ? (() => {
            const states = lastRunStates(track);
            return workflowNodesOf(track).map((n) => ({ id: n.id, label: n.label, kind: n.kind, state: states.get(n.id) ?? 'offen' }));
          })()
        : [],
    };
  });
  const inCell = new Map<string, number>();
  for (const n of nodes) {
    const key = `${n.column}:${n.row}`;
    n.slot = inCell.get(key) ?? 0;
    inCell.set(key, n.slot + 1);
  }
  return {
    nodes,
    edges: stack.inflows.map((z) => ({
      from: z.from.track,
      to: z.to.track,
      output: z.from.output,
      label: outputLabel(z.from.output),
      quiet: z.from.output === QUIET,
    })),
    rows: [{ id: null, name: '' }, ...stack.trades.map((g) => ({ id: g.id, name: g.name }))],
  };
}

/** Why the output `output` of `from` cannot feed `to` (German, for the screen), or `null`. */
export function spurConnectionProblem(stack: ProjectStack, from: string, output: OutputName, to: string): string | null {
  return inflowProblem(stack, from, output, to);
}

/** Wire an output of one Spur into another (a Zufluss, logged). */
export function connectTracks(stack: ProjectStack, from: string, output: OutputName, to: string, when: When): Result {
  return connectInflow(stack, from, output, to, when);
}

/** Remove that wire again (logged). */
export function disconnectTracks(stack: ProjectStack, from: string, output: OutputName, to: string, when: When): Result {
  return disconnectInflow(stack, from, output, to, when);
}
