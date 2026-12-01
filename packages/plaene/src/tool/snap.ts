import { distance } from '../view/geometry.js';
import type { Point, PageModel } from '../view/types.js';

/**
 * Snap points of a page (PDF-Werkzeug): what a cursor near a line snaps to, read from the
 * vector model — never from the picture. Endpoints and midpoints are collected once into a grid;
 * intersections, perpendicular feet and the nearest point on a line are computed at the query,
 * from the few lines near the cursor, so a page with thousands of hatch lines stays fast.
 *
 * A snap says what it is (`art`) and which path it came from, so a measurement can name it in its
 * formula. A curve contributes its two endpoints only: a point on a Bézier would be an
 * approximation, and an approximated point must not look like an exact one.
 */

export type SnapKind = 'endpunkt' | 'mitte' | 'schnitt' | 'lot' | 'linie';

export const SNAP_KINDS: readonly SnapKind[] = ['endpunkt', 'schnitt', 'mitte', 'lot', 'linie'];

export interface SnapPoint {
  art: SnapKind;
  p: Point;
  /** The path (or the two paths of an intersection) it belongs to. */
  pfade: number[];
}

interface Line {
  a: Point;
  b: Point;
  pfad: number;
}

export interface SnapIndex {
  zelle: number;
  punkte: Map<string, SnapPoint[]>;
  linien: Map<string, Line[]>;
  anzahlLinien: number;
}

const keyText = (i: number, j: number) => `${i}|${j}`;

/**
 * Build the index of one page. `zelle` is the grid size in page units (default: 1/100 of the
 * longer page side). Paths that are only filled (no stroke) are left out: a hatch's clip or a
 * white mask is not a line anyone measures to.
 */
export function snapIndex(model: PageModel, cell = Math.max(model.breite, model.hoehe) / 100): SnapIndex {
  const points = new Map<string, SnapPoint[]>();
  const lineList = new Map<string, Line[]>();
  let count = 0;
  const placePoint = (f: SnapPoint) => {
    const k = keyText(Math.floor(f.p.x / cell), Math.floor(f.p.y / cell));
    const l = points.get(k);
    if (l) l.push(f);
    else points.set(k, [f]);
  };
  const placeLine = (l: Line) => {
    count += 1;
    const i0 = Math.floor(Math.min(l.a.x, l.b.x) / cell);
    const i1 = Math.floor(Math.max(l.a.x, l.b.x) / cell);
    const j0 = Math.floor(Math.min(l.a.y, l.b.y) / cell);
    const j1 = Math.floor(Math.max(l.a.y, l.b.y) / cell);
    // a long diagonal would fill many cells; walk the cells it crosses only
    const n = Math.max(i1 - i0, j1 - j0, 1);
    const seen = new Set<string>();
    for (let s = 0; s <= n * 2; s += 1) {
      const t = s / (n * 2);
      const x = l.a.x + (l.b.x - l.a.x) * t;
      const y = l.a.y + (l.b.y - l.a.y) * t;
      const k = keyText(Math.floor(x / cell), Math.floor(y / cell));
      if (seen.has(k)) continue;
      seen.add(k);
      const list = lineList.get(k);
      if (list) list.push(l);
      else lineList.set(k, [l]);
    }
  };
  for (const p of model.pfade) {
    if (!p.strich) continue;
    for (const t of p.teilpfade) {
      let from = t.start;
      for (const s of t.segmente) {
        placePoint({ art: 'endpunkt', p: s.von, pfade: [p.id] });
        placePoint({ art: 'endpunkt', p: s.bis, pfade: [p.id] });
        if (s.art === 'linie' && distance(s.von, s.bis) > 0) {
          placePoint({ art: 'mitte', p: { x: (s.von.x + s.bis.x) / 2, y: (s.von.y + s.bis.y) / 2 }, pfade: [p.id] });
          placeLine({ a: s.von, b: s.bis, pfad: p.id });
        }
        from = s.bis;
      }
      if (t.geschlossen && t.segmente.length > 0 && distance(from, t.start) > 0) {
        placePoint({ art: 'mitte', p: { x: (from.x + t.start.x) / 2, y: (from.y + t.start.y) / 2 }, pfade: [p.id] });
        placeLine({ a: from, b: t.start, pfad: p.id });
      }
    }
  }
  return { zelle: cell, punkte: points, linien: lineList, anzahlLinien: count };
}

function nearCells<T>(card: Map<string, T[]>, cell: number, p: Point, radius: number): T[] {
  const out: T[] = [];
  const i0 = Math.floor((p.x - radius) / cell);
  const i1 = Math.floor((p.x + radius) / cell);
  const j0 = Math.floor((p.y - radius) / cell);
  const j1 = Math.floor((p.y + radius) / cell);
  for (let i = i0; i <= i1; i += 1) for (let j = j0; j <= j1; j += 1) out.push(...(card.get(keyText(i, j)) ?? []));
  return out;
}

/** The point on segment a–b nearest to p, and its parameter t ∈ [0, 1]. */
export function lotPoint(p: Point, a: Point, b: Point): { q: Point; t: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return { q: { x: a.x + dx * t, y: a.y + dy * t }, t };
}

/** Where two segments cross, or `null` (parallel or apart). */
export function intersection(a: Line, b: Line): Point | null {
  const r = { x: a.b.x - a.a.x, y: a.b.y - a.a.y };
  const s = { x: b.b.x - b.a.x, y: b.b.y - b.a.y };
  const n = r.x * s.y - r.y * s.x;
  if (Math.abs(n) < 1e-12) return null;
  const q = { x: b.a.x - a.a.x, y: b.a.y - a.a.y };
  const t = (q.x * s.y - q.y * s.x) / n;
  const u = (q.x * r.y - q.y * r.x) / n;
  const e = 1e-9;
  if (t < -e || t > 1 + e || u < -e || u > 1 + e) return null;
  return { x: a.a.x + r.x * t, y: a.a.y + r.y * t };
}

export interface SnapOptions {
  /** Which kinds are switched on (default: all). */
  arten?: readonly SnapKind[];
  /** The previous point of a line being drawn: enables the perpendicular foot. */
  von?: Point;
}

/**
 * The snap for a cursor at `p` within `radius` (page units), or `null`. Kinds rank as in
 * `FANG_ARTEN` (an endpoint beats an intersection beats a midpoint …); within a kind the nearest
 * wins. „Auf Linie" is the fallback that keeps a point on the drawing.
 */
export function snap(index: SnapIndex, p: Point, radius: number, options: SnapOptions = {}): SnapPoint | null {
  const on = new Set(options.arten ?? SNAP_KINDS);
  const candidates: SnapPoint[] = [];
  for (const f of nearCells(index.punkte, index.zelle, p, radius))
    if (on.has(f.art) && distance(f.p, p) <= radius) candidates.push(f);
  const nearOnes = [...new Set(nearCells(index.linien, index.zelle, p, radius))].filter((l) => distance(lotPoint(p, l.a, l.b).q, p) <= radius);
  if (on.has('schnitt') && nearOnes.length <= 200) {
    for (let i = 0; i < nearOnes.length; i += 1)
      for (let j = i + 1; j < nearOnes.length; j += 1) {
        const a = nearOnes[i] as Line;
        const b = nearOnes[j] as Line;
        const s = intersection(a, b);
        if (!s || distance(s, p) > radius) continue;
        // a shared endpoint is an endpoint, not a crossing
        if ([a.a, a.b].some((x) => distance(x, s) < 1e-6) && [b.a, b.b].some((x) => distance(x, s) < 1e-6)) continue;
        candidates.push({ art: 'schnitt', p: s, pfade: [a.pfad, b.pfad] });
      }
  }
  if (on.has('lot') && options.von) {
    const from = options.von;
    for (const l of nearOnes) {
      const { q, t } = lotPoint(from, l.a, l.b);
      if (t > 0 && t < 1 && distance(q, p) <= radius) candidates.push({ art: 'lot', p: q, pfade: [l.pfad] });
    }
  }
  if (on.has('linie')) for (const l of nearOnes) candidates.push({ art: 'linie', p: lotPoint(p, l.a, l.b).q, pfade: [l.pfad] });
  if (candidates.length === 0) return null;
  const rank = (f: SnapPoint) => SNAP_KINDS.indexOf(f.art);
  candidates.sort((a, b) => rank(a) - rank(b) || distance(a.p, p) - distance(b.p, p));
  return candidates[0] ?? null;
}
