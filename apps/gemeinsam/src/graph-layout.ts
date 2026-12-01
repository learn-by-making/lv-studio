/**
 * Where a node stands in the Baukasten graph when nobody has moved it: one column per step of
 * the work (`graphColumns`), and inside a column the nodes one below the other **by their drawn
 * height**. A fixed row height put a tall node (ports, result tiles, the Arbeitsbaustein's bar) over
 * the next one in its column. A node not measured yet counts with `ROW`, so the first drawing is the
 * old one and the next frame corrects it. A position saved by moving a node is not touched here.
 */
import { graphColumns, type Workflow } from '@lv-studio/workflow';

export type Pos = { x: number; y: number };

/** Left and top margin of the plane. */
export const MARGIN = 24;
/** From one column's left edge to the next. */
export const COLUMN = 270;
/** The height counted for a node that is not drawn yet. */
export const ROW = 150;
/** The free space between two nodes of one column, enough for the marks on the next node's border. */
export const GAP = 28;

export function startPositions(w: Workflow, heights: Readonly<Record<string, number>> = {}): Record<string, Pos> {
  const columns = graphColumns(w);
  const nextTop = new Map<number, number>();
  const out: Record<string, Pos> = {};
  for (const b of w.blocks) {
    const c = columns.get(b.id) ?? 0;
    const y = nextTop.get(c) ?? MARGIN;
    out[b.id] = { x: MARGIN + c * COLUMN, y };
    const h = heights[b.id];
    nextTop.set(c, y + (h !== undefined && h > 0 ? h + GAP : ROW));
  }
  return out;
}
