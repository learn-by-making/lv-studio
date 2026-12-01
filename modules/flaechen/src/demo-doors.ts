import type { ColumnMapping } from '@lv-studio/lv-model';
import type { SourceTable } from './rooms.js';

/**
 * Demo door list — the 1st floor of the fictional „Bürohaus Lindenhof".
 *
 * One storey rather than the whole building, on purpose: a door list is a
 * second document that arrives separately in practice, often for part of the
 * project only, and the tool has to cope with that rather than assume
 * completeness.
 *
 * It carries two deliberate defects, because they are the whole reason the
 * matching exists:
 *   - the corridor 1.09 has twelve doors here and „T 2,15 ×9" in the room
 *     book → the reconciliation reports the contradiction and resolves
 *     nothing, because which document is right is a question about the
 *     project;
 *   - T113 names only one room → a door whose other side is unknown, which is
 *     a missing value and not an outside wall.
 */

export const DEMO_DOOR_FILE = 'Tuerliste_Lindenhof_1OG_2026-09-30.xlsx';

export const DEMO_DOOR_HEADER = [
  'Tür-Nr.',
  'Art',
  'Breite [m]',
  'Höhe [m]',
  'von Raum',
  'nach Raum',
  'Typ',
  'Bemerkung',
] as const;

const ROWS = [
  'T101|Tür|0,89|2,10|1.09|1.01|Holztür, Röhrenspan|',
  'T102|Tür|0,89|2,10|1.09|1.02|Holztür, Röhrenspan|',
  'T103|Tür|0,89|2,10|1.09|1.03|Holztür, Röhrenspan|',
  'T104|Tür|0,89|2,10|1.09|1.04|Holztür, Röhrenspan|',
  'T105|Tür|1,01|2,10|1.09|1.05|Holztür, Vollspan|',
  'T106|Tür|1,01|2,10|1.09|1.05|Holztür, Vollspan|zweiter Zugang Besprechung',
  'T107|Tür|0,89|2,10|1.09|1.06|Holztür, Röhrenspan|',
  'T108|Tür|0,76|2,10|1.09|1.07|Holztür, feuchtraumgeeignet|',
  'T109|Tür|0,76|2,10|1.09|1.08|Holztür, feuchtraumgeeignet|',
  'T110|Tür|0,89|2,10|1.09|1.10|Holztür, Röhrenspan|',
  'T111|Tür|0,89|2,10|1.09|1.11|Stahltür T30-RS|Serverraum',
  'T112|Tür|1,01|2,10|1.09|1.T1|Stahltür T30-RS|',
  'T113|Tür|1,01|2,10|1.T1|||Ausgang Dach, Gegenseite nicht erfasst',
];

export const demoDoorTable: SourceTable = {
  header: [...DEMO_DOOR_HEADER],
  rows: ROWS.map((row) => {
    const cells = row.split('|');
    while (cells.length < DEMO_DOOR_HEADER.length) cells.push('');
    return cells;
  }),
};

/** The mapping the importer would detect for this header. */
export const DEMO_DOOR_MAPPING: ColumnMapping[] = [
  { column: 'Tür-Nr.', field: 'id', confidence: 'high' },
  { column: 'Art', field: 'kind', confidence: 'medium' },
  { column: 'Breite [m]', field: 'width', confidence: 'high' },
  { column: 'Höhe [m]', field: 'height', confidence: 'high' },
  { column: 'von Raum', field: 'roomFrom', confidence: 'high' },
  { column: 'nach Raum', field: 'roomTo', confidence: 'high' },
  { column: 'Typ', field: 'type', confidence: 'medium' },
  { column: 'Bemerkung', field: '', confidence: 'none' },
];
