import { workflowAtPath } from './nesting.js';
import type { PortKind } from './catalogue.js';
import { type BlockInstance, executionOrder, type Workflow } from './workflow.js';

/**
 * One level of a graph as the Baukasten, the Fahrplan and the window „Workflow“ show it (NE3): the one
 * derivation all three read, so none of them keeps a list of its own.
 *
 * - `blocks`: every block of the level at `path` — IN and OUT, Workflow nodes and blocks beside them
 *   included — in the order of the run (`executionOrder()`); a graph with a loop keeps the order of its
 *   blocks.
 * - `wires`: one per pair of blocks wired on this level, from → to, in the order of the connections;
 *   two cables between the same two blocks (two Datenarten) are one wire here.
 *
 * On the top level of a Gewerk's LV-Erstellung (`path` empty) the blocks are its Workflow nodes: the
 * level above the open Workflow, „all Workflows of the Vergabeeinheit and the connections between
 * them“. Pure: it reads the graph it is given, the live one of the store, so a change in the Baukasten
 * is in it at once.
 */
export interface LevelWire {
  from: string;
  to: string;
  /** The Datenart of the first cable between the two: the Fahrplan's line wears its colour (NF3), never its name. */
  kind: PortKind;
}

export interface LevelView {
  path: readonly string[];
  blocks: BlockInstance[];
  wires: LevelWire[];
}

export function levelView(root: Workflow, path: readonly string[]): LevelView {
  const level = workflowAtPath(root, path);
  const blocks = executionOrder(level) ?? level.blocks;
  const ids = new Set(level.blocks.map((b) => b.id));
  const seen = new Set<string>();
  const wires: LevelWire[] = [];
  for (const c of level.connections) {
    const key = `${c.from}>${c.to}`;
    if (!ids.has(c.from) || !ids.has(c.to) || c.from === c.to || seen.has(key)) continue;
    seen.add(key);
    wires.push({ from: c.from, to: c.to, kind: c.fromPort });
  }
  return { path, blocks, wires };
}

/** A stop of the Fahrplan: a block of the level, where it stands in grid units (columns, rows). */
export interface LineStop {
  id: string;
  column: number;
  row: number;
}

/** A piece of track between two stops, at right angles, in grid units. */
export interface LineSegment {
  from: string;
  to: string;
  /** The wire's Datenart (`LevelWire.kind`). */
  kind: PortKind;
  points: { x: number; y: number }[];
}

export interface LevelLine {
  /** In the order of `LevelView.blocks`. */
  stops: LineStop[];
  segments: LineSegment[];
  columns: number;
  rows: number;
}

/** Where a line bends before the stop it runs into, in columns. */
export const LINE_BEND = 0.35;

/**
 * Where each stop of a level stands on the Fahrplan: the column is the longest way from a stop
 * nothing runs into (so every line runs to the right), the row the highest of the stops it comes
 * from when that place is free, else the next free one below. A wire is a straight piece on one row,
 * else it bends just before the stop it runs into; a wire that runs back (a loop) goes round below.
 * Pure; the drawing scales the grid.
 */
export function levelLine(view: LevelView): LevelLine {
  const ids = view.blocks.map((b) => b.id);
  const rank = new Map(ids.map((id, i) => [id, i]));
  const into = (id: string) => view.wires.filter((w) => w.to === id && (rank.get(w.from) ?? 0) < (rank.get(id) ?? 0)).map((w) => w.from);
  const column = new Map<string, number>();
  for (const id of ids) column.set(id, Math.max(0, ...into(id).map((f) => (column.get(f) ?? 0) + 1)));
  const taken = new Set<string>();
  const row = new Map<string, number>();
  for (const id of ids) {
    const c = column.get(id) ?? 0;
    const from = into(id).map((f) => row.get(f) ?? 0);
    let r = from.length > 0 ? Math.min(...from) : 0;
    while (taken.has(`${c}:${r}`)) r += 1;
    taken.add(`${c}:${r}`);
    row.set(id, r);
  }
  const stops = ids.map((id) => ({ id, column: column.get(id) ?? 0, row: row.get(id) ?? 0 }));
  const rows = stops.length === 0 ? 0 : Math.max(...stops.map((s) => s.row)) + 1;
  const at = new Map(stops.map((s) => [s.id, s]));
  const segments = view.wires.flatMap((w): LineSegment[] => {
    const a = at.get(w.from);
    const b = at.get(w.to);
    if (!a || !b) return [];
    if (b.column <= a.column) {
      // Back to an earlier stop: round below every row.
      const below = rows - 0.5;
      return [
        {
          from: w.from,
          to: w.to,
          kind: w.kind,
          points: [
            { x: a.column, y: a.row },
            { x: a.column + LINE_BEND, y: a.row },
            { x: a.column + LINE_BEND, y: below },
            { x: b.column - LINE_BEND, y: below },
            { x: b.column - LINE_BEND, y: b.row },
            { x: b.column, y: b.row },
          ],
        },
      ];
    }
    const points =
      a.row === b.row
        ? [
            { x: a.column, y: a.row },
            { x: b.column, y: b.row },
          ]
        : [
            { x: a.column, y: a.row },
            { x: b.column - LINE_BEND, y: a.row },
            { x: b.column - LINE_BEND, y: b.row },
            { x: b.column, y: b.row },
          ];
    return [{ from: w.from, to: w.to, kind: w.kind, points }];
  });
  return { stops, segments, columns: stops.length === 0 ? 0 : Math.max(...stops.map((s) => s.column)) + 1, rows };
}
