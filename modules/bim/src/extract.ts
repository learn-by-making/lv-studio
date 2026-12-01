import type { Warning } from '@lv-studio/module-api';
import { readFootprints } from './plan.js';
import { readProperty, type UnreadProperty } from './properties.js';
import { globalIdIssues } from './relations.js';
import { entitiesOfType, num, parseSpf, refs, type SpfEntity, type SpfModel, str } from './spf.js';
import {
  type IfcBuildingOpening,
  type IfcOpeningData,
  type IfcQuantity,
  type IfcSpaceData,
  ROOM_DATA_VERSION,
  type RoomDataFile,
} from './types.js';

/**
 * Pull room data out of an IFC model.
 *
 * Everything read here is an attribute, a quantity or a property — never
 * geometry. In practice that covers well-maintained models and openly fails on
 * models that carry rooms as solids only, which is the honest behaviour: a
 * guessed area is worse than a reported gap.
 */

const PRODUCED_BY = 'LV-Studio bim 0.4.0';

/* IfcSpace attribute positions (IFC2x3 and IFC4 agree up to LongName). */
const SPACE_GLOBAL_ID = 0;
const SPACE_NAME = 2;
const SPACE_LONG_NAME = 7;

/* IfcRelAggregates: RelatingObject, RelatedObjects. */
const AGG_RELATING = 4;
const AGG_RELATED = 5;

/* IfcRelDefinesByProperties: RelatedObjects, RelatingPropertyDefinition. */
const DEF_RELATED = 4;
const DEF_RELATING = 5;

/* IfcRelSpaceBoundary: RelatingSpace, RelatedBuildingElement. */
const BOUND_SPACE = 4;
const BOUND_ELEMENT = 5;

/* IfcDoor / IfcWindow: OverallHeight, OverallWidth. */
const OPENING_TYPE = 4;
const OPENING_HEIGHT = 8;
const OPENING_WIDTH = 9;

/* IfcPropertySet: Name, HasProperties. IfcElementQuantity: Name(2), Quantities(5). */
const PSET_NAME = 2;
const PSET_PROPERTIES = 4;
const QSET_NAME = 2;
const QSET_QUANTITIES = 5;

/* Property values — single, enumerated, list, bounded — are read in properties.ts. */

/* IfcQuantity*: Name(0), Description(1), Unit(2), Value(3). */
const QUANTITY_NAME = 0;
const QUANTITY_VALUE = 3;

const QUANTITY_KIND: Record<string, IfcQuantity['kind']> = {
  IFCQUANTITYAREA: 'area',
  IFCQUANTITYLENGTH: 'length',
  IFCQUANTITYVOLUME: 'volume',
  IFCQUANTITYCOUNT: 'count',
  IFCQUANTITYWEIGHT: 'weight',
  IFCQUANTITYTIME: 'time',
};

const SI_PREFIX: Record<string, number> = {
  MILLI: 0.001,
  CENTI: 0.01,
  DECI: 0.1,
  DECA: 10,
  HECTO: 100,
  KILO: 1000,
};

/**
 * Factor that turns the model's length unit into metres.
 *
 * Models authored in millimetres are common, and a door of "2150" read as
 * metres would silently produce an opening of 2150 m². Conversion-based units
 * (feet, inches) are reported rather than converted, because getting an imperial
 * factor subtly wrong is exactly the kind of error nobody notices.
 */
export function lengthScale(model: SpfModel): { scale: number; warning: Warning | null } {
  for (const unit of entitiesOfType(model, 'IFCSIUNIT')) {
    const unitType = str(unit.attributes[1]);
    if (unitType !== 'LENGTHUNIT') continue;
    const prefix = str(unit.attributes[2]);
    if (prefix === '') return { scale: 1, warning: null };
    const factor = SI_PREFIX[prefix.toUpperCase()];
    if (factor === undefined) {
      return {
        scale: 1,
        warning: {
          kind: 'unit',
          text: `Unbekanntes Längeneinheiten-Präfix „${prefix}“`,
          hint: 'Es wird mit Metern gerechnet. Bitte die Mengen stichprobenartig prüfen.',
        },
      };
    }
    return { scale: factor, warning: null };
  }

  for (const unit of entitiesOfType(model, 'IFCCONVERSIONBASEDUNIT')) {
    if (str(unit.attributes[1]) !== 'LENGTHUNIT') continue;
    return {
      scale: 1,
      warning: {
        kind: 'unit',
        text: `Längeneinheit ist eine umgerechnete Einheit („${str(unit.attributes[2])}“)`,
        hint: 'Diese Umrechnung wird nicht unterstützt. Modell in SI-Einheiten exportieren oder Mengen von Hand prüfen.',
      },
    };
  }

  return {
    scale: 1,
    warning: {
      kind: 'unit',
      text: 'Keine Längeneinheit im Modell gefunden',
      hint: 'Es wird mit Metern gerechnet.',
    },
  };
}

/** Storey name per space, from the IfcRelAggregates that nests spaces in storeys. */
export function storeysBySpace(model: SpfModel): Map<number, string> {
  const out = new Map<number, string>();
  for (const relation of entitiesOfType(model, 'IFCRELAGGREGATES')) {
    const parentId = refs(relation.attributes[AGG_RELATING])[0];
    if (parentId === undefined) continue;
    const parent = model.entities.get(parentId);
    if (parent?.type !== 'IFCBUILDINGSTOREY') continue;
    const storeyName =
      str(parent.attributes[SPACE_NAME]) || str(parent.attributes[SPACE_LONG_NAME]);
    for (const childId of refs(relation.attributes[AGG_RELATED])) {
      out.set(childId, storeyName);
    }
  }
  return out;
}

export interface Definitions {
  properties: Map<number, Record<string, string>>;
  quantities: Map<number, IfcQuantity[]>;
  /** Properties of a kind this reader does not read, each with its reason. */
  unread: UnreadProperty[];
}

/** Property sets and quantity sets per object, via IfcRelDefinesByProperties. */
export function definitionsByObject(model: SpfModel, scale: number): Definitions {
  const properties = new Map<number, Record<string, string>>();
  const quantities = new Map<number, IfcQuantity[]>();
  const unread: UnreadProperty[] = [];

  for (const relation of entitiesOfType(model, 'IFCRELDEFINESBYPROPERTIES')) {
    const definitionId = refs(relation.attributes[DEF_RELATING])[0];
    if (definitionId === undefined) continue;
    const definition = model.entities.get(definitionId);
    if (!definition) continue;
    const objects = refs(relation.attributes[DEF_RELATED]);

    if (definition.type === 'IFCPROPERTYSET') {
      const setName = str(definition.attributes[PSET_NAME]);
      const collected: Record<string, string> = {};
      for (const propertyId of refs(definition.attributes[PSET_PROPERTIES])) {
        const property = model.entities.get(propertyId);
        if (!property) continue;
        // Single, enumerated, list and bounded values as text; a kind that
        // is not read is collected with its reason, never turned into text.
        const read = readProperty(property, scale);
        if (!read || read.name === '') continue;
        const key = `${setName}.${read.name}`;
        if (read.value.kind === 'unread') {
          unread.push({ key, type: read.value.type, reason: read.value.reason, objects });
          continue;
        }
        collected[key] = read.value.text;
      }
      for (const objectId of objects) {
        properties.set(objectId, { ...(properties.get(objectId) ?? {}), ...collected });
      }
      continue;
    }

    if (definition.type === 'IFCELEMENTQUANTITY') {
      const setName = str(definition.attributes[QSET_NAME]);
      const collected: IfcQuantity[] = [];
      for (const quantityId of refs(definition.attributes[QSET_QUANTITIES])) {
        const quantity = model.entities.get(quantityId);
        if (!quantity) continue;
        const kind = QUANTITY_KIND[quantity.type];
        if (!kind) continue;
        const raw = num(quantity.attributes[QUANTITY_VALUE]);
        if (raw == null) continue;
        // Areas scale with the square of the length factor, volumes with the cube.
        const factor =
          kind === 'area'
            ? scale * scale
            : kind === 'volume'
              ? scale ** 3
              : kind === 'length'
                ? scale
                : 1;
        collected.push({
          name: str(quantity.attributes[QUANTITY_NAME]),
          value: raw * factor,
          kind,
          set: setName,
        });
      }
      for (const objectId of objects) {
        quantities.set(objectId, [...(quantities.get(objectId) ?? []), ...collected]);
      }
    }
  }

  return { properties, quantities, unread };
}

/**
 * Doors and windows per space, from IfcRelSpaceBoundary plus the elements'
 * OverallWidth/OverallHeight attributes.
 *
 * This is the one place where IFC gives opening sizes without geometry. A model
 * without space boundaries yields no openings, which means wall deductions
 * would be zero — reported as a warning, never passed off as "no openings".
 */
/** One boundary, read into the pieces both views need. */
export interface BoundaryRead {
  spaceId: number;
  elementId: number;
  kind: 'door' | 'window';
  label: string;
  objectType: string;
  width: number | null;
  height: number | null;
  area: number | null;
  external: boolean;
  virtual: boolean;
}

/** `.PHYSICAL.` / `.VIRTUAL.` and `.INTERNAL.` / `.EXTERNAL.`. */
const BOUND_PHYSICAL = 7;
const BOUND_INTERNAL = 8;

export function readBoundaries(model: SpfModel, scale: number): BoundaryRead[] {
  const out: BoundaryRead[] = [];

  for (const boundary of entitiesOfType(model, 'IFCRELSPACEBOUNDARY')) {
    const spaceId = refs(boundary.attributes[BOUND_SPACE])[0];
    const elementId = refs(boundary.attributes[BOUND_ELEMENT])[0];
    if (spaceId === undefined || elementId === undefined) continue;
    const element = model.entities.get(elementId);
    if (!element) continue;
    const kind =
      element.type === 'IFCDOOR' ? 'door' : element.type === 'IFCWINDOW' ? 'window' : null;
    if (!kind) continue;

    const rawHeight = num(element.attributes[OPENING_HEIGHT]);
    const rawWidth = num(element.attributes[OPENING_WIDTH]);
    const height = rawHeight == null ? null : rawHeight * scale;
    const width = rawWidth == null ? null : rawWidth * scale;

    out.push({
      spaceId,
      elementId,
      kind,
      label: str(element.attributes[SPACE_NAME]) || str(element.attributes[7]),
      objectType: str(element.attributes[OPENING_TYPE]),
      width,
      height,
      area: width == null || height == null ? null : Math.round(width * height * 100) / 100,
      external: str(boundary.attributes[BOUND_INTERNAL]).toUpperCase().includes('EXTERNAL'),
      virtual: str(boundary.attributes[BOUND_PHYSICAL]).toUpperCase().includes('VIRTUAL'),
    });
  }

  return out;
}

/** The per-room view: what the wall deductions consume. */
function openingsBySpace(boundaries: readonly BoundaryRead[]): Map<number, IfcOpeningData[]> {
  const out = new Map<number, IfcOpeningData[]>();
  for (const boundary of boundaries) {
    out.set(boundary.spaceId, [
      ...(out.get(boundary.spaceId) ?? []),
      {
        kind: boundary.kind,
        label: boundary.label,
        width: boundary.width,
        height: boundary.height,
        area: boundary.area,
      },
    ]);
  }
  return out;
}

/**
 * The building-model view: one object per element, with **both** rooms.
 *
 * A real export writes one boundary per side, so an internal door appears
 * twice and the two rows together say which rooms it connects. Reading the
 * same boundaries grouped by element rather than by space is all it takes —
 * the relation was in the file the whole time.
 */
function buildingOpenings(
  model: SpfModel,
  boundaries: readonly BoundaryRead[],
  numberOf: (spaceId: number) => string,
): IfcBuildingOpening[] {
  const byElement = new Map<number, BoundaryRead[]>();
  for (const boundary of boundaries) {
    byElement.set(boundary.elementId, [...(byElement.get(boundary.elementId) ?? []), boundary]);
  }

  const out: IfcBuildingOpening[] = [];
  for (const [elementId, group] of byElement) {
    const first = group[0] as BoundaryRead;
    const element = model.entities.get(elementId);
    const rooms = [...new Set(group.map((entry) => numberOf(entry.spaceId)))].filter(
      (room) => room !== '',
    );
    out.push({
      globalId: element ? str(element.attributes[0]) : '',
      kind: first.kind,
      label: first.label,
      objectType: first.objectType,
      width: first.width,
      height: first.height,
      area: first.area,
      rooms,
      // One room plus an external boundary is complete, not short.
      external: group.some((entry) => entry.external),
      virtual: group.every((entry) => entry.virtual),
    });
  }

  return out;
}

function spaceNumber(space: SpfEntity, index: number): string {
  const name = str(space.attributes[SPACE_NAME]).trim();
  if (name !== '') return name;
  return `IFC-${index + 1}`;
}

/** Read an IFC file into room data. */
export function extractRoomData(ifcText: string, fileName: string): RoomDataFile {
  const model = parseSpf(ifcText);
  const warnings: Warning[] = [];

  const { scale, warning: unitWarning } = lengthScale(model);
  if (unitWarning) warnings.push(unitWarning);

  const spaces = entitiesOfType(model, 'IFCSPACE');
  if (spaces.length === 0) {
    warnings.push({
      kind: 'spaces',
      text: 'Das Modell enthält keine Räume (IfcSpace)',
      hint: 'Ohne IfcSpace lassen sich keine Raumdaten lesen. Räume im Autorensystem anlegen und erneut exportieren.',
    });
  }

  const storeys = storeysBySpace(model);
  const { properties, quantities, unread } = definitionsByObject(model, scale);

  // The room's own outline, where the file carries one. Offered as the last
  // entry in the quantity list, never ahead of a declared base quantity: a
  // shoelace area of the space profile and a `NetFloorArea` the author stood
  // behind are two different numbers, and `Geometrie.Fläche` in the
  // provenance column is what keeps them apart.
  const footprints = new Map(
    readFootprints(model, scale).rooms.map((room) => [room.spaceId, room]),
  );
  // Read once, grouped two ways: per room for the wall deductions, per
  // element for the building model's relations.
  const boundaries = readBoundaries(model, scale);
  const openings = openingsBySpace(boundaries);

  const seen = new Map<string, string>();
  const out: IfcSpaceData[] = spaces.map((space, index) => {
    const number = spaceNumber(space, index);
    const name = str(space.attributes[SPACE_LONG_NAME]).trim();

    const previous = seen.get(number);
    if (previous !== undefined) {
      warnings.push({
        kind: 'duplicate',
        text: `Raumnummer doppelt im Modell: ${number} (${previous} und ${name})`,
        hint: 'Beide Räume werden übernommen. Bitte im Modell korrigieren, sonst ist die Zuordnung zum LV nicht eindeutig.',
      });
    } else {
      seen.set(number, name);
    }

    const footprint = footprints.get(space.id);
    const fromGeometry: IfcQuantity[] = footprint
      ? [
          { name: 'Fläche', value: footprint.area, kind: 'area', set: 'Geometrie' },
          { name: 'Umfang', value: footprint.perimeter, kind: 'length', set: 'Geometrie' },
          ...(footprint.height == null
            ? []
            : ([
                { name: 'Höhe', value: footprint.height, kind: 'length', set: 'Geometrie' },
              ] as IfcQuantity[])),
        ]
      : [];

    return {
      globalId: str(space.attributes[SPACE_GLOBAL_ID]),
      number,
      name,
      storey: storeys.get(space.id) ?? '',
      quantities: [...(quantities.get(space.id) ?? []), ...fromGeometry],
      properties: properties.get(space.id) ?? {},
      openings: openings.get(space.id) ?? [],
    };
  });

  // „Without base quantities" still means without base quantities, even where
  // a footprint filled the gap: the two are different claims and the planner
  // should know which one the LV is standing on.
  const declared = new Set(
    [...quantities.entries()].filter(([, list]) => list.length > 0).map(([id]) => id),
  );
  const withoutQuantities = spaces.filter((space) => !declared.has(space.id));
  if (withoutQuantities.length > 0) {
    const covered = withoutQuantities.filter((space) => footprints.has(space.id)).length;
    warnings.push({
      kind: 'quantities',
      text: `${withoutQuantities.length} von ${out.length} Räumen ohne Basismengen`,
      hint:
        covered === 0
          ? 'LV-Studio liest Flächen und Umfänge aus den Basismengen (BaseQuantities). Im Autorensystem „Basismengen exportieren“ aktivieren.'
          : `Bei ${covered} davon ist die Fläche aus dem Raumumriss berechnet (Herkunft „Geometrie.Fläche“). Das ist die Fläche des Raumkörpers, nicht die vom Autorensystem deklarierte Nettogrundfläche — für eine Ausschreibung besser die Basismengen exportieren.`,
    });
  }

  const noFootprint = readFootprints(model, scale).skipped;
  if (noFootprint.length > 0 && spaces.length > 0) {
    warnings.push({
      kind: 'footprint',
      text: `${noFootprint.length} von ${spaces.length} Räumen ohne lesbaren Umriss`,
      hint: `Kein Grundriss und keine Fläche aus der Geometrie für: ${noFootprint
        .slice(0, 6)
        .map((entry) => `${entry.number} (${entry.reason})`)
        .join(', ')}${noFootprint.length > 6 ? ' …' : ''}.`,
    });
  }

  const withoutOpenings = out.filter((space) => space.openings.length === 0);
  if (out.length > 0 && withoutOpenings.length === out.length) {
    warnings.push({
      kind: 'openings',
      text: 'Keine Raumbegrenzungen (IfcRelSpaceBoundary) im Modell',
      hint: 'Ohne Türen und Fenster je Raum werden keine Öffnungen abgezogen. Entweder Raumbegrenzungen exportieren oder die Öffnungen als Eigenschaft am Raum pflegen.',
    });
  }

  const numberById = new Map(spaces.map((space, index) => [space.id, spaceNumber(space, index)]));
  const buildings = buildingOpenings(model, boundaries, (id) => numberById.get(id) ?? '');

  // An opening with one room and no external boundary is a model that only
  // recorded one side. Not an error, but the relation quantities it would
  // have fed cannot be derived — and that is better said than discovered in
  // the finished LV.
  const oneSided = buildings.filter((opening) => opening.rooms.length < 2 && !opening.external);
  if (oneSided.length > 0) {
    warnings.push({
      kind: 'oneSidedBoundary',
      text: `${oneSided.length} von ${buildings.length} Öffnungen mit nur einer Raumbegrenzung`,
      hint: `Betrifft ${oneSided
        .slice(0, 6)
        .map((opening) => opening.label || opening.globalId)
        .join(
          ', ',
        )}${oneSided.length > 6 ? ' …' : ''}. Ohne beide Räume entsteht daraus kein Übergangsprofil. Im Autorensystem beide Raumbegrenzungen je Bauteil exportieren.`,
    });
  }

  const virtual = buildings.filter((opening) => opening.virtual);
  if (virtual.length > 0) {
    warnings.push({
      kind: 'virtualBoundary',
      text: `${virtual.length} Öffnung(en) nur über virtuelle Raumbegrenzungen`,
      hint: 'Eine virtuelle Begrenzung beschreibt kein Bauteil. Die Öffnung wird mitgeführt und als solche gekennzeichnet — ob sie abzurechnen ist, entscheidest du.',
    });
  }

  warnings.push(...modelWarnings(model, unread));

  return {
    schemaVersion: ROOM_DATA_VERSION,
    source: { file: fileName, schema: model.schema, producedBy: PRODUCED_BY, lengthScale: scale },
    spaces: out,
    openings: buildings,
    warnings,
  };
}

/**
 * Warnings about the model itself rather than its rooms: GlobalIds that are
 * not 22 characters long (the objects are still read, decision 0024) and
 * properties of a kind this reader does not read. Both are named, never
 * silently dropped or turned into a value.
 */
export function modelWarnings(
  model: SpfModel,
  unread: readonly UnreadProperty[] = definitionsByObject(model, lengthScale(model).scale).unread,
): Warning[] {
  const warnings: Warning[] = [];
  const invalid = globalIdIssues(model);
  if (invalid.length > 0) {
    const lengths = [...new Set(invalid.map((issue) => issue.globalId.length))].sort();
    const byType = new Map<string, number>();
    for (const issue of invalid) byType.set(issue.type, (byType.get(issue.type) ?? 0) + 1);
    warnings.push({
      kind: 'globalId',
      text: `GlobalId ungültig (${lengths.join('/')} statt 22 Zeichen) bei ${invalid.length} Objekt(en)`,
      hint: `Betrifft ${[...byType.entries()]
        .map(([type, count]) => `${type} (${count})`)
        .join(
          ', ',
        )}. Die Objekte werden gelesen, aber Modellvergleich, BCF und Prüfstatus hängen an der GlobalId. Im Autorensystem neu exportieren.`,
    });
  }
  if (unread.length > 0) {
    const keys = [...new Set(unread.map((entry) => `${entry.key} (${entry.reason})`))];
    warnings.push({
      kind: 'unreadProperty',
      text: `${keys.length} Eigenschaft(en) nicht gelesen`,
      hint: `${keys.slice(0, 6).join(', ')}${keys.length > 6 ? ' …' : ''}. Diese Werte fehlen in Raum- und Elementlisten; sie werden nicht geraten.`,
    });
  }
  return warnings;
}
