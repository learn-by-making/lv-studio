import type { ConvertedTable } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import {
  analyseList,
  datasheetTable,
  dataList,
  dataValues,
  evaluateFormula,
  sourceFields,
  sourceValues,
} from './index.js';

const pairs: ConvertedTable = {
  name: 'Projektdaten',
  spalten: [
    { key: 'a', label: 'Bauherr' },
    { key: 'b', label: 'Stadt Beispielstadt' },
  ],
  zeilen: [
    { a: 'Zuschlagsfrist', b: '19.01.2027' },
    { a: 'Sicherheitsleistung', b: '5' },
    { a: 'Ansprechpartner', b: null },
  ],
  hinweise: [],
};

const dates: ConvertedTable = {
  name: 'Terminliste',
  spalten: [
    { key: 'gewerk', label: 'Gewerk' },
    { key: 'versand', label: 'Versand' },
    { key: 'submission', label: 'Submission' },
    { key: 'budget', label: 'Budget', einheit: '€' },
  ],
  zeilen: [
    { gewerk: 'Trockenbau', versand: '02.11.2026', submission: '20.11.2026', budget: '52.000,00' },
    { gewerk: 'Maler', versand: '09.11.2026', submission: '27.11.2026', budget: '31.500' },
  ],
  hinweise: [],
};

describe('Listen als Quellen der Datenliste (Spaltenanalyse)', () => {
  it('reads two columns as pairs — the heading row too — and their kinds from the values', () => {
    const { quelle: source, bericht: report } = analyseList('p', pairs, 'Projektdaten.xlsx');
    expect(source.art).toBe('paare');
    expect(source.spalten.map((s) => [s.label, s.art])).toEqual([
      ['Bauherr', 'text'],
      ['Zuschlagsfrist', 'datum'],
      ['Sicherheitsleistung', 'zahl'],
      ['Ansprechpartner', 'text'],
    ]);
    expect(report.join(' ')).toMatch(/1 Angabe\(n\) ohne Wert/);
  });

  it('reads a table: columns are fields, the row is found by Gewerk, never the first row by default', () => {
    const { quelle: source, bericht: report } = analyseList('t', dates, 'Termine.xlsx');
    expect(source.art).toBe('tabelle');
    expect(source.schluessel).toBe('gewerk');
    expect(source.spalten.map((s) => s.art)).toEqual(['text', 'datum', 'datum', 'betrag']);
    expect(report.join(' ')).toMatch(/über die Spalte „Gewerk“/);
    const w = sourceValues([source], { gewerk: 'Maler' });
    expect(w['liste:t:submission']).toEqual({
      wert: '2026-11-27',
      wie: 'Liste „Terminliste“: Zeile mit Gewerk = „Maler“',
    });
    expect(w['liste:t:budget']?.wert).toBe('31500');
    const none = sourceValues([source], { gewerk: 'Estrich' });
    expect(none['liste:t:submission']).toMatchObject({
      wert: null,
      wie: expect.stringMatching(/keine Zeile mit Gewerk = „Estrich“/),
    });
    const chosen = sourceValues([{ ...source, zeile: 0 }], { gewerk: 'Estrich' });
    expect(chosen['liste:t:submission']?.wert).toBe('2026-11-20');
  });

  it('gives own placeholders for formulas and forms — {Zuschlagsfrist}, {Terminliste.Submission}', () => {
    const qs = [
      analyseList('p', pairs, 'P.xlsx').quelle,
      analyseList('t', dates, 'T.xlsx').quelle,
    ];
    const list = dataList([], sourceFields(qs));
    const values = dataValues(list, {
      info: { gewerk: 'Trockenbau' },
      abgeleitet: {},
      eigene: {},
      listen: sourceValues(qs, { gewerk: 'Trockenbau' }),
    });
    expect(evaluateFormula('{Bauherr}, Frist {Zuschlagsfrist}', list, values)).toEqual({
      ok: true,
      wert: 'Stadt Beispielstadt, Frist 19.01.2027',
    });
    expect(evaluateFormula('= {Terminliste.Submission} + 30', list, values)).toEqual({
      ok: true,
      wert: '20.12.2026',
    });
    expect(evaluateFormula('= {Budget} * 1,19', list, values)).toEqual({
      ok: true,
      wert: '61.880,00 €',
    });
    const sheet = datasheetTable(list, values, [], ['Terminliste']);
    expect(sheet.zeilen.find((z) => z.angabe === 'Submission')).toMatchObject({
      wert: '20.11.2026',
      platzhalter: '{Submission}',
    });
  });
});
