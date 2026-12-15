import { describe, expect, it } from 'vitest';
import type { Calibration } from '../quantities/calibration.js';
import type { MarkingState } from './history.js';
import { markupRow } from './markup.js';
import { dayOfPdfDate, foreignToList, othersSentence, readForeign, takeOverForeign } from './pdf-foreign.js';

/**
 * The reader of pdf.js's annotations, on objects shaped as pdf.js's annotation classes fill them (the real
 * round trip through a written PDF is `apps/gemeinsam/src/pages/plan/pdf-out.test.ts`). Fictional authors.
 */
const page1 = [
  { id: '20R', subtype: 'Line', rect: [95, 195, 405, 205], lineCoordinates: [100, 200, 400, 200], contentsObj: { str: 'Länge 12.40 m (Revu, 1:50)' }, titleObj: { str: 'M. Berger' }, modificationDate: "D:20261208101500+01'00'" },
  { id: '21R', subtype: 'Text', rect: [500, 500, 516, 516], contentsObj: { str: 'Bitte prüfen' }, titleObj: { str: 'MB' }, creationDate: 'D:20261207' },
  { id: '22R', subtype: 'Text', rect: [500, 500, 516, 516], contentsObj: { str: 'geprüft' }, titleObj: { str: 'JA' }, inReplyTo: '21R', replyType: 'R', creationDate: 'D:20261209' },
  { id: '23R', subtype: 'Popup', rect: [520, 400, 700, 500] },
  { id: '24R', subtype: 'Link', rect: [0, 0, 10, 10] },
  { id: '25R', subtype: 'Link', rect: [0, 0, 10, 10] },
  { id: '26R', subtype: 'Widget', rect: [0, 0, 10, 10] },
  { id: '27R', subtype: 'Polygon', rect: [0, 0, 120, 120], vertices: new Float32Array([10, 10, 110, 10, 110, 110]), it: 'PolygonCloud', contentsObj: { str: '' } },
  { id: '28R', subtype: 'Highlight', rect: [10, 600, 200, 620], quadPoints: new Float32Array([10, 620, 200, 620, 10, 606, 200, 606]), contentsObj: { str: 'Güte?' }, titleObj: { str: '' } },
  { id: '29R', subtype: 'Circle', rect: [295, 495, 305, 505], contentsObj: { str: 'Zähler' } },
  { id: '30R', subtype: 'Circle', rect: [395, 495, 405, 505], inReplyTo: '29R', replyType: 'Group' },
  { id: '31R', subtype: 'Ink', rect: [0, 0, 50, 50], inkLists: [new Float32Array([0, 0, 10, 10, 20, 0]), new Float32Array([30, 30, 40, 40])] },
];
const CAL: Calibration = { art: 'massstab', seite: 1, meterJeEinheit: 0.01, massstab: 100, quelle: 'planer', bestaetigt: true, satz: 'Maßstab 1:100 (vom Planer angegeben)' };
const EMPTY: MarkingState = { markups: [], calibrations: new Map(), comments: [] };

describe('readForeign: what pdf.js gave, in the tool’s words', () => {
  const read = readForeign([{ page: 1, annotations: page1 }], new Map([['27R', 'lvstudio:m4']]));

  it('reads type, place, text, author and date; a reply under its note; group members and popups not on their own', () => {
    expect(read.items.map((f) => [f.id, f.art])).toEqual([
      ['20R', 'Line'],
      ['21R', 'Text'],
      ['27R', 'Polygon'],
      ['28R', 'Highlight'],
      ['29R', 'Circle'],
      ['31R', 'Ink'],
    ]);
    const line = read.items[0];
    expect(line?.punkte).toEqual([{ x: 100, y: 200 }, { x: 400, y: 200 }]);
    expect(line?.verfasser).toBe('M. Berger');
    expect(line?.datum).toBe('2026-12-08');
    expect(read.items[1]?.antworten).toEqual([{ id: '22R', text: 'geprüft', verfasser: 'JA', datum: '2026-12-09' }]);
    expect(read.items[2]?.wolke).toBe(true);
    expect(read.items[2]?.name).toBe('lvstudio:m4');
    expect(read.items[3]?.rechtecke).toEqual([{ x0: 10, y0: 606, x1: 200, y1: 620 }]);
    expect(read.items[5]?.wege).toHaveLength(2);
  });

  it('names what it does not show, never drops it silently', () => {
    expect(read.others).toEqual([
      { art: 'Link', anzahl: 2 },
      { art: 'Widget', anzahl: 1 },
    ]);
    expect(othersSentence(read)).toBe('3 weitere Anmerkungen (Link, Widget) werden nicht gezeigt.');
    expect(othersSentence({ items: [], others: [{ art: 'Caret', anzahl: 1 }] })).toBe('Eine weitere Anmerkung (Caret) wird nicht gezeigt.');
    expect(othersSentence({ items: [], others: [] })).toBeNull();
  });

  it('a PDF date as a day', () => {
    expect(dayOfPdfDate("D:20261208101500+01'00'")).toBe('2026-12-08');
    expect(dayOfPdfDate('D:2026')).toBe('2026-01-01');
    expect(dayOfPdfDate('gestern')).toBe('');
    expect(dayOfPdfDate(null)).toBe('');
  });

  it('lists per window; not what the tool wrote while its marking is open, not what was taken over', () => {
    expect(foreignToList(read, EMPTY, 'kommentare').map((f) => f.id)).toEqual(['21R', '28R']);
    expect(foreignToList(read, EMPTY, 'markierungen').map((f) => f.id)).toEqual(['20R', '27R', '29R', '31R']);
    const own = { ...EMPTY, markups: [{ id: 'm4', seite: 1, art: 'wolke' as const, punkte: [], fang: [], bezeichnung: '', notiz: '' }] };
    expect(foreignToList(read, own, 'markierungen').map((f) => f.id)).toEqual(['20R', '29R', '31R']);
    const taken = { ...EMPTY, markups: [{ id: 'x', seite: 1, art: 'strecke' as const, punkte: [], fang: [], bezeichnung: '', notiz: '', ausPdf: '20R' }] };
    expect(foreignToList(read, taken, 'markierungen').map((f) => f.id)).toEqual(['27R', '29R', '31R']);
  });
});

describe('takeOverForeign: an own marking or comment', () => {
  const read = readForeign([{ page: 1, annotations: page1 }]);
  const byId = (id: string) => read.items.find((f) => f.id === id) ?? (null as never);

  it('a foreign Line becomes a Länge measured on OUR scale; its own value stays only in the note', () => {
    const t = takeOverForeign(byId('20R'), EMPTY, 'm9', '2026-12-09');
    expect(t.kind).toBe('markierung');
    if (t.kind !== 'markierung') return;
    expect(t.markup).toMatchObject({ id: 'm9', art: 'strecke', seite: 1, ausPdf: '20R', bezeichnung: 'Länge 1' });
    expect(t.markup.notiz).toBe('Aus der PDF übernommen (Linie, M. Berger, 08.12.2026): Länge 12.40 m (Revu, 1:50)');
    expect(markupRow(t.markup, CAL).wert).toBeCloseTo(3, 9);
    // no calibration of ours: no value, never the foreign 12.40 m
    const none = markupRow(t.markup, null);
    expect(none.wert).toBeNull();
    expect(none.grund).toContain('nicht kalibriert');
  });

  it('a note with its reply becomes an own note with the reply; the foreign author and day stay', () => {
    const t = takeOverForeign(byId('21R'), EMPTY, 'k9', '2026-12-09');
    expect(t.kind === 'kommentar' && t.comment).toMatchObject({ id: 'k9', art: 'notiz', nummer: 1, kuerzel: 'MB', datum: '2026-12-07', text: 'Bitte prüfen', ausPdf: '21R', antworten: [{ text: 'geprüft', kuerzel: 'JA', datum: '2026-12-09' }] });
  });

  it('a highlight keeps its rectangles; a cloud stays a cloud; a circle becomes an area of 24 corners, said in the note; ink its first stroke, said', () => {
    const h = takeOverForeign(byId('28R'), EMPTY, 'k1', '2026-12-09');
    expect(h.kind === 'kommentar' && h.comment.rechtecke).toEqual([{ x0: 10, y0: 606, x1: 200, y1: 620 }]);
    expect(h.kind === 'kommentar' && h.comment.datum).toBe('2026-12-09');
    const w = takeOverForeign(byId('27R'), EMPTY, 'm1', '2026-12-09');
    expect(w.kind === 'markierung' && w.markup.art).toBe('wolke');
    const c = takeOverForeign(byId('29R'), EMPTY, 'm2', '2026-12-09');
    expect(c.kind === 'markierung' && c.markup.punkte).toHaveLength(24);
    expect(c.kind === 'markierung' && c.markup.notiz).toContain('24 Ecken');
    const i = takeOverForeign(byId('31R'), EMPTY, 'm3', '2026-12-09');
    expect(i.kind === 'markierung' && i.markup.art).toBe('polylinie');
    expect(i.kind === 'markierung' && i.markup.notiz).toContain('Nur der erste von 2 Strichen');
  });
});
