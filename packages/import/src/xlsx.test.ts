import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detect, detectHeaderRow, findHeaderRow } from './detect.js';
import { columnIndexOf, pickSheet, readXlsx, serialToDate, XlsxError } from './xlsx.js';

/**
 * The xlsx reader against workbooks written by openpyxl.
 *
 * The point of using a real writer is that it produces the things a
 * hand-rolled fixture never would: a shared-string table, style indices,
 * omitted empty cells, and numbers stored invariant while the app reads German.
 */

const SAMPLES = join(import.meta.dirname, '..', '..', '..', 'beispiele');
const bytes = (name: string) => new Uint8Array(readFileSync(join(SAMPLES, name)));

const ROOM_FIELDS = [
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
];

describe('cell references', () => {
  it('turns a column letter into an index', () => {
    expect(columnIndexOf('A1')).toBe(0);
    expect(columnIndexOf('B2')).toBe(1);
    expect(columnIndexOf('Z10')).toBe(25);
    expect(columnIndexOf('AA1')).toBe(26);
    expect(columnIndexOf('AB100')).toBe(27);
  });
});

describe('serial dates', () => {
  it('converts the usual case', () => {
    // 45000 is 2023-03-15 in Excel's reckoning.
    expect(serialToDate(45000).toISOString().slice(0, 10)).toBe('2023-03-15');
  });

  it('steps around Excel’s phantom 29 February 1900', () => {
    expect(serialToDate(59).toISOString().slice(0, 10)).toBe('1900-02-28');
    expect(serialToDate(61).toISOString().slice(0, 10)).toBe('1900-03-01');
  });
});

describe('the German workbook', () => {
  const workbook = readXlsx(bytes('Raumliste_Lindenhof.xlsx'));
  const sheet = pickSheet(workbook);

  it('finds the sheet by its name', () => {
    expect(workbook.sheets.map((s) => s.name)).toEqual(['Raumbuch']);
  });

  it('reads the header and every data row', () => {
    expect(sheet.rows[0]?.[0]).toBe('Raum-Nr.');
    expect(sheet.rows).toHaveLength(38); // header plus 37 rooms
  });

  it('renders numbers in German, so the rest of the chain reads them right', () => {
    // openpyxl wrote 48.6 as a real number; `48.6` would parse as 486.
    const foyer = sheet.rows[1] as string[];
    expect(foyer[3]).toBe('48,6');
    expect(foyer[4]).toBe('29,8');
    expect(foyer[5]).toBe('3');
  });

  it('keeps text cells as text', () => {
    const foyer = sheet.rows[1] as string[];
    expect(foyer[0]).toBe('0.01');
    expect(foyer[1]).toBe('Foyer');
    expect(foyer[10]).toBe('T 4,62; F 3,41 ×2');
  });

  it('does not shift columns where a cell is empty', () => {
    // The stairwell has no clear height — that cell is simply absent in the
    // XML, and everything after it must stay in place.
    const stairs = sheet.rows.find((row) => row[0] === '0.T1') as string[];
    expect(stairs[5]).toBe('');
    expect(stairs[6]).toBe('Fliesen');
    expect(stairs[12]).toContain('LH über alle Geschosse');
  });

  it('maps every field once the rows are in', () => {
    const result = detect(sheet.rows, ROOM_FIELDS);
    expect(result.headerRow).toBe(0);
    expect(result.missing).toEqual([]);
  });
});

describe('the English workbook', () => {
  const sheet = pickSheet(readXlsx(bytes('Raumliste_Lindenhof_englisch.xlsx')));

  it('carries its own sheet name', () => {
    expect(sheet.name).toBe('Rooms');
  });

  it('maps the English headers to the same fields', () => {
    const result = detect(sheet.rows, ROOM_FIELDS);
    expect(result.missing).toEqual([]);
    const byField = Object.fromEntries(
      result.mapping.filter((m) => m.field).map((m) => [m.field, m.column]),
    );
    expect(byField).toMatchObject({
      number: 'Room No',
      floorArea: 'Area',
      height: 'Clear Height',
      finishFloor: 'Floor Finish',
    });
  });
});

describe('the workbook with a title block', () => {
  const sheet = pickSheet(readXlsx(bytes('Raumliste_Lindenhof_mit_vorspann.xlsx')));

  it('keeps the title rows, so the header detector can skip them', () => {
    expect(sheet.rows[0]?.[0]).toContain('Bürohaus Lindenhof');
    expect(detectHeaderRow(sheet.rows)).toBe(3);
  });

  it('finds every field behind the abbreviations', () => {
    const result = detect(sheet.rows, ROOM_FIELDS);
    expect(result.missing).toEqual([]);
    expect(result.mapping.filter((m) => m.field !== '')).toHaveLength(11);
  });

  it('reads values written as text unchanged', () => {
    // This workbook stores everything as strings — the German comma is already
    // in the cell and must not be touched.
    const foyer = sheet.rows[4] as string[];
    expect(foyer[3]).toBe('48,60');
  });
});

describe('refusing what it cannot read', () => {
  it('says so for a file that is not a ZIP at all', () => {
    expect(() => readXlsx(new Uint8Array([1, 2, 3, 4]))).toThrow(XlsxError);
    expect(() => readXlsx(new Uint8Array([1, 2, 3, 4]))).toThrow(/kein lesbares Excel-Format/);
  });

  it('points at the right fix for an old .xls', () => {
    // A ZIP without a workbook inside — what a renamed file looks like.
    const notAWorkbook = bytes('Raumliste_Lindenhof.csv');
    expect(() => readXlsx(notAWorkbook)).toThrow(XlsxError);
  });
});

describe('the header row under an office title block', () => {
  const sheetOf = (file: string, name: string) => {
    const sheet = readXlsx(bytes(file)).sheets.find((s) => s.name === name);
    if (!sheet) throw new Error(`${file}: no sheet ${name}`);
    return sheet.rows;
  };

  it('does not take a price row that repeats „Bodenbelag" for the header', () => {
    const rows = sheetOf('lindenhof/06_Preisansaetze_Lindenhof.xlsx', 'Belaege');
    const choice = findHeaderRow(rows);
    expect(choice.row).toBe(3);
    expect(rows[3]?.[0]).toBe('Gewerk');
    expect(choice.repeated).toEqual([]);
    // The price row that looks like a header is named, with the values that gave it away.
    expect(choice.reason).toMatch(/^Kopfzeile in Zeile 4 erkannt/);
    expect(choice.reason).toMatch(/Zeile 8 nicht genommen: „Bodenbelag“/);
  });

  it('finds the header of a list of names, text all the way down', () => {
    const rows = sheetOf(
      'atelierhaus-glashuette/06_Leitfabrikate_Glashuette.xlsx',
      'Leitfabrikate',
    );
    expect(detectHeaderRow(rows)).toBe(4);
    expect(rows[4]?.[3]).toBe('Leitfabrikat Hersteller');
  });

  it('scores the expected column names and says which it found', () => {
    const rows = sheetOf('lindenhof/06_Preisansaetze_Lindenhof.xlsx', 'Belaege');
    const choice = findHeaderRow(rows, {
      expectedFields: { kurztext: ['belag_leistung'], ep: ['ep netto'] },
    });
    expect(choice.row).toBe(3);
    expect(choice.fields).toEqual(['kurztext', 'ep']);
    expect(choice.reason).toContain('erwartete Spalten kurztext, ep');
  });

  it('takes a function for the expected names, too', () => {
    const rows = [
      ['Liste', '', ''],
      ['a', 'b', 'c'],
      ['Hersteller', 'Produkt', 'Kriterien'],
      ['X', 'Y', 'Z'],
    ];
    const field = (h: string) => (/hersteller|produkt|kriterien/i.test(h) ? h.toLowerCase() : null);
    expect(findHeaderRow(rows, { expectedFields: field }).row).toBe(2);
  });
});
