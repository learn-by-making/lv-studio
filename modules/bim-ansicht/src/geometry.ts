import { curvePoints, num, refs, type SpfModel, type SpfValue } from '@lv-studio/bim';
import {
  type Affine,
  add,
  apply as applyAffine,
  compose,
  cross,
  determinant,
  dot,
  frame,
  IDENTITY,
  newell,
  normalize,
  type Point2,
  scale as scaleVec,
  signedArea2,
  sub,
  tidyVec,
  type Vec3,
  vec,
} from './math.js';

/**
 * Reading geometry exactly, or not at all.
 *
 * Three things are read: placements (`IfcLocalPlacement` → `IfcAxis2Placement3D`,
 * in full 3D this time, tilted axes included — a tilted axis is still an exact
 * rigid motion), extruded profiles (`IfcExtrudedAreaSolid` over a profile
 * `curvePoints()` in modules/bim can read exactly), and mapped items through a
 * Cartesian transformation operator. Each answers either a value or a reason
 * in German. There is no third answer: nothing here rounds an arc into a
 * polygon or replaces a B-rep with its box.
 */

export type Read<T> = { ok: true; value: T } | { ok: false; reason: string };

const ok = <T>(value: T): Read<T> => ({ ok: true, value });
const no = <T>(reason: string): Read<T> => ({ ok: false, reason });

/** `IFCEXTRUDEDAREASOLID` → `IfcExtrudedAreaSolid`, for reasons a planner can look up. */
export function ifcName(type: string): string {
  const known: Record<string, string> = {
    IFCEXTRUDEDAREASOLID: 'IfcExtrudedAreaSolid',
    IFCEXTRUDEDAREASOLIDTAPERED: 'IfcExtrudedAreaSolidTapered',
    IFCFACETEDBREP: 'IfcFacetedBrep',
    IFCFACETEDBREPWITHVOIDS: 'IfcFacetedBrepWithVoids',
    IFCADVANCEDBREP: 'IfcAdvancedBrep',
    IFCADVANCEDBREPWITHVOIDS: 'IfcAdvancedBrepWithVoids',
    IFCBOOLEANRESULT: 'IfcBooleanResult',
    IFCBOOLEANCLIPPINGRESULT: 'IfcBooleanClippingResult',
    IFCSWEPTDISKSOLID: 'IfcSweptDiskSolid',
    IFCSWEPTDISKSOLIDPOLYGONAL: 'IfcSweptDiskSolidPolygonal',
    IFCREVOLVEDAREASOLID: 'IfcRevolvedAreaSolid',
    IFCTRIANGULATEDFACESET: 'IfcTriangulatedFaceSet',
    IFCPOLYGONALFACESET: 'IfcPolygonalFaceSet',
    IFCFACEBASEDSURFACEMODEL: 'IfcFaceBasedSurfaceModel',
    IFCSHELLBASEDSURFACEMODEL: 'IfcShellBasedSurfaceModel',
    IFCCSGSOLID: 'IfcCsgSolid',
    IFCMAPPEDITEM: 'IfcMappedItem',
    IFCCIRCLEPROFILEDEF: 'IfcCircleProfileDef',
    IFCCIRCLEHOLLOWPROFILEDEF: 'IfcCircleHollowProfileDef',
    IFCRECTANGLEPROFILEDEF: 'IfcRectangleProfileDef',
    IFCRECTANGLEHOLLOWPROFILEDEF: 'IfcRectangleHollowProfileDef',
    IFCROUNDEDRECTANGLEPROFILEDEF: 'IfcRoundedRectangleProfileDef',
    IFCISHAPEPROFILEDEF: 'IfcIShapeProfileDef',
    IFCLSHAPEPROFILEDEF: 'IfcLShapeProfileDef',
    IFCTSHAPEPROFILEDEF: 'IfcTShapeProfileDef',
    IFCUSHAPEPROFILEDEF: 'IfcUShapeProfileDef',
    IFCCSHAPEPROFILEDEF: 'IfcCShapeProfileDef',
    IFCZSHAPEPROFILEDEF: 'IfcZShapeProfileDef',
    IFCELLIPSEPROFILEDEF: 'IfcEllipseProfileDef',
    IFCARBITRARYCLOSEDPROFILEDEF: 'IfcArbitraryClosedProfileDef',
    IFCARBITRARYPROFILEDEFWITHVOIDS: 'IfcArbitraryProfileDefWithVoids',
    IFCDERIVEDPROFILEDEF: 'IfcDerivedProfileDef',
    IFCCOMPOSITEPROFILEDEF: 'IfcCompositeProfileDef',
    IFCGRIDPLACEMENT: 'IfcGridPlacement',
    IFCLINEARPLACEMENT: 'IfcLinearPlacement',
    IFCCOMPOSITECURVE: 'IfcCompositeCurve',
    IFCTRIMMEDCURVE: 'IfcTrimmedCurve',
    IFCCIRCLE: 'IfcCircle',
    IFCPOLYLINE: 'IfcPolyline',
    IFCINDEXEDPOLYCURVE: 'IfcIndexedPolyCurve',
    IFCBOUNDINGBOX: 'IfcBoundingBox',
  };
  return known[type] ?? type;
}

/** Item kinds that are known and deliberately not drawn, with the word for them. */
const REFUSED_ITEMS: Record<string, string> = {
  IFCFACETEDBREP: 'B-Rep',
  IFCFACETEDBREPWITHVOIDS: 'B-Rep',
  IFCADVANCEDBREP: 'B-Rep mit Freiformflächen',
  IFCADVANCEDBREPWITHVOIDS: 'B-Rep mit Freiformflächen',
  IFCBOOLEANRESULT: 'CSG (Boolesche Operation)',
  IFCBOOLEANCLIPPINGRESULT: 'CSG (Boolesche Operation)',
  IFCCSGSOLID: 'CSG-Körper',
  IFCSWEPTDISKSOLID: 'Rohrkörper (Swept Disk)',
  IFCSWEPTDISKSOLIDPOLYGONAL: 'Rohrkörper (Swept Disk)',
  IFCREVOLVEDAREASOLID: 'Rotationskörper',
  IFCEXTRUDEDAREASOLIDTAPERED: 'verjüngte Extrusion',
  IFCTRIANGULATEDFACESET: 'Dreiecksnetz',
  IFCPOLYGONALFACESET: 'Polygonnetz',
  IFCFACEBASEDSURFACEMODEL: 'Flächenmodell',
  IFCSHELLBASEDSURFACEMODEL: 'Flächenmodell',
  IFCSURFACECURVESWEPTAREASOLID: 'Sweep entlang einer Fläche',
  IFCFIXEDREFERENCESWEPTAREASOLID: 'Sweep entlang einer Leitkurve',
  IFCSECTIONEDSPINE: 'Querschnittsfolge',
  IFCSECTIONEDSOLIDHORIZONTAL: 'Querschnittsfolge',
};

/** Representation items that are not volume: lines, points, annotation. Ignored in a body. */
export const NON_VOLUME_ITEMS = new Set([
  'IFCPOLYLINE',
  'IFCINDEXEDPOLYCURVE',
  'IFCCOMPOSITECURVE',
  'IFCTRIMMEDCURVE',
  'IFCCIRCLE',
  'IFCLINE',
  'IFCCARTESIANPOINT',
  'IFCGEOMETRICCURVESET',
  'IFCGEOMETRICSET',
  'IFCANNOTATIONFILLAREA',
  'IFCTEXTLITERAL',
  'IFCTEXTLITERALWITHEXTENT',
  'IFCSTYLEDITEM',
]);

/* ------------------------------------------------------------------ points */

function point3(model: SpfModel, id: number | undefined, unit: number): Read<Vec3> {
  if (id === undefined) return no('Punkt fehlt');
  const entity = model.entities.get(id);
  if (entity?.type !== 'IFCCARTESIANPOINT') return no('Punkt nicht lesbar');
  const list = entity.attributes[0];
  if (list?.kind !== 'list' || list.items.length < 2 || list.items.length > 3) {
    return no('Punkt nicht lesbar');
  }
  const x = num(list.items[0]);
  const y = num(list.items[1]);
  const z = list.items.length === 3 ? num(list.items[2]) : 0;
  if (x == null || y == null || z == null) return no('Punkt nicht lesbar');
  return ok({ x: x * unit, y: y * unit, z: z * unit });
}

/** A direction as written (not normalised), or `null` when the attribute is `$`. */
function direction(model: SpfModel, value: SpfValue | undefined): Read<Vec3 | null> {
  const id = refs(value)[0];
  if (id === undefined) return ok(null);
  const entity = model.entities.get(id);
  if (entity?.type !== 'IFCDIRECTION') return no('Richtung nicht lesbar');
  const list = entity.attributes[0];
  if (list?.kind !== 'list' || list.items.length < 2 || list.items.length > 3) {
    return no('Richtung nicht lesbar');
  }
  const x = num(list.items[0]);
  const y = num(list.items[1]);
  const z = list.items.length === 3 ? num(list.items[2]) : 0;
  if (x == null || y == null || z == null) return no('Richtung nicht lesbar');
  if (Math.hypot(x, y, z) < 1e-12) return no('Richtung hat die Länge null');
  return ok({ x, y, z });
}

/**
 * IFC's own rule for building orthonormal axes (`IfcBuildAxes` /
 * `IfcFirstProjAxis`): z from Axis, x from RefDirection with its z part
 * removed. This is what the standard defines, not a repair — but a
 * RefDirection parallel to the axis defines nothing and is refused.
 */
function buildAxes(axis: Vec3 | null, ref: Vec3 | null): Read<{ x: Vec3; y: Vec3; z: Vec3 }> {
  const z = normalize(axis ?? vec(0, 0, 1));
  if (!z) return no('Achse hat die Länge null');
  // IfcFirstProjAxis's default: (1,0,0), or (0,1,0) when z is (1,0,0) itself.
  const xGuess = ref ?? defaultFirstAxis(z);
  const projected = sub(xGuess, scaleVec(z, dot(xGuess, z)));
  const x = normalize(projected);
  if (!x) return no('Bezugsrichtung liegt parallel zur Achse');
  return ok({ x, y: cross(z, x), z });
}

function defaultFirstAxis(z: Vec3): Vec3 {
  return Math.abs(z.x - 1) < 1e-12 && Math.abs(z.y) < 1e-12 && Math.abs(z.z) < 1e-12
    ? vec(0, 1, 0)
    : vec(1, 0, 0);
}

/** `IfcAxis2Placement3D` or `IfcAxis2Placement2D` as an affine map. */
export function axisPlacement(model: SpfModel, id: number | undefined, unit: number): Read<Affine> {
  if (id === undefined) return ok(IDENTITY);
  const entity = model.entities.get(id);
  if (!entity) return no('Platzierung fehlt');
  if (entity.type === 'IFCAXIS2PLACEMENT3D') {
    const location = point3(model, refs(entity.attributes[0])[0], unit);
    if (!location.ok) return location;
    const axis = direction(model, entity.attributes[1]);
    if (!axis.ok) return axis;
    const ref = direction(model, entity.attributes[2]);
    if (!ref.ok) return ref;
    const axes = buildAxes(axis.value, ref.value);
    if (!axes.ok) return axes;
    return ok(frame(axes.value.x, axes.value.y, axes.value.z, location.value));
  }
  if (entity.type === 'IFCAXIS2PLACEMENT2D') {
    const location = point3(model, refs(entity.attributes[0])[0], unit);
    if (!location.ok) return location;
    const ref = direction(model, entity.attributes[1]);
    if (!ref.ok) return ref;
    const r = ref.value ? normalize(vec(ref.value.x, ref.value.y, 0)) : vec(1, 0, 0);
    if (!r) return no('Bezugsrichtung nicht lesbar');
    return ok(frame(r, vec(-r.y, r.x, 0), vec(0, 0, 1), location.value));
  }
  return no(`Platzierungsart ${ifcName(entity.type)} wird nicht gelesen`);
}

/**
 * The full `IfcLocalPlacement` chain, outermost first. Unlike plan.ts this
 * does not refuse a tilted axis: a tilted wall is still exactly placed, and a
 * 3D view can show it. A grid or linear placement anywhere in the chain is
 * refused — evaluating a grid axis intersection is not reading.
 */
export function placementChain(
  model: SpfModel,
  id: number | undefined,
  unit: number,
): Read<Affine> {
  const chain: Affine[] = [];
  const seen = new Set<number>();
  let current = id;
  while (current !== undefined) {
    if (seen.has(current)) return no('Platzierung verweist auf sich selbst');
    seen.add(current);
    const entity = model.entities.get(current);
    if (!entity) return no('Platzierung fehlt');
    if (entity.type !== 'IFCLOCALPLACEMENT') {
      return no(`Platzierungsart ${ifcName(entity.type)} wird nicht gelesen`);
    }
    const relative = axisPlacement(model, refs(entity.attributes[1])[0], unit);
    if (!relative.ok) return relative;
    chain.push(relative.value);
    current = refs(entity.attributes[0])[0];
  }
  return ok(chain.reduceRight((outer, inner) => compose(outer, inner), IDENTITY));
}

/* ----------------------------------------------------------------- prisms */

/**
 * One extruded solid, exactly: a planar profile (outer ring counter-clockwise,
 * holes clockwise, in the profile plane), moved along `extrusion`, mapped into
 * the world by `frame`. Everything a view needs is derived from these four.
 */
export interface Prism {
  /** `<element key>/<n>`, stable for one file. */
  id: string;
  /** `koerper` from the body representation; `huellquader` from an `IfcBoundingBox`. */
  source: 'koerper' | 'huellquader';
  frame: Affine;
  outer: Point2[];
  holes: Point2[][];
  /** In the frame's coordinates; z ≠ 0. Length is the extrusion depth. */
  extrusion: Vec3;
  faces: Face3[];
  zMin: number;
  zMax: number;
}

export interface Face3 {
  /** `<prism id>/u` (unten), `/o` (oben), `/s<ring>-<edge>` (Seite). */
  id: string;
  side: 'unten' | 'oben' | 'seite';
  outer: Vec3[];
  holes: Vec3[][];
  /** Outward unit normal in world coordinates. */
  normal: Vec3;
}

/** Same point twice in a row, or first = last: written by IFC, removed here. */
function cleanRing(points: readonly Point2[]): Point2[] {
  const out: Point2[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 1e-9 && Math.abs(last.y - p.y) < 1e-9) continue;
    out.push(p);
  }
  const first = out[0];
  const last = out[out.length - 1];
  if (
    out.length > 1 &&
    first &&
    last &&
    Math.abs(first.x - last.x) < 1e-9 &&
    Math.abs(first.y - last.y) < 1e-9
  ) {
    out.pop();
  }
  return out;
}

function oriented(ring: Point2[], ccw: boolean): Point2[] {
  const area = signedArea2(ring);
  return area > 0 === ccw ? ring : [...ring].reverse();
}

/** Build the world faces of a prism. Exposed for tests. */
export function makePrism(
  id: string,
  source: Prism['source'],
  frameMap: Affine,
  outerIn: readonly Point2[],
  holesIn: readonly (readonly Point2[])[],
  extrusion: Vec3,
): Read<Prism> {
  const outerClean = cleanRing(outerIn);
  if (outerClean.length < 3 || Math.abs(signedArea2(outerClean)) < 1e-12) {
    return no('Profil hat keine Fläche');
  }
  if (Math.abs(extrusion.z) < 1e-12) return no('Extrusionsrichtung liegt in der Profilebene');
  if (Math.abs(determinant(frameMap)) < 1e-15) return no('Transformation ist entartet');

  const outer = oriented(outerClean, true);
  const holes: Point2[][] = [];
  for (const hole of holesIn) {
    const clean = cleanRing(hole);
    if (clean.length < 3 || Math.abs(signedArea2(clean)) < 1e-12)
      return no('Aussparung im Profil hat keine Fläche');
    holes.push(oriented(clean, false));
  }

  const flip = extrusion.z < 0 !== determinant(frameMap) < 0;
  const world = (p: Point2, t: number) =>
    tidyVec(applyAffine(frameMap, add(vec(p.x, p.y, 0), scaleVec(extrusion, t))));
  const order = (ring: Vec3[]) => (flip ? [...ring].reverse() : ring);

  const faces: Face3[] = [];
  const base = order([...outer].reverse().map((p) => world(p, 0)));
  const baseHoles = holes.map((h) => order([...h].reverse().map((p) => world(p, 0))));
  faces.push({ id: `${id}/u`, side: 'unten', outer: base, holes: baseHoles, normal: newell(base) });
  const top = order(outer.map((p) => world(p, 1)));
  const topHoles = holes.map((h) => order(h.map((p) => world(p, 1))));
  faces.push({ id: `${id}/o`, side: 'oben', outer: top, holes: topHoles, normal: newell(top) });

  [outer, ...holes].forEach((ring, r) => {
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length] as Point2;
      const quad = order([world(p, 0), world(q, 0), world(q, 1), world(p, 1)]);
      faces.push({
        id: `${id}/s${r}-${i}`,
        side: 'seite',
        outer: quad,
        holes: [],
        normal: newell(quad),
      });
    });
  });

  const zs = faces.flatMap((f) => f.outer.map((p) => p.z));
  return ok({
    id,
    source,
    frame: frameMap,
    outer,
    holes,
    extrusion,
    faces,
    zMin: Math.min(...zs),
    zMax: Math.max(...zs),
  });
}

/* --------------------------------------------------------------- profiles */

interface Profile {
  outer: Point2[];
  holes: Point2[][];
  /** The profile's own position (rectangle), in the profile plane. */
  position: Affine;
}

function exactCurve(model: SpfModel, id: number | undefined, unit: number): Read<Point2[]> {
  if (id === undefined) return no('Profilkurve fehlt');
  const entity = model.entities.get(id);
  if (!entity) return no('Profilkurve fehlt');
  if (entity.type !== 'IFCPOLYLINE' && entity.type !== 'IFCINDEXEDPOLYCURVE') {
    return no(`Profilkurve ${ifcName(entity.type)} ist keine Polylinie`);
  }
  const points = curvePoints(model, id, unit);
  if (!points) {
    return no(
      entity.type === 'IFCINDEXEDPOLYCURVE'
        ? 'IfcIndexedPolyCurve mit Bogensegment oder unlesbarem Index'
        : 'IfcPolyline nicht lesbar',
    );
  }
  // curvePoints() passes over a point it cannot read; for a view that is a
  // different outline, so every written point must have arrived.
  if (entity.type === 'IFCPOLYLINE' && points.length !== refs(entity.attributes[0]).length) {
    return no('IfcPolyline mit unlesbarem Punkt');
  }
  return ok(points);
}

function profileOf(model: SpfModel, id: number | undefined, unit: number): Read<Profile> {
  if (id === undefined) return no('Profil fehlt');
  const profile = model.entities.get(id);
  if (!profile) return no('Profil fehlt');

  if (profile.type === 'IFCRECTANGLEPROFILEDEF') {
    const x = num(profile.attributes[3]);
    const y = num(profile.attributes[4]);
    if (x == null || y == null || x <= 0 || y <= 0) return no('Rechteckprofil ohne Maße');
    const positionId = refs(profile.attributes[2])[0];
    if (
      positionId !== undefined &&
      model.entities.get(positionId)?.type !== 'IFCAXIS2PLACEMENT2D'
    ) {
      return no('Lage des Rechteckprofils ist keine IfcAxis2Placement2D');
    }
    const position = axisPlacement(model, positionId, unit);
    if (!position.ok) return position;
    const hx = (x * unit) / 2;
    const hy = (y * unit) / 2;
    return ok({
      outer: [
        { x: -hx, y: -hy },
        { x: hx, y: -hy },
        { x: hx, y: hy },
        { x: -hx, y: hy },
      ],
      holes: [],
      position: position.value,
    });
  }

  if (
    profile.type === 'IFCARBITRARYCLOSEDPROFILEDEF' ||
    profile.type === 'IFCARBITRARYPROFILEDEFWITHVOIDS'
  ) {
    const outer = exactCurve(model, refs(profile.attributes[2])[0], unit);
    if (!outer.ok) return outer;
    const holes: Point2[][] = [];
    if (profile.type === 'IFCARBITRARYPROFILEDEFWITHVOIDS') {
      // plan.ts passes over an unreadable inner curve; a view must not — a
      // hole that silently disappears draws a solid where there is none.
      for (const inner of refs(profile.attributes[3])) {
        const hole = exactCurve(model, inner, unit);
        if (!hole.ok) return no(`Aussparung: ${hole.reason}`);
        holes.push(hole.value);
      }
    }
    return ok({ outer: outer.value, holes, position: IDENTITY });
  }

  return no(`Profilart ${ifcName(profile.type)} wird nicht exakt gelesen`);
}

/* ------------------------------------------------------------------ items */

export interface ItemContext {
  model: SpfModel;
  unit: number;
  /** Prefix for prism ids: the element key. */
  key: string;
  /** Running prism counter for the element. */
  counter: { n: number };
}

/** A representation item into prisms, or the reason it is not exact. */
export function readItem(
  ctx: ItemContext,
  itemId: number,
  placement: Affine,
  depth = 0,
): Read<Prism[]> {
  const item = ctx.model.entities.get(itemId);
  if (!item) return no('Geometrieobjekt fehlt');
  if (depth > 8) return no('IfcMappedItem zu tief verschachtelt');

  if (item.type === 'IFCEXTRUDEDAREASOLID') {
    const profile = profileOf(ctx.model, refs(item.attributes[0])[0], ctx.unit);
    if (!profile.ok) return profile;
    const own = axisPlacement(ctx.model, refs(item.attributes[1])[0], ctx.unit);
    if (!own.ok) return no(`Lage des Körpers: ${own.reason}`);
    const dir = direction(ctx.model, item.attributes[2]);
    if (!dir.ok) return no(`Extrusionsrichtung: ${dir.reason}`);
    if (!dir.value) return no('Extrusionsrichtung fehlt');
    const depthValue = num(item.attributes[3]);
    if (depthValue == null || depthValue <= 0) return no('Extrusionstiefe fehlt');
    const unitDir = normalize(dir.value) as Vec3;
    const extrusion = scaleVec(unitDir, depthValue * ctx.unit);
    // The rectangle's own position moves the profile within the plane; the
    // extrusion direction is in the solid's coordinates, not the profile's.
    const solid = compose(placement, own.value);
    const outer = profile.value.outer.map((p) => {
      const q = applyAffine(profile.value.position, vec(p.x, p.y, 0));
      return { x: q.x, y: q.y };
    });
    const holes = profile.value.holes.map((h) =>
      h.map((p) => {
        const q = applyAffine(profile.value.position, vec(p.x, p.y, 0));
        return { x: q.x, y: q.y };
      }),
    );
    const id = `${ctx.key}/${ctx.counter.n}`;
    const prism = makePrism(id, 'koerper', solid, outer, holes, extrusion);
    if (!prism.ok) return prism;
    ctx.counter.n += 1;
    return ok([prism.value]);
  }

  if (item.type === 'IFCMAPPEDITEM') {
    const source = ctx.model.entities.get(refs(item.attributes[0])[0] ?? -1);
    if (source?.type !== 'IFCREPRESENTATIONMAP') return no('IfcMappedItem ohne Quelle');
    const origin = axisPlacement(ctx.model, refs(source.attributes[0])[0], ctx.unit);
    if (!origin.ok) return no(`IfcMappedItem: ${origin.reason}`);
    const target = transformationOperator(ctx.model, refs(item.attributes[1])[0], ctx.unit);
    if (!target.ok) return target;
    // Mapped geometry is defined in the origin's system and then transformed
    // by the target: placement ∘ target ∘ origin (as web-ifc and IfcOpenShell do).
    const full = compose(placement, compose(target.value, origin.value));
    const representation = ctx.model.entities.get(refs(source.attributes[1])[0] ?? -1);
    if (representation?.type !== 'IFCSHAPEREPRESENTATION') {
      return no('IfcMappedItem ohne Darstellung');
    }
    const out: Prism[] = [];
    for (const inner of refs(representation.attributes[3])) {
      const innerItem = ctx.model.entities.get(inner);
      if (innerItem && NON_VOLUME_ITEMS.has(innerItem.type)) continue;
      const read = readItem(ctx, inner, full, depth + 1);
      if (!read.ok) return no(`im IfcMappedItem: ${read.reason}`);
      out.push(...read.value);
    }
    if (out.length === 0) return no('IfcMappedItem ohne Körper');
    return ok(out);
  }

  const word = REFUSED_ITEMS[item.type];
  if (word) return no(`${word} (${ifcName(item.type)}) wird nicht exakt dargestellt`);
  return no(`Geometrieart ${ifcName(item.type)} wird nicht gelesen`);
}

/**
 * `IfcCartesianTransformationOperator3D` (and `…NonUniform`): axes by IFC's
 * `IfcBaseAxis`, scaled. An affine map keeps a prism a prism, so a scale —
 * even a non-uniform one — is exact. A 2D operator in a 3D item is refused.
 */
function transformationOperator(
  model: SpfModel,
  id: number | undefined,
  unit: number,
): Read<Affine> {
  if (id === undefined) return no('IfcMappedItem ohne Transformation');
  const entity = model.entities.get(id);
  if (!entity) return no('IfcMappedItem ohne Transformation');
  if (
    entity.type !== 'IFCCARTESIANTRANSFORMATIONOPERATOR3D' &&
    entity.type !== 'IFCCARTESIANTRANSFORMATIONOPERATOR3DNONUNIFORM'
  ) {
    return no(`Transformation ${entity.type} wird nicht gelesen`);
  }
  const axis1 = direction(model, entity.attributes[0]);
  const axis2 = direction(model, entity.attributes[1]);
  const axis3 = direction(model, entity.attributes[4]);
  if (!axis1.ok) return axis1;
  if (!axis2.ok) return axis2;
  if (!axis3.ok) return axis3;
  const origin = point3(model, refs(entity.attributes[2])[0], unit);
  if (!origin.ok) return origin;
  const s1 = num(entity.attributes[3]) ?? 1;
  const nonUniform = entity.type === 'IFCCARTESIANTRANSFORMATIONOPERATOR3DNONUNIFORM';
  const s2 = nonUniform ? (num(entity.attributes[5]) ?? s1) : s1;
  const s3 = nonUniform ? (num(entity.attributes[6]) ?? s1) : s1;
  if (s1 <= 0 || s2 <= 0 || s3 <= 0) return no('Skalierung nicht positiv');

  // IfcBaseAxis (3D): D3 from Axis3, D1 = IfcFirstProjAxis(D3, Axis1),
  // D2 = IfcSecondProjAxis(D3, D1, Axis2) — which keeps Axis2's handedness, so a
  // mirroring operator stays a mirror.
  const d3 = normalize(axis3.value ?? vec(0, 0, 1));
  if (!d3) return no('Achse hat die Länge null');
  const a1 = axis1.value ?? defaultFirstAxis(d3);
  const d1 = normalize(sub(a1, scaleVec(d3, dot(a1, d3))));
  if (!d1) return no('Transformationsachsen parallel');
  // Without Axis2 the right-handed complement z × x is taken. IfcSecondProjAxis
  // would project (0,1,0), which is the same for the default axes and
  // undefined once Axis1 is (0,1,0) — a plain turn by 90°, common in exports.
  let d2: Vec3 | null;
  if (axis2.value) {
    let v = sub(axis2.value, scaleVec(d3, dot(axis2.value, d3)));
    v = sub(v, scaleVec(d1, dot(v, d1)));
    d2 = normalize(v);
  } else {
    d2 = cross(d3, d1);
  }
  if (!d2) return no('Transformationsachsen parallel');
  return ok(frame(scaleVec(d1, s1), scaleVec(d2, s2), scaleVec(d3, s3), origin.value));
}

/* --------------------------------------------------------- bounding boxes */

/** `IfcBoundingBox` (Corner, XDim, YDim, ZDim) as a prism flagged `huellquader`. */
export function boxPrism(
  model: SpfModel,
  boxId: number,
  placement: Affine,
  key: string,
  unit: number,
): Read<Prism> {
  const box = model.entities.get(boxId);
  if (box?.type !== 'IFCBOUNDINGBOX') return no('kein IfcBoundingBox');
  const corner = point3(model, refs(box.attributes[0])[0], unit);
  if (!corner.ok) return corner;
  const x = num(box.attributes[1]);
  const y = num(box.attributes[2]);
  const z = num(box.attributes[3]);
  if (x == null || y == null || z == null || x <= 0 || y <= 0 || z <= 0) {
    return no('Hüllquader ohne Maße');
  }
  const moved = compose(placement, { a: IDENTITY.a, t: corner.value });
  return makePrism(
    `${key}/huelle`,
    'huellquader',
    moved,
    [
      { x: 0, y: 0 },
      { x: x * unit, y: 0 },
      { x: x * unit, y: y * unit },
      { x: 0, y: y * unit },
    ],
    [],
    vec(0, 0, z * unit),
  );
}
