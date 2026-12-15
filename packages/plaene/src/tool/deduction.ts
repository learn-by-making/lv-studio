import { gaussArea, liesIn } from '../view/geometry.js';
import type { Point } from '../view/types.js';
import { segmentDistance } from './edit.js';
import type { Deduction, DeductionMode, Markup } from './markup.js';
import type { SnapKind } from './snap.js';

/**
 * Deductions (Abzüge) of an area: polygons or rectangles drawn inside a Fläche, each subtracted
 * („abziehen“) or measured over („übermessen“) as the planner switches it. The tool computes geometry
 * only: whether a deduction is measured over is the planner's decision (VOB/C), never proposed here.
 *
 * A deduction that reaches over the edge of its area, or overlaps another deduction, is never clipped
 * silently: it is reported by name, and the area's net value stays empty until it is fixed. Every
 * deduction of the area is checked, also one measured over (its size is what the planner judges by).
 *
 * Pure and in page units (PDF points, y up), like the markings.
 */

/** Points closer than this to a line (page units) lie on it: a corner snapped onto the area's edge touches, it does not cross. */
const ON_LINE = 1e-6;

/** Which side of the line o→a the point b lies on, as a distance (positive: left). */
function side(o: Point, a: Point, b: Point): number {
  const len = Math.hypot(a.x - o.x, a.y - o.y);
  if (len === 0) return 0;
  return ((a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)) / len;
}

/** Whether segments a–b and c–d cross at a point inside both; touching at an end or running along each other does not count. */
export function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const d1 = side(c, d, a);
  const d2 = side(c, d, b);
  const d3 = side(a, b, c);
  const d4 = side(a, b, d);
  return ((d1 > ON_LINE && d2 < -ON_LINE) || (d1 < -ON_LINE && d2 > ON_LINE)) && ((d3 > ON_LINE && d4 < -ON_LINE) || (d3 < -ON_LINE && d4 > ON_LINE));
}

/** The sides of a closed polygon. */
const edgesOf = (pts: readonly Point[]): [Point, Point][] => pts.map((p, i) => [p, pts[(i + 1) % pts.length] as Point]);

const onBoundary = (p: Point, pts: readonly Point[]): boolean => edgesOf(pts).some(([a, b]) => segmentDistance(p, a, b) <= ON_LINE);

/** Inside the polygon and not on its edge. */
const strictlyIn = (p: Point, pts: readonly Point[]): boolean => !onBoundary(p, pts) && liesIn(p, pts);

const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Whether any side of one polygon crosses a side of the other. */
const sidesCross = (a: readonly Point[], b: readonly Point[]): boolean => edgesOf(a).some(([p, q]) => edgesOf(b).some(([r, s]) => segmentsCross(p, q, r, s)));

/**
 * A point strictly inside a simple polygon: the middle of an ear (a convex corner whose triangle holds
 * no other corner), which every simple polygon has; `null` for a polygon without area.
 */
export function interiorPoint(pts: readonly Point[]): Point | null {
  const n = pts.length;
  const turn = Math.sign(gaussArea(pts));
  if (n < 3 || turn === 0) return null;
  for (let i = 0; i < n; i += 1) {
    const a = pts[(i + n - 1) % n] as Point;
    const b = pts[i] as Point;
    const c = pts[(i + 1) % n] as Point;
    if (side(a, b, c) * turn <= ON_LINE) continue;
    const ear = [a, b, c];
    if (pts.some((p, k) => k !== i && k !== (i + n - 1) % n && k !== (i + 1) % n && liesIn(p, ear))) continue;
    return { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 };
  }
  return null;
}

/** Whether `inner` lies within `outer` (its edge may touch the edge of `outer`). */
export function liesWithin(inner: readonly Point[], outer: readonly Point[]): boolean {
  if (sidesCross(inner, outer)) return false;
  return edgesOf(inner).every(([a, b]) => liesIn(a, outer) && liesIn(middle(a, b), outer));
}

/** Whether two polygons share area (only touching at an edge or a corner is no overlap). */
export function overlap(a: readonly Point[], b: readonly Point[]): boolean {
  if (sidesCross(a, b)) return true;
  const into = (p: readonly Point[], q: readonly Point[]) => {
    const inner = interiorPoint(p);
    return (inner !== null && strictlyIn(inner, q)) || edgesOf(p).some(([x, y]) => strictlyIn(x, q) || strictlyIn(middle(x, y), q));
  };
  return into(a, b) || into(b, a);
}

/** The deduction's mode; missing = `abziehen` (the default the work order fixed). */
export const modeOf = (d: Deduction): DeductionMode => d.modus ?? 'abziehen';

/** A deduction's name in a sentence: „Abzug 2“ (numbered in the order they were drawn). */
export const deductionName = (nr: number): string => `Abzug ${nr}`;

/** A deduction checked: its size in page units² (`null` without area) and what is wrong with it, in German sentences. */
export interface DeductionCheck {
  id: string;
  /** 1, 2, … in the order of the area's list. */
  nr: number;
  modus: DeductionMode;
  /** Page units², `null` when it has no area (fewer than three points, all on one line). */
  flaeche: number | null;
  problems: string[];
}

/** Every deduction of an area, checked against the area and against each other. */
export function checkDeductions(area: Markup): DeductionCheck[] {
  const list = area.abzuege ?? [];
  const checks: DeductionCheck[] = list.map((d, i) => {
    const size = d.punkte.length >= 3 ? Math.abs(gaussArea(d.punkte)) : 0;
    const problems: string[] = [];
    if (!(size > 0)) problems.push(`${deductionName(i + 1)} hat keine Fläche (weniger als drei Punkte oder alle auf einer Linie).`);
    else if (area.punkte.length >= 3 && !liesWithin(d.punkte, area.punkte)) problems.push(`${deductionName(i + 1)} ragt über den Rand der Fläche.`);
    return { id: d.id, nr: i + 1, modus: modeOf(d), flaeche: size > 0 ? size : null, problems };
  });
  for (let i = 0; i < list.length; i += 1) {
    for (let k = i + 1; k < list.length; k += 1) {
      const a = checks[i] as DeductionCheck;
      const b = checks[k] as DeductionCheck;
      if (a.flaeche === null || b.flaeche === null) continue;
      if (!overlap((list[i] as Deduction).punkte, (list[k] as Deduction).punkte)) continue;
      const sentence = `${deductionName(a.nr)} und ${deductionName(b.nr)} überschneiden sich.`;
      a.problems.push(sentence);
      b.problems.push(sentence);
    }
  }
  return checks;
}

/* ---------- changing the deductions of an area ---------- */

/** The area with `d` added to its deductions (only an area has deductions: anything else is returned as it is). */
export function addDeduction(m: Markup, d: Deduction): Markup {
  if (m.art !== 'flaeche') return m;
  return { ...m, abzuege: [...(m.abzuege ?? []), d] };
}

/** The area with deduction `id` changed. */
export function changeDeduction(m: Markup, id: string, change: (d: Deduction) => Deduction): Markup {
  if (!m.abzuege?.some((d) => d.id === id)) return m;
  return { ...m, abzuege: m.abzuege.map((d) => (d.id === id ? change(d) : d)) };
}

/** The area without deduction `id` (no list left: no field left). */
export function removeDeduction(m: Markup, id: string): Markup {
  if (!m.abzuege?.some((d) => d.id === id)) return m;
  const rest = m.abzuege.filter((d) => d.id !== id);
  const { abzuege: _, ...without } = m;
  return rest.length > 0 ? { ...without, abzuege: rest } : without;
}

/** The deduction's corner within `tolerance` of `p` (the nearest over all deductions), or `null`. */
export function deductionPointAt(m: Markup, p: Point, tolerance: number): { id: string; index: number } | null {
  let best: { id: string; index: number } | null = null;
  let bestD = tolerance;
  for (const d of m.abzuege ?? []) {
    d.punkte.forEach((q, index) => {
      const dist = Math.hypot(p.x - q.x, p.y - q.y);
      if (dist <= bestD) {
        best = { id: d.id, index };
        bestD = dist;
      }
    });
  }
  return best;
}

/** The area with corner `index` of deduction `id` at `to`; set by hand, so not snapped (unless `snapped` says so); a rectangle becomes a polygon. */
export function moveDeductionPoint(m: Markup, id: string, index: number, to: Point, snapped: SnapKind | null = null): Markup {
  return changeDeduction(m, id, (d) => {
    if (index < 0 || index >= d.punkte.length) return d;
    return {
      ...d,
      punkte: d.punkte.map((q, i) => (i === index ? to : q)),
      fang: d.fang.map((f, i) => (i === index ? snapped : f)),
      ...(d.form === 'rechteck' ? { form: 'polygon' as const } : {}),
    };
  });
}
