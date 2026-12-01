import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Workflow } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { kitNodeHeight, kitNodeLines, kitOverlaps, kitStartBoxes, kitStartPositions } from './kit-layout.js';

const chain: Workflow = {
  name: 'Kette',
  blocks: [
    { id: 'raumliste', definition: 'raumliste' },
    { id: 'flaechengewerke', definition: 'flaechengewerke' },
    { id: 'lv', definition: 'lv' },
  ],
  connections: [
    { from: 'raumliste', to: 'flaechengewerke', fromPort: 'rooms', toPort: 'rooms' },
    { from: 'flaechengewerke', to: 'lv', fromPort: 'positions', toPort: 'positions' },
  ],
} as unknown as Workflow;

describe('the shared kit window', () => {
  it('lays nodes out by column on the grid the layout gives', () => {
    expect(kitStartPositions(chain, { column: 290, row: 200 })).toEqual({
      raumliste: { x: 40, y: 40 },
      flaechengewerke: { x: 330, y: 40 },
      lv: { x: 620, y: 40 },
    });
    expect(kitStartPositions(chain, { column: 310, row: 260 }).lv).toEqual({ x: 660, y: 40 });
  });

  it('scopes every shared rule to the window, without weight of its own', () => {
    const css = readFileSync(fileURLToPath(new URL('./kit-window.css', import.meta.url)), 'utf8');
    const rules = css.split('\n').filter((l) => l.includes('{'));
    expect(rules.length).toBeGreaterThan(20);
    for (const rule of rules) {
      const selectors = (rule.split('{')[0] ?? '').split(',').map((s) => s.trim());
      for (const s of selectors) expect(s.startsWith(':where([data-kit-window]) ')).toBe(true);
    }
  });
});

describe('where nodes start (kit-layout)', () => {
  const grid = { column: 290, row: 200, gap: 40, node: { width: 220, base: 80, port: 24, list: 16 } };

  it('puts a node below the one above it by its height, never less than a row apart', () => {
    const tall: Workflow = { ...chain, connections: [] } as Workflow;
    const boxes = kitStartBoxes(tall, grid, { raumliste: 300 });
    const middle = boxes[1]?.height ?? 0;
    expect(boxes.map((b) => [b.id, b.y])).toEqual([
      ['raumliste', 40],
      ['flaechengewerke', 40 + 300 + 40],
      ['lv', 380 + Math.max(200, middle + 40)],
    ]);
    expect(kitOverlaps(boxes, 20)).toEqual([]);
  });

  it('estimates a node from its port rows before it is measured', () => {
    const lv = chain.blocks[2];
    if (!lv) throw new Error('lv');
    expect(kitNodeHeight(chain, lv, grid)).toBe(80 + kitNodeLines(chain, lv).ports * 24);
    expect(kitNodeHeight(chain, lv, { column: 290, row: 200 })).toBeNull();
  });

  it('finds overlapping boxes', () => {
    const a = { id: 'a', x: 0, y: 0, width: 100, height: 100 };
    expect(kitOverlaps([a, { ...a, id: 'b', y: 90 }])).toEqual([['a', 'b']]);
    expect(kitOverlaps([a, { ...a, id: 'b', y: 110 }])).toEqual([]);
    expect(kitOverlaps([a, { ...a, id: 'b', y: 110 }], 20)).toEqual([['a', 'b']]);
  });
});
