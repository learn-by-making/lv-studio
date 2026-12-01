/**
 * The little linear algebra the view needs: points, directions and affine
 * maps in three dimensions. No library — a placement chain is a product of
 * 3×4 matrices, and that is all there is to it.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Point2 {
  x: number;
  y: number;
}

/**
 * An affine map `p ↦ A·p + t`. `a` is row-major: `[a11, a12, a13, a21, …]`.
 * Columns of `A` are the images of the local x, y and z axes.
 */
export interface Affine {
  a: readonly [number, number, number, number, number, number, number, number, number];
  t: Vec3;
}

export const IDENTITY: Affine = { a: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: { x: 0, y: 0, z: 0 } };

/** Coordinates to the micrometre — far below any building tolerance (same rule as plan.ts). */
export function tidy(value: number): number {
  const out = Math.round(value * 1e6) / 1e6;
  return Object.is(out, -0) ? 0 : out;
}

export function vec(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

export function add(p: Vec3, q: Vec3): Vec3 {
  return { x: p.x + q.x, y: p.y + q.y, z: p.z + q.z };
}

export function sub(p: Vec3, q: Vec3): Vec3 {
  return { x: p.x - q.x, y: p.y - q.y, z: p.z - q.z };
}

export function scale(p: Vec3, factor: number): Vec3 {
  return { x: p.x * factor, y: p.y * factor, z: p.z * factor };
}

export function dot(p: Vec3, q: Vec3): number {
  return p.x * q.x + p.y * q.y + p.z * q.z;
}

export function cross(p: Vec3, q: Vec3): Vec3 {
  return { x: p.y * q.z - p.z * q.y, y: p.z * q.x - p.x * q.z, z: p.x * q.y - p.y * q.x };
}

export function length(p: Vec3): number {
  return Math.hypot(p.x, p.y, p.z);
}

/** `null` for a zero vector: a direction of length zero is not a direction. */
export function normalize(p: Vec3): Vec3 | null {
  const l = length(p);
  if (l < 1e-12) return null;
  return { x: p.x / l, y: p.y / l, z: p.z / l };
}

export function tidyVec(p: Vec3): Vec3 {
  return { x: tidy(p.x), y: tidy(p.y), z: tidy(p.z) };
}

/** An affine map from three axis images and an origin. */
export function frame(x: Vec3, y: Vec3, z: Vec3, origin: Vec3): Affine {
  return { a: [x.x, y.x, z.x, x.y, y.y, z.y, x.z, y.z, z.z], t: origin };
}

/** The linear part only: a direction, not a point. */
export function applyLinear(m: Affine, p: Vec3): Vec3 {
  const a = m.a;
  return {
    x: a[0] * p.x + a[1] * p.y + a[2] * p.z,
    y: a[3] * p.x + a[4] * p.y + a[5] * p.z,
    z: a[6] * p.x + a[7] * p.y + a[8] * p.z,
  };
}

export function apply(m: Affine, p: Vec3): Vec3 {
  return add(applyLinear(m, p), m.t);
}

/** `outer ∘ inner`: first `inner`, then `outer` — the placement chain folded top down. */
export function compose(outer: Affine, inner: Affine): Affine {
  const o = outer.a;
  const i = inner.a;
  const a: number[] = [];
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      a.push(
        (o[r * 3] as number) * (i[c] as number) +
          (o[r * 3 + 1] as number) * (i[3 + c] as number) +
          (o[r * 3 + 2] as number) * (i[6 + c] as number),
      );
    }
  }
  return { a: a as unknown as Affine['a'], t: apply(outer, inner.t) };
}

export function determinant(m: Affine): number {
  const a = m.a;
  return (
    a[0] * (a[4] * a[8] - a[5] * a[7]) -
    a[1] * (a[3] * a[8] - a[5] * a[6]) +
    a[2] * (a[3] * a[7] - a[4] * a[6])
  );
}

/** Twice the signed area of a 2D ring; positive when it runs counter-clockwise. */
export function signedArea2(points: readonly Point2[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i] as Point2;
    const b = points[(i + 1) % points.length] as Point2;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum;
}

/** Newell's method: the normal of a planar 3D polygon, in the direction its vertices turn. */
export function newell(points: readonly Vec3[]): Vec3 {
  let x = 0;
  let y = 0;
  let z = 0;
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i] as Vec3;
    const q = points[(i + 1) % points.length] as Vec3;
    x += (p.y - q.y) * (p.z + q.z);
    y += (p.z - q.z) * (p.x + q.x);
    z += (p.x - q.x) * (p.y + q.y);
  }
  return normalize({ x, y, z }) ?? { x: 0, y: 0, z: 0 };
}

/** Ray casting; holes count as outside. */
export function insidePolygon(
  outer: readonly Point2[],
  holes: readonly (readonly Point2[])[],
  point: Point2,
): boolean {
  const inRing = (ring: readonly Point2[]) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const a = ring[i] as Point2;
      const b = ring[j] as Point2;
      if (a.y > point.y !== b.y > point.y) {
        const x = ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
        if (point.x < x) inside = !inside;
      }
    }
    return inside;
  };
  return inRing(outer) && !holes.some(inRing);
}

export interface Bounds2 {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function bounds2(points: Iterable<Point2>): Bounds2 {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (minX === Number.POSITIVE_INFINITY) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { minX, minY, maxX, maxY };
}
