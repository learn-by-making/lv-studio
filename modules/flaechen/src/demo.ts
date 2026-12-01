import type { ColumnMapping } from '@lv-studio/lv-model';
import type { SourceTable } from './rooms.js';

/**
 * Demo room list — fictional office building "Bürohaus Lindenhof".
 *
 * Entirely invented: no real project, office, product or price. It exists so a
 * visitor can see the whole flow without their own file, and so the golden
 * tests have a fixed input. It also carries three deliberate defects, because a
 * demo that is too clean hides what the tool is for:
 *   - room 0.T1 has no clear height  → wall positions skip it and warn;
 *   - room number 2.07 appears twice → the second is kept as 2.07-2 and warns;
 *   - finish "Kautschuk" has no price → X82 and the priced PDF warn.
 */

export const DEMO_PROJECT_NAME = 'Bürohaus Lindenhof';
export const DEMO_FILE_V1 = 'Raumliste_Lindenhof_2026-09-28.xlsx';
export const DEMO_FILE_V2 = 'Raumliste_Lindenhof_2026-10-14.xlsx';

/** Header of the demo file, with the typical mix of units and shorthands. */
export const DEMO_HEADER = [
  'Raum-Nr.',
  'Raumbezeichnung',
  'Geschoss',
  'Fläche [m²]',
  'Umfang [m]',
  'LH',
  'Belag Boden',
  'Wand',
  'Decke',
  'Sockel',
  'Öffnungen [m²]',
  'Nutzungsart',
  'Bemerkung',
] as const;

// Finish combinations as they repeat through the building: floor|wall|ceiling|skirting
const OFFICE = 'Teppich|Anstrich|Abhangdecke|Holz';
const LINO = 'Linoleum|Anstrich|Abhangdecke|Holz';
const WC = 'Fliesen|Wandfliesen|Putz|—';
const KITCHEN = 'Fliesen|Wandfliesen|Putz|Fliesensockel';
const STAIRS = 'Fliesen|Anstrich|Putz|Fliesensockel';

const ROWS_V1 = [
  `0.01|Foyer|EG|48,60|29,80|3,00|Fliesen|Anstrich|Abhangdecke|Fliesensockel|T 4,62; F 3,41 ×2|Verkehrsfläche|`,
  `0.02|Empfang|EG|18,40|17,60|2,75|${LINO}|T 2,15; F 3,41|Büro|`,
  `0.03|Büro|EG|21,30|18,80|2,75|${OFFICE}|T 2,15; F 3,41 ×2|Büro|`,
  `0.04|Büro|EG|19,85|18,20|2,75|${OFFICE}|T 2,15; F 3,41 ×2|Büro|`,
  `0.05|Besprechung|EG|32,40|23,20|2,75|${LINO}|T 2,15; F 3,41 ×3|Besprechung|`,
  `0.06|Teeküche|EG|9,60|12,60|2,60|${KITCHEN}|T 2,15; F 1,51|Küche|`,
  `0.07|WC Damen|EG|7,20|11,00|2,60|${WC}|T 2,15; F 0,48|Sanitär|`,
  `0.08|WC Herren|EG|7,80|11,40|2,60|${WC}|T 2,15; F 0,48|Sanitär|`,
  `0.09|WC barrierefrei|EG|5,10|9,20|2,60|${WC}|T 2,37|Sanitär|`,
  `0.10|Flur|EG|36,20|42,80|2,75|${LINO}|T 2,15 ×8|Verkehrsfläche|`,
  `0.11|Putzmittelraum|EG|4,20|8,30|2,60|${STAIRS}|T 2,15|Nebenraum|`,
  `0.T1|Treppenhaus|EG|18,90|17,80||${STAIRS}|T 2,15 ×2; F 3,41|Verkehrsfläche|LH über alle Geschosse, siehe Schnitt`,
  `1.01|Büro|1. OG|21,30|18,80|2,75|${OFFICE}|T 2,15; F 3,41 ×2|Büro|`,
  `1.02|Büro|1. OG|19,85|18,20|2,75|${OFFICE}|T 2,15; F 3,41 ×2|Büro|`,
  `1.03|Büro|1. OG|19,85|18,20|2,75|${OFFICE}|T 2,15; F 3,41 ×2|Büro|`,
  `1.04|Büro|1. OG|24,60|20,40|2,75|${OFFICE}|T 2,15; F 3,41 ×3|Büro|`,
  `1.05|Besprechung groß|1. OG|41,80|26,40|2,75|${LINO}|T 2,15 ×2; F 3,41 ×4|Besprechung|`,
  `1.06|Teeküche|1. OG|9,60|12,60|2,60|${KITCHEN}|T 2,15; F 1,51|Küche|`,
  `1.07|WC Damen|1. OG|7,20|11,00|2,60|${WC}|T 2,15; F 0,48|Sanitär|`,
  `1.08|WC Herren|1. OG|7,80|11,40|2,60|${WC}|T 2,15; F 0,48|Sanitär|`,
  `1.09|Flur|1. OG|38,40|44,60|2,75|${LINO}|T 2,15 ×9|Verkehrsfläche|`,
  `1.10|Kopierraum|1. OG|8,40|11,80|2,75|${LINO}|T 2,15|Nebenraum|`,
  `1.11|Serverraum|1. OG|10,20|13,00|2,75|Estrich|Anstrich|Putz|—|T 2,15|Technik|Nutzestrich versiegelt`,
  `1.T1|Treppenhaus|1. OG|18,90|17,80|2,95|${STAIRS}|T 2,15 ×2; F 3,41|Verkehrsfläche|`,
  `2.01|Büro|2. OG|21,30|18,80|2,75|${OFFICE}|T 2,15; F 3,41 ×2|Büro|`,
  `2.02|Büro|2. OG|19,85|18,20|2,75|${OFFICE}|T 2,15; F 3,41 ×2|Büro|`,
  `2.03|Büro|2. OG|19,85|18,20|2,75|${OFFICE}|T 2,15; F 3,41 ×2|Büro|`,
  `2.04|Büro|2. OG|19,85|18,20|2,75|${OFFICE}|T 2,15; F 3,41 ×2|Büro|`,
  `2.05|Büro Leitung|2. OG|28,40|21,60|2,75|${OFFICE}|T 2,15; F 3,41 ×3|Büro|`,
  `2.06|Besprechung|2. OG|22,60|19,20|2,75|${LINO}|T 2,15; F 3,41 ×2|Besprechung|`,
  `2.07|Archiv|2. OG|14,20|15,20|2,75|${LINO}|T 2,15; F 1,51|Archiv|`,
  `2.07|Lager|2. OG|6,40|10,20|2,60|Linoleum|Anstrich|Putz|Holz|T 2,15|Lager|`,
  `2.08|WC Damen|2. OG|7,20|11,00|2,60|${WC}|T 2,15; F 0,48|Sanitär|`,
  `2.09|WC Herren|2. OG|7,80|11,40|2,60|${WC}|T 2,15; F 0,48|Sanitär|`,
  `2.10|Flur|2. OG|36,80|43,20|2,75|${LINO}|T 2,15 ×9|Verkehrsfläche|`,
  `2.11|Teeküche|2. OG|8,20|11,60|2,60|${KITCHEN}|T 2,15; F 1,51|Küche|`,
  `2.T1|Treppenhaus|2. OG|18,90|17,80|2,95|${STAIRS}|T 2,15 ×2; F 3,41|Verkehrsfläche|`,
];

/**
 * Second revision of the same list, for the source-update flow: two rooms added,
 * three changed, one removed. Derived from v1 so the two never drift apart.
 */
function buildRowsV2(): string[] {
  const rows = ROWS_V1.filter((row) => !row.startsWith('1.11|')).map((row) => {
    const c = row.split('|');
    if (c[0] === '1.04') {
      c[3] = '27,10';
      c[4] = '21,40';
      c[12] = 'Wand zu 1.05 versetzt';
    }
    if (c[0] === '0.05') {
      c[6] = 'Teppich';
      c[12] = 'Akustik: Teppich statt Linoleum';
    }
    if (c[0] === '2.03') {
      c[5] = '2,60';
      c[12] = 'Abhangdecke tiefer (Lüftung)';
    }
    return c.join('|');
  });
  const at = rows.findIndex((row) => row.startsWith('2.T1|'));
  rows.splice(
    at,
    0,
    `2.12|Büro|2. OG|16,40|16,40|2,75|${OFFICE}|T 2,15; F 3,41|Büro|neu lt. Planstand 14.10.`,
    `2.13|Lager|2. OG|6,80|10,60|2,60|Kautschuk|Anstrich|Putz|Holz|T 2,15|Lager|neu lt. Planstand 14.10.`,
  );
  return rows;
}

function toTable(rows: readonly string[]): SourceTable {
  return {
    header: [...DEMO_HEADER],
    // Pad short rows so a trailing empty cell is an empty string, not undefined.
    rows: rows.map((row) => {
      const cells = row.split('|');
      while (cells.length < DEMO_HEADER.length) cells.push('');
      return cells;
    }),
  };
}

export const demoTableV1: SourceTable = toTable(ROWS_V1);
export const demoTableV2: SourceTable = toTable(buildRowsV2());

/**
 * The mapping the importer would detect for the demo header, with the
 * confidence it would report. Shipped so the demo can skip straight past
 * detection while still showing the planner what was matched and how surely.
 */
export const DEMO_MAPPING: ColumnMapping[] = [
  { column: 'Raum-Nr.', field: 'number', confidence: 'high' },
  { column: 'Raumbezeichnung', field: 'name', confidence: 'high' },
  { column: 'Geschoss', field: 'storey', confidence: 'high' },
  { column: 'Fläche [m²]', field: 'floorArea', confidence: 'high' },
  { column: 'Umfang [m]', field: 'perimeter', confidence: 'high' },
  { column: 'LH', field: 'height', confidence: 'medium' },
  { column: 'Belag Boden', field: 'finishFloor', confidence: 'high' },
  { column: 'Wand', field: 'finishWall', confidence: 'medium' },
  { column: 'Decke', field: 'finishCeiling', confidence: 'medium' },
  { column: 'Sockel', field: 'finishSkirting', confidence: 'low' },
  { column: 'Öffnungen [m²]', field: 'openings', confidence: 'medium' },
  { column: 'Nutzungsart', field: '', confidence: 'none' },
  { column: 'Bemerkung', field: '', confidence: 'none' },
];
