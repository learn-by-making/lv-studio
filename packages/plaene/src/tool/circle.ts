import { distance } from '../view/geometry.js';
import type { Point } from '../view/types.js';
import type { Markup, MarkupKind } from './markup.js';

/**
 * The circle of a Radius or Durchmesser marking (PW3), in page units. How the circle was given follows
 * from the kind and the number of points, so the marking needs no field of its own:
 *
 * - **Radius, two points**: the centre, then a point on the circle (`mittelpunkt`);
 * - **Durchmesser, two points**: two opposite points on the circle (`gegenueber`); the centre is their middle;
 * - **either kind, three points**: three points on the circle (`drei-punkte`), the circle through them.
 *
 * Pure geometry: whether a scale holds and what the value is in metres is `markupRow`'s. A circle that
 * cannot be given — too few points, points that fall together, three points on one line — has no circle,
 * with the reason in German; never a radius of 0.
 */

/** How a circle was given. */
export type CircleWay = 'mittelpunkt' | 'gegenueber' | 'drei-punkte';

/** The kinds that measure on a circle. */
export const CIRCLE_KINDS: readonly MarkupKind[] = ['radius', 'durchmesser'];

export const isCircleKind = (kind: MarkupKind): boolean => CIRCLE_KINDS.includes(kind);

/** How a circle can be drawn: by two points (centre and point, or two opposite points) or by three points on it. */
export type CircleInput = 'zwei-punkte' | 'drei-punkte';
export const CIRCLE_INPUTS: readonly CircleInput[] = ['zwei-punkte', 'drei-punkte'];

/** The number of points a circle drawn this way takes. */
export const circlePoints = (input: CircleInput): number => (input === 'drei-punkte' ? 3 : 2);

export type CircleResult = { ok: true; mitte: Point; radius: number; way: CircleWay } | { ok: false; reason: string };

/** The way a circle of `kind` is given by `n` points, or `null` for another number of points (or another kind). */
export function circleWay(kind: MarkupKind, n: number): CircleWay | null {
  if (!isCircleKind(kind)) return null;
  if (n === 3) return 'drei-punkte';
  if (n === 2) return kind === 'radius' ? 'mittelpunkt' : 'gegenueber';
  return null;
}

/**
 * The circle through three points: its centre and radius, or `null` when they lie on one line (two that
 * fall together included). „On one line“ is taken relative to the points' spread, so the answer does not
 * depend on the page's units.
 */
export function circleThroughThree(a: Point, b: Point, c: Point): { mitte: Point; radius: number } | null {
  // relative to a, for accuracy far from the page's origin
  const bx = b.x - a.x;
  const by = b.y - a.y;
  const cx = c.x - a.x;
  const cy = c.y - a.y;
  const d = 2 * (bx * cy - by * cx);
  const spread = Math.max(bx * bx + by * by, cx * cx + cy * cy, (c.x - b.x) ** 2 + (c.y - b.y) ** 2);
  if (!(spread > 0) || Math.abs(d) <= 1e-9 * spread) return null;
  const b2 = bx * bx + by * by;
  const c2 = cx * cx + cy * cy;
  const ux = (cy * b2 - by * c2) / d;
  const uy = (bx * c2 - cx * b2) / d;
  return { mitte: { x: a.x + ux, y: a.y + uy }, radius: Math.hypot(ux, uy) };
}

/** What a circle of `kind` needs, as the reason for too few or too many points. */
const needs = (kind: MarkupKind): string =>
  kind === 'radius'
    ? 'Ein Radius braucht den Mittelpunkt und einen Punkt auf dem Kreis, oder drei Punkte auf dem Kreis.'
    : 'Ein Durchmesser braucht zwei gegenüberliegende Punkte auf dem Kreis, oder drei Punkte auf dem Kreis.';

/** The circle of a Radius or Durchmesser marking (page units), or why it has none. */
export function circleOf(m: Pick<Markup, 'art' | 'punkte'>): CircleResult {
  const way = circleWay(m.art, m.punkte.length);
  if (!way) return { ok: false, reason: needs(m.art) };
  const [a, b, c] = m.punkte as [Point, Point, Point | undefined];
  if (way === 'drei-punkte') {
    const same = distance(a, b) === 0 || distance(b, c as Point) === 0 || distance(a, c as Point) === 0;
    if (same) return { ok: false, reason: 'Zwei der drei Punkte fallen zusammen; durch sie ist kein Kreis bestimmt.' };
    const circle = circleThroughThree(a, b, c as Point);
    return circle ? { ok: true, ...circle, way } : { ok: false, reason: 'Die drei Punkte liegen auf einer Geraden; durch sie geht kein Kreis.' };
  }
  const r = distance(a, b);
  if (!(r > 0)) {
    return {
      ok: false,
      reason: way === 'mittelpunkt' ? 'Mittelpunkt und Punkt auf dem Kreis fallen zusammen; der Kreis hat keinen Radius.' : 'Die beiden Punkte fallen zusammen; der Kreis hat keinen Durchmesser.',
    };
  }
  return way === 'mittelpunkt' ? { ok: true, mitte: a, radius: r, way } : { ok: true, mitte: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, radius: r / 2, way };
}

/** How the circle was given, in words for the formula and the kind's line. */
export const CIRCLE_WAY_WORD: Readonly<Record<CircleWay, string>> = {
  mittelpunkt: 'Mittelpunkt und Punkt',
  gegenueber: 'zwei gegenüberliegende Punkte',
  'drei-punkte': 'drei Punkte auf dem Kreis',
};
