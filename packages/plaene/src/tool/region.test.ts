import { describe, expect, it } from 'vitest';
import type { Calibration } from '../quantities/calibration.js';
import type { Point } from '../view/types.js';
import { EMPTY_MARKINGS, type MarkingState, record, redo, startHistory, undo, withCalibration, withoutCalibration } from './history.js';
import { type MarkingFile, readMarkingFile, writeMarkingFile } from './marking-file.js';
import { type Markup, markupRow, markupRows } from './markup.js';
import {
  addRegion,
  calibrateRegion,
  freeRegionName,
  inRect,
  placeRegion,
  rectCornerAt,
  type Region,
  regionAt,
  regionFrameAt,
  regionRect,
  regionsOf,
  removeRegion,
  renameRegion,
  resizeRect,
  scaleFor,
} from './region.js';
import { toolLegend } from './toolbox.js';

/** A fictional sheet 1:100 (1 page unit = 1 cm) with a detail 1:20 on it (1 page unit = 2 mm). */
const PAGE: Calibration = { art: 'massstab', seite: 1, meterJeEinheit: 0.01, massstab: 100, quelle: 'planer', bestaetigt: true, satz: 'Maßstab 1:100 (vom Planer angegeben)' };
const DETAIL: Calibration = { art: 'massstab', seite: 1, meterJeEinheit: 0.002, massstab: 20, quelle: 'planer', bestaetigt: true, satz: 'Maßstab 1:20 (vom Planer angegeben)' };

const region = (id: string, name: string, x0: number, y0: number, x1: number, y1: number, kalibrierung?: Calibration, seite = 1): Region => ({
  id,
  seite,
  name,
  rechteck: { x0, y0, x1, y1 },
  ...(kalibrierung ? { kalibrierung } : {}),
});
const A = region('r1', 'Detail A', 0, 0, 200, 200, DETAIL);

const line = (a: Point, b: Point, over: Partial<Markup> = {}): Markup => ({ id: 'l1', seite: 1, art: 'strecke', punkte: [a, b], fang: [null, null], bezeichnung: 'Sockelleiste', notiz: '', ...over });
const box = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const area = (pts: Point[], abzuege: Markup['abzuege'] = undefined): Markup => ({
  id: 'f1',
  seite: 1,
  art: 'flaeche',
  form: 'rechteck',
  punkte: pts,
  fang: pts.map(() => null),
  bezeichnung: 'Belag',
  notiz: '',
  ...(abzuege ? { abzuege } : {}),
});

describe('Maßstab je Ausschnitt: welcher Maßstab gilt', () => {
  it('innen: alle Punkte im Ausschnitt nehmen seinen Maßstab, die Formel nennt ihn', () => {
    const z = markupRow(line({ x: 10, y: 10 }, { x: 110, y: 10 }), PAGE, [A]);
    expect(z.wert).toBeCloseTo(0.2, 9);
    expect(z.grund).toBeNull();
    expect(z.formel).toBe('Länge über 2 Punkte, Seite 1, Ausschnitt „Detail A“, Maßstab 1:20 (vom Planer angegeben); Punkte frei gesetzt, nicht gefangen');
  });

  it('außen: kein Punkt in einem Ausschnitt nimmt den Maßstab der Seite', () => {
    const z = markupRow(line({ x: 300, y: 300 }, { x: 400, y: 300 }), PAGE, [A]);
    expect(z.wert).toBeCloseTo(1, 9);
    expect(z.formel).toContain('Seite 1, Maßstab 1:100');
    expect(z.formel).not.toContain('Ausschnitt');
  });

  it('über die Grenze: kein Wert, der Grund nennt Ausschnitt und Seite', () => {
    const z = markupRow(line({ x: 100, y: 100 }, { x: 300, y: 100 }), PAGE, [A]);
    expect(z.wert).toBeNull();
    expect(z.grund).toBe('Die Punkte liegen in verschiedenen Maßstäben (Ausschnitt „Detail A“ und Seite 1 außerhalb der Ausschnitte); ohne einen gemeinsamen Maßstab keine Menge.');
  });

  it('ein Punkt genau auf der Kante (auch auf der Ecke) gilt als innen', () => {
    expect(inRect(A.rechteck, { x: 200, y: 100 })).toBe(true);
    expect(inRect(A.rechteck, { x: 200, y: 200 })).toBe(true);
    expect(inRect(A.rechteck, { x: 200.001, y: 100 })).toBe(false);
    expect(markupRow(line({ x: 100, y: 100 }, { x: 200, y: 100 }), PAGE, [A]).wert).toBeCloseTo(0.2, 9);
    expect(markupRow(line({ x: 0, y: 0 }, { x: 200, y: 200 }), PAGE, [A]).formel).toContain('Ausschnitt „Detail A“');
  });

  it('zwei Ausschnitte: über beide kein Wert mit beiden Namen; an der gemeinsamen Kante gilt der, in dem die übrigen Punkte liegen', () => {
    const B = region('r2', 'Detail B', 200, 0, 400, 200, { ...DETAIL, meterJeEinheit: 0.005, massstab: 50, satz: 'Maßstab 1:50 (vom Planer angegeben)' });
    const across = markupRow(line({ x: 50, y: 50 }, { x: 300, y: 50 }), PAGE, [A, B]);
    expect(across.wert).toBeNull();
    expect(across.grund).toBe('Die Punkte liegen in verschiedenen Maßstäben (Ausschnitt „Detail A“ und Ausschnitt „Detail B“); ohne einen gemeinsamen Maßstab keine Menge.');
    const fromEdge = markupRow(line({ x: 200, y: 50 }, { x: 300, y: 50 }), PAGE, [A, B]);
    expect(fromEdge.wert).toBeCloseTo(0.5, 9);
    expect(fromEdge.formel).toContain('Ausschnitt „Detail B“, Maßstab 1:50');
    // every point on the shared edge: which scale holds is not clear, so no value
    const onEdge = markupRow(line({ x: 200, y: 10 }, { x: 200, y: 110 }), PAGE, [A, B]);
    expect(onEdge.wert).toBeNull();
    expect(onEdge.grund).toBe('Alle Punkte liegen auf der Grenze von Ausschnitt „Detail A“ und Ausschnitt „Detail B“; welcher Maßstab gilt, ist nicht eindeutig, daher keine Menge.');
  });

  it('ein Ausschnitt ohne Kalibrierung oder mit nur vorgeschlagenem Maßstab gibt keinen Wert, mit Grund; nie den der Seite', () => {
    const inside = line({ x: 10, y: 10 }, { x: 110, y: 10 });
    const bare = markupRow(inside, PAGE, [region('r1', 'Detail A', 0, 0, 200, 200)]);
    expect(bare.wert).toBeNull();
    expect(bare.grund).toBe('Ausschnitt „Detail A“ auf Seite 1 ist nicht kalibriert; ohne Maßstab keine Menge.');
    const proposed = markupRow(inside, PAGE, [region('r1', 'Detail A', 0, 0, 200, 200, { ...DETAIL, bestaetigt: false })]);
    expect(proposed.wert).toBeNull();
    expect(proposed.grund).toBe('Der Maßstab von Ausschnitt „Detail A“ ist nur vorgeschlagen, nicht bestätigt.');
  });

  it('Ausschnitt auf einer Seite ohne Kalibrierung: was ganz in ihm liegt, hat einen Wert; daneben fehlt er wie bisher', () => {
    expect(markupRow(line({ x: 10, y: 10 }, { x: 110, y: 10 }), undefined, [A]).wert).toBeCloseTo(0.2, 9);
    expect(markupRow(line({ x: 300, y: 300 }, { x: 400, y: 300 }), undefined, [A]).grund).toBe('Seite 1 ist nicht kalibriert; ohne Maßstab keine Menge.');
  });

  it('ein Ausschnitt einer anderen Seite zählt nicht', () => {
    const z = markupRow(line({ x: 10, y: 10 }, { x: 110, y: 10 }), PAGE, [region('r9', 'Detail A', 0, 0, 200, 200, { ...DETAIL, seite: 2 }, 2)]);
    expect(z.wert).toBeCloseTo(1, 9);
  });

  it('eine Fläche: ihre Abzüge zählen als ihre Punkte; ein Abzug außerhalb des Ausschnitts nimmt ihr den Wert', () => {
    const cut = (pts: Point[]) => [{ id: 'a1', punkte: pts, fang: pts.map(() => null) }];
    const inside = markupRow(area(box(10, 10, 110, 60), cut(box(20, 20, 40, 40))), PAGE, [A]);
    // 100 × 50 units at 2 mm = 0,20 m × 0,10 m = 0,02 m², less 20 × 20 units = 0,0016 m²
    expect(inside.brutto).toBeCloseTo(0.02, 9);
    expect(inside.wert).toBeCloseTo(0.0184, 9);
    expect(inside.formel).toContain('Ausschnitt „Detail A“, Maßstab 1:20');
    // the area wholly in the region, its deduction reaching out of it (and over the area's edge)
    const out = markupRow(area(box(10, 10, 190, 190), cut(box(150, 150, 250, 180))), PAGE, [A]);
    expect(out.wert).toBeNull();
    expect(out.brutto).toBeNull();
    expect(out.grund).toContain('Die Punkte liegen in verschiedenen Maßstäben (Ausschnitt „Detail A“ und Seite 1 außerhalb der Ausschnitte)');
    expect(out.grund).toContain('Abzug 1 ragt über den Rand der Fläche.');
  });

  it('Umfang, Radius und Durchmesser nehmen den Maßstab des Ausschnitts; Zählen und Winkel brauchen keinen', () => {
    const perimeter = markupRow({ ...area(box(10, 10, 110, 60)), art: 'umfang', id: 'u1' }, PAGE, [A]);
    expect(perimeter.wert).toBeCloseTo(0.6, 9);
    expect(perimeter.formel).toContain('Ausschnitt „Detail A“');
    const radius = markupRow({ ...line({ x: 100, y: 100 }, { x: 150, y: 100 }), art: 'radius', id: 'k1' }, PAGE, [A]);
    expect(radius.wert).toBeCloseTo(0.1, 9);
    const across = markupRow({ ...line({ x: 100, y: 100 }, { x: 300, y: 100 }), art: 'durchmesser', id: 'k2' }, PAGE, [A]);
    expect(across.grund).toBe('Die Punkte liegen in verschiedenen Maßstäben (Ausschnitt „Detail A“ und Seite 1 außerhalb der Ausschnitte); ohne einen gemeinsamen Maßstab kein Durchmesser.');
    const count: Markup = { id: 'z1', seite: 1, art: 'zaehlen', punkte: [{ x: 10, y: 10 }, { x: 300, y: 300 }], fang: [null, null], bezeichnung: 'Bodentank', notiz: '' };
    expect(markupRow(count, PAGE, [A]).wert).toBe(2);
  });

  it('scaleFor sagt, welcher Ausschnitt gilt', () => {
    const s = scaleFor(line({ x: 10, y: 10 }, { x: 110, y: 10 }), PAGE, [A]);
    expect(s.ok && s.region?.id).toBe('r1');
    const p = scaleFor(line({ x: 300, y: 300 }, { x: 400, y: 300 }), PAGE, [A]);
    expect(p.ok && p.region).toBeNull();
    expect(regionAt([A], 1, { x: 50, y: 50 })?.name).toBe('Detail A');
    expect(regionAt([A], 1, { x: 250, y: 50 })).toBeNull();
    expect(regionAt([A], 2, { x: 50, y: 50 })).toBeNull();
  });
});

describe('Ausschnitte anlegen, ändern, löschen', () => {
  const start: MarkingState = { ...EMPTY_MARKINGS, markups: [line({ x: 10, y: 10 }, { x: 110, y: 10 })], calibrations: new Map([[1, PAGE]]) };
  const value = (s: MarkingState) => markupRows(s.markups, s.calibrations, regionsOf(s))[0]?.wert ?? null;

  it('überlappende Ausschnitte werden abgelehnt, sich berührende nicht; ohne Fläche auch nicht', () => {
    const one = addRegion(start, A);
    if (!one.ok) throw new Error(one.reason);
    const overlap = addRegion(one.state, region('r2', 'Detail B', 150, 150, 300, 300));
    expect(overlap).toEqual({ ok: false, reason: 'Ausschnitt „Detail B“ würde Ausschnitt „Detail A“ überlappen; Ausschnitte einer Seite dürfen sich nur an den Kanten berühren.' });
    const inside = addRegion(one.state, region('r2', 'Detail B', 50, 50, 100, 100));
    expect(inside.ok).toBe(false);
    const touching = addRegion(one.state, region('r2', 'Detail B', 200, 0, 300, 100));
    expect(touching.ok).toBe(true);
    const corner = addRegion(one.state, region('r2', 'Detail B', 200, 200, 300, 300));
    expect(corner.ok).toBe(true);
    expect(addRegion(one.state, region('r3', 'Detail C', 300, 300, 300, 400))).toEqual({ ok: false, reason: 'Ausschnitt „Detail C“ hat keine Fläche; ein Ausschnitt braucht zwei Ecken, die nicht auf einer Linie liegen.' });
    // another page: no overlap
    expect(addRegion(one.state, region('r4', 'Detail A', 0, 0, 200, 200, undefined, 2)).ok).toBe(true);
    // moving or resizing into another is refused too, the region stays where it was
    if (!touching.ok) return;
    const moved = placeRegion(touching.state, 'r2', { x0: 150, y0: 0, x1: 250, y1: 100 });
    expect(moved.ok).toBe(false);
    const squeezed = placeRegion(touching.state, 'r2', resizeRect({ x0: 200, y0: 0, x1: 300, y1: 100 }, 2, { x: 200, y: 50 }));
    expect(squeezed.ok).toBe(false);
    const ok = placeRegion(touching.state, 'r2', { x0: 300, y0: 0, x1: 400, y1: 100 });
    expect(ok.ok && regionsOf(ok.state)[1]?.rechteck).toEqual({ x0: 300, y0: 0, x1: 400, y1: 100 });
  });

  it('Namen: vorgegeben nummeriert, frei wählbar, nicht leer, auf einer Seite nicht doppelt', () => {
    expect(freeRegionName([], 1)).toBe('Ausschnitt 1');
    expect(freeRegionName([region('r1', 'Ausschnitt 2', 0, 0, 1, 1)], 1)).toBe('Ausschnitt 3');
    const one = addRegion(start, A);
    if (!one.ok) throw new Error(one.reason);
    const two = addRegion(one.state, region('r2', 'Detail B', 300, 300, 400, 400));
    if (!two.ok) throw new Error(two.reason);
    expect(renameRegion(two.state, 'r2', ' ')).toEqual({ ok: false, reason: 'Ein Ausschnitt braucht einen Namen.' });
    expect(renameRegion(two.state, 'r2', 'detail a')).toEqual({ ok: false, reason: 'Auf Seite 1 gibt es schon einen Ausschnitt „detail a“.' });
    const renamed = renameRegion(two.state, 'r1', 'Detail Treppe');
    expect(renamed.ok && regionsOf(renamed.state)[0]?.name).toBe('Detail Treppe');
  });

  it('löschen, Maßstab oder Rechteck ändern ändert die Werte der Markierungen darin (berechnet, nie gespeichert)', () => {
    const one = addRegion(start, region('r1', 'Detail A', 0, 0, 200, 200));
    if (!one.ok) throw new Error(one.reason);
    expect(value(one.state)).toBeNull();
    const calibrated = calibrateRegion(one.state, 'r1', DETAIL);
    if (!calibrated.ok) throw new Error(calibrated.reason);
    expect(value(calibrated.state)).toBeCloseTo(0.2, 9);
    const finer = calibrateRegion(calibrated.state, 'r1', { ...DETAIL, meterJeEinheit: 0.001, massstab: 10 });
    expect(finer.ok && value(finer.state)).toBeCloseTo(0.1, 9);
    const smaller = placeRegion(calibrated.state, 'r1', { x0: 0, y0: 0, x1: 50, y1: 50 });
    // now across its edge
    expect(smaller.ok && value(smaller.state)).toBeNull();
    const gone = removeRegion(calibrated.state, 'r1');
    expect(value(gone)).toBeCloseTo(1, 9);
    expect(gone).not.toHaveProperty('regions');
    expect(calibrateRegion(calibrated.state, 'r1', { ...DETAIL, seite: 2 }).ok).toBe(false);
  });

  it('die Kalibrierung der Seite löschen lässt ihre Ausschnitte, wie sie sind', () => {
    const one = addRegion(start, A);
    if (!one.ok) throw new Error(one.reason);
    const without = withoutCalibration(one.state, 1);
    expect(without.calibrations.has(1)).toBe(false);
    expect(regionsOf(without)).toEqual([A]);
    expect(value(without)).toBeCloseTo(0.2, 9);
  });

  it('Rückgängig deckt Anlegen, Verschieben, Umbenennen, Kalibrieren und Löschen', () => {
    let h = startHistory(start);
    const steps: ((s: MarkingState) => MarkingState)[] = [
      (s) => (addRegion(s, region('r1', 'Ausschnitt 1', 0, 0, 200, 200)) as { state: MarkingState }).state,
      (s) => (placeRegion(s, 'r1', { x0: 0, y0: 0, x1: 250, y1: 250 }) as { state: MarkingState }).state,
      (s) => (renameRegion(s, 'r1', 'Detail A') as { state: MarkingState }).state,
      (s) => (calibrateRegion(s, 'r1', DETAIL) as { state: MarkingState }).state,
      (s) => removeRegion(s, 'r1'),
    ];
    const states = [h.present];
    for (const step of steps) {
      h = record(h, step(h.present));
      states.push(h.present);
    }
    expect(regionsOf(h.present)).toEqual([]);
    for (let i = states.length - 2; i >= 0; i -= 1) {
      h = undo(h);
      expect(h.present).toBe(states[i]);
    }
    expect(regionsOf(h.present)).toEqual([]);
    h = redo(redo(redo(redo(h))));
    expect(regionsOf(h.present)).toEqual([{ ...A, rechteck: { x0: 0, y0: 0, x1: 250, y1: 250 } }]);
    expect(value(h.present)).toBeCloseTo(0.2, 9);
  });

  it('die Legende aus Werkzeugen summiert mit dem Maßstab des Ausschnitts', () => {
    const m = line({ x: 10, y: 10 }, { x: 110, y: 10 }, { werkzeug: { id: 'w1', name: 'Sockelleiste' } });
    expect(toolLegend([m], new Map([[1, PAGE]]), 1, [A])[0]?.text).toBe('Sockelleiste · 0,20 m');
  });
});

describe('Ausschnitte in der Markierungsdatei (Fassung 3)', () => {
  const file = (state: Partial<MarkingState>): MarkingFile => ({ pdf: { name: 'Grundriss EG.pdf', pages: 2 }, state: { ...EMPTY_MARKINGS, ...state } });
  const json = (state: Partial<MarkingState>) => JSON.parse(writeMarkingFile(file(state)));
  const read = (data: unknown) => readMarkingFile(JSON.stringify(data));

  it('Rundlauf: Name, Rechteck und Maßstab kommen unverändert zurück; ohne Ausschnitte kein Feld', () => {
    const regions = [A, region('r2', 'Detail B', 200, 0, 300, 100)];
    const back = readMarkingFile(writeMarkingFile(file({ regions, calibrations: withCalibration(EMPTY_MARKINGS, 1, PAGE).calibrations })));
    expect(back.ok && back.file.state.regions).toEqual(regions);
    expect(json({ regions })).toMatchObject({ version: 4, regions: [{ id: 'r1', page: 1, name: 'Detail A', rect: [0, 0, 200, 200], calibration: { page: 1, scale: 20, confirmed: true } }, { id: 'r2' }] });
    expect(json({ regions })).not.toHaveProperty('regions.1.calibration');
    expect(json({})).not.toHaveProperty('regions');
    const plain = readMarkingFile(writeMarkingFile(file({})));
    expect(plain.ok && plain.file.state).not.toHaveProperty('regions');
  });

  it('ein verkehrt aufgezogenes Rechteck wird geordnet gelesen', () => {
    const data = json({ regions: [A] });
    data.regions[0].rect = [200, 200, 0, 0];
    const back = read(data);
    expect(back.ok && back.file.state.regions?.[0]?.rechteck).toEqual({ x0: 0, y0: 0, x1: 200, y1: 200 });
  });

  it('abgelehnt: überlappende Ausschnitte, einer ohne Fläche, doppelter Name, falsche Seite des Maßstabs, eine ältere Fassung, eine Kennung zweimal', () => {
    expect(read(json({ regions: [A, region('r2', 'Detail B', 100, 100, 300, 300)] }))).toEqual({
      ok: false,
      reason: 'Ausschnitt „Detail A“ und Ausschnitt „Detail B“ auf Seite 1 überlappen sich; Ausschnitte dürfen sich nur an den Kanten berühren.',
    });
    expect(read(json({ regions: [region('r1', 'Detail A', 0, 0, 0, 200)] }))).toEqual({ ok: false, reason: 'Ausschnitt 1: Ausschnitt „Detail A“ hat keine Fläche.' });
    expect(read(json({ regions: [A, region('r2', 'Detail A', 300, 300, 400, 400)] }))).toEqual({ ok: false, reason: 'Ausschnitt 2: Auf Seite 1 gibt es schon einen Ausschnitt „Detail A“.' });
    const wrongPage = json({ regions: [A] });
    wrongPage.regions[0].calibration.page = 2;
    expect(read(wrongPage)).toEqual({ ok: false, reason: 'Ausschnitt 1: der Maßstab nennt Seite 2, der Ausschnitt liegt auf Seite 1.' });
    const old = { ...json({ regions: [A] }), version: 2 };
    expect(read(old)).toEqual({ ok: false, reason: 'Die Datei: „regions“ gibt es erst ab Fassung 3, die Datei hat Fassung 2.' });
    const twice = json({ regions: [A], markups: [line({ x: 1, y: 1 }, { x: 2, y: 2 }, { id: 'r1' })] });
    expect(read(twice)).toEqual({ ok: false, reason: 'Die Kennung „r1“ steht zweimal in der Datei.' });
    const noRect = json({ regions: [A] });
    delete noRect.regions[0].rect;
    expect(read(noRect)).toEqual({ ok: false, reason: 'Ausschnitt 1: ein Rechteck ist nicht [x0, y0, x1, y1].' });
    expect(read({ ...json({}), regions: {} })).toEqual({ ok: false, reason: '„regions“ ist keine Liste.' });
  });

  it('regionRect ordnet zwei beliebige Ecken', () => {
    expect(regionRect({ x: 5, y: 1 }, { x: 1, y: 5 })).toEqual({ x0: 1, y0: 1, x1: 5, y1: 5 });
  });

  it('gewählt wird ein Ausschnitt an seinem Rahmen, gezogen an seinen Ecken', () => {
    expect(regionFrameAt([A], 1, { x: 202, y: 100 }, 3)?.id).toBe('r1');
    expect(regionFrameAt([A], 1, { x: 197, y: 100 }, 3)?.id).toBe('r1');
    expect(regionFrameAt([A], 1, { x: 100, y: 100 }, 3)).toBeNull();
    expect(regionFrameAt([A], 2, { x: 200, y: 100 }, 3)).toBeNull();
    expect(rectCornerAt(A.rechteck, { x: 199, y: 201 }, 3)).toBe(2);
    expect(rectCornerAt(A.rechteck, { x: 100, y: 100 }, 3)).toBeNull();
    // the opposite corner stays where it was
    expect(resizeRect(A.rechteck, 2, { x: 50, y: 300 })).toEqual({ x0: 0, y0: 0, x1: 50, y1: 300 });
    expect(resizeRect(A.rechteck, 0, { x: 300, y: 300 })).toEqual({ x0: 200, y0: 200, x1: 300, y1: 300 });
  });
});
