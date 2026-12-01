import { lengthScale } from './extract.js';
import { type ExactValue, exactValue, QUANTITY_MEASURES, readProperty } from './properties.js';
import { typesByObject } from './relations.js';
import { entitiesOfType, num, refs, type SpfModel, str } from './spf.js';

/**
 * The exact number behind a takeoff field, with its measure type.
 *
 * `readElements()` gives `qto:Qto_DoorBaseQuantities.Width` as „0,89" because
 * that is what a list column shows. This answers the same key with
 * `{ value: 0.885, raw: 885, measure: 'IFCLENGTHMEASURE', unit: 'm' }` in a
 * millimetre model, so a check or a sum works on the number the author wrote.
 *
 * Keys are the takeoff's own (`attr:`, `pset:`, `qto:`), so a field picked in
 * a list and a field checked by a rule are the same field. Like the text
 * values, a property on the type object counts and the element's own wins.
 */

/*
 * Positional length attributes that are certain in IFC2x3 and IFC4 — the same
 * entries `TYPE_ATTRIBUTES` in elements.ts marks `length`, with the measure
 * type both schemas declare for them.
 */
const LENGTH_ATTRIBUTES: Record<string, Record<string, { index: number; measure: string }>> = {
  IFCDOOR: {
    OverallHeight: { index: 8, measure: 'IFCPOSITIVELENGTHMEASURE' },
    OverallWidth: { index: 9, measure: 'IFCPOSITIVELENGTHMEASURE' },
  },
  IFCWINDOW: {
    OverallHeight: { index: 8, measure: 'IFCPOSITIVELENGTHMEASURE' },
    OverallWidth: { index: 9, measure: 'IFCPOSITIVELENGTHMEASURE' },
  },
};

/* IfcRelDefinesByProperties: RelatedObjects(4), RelatingPropertyDefinition(5). */
const DEF_RELATED = 4;
const DEF_RELATING = 5;
/* IfcPropertySet: Name(2), HasProperties(4). IfcElementQuantity: Name(2), Quantities(5). */
const SET_NAME = 2;
const PSET_PROPERTIES = 4;
const QSET_QUANTITIES = 5;
/* IfcPhysicalSimpleQuantity: Name(0), …, Value(3). */
const QUANTITY_NAME = 0;
const QUANTITY_VALUE = 3;

/**
 * Exact numbers per object from property sets (single values with a numeric
 * measure) and quantity sets, keyed `pset:Set.Name` / `qto:Set.Name`.
 *
 * Only the object's own sets: the type-object fallback is the job of
 * `exactIndex()`, which knows which type an object has.
 */
export function exactValuesByObject(
  model: SpfModel,
  scale: number = lengthScale(model).scale,
): Map<number, Map<string, ExactValue>> {
  const out = new Map<number, Map<string, ExactValue>>();
  const put = (id: number, key: string, value: ExactValue) => {
    const map = out.get(id) ?? new Map<string, ExactValue>();
    map.set(key, value);
    out.set(id, map);
  };

  for (const relation of entitiesOfType(model, 'IFCRELDEFINESBYPROPERTIES')) {
    const definition = model.entities.get(refs(relation.attributes[DEF_RELATING])[0] ?? -1);
    if (!definition) continue;
    const objects = refs(relation.attributes[DEF_RELATED]);
    const setName = str(definition.attributes[SET_NAME]);

    if (definition.type === 'IFCPROPERTYSET') {
      for (const propertyId of refs(definition.attributes[PSET_PROPERTIES])) {
        const property = model.entities.get(propertyId);
        if (!property) continue;
        const read = readProperty(property, scale);
        if (read?.value.kind !== 'single' || !read.value.exact) continue;
        for (const id of objects) put(id, `pset:${setName}.${read.name}`, read.value.exact);
      }
    } else if (definition.type === 'IFCELEMENTQUANTITY') {
      for (const quantityId of refs(definition.attributes[QSET_QUANTITIES])) {
        const quantity = model.entities.get(quantityId);
        if (!quantity || !QUANTITY_MEASURES[quantity.type]) continue;
        const raw = num(quantity.attributes[QUANTITY_VALUE]);
        if (raw == null) continue;
        const value = exactValue(quantity.type, raw, scale);
        for (const id of objects) {
          put(id, `qto:${setName}.${str(quantity.attributes[QUANTITY_NAME])}`, value);
        }
      }
    }
  }
  return out;
}

export interface ExactIndex {
  /** Factor from the file's length unit to metres that the values were scaled by. */
  scale: number;
  /**
   * The exact value behind a field key, or `null` where the file has no number
   * there. `eig:Set.Name` (IDS's property facet) asks the property set first,
   * then the quantity set of the same name.
   */
  value(id: number, key: string): ExactValue | null;
}

/** Build the lookup once per model; every call after that is a map read. */
export function exactIndex(model: SpfModel, scale?: number): ExactIndex {
  const factor = scale ?? lengthScale(model).scale;
  let values: Map<number, Map<string, ExactValue>> | null = null;
  let types: Map<number, number> | null = null;

  const value = (id: number, key: string): ExactValue | null => {
    if (key.startsWith('eig:')) {
      const rest = key.slice(4);
      return value(id, `pset:${rest}`) ?? value(id, `qto:${rest}`);
    }
    const entity = model.entities.get(id);
    if (!entity) return null;
    if (key.startsWith('attr:')) {
      const attribute = LENGTH_ATTRIBUTES[entity.type]?.[key.slice(5)];
      if (!attribute) return null;
      const raw = num(entity.attributes[attribute.index]);
      return raw == null ? null : exactValue(attribute.measure, raw, factor);
    }
    values ??= exactValuesByObject(model, factor);
    types ??= typesByObject(model);
    const own = values.get(id)?.get(key);
    if (own) return own;
    const typeId = types.get(id);
    return typeId === undefined ? null : (values.get(typeId)?.get(key) ?? null);
  };

  return { scale: factor, value };
}
