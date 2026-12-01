import {
  type ElementRead,
  entitiesOfType,
  GLOBAL_ID,
  hasInvalidGlobalId,
  lengthScale,
  NOT_AN_OBJECT,
  num,
  parseSpf,
  readElements,
  refs,
  type SpfEntity,
  type SpfModel,
  str,
  typeLabel,
} from '@lv-studio/bim';
import {
  boxPrism,
  NON_VOLUME_ITEMS,
  type Prism,
  placementChain,
  type Read,
  readItem,
} from './geometry.js';
import { tidy } from './math.js';

/**
 * The scene: every product of a model, each either drawn exactly or listed
 * with the reason it is not.
 *
 * The scene is the only place geometry is read. The plan, the axonometry, the
 * selection and the statistics all work on it, so „what is shown" and „what is
 * counted as shown" can never disagree.
 */

export type ElementStatus = 'exakt' | 'nicht-exakt' | 'ohne-geometrie';

export interface SceneElement {
  /**
   * Stable key for hit-testing and selection: the GlobalId; `GlobalId@#step`
   * when two products share one; `#step` when there is none. Never contains `/`.
   */
  key: string;
  stepId: number;
  globalId: string;
  /** Upper case, as the file writes it: `IFCWALL`. */
  ifcClass: string;
  /** `IfcWall`. */
  classLabel: string;
  name: string;
  /** From `ctx:geschoss` of modules/bim — the same answer the takeoff gives. */
  storey: string;
  kind: 'raum' | 'bauteil';
  status: ElementStatus;
  /** Why it is not drawn exactly; `''` when it is. */
  reason: string;
  /** The exact body; empty unless `status === 'exakt'`. */
  prisms: Prism[];
  /**
   * The file's own `IfcBoundingBox`, only for an element that is not exact,
   * and only to be drawn labelled as „Hüllquader aus der Datei".
   */
  box: Prism | null;
}

export interface StoreyLevel {
  stepId: number;
  name: string;
  /** World z of the storey in m, or `null` when neither placement nor attribute says. */
  elevation: number | null;
  /** `platzierung` (where its elements actually sit) before `attribut` (`Elevation`). */
  source: 'platzierung' | 'attribut' | null;
  /** Set when the placement and the `Elevation` attribute disagree. */
  hint: string;
}

export interface Scene {
  schema: string;
  /** Factor from the file's length unit to metres. */
  unit: number;
  elements: SceneElement[];
  byKey: Map<string, SceneElement>;
  /** GlobalId → keys; more than one when the file reuses a GlobalId. */
  byGlobalId: Map<string, string[]>;
  /** The takeoff's reading of every element, for the selection (modules/bim). */
  reads: Map<number, ElementRead>;
  storeys: StoreyLevel[];
}

/** Entity types with a product's shape that are not things to draw. */
const NOT_DRAWN = new Set([
  'IFCPROJECT',
  'IFCOPENINGELEMENT',
  'IFCOPENINGSTANDARDCASE',
  'IFCVIRTUALELEMENT',
  'IFCANNOTATION',
  'IFCGRID',
  // IfcObject subtypes whose attributes 5 and 6 may both be `$` without being
  // a placement and a shape: processes, controls, actors.
  'IFCTASK',
  'IFCPROCEDURE',
  'IFCEVENT',
  'IFCPROCESS',
  'IFCWORKPLAN',
  'IFCWORKSCHEDULE',
  'IFCCOSTITEM',
  'IFCCOSTSCHEDULE',
  'IFCACTOR',
  'IFCOCCUPANT',
  'IFCPERMIT',
  'IFCACTIONREQUEST',
  'IFCPROJECTORDER',
  'IFCWORKCALENDAR',
]);

/** Spatial containers: listed only when they carry a shape of their own. */
const CONTAINERS = new Set(['IFCSITE', 'IFCBUILDING', 'IFCBUILDINGSTOREY']);

const PLACEMENT_TYPES = new Set(['IFCLOCALPLACEMENT', 'IFCGRIDPLACEMENT', 'IFCLINEARPLACEMENT']);

/**
 * An `IfcProduct` without a schema: an `IfcRoot` (GlobalId first) whose
 * attribute 5 is a placement or `$` and attribute 6 a product shape or `$` —
 * ObjectPlacement and Representation sit at those indices in IFC2x3 and IFC4.
 */
function isProduct(model: SpfModel, entity: SpfEntity): boolean {
  if (NOT_AN_OBJECT.some((prefix) => entity.type.startsWith(prefix))) return false;
  if (NOT_DRAWN.has(entity.type) || /(TYPE|STYLE)$/.test(entity.type)) return false;
  if (!(GLOBAL_ID.test(str(entity.attributes[0])) || hasInvalidGlobalId(entity))) return false;
  if (entity.attributes.length < 7) return false;
  const placement = entity.attributes[5];
  const shape = entity.attributes[6];
  const placementOk =
    placement?.kind === 'null' ||
    (placement?.kind === 'ref' &&
      PLACEMENT_TYPES.has(model.entities.get(placement.id)?.type ?? ''));
  const shapeOk =
    shape?.kind === 'null' ||
    (shape?.kind === 'ref' && model.entities.get(shape.id)?.type === 'IFCPRODUCTDEFINITIONSHAPE');
  if (!placementOk || !shapeOk) return false;
  if (CONTAINERS.has(entity.type) && shape?.kind !== 'ref') return false;
  return true;
}

function countBy(model: SpfModel, type: string, relating: number, related: number) {
  const out = new Map<number, number>();
  for (const relation of entitiesOfType(model, type)) {
    const owner = refs(relation.attributes[relating])[0];
    if (owner === undefined) continue;
    out.set(owner, (out.get(owner) ?? 0) + refs(relation.attributes[related]).length);
  }
  return out;
}

interface Shape {
  body: number[];
  box: number | null;
}

/** The items of the `Body` representation, and the file's `IfcBoundingBox` if any. */
function shapeOf(model: SpfModel, shapeId: number): Shape {
  const shape = model.entities.get(shapeId);
  const representations = refs(shape?.attributes[2])
    .map((id) => model.entities.get(id))
    .filter((rep): rep is SpfEntity => rep?.type === 'IFCSHAPEREPRESENTATION');

  let box: number | null = null;
  for (const rep of representations) {
    for (const id of refs(rep.attributes[3])) {
      if (box === null && model.entities.get(id)?.type === 'IFCBOUNDINGBOX') box = id;
    }
  }

  const volumeItems = (rep: SpfEntity) =>
    refs(rep.attributes[3]).filter((id) => {
      const type = model.entities.get(id)?.type ?? '';
      return type !== 'IFCBOUNDINGBOX' && !NON_VOLUME_ITEMS.has(type);
    });

  // `Body` is the representation that is the thing. Without one, an
  // unnamed representation with volume items is read as the body — an
  // `Axis`, `FootPrint` or `Box` representation never is.
  let body = representations.filter((rep) => str(rep.attributes[1]) === 'Body');
  if (body.length === 0) {
    body = representations.filter(
      (rep) => str(rep.attributes[1]) === '' && volumeItems(rep).length > 0,
    );
  }
  return { body: body.flatMap(volumeItems), box };
}

function readStoreys(model: SpfModel, unit: number): StoreyLevel[] {
  return entitiesOfType(model, 'IFCBUILDINGSTOREY')
    .map((storey): StoreyLevel => {
      const name = (str(storey.attributes[2]) || str(storey.attributes[7])).trim();
      // Elevation is attribute 9 in IFC2x3 and IFC4.
      const attribute = num(storey.attributes[9]);
      const fromAttribute = attribute == null ? null : tidy(attribute * unit);
      const placementId = refs(storey.attributes[5])[0];
      const placed = placementId === undefined ? null : placementChain(model, placementId, unit);
      if (placed?.ok) {
        const z = tidy(placed.value.t.z);
        const hint =
          fromAttribute != null && Math.abs(fromAttribute - z) > 0.001
            ? `Elevation ${fromAttribute} m weicht von der Platzierung ${z} m ab`
            : '';
        return { stepId: storey.id, name, elevation: z, source: 'platzierung', hint };
      }
      if (fromAttribute != null) {
        return {
          stepId: storey.id,
          name,
          elevation: fromAttribute,
          source: 'attribut',
          hint: placed ? `Platzierung nicht lesbar (${placed.reason})` : '',
        };
      }
      return { stepId: storey.id, name, elevation: null, source: null, hint: 'keine Höhe' };
    })
    .sort((a, b) => (a.elevation ?? 0) - (b.elevation ?? 0) || a.name.localeCompare(b.name, 'de'));
}

/** Build the scene from a parsed model. */
export function buildScene(model: SpfModel, options: { unit?: number } = {}): Scene {
  const unit = options.unit ?? lengthScale(model).scale;
  const products: SpfEntity[] = [];
  for (const entity of model.entities.values()) {
    if (isProduct(model, entity)) products.push(entity);
  }

  const reads = new Map<number, ElementRead>();
  for (const type of new Set(products.map((p) => p.type))) {
    for (const read of readElements(model, type, unit)) reads.set(read.id, read);
  }

  const globalCount = new Map<string, number>();
  for (const p of products) {
    const gid = str(p.attributes[0]);
    globalCount.set(gid, (globalCount.get(gid) ?? 0) + 1);
  }

  const voids = countBy(model, 'IFCRELVOIDSELEMENT', 4, 5);
  const parts = countBy(model, 'IFCRELAGGREGATES', 4, 5);

  const elements: SceneElement[] = products.map((entity) => {
    const globalId = str(entity.attributes[0]);
    const key =
      globalId === ''
        ? `#${entity.id}`
        : (globalCount.get(globalId) ?? 0) > 1
          ? `${globalId}@#${entity.id}`
          : globalId;
    const read = reads.get(entity.id);
    const base = {
      key,
      stepId: entity.id,
      globalId,
      ifcClass: entity.type,
      classLabel: typeLabel(entity.type),
      name: str(entity.attributes[2]).trim(),
      storey: read?.values.get('ctx:geschoss') ?? '',
      kind: entity.type === 'IFCSPACE' ? ('raum' as const) : ('bauteil' as const),
    };
    const result = readGeometry(
      model,
      entity,
      key,
      unit,
      voids.get(entity.id) ?? 0,
      parts.get(entity.id) ?? 0,
    );
    return { ...base, ...result };
  });

  const byKey = new Map(elements.map((e) => [e.key, e]));
  const byGlobalId = new Map<string, string[]>();
  for (const e of elements) {
    if (e.globalId === '') continue;
    byGlobalId.set(e.globalId, [...(byGlobalId.get(e.globalId) ?? []), e.key]);
  }

  return {
    schema: model.schema,
    unit,
    elements,
    byKey,
    byGlobalId,
    reads,
    storeys: readStoreys(model, unit),
  };
}

/** Convenience: parse and build in one step. */
export function sceneFromIfc(text: string): Scene {
  return buildScene(parseSpf(text));
}

function readGeometry(
  model: SpfModel,
  entity: SpfEntity,
  key: string,
  unit: number,
  voidCount: number,
  partCount: number,
): Pick<SceneElement, 'status' | 'reason' | 'prisms' | 'box'> {
  const none = (reason: string) => ({
    status: 'ohne-geometrie' as const,
    reason,
    prisms: [],
    box: null,
  });
  const shapeId = refs(entity.attributes[6])[0];
  if (shapeId === undefined) {
    return none(
      partCount > 0
        ? `keine eigene Geometrie – sie liegt in ${partCount} Teil(en) (IfcRelAggregates)`
        : 'keine Geometrie am Objekt',
    );
  }

  const placementId = refs(entity.attributes[5])[0];
  if (placementId === undefined) {
    return { status: 'nicht-exakt', reason: 'Geometrie ohne Platzierung', prisms: [], box: null };
  }
  const placement = placementChain(model, placementId, unit);
  if (!placement.ok) {
    return {
      status: 'nicht-exakt',
      reason: `Platzierung: ${placement.reason}`,
      prisms: [],
      box: null,
    };
  }

  const shape = shapeOf(model, shapeId);
  const labelledBox = (): Prism | null => {
    if (shape.box === null) return null;
    const box = boxPrism(model, shape.box, placement.value, key, unit);
    return box.ok ? box.value : null;
  };
  const notExact = (reason: string) => ({
    status: 'nicht-exakt' as const,
    reason,
    prisms: [],
    box: labelledBox(),
  });

  if (shape.body.length === 0) {
    return shape.box !== null
      ? notExact('keine Körperdarstellung (Body), nur ein Hüllquader')
      : none('keine Körperdarstellung (Body)');
  }

  const ctx = { model, unit, key, counter: { n: 0 } };
  const prisms: Prism[] = [];
  for (const itemId of shape.body) {
    const read: Read<Prism[]> = readItem(ctx, itemId, placement.value);
    // One unreadable item makes the whole element not exact: half a column
    // drawn as if it were the column is the subtly wrong drawing.
    if (!read.ok) return notExact(read.reason);
    prisms.push(...read.value);
  }

  if (voidCount > 0) {
    return notExact(
      `${voidCount} Öffnung(en) (IfcRelVoidsElement) – der Abzug wird nicht berechnet, der Körper ohne Abzug wäre eine andere Form`,
    );
  }

  return { status: 'exakt', reason: '', prisms, box: null };
}

/* -------------------------------------------------------------- statistics */

export interface ClassStatistics {
  ifcClass: string;
  label: string;
  total: number;
  exact: number;
  notExact: number;
  /** Of `nichtExakt`: how many have a labelled bounding box from the file. */
  withBoundingBox: number;
  noGeometry: number;
}

export interface SceneStatistics {
  rows: ClassStatistics[];
  total: ClassStatistics;
  /** „310 von 340 Objekten exakt dargestellt · …" — for the view's status line. */
  sentence: string;
  /** Reasons with counts, most common first. */
  reasons: { reason: string; count: number }[];
}

/** Counts per class; restricted to `keys` when given (e.g. what the filter shows). */
export function sceneStatistics(scene: Scene, keys?: Iterable<string>): SceneStatistics {
  const wanted = keys === undefined ? null : new Set(keys);
  const rows = new Map<string, ClassStatistics>();
  const reasons = new Map<string, number>();
  const blank = (ifcClass: string, label: string): ClassStatistics => ({
    ifcClass,
    label,
    total: 0,
    exact: 0,
    notExact: 0,
    withBoundingBox: 0,
    noGeometry: 0,
  });
  const total = blank('', 'Alle');

  for (const e of scene.elements) {
    if (wanted && !wanted.has(e.key)) continue;
    const row = rows.get(e.ifcClass) ?? blank(e.ifcClass, e.classLabel);
    rows.set(e.ifcClass, row);
    for (const r of [row, total]) {
      r.total += 1;
      if (e.status === 'exakt') r.exact += 1;
      else if (e.status === 'nicht-exakt') {
        r.notExact += 1;
        if (e.box) r.withBoundingBox += 1;
      } else r.noGeometry += 1;
    }
    if (e.reason !== '') reasons.set(e.reason, (reasons.get(e.reason) ?? 0) + 1);
  }

  const parts = [`${total.exact} von ${total.total} Objekten exakt dargestellt`];
  if (total.notExact > 0) {
    parts.push(
      `${total.notExact} nicht exakt darstellbar${
        total.withBoundingBox > 0 ? ` (${total.withBoundingBox} als Hüllquader aus der Datei)` : ''
      }`,
    );
  }
  if (total.noGeometry > 0) parts.push(`${total.noGeometry} ohne Geometrie`);

  return {
    rows: [...rows.values()].sort(
      (a, b) => b.total - a.total || a.label.localeCompare(b.label, 'de'),
    ),
    total,
    sentence: parts.join(' · '),
    reasons: [...reasons.entries()]
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason, 'de')),
  };
}
