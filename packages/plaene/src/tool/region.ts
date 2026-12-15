import type { Calibration } from '../quantities/calibration.js';
import type { Point } from '../view/types.js';
import type { PageRect } from './comment.js';
import type { MarkingState } from './history.js';
import type { Markup } from './markup.js';

/**
 * Ausschnitte (regions, PW6): a rectangle of a page with a scale of its own — a detail 1:20 on a sheet
 * 1:100 — calibrated like the page (from two points or as 1:n, `calibration.ts`), with the same rule: a
 * scale that is not confirmed yields no quantity. Pure and in page units (PDF points, y up).
 *
 * **Which scale holds for a measurement** is answered here and only here (`scaleFor`): the scale of the
 * region in which **all** its points lie (an area's deductions count as its points), otherwise the page's —
 * but only when **none** of its points lies in a region. Points in different scales (some in a region and
 * some outside, or in two regions) give no value, with the reason naming the regions. A point exactly on a
 * region's edge counts as inside it (within `EDGE`, so a point snapped onto the frame is not lost to
 * rounding).
 *
 * **Regions of one page never overlap**: creating, moving or resizing one so that it shares area with
 * another is refused with the reason (`regionProblem`), and so is a file that has such. Touching at an edge
 * or a corner is allowed: a point on that shared edge lies in both, so a measurement with its other points in
 * one of them takes that one's scale; one whose points all lie on the shared edge has no clear scale and no
 * value. A region needs area (a rectangle squeezed to a line is refused).
 *
 * Values are computed each time from the state (`markupRow`), never stored: deleting a region, or changing
 * its scale or its rectangle, changes the values of the markings in it at once.
 */

export interface Region {
  id: string;
  seite: number;
  /** The planner's name („Detail A“); unique on its page. */
  name: string;
  /** Page units, normalised: x0 < x1, y0 < y1. */
  rechteck: PageRect;
  /** Its scale; missing = not calibrated (its markings have no value, with the reason). */
  kalibrierung?: Calibration;
}

/** Closer than this (page units) to a region's edge counts as on it, and so inside. */
const EDGE = 1e-6;

/** The rectangle spanned by two opposite corners, normalised. */
export const regionRect = (a: Point, b: Point): PageRect => ({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });

/** Whether a rectangle has area (not squeezed to a line or a point). */
export const hasArea = (r: PageRect): boolean => r.x1 - r.x0 > EDGE && r.y1 - r.y0 > EDGE;

/** Whether `p` lies in the rectangle; a point on its edge lies in it. */
export const inRect = (r: PageRect, p: Point): boolean => p.x >= r.x0 - EDGE && p.x <= r.x1 + EDGE && p.y >= r.y0 - EDGE && p.y <= r.y1 + EDGE;

/** Whether two rectangles share area; touching at an edge or a corner does not count. */
export const rectsOverlap = (a: PageRect, b: PageRect): boolean => a.x0 < b.x1 - EDGE && b.x0 < a.x1 - EDGE && a.y0 < b.y1 - EDGE && b.y0 < a.y1 - EDGE;

/** The four corners of a rectangle: (x0, y0), (x1, y0), (x1, y1), (x0, y1). */
export const rectCorners = (r: PageRect): Point[] => [
  { x: r.x0, y: r.y0 },
  { x: r.x1, y: r.y0 },
  { x: r.x1, y: r.y1 },
  { x: r.x0, y: r.y1 },
];

/** The rectangle with corner `corner` (0–3, as `rectCorners`) at `to` and the opposite corner kept, normalised. */
export function resizeRect(r: PageRect, corner: number, to: Point): PageRect {
  const opposite = rectCorners(r)[(corner + 2) % 4] as Point;
  return regionRect(opposite, to);
}

/** The rectangle moved by `dx`, `dy`. */
export const moveRect = (r: PageRect, dx: number, dy: number): PageRect => ({ x0: r.x0 + dx, y0: r.y0 + dy, x1: r.x1 + dx, y1: r.y1 + dy });

/** A region in a sentence: „Ausschnitt „Detail A““. */
export const regionWord = (r: Pick<Region, 'name'>): string => `Ausschnitt „${r.name}“`;

/** The regions of the state (none: an empty list). */
export const regionsOf = (s: MarkingState): readonly Region[] => s.regions ?? [];

/** The regions of page `page`, in their order. */
export const regionsOn = (regions: readonly Region[], page: number): Region[] => regions.filter((r) => r.seite === page);

/** The region of page `page` that `p` lies in (on a shared edge: the first of the list), or `null`: the page's scale holds there. */
export const regionAt = (regions: readonly Region[], page: number, p: Point): Region | null => regions.find((r) => r.seite === page && inRect(r.rechteck, p)) ?? null;

/** The distance from `p` to the nearest side of the rectangle (0 on it; inside and outside alike). */
function edgeDistance(r: PageRect, p: Point): number {
  const dx = Math.max(r.x0 - p.x, 0, p.x - r.x1);
  const dy = Math.max(r.y0 - p.y, 0, p.y - r.y1);
  if (dx > 0 || dy > 0) return Math.hypot(dx, dy);
  return Math.min(p.x - r.x0, r.x1 - p.x, p.y - r.y0, r.y1 - p.y);
}

/** The region of page `page` whose frame `p` touches within `tolerance` (the last of the list first), or `null`: how the viewer picks a region. */
export function regionFrameAt(regions: readonly Region[], page: number, p: Point, tolerance: number): Region | null {
  for (let i = regions.length - 1; i >= 0; i -= 1) {
    const r = regions[i] as Region;
    if (r.seite === page && edgeDistance(r.rechteck, p) <= tolerance) return r;
  }
  return null;
}

/** The corner (0–3, as `rectCorners`) of the rectangle within `tolerance` of `p` (the nearest), or `null`. */
export function rectCornerAt(r: PageRect, p: Point, tolerance: number): number | null {
  let best: number | null = null;
  let bestD = tolerance;
  rectCorners(r).forEach((q, i) => {
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d <= bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}

const fold = (s: string): string => s.trim().toLocaleLowerCase('de-DE');

/** Why `name` cannot name a region on page `page` (`id`: the region being renamed), or `null`. */
export function regionNameProblem(regions: readonly Region[], page: number, name: string, id?: string): string | null {
  const n = name.trim();
  if (n === '') return 'Ein Ausschnitt braucht einen Namen.';
  if (regions.some((r) => r.id !== id && r.seite === page && fold(r.name) === fold(n))) return `Auf Seite ${page} gibt es schon einen ${regionWord({ name: n })}.`;
  return null;
}

/** The first free „Ausschnitt n“ on page `page`, counted on from the regions there are. */
export function freeRegionName(regions: readonly Region[], page: number): string {
  for (let i = regions.length + 1; ; i += 1) {
    const name = `Ausschnitt ${i}`;
    if (!regionNameProblem(regions, page, name)) return name;
  }
}

/** Why region `r` cannot stand among `regions` as it is (no area, overlapping another of its page), or `null`. Itself (by id) is left out. */
export function regionProblem(regions: readonly Region[], r: Region): string | null {
  if (!hasArea(r.rechteck)) return `${regionWord(r)} hat keine Fläche; ein Ausschnitt braucht zwei Ecken, die nicht auf einer Linie liegen.`;
  const other = regions.find((x) => x.id !== r.id && x.seite === r.seite && rectsOverlap(x.rechteck, r.rechteck));
  if (other) return `${regionWord(r)} würde ${regionWord(other)} überlappen; Ausschnitte einer Seite dürfen sich nur an den Kanten berühren.`;
  return null;
}

/* ---------- which scale holds for a measurement ---------- */

/** The points that decide a measurement's scale: its own and, for an area, those of its deductions. */
export const measurePoints = (m: Pick<Markup, 'punkte' | 'abzuege'>): Point[] => [...m.punkte, ...(m.abzuege ?? []).flatMap((d) => d.punkte)];

/**
 * The scale of a measurement: usable (`cal`, whose `satz` names the region when it is a region's, so every
 * formula says „…, Seite 1, Ausschnitt „Detail A“, Maßstab 1:20 …“), or not, with the reason in German.
 * `region` is the region whose scale it is (also when that one is not usable), `null` for the page's.
 */
export type MeasureScale = { ok: true; cal: Calibration; region: Region | null } | { ok: false; region: Region | null; grund: string };

/**
 * The one answer to „which scale holds for this measurement, and why none“: the region holding all its points,
 * else the page when none of them lies in a region; `none` ends a sentence without a scale („keine Menge“,
 * „kein Radius“). Regions of other pages do not count.
 */
export function scaleFor(m: Pick<Markup, 'seite' | 'punkte' | 'abzuege'>, pageCal: Calibration | null | undefined, regions: readonly Region[], none = 'keine Menge'): MeasureScale {
  const own = regionsOn(regions, m.seite);
  const points = measurePoints(m);
  const holding = own.filter((r) => points.every((p) => inRect(r.rechteck, p)));
  const touched = own.filter((r) => points.some((p) => inRect(r.rechteck, p)));
  if (points.length > 0 && holding.length === 1) {
    const r = holding[0] as Region;
    const k = r.kalibrierung;
    if (!k) return { ok: false, region: r, grund: `${regionWord(r)} auf Seite ${m.seite} ist nicht kalibriert; ohne Maßstab ${none}.` };
    if (!k.bestaetigt) return { ok: false, region: r, grund: `Der Maßstab von ${regionWord(r)} ist nur vorgeschlagen, nicht bestätigt.` };
    return { ok: true, region: r, cal: { ...k, satz: `${regionWord(r)}, ${k.satz}` } };
  }
  if (holding.length > 1) {
    return { ok: false, region: null, grund: `Alle Punkte liegen auf der Grenze von ${holding.map(regionWord).join(' und ')}; welcher Maßstab gilt, ist nicht eindeutig, daher ${none}.` };
  }
  if (touched.length > 0) {
    const outside = points.some((p) => !own.some((r) => inRect(r.rechteck, p)));
    const parts = [...touched.map(regionWord), ...(outside ? [`Seite ${m.seite} außerhalb der Ausschnitte`] : [])];
    return { ok: false, region: null, grund: `Die Punkte liegen in verschiedenen Maßstäben (${parts.join(' und ')}); ohne einen gemeinsamen Maßstab ${none}.` };
  }
  if (!pageCal || pageCal.seite !== m.seite) return { ok: false, region: null, grund: `Seite ${m.seite} ist nicht kalibriert; ohne Maßstab ${none}.` };
  if (!pageCal.bestaetigt) return { ok: false, region: null, grund: `Der Maßstab von Seite ${m.seite} ist nur vorgeschlagen, nicht bestätigt.` };
  return { ok: true, region: null, cal: pageCal };
}

/* ---------- changing the regions of a state (each a step of the markings' undo) ---------- */

/** A changed state, or why the change is not done. */
export type RegionChange = { ok: true; state: MarkingState } | { ok: false; reason: string };

const withRegions = (s: MarkingState, regions: readonly Region[]): MarkingState => {
  if (regions.length > 0) return { ...s, regions };
  const { regions: _, ...without } = s;
  return without;
};

/** The state with region `r` added; refused when it has no area, overlaps another or its name cannot be. */
export function addRegion(s: MarkingState, r: Region): RegionChange {
  const regions = regionsOf(s);
  if (regions.some((x) => x.id === r.id)) return { ok: false, reason: `Die Kennung „${r.id}“ hat schon ein Ausschnitt.` };
  const problem = regionNameProblem(regions, r.seite, r.name) ?? regionProblem(regions, r);
  return problem ? { ok: false, reason: problem } : { ok: true, state: withRegions(s, [...regions, { ...r, name: r.name.trim() }]) };
}

function changeOne(s: MarkingState, id: string, change: (r: Region) => Region, check: (regions: readonly Region[], next: Region) => string | null): RegionChange {
  const regions = regionsOf(s);
  const before = regions.find((r) => r.id === id);
  if (!before) return { ok: false, reason: 'Diesen Ausschnitt gibt es nicht mehr.' };
  const next = change(before);
  const problem = check(regions, next);
  if (problem) return { ok: false, reason: problem };
  return { ok: true, state: withRegions(s, regions.map((r) => (r.id === id ? next : r))) };
}

/** The state with region `id` moved or resized to `rect`; refused without area or when it would overlap another. */
export function placeRegion(s: MarkingState, id: string, rect: PageRect): RegionChange {
  return changeOne(s, id, (r) => ({ ...r, rechteck: regionRect({ x: rect.x0, y: rect.y0 }, { x: rect.x1, y: rect.y1 }) }), regionProblem);
}

/** The state with region `id` named `name`; refused when the name is empty or taken on its page. */
export function renameRegion(s: MarkingState, id: string, name: string): RegionChange {
  return changeOne(s, id, (r) => ({ ...r, name: name.trim() }), (regions, r) => regionNameProblem(regions, r.seite, r.name, r.id));
}

/** The state with region `id` calibrated by `cal` (made for its page). */
export function calibrateRegion(s: MarkingState, id: string, cal: Calibration): RegionChange {
  return changeOne(s, id, (r) => ({ ...r, kalibrierung: cal }), (_, r) => (cal.seite === r.seite ? null : `Die Kalibrierung gilt für Seite ${cal.seite}, ${regionWord(r)} liegt auf Seite ${r.seite}.`));
}

/** The state without region `id` (its markings take the page's scale again, or say why they have none). */
export function removeRegion(s: MarkingState, id: string): MarkingState {
  const regions = regionsOf(s);
  return regions.some((r) => r.id === id) ? withRegions(s, regions.filter((r) => r.id !== id)) : s;
}
