import { type BlockInstance, definitionOf, graphColumns, innerWorkflow, inputKinds, outputKinds, type Workflow } from '@lv-studio/workflow';

/**
 * Where nodes stand before anybody moved them, for Stapel and Reiter alike: by column
 * in run order, each node below the one above it with `gap` between them. A node's height is what the
 * layout measured, else an estimate from what it shows — its port rows and, on a Workflow node, the
 * „ein“/„aus“ list — so a tall Workflow node never runs into the next one. Pure, no DOM.
 */

export interface KitPos {
  x: number;
  y: number;
}

export interface KitGrid {
  /** From the left edge of one column to the next. */
  column: number;
  /** The least distance from one node's top to the next one's in a column (room for result tiles). */
  row: number;
  /** Free space between two nodes in a column, for the marks on the border (↻ ❄ ◆). */
  gap?: number;
  /** How the layout draws a node: its width, and its height as a base plus a line per port row and list entry. */
  node?: { width: number; base: number; port: number; list: number };
}

export interface KitBox extends KitPos {
  id: string;
  width: number;
  height: number;
}

/** What a node shows, in lines: its port rows (inputs beside outputs) and its „ein“/„aus“ list. */
export function kitNodeLines(level: Workflow, block: BlockInstance): { ports: number; list: number } {
  const def = definitionOf(block);
  const ins = def ? inputKinds(def).length : 0;
  const outs = def ? outputKinds(def).length : 0;
  if (!innerWorkflow(block)) return { ports: Math.max(ins, outs), list: 0 };
  // As `useNodeFiles` lists them: one entry per wire in (else per input), one per output.
  const wiresIn = level.connections.filter((c) => c.to === block.id).length;
  return { ports: Math.max(ins, outs), list: (wiresIn > 0 ? wiresIn : ins) + outs };
}

/** The estimated height of a node on `grid`, or null when the layout gives no node measure. */
export function kitNodeHeight(level: Workflow, block: BlockInstance, grid: KitGrid): number | null {
  if (!grid.node) return null;
  const lines = kitNodeLines(level, block);
  return grid.node.base + lines.ports * grid.node.port + lines.list * grid.node.list;
}

/** Every node's box where it starts: measured `heights` win over the estimate. */
export function kitStartBoxes(workflow: Workflow, grid: KitGrid, heights: Readonly<Record<string, number>> = {}): KitBox[] {
  const columns = graphColumns(workflow);
  const next = new Map<number, number>();
  const gap = grid.gap ?? 0;
  return workflow.blocks.map((block) => {
    const col = columns.get(block.id) ?? 0;
    const y = next.get(col) ?? 40;
    const measured = heights[block.id];
    const height = measured !== undefined && measured > 0 ? measured : (kitNodeHeight(workflow, block, grid) ?? grid.row - gap);
    next.set(col, y + Math.max(grid.row, height + gap));
    return { id: block.id, x: 40 + col * grid.column, y, width: grid.node?.width ?? grid.column, height };
  });
}

/** Where nodes stand before anybody moved them. */
export function kitStartPositions(workflow: Workflow, grid: KitGrid, heights: Readonly<Record<string, number>> = {}): Record<string, KitPos> {
  const out: Record<string, KitPos> = {};
  for (const b of kitStartBoxes(workflow, grid, heights)) out[b.id] = { x: b.x, y: b.y };
  return out;
}

/** The pairs of boxes that overlap, keeping `margin` around each (for the tests and the check). */
export function kitOverlaps(boxes: readonly KitBox[], margin = 0): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i] as KitBox;
      const b = boxes[j] as KitBox;
      const apart =
        a.x + a.width + margin <= b.x || b.x + b.width + margin <= a.x || a.y + a.height + margin <= b.y || b.y + b.height + margin <= a.y;
      if (!apart) out.push([a.id, b.id]);
    }
  }
  return out;
}
