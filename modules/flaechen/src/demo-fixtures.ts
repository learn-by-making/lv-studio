import type { ColumnMapping } from '@lv-studio/lv-model';
import type { SourceTable } from './rooms.js';

/**
 * Demo fixture list — 1st floor of the fictional „Bürohaus Lindenhof".
 *
 * The planner's own examples: floor drains in the wet rooms, access panels in
 * the suspended ceilings, a duct outlet in a wall.
 *
 * Three deliberate defects, each one a different way a list arrives broken:
 *   - E107 names a component nobody can map („Fußleiste") → reported, and the
 *     row is left out rather than assigned to a default, because the component
 *     decides which trade pays;
 *   - E108 has no room → left out, with the reason;
 *   - E109 points at room 1.99, which the room list does not have.
 */

export const DEMO_FIXTURE_FILE = 'Einbauten_Lindenhof_1OG_2026-09-30.xlsx';

export const DEMO_FIXTURE_HEADER = [
  'Nr.',
  'Art',
  'Raum',
  'Bauteil',
  'Anzahl',
  'Fläche [m²]',
  'Bemerkung',
] as const;

const ROWS = [
  'E101|Bodeneinlauf|1.07|Boden|1|0,09|DN 50, Edelstahlrost',
  'E102|Bodeneinlauf|1.08|Boden|1|0,09|DN 50, Edelstahlrost',
  'E103|Bodeneinlauf|1.06|Boden|1|0,09|Teeküche, vor Spüle',
  'E104|Revisionsklappe|1.07|Decke|2|0,16|Zugang Lüftung',
  'E105|Revisionsklappe|1.08|Decke|2|0,16|Zugang Lüftung',
  'E106|Revisionsklappe|1.09|Decke|4|0,16|Flur, Zugang Trassen',
  'E107|Sockelheizkörper|1.01|Fußleiste|1||Bauteil absichtlich unklar',
  'E108|Bodeneinlauf||Boden|1|0,09|Raum fehlt in der Quelle',
  'E109|Revisionsklappe|1.99|Decke|1|0,16|Raum gibt es nicht',
];

export const demoFixtureTable: SourceTable = {
  header: [...DEMO_FIXTURE_HEADER],
  rows: ROWS.map((row) => {
    const cells = row.split('|');
    while (cells.length < DEMO_FIXTURE_HEADER.length) cells.push('');
    return cells;
  }),
};

export const DEMO_FIXTURE_MAPPING: ColumnMapping[] = [
  { column: 'Nr.', field: 'id', confidence: 'high' },
  { column: 'Art', field: 'kind', confidence: 'high' },
  { column: 'Raum', field: 'room', confidence: 'high' },
  { column: 'Bauteil', field: 'component', confidence: 'high' },
  { column: 'Anzahl', field: 'count', confidence: 'high' },
  { column: 'Fläche [m²]', field: 'area', confidence: 'medium' },
  { column: 'Bemerkung', field: 'note', confidence: 'none' },
];
