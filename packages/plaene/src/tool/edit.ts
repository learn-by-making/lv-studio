import { distance, liesIn } from '../view/geometry.js';
import type { Point } from '../view/types.js';
import { circleOf } from './circle.js';
import { type Markup, movedByHand } from './markup.js';

/**
 * Finding and changing a marking by its points: which marking lies under the pointer, which of its
 * points is grabbed, and the marking with one point moved. Pure and in page units; the viewer turns a
 * pointer's pixels into page units and a tolerance in pixels into one in page units before it asks.
 */

/** The distance from `p` to the segment `a`–`b`. */
export function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  if (len === 0) return distance(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
  return distance(p, { x: a.x + t * dx, y: a.y + t * dy });
}

/** The distance from `p` to the path through `pts` (closed back to the first point when `closed`). */
function pathDistance(p: Point, pts: readonly Point[], closed: boolean): number {
  if (pts.length === 0) return Number.POSITIVE_INFINITY;
  if (pts.length === 1) return distance(p, pts[0] as Point);
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < pts.length; i += 1) best = Math.min(best, segmentDistance(p, pts[i - 1] as Point, pts[i] as Point));
  if (closed && pts.length > 2) best = Math.min(best, segmentDistance(p, pts[pts.length - 1] as Point, pts[0] as Point));
  return best;
}

/**
 * Whether `p` touches the marking within `tolerance` (page units). An area and a cloud are touched
 * inside too; a text, a stamp and a legend's box by a wider ring around where they stand (their
 * letters are drawn at a size of the screen, not of the page: `labelReach`). An Umfang is touched on
 * its outline only; a Radius and a Durchmesser on their circle, their measured line or a point.
 */
export function touches(m: Markup, p: Point, tolerance: number, labelReach = tolerance * 3): boolean {
  const pts = m.punkte;
  switch (m.art) {
    case 'flaeche':
    case 'wolke':
      return (pts.length > 2 && liesIn(p, pts)) || pathDistance(p, pts, true) <= tolerance;
    case 'strecke':
    case 'polylinie':
    case 'winkel':
      return pathDistance(p, pts, false) <= tolerance;
    case 'umfang':
      return pathDistance(p, pts, true) <= tolerance;
    case 'radius':
    case 'durchmesser': {
      const c = circleOf(m);
      if (!c.ok) return pathDistance(p, pts, false) <= tolerance;
      return Math.abs(distance(p, c.mitte) - c.radius) <= tolerance || pathDistance(p, pts, false) <= tolerance || distance(p, c.mitte) <= tolerance;
    }
    case 'zaehlen':
      return pts.some((q) => distance(p, q) <= tolerance * 1.5);
    case 'legende':
      return pathDistance(p, pts.slice(0, 2), false) <= tolerance || (pts[1] !== undefined && distance(p, pts[1]) <= labelReach);
    case 'text':
    case 'stempel':
      return pts[0] !== undefined && distance(p, pts[0]) <= labelReach;
  }
}

/** The topmost marking on `page` that `p` touches (the last drawn wins), or `null`. */
export function markupAt(markups: readonly Markup[], page: number, p: Point, tolerance: number, labelReach?: number): string | null {
  for (let i = markups.length - 1; i >= 0; i -= 1) {
    const m = markups[i] as Markup;
    if (m.seite === page && touches(m, p, tolerance, labelReach)) return m.id;
  }
  return null;
}

/** The index of the marking's point within `tolerance` of `p` (the nearest), or `null`. */
export function pointAt(m: Markup, p: Point, tolerance: number): number | null {
  let best: number | null = null;
  let bestD = tolerance;
  m.punkte.forEach((q, i) => {
    const d = distance(p, q);
    if (d <= bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}

/**
 * The marking with point `index` at `to`. The point is set by hand now, so it counts as not snapped
 * (unless `snapped` says what it was snapped to); a rectangle that loses a right angle becomes a polygon, and an area from
 * „Raum per Klick“ says from now on that its corners were changed by hand.
 */
export function movePoint(m: Markup, index: number, to: Point, snapped: Markup['fang'][number] = null): Markup {
  if (index < 0 || index >= m.punkte.length) return m;
  const punkte = m.punkte.map((q, i) => (i === index ? to : q));
  const fang = m.fang.map((f, i) => (i === index ? snapped : f));
  return { ...movedByHand(m), punkte, fang, ...(m.form === 'rechteck' ? { form: 'polygon' as const } : {}) };
}

/** The marking moved as a whole by `dx`, `dy` (page units); its snaps no longer hold. An area's deductions move with it; one from „Raum per Klick“ says it was moved by hand. */
export function moveMarkup(m: Markup, dx: number, dy: number): Markup {
  const shift = (q: Point): Point => ({ x: q.x + dx, y: q.y + dy });
  return {
    ...movedByHand(m),
    punkte: m.punkte.map(shift),
    fang: m.fang.map(() => null),
    ...(m.abzuege ? { abzuege: m.abzuege.map((d) => ({ ...d, punkte: d.punkte.map(shift), fang: d.fang.map(() => null) })) } : {}),
  };
}
