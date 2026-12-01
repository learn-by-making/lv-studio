import {
  type ColumnMapping,
  isAmbiguousDe,
  type Opening,
  parseDe,
  type Room,
  type SourceTable,
} from '@lv-studio/lv-model';
import type { Warning } from '@lv-studio/module-api';

/** The room-data fields this module consumes. Also the target set of the column mapping. */
export const ROOM_FIELDS = [
  'number',
  'name',
  'storey',
  'floorArea',
  'perimeter',
  'height',
  'finishFloor',
  'finishWall',
  'finishCeiling',
  'finishSkirting',
  'openings',
  'bauabschnitt',
] as const;

export type RoomField = (typeof ROOM_FIELDS)[number];

/** German labels for the fields, used in the mapping screen. */
export const ROOM_FIELD_LABEL: Record<RoomField, string> = {
  number: 'Raumnummer',
  name: 'Raumname',
  storey: 'Geschoss',
  floorArea: 'Bodenfläche',
  perimeter: 'Umfang',
  height: 'Lichte Höhe',
  finishFloor: 'Belag Boden',
  finishWall: 'Belag Wand',
  finishCeiling: 'Belag Decke',
  finishSkirting: 'Sockel',
  openings: 'Öffnungen',
  bauabschnitt: 'Bauabschnitt',
};

/**
 * The table shape lives in the data model, because a CSV, a worksheet and a
 * markup summary all arrive the same way. Re-exported here so this module's
 * consumers do not need to know that.
 */
export type { SourceTable };

export interface ParsedRooms {
  rooms: Room[];
  warnings: Warning[];
}

/** What reading an openings cell found, including what it could not read. */
export interface ReadOpenings {
  openings: Opening[];
  /** Entries that match no known shape — no opening is made of them. */
  unread: string[];
  /** Entries read although they carried the unit `m²` inside the value. */
  withUnit: string[];
}

/** `T 2,15`, `F 3,41 ×2`; the area may carry its own `m²`, nothing else. */
const OPENING = /^([TF])\s*([\d.,]+)\s*(m²|m2|qm)?\s*(?:[×x]\s*(\d+))?$/;

/** A cell that says „none" in the usual ways: `—`, `-`, `–`. */
const NONE = /^[—–-]+$/;

/**
 * Read the openings cell and say what was not read.
 *
 * `T` is Tür (door), `F` is Fenster (window), the number is the area in m².
 * An entry that matches no known shape is **not** guessed at — and not
 * dropped in silence either: it comes back in `unread`, so the caller can
 * report that a deduction is smaller than the cell says.
 */
export function readOpenings(cell: string | undefined): ReadOpenings {
  const out: ReadOpenings = { openings: [], unread: [], withUnit: [] };
  const whole = (cell ?? '').trim();
  if (NONE.test(whole)) return out;
  for (const part of whole.split(';')) {
    const text = part.trim();
    if (text === '') continue;
    const m = OPENING.exec(text);
    const area = m ? parseDe(m[2]) : null;
    if (!m || area == null) {
      out.unread.push(text);
      continue;
    }
    if (m[3]) out.withUnit.push(text);
    const count = m[4] ? Number.parseInt(m[4], 10) : 1;
    for (let i = 0; i < count; i += 1) {
      out.openings.push({ kind: m[1] === 'T' ? 'door' : 'window', area });
    }
  }
  return out;
}

/**
 * Parse the openings cell, e.g. `T 2,15; F 3,41 ×2` — two window openings of
 * 3,41 m² and one door of 2,15 m². `T` is Tür (door), `F` is Fenster (window).
 * Entries that don't match are left out rather than guessed at; `readOpenings`
 * names them, and `parseRooms` reports them.
 */
export function parseOpenings(cell: string | undefined): Opening[] {
  return readOpenings(cell).openings;
}

/**
 * A row that carries a total rather than a room: „Summe NRF", „Gesamt",
 * „Zwischensumme", „Total", „Σ". Only the room-number cell (or the name, when
 * there is no number) is asked, and only whole words: „Gesamtschule" is a
 * room. Recognising a total is a reading, so it is always reported.
 */
const TOTAL_ROW =
  /^(?:zwischen)?summen?(?!\p{L})|^gesamt(?:summe|fläche)?(?!\p{L})|^total(?!\p{L})|^sum(?!\p{L})|^[Σ∑]/iu;

/**
 * The unit a heading names at its end — „NGF [m²]", „Umfang (m)", „LH m" —
 * or `null` when it names none. Anchored to the end like `unitOf()` in
 * `packages/mengenfaecher`, for the same reason: a one-letter unit searched
 * for anywhere in German text finds itself everywhere.
 */
export function headingUnit(heading: string): string | null {
  const m = /(?:^|[\s[(/])(mm²|mm2|cm²|cm2|m²|m2|qm|mm|cm|dm|m|ft²|ft)\s*[\])]?\s*$/i.exec(
    heading.trim(),
  );
  if (!m) return null;
  const unit = (m[1] as string).toLowerCase().replace('2', '²');
  return unit === 'qm' ? 'm²' : unit;
}

/** The unit each measured room field is read in. */
const FIELD_UNIT: Partial<Record<RoomField, string>> = {
  floorArea: 'm²',
  perimeter: 'm',
  height: 'm',
};

export function isTotalRow(number: string, name: string): boolean {
  const label = (number !== '' ? number : name).trim();
  return TOTAL_ROW.test(label);
}

/**
 * Build rooms from a mapped table.
 *
 * Two things are deliberately loud rather than silent:
 *  - a duplicate room number keeps both rows (the second gets a `-2` suffix) and
 *    warns, because dropping a room would quietly shrink every quantity;
 *  - a missing clear height warns per room, because the wall positions of that
 *    room will be skipped (a height of 0 is missing, written as a number);
 *  - a total row („Summe NRF") is not a room: it is left out and reported, and
 *    so is an openings entry that cannot be read.
 */
export function parseRooms(table: SourceTable, mapping: readonly ColumnMapping[]): ParsedRooms {
  const warnings: Warning[] = [];

  const indexOfField = (field: RoomField): number => {
    const entry = mapping.find((m) => m.field === field);
    if (!entry) return -1;
    return table.header.indexOf(entry.column);
  };

  const idx = Object.fromEntries(ROOM_FIELDS.map((f) => [f, indexOfField(f)])) as Record<
    RoomField,
    number
  >;

  // Columns the planner left unmapped are kept as extra info, not thrown away.
  const extraIdx = mapping
    .filter((m) => m.field === '')
    .map((m) => table.header.indexOf(m.column))
    .filter((i) => i >= 0);

  if (idx.floorArea < 0) {
    warnings.push({
      kind: 'floorArea',
      text: 'Feld „Bodenfläche“ ist keiner Spalte zugeordnet',
      hint: 'Boden- und Deckenflächen werden für keinen Raum berechnet.',
    });
  }

  if (idx.height < 0) {
    warnings.push({
      kind: 'height',
      text: 'Feld „Lichte Höhe“ ist keiner Spalte zugeordnet',
      hint: 'Wandflächen für Putz und Anstrich werden nicht berechnet.',
    });
  }

  // The unit comes from the heading. A column headed in another unit
  // („Umfang [mm]") is not read: its numbers would be a thousand times too
  // large, and converting silently is a reading nobody asked for. No unit in
  // the heading is the room book's convention (m², m) and stays as it was.
  for (const field of Object.keys(FIELD_UNIT) as RoomField[]) {
    if (idx[field] < 0) continue;
    const heading = table.header[idx[field]] ?? '';
    const named = headingUnit(heading);
    const expected = FIELD_UNIT[field] as string;
    if (named == null || named === expected) continue;
    warnings.push({
      kind: 'unit',
      text: `Spalte „${heading}“ nennt die Einheit ${named}, erwartet ${expected} — ${ROOM_FIELD_LABEL[field]} nicht gelesen`,
      hint: `Die Werte bleiben leer statt umgerechnet. Bitte die Spalte in ${expected} liefern oder umrechnen.`,
    });
    idx[field] = -1;
  }

  // File lines from the reader, if it kept them and nothing has shifted since.
  const lines = table.lines?.length === table.rows.length ? table.lines : undefined;
  const seen = new Map<string, { name: string; row: number }>();
  const rooms: Room[] = [];

  table.rows.forEach((raw, i) => {
    const cell = (field: RoomField): string => {
      const at = idx[field];
      return at >= 0 ? (raw[at] ?? '').trim() : '';
    };
    // The file line, when the reader kept it; otherwise counted from a header
    // in line 1 (+1 for the header, +1 because humans count from 1).
    const sourceRow = lines?.[i] ?? i + 2;
    const extras = extraIdx.map((e) => (raw[e] ?? '').trim()).filter(Boolean);

    if (isTotalRow(cell('number'), cell('name'))) {
      const label = cell('number') || cell('name');
      const area = cell('floorArea');
      warnings.push({
        kind: 'totalRow',
        text: `Summenzeile nicht als Raum übernommen: „${label}“ (Zeile ${sourceRow}${area === '' ? '' : `, Bodenfläche ${area}`})`,
        hint: 'Eine Summe über alle Räume würde jede Menge verdoppeln. Ist es doch ein Raum, bitte die Raumnummer in der Quelle ändern.',
      });
      return;
    }

    const number = cell('number') || `Z${i + 1}`;
    let id = number;
    const previous = seen.get(number);
    if (previous) {
      id = `${number}-2`;
      warnings.push({
        kind: 'duplicate',
        text: `Raumnummer doppelt: ${number} (${previous.name}, Zeile ${previous.row} und ${cell('name')}, Zeile ${sourceRow})`,
        hint: `Zweiter Eintrag als ${id} übernommen. Bitte in der Quelle korrigieren.`,
      });
    } else {
      seen.set(number, { name: cell('name'), row: sourceRow });
    }

    const openingsRaw = cell('openings');
    const read = readOpenings(openingsRaw);
    // A clear height of zero is a missing input written as a number: a wall of
    // 0,00 m² would be a row nobody notices. It is missing, with a warning.
    const writtenHeight = parseDe(cell('height'));
    const height = writtenHeight != null && writtenHeight <= 0 ? null : writtenHeight;

    rooms.push({
      id,
      number,
      name: cell('name'),
      storey: cell('storey'),
      floorArea: parseDe(cell('floorArea')),
      perimeter: parseDe(cell('perimeter')),
      height,
      finishFloor: cell('finishFloor'),
      finishWall: cell('finishWall'),
      finishCeiling: cell('finishCeiling'),
      finishSkirting: cell('finishSkirting'),
      openingsRaw,
      openings: read.openings,
      usage: extras[0] ?? '',
      note: extras.slice(1).join(' · '),
      ...(cell('bauabschnitt') !== '' ? { section: cell('bauabschnitt') } : {}),
    });

    if (height == null && idx.height >= 0) {
      warnings.push({
        kind: 'height',
        text: `Lichte Höhe fehlt: ${id} ${cell('name')} (Zeile ${sourceRow}${writtenHeight == null ? '' : `, eingetragen „${cell('height')}“`})`,
        hint: 'Wandflächen für Putz und Anstrich dieses Raums werden nicht berechnet.',
      });
    }

    if (read.unread.length > 0) {
      warnings.push({
        kind: 'openings',
        text: `Öffnungsangabe nicht lesbar: ${id} ${cell('name')} „${read.unread.join('; ')}“ (Zeile ${sourceRow})`,
        hint: 'Für diesen Eintrag wird nichts abgezogen. Erwartet wird z. B. „T 2,15; F 3,41 ×2“ (Fläche in m²).',
      });
    }
    if (read.withUnit.length > 0) {
      warnings.push({
        kind: 'openings',
        text: `Öffnungsangabe mit Einheit in der Zelle: ${id} ${cell('name')} „${read.withUnit.join('; ')}“ (Zeile ${sourceRow})`,
        hint: 'Als Fläche in m² gelesen, wie es das Format vorsieht. Bitte prüfen.',
      });
    }

    for (const field of ['floorArea', 'perimeter', 'height'] as const) {
      const written = cell(field);
      if (!isAmbiguousDe(written)) continue;
      warnings.push({
        kind: 'number',
        text: `Zahl mehrdeutig: ${id} ${ROOM_FIELD_LABEL[field]} „${written}“ als ${parseDe(written)} gelesen (Zeile ${sourceRow})`,
        hint: 'Der Punkt wurde als Tausenderpunkt gelesen. Schreibt die Quelle Dezimalpunkte, ist der Wert tausendfach zu groß — bitte in der Quelle prüfen.',
      });
    }
  });

  // A mapped openings column that is empty in every room says nothing about openings — a model
  // export (bauablauf-4d writes the column, leaves it empty) or a list not filled in yet. Read as
  // „no openings", every wall would be measured without deduction and nobody told: one coverage
  // line, not one warning per room.
  if (idx.openings >= 0 && rooms.length > 0 && rooms.every((r) => r.openingsRaw === '')) {
    warnings.push({
      kind: 'openings',
      text: `Spalte „${table.header[idx.openings]}“ ist in keinem der ${rooms.length} Räume gefüllt`,
      hint: 'Von den Wandflächen wird nichts abgezogen. Liegen Türen und Fenster vor, bitte eine Türliste laden oder die Öffnungen eintragen.',
    });
  }

  return { rooms, warnings };
}
