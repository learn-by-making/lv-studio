import { fmt, parseDe, type SourceTable } from '@lv-studio/lv-model';
import {
  type BoundaryRead,
  definitionsByObject,
  lengthScale,
  readBoundaries,
  storeysBySpace,
} from './extract.js';
import { GLOBAL_ID, hasInvalidGlobalId, NOT_AN_OBJECT, typesByObject } from './relations.js';
import { entitiesOfType, num, parseSpf, refs, type SpfEntity, type SpfModel, str } from './spf.js';

/**
 * Element lists out of a model: pick a type, pick the parameters, get a table.
 *
 * This is the takeoff half of the module, next to the room half. Where
 * `extractRoomData` answers one fixed question („what are the rooms?"), this
 * answers an open one: *every* `IfcDoor` with the columns the planner chose,
 * the way a selection set plus an information takeoff works in a model checker.
 * The result is a plain `SourceTable`, which is exactly what „Listen → LV"
 * consumes — so a model can produce a door LV without anyone exporting a
 * spreadsheet in between.
 *
 * Two rules it keeps:
 *
 * **Nothing is offered that the model does not have.** Fields are discovered by
 * reading the elements and counting where a value is actually present. A column
 * that would be empty in every row is not in the list, and one that is present
 * in 12 of 36 elements says so.
 *
 * **No positional attribute is named unless it is certain.** A STEP file
 * carries no schema, so attribute 7 of an unknown type cannot be named. Only
 * the attributes every `IfcObject` has, plus a small table of ones that are
 * identical in IFC2x3 and IFC4, are offered. Everything else comes from
 * property and quantity sets, which is where parameters live anyway.
 */

/* IfcRelContainedInSpatialStructure: RelatedElements, RelatingStructure. */
const CONTAINED_ELEMENTS = 4;
const CONTAINED_STRUCTURE = 5;

const NAME = 2;
const LONG_NAME = 7;

export interface AttributeField {
  index: number;
  name: string;
  /** A length in the model's unit, to be scaled into metres. */
  length?: boolean;
}

/** Attributes every `IfcObject` carries, at the same index in both schemas. */
const COMMON_ATTRIBUTES: AttributeField[] = [
  { index: 0, name: 'GlobalId' },
  { index: 2, name: 'Name' },
  { index: 3, name: 'Description' },
  { index: 4, name: 'ObjectType' },
];

/**
 * Positional attributes beyond `IfcObject`'s.
 *
 * Only entries that are identical in IFC2x3 and IFC4 belong here. Attribute 7
 * is `Tag` on every `IfcElement` and `LongName` on every spatial element — one
 * index, two meanings — which is why this is a table and not a rule. A column
 * under the wrong heading is worse than a column that is missing.
 */
const ELEMENT_TAG_AT_7: AttributeField = { index: 7, name: 'Tag' };
const PREDEFINED_TYPE_AT_8: AttributeField = { index: 8, name: 'PredefinedType' };

const TYPE_ATTRIBUTES: Record<string, AttributeField[]> = {
  IFCDOOR: [
    { index: 7, name: 'Tag' },
    { index: 8, name: 'OverallHeight', length: true },
    { index: 9, name: 'OverallWidth', length: true },
  ],
  IFCWINDOW: [
    { index: 7, name: 'Tag' },
    { index: 8, name: 'OverallHeight', length: true },
    { index: 9, name: 'OverallWidth', length: true },
  ],
  // `PredefinedType` follows `Tag` (index 8) on these in IFC4. In IFC2x3 IfcCovering has it at
  // the same index; IfcPlate and IfcMember have no attribute 8 there, and the segments and
  // IfcFireSuppressionTerminal do not exist (IfcFlowSegment / IfcFlowTerminal) — so index 8 is
  // read as `PredefinedType` or not at all, never as something else. It is what tells a
  // wall covering (CLADDING) from a floor (FLOORING), a curtain-wall panel from a plate.
  IFCCOVERING: [ELEMENT_TAG_AT_7, PREDEFINED_TYPE_AT_8],
  IFCPLATE: [ELEMENT_TAG_AT_7, PREDEFINED_TYPE_AT_8],
  IFCMEMBER: [ELEMENT_TAG_AT_7, PREDEFINED_TYPE_AT_8],
  IFCDUCTSEGMENT: [ELEMENT_TAG_AT_7, PREDEFINED_TYPE_AT_8],
  IFCPIPESEGMENT: [ELEMENT_TAG_AT_7, PREDEFINED_TYPE_AT_8],
  IFCCABLECARRIERSEGMENT: [ELEMENT_TAG_AT_7, PREDEFINED_TYPE_AT_8],
  IFCFIRESUPPRESSIONTERMINAL: [ELEMENT_TAG_AT_7, PREDEFINED_TYPE_AT_8],
  // Walls, slabs, beams and columns (for the KG rules): IFC4 has `PredefinedType` at 8. In
  // IFC2x3 IfcSlab has it at 8 too; IfcWall, IfcWallStandardCase, IfcBeam and IfcColumn have no
  // attribute 8, so nothing is read there — the rule then says „Bauteiltyp fehlt".
  IFCWALL: [ELEMENT_TAG_AT_7, PREDEFINED_TYPE_AT_8],
  IFCWALLSTANDARDCASE: [ELEMENT_TAG_AT_7, PREDEFINED_TYPE_AT_8],
  IFCSLAB: [ELEMENT_TAG_AT_7, PREDEFINED_TYPE_AT_8],
  IFCBEAM: [ELEMENT_TAG_AT_7, PREDEFINED_TYPE_AT_8],
  IFCCOLUMN: [ELEMENT_TAG_AT_7, PREDEFINED_TYPE_AT_8],
  IFCSPACE: [{ index: 7, name: 'LongName' }],
  IFCBUILDINGSTOREY: [{ index: 7, name: 'LongName' }],
  IFCBUILDING: [{ index: 7, name: 'LongName' }],
  IFCSITE: [{ index: 7, name: 'LongName' }],
};

/** `Tag` is right for anything derived from `IfcElement`, and only for that. */
const ELEMENT_TAG: AttributeField = { index: 7, name: 'Tag' };

/**
 * What separates a thing in the building from a geometry record, without the
 * schema: an IfcRoot carries a GlobalId first. `NOT_AN_OBJECT`, `GLOBAL_ID`
 * and the check for a malformed GlobalId live in relations.ts.
 */
function isObjectType(
  type: string,
  entity: SpfEntity,
  options: { acceptInvalidGlobalId?: boolean } = {},
): boolean {
  if (NOT_AN_OBJECT.some((prefix) => type.startsWith(prefix))) return false;
  if (GLOBAL_ID.test(str(entity.attributes[0]))) return true;
  return options.acceptInvalidGlobalId === true && hasInvalidGlobalId(entity);
}

/**
 * The spellings of the types a building model is mostly made of.
 *
 * A file writes `IFCBUILDINGSTOREY`, and capitalising only the first letter
 * gives `IfcBuildingstorey` — close enough to look like a typo and wrong
 * enough to be one. Anything not listed falls back to that rule, which is
 * correct for the single-word types that make up the long tail.
 */
const TYPE_NAMES = [
  'IfcAirTerminal',
  'IfcBeam',
  'IfcBuilding',
  'IfcBuildingElementProxy',
  'IfcBuildingStorey',
  'IfcCableCarrierFitting',
  'IfcCableCarrierSegment',
  'IfcCableSegment',
  'IfcColumn',
  'IfcCovering',
  'IfcCurtainWall',
  'IfcDistributionElement',
  'IfcDistributionSystem',
  'IfcDuctFitting',
  'IfcDuctSegment',
  'IfcDoor',
  'IfcDoorStyle',
  'IfcDoorType',
  'IfcFireSuppressionTerminal',
  'IfcFlowFitting',
  'IfcFlowSegment',
  'IfcFlowTerminal',
  'IfcFooting',
  'IfcFurnishingElement',
  'IfcFurniture',
  'IfcGroup',
  'IfcLightFixture',
  'IfcMember',
  'IfcOpeningElement',
  'IfcPile',
  'IfcPipeFitting',
  'IfcPipeSegment',
  'IfcPlate',
  'IfcProject',
  'IfcRailing',
  'IfcRamp',
  'IfcRampFlight',
  'IfcRoof',
  'IfcSanitaryTerminal',
  'IfcSite',
  'IfcSlab',
  'IfcSpace',
  'IfcSpaceHeater',
  'IfcStair',
  'IfcStairFlight',
  'IfcSystem',
  'IfcTransportElement',
  'IfcWall',
  'IfcWallStandardCase',
  'IfcWindow',
  'IfcWindowStyle',
  'IfcWindowType',
  'IfcZone',
];

const TYPE_NAME_OF = new Map(TYPE_NAMES.map((name) => [name.toUpperCase(), name]));

/** `IFCDOOR` → `IfcDoor`, so the list reads like the specification does. */
export function typeLabel(type: string): string {
  const known = TYPE_NAME_OF.get(type.toUpperCase());
  if (known) return known;
  const rest = type.slice(3).toLowerCase();
  return `Ifc${rest.charAt(0).toUpperCase()}${rest.slice(1)}`;
}

export interface IfcElementType {
  /** Upper case, as the file writes it: `IFCDOOR`. */
  type: string;
  /** `IfcDoor`, for the screen. */
  label: string;
  count: number;
}

/**
 * Every listable type in the model, most common first.
 *
 * Counts are part of the answer: „IfcDoor (36)" is how a planner recognises the
 * type they mean, and a type with one entity is usually not the one.
 */
export function elementTypes(
  model: SpfModel,
  options: {
    /**
     * Also list objects whose GlobalId is not 22 characters long. Off by
     * default so existing callers keep their answer; such
     * objects are named by `globalIdIssues()` either way.
     */
    acceptInvalidGlobalId?: boolean;
  } = {},
): IfcElementType[] {
  const out: IfcElementType[] = [];
  for (const [type, ids] of model.byType) {
    const first = ids[0] === undefined ? undefined : model.entities.get(ids[0]);
    if (!first || !isObjectType(type, first, options)) continue;
    out.push({ type, label: typeLabel(type), count: ids.length });
  }
  return out.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'de'));
}

export type FieldGroup = 'attribut' | 'eigenschaft' | 'menge' | 'kontext';

export interface ElementField {
  /** `attr:Name`, `pset:Pset_DoorCommon.FireRating`, `qto:…`, `ctx:geschoss`. */
  key: string;
  label: string;
  group: FieldGroup;
  /** How many elements of the type actually carry a value. */
  present: number;
  total: number;
}

/**
 * One element, read once.
 *
 * Everything downstream — the field list, the selection, the table — works on
 * these, so an element is walked a single time no matter how many questions
 * are asked about it.
 */
export interface ElementRead {
  id: number;
  /** Keyed the same way `ElementField.key` is. Missing means missing. */
  values: Map<string, string>;
  /**
   * Set when the element's GlobalId is not a valid IFC GUID: „GlobalId
   * ungültig (23 statt 22 Zeichen)". The element is still read.
   */
  globalIdIssue?: string;
}

/** Every element of one type, with everything the takeoff can say about it. */
export function readElements(model: SpfModel, type: string, scale?: number): ElementRead[] {
  const context = contextOf(model, scale ?? lengthScale(model).scale);
  return entitiesOfType(model, type).map((entity) => {
    const read: ElementRead = { id: entity.id, values: valuesOfElement(model, entity, context) };
    if (hasInvalidGlobalId(entity)) {
      read.globalIdIssue = `GlobalId ungültig (${str(entity.attributes[0]).length} statt 22 Zeichen)`;
    }
    return read;
  });
}

/**
 * The positional attributes `readElements()` names for a type: the common `IfcObject` ones, then
 * `TYPE_ATTRIBUTES`, else `Tag` for anything that is not spatial.
 */
export function attributeFieldsOf(type: string): readonly AttributeField[] {
  return [
    ...COMMON_ATTRIBUTES,
    ...(TYPE_ATTRIBUTES[type] ?? (isSpatial(type) ? [] : [ELEMENT_TAG])),
  ];
}

/** What one element yields, keyed the same way `ElementField.key` is. */
function valuesOfElement(
  model: SpfModel,
  entity: SpfEntity,
  context: ElementContext,
): Map<string, string> {
  const out = new Map<string, string>();

  for (const attribute of attributeFieldsOf(entity.type)) {
    const raw = entity.attributes[attribute.index];
    const value = attribute.length ? scaledLength(num(raw), context.scale) : str(raw).trim();
    if (value !== '') out.set(`attr:${attribute.name}`, value);
  }

  // Properties of the element, then of its type object underneath — a Revit
  // export often keeps the fire rating on the IfcDoorType, not on the door.
  // The element wins where both say something.
  const typeId = context.typeOf.get(entity.id);
  const fromType = typeId === undefined ? {} : (context.properties.get(typeId) ?? {});
  for (const [key, value] of Object.entries({
    ...fromType,
    ...(context.properties.get(entity.id) ?? {}),
  })) {
    if (value.trim() !== '') out.set(`pset:${key}`, value.trim());
  }

  for (const quantity of context.quantities.get(entity.id) ?? []) {
    out.set(`qto:${quantity.set}.${quantity.name}`, fmt(quantity.value));
  }

  const storey = context.storeys.get(entity.id);
  if (storey) out.set('ctx:geschoss', storey);

  const rooms = context.rooms.get(entity.id);
  if (rooms && rooms.length > 0) out.set('ctx:raeume', rooms.join(' / '));

  if (typeId !== undefined) {
    const typeObject = model.entities.get(typeId);
    const typeName = typeObject ? str(typeObject.attributes[NAME]).trim() : '';
    if (typeName !== '') out.set('ctx:typ', typeName);
  }

  // Material, like properties, is often associated with the type rather than
  // the element — and it is a relation, not a property set, which is why it
  // needs its own path.
  const material =
    context.materials.get(entity.id) ??
    (typeId === undefined ? undefined : context.materials.get(typeId));
  if (material && material.length > 0) out.set('ctx:material', material.join(' / '));

  return out;
}

/* IfcRelAssociatesMaterial: RelatedObjects, RelatingMaterial. */
const ASSOC_RELATED = 4;
const ASSOC_RELATING = 5;

/**
 * Where the material names sit in each of IFC's material structures.
 *
 * A material reaches an element through one of half a dozen wrappers — a layer
 * set for a wall, a constituent set for a door, a plain `IfcMaterial` for the
 * simple case — and every one of them is a different attribute index. These
 * are the same in IFC2x3 and IFC4 for the structures both schemas have; the
 * constituent and profile sets are IFC4 only.
 */
const MATERIAL_NEXT: Record<string, number> = {
  IFCMATERIALLIST: 0,
  IFCMATERIALLAYERSETUSAGE: 0,
  IFCMATERIALPROFILESETUSAGE: 0,
  IFCMATERIALLAYERSET: 0,
  IFCMATERIALLAYER: 0,
  IFCMATERIALCONSTITUENTSET: 2,
  IFCMATERIALCONSTITUENT: 2,
  IFCMATERIALPROFILESET: 2,
  IFCMATERIALPROFILE: 2,
};

function materialNames(model: SpfModel, id: number, seen: Set<number>): string[] {
  if (seen.has(id)) return [];
  seen.add(id);
  const entity = model.entities.get(id);
  if (!entity) return [];

  if (entity.type === 'IFCMATERIAL') {
    const name = str(entity.attributes[0]).trim();
    return name === '' ? [] : [name];
  }

  const next = MATERIAL_NEXT[entity.type];
  if (next === undefined) return [];
  return refs(entity.attributes[next]).flatMap((child) => materialNames(model, child, seen));
}

/** Material names per object (element or type object), resolved through IFC's material structures. */
export function materialsByElement(model: SpfModel): Map<number, string[]> {
  const out = new Map<number, string[]>();
  for (const relation of entitiesOfType(model, 'IFCRELASSOCIATESMATERIAL')) {
    const materialId = refs(relation.attributes[ASSOC_RELATING])[0];
    if (materialId === undefined) continue;
    const names = [...new Set(materialNames(model, materialId, new Set()))];
    if (names.length === 0) continue;
    for (const objectId of refs(relation.attributes[ASSOC_RELATED])) {
      out.set(objectId, [...new Set([...(out.get(objectId) ?? []), ...names])]);
    }
  }
  return out;
}

function isSpatial(type: string): boolean {
  return (
    type === 'IFCSPACE' ||
    type === 'IFCBUILDINGSTOREY' ||
    type === 'IFCBUILDING' ||
    type === 'IFCSITE'
  );
}

function scaledLength(value: number | null, scale: number): string {
  if (value == null) return '';
  return fmt(Math.round(value * scale * 1000) / 1000);
}

interface ElementContext {
  scale: number;
  properties: Map<number, Record<string, string>>;
  quantities: ReturnType<typeof definitionsByObject>['quantities'];
  /** Storey name per element, from containment *and* from aggregation. */
  storeys: Map<number, string>;
  /** Room numbers an element bounds, for doors, windows and walls. */
  rooms: Map<number, string[]>;
  /** The `IfcTypeObject` an element was defined by. */
  typeOf: Map<number, number>;
  /** Material names per object, resolved through IFC's material structures. */
  materials: Map<number, string[]>;
}

/** Storey per element: elements are *contained*, spaces are *aggregated*. */
export function storeysByElement(model: SpfModel): Map<number, string> {
  const out = storeysBySpace(model);
  for (const relation of entitiesOfType(model, 'IFCRELCONTAINEDINSPATIALSTRUCTURE')) {
    const structureId = refs(relation.attributes[CONTAINED_STRUCTURE])[0];
    if (structureId === undefined) continue;
    const structure = model.entities.get(structureId);
    if (!structure) continue;
    const name = str(structure.attributes[NAME]) || str(structure.attributes[LONG_NAME]);
    if (name === '') continue;
    for (const elementId of refs(relation.attributes[CONTAINED_ELEMENTS])) out.set(elementId, name);
  }
  return out;
}

/** Room numbers per door and window, from the space boundaries. */
export function roomsByElement(
  model: SpfModel,
  boundaries: readonly BoundaryRead[],
): Map<number, string[]> {
  const numberOf = new Map<number, string>();
  entitiesOfType(model, 'IFCSPACE').forEach((space, index) => {
    numberOf.set(space.id, str(space.attributes[NAME]).trim() || `IFC-${index + 1}`);
  });

  const out = new Map<number, string[]>();
  for (const boundary of boundaries) {
    const number = numberOf.get(boundary.spaceId);
    if (number === undefined) continue;
    const current = out.get(boundary.elementId) ?? [];
    if (!current.includes(number)) out.set(boundary.elementId, [...current, number]);
  }
  return out;
}

function contextOf(model: SpfModel, scale: number): ElementContext {
  const { properties, quantities } = definitionsByObject(model, scale);
  return {
    scale,
    properties,
    quantities,
    storeys: storeysByElement(model),
    rooms: roomsByElement(model, readBoundaries(model, scale)),
    typeOf: typesByObject(model),
    materials: materialsByElement(model),
  };
}

const GROUP_OF: Record<string, FieldGroup> = {
  attr: 'attribut',
  pset: 'eigenschaft',
  qto: 'menge',
  ctx: 'kontext',
};

const CONTEXT_LABEL: Record<string, string> = {
  'ctx:geschoss': 'Geschoss',
  'ctx:raeume': 'Räume',
  'ctx:typ': 'Typ (IfcTypeObject)',
  'ctx:material': 'Material',
  // Only the complete readout (`readModelComplete`, complete.ts) yields these.
  'ctx:klassifikation': 'Klassifikation',
  'ctx:gruppe': 'Gruppe/System/Zone',
  'ctx:teil_von': 'Teil von',
  'ctx:eingebaut_in': 'Eingebaut in',
  'ctx:oeffnung_in': 'Öffnung in',
};

export function labelOfField(key: string): string {
  if (CONTEXT_LABEL[key]) return CONTEXT_LABEL[key] as string;
  return key.slice(key.indexOf(':') + 1);
}

/**
 * Column headings for one chosen set of fields.
 *
 * `Pset_DoorCommon.FireRating` is the honest name and an unreadable heading.
 * The property name alone is used where it is unambiguous **within this
 * selection**, and the full name where two sets both define it — because then
 * the short form would quietly merge two different parameters into one column.
 */
export function headingsFor(fieldKeys: readonly string[]): string[] {
  const full = fieldKeys.map((key) => labelOfField(key));
  const short = full.map((label) => label.slice(label.lastIndexOf('.') + 1));
  const seen = new Map<string, number>();
  for (const label of short) seen.set(label, (seen.get(label) ?? 0) + 1);
  return short.map((label, index) => (seen.get(label) === 1 ? label : (full[index] as string)));
}

/**
 * Which parameters this type actually has, and how complete each one is.
 *
 * Discovered, not declared: the elements are read once and every key that
 * carried a value anywhere is offered. That is the only way to cover property
 * sets an office invented, and it is also the honest way — nothing appears in
 * the list that the model cannot fill.
 */
export function elementFields(model: SpfModel, type: string, scale?: number): ElementField[] {
  return fieldsOf(readElements(model, type, scale));
}

/** The same answer from elements already read, so nothing is walked twice. */
export function fieldsOf(reads: readonly ElementRead[]): ElementField[] {
  const counts = new Map<string, number>();
  for (const read of reads) {
    for (const key of read.values.keys()) counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const order: FieldGroup[] = ['attribut', 'kontext', 'eigenschaft', 'menge'];
  return [...counts.entries()]
    .map(([key, present]) => ({
      key,
      label: labelOfField(key),
      group: GROUP_OF[key.slice(0, key.indexOf(':'))] ?? 'eigenschaft',
      present,
      total: reads.length,
    }))
    .sort(
      (a, b) =>
        order.indexOf(a.group) - order.indexOf(b.group) ||
        b.present - a.present ||
        a.label.localeCompare(b.label, 'de'),
    );
}

/**
 * The columns proposed when a type is first picked.
 *
 * Name and Tag identify the element, the context says where it is, and every
 * property that is on **every** element is in. A half-filled column is offered
 * but not ticked: the planner decides whether a gap in a tender list is
 * acceptable, and that is not a decision to make for them.
 */
export function defaultFields(fields: readonly ElementField[]): string[] {
  return fields
    .filter((field) => field.total > 0 && field.present === field.total)
    .filter((field) => field.key !== 'attr:GlobalId' && field.key !== 'attr:Description')
    .map((field) => field.key);
}

/* ------------------------------------------------------------------ *
 * Selection
 *
 * Which objects the list is about. Not „which rows survive" — the list tool
 * downstream evaluates, it never sorts anything out, and the two must not both
 * be able to shrink a quantity. Here the shrinking is deliberate, named and
 * counted; there it cannot happen at all.
 * ------------------------------------------------------------------ */

export const FILTER_OPERATORS = [
  'ist',
  'istNicht',
  'enthaelt',
  'groesser',
  'kleiner',
  'gesetzt',
  'fehlt',
] as const;
export type FilterOperator = (typeof FILTER_OPERATORS)[number];

export interface ElementFilter {
  /** An `ElementField.key`. */
  field: string;
  operator: FilterOperator;
  /** Several values mean „one of these"; empty for `gesetzt` and `fehlt`. */
  values: string[];
}

export type Verdict = 'ja' | 'nein' | 'unklar';

/**
 * One criterion against one element.
 *
 * The third verdict is the point. „Material ist Holz" against a door that
 * carries no material at all is **not** „nein" — nobody said it is not wooden,
 * the model is silent. Treating silence as a no is how a tender list ends up
 * short by eleven doors with nothing to show for it. The only two operators
 * that read a missing value as an answer are the two that ask about presence.
 */
export function judge(filter: ElementFilter, value: string | undefined): Verdict {
  const text = (value ?? '').trim();
  if (filter.operator === 'gesetzt') return text !== '' ? 'ja' : 'nein';
  if (filter.operator === 'fehlt') return text === '' ? 'ja' : 'nein';
  if (text === '') return 'unklar';

  const wanted = filter.values.map((entry) => entry.trim()).filter((entry) => entry !== '');
  if (wanted.length === 0) return 'unklar';

  if (filter.operator === 'ist') {
    return wanted.some((entry) => entry.toLowerCase() === text.toLowerCase()) ? 'ja' : 'nein';
  }
  if (filter.operator === 'istNicht') {
    return wanted.some((entry) => entry.toLowerCase() === text.toLowerCase()) ? 'nein' : 'ja';
  }
  if (filter.operator === 'enthaelt') {
    const haystack = text.toLowerCase();
    return wanted.some((entry) => haystack.includes(entry.toLowerCase())) ? 'ja' : 'nein';
  }

  // Numbers are written de-DE in these tables, so they are read de-DE.
  const left = parseDe(text);
  const right = parseDe(wanted[0] as string);
  // A value that is not a number cannot be compared. „Unklar" rather than
  // „nein": the element is not excluded on the strength of a reading failure.
  if (left == null || right == null) return 'unklar';
  if (filter.operator === 'groesser') return left > right ? 'ja' : 'nein';
  return left < right ? 'ja' : 'nein';
}

export interface Selection {
  /** The elements that go into the list. */
  kept: ElementRead[];
  /** Judged „nein" by at least one criterion. */
  excluded: number;
  /** No criterion said no, but at least one could not be judged. */
  unclear: number;
  total: number;
  /** Which field could not be judged, and how often. The planner's to-do. */
  unclearBy: { field: string; count: number }[];
  /** The criteria in words, for the screen, the log and the list name. */
  sentence: string;
}

const OPERATOR_WORD: Record<FilterOperator, string> = {
  ist: 'ist',
  istNicht: 'ist nicht',
  enthaelt: 'enthält',
  groesser: 'größer als',
  kleiner: 'kleiner als',
  gesetzt: 'ist gesetzt',
  fehlt: 'fehlt',
};

/** One criterion in words: „Material enthält Holz oder Holzwerkstoff". */
export function filterSentence(filter: ElementFilter): string {
  const field = labelOfField(filter.field);
  const word = OPERATOR_WORD[filter.operator];
  if (filter.operator === 'gesetzt' || filter.operator === 'fehlt') return `${field} ${word}`;
  return `${field} ${word} ${filter.values.join(' oder ')}`;
}

/**
 * Apply the criteria, and say what happened to everything that did not survive.
 *
 * `includeUnclear` decides what happens to elements the model could not answer
 * for. Off by default — a list that silently carries elements nobody could
 * confirm is the same problem from the other side — but it is one tick away,
 * because „take them along, I will look in the list" is a legitimate answer
 * and better than the planner never learning they exist.
 */
export function selectElements(
  reads: readonly ElementRead[],
  filters: readonly ElementFilter[],
  options: { includeUnclear?: boolean } = {},
): Selection {
  const active = filters.filter((filter) => filter.field !== '');
  const kept: ElementRead[] = [];
  const unclearBy = new Map<string, number>();
  let excluded = 0;
  let unclear = 0;

  for (const read of reads) {
    let no = false;
    const open: string[] = [];
    for (const filter of active) {
      const verdict = judge(filter, read.values.get(filter.field));
      if (verdict === 'nein') {
        no = true;
        break;
      }
      if (verdict === 'unklar') open.push(filter.field);
    }

    if (no) {
      excluded += 1;
      continue;
    }
    if (open.length > 0) {
      unclear += 1;
      for (const field of open) unclearBy.set(field, (unclearBy.get(field) ?? 0) + 1);
      if (!options.includeUnclear) continue;
    }
    kept.push(read);
  }

  return {
    kept,
    excluded,
    unclear,
    total: reads.length,
    unclearBy: [...unclearBy.entries()]
      .map(([field, count]) => ({ field, count }))
      .sort((a, b) => b.count - a.count),
    sentence: active.length === 0 ? 'ohne Auswahl' : active.map(filterSentence).join(' und '),
  };
}

/**
 * The values one field actually takes, most common first.
 *
 * This is what makes a criterion something you pick rather than type: the
 * planner sees „Holz (24), Stahl (9), Aluminium (3), ohne Angabe (2)" and
 * picks. Nobody has to guess how the office spelt it, and the count for
 * „ohne Angabe" is visible before the filter is built, not after.
 */
export function valueCounts(
  reads: readonly ElementRead[],
  field: string,
): { values: { value: string; count: number }[]; missing: number } {
  const counts = new Map<string, number>();
  let missing = 0;
  for (const read of reads) {
    const value = (read.values.get(field) ?? '').trim();
    if (value === '') {
      missing += 1;
      continue;
    }
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return {
    values: [...counts.entries()]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'de')),
    missing,
  };
}

export interface ElementTable {
  table: SourceTable;
  /** How many elements went into the list. */
  count: number;
  /** What the criteria did to the rest. Null when nothing was filtered. */
  selection: Selection;
  /** A sentence for the log and the screen. */
  note: string;
}

/**
 * The chosen elements and the chosen columns as a plain table.
 *
 * A `SourceTable` and nothing more, because that is what every list path in
 * this app already reads. No position, no price, no interpretation — „Listen →
 * LV" does that, with the planner's column mapping and their decision about
 * what becomes a ZULAGE.
 */
export function elementTable(
  model: SpfModel,
  type: string,
  fieldKeys: readonly string[],
  options: {
    fileName?: string;
    scale?: number;
    filters?: readonly ElementFilter[];
    includeUnclear?: boolean;
  } = {},
): ElementTable {
  const reads = readElements(model, type, options.scale);
  const selection = selectElements(reads, options.filters ?? [], {
    includeUnclear: options.includeUnclear,
  });

  const header = headingsFor(fieldKeys);
  const rows = selection.kept.map((read) => fieldKeys.map((key) => read.values.get(key) ?? ''));

  const source = options.fileName ?? 'Modell';
  const of = selection.total === selection.kept.length ? '' : ` von ${selection.total}`;
  const unclear = selection.unclear > 0 ? ` · ${selection.unclear} unklar` : '';
  return {
    table: { header, rows },
    count: selection.kept.length,
    selection,
    note:
      `${selection.kept.length}${of} × ${typeLabel(type)} aus ${source}` +
      ` · ${header.length} Spalten${unclear}` +
      (selection.sentence === 'ohne Auswahl' ? '' : ` · ${selection.sentence}`),
  };
}

/**
 * The table as a semicolon CSV, the way German Excel opens it.
 *
 * Deliberately without the `# lv-studio-Vorlage` marker: this is a read-out,
 * not a form. Nothing here is meant to be filled in and sent back, and a
 * marker would promise a round trip that does not exist.
 */
export function elementCsv(table: SourceTable): string {
  const cell = (value: string) =>
    /[";\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  return [table.header, ...table.rows].map((row) => row.map(cell).join(';')).join('\r\n');
}

/** Read a file and answer which types it holds, in one step. */
export function readElementTypes(ifcText: string): { model: SpfModel; types: IfcElementType[] } {
  const model = parseSpf(ifcText);
  return { model, types: elementTypes(model) };
}
