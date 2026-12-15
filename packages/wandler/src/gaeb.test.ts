import { compareOz, type Position } from '@lv-studio/lv-model';
import { importGaeb } from '@lv-studio/gaeb';
import { describe, expect, it } from 'vitest';
import {
  csvToTable,
  detectTemplate,
  excelToTable,
  gaebToTable,
  LV_COLUMNS,
  lvTemplate,
  markerRow,
  type ConvertedTable,
  tableToCsv,
  tableToGaeb,
  tableToXlsx,
} from './index.js';

function ok<T>(result: { ok: true; ergebnis: T } | { ok: false; fehler: string }): T {
  if (!result.ok) throw new Error(result.fehler);
  return result.ergebnis;
}

/** A spreadsheet as an office would write it: own headings, a title row, gaps. */
const foreign: ConvertedTable = {
  name: 'Bodenbeläge Lindenhof',
  spalten: [
    { key: 'pos', label: 'Pos.' },
    { key: 'titel', label: 'Titel' },
    { key: 'bezeichnung', label: 'Bezeichnung' },
    { key: 'beschreibung', label: 'Beschreibung' },
    { key: 'anzahl', label: 'Anzahl' },
    { key: 'me', label: 'ME' },
    { key: 'einheitspreis', label: 'Einheitspreis', einheit: '€' },
    { key: 'bemerkung', label: 'Bemerkung' },
  ],
  zeilen: [
    { pos: null, titel: 'Bodenbeläge', bezeichnung: null, beschreibung: null },
    {
      pos: '1.02.0010',
      titel: 'Bodenbeläge',
      bezeichnung: 'Linoleum 2,5 mm',
      beschreibung: 'Linoleum liefern und verlegen.',
      anzahl: 48.6,
      me: 'm²',
      einheitspreis: 38.5,
      bemerkung: 'intern',
    },
    {
      pos: '1.02.0020',
      titel: 'Bodenbeläge',
      bezeichnung: 'Sockelleiste Holz',
      beschreibung: null,
      anzahl: '29,8',
      me: 'm',
      einheitspreis: null,
    },
    { pos: '1.02.0030', bezeichnung: null, anzahl: 1, me: 'St' },
    { pos: null, bezeichnung: 'Ohne OZ', anzahl: 1, me: 'St' },
    { pos: '1.02.0040', bezeichnung: 'Ohne Menge', anzahl: null, me: 'm²' },
    { pos: '1.02.0050', bezeichnung: 'Menge Text', anzahl: 'viel', me: 'm²' },
    { pos: '1.02.0060', bezeichnung: 'Ohne Einheit', anzahl: 2, me: null },
    { pos: '1.02.0010', bezeichnung: 'Doppelt', anzahl: 2, me: 'St' },
    { pos: '2.01.0010', bezeichnung: 'Anderes Los', anzahl: 2, me: 'St' },
    { pos: '1.03.0010', titel: 'Fliesen', bezeichnung: 'Fliesen', anzahl: 12, me: 'm²' },
  ],
  hinweise: [],
  zeilennummern: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
};

describe('tabelleZuGaeb', () => {
  const result = tableToGaeb(foreign, { projektName: 'Bürohaus Lindenhof' });
  const inputFile = ok(result);
  const texts = result.bericht.map((m) => `${m.art}: ${m.text}`);

  it('recognises headings by synonym and writes X82 when prices exist', () => {
    expect(inputFile.phase).toBe('82');
    expect(inputFile.dateiname).toBe('Bürohaus_Lindenhof_LV.X82');
    expect(inputFile.xml).toContain('GAEB_DA_XML/DA82/3.3');
    // Another level-1 Gliederungspunkt („Anderes Los“) is taken since GL.6: no Lot of its own, no „only one lot“.
    expect(inputFile.positionen.map((p) => p.oz)).toEqual(['1.02.0010', '1.02.0020', '2.01.0010', '1.03.0010']);
    expect(texts).toContain(
      'verworfen: Spalte „Bemerkung“ gehört zu keinem LV-Feld und wird nicht übernommen.',
    );
  });

  it('keeps provenance and leaves a missing price empty', () => {
    const [first, second] = inputFile.positionen;
    expect(first?.formula).toBe('aus Tabelle Bodenbeläge Lindenhof, Zeile 4');
    expect(first?.manual).toBe(true);
    expect(first?.unitPrice).toBe(38.5);
    expect(second?.unitPrice).toBeNull();
    expect(second?.source.quantity).toBe(29.8);
  });

  it('an OZ without a lot stays without one (KA4.2); only a lot the planner names is put before it; one LV has one form', () => {
    const rows = (pos: string[]) => ({ ...foreign, zeilen: pos.map((p) => ({ pos: p, titel: 'Boden', bezeichnung: `B ${p}`, anzahl: 1, me: 'St' })) });
    const plain = tableToGaeb(rows(['02.0010', '02.0020']));
    expect(ok(plain).positionen.map((p) => [p.oz, p.title])).toEqual([['02.0010', '02'], ['02.0020', '02']]);
    expect(ok(plain).xml).not.toContain('<Type>Lot</Type>');
    const named = tableToGaeb(rows(['02.0010']), { los: '3' });
    expect(ok(named).positionen.map((p) => [p.oz, p.title])).toEqual([['3.02.0010', '3.02']]);
    expect(named.bericht.map((m) => m.text)).toContain('1 OZ ohne Los, mit Los 3 ergänzt.');
    const mixed = tableToGaeb(rows(['1.02.0010', '02.0020']));
    expect(mixed.bericht.map((m) => m.text)).toContainEqual(expect.stringMatching(/OZ 02\.0020 hat 1 Gliederungsebene\(n\), die erste OZ 2/));
  });

  it('reads one to four levels (GL.6): the Gliederungspunkte above those that hold positions come too', () => {
    const rows = (pos: string[]) => ({ ...foreign, zeilen: pos.map((p) => ({ pos: p, titel: 'Wand', bezeichnung: `B ${p}`, anzahl: 1, me: 'St' })) });
    const four = ok(tableToGaeb(rows(['1.01.02.03.0010', '1.01.02.03.0020', '1.01.02.04.0010']), { losBezeichnung: 'Haus A' }));
    expect(four.titel).toEqual([
      { key: '1', name: 'Haus A' },
      { key: '1.01', name: '' },
      { key: '1.01.02', name: '' },
      { key: '1.01.02.03', name: 'Wand' },
      { key: '1.01.02.04', name: 'Wand' },
    ]);
    expect([...four.xml.matchAll(/<Type>(\w+)<\/Type>/g)].map((m) => m[1])).toEqual(['BoQLevel', 'BoQLevel', 'BoQLevel', 'BoQLevel', 'Item']);
    expect(importGaeb(four.xml, four.dateiname).positions.map((p) => p.oz)).toEqual(['1.01.02.03.0010', '1.01.02.03.0020', '1.01.02.04.0010']);
    expect(tableToGaeb(rows(['1.01.02.03.04.0010'])).ok).toBe(false);
  });

  it('reports every row it could not use, by its file row', () => {
    const dropped = result.bericht.filter((m) => m.art === 'verworfen').map((m) => m.zeile);
    expect(dropped).toEqual(expect.arrayContaining([3, 6, 7, 8, 9, 10, 11]));
    expect(dropped).not.toContain(12);
    expect(texts).toContainEqual(expect.stringMatching(/Zeile 8: OZ 1\.02\.0040 ohne Menge/));
    expect(texts).toContainEqual(expect.stringMatching(/Zeile 11: OZ 1\.02\.0010 doppelt/));
    expect(texts).toContainEqual(expect.stringMatching(/in einem AVA-Programm ohne Fehler eingelesen/));
  });

  it('writes a file the GAEB reader reads back', () => {
    const lv = importGaeb(inputFile.xml, inputFile.dateiname);
    expect(lv.positions).toHaveLength(4);
    // Level 1 is written with its own name (the table's); a Gliederungspunkt without a name reads back as its key.
    expect(lv.titles).toEqual([
      { key: '1', name: 'Bodenbeläge Lindenhof' },
      { key: '1.02', name: 'Bodenbeläge' },
      { key: '1.03', name: 'Fliesen' },
      { key: '2', name: 'Bodenbeläge Lindenhof' },
      { key: '2.01', name: '2.01' },
    ]);
    expect(lv.positions[0]?.unitPrice).toBe(38.5);
  });

  it('writes X83 without prices and says the prices are not in it', () => {
    const forced = tableToGaeb(foreign, { phase: '83' });
    expect(ok(forced).xml).not.toContain('<UP>');
    expect(forced.bericht.some((m) => m.text.startsWith('X83 trägt keine Preise'))).toBe(true);
    const noPrices = ok(
      tableToGaeb({ ...foreign, zeilen: foreign.zeilen.map((z) => ({ ...z, einheitspreis: null })) }),
    );
    expect(noPrices.phase).toBe('83');
  });

  it('writes X81 on request, without prices, and says so', () => {
    const x81 = tableToGaeb(foreign, { phase: '81' });
    const inputFile = ok(x81);
    expect(inputFile.xml).toContain('<DP>81</DP>');
    expect(inputFile.xml).not.toContain('<UP>');
    expect(inputFile.dateiname).toMatch(/\.X81$/);
    expect(x81.bericht.some((m) => m.text.startsWith('X81 trägt keine Preise'))).toBe(true);
  });

  it('refuses a table without the needed columns', () => {
    const result = tableToGaeb({ ...foreign, spalten: foreign.spalten.slice(0, 3) });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fehler).toMatch(/menge, einheit/);
  });
});

describe('gaebZuTabelle', () => {
  it('reads an exported LV back into the LV columns', () => {
    const inputFile = ok(tableToGaeb(foreign));
    const result = gaebToTable(inputFile.xml, inputFile.dateiname);
    const { tabelle: table, phase } = ok(result);
    expect(phase).toBe('82');
    expect(table.spalten).toEqual(LV_COLUMNS);
    expect(table.vorlage?.art).toBe('lv');
    expect(table.zeilen[0]).toEqual({
      oz: '1.02.0010',
      titelpfad: 'Bodenbeläge',
      kurztext: 'Linoleum 2,5 mm',
      langtext: 'Linoleum liefern und verlegen.',
      menge: 48.6,
      einheit: 'm²',
      ep: 38.5,
      gp: 1871.1,
    });
    // No price: EP and GP stay empty, never 0.
    expect(table.zeilen[1]?.ep).toBeNull();
    expect(table.zeilen[1]?.gp).toBeNull();
    expect(table.zeilen[1]?.langtext).toBeNull();
  });

  it('keeps a missing quantity and unit visible', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA83/3.3"><GAEBInfo><Version>3.3</Version></GAEBInfo>
<Award><DP>83</DP><BoQ><BoQInfo><Name>Kita Sonnenhof</Name></BoQInfo><BoQBody>
<BoQCtgy RNoPart="01"><LblTx>Maler</LblTx><BoQBody><Itemlist>
<Item RNoPart="0010"><Qty>12.500</Qty><QU>m2</QU><Description><CompleteText><OutlineText>Anstrich</OutlineText></CompleteText></Description></Item>
<Item RNoPart="0020"><Description><CompleteText><OutlineText>Ohne Menge</OutlineText></CompleteText></Description></Item>
</Itemlist></BoQBody></BoQCtgy></BoQBody></BoQ></Award></GAEB>`;
    const result = gaebToTable(xml, 'Maler.X83');
    const { tabelle: table } = ok(result);
    expect(table.zeilen[0]?.menge).toBe(12.5);
    expect(table.zeilen[0]?.ep).toBeNull();
    expect(table.zeilen[1]?.menge).toBeNull();
    expect(table.zeilen[1]?.gp).toBeNull();
    const texts = result.bericht.map((m) => m.text);
    expect(texts.some((t) => t.includes('Menge fehlt'))).toBe(true);
    expect(texts.some((t) => t.startsWith('1 Position(en) ohne Einheit'))).toBe(true);
  });

  it('refuses phases the reader does not read', () => {
    const result = gaebToTable(
      '<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA84/3.3"><Award><DP>84</DP></Award></GAEB>',
      'Angebot.X84',
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fehler).toMatch(/X84/);
  });
});

describe('the LV template and its marker', () => {
  it('writes and recognises the marker line', () => {
    expect(markerRow('lv', 'Muster')).toBe('# lv-studio-Vorlage wandler/1 · lv · Muster');
    expect(detectTemplate([[''], ['# lv-studio-Vorlage wandler/1 · lv · Muster']])).toEqual({
      version: 'wandler/1',
      art: 'lv',
      zeile: '# lv-studio-Vorlage wandler/1 · lv · Muster',
      zeilenIndex: 1,
    });
    expect(detectTemplate([['# growbyneed-Vorlage · gbn-vorlage/1']])).toBeNull();
  });

  it('round-trips through CSV: filled in, read back, mapped by key', () => {
    const template = lvTemplate('Maler Sonnenhof');
    const csv = ok(tableToCsv(template)).text;
    expect(csv.split('\r\n')[0]).toBe('﻿# lv-studio-Vorlage wandler/1 · lv · Maler Sonnenhof');
    // Somebody fills in two rows.
    const filled = `${csv}1.01.0010;Malerarbeiten;Wandanstrich;Dispersion, zweifach;120,5;m²;;\r\n1.01.0020;Malerarbeiten;Deckenanstrich;;46,8;m²;8,2;\r\n`;
    const read = csvToTable(new TextEncoder().encode(filled), 'Maler');
    const table = ok(read);
    expect(table.vorlage?.art).toBe('lv');
    expect(table.hinweise).toHaveLength(2);
    const gaeb = tableToGaeb(table);
    const inputFile = ok(gaeb);
    expect(gaeb.bericht.some((m) => m.text.startsWith('LV-Vorlage erkannt'))).toBe(true);
    expect(inputFile.positionen.map((p) => [p.oz, p.unitPrice])).toEqual([
      ['1.01.0010', null],
      ['1.01.0020', 8.2],
    ]);
    expect(inputFile.positionen[0]?.formula).toBe('aus Tabelle Maler, Zeile 5');
  });

  it('round-trips GAEB → xlsx → GAEB', async () => {
    const first = ok(tableToGaeb(foreign));
    const { tabelle: table } = ok(gaebToTable(first.xml, first.dateiname));
    const xlsx = ok(tableToXlsx(table));
    const back = ok(await excelToTable(xlsx.bytes));
    expect(back.vorlage?.art).toBe('lv');
    expect(back.zeilen).toEqual(table.zeilen);
    const second = ok(tableToGaeb(back, { projektName: table.name }));
    // The file is in outline order (level 1 „2“ after „1“), the first table in its rows' order.
    const byOz = (a: Position, b: Position) => compareOz(a.oz, b.oz);
    expect([...second.positionen].sort(byOz).map((p) => [p.oz, p.source.quantity, p.unit, p.unitPrice])).toEqual(
      [...first.positionen].sort(byOz).map((p) => [p.oz, p.source.quantity, p.unit, p.unitPrice]),
    );
  });
});
