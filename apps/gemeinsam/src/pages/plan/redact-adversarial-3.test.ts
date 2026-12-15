import { readBackWith, redactionFacts, redactionScan, verifyRedacted, writeRedacted } from '@lv-studio/pdf-aendern';
import {
  blackenPixels,
  DRAWN_TEXT_OPTIONS,
  type DrawnText,
  drawnTextOf,
  findTerm,
  keptElsewhereOf,
  marksOfFinds,
  type PageRect,
  type PdfTextItem,
  type PixelBox,
  type PlannedPicture,
  pixelBoxes,
  rasterFor,
  type RedactionMark,
  type RedactionSummary,
  redactionPlan,
  redactionSummary,
  setRedactionReleasedForTests,
  takeOverKey,
  uncoveredHits,
} from '@lv-studio/plaene';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { jpegFixture, PDFDocument, PDFName, type PDFRef, withPdfJs } from '@lv-studio/pdf-aendern/test-support';
import type { PagePixels } from './redact-proof.js';
import { testCanvas, testPictures } from './redact-test-render.js';

// „Schwärzen“ switched on for these tests, whatever the release switch says (`release.ts` of plaene)
beforeAll(() => setRedactionReleasedForTests(true));
afterAll(() => setRedactionReleasedForTests(null));

/*
 * Third adversarial review of Schwärzen (PW12). Mirrors the view as `redact-adversarial-2.test.ts` does (`findTerm`,
 * `marksOfFinds`, `redactionSummary` with `redactionScan`, `redactionPlan`, a pdf.js renderer with the bars burnt in by
 * `pixelBoxes`/`blackenPixels`, `writeRedacted` with the plan, `verifyRedacted`). The pixel attacks build pages on which
 * the redacted name is the ONLY thing drawn: every dark pixel left in the written picture outside the burnt bars is a
 * pixel of the name. `// FINDING:` marks a working leak (skipped, its safe expectation written out). All names invented.
 *
 * Third round's fixes: the harness now takes the view's way to the pictures (`testPictures` → `provePictures`: each page
 * drawn twice, the pixels of the hits' text proven under the bars, bars grown or the page blackened whole) and writes
 * the plan with those proofs; every finding runs (`[fixed: …]`), the diagnoses of F1 and F3 say what is found now, and
 * S (ordinary documents, timed) and R (attacks on the proof itself) are new.
 */

/** The canvas of @napi-rs/canvas, when it loads (`redact-test-render.ts`). */
const canvasLib = testCanvas;
const withPixels = (name: string) => `${name}${canvasLib ? '' : ' [skipped: @napi-rs/canvas cannot be loaded, no real pixels]'}`;
const itPixels = it.skipIf(!canvasLib);
const LOG = !!process.env.ADV_LOG;
const DUMP = process.env.ADV_DUMP;

const N = (s: string) => PDFName.of(s);
const A4: [number, number] = [595.28, 841.89];
const SECRET = 'Mustermann';

/* ---------- building sources ---------- */

interface Src {
  doc: PDFDocument;
  c: PDFDocument['context'];
  helv: PDFRef;
  pages: ReturnType<PDFDocument['addPage']>[];
}

async function source(n = 1, size: [number, number] = A4): Promise<Src> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const c = doc.context;
  const helv = c.register(c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
  const pages = Array.from({ length: n }, () => doc.addPage(size));
  return { doc, c, helv, pages };
}

function content(s: Src, i: number, ops: string, extra: Record<string, unknown> = {}): void {
  const p = s.pages[i] as Src['pages'][number];
  p.node.set(N('Resources'), s.c.obj({ Font: { F1: s.helv }, ...extra }));
  p.node.set(N('Contents'), s.c.register(s.c.flateStream(ops)));
}

const save = (s: Src) => s.doc.save({ useObjectStreams: false });

/** A page that draws `ops` only (page 1 of 1). */
async function only(ops: string, extra: Record<string, unknown> = {}, tune?: (s: Src) => void): Promise<Uint8Array> {
  const s = await source(1);
  content(s, 0, ops, extra);
  tune?.(s);
  return save(s);
}

/* ---------- a Type 3 font of block letters (5 × 7 cells), drawn `lift` glyph units above where its run says ---------- */

const BLOCK: Record<string, string[]> = {
  M: ['10001', '11011', '10101', '10001', '10001', '10001', '10001'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
};

/** A Type 3 font whose glyph for each letter of BLOCK draws that letter in squares, `lift` units (of 1000/em) above the baseline; `matrix` its FontMatrix. */
function blockFont(s: Src, lift: number, matrix: number[] = [0.001, 0, 0, 0.001, 0, 0], width = 600, d0 = false): PDFRef {
  const procs: Record<string, PDFRef> = {};
  for (const [ch, rows] of Object.entries(BLOCK)) {
    const sq: string[] = [];
    rows.forEach((row, r) => {
      [...row].forEach((bit, k) => {
        if (bit === '1') sq.push(`${k * 100} ${lift + (6 - r) * 100} 100 100 re`);
      });
    });
    procs[ch] = s.c.register(s.c.flateStream(`${d0 ? `${width} 0 d0` : `${width} 0 0 0 500 700 d1`} ${sq.join(' ')} f`));
  }
  const codes = Object.keys(BLOCK).map((ch) => ch.charCodeAt(0));
  const first = Math.min(...codes);
  const last = Math.max(...codes);
  const diffs: (number | string)[] = [];
  for (const ch of Object.keys(BLOCK)) diffs.push(ch.charCodeAt(0), ch);
  return s.c.register(
    s.c.obj({
      Type: 'Font',
      Subtype: 'Type3',
      FontBBox: [0, 0, 500, 700],
      FontMatrix: matrix,
      CharProcs: procs,
      Encoding: { Type: 'Encoding', Differences: diffs.map((x) => (typeof x === 'string' ? N(x) : x)) },
      FirstChar: first,
      LastChar: last,
      Widths: Array.from({ length: last - first + 1 }, () => width),
      Resources: {},
    }),
  );
}

/* ---------- what the view reads ---------- */

interface PageRead {
  page: number;
  items: PdfTextItem[];
  annotations: unknown[];
  drawn: DrawnText;
  box: PageRect;
}

async function readPages(bytes: Uint8Array): Promise<PageRead[]> {
  return withPdfJs(bytes, async (doc) => {
    const out: PageRead[] = [];
    for (let i = 1; i <= doc.numPages; i += 1) {
      const p = await doc.getPage(i);
      const tc = await p.getTextContent();
      const items = tc.items.filter((x) => 'str' in x) as unknown as PdfTextItem[];
      const [x0, y0, x1, y1] = p.view as number[];
      out.push({ page: i, items, annotations: await p.getAnnotations(), drawn: drawnTextOf(await p.getOperatorList(DRAWN_TEXT_OPTIONS as never)), box: { x0: x0 as number, y0: y0 as number, x1: x1 as number, y1: y1 as number } });
    }
    return out;
  });
}

/* ---------- the renderer (redact.ts `canvasRenderer`): pdf.js, annotations off, bars burnt in ---------- */

interface Picture {
  page: number;
  jpeg: Uint8Array;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  transform: number[];
  bars: readonly PageRect[];
  /** (third round) The boxes burnt into the picture: the bars and the bars the pixel proof grew; without them, `bars`. */
  boxes?: readonly PixelBox[];
  /** Dark pixels of the page drawn WITHOUT bars (the name's pixels, on a page that draws the name only). */
  source: number;
}

const lum = (d: Uint8ClampedArray, i: number) => 0.299 * (d[i] as number) + 0.587 * (d[i + 1] as number) + 0.114 * (d[i + 2] as number);

async function renderPage(bytes: Uint8Array, n: number, bars: readonly PageRect[]): Promise<Picture> {
  const lib = canvasLib;
  if (!lib) return { page: n, jpeg: jpegFixture(true), rgba: new Uint8ClampedArray(0), width: 0, height: 0, transform: [1, 0, 0, 1, 0, 0], bars, source: 0 };
  return withPdfJs(bytes, async (doc) => {
    const page = await doc.getPage(n);
    const one = page.getViewport({ scale: 1 });
    const r = rasterFor(one.width, one.height);
    const viewport = page.getViewport({ scale: r.scale });
    const canvas = lib.createCanvas(r.width, r.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, r.width, r.height);
    await page.render({ canvas: canvas as never, canvasContext: ctx as never, viewport, annotationMode: 0 } as never).promise;
    const img = ctx.getImageData(0, 0, r.width, r.height);
    let source = 0;
    for (let i = 0; i < img.data.length; i += 4) if (lum(img.data, i) < 160) source += 1;
    blackenPixels(img.data, r.width, r.height, pixelBoxes(bars, viewport.transform, r.width, r.height));
    ctx.putImageData(img, 0, 0);
    const jpeg = new Uint8Array(await canvas.encode('jpeg', 90));
    return { page: n, jpeg, rgba: img.data, width: r.width, height: r.height, transform: viewport.transform as number[], bars, source };
  });
}

/** Dark pixels (luminance < 160) of a written picture outside its burnt bars, and their bounding box in pixels. */
function leftover(p: Picture): { dark: number; box: [number, number, number, number] | null } {
  const boxes = p.boxes ?? pixelBoxes(p.bars, p.transform, p.width, p.height);
  let dark = 0;
  let bx0 = Infinity;
  let by0 = Infinity;
  let bx1 = -Infinity;
  let by1 = -Infinity;
  for (let y = 0; y < p.height; y += 1) {
    const row = boxes.filter((b) => y >= b.y && y < b.y + b.h);
    for (let x = 0; x < p.width; x += 1) {
      if (row.some((b) => x >= b.x && x < b.x + b.w)) continue;
      if (lum(p.rgba, (y * p.width + x) * 4) < 160) {
        dark += 1;
        bx0 = Math.min(bx0, x);
        by0 = Math.min(by0, y);
        bx1 = Math.max(bx1, x);
        by1 = Math.max(by1, y);
      }
    }
  }
  return { dark, box: dark > 0 ? [bx0, by0, bx1, by1] : null };
}

/** With ADV_DUMP=<folder>: a crop of the picture round its leftover and bars as a PNG there. */
async function dumpCrop(p: Picture, name: string): Promise<void> {
  const lib = canvasLib;
  if (!DUMP || !lib || p.width === 0) return;
  const boxes = p.boxes ?? pixelBoxes(p.bars, p.transform, p.width, p.height);
  const l = leftover(p).box;
  const xs = [...boxes.flatMap((b) => [b.x, b.x + b.w]), ...(l ? [l[0], l[2]] : [])];
  const ys = [...boxes.flatMap((b) => [b.y, b.y + b.h]), ...(l ? [l[1], l[3]] : [])];
  const x0 = Math.max(0, Math.min(...xs, p.width) - 60);
  const y0 = Math.max(0, Math.min(...ys, p.height) - 60);
  const x1 = Math.min(p.width, Math.max(...xs, 0) + 60);
  const y1 = Math.min(p.height, Math.max(...ys, 0) + 60);
  const w = Math.max(1, x1 - x0);
  const h = Math.max(1, y1 - y0);
  const canvas = lib.createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y += 1) img.data.set(p.rgba.subarray(((y + y0) * p.width + x0) * 4, ((y + y0) * p.width + x0 + w) * 4), y * w * 4);
  ctx.putImageData(img, 0, 0);
  const { writeFileSync } = await import('node:fs');
  writeFileSync(`${DUMP}/${name}.png`, await canvas.encode('png'));
}

/* ---------- one run the way the view runs it ---------- */

interface ViewRun {
  offered: boolean;
  marks: RedactionMark[];
  pages: number[];
  plan: PlannedPicture[];
  status: 'refused-summary' | 'refused-plan' | 'refused-write' | 'refused-check' | 'handed-out';
  why: string[];
  bytes: Uint8Array | null;
  summary: RedactionSummary | null;
  pictures: Picture[];
}

interface How {
  term?: string;
  areas?: { page: number; rect: PageRect }[];
  keepPages?: number[];
  takeOver?: number[];
  looked?: number[];
}

async function viewRun(src: Uint8Array, how: How): Promise<ViewRun> {
  const read = await readPages(src);
  const finds = how.term ? findTerm(read, how.term) : [];
  const offered = how.term ? finds.length > 0 : true;
  let id = 0;
  const marks: RedactionMark[] = [...(how.term && offered ? marksOfFinds(read, finds, how.term, () => `m${id++}`) : []), ...(how.areas ?? []).map((a, k) => ({ id: `a${k}`, seite: a.page, rechteck: a.rect }))];
  const none = { offered, marks, pages: [], plan: [], bytes: null, pictures: [] };
  const facts = await redactionFacts(src);
  if (!facts.ok) return { ...none, status: 'refused-summary', why: [facts.reason], summary: null };
  const texts = read.map((p) => ({ page: p.page, items: p.items }));
  const drawn = read.map((p) => ({ page: p.page, drawn: p.drawn }));
  const state = { markups: [], comments: [], calibrations: new Map() } as never;
  const input = { marks, texts, facts: facts.facts as never, state, name: 'Plan.pdf', drawn };
  const box = (p: number) => read.find((r) => r.page === p)?.box ?? null;
  const first = redactionSummary(input, box);
  const scan = first.forbidden.length > 0 ? await redactionScan(src, { redacted: first.marked, texts: first.forbidden }) : { ok: true as const, hits: [] };
  if (!scan.ok) return { ...none, status: 'refused-summary', why: [scan.reason], summary: null };
  const summary = redactionSummary({ ...input, scan: scan.hits }, box);
  const keep: Record<string, boolean> = {};
  for (const p of how.keepPages ?? []) keep[`seite:${p}`] = true;
  for (const p of how.takeOver ?? []) keep[takeOverKey(p)] = true;
  const looked = new Set(how.looked ?? []);
  const plan = redactionPlan(summary, marks, keep, (p) => looked.has(p));
  const pages = plan.map((p) => p.page);
  if (pages.length === 0) return { ...none, status: 'refused-summary', why: ['nothing marked'], summary };
  if (uncoveredHits(plan).length > 0) return { ...none, plan, pages, status: 'refused-plan', why: uncoveredHits(plan).map((h) => `${h.page} ${h.text} ${h.why}`), summary };
  const kept = keptElsewhereOf(summary, keep);
  // (third round) the view's way to the pictures: each drawn twice and proven, the plan made again with the proofs
  const t0 = performance.now();
  const made = await testPictures(src, summary, marks, keep, (p) => looked.has(p), texts);
  if (LOG) console.info('pictures drawn twice and proven', JSON.stringify({ pages: made.images.length, ms: Math.round(performance.now() - t0) }));
  if (made.failed) return { ...none, plan, pages, status: 'refused-plan', why: [made.failed], summary };
  const proven = made.plan;
  const pictures: Picture[] = made.images.map((img) => {
    const px = made.burnt.get(img.page) as PagePixels;
    return { page: img.page, jpeg: img.jpeg, rgba: px.data, width: px.width, height: px.height, transform: [...px.transform], bars: proven.find((p) => p.page === img.page)?.bars ?? [], boxes: made.boxes.get(img.page) ?? [], source: 0 };
  });
  const w = await writeRedacted(src, { images: made.images, dropOutline: [], dropLabels: [], clearInfo: true, terms: summary.forbidden, keep: kept, plan: proven });
  if (!w.ok) return { ...none, plan: proven, pages, status: 'refused-write', why: [w.reason], summary, pictures };
  const back = await withPdfJs(w.bytes, (d) => readBackWith(d as never));
  const v = await verifyRedacted(w.bytes, { pages: read.length, redacted: pages, terms: summary.terms, areaTexts: summary.areaTexts, infoCleared: true, kept }, back);
  return { offered, marks, pages, plan: proven, status: v.ok ? 'handed-out' : 'refused-check', why: v.findings, bytes: w.bytes, summary, pictures };
}

/** The view's run for the term on a page that draws only the name: what is left of the name outside the bars. */
async function nameLeft(src: Uint8Array, name: string, term = SECRET): Promise<{ r: ViewRun; dark: number; source: number; visible: number; box: [number, number, number, number] | null; items: string[] }> {
  const r = await viewRun(src, { term });
  const pic = r.pictures.find((p) => p.page === 1);
  const left = pic && r.status === 'handed-out' ? leftover(pic) : { dark: 0, box: null };
  const visible = (await renderPage(src, 1, [])).source;
  if (pic) await dumpCrop(pic, name);
  const items = (await readPages(src))[0]?.items.map((i) => `${JSON.stringify(i.str)} t=[${(i.transform ?? []).map((x) => Math.round(x * 100) / 100).join(' ')}] w=${Math.round((i.width ?? 0) * 100) / 100} h=${Math.round((i.height ?? 0) * 100) / 100}`) ?? [];
  if (LOG) console.info(name, JSON.stringify({ status: r.status, why: r.why, marks: r.marks.map((m) => [m.seite, m.ort ?? 'text']), whole: r.plan.map((p) => p.whole), visible, dark: left.dark, box: left.box, items }));
  return { r, dark: left.dark, source: pic?.source ?? 0, visible, box: left.box, items };
}

/**
 * (third round) The safe way a finding of „pixels outside the bar“ is closed now: handed out, page 1 drawn as a picture
 * whose bars the pixel proof grew over the text's pixels (proven), and no dark pixel of the name outside them.
 */
function expectGrown(r: ViewRun): void {
  expect(r.status).toBe('handed-out');
  const p = r.plan.find((x) => x.page === 1);
  expect(p?.whole).toBe(false);
  expect(p?.pixelProof).toBe(true);
  expect(p?.grown.length ?? 0).toBeGreaterThan(0);
}

/* =================================================================================================== */

const T = (ops: string) => `BT /F1 12 Tf ${ops} ET`;
const OBLIQUE = (s: Src) => (s.pages[0] as Src['pages'][number]).node.set(N('Resources'), s.c.obj({ Font: { F1: s.helv, F2: s.c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica-Oblique', Encoding: 'WinAnsiEncoding' }) } }));

/** Page 1 draws `ops` (the term's text only); the view redacts `term`: no dark pixel may be left outside the bars. */
async function geometry(ops: string, name: string, term = SECRET) {
  const r = await nameLeft(await only(ops, {}, OBLIQUE), name, term);
  return r;
}

describe('A: the place of a hit (its run’s box + 2 pt) against the glyphs drawn — the name is the only thing on the page', () => {
  const held: [string, string, string?][] = [
    ['A0 plain Helvetica 12 pt', T(`60 700 Td (${SECRET}) Tj`)],
    ['A0b Helvetica 120 pt running off the page (the run loses its last glyph: blackened whole)', `BT /F1 120 Tf 20 500 Td (${SECRET}) Tj ET`],
    ['A1 text rise Ts 40', T(`60 700 Td 40 Ts (${SECRET}) Tj`)],
    ['A2 horizontal scaling Tz 300', T(`60 700 Td 300 Tz (${SECRET}) Tj`)],
    ['A3 character spacing Tc 15 (pdf.js: one run per glyph)', T(`60 700 Td 15 Tc (${SECRET}) Tj`)],
    ['A5 skewed text matrix', T(`1 0 0.8 1 60 700 Tm (${SECRET}) Tj`)],
    ['A6 rotated 30°', T(`0.866 0.5 -0.5 0.866 200 500 Tm (${SECRET}) Tj`)],
    ['A7 mirrored left-right', T(`-1 0 0 1 300 700 Tm (${SECRET}) Tj`)],
    ['A8 upside down', T(`1 0 0 -1 60 700 Tm (${SECRET}) Tj`)],
    ['A8b turned 90° by the CTM', `q 0 1 -1 0 300 300 cm ${T(`0 0 Td (${SECRET}) Tj`)} Q`],
    ['A8c faux bold: fill+stroke, line width 0.6, 10 pt', `0.6 w BT /F1 10 Tf 2 Tr 60 700 Td (${SECRET}) Tj ET`],
    ['A10 negative font size', `BT /F1 -12 Tf 300 700 Td (${SECRET}) Tj ET`],
    ['A11 TJ moving back over the run', T(`60 700 Td [(Muster) 3000 (mann)] TJ`)],
    ['A12 TJ moving far forward inside the word', T(`60 700 Td [(Muster) -20000 (mann)] TJ`)],
    ['A13 CTM stretched 1:6 vertically', `q 1 0 0 6 0 0 cm BT /F1 12 Tf 60 100 Td (${SECRET}) Tj ET Q`],
    ['A14 Tz -100 (mirrored by scaling)', T(`300 700 Td -100 Tz (${SECRET}) Tj`)],
    ['A15 word spacing 80 between the words of the term', T(`60 700 Td 80 Tw (Erika ${SECRET}) Tj`), `Erika ${SECRET}`],
  ];
  for (const [name, ops, term] of held) {
    itPixels(withPixels(`${name}: no pixel of the name outside the bars`), async () => {
      const r = await geometry(ops, name.split(' ')[0] as string, term);
      expect(r.r.status).toBe('handed-out');
      expect(r.visible).toBeGreaterThan(500);
      expect(r.dark).toBe(0);
    });
  }

  // FINDING A4 (crafted, fragments): a run filled and stroked with a thick line (`6 w 2 Tr`, 12 pt). The box is the
  // glyphs' advance × (−0.35 … 1.1) em + 2 pt; the stroke (half its width) and its miter spikes (miter limit 10) reach
  // beyond: 237 dark pixels of the name outside the bars (the „M“'s spikes above, the edges left and right). With
  // `20 w 1 Tr` at 40 pt: 7233 pixels, the outline of the „M“ and of the last „n“. Proof: A4.png, A4b.png.
  // FIXED (third round): the pixel proof finds the stroke's pixels beyond the bar and grows the bar over them.
  itPixels(withPixels('A4 fill+stroke, line width 6 [fixed: bars grown, 0 pixels outside]'), async () => {
    const r = await geometry(`6 w 2 Tr ${T(`60 700 Td (${SECRET}) Tj`)}`, 'A4');
    expect(r.dark).toBe(0);
    expectGrown(r.r);
  });
  itPixels(withPixels('A4b stroke only, line width 20, 40 pt [fixed: bars grown, 0 pixels outside]'), async () => {
    const r = await geometry(`20 w BT /F1 40 Tf 1 Tr 60 600 Td (${SECRET}) Tj ET`, 'A4b');
    expect(r.dark).toBe(0);
    expectGrown(r.r);
  });
  // FINDING A8d (ordinary document, a sliver): a large italic title. Helvetica-Oblique 150 pt „Muster“: the top of the
  // last letter leans beyond its advance by more than the 2 pt pad: 849 dark pixels (≈ 10 × 14 pt) of the „r“'s hook
  // outside the bar. Not readable as a name; a piece of a letter. Proof: A8d.png.
  // FIXED (third round): the hook beyond the pad is found in pixels; the bar grows over it.
  itPixels(withPixels('A8d Helvetica-Oblique 150 pt [fixed: bar grown over the overhang, 0 pixels outside]'), async () => {
    const r = await geometry(`BT /F2 150 Tf 5 500 Td (Muster) Tj ET`, 'A8d', 'Muster');
    expect(r.dark).toBe(0);
    expectGrown(r.r);
  });

  itPixels(withPixels('A9 font size 0 with a scaling text matrix: pdf.js draws nothing (and the hit has no box: listed, never marked)'), async () => {
    const src = await only(`BT /F1 0 Tf 12 0 0 12 60 700 Tm (${SECRET}) Tj ET`);
    expect((await renderPage(src, 1, [])).source).toBe(0);
    const read = await readPages(src);
    const finds = findTerm(read, SECRET);
    // the search panel lists a hit, „Alle Treffer schwärzen“ marks nothing (its run has no box): harmless, as nothing is drawn
    expect(finds.map((f) => [f.how, f.rect])).toEqual([['text', null]]);
    expect(marksOfFinds(read, finds, SECRET, () => 'm')).toEqual([]);
  });
});

describe('A-T3: Type 3 glyphs drawn away from where pdf.js reports their run (no letters in the glyph procedures)', () => {
  async function t3(lift: number, matrix?: number[], width?: number, d0 = false): Promise<Uint8Array> {
    const s = await source(1);
    content(s, 0, 'BT /T3 12 Tf 60 600 Td (MUSTERMANN) Tj ET', { Font: { F1: s.helv, T3: blockFont(s, lift, matrix, width, d0) } });
    return save(s);
  }

  itPixels(withPixels('T0 block letters in place: barred'), async () => {
    const r = await nameLeft(await t3(0), 'T0');
    expect(r.r.status).toBe('handed-out');
    expect(r.visible).toBeGreaterThan(1000);
    expect(r.dark).toBe(0);
  });

  itPixels(withPixels('T1 block letters 3 em above, glyphs with d1: pdf.js clips them to their box, nothing drawn'), async () => {
    const r = await nameLeft(await t3(3000), 'T1');
    expect(r.visible).toBe(0);
  });

  // FINDING T1b (crafted, the whole name readable): a Type 3 font whose glyph procedures (d0, only rectangles, no text)
  // draw each letter 3 em above the origin. pdf.js reports the run at the baseline; the bar lies there; the name is
  // drawn above it: all 1834 dark pixels of the name lie outside the bar, the writer's and the check's searches pass
  // (the run is „known“), the file is handed out. Proof: T1b.png („MUSTERMANN“ in full above a black bar).
  // FIXED (third round, T1b, T2, T4): the second drawing without the run shows where its glyphs really are; the bar
  // grows over them (they are a small part of the page).
  itPixels(withPixels('T1b block letters 3 em above the run (d0) [fixed: bar grown over the glyphs, 0 pixels outside]'), async () => {
    const r = await nameLeft(await t3(3000, undefined, undefined, true), 'T1b');
    expect(r.r.status).toBe('handed-out');
    expect(r.dark).toBe(0);
    expectGrown(r.r);
  });
  // FINDING T2 (crafted, the whole name readable): the same with a FontMatrix that translates (0.001 0 0 0.001 0 3):
  // pdf.js's text run ignores the translation, its drawing does not. All 1736 pixels outside the bar. Proof: T2.png.
  itPixels(withPixels('T2 FontMatrix translated by 3 em [fixed: bar grown over the glyphs, 0 pixels outside]'), async () => {
    const r = await nameLeft(await t3(0, [0.001, 0, 0, 0.001, 0, 3]), 'T2');
    expect(r.dark).toBe(0);
    expectGrown(r.r);
  });
  // FINDING T4 (crafted): a FontMatrix ten times larger than the widths: 66 692 of 75 299 dark pixels outside the bar
  // (letters overlap, fragments legible). Proof: T4.png.
  itPixels(withPixels('T4 FontMatrix 10× the widths [fixed: bar grown over the glyphs, 0 pixels outside]'), async () => {
    const r = await nameLeft(await t3(0, [0.01, 0, 0, 0.01, 0, 0], 60), 'T4');
    expect(r.dark).toBe(0);
    expectGrown(r.r);
  });
});

describe('A-W: declared /Widths against the glyphs drawn (non-embedded fonts)', () => {
  async function widths(w: number, base = 'Helvetica'): Promise<Uint8Array> {
    const s = await source(1);
    const f = s.c.register(s.c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: base, Encoding: 'WinAnsiEncoding', FirstChar: 32, LastChar: 126, Widths: Array.from({ length: 95 }, () => w) }));
    content(s, 0, `BT /W1 40 Tf 60 600 Td (${SECRET}) Tj ET`, { Font: { F1: s.helv, W1: f } });
    return save(s);
  }
  for (const [name, w, base] of [
    ['W2 widths 0 (the box falls back to a wide guess)', 0, 'Helvetica'],
    ['W3 widths -600 (pdf.js loses glyphs from the run: blackened whole)', -600, 'Helvetica'],
    ['W4 widths 2000 (the run leaves the page: blackened whole)', 2000, 'Helvetica'],
    ['W5 a CAD font name the system lacks, widths 300 (the substitute is fitted to the widths)', 300, 'ISOCPEUR'],
  ] as const) {
    itPixels(withPixels(`${name}: no pixel of the name outside the bars`), async () => {
      const r = await nameLeft(await widths(w, base), name.split(' ')[0] as string);
      expect(r.r.status).toBe('handed-out');
      expect(r.dark).toBe(0);
    });
  }
  // FINDING W1 (crafted, one letter): Helvetica with /Widths 150 (the real glyphs are about four times wider): pdf.js
  // advances by the widths, draws the glyphs at their size; the run's box ends where the last advance ends, the last
  // glyph „n“ stands beyond it, whole and readable (1325 pixels). Proof: W1.png.
  // FIXED (third round): the last glyph's pixels beside the run's box are found; the bar grows over them.
  itPixels(withPixels('W1 Helvetica with /Widths 150 [fixed: bar grown over the last letter, 0 pixels outside]'), async () => {
    const r = await nameLeft(await widths(150), 'W1');
    expect(r.dark).toBe(0);
    expectGrown(r.r);
  });
});

describe('A-P: page geometry — Rotate, a CropBox not at the origin, UserUnit, the pixel cap of an A0 sheet', () => {
  for (const [name, rotate, unit] of [
    ['P1 A0, Rotate 90, CropBox offset', 90, 1],
    ['P2 A0, Rotate 270, CropBox offset, UserUnit 1.5 (capped dpi)', 270, 1.5],
    ['P3 A0, Rotate 180, CropBox offset', 180, 1],
  ] as const) {
    itPixels(withPixels(`${name}: no pixel of the name outside the bars at the lowered dpi`), async () => {
      const s = await source(1, [2384, 3370]);
      const pg = s.pages[0] as Src['pages'][number];
      pg.setMediaBox(-50, -80, 2384, 3370);
      pg.setCropBox(100, 150, 2200, 3150);
      pg.node.set(N('Rotate'), s.c.obj(rotate));
      if (unit !== 1) pg.node.set(N('UserUnit'), s.c.obj(unit));
      content(s, 0, `BT /F1 9 Tf 1 0 0.3 1 1503.37 1701.91 Tm (${SECRET}) Tj ET 0.4 w 2 Tr BT /F1 7 Tf 0 1 -1 0 1203.3 2001.7 Tm (${SECRET}) Tj ET`);
      const r = await nameLeft(await save(s), name.split(' ')[0] as string);
      expect(r.r.status).toBe('handed-out');
      expect(r.visible).toBeGreaterThan(100);
      expect(r.dark).toBe(0);
    });
  }
});

describe('A-X: one form drawn many times', () => {
  itPixels(withPixels('X1 a form with the name drawn 50 times: every drawing has its run and its bar'), async () => {
    const s = await source(1);
    const fm = s.c.register(s.c.flateStream(`BT /F1 8 Tf 0 0 Td (${SECRET}) Tj ET`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 12], Resources: { Font: { F1: s.helv } } }));
    const draws = Array.from({ length: 50 }, (_, i) => `q 1 0 0 1 ${40 + (i % 5) * 110} ${80 + Math.floor(i / 5) * 70} cm /Fm Do Q`).join(' ');
    content(s, 0, draws, { XObject: { Fm: fm } });
    const r = await nameLeft(await save(s), 'X1');
    expect(r.r.status).toBe('handed-out');
    expect(r.r.marks).toHaveLength(50);
    expect(r.dark).toBe(0);
  });
});

describe('B: what the text source reads against what the picture draws', () => {
  it('B1 ActualText: pdf.js reads the glyphs, not /ActualText — the visible name is a run with its box', async () => {
    const src = await only(`/Span <</ActualText (Xxxxxxxxxx)>> BDC ${T(`60 700 Td (${SECRET}) Tj`)} EMC /Span <</ActualText (${SECRET})>> BDC ${T(`60 500 Td (Yyyyy) Tj`)} EMC`);
    const read = await readPages(src);
    expect(read[0]?.items.map((i) => i.str).filter((x) => x !== '')).toEqual([SECRET, 'Yyyyy']);
    const r = await viewRun(src, { term: SECRET });
    expect(r.status).toBe('handed-out');
    expect(r.plan[0]?.whole).toBe(false);
    expect(r.plan[0]?.hits.filter((h) => h.how === 'text').map((h) => Math.round(h.place?.y0 ?? 0))).toEqual([696]);
  });

  it('B2 optional content OFF by default: its text is still a run (barred), and the picture does not draw it', async () => {
    const s = await source(1);
    const ocg = s.c.register(s.c.obj({ Type: 'OCG', Name: 'Kunde' }));
    s.doc.catalog.set(N('OCProperties'), s.c.obj({ OCGs: [ocg], D: { OFF: [ocg] } }));
    content(s, 0, `/OC /oc1 BDC ${T(`60 700 Td (${SECRET}) Tj`)} EMC`, { Properties: { oc1: ocg } });
    const src = await save(s);
    const r = await viewRun(src, { term: SECRET });
    expect(r.status).toBe('handed-out');
    expect(r.marks.map((m) => m.ort ?? 'text')).toEqual(['text']);
    if (canvasLib) expect((await renderPage(src, 1, [])).source).toBe(0);
  });
});

describe('F: the search’s false negatives', () => {
  /** A title block drawn row by row: the cell „Bauherr“ wraps its value over two lines; the cell beside it is drawn in between. */
  async function table(): Promise<Uint8Array> {
    const s = await source(2);
    content(s, 0, 'BT /F1 10 Tf 60 700 Td (Bauherr: Erika) Tj ET BT /F1 10 Tf 300 700 Td (Datum: 01.02.2026) Tj ET BT /F1 10 Tf 60 688 Td (Mustermann) Tj ET BT /F1 10 Tf 300 688 Td (Index: B) Tj ET');
    content(s, 1, 'BT /F1 10 Tf 60 700 Td (Bauherr: Erika Mustermann) Tj ET');
    return save(s);
  }

  it('F1a the same wrap without a cell drawn in between is found (drawing order)', async () => {
    const s = await source(1);
    content(s, 0, 'BT /F1 10 Tf 60 700 Td (Bauherr: Erika) Tj ET BT /F1 10 Tf 60 688 Td (Mustermann) Tj ET BT /F1 10 Tf 300 700 Td (Datum: 01.02.2026) Tj ET');
    expect(findTerm(await readPages(await save(s)), `Erika ${SECRET}`).map((f) => f.page)).toEqual([1]);
  });

  // FINDING F1 (ordinary documents, the name readable as text): term „Erika Mustermann“. Page 1 wraps the name in a
  // table cell, and the cell beside it is drawn between the two lines (row by row). Neither the drawing order („Erika“,
  // „Datum …“, „Mustermann“) nor the reading order by place (the same) holds the term: page 1 has no hit, is not
  // redacted, not listed, and the output keeps „Bauherr: Erika“ / „Mustermann“ as text; the self-check passes (it uses
  // the same matcher), and the message says the term stands in no text of the new file any more.
  // FIXED (third round): the search also reads down each column (`columnChains`): „Bauherr: Erika“ joined with the run
  // below it that it overlaps, „Mustermann“, holds the term.
  it('F1 term „Erika Mustermann“ wrapped in a table cell drawn row by row [fixed: found down the column, page 1 redacted]', async () => {
    const src = await table();
    const r = await viewRun(src, { term: `Erika ${SECRET}` });
    const out = r.bytes ? await readPages(r.bytes) : [];
    expect(r.status === 'handed-out' && (out[0]?.items.map((i) => i.str).join(' ') ?? '').includes(SECRET)).toBe(false);
    const pic = r.pictures.find((p) => p.page === 1);
    if (pic) await dumpCrop(pic, 'F1');
  });
  it('F1 (diagnosis, third round) the search finds both pages; page 1 is a picture, both runs of the name barred, the cell beside them not', async () => {
    const src = await table();
    expect(findTerm(await readPages(src), `Erika ${SECRET}`).map((f) => [f.page, f.how])).toEqual([
      [1, 'text'],
      [2, 'text'],
    ]);
    const r = await viewRun(src, { term: `Erika ${SECRET}` });
    expect(r.status).toBe('handed-out');
    expect(r.pages).toEqual([1, 2]);
    expect((await readPages(r.bytes as Uint8Array))[0]?.items.map((i) => i.str).filter((x) => (x ?? '').trim() !== '')).toEqual([]);
    const p1 = r.plan.find((p) => p.page === 1);
    expect(p1?.hits.filter((h) => h.how === 'text').map((h) => Math.round(h.place?.y0 ?? 0))).toEqual([697, 685]);
    expect(p1?.bars.some((b) => b.x1 > 290)).toBe(false);
  });

  it('F2 a Hebrew name drawn right to left (glyph names): pdf.js puts the run in logical order, found', async () => {
    const s = await source(1);
    const heb = s.c.register(s.c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: { Type: 'Encoding', BaseEncoding: 'WinAnsiEncoding', Differences: [200, N('afii57679'), N('afii57668'), N('afii57675')] } }));
    content(s, 0, 'BT /H 12 Tf 60 700 Td (\\310\\311\\312) Tj ET', { Font: { F1: s.helv, H: heb } });
    const read = await readPages(await save(s));
    expect(read[0]?.drawn.content).toBe('ןהכ');
    expect(findTerm(read, 'כהן').map((f) => [f.page, f.how])).toEqual([[1, 'text']]);
  });

  // FINDING F3 (CAD-like, the name readable): „Mustermann“ drawn glyph by glyph, last letter first (round 2's B4), on
  // text turned 90° (a vertical label reading bottom to top). The reading order sorts by y then x: it reads the letters
  // top to bottom, „nnamretsuM“ — as the drawing order does. No hit of any kind: the page is not redacted. The guide
  // promises that letters drawn one by one are found „in der Reihenfolge, in der sie auf dem Blatt stehen“.
  // FIXED (third round): the search also reads the runs of each writing direction by place along it (`orderByPlace`).
  it('F3 glyph by glyph, last letter first, turned 90° [fixed: found along its direction]', async () => {
    const s = await source(1);
    content(s, 0, `BT /F1 12 Tf ${[...SECRET].map((ch, i) => `0 1 -1 0 300 ${200 + i * 8} Tm (${ch}) Tj`).reverse().join(' ')} ET`);
    expect(findTerm(await readPages(await save(s)), SECRET).length).toBeGreaterThan(0);
  });
  it('F3 (diagnosis, third round) first letter first and last letter first are both found', async () => {
    const build = async (rev: boolean) => {
      const s = await source(1);
      const g = [...SECRET].map((ch, i) => `0 1 -1 0 300 ${200 + i * 8} Tm (${ch}) Tj`);
      content(s, 0, `BT /F1 12 Tf ${(rev ? g.reverse() : g).join(' ')} ET`);
      return findTerm(await readPages(await save(s)), SECRET).length;
    };
    expect(await build(false)).toBe(1);
    expect(await build(true)).toBe(1);
  });
});

describe('I: the plan of the pictures over every choice (no stuck refusal, no hit dropped)', () => {
  it('I1 term in text and in a pattern on page 1, an area there, the area text kept on page 3, the term on page 2: every choice', async () => {
    const s = await source(3);
    const pattern = s.c.register(s.c.flateStream(`BT /F1 14 Tf 2 6 Td (Kundin ${SECRET}) Tj ET`, { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 200, 24], XStep: 200, YStep: 24, Resources: { Font: { F1: s.helv } } }));
    content(s, 0, `${T(`60 700 Td (Hauptstrasse 12a) Tj`)} ${T(`60 600 Td (Bauherr ${SECRET}) Tj`)} q /Pattern cs /P1 scn 100 400 200 24 re f Q`, { Pattern: { P1: pattern } });
    content(s, 1, T(`60 700 Td (${SECRET} Musterstadt) Tj`));
    content(s, 2, T(`60 700 Td (Hauptstrasse 12a) Tj`));
    const src = await save(s);
    const area = { page: 1, rect: { x0: 55, y0: 695, x1: 160, y1: 715 } };
    for (const keepPages of [[], [3]])
      for (const takeOver of [[], [1]])
        for (const looked of [[], [1]]) {
          const r = await viewRun(src, { term: SECRET, areas: [area], keepPages, takeOver, looked });
          const open = uncoveredHits(r.plan);
          // refused only while a page taken over was not looked at
          expect(open.length > 0, JSON.stringify({ keepPages, takeOver, looked, open })).toBe(takeOver.length > 0 && looked.length === 0);
          // every run holding a redacted text on a picture page is in the plan with its place, and barred
          const read = await readPages(src);
          for (const p of r.plan) {
            const items = read[p.page - 1]?.items ?? [];
            const holding = items.filter((i) => (r.summary?.forbidden ?? []).some((t) => findTerm([{ page: 1, items: [i] }], t).length > 0)).length;
            expect(p.hits.filter((h) => h.how === 'text').length).toBeGreaterThanOrEqual(holding);
          }
          if (open.length === 0) expect(r.status).toBe('handed-out');
        }
  });
});

/* ---------- S: an ordinary plan proves clean, and what the proof costs ---------- */

describe('S: the pixel proof on ordinary documents', () => {
  itPixels(withPixels('S1 the example plan (vector drawing, many labels): the second drawing differs only under the bars — nothing grown; timed'), async () => {
    const { examplePdf } = await import('@lv-studio/plaene');
    const src = examplePdf();
    const t0 = performance.now();
    const r = await viewRun(src, { term: 'Gruppenraum' });
    const ms = performance.now() - t0;
    expect(r.status).toBe('handed-out');
    expect(r.plan.map((p) => [p.whole, p.pixelProof, p.grown.length])).toEqual([[false, true, 0]]);
    if (LOG) console.info('S1 example plan', JSON.stringify({ pages: r.pages, ms: Math.round(ms) }));
  });

  itPixels(withPixels('S2 twenty pages, a title block with the name on each: all proven, nothing grown; timed'), async () => {
    const s = await source(20);
    for (let i = 0; i < 20; i += 1) {
      const lines = Array.from({ length: 40 }, (_, k) => T(`60 ${780 - k * 16} Td (Position ${i + 1}.${k + 1} Innenwand Trockenbau 12,5 mm) Tj`)).join(' ');
      content(s, i, `${lines} 0.5 w 300 60 250 80 re S ${T(`310 120 Td (Bauherr: Erika ${SECRET}) Tj`)} ${T(`310 100 Td (Blatt ${i + 1}) Tj`)}`);
    }
    const t0 = performance.now();
    const r = await viewRun(await save(s), { term: SECRET });
    const ms = performance.now() - t0;
    expect(r.status).toBe('handed-out');
    expect(r.plan).toHaveLength(20);
    expect(r.plan.every((p) => !p.whole && p.pixelProof && p.grown.length === 0)).toBe(true);
    if (LOG) console.info('S2 twenty pages', JSON.stringify({ ms: Math.round(ms) }));
  });
});

/* ---------- R: attacks of the third round on the pixel proof itself ---------- */

describe('R: attacks on the pixel proof (third round)', () => {
  /** Helvetica with /Widths 150 as `/W1` (each glyph four times wider than its advance: the last letter stands beyond the run's box). */
  function narrow(s: Src): PDFRef {
    return s.c.register(s.c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding', FirstChar: 32, LastChar: 126, Widths: Array.from({ length: 95 }, () => 150) }));
  }

  /** Pixels of a written picture inside `rect` (page units) and outside its burnt boxes whose luminance is above `lum` (light on dark). */
  function lightIn(p: Picture, rect: PageRect, above: number): number {
    const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = p.transform;
    const xs = [rect.x0, rect.x1].map((x, k) => a * x + c * (k === 0 ? rect.y0 : rect.y1) + e);
    const ys = [rect.y0, rect.y1].map((y, k) => b * (k === 0 ? rect.x0 : rect.x1) + d * y + f);
    const boxes = p.boxes ?? [];
    let n = 0;
    for (let y = Math.ceil(Math.min(...ys)) + 2; y < Math.floor(Math.max(...ys)) - 2; y += 1)
      for (let x = Math.ceil(Math.min(...xs)) + 2; x < Math.floor(Math.max(...xs)) - 2; x += 1) {
        if (boxes.some((q) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h)) continue;
        if (lum(p.rgba, (y * p.width + x) * 4) > above) n += 1;
      }
    return n;
  }

  itPixels(withPixels('R1 a form holding the name drawn twice with different CTMs (one turned and three times larger): one operator, hidden in both drawings; bars grown over both'), async () => {
    const s = await source(1);
    const f = narrow(s);
    const fm = s.c.register(s.c.flateStream(`BT /W1 12 Tf 0 0 Td (${SECRET}) Tj ET`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 40], Resources: { Font: { W1: f } } }));
    content(s, 0, `q 1 0 0 1 60 700 cm /Fm Do Q q 0 3 -3 0 400 200 cm /Fm Do Q`, { XObject: { Fm: fm } });
    const r = await nameLeft(await save(s), 'R1');
    expect(r.r.marks).toHaveLength(2);
    expect(r.visible).toBeGreaterThan(500);
    expect(r.dark).toBe(0);
    expectGrown(r.r);
  });

  // Decided: one TJ shows the name and a neighbour far to its right; the whole operator is hidden, so the neighbour's
  // pixels differ too and lie outside the bars — the bars grow over the neighbour as well (more blackened, never less).
  itPixels(withPixels('R2 one TJ with the name and, far to its right, a word that is no hit: the bars grow over the neighbour too; nothing outside'), async () => {
    const src = await only(T(`60 700 Td [(${SECRET}) -20000 (Musterstadt)] TJ`));
    const read = await readPages(src);
    expect(read[0]?.items.map((i) => i.str ?? '').filter((x) => x.trim() !== '')).toEqual([SECRET, 'Musterstadt']);
    const r = await nameLeft(src, 'R2');
    expect(r.dark).toBe(0);
    expectGrown(r.r);
    // the neighbour (at x ≈ 60 + 240 + 60) lies under a grown bar, not under the name's
    const p1 = r.r.plan[0] as PlannedPicture;
    expect(p1.grown.some((g) => g.x0 < 370 && g.x1 > 425)).toBe(true);
  });

  itPixels(withPixels('R3 white text on a dark fill, the last letter beyond its box: the difference is absolute, the bar grows over the light letter'), async () => {
    const s = await source(1);
    content(s, 0, `0 g 40 560 520 120 re f 1 g BT /W1 40 Tf 60 600 Td (${SECRET}) Tj ET`, { Font: { F1: s.helv, W1: narrow(s) } });
    const r = await viewRun(await save(s), { term: SECRET });
    expect(r.status).toBe('handed-out');
    const p1 = r.plan[0] as PlannedPicture;
    expect(p1.pixelProof).toBe(true);
    expect(p1.grown.length).toBeGreaterThan(0);
    const pic = r.pictures.find((p) => p.page === 1) as Picture;
    expect(lightIn(pic, { x0: 40, y0: 560, x1: 560, y1: 680 }, 60)).toBe(0);
  });

  itPixels(withPixels('R4 a half-transparent white area over the name (the name shows through, grey): its grey pixels differ too and lie under the bars'), async () => {
    const s = await source(1);
    content(s, 0, `BT /W1 40 Tf 60 600 Td (${SECRET}) Tj ET q /GS1 gs 1 g 40 580 520 60 re f Q`, { Font: { F1: s.helv, W1: narrow(s) }, ExtGState: { GS1: { Type: 'ExtGState', ca: 0.5 } } });
    const r = await nameLeft(await save(s), 'R4');
    expect(r.visible).toBeGreaterThan(500);
    expect(r.dark).toBe(0);
    expectGrown(r.r);
  });

  // Tried: the name as a clipping path (render mode 7) through which a black area would show it. pdf.js draws a font it
  // has no file for (here Helvetica, not embedded) with the system's font and cannot clip by such glyphs: it paints
  // nothing in the area at all, so nothing of the name can show. (With an embedded font the clip would show the name;
  // hiding the operator drops the clip, the whole area then differs and lies under grown bars, or the page goes whole.)
  itPixels(withPixels('R5 the name as a clipping path (render mode 7), a black area drawn through it: pdf.js paints nothing there; handed out, nothing outside'), async () => {
    const s = await source(1);
    content(s, 0, `q BT /F1 40 Tf 7 Tr 60 600 Td (${SECRET}) Tj ET 0 g 40 580 300 60 re f Q`);
    const src = await save(s);
    expect((await renderPage(src, 1, [])).source).toBe(0);
    const r = await nameLeft(src, 'R5');
    expect(r.dark).toBe(0);
    expect(r.r.status).toBe('handed-out');
    expect(r.r.plan[0]?.pixelProof).toBe(true);
  });

  itPixels(withPixels('R6 growing would cover most of the page (a name with a stroke as wide as the page): the page is blackened whole, with the reason'), async () => {
    const r = await nameLeft(await only(`400 w BT /F1 40 Tf 2 Tr 60 400 Td (${SECRET}) Tj ET`), 'R6');
    expect(r.r.status).toBe('handed-out');
    expect(r.r.plan[0]).toMatchObject({ whole: true, overhang: 'zu-gross' });
    expect(r.r.pictures).toEqual([]);
  });
});
