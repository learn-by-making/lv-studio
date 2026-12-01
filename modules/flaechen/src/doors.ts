import type { BuildingOpening, ColumnMapping, Room, SourceTable } from '@lv-studio/lv-model';
import { isAmbiguousDe, parseDe } from '@lv-studio/lv-model';
import type { Warning } from '@lv-studio/module-api';

/**
 * Reading a door list, and matching it against the room book.
 *
 * This is the other half of the building model: a room book says *how much*
 * opening a room has, a door list says *which door goes where*. Only the
 * second makes a relation quantity possible — working to a frame, a transition
 * profile where the floor finish changes.
 *
 * The matching is deliberately **not** a merge. If the room book says a room
 * has three doors and the door list names two, that is a contradiction between
 * two documents, and the planner has to resolve it. Quietly picking one would
 * produce a quantity that neither document supports — and nobody would find it
 * again.
 */

/** Fields a door list can carry. Two room columns are what make it useful. */
export const DOOR_FIELDS = ['id', 'width', 'height', 'roomFrom', 'roomTo', 'type', 'kind', 'wallThickness', 'frame'] as const;
export type DoorField = (typeof DOOR_FIELDS)[number];

export const DOOR_FIELD_LABEL: Record<DoorField, string> = {
  id: 'Türnummer',
  width: 'Breite',
  height: 'Höhe',
  roomFrom: 'von Raum',
  roomTo: 'nach Raum',
  type: 'Typ',
  kind: 'Art',
  wallThickness: 'Wandstärke',
  frame: 'Zarge',
};

export interface ParsedDoors {
  openings: BuildingOpening[];
  warnings: Warning[];
}

function cellOf(
  row: readonly string[],
  header: readonly string[],
  mapping: readonly ColumnMapping[],
  field: DoorField,
): string {
  const entry = mapping.find((m) => m.field === field);
  if (!entry) return '';
  const index = header.indexOf(entry.column);
  return index < 0 ? '' : (row[index] ?? '').trim();
}

/**
 * How many of a length unit go into a metre, read from the end of a heading:
 * `Breite [mm]` → 1000, `Höhe (cm)` → 100, `Breite [m]` or no unit → 1.
 *
 * The unit comes out of the heading, never out of the values: 885 can be a
 * width in mm or a typo, and only the heading says which. Anchored to the end
 * so a word that merely contains „mm" is not a unit.
 */
export function lengthDivisorOf(heading: string): number {
  const unit = /(?:^|[\s[(])(mm|cm|m)\s*[\])]?\s*$/i.exec(heading.trim())?.[1]?.toLowerCase();
  return unit === 'mm' ? 1000 : unit === 'cm' ? 100 : 1;
}

/**
 * A door list as building-model openings.
 *
 * `window` is accepted as a kind so the same reader serves a window list; the
 * relation rules care about doors, but nothing here needs to know that.
 */
export function parseDoors(table: SourceTable, mapping: readonly ColumnMapping[]): ParsedDoors {
  const openings: BuildingOpening[] = [];
  const warnings: Warning[] = [];
  const seen = new Set<string>();

  // Everything downstream works in metres. A list in mm or cm says so in its
  // heading, and is converted — with a line saying it was.
  const divisor = (field: DoorField): number => {
    const column = mapping.find((m) => m.field === field)?.column;
    return column === undefined ? 1 : lengthDivisorOf(column);
  };
  const widthDivisor = divisor('width');
  const heightDivisor = divisor('height');
  const wallDivisor = divisor('wallThickness');
  for (const [field, by] of [
    ['width', widthDivisor],
    ['height', heightDivisor],
  ] as const) {
    if (by === 1) continue;
    const column = mapping.find((m) => m.field === field)?.column ?? '';
    warnings.push({
      kind: 'doorUnit',
      text: `${DOOR_FIELD_LABEL[field]} in ${by === 1000 ? 'mm' : 'cm'} laut Spaltenkopf „${column}“ — in m umgerechnet`,
      hint: 'Die Flächengewerke rechnen in Metern. Steht der Spaltenkopf falsch, stimmen alle Türmaße nicht.',
    });
  }
  const scaled = (value: number | null, by: number) => (value == null ? null : value / by);

  table.rows.forEach((row, index) => {
    const read = (field: DoorField) => cellOf(row, table.header, mapping, field);

    const written = read('id');
    const id = written === '' ? `T${String(index + 1).padStart(2, '0')}` : written;
    if (seen.has(id)) {
      warnings.push({
        kind: 'duplicateDoor',
        text: `Türnummer ${id} kommt mehrfach vor`,
        hint: 'Die zweite Zeile wird mit einem Zusatz geführt. Besser in der Quelle bereinigen.',
      });
    }
    const unique = seen.has(id) ? `${id}-${index + 1}` : id;
    seen.add(unique);
    seen.add(id);

    const width = scaled(parseDe(read('width')), widthDivisor);
    const height = scaled(parseDe(read('height')), heightDivisor);
    for (const field of ['width', 'height'] as const) {
      const written = read(field);
      if (!isAmbiguousDe(written)) continue;
      warnings.push({
        kind: 'number',
        text: `Zahl mehrdeutig: Tür ${unique} ${DOOR_FIELD_LABEL[field]} „${written}“ als ${parseDe(written)} gelesen`,
        hint: 'Der Punkt wurde als Tausenderpunkt gelesen. Schreibt die Liste Dezimalpunkte, ist das Maß tausendfach zu groß — bitte in der Quelle prüfen.',
      });
    }
    const rooms = [read('roomFrom'), read('roomTo')].filter((room) => room !== '');

    if (rooms.length === 0) {
      warnings.push({
        kind: 'doorWithoutRoom',
        text: `Tür ${unique} ohne Raumbezug`,
        hint: 'Ohne „von Raum" entstehen daraus keine Positionen — die Tür wird übergangen.',
      });
    }

    const kindCell = read('kind').toLowerCase();
    const kind = kindCell.startsWith('f') || kindCell.includes('fenster') ? 'window' : 'door';

    openings.push({
      id: unique,
      kind,
      width,
      height,
      // Never a zero: an area is only an area if both dimensions were given.
      area: width != null && height != null ? Math.round(width * height * 100) / 100 : null,
      rooms,
      source: 'tuerliste',
      type: read('type'),
      // Only when the list has the column: a door list without it says nothing about walls.
      ...(mapping.some((m) => m.field === 'wallThickness') ? { wallThickness: scaled(parseDe(read('wallThickness')), wallDivisor) } : {}),
      ...(read('frame') !== '' ? { frame: read('frame') } : {}),
    });
  });

  return { openings, warnings };
}

/**
 * What the door list and the room book disagree about.
 *
 * Reported, not resolved. The two documents are written by different people at
 * different times, and which one is right is a question about the project, not
 * about the data.
 */
export function reconcileDoors(
  rooms: readonly Room[],
  openings: readonly BuildingOpening[],
): Warning[] {
  const warnings: Warning[] = [];
  const known = new Set(rooms.map((room) => room.id));

  for (const opening of openings) {
    for (const room of opening.rooms) {
      if (!known.has(room)) {
        warnings.push({
          kind: 'doorUnknownRoom',
          text: `Tür ${opening.id} verweist auf Raum ${room}, den die Raumliste nicht kennt`,
          hint: 'Entweder fehlt der Raum in der Raumliste oder die Türnummer zeigt auf den falschen Raum.',
        });
      }
    }
  }

  const fromList = new Map<string, number>();
  for (const opening of openings) {
    if (opening.kind !== 'door') continue;
    for (const room of opening.rooms) {
      fromList.set(room, (fromList.get(room) ?? 0) + 1);
    }
  }

  // A contradiction is only possible where both documents say something. A
  // door list that covers one storey says nothing about the others, and
  // calling that a contradiction would bury the one finding that is real.
  // A room book that names no door at all says nothing about doors either:
  // many room lists simply have no door column, and its silence is not „0".
  const bookNamesDoors = rooms.some((room) => room.openings.some((opening) => opening.kind === 'door'));
  for (const room of bookNamesDoors ? rooms : []) {
    const inList = fromList.get(room.id);
    if (inList === undefined) continue;
    const inBook = room.openings.filter((opening) => opening.kind === 'door').length;
    if (inBook === inList) continue;
    warnings.push({
      kind: 'doorCountMismatch',
      text: `Raum ${room.id}: Raumbuch nennt ${inBook} Tür(en), Türliste ${inList}`,
      hint: 'Beide Angaben bleiben stehen. Die Flächenabzüge für Putz und Fliesen folgen dem Raumbuch, der Wandabzug des Malers, die Sockel und die Türpositionen der Türliste — bitte in der Quelle klären.',
    });
  }

  // What the list does not reach is a coverage statement, and one line is
  // enough: a per-room warning for every uncovered room is noise.
  const uncovered = rooms.filter(
    (room) => !fromList.has(room.id) && room.openings.some((opening) => opening.kind === 'door'),
  );
  if (uncovered.length > 0) {
    const storeys = [...new Set(uncovered.map((room) => room.storey))].filter(Boolean);
    warnings.push({
      kind: 'doorListCoverage',
      text: `${uncovered.length} Raum/Räume mit Türen im Raumbuch kommen in der Türliste nicht vor`,
      hint: `Betrifft ${storeys.length > 0 ? storeys.join(', ') : 'unbenannte Geschosse'}. Für diese Räume entstehen keine beziehungsabgeleiteten Positionen — die Flächenpositionen bleiben unberührt.`,
    });
  }

  return warnings;
}

/** Doors that touch one room, in list order. */
export function doorsOf(roomId: string, openings: readonly BuildingOpening[]): BuildingOpening[] {
  return openings.filter((opening) => opening.kind === 'door' && opening.rooms.includes(roomId));
}

/**
 * Where two rooms with different floor finishes meet through a door.
 *
 * The derived part of the building model: nobody writes down „here the finish
 * changes" — it follows from the door and the two rooms, and that is a
 * calculation, not a source field. An opening with only one known room yields
 * nothing: a missing other side is not the same as a finish that matches.
 */
export interface FinishChange {
  opening: BuildingOpening;
  roomA: string;
  roomB: string;
  finishA: string;
  finishB: string;
}

export function finishChanges(
  rooms: readonly Room[],
  openings: readonly BuildingOpening[],
): FinishChange[] {
  const byId = new Map(rooms.map((room) => [room.id, room]));
  const changes: FinishChange[] = [];

  for (const opening of openings) {
    if (opening.kind !== 'door') continue;
    const [a, b] = opening.rooms;
    if (a === undefined || b === undefined) continue;
    const roomA = byId.get(a);
    const roomB = byId.get(b);
    if (!roomA || !roomB) continue;
    if (roomA.finishFloor === '' || roomB.finishFloor === '') continue;
    if (roomA.finishFloor === roomB.finishFloor) continue;
    changes.push({
      opening,
      roomA: a,
      roomB: b,
      finishA: roomA.finishFloor,
      finishB: roomB.finishFloor,
    });
  }

  return changes;
}
