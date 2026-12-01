import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeXlsx, writeXlsxCompressed } from '@lv-studio/datei';
import { readXlsx } from '@lv-studio/import';
import { describe, expect, it } from 'vitest';
import {
  sheetToTable,
  csvToTable,
  unitFromHeading,
  excelToTable,
  columnKey,
  type ConvertedTable,
  tableToCsv,
  tableToXlsx,
  tableToXlsxCompressed,
  cellValue,
} from './index.js';

const SAMPLES = join(import.meta.dirname, '..', '..', '..', 'beispiele');
const bytes = (name: string) => new Uint8Array(readFileSync(join(SAMPLES, name)));

function ok<T>(result: { ok: true; ergebnis: T } | { ok: false; fehler: string }): T {
  if (!result.ok) throw new Error(result.fehler);
  return result.ergebnis;
}

const rooms: ConvertedTable = {
  name: 'Räume EG',
  spalten: [
    { key: 'nummer', label: 'Nummer' },
    { key: 'name', label: 'Name' },
    { key: 'flaeche', label: 'Fläche', einheit: 'm²' },
    { key: 'hoehe', label: 'Höhe', einheit: 'm' },
    { key: 'ep', label: 'EP', einheit: '€' },
  ],
  zeilen: [
    { nummer: '0.01', name: 'Foyer', flaeche: 48.6, hoehe: 3, ep: 12.5 },
    { nummer: '0.02', name: 'Büro; hell', flaeche: 18.4, hoehe: null, ep: null },
    {
      nummer: '0010',
      name: 'Text mit "Zitat"\nund Zeilenumbruch',
      flaeche: 0,
      hoehe: 2.75,
      ep: null,
    },
  ],
  hinweise: ['Fiktive Daten'],
};

describe('headings and cells', () => {
  it('reads a unit from the end of the heading only', () => {
    expect(unitFromHeading('Fläche [m²]')).toEqual({ label: 'Fläche', einheit: 'm²' });
    expect(unitFromHeading('Umfang (m)')).toEqual({ label: 'Umfang', einheit: 'm' });
    expect(unitFromHeading('Pos. (alt)')).toEqual({ label: 'Pos. (alt)' });
    expect(unitFromHeading('Schalqualität')).toEqual({ label: 'Schalqualität' });
    expect(unitFromHeading('[m²]')).toEqual({ label: '[m²]' });
  });

  it('makes keys', () => {
    expect(columnKey('Fläche (netto)')).toBe('flaeche_netto');
    expect(columnKey('Größe')).toBe('groesse');
    expect(columnKey('—')).toBe('spalte');
  });

  it('turns only unambiguous German numbers into numbers', () => {
    expect(cellValue('48,6')).toBe(48.6);
    expect(cellValue('12')).toBe(12);
    expect(cellValue('-3,5')).toBe(-3.5);
    expect(cellValue('1.234,50')).toBe(1234.5);
    expect(cellValue('0010')).toBe('0010');
    expect(cellValue('1.03')).toBe('1.03');
    expect(cellValue('28.09.2026')).toBe('28.09.2026');
    expect(cellValue('')).toBeNull();
    expect(cellValue('48,6', false)).toBe('48,6');
  });
});

describe('blattZuTabelle', () => {
  it('reports what it leaves out and what it is unsure about', () => {
    const result = sheetToTable(
      [
        ['Raumbuch Lindenhof', '', '', '', ''],
        ['', '', '', '', ''],
        ['Raum-Nr.', 'Fläche [m²]', '', '', 'Fläche [m²]'],
        ['0.01', '48,6', '', 'x', '50'],
        ['', '', '', '', ''],
        ['0.02', '', '', '', ''],
      ],
      'Test',
    );
    const t = ok(result);
    expect(t.spalten.map((s) => s.key)).toEqual(['raum_nr', 'flaeche', 'spalte_d', 'flaeche_2']);
    expect(t.spalten[1]).toEqual({ key: 'flaeche', label: 'Fläche', einheit: 'm²' });
    expect(t.zeilen).toEqual([
      { raum_nr: '0.01', flaeche: 48.6, spalte_d: 'x', flaeche_2: 50 },
      { raum_nr: '0.02', flaeche: null, spalte_d: null, flaeche_2: null },
    ]);
    expect(t.zeilennummern).toEqual([4, 6]);
    const texts = result.bericht.map((m) => `${m.art}: ${m.text}`);
    expect(texts).toContainEqual(expect.stringMatching(/^verworfen: Zeile 1 über der Kopfzeile/));
    expect(texts).toContainEqual('verworfen: Leere Spalte ohne Überschrift weggelassen: C.');
    expect(texts).toContainEqual(expect.stringMatching(/^unklar: Spalte D hat Werte/));
    expect(texts).toContainEqual(
      expect.stringMatching(/^unklar: Überschrift „fläche“ kommt mehrfach/),
    );
    expect(texts).toContainEqual('info: 1 leere Zeile(n) übersprungen.');
  });

  it('refuses an empty sheet', () => {
    expect(sheetToTable([[''], ['']], 'leer').ok).toBe(false);
  });
});

describe('excelZuTabelle', () => {
  it('skips a title block above the header and says so', async () => {
    const result = await excelToTable(bytes('Raumliste_Lindenhof_mit_vorspann.xlsx'));
    const t = ok(result);
    expect(t.spalten[0]?.label).toBe('Nr.');
    expect(t.zeilen[0]?.nr).toBe('0.01');
    expect(t.zeilen[0]?.nrf).toBe(48.6);
    expect(t.zeilennummern?.[0]).toBe(5);
    const dropped = result.bericht.filter((m) => m.art === 'verworfen').map((m) => m.text);
    expect(dropped.some((text) => text.includes('Bürohaus Lindenhof — Raumbuch'))).toBe(true);
    expect(dropped.some((text) => text.includes('Planstand 28.09.2026'))).toBe(true);
  });

  it('reports merged cells and leaves them empty by default', async () => {
    const result = await excelToTable(bytes('Raumliste_Sonnenhof_verbundene_zellen.xlsx'));
    const t = ok(result);
    expect(t.spalten[0]?.label).toBe('Raum-Nr.');
    expect(t.zeilen[0]?.geschoss).toBe('UG');
    expect(t.zeilen[1]?.geschoss).toBeNull();
    const unclear = result.bericht.filter((m) => m.art === 'unklar').map((m) => m.text);
    expect(unclear).toContainEqual(
      'Verbundene Zellen C3:C21: Wert „UG“ steht nur in der ersten Zelle, die übrigen 18 bleiben leer.',
    );
    // The group row above the real header is dropped with its content.
    expect(result.bericht.some((m) => m.art === 'verworfen' && m.text.includes('Maße'))).toBe(true);
  });

  it('fills merged cells only when asked', async () => {
    const t = ok(
      await excelToTable(bytes('Raumliste_Sonnenhof_verbundene_zellen.xlsx'), {
        verbundeneAuffuellen: true,
      }),
    );
    expect(t.zeilen[1]?.geschoss).toBe('UG');
    expect(t.zeilen[18]?.geschoss).toBe('UG');
  });

  it('refuses what is not a workbook', async () => {
    const result = await excelToTable(new TextEncoder().encode('kein excel'));
    expect(result.ok).toBe(false);
  });

  it('names the sheets it did not take', async () => {
    const file = writeXlsx([
      {
        name: 'Erstes',
        zeilen: [
          ['A', 'B'],
          ['1', '2'],
        ],
      },
      { name: 'Zweites', zeilen: [['C'], ['3']] },
    ]);
    const result = await excelToTable(file);
    expect(result.bericht[0]).toEqual({
      art: 'verworfen',
      text: 'Weitere Blätter nicht übernommen: „Zweites“.',
    });
    const second = ok(await excelToTable(file, { blatt: 'Zweites' }));
    expect(second.zeilen).toEqual([{ c: 3 }]);
    expect((await excelToTable(file, { blatt: 'Drittes' })).ok).toBe(false);
  });
});

describe('xlsx round trip through the importer', () => {
  it('datei writer → import reader: values, blanks, booleans, several sheets', async () => {
    const sheetList = [
      {
        name: 'Liste',
        zeilen: [
          ['Nummer', 'Fläche', 'Geprüft', 'Bemerkung'],
          ['0.01', 48.6, true, null],
          ['0010', null, false, 'Ä & <b>'],
        ],
      },
      { name: 'Zwei', zeilen: [['x'], [1.5]] },
    ];
    for (const file of [writeXlsx(sheetList), await writeXlsxCompressed(sheetList)]) {
      const book = readXlsx(file);
      expect(book.sheets.map((s) => s.name)).toEqual(['Liste', 'Zwei']);
      expect(book.sheets[0]?.rows).toEqual([
        ['Nummer', 'Fläche', 'Geprüft', 'Bemerkung'],
        ['0.01', '48,6', 'WAHR', ''],
        ['0010', '', 'FALSCH', 'Ä & <b>'],
      ]);
      expect(book.sheets[1]?.rows).toEqual([['x'], ['1,5']]);
    }
    const inline = readXlsx(writeXlsx(sheetList, { texte: 'inline' }));
    expect(inline.sheets[0]?.rows[2]?.[3]).toBe('Ä & <b>');
  });

  it('Tabelle → xlsx → Tabelle keeps values, empties and notes', async () => {
    const file = ok(tableToXlsx(rooms));
    expect(file.dateiname).toBe('Räume_EG.xlsx');
    const back = ok(await excelToTable(file.bytes));
    expect(back.spalten).toEqual(rooms.spalten);
    expect(back.zeilen).toEqual(rooms.zeilen);
    expect(back.hinweise).toEqual(rooms.hinweise);
    // A zero is a zero and an empty cell is empty — never confused.
    expect(back.zeilen[2]?.flaeche).toBe(0);
    expect(back.zeilen[1]?.hoehe).toBeNull();

    const packed = ok(await tableToXlsxCompressed([rooms, { ...rooms, name: 'Räume EG' }]));
    const book = readXlsx(packed.bytes);
    expect(book.sheets.map((s) => s.name)).toEqual(['Räume EG', 'Räume EG (2)']);
  });

  it('reports a renamed sheet and values without a column', () => {
    const result = tableToXlsx({
      ...rooms,
      name: 'Raumliste: Erdgeschoss und Obergeschoss',
      zeilen: [{ nummer: '1', fremd: 'x' }],
    });
    const texts = result.bericht.map((m) => m.text);
    expect(texts.some((t) => t.startsWith('Blattname „Raumliste: Erdgeschoss'))).toBe(true);
    expect(texts.some((t) => t.includes('Werte ohne Spalte nicht geschrieben (fremd)'))).toBe(true);
  });

  it('refuses a text Excel cannot hold instead of cutting it', () => {
    const result = tableToXlsx({ ...rooms, zeilen: [{ name: 'x'.repeat(40000) }] });
    expect(result.ok).toBe(false);
  });
});

describe('csv', () => {
  it('Tabelle → CSV → Tabelle', () => {
    const csv = ok(tableToCsv(rooms));
    expect(
      csv.text.startsWith('﻿# Fiktive Daten\r\nNummer;Name;Fläche [m²];Höhe [m];EP [€]\r\n'),
    ).toBe(true);
    expect(csv.text).toContain('0.01;Foyer;48,6;3;12,5');
    const back = csvToTable(new TextEncoder().encode(csv.text), 'Räume EG');
    const t = ok(back);
    expect(t.zeilen).toEqual(rooms.zeilen);
    expect(t.hinweise).toEqual(['Fiktive Daten']);
    expect(back.bericht[0]?.text).toMatch(/Trennzeichen „;“/);
  });

  it('reads the sample room list', () => {
    const t = ok(csvToTable(bytes('Raumliste_Lindenhof.csv'), 'Lindenhof'));
    expect(t.zeilen.length).toBeGreaterThan(5);
  });
});

describe('header row under a title block', () => {
  it('reads the price sheet from its header and says why that row', async () => {
    const r = await excelToTable(bytes('lindenhof/06_Preisansaetze_Lindenhof.xlsx'), {
      blatt: 'Belaege',
      erwarteteFelder: { ep: ['ep_netto'] },
    });
    const table = ok(r);
    expect(table.spalten.map((s) => s.label)).toContain('Belag / Leistung');
    expect(table.zeilen[0]?.gewerk).toBe('Bodenbelag');
    const info = r.bericht.find((m) => m.text.startsWith('Kopfzeile in Zeile 4'));
    expect(info?.text).toContain('erwartete Spalten ep');
    expect(info?.text).toMatch(/Zeile \d+ nicht genommen: .* kehren in derselben Spalte wieder/);
  });

  it('reads the Leitfabrikat list from its header without help', async () => {
    const table = ok(
      await excelToTable(bytes('atelierhaus-glashuette/06_Leitfabrikate_Glashuette.xlsx')),
    );
    expect(table.spalten[0]?.label).toBe('Gewerk');
  });
});
