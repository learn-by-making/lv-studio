import type { SourceTable } from '@lv-studio/lv-model';

/**
 * Demo lists — fictional, like everything else in this app.
 *
 * Two of them on purpose. The door list is one a preset recognises. The
 * equipment list is the
 * one nothing recognises — an office's own schedule, with headings no synonym
 * table has — because a module that only works on lists it knows would not be
 * worth having.
 */

function table(header: readonly string[], rows: readonly string[]): SourceTable {
  return {
    header: [...header],
    rows: rows.map((row) => {
      const cells = row.split('|');
      while (cells.length < header.length) cells.push('');
      return cells;
    }),
  };
}

export const DEMO_DOOR_LIST_FILE = 'Tuerliste_Lindenhof_2026-09-30.xlsx';

/**
 * A door list as an office writes one: abbreviated headings, a unit in
 * brackets, one column nobody will recognise.
 *
 * Most columns are not fields of the door preset and arrive as free columns,
 * which is the point: they group and appear in the text like in any list.
 */
export const demoDoorList: SourceTable = table(
  [
    'Tür-Nr.',
    'Geschoss',
    'Raum',
    'Typ',
    'Blattmaterial',
    'Breite [mm]',
    'Höhe [mm]',
    'Feuerschutz',
    'Rauchschutz',
    'Rw [dB]',
    'Zarge',
    'Oberfläche',
    'Schloss',
    'Drücker',
    'Zylinder',
    'Panik',
    'Obentürschließer',
    'Planstand',
    'Bemerkung',
  ],
  [
    '1.01|1. OG|Büro|Innentür|Holz|885|2010|||32|Holzumfassungszarge|Weißlack RAL 9016|Einsteckschloss|Drücker Edelstahl|Profilzylinder||||',
    '1.02|1. OG|Büro|Innentür|Holz|885|2010|||32|Holzumfassungszarge|Weißlack RAL 9016|Einsteckschloss|Drücker Edelstahl|Profilzylinder||||',
    '1.03|1. OG|Büro|Innentür|Holz|885|2010|||32|Holzumfassungszarge|Weißlack RAL 9016|Einsteckschloss|Drücker Edelstahl|Profilzylinder||||',
    '1.04|1. OG|Büro|Innentür|Holz|885|2010|||32|Holzumfassungszarge|Weißlack RAL 9016|Einsteckschloss|Drücker Edelstahl|Profilzylinder||||',
    '1.05|1. OG|Besprechung|Innentür|Holz|1010|2135|||37|Holzumfassungszarge|Dekor Eiche hell|Einsteckschloss|Drücker Edelstahl|Profilzylinder||Obentürschließer|A|',
    '1.06|1. OG|Teeküche|Innentür|Holz|885|2010|||32|Holzumfassungszarge|Weißlack RAL 9016|Einsteckschloss|Drücker Edelstahl|Profilzylinder||||',
    '1.07|1. OG|WC Damen|Innentür|Holz|760|2010|||27|Holzumfassungszarge|Weißlack RAL 9016|WC-Schloss|Drücker Edelstahl|WC-Garnitur||||',
    '1.08|1. OG|WC Herren|Innentür|Holz|760|2010|||27|Holzumfassungszarge|Weißlack RAL 9016|WC-Schloss|Drücker Edelstahl|WC-Garnitur||||',
    '1.09|1. OG|Flur|Rauchschutztür|Stahl|1010|2135|T30|RS|37|Stahleckzarge|Pulverbeschichtet RAL 7035|Einsteckschloss|Drücker Edelstahl|Profilzylinder||Obentürschließer|A|selbstschließend',
    '1.10|1. OG|Kopierraum|Innentür|Holz|885|2010|||32|Holzumfassungszarge|Weißlack RAL 9016|Einsteckschloss|Drücker Edelstahl|Profilzylinder||||',
    '1.11|1. OG|Serverraum|Brandschutztür|Stahl|1010|2135|T90||37|Stahleckzarge|Grundiert|Profilzylinderschloss|Drücker Edelstahl|Profilzylinder||Obentürschließer|A|',
    '1.T1|1. OG|Treppenhaus|Brandschutztür|Stahl|1135|2135|T30|RS|37|Stahleckzarge|Pulverbeschichtet RAL 7016|Panikschloss|Drücker Edelstahl|Profilzylinder|EN 179|Obentürschließer|A|Fluchtweg',
    '2.01|2. OG|Büro|Innentür|Holz|885|2010|||32|Holzumfassungszarge|Weißlack RAL 9016|Einsteckschloss|Drücker Edelstahl|Profilzylinder||||',
    '2.02|2. OG|Büro|Innentür|Holz|885|2010|||32|Holzumfassungszarge|Weißlack RAL 9016|Einsteckschloss|Drücker Edelstahl|Profilzylinder||||',
    '2.03|2. OG|Büro Leitung|Innentür|Holz|885|2010|||37|Holzumfassungszarge|Dekor Eiche hell|Mehrfachverriegelung|Drücker Edelstahl|Profilzylinder||||',
    '2.04|2. OG|Archiv|Brandschutztür|Stahl|1010|2135|T30||37|Stahleckzarge|Pulverbeschichtet RAL 7035|Einsteckschloss|Drücker Edelstahl|Profilzylinder||Obentürschließer|A|',
    '2.T1|2. OG|Treppenhaus|Brandschutztür|Stahl|1135|2135|T30|RS|37|Stahleckzarge|Pulverbeschichtet RAL 7016|Panikschloss|Drücker Edelstahl|Profilzylinder|EN 179|Obentürschließer|A|Fluchtweg',
  ],
);

export const DEMO_EQUIPMENT_FILE = 'Ausstattung_Lindenhof_2026-09-30.xlsx';

/**
 * An office's own equipment schedule.
 *
 * Headings no synonym table knows, so nothing is recognised — and that is the
 * point: the columns get mapped by hand once, the texts written once, and the
 * result is the same kind of LV.
 */
export const demoEquipmentList: SourceTable = table(
  ['Ident', 'Ausstattungsgegenstand', 'Ausführung', 'Werkstoff', 'Einbauort', 'Stück', 'Hinweis'],
  [
    'A-01|Garderobenleiste|1500 mm, 6 Haken|Eiche massiv|Flur EG|4|',
    'A-02|Garderobenleiste|1500 mm, 6 Haken|Eiche massiv|Flur 1. OG|4|',
    'A-03|Spiegel|600 × 900 mm, Facette|Kristallspiegelglas|WC Damen|2|',
    'A-04|Spiegel|600 × 900 mm, Facette|Kristallspiegelglas|WC Herren|2|',
    'A-05|Handtuchspender|Falthandtuch, Edelstahl|Edelstahl geschliffen|WC Damen|2|',
    'A-06|Handtuchspender|Falthandtuch, Edelstahl|Edelstahl geschliffen|WC Herren|2|',
    'A-07|Abfallbehälter|30 l, freistehend|Edelstahl geschliffen|WC Damen|2|',
    'A-08|Abfallbehälter|30 l, freistehend|Edelstahl geschliffen|WC Herren|2|',
    'A-09|Seifenspender|Schaumseife, 1 l|Edelstahl geschliffen|WC Damen|2|',
    'A-10|Seifenspender|Schaumseife, 1 l|Edelstahl geschliffen|WC Herren|2|',
    'A-11|Haltegriff|600 mm, klappbar|Edelstahl beschichtet|WC barrierefrei|2|nach DIN 18040',
    'A-12|Garderobenschrank|400 × 500 × 1800 mm|Melamin weiß|Teeküche|6|',
    'A-13|Pinnwand|1200 × 900 mm|Kork, Alurahmen|Besprechung|3|',
    'A-14|Whiteboard|2000 × 1200 mm|Stahlemaille|Besprechung|2|magnethaftend',
  ],
);
