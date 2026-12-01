import { describe, expect, it } from 'vitest';
import { resizeRect, WINDOW_EDGES, WINDOW_MIN, type WindowEdge } from './window-resize.js';

const start = { x: 200, y: 100, w: 600, h: 400 };
const room = { vw: 1280, vh: 800, top: 52 };

describe('resizeRect: every edge and corner resizes the window', () => {
  it.each([
    ['e', 50, 30, { x: 200, y: 100, w: 650, h: 400 }],
    ['w', -50, 30, { x: 150, y: 100, w: 650, h: 400 }],
    ['s', 30, 50, { x: 200, y: 100, w: 600, h: 450 }],
    ['n', 30, -20, { x: 200, y: 80, w: 600, h: 420 }],
    ['se', 50, 50, { x: 200, y: 100, w: 650, h: 450 }],
    ['sw', -50, 50, { x: 150, y: 100, w: 650, h: 450 }],
    ['ne', 50, -20, { x: 200, y: 80, w: 650, h: 420 }],
    ['nw', -50, -20, { x: 150, y: 80, w: 650, h: 420 }],
  ] as [WindowEdge, number, number, object][])('%s by (%i, %i): the pulled edge moves, the opposite one stays', (edge, dx, dy, want) => {
    expect(resizeRect(start, edge, dx, dy, room)).toEqual(want);
  });

  it('there are eight handles: four edges, four corners', () => {
    expect([...WINDOW_EDGES].sort()).toEqual(['e', 'n', 'ne', 'nw', 's', 'se', 'sw', 'w']);
  });

  it('never smaller than the minimum; the opposite edge does not move', () => {
    expect(resizeRect(start, 'e', -1000, 0, room)).toEqual({ x: 200, y: 100, w: WINDOW_MIN.w, h: 400 });
    expect(resizeRect(start, 'w', 1000, 0, room)).toEqual({ x: 800 - WINDOW_MIN.w, y: 100, w: WINDOW_MIN.w, h: 400 });
    expect(resizeRect(start, 's', 0, -1000, room)).toEqual({ x: 200, y: 100, w: 600, h: WINDOW_MIN.h });
    expect(resizeRect(start, 'n', 0, 1000, room)).toEqual({ x: 200, y: 500 - WINDOW_MIN.h, w: 600, h: WINDOW_MIN.h });
    expect(resizeRect(start, 'se', -1000, -1000, { ...room, minW: 400, minH: 300 })).toEqual({ x: 200, y: 100, w: 400, h: 300 });
  });

  it('stays inside the browser window and below the app’s first bar', () => {
    expect(resizeRect(start, 'e', 5000, 0, room)).toEqual({ x: 200, y: 100, w: 1080, h: 400 });
    expect(resizeRect(start, 'w', -5000, 0, room)).toEqual({ x: 0, y: 100, w: 800, h: 400 });
    expect(resizeRect(start, 's', 0, 5000, room)).toEqual({ x: 200, y: 100, w: 600, h: 700 });
    expect(resizeRect(start, 'n', 0, -5000, room)).toEqual({ x: 200, y: 52, w: 600, h: 448 });
    expect(resizeRect(start, 'nw', -5000, -5000, room)).toEqual({ x: 0, y: 52, w: 800, h: 448 });
  });

  it('where there is no room for the minimum, the edge does not move (no jump)', () => {
    const tight = { x: 0, y: 52, w: 320, h: 200 };
    expect(resizeRect(tight, 'e', 100, 0, { vw: 300, vh: 800, top: 52 })).toEqual(tight);
  });
});
