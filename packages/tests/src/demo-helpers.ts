import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generateInto } from '@lv-studio/core';
import {
  defaultPrices,
  defaultRules,
  defaultTemplates,
  type GenerateInput,
  generate,
  parseRooms,
  ROOM_FIELDS,
} from '@lv-studio/flaechen';
import { detect, pickSheet, readCsv, readXlsx, toTable } from '@lv-studio/import';
import { type FanList, unitFromHeading } from '@lv-studio/list-lv';
import type { ColumnMapping, Contribution, Position, SourceTable } from '@lv-studio/lv-model';

/**
 * Shared plumbing for the tests that run the files in `beispiele/` through the
 * real pipeline. The steps are the ones `importFile` in
 * `packages/app-state/src/store.ts` takes — read bytes, detect the header and
 * the columns, build the table, parse the rooms — so a file that passes here
 * passes the same way in the app. Nothing here re-implements an engine step.
 */

export const BEISPIELE = fileURLToPath(new URL('../../../beispiele/', import.meta.url));

export function bytesOf(name: string): Uint8Array {
  return new Uint8Array(readFileSync(BEISPIELE + name));
}

export function textOf(name: string): string {
  return readFileSync(BEISPIELE + name, 'utf-8');
}

/** Rows of a CSV or the first useful sheet of an XLSX, as the app reads them. */
export function rowsOf(name: string): string[][] {
  const bytes = bytesOf(name);
  return name.endsWith('.xlsx') ? pickSheet(readXlsx(bytes)).rows : readCsv(bytes).rows;
}

/** A room list file through detection and parsing — the import step of the app. */
export function importRooms(name: string, mapping?: ColumnMapping[]) {
  const rows = rowsOf(name);
  // `detect` reads its list as the required fields; the Bauabschnitt (gbn/13) is optional.
  const found = detect(
    rows,
    ROOM_FIELDS.filter((f) => f !== 'bauabschnitt'),
  );
  const table = toTable(rows, found.headerRow);
  const used = mapping ?? found.mapping;
  return { rows, found, table, mapping: used, ...parseRooms(table, used) };
}

/** A generic list file (doors, fixtures, walls) as a table. */
export function tableOf(name: string) {
  const rows = rowsOf(name);
  return toTable(rows, detect(rows).headerRow);
}

/**
 * A table as the Positionsfächer reads it (KA6): a column named by its heading without the unit, a
 * column whose heading names a unit is a number. In the app the block „Liste“ does this
 * (`fanListOf` in app-state); here the table of a file goes straight in.
 */
export function fanListOfTable(table: SourceTable, subject: string, idColumn?: string): FanList {
  const columns = table.header.map((heading, i) => {
    const unit = unitFromHeading(heading);
    const name = unit === null ? heading.trim() : heading.replace(/\s*[[(][^\])]*[\])]\s*$/, '').trim();
    return { name, key: String(i), type: unit === null ? ('text' as const) : ('zahl' as const), ...(unit ? { unit } : {}) };
  });
  return {
    name: subject,
    subject,
    columns,
    rows: table.rows.map((row) => Object.fromEntries(columns.map((c, i) => [c.key, row[i] ?? '']))),
    ...(idColumn ? { idColumn } : {}),
  };
}

export function settings() {
  return { rules: defaultRules(), prices: defaultPrices(), templates: defaultTemplates() };
}

export function lvFrom(
  rooms: GenerateInput['rooms'],
  extra: Partial<Omit<GenerateInput, 'rooms'>> = {},
) {
  const result = generate({ rooms, ...settings(), ...extra });
  return { result, lv: generateInto(result, { moduleKey: 'flaechen' }) };
}

export function position(positions: readonly Position[], key: string): Position {
  const found = positions.find((entry) => entry.key === `flaechen:${key}`);
  if (!found) throw new Error(`Position flaechen:${key} fehlt`);
  return found;
}

export function row(positionOrRows: Position, roomId: string): Contribution {
  const found = positionOrRows.contributions.find((entry) => entry.roomId === roomId);
  if (!found) throw new Error(`Kein Beitrag von ${roomId} in ${positionOrRows.key}`);
  return found;
}

/** The mapping a planner sets once for the door list (no detector exists for it). */
export const DOOR_MAPPING: ColumnMapping[] = [
  { column: 'Tür-Nr.', field: 'id', confidence: 'manual' },
  { column: 'Geschoss', field: '', confidence: 'none' },
  { column: 'von Raum', field: 'roomFrom', confidence: 'manual' },
  { column: 'nach Raum', field: 'roomTo', confidence: 'manual' },
  { column: 'Typ', field: 'type', confidence: 'manual' },
  { column: 'Material', field: '', confidence: 'none' },
  { column: 'Breite [m]', field: 'width', confidence: 'manual' },
  { column: 'Höhe [m]', field: 'height', confidence: 'manual' },
  { column: 'Feuerschutz', field: '', confidence: 'none' },
  { column: 'Fabrikat', field: '', confidence: 'none' },
  { column: 'Bemerkung', field: '', confidence: 'none' },
];

/** The same mapping for the millimetre variant: only the headings differ. */
export const DOOR_MAPPING_MM: ColumnMapping[] = DOOR_MAPPING.map((entry) =>
  entry.column === 'Breite [m]'
    ? { ...entry, column: 'Breite [mm]' }
    : entry.column === 'Höhe [m]'
      ? { ...entry, column: 'Höhe [mm]' }
      : entry,
);

export const FIXTURE_MAPPING: ColumnMapping[] = [
  { column: 'Nr.', field: 'id', confidence: 'manual' },
  { column: 'Art', field: 'kind', confidence: 'manual' },
  { column: 'Raum', field: 'room', confidence: 'manual' },
  { column: 'Bauteil', field: 'component', confidence: 'manual' },
  { column: 'Anzahl', field: 'count', confidence: 'manual' },
  { column: 'Fläche [m²]', field: 'area', confidence: 'manual' },
  { column: 'Bemerkung', field: 'note', confidence: 'manual' },
];
