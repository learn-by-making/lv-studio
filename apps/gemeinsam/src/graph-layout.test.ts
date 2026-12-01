import { describe, expect, it } from 'vitest';
import type { Workflow } from '@lv-studio/workflow';
import { COLUMN, GAP, MARGIN, ROW, startPositions } from './graph-layout.js';

/** Two sources in the first column, both feeding one block in the second. */
const w = {
  blocks: [
    { id: 'a', definition: 'raumliste', config: {} },
    { id: 'b', definition: 'raumliste', config: {} },
    { id: 'c', definition: 'flaechengewerke', config: {} },
  ],
  connections: [
    { from: 'a', to: 'c', fromPort: 'rooms', toPort: 'rooms' },
    { from: 'b', to: 'c', fromPort: 'rooms', toPort: 'rooms' },
  ],
} as unknown as Workflow;

describe('startPositions', () => {
  it('stacks the nodes of a column by their drawn height, so a tall node does not cover the next', () => {
    const p = startPositions(w, { a: 330, b: 120, c: 200 });
    expect(p.a).toEqual({ x: MARGIN, y: MARGIN });
    expect(p.b).toEqual({ x: MARGIN, y: MARGIN + 330 + GAP });
    expect(p.c).toEqual({ x: MARGIN + COLUMN, y: MARGIN });
    // The first node ends above the second one starts.
    expect(p.a!.y + 330).toBeLessThan(p.b!.y);
  });

  it('counts a node not drawn yet with the row height, as before', () => {
    const p = startPositions(w);
    expect(p.b).toEqual({ x: MARGIN, y: MARGIN + ROW });
    expect(startPositions(w, { a: 0 }).b).toEqual({ x: MARGIN, y: MARGIN + ROW });
  });
});
