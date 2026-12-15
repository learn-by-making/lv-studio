import { describe, expect, it } from 'vitest';
import {
  columnValues,
  listeFromRows,
  listeRows,
  listeWithLegends,
  missingColumns,
  proposeColumnType,
  typeProblems,
} from './liste.js';

const ROOMS = [
  ['Bürohaus Sonnenweg (erfunden)', '', ''],
  ['', '', ''],
  ['Raum-Nr.', 'Raumname', 'Fläche [m²]', 'Barrierefrei'],
  ['0.01', 'Flur', '48,6', 'ja'],
  ['0.02', 'Büro', '21,25', 'nein'],
  ['', '', '', ''],
  ['0.03', 'Büro', '', 'ja'],
];

describe('Liste', () => {
  it('finds the heading row, reads the unit from the heading and proposes the kinds', () => {
    const { liste, headerRow } = listeFromRows(ROOMS, { name: 'Raumliste.csv', listType: 'raeume' });
    expect(headerRow).toBe(2);
    expect(liste.kind).toBe('liste');
    expect(liste.listType).toBe('raeume');
    expect(liste.spalten.map((s) => [s.label, s.type, s.einheit])).toEqual([
      ['Raum-Nr.', 'text', undefined],
      ['Raumname', 'text', undefined],
      ['Fläche', 'zahl', 'm²'],
      ['Barrierefrei', 'janein', undefined],
    ]);
    // The empty row is left out, the line numbers are the file's; an empty cell stays empty.
    expect(liste.zeilennummern).toEqual([4, 5, 7]);
    expect(liste.zeilen[2]?.flaeche).toBeNull();
    expect(liste.zeilen[0]?.flaeche).toBe('48,6');
  });

  it('joins two heading rows into one name per column, a merged upper cell carried over', () => {
    const rows = [
      ['Nr', 'Fläche', '', 'Belag'],
      ['', 'netto [m²]', 'brutto [m²]', ''],
      ['1', '10', '12', 'Parkett'],
    ];
    const { liste } = listeFromRows(rows, { name: 'x', listType: 'raeume', headerRow: 0, headerRows: 2 });
    expect(liste.spalten.map((s) => s.label)).toEqual(['Nr', 'Fläche netto', 'Fläche brutto', 'Belag']);
    expect(liste.spalten[1]?.einheit).toBe('m²');
    expect(liste.zeilen).toHaveLength(1);
  });

  it('takes the planner’s choice over the proposal and reports a wrong kind by name', () => {
    const { liste, report } = listeFromRows(ROOMS, {
      name: 'Raumliste.csv',
      listType: 'raeume',
      columns: { raumname: { type: 'zahl' }, flaeche: { einheit: 'qm', label: 'Netto' } },
    });
    expect(liste.spalten[1]).toMatchObject({ type: 'zahl', confirmed: true });
    expect(liste.spalten[2]).toMatchObject({ label: 'Netto', einheit: 'qm', confirmed: true });
    expect(report.map((m) => m.text)).toContain(
      'Spalte „Raumname“ ist als Zahl gesetzt, 3 Werte sind es nicht (z. B. „Flur“).',
    );
    expect(typeProblems(liste)).toHaveLength(1);
  });

  it('counts the values of a column and names a missing standard column', () => {
    const { liste } = listeFromRows(ROOMS, { name: 'Raumliste.csv', listType: 'raeume' });
    expect(columnValues(liste, 'raumname')).toEqual({
      distinct: [
        { value: 'Flur', count: 1 },
        { value: 'Büro', count: 2 },
      ],
      empty: 0,
    });
    expect(
      missingColumns(liste, [
        { name: 'Raumnummer', found: (h) => /raum-?nr/i.test(h) },
        { name: 'Geschoss', found: (h) => /geschoss/i.test(h) },
        { name: 'Raumname', found: (h) => /raumname/i.test(h), type: 'zahl' },
      ]),
    ).toEqual([
      'In der Liste „Raumliste.csv“ fehlt die Spalte „Geschoss“.',
      'In der Liste „Raumliste.csv“ ist die Spalte „Raumname“ keine Zahl.',
    ]);
    expect(listeRows(liste)[0]).toEqual(['Raum-Nr.', 'Raumname', 'Fläche [m²]', 'Barrierefrei']);
  });

  it('proposes a kind from the values only', () => {
    expect(proposeColumnType(['1.234,50', '12', null])).toBe('zahl');
    expect(proposeColumnType(['ja', 'nein'])).toBe('janein');
    expect(proposeColumnType(['0.01', 'Flur'])).toBe('text');
    expect(proposeColumnType([null, ''])).toBe('text');
  });
});

describe('the legends of a Liste (NE13)', () => {
  const read = listeFromRows(
    [
      ['Lauf', 'Belag'],
      ['Lauf 1', 'KAU'],
      ['Lauf 2', 'LIN'],
    ],
    { name: 'Treppen.csv', listType: 'andere' },
  ).liste;

  it('puts a legend beside its column and leaves every cell as the file had it', () => {
    const legend = [{ short: 'KAU', word: 'Kautschuk' }];
    const out = listeWithLegends(read, { belag: legend, fehlt: legend, lauf: [] });
    expect(out.spalten.find((s) => s.key === 'belag')?.legende).toEqual(legend);
    expect(out.spalten.find((s) => s.key === 'lauf')?.legende).toBeUndefined();
    expect(out.zeilen).toEqual(read.zeilen);
    expect(out.zeilen[0]?.belag).toBe('KAU');
    expect(read.spalten.some((s) => s.legende)).toBe(false);
  });

  it('gives the same Liste back without a legend', () => {
    expect(listeWithLegends(read, {})).toBe(read);
  });
});
