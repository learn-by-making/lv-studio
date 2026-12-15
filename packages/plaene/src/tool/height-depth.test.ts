import { readZipStored } from '@lv-studio/datei';
import { describe, expect, it } from 'vitest';
import type { Calibration } from '../quantities/calibration.js';
import type { Point } from '../view/types.js';
import { changeMarkup, EMPTY_MARKINGS, record, redo, startHistory, undo, withMarkups } from './history.js';
import { type MarkingFile, readMarkingFile, writeMarkingFile } from './marking-file.js';
import { type Deduction, type Markup, markupRow, markupSums, markupsCsv, markupsXlsx, quantityChoices, rowValueText, withMeasure, withQuantity } from './markup.js';

/** 1 page unit = 1 cm: a fictional page at a declared scale. */
const CAL: Calibration = { art: 'massstab', seite: 1, meterJeEinheit: 0.01, massstab: 100, quelle: 'planer', bestaetigt: true, satz: 'Maßstab 1:100 (vom Planer angegeben)' };

const box = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const cut = (id: string, pts: Point[], over: Partial<Deduction> = {}): Deduction => ({ id, punkte: pts, fang: pts.map(() => null), form: 'rechteck', ...over });

/** A fictional wall of 12,40 m. */
const wall: Markup = { id: 'l1', seite: 1, art: 'strecke', punkte: [{ x: 0, y: 0 }, { x: 1240, y: 0 }], fang: [null, null], bezeichnung: 'Wand Flur', notiz: '' };
/** A fictional polyline of 5,00 m + 3,00 m = 8,00 m. */
const run: Markup = {
  id: 'p1',
  seite: 1,
  art: 'polylinie',
  punkte: [
    { x: 0, y: 0 },
    { x: 500, y: 0 },
    { x: 500, y: 300 },
  ],
  fang: [null, null, null],
  bezeichnung: 'Wand Küche',
  notiz: '',
};
/** A fictional room of 24,60 m², two openings 1,89 m² and 2,10 m²: net 20,61 m². */
const room: Markup = {
  id: 'f1',
  seite: 1,
  art: 'flaeche',
  form: 'rechteck',
  punkte: box(0, 0, 600, 410),
  fang: [null, null, null, null],
  bezeichnung: 'Estrich Gruppenraum',
  notiz: '',
  abzuege: [cut('a1', box(50, 50, 140, 260)), cut('a2', box(200, 50, 300, 260))],
};

describe('Höhe: Länge und Polylinie werden Wandfläche', () => {
  it('Länge mit Höhe, die Länge zählt: Wert in m, die Wandfläche steht daneben mit ihrer Formel', () => {
    const z = markupRow({ ...wall, hoehe: 2.75 }, CAL);
    expect(z.menge).toBe('laenge');
    expect(z.einheit).toBe('m');
    expect(z.wert).toBeCloseTo(12.4, 9);
    expect(z.formel.startsWith('Länge über 2 Punkte')).toBe(true);
    expect(z.hoehe).toBe(2.75);
    expect(z).not.toHaveProperty('tiefe');
    expect(z.grundmass?.wert).toBeCloseTo(12.4, 9);
    expect(z.abgeleitet?.einheit).toBe('m²');
    expect(z.abgeleitet?.wert).toBeCloseTo(34.1, 9);
    expect(z.abgeleitet?.formel.startsWith('Wandfläche: 12,40 m × 2,75 m = 34,10 m²; Länge: Länge über 2 Punkte')).toBe(true);
  });

  it('Länge mit Höhe, die Wandfläche zählt: Wert, Einheit und Formel sind die der Wandfläche', () => {
    const z = markupRow({ ...wall, hoehe: 2.75, menge: 'wandflaeche' }, CAL);
    expect(z.menge).toBe('wandflaeche');
    expect([z.einheit, rowValueText(z)]).toEqual(['m²', '34,10 m²']);
    expect(z.grund).toBeNull();
    expect(z.formel).toContain('12,40 m × 2,75 m = 34,10 m²');
    // the measurement itself stays as its own value
    expect(z.grundmass).toMatchObject({ einheit: 'm', grund: null });
    expect(rowValueText(z.grundmass ?? { wert: null, einheit: '' })).toBe('12,40 m');
  });

  it('Länge ohne Höhe, die Länge zählt: nur die Länge, die Wandfläche fehlt mit Grund', () => {
    const z = markupRow(wall, CAL);
    expect([z.menge, z.einheit, z.hoehe]).toEqual(['laenge', 'm', null]);
    expect(z.wert).toBeCloseTo(12.4, 9);
    expect(z.abgeleitet).toEqual({ wert: null, einheit: 'm²', formel: '', grund: 'Die Höhe fehlt; ohne Höhe keine Wandfläche.' });
  });

  it('„Höhe fehlt“: die Wandfläche zählt, ohne Höhe kein Wert, nie die Länge und nie 0', () => {
    const z = markupRow({ ...wall, menge: 'wandflaeche' }, CAL);
    expect(z.wert).toBeNull();
    expect(z.einheit).toBe('m²');
    expect(z.grund).toBe('Die Höhe fehlt; ohne Höhe keine Wandfläche.');
    expect(rowValueText(z)).toBeNull();
    expect(z.grundmass?.wert).toBeCloseTo(12.4, 9);
  });

  it('eine Höhe nicht über 0 ergibt keine Wandfläche', () => {
    for (const hoehe of [0, -2]) {
      const z = markupRow({ ...wall, hoehe, menge: 'wandflaeche' }, CAL);
      expect(z.wert).toBeNull();
      expect(z.grund).toBe('Die Höhe ist nicht größer als 0; keine Wandfläche.');
    }
  });

  it('Polylinie mit Höhe, beide Wahlen; ohne Höhe fehlt die Wandfläche', () => {
    const l = markupRow({ ...run, hoehe: 2.5 }, CAL);
    expect(l.wert).toBeCloseTo(8, 9);
    expect(l.einheit).toBe('m');
    const w = markupRow({ ...run, hoehe: 2.5, menge: 'wandflaeche' }, CAL);
    expect(w.wert).toBeCloseTo(20, 9);
    expect(w.formel.startsWith('Wandfläche: 8,00 m × 2,50 m = 20,00 m²; Länge: Polylinie über 3 Punkte')).toBe(true);
    const none = markupRow({ ...run, menge: 'wandflaeche' }, CAL);
    expect([none.wert, none.grund]).toEqual([null, 'Die Höhe fehlt; ohne Höhe keine Wandfläche.']);
  });

  it('eine Höhe mit Millimetern steht mit drei Stellen in der Formel', () => {
    expect(markupRow({ ...wall, hoehe: 2.125, menge: 'wandflaeche' }, CAL).formel).toContain('12,40 m × 2,125 m = 26,35 m²');
  });

  it('ohne Maßstab: weder Länge noch Wandfläche; der Grund nennt den Maßstab und die fehlende Höhe', () => {
    const z = markupRow({ ...wall, hoehe: 2.75, menge: 'wandflaeche' }, null);
    expect([z.wert, z.grundmass?.wert, z.abgeleitet?.wert]).toEqual([null, null, null]);
    expect(z.grund).toBe('Seite 1 ist nicht kalibriert; ohne Maßstab keine Menge.');
    const both = markupRow({ ...wall, menge: 'wandflaeche' }, { ...CAL, bestaetigt: false });
    expect(both.grund).toBe('Der Maßstab von Seite 1 ist nur vorgeschlagen, nicht bestätigt. Die Höhe fehlt; ohne Höhe keine Wandfläche.');
    const length = markupRow({ ...wall, hoehe: 2.75 }, null);
    expect([length.wert, length.einheit, length.grund]).toEqual([null, 'm', 'Seite 1 ist nicht kalibriert; ohne Maßstab keine Menge.']);
  });
});

describe('Höhe einer Fläche: sie wird Volumen', () => {
  it('Fläche mit Höhe, die Fläche zählt: Wert ist netto in m², das Volumen steht daneben', () => {
    const z = markupRow({ ...room, hoehe: 0.3 }, CAL);
    expect([z.menge, z.einheit, z.hoehe]).toEqual(['flaeche', 'm²', 0.3]);
    expect(z).not.toHaveProperty('tiefe');
    expect(z.wert).toBeCloseTo(20.61, 9);
    expect(z.abgeleitet?.wert).toBeCloseTo(6.183, 9);
    expect(z.abgeleitet?.einheit).toBe('m³');
  });

  it('Fläche mit Abzügen und Höhe, das Volumen zählt: die Abzüge wirken auf die Fläche vor der Höhe', () => {
    const z = markupRow({ ...room, hoehe: 0.3, menge: 'volumen' }, CAL);
    expect([z.einheit, rowValueText(z)]).toEqual(['m³', '6,18 m³']);
    expect(z.wert).toBeCloseTo(20.61 * 0.3, 9);
    expect(z.formel.startsWith('Volumen: 20,61 m² × 0,30 m = 6,18 m³; Fläche: 24,60 m² − 2 Abzüge (1,89 m² + 2,10 m²) = 20,61 m²; brutto: ')).toBe(true);
    // gross, deductions and net stay as they were
    expect(z.brutto).toBeCloseTo(24.6, 9);
    expect(z.abzug).toBeCloseTo(3.99, 9);
    expect(z.grundmass?.wert).toBeCloseTo(20.61, 9);
  });

  it('Fläche ohne Abzüge mit Höhe, das Volumen zählt', () => {
    const z = markupRow({ ...room, abzuege: undefined, hoehe: 0.05, menge: 'volumen' }, CAL);
    expect(z.wert).toBeCloseTo(1.23, 9);
    expect(z.formel.startsWith('Volumen: 24,60 m² × 0,05 m = 1,23 m³; Fläche: Fläche aus 4 Eckpunkten')).toBe(true);
  });

  it('Fläche ohne Höhe: die Fläche zählt wie bisher; zählt das Volumen, fehlt der Wert mit Grund', () => {
    const plain = markupRow(room, CAL);
    expect(plain.wert).toBeCloseTo(20.61, 9);
    expect(plain.abgeleitet?.grund).toBe('Die Höhe fehlt; ohne Höhe kein Volumen.');
    const z = markupRow({ ...room, menge: 'volumen' }, CAL);
    expect([z.wert, z.einheit, z.grund]).toEqual([null, 'm³', 'Die Höhe fehlt; ohne Höhe kein Volumen.']);
    expect(z.grundmass?.wert).toBeCloseTo(20.61, 9);
  });

  it('eine Fläche, deren netto leer ist, hat auch kein Volumen, mit dem Grund der Fläche', () => {
    const over = { ...room, abzuege: [cut('a1', box(550, 50, 650, 260))], hoehe: 0.3, menge: 'volumen' as const };
    const z = markupRow(over, CAL);
    expect(z.wert).toBeNull();
    expect(z.grund).toBe('Abzug 1 ragt über den Rand der Fläche. Die Fläche bleibt ohne Menge, bis das bereinigt ist.');
    expect(z.brutto).toBeCloseTo(24.6, 9);
  });

  it('ohne Maßstab: kein Volumen, nie 0', () => {
    const z = markupRow({ ...room, hoehe: 0.3, menge: 'volumen' }, null);
    expect([z.wert, z.einheit, z.grundmass?.wert]).toEqual([null, 'm³', null]);
    expect(z.grund).toBe('Seite 1 ist nicht kalibriert; ohne Maßstab keine Menge.');
  });

  it('eine Höhe nicht über 0 ergibt kein Volumen', () => {
    expect(markupRow({ ...room, hoehe: 0, menge: 'volumen' }, CAL).grund).toBe('Die Höhe ist nicht größer als 0; kein Volumen.');
  });
});

describe('Höhe: welche Menge zählt, Summen, Ausgabe', () => {
  it('nur Länge, Polylinie und Fläche haben eine Wahl; die anderen Arten bleiben, wie sie sind', () => {
    expect(quantityChoices('strecke')).toEqual(['laenge', 'wandflaeche']);
    expect(quantityChoices('polylinie')).toEqual(['laenge', 'wandflaeche']);
    expect(quantityChoices('flaeche')).toEqual(['flaeche', 'volumen']);
    expect(quantityChoices('zaehlen')).toBeNull();
    const count: Markup = { ...wall, id: 'z', art: 'zaehlen', punkte: [{ x: 1, y: 1 }], fang: [null] };
    const z = markupRow(count, CAL);
    expect([z.menge, z.grundmass, z.abgeleitet, z.hoehe]).toEqual([null, null, null, null]);
    expect(withMeasure(count, 2)).toBe(count);
    expect(withQuantity(count, 'volumen')).toBe(count);
  });

  it('setzt und nimmt die Höhe einer Länge und einer Fläche und die Wahl; die Grundmessung schreibt kein Feld', () => {
    const high = withMeasure(wall, 2.75);
    expect(high.hoehe).toBe(2.75);
    expect(withMeasure(high, 2.75)).toBe(high);
    expect(withMeasure(high, null)).not.toHaveProperty('hoehe');
    const thick = withMeasure(room, 0.3);
    expect(thick.hoehe).toBe(0.3);
    expect(thick).not.toHaveProperty('tiefe');
    expect(withMeasure(thick, 0.3)).toBe(thick);
    expect(withMeasure(thick, null)).not.toHaveProperty('hoehe');
    const chosen = withQuantity(wall, 'wandflaeche');
    expect(chosen.menge).toBe('wandflaeche');
    expect(withQuantity(chosen, 'laenge')).not.toHaveProperty('menge');
    // a choice the kind does not offer changes nothing
    expect(withQuantity(wall, 'volumen')).toBe(wall);
    expect(withQuantity(room, 'wandflaeche')).toBe(room);
  });

  it('die Summen nehmen die gezählte Menge mit ihrer Einheit: Wandfläche zu m², nie zu m', () => {
    const rows = [
      markupRow({ ...wall, hoehe: 2.75, menge: 'wandflaeche' }, CAL),
      markupRow({ ...wall, id: 'l2', bezeichnung: 'Wand Flur', hoehe: 2.75 }, CAL),
      markupRow({ ...wall, id: 'l3', bezeichnung: 'Wand Flur', menge: 'wandflaeche' }, CAL),
      markupRow({ ...room, hoehe: 0.3, menge: 'volumen' }, CAL),
    ];
    const sums = markupSums(rows);
    expect(sums.map((s) => [s.bezeichnung, s.einheit, Math.round(s.summe * 100) / 100, s.zeilen, s.ohneWert])).toEqual([
      ['Wand Flur', 'm²', 34.1, 2, 1],
      ['Wand Flur', 'm', 12.4, 1, 0],
      ['Estrich Gruppenraum', 'm³', 6.18, 1, 0],
    ]);
  });

  it('CSV und Excel: Menge ist die gezählte; Länge, Netto und die eine Höhe stehen daneben', () => {
    const rows = [markupRow({ ...wall, hoehe: 2.75, menge: 'wandflaeche' }, CAL), markupRow({ ...room, hoehe: 0.3, menge: 'volumen' }, CAL), markupRow({ ...wall, menge: 'wandflaeche' }, CAL)];
    const csv = markupsCsv(rows).split('\r\n');
    expect(csv[0]).toContain(';Menge;Einheit;Brutto m²;Abzüge m²;Netto m²;Länge m;Höhe m;Wandfläche m²;Volumen m³;Rechenweg;Warum keine Menge;');
    expect(csv[0]).not.toContain('Tiefe');
    expect(csv[1]).toContain(';34,100;m²;;;;12,400;2,750;34,100;;"Wandfläche: 12,40 m × 2,75 m = 34,10 m²; Länge: ');
    // the area's height stands in the same column „Höhe m“
    expect(csv[2]).toContain(';6,183;m³;24,600;3,990;20,610;;0,300;;6,183;"Volumen: 20,61 m² × 0,30 m');
    // „Höhe fehlt“: Menge empty, the length stands, the reason is said
    expect(csv[3]).toContain(';1;;m²;;;;12,400;;;;;"Die Höhe fehlt; ohne Höhe keine Wandfläche.";');
    const all = Object.values(readZipStored(markupsXlsx(rows, 'Grundriss.pdf')))
      .map((b) => new TextDecoder().decode(b))
      .join('\n');
    for (const head of ['Länge m', 'Höhe m', 'Wandfläche m²', 'Volumen m³']) expect(all).toContain(head);
    expect(all).not.toContain('Tiefe m');
    for (const v of ['34.1', '12.4', '2.75', '6.183', '0.3', '20.61']) expect(all).toContain(`<v>${v}</v>`);
  });
});

describe('Höhe: Markierungsdatei Fassung 3 und Rückgängig', () => {
  const file: MarkingFile = {
    pdf: { name: 'Grundriss EG.pdf', pages: 1 },
    state: { markups: [{ ...wall, hoehe: 2.75, menge: 'wandflaeche' }, { ...run, hoehe: 2.5 }, { ...room, hoehe: 0.3, menge: 'volumen' }, { ...wall, id: 'l9' }], calibrations: new Map([[1, CAL]]), comments: [] },
  };

  it('schreibt height und quantity in Fassung 3, auch an der Fläche, und liest sie ohne Verlust; ohne Angabe kein Feld', () => {
    const text = writeMarkingFile(file);
    const json = JSON.parse(text) as { version: number; markings: Record<string, unknown>[] };
    expect(json.version).toBe(4);
    expect(json.markings[0]).toMatchObject({ height: 2.75, quantity: 'wandflaeche' });
    expect(json.markings[1]).toMatchObject({ height: 2.5 });
    expect(json.markings[1]).not.toHaveProperty('quantity');
    expect(json.markings[2]).toMatchObject({ height: 0.3, quantity: 'volumen' });
    expect(text).not.toContain('"depth"');
    for (const key of ['height', 'quantity']) expect(json.markings[3]).not.toHaveProperty(key);
    const r = readMarkingFile(text);
    if (!r.ok) throw new Error(r.reason);
    expect(r.file.state.markups[0]).toMatchObject({ hoehe: 2.75, menge: 'wandflaeche' });
    expect(r.file.state.markups[2]).toMatchObject({ hoehe: 0.3, menge: 'volumen' });
    expect(writeMarkingFile(r.file)).toBe(text);
  });

  it('Höhe und Wahl in einer älteren Fassung weist er ab, auch an der Fläche; ohne sie liest er Fassung 1 und 2 weiter', () => {
    const base = JSON.parse(writeMarkingFile(file)) as Record<string, unknown>;
    const markings = base.markings as Record<string, unknown>[];
    for (const version of [1, 2]) {
      expect(readMarkingFile(JSON.stringify({ ...base, version, markings: [markings[3]] })).ok).toBe(true);
      for (const m of [markings[1], { ...markings[2], deductions: undefined, quantity: undefined }]) {
        const r = readMarkingFile(JSON.stringify({ ...base, version, markings: [m] }));
        expect(r.ok ? '' : r.reason).toBe(`Markierung 1: „height“ gibt es erst ab Fassung 3, die Datei hat Fassung ${version}.`);
      }
    }
    const q = readMarkingFile(JSON.stringify({ ...base, version: 2, markings: [{ ...markings[3], quantity: 'laenge' }] }));
    expect(q.ok ? '' : q.reason).toBe('Markierung 1: „quantity“ gibt es erst ab Fassung 3, die Datei hat Fassung 2.');
  });

  it('eine Datei mit „depth“ weist er mit einem Satz ab, an jeder Art und in jeder Fassung: das Feld heißt „height“', () => {
    const base = JSON.parse(writeMarkingFile(file)) as Record<string, unknown>;
    const [line, , area, plain] = base.markings as Record<string, unknown>[];
    const said = 'Markierung 1: das Feld „depth“ gibt es nicht; die Höhe einer Fläche steht wie die einer Länge in „height“.';
    const { height: _, ...areaWithout } = area as Record<string, unknown>;
    for (const [version, m] of [
      [3, { ...areaWithout, depth: 0.3 }],
      [3, { ...area, depth: 0.3 }],
      [3, { ...line, depth: 0.3 }],
      [2, { ...plain, depth: 0.3 }],
    ] as const) {
      const r = readMarkingFile(JSON.stringify({ ...base, version, markings: [m] }));
      expect(r.ok ? '' : r.reason).toBe(said);
    }
  });

  it('weist eine Höhe oder Wahl an der falschen Art oder von falscher Form mit einem Satz ab', () => {
    const base = JSON.parse(writeMarkingFile(file)) as Record<string, unknown>;
    const [line, , area] = base.markings as Record<string, unknown>[];
    const reason = (m: Record<string, unknown>) => {
      const r = readMarkingFile(JSON.stringify({ ...base, markings: [m] }));
      return r.ok ? '' : r.reason;
    };
    // a Fläche takes a height; a Zählen or a Winkel does not
    expect(reason({ ...area, height: 2 })).toBe('');
    expect(reason({ ...line, kind: 'zaehlen', points: [[0, 0]], snap: [null], quantity: undefined, height: 2 })).toBe('Markierung 1: nur eine Länge, eine Polylinie, ein Umfang oder eine Fläche hat eine Höhe.');
    expect(reason({ ...area, height: '0,3' })).toBe('Markierung 1: „height“ ist keine Zahl.');
    expect(reason({ ...line, height: '2,75' })).toBe('Markierung 1: „height“ ist keine Zahl.');
    expect(reason({ ...line, quantity: 'volumen' })).toContain('„volumen“ ist als quantity unbekannt');
    expect(reason({ ...area, quantity: 'wandflaeche' })).toContain('„wandflaeche“ ist als quantity unbekannt');
    expect(reason({ ...line, kind: 'winkel', points: [[0, 0], [1, 0], [1, 1]], snap: [null, null, null], height: undefined })).toBe('Markierung 1: nur Länge, Polylinie, Umfang und Fläche haben eine Wahl der Menge.');
    // a height of 0 is kept as typed; the row says it gives no wall area
    expect(reason({ ...line, height: 0 })).toBe('');
  });

  it('Rückgängig und Wiederholen decken die Höhe einer Länge und einer Fläche und die Wahl', () => {
    let h = record(startHistory(), withMarkups(EMPTY_MARKINGS, [wall, room]));
    h = record(h, changeMarkup(h.present, 'l1', (m) => withMeasure(m, 2.75)));
    h = record(h, changeMarkup(h.present, 'l1', (m) => withQuantity(m, 'wandflaeche')));
    expect(markupRow(h.present.markups[0] as Markup, CAL).wert).toBeCloseTo(34.1, 9);
    h = undo(h);
    expect(h.present.markups[0]?.menge).toBeUndefined();
    expect(h.present.markups[0]?.hoehe).toBe(2.75);
    h = undo(h);
    expect(h.present.markups[0]).not.toHaveProperty('hoehe');
    h = redo(redo(h));
    expect(h.present.markups[0]).toMatchObject({ hoehe: 2.75, menge: 'wandflaeche' });
    h = record(h, changeMarkup(h.present, 'f1', (m) => withQuantity(withMeasure(m, 0.3), 'volumen')));
    expect(markupRow(h.present.markups[1] as Markup, CAL).wert).toBeCloseTo(20.61 * 0.3, 9);
    h = undo(h);
    expect(h.present.markups[1]).not.toHaveProperty('hoehe');
    h = redo(h);
    expect(h.present.markups[1]).toMatchObject({ hoehe: 0.3, menge: 'volumen' });
  });
});
