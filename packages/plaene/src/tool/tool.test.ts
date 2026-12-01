import { readZipStored } from '@lv-studio/datei';
import { beforeAll, describe, expect, it } from 'vitest';
import { planView } from '../view/content.js';
import type { PageModel } from '../view/types.js';
import { calibrateScale, calibrateTwoPoints } from '../quantities/calibration.js';
import { SHEET, M50, ROOMS } from '../test-data/sonnenhof-eg.js';
import { type SnapIndex, snap, snapIndex, lotPoint, intersection } from './snap.js';
import { type Markup, markupSums, markupsCsv, markupsXlsx, markupRow, markupRows } from './markup.js';

let m: PageModel;
let idx: SnapIndex;
beforeAll(async () => {
  const { sonnenhofEgPdf } = await import('../test-data/sonnenhof-eg');
  const r = await planView(sonnenhofEgPdf());
  if (!r.ok) throw new Error(r.fehler);
  m = r.ergebnis;
  idx = snapIndex(m);
});

/** A room corner of the Werkplan in page units (the generator's own placement). */
function corner(no: string, which: 'unten-links' | 'oben-rechts') {
  const q = ROOMS.find((r) => r.nr === no);
  if (!q) throw new Error(no);
  // same origin as sonnenhofEgInhalt(): 25 mm + 5 m beyond the drawing's left/bottom bound
  const xs = ROOMS.flatMap((r) => [r.x0, r.x1]);
  const ys = ROOMS.flatMap((r) => [r.y0, r.y1]);
  const gx0 = Math.min(...xs) - 1;
  const gy0 = Math.min(...ys) - 1;
  const mm = 72 / 25.4;
  const ox = 25 * mm + (-gx0 + 5) * M50;
  const oy = 30 * mm + (-gy0 + 5) * M50;
  const x = which === 'unten-links' ? q.x0 : q.x1;
  const y = which === 'unten-links' ? q.y0 : q.y1;
  return { x: ox + x * M50, y: oy + y * M50 };
}

describe('Fangpunkte aus dem Vektormodell', () => {
  it('lotPunkt und schnittpunkt rechnen exakt', () => {
    expect(lotPoint({ x: 5, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toEqual({ q: { x: 5, y: 0 }, t: 0.5 });
    expect(intersection({ a: { x: 0, y: 0 }, b: { x: 10, y: 10 }, pfad: 1 }, { a: { x: 0, y: 10 }, b: { x: 10, y: 0 }, pfad: 2 })).toEqual({ x: 5, y: 5 });
    expect(intersection({ a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, pfad: 1 }, { a: { x: 0, y: 1 }, b: { x: 1, y: 1 }, pfad: 2 })).toBeNull();
  });

  it('fängt die Raumecke als Endpunkt, auch wenn der Cursor knapp daneben liegt', () => {
    const e = corner('0.21', 'unten-links');
    const f = snap(idx, { x: e.x + 1.2, y: e.y - 0.8 }, 4);
    expect(f?.art).toBe('endpunkt');
    expect(f?.p.x).toBeCloseTo(e.x, 3);
    expect(f?.p.y).toBeCloseTo(e.y, 3);
  });

  it('fällt auf „auf Linie" zurück, wenn nur eine Linie nah ist, und gibt nichts, wenn nichts nah ist', () => {
    const a = corner('0.15', 'unten-links');
    const b = corner('0.15', 'oben-rechts');
    const middleBottom = { x: (a.x + b.x) / 2 + 40, y: a.y + 0.5 };
    const f = snap(idx, middleBottom, 2, { arten: ['linie'] });
    expect(f?.art).toBe('linie');
    expect(f?.p.y).toBeCloseTo(a.y, 3);
    expect(snap(idx, { x: SHEET.breite + 500, y: -500 }, 3)).toBeNull();
  });

  it('bietet das Lot vom vorigen Punkt auf eine Wand an', () => {
    const a = corner('0.15', 'unten-links');
    const b = corner('0.15', 'oben-rechts');
    const from = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const f = snap(idx, { x: from.x + 0.6, y: a.y + 1 }, 3, { arten: ['lot'], von: from });
    expect(f?.art).toBe('lot');
    expect(f?.p.x).toBeCloseTo(from.x, 3);
    expect(f?.p.y).toBeCloseTo(a.y, 3);
  });
});

describe('Markups: messen, auflisten, ausgeben', () => {
  const area = (): Markup => {
    const a = corner('0.21', 'unten-links');
    const b = corner('0.21', 'oben-rechts');
    return {
      id: 'm1',
      seite: 1,
      art: 'flaeche',
      punkte: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }],
      fang: ['endpunkt', 'endpunkt', 'endpunkt', 'endpunkt'],
      bezeichnung: 'Linoleum Gruppenraum',
      notiz: '',
    };
  };

  it('misst die Fläche des Gruppenraums 0.21 auf 1:50 genau wie die Raumliste (46,80 m²)', () => {
    const k = calibrateScale(m, 50);
    if (!k.ok) throw new Error(k.fehler);
    const z = markupRow(area(), k.ergebnis);
    expect(z.wert).toBeCloseTo(46.8, 2);
    expect(z.einheit).toBe('m²');
    expect(z.formel).toContain('alle Punkte gefangen');
  });

  it('ohne Kalibrierung bleibt die Menge leer und sagt warum — nie 0', () => {
    const z = markupRow(area(), null);
    expect(z.wert).toBeNull();
    expect(z.grund).toContain('nicht kalibriert');
  });

  it('Strecke über Punkte mit Zwei-Punkt-Kalibrierung; Zählen ohne Maßstab; Summen je Bezeichnung', () => {
    const a = corner('0.10', 'unten-links');
    const b = { x: a.x + 24 * M50, y: a.y };
    const k = calibrateTwoPoints(m, a, b, 24);
    if (!k.ok) throw new Error(k.fehler);
    const cal = new Map([[1, k.ergebnis]]);
    const lines = markupRows(
      [
        { id: 's1', seite: 1, art: 'strecke', punkte: [a, b], fang: ['endpunkt', null], bezeichnung: 'Sockelleiste Flur', notiz: '' },
        { id: 's2', seite: 1, art: 'strecke', punkte: [a, { x: a.x, y: a.y + 2.4 * M50 }], fang: [null, null], bezeichnung: 'Sockelleiste Flur', notiz: '' },
        { id: 'z1', seite: 1, art: 'zaehlen', punkte: [a, b, a], fang: [null, null, null], bezeichnung: 'Bodentank', notiz: '' },
        { id: 's3', seite: 2, art: 'strecke', punkte: [a, b], fang: [null, null], bezeichnung: 'Sockelleiste Flur', notiz: '' },
      ],
      cal,
    );
    expect(lines[0]?.wert).toBeCloseTo(24, 6);
    expect(lines[0]?.formel).toContain('1 von 2 Punkten gefangen');
    expect(lines[2]?.wert).toBe(3);
    expect(lines[3]?.wert).toBeNull();
    const s = markupSums(lines).find((x) => x.bezeichnung === 'Sockelleiste Flur');
    expect(s?.summe).toBeCloseTo(26.4, 6);
    expect(s?.ohneWert).toBe(1);
    const csv = markupsCsv(lines);
    expect(csv.split('\r\n')[1]).toContain('24,000');
    const pieces = readZipStored(markupsXlsx(lines, 'Grundriss.pdf'));
    expect(Object.keys(pieces)).toEqual(expect.arrayContaining(['xl/workbook.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']));
  });
});
