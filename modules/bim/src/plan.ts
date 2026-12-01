import { fmt, round2 } from '@lv-studio/lv-model';
import { lengthScale, storeysBySpace } from './extract.js';
import {
  entitiesOfType,
  num,
  refs,
  type SpfEntity,
  type SpfModel,
  type SpfValue,
  str,
} from './spf.js';

/**
 * A floor plan from an IFC file, without a geometry engine.
 *
 * A room's footprint is not hidden in a solid modeller — in the overwhelmingly
 * common case it is a polyline, swept upwards, placed by a chain of local
 * placements. All three are plain attributes, so the outline can be read the
 * same way everything else in this module is read: by looking it up.
 *
 * That buys two things at once. A **drawing**, which is the one thing a list
 * cannot do: a room skipped for a missing height is a hole you can see. And
 * **numbers** — the shoelace area and the summed perimeter of that same
 * polygon, which is what an engine was mostly going to be for.
 *
 * What it refuses to do is more important than what it does. A profile it
 * cannot turn into a polygon, a placement whose axis is not vertical, a curve
 * type it does not know: the room is left out **with a reason**, never drawn
 * approximately. A plan that is subtly wrong is worse than a plan with a gap,
 * because the gap is visible.
 */

/* IfcProduct: ObjectPlacement, Representation. */
const PLACEMENT = 5;
const REPRESENTATION = 6;

/* IfcLocalPlacement: PlacementRelTo, RelativePlacement. */
const PLACEMENT_REL_TO = 0;
const PLACEMENT_RELATIVE = 1;

/* IfcAxis2Placement2D/3D: Location, then Axis/RefDirection. */
const AXIS_LOCATION = 0;

/* IfcProductDefinitionShape: Representations(2). IfcShapeRepresentation: Items(3). */
const SHAPE_REPRESENTATIONS = 2;
const REPRESENTATION_ITEMS = 3;

/* IfcExtrudedAreaSolid: SweptArea, Position, ExtrudedDirection, Depth. */
const SWEPT_AREA = 0;
const SWEPT_POSITION = 1;
const SWEPT_DEPTH = 3;

/* IfcArbitraryClosedProfileDef: OuterCurve(2); …WithVoids adds InnerCurves(3). */
const PROFILE_OUTER = 2;
const PROFILE_INNER = 3;

/* IfcRectangleProfileDef: Position(2), XDim(3), YDim(4). */
const RECT_POSITION = 2;
const RECT_X = 3;
const RECT_Y = 4;

export interface Point {
  x: number;
  y: number;
}

/**
 * A position and a rotation in the plan.
 *
 * Only the horizontal part of a placement, because only that is a floor plan.
 * A placement whose z axis is tilted is refused rather than flattened — the
 * projection would be a different shape, drawn as if it were the real one.
 */
interface Transform {
  x: number;
  y: number;
  cos: number;
  sin: number;
}

const IDENTITY: Transform = { x: 0, y: 0, cos: 1, sin: 0 };

/**
 * Coordinates to the micrometre.
 *
 * A millimetre model multiplied by 0,001 produces 4.6000000000000005, which is
 * the same place as 4,60 and reads as a different one. Rounding at 1e-6 m is
 * far below any tolerance a building has and keeps outlines comparable.
 */
function tidy(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function apply(transform: Transform, point: Point): Point {
  return {
    x: tidy(transform.x + point.x * transform.cos - point.y * transform.sin),
    y: tidy(transform.y + point.x * transform.sin + point.y * transform.cos),
  };
}

/** `outer` applied to `inner`: the placement chain, folded from the top down. */
function compose(outer: Transform, inner: Transform): Transform {
  const moved = apply(outer, { x: inner.x, y: inner.y });
  return {
    x: moved.x,
    y: moved.y,
    cos: outer.cos * inner.cos - outer.sin * inner.sin,
    sin: outer.sin * inner.cos + outer.cos * inner.sin,
  };
}

function coordinates(model: SpfModel, id: number | undefined, scale: number): Point | null {
  if (id === undefined) return null;
  const entity = model.entities.get(id);
  if (entity?.type !== 'IFCCARTESIANPOINT') return null;
  const value = entity.attributes[0];
  if (value?.kind !== 'list') return null;
  const x = num(value.items[0]);
  const y = num(value.items[1]);
  if (x == null || y == null) return null;
  return { x: tidy(x * scale), y: tidy(y * scale) };
}

function direction(model: SpfModel, id: number | undefined): Point | null {
  if (id === undefined) return null;
  const entity = model.entities.get(id);
  if (entity?.type !== 'IFCDIRECTION') return null;
  const value = entity.attributes[0];
  if (value?.kind !== 'list') return null;
  const x = num(value.items[0]) ?? 0;
  const y = num(value.items[1]) ?? 0;
  const z = num(value.items[2]) ?? 0;
  return { x, y, z } as Point & { z: number };
}

/** A single placement, 2D or 3D, or `null` when it is not drawable as a plan. */
function axisPlacement(model: SpfModel, id: number | undefined, scale: number): Transform | null {
  if (id === undefined) return null;
  const entity = model.entities.get(id);
  if (!entity) return null;
  if (entity.type !== 'IFCAXIS2PLACEMENT2D' && entity.type !== 'IFCAXIS2PLACEMENT3D') return null;

  const location = coordinates(model, refs(entity.attributes[AXIS_LOCATION])[0], scale);
  if (!location) return null;

  if (entity.type === 'IFCAXIS2PLACEMENT3D') {
    const axis = direction(model, refs(entity.attributes[1])[0]) as (Point & { z: number }) | null;
    // A tilted or inverted z axis means this is not a plan view of the room.
    if (axis && Math.abs(axis.z - 1) > 1e-6) return null;
    const ref = direction(model, refs(entity.attributes[2])[0]);
    const angle = ref ? Math.atan2(ref.y, ref.x) : 0;
    return { x: location.x, y: location.y, cos: Math.cos(angle), sin: Math.sin(angle) };
  }

  const ref = direction(model, refs(entity.attributes[1])[0]);
  const angle = ref ? Math.atan2(ref.y, ref.x) : 0;
  return { x: location.x, y: location.y, cos: Math.cos(angle), sin: Math.sin(angle) };
}

/**
 * The full `IfcLocalPlacement` chain: room → storey → building → site.
 *
 * Folded from the outside in, so a storey moved to its real elevation carries
 * every room in it. A cycle — which a broken file can contain — ends the walk
 * rather than the process.
 */
function placementOf(model: SpfModel, id: number | undefined, scale: number): Transform | null {
  const chain: Transform[] = [];
  const seen = new Set<number>();
  let current = id;

  while (current !== undefined && !seen.has(current)) {
    seen.add(current);
    const entity = model.entities.get(current);
    if (entity?.type !== 'IFCLOCALPLACEMENT') break;
    const relative = axisPlacement(model, refs(entity.attributes[PLACEMENT_RELATIVE])[0], scale);
    if (!relative) return null;
    chain.push(relative);
    current = refs(entity.attributes[PLACEMENT_REL_TO])[0];
  }

  return chain.reduceRight((outer, inner) => compose(outer, inner), IDENTITY);
}

/**
 * `IfcPolyline` or an IFC4 `IfcIndexedPolyCurve` over a 2D point list.
 *
 * Exported (unchanged) for `modules/bim-ansicht`, so the one place that
 * decides which profile curves are exact stays here (decision 0032).
 */
export function curvePoints(
  model: SpfModel,
  id: number | undefined,
  scale: number,
): Point[] | null {
  if (id === undefined) return null;
  const entity = model.entities.get(id);
  if (!entity) return null;

  if (entity.type === 'IFCPOLYLINE') {
    const points = refs(entity.attributes[0])
      .map((point) => coordinates(model, point, scale))
      .filter((point): point is Point => point !== null);
    return points.length >= 3 ? points : null;
  }

  if (entity.type === 'IFCINDEXEDPOLYCURVE') {
    const listId = refs(entity.attributes[0])[0];
    const list = listId === undefined ? undefined : model.entities.get(listId);
    if (list?.type !== 'IFCCARTESIANPOINTLIST2D') return null;
    const coordList = list.attributes[0];
    if (coordList?.kind !== 'list') return null;
    const points: Point[] = [];
    for (const pair of coordList.items) {
      if (pair.kind !== 'list') continue;
      const x = num(pair.items[0]);
      const y = num(pair.items[1]);
      if (x == null || y == null) continue;
      points.push({ x: tidy(x * scale), y: tidy(y * scale) });
    }
    if (points.length !== coordList.items.length) return null;
    // Without segments the curve runs straight through the points in order.
    // With segments, `IfcLineIndex` is a straight run through the indexed
    // points — exact, so it is read. `IfcArcIndex` is a circular arc through
    // three points: drawing it as two straight lines would be a wrong outline,
    // which is the thing to avoid, so the whole curve is refused.
    const segments = entity.attributes[1];
    if (segments?.kind !== 'list' || segments.items.length === 0) {
      return points.length >= 3 ? points : null;
    }
    const path = indexedPath(segments.items, points);
    return path !== null && path.length >= 3 ? path : null;
  }

  return null;
}

/**
 * The points an `IfcIndexedPolyCurve` runs through, from its segments.
 *
 * Only `IfcLineIndex` segments (1-based indices into the point list). Each
 * segment starts where the previous one ended, so a shared joint is written
 * once. Any other segment kind, an index outside the list, or a segment that
 * does not continue the previous one returns `null` — the room is then left
 * out with its reason rather than drawn from a guess.
 */
function indexedPath(segments: readonly SpfValue[], points: readonly Point[]): Point[] | null {
  const path: number[] = [];
  for (const segment of segments) {
    if (segment.kind !== 'typed' || segment.type !== 'IFCLINEINDEX') return null;
    const list = segment.items[0];
    const indices = (list?.kind === 'list' ? list.items : segment.items).map((item) => num(item));
    if (indices.length < 2) return null;
    for (const index of indices) {
      if (index == null || !Number.isInteger(index) || index < 1 || index > points.length) {
        return null;
      }
    }
    const run = indices as number[];
    if (path.length > 0) {
      if (path[path.length - 1] !== run[0]) return null;
      path.push(...run.slice(1));
    } else {
      path.push(...run);
    }
  }
  return path.map((index) => points[index - 1] as Point);
}

/** A closed ring without the repeated last point, which IFC usually writes. */
function ring(points: readonly Point[]): Point[] {
  const out = [...points];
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

/** Signed twice-the-area; the sign says which way the ring runs. */
function shoelace(points: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i] as Point;
    const b = points[(i + 1) % points.length] as Point;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum;
}

export function polygonArea(points: readonly Point[]): number {
  return Math.abs(shoelace(points)) / 2;
}

export function polygonPerimeter(points: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i] as Point;
    const b = points[(i + 1) % points.length] as Point;
    sum += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return sum;
}

/** Ray casting, so a label never lands outside the room it belongs to. */
export function contains(points: readonly Point[], point: Point): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const a = points[i] as Point;
    const b = points[j] as Point;
    if (a.y > point.y !== b.y > point.y) {
      const x = ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
      if (point.x < x) inside = !inside;
    }
  }
  return inside;
}

/** The area centroid, which is where a label belongs when it falls inside. */
export function centroid(points: readonly Point[]): Point {
  const twice = shoelace(points);
  if (Math.abs(twice) < 1e-12) {
    const sum = points.reduce((acc, point) => ({ x: acc.x + point.x, y: acc.y + point.y }), {
      x: 0,
      y: 0,
    });
    return { x: sum.x / points.length, y: sum.y / points.length };
  }
  let x = 0;
  let y = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i] as Point;
    const b = points[(i + 1) % points.length] as Point;
    const cross = a.x * b.y - b.x * a.y;
    x += (a.x + b.x) * cross;
    y += (a.y + b.y) * cross;
  }
  return { x: x / (3 * twice), y: y / (3 * twice) };
}

export interface RoomFootprint {
  spaceId: number;
  number: string;
  name: string;
  storey: string;
  /** The outline in metres, world coordinates, not closed. */
  outline: Point[];
  /** Voids in the profile, if it had any. */
  holes: Point[][];
  /** Shoelace area of the outline less its holes, in m². */
  area: number;
  /** Summed segment lengths of the outline, in m. */
  perimeter: number;
  /** Extrusion depth in m — the height of the space solid. */
  height: number | null;
}

/** The profile of an extruded solid, already transformed into world space. */
function profileRings(
  model: SpfModel,
  profileId: number | undefined,
  transform: Transform,
  scale: number,
): { outline: Point[]; holes: Point[][] } | null {
  if (profileId === undefined) return null;
  const profile = model.entities.get(profileId);
  if (!profile) return null;

  if (
    profile.type === 'IFCARBITRARYCLOSEDPROFILEDEF' ||
    profile.type === 'IFCARBITRARYPROFILEDEFWITHVOIDS'
  ) {
    const outer = curvePoints(model, refs(profile.attributes[PROFILE_OUTER])[0], scale);
    if (!outer) return null;
    const holes =
      profile.type === 'IFCARBITRARYPROFILEDEFWITHVOIDS'
        ? refs(profile.attributes[PROFILE_INNER])
            .map((id) => curvePoints(model, id, scale))
            .filter((points): points is Point[] => points !== null)
            .map((points) => ring(points).map((point) => apply(transform, point)))
        : [];
    return { outline: ring(outer).map((point) => apply(transform, point)), holes };
  }

  if (profile.type === 'IFCRECTANGLEPROFILEDEF') {
    const width = num(profile.attributes[RECT_X]);
    const height = num(profile.attributes[RECT_Y]);
    if (width == null || height == null) return null;
    const own = axisPlacement(model, refs(profile.attributes[RECT_POSITION])[0], scale) ?? IDENTITY;
    const full = compose(transform, own);
    // A rectangle profile is centred on its own position, not cornered at it.
    const halfX = tidy((width * scale) / 2);
    const halfY = tidy((height * scale) / 2);
    return {
      outline: [
        { x: -halfX, y: -halfY },
        { x: halfX, y: -halfY },
        { x: halfX, y: halfY },
        { x: -halfX, y: halfY },
      ].map((point) => apply(full, point)),
      holes: [],
    };
  }

  return null;
}

interface SolidRead {
  outline: Point[];
  holes: Point[][];
  height: number | null;
}

/** The first extruded solid of a product's shape, as a footprint. */
function footprintOf(
  model: SpfModel,
  product: SpfEntity,
  scale: number,
): { read: SolidRead | null; reason: string } {
  const placement = placementOf(model, refs(product.attributes[PLACEMENT])[0], scale);
  if (!placement) {
    return { read: null, reason: 'Platzierung nicht lesbar oder nicht waagerecht' };
  }

  const shapeId = refs(product.attributes[REPRESENTATION])[0];
  const shape = shapeId === undefined ? undefined : model.entities.get(shapeId);
  if (shape?.type !== 'IFCPRODUCTDEFINITIONSHAPE') {
    return { read: null, reason: 'keine Geometrie am Objekt' };
  }

  for (const representationId of refs(shape.attributes[SHAPE_REPRESENTATIONS])) {
    const representation = model.entities.get(representationId);
    if (representation?.type !== 'IFCSHAPEREPRESENTATION') continue;

    for (const itemId of refs(representation.attributes[REPRESENTATION_ITEMS])) {
      const item = model.entities.get(itemId);
      if (item?.type !== 'IFCEXTRUDEDAREASOLID') continue;

      const own = axisPlacement(model, refs(item.attributes[SWEPT_POSITION])[0], scale);
      // The solid's own position may be absent, which means identity; it may
      // also be unreadable, and those are different things.
      if (own === null && refs(item.attributes[SWEPT_POSITION]).length > 0) {
        return { read: null, reason: 'Lage des Körpers nicht waagerecht' };
      }
      const full = compose(placement, own ?? IDENTITY);
      const rings = profileRings(model, refs(item.attributes[SWEPT_AREA])[0], full, scale);
      if (!rings) {
        return { read: null, reason: 'Profil ist keine Polylinie und kein Rechteck' };
      }

      const depth = num(item.attributes[SWEPT_DEPTH]);
      return {
        read: {
          outline: rings.outline,
          holes: rings.holes,
          height: depth == null ? null : round2(depth * scale),
        },
        reason: '',
      };
    }
  }

  return { read: null, reason: 'keine Extrusion in der Geometrie' };
}

export interface PlanMark {
  elementId: number;
  kind: 'door' | 'window';
  label: string;
  at: Point;
  /** Clear width in m, so the mark is drawn at the real opening width. */
  width: number | null;
  /** Rotation of the element's own x axis, in radians. */
  angle: number;
}

export interface Skipped {
  number: string;
  reason: string;
}

export interface FloorPlan {
  /** The storey this plan is of, or `''` for everything at once. */
  storey: string;
  rooms: RoomFootprint[];
  marks: PlanMark[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  /** Rooms whose geometry could not be read, each with its reason. */
  skipped: Skipped[];
}

/* IfcDoor/IfcWindow: OverallWidth(9). Name(2), Tag(7). */
const OPENING_WIDTH = 9;

/** Every room footprint in the model, whatever storey it is on. */
export function readFootprints(
  model: SpfModel,
  scale?: number,
): {
  rooms: RoomFootprint[];
  skipped: Skipped[];
} {
  const factor = scale ?? lengthScale(model).scale;
  const storeys = storeysBySpace(model);
  const rooms: RoomFootprint[] = [];
  const skipped: Skipped[] = [];

  entitiesOfType(model, 'IFCSPACE').forEach((space, index) => {
    const number = str(space.attributes[2]).trim() || `IFC-${index + 1}`;
    const { read, reason } = footprintOf(model, space, factor);
    if (!read) {
      skipped.push({ number, reason });
      return;
    }
    const holesArea = read.holes.reduce((sum, hole) => sum + polygonArea(hole), 0);
    rooms.push({
      spaceId: space.id,
      number,
      name: str(space.attributes[7]).trim(),
      storey: storeys.get(space.id) ?? '',
      outline: read.outline,
      holes: read.holes,
      area: round2(polygonArea(read.outline) - holesArea),
      perimeter: round2(polygonPerimeter(read.outline)),
      height: read.height,
    });
  });

  return { rooms, skipped };
}

function marksOf(model: SpfModel, scale: number): PlanMark[] {
  const out: PlanMark[] = [];
  for (const type of ['IFCDOOR', 'IFCWINDOW'] as const) {
    for (const element of entitiesOfType(model, type)) {
      const placement = placementOf(model, refs(element.attributes[PLACEMENT])[0], scale);
      if (!placement) continue;
      const width = num(element.attributes[OPENING_WIDTH]);
      out.push({
        elementId: element.id,
        kind: type === 'IFCDOOR' ? 'door' : 'window',
        label: str(element.attributes[2]) || str(element.attributes[7]),
        at: { x: tidy(placement.x), y: tidy(placement.y) },
        width: width == null ? null : round2(width * scale),
        angle: Math.atan2(placement.sin, placement.cos),
      });
    }
  }
  return out;
}

/**
 * One storey as a plan, or the whole model when no storey is named.
 *
 * Marks are kept whole: a door is not filtered by storey, because its
 * placement chain may be relative to something this reader did not resolve to
 * a storey name, and dropping a door is worse than drawing one that belongs to
 * the floor above — it sits outside the bounds and is visibly out of place.
 */
export function readPlan(
  model: SpfModel,
  options: { storey?: string; scale?: number } = {},
): FloorPlan {
  const factor = options.scale ?? lengthScale(model).scale;
  const { rooms, skipped } = readFootprints(model, factor);
  const onStorey =
    options.storey === undefined || options.storey === ''
      ? rooms
      : rooms.filter((room) => room.storey === options.storey);

  const points = onStorey.flatMap((room) => room.outline);
  const bounds =
    points.length === 0
      ? { minX: 0, minY: 0, maxX: 0, maxY: 0 }
      : {
          minX: Math.min(...points.map((point) => point.x)),
          minY: Math.min(...points.map((point) => point.y)),
          maxX: Math.max(...points.map((point) => point.x)),
          maxY: Math.max(...points.map((point) => point.y)),
        };

  return {
    storey: options.storey ?? '',
    rooms: onStorey,
    marks: marksOf(model, factor),
    bounds,
    skipped,
  };
}

/** The storeys that actually have a readable plan, for the storey picker. */
export function storeysWithPlan(model: SpfModel, scale?: number): string[] {
  const { rooms } = readFootprints(model, scale);
  return [...new Set(rooms.map((room) => room.storey))].sort((a, b) => a.localeCompare(b, 'de'));
}

/* ------------------------------------------------------------------ *
 * Layout: plan metres into drawing coordinates, once, for both the
 * interactive view and the exported file.
 * ------------------------------------------------------------------ */

export interface LaidOutRoom {
  spaceId: number;
  number: string;
  name: string;
  area: number;
  perimeter: number;
  /** `x,y x,y …` ready for an SVG `points` attribute. */
  points: string;
  holes: string[];
  /** Where the label goes — inside the room, always. */
  label: Point;
}

export interface LaidOutMark {
  elementId: number;
  kind: 'door' | 'window';
  label: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface PlanLayout {
  width: number;
  height: number;
  rooms: LaidOutRoom[];
  marks: LaidOutMark[];
  /** Drawing units per metre, for the scale bar and for hit testing. */
  perMetre: number;
  scaleBar: { x: number; y: number; length: number; label: string };
}

export interface LayoutOptions {
  /** Drawing width in units. Height follows from the plan's proportions. */
  width?: number;
  padding?: number;
}

/** A round scale-bar length that covers a sensible share of the drawing. */
function barMetres(metresWide: number): number {
  const target = metresWide / 5;
  const steps = [0.5, 1, 2, 5, 10, 20, 50, 100];
  return steps.find((step) => step >= target) ?? 100;
}

export function planLayout(plan: FloorPlan, options: LayoutOptions = {}): PlanLayout {
  const width = options.width ?? 900;
  const padding = options.padding ?? 28;

  const metresWide = Math.max(plan.bounds.maxX - plan.bounds.minX, 0.001);
  const metresTall = Math.max(plan.bounds.maxY - plan.bounds.minY, 0.001);
  const perMetre = (width - 2 * padding) / metresWide;
  // Room for the scale bar below the drawing.
  const height = metresTall * perMetre + 2 * padding + 24;

  // SVG's y grows downwards and a plan's does not, so the drawing is flipped
  // once, here, rather than everywhere a coordinate is used.
  const project = (point: Point): Point => ({
    x: padding + (point.x - plan.bounds.minX) * perMetre,
    y: padding + (plan.bounds.maxY - point.y) * perMetre,
  });

  const toPoints = (points: readonly Point[]) =>
    points
      .map(project)
      .map((point) => `${round2(point.x)},${round2(point.y)}`)
      .join(' ');

  const rooms: LaidOutRoom[] = plan.rooms.map((room) => {
    const middle = centroid(room.outline);
    // An L-shaped room's centroid can fall outside it, and a label in the
    // neighbouring room is worse than none.
    const at = contains(room.outline, middle) ? middle : (insidePoint(room.outline) ?? middle);
    return {
      spaceId: room.spaceId,
      number: room.number,
      name: room.name,
      area: room.area,
      perimeter: room.perimeter,
      points: toPoints(room.outline),
      holes: room.holes.map(toPoints),
      label: project(at),
    };
  });

  const marks: LaidOutMark[] = plan.marks
    .filter(
      (mark) =>
        mark.at.x >= plan.bounds.minX - 1 &&
        mark.at.x <= plan.bounds.maxX + 1 &&
        mark.at.y >= plan.bounds.minY - 1 &&
        mark.at.y <= plan.bounds.maxY + 1,
    )
    .map((mark) => {
      const half = (mark.width ?? 0.9) / 2;
      const dx = Math.cos(mark.angle) * half;
      const dy = Math.sin(mark.angle) * half;
      const a = project({ x: mark.at.x - dx, y: mark.at.y - dy });
      const b = project({ x: mark.at.x + dx, y: mark.at.y + dy });
      return {
        elementId: mark.elementId,
        kind: mark.kind,
        label: mark.label,
        x1: round2(a.x),
        y1: round2(a.y),
        x2: round2(b.x),
        y2: round2(b.y),
      };
    });

  const bar = barMetres(metresWide);
  return {
    width,
    height,
    rooms,
    marks,
    perMetre,
    scaleBar: {
      x: padding,
      y: height - padding / 2,
      length: bar * perMetre,
      label: `${fmt(bar)} m`,
    },
  };
}

/**
 * A point that is certainly inside the polygon.
 *
 * Scans horizontal lines at the vertex heights and takes the middle of the
 * widest span that is inside. Crude, and it does not have to be better: it
 * only runs for the shapes whose centroid already fell outside.
 */
function insidePoint(points: readonly Point[]): Point | null {
  const ys = [...new Set(points.map((point) => point.y))].sort((a, b) => a - b);
  let best: { point: Point; span: number } | null = null;

  for (let i = 0; i < ys.length - 1; i += 1) {
    const y = ((ys[i] as number) + (ys[i + 1] as number)) / 2;
    const crossings: number[] = [];
    for (let j = 0, k = points.length - 1; j < points.length; k = j, j += 1) {
      const a = points[j] as Point;
      const b = points[k] as Point;
      if (a.y > y !== b.y > y) {
        crossings.push(((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x);
      }
    }
    crossings.sort((a, b) => a - b);
    for (let j = 0; j + 1 < crossings.length; j += 2) {
      const left = crossings[j] as number;
      const right = crossings[j + 1] as number;
      if (best === null || right - left > best.span) {
        best = { point: { x: (left + right) / 2, y }, span: right - left };
      }
    }
  }

  return best?.point ?? null;
}

/* ------------------------------------------------------------------ *
 * The exported drawing.
 * ------------------------------------------------------------------ */

export interface SvgPalette {
  background: string;
  room: string;
  roomStroke: string;
  text: string;
  muted: string;
  door: string;
  window: string;
}

const DEFAULT_PALETTE: SvgPalette = {
  background: '#ffffff',
  room: '#eef2f4',
  roomStroke: '#33444c',
  text: '#15202a',
  muted: '#5c6b74',
  door: '#0f766e',
  window: '#2563a8',
};

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * The plan as a standalone SVG file.
 *
 * Plain shapes and plain text, no script and no external reference, so it can
 * be dropped into a report or opened in a browser — and so the single-file
 * build's rule that nothing reaches for the network still holds for what this
 * app writes.
 */
export function planSvg(
  plan: FloorPlan,
  options: LayoutOptions & { palette?: Partial<SvgPalette>; title?: string } = {},
): string {
  const layout = planLayout(plan, options);
  const palette = { ...DEFAULT_PALETTE, ...options.palette };
  const parts: string[] = [];

  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${round2(layout.width)} ${round2(
      layout.height,
    )}" width="${round2(layout.width)}" height="${round2(layout.height)}">`,
  );
  if (options.title) parts.push(`<title>${escapeXml(options.title)}</title>`);
  parts.push(
    `<rect width="${round2(layout.width)}" height="${round2(layout.height)}" fill="${palette.background}"/>`,
  );

  for (const room of layout.rooms) {
    parts.push(
      `<polygon points="${room.points}" fill="${palette.room}" stroke="${palette.roomStroke}" stroke-width="1.5"/>`,
    );
    for (const hole of room.holes) {
      parts.push(
        `<polygon points="${hole}" fill="${palette.background}" stroke="${palette.roomStroke}" stroke-width="1"/>`,
      );
    }
  }

  for (const mark of layout.marks) {
    parts.push(
      `<line x1="${mark.x1}" y1="${mark.y1}" x2="${mark.x2}" y2="${mark.y2}" stroke="${
        mark.kind === 'door' ? palette.door : palette.window
      }" stroke-width="4" stroke-linecap="round"/>`,
    );
  }

  for (const room of layout.rooms) {
    parts.push(
      `<text x="${round2(room.label.x)}" y="${round2(
        room.label.y,
      )}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="12" font-weight="600" fill="${palette.text}">${escapeXml(room.number)}</text>`,
    );
    parts.push(
      `<text x="${round2(room.label.x)}" y="${round2(
        room.label.y + 13,
      )}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="10" fill="${palette.muted}">${escapeXml(room.name)}</text>`,
    );
    parts.push(
      `<text x="${round2(room.label.x)}" y="${round2(
        room.label.y + 25,
      )}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="10" fill="${palette.muted}">${escapeXml(`${fmt(room.area)} m²`)}</text>`,
    );
  }

  const bar = layout.scaleBar;
  parts.push(
    `<line x1="${round2(bar.x)}" y1="${round2(bar.y)}" x2="${round2(
      bar.x + bar.length,
    )}" y2="${round2(bar.y)}" stroke="${palette.text}" stroke-width="2"/>`,
  );
  parts.push(
    `<text x="${round2(bar.x + bar.length + 6)}" y="${round2(
      bar.y + 4,
    )}" font-family="Helvetica, Arial, sans-serif" font-size="10" fill="${palette.muted}">${escapeXml(bar.label)}</text>`,
  );

  parts.push('</svg>');
  return parts.join('\n');
}
