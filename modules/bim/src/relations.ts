import { entitiesOfType, refs, type SpfEntity, type SpfModel, str } from './spf.js';

/**
 * What an object is related to: its type object, its classifications, the
 * spatial structure it sits in, and whether its GlobalId is one.
 *
 * Each answer is read from a relation entity whose attribute positions are the
 * same in IFC2x3 and IFC4 (written next to each constant). Nothing is read from
 * a name: an element in a storey called „EG" is in a storey because an
 * `IfcRelContainedInSpatialStructure` says so, not because of the word.
 */

/* IfcRelDefinesByType: RelatedObjects(4), RelatingType(5). */
const BYTYPE_RELATED = 4;
const BYTYPE_RELATING = 5;

/** The `IfcTypeObject` each object is defined by, from `IfcRelDefinesByType`. */
export function typesByObject(model: SpfModel): Map<number, number> {
  const out = new Map<number, number>();
  for (const relation of entitiesOfType(model, 'IFCRELDEFINESBYTYPE')) {
    const typeId = refs(relation.attributes[BYTYPE_RELATING])[0];
    if (typeId === undefined) continue;
    for (const objectId of refs(relation.attributes[BYTYPE_RELATED])) out.set(objectId, typeId);
  }
  return out;
}

/* ------------------------------------------------------------ classification */

/* IfcRelAssociatesClassification: RelatedObjects(4), RelatingClassification(5). */
const CLASS_RELATED = 4;
const CLASS_RELATING = 5;
/*
 * IfcClassificationReference: Location(0), Identification(1) — `ItemReference`
 * in IFC2x3, same position — Name(2), ReferencedSource(3).
 * IfcClassification: Source(0), Edition(1), EditionDate(2), Name(3).
 */
const REF_LOCATION = 0;
const REF_IDENTIFICATION = 1;
const REF_NAME = 2;
const REF_SOURCE = 3;
const SYSTEM_SOURCE = 0;
const SYSTEM_EDITION = 1;
const SYSTEM_NAME = 3;

export interface ClassificationReference {
  /** Name of the `IfcClassification` the reference belongs to; `''` when the file does not say. */
  system: string;
  /** `IfcClassification.Source` (publisher), `''` when absent. */
  systemSource: string;
  /** `IfcClassification.Edition`, `''` when absent. */
  edition: string;
  /** `Identification` (IFC4) / `ItemReference` (IFC2x3). */
  identification: string;
  name: string;
  /** `Location` of the reference (a URI in IFC4), `''` when absent. */
  location: string;
  /** On the element itself, or inherited from its type object. */
  from: 'element' | 'type';
}

interface SystemRead {
  system: string;
  systemSource: string;
  edition: string;
}

const NO_SYSTEM: SystemRead = { system: '', systemSource: '', edition: '' };

/**
 * The classification system a reference belongs to.
 *
 * `ReferencedSource` is the `IfcClassification` itself or, in IFC4, a parent
 * reference — walked up until the classification is reached.
 */
function systemOf(model: SpfModel, id: number | undefined, seen: Set<number>): SystemRead {
  if (id === undefined || seen.has(id)) return NO_SYSTEM;
  seen.add(id);
  const entity = model.entities.get(id);
  if (!entity) return NO_SYSTEM;
  if (entity.type === 'IFCCLASSIFICATION') return systemRead(entity);
  if (entity.type === 'IFCCLASSIFICATIONREFERENCE') {
    return systemOf(model, refs(entity.attributes[REF_SOURCE])[0], seen);
  }
  return NO_SYSTEM;
}

function systemRead(entity: SpfEntity): SystemRead {
  return {
    system: str(entity.attributes[SYSTEM_NAME]).trim(),
    systemSource: str(entity.attributes[SYSTEM_SOURCE]).trim(),
    edition: str(entity.attributes[SYSTEM_EDITION]).trim(),
  };
}

/** Classifications assigned directly to each object, without the type's. */
export function classificationsByObject(
  model: SpfModel,
): Map<number, Omit<ClassificationReference, 'from'>[]> {
  const out = new Map<number, Omit<ClassificationReference, 'from'>[]>();
  for (const relation of entitiesOfType(model, 'IFCRELASSOCIATESCLASSIFICATION')) {
    const target = model.entities.get(refs(relation.attributes[CLASS_RELATING])[0] ?? -1);
    if (!target) continue;
    let entry: Omit<ClassificationReference, 'from'> | null = null;
    if (target.type === 'IFCCLASSIFICATIONREFERENCE') {
      entry = {
        ...systemOf(model, refs(target.attributes[REF_SOURCE])[0], new Set()),
        identification: str(target.attributes[REF_IDENTIFICATION]).trim(),
        name: str(target.attributes[REF_NAME]).trim(),
        location: str(target.attributes[REF_LOCATION]).trim(),
      };
    } else if (target.type === 'IFCCLASSIFICATION') {
      // IFC4 allows associating the system itself: a system, no item.
      entry = { ...systemRead(target), identification: '', name: '', location: '' };
    }
    if (!entry) continue;
    for (const id of refs(relation.attributes[CLASS_RELATED])) {
      out.set(id, [...(out.get(id) ?? []), entry]);
    }
  }
  return out;
}

/**
 * A lookup for every object's classifications: its own first, then the ones
 * of its type object, each saying where it came from.
 */
export function classificationIndex(
  model: SpfModel,
  types: Map<number, number> = typesByObject(model),
): (id: number) => ClassificationReference[] {
  const direct = classificationsByObject(model);
  return (id) => {
    const own = (direct.get(id) ?? []).map((entry) => ({ ...entry, from: 'element' as const }));
    const typeId = types.get(id);
    const inherited =
      typeId === undefined
        ? []
        : (direct.get(typeId) ?? []).map((entry) => ({ ...entry, from: 'type' as const }));
    return [...own, ...inherited];
  };
}

/* --------------------------------------------------------------- containment */

/* IfcRelContainedInSpatialStructure: RelatedElements(4), RelatingStructure(5). */
const CONTAINED_ELEMENTS = 4;
const CONTAINED_STRUCTURE = 5;
/* IfcRelAggregates: RelatingObject(4), RelatedObjects(5). */
const AGG_RELATING = 4;
const AGG_RELATED = 5;
const NAME = 2;
const LONG_NAME = 7;

export type ContainmentKind = 'storey' | 'building' | 'site' | 'space' | 'other';

const KIND_OF: Record<string, ContainmentKind> = {
  IFCBUILDINGSTOREY: 'storey',
  IFCBUILDING: 'building',
  IFCSITE: 'site',
  IFCSPACE: 'space',
};

function isSpatial(type: string): boolean {
  return KIND_OF[type] !== undefined;
}

export interface Containment {
  kind: ContainmentKind;
  /** The spatial structure element it sits in. */
  structureId: number;
  /** Upper case, as the file writes it. */
  structureType: string;
  /** The structure's `Name`, `''` when it has none. */
  structureName: string;
  /**
   * The storey this answer lands on: the structure itself when it is a storey,
   * the storey a space is aggregated in, else `''`. Named `Name` or `LongName`.
   */
  storey: string;
  /** The id of that storey, `null` when the answer does not land on one. */
  storeyId: number | null;
  /** `contained` (IfcRelContainedInSpatialStructure), `aggregated` (a spatial
   *  element nested in another), `part` (a part of an element, e.g. a flight in
   *  a stair, sitting where its whole sits). */
  via: 'contained' | 'aggregated' | 'part';
}

/**
 * Where each object sits in the spatial structure: storey, building, site,
 * space — or nowhere, which is the absence of an entry.
 *
 * Elements are *contained*; spatial elements are *aggregated* into each other;
 * a part aggregated into a non-spatial whole sits where the whole sits. An
 * element aggregated directly into a storey is not containment in IFC and is
 * not read as such.
 */
export function containmentByObject(model: SpfModel): Map<number, Containment> {
  const direct = new Map<number, { structureId: number; via: Containment['via'] }>();
  const parentOf = new Map<number, number>();

  for (const relation of entitiesOfType(model, 'IFCRELCONTAINEDINSPATIALSTRUCTURE')) {
    const structureId = refs(relation.attributes[CONTAINED_STRUCTURE])[0];
    if (structureId === undefined || !model.entities.has(structureId)) continue;
    for (const id of refs(relation.attributes[CONTAINED_ELEMENTS])) {
      direct.set(id, { structureId, via: 'contained' });
    }
  }
  for (const relation of entitiesOfType(model, 'IFCRELAGGREGATES')) {
    const parentId = refs(relation.attributes[AGG_RELATING])[0];
    if (parentId === undefined) continue;
    const parent = model.entities.get(parentId);
    if (!parent) continue;
    for (const child of refs(relation.attributes[AGG_RELATED])) {
      const childEntity = model.entities.get(child);
      if (!childEntity) continue;
      if (isSpatial(parent.type) && isSpatial(childEntity.type)) {
        if (!direct.has(child)) direct.set(child, { structureId: parentId, via: 'aggregated' });
      } else if (!isSpatial(parent.type) && !isSpatial(childEntity.type)) {
        parentOf.set(child, parentId);
      }
    }
  }

  const storeyName = (entity: SpfEntity) =>
    (str(entity.attributes[NAME]) || str(entity.attributes[LONG_NAME])).trim();

  const answer = (id: number, seen: Set<number>): Containment | null => {
    const own = direct.get(id);
    if (own) {
      const structure = model.entities.get(own.structureId) as SpfEntity;
      const kind = KIND_OF[structure.type] ?? 'other';
      let storey = '';
      let storeyId: number | null = null;
      if (kind === 'storey') {
        storey = storeyName(structure);
        storeyId = structure.id;
      } else if (kind === 'space' && !seen.has(structure.id)) {
        seen.add(structure.id);
        const above = answer(structure.id, seen);
        if (above?.kind === 'storey') {
          storey = above.storey;
          storeyId = above.storeyId;
        }
      }
      return {
        kind,
        structureId: structure.id,
        structureType: structure.type,
        structureName: str(structure.attributes[NAME]).trim(),
        storey,
        storeyId,
        via: own.via,
      };
    }
    const whole = parentOf.get(id);
    if (whole === undefined || seen.has(whole)) return null;
    seen.add(whole);
    const inherited = answer(whole, seen);
    return inherited ? { ...inherited, via: 'part' } : null;
  };

  const out = new Map<number, Containment>();
  const candidates = new Set([...direct.keys(), ...parentOf.keys()]);
  for (const id of candidates) {
    const found = answer(id, new Set([id]));
    if (found) out.set(id, found);
  }
  return out;
}

/* ----------------------------------------------------------------- GlobalId */

/** An IFC GUID: 22 characters of IFC's own base-64 alphabet. */
export const GLOBAL_ID = /^[0-9A-Za-z_$]{22}$/;

/** Characters of the alphabet, any length — the shape of a broken GlobalId. */
const GLOBAL_ID_LIKE = /^[0-9A-Za-z_$]{16,32}$/;

/** Entity families that are not things in the building and never listed. */
export const NOT_AN_OBJECT = [
  'IFCREL',
  'IFCPROPERTY',
  'IFCELEMENTQUANTITY',
  'IFCQUANTITY',
  'IFCPRESENTATION',
  'IFCSTYLED',
  'IFCGEOMETRIC',
  'IFCOWNERHISTORY',
  'IFCPERSON',
  'IFCORGANIZATION',
  'IFCAPPLICATION',
  'IFCUNIT',
  'IFCSIUNIT',
  'IFCCONVERSIONBASEDUNIT',
  'IFCDERIVEDUNIT',
  'IFCMEASUREWITHUNIT',
  'IFCMATERIAL',
  'IFCTABLE',
  'IFCDOCUMENT',
  'IFCCLASSIFICATION',
];

/**
 * Does this entity have the shape of an `IfcRoot` whose GlobalId is not 22
 * characters long?
 *
 * Without a schema, an `IfcRoot` is recognised by its first four attributes:
 * GlobalId (a string), OwnerHistory (a reference or `$`), Name and Description
 * (a string or `$`). A geometry record or a colour does not have that shape.
 * Such an entity is accepted as an object — dropping a door for a malformed id
 * loses the door — and reported, because the id is what BCF, a model
 * comparison and a finding key hold on to.
 */
export function hasInvalidGlobalId(entity: SpfEntity): boolean {
  if (NOT_AN_OBJECT.some((prefix) => entity.type.startsWith(prefix))) return false;
  const [id, owner, name, description] = entity.attributes;
  if (id?.kind !== 'string') return false;
  if (GLOBAL_ID.test(id.value) || !GLOBAL_ID_LIKE.test(id.value)) return false;
  const refOrNull = (value: typeof owner) => value?.kind === 'ref' || value?.kind === 'null';
  const textOrNull = (value: typeof owner) => value?.kind === 'string' || value?.kind === 'null';
  return refOrNull(owner) && textOrNull(name) && textOrNull(description);
}

export interface GlobalIdIssue {
  id: number;
  /** Upper case as written. */
  type: string;
  globalId: string;
  /** „GlobalId ungültig (23 statt 22 Zeichen)". */
  text: string;
}

/** Every object whose GlobalId is not a valid IFC GUID, in file order. */
export function globalIdIssues(model: SpfModel): GlobalIdIssue[] {
  const out: GlobalIdIssue[] = [];
  for (const entity of model.entities.values()) {
    if (!hasInvalidGlobalId(entity)) continue;
    const globalId = str(entity.attributes[0]);
    out.push({
      id: entity.id,
      type: entity.type,
      globalId,
      text: `GlobalId ungültig (${globalId.length} statt 22 Zeichen)`,
    });
  }
  return out;
}
