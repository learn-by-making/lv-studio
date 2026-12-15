import { readZipStored } from '@lv-studio/datei';
import { describe, expect, it } from 'vitest';
import type { Calibration } from '../quantities/calibration.js';
import { type MarkupColumn, withValue } from './columns.js';
import { type Markup, markupRow, type MarkupRow } from './markup.js';
import { type GroupSum, groupSums, groupSumsCsv, groupSumsXlsx, groupSumText, type LvLookup, normalUnit, sameUnit, sumSources } from './sums.js';

/** 1 page unit = 1 cm: a fictional page at a declared scale. */
const CAL: Calibration = { art: 'massstab', seite: 1, meterJeEinheit: 0.01, massstab: 100, quelle: 'planer', bestaetigt: true, satz: 'Maßstab 1:100 (vom Planer angegeben)' };

const line = (id: string, cm: number, extra: Partial<Markup> = {}): Markup => ({ id, seite: 1, art: 'strecke', punkte: [{ x: 0, y: 0 }, { x: cm, y: 0 }], fang: [null, null], bezeichnung: 'Sockelleiste', notiz: '', ...extra });
const area = (id: string, w: number, h: number, extra: Partial<Markup> = {}): Markup => ({
  id,
  seite: 1,
  art: 'flaeche',
  punkte: [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ],
  fang: [null, null, null, null],
  bezeichnung: 'Linoleum',
  notiz: '',
  ...extra,
});
const count = (id: string, n: number, extra: Partial<Markup> = {}): Markup => ({
  id,
  seite: 2,
  art: 'zaehlen',
  punkte: Array.from({ length: n }, (_, i) => ({ x: i * 10, y: 0 })),
  fang: Array.from({ length: n }, () => null),
  bezeichnung: 'Bodentank',
  notiz: '',
  ...extra,
});
const rows = (ms: Markup[], cal: Calibration | null = CAL): MarkupRow[] => ms.map((m) => markupRow(m, m.seite === 1 ? cal : null));
const byName = (sums: GroupSum[], name: string) => sums.find((g) => g.name === name) as GroupSum;

describe('Einheiten vergleichen', () => {
  it('m2 = m², m3 = m³, Stk/St/Stck/Stück = St; Groß und Klein und Leerzeichen zählen nicht', () => {
    expect(normalUnit(' M 2 ')).toBe('m²');
    expect(sameUnit('m2', 'm²')).toBe(true);
    expect(sameUnit('m3', 'M³')).toBe(true);
    for (const u of ['Stk', 'St', 'Stck', 'Stück', 'st']) expect(sameUnit(u, 'St')).toBe(true);
    expect(sameUnit('m', 'lfm')).toBe(false);
    expect(sameUnit('psch', 'St')).toBe(false);
    expect(sameUnit('St.', 'St')).toBe(false);
  });
});

describe('Summen je Gruppe', () => {
  const ms = [
    line('l1', 1240, { oz: '01.02.0010', raum: '0.21' }),
    line('l2', 820, { oz: '01.02.0010', raum: '0.22' }),
    area('f1', 600, 410, { oz: '01.03.0010', raum: '0.21', ebene: 'Boden' }),
    // no OZ: its own group, not dropped
    area('f2', 200, 300, { raum: '0.21', ebene: 'Boden' }),
    count('z1', 3, { oz: '01.04.0010' }),
    // a radius is measured, never summed
    { id: 'r1', seite: 1, art: 'radius', punkte: [{ x: 0, y: 0 }, { x: 100, y: 0 }], fang: [null, null], bezeichnung: 'Stütze', notiz: '', oz: '01.02.0010' } as Markup,
    // a text marking has no quantity
    { id: 't1', seite: 1, art: 'text', punkte: [{ x: 0, y: 0 }], fang: [null], bezeichnung: 'Hinweis', notiz: '', oz: '01.02.0010' } as Markup,
  ];

  it('nach LV-Position: Menge, Einheit, Messungen, ohne Wert, Formel in Worten; „ohne LV-Position“ zuletzt', () => {
    const sums = groupSums(rows(ms), 'oz');
    expect(sums.map((g) => g.name)).toEqual(['01.02.0010', '01.03.0010', '01.04.0010', 'ohne LV-Position']);
    const a = byName(sums, '01.02.0010');
    expect(a).toMatchObject({ einheit: 'm', messungen: 2, ohneWert: 0, grund: null, lv: null });
    expect(a.menge).toBeCloseTo(20.6, 9);
    expect(a.formel).toBe('Summe aus 2 Messungen: 12,4 + 8,2 = 20,60 m');
    expect(groupSumText(a)).toBe('20,60 m');
    expect(groupSumText(byName(sums, '01.04.0010'))).toBe('3 St');
    expect(byName(sums, 'ohne LV-Position').menge).toBeCloseTo(6, 9);
  });

  it('nach Raum, Ebene, Betreff und Seite; gemischte Einheiten ergeben keine Summe, und der Grund nennt sie', () => {
    const raum = groupSums(rows(ms), 'raum');
    expect(raum.map((g) => g.name)).toEqual(['0.21', '0.22', 'ohne Raum']);
    const mixed = byName(raum, '0.21');
    expect(mixed).toMatchObject({ einheit: null, einheiten: ['m', 'm²'], menge: null, messungen: 3 });
    expect(mixed.grund).toBe('Einheiten gemischt (m, m²): keine Summe. Addiert werden nur gleiche Einheiten.');
    expect(groupSumText(mixed)).toBeNull();
    expect(groupSums(rows(ms), 'ebene').map((g) => g.name)).toEqual(['Boden', 'ohne Ebene']);
    expect(groupSums(rows(ms), 'betreff').map((g) => g.name)).toEqual(['Bodentank', 'Linoleum', 'Sockelleiste']);
    expect(groupSums(rows(ms), 'seite').map((g) => g.name)).toEqual(['Seite 1', 'Seite 2']);
    expect(groupSums(rows(ms), 'seite')[0]?.grund).toContain('Einheiten gemischt (m, m²)');
  });

  it('Zeilen ohne Wert zählen getrennt und nie als 0; ohne jeden Wert keine Summe', () => {
    const page2 = [line('l1', 1240, { oz: '1', seite: 2 }), line('l2', 800, { oz: '1' }), line('l3', 500, { oz: '2', seite: 2 })];
    const sums = groupSums(rows(page2), 'oz');
    const one = byName(sums, '1');
    expect(one).toMatchObject({ messungen: 2, ohneWert: 1, einheit: 'm' });
    expect(one.menge).toBeCloseTo(8, 9);
    expect(one.formel).toBe('Summe aus 1 Messung: 8 = 8,00 m; 1 Messung ohne Wert nicht mitgezählt');
    expect(byName(sums, '2')).toMatchObject({ menge: null, messungen: 1, ohneWert: 1, grund: 'Keine der 1 Messung hat einen Wert: keine Summe.' });
  });

  it('kann statt der Menge eine Zahlen- oder Formelspalte summieren, mit deren Einheit', () => {
    const cols: MarkupColumn[] = [
      { id: 'c1', name: 'Verschnitt', art: 'zahl' },
      { id: 'c2', name: 'Mit Verschnitt', art: 'formel', formel: 'Wert × (1 + Verschnitt)', einheit: 'm²' },
      { id: 'c3', name: 'Belag', art: 'text' },
    ];
    expect(sumSources(cols).map((s) => s.name)).toEqual(['Menge', 'Verschnitt', 'Mit Verschnitt']);
    const two = [withValue(area('f1', 600, 410, { oz: '1' }), 'c1', 0.05), area('f2', 200, 300, { oz: '1' })];
    const [g] = groupSums(rows(two), 'oz', { columns: cols, of: 'c2' });
    expect(g).toMatchObject({ einheit: 'm²', messungen: 2, ohneWert: 1 });
    expect(g?.menge).toBeCloseTo(25.83, 9);
    // a text column cannot be summed: the quantity stands
    expect(groupSums(rows(two), 'oz', { columns: cols, of: 'c3' })[0]?.menge).toBeCloseTo(30.6, 9);
  });
});

describe('Summen mit dem offenen LV (nur lesen)', () => {
  const lv: LvLookup = new Map([
    ['01.02.0010', { kurztext: 'Sockelleiste Holz', einheit: 'm' }],
    ['01.03.0010', { kurztext: 'Linoleumbelag', einheit: 'm2' }],
    ['01.04.0010', { kurztext: 'Bodentank', einheit: 'Stk' }],
    ['01.05.0010', { kurztext: 'Estrich', einheit: 'm²' }],
  ]);
  const ms = [
    line('l1', 1240, { oz: '01.02.0010' }),
    area('f1', 600, 410, { oz: '01.03.0010' }),
    count('z1', 2, { oz: '01.04.0010' }),
    line('l2', 300, { oz: '01.05.0010' }),
    line('l3', 300, { oz: '09.99.0010' }),
    line('l4', 300),
  ];

  it('zeigt Kurztext und Einheit der Position; gleiche Einheit in anderer Schreibweise passt', () => {
    const sums = groupSums(rows(ms), 'oz', { lv });
    expect(byName(sums, '01.02.0010').lv).toEqual({ gefunden: true, kurztext: 'Sockelleiste Holz', einheit: 'm', hinweis: null });
    expect(byName(sums, '01.03.0010').lv?.hinweis).toBeNull();
    expect(byName(sums, '01.04.0010').lv?.hinweis).toBeNull();
  });

  it('sagt, wenn die Einheit abweicht oder das LV die OZ nicht hat; ohne OZ und ohne LV nichts', () => {
    const sums = groupSums(rows(ms), 'oz', { lv });
    expect(byName(sums, '01.05.0010').lv?.hinweis).toBe('Einheit der Messung m, Einheit der Position m²: weicht ab.');
    expect(byName(sums, '09.99.0010').lv).toEqual({ gefunden: false, kurztext: '', einheit: '', hinweis: 'Die OZ 09.99.0010 steht nicht im offenen LV.' });
    expect(byName(sums, 'ohne LV-Position').lv).toBeNull();
    // the tool alone: no lookup, no LV
    expect(groupSums(rows(ms), 'oz').every((g) => g.lv === null)).toBe(true);
    // grouped otherwise: no LV either
    expect(groupSums(rows(ms), 'raum', { lv }).every((g) => g.lv === null)).toBe(true);
  });

  it('gemischte Einheiten einer Position sagen es auch gegen das LV', () => {
    const [g] = groupSums(rows([line('l1', 100, { oz: '01.03.0010' }), area('f1', 100, 100, { oz: '01.03.0010' })]), 'oz', { lv });
    expect(g?.lv?.hinweis).toBe('Einheiten der Messungen gemischt (m, m²); die Position hat m2.');
  });

  it('gibt die Summen als CSV und Excel aus, mit den Spalten des LV nur, wenn es eins gibt', () => {
    const sums = groupSums(rows(ms), 'oz', { lv });
    const csv = groupSumsCsv(sums, 'oz', true).split('\r\n');
    expect(csv[0]).toBe('﻿LV-Position;Kurztext;Einheit im LV;Menge;Einheit;Messungen;davon ohne Wert;Hinweis LV;Rechenweg;Warum keine Summe');
    expect(csv[1]).toBe('01.02.0010;Sockelleiste Holz;m;12,400;m;1;0;;Summe aus 1 Messung: 12,4 = 12,40 m;');
    expect(csv).toContain('01.05.0010;Estrich;m²;3,000;m;1;0;Einheit der Messung m, Einheit der Position m²: weicht ab.;Summe aus 1 Messung: 3 = 3,00 m;');
    const plain = groupSumsCsv(groupSums(rows(ms), 'raum'), 'raum').split('\r\n');
    expect(plain[0]).toBe('﻿Raum;Menge;Einheit;Messungen;davon ohne Wert;Rechenweg;Warum keine Summe');
    // mixed: no sum, the units and the reason
    expect(plain[1]).toBe('ohne Raum;;m, m², St;6;0;;Einheiten gemischt (m, m², St): keine Summe. Addiert werden nur gleiche Einheiten.');
    const all = Object.values(readZipStored(groupSumsXlsx(sums, 'oz', 'Grundriss.pdf', 'Menge', true)))
      .map((b) => new TextDecoder().decode(b))
      .join('\n');
    for (const text of ['Summen je LV-Position aus Grundriss.pdf, summiert: Menge', 'Kurztext', 'Sockelleiste Holz', 'weicht ab']) expect(all).toContain(text);
    expect(all).toContain('<v>24.6</v>');
  });
});
