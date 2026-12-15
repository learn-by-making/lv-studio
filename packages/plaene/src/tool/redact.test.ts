import {
  BYTE_CHECK_MIN_CHARS as WRITER_MIN,
  containsTerm as writerContains,
  DRAWN_TEXT_OPTIONS as WRITER_DRAWN_OPTIONS,
  drawnTextOf as writerDrawn,
  foldText as writerFold,
  MIN_TERM_CHARS as WRITER_MIN_TERM,
  PDFJS_OPS as WRITER_OPS,
  rectCovered as writerCovered,
  tidyTerm as writerTidy,
  uncoveredHits as writerUncovered,
} from '@lv-studio/pdf-aendern';
import { describe, expect, it } from 'vitest';
import type { TextComment } from './comment.js';
import { EMPTY_MARKINGS, type MarkingState } from './history.js';
import { readMarkingFile, writeMarkingFile } from './marking-file.js';
import type { Markup } from './markup.js';
import {
  addRedactions,
  annotationHits,
  areaWords,
  BYTE_CHECK_MIN_CHARS,
  barsForPage,
  barsOn,
  containsTerm,
  DRAWN_BEYOND_RUNS,
  DRAWN_TEXT_OPTIONS,
  drawnTextOf,
  extraRedacted,
  foldText,
  keptElsewhereOf,
  MIN_TERM_CHARS,
  NEUTRAL_PDF_NAME,
  padRect,
  PDFJS_OPS,
  redactedPagesOf,
  termTooShort,
  textsOf,
  tidyTerm,
  untouchedRemovedOf,
  blackenPixels,
  choiceDropped,
  itemBox,
  pixelBoxes,
  rasterFor,
  REDACTION_DPI,
  REDACTION_MAX_PIXELS,
  REDACTION_PAD,
  type RedactionFactsIn,
  type RedactionMark,
  redactedMarkings,
  redactedPdfName,
  findTerm,
  imageKey,
  marksOfFinds,
  readingOrder,
  rectCovered,
  redactionPlan,
  redactionSummary,
  redactionTerms,
  takeOverKey,
  termOccurrences,
  uncoveredHits,
  removeRedaction,
  removeRedactionTerm,
  termBoxes,
  textsUnder,
} from './redact.js';

/* Schwärzen (PW12), the pure part. Fictional names and places only. */

/** A pdf.js text item: a horizontal run at (x, y), `size` high, `width` wide. */
const item = (str: string, x: number, y: number, width: number, size = 10) => ({ str, transform: [size, 0, 0, size, x, y], width, height: size });

/** Every case of the matching: [text, term, found?]. Fictional names only. */
const MATCHING: [string, string, boolean][] = [
  ['Bauherr: Erika Mustermann', 'mustermann', true],
  ['Bauherr: Erika  Mustermann', 'Erika Mustermann', true],
  ['ErikaMustermann', 'erika mustermann', true],
  // case, ß and ẞ
  ['MUSTERMANN', 'Mustermann', true],
  ['MÜLLERSTRASSE 5', 'Müllerstraße', true],
  ['HAUPTSTRASSE 17', 'Hauptstraße 17', true],
  ['Hauptstraẞe 17', 'Hauptstrasse 17', true],
  // compatibility forms: ligatures, superscripts, full-width letters
  ['Grundﬂäche 12 m²', 'Grundfläche', true],
  ['Fischer', 'ﬁscher', true],
  ['\uFF2D\uFF55\uFF53\uFF54\uFF45\uFF52', 'Muster', true],
  // umlauts: composed, combining, a spacing diaeresis drawn as a glyph of its own (before or after the letter), dropped
  ['Müller', 'Müller', true],
  ['Mu\u0308ller', 'Müller', true],
  ['Mu\u00A8ller', 'Müller', true],
  ['Mu \u00A8 ller', 'Müller', true],
  ['M\u00A8uller', 'Müller', true],
  ['Muller', 'Müller', true],
  ['Ångström', 'Angstrom', true],
  ['Mu\u02C6ller', 'Muller', true],
  ['Ren\u00B4e', 'René', true],
  ['Ren\u0060e', 'René', true],
  ['Jos\u02DCe', 'José', true],
  // white space of any kind, soft hyphens, zero-width and invisible characters, hyphens, kerning splits
  ['Erika\u00A0Mustermann', 'Erika Mustermann', true],
  ['Erika\u2009Mustermann', 'Erika Mustermann', true],
  ['Erika\u202FMustermann', 'Erika Mustermann', true],
  ['Muster\u00ADmann', 'Mustermann', true],
  ['Muster\u200Bmann', 'Mustermann', true],
  ['Muster\u2060mann', 'Mustermann', true],
  ['Muster\uFEFFmann', 'Mustermann', true],
  ['Muster-\nmann', 'Mustermann', true],
  ['M u s t e r m a n n', 'Mustermann', true],
  ['0171 2345678', '0171/2345678', true],
  ['KD 0815', 'KD-0815', true],
  // letters whose lower case is one-way, folded both ways: Turkish i, long s, final sigma, signs, titlecase digraphs
  ['A. YILDIZ', 'Yıldız', true],
  ['A. Yıldız', 'YILDIZ', true],
  ['İSTANBUL', 'istanbul', true],
  ['Kadıköy', 'KADIKÖY', true],
  ['İstanbul', 'istanbul', true],
  ['Maſsſtab', 'Massstab', true],
  ['ΟΔΟΣ', 'οδοσ', true],
  ['οδος', 'ΟΔΟΣ', true],
  ['Kelvin', 'kelvin', true],
  ['Ångström', 'angstrom', true],
  ['GROẞ', 'gross', true],
  ['ǅemal', 'Dzemal', true],
  ['ǄEMAL', 'dzemal', true],
  ['ǆemal', 'DŽEMAL', true],
  // letters with a stroke as their base letter, ligature letters as two
  ['Søren', 'Soren', true],
  ['Łódź', 'Lodz', true],
  ['Đorđe', 'Djorde', false],
  ['Đorđe', 'Dorde', true],
  ['Ærøskøbing', 'Aeroskobing', true],
  ['Œuvre', 'oeuvre', true],
  // fullwidth and superscript digits
  ['Ｍｕｓｔｅｒｍａｎｎ', 'Mustermann', true],
  ['Tel. 0171²³', '017123', true],
  // what it does not find: a letter of another script that only looks the same
  ['Мustermann', 'Mustermann', false],
  // what it does not find
  ['Mueller', 'Müller', false],
  ['Schnitt A-A', 'Ansicht', false],
  ['Raum 0.21', '', false],
  ['Raum 0.21', '   ', false],
  ['Raum 0.21', '--', false],
  // the false hits accepted: letters of neighbouring words, spellings that differ only in diacritics or ß/ss
  ['Ski mit Stock', 'Kim', true],
  ['Masse', 'Maße', true],
];

describe('the matching of a term is the same here and in the writer’s gate and self-check (pdf-aendern)', () => {
  it('finds a term regardless of case, ß, compatibility forms, diacritics (spacing too), white space, hyphens and invisible characters', () => {
    for (const [text, term, found] of MATCHING) expect(containsTerm(text, term), `${JSON.stringify(text)} / ${term}`).toBe(found);
  });

  it('agrees with pdf-aendern on every case, on folding, tidying and the limits', () => {
    for (const [text, term] of MATCHING) {
      expect(containsTerm(text, term), `${JSON.stringify(text)} / ${term}`).toBe(writerContains(text, term));
      expect(foldText(text)).toBe(writerFold(text));
      expect(tidyTerm(term)).toBe(writerTidy(term));
    }
    expect(BYTE_CHECK_MIN_CHARS).toBe(WRITER_MIN);
    expect(MIN_TERM_CHARS).toBe(WRITER_MIN_TERM);
  });

  it('folding a text is folding it character by character (so a hit knows its runs)', () => {
    for (const [text] of MATCHING) expect([...text].map(foldText).join('')).toBe(foldText(text));
  });

  it('a term needs three letters or digits', () => {
    expect(termTooShort('EG')).toBe(true);
    expect(termTooShort(' 1 2 ')).toBe(true);
    expect(termTooShort('Kim')).toBe(false);
    expect(termTooShort('0.21')).toBe(false);
  });

  it('reads the drawn text of an operator list the same as pdf-aendern: page and annotations apart, nested lists, glyphs’ unicode', () => {
    const g = (s: string) => [...s].map((unicode) => ({ unicode }));
    const list = {
      fnArray: [PDFJS_OPS.showText, 1, PDFJS_OPS.beginAnnotation, PDFJS_OPS.showText, PDFJS_OPS.endAnnotation, 2, PDFJS_OPS.showText],
      argsArray: [[[...g('Bauherr '), -120, ...g('Erika')]], null, ['7R', [100, 100, 400, 140], [1, 0, 0, 1, 0, 0], [1, 0, 0, 1, 0, 0], false], [g('Kundin Mustermann')], null, [['TilingPattern', null, { fnArray: [PDFJS_OPS.showText], argsArray: [[g('Muster im Muster')]] }]], [g(' Mustermann')]],
    };
    const d = drawnTextOf(list);
    expect(d).toEqual({ content: 'Bauherr ErikaMuster im Muster Mustermann', annotations: [{ id: '7R', rect: [100, 100, 400, 140], text: 'Kundin Mustermann' }] });
    expect(writerDrawn(list)).toEqual(d);
    expect(PDFJS_OPS).toEqual(WRITER_OPS);
    expect(DRAWN_TEXT_OPTIONS).toEqual(WRITER_DRAWN_OPTIONS);
  });
});

describe('where text stands', () => {
  it('a run’s box reaches below the baseline and above its height; a turned run is boxed as it is turned', () => {
    expect(itemBox(item('Erika', 100, 500, 30))).toEqual({ x0: 100, y0: 496.5, x1: 130, y1: 511 });
    // turned by 90° (vertical text on a plan): it runs up from (100, 500)
    const up = itemBox({ str: 'Achse A', transform: [0, 10, -10, 0, 100, 500], width: 40, height: 10 });
    expect(up?.x0).toBeCloseTo(89, 6);
    expect(up?.x1).toBeCloseTo(103.5, 6);
    expect([up?.y0, up?.y1]).toEqual([500, 540]);
    expect(itemBox(item('  ', 0, 0, 10))).toBeNull();
  });

  it('a term is found regardless of case, white space and across two runs; each run it touches is boxed once', () => {
    const items = [item('Bauherr:', 60, 700, 45), item('Erika', 110, 700, 30), item('Mustermann,', 145, 700, 60), item('Raum 0.21', 60, 600, 50)];
    expect(termBoxes(items, 'mustermann')).toEqual([itemBox(items[2] as never)]);
    expect(termBoxes(items, 'Erika Mustermann')).toEqual([itemBox(items[1] as never), itemBox(items[2] as never)]);
    expect(termBoxes(items, 'ERIKAMUSTERMANN')).toHaveLength(2);
    expect(termBoxes(items, 'Musterweg')).toEqual([]);
    expect(termBoxes(items, '   ')).toEqual([]);
    // two hits in one run: one box
    expect(termBoxes([item('Muster und Muster', 0, 0, 80)], 'Muster')).toHaveLength(1);
    // pdf.js hands out text in compatibility form: a ligature in the term matches its letters
    expect(termBoxes([item('Grundﬂäche', 0, 0, 50)], 'Grundfläche')).toHaveLength(1);
  });

  it('an annotation whose words hold the term is a hit: its rectangle (a note, a free text, a field’s value)', () => {
    const annotations = [
      { subtype: 'Text', rect: [400, 700, 420, 720], contentsObj: { str: 'Rückruf bei Frau Mustermann' } },
      { subtype: 'Widget', rect: [300, 300, 520, 320], fieldValue: 'Erika MUSTERMANN' },
      { subtype: 'Link', rect: [0, 0, 10, 10] },
      { subtype: 'Text', rect: 'kaputt', contentsObj: { str: 'Mustermann' } },
    ];
    expect(annotationHits(annotations, 'mustermann')).toEqual([
      { x0: 400, y0: 700, x1: 420, y1: 720 },
      { x0: 300, y0: 300, x1: 520, y1: 320 },
    ]);
    expect(annotationHits(annotations, 'Musterweg')).toEqual([]);
  });

  it('the texts under the bars are the whole runs the bars touch', () => {
    const items = [item('Bauherr: Erika Mustermann', 60, 700, 140), item('Raum 0.21 Flur', 60, 600, 70)];
    expect(textsUnder(items, [{ x0: 100, y0: 698, x1: 120, y1: 705 }])).toEqual(['Bauherr: Erika Mustermann']);
    expect(textsUnder(items, [{ x0: 300, y0: 300, x1: 310, y1: 310 }])).toEqual([]);
  });
});

describe('the marks in the marking state, with undo', () => {
  const area: RedactionMark = { id: 's1', seite: 1, rechteck: { x0: 50, y0: 690, x1: 210, y1: 715 } };
  const hit: RedactionMark = { id: 's2', seite: 2, rechteck: { x0: 60, y0: 495, x1: 200, y1: 511 }, begriff: 'Mustermann' };

  it('added, removed one by one or by their term; none left, no field', () => {
    const s = addRedactions(EMPTY_MARKINGS, [area, hit]);
    expect(redactionTerms(s.redactions ?? [])).toEqual(['Mustermann']);
    expect(removeRedactionTerm(s, 'Mustermann').redactions).toEqual([area]);
    expect('redactions' in removeRedaction(removeRedactionTerm(s, 'Mustermann'), 's1')).toBe(false);
    // the bars reach `REDACTION_PAD` beyond each mark
    expect(barsOn([area], 1)).toEqual([{ x0: 50 - REDACTION_PAD, y0: 690 - REDACTION_PAD, x1: 210 + REDACTION_PAD, y1: 715 + REDACTION_PAD }]);
  });

  it('the marking file (version 4, `redactions`) keeps the rectangles, never a term; a file of version 3 with them is refused', () => {
    const s = addRedactions(EMPTY_MARKINGS, [area, hit]);
    const text = writeMarkingFile({ pdf: { name: 'Plan.pdf', pages: 2 }, state: s });
    expect(text).not.toContain('Mustermann');
    const back = readMarkingFile(text);
    if (!back.ok) throw new Error(back.reason);
    expect(back.file.state.redactions).toEqual([area, { ...hit, begriff: undefined }].map(({ begriff: _, ...m }) => m));
    const v3 = text.replace('"version": 4', '"version": 3');
    expect(readMarkingFile(v3)).toEqual({ ok: false, reason: 'Die Datei: „redactions“ gibt es erst ab Fassung 4, die Datei hat Fassung 3.' });
    const withTerm = text.replace('"id": "s2",', '"id": "s2", "term": "x",');
    expect(readMarkingFile(withTerm)).toEqual({ ok: false, reason: 'Schwärzung 2: ein Suchbegriff wird nie in der Datei gespeichert.' });
    const flat = text.replace(/"rect": \[\s*60,\s*495,\s*200,\s*511\s*\]/, '"rect": [60, 495, 60.5, 511]');
    expect(readMarkingFile(flat)).toEqual({ ok: false, reason: 'Schwärzung 2 hat keine Fläche.' });
  });
});

describe('the picture', () => {
  it('200 dpi; a large sheet gets fewer, and says so', () => {
    const a4 = rasterFor(595.28, 841.89);
    expect(a4).toMatchObject({ dpi: REDACTION_DPI, capped: false, width: Math.ceil(595.28 * (200 / 72)), height: Math.ceil(841.89 * (200 / 72)) });
    const a0 = rasterFor(2383.94, 3370.39);
    expect(a0.capped).toBe(true);
    expect(a0.dpi).toBeGreaterThan(140);
    expect(a0.dpi).toBeLessThan(145);
    expect(a0.width * a0.height).toBeLessThanOrEqual(REDACTION_MAX_PIXELS * 1.001);
  });

  it('the bars become pixel boxes through the view, rounded outward by a pixel more; the pixels are black where the area was', () => {
    // a page of 100 × 50 pt at 2 px per pt, unturned: pdf.js's view is [2, 0, 0, -2, 0, 100]
    const t = [2, 0, 0, -2, 0, 100];
    const boxes = pixelBoxes([{ x0: 10, y0: 20, x1: 20.2, y1: 30 }], t, 200, 100);
    expect(boxes).toEqual([{ x: 19, y: 39, w: 23, h: 22 }]);
    const w = 200;
    const h = 100;
    const data = new Uint8ClampedArray(w * h * 4).fill(255);
    expect(blackenPixels(data, w, h, boxes)).toBe(23 * 22);
    const at = (x: number, y: number) => Array.from(data.slice((y * w + x) * 4, (y * w + x) * 4 + 4));
    // inside the area (page 15, 25 → pixel 30, 50): black and opaque; outside: as it was
    expect(at(30, 50)).toEqual([0, 0, 0, 255]);
    expect(at(19, 39)).toEqual([0, 0, 0, 255]);
    expect(at(41, 60)).toEqual([0, 0, 0, 255]);
    expect(at(18, 50)).toEqual([255, 255, 255, 255]);
    expect(at(42, 50)).toEqual([255, 255, 255, 255]);
    // a page turned by 90°: the same area lands where the turn puts it
    const turned = pixelBoxes([{ x0: 10, y0: 20, x1: 20, y1: 30 }], [0, 2, 2, 0, 0, 0], 100, 200);
    expect(turned).toEqual([{ x: 39, y: 19, w: 22, h: 22 }]);
    // outside the picture: nothing
    expect(pixelBoxes([{ x0: 500, y0: 500, x1: 510, y1: 510 }], t, 200, 100)).toEqual([]);
  });
});

/** The facts a fictional PDF gives: three pages, an outline, labels, information. */
const FACTS: RedactionFactsIn = {
  pages: [{ annotations: 3 }, { annotations: 0 }, { annotations: 1 }],
  outline: [
    { index: 0, title: 'Grundriss EG', page: 0, depth: 0 },
    { index: 1, title: 'Unterlagen Mustermann', page: 1, depth: 0 },
    { index: 2, title: 'Bauherr: Erika Mustermann', page: 0, depth: 1 },
  ],
  labels: ['A-101', 'Mustermann', '3'],
  info: [
    { key: 'Title', value: 'Wohnhaus (erfunden)' },
    { key: 'Author', value: 'Erika Mustermann' },
  ],
  xmp: true,
  documentParts: ['AcroForm', 'Metadata'],
};

const TEXTS = [
  { page: 1, items: [item('Grundriss EG', 60, 780, 100), item('Bauherr: Erika Mustermann', 60, 700, 140), item('EG', 300, 300, 12)] },
  { page: 2, items: [item('Grundriss EG', 60, 780, 100)] },
  { page: 3, items: [] },
];

describe('before saving: what the planner is told and asked', () => {
  it('an area: its texts; a page not marked that shows one of them is redacted as well unless the planner keeps it; the choices, the information', () => {
    const marks: RedactionMark[] = [{ id: 's1', seite: 1, rechteck: { x0: 55, y0: 690, x1: 210, y1: 790 } }];
    const s = redactionSummary({ marks, texts: TEXTS, facts: FACTS, state: EMPTY_MARKINGS });
    expect(s.marked).toEqual([1]);
    expect(s.areaTexts).toEqual(['Grundriss EG', 'Bauherr: Erika Mustermann']);
    // „Grundriss EG“ stands on page 2 too (first version: it stayed there, said only)
    expect(s.extra).toEqual([{ page: 2, key: 'seite:2', found: [{ text: 'Grundriss EG', how: 'text' }], bars: [padRect(itemBox(TEXTS[1]?.items[0] as never) as never, REDACTION_PAD)], choosable: true }]);
    expect(s.pages).toEqual([1, 2]);
    expect(redactedPagesOf(s, {})).toEqual([1, 2]);
    expect(barsForPage(s, marks, 2)).toEqual(s.extra[0]?.bars);
    // kept knowingly: page 2 stays, and the writer and the check are told
    expect(redactedPagesOf(s, { 'seite:2': true })).toEqual([1]);
    expect(keptElsewhereOf(s, { 'seite:2': true })).toEqual([{ text: 'Grundriss EG', page: 2 }]);
    expect(keptElsewhereOf(s, {})).toEqual([]);
    expect(s.annotations).toBe(3);
    // the bookmark that holds an area's line goes and cannot be kept; one that shares a word of it („Mustermann“) is
    // proposed to go, as is the page label „Mustermann“; the others are the planner's choice
    expect(s.choices.map((c) => [c.key, c.holds, c.word ?? null, c.dropFirst])).toEqual([
      ['lesezeichen:0', 'Grundriss EG', null, true],
      ['lesezeichen:1', null, 'Mustermann', true],
      ['lesezeichen:2', 'Bauherr: Erika Mustermann', null, true],
      ['seitenname:0', null, null, false],
      ['seitenname:1', null, 'Mustermann', true],
    ]);
    expect(choiceDropped(s.choices[1] as never, { 'lesezeichen:1': true })).toBe(false);
    expect(choiceDropped(s.choices[2] as never, { 'lesezeichen:2': true })).toBe(true);
    expect(s.info).toBeNull();
    expect(s.xmp).toBe(true);
  });

  it('a term: every bookmark, label and information entry that holds it is named; a page without text is named; a term’s page is never kept', () => {
    const marks: RedactionMark[] = [
      { id: 's1', seite: 1, rechteck: { x0: 60, y0: 695, x1: 200, y1: 711 }, begriff: 'Mustermann' },
      { id: 's2', seite: 3, rechteck: { x0: 0, y0: 0, x1: 100, y1: 100 } },
    ];
    // page 2 draws the term in an annotation's appearance, and its structure holds it (pdf-aendern's scan)
    const drawn = [{ page: 2, drawn: { content: 'Grundriss EG', annotations: [{ id: '9R', rect: [10, 10, 50, 20], text: 'Stempel Mustermann' }] } }];
    const s = redactionSummary({ marks, texts: TEXTS, facts: FACTS, state: EMPTY_MARKINGS, drawn, scan: [{ page: 2, text: 'Mustermann', where: 'als Text' }] });
    expect(s.terms).toEqual(['Mustermann']);
    expect(s.choices.filter((c) => c.holds).map((c) => c.key)).toEqual(['lesezeichen:1', 'lesezeichen:2', 'seitenname:1']);
    expect(s.info).toEqual({ key: 'Author', holds: 'Mustermann' });
    expect(s.withoutText).toEqual([3]);
    expect(s.extra).toEqual([{ page: 2, key: 'seite:2', found: [{ text: 'Mustermann', how: 'anmerkung' }], bars: [], choosable: false }]);
    expect(extraRedacted(s.extra[0] as never, { 'seite:2': true })).toBe(true);
    expect(redactedPagesOf(s, { 'seite:2': true })).toEqual([1, 2, 3]);
  });

  it('text drawn where no text run shows it, and a place that cannot be read: hits without a place, the pages blackened as a whole', () => {
    const marks: RedactionMark[] = [{ id: 's1', seite: 1, rechteck: { x0: 60, y0: 695, x1: 200, y1: 711 }, begriff: 'Mustermann' }];
    const drawn = [{ page: 3, drawn: { content: 'Bauherr Mustermann', annotations: [] } }];
    const s = redactionSummary({ marks, texts: TEXTS, facts: FACTS, state: EMPTY_MARKINGS, drawn, scan: [{ page: 2, text: '', where: 'ein Datenstrom, der sich nicht lesen lässt (Filter JBIG2Decode)' }] });
    expect(s.extra.map((e) => [e.page, e.found, e.bars, e.choosable])).toEqual([
      [2, [{ text: '', how: 'ohne-ort', where: 'ein Datenstrom, der sich nicht lesen lässt (Filter JBIG2Decode)' }], [], false],
      [3, [{ text: 'Mustermann', how: 'ohne-ort', where: DRAWN_BEYOND_RUNS }], [], false],
    ]);
    expect(redactionPlan(s, marks, {}).map((p) => [p.page, p.whole])).toEqual([
      [1, false],
      [2, true],
      [3, true],
    ]);
  });

  it('a short text of an area („EG“) is not looked for on other pages, and counted', () => {
    const marks: RedactionMark[] = [{ id: 's1', seite: 1, rechteck: { x0: 295, y0: 295, x1: 320, y1: 315 } }];
    const s = redactionSummary({ marks, texts: TEXTS, facts: FACTS, state: EMPTY_MARKINGS });
    expect(s.areaTexts).toEqual(['EG']);
    expect(s.shortAreaTexts).toBe(1);
    expect(s.forbidden).toEqual([]);
    expect(s.extra).toEqual([]);
  });

  it('what leaves the pages kept unchanged: attachments by name, media, actions, page data (not of the pages redacted)', () => {
    const extras = (attachments: string[], media: number, actions: number, pageData: string[]) => ({ attachments, media, actions, pageData });
    const facts: RedactionFactsIn = { ...FACTS, pages: [{ annotations: 3, extras: extras(['a.pdf'], 0, 0, []) }, { annotations: 0, extras: extras(['Vertrag.pdf', 'Liste.xlsx'], 1, 2, ['PieceInfo']) }, { annotations: 1, extras: extras([], 0, 0, []) }] };
    const s = redactionSummary({ marks: [{ id: 's1', seite: 1, rechteck: { x0: 0, y0: 0, x1: 10, y1: 10 } }], texts: TEXTS, facts, state: EMPTY_MARKINGS });
    expect(untouchedRemovedOf(s, {})).toEqual({ attachments: ['Vertrag.pdf', 'Liste.xlsx'], media: 1, actions: 2, pageData: 1 });
  });

  it('page names of the marking file: one read from a field under a bar is proposed to go', () => {
    const state: MarkingState = {
      ...EMPTY_MARKINGS,
      nameFields: { seite: 1, box: { x0: 0, y0: 0, x1: 595, y1: 842 }, plannummer: { x0: 400, y0: 40, x1: 560, y1: 60 }, titel: { x0: 400, y0: 70, x1: 560, y1: 90 } },
      pageNames: [
        { seite: 1, name: 'A-101 Grundriss EG', plannummer: 'A-101', titel: 'Grundriss EG' },
        { seite: 2, name: 'A-102 Grundriss OG' },
      ],
    };
    const marks: RedactionMark[] = [{ id: 's1', seite: 1, rechteck: { x0: 395, y0: 35, x1: 565, y1: 95 } }];
    const s = redactionSummary({ marks, texts: TEXTS, facts: { ...FACTS, outline: [], labels: null }, state }, () => ({ x0: 0, y0: 0, x1: 595, y1: 842 }));
    expect(s.choices.map((c) => [c.key, c.dropFirst])).toEqual([
      ['name:1', true],
      ['name:2', false],
    ]);
  });

  it('the new file’s name: neutral when the open PDF’s name holds a term, an area’s text or a word of it', () => {
    const area: RedactionMark[] = [{ id: 's1', seite: 1, rechteck: { x0: 55, y0: 690, x1: 210, y1: 715 } }];
    const term: RedactionMark[] = [{ id: 's2', seite: 1, rechteck: { x0: 55, y0: 690, x1: 210, y1: 715 }, begriff: 'Mustermann' }];
    const sum = (marks: RedactionMark[], name: string) => redactionSummary({ marks, texts: TEXTS, facts: FACTS, state: EMPTY_MARKINGS, name }).outName;
    expect(sum(term, 'Mustermann_Grundriss.pdf')).toEqual({ name: NEUTRAL_PDF_NAME, holds: 'Mustermann' });
    expect(sum(area, 'Haus Mustermann.pdf')).toEqual({ name: NEUTRAL_PDF_NAME, holds: 'Mustermann' });
    expect(sum(area, 'Grundriss EG.pdf')).toEqual({ name: 'Grundriss EG_geschwaerzt.pdf', holds: null });
    expect(redactedPdfName('MUSTERMANN-plan.PDF', ['Mustermann'])).toBe('Dokument_geschwaerzt.pdf');
  });
});

const markup = (over: Partial<Markup>): Markup => ({ id: 'm1', seite: 1, art: 'strecke', punkte: [{ x: 10, y: 10 }, { x: 100, y: 10 }], fang: [null, null], bezeichnung: '', notiz: '', ...over });
const comment = (over: Partial<TextComment>): TextComment => ({ id: 'k1', nummer: 1, art: 'hervorheben', seite: 1, zitat: '', rechtecke: [], titel: '', text: '', kuerzel: 'JA', datum: '2026-12-09', status: 'offen', antworten: [], ...over });

describe('the marking file of the redacted PDF', () => {
  it('drops a quote under a bar, a note pinned there, a word marking placed there and anything naming a term; measurements stay', () => {
    const state: MarkingState = {
      ...EMPTY_MARKINGS,
      markups: [
        markup({ id: 'mess', bezeichnung: 'Wand Flur' }),
        markup({ id: 'text', art: 'text', punkte: [{ x: 120, y: 700 }], fang: [null], bezeichnung: 'hier' }),
        markup({ id: 'nennt', seite: 3, notiz: 'Frau Mustermann fragen' }),
        markup({ id: 'pdf', ausPdf: '12R' }),
      ],
      comments: [
        comment({ id: 'zitat', zitat: 'Erika Mustermann', rechtecke: [{ x0: 100, y0: 695, x1: 200, y1: 711 }] }),
        comment({ id: 'pin', nummer: 2, art: 'notiz', punkt: { x: 150, y: 700 } }),
        comment({ id: 'anders', nummer: 3, seite: 2, art: 'notiz', punkt: { x: 150, y: 700 }, text: 'Rückruf', ausPdf: '14R' }),
        comment({ id: 'antwort', nummer: 4, seite: 3, art: 'notiz', punkt: { x: 1, y: 1 }, antworten: [{ text: 'erledigt, Mustermann informiert', kuerzel: 'JA', datum: '2026-12-09' }] }),
      ],
      pageNames: [{ seite: 1, name: 'A-101' }, { seite: 2, name: 'Haus Mustermann' }, { seite: 3, name: 'A-301' }],
      redactions: [
        { id: 's1', seite: 1, rechteck: { x0: 100, y0: 690, x1: 210, y1: 715 } },
        { id: 's2', seite: 2, rechteck: { x0: 0, y0: 0, x1: 1, y1: 1 }, begriff: 'Mustermann' },
      ],
    };
    const out = redactedMarkings(state, state.redactions ?? [], [3]);
    expect(out.state.markups.map((m) => m.id)).toEqual(['mess', 'pdf']);
    expect(out.state.markups.find((m) => m.id === 'pdf')?.ausPdf).toBeUndefined();
    expect(out.state.comments.map((c) => c.id)).toEqual(['anders']);
    expect(out.state.comments[0]?.ausPdf).toBeUndefined();
    expect(out.state.pageNames).toEqual([{ seite: 1, name: 'A-101' }]);
    expect(out.state.redactions).toBeUndefined();
    expect(out.dropped).toMatchObject({ comments: 3, markups: 2, pageNames: 2 });
    // nothing of the term in the file of the new PDF
    expect(writeMarkingFile({ pdf: { name: 'x', pages: 3 }, state: out.state })).not.toMatch(/mustermann/i);
  });

  /** Every text field of the marking file, each holding `t` once (the reviewer's file, every field). */
  const everyField = (t: string): MarkingState => ({
    markups: [
      markup({ id: 'm1', bezeichnung: `Wohnung ${t}` }),
      markup({ id: 'm2', notiz: `Rücksprache ${t}` }),
      markup({ id: 'm3', werte: { c2: `Mieter ${t}` } }),
      markup({ id: 'm4', werkzeug: { id: 'w1', name: `Werkzeug ${t}` } as never }),
      markup({ id: 'm5', oz: `01.${t}` }),
      markup({ id: 'm6', raum: `Raum ${t}` }),
      markup({ id: 'm7', ebene: `Ebene ${t}` }),
      markup({ id: 'm8', art: 'stempel', punkte: [{ x: 500, y: 500 }], fang: [null], stempel: { kuerzel: t } as never }),
      markup({ id: 'm9', abzuege: [{ id: 'a1', punkte: [], bezeichnung: `Abzug ${t}` }] as never }),
      markup({ id: 'ok', bezeichnung: 'Wand Flur' }),
    ],
    calibrations: new Map([[2, { satz: `Maßstab nach ${t}` } as never]]),
    comments: [
      comment({ id: 'k1', titel: `Frau ${t}` }),
      comment({ id: 'k2', nummer: 2, text: `Anruf ${t}` }),
      comment({ id: 'k3', nummer: 3, kuerzel: t }),
      comment({ id: 'k4', nummer: 4, antworten: [{ text: 'ok', kuerzel: t, datum: '2026-12-09' }] }),
      comment({ id: 'k5', nummer: 5, zitat: `Zitat ${t}`, seite: 2 }),
      comment({ id: 'ok', nummer: 6, text: 'Rückruf' }),
    ],
    columns: [
      { id: 'c1', name: 'Mieter', art: 'text', einheit: `je ${t}` } as never,
      { id: 'c2', name: `Spalte ${t}`, art: 'text' } as never,
      { id: 'c3', name: 'Wahl', art: 'auswahl', optionen: ['a', t] } as never,
    ],
    regions: [{ id: 'r1', seite: 1, name: `Bereich ${t}`, rechteck: { x0: 0, y0: 0, x1: 10, y1: 10 } }],
    comparisons: [{ id: 'v1', seite: 1, dokument: `Plan_${t}.pdf`, andereSeite: 1, offen: 'beide', ausrichtung: { a: 1, b: 0, e: 0, f: 0 }, wie: 'auto' } as never],
    pageNames: [{ seite: 1, name: `A-101 Haus ${t}` }, { seite: 2, name: 'A-102' }],
  });

  it('an area’s text in any field of any entry: dropped (first version: an area filtered nothing, a column’s unit was never read)', () => {
    const area: RedactionMark[] = [{ id: 'x', seite: 1, rechteck: { x0: 100, y0: 690, x1: 300, y1: 715 } }];
    const state = everyField('Erika Mustermann');
    const out = redactedMarkings(state, area, [], { areaTexts: ['Erika Mustermann'] });
    expect(out.state.markups.map((m) => m.id)).toEqual(['ok']);
    expect(out.state.comments.map((c) => c.id)).toEqual(['ok']);
    expect(out.state.columns).toBeUndefined();
    expect(out.state.regions).toBeUndefined();
    expect(out.state.comparisons).toBeUndefined();
    expect(out.state.calibrations.size).toBe(0);
    expect(out.state.pageNames).toEqual([{ seite: 2, name: 'A-102' }]);
    expect(writeMarkingFile({ pdf: { name: 'x', pages: 2 }, state: out.state })).not.toMatch(/mustermann/i);
    // a term the same, in every field
    const byTerm = redactedMarkings(state, [{ ...(area[0] as RedactionMark), begriff: 'Mustermann' }], []);
    expect(writeMarkingFile({ pdf: { name: 'x', pages: 2 }, state: byTerm.state })).not.toMatch(/mustermann/i);
  });

  it('an entry that shares a word of an area’s text (4 characters or more) is proposed to go; the planner may keep it', () => {
    const area: RedactionMark[] = [{ id: 'x', seite: 1, rechteck: { x0: 55, y0: 690, x1: 210, y1: 715 } }];
    const state = everyField('Mustermann');
    // the area held „Bauherr: Erika Mustermann“; the entries hold only „Mustermann“, one of its words
    expect(areaWords(['Bauherr: Erika Mustermann', 'EG 12'])).toEqual(['Bauherr', 'Erika', 'Mustermann']);
    const s = redactionSummary({ marks: area, texts: TEXTS, facts: { ...FACTS, outline: [], labels: null }, state });
    const proposed = s.choices.filter((c) => c.kind === 'eintrag');
    // 9 markings, 5 comments, 3 columns, a region, a comparison, a scale
    expect(proposed.length).toBe(20);
    expect(proposed.every((c) => c.dropFirst && c.word === 'Mustermann' && c.holds === null)).toBe(true);
    expect(s.choices.find((c) => c.key === 'name:1')).toMatchObject({ word: 'Mustermann', dropFirst: true });
    const all = redactedMarkings(state, area, [1], { areaTexts: s.areaTexts, keep: {} });
    expect(writeMarkingFile({ pdf: { name: 'x', pages: 2 }, state: all.state })).not.toMatch(/mustermann/i);
    // kept by the planner: that entry stays
    const keepOne = redactedMarkings(state, area, [1], { areaTexts: s.areaTexts, keep: { 'eintrag:markierung:m1': true } });
    expect(keepOne.state.markups.map((m) => m.id)).toEqual(['m1', 'ok']);
  });

  it('every text of an entry is read, the tool’s own words are not', () => {
    expect(textsOf(markup({ id: 'xyz', bezeichnung: 'a', werte: { c: 'b' }, farbe: 'rot' as never }))).toEqual(['a', '', 'b']);
  });

  it('a hit without a place for a bar is never written into the marking file', () => {
    const marks: RedactionMark[] = [
      { id: 's1', seite: 1, rechteck: { x0: 0, y0: 0, x1: 10, y1: 10 }, begriff: 'Mustermann' },
      { id: 's2', seite: 2, rechteck: { x0: 0, y0: 0, x1: 595, y1: 842 }, begriff: 'Mustermann', ort: 'ohne-ort' },
    ];
    expect(barsOn(marks, 2)).toEqual([]);
    const back = readMarkingFile(writeMarkingFile({ pdf: { name: 'x', pages: 2 }, state: { ...EMPTY_MARKINGS, redactions: marks } }));
    if (!back.ok) throw new Error(back.reason);
    expect(back.file.state.redactions?.map((m) => m.id)).toEqual(['s1']);
  });

  it('proposes the name „…_geschwaerzt.pdf“', () => {
    expect(redactedPdfName('Grundriss EG.pdf')).toBe('Grundriss EG_geschwaerzt.pdf');
  });
});

describe('the one search: the same sources and matching as the redaction', () => {
  const pages = [
    // a name over two runs with a hyphen at the line's end, and a note naming her
    { page: 1, items: [item('Bauherr: Erika MUSTER-', 60, 700, 120), item('MANN, Musterstadt', 60, 686, 100)], annotations: [{ id: '5R', subtype: 'Text', rect: [400, 700, 420, 720], contentsObj: { str: 'Rückfrage an Frau Mustermann' } }], drawn: { content: 'Bauherr: Erika MUSTER-MANN, Musterstadt', annotations: [] }, box: { x0: 0, y0: 0, x1: 595, y1: 842 } },
    // drawn twice (a pattern repeats it), one run
    { page: 2, items: [item('Kundin Mustermann', 60, 700, 90)], annotations: [], drawn: { content: 'Kundin MustermannKundin Mustermann', annotations: [] }, box: { x0: 0, y0: 0, x1: 595, y1: 842 } },
    // only in a stamp's appearance
    { page: 3, items: [item('Schnitt A-A', 60, 700, 60)], annotations: [], drawn: { content: 'Schnitt A-A', annotations: [{ id: '9R', rect: [10, 10, 50, 20], text: 'Stempel MUSTERMANN' }] }, box: { x0: 0, y0: 0, x1: 595, y1: 842 } },
    // drawn only (no run), and nowhere at all on page 5
    { page: 4, items: [], annotations: [], drawn: { content: 'Mustermann', annotations: [] }, box: { x0: 0, y0: 0, x1: 595, y1: 842 } },
    { page: 5, items: [item('Grundriss EG', 60, 700, 60)], annotations: [], drawn: { content: 'Grundriss EG', annotations: [] }, box: { x0: 0, y0: 0, x1: 595, y1: 842 } },
  ];

  it('finds across runs and a hyphen, in a note, in an appearance, and what the page draws beyond its runs; each said how', () => {
    expect(findTerm(pages, 'Erika Mustermann').map((f) => [f.page, f.how, f.items])).toEqual([[1, 'text', [0, 1]]]);
    expect(findTerm(pages, 'Mustermann').map((f) => [f.page, f.how])).toEqual([
      [1, 'text'],
      [1, 'anmerkung'],
      [2, 'text'],
      [2, 'ohne-ort'],
      [3, 'anmerkung'],
      [4, 'ohne-ort'],
    ]);
    const note = findTerm(pages, 'Mustermann')[1];
    expect(note?.rect).toEqual({ x0: 400, y0: 700, x1: 420, y1: 720 });
    expect(note?.snippet).toBe('Rückfrage an Frau Mustermann');
    expect(findTerm(pages, '--')).toEqual([]);
    expect(findTerm(pages, 'Musterweg')).toEqual([]);
  });

  it('marks what it finds: each run once, each annotation by its rectangle, a hit without a place by the page’s box (`ohne-ort`)', () => {
    let n = 0;
    const marks = marksOfFinds(pages, findTerm(pages, 'Mustermann'), 'Mustermann', () => `m${n++}`);
    // on page 1 the hit spans both runs („MUSTER-“, „MANN“): both are barred
    expect(marks.map((m) => [m.seite, m.ort ?? 'text'])).toEqual([
      [1, 'text'],
      [1, 'text'],
      [1, 'anmerkung'],
      [2, 'text'],
      [2, 'ohne-ort'],
      [3, 'anmerkung'],
      [4, 'ohne-ort'],
    ]);
    expect(marks.every((m) => m.begriff === 'Mustermann')).toBe(true);
    expect(marks.find((m) => m.seite === 4)?.rechteck).toEqual({ x0: 0, y0: 0, x1: 595, y1: 842 });
    // an ohne-ort mark has no bar and is never written into a marking file
    expect(barsOn(marks, 4)).toEqual([]);
  });

  it('reads the runs in reading order by their place too: a name drawn glyph by glyph, last letter first, is found', () => {
    const glyphs = [...'Mustermann'].map((ch, i) => item(ch, 200 + i * 8, 700, 7)).reverse();
    expect(readingOrder(glyphs)).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
    expect(termOccurrences(glyphs, 'Mustermann')).toEqual([[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]]);
    expect(termBoxes(glyphs, 'Mustermann')).toHaveLength(10);
    // lines from top to bottom, a baseline within half a line's height on the same line
    expect(readingOrder([item('unten', 60, 600, 30), item('rechts', 200, 701, 30), item('links', 60, 700, 30)])).toEqual([2, 1, 0]);
  });
});

describe('the rule of the pictures: every hit covered, or the page blackened as a whole', () => {
  const FACTS2: RedactionFactsIn = { pages: [{ annotations: 0 }, { annotations: 0 }], outline: [], labels: null, info: [], xmp: false, documentParts: [] };
  const texts = [
    { page: 1, items: [item('Lageplan Haus 3', 60, 780, 80), item('Bauherr Erika Mustermann', 60, 700, 140)] },
    { page: 2, items: [item('Schnitt A-A', 60, 780, 60)] },
  ];
  const term: RedactionMark = { id: 't1', seite: 1, rechteck: itemBox(texts[0]?.items[1] as never) as never, begriff: 'Mustermann' };
  const summary = (over: { marks?: RedactionMark[]; drawn?: { page: number; drawn: { content: string; annotations: [] } }[]; scan?: { page: number; text: string; where: string; drawn?: 'page' | 'form' | 'pattern' | 'glyph' | 'mask' }[] }) =>
    redactionSummary({ marks: over.marks ?? [term], texts, facts: FACTS2, state: EMPTY_MARKINGS, ...(over.drawn ? { drawn: over.drawn } : {}), ...(over.scan ? { scan: over.scan } : {}) });

  it('a placed hit gets its bar; nothing is uncovered', () => {
    const s = summary({});
    const plan = redactionPlan(s, [term], {});
    expect(plan.map((p) => [p.page, p.whole])).toEqual([[1, false]]);
    expect(uncoveredHits(plan)).toEqual([]);
  });

  it('a placed hit AND an unplaced one of the same term on one page (drawn twice, one run): the page is blackened whole', () => {
    const s = summary({ drawn: [{ page: 1, drawn: { content: 'Lageplan Haus 3Bauherr Erika MustermannKundin Mustermann', annotations: [] } }] });
    expect(s.pageHits[0]?.hits.map((h) => h.how)).toEqual(['text', 'ohne-ort']);
    const plan = redactionPlan(s, [term], {});
    expect(plan[0]?.whole).toBe(true);
    expect(uncoveredHits(plan)).toEqual([]);
  });

  it('from the scan: a pattern, a glyph or a mask has no place; a page’s own content read differently has none either; a form the runs hold is placed; data goes with the page', () => {
    for (const drawn of ['pattern', 'glyph', 'mask'] as const) {
      const s = summary({ scan: [{ page: 1, text: 'Mustermann', where: 'im gezeichneten Inhalt', drawn }] });
      expect(redactionPlan(s, [term], {})[0]?.whole, drawn).toBe(true);
    }
    // the page's content holds it and the runs hold it: placed
    expect(redactionPlan(summary({ scan: [{ page: 1, text: 'Mustermann', where: 'im gezeichneten Inhalt', drawn: 'page' }] }), [term], {})[0]?.whole).toBe(false);
    // page 2's content holds it (another reading of its font), its runs do not: no place, page 2 whole
    const s2 = summary({ scan: [{ page: 2, text: 'Mustermann', where: 'im Inhalt', drawn: 'form' }] });
    expect(s2.extra.map((e) => [e.page, e.found])).toEqual([[2, [{ text: 'Mustermann', how: 'ohne-ort', where: 'im Inhalt' }]]]);
    expect(redactionPlan(s2, [term], {}).map((p) => [p.page, p.whole])).toEqual([
      [1, false],
      [2, true],
    ]);
    // a string of the page's dictionaries: not drawn; the page becomes a picture, and that covers it
    const s3 = summary({ scan: [{ page: 2, text: 'Mustermann', where: 'als Text' }] });
    expect(s3.extra[0]?.found).toEqual([{ text: 'Mustermann', how: 'daten', where: 'als Text' }]);
    expect(redactionPlan(s3, [term], {}).map((p) => [p.page, p.whole])).toEqual([
      [1, false],
      [2, false],
    ]);
    expect(uncoveredHits(redactionPlan(s3, [term], {}))).toEqual([]);
  });

  it('the planner takes a page over only with her own areas on it, and it may be written only once she looked at its picture', () => {
    const area: RedactionMark = { id: 'a1', seite: 1, rechteck: { x0: 50, y0: 300, x1: 400, y1: 500 } };
    const drawn = [{ page: 1, drawn: { content: 'Bauherr Erika MustermannKundin Mustermann', annotations: [] as [] } }];
    // no area: choosing to take it over changes nothing
    const plain = summary({ drawn });
    expect(redactionPlan(plain, [term], { [takeOverKey(1)]: true })[0]?.whole).toBe(true);
    const s = summary({ marks: [term, area], drawn });
    const chosen = redactionPlan(s, [term, area], { [takeOverKey(1)]: true });
    expect(chosen[0]).toMatchObject({ whole: false, takenOver: true, looked: false, own: [area.rechteck] });
    expect(uncoveredHits(chosen)).toEqual([{ page: 1, text: 'Mustermann', why: 'ohne-ort' }]);
    const looked = redactionPlan(s, [term, area], { [takeOverKey(1)]: true }, (p) => p === 1);
    expect(uncoveredHits(looked)).toEqual([]);
    // looked at but not chosen: still whole
    expect(redactionPlan(s, [term, area], {}, () => true)[0]?.whole).toBe(true);
  });

  it('agrees with pdf-aendern’s copy (the writer’s assertion) on coverage and on every plan above', () => {
    const r = { x0: 10, y0: 10, x1: 50, y1: 20 };
    const barsCases = [[{ x0: 0, y0: 0, x1: 60, y1: 30 }], [{ x0: 0, y0: 0, x1: 30, y1: 30 }, { x0: 30, y0: 0, x1: 60, y1: 30 }], [{ x0: 0, y0: 0, x1: 29, y1: 30 }, { x0: 31, y0: 0, x1: 60, y1: 30 }], []];
    for (const bars of barsCases) expect(rectCovered(r, bars)).toBe(writerCovered(r, bars));
    const area: RedactionMark = { id: 'a1', seite: 1, rechteck: { x0: 50, y0: 300, x1: 400, y1: 500 } };
    const drawn = [{ page: 1, drawn: { content: 'Bauherr Erika MustermannKundin Mustermann', annotations: [] as [] } }];
    const s = summary({ marks: [term, area], drawn });
    for (const plan of [redactionPlan(s, [term, area], {}), redactionPlan(s, [term, area], { [takeOverKey(1)]: true }), redactionPlan(s, [term, area], { [takeOverKey(1)]: true }, () => true), redactionPlan(summary({}), [term], {})]) {
      expect(uncoveredHits(plan)).toEqual(writerUncovered(plan));
      // a forged plan: the bars taken away
      const bare = plan.map((p) => ({ ...p, bars: [] }));
      expect(uncoveredHits(bare)).toEqual(writerUncovered(bare));
    }
  });

  it('a picture’s key is the identity of its bytes', () => {
    const a = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
    expect(imageKey(a)).toBe(imageKey(a.slice()));
    expect(imageKey(a)).not.toBe(imageKey(new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 4])));
    expect(imageKey(a)).not.toBe(imageKey(a.subarray(0, 5)));
  });
});
