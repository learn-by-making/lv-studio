import { readZipStored } from '@lv-studio/datei';
import { describe, expect, it } from 'vitest';
import type { Calibration } from '../quantities/calibration.js';
import type { Point } from '../view/types.js';
import { addDeduction, changeDeduction, checkDeductions, deductionPointAt, interiorPoint, liesWithin, moveDeductionPoint, overlap, removeDeduction } from './deduction.js';
import { moveMarkup, movePoint } from './edit.js';
import { changeMarkup, EMPTY_MARKINGS, record, redo, removeMarkup, startHistory, undo, withMarkups } from './history.js';
import { MARKING_FILE_VERSION, type MarkingFile, readMarkingFile, writeMarkingFile } from './marking-file.js';
import { type Deduction, type Markup, markupRow, markupsCsv, markupsXlsx } from './markup.js';

/** 1 page unit = 1 cm: a fictional page at a declared scale. */
const CAL: Calibration = { art: 'massstab', seite: 1, meterJeEinheit: 0.01, massstab: 100, quelle: 'planer', bestaetigt: true, satz: 'Maßstab 1:100 (vom Planer angegeben)' };

const box = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const cut = (id: string, pts: Point[], over: Partial<Deduction> = {}): Deduction => ({ id, punkte: pts, fang: pts.map(() => null), form: 'rechteck', ...over });

/** A fictional room of 6,00 m × 4,10 m = 24,60 m², with two openings of 0,90 × 2,10 and 1,00 × 2,10. */
const room: Markup = {
  id: 'f1',
  seite: 1,
  art: 'flaeche',
  form: 'rechteck',
  punkte: box(0, 0, 600, 410),
  fang: [null, null, null, null],
  bezeichnung: 'Wand Gruppenraum',
  notiz: '',
  abzuege: [cut('a1', box(50, 50, 140, 260)), cut('a2', box(200, 50, 300, 260))],
};

const withCuts = (...abzuege: Deduction[]): Markup => ({ ...room, abzuege });

describe('Abzugsflächen: brutto, Abzüge, netto', () => {
  it('rechnet brutto, die Summe der Abzüge und netto, mit der Formel in Worten', () => {
    const z = markupRow(room, CAL);
    expect(z.brutto).toBeCloseTo(24.6, 9);
    expect(z.abzug).toBeCloseTo(3.99, 9);
    expect(z.wert).toBeCloseTo(20.61, 9);
    expect(z.grund).toBeNull();
    expect(z.formel.startsWith('24,60 m² − 2 Abzüge (1,89 m² + 2,10 m²) = 20,61 m²; brutto: Fläche aus 4 Eckpunkten')).toBe(true);
    expect(z.abzuege.map((a) => [a.nr, a.modus, Math.round((a.wert ?? 0) * 100) / 100, a.problem])).toEqual([
      [1, 'abziehen', 1.89, null],
      [2, 'abziehen', 2.1, null],
    ]);
  });

  it('eine Fläche ohne Abzüge: netto ist brutto, die Formel bleibt die der Fläche', () => {
    const z = markupRow(withCuts(), CAL);
    expect(z.wert).toBeCloseTo(24.6, 9);
    expect(z.brutto).toBeCloseTo(24.6, 9);
    expect(z.abzug).toBe(0);
    expect(z.abzuege).toEqual([]);
    expect(z.formel.startsWith('Fläche aus 4 Eckpunkten')).toBe(true);
  });

  it('übermessen: der Abzug bleibt sichtbar mit seiner Größe und zählt nicht', () => {
    const z = markupRow(withCuts(cut('a1', box(50, 50, 140, 260)), cut('a2', box(200, 50, 300, 260), { modus: 'übermessen' })), CAL);
    expect(z.wert).toBeCloseTo(22.71, 9);
    expect(z.abzug).toBeCloseTo(1.89, 9);
    expect(z.abzuege[1]?.modus).toBe('übermessen');
    expect(z.abzuege[1]?.wert).toBeCloseTo(2.1, 9);
    expect(z.formel).toContain('24,60 m² − 1 Abzug (1,89 m²) = 22,71 m²; übermessen, nicht abgezogen: Abzug 2 (2,10 m²)');
    const all = markupRow(withCuts(cut('a1', box(50, 50, 140, 260), { modus: 'übermessen' })), CAL);
    expect(all.wert).toBeCloseTo(24.6, 9);
    expect(all.abzug).toBe(0);
    expect(all.formel).toContain('24,60 m² ohne Abzug = 24,60 m²; übermessen, nicht abgezogen: Abzug 1 (1,89 m²)');
  });

  it('überragend: ein Abzug über den Rand wird nicht gekürzt, netto bleibt leer und die Zeile sagt warum', () => {
    const z = markupRow(withCuts(cut('a1', box(50, 50, 140, 260)), cut('a2', box(550, 50, 650, 260))), CAL);
    expect(z.wert).toBeNull();
    expect(z.abzug).toBeNull();
    expect(z.brutto).toBeCloseTo(24.6, 9);
    expect(z.grund).toBe('Abzug 2 ragt über den Rand der Fläche. Die Fläche bleibt ohne Menge, bis das bereinigt ist.');
    expect(z.abzuege[1]?.problem).toBe('Abzug 2 ragt über den Rand der Fläche.');
    expect(z.abzuege[1]?.wert).toBeCloseTo(2.1, 9);
    expect(z.abzuege[0]?.problem).toBeNull();
    // also übermessen: its size is what the planner judges by, so it is checked as well
    expect(markupRow(withCuts(cut('a2', box(550, 50, 650, 260), { modus: 'übermessen' })), CAL).wert).toBeNull();
  });

  it('am Rand anliegend ist kein Überragen; in einer L-Fläche ragt eine Kante über die Ecke, auch wenn alle Punkte innen liegen', () => {
    expect(markupRow(withCuts(cut('a1', box(0, 0, 90, 210))), CAL).wert).toBeCloseTo(24.6 - 1.89, 9);
    const l: Point[] = [
      { x: 0, y: 0 },
      { x: 400, y: 0 },
      { x: 400, y: 200 },
      { x: 200, y: 200 },
      { x: 200, y: 400 },
      { x: 0, y: 400 },
    ];
    const tri: Point[] = [
      { x: 300, y: 100 },
      { x: 300, y: 150 },
      { x: 100, y: 300 },
    ];
    expect(tri.every((p) => liesWithin([p, p, p], l))).toBe(true);
    expect(liesWithin(tri, l)).toBe(false);
    expect(liesWithin(box(10, 10, 190, 390), l)).toBe(true);
  });

  it('überschneidend: zwei Abzüge, die sich überlappen, lassen netto leer; beide Zeilen nennen es', () => {
    const z = markupRow(withCuts(cut('a1', box(50, 50, 140, 260)), cut('a2', box(200, 50, 300, 260)), cut('a3', box(100, 100, 180, 200))), CAL);
    expect(z.wert).toBeNull();
    expect(z.grund).toBe('Abzug 1 und Abzug 3 überschneiden sich. Die Fläche bleibt ohne Menge, bis das bereinigt ist.');
    expect(z.abzuege.map((a) => a.problem)).toEqual(['Abzug 1 und Abzug 3 überschneiden sich.', null, 'Abzug 1 und Abzug 3 überschneiden sich.']);
  });

  it('überschneiden: gleich, ineinander und gekreuzt ja; nebeneinander an einer Kante nein', () => {
    const a = box(0, 0, 100, 100);
    expect(overlap(a, box(0, 0, 100, 100))).toBe(true);
    expect(overlap(a, box(20, 20, 80, 80))).toBe(true);
    expect(overlap(a, box(50, -20, 70, 120))).toBe(true);
    expect(overlap(a, box(100, 0, 200, 100))).toBe(false);
    expect(overlap(a, box(100, 100, 200, 200))).toBe(false);
    expect(overlap(a, box(300, 300, 400, 400))).toBe(false);
    expect(interiorPoint(a)).not.toBeNull();
    expect(interiorPoint([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }])).toBeNull();
  });

  it('ein Abzug ohne Fläche (alle Punkte auf einer Linie) wird genannt', () => {
    const flat = cut('a1', [{ x: 10, y: 10 }, { x: 20, y: 20 }, { x: 30, y: 30 }], { form: 'polygon' });
    const [c] = checkDeductions(withCuts(flat));
    expect(c?.flaeche).toBeNull();
    expect(c?.problems).toEqual(['Abzug 1 hat keine Fläche (weniger als drei Punkte oder alle auf einer Linie).']);
    expect(markupRow(withCuts(flat), CAL).wert).toBeNull();
  });

  it('ohne Maßstab: kein Wert für brutto, Abzüge und netto, nie 0; ein Problem der Abzüge wird trotzdem gesagt', () => {
    const z = markupRow(room, null);
    expect([z.wert, z.brutto, z.abzug]).toEqual([null, null, null]);
    expect(z.abzuege.map((a) => a.wert)).toEqual([null, null]);
    expect(z.grund).toBe('Seite 1 ist nicht kalibriert; ohne Maßstab keine Menge.');
    const wrong = markupRow(withCuts(cut('a2', box(550, 50, 650, 260))), { ...CAL, bestaetigt: false });
    expect(wrong.wert).toBeNull();
    expect(wrong.grund).toBe('Der Maßstab von Seite 1 ist nur vorgeschlagen, nicht bestätigt. Abzug 1 ragt über den Rand der Fläche.');
  });
});

describe('Abzugsflächen: Ausgabe als Excel und CSV', () => {
  const line: Markup = { id: 'l1', seite: 1, art: 'strecke', punkte: [{ x: 0, y: 0 }, { x: 300, y: 400 }], fang: [null, null], bezeichnung: 'Sockelleiste', notiz: '' };
  const rows = [markupRow(room, CAL), markupRow(line, CAL)];

  it('die CSV hat brutto, Abzüge und netto; eine Länge lässt die drei leer', () => {
    const csv = markupsCsv(rows).split('\r\n');
    expect(csv[0]).toContain(';Menge;Einheit;Brutto m²;Abzüge m²;Netto m²;Länge m;Höhe m;Wandfläche m²;Volumen m³;Rechenweg;');
    expect(csv[1]).toContain(';20,610;m²;24,600;3,990;20,610;;;;;"24,60 m² − 2 Abzüge');
    expect(csv[2]).toContain(';5,000;m;;;;5,000;;;;"Länge über 2 Punkte');
  });

  it('die Excel-Datei hat die drei Spalten mit ihren Werten', () => {
    const pieces = readZipStored(markupsXlsx(rows, 'Grundriss.pdf'));
    const all = Object.values(pieces)
      .map((b) => new TextDecoder().decode(b))
      .join('\n');
    for (const head of ['Brutto m²', 'Abzüge m²', 'Netto m²']) expect(all).toContain(head);
    for (const v of ['24.6', '3.99', '20.61']) expect(all).toContain(`<v>${v}</v>`);
  });
});

describe('Abzugsflächen: ändern, verschieben, rückgängig', () => {
  it('fügt nur einer Fläche Abzüge hinzu; ändern und entfernen nach Kennung', () => {
    const line: Markup = { ...room, id: 'l', art: 'strecke', abzuege: undefined };
    expect(addDeduction(line, cut('x', box(0, 0, 1, 1)))).toBe(line);
    const added = addDeduction(withCuts(), cut('a9', box(10, 10, 20, 20)));
    expect(added.abzuege?.map((d) => d.id)).toEqual(['a9']);
    const over = changeDeduction(added, 'a9', (d) => ({ ...d, modus: 'übermessen' }));
    expect(over.abzuege?.[0]?.modus).toBe('übermessen');
    expect(changeDeduction(added, 'nichts', (d) => d)).toBe(added);
    const gone = removeDeduction(added, 'a9');
    expect(gone).not.toHaveProperty('abzuege');
    expect(removeDeduction(room, 'a1').abzuege?.map((d) => d.id)).toEqual(['a2']);
  });

  it('eine verschobene Fläche nimmt ihre Abzüge mit; ein verschobener Eckpunkt der Fläche lässt sie stehen', () => {
    const moved = moveMarkup(room, 10, 5);
    expect(moved.abzuege?.[0]?.punkte[0]).toEqual({ x: 60, y: 55 });
    expect(markupRow(moved, CAL).wert).toBeCloseTo(20.61, 9);
    const corner = movePoint(room, 2, { x: 120, y: 410 });
    expect(corner.abzuege).toBe(room.abzuege);
    // the area shrank under its deduction: said, not clipped
    expect(markupRow(corner, CAL).wert).toBeNull();
  });

  it('greift den Eckpunkt eines Abzugs und verschiebt ihn; ein Rechteck wird Polygon', () => {
    expect(deductionPointAt(room, { x: 199, y: 51 }, 3)).toEqual({ id: 'a2', index: 0 });
    expect(deductionPointAt(room, { x: 400, y: 400 }, 3)).toBeNull();
    const m = moveDeductionPoint(room, 'a2', 0, { x: 190, y: 50 }, 'endpunkt');
    expect(m.abzuege?.[1]?.punkte[0]).toEqual({ x: 190, y: 50 });
    expect(m.abzuege?.[1]?.fang[0]).toBe('endpunkt');
    expect(m.abzuege?.[1]?.form).toBe('polygon');
    expect(room.abzuege?.[1]?.punkte[0]).toEqual({ x: 200, y: 50 });
  });

  it('Rückgängig und Wiederholen decken Hinzufügen, Umschalten und Entfernen; die Fläche löschen löscht ihre Abzüge', () => {
    let h = record(startHistory(), withMarkups(EMPTY_MARKINGS, [withCuts()]));
    h = record(h, changeMarkup(h.present, 'f1', (m) => addDeduction(m, cut('a1', box(50, 50, 140, 260)))));
    h = record(h, changeMarkup(h.present, 'f1', (m) => changeDeduction(m, 'a1', (d) => ({ ...d, modus: 'übermessen' }))));
    h = record(h, changeMarkup(h.present, 'f1', (m) => removeDeduction(m, 'a1')));
    expect(h.present.markups[0]?.abzuege).toBeUndefined();
    h = undo(h);
    expect(h.present.markups[0]?.abzuege?.[0]?.modus).toBe('übermessen');
    h = undo(h);
    expect(h.present.markups[0]?.abzuege?.[0]?.modus).toBeUndefined();
    h = undo(h);
    expect(h.present.markups[0]?.abzuege).toEqual([]);
    h = redo(h);
    expect(h.present.markups[0]?.abzuege).toHaveLength(1);
    expect(removeMarkup(h.present, 'f1').markups).toEqual([]);
  });
});

describe('Markierungsdatei Fassung 3: Abzüge', () => {
  const file: MarkingFile = {
    pdf: { name: 'Grundriss EG.pdf', pages: 2 },
    state: { markups: [withCuts(cut('a1', box(50, 50, 140, 260)), cut('a2', box(200, 50, 300, 260), { modus: 'übermessen', form: 'polygon', fang: ['endpunkt', null, null, null] }))], calibrations: new Map(), comments: [] },
  };

  it('schreibt Fassung 3 mit den Abzügen und liest sie ohne Verlust', () => {
    const text = writeMarkingFile(file);
    const json = JSON.parse(text) as { version: number; markings: Record<string, unknown>[] };
    // written in the version now (4, PW session 2); the deductions came with 3, and a file of version 3 is read as before
    expect(json.version).toBe(4);
    expect(MARKING_FILE_VERSION).toBe(4);
    expect(readMarkingFile(JSON.stringify({ ...json, version: 3 })).ok).toBe(true);
    expect(json.markings[0]?.deductions).toEqual([
      { id: 'a1', points: [[50, 50], [140, 50], [140, 260], [50, 260]], snap: [null, null, null, null], form: 'rechteck', mode: 'abziehen' },
      { id: 'a2', points: [[200, 50], [300, 50], [300, 260], [200, 260]], snap: ['endpunkt', null, null, null], form: 'polygon', mode: 'übermessen' },
    ]);
    const r = readMarkingFile(text);
    if (!r.ok) throw new Error(r.reason);
    const read = r.file.state.markups[0];
    expect(read?.abzuege).toEqual([{ ...file.state.markups[0]?.abzuege?.[0], modus: 'abziehen' }, file.state.markups[0]?.abzuege?.[1]]);
    expect(writeMarkingFile(r.file)).toBe(text);
    // an area without deductions writes no field
    expect(JSON.parse(writeMarkingFile({ ...file, state: { ...file.state, markups: [withCuts()] } })).markings[0]).not.toHaveProperty('deductions');
  });

  it('liest Fassung 1 und 2 weiter; Abzüge in einer älteren Fassung weist er ab', () => {
    const base = JSON.parse(writeMarkingFile(file)) as Record<string, unknown>;
    const markings = base.markings as Record<string, unknown>[];
    const plain = { ...markings[0], deductions: undefined };
    for (const version of [1, 2]) {
      const r = readMarkingFile(JSON.stringify({ ...base, version, markings: [plain] }));
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.file.state.markups[0]?.abzuege).toBeUndefined();
    }
    const old = readMarkingFile(JSON.stringify({ ...base, version: 2 }));
    expect(old.ok ? '' : old.reason).toBe('Markierung 1: „deductions“ gibt es erst ab Fassung 3, die Datei hat Fassung 2.');
  });

  it('weist falsche Abzüge mit einem Satz ab, ohne zu werfen', () => {
    const base = JSON.parse(writeMarkingFile(file)) as Record<string, unknown>;
    const m = (base.markings as Record<string, unknown>[])[0] as Record<string, unknown>;
    const d = (m.deductions as Record<string, unknown>[])[0] as Record<string, unknown>;
    const reason = (over: Record<string, unknown>) => {
      const r = readMarkingFile(JSON.stringify({ ...base, markings: [{ ...m, ...over }] }));
      return r.ok ? '' : r.reason;
    };
    expect(reason({ kind: 'strecke' })).toBe('Markierung 1: nur eine Fläche hat Abzüge.');
    expect(reason({ deductions: 'x' })).toBe('Markierung 1: „deductions“ ist keine Liste.');
    expect(reason({ deductions: [{ ...d, mode: 'halb' }] })).toContain('„halb“ ist als mode unbekannt');
    expect(reason({ deductions: [{ ...d, points: [[0, 0], [1, 1]], snap: [null, null] }] })).toBe('Markierung 1, Abzug 1 hat weniger als drei Punkte.');
    expect(reason({ deductions: [{ ...d, snap: [null] }] })).toContain('„snap“ passt nicht');
    expect(reason({ deductions: [d, d] })).toBe('Die Kennung „a1“ steht zweimal in der Datei.');
    expect(reason({ deductions: [{ ...d, mode: undefined }] })).toBe('');
  });
});
