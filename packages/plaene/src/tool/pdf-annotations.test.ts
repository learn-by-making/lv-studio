import { describe, expect, it } from 'vitest';
import type { Calibration } from '../quantities/calibration.js';
import { makeComment, type TextComment } from './comment.js';
import type { MarkingState } from './history.js';
import { type MarkingFile, readMarkingFile, writeMarkingFile } from './marking-file.js';
import type { Markup } from './markup.js';
import { ownAnnotationId, pdfAnnotationDrafts } from './pdf-annotations.js';
import { PDF_DASH, PDF_MARK_COLOUR, PDF_MARKING_DEFAULT } from './pdf-look.js';

/** 1 page unit = 1 cm (fictional). */
const CAL: Calibration = { art: 'massstab', seite: 1, meterJeEinheit: 0.01, massstab: 100, quelle: 'planer', bestaetigt: true, satz: 'Maßstab 1:100 (vom Planer angegeben)' };
const mk = (over: Partial<Markup> & Pick<Markup, 'id' | 'art' | 'punkte'>): Markup => ({ seite: 1, fang: over.punkte.map(() => null), bezeichnung: over.id, notiz: '', ...over });
const state = (markups: Markup[], comments: TextComment[] = [], calibrated = true): MarkingState => ({ markups, calibrations: new Map(calibrated ? [[1, CAL]] : []), comments });
const O = { author: 'JA', day: '2026-12-09' };

describe('pdfAnnotationDrafts: what each marking becomes', () => {
  it('a Länge is a Line; its text says value, Rechenweg, OZ and note; author and day are handed in', () => {
    const m = mk({ id: 'm1', art: 'strecke', punkte: [{ x: 0, y: 0 }, { x: 300, y: 400 }], bezeichnung: 'Sockelleiste Flur', oz: '01.02.0030', raum: '0.21', notiz: 'ohne Türen' });
    const { drafts, markings } = pdfAnnotationDrafts(state([m]), O);
    expect(markings).toBe(1);
    const [d] = drafts;
    expect(d?.subtype).toBe('Line');
    expect(d?.name).toBe('lvstudio:m1');
    expect(d?.author).toBe('JA');
    expect(d?.day).toBe('2026-12-09');
    expect(d?.subject).toBe('Länge');
    // no OZ and no Status (PF), even where an older marking carries them
    expect(d?.contents).toEqual(['Sockelleiste Flur', 'Länge: 5,00 m', expect.stringMatching(/^Rechenweg: Länge über 2 Punkte, Seite 1, Maßstab 1:100/), 'Raum: 0.21', 'ohne Türen']);
    expect(d?.label?.text).toBe('5,00 m');
    expect(d?.stroke.colour).toEqual(PDF_MARKING_DEFAULT);
  });

  it('without a scale the text says „ohne Wert“ and why: never a zero', () => {
    const m = mk({ id: 'm1', art: 'flaeche', punkte: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 250 }] });
    const [d] = pdfAnnotationDrafts(state([m], [], false), O).drafts;
    expect(d?.contents[1]).toMatch(/^Fläche: ohne Wert, .*nicht kalibriert/);
    expect(d?.contents.join(' ')).not.toMatch(/\b0,00\b/);
    expect(d?.label).toBeUndefined();
  });

  it('an area keeps its deductions in its appearance: a hole when deducted, an outline when measured over', () => {
    const m = mk({
      id: 'f',
      art: 'flaeche',
      punkte: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 250 }, { x: 0, y: 250 }],
      abzuege: [
        { id: 'a1', punkte: [{ x: 10, y: 10 }, { x: 50, y: 10 }, { x: 50, y: 50 }], fang: [null, null, null] },
        { id: 'a2', punkte: [{ x: 100, y: 10 }, { x: 150, y: 10 }, { x: 150, y: 50 }], fang: [null, null, null], modus: 'übermessen' },
      ],
    });
    const [d] = pdfAnnotationDrafts(state([m]), O).drafts;
    expect(d?.subtype).toBe('Polygon');
    expect(d?.inner?.map((x) => x.hole)).toEqual([true, false]);
    expect(d?.fill?.opacity).toBeGreaterThan(0);
    expect(d?.contents.find((l) => l.startsWith('Rechenweg'))).toContain('1 Abzug');
  });

  it('a Wandfläche counts: the text says it and the length beside it', () => {
    const m = mk({ id: 'w', art: 'strecke', punkte: [{ x: 0, y: 0 }, { x: 400, y: 0 }], hoehe: 2.5, menge: 'wandflaeche' });
    const [d] = pdfAnnotationDrafts(state([m]), O).drafts;
    expect(d?.contents.slice(1, 2)).toEqual(['Wandfläche: 10,00 m²']);
    expect(d?.contents).toContain('Länge: 4,00 m');
    expect(d?.contents).toContain('Höhe: 2,50 m');
  });

  it('a length that counts with a height says the wall area beside it (PF)', () => {
    const m = mk({ id: 'w', art: 'strecke', punkte: [{ x: 0, y: 0 }, { x: 400, y: 0 }], hoehe: 2.5 });
    const [d] = pdfAnnotationDrafts(state([m]), O).drafts;
    expect(d?.contents.slice(1, 2)).toEqual(['Länge: 4,00 m']);
    expect(d?.contents).toContain('Höhe: 2,50 m');
    expect(d?.contents).toContain('Wandfläche: 10,00 m²');
  });

  it('colour and line by name, from the one table; an old „Frage“ no longer colours (PF)', () => {
    const [a, b] = pdfAnnotationDrafts(state([mk({ id: 'a', art: 'wolke', punkte: [{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 9 }], farbe: 'grau', linie: 'gepunktet' }), mk({ id: 'b', art: 'text', punkte: [{ x: 0, y: 0 }], status: 'Frage' })]), O).drafts;
    expect(a?.stroke).toEqual({ colour: PDF_MARK_COLOUR.grau, width: 1.5, dash: [...PDF_DASH.gepunktet] });
    expect(a?.cloud).toBe(true);
    expect(b?.stroke.colour).toEqual(PDF_MARKING_DEFAULT);
    expect(b?.subtype).toBe('FreeText');
  });

  it('count marks: one Circle each, the later ones grouped with the first; a stamp keeps its own initials and day', () => {
    const { drafts } = pdfAnnotationDrafts(
      state([
        mk({ id: 'z', art: 'zaehlen', punkte: [{ x: 10, y: 10 }, { x: 20, y: 10 }, { x: 30, y: 10 }] }),
        mk({ id: 's', art: 'stempel', punkte: [{ x: 50, y: 50 }], stempel: { wort: 'geprüft', kuerzel: 'MB', datum: '2026-12-01' } }),
      ]),
      O,
    );
    expect(drafts.map((d) => [d.name, d.subtype, d.groupWith])).toEqual([
      ['lvstudio:z', 'Circle', undefined],
      ['lvstudio:z#2', 'Circle', 'lvstudio:z'],
      ['lvstudio:z#3', 'Circle', 'lvstudio:z'],
      ['lvstudio:s', 'Stamp', undefined],
    ]);
    expect(drafts[0]?.contents[1]).toBe('Zählen: 3 St');
    expect(drafts[3]?.author).toBe('MB');
    expect(drafts[3]?.day).toBe('2026-12-01');
    expect(drafts[3]?.text?.lines).toEqual(['GEPRÜFT · MB · 01.12.2026']);
  });

  it('a radius is a Circle around its circle; one that cannot be given stays a PolyLine through its points', () => {
    const r = mk({ id: 'r', art: 'radius', punkte: [{ x: 100, y: 100 }, { x: 200, y: 100 }] });
    const bad = mk({ id: 'd', art: 'durchmesser', punkte: [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }] });
    const [a, b] = pdfAnnotationDrafts(state([r, bad]), O).drafts;
    expect(a?.subtype).toBe('Circle');
    expect(a?.box).toEqual({ x0: 0, y0: 0, x1: 200, y1: 200 });
    expect(a?.label?.text).toBe('r = 1,00 m');
    expect(b?.subtype).toBe('PolyLine');
    expect(b?.contents[1]).toMatch(/^Durchmesser: ohne Wert, .*Geraden/);
  });

  it('a Legende is a FreeText callout from its tip to its box', () => {
    const [d] = pdfAnnotationDrafts(state([mk({ id: 'l', art: 'legende', punkte: [{ x: 5, y: 5 }, { x: 60, y: 60 }], bezeichnung: 'Bodenbelag', notiz: 'Linoleum' })]), O).drafts;
    expect(d?.subtype).toBe('FreeText');
    expect(d?.calloutTip).toEqual({ x: 5, y: 5 });
    expect(d?.points).toEqual([{ x: 60, y: 60 }]);
    expect(d?.text?.lines).toEqual(['Bodenbelag', 'Linoleum']);
  });
});

describe('pdfAnnotationDrafts: comments and replies', () => {
  it('text marks over their rectangles, a note, free text; replies in reply to their comment', () => {
    let cs: TextComment[] = [];
    const add = (n: Parameters<typeof makeComment>[1]) => {
      cs = [...cs, makeComment(cs, n)];
    };
    add({ id: 'k1', art: 'hervorheben', seite: 1, zitat: 'Estrich CT-C25-F4', rechtecke: [{ x0: 10, y0: 10, x1: 90, y1: 22 }], kuerzel: 'JA', datum: '2026-12-08', text: 'Güte prüfen' });
    add({ id: 'k2', art: 'notiz', seite: 1, punkt: { x: 200, y: 200 }, kuerzel: '', datum: '2026-12-08', text: 'Höhe messen' });
    add({ id: 'k3', art: 'text', seite: 1, punkt: { x: 300, y: 300 }, kuerzel: 'JA', datum: '2026-12-08', text: 'entfällt' });
    cs = cs.map((c) => (c.id === 'k1' ? { ...c, status: 'erledigt' as const, antworten: [{ text: 'geprüft', kuerzel: 'MB', datum: '2026-12-09' }] } : c));
    const { drafts, comments } = pdfAnnotationDrafts(state([], cs), O);
    expect(comments).toBe(3);
    expect(drafts.map((d) => [d.name, d.subtype, d.author, d.day])).toEqual([
      ['lvstudio:k1', 'Highlight', 'JA', '2026-12-08'],
      ['lvstudio:k1/antwort-1', 'Text', 'MB', '2026-12-09'],
      ['lvstudio:k2', 'Text', '', '2026-12-08'],
      ['lvstudio:k3', 'FreeText', 'JA', '2026-12-08'],
    ]);
    expect(drafts[0]?.boxes).toEqual([{ x0: 10, y0: 10, x1: 90, y1: 22 }]);
    expect(drafts[0]?.contents).toEqual(['Estrich CT-C25-F4', 'Güte prüfen', '„Estrich CT-C25-F4“', 'Status: erledigt']);
    expect(drafts[1]?.replyTo).toBe('lvstudio:k1');
    expect(drafts[3]?.text?.lines).toEqual(['entfällt']);
  });

  it('knows its own names again', () => {
    expect(ownAnnotationId('lvstudio:m12')).toBe('m12');
    expect(ownAnnotationId('lvstudio:m12#3')).toBe('m12');
    expect(ownAnnotationId('lvstudio:k1/antwort-2')).toBe('k1');
    expect(ownAnnotationId('Bluebeam-123')).toBeNull();
    expect(ownAnnotationId(null)).toBeNull();
  });
});

describe('Markierungsdatei Fassung 4: „fromPdf“ (PW8)', () => {
  it('a marking and a comment taken over from the PDF keep where they came from; an older file with it is refused', () => {
    const c = { ...makeComment([], { id: 'k1', art: 'notiz', seite: 1, punkt: { x: 1, y: 1 }, kuerzel: 'MB', datum: '2026-12-08' }), ausPdf: '14R' };
    const file: MarkingFile = { pdf: { name: 'Plan.pdf', pages: 1 }, state: state([mk({ id: 'm1', art: 'strecke', punkte: [{ x: 0, y: 0 }, { x: 1, y: 0 }], ausPdf: '12R' })], [c]) };
    const text = writeMarkingFile(file);
    const back = readMarkingFile(text);
    expect(back.ok && back.file.state.markups[0]?.ausPdf).toBe('12R');
    expect(back.ok && back.file.state.comments[0]?.ausPdf).toBe('14R');
    const json = JSON.parse(text) as { version: number; markings: Record<string, unknown>[] };
    const old = readMarkingFile(JSON.stringify({ ...json, version: 3, comments: [] }));
    expect(old.ok ? '' : old.reason).toBe('Markierung 1: „fromPdf“ gibt es erst ab Fassung 4, die Datei hat Fassung 3.');
    const empty = readMarkingFile(JSON.stringify({ ...json, comments: [], markings: [{ ...json.markings[0], fromPdf: ' ' }] }));
    expect(empty.ok ? '' : empty.reason).toBe('Markierung 1: „fromPdf“ ist leer.');
  });
});
