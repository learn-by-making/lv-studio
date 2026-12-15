import { PDFDocument, PDFName, type PDFRef, PDFString } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { type PlannedPage, rectCovered, uncoveredHits } from './cover.js';
import { DRAWN_TEXT_OPTIONS, drawnTextOf } from './drawn.js';
import { readBackWith, verifyRedacted } from './redact-check.js';
import { redactionScan, writeRedacted } from './redact.js';
import { drawnStreams } from './scan.js';
import { jpegFixture, withPdfJs } from './test-read.js';

/* The rule of the pictures (Schwärzen, PW12, second review): the plan's coverage, the writer's own look, narrowing. Fictional names only. */

const N = (s: string) => PDFName.of(s);
const SECRET = 'Mustermann';

describe('a rectangle covered by bars', () => {
  it('lies within one bar, within bars that meet or overlap, not where a gap or an edge stays open', () => {
    const r = { x0: 10, y0: 10, x1: 50, y1: 20 };
    expect(rectCovered(r, [{ x0: 0, y0: 0, x1: 60, y1: 30 }])).toBe(true);
    expect(rectCovered(r, [{ x0: 0, y0: 0, x1: 30, y1: 30 }, { x0: 30, y0: 0, x1: 60, y1: 30 }])).toBe(true);
    expect(rectCovered(r, [{ x0: 0, y0: 0, x1: 35, y1: 30 }, { x0: 25, y0: 5, x1: 60, y1: 25 }])).toBe(true);
    expect(rectCovered(r, [{ x0: 0, y0: 0, x1: 29, y1: 30 }, { x0: 31, y0: 0, x1: 60, y1: 30 }])).toBe(false);
    expect(rectCovered(r, [{ x0: 0, y0: 0, x1: 60, y1: 19 }])).toBe(false);
    // a bar over the top half and one over the bottom half
    expect(rectCovered(r, [{ x0: 0, y0: 15, x1: 60, y1: 30 }, { x0: 0, y0: 0, x1: 60, y1: 15 }])).toBe(true);
    expect(rectCovered(r, [])).toBe(false);
    expect(rectCovered({ x0: Number.NaN, y0: 0, x1: 1, y1: 1 }, [{ x0: -1e9, y0: -1e9, x1: 1e9, y1: 1e9 }])).toBe(false);
  });
});

describe('the hits a plan leaves uncovered', () => {
  const page = (over: Partial<PlannedPage>): PlannedPage => ({ page: 1, whole: false, bars: [], hits: [], own: [], looked: false, ...over });
  const run = { x0: 60, y0: 696, x1: 160, y1: 712 };

  it('a run under its bar is covered; a run beside a bar is not', () => {
    expect(uncoveredHits([page({ bars: [{ x0: 58, y0: 694, x1: 162, y1: 714 }], hits: [{ text: SECRET, how: 'text', place: run }] })])).toEqual([]);
    expect(uncoveredHits([page({ bars: [{ x0: 58, y0: 694, x1: 120, y1: 714 }], hits: [{ text: SECRET, how: 'text', place: run }] })])).toEqual([{ page: 1, text: SECRET, why: 'ohne-balken' }]);
    expect(uncoveredHits([page({ hits: [{ text: SECRET, how: 'text' }] })])).toEqual([{ page: 1, text: SECRET, why: 'ohne-balken' }]);
  });

  it('a hit without a place: covered only by blackening the page whole, or by the planner’s own areas she looked at', () => {
    const hits = [{ text: SECRET, how: 'ohne-ort' as const }];
    expect(uncoveredHits([page({ hits })])).toEqual([{ page: 1, text: SECRET, why: 'ohne-ort' }]);
    expect(uncoveredHits([page({ hits, whole: true })])).toEqual([]);
    expect(uncoveredHits([page({ hits, own: [run] })])).toEqual([{ page: 1, text: SECRET, why: 'ohne-ort' }]);
    expect(uncoveredHits([page({ hits, looked: true })])).toEqual([{ page: 1, text: SECRET, why: 'ohne-ort' }]);
    expect(uncoveredHits([page({ hits, own: [run], looked: true })])).toEqual([]);
    // a place that cannot be read
    expect(uncoveredHits([page({ hits: [{ text: '', how: 'ohne-ort' }] })])).toEqual([{ page: 1, text: '', why: 'ohne-ort' }]);
  });

  it('an annotation and what the page carries but does not draw go with the page', () => {
    expect(uncoveredHits([page({ hits: [{ text: SECRET, how: 'anmerkung' }, { text: SECRET, how: 'daten' }] })])).toEqual([]);
  });
});

/* ---------- the writer with a plan ---------- */

interface Src {
  doc: PDFDocument;
  c: PDFDocument['context'];
  helv: PDFRef;
  pages: ReturnType<PDFDocument['addPage']>[];
}

async function source(n = 2): Promise<Src> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const c = doc.context;
  const helv = c.register(c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
  return { doc, c, helv, pages: Array.from({ length: n }, () => doc.addPage([595.28, 841.89])) };
}

function content(s: Src, i: number, ops: string, res: Record<string, unknown> = {}): void {
  const p = s.pages[i] as Src['pages'][number];
  p.node.set(N('Resources'), s.c.obj({ Font: { F1: s.helv }, ...res }));
  p.node.set(N('Contents'), s.c.register(s.c.flateStream(ops)));
}

const line = (t: string, x = 60, y = 700) => `BT /F1 12 Tf ${x} ${y} Td (${t}) Tj ET`;
const pattern = (s: Src, text: string) =>
  s.c.register(s.c.flateStream(`BT /F1 14 Tf 2 6 Td (${text}) Tj ET`, { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 200, 24], XStep: 200, YStep: 24, Resources: { Font: { F1: s.helv } } }));
const save = (s: Src) => s.doc.save({ useObjectStreams: false });
const base = { dropOutline: [], dropLabels: [], clearInfo: true } as const;

describe('writing with the plan of the pictures', () => {
  it('a page planned whole is one black area the writer draws itself; the self-check passes; the report names it', async () => {
    const s = await source();
    content(s, 0, `${line('Lageplan')} q /Pattern cs /P1 scn 100 400 200 24 re f Q`, { Pattern: { P1: pattern(s, `Kundin ${SECRET}`) } });
    content(s, 1, line('Schnitt A-A'));
    const src = await save(s);
    // an image given for a page planned whole is not used
    const w = await writeRedacted(src, { ...base, images: [{ page: 1, jpeg: jpegFixture(true) }], terms: [SECRET], plan: [{ page: 1, whole: true, bars: [], hits: [{ text: SECRET, how: 'ohne-ort' }], own: [], looked: false }] });
    if (!w.ok) throw new Error(w.reason);
    expect(w.report.imagePages).toEqual([1]);
    expect(w.report.wholePages).toEqual([1]);
    const out = await PDFDocument.load(w.bytes);
    expect(out.getPage(0).node.Resources()).toBeUndefined();
    expect(out.getPage(0).node.has(N('Annots'))).toBe(false);
    const back = await withPdfJs(w.bytes, (d) => readBackWith(d as never));
    const v = await verifyRedacted(w.bytes, { pages: 2, redacted: [1], terms: [SECRET], areaTexts: [], infoCleared: true }, back);
    expect(v.findings).toEqual([]);
    // pdf.js draws one filled rectangle and nothing else there
    const ops = await withPdfJs(w.bytes, async (d) => (await (await d.getPage(1)).getOperatorList()).fnArray.length);
    expect(ops).toBeLessThan(8);
  });

  it('refuses a plan that leaves a hit uncovered, a page planned with no image, an image for a page not in the plan', async () => {
    const s = await source();
    content(s, 0, line(`Bauherr ${SECRET}`));
    content(s, 1, line('Schnitt A-A'));
    const src = await save(s);
    const hit = { text: SECRET, how: 'text' as const, place: { x0: 60, y0: 696, x1: 160, y1: 712 } };
    const open = await writeRedacted(src, { ...base, images: [{ page: 1, jpeg: jpegFixture(true) }], terms: [SECRET], plan: [{ page: 1, whole: false, bars: [], hits: [hit], own: [], looked: false }] });
    expect(open).toEqual({ ok: false, reason: '„Mustermann“ steht auf Seite 1 an einer Stelle, die kein Balken ganz abdeckt. So wird nicht geschrieben; es wurde nichts geschrieben.' });
    const missing = await writeRedacted(src, { ...base, images: [], terms: [SECRET], plan: [{ page: 1, whole: false, bars: [{ x0: 50, y0: 690, x1: 170, y1: 720 }], hits: [hit], own: [], looked: false }] });
    expect(missing).toEqual({ ok: false, reason: 'Für Seite 1 fehlt das Bild.' });
    const stray = await writeRedacted(src, { ...base, images: [{ page: 2, jpeg: jpegFixture(true) }], terms: [SECRET], plan: [{ page: 1, whole: true, bars: [], hits: [], own: [], looked: false }] });
    expect(stray.ok).toBe(false);
  });

  it('the writer’s own look: a text drawn by a pattern, a glyph procedure or a soft mask on a picture page refuses, plan or not', async () => {
    const s = await source(3);
    content(s, 0, `${line('Lageplan')} q /Pattern cs /P1 scn 100 400 200 24 re f Q`, { Pattern: { P1: pattern(s, SECRET) } });
    const proc = s.c.register(s.c.flateStream(`100 0 d0 BT /F1 10 Tf 0 0 Td (${SECRET}) Tj ET`));
    const t3 = s.c.register(s.c.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 1000, 10], FontMatrix: [0.1, 0, 0, 0.1, 0, 0], CharProcs: { x: proc }, Encoding: { Type: 'Encoding', Differences: [120, 'x'] }, FirstChar: 120, LastChar: 120, Widths: [100], Resources: { Font: { F1: s.helv } } }));
    content(s, 1, 'BT /T3 12 Tf 60 400 Td (x) Tj ET', { Font: { T3: t3 } });
    const g = s.c.register(s.c.flateStream(`BT /F1 10 Tf 0 0 Td (${SECRET}) Tj ET`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 600, 850], Group: { S: 'Transparency' }, Resources: { Font: { F1: s.helv } } }));
    content(s, 2, 'q /GS1 gs 0 g 0 0 300 300 re f Q', { ExtGState: { GS1: s.c.obj({ Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: g } }) } });
    const src = await save(s);
    for (const page of [1, 2, 3]) {
      const bare = await writeRedacted(src, { ...base, images: [{ page, jpeg: jpegFixture(true) }], terms: [SECRET], withoutPlanForTestsOnly: true });
      expect(bare.ok, `page ${page}`).toBe(false);
      if (!bare.ok) expect(bare.reason).toContain('in einem Muster, einer Glyphe oder einer Maske gezeichnet');
    }
    // blackened whole (all three carry the name, so all three go): written
    const whole = await writeRedacted(src, { ...base, images: [], terms: [SECRET], plan: [1, 2, 3].map((page) => ({ page, whole: true, bars: [], hits: [{ text: SECRET, how: 'ohne-ort' as const }], own: [], looked: false })) });
    expect(whole.ok).toBe(true);
  });

  it('with a plan, a text the page’s content draws but the plan does not know of refuses (the content read differently than the runs)', async () => {
    const s = await source();
    content(s, 0, line(`Bauherr ${SECRET}`));
    content(s, 1, line('Schnitt A-A'));
    const w = await writeRedacted(await save(s), { ...base, images: [{ page: 1, jpeg: jpegFixture(true) }], terms: [SECRET], plan: [{ page: 1, whole: false, bars: [], hits: [], own: [], looked: false }] });
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.reason).toContain('an einer Stelle ohne Textstück');
  });
});

describe('what a page draws, and the scan of marked pages', () => {
  it('names each content stream by what draws it: the page, a form, a pattern, a glyph procedure, a soft mask; only names the content uses', async () => {
    const s = await source(1);
    const form = s.c.register(s.c.flateStream(line('im Formular'), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 600, 850] }));
    const unused = s.c.register(s.c.flateStream(line('nie gezeichnet'), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 600, 850] }));
    const pat = pattern(s, 'im Muster');
    const proc = s.c.register(s.c.flateStream('100 0 d0 0 0 10 10 re f'));
    const t3 = s.c.register(s.c.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 1000, 10], FontMatrix: [0.1, 0, 0, 0.1, 0, 0], CharProcs: { x: proc }, Encoding: { Type: 'Encoding', Differences: [120, 'x'] }, FirstChar: 120, LastChar: 120, Widths: [100] }));
    const g = s.c.register(s.c.flateStream('0 0 10 10 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 600, 850] }));
    content(s, 0, '/Fm1 Do q /Pattern cs /P1 scn 0 0 10 10 re f Q BT /T3 12 Tf (x) Tj ET /GS1 gs', {
      XObject: { Fm1: form, Fm2: unused },
      Pattern: { P1: pat },
      Font: { F1: s.helv, T3: t3 },
      ExtGState: { GS1: s.c.obj({ SMask: { S: 'Luminosity', G: g } }) },
    });
    const doc = await PDFDocument.load(await save(s));
    const by = new Map([...drawnStreams(doc, 0).entries()].map(([n, v]) => [n, v.by]));
    const contents = doc.getPage(0).node.get(N('Contents')) as PDFRef;
    expect(by.get(contents.objectNumber)).toBe('page');
    expect(by.get(form.objectNumber)).toBe('form');
    expect(by.get(pat.objectNumber)).toBe('pattern');
    expect(by.get(proc.objectNumber)).toBe('glyph');
    expect(by.get(g.objectNumber)).toBe('mask');
    expect(by.has(unused.objectNumber)).toBe(false);
  });

  it('`redactionScan` reports what a marked page draws (a pattern’s text: `drawn: pattern`), and what a page not marked carries', async () => {
    const s = await source(2);
    content(s, 0, `${line(`Bauherr ${SECRET}`)} q /Pattern cs /P1 scn 100 400 200 24 re f Q`, { Pattern: { P1: pattern(s, `Kundin ${SECRET}`) } });
    content(s, 1, line('Schnitt A-A'));
    (s.pages[1] as Src['pages'][number]).node.addAnnot(s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Text', Rect: [0, 0, 10, 10], Contents: PDFString.of(`an ${SECRET}`) })));
    const r = await redactionScan(await save(s), { redacted: [1], texts: [SECRET] });
    if (!r.ok) throw new Error(r.reason);
    expect([...new Set(r.hits.filter((h) => h.page === 1).map((h) => h.drawn))].sort()).toEqual(['page', 'pattern']);
    expect(r.hits.filter((h) => h.page === 2).map((h) => [h.where, h.drawn ?? null])).toEqual([['als Text', null]]);
  });
});

/* ---------- narrowing: an untouched page draws the same before and after ---------- */

/** pdf.js's operators of every page (annotations' appearances included) and the text drawn. */
const operatorsOf = (bytes: Uint8Array) =>
  withPdfJs(bytes, async (doc) => {
    const out: { fn: number[]; text: string }[] = [];
    for (let i = 1; i <= doc.numPages; i += 1) {
      const list = await (await doc.getPage(i)).getOperatorList(DRAWN_TEXT_OPTIONS as never);
      const d = drawnTextOf(list);
      out.push({ fn: Array.from(list.fnArray as ArrayLike<number>), text: d.content + d.annotations.map((a) => a.text).join('|') });
    }
    return out;
  });

describe('narrowing the resources of untouched pages keeps how they are drawn', () => {
  it('for every kind of indirection: soft-mask groups, patterns, Type 3 glyphs, forms without resources, nested forms, properties, shadings, inline images, appearances, a dictionary shared with the redacted page', async () => {
    const s = await source(10);
    const img = (v: number) => s.c.register(s.c.stream(new Uint8Array([v]), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
    const white = img(255);
    const grey = img(128);
    const shading = s.c.obj({ ShadingType: 2, ColorSpace: 'DeviceGray', Coords: [0, 0, 100, 0], Function: { FunctionType: 2, Domain: [0, 1], C0: [0], C1: [1], N: 1 } });
    const ocg = s.c.register(s.c.obj({ Type: 'OCG', Name: PDFString.of('Ebene A') }));
    // a resource dictionary shared by page 1 (redacted) and page 10: an image only page 1 draws, one both draw
    const shared = s.c.register(s.c.obj({ Font: { F1: s.helv }, XObject: { Only1: img(10), Both: grey } }));
    // page 1: redacted
    s.pages[0]?.node.set(N('Resources'), shared);
    s.pages[0]?.node.set(N('Contents'), s.c.register(s.c.flateStream(`${line(`Bauherr ${SECRET}`)} q 50 0 0 50 300 300 cm /Only1 Do Q q 50 0 0 50 400 300 cm /Both Do Q`)));
    // 2: a soft mask whose group has no resources and draws the page's image
    const g = s.c.register(s.c.flateStream('q 200 0 0 200 100 300 cm /Im9 Do Q', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 600, 850], Group: { S: 'Transparency', CS: 'DeviceGray' } }));
    content(s, 1, `${line('Schnitt A-A')} q /GS1 gs 0 g 100 300 200 200 re f Q`, { ExtGState: { GS1: s.c.obj({ Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: g } }) }, XObject: { Im9: white, Unused: grey } });
    // 3: a tiling pattern without resources that draws the page's image
    const pat = s.c.register(s.c.flateStream('q 20 0 0 20 0 0 cm /ImP Do Q', { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 20, 20], XStep: 20, YStep: 20 }));
    content(s, 2, 'q /Pattern cs /P1 scn 100 100 200 200 re f Q', { Pattern: { P1: pat }, XObject: { ImP: grey } });
    // 4: a Type 3 font without resources whose glyph draws the page's image
    const proc = s.c.register(s.c.flateStream('100 0 d0 q 100 0 0 100 0 0 cm /ImT Do Q'));
    const t3 = s.c.register(s.c.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 100, 100], FontMatrix: [0.01, 0, 0, 0.01, 0, 0], CharProcs: { x: proc }, Encoding: { Type: 'Encoding', Differences: [120, 'x'] }, FirstChar: 120, LastChar: 120, Widths: [100] }));
    content(s, 3, 'BT /T3 50 Tf 100 400 Td (x) Tj ET', { Font: { T3: t3 }, XObject: { ImT: grey } });
    // 5: a form without resources using the page's font and graphics state
    const f5 = s.c.register(s.c.flateStream(`/GSa gs ${line('im Formular')}`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 600, 850] }));
    content(s, 4, '/Fm5 Do', { XObject: { Fm5: f5 }, ExtGState: { GSa: s.c.obj({ CA: 0.5 }) } });
    // 6: a form with its own resources holding a form without resources
    const inner = s.c.register(s.c.flateStream(`${line('innen', 60, 500)} q 30 0 0 30 60 400 cm /ImI Do Q`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 600, 850] }));
    const outer = s.c.register(s.c.flateStream('/Inner Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 600, 850], Resources: { XObject: { Inner: inner, ImI: grey, Spare: white }, Font: { F1: s.helv } } }));
    content(s, 5, '/Outer Do', { XObject: { Outer: outer } });
    // 7: optional content by a property name, a shading, an inline image in a named colour space
    content(s, 6, `/OC /oc1 BDC ${line('Ebene')} EMC /Sh1 sh BI /W 1 /H 1 /CS /CSg /BPC 8 ID \u0080 EI`, { Properties: { oc1: ocg }, Shading: { Sh1: shading }, ColorSpace: { CSg: 'DeviceGray' } });
    // 8: an annotation whose appearance has its own resources and a soft mask without resources inside
    const ag = s.c.register(s.c.flateStream('q 10 0 0 10 0 0 cm /ImA Do Q', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 30], Group: { S: 'Transparency' } }));
    const ap = s.c.register(s.c.flateStream(`/GSm gs ${line('Stempel', 2, 6)}`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 30], Resources: { Font: { F1: s.helv }, ExtGState: { GSm: s.c.obj({ SMask: { S: 'Luminosity', G: ag } }) }, XObject: { ImA: white } } }));
    content(s, 7, line('Blatt 8'));
    s.pages[7]?.node.addAnnot(s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [100, 100, 200, 130], AP: { N: ap } })));
    // 9: a plain page
    content(s, 8, line('Blatt 9'));
    // 10: the shared dictionary, drawing only the image both draw
    s.pages[9]?.node.set(N('Resources'), shared);
    s.pages[9]?.node.set(N('Contents'), s.c.register(s.c.flateStream(`${line('Blatt 10')} q 50 0 0 50 400 300 cm /Both Do Q`)));
    const src = await save(s);
    const w = await writeRedacted(src, { ...base, images: [{ page: 1, jpeg: jpegFixture(true) }], terms: [SECRET], withoutPlanForTestsOnly: true });
    if (!w.ok) throw new Error(w.reason);
    expect(w.report.prunedResources).toBeGreaterThan(0);
    const before = await operatorsOf(src);
    const after = await operatorsOf(w.bytes);
    for (let i = 1; i < 10; i += 1) expect(after[i], `page ${i + 1}`).toEqual(before[i]);
  });
});
