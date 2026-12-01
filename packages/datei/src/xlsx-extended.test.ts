import { describe, expect, it } from 'vitest';
import {
  sheetRef,
  dateToExcelSerial,
  relativeFormula,
  excelSerialToDate,
  type XlsxWriteSheet,
  XlsxWriteError,
  xlsxFiles,
  writeXlsx,
} from './xlsx.js';
import { xmlError } from './xml-check.js';
import { textFrom, readZipStored } from './zip.js';

const parts = (allSheets: XlsxWriteSheet[], opt = {}) => {
  const files = readZipStored(writeXlsx(allSheets, opt));
  return (name: string) => textFrom(files, name) ?? '';
};

const allWellFormed = (allSheets: XlsxWriteSheet[], opt = {}) =>
  xlsxFiles(allSheets, opt)
    .filter((e) => typeof e.daten === 'string')
    .map((e) => [e.name, xmlError(e.daten as string)])
    .filter(([, f]) => f !== null);

describe('Excel dates', () => {
  it('converts ISO days to serial numbers and back', () => {
    expect(dateToExcelSerial('1900-03-01')).toBe(61);
    expect(dateToExcelSerial('2026-10-21')).toBe(46316);
    expect(dateToExcelSerial('2027-05-03')).toBe(46510);
    expect(excelSerialToDate(46510)).toBe('2027-05-03');
    expect(dateToExcelSerial('2027-02-30')).toBeNull();
    expect(dateToExcelSerial('3.5.2027')).toBeNull();
    expect(excelSerialToDate(1.5)).toBeNull();
  });

  it('writes a date cell as a number with a date format, and an empty date as no value', () => {
    const get = parts([
      { name: 'T', zeilen: [['Datum'], [{ datum: '2027-05-03' }], [{ datum: null }]] },
    ]);
    const sheet = get('xl/worksheets/sheet1.xml');
    expect(sheet).toMatch(/<c r="A2" s="(\d+)"><v>46510<\/v><\/c>/);
    expect(sheet).not.toMatch(/<c r="A3"[^>]*><v>/);
    expect(get('xl/styles.xml')).toContain('formatCode="DD.MM.YYYY"');
  });

  it('refuses a date that is not an ISO day', () => {
    expect(() => writeXlsx([{ name: 'T', zeilen: [[{ datum: '03.05.2027' }]] }])).toThrow(
      XlsxWriteError,
    );
  });
});

describe('formulas', () => {
  it('writes the formula and its cached value; text results as t="str"', () => {
    const get = parts([
      {
        name: 'T',
        zeilen: [
          ['a', 'b'],
          [2, { formel: '=A2*2', wert: 4 }],
          ['x', { formel: 'IF(A3="x","ja","")', wert: 'ja' }],
          [null, { formel: 'IF(A4="","",A4)', wert: '' }],
          [null, { formel: 'TODAY()' }],
        ],
      },
    ]);
    const sheet = get('xl/worksheets/sheet1.xml');
    expect(sheet).toContain('<c r="B2"><f>A2*2</f><v>4</v></c>');
    expect(sheet).toContain(
      '<c r="B3" t="str"><f>IF(A3=&quot;x&quot;,&quot;ja&quot;,&quot;&quot;)</f><v>ja</v></c>',
    );
    expect(sheet).toContain(
      '<c r="B4" t="str"><f>IF(A4=&quot;&quot;,&quot;&quot;,A4)</f><v></v></c>',
    );
    expect(sheet).toContain('<c r="B5"><f>TODAY()</f></c>');
    expect(get('xl/workbook.xml')).toContain('fullCalcOnLoad="1"');
  });

  it('shares formulas along a row when their relative form is the same', () => {
    const row = Array.from({ length: 5 }, (_, k) => {
      const x = String.fromCharCode(66 + k);
      return { formel: `IF(${x}$1>$A2,"S","")`, wert: '' };
    });
    const sheet = parts([
      {
        name: 'T',
        zeilen: [
          ['k', 1, 2, 3, 4, 5],
          [0, ...row],
        ],
      },
    ])('xl/worksheets/sheet1.xml');
    expect(sheet).toContain(
      '<f t="shared" ref="B2:F2" si="0">IF(B$1&gt;$A2,&quot;S&quot;,&quot;&quot;)</f>',
    );
    expect(sheet).toContain('<c r="C2" t="str"><f t="shared" si="0"/><v></v></c>');
    expect(sheet.match(/<f t="shared" si="0"\/>/g)?.length).toBe(4);
  });

  it('computes the relative form, and refuses to share whole-column ranges', () => {
    expect(relativeFormula('B$7+Gantt_Raster', 1, 8)).toBe(relativeFormula('C$7+Gantt_Raster', 2, 8));
    expect(relativeFormula('$C8', 7, 8)).toBe(relativeFormula('$C8', 8, 8));
    expect(relativeFormula('A1', 1, 1)).not.toBe(relativeFormula('A1', 2, 1));
    // Strings and quoted sheet names are not references.
    expect(relativeFormula('"A1"&\'B2\'!C3', 0, 1)).toContain('"A1"');
    expect(relativeFormula('SUM(A:A)', 0, 1)).toBeNull();
    expect(relativeFormula("SUM('To-do'!$A$5:$A$9)", 0, 1)).not.toBeNull();
    // A function name with digits is not a cell (LOG10( …).
    expect(relativeFormula('LOG10(A1)', 0, 1)).toContain('LOG10(');
  });

  it('can switch sharing off', () => {
    const sheet = parts(
      [
        {
          name: 'T',
          zeilen: [
            [
              { formel: 'A2', wert: 1 },
              { formel: 'B2', wert: 1 },
            ],
          ],
        },
      ],
      { formelnTeilen: false },
    )('xl/worksheets/sheet1.xml');
    expect(sheet).not.toContain('t="shared"');
  });
});

describe('styles, names, views', () => {
  it('keeps styles.xml unchanged when no extension is used', () => {
    const a = parts([{ name: 'T', zeilen: [['a', 1]] }])('xl/styles.xml');
    expect(a).toContain('<cellXfs count="3">');
    expect(a).not.toContain('dxfs');
    expect(a).not.toContain('numFmts');
  });

  it('registers cell styles once and adds dxf styles for conditional formats', () => {
    const yellow = { hintergrund: 'FFF2CC', rahmen: true };
    const get = parts([
      {
        name: 'T',
        zeilen: [['a'], [{ wert: 'x', stil: yellow }], [{ wert: 'y', stil: yellow }]],
        bedingteFormate: [
          { bereich: 'A2:A3', formel: 'A2="x"', stil: { hintergrund: 'C00000', fett: true } },
          {
            bereich: 'A2:A3',
            formel: 'A2="y"',
            stil: { rahmen: { farbe: 'C00000', seiten: ['links'] } },
            stopp: true,
          },
        ],
      },
    ]);
    const sheet = get('xl/worksheets/sheet1.xml');
    const s2 = /<c r="A2" t="s" s="(\d+)"/.exec(sheet)?.[1];
    const s3 = /<c r="A3" t="s" s="(\d+)"/.exec(sheet)?.[1];
    expect(s2).toBe(s3);
    expect(Number(s2)).toBeGreaterThan(2);
    expect(sheet).toContain(
      '<conditionalFormatting sqref="A2:A3"><cfRule type="expression" dxfId="0" priority="1">',
    );
    expect(sheet).toContain('priority="2" stopIfTrue="1"');
    const styles = get('xl/styles.xml');
    expect(styles).toContain('<dxfs count="2">');
    expect(styles).toContain('<bgColor rgb="FFC00000"/>');
    expect(styles).toContain('<left style="medium"><color rgb="FFC00000"/></left>');
  });

  it('refuses a colour that is not RRGGBB', () => {
    expect(() =>
      writeXlsx([{ name: 'T', zeilen: [[{ wert: 'x', stil: { hintergrund: 'gelb' } }]] }]),
    ).toThrow();
  });

  it('writes defined names, the active sheet and tab colours', () => {
    const get = parts(
      [
        { name: 'Info', zeilen: [['Stand', { datum: '2026-10-21' }]], tabFarbe: '595959' },
        { name: 'To-do', zeilen: [['a']], tabFarbe: '#c55a11' },
      ],
      {
        namen: [
          { name: 'Stand', bezug: `${sheetRef('Info')}$B$1` },
          { name: 'Lokal', bezug: `${sheetRef('To-do')}$A$1`, blatt: 'To-do' },
        ],
        aktivesBlatt: 1,
      },
    );
    const wb = get('xl/workbook.xml');
    expect(wb).toContain('<definedName name="Stand">\'Info\'!$B$1</definedName>');
    expect(wb).toContain('<definedName name="Lokal" localSheetId="1">\'To-do\'!$A$1</definedName>');
    expect(wb).toContain('activeTab="1"');
    expect(get('xl/worksheets/sheet2.xml')).toContain('<tabColor rgb="FFC55A11"/>');
  });

  it('refuses names Excel would reject', () => {
    const sheet = { name: 'T', zeilen: [['a']] };
    expect(() => writeXlsx([sheet], { namen: [{ name: 'AB12', bezug: 'T!$A$1' }] })).toThrow(
      /Zelladresse/,
    );
    expect(() =>
      writeXlsx([sheet], { namen: [{ name: 'mit Leer', bezug: 'T!$A$1' }] }),
    ).toThrow();
    expect(() =>
      writeXlsx([sheet], {
        namen: [
          { name: 'X_1', bezug: 'T!$A$1' },
          { name: 'x_1', bezug: 'T!$A$1' },
        ],
      }),
    ).toThrow(/doppelt/);
  });

  it('refuses a renamed sheet when formulas or names refer to sheets', () => {
    expect(() =>
      writeXlsx([{ name: 'Plan/Ist', zeilen: [[{ formel: 'A2', wert: 1 }]] }]),
    ).toThrow(/ins Leere/);
  });

  it('freezes rows and columns', () => {
    const sheet = parts([
      {
        name: 'T',
        zeilen: [
          ['a', 'b', 'c'],
          [1, 2, 3],
        ],
        fixiert: { zeilen: 1, spalten: 2 },
      },
    ])('xl/worksheets/sheet1.xml');
    expect(sheet).toContain(
      '<pane xSplit="2" ySplit="1" topLeftCell="C2" activePane="bottomRight" state="frozen"/>',
    );
  });

  it('writes row and column groups, hidden columns and row heights', () => {
    const sheet = parts([
      {
        name: 'T',
        zeilen: [['Los'], ['Schritt 1'], ['Schritt 2'], ['Los 2']],
        zeilenGruppen: [{ von: 2, bis: 3, zugeklappt: true }],
        spaltenGruppen: [{ von: 1, bis: 2 }],
        ausgeblendeteSpalten: [0],
        zeilenhoehen: [30],
      },
    ])('xl/worksheets/sheet1.xml');
    expect(sheet).toContain('<outlinePr summaryBelow="0" summaryRight="0"/>');
    expect(sheet).toContain('outlineLevelRow="1"');
    expect(sheet).toContain('<row r="1" ht="30" customHeight="1" collapsed="1">');
    expect(sheet).toContain('<row r="2" hidden="1" outlineLevel="1">');
    expect(sheet).toMatch(/<col min="1" max="1" width="[\d.]+" customWidth="1" hidden="1"\/>/);
  });
});

describe('validation, links, tables', () => {
  it('writes a dropdown list and a date range', () => {
    const sheet = parts([
      {
        name: 'T',
        zeilen: [
          ['Status', 'Datum'],
          [null, null],
        ],
        pruefungen: [
          {
            art: 'liste',
            bereich: 'A2:A9',
            werte: ['offen', 'in Arbeit', 'erledigt'],
            fehler: 'Bitte wählen.',
          },
          { art: 'datum', bereich: 'B2:B9', von: '2000-01-01', bis: '2099-12-31' },
        ],
      },
    ])('xl/worksheets/sheet1.xml');
    expect(sheet).toContain('<dataValidations count="2">');
    expect(sheet).toContain('<formula1>&quot;offen,in Arbeit,erledigt&quot;</formula1>');
    expect(sheet).toContain('error="Bitte wählen."');
    expect(sheet).toContain('type="date" operator="between"');
    expect(sheet).toContain(`<formula1>${dateToExcelSerial('2000-01-01')}</formula1>`);
  });

  it('refuses list values with commas', () => {
    expect(() =>
      writeXlsx([
        {
          name: 'T',
          zeilen: [['a']],
          pruefungen: [{ art: 'liste', bereich: 'A1', werte: ['a,b'] }],
        },
      ]),
    ).toThrow(XlsxWriteError);
  });

  it('writes internal links as a location and file links as an external relationship', () => {
    const get = parts([
      {
        name: 'Info',
        zeilen: [
          [{ wert: 'Gantt', link: { blatt: 'Gantt', zelle: 'B8' } }],
          [{ wert: 'To-do', link: { datei: 'To-do.xlsx', blatt: 'To-do' } }],
        ],
      },
      { name: 'Gantt', zeilen: [['x']] },
    ]);
    const sheet = get('xl/worksheets/sheet1.xml');
    expect(sheet).toContain(
      '<hyperlink ref="A1" location="&apos;Gantt&apos;!B8"/>'.replace(/&apos;/g, "'"),
    );
    expect(sheet).toContain('<hyperlink ref="A2" r:id="rId1" location="\'To-do\'!A1"/>');
    const rels = get('xl/worksheets/_rels/sheet1.xml.rels');
    expect(rels).toContain('Target="To-do.xlsx" TargetMode="External"');
  });

  it('refuses links to absolute addresses (no network from a cell)', () => {
    expect(() =>
      writeXlsx([
        { name: 'T', zeilen: [[{ wert: 'x', link: { datei: 'https://example.org/a.xlsx' } }]] },
      ]),
    ).toThrow(/relative/);
  });

  it('writes an Excel table with its own part and relationship', () => {
    const get = parts([
      {
        name: 'To-do',
        zeilen: [['# Kennzeile'], ['Schlüssel', 'Status'], ['a/b', 'offen'], ['a/c', 'erledigt']],
        kopfzeile: 2,
        tabelle: { name: 'ToDoListe', bereich: 'A2:B4' },
      },
    ]);
    const table = get('xl/tables/table1.xml');
    expect(table).toContain('name="ToDoListe" displayName="ToDoListe" ref="A2:B4"');
    expect(table).toContain('<tableColumn id="1" name="Schlüssel"/>');
    expect(get('xl/worksheets/sheet1.xml')).toContain(
      '<tableParts count="1"><tablePart r:id="rId1"/></tableParts>',
    );
    expect(get('[Content_Types].xml')).toContain('/xl/tables/table1.xml');
    expect(get('xl/worksheets/_rels/sheet1.xml.rels')).toContain('Target="../tables/table1.xml"');
  });

  it('refuses a table whose header is not distinct text, and a table with an autofilter', () => {
    const base = {
      name: 'T',
      zeilen: [
        ['a', 'a'],
        [1, 2],
      ],
    };
    expect(() => writeXlsx([{ ...base, tabelle: { name: 'Tab', bereich: 'A1:B2' } }])).toThrow(
      /doppelt/,
    );
    expect(() =>
      writeXlsx([
        {
          name: 'T',
          zeilen: [
            ['a', 1],
            [1, 2],
          ],
          tabelle: { name: 'Tab', bereich: 'A1:B2' },
        },
      ]),
    ).toThrow(/kein Text/);
    expect(() =>
      writeXlsx([
        {
          name: 'T',
          zeilen: [
            ['a', 'b'],
            [1, 2],
          ],
          tabelle: { name: 'Tab', bereich: 'A1:B2' },
          autofilter: 'A1:B2',
        },
      ]),
    ).toThrow(/schließen sich aus/);
  });

  it('every part of a workbook using all extensions is well-formed XML', () => {
    const error = allWellFormed(
      [
        {
          name: 'Plan',
          zeilen: [
            ['Schlüssel', 'Datum', 'Text'],
            [
              'a',
              { datum: '2027-01-04', stil: { hintergrund: 'F2F2F2' } },
              { wert: 'A & B <c> "d"', link: { blatt: 'To-do' } },
            ],
            [
              'b',
              { formel: 'IF(B2="","",B2+7)', datum: '2027-01-11' },
              { formel: 'B3>B2', wert: true },
            ],
          ],
          bedingteFormate: [
            { bereich: 'B2:B3', formel: 'B2<TODAY()', stil: { hintergrund: 'C00000' } },
          ],
          zeilenGruppen: [{ von: 3, bis: 3 }],
          autofilter: 'A1:C3',
          tabFarbe: '1F4E79',
        },
        {
          name: 'To-do',
          zeilen: [
            ['Schlüssel', 'Status'],
            ['a', 'offen'],
          ],
          tabelle: { name: 'ToDoListe', bereich: 'A1:B2' },
          pruefungen: [{ art: 'liste', bereich: 'B2', werte: ['offen', 'erledigt'] }],
        },
      ],
      { namen: [{ name: 'Plan_Schluessel', bezug: "'Plan'!$A$2:$A$3" }] },
    );
    expect(error).toEqual([]);
  });
});

describe('xmlFehler', () => {
  it('finds the usual mistakes', () => {
    expect(xmlError('<a><b/></a>')).toBeNull();
    expect(xmlError('<?xml version="1.0"?><a x="1">t &amp; u</a>')).toBeNull();
    expect(xmlError('<a><b></a>')).toMatch(/schließt/);
    expect(xmlError('<a>A & B</a>')).toMatch(/Entity/);
    expect(xmlError('<a x=1/>')).toMatch(/Anführungszeichen/);
    expect(xmlError('<a x="1" x="2"/>')).toMatch(/doppelt/);
    expect(xmlError('<a/><b/>')).toMatch(/Zweites/);
    expect(xmlError('<a>\u0001</a>')).toMatch(/U\+0001/);
  });
});
