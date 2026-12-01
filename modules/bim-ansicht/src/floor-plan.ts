import type { Prism } from './geometry.js';
import {
  apply,
  applyLinear,
  type Bounds2,
  bounds2,
  insidePolygon,
  type Point2,
  signedArea2,
  tidy,
  vec,
} from './math.js';
import type { Scene, SceneElement } from './scene.js';

/**
 * A storey plan: a horizontal cut through every exact prism at a height above
 * the storey's elevation.
 *
 * The cut is computed, not looked up: for a prism the plane z = h is a linear
 * condition on the profile coordinates and the extrusion parameter, so the
 * section is the profile clipped to a strip (or, for an extrusion parallel to
 * the plane, a set of rectangles) — exact for any placement, tilted ones
 * included. Nothing is drawn that is not cut.
 */

/** Cut height above the storey elevation, in m. A drawing convention, vorbelegt. */
export const DEFAULT_CUT_HEIGHT = 1.0;

export interface PlanPolygon {
  /** `<prism id>/schnitt` or `/schnitt-<n>`; `keyOfId()` gives the element. */
  id: string;
  key: string;
  globalId: string;
  ifcClass: string;
  classLabel: string;
  kind: 'raum' | 'bauteil';
  /** `huellquader`: the file's bounding box, to be drawn labelled as such. */
  source: 'koerper' | 'huellquader';
  outer: Point2[];
  holes: Point2[][];
  highlighted: boolean;
}

export interface PlanView {
  storey: string;
  elevation: number | null;
  elevationSource: 'platzierung' | 'attribut' | null;
  cutHeight: number;
  /** World z of the cut, `null` when the storey has no height. */
  cutZ: number | null;
  /** Rooms first, then elements, then labelled boxes — the drawing order. */
  polygons: PlanPolygon[];
  bounds: Bounds2;
  /** Visible elements of this storey that are not drawn exactly, with the reason. */
  notDrawn: { key: string; globalId: string; classLabel: string; reason: string }[];
  /** Why there is no plan at all (no storey height), else `''`. */
  reason: string;
}

export interface PlanOptions {
  cutHeight?: number;
  /** Keys to draw; absent = all. */
  visible?: ReadonlySet<string>;
  highlight?: ReadonlySet<string>;
  /** Only elements assigned to this storey, instead of everything the cut passes through. */
  onlyStorey?: boolean;
}

/* --------------------------------------------------------------- clipping */

/** Keep the part of a ring where `g(p) ≥ 0`; `g` is affine, so the clip is exact. */
function clipHalfPlane(ring: readonly Point2[], g: (p: Point2) => number): Point2[] {
  const out: Point2[] = [];
  for (let i = 0; i < ring.length; i += 1) {
    const p = ring[i] as Point2;
    const q = ring[(i + 1) % ring.length] as Point2;
    const gp = g(p);
    const gq = g(q);
    if (gp >= 0) out.push(p);
    if (gp >= 0 !== gq >= 0) {
      const s = gp / (gp - gq);
      out.push({ x: p.x + (q.x - p.x) * s, y: p.y + (q.y - p.y) * s });
    }
  }
  return out;
}

const EPS = 1e-12;

/**
 * The section of one prism with the plane z = h, as polygons in world x/y.
 * Exported for tests.
 */
export function sectionOfPrism(prism: Prism, h: number): { outer: Point2[]; holes: Point2[][] }[] {
  const m = prism.frame;
  const a = m.a[6];
  const b = m.a[7];
  const c = applyLinear(m, prism.extrusion).z;
  const k = h - m.t.z;
  const world = (p: Point2, t: number) => {
    const w = apply(
      m,
      vec(p.x + prism.extrusion.x * t, p.y + prism.extrusion.y * t, prism.extrusion.z * t),
    );
    return { x: tidy(w.x), y: tidy(w.y) };
  };
  const keep = (ring: Point2[]) => ring.length >= 3 && Math.abs(signedArea2(ring)) > 1e-9;

  if (Math.abs(c) > EPS) {
    // t(u,v) = (k − a·u − b·v) / c must lie in [0, 1].
    const t = (p: Point2) => (k - a * p.x - b * p.y) / c;
    const clip = (ring: readonly Point2[]) =>
      clipHalfPlane(
        clipHalfPlane(ring, (p) => t(p)),
        (p) => 1 - t(p),
      );
    const outer = clip(prism.outer);
    if (outer.length < 3) return [];
    const mapped = outer.map((p) => world(p, t(p)));
    if (!keep(mapped)) return [];
    const holes = prism.holes
      .map(clip)
      .filter((ring) => ring.length >= 3)
      .map((ring) => ring.map((p) => world(p, t(p))))
      .filter(keep);
    return [{ outer: mapped, holes }];
  }

  // Extrusion parallel to the plane: the plane meets the profile in a line
  // a·u + b·v = k, and every inside interval of it, swept along the
  // extrusion, is a rectangle in the cut.
  if (Math.abs(a) < EPS && Math.abs(b) < EPS) return [];
  const along = { x: -b, y: a };
  const crossings: number[] = [];
  for (const ring of [prism.outer, ...prism.holes]) {
    for (let i = 0; i < ring.length; i += 1) {
      const p = ring[i] as Point2;
      const q = ring[(i + 1) % ring.length] as Point2;
      const fp = a * p.x + b * p.y - k;
      const fq = a * q.x + b * q.y - k;
      if (fp > 0 !== fq > 0) {
        const s = fp / (fp - fq);
        const x = p.x + (q.x - p.x) * s;
        const y = p.y + (q.y - p.y) * s;
        crossings.push(x * along.x + y * along.y);
      }
    }
  }
  crossings.sort((l, r) => l - r);
  const base = { x: (a * k) / (a * a + b * b), y: (b * k) / (a * a + b * b) };
  const norm2 = along.x * along.x + along.y * along.y;
  const at = (s: number) => ({
    x: base.x + (along.x * s) / norm2,
    y: base.y + (along.y * s) / norm2,
  });
  const out: { outer: Point2[]; holes: Point2[][] }[] = [];
  for (let i = 0; i + 1 < crossings.length; i += 2) {
    const p = at(crossings[i] as number);
    const q = at(crossings[i + 1] as number);
    const quad = [world(p, 0), world(q, 0), world(q, 1), world(p, 1)];
    if (keep(quad)) out.push({ outer: quad, holes: [] });
  }
  return out;
}

/* ------------------------------------------------------------------- view */

export function planView(scene: Scene, storeyName: string, options: PlanOptions = {}): PlanView {
  const cutHeight = options.cutHeight ?? DEFAULT_CUT_HEIGHT;
  const storey = scene.storeys.find((s) => s.name === storeyName);
  const isVisible = (e: SceneElement) => !options.visible || options.visible.has(e.key);
  const notDrawn = scene.elements
    .filter((e) => e.status !== 'exakt' && e.storey === storeyName && isVisible(e))
    .map((e) => ({ key: e.key, globalId: e.globalId, classLabel: e.classLabel, reason: e.reason }));

  if (!storey || storey.elevation == null) {
    return {
      storey: storeyName,
      elevation: null,
      elevationSource: null,
      cutHeight,
      cutZ: null,
      polygons: [],
      bounds: bounds2([]),
      notDrawn,
      reason: storey
        ? 'Geschoss ohne Höhe (weder Platzierung noch Elevation)'
        : 'Geschoss nicht im Modell',
    };
  }

  const cutZ = storey.elevation + cutHeight;
  const polygons: PlanPolygon[] = [];
  for (const e of scene.elements) {
    if (!isVisible(e)) continue;
    if (options.onlyStorey && e.storey !== storeyName) continue;
    const prisms = e.status === 'exakt' ? e.prisms : e.box ? [e.box] : [];
    for (const prism of prisms) {
      if (cutZ < prism.zMin || cutZ > prism.zMax) continue;
      const pieces = sectionOfPrism(prism, cutZ);
      pieces.forEach((piece, n) => {
        polygons.push({
          id: pieces.length === 1 ? `${prism.id}/schnitt` : `${prism.id}/schnitt-${n}`,
          key: e.key,
          globalId: e.globalId,
          ifcClass: e.ifcClass,
          classLabel: e.classLabel,
          kind: e.kind,
          source: prism.source,
          outer: piece.outer,
          holes: piece.holes,
          highlighted: options.highlight?.has(e.key) ?? false,
        });
      });
    }
  }

  const rank = (p: PlanPolygon) => (p.source === 'huellquader' ? 2 : p.kind === 'raum' ? 0 : 1);
  polygons.sort((l, r) => rank(l) - rank(r));

  return {
    storey: storeyName,
    elevation: storey.elevation,
    elevationSource: storey.source,
    cutHeight,
    cutZ: tidy(cutZ),
    polygons,
    bounds: bounds2(polygons.flatMap((p) => p.outer)),
    notDrawn,
    reason: '',
  };
}

/** The topmost polygon under a point (world x/y), or `null`. Rooms lose to elements. */
export function hitTestPlan(view: PlanView, point: Point2): PlanPolygon | null {
  for (let i = view.polygons.length - 1; i >= 0; i -= 1) {
    const polygon = view.polygons[i] as PlanPolygon;
    if (insidePolygon(polygon.outer, polygon.holes, point)) return polygon;
  }
  return null;
}
