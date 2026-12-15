import { describe, expect, it } from 'vitest';
import { makeComment } from './comment.js';
import { EMPTY_MARKINGS, type MarkingState } from './history.js';
import { readMarkingFile, writeMarkingFile } from './marking-file.js';
import { proposeNames, fieldRunsOfPdfJs } from './page-names.js';
import { planMarkings } from './page-plan.js';
import {
  correctWord,
  hasRealText,
  holdsUnreadable,
  isUnsure,
  type PictureReading,
  readableItems,
  type RecognisedPage,
  recognisedFileSize,
  recognisedItems,
  recognisedOf,
  recognisedPage,
  recognitionCounts,
  recognitionRaster,
  RECOGNITION_DPI,
  UNSURE_BELOW,
  withoutRecognised,
  withRecognised,
} from './recognised.js';
import { findTerm } from './redact.js';
import { selectText, textRuns } from './text-select.js';

/** An invented scan of an A4 page read at 300 dpi: pdf.js's view at that scale is [s, 0, 0, -s, 0, 842·s]. */
const S = 300 / 72;
const VIEW = [S, 0, 0, -S, 0, 842 * S];
/** A word at page units (x, top y) of `w` × `h` points, in pixels as the recognition gives it. */
const px = (text: string, x: number, top: number, w: number, h: number, confidence: number, line: number) => ({
  text,
  box: { x0: x * S, y0: (842 - top) * S, x1: (x + w) * S, y1: (842 - top + h) * S },
  confidence,
  line,
});

const READING: PictureReading = {
  words: [
    px('Raumbuch', 50, 800, 80, 12, 96, 0),
    px('Haus', 140, 800, 40, 12, 94, 0),
    px('Grünwiese', 190, 800, 80, 12, 91, 0),
    px('Büro', 50, 780, 40, 12, 95, 1),
    px('15,08', 100, 780, 40, 12, 93, 1),
    px('m?', 150, 780, 20, 12, 41, 1),
    px('—', 180, 780, 10, 12, 30, 1),
    px('Maßstab', 50, 760, 60, 12, 92, 2),
    px('1:50', 120, 760, 30, 12, 90, 2),
  ],
  lines: 3,
  turn: 0,
};

const page = (): RecognisedPage => recognisedPage(1, READING, VIEW, RECOGNITION_DPI, 'Tesseract (Testverfahren)', '2026-12-10') as RecognisedPage;

describe('erkannter Text (PW15): das Modell', () => {
  it('die Pixel eines Worts werden Seiteneinheiten; ein Zeichen ohne Buchstaben und Ziffern fällt weg', () => {
    const p = page();
    expect(p.woerter.map((w) => w.text)).toEqual(['Raumbuch', 'Haus', 'Grünwiese', 'Büro', '15,08', 'm?', 'Maßstab', '1:50']);
    const first = p.woerter[0];
    expect(first?.rechteck.x0).toBeCloseTo(50, 1);
    expect(first?.rechteck.x1).toBeCloseTo(130, 1);
    expect(first?.rechteck.y1).toBeCloseTo(800, 1);
    expect(first?.rechteck.y0).toBeCloseTo(788, 1);
    expect(p).toMatchObject({ seite: 1, zeilen: 3, drehung: 0, dpi: 300, verfahren: 'Tesseract (Testverfahren)', datum: '2026-12-10' });
    expect(recognisedPage(1, READING, [0, 0, 0, 0, 0, 0], 300, 'x', '2026-12-10')).toBeNull();
  });

  it('unsicher heißt: unter der Schwelle und nicht geprüft; die Zählung sagt es', () => {
    const p = page();
    const unsure = p.woerter.filter(isUnsure).map((w) => w.text);
    expect(unsure).toEqual(['m?']);
    expect(UNSURE_BELOW).toBe(60);
    expect(recognitionCounts(p)).toEqual({ words: 8, unsure: 1, checked: 0, turn: 0 });
  });

  it('der lesbare Text einer Seite: echter Text geht vor, erkannter nur ohne ihn, als Läufe mit „erkannt“', () => {
    const p = page();
    const real = [{ str: 'Echter Text', transform: [10, 0, 0, 10, 20, 700], width: 60, height: 10 }];
    expect(readableItems(real, p)).toEqual({ items: real, erkannt: false });
    expect(readableItems([{ str: '  ' }], undefined)).toEqual({ items: [{ str: '  ' }], erkannt: false });
    const r = readableItems([{ str: ' ' }], p);
    expect(r.erkannt).toBe(true);
    expect(r.items.every((i) => i.erkannt === true)).toBe(true);
    expect(hasRealText(r.items)).toBe(true);
    // one baseline per line: the words of a line stand on one line for the selection
    const line1 = recognisedItems(p).filter((i) => ['Büro', '15,08', 'm?'].includes(i.str ?? ''));
    expect(new Set(line1.map((i) => i.transform?.[5])).size).toBe(1);
  });

  it('Suche, Markieren und Zitat lesen den erkannten Text und wissen es', () => {
    const items = recognisedItems(page());
    const finds = findTerm([{ page: 1, items }], 'Grünwiese');
    expect(finds).toHaveLength(1);
    expect(finds[0]?.how).toBe('text');
    // a term across two recognised words
    expect(findTerm([{ page: 1, items }], 'Haus Grünwiese')).toHaveLength(1);
    const runs = textRuns(items);
    expect(runs.every((r) => r.erkannt === true)).toBe(true);
    const sel = selectText(runs, { x: 49, y: 772 }, { x: 175, y: 772 });
    expect(sel?.text).toBe('Büro 15,08 m?');
    expect(sel?.erkannt).toBe(true);
    const c = makeComment([], { id: 'k1', art: 'hervorheben', seite: 1, zitat: sel?.text ?? '', rechtecke: sel?.rects ?? [], kuerzel: 'JA', datum: '2026-12-10', ausErkennung: true });
    expect(c.ausErkennung).toBe(true);
    // a note has no quote: never „aus Erkennung“
    expect(makeComment([], { id: 'k2', art: 'notiz', seite: 1, punkt: { x: 1, y: 1 }, kuerzel: '', datum: '2026-12-10', ausErkennung: true }).ausErkennung).toBeUndefined();
    // real text selects without the flag
    expect(selectText(textRuns([{ str: 'Echt', transform: [10, 0, 0, 10, 0, 0], width: 20, height: 10 }]), { x: 0, y: 2 }, { x: 20, y: 2 })).toEqual({ text: 'Echt', rects: expect.any(Array) });
  });

  it('ein Seitenname aus erkanntem Text sagt es', () => {
    const items = recognisedItems(page());
    const fields = { seite: 1, box: { x0: 0, y0: 0, x1: 595, y1: 842 }, plannummer: { x0: 40, y0: 790, x1: 300, y1: 815 }, titel: { x0: 40, y0: 740, x1: 300, y1: 765 } };
    const rows = proposeNames([{ seite: 1, box: fields.box, runs: fieldRunsOfPdfJs(items), erkannt: true }], fields);
    expect(rows?.[0]).toMatchObject({ plannummer: 'Raumbuch Haus Grünwiese', titel: 'Maßstab 1:50', erkannt: true });
    const plain = proposeNames([{ seite: 1, box: fields.box, runs: fieldRunsOfPdfJs(items) }], fields);
    expect(plain?.[0]?.erkannt).toBeUndefined();
  });

  it('die drei Zeichen, die das Modell nicht kennt', () => {
    expect(holdsUnreadable('88,5 × 213,5')).toBe(true);
    expect(holdsUnreadable('15,08 m²')).toBe(true);
    expect(holdsUnreadable('Pos. 1 · Tür')).toBe(true);
    expect(holdsUnreadable('Büro 15,08 m')).toBe(false);
  });

  it('korrigieren, verwerfen und mit der Seite wandern, im Markierungszustand', () => {
    let s: MarkingState = withRecognised(EMPTY_MARKINGS, page());
    s = withRecognised(s, { ...page(), seite: 3 });
    expect(s.recognised?.map((p) => p.seite)).toEqual([1, 3]);
    const idx = recognisedOf(s, 1)?.woerter.findIndex((w) => w.text === 'm?') as number;
    s = correctWord(s, 1, idx, 'm²');
    const corrected = recognisedOf(s, 1)?.woerter[idx];
    expect(corrected).toMatchObject({ text: 'm²', geprueft: true });
    expect(isUnsure(corrected as never)).toBe(false);
    // an empty text takes the word away
    expect(recognisedOf(correctWord(s, 1, 0, ' '), 1)?.woerter).toHaveLength(7);
    expect(correctWord(s, 1, 99, 'x')).toBe(s);
    // the pages follow a new order of pages as the names do
    const moved = planMarkings([{ doc: 'a', page: 3, turn: 0 }, { doc: 'a', page: 1, turn: 90 }], [{ id: 'a', name: 'Scan.pdf', state: s }], 'Neu.pdf');
    expect(moved.state.recognised?.map((p) => p.seite)).toEqual([1, 2]);
    expect(recognisedOf(moved.state, 2)?.woerter[idx]?.text).toBe('m²');
    expect(withoutRecognised(s, [1]).recognised?.map((p) => p.seite)).toEqual([3]);
    expect(withoutRecognised(s, null).recognised).toBeUndefined();
    expect(withoutRecognised(EMPTY_MARKINGS, null)).toBe(EMPTY_MARKINGS);
  });

  it('das Bild zum Lesen: 300 dpi, ein großes Blatt so begrenzt wie beim Schwärzen', () => {
    expect(recognitionRaster(595.28, 841.89)).toMatchObject({ capped: false, width: Math.ceil(595.28 * S) });
    const a0 = recognitionRaster(2383.94, 3370.39);
    expect(a0.capped).toBe(true);
    expect(a0.dpi).toBeLessThan(145);
  });
});

describe('erkannter Text in der Markierungsdatei (Fassung 4, ohne neue Fassung)', () => {
  const file = (state: MarkingState) => writeMarkingFile({ pdf: { name: 'Scan.pdf', pages: 3 }, state });

  it('hin und zurück: Wörter, geprüft, Drehung, Verfahren; ein Kommentar aus erkanntem Text', () => {
    let s: MarkingState = withRecognised(EMPTY_MARKINGS, { ...page(), drehung: 90 });
    s = correctWord(s, 1, 5, 'm²');
    const c = makeComment([], { id: 'k1', art: 'unterstreichen', seite: 1, zitat: 'Büro 15,08', rechtecke: [{ x0: 50, y0: 768, x1: 140, y1: 782 }], kuerzel: '', datum: '2026-12-10', ausErkennung: true });
    s = { ...s, comments: [c] };
    const text = file(s);
    expect(text).toContain('"recognisedText"');
    expect(text).toContain('"fromRecognition": true');
    const back = readMarkingFile(text);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.file.state.recognised).toEqual(s.recognised);
    expect(back.file.state.comments[0]?.ausErkennung).toBe(true);
    // written again: the same text
    expect(file(back.file.state)).toBe(text);
  });

  it('ohne erkannten Text schreibt die Datei das Feld nicht', () => {
    expect(file(EMPTY_MARKINGS)).not.toContain('recognisedText');
  });

  it('eine ältere Fassung mit dem Feld, ein falsches Wort, zwei Einträge einer Seite: abgelehnt mit einem Satz', () => {
    const json = JSON.parse(file(withRecognised(EMPTY_MARKINGS, page())));
    const old = readMarkingFile(JSON.stringify({ ...json, version: 3 }));
    expect(old).toEqual({ ok: false, reason: 'Die Datei: „recognisedText“ gibt es erst ab Fassung 4, die Datei hat Fassung 3.' });
    const empty = structuredClone(json);
    empty.recognisedText[0].words[0].text = ' ';
    expect(readMarkingFile(JSON.stringify(empty))).toEqual({ ok: false, reason: 'Erkannter Text 1, Wort 1: der Text ist leer.' });
    const twice = { ...json, recognisedText: [json.recognisedText[0], json.recognisedText[0]] };
    expect(readMarkingFile(JSON.stringify(twice))).toEqual({ ok: false, reason: 'Seite 1 hat zweimal erkannten Text.' });
    const turned = structuredClone(json);
    turned.recognisedText[0].turn = 45;
    expect(readMarkingFile(JSON.stringify(turned))).toEqual({ ok: false, reason: 'Erkannter Text 1: die Drehung 45 ist nicht 0, 90, 180 oder 270.' });
    const sure = structuredClone(json);
    sure.recognisedText[0].words[0].confidence = 120;
    expect(readMarkingFile(JSON.stringify(sure)).ok).toBe(false);
  });

  it('die Größe für einen Scan von 50 Seiten mit je 400 Wörtern: rund 1,3 MB', () => {
    const words = Array.from({ length: 400 }, (_, i) => ({ text: 'Wort12', rechteck: { x0: 100.25, y0: 200.5, x1: 150.75, y1: 212.25 }, sicherheit: 91, zeile: Math.floor(i / 10) }));
    const pages = Array.from({ length: 50 }, (_, i): RecognisedPage => ({ seite: i + 1, woerter: words, zeilen: 40, drehung: 0, dpi: 300, verfahren: 'Tesseract', datum: '2026-12-10' }));
    const real = file({ ...EMPTY_MARKINGS, recognised: pages }).length;
    expect(real).toBeGreaterThan(1_000_000);
    expect(real).toBeLessThan(2_000_000);
    expect(Math.abs(recognisedFileSize(pages) - real) / real).toBeLessThan(0.5);
  });
});
