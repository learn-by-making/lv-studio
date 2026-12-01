import { refs, type SpfEntity, type SpfModel, type SpfValue, str } from './spf.js';

/**
 * Property values as the file states them: the exact number with its declared
 * measure type, and the property kinds beyond `IfcPropertySingleValue`.
 *
 * The table reads in `elements.ts` format numbers for a column (`fmt()`, two
 * decimals), which is right for a list and wrong for a threshold: a door of
 * 0,885 m reads „0,89", and a check against 0,885 is wrong at exactly the edge
 * it exists for. So the number is kept here as the file wrote it, next to the
 * scaled SI value and the measure type that says what it is.
 *
 * Nothing is inferred from a value's shape. `IFCLENGTHMEASURE(885.)` is a
 * length because the file says so; a plain `IFCREAL(0.885)` is a number and is
 * never scaled; a measure type this table does not know is kept as `other`
 * with its spelling from the file and is never converted.
 */

export type MeasureKind = 'length' | 'area' | 'volume' | 'count' | 'number' | 'other';

interface MeasureInfo {
  /** Proper casing as the IFC specification writes it. */
  label: string;
  kind: MeasureKind;
}

/**
 * Measure types whose meaning is certain and the same in IFC2x3 and IFC4.
 *
 * A type missing here is not guessed into a kind: it is `other`, its value is
 * kept unscaled, and its name is the file's own spelling.
 */
const MEASURES: Record<string, MeasureInfo> = {
  IFCLENGTHMEASURE: { label: 'IfcLengthMeasure', kind: 'length' },
  IFCPOSITIVELENGTHMEASURE: { label: 'IfcPositiveLengthMeasure', kind: 'length' },
  IFCNONNEGATIVELENGTHMEASURE: { label: 'IfcNonNegativeLengthMeasure', kind: 'length' },
  IFCAREAMEASURE: { label: 'IfcAreaMeasure', kind: 'area' },
  IFCVOLUMEMEASURE: { label: 'IfcVolumeMeasure', kind: 'volume' },
  IFCCOUNTMEASURE: { label: 'IfcCountMeasure', kind: 'count' },
  IFCINTEGER: { label: 'IfcInteger', kind: 'number' },
  IFCREAL: { label: 'IfcReal', kind: 'number' },
  IFCNUMERICMEASURE: { label: 'IfcNumericMeasure', kind: 'number' },
  IFCRATIOMEASURE: { label: 'IfcRatioMeasure', kind: 'number' },
  IFCPOSITIVERATIOMEASURE: { label: 'IfcPositiveRatioMeasure', kind: 'number' },
  IFCNORMALISEDRATIOMEASURE: { label: 'IfcNormalisedRatioMeasure', kind: 'number' },
};

/** Quantity entities and what they measure. */
export const QUANTITY_MEASURES: Record<string, MeasureInfo> = {
  IFCQUANTITYLENGTH: { label: 'IfcQuantityLength', kind: 'length' },
  IFCQUANTITYAREA: { label: 'IfcQuantityArea', kind: 'area' },
  IFCQUANTITYVOLUME: { label: 'IfcQuantityVolume', kind: 'volume' },
  IFCQUANTITYCOUNT: { label: 'IfcQuantityCount', kind: 'count' },
  IFCQUANTITYWEIGHT: { label: 'IfcQuantityWeight', kind: 'other' },
  IFCQUANTITYTIME: { label: 'IfcQuantityTime', kind: 'other' },
};

export interface ExactValue {
  /** In metres, m², m³ for lengths, areas and volumes; otherwise as written. */
  value: number;
  /** The number exactly as the file wrote it, in the file's unit. */
  raw: number;
  /** The measure type as the file writes it: `IFCLENGTHMEASURE`. */
  measure: string;
  /** `IfcLengthMeasure` — or the file's spelling when the type is not in the table. */
  measureLabel: string;
  kind: MeasureKind;
  /** `m`, `m²`, `m³` once scaled; `null` where no unit is certain. */
  unit: 'm' | 'm²' | 'm³' | null;
}

function factorOf(kind: MeasureKind, scale: number): number {
  if (kind === 'length') return scale;
  if (kind === 'area') return scale * scale;
  if (kind === 'volume') return scale ** 3;
  return 1;
}

function unitOf(kind: MeasureKind): ExactValue['unit'] {
  if (kind === 'length') return 'm';
  if (kind === 'area') return 'm²';
  if (kind === 'volume') return 'm³';
  return null;
}

/** An exact value from a measure type and a raw number. */
export function exactValue(measure: string, raw: number, scale: number): ExactValue {
  const type = measure.toUpperCase();
  const info = MEASURES[type] ?? QUANTITY_MEASURES[type];
  const kind = info?.kind ?? 'other';
  return {
    value: raw * factorOf(kind, scale),
    raw,
    measure: type,
    measureLabel: info?.label ?? type,
    kind,
    unit: unitOf(kind),
  };
}

/** `IFCLENGTHMEASURE(0.885)` → its exact value; anything not a typed number → `null`. */
export function exactOfTyped(value: SpfValue | undefined, scale: number): ExactValue | null {
  if (value?.kind !== 'typed') return null;
  const inner = value.items[0];
  if (inner?.kind !== 'number') return null;
  return exactValue(value.type, inner.value, scale);
}

/**
 * A property value as text, for tables and criteria.
 *
 * `IFCBOOLEAN(.F.)` reaches `str()` as „F", which in a column headed
 * „IsExternal" reads as a code nobody knows. Writing it as „nein" is a
 * formatting decision like „2,10" for 2.1 — the value is unchanged, only its
 * notation is. `.U.` is IFC's „unknown" and stays visible as such.
 */
export function propertyText(value: SpfValue | undefined): string {
  if (value?.kind === 'typed' && (value.type === 'IFCBOOLEAN' || value.type === 'IFCLOGICAL')) {
    const flag = str(value.items[0]).toUpperCase();
    if (flag === 'T') return 'ja';
    if (flag === 'F') return 'nein';
    if (flag === 'U') return 'unbekannt';
  }
  return str(value);
}

export interface BoundValue {
  text: string;
  exact: ExactValue | null;
}

/** What a property holds, by the property's own kind. */
export type PropertyValue =
  | { kind: 'single'; text: string; exact: ExactValue | null }
  | { kind: 'enumerated'; text: string; values: string[] }
  | { kind: 'list'; text: string; values: string[]; exact: (ExactValue | null)[] }
  | {
      kind: 'bounded';
      text: string;
      lower: BoundValue | null;
      upper: BoundValue | null;
      /** IFC4 only. */
      setPoint: BoundValue | null;
    }
  /** A property kind this reader does not read. Reported, never guessed. */
  | { kind: 'unread'; type: string; reason: string };

/** Separator between several values of one property, as for materials. */
const JOIN = ' / ';

/*
 * Attribute positions, identical in IFC2x3 and IFC4:
 * IfcPropertySingleValue      Name, Description, NominalValue, Unit
 * IfcPropertyEnumeratedValue  Name, Description, EnumerationValues, EnumerationReference
 * IfcPropertyListValue        Name, Description, ListValues, Unit
 * IfcPropertyBoundedValue     Name, Description, UpperBoundValue, LowerBoundValue, Unit
 *                             (+ SetPointValue in IFC4)
 */
const NAME = 0;
const VALUE = 2;
const BOUND_UPPER = 2;
const BOUND_LOWER = 3;
const BOUND_SET_POINT = 5;

const UNREAD_REASON: Record<string, string> = {
  IFCPROPERTYTABLEVALUE: 'Tabellenwert (IfcPropertyTableValue) wird nicht gelesen',
  IFCPROPERTYREFERENCEVALUE:
    'Verweis auf ein Objekt (IfcPropertyReferenceValue) wird nicht gelesen',
  IFCCOMPLEXPROPERTY: 'Zusammengesetzte Eigenschaft (IfcComplexProperty) wird nicht gelesen',
};

function items(value: SpfValue | undefined): SpfValue[] {
  if (!value) return [];
  if (value.kind === 'list') return value.items;
  if (value.kind === 'null') return [];
  return [value];
}

function bound(value: SpfValue | undefined, scale: number): BoundValue | null {
  if (!value || value.kind === 'null') return null;
  const text = propertyText(value).trim();
  if (text === '') return null;
  return { text, exact: exactOfTyped(value, scale) };
}

/**
 * One property entity, read by its kind.
 *
 * Returns `null` for an entity that is not a property at all. A property kind
 * that exists but is not read here comes back as `unread` with its reason, so
 * the caller can say „nicht gelesen" instead of leaving a silent gap.
 */
export function readProperty(
  property: SpfEntity,
  scale: number,
): { name: string; value: PropertyValue } | null {
  if (!property.type.startsWith('IFCPROPERTY') && property.type !== 'IFCCOMPLEXPROPERTY') {
    return null;
  }
  const name = str(property.attributes[NAME]);

  if (property.type === 'IFCPROPERTYSINGLEVALUE') {
    const raw = property.attributes[VALUE];
    return {
      name,
      value: { kind: 'single', text: propertyText(raw), exact: exactOfTyped(raw, scale) },
    };
  }

  if (property.type === 'IFCPROPERTYENUMERATEDVALUE') {
    const values = items(property.attributes[VALUE])
      .map((item) => propertyText(item).trim())
      .filter((text) => text !== '');
    return { name, value: { kind: 'enumerated', text: values.join(JOIN), values } };
  }

  if (property.type === 'IFCPROPERTYLISTVALUE') {
    const raw = items(property.attributes[VALUE]);
    const values = raw.map((item) => propertyText(item).trim());
    const kept = values.filter((text) => text !== '');
    return {
      name,
      value: {
        kind: 'list',
        text: kept.join(JOIN),
        values: kept,
        exact: raw
          .filter((_, index) => values[index] !== '')
          .map((item) => exactOfTyped(item, scale)),
      },
    };
  }

  if (property.type === 'IFCPROPERTYBOUNDEDVALUE') {
    const lower = bound(property.attributes[BOUND_LOWER], scale);
    const upper = bound(property.attributes[BOUND_UPPER], scale);
    const setPoint = bound(property.attributes[BOUND_SET_POINT], scale);
    const range =
      lower && upper
        ? `${lower.text} bis ${upper.text}`
        : lower
          ? `mindestens ${lower.text}`
          : upper
            ? `höchstens ${upper.text}`
            : '';
    const text = setPoint
      ? range === ''
        ? `Sollwert ${setPoint.text}`
        : `${range}, Sollwert ${setPoint.text}`
      : range;
    return { name, value: { kind: 'bounded', text, lower, upper, setPoint } };
  }

  return {
    name,
    value: {
      kind: 'unread',
      type: property.type,
      reason: UNREAD_REASON[property.type] ?? `Eigenschaftsart ${property.type} wird nicht gelesen`,
    },
  };
}

/** One property this reader could not read, with where it sits. */
export interface UnreadProperty {
  /** `Set.Name` as it would have been keyed. */
  key: string;
  type: string;
  reason: string;
  /** Objects the set is assigned to. */
  objects: number[];
}

/* IfcPropertySet: Name(2), HasProperties(4). */
const PSET_NAME = 2;
const PSET_PROPERTIES = 4;
/* IfcRelDefinesByProperties: RelatedObjects(4), RelatingPropertyDefinition(5). */
const DEF_RELATED = 4;
const DEF_RELATING = 5;

/**
 * Every property of every object, read by kind, keyed `Set.Name`.
 *
 * The structured counterpart of the text map `definitionsByObject()` builds:
 * same sets, same keys, but each value says which kind it is and carries its
 * exact numbers. `unread` lists what could not be read, per property.
 */
export function propertyValues(
  model: SpfModel,
  scale: number,
): { values: Map<number, Map<string, PropertyValue>>; unread: UnreadProperty[] } {
  const values = new Map<number, Map<string, PropertyValue>>();
  const unread: UnreadProperty[] = [];
  // Only sets assigned through IfcRelDefinesByProperties, the same ones the
  // text map reads. A type object's own HasPropertySets are read by neither
  // (open, see decision 0024), so the two maps cannot disagree.
  const definitions = propertySetsByRelation(model);

  for (const { setId, objects } of definitions) {
    const set = model.entities.get(setId);
    if (set?.type !== 'IFCPROPERTYSET') continue;
    const setName = str(set.attributes[PSET_NAME]);
    for (const propertyId of refs(set.attributes[PSET_PROPERTIES])) {
      const property = model.entities.get(propertyId);
      if (!property) continue;
      const read = readProperty(property, scale);
      if (!read || read.name === '') continue;
      const key = `${setName}.${read.name}`;
      if (read.value.kind === 'unread') {
        unread.push({ key, type: read.value.type, reason: read.value.reason, objects });
        continue;
      }
      for (const objectId of objects) {
        const map = values.get(objectId) ?? new Map<string, PropertyValue>();
        map.set(key, read.value);
        values.set(objectId, map);
      }
    }
  }
  return { values, unread };
}

function propertySetsByRelation(model: SpfModel): { setId: number; objects: number[] }[] {
  const out: { setId: number; objects: number[] }[] = [];
  for (const id of model.byType.get('IFCRELDEFINESBYPROPERTIES') ?? []) {
    const relation = model.entities.get(id);
    if (!relation) continue;
    const setId = refs(relation.attributes[DEF_RELATING])[0];
    if (setId === undefined) continue;
    out.push({ setId, objects: refs(relation.attributes[DEF_RELATED]) });
  }
  return out;
}
