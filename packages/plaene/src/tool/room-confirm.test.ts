import { describe, expect, it } from 'vitest';
import type { Calibration } from '../quantities/calibration.js';
import type { RoomFound } from '../quantities/room-detect.js';
import type { Point } from '../view/types.js';
import { moveMarkup, movePoint } from './edit.js';
import { EMPTY_MARKINGS } from './history.js';
import { readMarkingFile, writeMarkingFile } from './marking-file.js';
import { type Markup, markupRow, roomOriginWords } from './markup.js';
import { roomParts } from './room-confirm.js';

const P = (x: number, y: number): Point => ({ x, y });
/** 1 page unit = 1 cm in the building (a scale chosen so the numbers read easily). */
const CAL: Calibration = { art: 'massstab', seite: 1, meterJeEinheit: 0.01, massstab: 1, quelle: 'planer', bestaetigt: true, satz: 'Maßstab 1:1 (vom Planer angegeben)' };

/** A proposal: a room 4,00 × 3,00 m with two doors closed and a column 30/30 inside. */
const FOUND: RoomFound = {
  ok: true,
  punkte: [P(0, 0), P(400, 0), P(400, 300), P(0, 300)],
  fang: ['endpunkt', 'schnitt', 'endpunkt', 'endpunkt'],
  bruecken: [
    { von: P(100, 0), bis: P(188.5, 0), breite: 0.885 },
    { von: P(400, 100), bis: P(400, 201), breite: 1.01 },
  ],
  loecher: [{ punkte: [P(200, 150), P(230, 150), P(230, 180), P(200, 180)], fang: ['endpunkt', 'endpunkt', 'endpunkt', 'endpunkt'], flaeche: 900, bogen: false }],
  bogenAngenaehert: false,
  bogenRand: false,
  flaeche: 120000,
  hinweise: [],
  durchOeffnung: null,
};

let n = 0;
const nextId = () => `a${++n}`;

function area(parts: ReturnType<typeof roomParts>): Markup {
  return { id: 'm1', seite: 1, art: 'flaeche', bezeichnung: 'Fläche 1', notiz: '', ...parts };
}

describe('Raum per Klick übernehmen', () => {
  it('die Ecken des Vorschlags, die angekreuzten Innenumrisse als Abzüge „abziehen“, die Herkunft', () => {
    const parts = roomParts(FOUND, [true], { luecke: 1.2, aufPapier: false }, nextId);
    expect(parts.punkte).toEqual(FOUND.punkte);
    expect(parts.fang).toEqual(FOUND.fang);
    expect(parts.form).toBe('polygon');
    expect(parts.abzuege).toEqual([{ id: 'a1', punkte: FOUND.loecher[0]?.punkte, fang: FOUND.loecher[0]?.fang, form: 'polygon', modus: 'abziehen' }]);
    expect(parts.ausRaumerkennung).toEqual({ luecke: 1.2, aufPapier: false, ueberbrueckt: [0.885, 1.01], bogen: false });
    // the row: gross, the deduction, the net area, and the origin in the formula
    const row = markupRow(area(parts), CAL);
    expect(row.brutto).toBeCloseTo(12, 9);
    expect(row.wert).toBeCloseTo(11.91, 9);
    expect(row.formel).toBe(
      '12,00 m² − 1 Abzug (0,09 m²) = 11,91 m²; brutto: Fläche aus 4 Eckpunkten (Gaußsche Trapezformel), Seite 1, Maßstab 1:1 (vom Planer angegeben); alle Punkte gefangen; aus Raumerkennung, 2 Öffnungen überbrückt: 88,5 cm und 1,01 m (Lücke bis 1,20 m)',
    );
  });

  it('ein nicht angekreuzter Innenumriss wird kein Abzug; ohne Maßstab steht die Lücke auf dem Papier', () => {
    const parts = roomParts({ ...FOUND, bogenRand: true }, [false], { luecke: 24, aufPapier: true }, nextId);
    expect(parts.abzuege).toBeUndefined();
    expect(parts.ausRaumerkennung).toEqual({ luecke: 24, aufPapier: true, ueberbrueckt: [0.885, 1.01], bogen: true });
    expect(roomOriginWords({ luecke: 24, aufPapier: true, ueberbrueckt: [17.7], bogen: true })).toBe('aus Raumerkennung, 1 Öffnung überbrückt: 17,7 mm auf dem Papier (Lücke bis 24 mm auf dem Papier); Bögen als Vieleck angenähert');
    expect(roomOriginWords({ luecke: 1.2, aufPapier: false, ueberbrueckt: [], bogen: false })).toBe('aus Raumerkennung, keine Öffnung überbrückt (Lücke bis 1,20 m)');
    // an arc only in a hole not taken is not said
    const holeArc = roomParts({ ...FOUND, loecher: [{ ...(FOUND.loecher[0] as RoomFound['loecher'][number]), bogen: true }], bogenAngenaehert: true }, [false], { luecke: 1.2, aufPapier: false }, nextId);
    expect(holeArc.ausRaumerkennung?.bogen).toBe(false);
  });

  it('Ecken von Hand geändert: eine verschobene Ecke oder eine verschobene Fläche wird vermerkt', () => {
    const m = area(roomParts(FOUND, [true], { luecke: 1.2, aufPapier: false }, nextId));
    const corner = movePoint(m, 1, P(410, 0));
    expect(corner.ausRaumerkennung?.vonHand).toBe(true);
    expect(markupRow(corner, CAL).formel).toContain('aus Raumerkennung, 2 Öffnungen überbrückt: 88,5 cm und 1,01 m (Lücke bis 1,20 m); Ecken von Hand geändert');
    expect(moveMarkup(m, 5, 5).ausRaumerkennung?.vonHand).toBe(true);
    // a marking drawn by hand gets no origin by moving it
    const plain: Markup = { id: 'm2', seite: 1, art: 'flaeche', punkte: FOUND.punkte, fang: FOUND.fang, bezeichnung: '', notiz: '' };
    expect(movePoint(plain, 0, P(1, 1)).ausRaumerkennung).toBeUndefined();
  });
});

describe('Markierungsdatei Fassung 4: „fromRoomDetection“', () => {
  const m = area(roomParts(FOUND, [true], { luecke: 1.2, aufPapier: false }, () => 'a9'));
  const file = (markups: Markup[]) => writeMarkingFile({ pdf: { name: 'Plan.pdf', pages: 1 }, state: { ...EMPTY_MARKINGS, markups } });

  it('wird geschrieben und genau so gelesen', () => {
    const text = file([m, { ...m, id: 'm2', ausRaumerkennung: { luecke: 24, aufPapier: true, ueberbrueckt: [17.7], bogen: true, vonHand: true }, abzuege: [] }]);
    expect(text).toContain('"fromRoomDetection": {\n        "gap": 1.2,\n        "onPaper": false,\n        "bridged": [\n          0.885,\n          1.01\n        ],\n        "arcs": false\n      }');
    expect(text).toContain('"byHand": true');
    const r = readMarkingFile(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.file.state.markups[0]?.ausRaumerkennung).toEqual(m.ausRaumerkennung);
    expect(r.file.state.markups[1]?.ausRaumerkennung).toEqual({ luecke: 24, aufPapier: true, ueberbrueckt: [17.7], bogen: true, vonHand: true });
    expect(writeMarkingFile(r.file)).toBe(text);
    // a marking drawn by hand writes none
    expect(file([{ ...m, ausRaumerkennung: undefined }])).not.toContain('fromRoomDetection');
  });

  it('wird in einer älteren Datei, an einer anderen Art und in falscher Form abgelehnt', () => {
    const text = file([m]);
    expect(readMarkingFile(text.replace('"version": 4', '"version": 3'))).toEqual({ ok: false, reason: 'Markierung 1: „fromRoomDetection“ gibt es erst ab Fassung 4, die Datei hat Fassung 3.' });
    const other = JSON.parse(text);
    other.markings[0].kind = 'umfang';
    delete other.markings[0].deductions;
    expect(readMarkingFile(JSON.stringify(other))).toEqual({ ok: false, reason: 'Markierung 1: nur eine Fläche kann aus der Raumerkennung stammen.' });
    const bad = JSON.parse(text);
    bad.markings[0].fromRoomDetection.bridged = [0.885, 0];
    expect(readMarkingFile(JSON.stringify(bad))).toEqual({ ok: false, reason: 'Markierung 1, „fromRoomDetection“: „bridged“ ist keine Liste von Breiten über 0.' });
    const paper = JSON.parse(text);
    delete paper.markings[0].fromRoomDetection.onPaper;
    expect(readMarkingFile(JSON.stringify(paper))).toEqual({ ok: false, reason: 'Markierung 1, „fromRoomDetection“: „onPaper“ ist weder ja noch nein.' });
  });
});
