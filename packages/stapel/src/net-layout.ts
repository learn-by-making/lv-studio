import {
  classificationOf,
  FAMILIES,
  type Family,
  INPUT_NODE_ID,
  innerWorkflow,
  LV_BLOCK_ID,
  mainLvBlock,
  OUTPUT_NODE_ID,
  PORT_FAMILY,
  type PortKind,
  type StationGroup,
  stationGroupOf,
  type Workflow,
} from '@lv-studio/workflow';
import { isLvTrack, workflowNodesOf } from './lv-track.js';
import { stationsOf, type TransitStation } from './transit-map.js';
import type { NodeState, Track } from './types.js';

/**
 * The Fahrplan of the frame: one Workflow — the
 * LV-Erstellung with all its Workflow nodes, or any other Spur — drawn as a reduced node graph.
 *
 * - Every LV block (LVZ) is **one long stop**, a capsule standing upright; each line that runs into
 *   it arrives at its own height. Never one LVZ per Gewerk: Lindenhof has four, each its own capsule.
 * - The Workflow nodes are opened up: a wire into a node's IN plug, or out of its OUT plug, is
 *   followed to the blocks inside, so a node without an LVZ (Mengen, Texte) ends at its OUT and its
 *   lines run on into the node that takes them. Stops are keyed by their report id (`node/block`).
 * - Sources stand at the left (as late as their consumers allow), steps in between, and what goes out
 *   of a stop without going on (a file written, a check) is a **branch** to its right.
 * - Each piece of track belongs to a **line of one of the 10 families**: the family
 *   of the output it comes from (`PORT_FAMILY`), the same family and colour as the port and the wire
 *   in the Baukasten. Where two lines run into one step, one line runs on: the family of what
 *   that step gives. A line carries the family's three letters on a plaque where it starts.
 *
 * - Each stop's **name** stands where the lines cross it least (`labelSide`, `netLabelBox`): above
 *   the stop, centred, or ending at it, or starting at it, or (not a capsule) below it.
 *
 * Pure: it places, it computes no state. A stop's state is the one its Spur remembers
 * (`stationsOf`); for the open Spur the caller passes what is not current (`runMarksOf().changed`)
 * and what was changed by hand. Rows and columns are grid units; the drawing scales them.
 */

/**
 * The neutral line (KB3): a stop without a family and without wires (IN, OUT, an AI block) rides it.
 * It claims no family; the Fahrplan draws it grey, and the legend names it.
 */
export const NEUTRAL_LINE = 'neutral' as const;

/** A line of the Fahrplan is a family of data (the same ten as in the Baukasten) or the neutral line. */
export type NetLine = Family | typeof NEUTRAL_LINE;

/** Is `line` one of the ten families (and so has letters and a colour)? */
export function isFamilyLine(line: NetLine): line is Family {
  return line !== NEUTRAL_LINE;
}

/**
 * The lines a map uses, in the order of `FAMILIES`, the neutral line last: what the legend „Linien“
 * lists, not all ten. The neutral line counts where a stop rides it.
 */
export function netLinesOf(map: NetMap): NetLine[] {
  const used = new Set<NetLine>([...map.segments.map((g) => g.line), ...map.stops.filter((s) => s.plaque).map((s) => s.line)]);
  const neutral = map.stops.some((s) => s.line === NEUTRAL_LINE);
  const lines: NetLine[] = FAMILIES.map((f) => f.code).filter((f) => used.has(f));
  return neutral ? [...lines, NEUTRAL_LINE] : lines;
}

/** The shape of a stop: its station group, or the capsule of an LVZ. */
export type NetStopKind = StationGroup | 'kapsel';

export interface NetStop {
  /** The report id: `node/block` inside a Workflow node, else the block id. */
  rid: string;
  block: string;
  /** The Workflow node that holds it, or `null` on the Spur's top level. */
  node: string | null;
  label: string;
  definition: string;
  kind: NetStopKind;
  /** The capsule of the Gewerk's main LV (`mainLvBlock`): it keeps the LV file. */
  main: boolean;
  column: number;
  /** Its row; a capsule spans `row` … `rowEnd`, any other stop has `rowEnd === row`. */
  row: number;
  rowEnd: number;
  /** The line it gives (or, for a stop that gives nothing on, the line it is reached by). */
  line: NetLine;
  /** Where the plaque with its letter stands: before a source, after a stop where a new line starts. */
  plaque: 'before' | 'after' | null;
  /** A file comes in (`in`), goes out and is written (`out`), or is not written yet (`unwritten`). */
  file: 'in' | 'out' | 'unwritten' | null;
  state: NodeState;
  /** ! — must be brought up to date. */
  stale: boolean;
  /** ● — a new Stand came in and has not gone on yet. */
  fresh: boolean;
  /** ✎ — changed by hand. */
  hand: boolean;
  frozen: boolean;
  checkpoint: boolean;
  workBlock: boolean;
  /** Where its name stands (`netLabelBox`): chosen so the lines cross it as little as possible. */
  labelSide: NetLabelSide;
}

/**
 * Where a stop's name stands: above it, `centre`d on it, ending at it (`left`), starting at it
 * (`right`), or `below` it, centred (never for a capsule, whose file sign stands there).
 */
export type NetLabelSide = 'centre' | 'left' | 'right' | 'below';

/** The sides tried for a name, in the order preferred when two cross as few lines. */
export const NET_LABEL_SIDES: readonly NetLabelSide[] = ['centre', 'right', 'left', 'below'];

export interface NetSegment {
  from: string;
  to: string;
  kind: PortKind;
  line: NetLine;
  /** Dotted: where it starts is not current (or holds a new Stand not yet gone on). */
  stale: boolean;
  /** The way, at right angles, in grid units: x a column (fractions allowed), y a row. */
  points: { x: number; y: number }[];
}

export interface NetMap {
  stops: NetStop[];
  segments: NetSegment[];
  columns: number;
  rows: number;
}

export interface NetMarks {
  /** Report ids that are not current (the open Spur: `runMarksOf().changed`). */
  changed?: ReadonlySet<string>;
  /** Report ids changed by hand. */
  hand?: ReadonlySet<string>;
}

/** Where a line bends before the stop it runs into, in columns. */
export const NET_BEND = 0.3;

/**
 * How wide a character of a stop's name is, in columns: 7 px of 13 px type in a column of 150 px, as
 * the frame draws it. Only used to keep a turn from running through a name.
 */
export const NET_CHAR = 7 / 150;

/* A name's box in grid units, as the frame draws it: rows of 38 px, columns of 150 px, type of 13 px. */
const PX_X = 1 / 150;
const PX_Y = 1 / 38;
/** Above the baseline (the type's height) and below it (its descent). */
const ASCENT = 10 * PX_Y;
const DESCENT = 3 * PX_Y;

/** The box a stop's name takes on one side, in grid units, with where its text is written. */
export interface NetLabelBox {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
  /** Where the text is written: x (with `anchor`) and its baseline. */
  textX: number;
  baseline: number;
  anchor: 'start' | 'middle' | 'end';
}

/** How many signs (✎ ⊗ ! ●) follow a stop's name; each takes a space and a character. */
function signCount(s: Pick<NetStop, 'hand' | 'state' | 'stale' | 'fresh'>): number {
  return Number(s.hand) + Number(s.state === 'fehler') + Number(s.stale || s.fresh);
}

/** The box of a stop's name on a side (default: the side chosen for it). */
export function netLabelBox(
  s: Pick<NetStop, 'kind' | 'column' | 'row' | 'rowEnd' | 'label' | 'hand' | 'state' | 'stale' | 'fresh' | 'labelSide'>,
  side: NetLabelSide = s.labelSide,
): NetLabelBox {
  const width = (s.label.length + 2 * signCount(s)) * NET_CHAR;
  const capsule = s.kind === 'kapsel';
  const baseline = side === 'below' ? (capsule ? s.rowEnd + 36 * PX_Y : s.row + 22 * PX_Y) : s.row - (capsule ? 24 : 12) * PX_Y;
  const near = 8 * PX_X;
  const [x1, textX, anchor] =
    side === 'left'
      ? ([s.column + near - width, s.column + near, 'end'] as const)
      : side === 'right'
        ? ([s.column - near, s.column - near, 'start'] as const)
        : ([s.column - width / 2, s.column, 'middle'] as const);
  return { x1, x2: x1 + width, y1: baseline - ASCENT, y2: baseline + DESCENT, textX, baseline, anchor };
}

/** Whether the piece of track from `p` to `q` (at right angles) runs through a box. */
function pieceCrosses(p: { x: number; y: number }, q: { x: number; y: number }, b: NetLabelBox): boolean {
  const [xa, xb] = p.x < q.x ? [p.x, q.x] : [q.x, p.x];
  const [ya, yb] = p.y < q.y ? [p.y, q.y] : [q.y, p.y];
  return xa < b.x2 && xb > b.x1 && ya < b.y2 && yb > b.y1;
}

/** How many pieces of track run through a box. */
function lineCrossings(segments: readonly NetSegment[], b: NetLabelBox): number {
  let n = 0;
  for (const g of segments) for (let i = 1; i < g.points.length; i++) if (pieceCrosses(g.points[i - 1] as { x: number; y: number }, g.points[i] as { x: number; y: number }, b)) n++;
  return n;
}

/** How far a stop's shape reaches from its centre, in grid units (a capsule is 10 px wide and spans its rows). */
const SHAPE = 7 * PX_X;

/** Whether a box covers another stop's shape. */
function coversStop(b: NetLabelBox, s: NetStop): boolean {
  const top = s.row - (s.kind === 'kapsel' ? 14 : 7) * PX_Y;
  const bottom = s.rowEnd + (s.kind === 'kapsel' ? 14 : 7) * PX_Y;
  return s.column - SHAPE < b.x2 && s.column + SHAPE > b.x1 && top < b.y2 && bottom > b.y1;
}

const overlaps = (a: NetLabelBox, b: NetLabelBox) => a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;

/**
 * The side of each stop's name: the one the fewest pieces of track run through, then the one that
 * covers the fewest other stops and names already placed, then the first of `NET_LABEL_SIDES`. Names
 * are placed in the stops' order; a capsule's name stays above it.
 */
export function placeLabels(stops: readonly NetStop[], segments: readonly NetSegment[]): NetStop[] {
  const placed: NetLabelBox[] = [];
  return stops.map((s) => {
    const sides = NET_LABEL_SIDES.filter((side) => side !== 'below' || s.kind !== 'kapsel');
    const scores = sides.map((side) => {
      const b = netLabelBox(s, side);
      return { side, lines: lineCrossings(segments, b), covered: stops.filter((o) => o !== s && coversStop(b, o)).length + placed.filter((p) => overlaps(p, b)).length };
    });
    const best = scores.reduce((a, b) => (b.lines < a.lines || (b.lines === a.lines && b.covered < a.covered) ? b : a));
    const chosen = { ...s, labelSide: best.side };
    placed.push(netLabelBox(chosen));
    return chosen;
  });
}

/** How many pieces of track run through the names of a map, as placed: what `placeLabels` keeps low. */
export function netLabelCrossings(map: Pick<NetMap, 'stops' | 'segments'>): number {
  return map.stops.reduce((n, s) => n + lineCrossings(map.segments, netLabelBox(s)), 0);
}

interface Level {
  /** The node id, or `null` for the top level. */
  node: string | null;
  workflow: Workflow;
}

interface Raw {
  rid: string;
  station: TransitStation;
  level: Level;
}

interface Edge {
  from: string;
  to: string;
  kind: PortKind;
}

const ridOf = (node: string | null, block: string) => (node ? `${node}/${block}` : block);

/** The stops of a Spur and the wires between them, followed through the Workflow nodes' plugs. */
function flatten(track: Track): { raw: Raw[]; edges: Edge[] } {
  const top: Level = { node: null, workflow: track.workflow };
  const nodes = isLvTrack(track) ? workflowNodesOf(track) : [];
  const opened = new Map<string, Level>();
  for (const n of nodes) {
    const w = innerWorkflow(n.block);
    if (w) opened.set(n.id, { node: n.id, workflow: w });
  }
  const raw: Raw[] = [];
  for (const st of stationsOf(track)) if (!opened.has(st.block)) raw.push({ rid: st.block, station: st, level: top });
  for (const [id, level] of opened) for (const st of stationsOf(track, id)) raw.push({ rid: ridOf(id, st.block), station: st, level });
  const known = new Set(raw.map((r) => r.rid));
  const blockOf = (level: Level, id: string) => level.workflow.blocks.find((b) => b.id === id);

  /** The stops that take what arrives at block `id` of `level` through port `kind`. */
  const takers = (level: Level, id: string, kind: PortKind, seen: Set<string>): string[] => {
    const key = `${level.node ?? ''}|${id}|${kind}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const inner = level.node === null ? opened.get(id) : undefined;
    if (inner) {
      // Into a Workflow node: on from its IN plug of that kind.
      const plugIn = inner.workflow.blocks.filter((b) => b.definition === INPUT_NODE_ID).map((b) => b.id);
      return inner.workflow.connections
        .filter((c) => plugIn.includes(c.from) && c.fromPort === kind)
        .flatMap((c) => takers(inner, c.to, c.toPort, seen));
    }
    const block = blockOf(level, id);
    if (block?.definition === OUTPUT_NODE_ID && level.node !== null) {
      // Out of a Workflow node's OUT plug: on along the wires of the top level.
      const node = level.node;
      return top.workflow.connections.filter((c) => c.from === node && c.fromPort === kind).flatMap((c) => takers(top, c.to, c.toPort, seen));
    }
    const rid = ridOf(level.node, id);
    return known.has(rid) ? [rid] : [];
  };

  const edges: Edge[] = [];
  const seenEdge = new Set<string>();
  for (const r of raw) {
    for (const c of r.level.workflow.connections) {
      if (c.from !== r.station.block) continue;
      for (const to of takers(r.level, c.to, c.toPort, new Set())) {
        const k = `${r.rid}>${to}`;
        if (to === r.rid || seenEdge.has(k)) continue;
        seenEdge.add(k);
        edges.push({ from: r.rid, to, kind: c.fromPort });
      }
    }
  }
  return { raw, edges };
}

/** The order the stops run in: a topological order of the edges, ties in the order found. */
function runOrder(ids: readonly string[], edges: readonly Edge[]): string[] {
  const into = new Map(ids.map((id) => [id, 0]));
  for (const e of edges) into.set(e.to, (into.get(e.to) ?? 0) + 1);
  const out: string[] = [];
  const ready = ids.filter((id) => (into.get(id) ?? 0) === 0);
  const done = new Set<string>();
  while (out.length < ids.length) {
    const next = ready.shift() ?? ids.find((id) => !done.has(id));
    if (next === undefined) break;
    if (done.has(next)) continue;
    done.add(next);
    out.push(next);
    for (const e of edges) {
      if (e.from !== next) continue;
      const n = (into.get(e.to) ?? 0) - 1;
      into.set(e.to, n);
      if (n === 0 && !done.has(e.to)) ready.push(e.to);
    }
  }
  return out;
}

/** The line a wire runs on: the family of the output it comes from. */
const lineOf = (kind: PortKind): NetLine => PORT_FAMILY[kind];

/** The Fahrplan of one Spur after „Netz fein“: stops, their places, the lines between them. */
export function netLayout(track: Track, marks: NetMarks = {}): NetMap {
  const { raw, edges } = flatten(track);
  const byRid = new Map(raw.map((r) => [r.rid, r]));
  const order = runOrder(
    raw.map((r) => r.rid),
    edges,
  );
  const rank = new Map(order.map((id, i) => [id, i]));
  const ins = (id: string) => edges.filter((e) => e.to === id);
  const outs = (id: string) => edges.filter((e) => e.from === id);
  const isCapsule = (id: string) => byRid.get(id)?.station.definition === LV_BLOCK_ID;
  const main = mainLvBlock(track.workflow);
  const mainRid = main ? [...main.path, main.block.id].join('/') : null;
  const segLine = (e: Edge) => lineOf(e.kind);

  // A branch: gives nothing on and is reached from one stop only; it stands right of that stop.
  const branchOf = new Map<string, string>();
  for (const id of order) {
    const from = [...new Set(ins(id).map((e) => e.from))];
    const only = from[0];
    if (outs(id).length === 0 && from.length === 1 && only !== undefined) branchOf.set(id, only);
  }
  const consumers = (id: string) => [...new Set(outs(id).map((e) => e.to))].filter((c) => !branchOf.has(c));

  // Columns: as early as the inputs demand, then as late as the consumers allow, so sources stand
  // next to what they feed; branches one column after their stop.
  const asap = new Map<string, number>();
  for (const id of order) {
    if (branchOf.has(id)) continue;
    asap.set(id, Math.max(0, ...ins(id).map((e) => (asap.get(e.from) ?? 0) + 1)));
  }
  const column = new Map<string, number>();
  for (const id of [...order].reverse()) {
    if (branchOf.has(id)) continue;
    const c = consumers(id);
    column.set(id, c.length === 0 ? (asap.get(id) ?? 0) : Math.min(...c.map((x) => column.get(x) ?? 0)) - 1);
  }
  for (const id of order) {
    const p = branchOf.get(id);
    if (p !== undefined) column.set(id, (column.get(p) ?? 0) + 1);
  }

  // The tree the rows follow: each stop hangs under the stop it is drawn running into — an LVZ
  // first (every line arrives at the capsule on its own height), else the nearest consumer.
  const parent = new Map<string, string>();
  for (const id of order) {
    if (branchOf.has(id)) continue;
    const c = consumers(id).sort(
      (a, b) =>
        Number(isCapsule(b)) - Number(isCapsule(a)) || (column.get(a) ?? 0) - (column.get(b) ?? 0) || (rank.get(a) ?? 0) - (rank.get(b) ?? 0),
    );
    if (c[0] !== undefined) parent.set(id, c[0]);
  }
  /** How many stops hang under a stop: the larger branch of the tree comes first. */
  const size = new Map<string, number>();
  const sizeOf = (id: string, seen: ReadonlySet<string>): number => {
    const known = size.get(id);
    if (known !== undefined) return known;
    if (seen.has(id)) return 0;
    const inner = new Set([...seen, id]);
    const n = 1 + under(id).reduce((sum, c) => sum + sizeOf(c, inner), 0);
    size.set(id, n);
    return n;
  };
  const under = (id: string) => [...new Set(ins(id).map((e) => e.from))].filter((f) => parent.get(f) === id);
  const children = (id: string) =>
    under(id).sort((a, b) => sizeOf(b, new Set()) - sizeOf(a, new Set()) || (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
  const branches = (id: string) => order.filter((b) => branchOf.get(b) === id);

  const row = new Map<string, number>();
  const rowEnd = new Map<string, number>();
  /** Places the stop and what hangs under it from `top` down; returns how many rows it takes. */
  const place = (id: string, top: number, seen: ReadonlySet<string>): number => {
    if (seen.has(id)) return 0;
    const inner = new Set([...seen, id]);
    let used = 0;
    const kids = children(id);
    for (const c of kids) used += place(c, top + used, inner);
    const arrive = kids.map((c) => row.get(c) ?? top);
    // A stop sits on the row of its first line; a capsule reaches from its first line to its last.
    const r = arrive[0] ?? top;
    const last = Math.max(r, ...arrive);
    const capsule = isCapsule(id);
    // Branches go off to the right on rows of their own: off a capsule below its top row when it is
    // long or its LV runs on, off another stop below its own row when it runs on.
    const runsOn = parent.has(id);
    const bs = branches(id);
    const start = capsule ? (last > r || runsOn ? r + 1 : r) : runsOn ? r + 1 : r;
    bs.forEach((b, i) => {
      row.set(b, start + i);
      rowEnd.set(b, start + i);
    });
    const end = Math.max(top + Math.max(1, used) - 1, start + bs.length - 1);
    row.set(id, r);
    rowEnd.set(id, capsule ? Math.max(last, start + bs.length - 1) : r);
    return end - top + 1;
  };
  const roots = order.filter((id) => !branchOf.has(id) && !parent.has(id));
  roots.sort((a, b) => (column.get(a) ?? 0) - (column.get(b) ?? 0) || (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
  let next = 0;
  for (const id of roots) next += place(id, next, new Set());
  // A branch of a stop that is itself never placed (a cycle) still gets a row.
  for (const id of order) {
    if (row.has(id)) continue;
    row.set(id, next);
    rowEnd.set(id, next);
    next++;
  }

  // A capsule's name stands above it: where another stop of its column is right above (or a capsule
  // right above another stop), a free row goes in between. Everything below moves down one row.
  const ids = [...row.keys()];
  for (let guard = 0; guard < ids.length; guard++) {
    const clash = ids
      .flatMap((lower) =>
        ids
          .filter(
            (upper) =>
              upper !== lower &&
              (isCapsule(upper) || isCapsule(lower)) &&
              column.get(upper) === column.get(lower) &&
              (rowEnd.get(upper) ?? 0) === (row.get(lower) ?? 0) - 1,
          )
          .map(() => row.get(lower) ?? 0),
      )
      .sort((a, b) => a - b)[0];
    if (clash === undefined) break;
    for (const id of ids) {
      if ((row.get(id) ?? 0) >= clash) row.set(id, (row.get(id) ?? 0) + 1);
      if ((rowEnd.get(id) ?? 0) >= clash) rowEnd.set(id, (rowEnd.get(id) ?? 0) + 1);
    }
  }
  const changed = marks.changed;
  const isStale = (id: string) => {
    const r = byRid.get(id);
    return changed ? changed.has(id) : r?.station.state === 'veraltet';
  };
  const isFresh = (id: string) => {
    const r = byRid.get(id);
    if (!r || isStale(id)) return false;
    return stationGroupOf(r.station.definition) === 'eingang' && consumers(id).concat(branches(id)).some(isStale);
  };

  const stops: NetStop[] = order.map((id) => {
    const r = byRid.get(id) as Raw;
    const st = r.station;
    const capsule = isCapsule(id);
    const group = stationGroupOf(st.definition) ?? 'uebersetzt';
    const out = outs(id);
    const firstOut = out[0];
    const into = ins(id);
    // A stop without wires runs on the line of its own family (an LVZ: LV); a block without a family
    // on the neutral line (KB3), which claims no family.
    const line: NetLine = firstOut ? segLine(firstOut) : into[0] ? segLine(into[0]) : capsule ? 'LV' : (classificationOf(st.definition)?.family ?? NEUTRAL_LINE);
    const plaque = capsule || !firstOut ? null : into.length === 0 ? 'before' : into.some((e) => segLine(e) === line) ? null : 'after';
    const stale = isStale(id);
    const file =
      capsule && id === mainRid
        ? 'out'
        : group === 'eingang' && into.length === 0
          ? 'in'
          : group === 'ausgabe'
            ? !stale && (st.state === 'gut' || st.state === 'warnung')
              ? 'out'
              : 'unwritten'
            : null;
    return {
      rid: id,
      block: st.block,
      node: r.level.node,
      label: st.label,
      definition: st.definition,
      kind: capsule ? 'kapsel' : group,
      main: id === mainRid,
      column: column.get(id) ?? 0,
      row: row.get(id) ?? 0,
      rowEnd: rowEnd.get(id) ?? row.get(id) ?? 0,
      line,
      plaque,
      file,
      state: stale && st.state !== 'fehler' ? 'veraltet' : st.state,
      stale,
      fresh: isFresh(id),
      hand: marks.hand?.has(id) === true,
      frozen: st.frozen,
      checkpoint: st.checkpoint,
      workBlock: st.workBlock,
      labelSide: 'centre',
    };
  });
  const at = new Map(stops.map((s) => [s.rid, s]));
  const clamp = (y: number, s: NetStop) => Math.min(Math.max(y, s.row), s.rowEnd);
  /** How many names (they stand above their stop) and stops a turn at `t` from row `y1` to `y2` would cross. */
  const crossings = (t: number, y1: number, y2: number) =>
    stops.filter((s) => {
      if (s.row <= Math.min(y1, y2) || s.row > Math.max(y1, y2)) return false;
      const half = ((s.label.length + 2) * NET_CHAR) / 2;
      return Math.abs(t - s.column) < Math.max(half, 0.12);
    }).length;
  const segments: NetSegment[] = edges.flatMap((e) => {
    const a = at.get(e.from);
    const b = at.get(e.to);
    if (!a || !b) return [];
    // A capsule is left at the height of what it runs into, and reached at the height a line comes in on.
    const ya = clamp(b.row, a);
    const yb = clamp(ya, b);
    // A line joins the one it runs into just before the stop; a second way out of a
    // stop that hangs elsewhere in the tree turns just after it, clear of the names before the target.
    // Where the names of the stops passed would be crossed, the turn moves to a free place.
    const joins = parent.get(e.from) === e.to || branchOf.get(e.to) === e.from;
    const first = joins ? b.column - NET_BEND : a.column + NET_BEND;
    const candidates = [first, joins ? a.column + NET_BEND : b.column - NET_BEND, a.column + 0.5, b.column - 0.5, a.column + 0.15, b.column - 0.15].filter(
      (t) => t > a.column && t < b.column,
    );
    const turn = candidates.reduce((best, t) => (crossings(t, ya, yb) < crossings(best, ya, yb) ? t : best), first);
    const points =
      ya === yb
        ? [
            { x: a.column, y: ya },
            { x: b.column, y: yb },
          ]
        : [
            { x: a.column, y: ya },
            { x: turn, y: ya },
            { x: turn, y: yb },
            { x: b.column, y: yb },
          ];
    return [{ from: e.from, to: e.to, kind: e.kind, line: segLine(e), stale: a.stale || a.fresh, points }];
  });
  return {
    stops: placeLabels(stops, segments),
    segments,
    columns: stops.length === 0 ? 0 : Math.max(...stops.map((s) => s.column)) + 1,
    rows: stops.length === 0 ? 0 : Math.max(...stops.map((s) => s.rowEnd)) + 1,
  };
}
