import { describe, expect, it } from 'vitest';
import type { Calibration } from '../quantities/calibration.js';
import type { Point } from '../view/types.js';
import { circleOf, circleThroughThree } from './circle.js';
import { markupAt, movePoint, touches } from './edit.js';
import { changeMarkup, EMPTY_MARKINGS, record, startHistory, undo, withMarkups } from './history.js';
import { type MarkingFile, readMarkingFile, writeMarkingFile } from './marking-file.js';
import { isMeasuringKind, isQuantityKind, kindLine, type Markup, markupRow, markupRows, markupSums, markupsCsv, quantityChoices, rowValueText, takesHeight } from './markup.js';

/** 1 page unit = 1 cm: a fictional page at a declared scale. */
const CAL: Calibration = { art: 'massstab', seite: 1, meterJeEinheit: 0.01, massstab: 100, quelle: 'planer', bestaetigt: true, satz: 'Maßstab 1:100 (vom Planer angegeben)' };
const PROPOSED: Calibration = { ...CAL, bestaetigt: false, quelle: 'plankopf' };

const mk = (over: Partial<Markup> & Pick<Markup, 'id' | 'art' | 'punkte'>): Markup => ({ seite: 1, fang: over.punkte.map(() => null), bezeichnung: over.id, notiz: '', ...over });

/** A point on the circle around `c` with radius `r` at `deg` degrees. */
const on = (c: Point, r: number, deg: number): Point => ({ x: c.x + r * Math.cos((deg * Math.PI) / 180), y: c.y + r * Math.sin((deg * Math.PI) / 180) });

/** A fictional room of 4,00 m × 2,50 m, drawn as a perimeter: 13,00 m. */
const ring = mk({
  id: 'u1',
  art: 'umfang',
  form: 'rechteck',
  punkte: [
    { x: 0, y: 0 },
    { x: 400, y: 0 },
    { x: 400, y: 250 },
    { x: 0, y: 250 },
  ],
  bezeichnung: 'Sockelleiste Gruppenraum',
});

describe('Kreis aus Punkten (rein geometrisch)', () => {
  it('drei Punkte auf bekannten Kreisen ergeben Mittelpunkt und Radius', () => {
    const a = circleThroughThree({ x: 7, y: 3 }, { x: 2, y: 8 }, { x: -3, y: 3 });
    expect(a?.mitte.x).toBeCloseTo(2, 9);
    expect(a?.mitte.y).toBeCloseTo(3, 9);
    expect(a?.radius).toBeCloseTo(5, 9);
    // the right triangle 4 × 3: its hypotenuse is the diameter
    const b = circleThroughThree({ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 3 });
    expect(b?.mitte).toEqual({ x: 2, y: 1.5 });
    expect(b?.radius).toBeCloseTo(2.5, 9);
    // far from the page's origin, as on a large sheet
    const c = { x: 10_000, y: 8_000 };
    const far = circleThroughThree(on(c, 125, 10), on(c, 125, 100), on(c, 125, 250));
    expect(far?.radius).toBeCloseTo(125, 6);
    expect(far?.mitte.x).toBeCloseTo(c.x, 6);
  });

  it('drei Punkte auf einer Geraden oder zwei gleiche Punkte: kein Kreis, mit Grund', () => {
    expect(circleThroughThree({ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 300, y: 300 })).toBeNull();
    expect(circleOf({ art: 'radius', punkte: [{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 300, y: 300 }] })).toEqual({
      ok: false,
      reason: 'Die drei Punkte liegen auf einer Geraden; durch sie geht kein Kreis.',
    });
    expect(circleOf({ art: 'durchmesser', punkte: [{ x: 5, y: 5 }, { x: 5, y: 5 }, { x: 9, y: 1 }] })).toEqual({
      ok: false,
      reason: 'Zwei der drei Punkte fallen zusammen; durch sie ist kein Kreis bestimmt.',
    });
  });

  it('wie der Kreis gegeben ist, folgt aus Art und Zahl der Punkte', () => {
    expect(circleOf({ art: 'radius', punkte: [{ x: 0, y: 0 }, { x: 3, y: 4 }] })).toEqual({ ok: true, mitte: { x: 0, y: 0 }, radius: 5, way: 'mittelpunkt' });
    expect(circleOf({ art: 'durchmesser', punkte: [{ x: 0, y: 0 }, { x: 6, y: 8 }] })).toEqual({ ok: true, mitte: { x: 3, y: 4 }, radius: 5, way: 'gegenueber' });
    expect(circleOf({ art: 'radius', punkte: [{ x: 0, y: 0 }] })).toMatchObject({ ok: false, reason: expect.stringContaining('Mittelpunkt und einen Punkt') });
  });
});

describe('Radius und Durchmesser', () => {
  const c = { x: 500, y: 300 };

  it('Radius aus Mittelpunkt und Punkt: 3 m und 4 m Abstand ergeben 5,00 m', () => {
    const z = markupRow(mk({ id: 'r1', art: 'radius', punkte: [c, { x: c.x + 300, y: c.y + 400 }] }), CAL);
    expect(z.wert).toBeCloseTo(5, 9);
    expect(z.einheit).toBe('m');
    expect(rowValueText(z)).toBe('5,00 m');
    expect(z.formel).toBe('Radius vom Mittelpunkt zum Punkt auf dem Kreis, Seite 1, Maßstab 1:100 (vom Planer angegeben); Punkte frei gesetzt, nicht gefangen');
    expect(z.grund).toBeNull();
  });

  it('Radius aus drei Punkten auf dem Kreis: 2,00 m', () => {
    const z = markupRow(mk({ id: 'r2', art: 'radius', punkte: [on(c, 200, 0), on(c, 200, 120), on(c, 200, 200)] }), CAL);
    expect(z.wert).toBeCloseTo(2, 9);
    expect(z.formel.startsWith('Radius des Kreises durch drei Punkte, Seite 1,')).toBe(true);
  });

  it('Durchmesser aus zwei gegenüberliegenden Punkten und aus drei Punkten', () => {
    const two = markupRow(mk({ id: 'd1', art: 'durchmesser', punkte: [{ x: 0, y: 0 }, { x: 600, y: 800 }] }), CAL);
    expect(two.wert).toBeCloseTo(10, 9);
    expect(two.formel.startsWith('Durchmesser zwischen zwei gegenüberliegenden Punkten auf dem Kreis, Seite 1,')).toBe(true);
    const three = markupRow(mk({ id: 'd2', art: 'durchmesser', punkte: [on(c, 250, 30), on(c, 250, 150), on(c, 250, 270)] }), CAL);
    expect(three.wert).toBeCloseTo(5, 9);
    expect(three.formel.startsWith('Durchmesser (2 × Radius 2,50 m) des Kreises durch drei Punkte, Seite 1,')).toBe(true);
  });

  it('drei Punkte auf einer Geraden: kein Wert, mit deutschem Grund, nie 0', () => {
    const z = markupRow(mk({ id: 'r3', art: 'radius', punkte: [{ x: 0, y: 0 }, { x: 100, y: 50 }, { x: 300, y: 150 }] }), CAL);
    expect(z.wert).toBeNull();
    expect(z.grund).toBe('Die drei Punkte liegen auf einer Geraden; durch sie geht kein Kreis.');
    expect(rowValueText(z)).toBeNull();
    const d = markupRow(mk({ id: 'd3', art: 'durchmesser', punkte: [{ x: 10, y: 10 }, { x: 10, y: 10 }] }), CAL);
    expect(d.wert).toBeNull();
    expect(d.grund).toBe('Die beiden Punkte fallen zusammen; der Kreis hat keinen Durchmesser.');
    const r = markupRow(mk({ id: 'r4', art: 'radius', punkte: [c, c] }), CAL);
    expect(r.grund).toBe('Mittelpunkt und Punkt auf dem Kreis fallen zusammen; der Kreis hat keinen Radius.');
  });

  it('ohne bestätigten Maßstab kein Wert, mit Grund; ein unmöglicher Kreis wird dazu genannt', () => {
    const pts = [c, { x: c.x + 300, y: c.y + 400 }];
    const none = markupRow(mk({ id: 'r5', art: 'radius', punkte: pts }), null);
    expect(none.wert).toBeNull();
    expect(none.grund).toBe('Seite 1 ist nicht kalibriert; ohne Maßstab kein Radius.');
    expect(markupRow(mk({ id: 'd5', art: 'durchmesser', punkte: pts }), undefined).grund).toBe('Seite 1 ist nicht kalibriert; ohne Maßstab kein Durchmesser.');
    expect(markupRow(mk({ id: 'r6', art: 'radius', punkte: pts }), PROPOSED).grund).toBe('Der Maßstab von Seite 1 ist nur vorgeschlagen, nicht bestätigt.');
    const both = markupRow(mk({ id: 'r7', art: 'radius', punkte: [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }] }), null);
    expect(both.grund).toBe('Seite 1 ist nicht kalibriert; ohne Maßstab kein Radius. Die drei Punkte liegen auf einer Geraden; durch sie geht kein Kreis.');
  });

  it('zu wenige Punkte: kein Wert, der Grund sagt, was fehlt', () => {
    expect(markupRow(mk({ id: 'r8', art: 'radius', punkte: [c] }), CAL).grund).toBe(
      'Ein Radius braucht den Mittelpunkt und einen Punkt auf dem Kreis, oder drei Punkte auf dem Kreis.',
    );
    expect(markupRow(mk({ id: 'd8', art: 'durchmesser', punkte: [c] }), CAL).grund).toBe(
      'Ein Durchmesser braucht zwei gegenüberliegende Punkte auf dem Kreis, oder drei Punkte auf dem Kreis.',
    );
  });

  it('gemessen und gelistet, aber nicht summiert und ohne Höhe; die Typzeile nennt, wie der Kreis gegeben ist', () => {
    for (const art of ['radius', 'durchmesser'] as const) {
      expect(isMeasuringKind(art)).toBe(true);
      expect(isQuantityKind(art)).toBe(false);
      expect(quantityChoices(art)).toBeNull();
      expect(takesHeight(art)).toBe(false);
    }
    const r = mk({ id: 'r9', art: 'radius', bezeichnung: 'Stütze', punkte: [c, { x: c.x + 30, y: c.y }] });
    const r2 = { ...r, id: 'r10' };
    expect(markupSums(markupRows([r, r2], new Map([[1, CAL]])))).toEqual([]);
    expect(kindLine(r)).toBe('Radius · Mittelpunkt und Punkt');
    expect(kindLine({ ...r, art: 'durchmesser' })).toBe('Durchmesser · zwei gegenüberliegende Punkte');
    expect(kindLine({ ...r, punkte: [on(c, 9, 0), on(c, 9, 90), on(c, 9, 180)] })).toBe('Radius · drei Punkte auf dem Kreis');
  });

  it('CSV: der Wert steht unter „Menge“ in m, die Spalten von Fläche und Länge bleiben leer', () => {
    const csv = markupsCsv(markupRows([mk({ id: 'r1', art: 'radius', bezeichnung: 'Rundstütze', punkte: [c, { x: c.x + 300, y: c.y + 400 }] })], new Map([[1, CAL]])));
    const [head, line] = csv.replace(/^﻿/, '').split('\r\n') as [string, string];
    const cells = line.split(';');
    const col = (name: string) => cells[head.split(';').indexOf(name)];
    expect(col('Art')).toBe('Radius');
    expect(col('Menge')).toBe('5,000');
    expect(col('Einheit')).toBe('m');
    expect(col('Länge m')).toBe('');
    expect(col('Brutto m²')).toBe('');
  });

  it('Bearbeiten: am Kreis angefasst; ein verschobener Punkt ändert den Wert, Rückgängig nimmt es zurück', () => {
    const r = mk({ id: 'r1', art: 'radius', punkte: [c, { x: c.x + 100, y: c.y }] });
    // on the circle opposite the point, far from both points
    expect(touches(r, { x: c.x - 101, y: c.y }, 2)).toBe(true);
    expect(touches(r, { x: c.x - 50, y: c.y + 50 }, 2)).toBe(false);
    expect(markupAt([r], 1, { x: c.x, y: c.y + 99 }, 2)).toBe('r1');
    let h = record(startHistory(), withMarkups(EMPTY_MARKINGS, [r]));
    h = record(h, changeMarkup(h.present, 'r1', (m) => movePoint(m, 1, { x: c.x + 200, y: c.y })));
    expect(markupRow(h.present.markups[0] as Markup, CAL).wert).toBeCloseTo(2, 9);
    h = undo(h);
    expect(markupRow(h.present.markups[0] as Markup, CAL).wert).toBeCloseTo(1, 9);
  });
});

describe('Umfang als eigene Messart', () => {
  it('der geschlossene Weg durch die Ecken in m, mit Formel; zählt in den Summen', () => {
    const z = markupRow(ring, CAL);
    expect(z.wert).toBeCloseTo(13, 9);
    expect(z.einheit).toBe('m');
    expect(z.eckpunkte).toBe(4);
    expect(z.formel).toBe('Umfang über 4 Eckpunkte, geschlossen, Seite 1, Maßstab 1:100 (vom Planer angegeben); Punkte frei gesetzt, nicht gefangen');
    expect(isQuantityKind('umfang')).toBe(true);
    expect(kindLine(ring)).toBe('Umfang · Rechteck');
    const sums = markupSums(markupRows([ring, { ...ring, id: 'u2' }], new Map([[1, CAL]])));
    expect(sums).toHaveLength(1);
    expect(sums[0]?.summe).toBeCloseTo(26, 9);
    expect(sums[0]?.einheit).toBe('m');
  });

  it('ohne Maßstab oder mit zu wenigen Ecken kein Wert, mit Grund', () => {
    const none = markupRow(ring, null);
    expect(none.wert).toBeNull();
    expect(none.grund).toBe('Seite 1 ist nicht kalibriert; ohne Maßstab keine Menge.');
    expect(markupRow(ring, PROPOSED).grund).toBe('Der Maßstab von Seite 1 ist nur vorgeschlagen, nicht bestätigt.');
    const short = markupRow({ ...ring, punkte: ring.punkte.slice(0, 2), fang: [null, null] }, CAL);
    expect(short.wert).toBeNull();
    expect(short.grund).toBe('Ein Umfang braucht mindestens drei Eckpunkte.');
  });

  it('nimmt eine Höhe wie eine Länge: Wandfläche = Umfang × Höhe, wenn die Planerin sie wählt', () => {
    expect(quantityChoices('umfang')).toEqual(['laenge', 'wandflaeche']);
    expect(takesHeight('umfang')).toBe(true);
    const z = markupRow({ ...ring, hoehe: 2.75, menge: 'wandflaeche' }, CAL);
    expect(z.wert).toBeCloseTo(35.75, 9);
    expect(z.einheit).toBe('m²');
    expect(z.grundmass?.wert).toBeCloseTo(13, 9);
    expect(z.formel.startsWith('Wandfläche: 13,00 m × 2,75 m = 35,75 m²; Länge: Umfang über 4 Eckpunkte')).toBe(true);
    const missing = markupRow({ ...ring, menge: 'wandflaeche' }, CAL);
    expect(missing.wert).toBeNull();
    expect(missing.grund).toBe('Die Höhe fehlt; ohne Höhe keine Wandfläche.');
  });

  it('CSV: der Umfang steht unter „Länge m“', () => {
    const csv = markupsCsv(markupRows([ring], new Map([[1, CAL]])));
    const [head, line] = csv.replace(/^﻿/, '').split('\r\n') as [string, string];
    const cells = line.split(';');
    expect(cells[head.split(';').indexOf('Länge m')]).toBe('13,000');
    expect(cells[head.split(';').indexOf('Art')]).toBe('Umfang');
  });

  it('am Umriss angefasst, innen nicht (er hat keine Fläche)', () => {
    expect(touches(ring, { x: 200, y: 1 }, 2)).toBe(true);
    expect(touches(ring, { x: 200, y: 125 }, 2)).toBe(false);
  });
});

describe('Markierungsdatei: die neuen Arten in Fassung 3', () => {
  const c = { x: 500, y: 300 };
  const file: MarkingFile = {
    pdf: { name: 'Grundriss EG.pdf', pages: 1 },
    state: {
      markups: [
        { ...ring, hoehe: 2.5, menge: 'wandflaeche' },
        mk({ id: 'r1', art: 'radius', punkte: [c, { x: 600, y: 300 }] }),
        mk({ id: 'r2', art: 'radius', punkte: [on(c, 50, 0), on(c, 50, 90), on(c, 50, 180)] }),
        mk({ id: 'd1', art: 'durchmesser', punkte: [{ x: 0, y: 0 }, { x: 60, y: 80 }] }),
      ],
      calibrations: new Map([[1, CAL]]),
      comments: [],
    },
  };

  it('schreibt und liest Umfang, Radius und Durchmesser ohne Verlust', () => {
    const text = writeMarkingFile(file);
    const json = JSON.parse(text) as { version: number; markings: Record<string, unknown>[] };
    expect(json.version).toBe(4);
    expect(json.markings.map((m) => m.kind)).toEqual(['umfang', 'radius', 'radius', 'durchmesser']);
    expect(json.markings[0]).toMatchObject({ form: 'rechteck', height: 2.5, quantity: 'wandflaeche' });
    const r = readMarkingFile(text);
    if (!r.ok) throw new Error(r.reason);
    expect(r.file.state.markups[0]).toMatchObject({ art: 'umfang', hoehe: 2.5, menge: 'wandflaeche' });
    expect(writeMarkingFile(r.file)).toBe(text);
  });

  it('eine neue Art in Fassung 1 oder 2 und ein Kreis mit falscher Punktzahl werden mit einem Satz abgewiesen', () => {
    const base = JSON.parse(writeMarkingFile(file)) as Record<string, unknown>;
    const [ringOut, radius] = base.markings as Record<string, unknown>[];
    for (const version of [1, 2]) {
      const r = readMarkingFile(JSON.stringify({ ...base, version, markings: [radius] }));
      expect(r.ok ? '' : r.reason).toBe(`Markierung 1: die Art „radius“ gibt es erst ab Fassung 3, die Datei hat Fassung ${version}.`);
    }
    const old = readMarkingFile(JSON.stringify({ ...base, version: 2, markings: [{ ...ringOut, height: undefined, quantity: undefined }] }));
    expect(old.ok ? '' : old.reason).toBe('Markierung 1: die Art „umfang“ gibt es erst ab Fassung 3, die Datei hat Fassung 2.');
    const four = readMarkingFile(JSON.stringify({ ...base, markings: [{ ...radius, points: [[0, 0], [1, 0], [0, 1], [1, 1]], snap: [null, null, null, null] }] }));
    expect(four.ok ? '' : four.reason).toBe('Markierung 1: ein Radius hat zwei oder drei Punkte, nicht 4.');
    const high = readMarkingFile(JSON.stringify({ ...base, markings: [{ ...radius, height: 2 }] }));
    expect(high.ok ? '' : high.reason).toBe('Markierung 1: nur eine Länge, eine Polylinie, ein Umfang oder eine Fläche hat eine Höhe.');
  });
});
