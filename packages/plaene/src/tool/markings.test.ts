import { describe, expect, it } from 'vitest';
import type { Calibration } from '../quantities/calibration.js';
import { markupAt, moveMarkup, movePoint, pointAt, touches } from './edit.js';
import { canRedo, canUndo, changeMarkup, EMPTY_MARKINGS, isUnsaved, markSaved, type MarkingState, record, redo, removeMarkup, startHistory, undo, withCalibration, withMarkups } from './history.js';
import { type MarkingFile, markingFileMismatch, markingFileName, readMarkingFile, writeMarkingFile } from './marking-file.js';
import { angleDegrees, isQuantityKind, kindLine, type Markup, markupRow, markupRows, markupSums, markupsCsv, rowValueText, stampLine } from './markup.js';

/** 1 page unit = 1 cm: a fictional page at a declared scale (no vector model needed for the arithmetic). */
const CAL: Calibration = { art: 'massstab', seite: 1, meterJeEinheit: 0.01, massstab: 100, quelle: 'planer', bestaetigt: true, satz: 'Maßstab 1:100 (vom Planer angegeben)' };
const cals = new Map([[1, CAL]]);

const mk = (over: Partial<Markup> & Pick<Markup, 'id' | 'art' | 'punkte'>): Markup => ({ seite: 1, fang: over.punkte.map(() => null), bezeichnung: over.id, notiz: '', ...over });

/** A 4 m × 2,5 m room as a rectangle (page units in cm). */
const room = mk({ id: 'f1', art: 'flaeche', form: 'rechteck', punkte: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 250 }, { x: 0, y: 250 }], ebene: 'Bodenbelag' });

describe('Markierungen: Arten und Werte', () => {
  it('Fläche: Menge, Umfang und Eckpunkte; ohne Kalibrierung fehlen Menge und Umfang, nie 0', () => {
    const z = markupRow(room, CAL);
    expect(z.wert).toBeCloseTo(10, 9);
    expect(z.umfang).toBeCloseTo(13, 9);
    expect(z.eckpunkte).toBe(4);
    expect(z.ebene).toBe('Bodenbelag');
    expect(z.status).toBe('offen');
    expect(rowValueText(z)).toBe('10,00 m²');
    const without = markupRow(room, null);
    expect(without.wert).toBeNull();
    expect(without.umfang).toBeNull();
    expect(without.eckpunkte).toBe(4);
    expect(without.grund).toContain('nicht kalibriert');
    expect(rowValueText(without)).toBeNull();
  });

  it('Länge über zwei Punkte, Polylinie über mehrere; beide ohne Maßstab ohne Menge', () => {
    const l = markupRow(mk({ id: 'l', art: 'strecke', punkte: [{ x: 0, y: 0 }, { x: 300, y: 400 }] }), CAL);
    expect(l.wert).toBeCloseTo(5, 9);
    expect(l.formel).toContain('Länge über 2 Punkte');
    const p = markupRow(mk({ id: 'p', art: 'polylinie', punkte: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }] }), CAL);
    expect(p.wert).toBeCloseTo(2, 9);
    expect(p.einheit).toBe('m');
    expect(markupRow(mk({ id: 'p', art: 'polylinie', punkte: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }), undefined).wert).toBeNull();
  });

  it('Winkel in Grad aus drei Punkten, ohne Maßstab; mit zu wenig Punkten sagt er warum', () => {
    expect(angleDegrees({ x: 10, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 5 })).toBeCloseTo(90, 9);
    const w = markupRow(mk({ id: 'w', art: 'winkel', punkte: [{ x: 10, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 10 }] }), null);
    expect(w.wert).toBeCloseTo(45, 9);
    expect(rowValueText(w)).toBe('45,0°');
    const short = markupRow(mk({ id: 'w2', art: 'winkel', punkte: [{ x: 10, y: 0 }, { x: 0, y: 0 }] }), null);
    expect(short.wert).toBeNull();
    expect(short.grund).toContain('drei Punkte');
  });

  it('Text, Wolke, Legende und Stempel haben keine Menge und zählen in keiner Summe', () => {
    for (const art of ['text', 'wolke', 'legende', 'stempel'] as const) {
      const z = markupRow(mk({ id: art, art, punkte: [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 0 }] }), CAL);
      expect(z.wert).toBeNull();
      expect(z.grund).toBeNull();
      expect(z.einheit).toBe('');
      expect(isQuantityKind(art)).toBe(false);
    }
    expect(isQuantityKind('winkel')).toBe(false);
    const sums = markupSums(markupRows([room, mk({ id: 'c', art: 'wolke', bezeichnung: 'f1', punkte: [{ x: 0, y: 0 }] })], cals));
    expect(sums).toEqual([{ bezeichnung: 'f1', einheit: 'm²', summe: 10, zeilen: 1, ohneWert: 0 }]);
  });

  it('Typzeile und Stempelzeile in Worten', () => {
    expect(kindLine(room)).toBe('Fläche · Rechteck');
    expect(kindLine({ ...room, form: 'polygon' })).toBe('Fläche · Polygon');
    const s = { wort: 'geprüft' as const, kuerzel: 'JA', datum: '2026-12-08' };
    expect(kindLine(mk({ id: 's', art: 'stempel', punkte: [{ x: 0, y: 0 }], stempel: s }))).toBe('Stempel · geprüft');
    expect(stampLine(s)).toBe('GEPRÜFT · JA · 08.12.2026');
    expect(stampLine({ ...s, kuerzel: ' ' })).toBe('GEPRÜFT · 08.12.2026');
  });

  it('die CSV trägt die Ebene, aber keinen Status und keine OZ (PF), auch wo eine ältere Markierung sie hat', () => {
    const csv = markupsCsv(markupRows([{ ...room, status: 'geprüft', oz: '01.02.0010' }], cals)).split('\r\n');
    expect(csv[0]).toMatch(/^﻿Nr\.;Seite;Art;Bezeichnung;Raum;Ebene;Anzahl;/);
    expect(csv[0]).not.toContain('Status');
    expect(csv[0]).not.toContain('OZ');
    expect(csv[1]).toContain(';Bodenbelag;1;');
    expect(csv[1]).not.toContain('geprüft');
    expect(csv[1]).not.toContain('01.02.0010');
    // Nr., Seite and Anzahl are whole numbers; only the quantity carries decimals
    expect(csv[1]).toMatch(/^1;1;Fläche;/);
    expect(csv[1]).toMatch(/;Bodenbelag;1;[\d.]+,\d{3};m²;/);
  });
});

describe('Markierungen finden und ändern', () => {
  const line = mk({ id: 'l', art: 'strecke', punkte: [{ x: 0, y: 0 }, { x: 100, y: 0 }] });
  const text = mk({ id: 't', art: 'text', punkte: [{ x: 500, y: 500 }] });

  it('trifft eine Linie nah daran, eine Fläche auch innen, den obersten zuerst und nur auf ihrer Seite', () => {
    expect(touches(line, { x: 50, y: 3 }, 4)).toBe(true);
    expect(touches(line, { x: 50, y: 9 }, 4)).toBe(false);
    expect(touches(room, { x: 200, y: 100 }, 1)).toBe(true);
    expect(markupAt([room, line], 1, { x: 50, y: 1 }, 4)).toBe('l');
    expect(markupAt([room, line], 2, { x: 50, y: 1 }, 4)).toBeNull();
    expect(markupAt([text], 1, { x: 505, y: 505 }, 4)).toBe('t');
    expect(markupAt([text], 1, { x: 600, y: 600 }, 4)).toBeNull();
  });

  it('greift den nächsten Eckpunkt; ein verschobener Punkt ist nicht mehr gefangen, ein Rechteck wird Polygon', () => {
    const snapped: Markup = { ...room, fang: ['endpunkt', 'endpunkt', 'endpunkt', 'endpunkt'] };
    expect(pointAt(snapped, { x: 398, y: 249 }, 5)).toBe(2);
    expect(pointAt(snapped, { x: 200, y: 125 }, 5)).toBeNull();
    const moved = movePoint(snapped, 2, { x: 500, y: 250 });
    expect(moved.punkte[2]).toEqual({ x: 500, y: 250 });
    expect(moved.fang).toEqual(['endpunkt', 'endpunkt', null, 'endpunkt']);
    expect(moved.form).toBe('polygon');
    expect(snapped.punkte[2]).toEqual({ x: 400, y: 250 });
    expect(moveMarkup(line, 10, 5).punkte).toEqual([{ x: 10, y: 5 }, { x: 110, y: 5 }]);
  });
});

describe('Rückgängig und Wiederholen', () => {
  const one: MarkingState = withMarkups(EMPTY_MARKINGS, [room]);

  it('geht Schritt für Schritt zurück und wieder vor; ein neuer Schritt verwirft das Vorwärts', () => {
    let h = startHistory();
    expect(canUndo(h)).toBe(false);
    h = record(h, one);
    h = record(h, withCalibration(h.present, 1, CAL));
    h = record(h, removeMarkup(h.present, 'f1'));
    expect(h.present.markups).toHaveLength(0);
    h = undo(h);
    expect(h.present.markups).toHaveLength(1);
    expect(h.present.calibrations.get(1)).toBe(CAL);
    h = undo(h);
    expect(h.present.calibrations.size).toBe(0);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.present.calibrations.size).toBe(1);
    h = record(h, changeMarkup(h.present, 'f1', (m) => ({ ...m, status: 'Frage' })));
    expect(canRedo(h)).toBe(false);
    expect(h.present.markups[0]?.status).toBe('Frage');
    expect(one.markups[0]?.status).toBeUndefined();
  });

  it('Tippen in einem Feld ist ein Schritt; gespeichert ist, was zuletzt geschrieben wurde', () => {
    let h = record(startHistory(), one);
    expect(isUnsaved(h)).toBe(true);
    h = markSaved(h);
    expect(isUnsaved(h)).toBe(false);
    for (const word of ['C', 'Ca', 'Caf', 'Café']) h = record(h, changeMarkup(h.present, 'f1', (m) => ({ ...m, bezeichnung: word })), 'f1:bezeichnung');
    expect(h.past).toHaveLength(2);
    expect(isUnsaved(h)).toBe(true);
    h = undo(h);
    expect(h.present.markups[0]?.bezeichnung).toBe('f1');
    expect(isUnsaved(h)).toBe(false);
    expect(record(h, h.present)).toBe(h);
  });
});

describe('Markierungsdatei', () => {
  const stamp = mk({ id: 's', art: 'stempel', punkte: [{ x: 1, y: 2 }], stempel: { wort: 'Frage', kuerzel: 'JA', datum: '2026-12-08' }, status: 'Frage' });
  const count = mk({ id: 'z', art: 'zaehlen', punkte: [{ x: 1, y: 1 }, { x: 2, y: 2 }], fang: [null, 'endpunkt'], symbol: '×', oz: '1.05.0060', raum: '0.08' });
  const file: MarkingFile = {
    pdf: { name: 'Grundriss EG.pdf', pages: 4 },
    state: { markups: [room, stamp, count], calibrations: new Map([[1, { ...CAL, art: 'zwei-punkte', punkte: [{ x: 0, y: 0 }, { x: 500, y: 0 }], strecke: 5 }]]), comments: [] },
  };

  it('schreibt und liest ohne Verlust (Hin und zurück)', () => {
    const text = writeMarkingFile(file);
    expect(JSON.parse(text)).toMatchObject({ format: 'lvstudio-markierungen', version: 4, pdf: { name: 'Grundriss EG.pdf', pages: 4 } });
    const r = readMarkingFile(text);
    if (!r.ok) throw new Error(r.reason);
    expect(r.file.pdf).toEqual(file.pdf);
    // a Status other than „offen“ and an OZ come back as they were (PF: kept, unseen); „offen“ is no field
    expect(r.file.state.markups).toEqual([room, stamp, count]);
    expect([...r.file.state.calibrations.entries()]).toEqual([...file.state.calibrations.entries()]);
    expect(r.file.state.comments).toEqual([]);
    expect(writeMarkingFile(r.file)).toBe(writeMarkingFile({ ...file, state: r.file.state }));
    expect(markingFileName('Grundriss EG.pdf')).toBe('Grundriss EG.markierungen.json');
  });

  it('weist ab, was es nicht kennt, mit einem Satz und ohne zu werfen', () => {
    const base = JSON.parse(writeMarkingFile(file)) as Record<string, unknown>;
    const as = (o: unknown) => readMarkingFile(JSON.stringify(o));
    const reason = (o: unknown) => {
      const r = as(o);
      return r.ok ? '' : r.reason;
    };
    expect(readMarkingFile('{kein json').ok).toBe(false);
    expect(reason({ ...base, version: 5 })).toBe('Die Markierungsdatei hat die Fassung 5; dieses Programm liest die Fassungen 1 bis 4.');
    expect(reason({ ...base, format: 'lvstudio-projekt' })).toContain('keine Markierungsdatei');
    expect(reason(null)).toContain('kein Eintrag');
    const markings = base.markings as Record<string, unknown>[];
    expect(reason({ ...base, markings: [{ ...markings[0], kind: 'kreis' }] })).toContain('„kreis“ ist als kind unbekannt');
    expect(reason({ ...base, markings: [{ ...markings[0], points: [[1, 'x']] }] })).toContain('ist nicht [x, y]');
    expect(reason({ ...base, markings: [{ ...markings[0], points: [[1, 2]] }] })).toContain('„snap“ passt nicht');
    expect(reason({ ...base, markings: [markings[0], markings[0]] })).toContain('zweimal');
    expect(reason({ ...base, markings: [{ ...markings[1], stamp: undefined }] })).toContain('Stempel ohne Inhalt');
    expect(reason({ ...base, calibrations: [{ page: 1, kind: 'massstab', metresPerUnit: 0, scale: 100, source: 'planer', confirmed: true, sentence: '' }] })).toContain('nicht größer als 0');
    expect(reason({ ...base, comments: 'x' })).toContain('„comments“');
  });

  it('sagt, wenn die Datei zu einer anderen PDF gehört', () => {
    expect(markingFileMismatch(file, 'Grundriss EG.pdf', 4)).toEqual([]);
    const other = markingFileMismatch({ ...file, state: { ...file.state, markups: [{ ...room, seite: 4 }] } }, 'Grundriss OG.pdf', 3);
    expect(other).toEqual([
      'Die Markierungen gehören zu „Grundriss EG.pdf“, geöffnet ist „Grundriss OG.pdf“.',
      'Die Datei kennt 4 Seiten, diese PDF hat 3.',
      'Eine Markierung liegt auf Seiten, die diese PDF nicht hat; sie bleiben erhalten, werden aber nicht gezeigt.',
    ]);
  });
});
