import { textWidth } from '@lv-studio/pdf';
import { describe, expect, it } from 'vitest';
import { exampleMarkingFile } from '../example-plan/example.js';
import type { Calibration } from '../quantities/calibration.js';
import { pageCount, planView } from '../view/content.js';
import type { PlanTextRun } from '../view/types.js';
import type { TextComment } from './comment.js';
import { type Markup, type MarkupRow, markupRow, markupRows } from './markup.js';
import { regionsOf } from './region.js';
import {
  commentBounds,
  commentFilterWords,
  commentReport,
  cropAround,
  markingFilterWords,
  markingReport,
  markingReportEntries,
  markupBounds,
  pictureFrame,
  plainText,
  REPORT_WIDE_ASPECT,
  reportFileName,
  reportPdf,
  reportPictureSize,
  wrapPlain,
} from './report.js';

/** 1 page unit = 1 cm: a fictional page at a declared scale. */
const CAL: Calibration = { art: 'massstab', seite: 1, meterJeEinheit: 0.01, massstab: 100, quelle: 'planer', bestaetigt: true, satz: 'Maßstab 1:100 (vom Planer angegeben)' };
const DAY = '2026-12-09';

const line = (id: string, cm: number, extra: Partial<Markup> = {}): Markup => ({ id, seite: 1, art: 'strecke', punkte: [{ x: 100, y: 100 }, { x: 100 + cm, y: 100 }], fang: [null, null], bezeichnung: 'Sockelleiste', notiz: '', oz: '01.04.0010', status: 'offen', ...extra });

/** A JPEG frame header only (no picture data): enough for the writer, which passes the bytes through. */
function tinyJpeg(width: number, height: number): Uint8Array {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0x12, 0x34, 0xff, 0xd9]);
}

/** Every page of a written PDF read back with the repository's own reader: its text runs. */
async function readBack(bytes: Uint8Array): Promise<PlanTextRun[][]> {
  const n = await pageCount(bytes);
  if (!n.ok) throw new Error(n.fehler);
  const pages: PlanTextRun[][] = [];
  for (let p = 1; p <= n.ergebnis; p += 1) {
    const r = await planView(bytes, p);
    if (!r.ok) throw new Error(r.fehler);
    pages.push(r.ergebnis.texte);
  }
  return pages;
}
const words = (page: readonly PlanTextRun[]) => page.map((t) => t.text);
/** Where a text run ends on its page (F2 is Helvetica-Bold). */
const rightEdge = (t: PlanTextRun) => t.x + textWidth(t.text, t.schrift === 'F2', t.groesse);
const pageWith = (pages: readonly PlanTextRun[][], text: string): number => pages.findIndex((p) => p.some((t) => t.text.includes(text)));

describe('Text in Formen, die die PDF schreiben kann', () => {
  it('Pfeile, Vergleiche, Hochzahlen werden schlicht, Umlaute und ² ³ · × Ø „“ bleiben, nichts fällt still weg', () => {
    expect(plainText('Wand → Flur, Höhe ≥ 2,50 m, 10⁵ Pa, ⌀ 80')).toBe('Wand -> Flur, Höhe >= 2,50 m, 10^5 Pa, Ø 80');
    expect(plainText('Größe 12,5 m² · 3 × 0,8 m³ „Bad“ Ø')).toBe('Größe 12,5 m² · 3 × 0,8 m³ „Bad“ Ø');
    expect(plainText('Böden')).toBe('Böden');
    expect(plainText('Riss 🙂 prüfen')).toBe('Riss ? prüfen');
  });

  it('ein langer Text bricht an Wörtern, ein überlanges Wort wird geteilt, ein Zeilenumbruch bleibt', () => {
    const lines = wrapPlain('Sockelleiste aus Eiche geölt, an allen Wänden des Flurs, ohne Türlaibungen. Zweite Zeile', 120, false, 9);
    expect(lines.length).toBeGreaterThan(2);
    for (const l of lines) expect(textWidth(l, false, 9)).toBeLessThanOrEqual(120);
    expect(wrapPlain('a\nb', 100, false, 9)).toEqual(['a', 'b']);
    const long = wrapPlain('Donaudampfschifffahrtsgesellschaftskapitänsmütze', 60, true, 9);
    expect(long.length).toBeGreaterThan(1);
    expect(long.join('')).toBe('Donaudampfschifffahrtsgesellschaftskapitänsmütze');
  });
});

describe('die Stelle einer Markierung und ihr Bildausschnitt', () => {
  it('der Kasten um Punkte und Abzüge, um den Kreis eines Radius; ein Kommentar um seine Rechtecke oder seinen Punkt', () => {
    expect(markupBounds({ art: 'strecke', punkte: [{ x: 10, y: 50 }, { x: 70, y: 20 }] })).toEqual({ x0: 10, y0: 20, x1: 70, y1: 50 });
    expect(markupBounds({ art: 'radius', punkte: [{ x: 100, y: 100 }, { x: 130, y: 100 }] })).toEqual({ x0: 70, y0: 70, x1: 130, y1: 130 });
    expect(markupBounds({ art: 'text', punkte: [] })).toBeNull();
    const c = { rechtecke: [{ x0: 50, y0: 700, x1: 300, y1: 712 }, { x0: 50, y0: 686, x1: 120, y1: 698 }], punkt: undefined } as Pick<TextComment, 'rechtecke' | 'punkt'>;
    expect(commentBounds(c)).toEqual({ x0: 50, y0: 686, x1: 300, y1: 712 });
    expect(commentBounds({ rechtecke: [], punkt: { x: 5, y: 6 } })).toEqual({ x0: 5, y0: 6, x1: 5, y1: 6 });
  });

  it('der Ausschnitt: mit Rand, mindestens 160 × 120 Punkte, auf der Seite gehalten', () => {
    const page = [0, 0, 595, 842] as const;
    // a point gets its surroundings
    expect(cropAround({ x0: 300, y0: 400, x1: 300, y1: 400 }, page)).toEqual({ x0: 220, y0: 340, x1: 380, y1: 460 });
    // a room 200 × 100: a fifth of its size as margin
    expect(cropAround({ x0: 100, y0: 100, x1: 300, y1: 200 }, page)).toEqual({ x0: 60, y0: 76, x1: 340, y1: 224 });
    // at the page's corner: shifted inside, not cut
    const corner = cropAround({ x0: 0, y0: 0, x1: 10, y1: 10 }, page);
    expect(corner).toEqual({ x0: 0, y0: 0, x1: 160, y1: 120 });
    // larger than the page: the page
    expect(cropAround({ x0: -50, y0: -50, x1: 700, y1: 900 }, page)).toEqual({ x0: 0, y0: 0, x1: 595, y1: 842 });
  });

  it('wo die Stelle im Bild liegt, als Anteile von oben links; die Bildgröße in Pixeln begrenzt', () => {
    expect(pictureFrame({ x0: 0, y0: 0, x1: 200, y1: 100 }, { x0: 50, y0: 25, x1: 150, y1: 75 })).toEqual({ x0: 0.25, y0: 0.25, x1: 0.75, y1: 0.75 });
    expect(pictureFrame({ x0: 0, y0: 0, x1: 100, y1: 100 }, { x0: -20, y0: 90, x1: 50, y1: 130 })).toEqual({ x0: 0, y0: 0.9, x1: 0.5, y1: 1 });
    expect(reportPictureSize(280, 210)).toEqual({ width: 640, height: 480, scale: 640 / 280 });
    expect(reportPictureSize(560, 120).width).toBe(1100);
    // a small place is not blown up beyond 4 pixels per point
    expect(reportPictureSize(100, 75)).toEqual({ width: 400, height: 300, scale: 4 });
    expect(560 / 120).toBeGreaterThan(REPORT_WIDE_ASPECT);
  });
});

describe('Kopf, Filter in Worten, Dateiname', () => {
  it('der Filter mit der Zahl, ein Name, der keine der PDFs überschreibt', () => {
    expect(markingFilterWords(null, 13, 13)).toBe('alle Markierungen (13)');
    expect(markingFilterWords('Boden', 5, 13)).toBe('Ebene „Boden“: 5 von 13 Markierungen');
    expect(markingFilterWords('', 2, 13)).toBe('ohne Ebene: 2 von 13 Markierungen');
    expect(commentFilterWords('alle', 4, 4)).toBe('alle Kommentare (4)');
    expect(commentFilterWords('offen', 3, 7)).toBe('Status „offen“: 3 von 7 Kommentaren');
    expect(reportFileName('Grundriss EG.pdf', 'markierungen')).toBe('Grundriss EG_Bericht_Markierungen.pdf');
    expect(reportFileName('Baubeschreibung.PDF', 'kommentare')).toBe('Baubeschreibung_Bericht_Kommentare.pdf');
  });
});

describe('Bericht der Markierungen', () => {
  const file = exampleMarkingFile();
  const rows = markupRows(file.state.markups, file.state.calibrations, regionsOf(file.state));

  it('je Eintrag Betreff, Wert mit Rechenweg, Höhe und was sie ergibt, Raum, Ebene, Notiz und die eigenen Spalten, keine OZ und kein Status (PF); ohne Wert steht „ohne Wert“ mit Grund', () => {
    const entries = markingReportEntries(rows, file.state.columns ?? []);
    const first = entries[0];
    expect(first?.title).toBe('Linoleum');
    expect(first?.kind).toBe('Fläche · Seite 1');
    const field = (e: typeof first, label: string) => e?.fields.find((f) => f.label === label)?.value;
    expect(field(first, 'Messung')).toMatch(/^Fläche: \d+,\d\d m²$/);
    expect(field(first, 'Rechenweg')).toContain('Abzug');
    expect(field(first, 'OZ')).toBeUndefined();
    expect(field(first, 'Raum')).toBe('0.04');
    expect(field(first, 'Status')).toBeUndefined();
    expect(field(first, 'Notiz')).toContain('Schacht abgezogen');
    // the wall area of m3 says the length it comes from
    expect(field(entries[2], 'Messung')).toMatch(/^Wandfläche: /);
    expect(field(entries[2], 'Gemessen')).toMatch(/^Länge: /);
    expect(field(entries[2], 'Höhe')).toBe('2,75 m');
    // the own column of the example
    expect(field(first, 'Belag')).toBe('Linoleum');
    // a length that counts with a height: the wall area beside it; without a height none
    const wall = markupRow({ ...(file.state.markups[8] as Markup), hoehe: 2.5 }, file.state.calibrations.get(1), regionsOf(file.state));
    const [withHeight] = markingReportEntries([wall]);
    expect(field(withHeight, 'Höhe')).toBe('2,50 m');
    expect(field(withHeight, 'Wandfläche')).toMatch(/^\d+,\d\d m²$/);
    expect(field(entries[8], 'Höhe')).toBeUndefined();
    expect(field(entries[8], 'Wandfläche')).toBeUndefined();
    // m10 reaches over the border of Detail A: no value, with its reason, never 0
    const over = entries[9];
    expect(field(over, 'Messung')).toBe('Länge: ohne Wert');
    expect(over?.fields.find((f) => f.label === 'Messung')?.strong).toBe(true);
    expect(field(over, 'Grund')).toBe(rows[9]?.grund);
    expect(field(over, 'Grund')).not.toBe('');
    // a cloud measures nothing: said so
    expect(field(entries[11], 'Messung')).toBe('Wolke, keine Menge');
  });

  it('das Beispiel als Bericht: Kopf, alle Einträge, die Summen je Betreff, „Seite n von m“; die Seitenzahl stimmt mit dem Gelesenen', async () => {
    const r = markingReport({ fileName: 'Grundriss_EG_Messbeispiel.pdf', day: DAY, filter: markingFilterWords(null, rows.length, rows.length), rows, columns: file.state.columns ?? [] });
    const pages = await readBack(r.bytes);
    expect(pages).toHaveLength(r.pages);
    expect(r.pages).toBeGreaterThanOrEqual(2);
    const first = words(pages[0] as PlanTextRun[]);
    expect(first).toContain('Bericht Markierungen');
    expect(first).toContain('Grundriss_EG_Messbeispiel.pdf');
    expect(first).toContain('09.12.2026');
    expect(first).toContain('alle Markierungen (13)');
    expect(first).toContain('13');
    for (const [i, p] of pages.entries()) expect(words(p)).toContain(`09.12.2026 · Seite ${i + 1} von ${r.pages}`);
    // every entry stands, the one without value as „ohne Wert“ with its reason
    const all = pages.flat().map((t) => t.text);
    for (const e of markingReportEntries(rows)) expect(all, e.number).toContain(e.title);
    for (let i = 1; i <= rows.length; i += 1) expect(all).toContain(String(i));
    expect(all).toContain('Länge: ohne Wert');
    expect(all.join(' ')).toContain((rows[9]?.grund ?? '').split(' ').slice(0, 4).join(' '));
    // the sums at the end, by Betreff, with the count of measurements without value; no OZ, no Status (PF)
    const sumsAt = pageWith(pages, 'Summen je Betreff');
    expect(sumsAt).toBe(pages.length - 1);
    const last = words(pages[sumsAt] as PlanTextRun[]);
    for (const name of ['Linoleum', 'Wandanstrich', 'Sauberlaufmatte', 'Innentür']) expect(last, name).toContain(name);
    expect(all).not.toContain('01.01.0010');
    expect(all).not.toContain('Status');
    // two Sauberlaufmatten, one without value: counted apart
    expect(last.join(' ')).toContain('1 Messung ohne Wert nicht mitgezählt');
    // nothing runs over the right margin
    for (const p of pages) for (const t of p) expect(rightEdge(t), t.text).toBeLessThanOrEqual(540.5);
  });

  it('ein Eintrag ohne Maßstab steht als „ohne Wert“ mit Grund, nie 0; ein Zeichen außerhalb von WinAnsi kommt schlicht in den Bericht', async () => {
    const m = line('x1', 250, { bezeichnung: 'Fuge → Flur ≥ 2 m' });
    const z = markupRow(m, null);
    const r = markingReport({ fileName: 'Plan.pdf', day: DAY, filter: 'alle Markierungen (1)', rows: [z] });
    const all = (await readBack(r.bytes)).flat().map((t) => t.text);
    expect(all).toContain('Fuge -> Flur >= 2 m');
    expect(all).toContain('Länge: ohne Wert');
    expect(all.join(' ')).toContain(z.grund?.split(' ').slice(0, 3).join(' ') ?? '?');
    expect(all.some((t) => /\b0,00 m\b/.test(t))).toBe(false);
    // its group in the sums has no sum either
    expect(all).toContain('keine Summe');
  });

  it('viele Einträge gehen über mehrere Seiten, ein Eintrag bleibt auf einer Seite zusammen, lange Notizen brechen um', async () => {
    const note = (i: number) => `Ende ${i}: ${'Anschluss an die Türzarge sauber ausführen, Fuge elastisch schließen. '.repeat(i % 3 === 0 ? 4 : 1)}Schluss ${i}.`;
    const rows60: MarkupRow[] = Array.from({ length: 60 }, (_, i) => markupRow(line(`l${i}`, 100 + i, { bezeichnung: `Sockelleiste ${i + 1}`, notiz: note(i + 1) }), CAL));
    const r = markingReport({ fileName: 'Plan.pdf', day: DAY, filter: 'alle Markierungen (60)', rows: rows60 });
    const pages = await readBack(r.bytes);
    expect(r.pages).toBe(pages.length);
    expect(r.pages).toBeGreaterThan(5);
    for (let i = 0; i < 60; i += 1) {
      const head = pages.findIndex((p) => p.some((t) => t.text === `Sockelleiste ${i + 1}`));
      const end = pageWith(pages, `Schluss ${i + 1}.`);
      const fields = pages[head]?.filter((t) => t.text === 'Raum').length ?? 0;
      expect(head, `Eintrag ${i + 1}`).toBeGreaterThanOrEqual(0);
      // the head and the last field on the same page
      expect(end, `Eintrag ${i + 1}`).toBe(head);
      expect(fields).toBeGreaterThan(0);
    }
    // a long note is broken into lines within the page
    const lines = pages.flat().filter((t) => t.text.includes('Fuge elastisch'));
    expect(lines.length).toBeGreaterThan(20);
    for (const t of pages.flat()) expect(rightEdge(t), t.text).toBeLessThanOrEqual(540.5);
    for (const [i, p] of pages.entries()) expect(words(p)).toContain(`09.12.2026 · Seite ${i + 1} von ${r.pages}`);
  });

  it('ein Eintrag länger als eine Seite läuft mit „(Fortsetzung)“ weiter', async () => {
    const z = markupRow(line('lang', 100, { bezeichnung: 'Sehr lange Notiz', notiz: 'Wort '.repeat(1500) }), CAL);
    const r = markingReport({ fileName: 'Plan.pdf', day: DAY, filter: 'alle Markierungen (1)', rows: [z] });
    const pages = await readBack(r.bytes);
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.flat().some((t) => t.text === '1   Sehr lange Notiz (Fortsetzung)')).toBe(true);
  });

  it('mit Bildausschnitten: ein Bild je Eintrag, schmale links neben dem Text, breite über ihm; ohne Bild sagt der Eintrag es', async () => {
    const zs = [markupRow(line('a', 100), CAL), markupRow(line('b', 120), CAL), markupRow(line('c', 140), CAL)];
    const pictures = new Map([
      ['a', { jpeg: tinyJpeg(640, 480), frame: { x0: 0.25, y0: 0.4, x1: 0.75, y1: 0.6 } }],
      ['b', { jpeg: tinyJpeg(1100, 240), frame: null }],
    ]);
    const r = markingReport({ fileName: 'Plan.pdf', day: DAY, filter: 'alle Markierungen (3)', rows: zs, pictures });
    const view = await planView(r.bytes, 1);
    if (!view.ok) throw new Error(view.fehler);
    const pics = view.ergebnis.bilder;
    expect(pics).toHaveLength(2);
    // the narrow one at the left margin, 176 points wide; the wide one across the page (484 points)
    expect(pics[0]?.rahmen.minX).toBeCloseTo(56, 1);
    expect((pics[0]?.rahmen.maxX ?? 0) - (pics[0]?.rahmen.minX ?? 0)).toBeCloseTo(176, 1);
    expect((pics[1]?.rahmen.maxX ?? 0) - (pics[1]?.rahmen.minX ?? 0)).toBeCloseTo(484, 1);
    expect(view.ergebnis.texte.map((t) => t.text)).toContain('kein Bildausschnitt');
  });

  it('das Datum kommt herein, nicht aus der Uhr', async () => {
    const r = reportPdf({ title: 'Bericht Markierungen', fileName: 'Plan.pdf', day: '2031-02-03', filter: 'alle Markierungen (0)', entries: [] });
    const first = words((await readBack(r.bytes))[0] as PlanTextRun[]);
    expect(first).toContain('03.02.2031');
    expect(first).toContain('Keine Einträge.');
  });
});

describe('Bericht der Kommentare', () => {
  const comment = (n: number, extra: Partial<TextComment> = {}): TextComment => ({
    id: `k${n}`,
    nummer: n,
    art: 'hervorheben',
    seite: 2,
    zitat: 'Die CM-Messung ist je angefangene 200 m² durchzuführen.',
    rechtecke: [{ x0: 60, y0: 700, x1: 400, y1: 712 }],
    titel: 'CM-Messung je 200 m²',
    text: 'Wer misst? Bitte im LV als eigene Position.',
    kuerzel: 'JA',
    datum: '2026-12-08',
    status: 'offen',
    antworten: [{ text: 'Position 02.03.0040 ergänzt.', kuerzel: 'MK', datum: '2026-12-09' }],
    ...extra,
  });

  it('Nummer, Art und Seite, Zitat, Text, Kürzel, Datum, Status und Antworten; ohne Kürzel ein Strich', async () => {
    const r = commentReport({ fileName: 'Baubeschreibung.pdf', day: DAY, filter: commentFilterWords('alle', 2, 2), comments: [comment(1), comment(2, { art: 'notiz', zitat: '', rechtecke: [], punkt: { x: 80, y: 500 }, titel: 'Notiz 2', kuerzel: '', status: 'erledigt', antworten: [] })] });
    const pages = await readBack(r.bytes);
    expect(r.pages).toBe(1);
    const all = words(pages[0] as PlanTextRun[]);
    expect(all).toContain('Bericht Kommentare');
    expect(all).toContain('alle Kommentare (2)');
    expect(all).toContain('CM-Messung je 200 m²');
    expect(all).toContain('Hervorheben · Seite 2');
    expect(all).toContain('„Die CM-Messung ist je angefangene 200 m² durchzuführen.“');
    expect(all).toContain('08.12.2026');
    expect(all).toContain('MK, 09.12.2026: Position 02.03.0040 ergänzt.');
    expect(all).toContain('Notiz 2');
    expect(all).toContain('erledigt');
    expect(all).toContain('keine');
    expect(all).toContain('–');
    expect(all).toContain('09.12.2026 · Seite 1 von 1');
    // no sums for comments
    expect(all).not.toContain('Summen je Betreff');
  });
});
