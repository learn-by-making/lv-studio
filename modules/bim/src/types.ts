import { z } from 'zod';

/**
 * The room data format — the one thing this module exists to produce.
 *
 * It is deliberately a plain, documented JSON file: the surface-trades module
 * consumes it exactly as it consumes a spreadsheet, and an external tool (an
 * IfcOpenShell script, a Bonsai add-on) can write it without knowing anything
 * about this codebase. That is also the cheap escape hatch if the in-app IFC
 * reader cannot handle a model.
 */

export const ROOM_DATA_VERSION = 'gbn-rooms/1' as const;

export const IfcQuantity = z.object({
  /** Quantity name as written in the model, e.g. `NetFloorArea`. */
  name: z.string(),
  /** Value converted to metres / square metres. */
  value: z.number(),
  kind: z.enum(['area', 'length', 'volume', 'count', 'weight', 'time']),
  /** Name of the IfcElementQuantity it came from, for traceability. */
  set: z.string(),
});
export type IfcQuantity = z.infer<typeof IfcQuantity>;

export const IfcOpeningData = z.object({
  kind: z.enum(['door', 'window']),
  /** Element name or tag, so it can be found in the model again. */
  label: z.string(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  /** width × height in m², or `null` when either is missing. */
  area: z.number().nullable(),
});
export type IfcOpeningData = z.infer<typeof IfcOpeningData>;

/**
 * An opening as the building model wants it: the element, and **both** rooms.
 *
 * `rooms` holds the spaces this element bounds. Two means an internal door and
 * a relation a quantity can be derived from. One with `external: true` means
 * the other side is outside and nothing is missing. One with `external: false`
 * means the model only recorded one side — a gap, and said so.
 */
export const IfcBuildingOpening = z.object({
  /** IFC GlobalId of the door or window. */
  globalId: z.string(),
  kind: z.enum(['door', 'window']),
  label: z.string(),
  /** IfcObject.ObjectType, which offices use for the door type. Informational. */
  objectType: z.string(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  area: z.number().nullable(),
  /** Room numbers of the spaces this element bounds. */
  rooms: z.array(z.string()),
  /** True when one of its boundaries faces outside. */
  external: z.boolean(),
  /** True when every boundary was `.VIRTUAL.` — no physical element. */
  virtual: z.boolean(),
});
export type IfcBuildingOpening = z.infer<typeof IfcBuildingOpening>;

export const IfcSpaceData = z.object({
  /** IFC GlobalId — the stable reference back into the model. */
  globalId: z.string(),
  /** IfcSpace.Name, which offices use for the room number. */
  number: z.string(),
  /** IfcSpace.LongName, which offices use for the room name. */
  name: z.string(),
  storey: z.string(),
  quantities: z.array(IfcQuantity),
  /** Flattened property sets: `Pset_Name.PropertyName` → value as text. */
  properties: z.record(z.string(), z.string()),
  /** Doors and windows bounding this space, from IfcRelSpaceBoundary. */
  openings: z.array(IfcOpeningData),
});
export type IfcSpaceData = z.infer<typeof IfcSpaceData>;

export const RoomDataFile = z.object({
  schemaVersion: z.literal(ROOM_DATA_VERSION),
  source: z.object({
    /** File the data came from. */
    file: z.string(),
    /** IFC schema of that file, e.g. `IFC4`. */
    schema: z.string(),
    /** What produced this file, e.g. `LV-Studio bim 0.4.0`. */
    producedBy: z.string(),
    /** Length unit factor that was applied to get metres. */
    lengthScale: z.number(),
  }),
  spaces: z.array(IfcSpaceData),
  /**
   * Openings as objects of the building model, with the rooms they bound.
   *
   * The same elements the spaces list per room — read a second time, grouped
   * the other way. A door is one object that two rooms know about, and that
   * relation is what a transition profile or working to a frame is derived
   * from. `gbn-rooms/1` files written before this have none; an empty list is
   * the truthful answer for them.
   */
  openings: z.array(IfcBuildingOpening).default([]),
  /** Anything the reader could not do, in the planner's words. */
  warnings: z.array(z.object({ kind: z.string(), text: z.string(), hint: z.string() })),
});
export type RoomDataFile = z.infer<typeof RoomDataFile>;

export class RoomDataFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RoomDataFormatError';
  }
}

export function serializeRoomData(file: RoomDataFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

export function parseRoomData(text: string): RoomDataFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new RoomDataFormatError('Die Datei ist kein gültiges JSON.');
  }
  const parsed = RoomDataFile.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new RoomDataFormatError(
      `Raumdaten ungültig bei „${first?.path.join('.') || 'Datei'}“: ${first?.message ?? 'unbekannt'}`,
    );
  }
  return parsed.data;
}
