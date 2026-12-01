/**
 * Resizing a floating window at any of its four edges and four corners. Pure: the new place and size from the edge pulled, the
 * pointer's way since pressing, the smallest size and the browser window. No DOM, no React.
 *
 * The edge that moves stops at the browser window (left, right, bottom) and at the app's first bar
 * (`top`), and never comes closer to the opposite edge than the smallest size; the opposite
 * edge stays where it was. Where the window is already smaller than the room it would need, the edge
 * does not move at all — a pull never makes it jump.
 */

export type WindowEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/** The eight edges and corners, in the order the frame draws their handles. */
export const WINDOW_EDGES: readonly WindowEdge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

/** The smallest floating window, as `inView` keeps it. */
export const WINDOW_MIN = { w: 320, h: 200 } as const;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ResizeBounds {
  /** Width and height of the browser window. */
  vw: number;
  vh: number;
  /** The top no window goes above (the app's first bar, `--window-top`). */
  top: number;
  minW?: number;
  minH?: number;
}

/** `v` kept in [lo, hi]; when that range is empty, `keep`. */
function within(v: number, lo: number, hi: number, keep: number): number {
  return lo <= hi ? Math.min(Math.max(v, lo), hi) : keep;
}

/** The window `start` with `edge` pulled by (dx, dy) pixels. */
export function resizeRect(start: Rect, edge: WindowEdge, dx: number, dy: number, bounds: ResizeBounds): Rect {
  const minW = bounds.minW ?? WINDOW_MIN.w;
  const minH = bounds.minH ?? WINDOW_MIN.h;
  let left = start.x;
  let right = start.x + start.w;
  let top = start.y;
  let bottom = start.y + start.h;
  if (edge.includes('e')) right = within(right + dx, left + minW, bounds.vw, right);
  if (edge.includes('w')) left = within(left + dx, 0, right - minW, left);
  if (edge.includes('s')) bottom = within(bottom + dy, top + minH, bounds.vh, bottom);
  if (edge.includes('n')) top = within(top + dy, bounds.top, bottom - minH, top);
  return { x: left, y: top, w: right - left, h: bottom - top };
}
