import { levelLine, levelView, type Workflow } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { NET_CORNER, roundedPath } from './net-path.js';

describe('roundedPath: the Fahrplan’s route with round corners (NF3)', () => {
  it('a straight piece stays straight; one point or none draws nothing to bend', () => {
    expect(roundedPath([])).toBe('');
    expect(roundedPath([{ x: 3, y: 4 }])).toBe('M3 4');
    expect(roundedPath([{ x: 0, y: 0 }, { x: 100, y: 0 }])).toBe('M0 0 L100 0');
  });

  it('a corner becomes an arc of the radius that touches both pieces: the route itself stays', () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], 20)).toBe('M0 0 L80 0 A20 20 0 0 1 100 20 L100 100');
    // Turning the other way on screen: the other sweep.
    expect(roundedPath([{ x: 0, y: 100 }, { x: 100, y: 100 }, { x: 100, y: 0 }], 20)).toBe('M0 100 L80 100 A20 20 0 0 0 100 80 L100 0');
  });

  it('one radius for every corner, by default `NET_CORNER`', () => {
    const d = roundedPath([{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 200 }, { x: 400, y: 200 }]);
    expect(d).toBe(`M0 0 L${200 - NET_CORNER} 0 A${NET_CORNER} ${NET_CORNER} 0 0 1 200 ${NET_CORNER} L200 ${200 - NET_CORNER} A${NET_CORNER} ${NET_CORNER} 0 0 0 ${200 + NET_CORNER} 200 L400 200`);
  });

  it('two corners closer than twice the radius share the piece between them: each radius shrinks to half of it, no overshoot', () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 20 }, { x: 200, y: 20 }], 20)).toBe('M0 0 L90 0 A10 10 0 0 1 100 10 A10 10 0 0 0 110 20 L200 20');
  });

  it('a corner closer to an end than the radius takes the whole piece to the end, no more', () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 100 }], 20)).toBe('M0 0 A10 10 0 0 1 10 10 L10 100');
  });

  it('points in the middle of a straight run and repeated points are no corners', () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], 20)).toBe('M0 0 L80 0 A20 20 0 0 1 100 20 L100 100');
  });

  it('a turn straight back stays sharp; radius 0 draws the corners sharp', () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 0 }], 20)).toBe('M0 0 L100 0 L50 0');
    expect(roundedPath([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], 0)).toBe('M0 0 L100 0 L100 100');
  });

  it('every route `levelLine` lays: the arcs stay on the route, the ends stay where they were', () => {
    const w: Workflow = {
      id: 'w',
      name: 'W',
      blocks: [
        { id: 'a', definition: 'liste', config: {} },
        { id: 'b', definition: 'liste', config: {} },
        { id: 'c', definition: 'list2lv', config: {} },
        { id: 'd', definition: 'lv', config: {} },
      ],
      connections: [
        { from: 'a', to: 'c', fromPort: 'list', toPort: 'list' },
        { from: 'b', to: 'c', fromPort: 'list', toPort: 'list' },
        { from: 'c', to: 'd', fromPort: 'positions', toPort: 'positions' },
        { from: 'd', to: 'a', fromPort: 'lv', toPort: 'lv' },
      ],
    };
    const px = (p: { x: number; y: number }) => ({ x: 90 + p.x * 170, y: 34 + p.y * 64 });
    for (const g of levelLine(levelView(w, [])).segments) {
      const pts = g.points.map(px);
      const d = roundedPath(pts);
      const first = pts[0] as { x: number; y: number };
      const last = pts.at(-1) as { x: number; y: number };
      expect(d.startsWith(`M${first.x} ${first.y}`)).toBe(true);
      expect(d.endsWith(`${last.x} ${last.y}`)).toBe(true);
      // Every point the path names lies on the route (the polyline): no arc leaves it at its ends.
      const named = [...d.matchAll(/(?:[ML]|A[\d.]+ [\d.]+ 0 0 [01]) ?(-?[\d.]+) (-?[\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
      const onRoute = (q: { x: number; y: number }) =>
        pts.some((a, i) => {
          const b = pts[i + 1];
          if (!b) return false;
          const within = (v: number, s: number, e: number) => v >= Math.min(s, e) - 0.01 && v <= Math.max(s, e) + 0.01;
          return within(q.x, a.x, b.x) && within(q.y, a.y, b.y) && (Math.abs(a.x - b.x) < 0.01 || Math.abs(a.y - b.y) < 0.01);
        });
      for (const q of named) expect(onRoute(q)).toBe(true);
      if (g.points.length > 2) expect(d).toContain('A');
    }
  });
});
