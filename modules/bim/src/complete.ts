import {
  type AttributeField,
  attributeFieldsOf,
  elementTypes,
  materialsByElement,
  roomsByElement,
  storeysByElement,
  typeLabel,
} from './elements.js';
import { lengthScale, readBoundaries } from './extract.js';
import { exactOfTyped, exactValue, propertyText, QUANTITY_MEASURES, readProperty } from './properties.js';
import { classificationIndex, hasInvalidGlobalId, typesByObject } from './relations.js';
import { ELEMENT_CLASSES } from './schema-classes.js';
import { entitiesOfType, num, refs, type SpfEntity, type SpfModel, type SpfValue, str } from './spf.js';

/**
 * The complete readout of a model: every object with every value it carries.
 *
 * `readElements()` answers „which fields does a takeoff list offer"; this answers „what is in the
 * file". It is the reader behind the Wandler's complete mode (`ifcToTable(…, { umfang:
 * 'vollstaendig' })`) and is opt-in on purpose: it reads more than the engine's shared reader
 * (property sets a type object declares itself, complex properties, groups, wholes, hosts), and
 * LV-Studio's workflow must keep its columns. Nothing here changes what `readElements()`,
 * `definitionsByObject()` or `propertyValues()` return.
 *
 * Every value keeps where it came from (attribute, property, quantity, relation, type object), its
 * measure type and the number as the file wrote it. A positional attribute is named only where the
 * name is certain in IFC2x3 and IFC4 (`attributeFieldsOf()` plus the table below); any other scalar
 * attribute is kept as „Attribut 9 (ohne Namen)" (1-based, as the specification counts). References
 * and lists of references (placement, representation, owner history) are not values and are skipped.
 *
 * Attribute positions below were checked against the official EXPRESS schemas of buildingSMART
 * (IFC2X3_TC1.exp and IFC4 ADD2_TC1 IFC4.exp, buildingSMART/Standards-builds, the source of
 * standards.buildingsmart.org). Positions are 0-based like `SpfEntity.attributes`.
 */

export type ValueOrigin = 'attribut' | 'eigenschaft' | 'menge' | 'beziehung' | 'typ';

export interface FullValue {
  /** Column key, as `readElements()` keys fields: `attr:Name`, `pset:Set.Name`, `qto:Set.Name`, `ctx:…`. */
  key: string;
  origin: ValueOrigin;
  /** Property or quantity set; `''` for attributes and relations. */
  set: string;
  /** Attribute, property (`Complex.Name` inside a complex property) or relation name. */
  name: string;
  /**
   * The value: a number where the file writes one (lengths, areas and volumes in m, m², m³), else
   * text; `null` for a declared property without a value.
   */
  value: string | number | null;
  /** `m`, `m²`, `m³` once scaled; `null` where no unit is certain. */
  unit: string | null;
  /** Measure or value type: `IfcLengthMeasure`, `IfcLabel`, `IfcQuantityArea`; `''` where none. */
  measure: string;
  /** The number exactly as the file wrote it, where it differs from `value` (a scaled length). */
  raw: number | null;
}

export interface FullObject {
  id: number;
  /** Upper case, as the file writes it. */
  type: string;
  globalId: string;
  name: string;
  values: FullValue[];
  /** „GlobalId ungültig (23 statt 22 Zeichen)" where it is not a valid IFC GUID. */
  globalIdIssue?: string;
}

/** What could not be written, and what was, for the completeness report. */
export interface FullStats {
  /** Property entities in the file, by entity type (`IFCPROPERTYSINGLEVALUE` …, `IFCCOMPLEXPROPERTY`). */
  propertiesInFile: Map<string, number>;
  /** Property entities that gave at least one value of an object (leaves of complex properties included). */
  propertiesWritten: Set<number>;
  /** Quantity entities in the file, by entity type. */
  quantitiesInFile: Map<string, number>;
  quantitiesWritten: Set<number>;
  /** Property or quantity entities reached from an object but of a kind not read, by entity type. */
  unreadKinds: Map<string, Set<number>>;
  /** Property and quantity sets attached to no object of the readout: `[set name, entity type]`. */
  orphanSets: { id: number; name: string; type: string }[];
  /** Property set definitions of a kind not read (e.g. `IFCDOORLININGPROPERTIES`), by entity type. */
  unreadDefinitions: Map<string, Set<number>>;
  /** Properties and quantities whose `Description` is filled: not transferred. */
  descriptions: number;
  /** Values that declare their own unit: kept as written, not converted. */
  ownUnit: number;
  /** Declared properties without a value (written as an empty value). */
  emptyProperties: number;
  /** Relation entities by type, and whether the readout reads them. */
  relations: Map<string, { count: number; read: boolean }>;
  /** Space boundaries to anything but a door or a window: not transferred. */
  otherBoundaries: number;
  /** Entities that are geometry, placement or representation, by type. */
  geometry: Map<string, number>;
  /** Every other entity that is neither object, definition, relation nor geometry, by type. */
  other: Map<string, number>;
}

export interface FullReadout {
  /** Factor from the file's length unit to metres. */
  scale: number;
  /** Objects per class, classes in `elementTypes()` order (most common first). */
  byType: Map<string, FullObject[]>;
  stats: FullStats;
}

/* ------------------------------------------------------------------ positions */

/*
 * IfcTypeObject (IFC2x3 and IFC4): GlobalId(0), OwnerHistory(1), Name(2), Description(3),
 * ApplicableOccurrence(4), HasPropertySets(5).
 * IfcTypeProduct (both): RepresentationMaps(6), Tag(7).
 * IfcElementType (both): ElementType(8). IfcSpaceType: ElementType(8) in both (IfcElementType in
 * IFC2x3, IfcSpatialElementType in IFC4).
 * IFC4 only: IfcTypeProcess and IfcTypeResource have Identification(6), LongDescription(7) and
 * ProcessType/ResourceType(8) instead, so Tag is not read for their subtypes.
 */
const TYPE_APPLICABLE_OCCURRENCE = 4;
const TYPE_HAS_PROPERTY_SETS = 5;
const TYPE_TAG = 7;
const TYPE_ELEMENT_TYPE = 8;

/** IFC4 subtypes of IfcTypeProcess and IfcTypeResource: index 7 is not `Tag` there. */
const NOT_A_PRODUCT_TYPE = /^IFC(EVENT|PROCEDURE|TASK)TYPE$|RESOURCETYPE$/;

/**
 * Subtypes of IfcElementType in IFC2x3 and IFC4 (a class that exists in only one schema is an
 * element type there), plus IfcSpaceType: `ElementType` at 8. Generated from both EXPRESS schemas.
 */
const ELEMENT_TYPE_CLASSES = new Set([
  'IFCACTUATORTYPE', 'IFCAIRTERMINALBOXTYPE', 'IFCAIRTERMINALTYPE', 'IFCAIRTOAIRHEATRECOVERYTYPE',
  'IFCALARMTYPE', 'IFCAUDIOVISUALAPPLIANCETYPE', 'IFCBEAMTYPE', 'IFCBOILERTYPE',
  'IFCBUILDINGELEMENTPARTTYPE', 'IFCBUILDINGELEMENTPROXYTYPE', 'IFCBUILDINGELEMENTTYPE',
  'IFCBURNERTYPE', 'IFCCABLECARRIERFITTINGTYPE', 'IFCCABLECARRIERSEGMENTTYPE',
  'IFCCABLEFITTINGTYPE', 'IFCCABLESEGMENTTYPE', 'IFCCHILLERTYPE', 'IFCCHIMNEYTYPE',
  'IFCCIVILELEMENTTYPE', 'IFCCOILTYPE', 'IFCCOLUMNTYPE', 'IFCCOMMUNICATIONSAPPLIANCETYPE',
  'IFCCOMPRESSORTYPE', 'IFCCONDENSERTYPE', 'IFCCONTROLLERTYPE', 'IFCCOOLEDBEAMTYPE',
  'IFCCOOLINGTOWERTYPE', 'IFCCOVERINGTYPE', 'IFCCURTAINWALLTYPE', 'IFCDAMPERTYPE',
  'IFCDISCRETEACCESSORYTYPE', 'IFCDISTRIBUTIONCHAMBERELEMENTTYPE',
  'IFCDISTRIBUTIONCONTROLELEMENTTYPE', 'IFCDISTRIBUTIONELEMENTTYPE',
  'IFCDISTRIBUTIONFLOWELEMENTTYPE', 'IFCDOORTYPE', 'IFCDUCTFITTINGTYPE', 'IFCDUCTSEGMENTTYPE',
  'IFCDUCTSILENCERTYPE', 'IFCELECTRICAPPLIANCETYPE', 'IFCELECTRICDISTRIBUTIONBOARDTYPE',
  'IFCELECTRICFLOWSTORAGEDEVICETYPE', 'IFCELECTRICGENERATORTYPE', 'IFCELECTRICHEATERTYPE',
  'IFCELECTRICMOTORTYPE', 'IFCELECTRICTIMECONTROLTYPE', 'IFCELEMENTASSEMBLYTYPE',
  'IFCELEMENTCOMPONENTTYPE', 'IFCELEMENTTYPE', 'IFCENERGYCONVERSIONDEVICETYPE', 'IFCENGINETYPE',
  'IFCEVAPORATIVECOOLERTYPE', 'IFCEVAPORATORTYPE', 'IFCFANTYPE', 'IFCFASTENERTYPE',
  'IFCFILTERTYPE', 'IFCFIRESUPPRESSIONTERMINALTYPE', 'IFCFLOWCONTROLLERTYPE',
  'IFCFLOWFITTINGTYPE', 'IFCFLOWINSTRUMENTTYPE', 'IFCFLOWMETERTYPE', 'IFCFLOWMOVINGDEVICETYPE',
  'IFCFLOWSEGMENTTYPE', 'IFCFLOWSTORAGEDEVICETYPE', 'IFCFLOWTERMINALTYPE',
  'IFCFLOWTREATMENTDEVICETYPE', 'IFCFOOTINGTYPE', 'IFCFURNISHINGELEMENTTYPE', 'IFCFURNITURETYPE',
  'IFCGASTERMINALTYPE', 'IFCGEOGRAPHICELEMENTTYPE', 'IFCHEATEXCHANGERTYPE', 'IFCHUMIDIFIERTYPE',
  'IFCINTERCEPTORTYPE', 'IFCJUNCTIONBOXTYPE', 'IFCLAMPTYPE', 'IFCLIGHTFIXTURETYPE',
  'IFCMECHANICALFASTENERTYPE', 'IFCMEDICALDEVICETYPE', 'IFCMEMBERTYPE', 'IFCMOTORCONNECTIONTYPE',
  'IFCOUTLETTYPE', 'IFCPILETYPE', 'IFCPIPEFITTINGTYPE', 'IFCPIPESEGMENTTYPE', 'IFCPLATETYPE',
  'IFCPROTECTIVEDEVICETRIPPINGUNITTYPE', 'IFCPROTECTIVEDEVICETYPE', 'IFCPUMPTYPE',
  'IFCRAILINGTYPE', 'IFCRAMPFLIGHTTYPE', 'IFCRAMPTYPE', 'IFCREINFORCINGBARTYPE',
  'IFCREINFORCINGELEMENTTYPE', 'IFCREINFORCINGMESHTYPE', 'IFCROOFTYPE', 'IFCSANITARYTERMINALTYPE',
  'IFCSENSORTYPE', 'IFCSHADINGDEVICETYPE', 'IFCSLABTYPE', 'IFCSOLARDEVICETYPE', 'IFCSPACETYPE',
  'IFCSPACEHEATERTYPE', 'IFCSTACKTERMINALTYPE', 'IFCSTAIRFLIGHTTYPE', 'IFCSTAIRTYPE',
  'IFCSWITCHINGDEVICETYPE', 'IFCSYSTEMFURNITUREELEMENTTYPE', 'IFCTANKTYPE', 'IFCTENDONANCHORTYPE',
  'IFCTENDONTYPE', 'IFCTRANSFORMERTYPE', 'IFCTRANSPORTELEMENTTYPE', 'IFCTUBEBUNDLETYPE',
  'IFCUNITARYCONTROLELEMENTTYPE', 'IFCUNITARYEQUIPMENTTYPE', 'IFCVALVETYPE',
  'IFCVIBRATIONISOLATORTYPE', 'IFCWALLTYPE', 'IFCWASTETERMINALTYPE', 'IFCWINDOWTYPE',
]);

interface NamedAttribute extends AttributeField {
  /** The measure type both schemas declare, for a length. */
  measure?: string;
}

/*
 * Attributes of the spatial structure beyond `attributeFieldsOf()`, identical in IFC2x3 and IFC4:
 * IfcProject     ObjectType(4), LongName(5), Phase(6) — RepresentationContexts(7) and
 *                UnitsInContext(8) are references. (IfcObject in IFC2x3, IfcContext in IFC4.)
 * IfcSite        LongName(7), CompositionType(8), RefLatitude(9), RefLongitude(10),
 *                RefElevation(11, IfcLengthMeasure), LandTitleNumber(12); SiteAddress(13) is a reference.
 * IfcBuilding    CompositionType(8), ElevationOfRefHeight(9), ElevationOfTerrain(10), both
 *                IfcLengthMeasure; BuildingAddress(11) is a reference.
 * IfcBuildingStorey  CompositionType(8), Elevation(9, IfcLengthMeasure).
 * IfcSpace       CompositionType(8), ElevationWithFlooring(10, IfcLengthMeasure). Index 9 is
 *                InteriorOrExteriorSpace in IFC2x3 and PredefinedType in IFC4: not named.
 */
const COMPOSITION_TYPE: NamedAttribute = { index: 8, name: 'CompositionType' };
const STRUCTURE_ATTRIBUTES: Record<string, NamedAttribute[]> = {
  IFCPROJECT: [
    { index: 0, name: 'GlobalId' },
    { index: 2, name: 'Name' },
    { index: 3, name: 'Description' },
    { index: 4, name: 'ObjectType' },
    { index: 5, name: 'LongName' },
    { index: 6, name: 'Phase' },
  ],
  IFCSITE: [
    COMPOSITION_TYPE,
    { index: 9, name: 'RefLatitude' },
    { index: 10, name: 'RefLongitude' },
    { index: 11, name: 'RefElevation', length: true, measure: 'IFCLENGTHMEASURE' },
    { index: 12, name: 'LandTitleNumber' },
  ],
  IFCBUILDING: [
    COMPOSITION_TYPE,
    { index: 9, name: 'ElevationOfRefHeight', length: true, measure: 'IFCLENGTHMEASURE' },
    { index: 10, name: 'ElevationOfTerrain', length: true, measure: 'IFCLENGTHMEASURE' },
  ],
  IFCBUILDINGSTOREY: [
    COMPOSITION_TYPE,
    { index: 9, name: 'Elevation', length: true, measure: 'IFCLENGTHMEASURE' },
  ],
  IFCSPACE: [
    COMPOSITION_TYPE,
    { index: 10, name: 'ElevationWithFlooring', length: true, measure: 'IFCLENGTHMEASURE' },
  ],
};

/** Does this class name a type object (`IfcDoorType`, `IfcWindowStyle`)? */
export function isTypeObjectClass(type: string): boolean {
  return /(TYPE|STYLE)$/.test(type.toUpperCase()) && !type.toUpperCase().startsWith('IFCREL');
}

/** The positional attributes the complete readout names for a class. */
export function namedAttributesOf(type: string): readonly NamedAttribute[] {
  const upper = type.toUpperCase();
  if (isTypeObjectClass(upper)) {
    const out: NamedAttribute[] = [
      { index: 0, name: 'GlobalId' },
      { index: 2, name: 'Name' },
      { index: 3, name: 'Description' },
      { index: TYPE_APPLICABLE_OCCURRENCE, name: 'ApplicableOccurrence' },
    ];
    if (!NOT_A_PRODUCT_TYPE.test(upper)) out.push({ index: TYPE_TAG, name: 'Tag' });
    if (ELEMENT_TYPE_CLASSES.has(upper)) out.push({ index: TYPE_ELEMENT_TYPE, name: 'ElementType' });
    return out;
  }
  if (upper === 'IFCPROJECT') return STRUCTURE_ATTRIBUTES.IFCPROJECT as NamedAttribute[];
  // The shared reader names index 7 `Tag` on every non-spatial object; that is right for an
  // IfcElement only (a port's FlowDirection, a proxy's ProxyType, a task's Status sit there).
  const shared: NamedAttribute[] = attributeFieldsOf(upper)
    .filter((field) => !(field.index === 7 && field.name === 'Tag' && !ELEMENT_CLASSES.has(upper)))
    .map((field) => (field.length ? { ...field, measure: 'IFCPOSITIVELENGTHMEASURE' } : field));
  return [...shared, ...(STRUCTURE_ATTRIBUTES[upper] ?? [])];
}

/* IfcPropertySet: Name(2), HasProperties(4). IfcElementQuantity: Name(2), Quantities(5). */
const SET_NAME = 2;
const PSET_PROPERTIES = 4;
const QSET_QUANTITIES = 5;
/* IfcProperty: Name(0), Description(1). IfcPropertySingleValue: Unit(3). */
const PROPERTY_NAME = 0;
const PROPERTY_DESCRIPTION = 1;
const SINGLE_UNIT = 3;
/* IfcComplexProperty (both schemas): Name(0), Description(1), UsageName(2), HasProperties(3). */
const COMPLEX_PROPERTIES = 3;
/* IfcPhysicalQuantity: Name(0), Description(1); IfcPhysicalSimpleQuantity: Unit(2), value(3). */
const QUANTITY_NAME = 0;
const QUANTITY_DESCRIPTION = 1;
const QUANTITY_UNIT = 2;
const QUANTITY_VALUE = 3;
/*
 * IfcRelDefinesByProperties: RelatedObjects(4), RelatingPropertyDefinition(5) — in IFC4 a
 * IfcPropertySetDefinitionSelect, which may be an IfcPropertySetDefinitionSet (a typed list).
 */
const DEF_RELATED = 4;
const DEF_RELATING = 5;
/* IfcRelAssignsToGroup (both; IfcRelAssignsToGroupByFactor in IFC4 adds Factor at 7):
 * RelatedObjects(4), RelatedObjectsType(5), RelatingGroup(6). */
const GROUP_RELATED = 4;
const GROUP_RELATING = 6;
/* IfcRelAggregates (both): RelatingObject(4), RelatedObjects(5). */
const AGG_RELATING = 4;
const AGG_RELATED = 5;
/* IfcRelVoidsElement (both): RelatingBuildingElement(4), RelatedOpeningElement(5). */
const VOIDS_HOST = 4;
const VOIDS_OPENING = 5;
/* IfcRelFillsElement (both): RelatingOpeningElement(4), RelatedBuildingElement(5). */
const FILLS_OPENING = 4;
const FILLS_ELEMENT = 5;
/* IfcRelSpaceBoundary: RelatedBuildingElement(5). */
const BOUNDARY_ELEMENT = 5;

const PROPERTY_ENTITIES = new Set([
  'IFCPROPERTYSINGLEVALUE',
  'IFCPROPERTYENUMERATEDVALUE',
  'IFCPROPERTYLISTVALUE',
  'IFCPROPERTYBOUNDEDVALUE',
  'IFCPROPERTYTABLEVALUE',
  'IFCPROPERTYREFERENCEVALUE',
  'IFCCOMPLEXPROPERTY',
]);

function isQuantityEntity(type: string): boolean {
  return type.startsWith('IFCQUANTITY') || type === 'IFCPHYSICALCOMPLEXQUANTITY';
}

/** The relations this readout turns into values. */
const READ_RELATIONS = new Set([
  'IFCRELDEFINESBYPROPERTIES',
  'IFCRELDEFINESBYTYPE',
  'IFCRELCONTAINEDINSPATIALSTRUCTURE',
  'IFCRELAGGREGATES',
  'IFCRELSPACEBOUNDARY',
  'IFCRELASSOCIATESMATERIAL',
  'IFCRELASSOCIATESCLASSIFICATION',
  'IFCRELASSIGNSTOGROUP',
  'IFCRELASSIGNSTOGROUPBYFACTOR',
  'IFCRELVOIDSELEMENT',
  'IFCRELFILLSELEMENT',
]);

/** Entity names of geometry, placement, representation and presentation. Not values. */
const GEOMETRY =
  /PLACEMENT|REPRESENTATION|SHAPE|CARTESIAN|DIRECTION|PROFILEDEF|SOLID|POLYLINE|POLYCURVE|POLYLOOP|FACE|SHELL|BREP|CURVE|SURFACE|STYLE|COLOUR|MAPPEDITEM|OPERATOR|BOOLEANRESULT|CLIPPINGRESULT|HALFSPACE|PLANE|CIRCLE|ELLIPSE|^IFCLINE$|VECTOR|BOUNDINGBOX|PRESENTATION|POINT|VERTEX|EDGE|LOOP|TESSELLAT|FACESET|INDEXED|SPLINE|TEXTLITERAL|GRIDAXIS|TEXTURE|SWEPT|REVOLVED|EXTRUDED|FILLAREA|HATCH|LIGHTSOURCE|BLOCK|SPHERE|CONE|CYLINDER|PYRAMID/;

/** Labels for the value types a property commonly carries, in the specification's spelling. */
const VALUE_TYPE_LABEL: Record<string, string> = {
  IFCLABEL: 'IfcLabel',
  IFCTEXT: 'IfcText',
  IFCIDENTIFIER: 'IfcIdentifier',
  IFCBOOLEAN: 'IfcBoolean',
  IFCLOGICAL: 'IfcLogical',
};

/* ------------------------------------------------------------------ values */

/** Every id a value refers to, also inside a typed list (`IFCPROPERTYSETDEFINITIONSET((#1,#2))`). */
function refsDeep(value: SpfValue | undefined): number[] {
  if (!value) return [];
  if (value.kind === 'ref') return [value.id];
  if (value.kind === 'list' || value.kind === 'typed') return value.items.flatMap(refsDeep);
  return [];
}

/**
 * `raw × scale^power` without the binary noise of multiplying by 0.001: with a decimal prefix the
 * division by 1000 gives the number a person writes (885 mm → 0.885, not 0.8850000000000001).
 */
function scaled(raw: number, scale: number, power: number): number {
  if (power === 0 || scale === 1) return raw;
  const inverse = 1 / scale;
  const whole = Math.round(inverse);
  if (scale < 1 && Math.abs(inverse - whole) < 1e-9) return raw / whole ** power;
  return raw * scale ** power;
}

function powerOf(unit: string | null): number {
  return unit === 'm' ? 1 : unit === 'm²' ? 2 : unit === 'm³' ? 3 : 0;
}

/** A number from the file with its measure type; scaled only when the measure says what it is. */
function numberValue(
  measure: string,
  raw: number,
  scale: number,
  ownUnit: boolean,
): Pick<FullValue, 'value' | 'unit' | 'measure' | 'raw'> {
  const exact = exactValue(measure, raw, scale);
  if (ownUnit || exact.unit === null) {
    return { value: raw, unit: null, measure: exact.measureLabel, raw: null };
  }
  const value = scaled(raw, scale, powerOf(exact.unit));
  return { value, unit: exact.unit, measure: exact.measureLabel, raw: value === raw ? null : raw };
}

function typeName(type: string): string {
  return VALUE_TYPE_LABEL[type] ?? type;
}

/** An attribute value that is a value: text, number, enum, typed value or a list of those. */
function scalarOf(
  raw: SpfValue | undefined,
  scale: number,
): Pick<FullValue, 'value' | 'unit' | 'measure' | 'raw'> | null {
  if (!raw) return null;
  switch (raw.kind) {
    case 'string':
      return raw.value.trim() === '' ? null : { value: raw.value.trim(), unit: null, measure: '', raw: null };
    case 'number':
      return { value: raw.value, unit: null, measure: '', raw: null };
    case 'enum':
      return { value: raw.value, unit: null, measure: '', raw: null };
    case 'typed': {
      const exact = exactOfTyped(raw, scale);
      if (exact) return numberValue(raw.type, exact.raw, scale, false);
      const text = propertyText(raw).trim();
      return text === '' ? null : { value: text, unit: null, measure: typeName(raw.type), raw: null };
    }
    case 'list': {
      if (raw.items.length === 0 || refsDeep(raw).length > 0) return null;
      const parts = raw.items.map((item) => scalarOf(item, scale));
      if (parts.some((part) => part === null)) return null;
      return {
        value: parts.map((part) => String(part?.value ?? '')).join(', '),
        unit: null,
        measure: '',
        raw: null,
      };
    }
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ definitions */

interface DefinitionRead {
  values: (FullValue & { entity: number })[];
}

/**
 * One property, a complex property flattened as `Complex.Name`. Unread kinds are collected in
 * `stats`, never turned into text.
 */
function readPropertyInto(
  model: SpfModel,
  property: SpfEntity,
  setName: string,
  prefix: string,
  scale: number,
  stats: FullStats,
  out: DefinitionRead['values'],
  seen: Set<number>,
): void {
  if (seen.has(property.id)) return;
  seen.add(property.id);
  if (str(property.attributes[PROPERTY_DESCRIPTION]).trim() !== '') stats.descriptions += 1;

  if (property.type === 'IFCCOMPLEXPROPERTY') {
    const name = str(property.attributes[PROPERTY_NAME]);
    const before = out.length;
    for (const child of refs(property.attributes[COMPLEX_PROPERTIES])) {
      const entity = model.entities.get(child);
      if (!entity) continue;
      readPropertyInto(model, entity, setName, `${prefix}${name}.`, scale, stats, out, seen);
    }
    // A definition is read only once it is attached to an object, so a complex property with a
    // part read is written.
    if (out.length > before) stats.propertiesWritten.add(property.id);
    return;
  }

  const read = readProperty(property, scale);
  if (!read || read.name === '') return;
  const name = `${prefix}${read.name}`;
  const base = { key: `pset:${setName}.${name}`, origin: 'eigenschaft' as const, set: setName, name, entity: property.id };
  const value = read.value;
  if (value.kind === 'unread') {
    const kind = stats.unreadKinds.get(value.type) ?? new Set<number>();
    kind.add(property.id);
    stats.unreadKinds.set(value.type, kind);
    return;
  }
  if (value.kind === 'single') {
    const nominal = property.attributes[2];
    const ownUnit = (property.attributes[SINGLE_UNIT]?.kind ?? 'null') === 'ref';
    if (value.exact) {
      if (ownUnit) stats.ownUnit += 1;
      out.push({ ...base, ...numberValue(value.exact.measure, value.exact.raw, scale, ownUnit) });
    } else {
      const text = value.text.trim();
      if (text === '') stats.emptyProperties += 1;
      out.push({
        ...base,
        value: text === '' ? null : text,
        unit: null,
        measure: nominal?.kind === 'typed' ? typeName(nominal.type) : '',
        raw: null,
      });
    }
    return;
  }
  const text = value.text.trim();
  if (text === '') stats.emptyProperties += 1;
  out.push({ ...base, value: text === '' ? null : text, unit: null, measure: '', raw: null });
}

function readDefinition(
  model: SpfModel,
  definition: SpfEntity,
  scale: number,
  stats: FullStats,
): DefinitionRead {
  const out: DefinitionRead['values'] = [];
  const setName = str(definition.attributes[SET_NAME]);
  if (definition.type === 'IFCPROPERTYSET') {
    const seen = new Set<number>();
    for (const id of refs(definition.attributes[PSET_PROPERTIES])) {
      const property = model.entities.get(id);
      if (property) readPropertyInto(model, property, setName, '', scale, stats, out, seen);
    }
    return { values: out };
  }
  if (definition.type === 'IFCELEMENTQUANTITY') {
    for (const id of refs(definition.attributes[QSET_QUANTITIES])) {
      const quantity = model.entities.get(id);
      if (!quantity) continue;
      if (!QUANTITY_MEASURES[quantity.type]) {
        const kind = stats.unreadKinds.get(quantity.type) ?? new Set<number>();
        kind.add(quantity.id);
        stats.unreadKinds.set(quantity.type, kind);
        continue;
      }
      if (str(quantity.attributes[QUANTITY_DESCRIPTION]).trim() !== '') stats.descriptions += 1;
      const name = str(quantity.attributes[QUANTITY_NAME]);
      const raw = num(quantity.attributes[QUANTITY_VALUE]);
      const ownUnit = quantity.attributes[QUANTITY_UNIT]?.kind === 'ref';
      if (ownUnit && raw != null) stats.ownUnit += 1;
      const base = { key: `qto:${setName}.${name}`, origin: 'menge' as const, set: setName, name, entity: quantity.id };
      out.push(
        raw == null
          ? { ...base, value: null, unit: null, measure: QUANTITY_MEASURES[quantity.type]?.label ?? '', raw: null }
          : { ...base, ...numberValue(quantity.type, raw, scale, ownUnit) },
      );
    }
    return { values: out };
  }
  const kind = stats.unreadDefinitions.get(definition.type) ?? new Set<number>();
  kind.add(definition.id);
  stats.unreadDefinitions.set(definition.type, kind);
  return { values: out };
}

/* ------------------------------------------------------------------ relations */

function objectLabel(model: SpfModel, id: number): string {
  const entity = model.entities.get(id);
  if (!entity) return `#${id}`;
  const name = str(entity.attributes[2]).trim() || str(entity.attributes[0]).trim() || `#${id}`;
  return `${name} (${typeLabel(entity.type)})`;
}

function addTo(map: Map<number, string[]>, id: number, text: string): void {
  const list = map.get(id) ?? [];
  if (!list.includes(text)) list.push(text);
  map.set(id, list);
}

interface Relations {
  groups: Map<number, string[]>;
  wholes: Map<number, string[]>;
  hosts: Map<number, string[]>;
  openingHosts: Map<number, string[]>;
}

/** Group, whole and host per object, read from the relations whose positions are given above. */
export function relationsByObject(model: SpfModel): Relations {
  const groups = new Map<number, string[]>();
  for (const type of ['IFCRELASSIGNSTOGROUP', 'IFCRELASSIGNSTOGROUPBYFACTOR']) {
    for (const relation of entitiesOfType(model, type)) {
      const group = refs(relation.attributes[GROUP_RELATING])[0];
      if (group === undefined) continue;
      const label = objectLabel(model, group);
      for (const id of refs(relation.attributes[GROUP_RELATED])) addTo(groups, id, label);
    }
  }
  const wholes = new Map<number, string[]>();
  for (const relation of entitiesOfType(model, 'IFCRELAGGREGATES')) {
    const whole = refs(relation.attributes[AGG_RELATING])[0];
    if (whole === undefined) continue;
    const label = objectLabel(model, whole);
    for (const id of refs(relation.attributes[AGG_RELATED])) addTo(wholes, id, label);
  }
  const hostOfOpening = new Map<number, number[]>();
  const openingHosts = new Map<number, string[]>();
  for (const relation of entitiesOfType(model, 'IFCRELVOIDSELEMENT')) {
    const host = refs(relation.attributes[VOIDS_HOST])[0];
    const opening = refs(relation.attributes[VOIDS_OPENING])[0];
    if (host === undefined || opening === undefined) continue;
    hostOfOpening.set(opening, [...(hostOfOpening.get(opening) ?? []), host]);
    addTo(openingHosts, opening, objectLabel(model, host));
  }
  const hosts = new Map<number, string[]>();
  for (const relation of entitiesOfType(model, 'IFCRELFILLSELEMENT')) {
    const opening = refs(relation.attributes[FILLS_OPENING])[0];
    const element = refs(relation.attributes[FILLS_ELEMENT])[0];
    if (opening === undefined || element === undefined) continue;
    for (const host of hostOfOpening.get(opening) ?? []) addTo(hosts, element, objectLabel(model, host));
  }
  return { groups, wholes, hosts, openingHosts };
}

function classificationText(entry: { system: string; identification: string; name: string }): string {
  const item = [entry.identification, entry.name].filter((part) => part !== '').join(' ');
  if (entry.system === '') return item;
  return item === '' ? entry.system : `${entry.system}: ${item}`;
}

/* ------------------------------------------------------------------ readout */

function emptyStats(): FullStats {
  return {
    propertiesInFile: new Map(),
    propertiesWritten: new Set(),
    quantitiesInFile: new Map(),
    quantitiesWritten: new Set(),
    unreadKinds: new Map(),
    orphanSets: [],
    unreadDefinitions: new Map(),
    descriptions: 0,
    ownUnit: 0,
    emptyProperties: 0,
    relations: new Map(),
    otherBoundaries: 0,
    geometry: new Map(),
    other: new Map(),
  };
}

/** Classes that are property set definitions, not objects (`IfcDoorLiningProperties`). */
function isDefinitionClass(type: string): boolean {
  return /PROPERTIES$|PROPERTYSET$|QUANTITY$/.test(type);
}

/**
 * Read every object of the model with every value: attributes, properties and quantities (its own,
 * then its type object's — relation-assigned and `HasPropertySets` — where the object has none of
 * that key), and its relations (storey, rooms, type, material, classification, group, whole, host).
 */
export function readModelComplete(model: SpfModel, options: { scale?: number } = {}): FullReadout {
  const scale = options.scale ?? lengthScale(model).scale;
  const stats = emptyStats();

  // Definitions per object: the relations first, then a type object's own HasPropertySets.
  const definitionsOf = new Map<number, number[]>();
  const attach = (object: number, definition: number) => {
    const list = definitionsOf.get(object) ?? [];
    if (!list.includes(definition)) list.push(definition);
    definitionsOf.set(object, list);
  };
  for (const relation of entitiesOfType(model, 'IFCRELDEFINESBYPROPERTIES')) {
    const definitions = refsDeep(relation.attributes[DEF_RELATING]);
    for (const object of refs(relation.attributes[DEF_RELATED])) {
      for (const definition of definitions) attach(object, definition);
    }
  }

  const classes = elementTypes(model, { acceptInvalidGlobalId: true })
    .map((entry) => entry.type)
    .filter((type) => !isDefinitionClass(type));
  for (const type of classes) {
    if (!isTypeObjectClass(type)) continue;
    for (const entity of entitiesOfType(model, type)) {
      for (const definition of refsDeep(entity.attributes[TYPE_HAS_PROPERTY_SETS])) {
        attach(entity.id, definition);
      }
    }
  }

  const definitionCache = new Map<number, DefinitionRead>();
  const definitionRead = (id: number): DefinitionRead => {
    const cached = definitionCache.get(id);
    if (cached) return cached;
    const entity = model.entities.get(id);
    const read = entity ? readDefinition(model, entity, scale, stats) : { values: [] };
    definitionCache.set(id, read);
    return read;
  };

  const typeOf = typesByObject(model);
  const classification = classificationIndex(model, typeOf);
  const storeys = storeysByElement(model);
  const rooms = roomsByElement(model, readBoundaries(model, scale));
  const materials = materialsByElement(model);
  const relations = relationsByObject(model);

  const ownValues = (id: number): (FullValue & { entity: number })[] =>
    (definitionsOf.get(id) ?? []).flatMap((definition) => definitionRead(definition).values);

  const byType = new Map<string, FullObject[]>();
  const objectIds = new Set<number>();
  for (const type of classes) {
    const objects: FullObject[] = [];
    for (const entity of entitiesOfType(model, type)) {
      objectIds.add(entity.id);
      const values: FullValue[] = [];
      const named = namedAttributesOf(entity.type);
      const namedIndex = new Set(named.map((attribute) => attribute.index));
      for (const attribute of named) {
        const raw = entity.attributes[attribute.index];
        const read = attribute.length
          ? (() => {
              const n = num(raw);
              return n == null ? null : numberValue(attribute.measure ?? 'IFCLENGTHMEASURE', n, scale, false);
            })()
          : scalarOf(raw, scale);
        if (!read) continue;
        values.push({ key: `attr:${attribute.name}`, origin: 'attribut', set: '', name: attribute.name, ...read });
      }
      entity.attributes.forEach((raw, index) => {
        if (namedIndex.has(index) || index === 1) return;
        const read = scalarOf(raw, scale);
        if (!read) return;
        const name = `Attribut ${index + 1} (ohne Namen)`;
        values.push({ key: `attr:${name}`, origin: 'attribut', set: '', name, ...read });
      });

      const context = (key: string, name: string, list: readonly string[] | undefined | string) => {
        const text = typeof list === 'string' ? list : (list ?? []).join(' / ');
        if (text.trim() === '') return;
        values.push({ key, origin: 'beziehung', set: '', name, value: text, unit: null, measure: '', raw: null });
      };
      const typeId = typeOf.get(entity.id);
      context('ctx:geschoss', 'Geschoss', storeys.get(entity.id) ?? '');
      context('ctx:raeume', 'Räume', rooms.get(entity.id));
      if (typeId !== undefined) {
        const typeObject = model.entities.get(typeId);
        context('ctx:typ', 'Typ (IfcTypeObject)', typeObject ? str(typeObject.attributes[2]).trim() : '');
      }
      context(
        'ctx:material',
        'Material',
        materials.get(entity.id) ?? (typeId === undefined ? undefined : materials.get(typeId)),
      );
      context('ctx:klassifikation', 'Klassifikation', [
        ...new Set(classification(entity.id).map(classificationText).filter((text) => text !== '')),
      ]);
      context('ctx:gruppe', 'Gruppe/System/Zone', relations.groups.get(entity.id));
      context('ctx:teil_von', 'Teil von', relations.wholes.get(entity.id));
      context('ctx:eingebaut_in', 'Eingebaut in', relations.hosts.get(entity.id));
      context('ctx:oeffnung_in', 'Öffnung in', relations.openingHosts.get(entity.id));

      const own = ownValues(entity.id);
      const ownKeys = new Set(own.map((value) => value.key));
      const inherited =
        typeId === undefined
          ? []
          : ownValues(typeId)
              .filter((value) => !ownKeys.has(value.key))
              .map((value) => ({ ...value, origin: 'typ' as const }));
      for (const value of [...own, ...inherited]) {
        const { entity: source, ...rest } = value;
        if (value.key.startsWith('qto:')) stats.quantitiesWritten.add(source);
        else stats.propertiesWritten.add(source);
        values.push(rest);
      }

      const object: FullObject = {
        id: entity.id,
        type: entity.type,
        globalId: str(entity.attributes[0]),
        name: str(entity.attributes[2]).trim(),
        values,
      };
      if (hasInvalidGlobalId(entity)) {
        object.globalIdIssue = `GlobalId ungültig (${object.globalId.length} statt 22 Zeichen)`;
      }
      objects.push(object);
    }
    byType.set(type, objects);
  }

  collectEntityStats(model, stats, objectIds, definitionsOf);
  return { scale, byType, stats };
}

/** Counts every entity of the file into one of the report's groups. */
function collectEntityStats(
  model: SpfModel,
  stats: FullStats,
  objectIds: ReadonlySet<number>,
  definitionsOf: ReadonlyMap<number, number[]>,
): void {
  const attached = new Set<number>();
  for (const [object, definitions] of definitionsOf) {
    if (objectIds.has(object)) for (const definition of definitions) attached.add(definition);
  }
  const bump = (map: Map<string, number>, type: string, by = 1) => map.set(type, (map.get(type) ?? 0) + by);

  for (const [type, ids] of model.byType) {
    if (PROPERTY_ENTITIES.has(type)) {
      bump(stats.propertiesInFile, type, ids.length);
      continue;
    }
    if (isQuantityEntity(type)) {
      bump(stats.quantitiesInFile, type, ids.length);
      continue;
    }
    if (type === 'IFCPROPERTYSET' || type === 'IFCELEMENTQUANTITY') {
      for (const id of ids) {
        if (attached.has(id)) continue;
        const entity = model.entities.get(id);
        stats.orphanSets.push({ id, name: entity ? str(entity.attributes[SET_NAME]) : '', type });
      }
      continue;
    }
    if (type.startsWith('IFCREL')) {
      stats.relations.set(type, { count: ids.length, read: READ_RELATIONS.has(type) });
      if (type === 'IFCRELSPACEBOUNDARY') {
        for (const id of ids) {
          const element = model.entities.get(refs(model.entities.get(id)?.attributes[BOUNDARY_ELEMENT])[0] ?? -1);
          if (element?.type !== 'IFCDOOR' && element?.type !== 'IFCWINDOW') stats.otherBoundaries += 1;
        }
      }
      continue;
    }
    const first = model.entities.get(ids[0] ?? -1);
    if (first && objectIds.has(first.id)) continue;
    if (isDefinitionClass(type)) {
      // Attached definitions of an unread kind are already in `unreadDefinitions`.
      const set = stats.unreadDefinitions.get(type) ?? new Set<number>();
      for (const id of ids) set.add(id);
      stats.unreadDefinitions.set(type, set);
      continue;
    }
    if (GEOMETRY.test(type)) bump(stats.geometry, type, ids.length);
    else bump(stats.other, type, ids.length);
  }
}
