/**
 * The path of a line of the Fahrplan with round corners (NF3, 13 Dec 2026): the route stays exactly as
 * `levelLine()` lays it — not the shortest way, not the soft curves of the Baukasten's cables —, only every
 * corner gets a circular arc, so the Fahrplan reads like an underground map. Pure: points in, an SVG path out.
 */

/** A point of the drawing, in its own pixels. */
export interface NetPoint {
  x: number;
  y: number;
}

/** The radius of every corner of the Fahrplan's lines, in pixels. */
export const NET_CORNER = 18;

/** Below this a length or a turn counts as none. */
const EPS = 1e-6;

const fmt = (v: number) => String(Math.round(v * 100) / 100);

/** The points without repeats and without points in the middle of a straight run: only real corners stay. */
function corners(points: readonly NetPoint[]): NetPoint[] {
  const out: NetPoint[] = [];
  for (const p of points) {
    const last = out.at(-1);
    if (last && Math.abs(last.x - p.x) < EPS && Math.abs(last.y - p.y) < EPS) continue;
    const before = out.at(-2);
    if (before && last) {
      const cross = (last.x - before.x) * (p.y - last.y) - (last.y - before.y) * (p.x - last.x);
      const dot = (last.x - before.x) * (p.x - last.x) + (last.y - before.y) * (p.y - last.y);
      // Straight on through `last`: it is no corner.
      if (Math.abs(cross) < EPS && dot > 0) out.pop();
    }
    out.push(p);
  }
  return out;
}

/**
 * An SVG path through `points` with each corner rounded by `radius`. The arc touches both pieces of track, so
 * the line never leaves its route. Where two corners are closer than twice the radius (or a corner is closer
 * to an end than the radius), that corner's radius shrinks so the arcs meet at most halfway and never
 * overshoot. A turn straight back is left sharp.
 */
export function roundedPath(points: readonly NetPoint[], radius: number = NET_CORNER): string {
  const p = corners(points);
  const first = p[0];
  if (!first) return '';
  const len = (a: NetPoint, b: NetPoint) => Math.hypot(b.x - a.x, b.y - a.y);
  // How far the arc at each inner point reaches along its pieces (0: sharp), as tan(turn / 2) for one unit of radius.
  const reach = p.map((q, i) => {
    const a = p[i - 1];
    const b = p[i + 1];
    if (!a || !b) return 0;
    const inX = (q.x - a.x) / len(a, q);
    const inY = (q.y - a.y) / len(a, q);
    const outX = (b.x - q.x) / len(q, b);
    const outY = (b.y - q.y) / len(q, b);
    const turn = Math.acos(Math.max(-1, Math.min(1, inX * outX + inY * outY)));
    return turn > EPS && turn < Math.PI - 1e-3 ? Math.tan(turn / 2) : 0;
  });
  const parts = [`M${fmt(first.x)} ${fmt(first.y)}`];
  let at = first;
  for (let i = 1; i < p.length; i += 1) {
    const q = p[i] as NetPoint;
    const a = p[i - 1] as NetPoint;
    const b = p[i + 1];
    const k = reach[i] ?? 0;
    if (!b || k === 0 || radius <= 0) {
      parts.push(`L${fmt(q.x)} ${fmt(q.y)}`);
      at = q;
      continue;
    }
    // The piece before and after: shared halfway with a corner at its other end, whole towards an end.
    const roomIn = len(a, q) / ((reach[i - 1] ?? 0) > 0 ? 2 : 1);
    const roomOut = len(q, b) / ((reach[i + 1] ?? 0) > 0 ? 2 : 1);
    const t = Math.min(radius * k, roomIn, roomOut);
    const r = t / k;
    const inL = len(a, q);
    const outL = len(q, b);
    const start = { x: q.x - ((q.x - a.x) / inL) * t, y: q.y - ((q.y - a.y) / inL) * t };
    const end = { x: q.x + ((b.x - q.x) / outL) * t, y: q.y + ((b.y - q.y) / outL) * t };
    // Turning clockwise on screen (y runs down) is the arc's sweep 1.
    const sweep = (q.x - a.x) * (b.y - q.y) - (q.y - a.y) * (b.x - q.x) > 0 ? 1 : 0;
    if (Math.abs(start.x - at.x) > EPS || Math.abs(start.y - at.y) > EPS) parts.push(`L${fmt(start.x)} ${fmt(start.y)}`);
    parts.push(`A${fmt(r)} ${fmt(r)} 0 0 ${sweep} ${fmt(end.x)} ${fmt(end.y)}`);
    at = end;
  }
  return parts.join(' ');
}
