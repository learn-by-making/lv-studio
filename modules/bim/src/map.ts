import {
  type BuildingOpening,
  type Opening,
  parseDe,
  type Room,
  round2,
} from '@lv-studio/lv-model';
import type { Warning } from '@lv-studio/module-api';
import type { IfcSpaceData, RoomDataFile } from './types.js';

/**
 * Turn IFC room data into the room list the surface-trades module consumes.
 *
 * The mapping is configuration, not code, because every office models rooms
 * slightly differently: which quantity holds the floor area, which property set
 * holds the floor finish. Each resolved value records where it came from, so
 * the planner can see whether a quantity is a real `NetFloorArea` from the
 * model or a fallback — the same traceability the spreadsheet path has.
 */

export interface SpaceMapping {
  /** Quantity names tried in order for the floor area. */
  floorArea: string[];
  perimeter: string[];
  height: string[];
  /** Property keys (`Pset.Property`) tried in order for each finish. */
  finishFloor: string[];
  finishWall: string[];
  finishCeiling: string[];
  finishSkirting: string[];
  /** Property holding openings in the `T 2,15; F 3,41 ×2` notation, if the office keeps them by hand. */
  openings: string[];
  usage: string[];
  note: string[];
}

/**
 * Defaults aimed at IFC4's `Qto_SpaceBaseQuantities` and
 * `Pset_SpaceCoveringRequirements`, with the IFC2x3 spellings behind them.
 * The property-set names still want checking against real exports from Revit,
 * ArchiCAD and Allplan — see `docs/bim-spike.md`.
 */
export function defaultMapping(): SpaceMapping {
  return {
    floorArea: ['NetFloorArea', 'GrossFloorArea', 'Area', 'Fläche'],
    perimeter: ['GrossPerimeter', 'NetPerimeter', 'Perimeter', 'Umfang'],
    // `Höhe` is last on purpose: it is the extrusion depth of the space solid,
    // which is a real number and not the same claim as a declared clear height.
    height: ['FinishCeilingHeight', 'ClearHeight', 'Height', 'GrossHeight', 'Lichte Höhe', 'Höhe'],
    finishFloor: [
      'Pset_SpaceCoveringRequirements.FloorCovering',
      'Pset_SpaceCommon.FloorCovering',
      'Raumbuch.Belag Boden',
    ],
    finishWall: [
      'Pset_SpaceCoveringRequirements.WallCovering',
      'Pset_SpaceCommon.WallCovering',
      'Raumbuch.Belag Wand',
    ],
    finishCeiling: [
      'Pset_SpaceCoveringRequirements.CeilingCovering',
      'Pset_SpaceCommon.CeilingCovering',
      'Raumbuch.Belag Decke',
    ],
    finishSkirting: ['Pset_SpaceCoveringRequirements.SkirtingBoard', 'Raumbuch.Sockel'],
    openings: ['Raumbuch.Öffnungen', 'Pset_SpaceCommon.Openings'],
    usage: ['Pset_SpaceCommon.Category', 'Raumbuch.Nutzungsart'],
    note: ['Pset_SpaceCommon.Reference', 'Raumbuch.Bemerkung'],
  };
}

/** Where one value came from, or `null` if nothing in the model provided it. */
export interface Provenance {
  field: string;
  from: string | null;
}

export interface MappedRooms {
  rooms: Room[];
  /**
   * The openings as objects of the building model, with the rooms they connect.
   *
   * The same boundaries that produced the per-room deductions, read the other
   * way round. This is what the relation positions — frame work, transition
   * profiles — are derived from, and it is the one thing a room-book table
   * cannot supply.
   */
  openings: BuildingOpening[];
  /** One entry per room, so the UI can show the source of every number. */
  provenance: Record<string, Provenance[]>;
  warnings: Warning[];
}

/**
 * Give every opening an id a human can find again.
 *
 * The element name first — that is the door number the planner knows. The
 * GlobalId only when there is no name, because an id nobody can read is still
 * better than two openings sharing one.
 */
function openingId(opening: { label: string; globalId: string }, taken: Set<string>): string {
  const base =
    opening.label.trim() !== '' ? opening.label.trim() : `IFC-${opening.globalId.slice(0, 8)}`;
  if (!taken.has(base)) {
    taken.add(base);
    return base;
  }
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${base}-${suffix}`;
    if (!taken.has(candidate)) {
      taken.add(candidate);
      return candidate;
    }
  }
}

function pickQuantity(
  space: IfcSpaceData,
  names: readonly string[],
): { value: number; from: string } | null {
  for (const name of names) {
    const found = space.quantities.find(
      (quantity) => quantity.name.toLowerCase() === name.toLowerCase(),
    );
    if (found) return { value: round2(found.value), from: `${found.set}.${found.name}` };
  }
  return null;
}

function pickProperty(
  space: IfcSpaceData,
  keys: readonly string[],
): { value: string; from: string } | null {
  for (const key of keys) {
    const direct = space.properties[key];
    if (direct !== undefined && direct !== '') return { value: direct, from: key };
  }
  // Fall back to a case-insensitive match on the property name alone, so a
  // differently named property set still works without reconfiguring.
  for (const key of keys) {
    const tail = (key.split('.').pop() ?? key).toLowerCase();
    for (const [actual, value] of Object.entries(space.properties)) {
      if (value === '') continue;
      if ((actual.split('.').pop() ?? actual).toLowerCase() === tail) {
        return { value, from: actual };
      }
    }
  }
  return null;
}

/** Render structured openings back into the notation the room list uses. */
export function renderOpenings(openings: readonly { kind: string; area: number | null }[]): string {
  const counts = new Map<string, number>();
  for (const opening of openings) {
    if (opening.area == null) continue;
    const key = `${opening.kind === 'door' ? 'T' : 'F'} ${opening.area.toFixed(2).replace('.', ',')}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([key, count]) => (count > 1 ? `${key} ×${count}` : key))
    .join('; ');
}

export function mapSpacesToRooms(
  file: RoomDataFile,
  mapping: SpaceMapping = defaultMapping(),
): MappedRooms {
  const warnings: Warning[] = [...file.warnings];
  const provenance: Record<string, Provenance[]> = {};
  const rooms: Room[] = [];
  const seen = new Set<string>();
  // Room numbers are not guaranteed unique in a model, and a duplicate gets a
  // suffixed id above. The openings must follow the same renaming, or a door
  // would point at a room that no longer carries that id.
  const idByNumber = new Map<string, string>();

  for (const space of file.spaces) {
    let id = space.number;
    if (seen.has(id)) {
      id = `${space.number}-${space.globalId.slice(0, 4)}`;
    }
    seen.add(id);
    if (!idByNumber.has(space.number)) idByNumber.set(space.number, id);

    const floorArea = pickQuantity(space, mapping.floorArea);
    const perimeter = pickQuantity(space, mapping.perimeter);
    const height = pickQuantity(space, mapping.height);
    const finishFloor = pickProperty(space, mapping.finishFloor);
    const finishWall = pickProperty(space, mapping.finishWall);
    const finishCeiling = pickProperty(space, mapping.finishCeiling);
    const finishSkirting = pickProperty(space, mapping.finishSkirting);
    const usage = pickProperty(space, mapping.usage);
    const note = pickProperty(space, mapping.note);
    const openingsProperty = pickProperty(space, mapping.openings);

    // Openings from space boundaries win: they are measured in the model.
    // A hand-kept property is the fallback for models without boundaries.
    let openings: Opening[] = space.openings
      .filter((opening) => opening.area != null)
      .map((opening) => ({ kind: opening.kind, area: opening.area }));
    let openingsRaw = renderOpenings(space.openings);
    let openingsFrom: string | null = openings.length > 0 ? 'IfcRelSpaceBoundary' : null;

    if (openings.length === 0 && openingsProperty) {
      openingsRaw = openingsProperty.value;
      openings = parseOpeningNotation(openingsProperty.value);
      openingsFrom = openingsProperty.from;
    }

    if (floorArea == null) {
      warnings.push({
        kind: 'quantity',
        text: `Bodenfläche fehlt: ${id} ${space.name}`,
        hint: `Keine der Mengen ${mapping.floorArea.join(', ')} am Raum gefunden. Positionen, die auf der Bodenfläche aufbauen, lassen diesen Raum aus.`,
      });
    }
    if (height == null) {
      warnings.push({
        kind: 'height',
        text: `Lichte Höhe fehlt: ${id} ${space.name}`,
        hint: 'Wandflächen für Putz und Anstrich dieses Raums werden nicht berechnet.',
      });
    }

    provenance[id] = [
      { field: 'floorArea', from: floorArea?.from ?? null },
      { field: 'perimeter', from: perimeter?.from ?? null },
      { field: 'height', from: height?.from ?? null },
      { field: 'finishFloor', from: finishFloor?.from ?? null },
      { field: 'finishWall', from: finishWall?.from ?? null },
      { field: 'finishCeiling', from: finishCeiling?.from ?? null },
      { field: 'finishSkirting', from: finishSkirting?.from ?? null },
      { field: 'openings', from: openingsFrom },
    ];

    rooms.push({
      id,
      number: space.number,
      name: space.name,
      storey: space.storey,
      floorArea: floorArea?.value ?? null,
      perimeter: perimeter?.value ?? null,
      height: height?.value ?? null,
      finishFloor: finishFloor?.value ?? '',
      finishWall: finishWall?.value ?? '',
      finishCeiling: finishCeiling?.value ?? '',
      finishSkirting: finishSkirting?.value ?? '',
      openingsRaw,
      openings,
      usage: usage?.value ?? '',
      // The GlobalId travels into the note, so a position can be traced back to
      // the element in the model even after the room list has been exported.
      note: [note?.value, `IFC ${space.globalId}`].filter(Boolean).join(' · '),
    });
  }

  const takenIds = new Set<string>();
  const openings: BuildingOpening[] = file.openings.map((opening) => ({
    id: openingId(opening, takenIds),
    kind: opening.kind,
    width: opening.width,
    height: opening.height,
    area: opening.area,
    // Only rooms that actually reached the room list. A boundary to a space
    // that was dropped is not a relation anyone can price.
    rooms: [
      ...new Set(
        opening.rooms
          .map((number) => idByNumber.get(number))
          .filter((id): id is string => id !== undefined),
      ),
    ],
    source: 'ifc' as const,
    type: opening.objectType,
  }));

  return { rooms, openings, provenance, warnings };
}

/** Parse the `T 2,15; F 3,41 ×2` notation, for models that keep openings as a property. */
function parseOpeningNotation(cell: string): Opening[] {
  const out: Opening[] = [];
  for (const part of cell.split(';')) {
    const text = part.trim();
    if (text === '') continue;
    const match = /^([TF])\s*([\d.,]+)\s*(?:[×x]\s*(\d+))?$/.exec(text);
    if (!match) continue;
    const area = parseDe(match[2]);
    const count = match[3] ? Number.parseInt(match[3], 10) : 1;
    for (let i = 0; i < count; i += 1) {
      out.push({ kind: match[1] === 'T' ? 'door' : 'window', area });
    }
  }
  return out;
}
