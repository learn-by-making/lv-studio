import type { Matrix, Path, Point, Frame, Segment, PageModel, Subpath } from './types.js';

export const UNIT: Matrix = [1, 0, 0, 1, 0, 0];

/** `m × n` in PDF order: first `m`, then `n` (as `cm` concatenates). */
export function times(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ];
}

export function apply(m: Matrix, x: number, y: number): Point {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function emptyFrame(): Frame {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

export function extend(r: Frame, p: Point): void {
  r.minX = Math.min(r.minX, p.x);
  r.minY = Math.min(r.minY, p.y);
  r.maxX = Math.max(r.maxX, p.x);
  r.maxY = Math.max(r.maxY, p.y);
}

/** Every point that defines the path: end points and Bézier control points. */
export function pointsOf(subpaths: readonly Subpath[]): Point[] {
  const out: Point[] = [];
  for (const t of subpaths) {
    out.push(t.start);
    for (const s of t.segmente) {
      if (s.art === 'kurve') out.push(s.k1, s.k2);
      out.push(s.bis);
    }
  }
  return out;
}

/** Rahmen over end and control points (the control polygon contains the curve). */
export function frameOf(subpaths: readonly Subpath[]): Frame {
  const r = emptyFrame();
  for (const p of pointsOf(subpaths)) extend(r, p);
  return r;
}

export function hasCurves(path: Path | Subpath): boolean {
  const pieces = 'teilpfade' in path ? path.teilpfade : [path];
  return pieces.some((t) => t.segmente.some((s) => s.art === 'kurve'));
}

/** Vertices of a straight-only sub-path, without a repeated closing vertex. */
export function corners(t: Subpath): Point[] {
  const pts = [t.start, ...t.segmente.map((s) => s.bis)];
  const last = pts[pts.length - 1] as Point;
  if (pts.length > 1 && last.x === t.start.x && last.y === t.start.y) pts.pop();
  return pts;
}

/** A sub-path encloses an area: closed explicitly, or ending exactly at its start. */
export function isClosed(t: Subpath): boolean {
  if (t.geschlossen) return true;
  const last = t.segmente[t.segmente.length - 1];
  return last !== undefined && last.bis.x === t.start.x && last.bis.y === t.start.y;
}

/** Signed shoelace area of exact vertices (page units²). */
export function gaussArea(pts: readonly Point[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i] as Point;
    const b = pts[(i + 1) % pts.length] as Point;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/** Even-odd ray test against exact vertices. Points on an edge count as inside. */
export function liesIn(p: Point, pts: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const a = pts[i] as Point;
    const b = pts[j] as Point;
    // on the edge?
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (
      Math.abs(cross) < 1e-9 &&
      p.x >= Math.min(a.x, b.x) - 1e-9 &&
      p.x <= Math.max(a.x, b.x) + 1e-9 &&
      p.y >= Math.min(a.y, b.y) - 1e-9 &&
      p.y <= Math.max(a.y, b.y) + 1e-9
    ) {
      return true;
    }
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * A Bézier as straight pieces whose distance from the curve stays within
 * `toleranz` (page units). Only on the planner's explicit request — the
 * result is an approximation and every caller says so.
 */
export function flattenCurve(s: Extract<Segment, { art: 'kurve' }>, tolerance: number): Point[] {
  const out: Point[] = [];
  const pieces = (p0: Point, p1: Point, p2: Point, p3: Point, depth: number) => {
    // flatness bound: max distance of control points from the chord
    const d = (p: Point) => {
      const l = distance(p0, p3);
      if (l === 0) return distance(p, p0);
      return Math.abs((p3.x - p0.x) * (p0.y - p.y) - (p0.x - p.x) * (p3.y - p0.y)) / l;
    };
    if (depth >= 16 || Math.max(d(p1), d(p2)) * 0.75 <= tolerance) {
      out.push(p3);
      return;
    }
    const m = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const p01 = m(p0, p1);
    const p12 = m(p1, p2);
    const p23 = m(p2, p3);
    const a = m(p01, p12);
    const b = m(p12, p23);
    const middle = m(a, b);
    pieces(p0, p01, a, middle, depth + 1);
    pieces(middle, b, p23, p3, depth + 1);
  };
  pieces(s.von, s.k1, s.k2, s.bis, 0);
  return out;
}

/**
 * The transform from user space to a y-down viewer box of `breite × hoehe`
 * (page size after rotation): MediaBox offset, `/Rotate` (clockwise) and the
 * flip. `matrix(a b c d e f)` in SVG takes the same six numbers.
 */
export function viewMatrix(m: PageModel): {
  matrix: Matrix;
  breite: number;
  hoehe: number;
} {
  const [x0, y0, x1, y1] = m.sichtbar;
  const w = x1 - x0;
  const h = y1 - y0;
  // to origin, y down
  const flip: Matrix = [1, 0, 0, -1, -x0, y1];
  let rot: Matrix = UNIT;
  let width = w;
  let height = h;
  if (m.drehung === 90) {
    rot = [0, 1, -1, 0, h, 0];
    width = h;
    height = w;
  } else if (m.drehung === 180) {
    rot = [-1, 0, 0, -1, w, h];
  } else if (m.drehung === 270) {
    rot = [0, -1, 1, 0, 0, w];
    width = h;
    height = w;
  }
  return { matrix: times(flip, rot), breite: width, hoehe: height };
}
