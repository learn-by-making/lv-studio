import { readBackWith, verifyRedacted, writeRedacted, redactionFacts, redactionScan, containsTerm as writerContains } from '@lv-studio/pdf-aendern';
import {
  blackenPixels,
  containsTerm,
  DRAWN_TEXT_OPTIONS,
  type DrawnText,
  drawnTextOf,
  findTerm,
  imageKey,
  keptElsewhereOf,
  marksOfFinds,
  type PageRect,
  type PdfTextItem,
  type PlannedPicture,
  pixelBoxes,
  rasterFor,
  rectCovered,
  type RedactionMark,
  type RedactionSummary,
  redactionPlan,
  redactionSummary,
  setRedactionReleasedForTests,
  takeOverKey,
  uncoveredHits,
} from '@lv-studio/plaene';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { jpegFixture, PDFDocument, PDFName, type PDFRef, PDFString, withPdfJs } from '@lv-studio/pdf-aendern/test-support';
import { testCanvas, testPictures } from './redact-test-render.js';

// „Schwärzen“ switched on for these tests, whatever the release switch says (`release.ts` of plaene)
beforeAll(() => setRedactionReleasedForTests(true));
afterAll(() => setRedactionReleasedForTests(null));

/*
 * Second adversarial review of Schwärzen (PW12), and its fixes. These runs mirror the VIEW step by step: the one search
 * (`findTerm`, the search panel's and „Alle Treffer schwärzen“'s), its marks (`marksOfFinds`), `redactionSummary` with
 * `redactionScan`, the planner's choices, the plan of the pictures (`redactionPlan`: the rule every picture keeps), a
 * renderer, `writeRedacted` with the plan (which asks the rule again), `readBackWith`, `verifyRedacted` — and then, where
 * the canvas package can be loaded, look at the PIXELS of the output with pdf.js, because a page turned into a picture
 * can still show the text. The renderer is REAL (pdf.js into an @napi-rs/canvas, annotations off, bars burnt in with
 * plaene's `pixelBoxes`/`blackenPixels`, JPEG) when the canvas loads; without it, a fixed JPEG stands in and only the
 * checks that need no pixels run (the rule itself is plain data: `uncoveredHits` of the plan, the written structure).
 * `// FINDING:` marks an attack of the review; each now runs with its safe expectation. All names are invented.
 *
 * Lives here (not in pdf-aendern): plaene and pdf-aendern are both importable only from an app.
 */

/** The canvas of @napi-rs/canvas (an optional dependency of pdfjs-dist, not declared here), when it loads (`redact-test-render.ts`). */
const canvasLib = testCanvas;
/** A test that looks at real pixels: skipped, and said so in its name, when the canvas package cannot be loaded. */
const withPixels = (name: string) => `${name}${canvasLib ? '' : ' [skipped: @napi-rs/canvas cannot be loaded, no real pixels]'}`;
const itPixels = it.skipIf(!canvasLib);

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

async function source(n = 2): Promise<Src> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const c = doc.context;
  const helv = c.register(c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
  const pages = Array.from({ length: n }, () => doc.addPage(A4));
  return { doc, c, helv, pages };
}

function content(s: Src, i: number, ops: string, extra: Record<string, unknown> = {}): void {
  const p = s.pages[i] as Src['pages'][number];
  p.node.set(N('Resources'), s.c.obj({ Font: { F1: s.helv }, ...extra }));
  p.node.set(N('Contents'), s.c.register(s.c.flateStream(ops)));
}

const line = (t: string, x = 60, y = 700, size = 12) => `BT /F1 ${size} Tf ${x} ${y} Td (${t}) Tj ET`;
const save = (s: Src) => s.doc.save({ useObjectStreams: false });

/** A tiling pattern whose cell draws `text` (no text run of pdf.js shows it). */
function patternOf(s: Src, text: string): PDFRef {
  return s.c.register(s.c.flateStream(`BT /F1 14 Tf 2 6 Td (${text}) Tj ET`, { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 200, 24], XStep: 200, YStep: 24, Resources: { Font: { F1: s.helv } } }));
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

/* ---------- a renderer: pdf.js into a canvas, bars burnt in (redact.ts `canvasRenderer`), or the fixed JPEG ---------- */

async function renderPage(bytes: Uint8Array, n: number, bars: readonly PageRect[], scaleOverride?: number): Promise<{ jpeg: Uint8Array; rgba: Uint8ClampedArray; width: number; height: number; transform: number[] }> {
  const lib = canvasLib;
  if (!lib) return { jpeg: jpegFixture(true), rgba: new Uint8ClampedArray(0), width: 0, height: 0, transform: [1, 0, 0, 1, 0, 0] };
  return withPdfJs(bytes, async (doc) => {
    const page = await doc.getPage(n);
    const one = page.getViewport({ scale: 1 });
    const r = scaleOverride ? { scale: scaleOverride, width: Math.ceil(one.width * scaleOverride), height: Math.ceil(one.height * scaleOverride) } : rasterFor(one.width, one.height);
    const viewport = page.getViewport({ scale: r.scale });
    const canvas = lib.createCanvas(r.width, r.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, r.width, r.height);
    await page.render({ canvas: canvas as never, canvasContext: ctx as never, viewport, annotationMode: 0 } as never).promise;
    const img = ctx.getImageData(0, 0, r.width, r.height);
    blackenPixels(img.data, r.width, r.height, pixelBoxes(bars, viewport.transform, r.width, r.height));
    ctx.putImageData(img, 0, 0);
    const jpeg = new Uint8Array(await canvas.encode('jpeg', 90));
    return { jpeg, rgba: img.data, width: r.width, height: r.height, transform: viewport.transform };
  });
}

/** Dark pixels (luminance < 100) of page `n` of `bytes` inside `rect` (page units), drawn by pdf.js at scale 2. */
async function darkIn(bytes: Uint8Array, n: number, rect: PageRect): Promise<number> {
  const r = await renderPage(bytes, n, [], 2);
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = r.transform;
  const pts = [
    [rect.x0, rect.y0],
    [rect.x1, rect.y1],
  ].map(([x = 0, y = 0]) => [a * x + c * y + e, b * x + d * y + f]);
  const xs = pts.map((p) => p[0] as number);
  const ys = pts.map((p) => p[1] as number);
  let dark = 0;
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(r.height, Math.ceil(Math.max(...ys))); y += 1)
    for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(r.width, Math.ceil(Math.max(...xs))); x += 1) {
      const i = (y * r.width + x) * 4;
      const lum = 0.299 * (r.rgba[i] as number) + 0.587 * (r.rgba[i + 1] as number) + 0.114 * (r.rgba[i + 2] as number);
      if (lum < 100) dark += 1;
    }
  return dark;
}

/** With ADV_DUMP=<folder>: page `n` of `bytes` as a PNG there (for a look by eye). */
async function dump(bytes: Uint8Array | null, n: number, name: string): Promise<void> {
  const dir = process.env.ADV_DUMP;
  const lib = canvasLib;
  if (!dir || !bytes || !lib) return;
  const r = await renderPage(bytes, n, [], 1.5);
  const canvas = lib.createCanvas(r.width, r.height);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(r.width, r.height);
  img.data.set(r.rgba);
  ctx.putImageData(img, 0, 0);
  const { writeFileSync } = await import('node:fs');
  writeFileSync(`${dir}/${name}.png`, await canvas.encode('png'));
}

/**
 * Whether glyphs can show in a place on a page that was turned into a picture: dark pixels (at scale 2) in columns of
 * the place that are not solid. A column under a bar (or of a page blackened whole) is solid; a white column has none.
 * (The review's first measure — dark pixels between 100 and 90 % of the place — counted a place wider than the barred
 * run as showing, its white rest included; this one looks at the columns, so a bar over the whole run is safe and a
 * glyph beside or half under a bar is not.)
 */
async function placeShows(bytes: Uint8Array, n: number, rect: PageRect): Promise<boolean> {
  const r = await renderPage(bytes, n, [], 2);
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = r.transform;
  const pts = [
    [rect.x0, rect.y0],
    [rect.x1, rect.y1],
  ].map(([x = 0, y = 0]) => [a * x + c * y + e, b * x + d * y + f]);
  const xs = pts.map((p) => p[0] as number);
  const ys = pts.map((p) => p[1] as number);
  const top = Math.max(0, Math.floor(Math.min(...ys)));
  const bottom = Math.min(r.height, Math.ceil(Math.max(...ys)));
  let loose = 0;
  for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(r.width, Math.ceil(Math.max(...xs))); x += 1) {
    let dark = 0;
    for (let y = top; y < bottom; y += 1) {
      const i = (y * r.width + x) * 4;
      if (0.299 * (r.rgba[i] as number) + 0.587 * (r.rgba[i + 1] as number) + 0.114 * (r.rgba[i + 2] as number) < 100) dark += 1;
    }
    if (dark < 0.9 * (bottom - top)) loose += dark;
  }
  return loose > 100;
}

/** The content of page `n` of `bytes` as the library reads it (its decoded content stream, as text). */
async function pageContent(bytes: Uint8Array, n: number): Promise<{ ops: string; images: number; annots: boolean }> {
  const doc = await PDFDocument.load(bytes.slice(), { updateMetadata: false });
  const page = doc.getPage(n - 1);
  const { decodePDFRawStream, PDFArray, PDFRawStream, PDFDict } = await import('@lv-studio/pdf-aendern/test-support');
  const c = doc.context.lookup(page.node.get(N('Contents')));
  const streams = c instanceof PDFArray ? c.asArray().map((x) => doc.context.lookup(x)) : [c];
  const ops = streams.map((x) => (x instanceof PDFRawStream ? new TextDecoder('latin1').decode(decodePDFRawStream(x).decode()) : '')).join('\n');
  const xo = page.node.Resources()?.lookupMaybe(N('XObject'), PDFDict);
  return { ops, images: xo?.entries().length ?? 0, annots: page.node.has(N('Annots')) };
}

/* ---------- one run the way the view runs it ---------- */

interface ViewRun {
  /** Whether the search offers „Alle Treffer schwärzen“ at all (the one search has a hit). */
  offered: boolean;
  marks: RedactionMark[];
  pages: number[];
  plan: PlannedPicture[];
  status: 'refused-summary' | 'refused-plan' | 'refused-write' | 'refused-check' | 'handed-out';
  why: string[];
  bytes: Uint8Array | null;
  summary: RedactionSummary | null;
  /** The pictures handed to the writer, by page. */
  images: { page: number; jpeg: Uint8Array }[];
}

interface How {
  term?: string;
  areas?: { page: number; rect: PageRect }[];
  keepPages?: number[];
  /** Pages the planner takes over with her areas (`takeOverKey`). */
  takeOver?: number[];
  /** Pages whose result picture she confirms she looked at. */
  looked?: number[];
}

async function viewRun(src: Uint8Array, how: How): Promise<ViewRun> {
  const read = await readPages(src);
  const finds = how.term ? findTerm(read, how.term) : [];
  const offered = how.term ? finds.length > 0 : true;
  let id = 0;
  const marks: RedactionMark[] = [...(how.term && offered ? marksOfFinds(read, finds, how.term, () => `m${id++}`) : []), ...(how.areas ?? []).map((a, k) => ({ id: `a${k}`, seite: a.page, rechteck: a.rect }))];
  const none = { offered, marks, pages: [], plan: [], bytes: null, images: [] };
  const facts = await redactionFacts(src);
  if (!facts.ok) return { ...none, status: 'refused-summary', why: [facts.reason], summary: null };
  const texts = read.map((p) => ({ page: p.page, items: p.items }));
  const drawn = read.map((p) => ({ page: p.page, drawn: p.drawn }));
  const state = { markups: [], comments: [], calibrations: new Map() } as never;
  const input = { marks, texts, facts: facts.facts as never, state, name: 'Plan.pdf', drawn };
  const first = redactionSummary(input);
  const scan = first.forbidden.length > 0 ? await redactionScan(src, { redacted: first.marked, texts: first.forbidden }) : { ok: true as const, hits: [] };
  if (!scan.ok) return { ...none, status: 'refused-summary', why: [scan.reason], summary: null };
  const summary = redactionSummary({ ...input, scan: scan.hits });
  const keep: Record<string, boolean> = {};
  for (const p of how.keepPages ?? []) keep[`seite:${p}`] = true;
  for (const p of how.takeOver ?? []) keep[takeOverKey(p)] = true;
  const looked = new Set(how.looked ?? []);
  const plan = redactionPlan(summary, marks, keep, (p) => looked.has(p));
  const pages = plan.map((p) => p.page);
  if (pages.length === 0) return { ...none, status: 'refused-summary', why: ['nothing marked'], summary };
  if (uncoveredHits(plan).length > 0) return { ...none, plan, pages, status: 'refused-plan', why: uncoveredHits(plan).map((h) => `${h.page} ${h.text} ${h.why}`), summary };
  const kept = keptElsewhereOf(summary, keep);
  // (third round) the view's way to the pictures: each drawn twice and its pixels proven under the bars
  // (`testPictures`, `provePictures`), the plan made again with the proofs — the writer refuses a plan without them
  const made = await testPictures(src, summary, marks, keep, (p) => looked.has(p), texts);
  const images = made.images;
  const w = await writeRedacted(src, { images, dropOutline: [], dropLabels: [], clearInfo: true, terms: summary.forbidden, keep: kept, plan: made.plan });
  if (!w.ok) return { ...none, plan: made.plan, pages, status: 'refused-write', why: [w.reason], summary, images };
  const back = await withPdfJs(w.bytes, (d) => readBackWith(d as never));
  const v = await verifyRedacted(w.bytes, { pages: read.length, redacted: pages, terms: summary.terms, areaTexts: summary.areaTexts, infoCleared: true, kept }, back);
  return { offered, marks, pages, plan: made.plan, status: v.ok ? 'handed-out' : 'refused-check', why: v.findings, bytes: w.bytes, summary, images };
}

/** Whether page `n` of a written file is blackened as a whole: no image, no annotation, one black fill. */
async function wholeBlack(bytes: Uint8Array | null, n: number): Promise<boolean> {
  if (!bytes) return false;
  const c = await pageContent(bytes, n);
  return c.images === 0 && !c.annots && /0 g\s+[\d.]+ [\d.]+ [\d.]+ [\d.]+ re\s+f/.test(c.ops) && !/(BT|Tj|TJ|Do)/.test(c.ops);
}

/* =================================================================================================== */

describe('A: text a page draws visibly but pdf.js gives no text run for (no place for a bar)', () => {
  /** Page 1: a title line and, below, a box filled with a tiling pattern whose cell draws `Kundin Mustermann`. */
  async function patternPage(): Promise<Uint8Array> {
    const s = await source();
    content(s, 0, `${line('Lageplan Haus 3')} q /Pattern cs /P1 scn 100 400 200 24 re f Q`, { Pattern: { P1: patternOf(s, `Kundin ${SECRET}`) } });
    content(s, 1, line(`Bauherr Erika ${SECRET}`));
    return save(s);
  }
  const PATTERN_BOX: PageRect = { x0: 100, y0: 400, x1: 300, y1: 424 };

  itPixels(withPixels('A0 (diagnosis) pdf.js: no text run for the pattern text, yet the glyphs are drawn visibly'), async () => {
    const src = await patternPage();
    const read = await readPages(src);
    expect(containsTerm(read[0]?.items.map((x) => x.str).join('') ?? '', SECRET)).toBe(false);
    expect(containsTerm(read[0]?.drawn.content ?? '', SECRET)).toBe(true);
    expect(await darkIn(src, 1, PATTERN_BOX)).toBeGreaterThan(200);
    expect(await placeShows(src, 1, PATTERN_BOX)).toBe(true);
  });

  // FINDING A1 (fixed): the page was rasterised WITH the pattern's „Kundin Mustermann“ in its pixels, no bar, and both
  // checks passed. Now the hit has no place (`ohne-ort`), so the plan blackens page 1 as a whole.
  itPixels(withPixels('A1 term „Mustermann“: page 1 becomes a picture WITHOUT a bar over the pattern text; the self-check passes'), async () => {
    const src = await patternPage();
    const r = await viewRun(src, { term: SECRET });
    await dump(r.bytes, 1, 'A1-output-page1');
    const shows = r.bytes ? await placeShows(r.bytes, 1, PATTERN_BOX) : false;
    if (process.env.ADV_LOG) console.info(JSON.stringify({ offered: r.offered, pages: r.pages, status: r.status, why: r.why, marks: r.marks.map((m) => [m.seite, m.ort ?? 'text']), shows }));
    expect(r.status === 'handed-out' && shows).toBe(false);
  });

  it('A1 (plain data) the hit in the pattern has no place: page 1 is planned whole, nothing uncovered, written as one black area', async () => {
    const r = await viewRun(await patternPage(), { term: SECRET });
    expect(r.offered).toBe(true);
    expect(r.marks.filter((m) => m.seite === 1).map((m) => m.ort)).toEqual(['ohne-ort']);
    expect(r.plan.map((p) => [p.page, p.whole])).toEqual([
      [1, true],
      [2, false],
    ]);
    expect(uncoveredHits(r.plan)).toEqual([]);
    expect(r.status).toBe('handed-out');
    expect(await wholeBlack(r.bytes, 1)).toBe(true);
    // page 2's picture came with a bar over its run
    expect(r.plan[1]?.bars.length).toBeGreaterThan(0);
  });
});

describe('A2: a Type 3 glyph that draws a name (the page shows glyph „x“, the glyph procedure draws letters)', () => {
  async function type3Page(): Promise<Uint8Array> {
    const s = await source();
    content(s, 0, line(`Bauherr Erika ${SECRET}`));
    const proc = s.c.register(s.c.flateStream(`100 0 d0 BT /F1 10 Tf 0 0 Td (Kundin ${SECRET}) Tj ET`));
    const t3 = s.c.register(
      s.c.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, -3, 1000, 10], FontMatrix: [0.1, 0, 0, 0.1, 0, 0], CharProcs: { x: proc }, Encoding: { Type: 'Encoding', Differences: [120, 'x'] }, FirstChar: 120, LastChar: 120, Widths: [100], Resources: { Font: { F1: s.helv } } }),
    );
    content(s, 1, `${line('Schnitt A-A', 60, 500)} BT /T3 12 Tf 60 400 Td (x) Tj ET`, { Font: { F1: s.helv, T3: t3 } });
    return save(s);
  }
  const T3_BOX: PageRect = { x0: 60, y0: 396, x1: 180, y1: 412 };

  // FINDING A2 (fixed): page 2, found only by redactionScan in the glyph procedure, was rasterised with no bar. The
  // scan now says what draws the hit (`glyph`): no place, so page 2 is blackened as a whole.
  itPixels(withPixels('A2 term „Mustermann“: page 2 (Type 3 glyph drawing the name) becomes a picture with the name in it, the check passes'), async () => {
    const src = await type3Page();
    expect(await darkIn(src, 2, T3_BOX)).toBeGreaterThan(200);
    expect(await placeShows(src, 2, T3_BOX)).toBe(true);
    const r = await viewRun(src, { term: SECRET });
    await dump(r.bytes, 2, 'A2-output-page2');
    const shows = r.bytes ? await placeShows(r.bytes, 2, T3_BOX) : false;
    if (process.env.ADV_LOG) console.info(JSON.stringify({ pages: r.pages, status: r.status, why: r.why, extra: r.summary?.extra, shows }));
    expect(r.status === 'handed-out' && shows).toBe(false);
  });

  it('A2 (plain data) the glyph procedure’s hit is `ohne-ort` „in einer Glyphe“: page 2 planned whole, written as one black area', async () => {
    const r = await viewRun(await type3Page(), { term: SECRET });
    expect(r.summary?.extra.map((e) => [e.page, e.found.map((f) => [f.how, f.where]), e.choosable])).toEqual([[2, [['ohne-ort', 'in einer Glyphe, die Buchstaben zeichnet']], false]]);
    expect(r.plan.find((p) => p.page === 2)?.whole).toBe(true);
    expect(r.status).toBe('handed-out');
    expect(await wholeBlack(r.bytes, 2)).toBe(true);
  });
});

describe('B: the search that offers „Alle Treffer schwärzen“ and the matcher', () => {
  // FINDING B1 (fixed): the button was gated by a plain lower-case search inside one text run. The search is now the
  // redaction's own (`findTerm`): across runs and over a hyphen at a line's end.
  it('B1 a term over two runs with a hyphen: the search offers „Alle Treffer schwärzen“', async () => {
    const s = await source();
    content(s, 0, `${line('Bauherr: Erika MUSTER-', 60, 700)} ${line('MANN, Musterstadt', 60, 686)}`);
    content(s, 1, line('Schnitt A-A'));
    const read = await readPages(await save(s));
    expect(marksOfFinds(read, findTerm(read, `Erika ${SECRET}`), `Erika ${SECRET}`, () => 'm').length).toBeGreaterThan(0);
    expect(findTerm(read, `Erika ${SECRET}`).length).toBeGreaterThan(0);
  });

  // FINDING B2 (fixed): a name only in a note's /Contents: the plain search read no annotation. The one search reads
  // the annotations' words; the note's page is marked and becomes a picture without it.
  it('B2 a term only in a note: the search offers it; nothing with the name is handed out', async () => {
    const s = await source();
    content(s, 0, line('Lageplan Haus 3'));
    content(s, 1, line('Schnitt A-A'));
    (s.pages[0] as Src['pages'][number]).node.addAnnot(s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Text', Rect: [60, 60, 80, 80], Contents: PDFString.of(`Rueckfrage an Frau ${SECRET}`) })));
    const src = await save(s);
    const read = await readPages(src);
    const offered = findTerm(read, SECRET).length > 0;
    // the planner, if told „no hit“, would redact the scale bar on page 2 only
    const r = await viewRun(src, offered ? { term: SECRET } : { areas: [{ page: 2, rect: { x0: 50, y0: 690, x1: 200, y1: 720 } }] });
    const out = r.bytes ? await readPages(r.bytes) : [];
    const leaked = out.some((p) => JSON.stringify(p.annotations).includes(SECRET));
    if (process.env.ADV_LOG) console.info(JSON.stringify({ offered, status: r.status, leaked }));
    expect(offered).toBe(true);
    expect(r.status === 'handed-out' && leaked).toBe(false);
    expect(findTerm(read, SECRET).map((f) => [f.page, f.how])).toEqual([[1, 'anmerkung']]);
  });

  /** Page `dotless` (1-based) says „Bauherrin A. Yıldız“ (ı drawn from Helvetica's /dotlessi), the other „Bauherrin: A. YILDIZ“. */
  async function turkish(dotless: 1 | 2): Promise<Uint8Array> {
    const s = await source();
    const tr = s.c.register(s.c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: { Type: 'Encoding', BaseEncoding: 'WinAnsiEncoding', Differences: [128, 'dotlessi'] } }));
    const d = s.pages[dotless - 1] as Src['pages'][number];
    d.node.set(N('Resources'), s.c.obj({ Font: { F1: s.helv, F2: tr } }));
    d.node.set(N('Contents'), s.c.register(s.c.flateStream('BT /F2 12 Tf 60 700 Td (Bauherrin A. Y\\200ld\\200z) Tj ET')));
    content(s, 2 - dotless, line('Bauherrin: A. YILDIZ'));
    return save(s);
  }
  const NAME_BOX: PageRect = { x0: 60, y0: 696, x1: 200, y1: 712 };

  // FINDING B3 (fixed): Turkish dotless ı. Case is now folded both ways („YILDIZ“ meets „Yıldız“): page 2's run is a hit
  // with its box, and gets a bar.
  itPixels(withPixels('B3 term „Yıldız“, „YILDIZ“ in capitals on page 2: the name is not readable on the output’s page 2'), async () => {
    const src = await turkish(1);
    expect((await readPages(src))[0]?.items.map((x) => x.str).join('')).toContain('Yıldız');
    // the measure sees the name where it is not covered: on the source
    expect(await placeShows(src, 2, NAME_BOX)).toBe(true);
    const r = await viewRun(src, { term: 'Yıldız' });
    await dump(r.bytes, 2, 'B3-output-page2');
    const out = r.bytes ? await readPages(r.bytes) : [];
    const shows = r.bytes ? (out[1]?.items.some((x) => (x.str ?? '').includes('YILDIZ')) ?? false) || (await placeShows(r.bytes, 2, NAME_BOX)) : false;
    if (process.env.ADV_LOG) console.info(JSON.stringify({ offered: r.offered, pages: r.pages, status: r.status, extra: r.summary?.extra, shows }));
    expect(r.status === 'handed-out' && shows).toBe(false);
  });

  // FINDING B3c (fixed): the other way round, term „YILDIZ“, page 2 „Yıldız“ (font code 0x80): a hit in the text with its box.
  itPixels(withPixels('B3c term „YILDIZ“, „Yıldız“ on page 2: the name is not readable on the output’s page 2'), async () => {
    const r = await viewRun(await turkish(2), { term: 'YILDIZ' });
    await dump(r.bytes, 2, 'B3c-output-page2');
    const out = r.bytes ? await readPages(r.bytes) : [];
    const shows = r.bytes ? (out[1]?.items.some((x) => (x.str ?? '').includes('Yıldız')) ?? false) || (await placeShows(r.bytes, 2, NAME_BOX)) : false;
    if (process.env.ADV_LOG) console.info(JSON.stringify({ offered: r.offered, pages: r.pages, status: r.status, shows, marks: r.marks, extra: r.summary?.extra }));
    expect(r.status === 'handed-out' && shows).toBe(false);
  });

  it('B3 (plain data) both spellings are hits in the text with their boxes, on both pages; every hit covered by a bar', async () => {
    for (const [dotless, term] of [
      [1, 'Yıldız'],
      [2, 'YILDIZ'],
    ] as const) {
      const r = await viewRun(await turkish(dotless), { term });
      expect(r.marks.map((m) => [m.seite, m.ort ?? 'text'])).toEqual([
        [1, 'text'],
        [2, 'text'],
      ]);
      expect(r.plan.every((p) => !p.whole && p.hits.filter((h) => h.how === 'text').every((h) => h.place && rectCovered(h.place, p.bars)))).toBe(true);
      expect(r.status).toBe('handed-out');
    }
  });

  it('B3b the two matcher copies agree on Turkish, homoglyphs, fullwidth, superscripts (and both miss the same)', async () => {
    const cases: [string, string][] = [
      ['A. YILDIZ', 'Yıldız'],
      ['A. Yıldız', 'YILDIZ'],
      ['İSTANBUL', 'istanbul'],
      ['Мustermann', 'Mustermann'],
      ['Ｍｕｓｔｅｒｍａｎｎ', 'Mustermann'],
      ['Tel. 0171²³', '017123'],
      ['Søren', 'Soren'],
      ['ǅemal', 'Dzemal'],
    ];
    for (const [text, term] of cases) expect(containsTerm(text, term), `${text} / ${term}`).toBe(writerContains(text, term));
  });

  // Was a stated limit („Buchstaben in anderer Reihenfolge gezeichnet“): a CAD export that writes each glyph with its own
  // absolute position, last letter first. The text runs are now also read in reading order by their place: found.
  it('B4 (stated limit) „Mustermann“ drawn glyph by glyph in reverse order: page 1 is redacted', async () => {
    const s = await source();
    const glyphs = [...SECRET].map((ch, i) => `1 0 0 1 ${200 + i * 8} 700 Tm (${ch}) Tj`).reverse().join(' ');
    content(s, 0, `BT /F1 12 Tf ${glyphs} ET`);
    content(s, 1, line(`Bauherr Erika ${SECRET}`));
    const r = await viewRun(await save(s), { term: SECRET });
    if (process.env.ADV_LOG) console.info(JSON.stringify({ pages: r.pages, status: r.status }));
    expect(r.status === 'handed-out' && !r.pages.includes(1)).toBe(false);
    expect(r.pages).toContain(1);
    // found by its place, with a bar over every glyph's run
    expect(r.plan[0]?.whole).toBe(false);
    expect(r.plan[0]?.hits.filter((h) => h.how === 'text')).toHaveLength(SECRET.length);
  });
});

describe('C: „behalten“ on an extra page, with a term redacted as well', () => {
  it('C1 area text kept on page 3, term „Mustermann“ on page 1 and in a note on page 3: page 3 is redacted, the term is nowhere', async () => {
    const s = await source(3);
    content(s, 0, `${line('Hauptstrasse 12a Musterstadt', 60, 700)} ${line(`Bauherr Erika ${SECRET}`, 60, 600)}`);
    content(s, 1, line('Schnitt A-A'));
    content(s, 2, line('Hauptstrasse 12a Musterstadt', 60, 700));
    (s.pages[2] as Src['pages'][number]).node.addAnnot(s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Text', Rect: [60, 60, 80, 80], Contents: PDFString.of(`an ${SECRET}`) })));
    const r = await viewRun(await save(s), { term: SECRET, areas: [{ page: 1, rect: { x0: 55, y0: 695, x1: 250, y1: 715 } }], keepPages: [3] });
    expect(r.pages).toContain(3);
    const out = r.bytes ? await readPages(r.bytes) : [];
    expect(out.some((p) => JSON.stringify(p).includes(SECRET))).toBe(false);
  });

  it('C2 area text kept on page 3: only that text stays; a second area text that only page 4 carries is still refused or redacted', async () => {
    const s = await source(4);
    content(s, 0, `${line('Hauptstrasse 12a Musterstadt', 60, 700)} ${line('Flurstueck 4711 Gemarkung Nord', 60, 600)}`);
    content(s, 1, line('Schnitt A-A'));
    content(s, 2, line('Hauptstrasse 12a Musterstadt', 60, 700));
    content(s, 3, line('Flurstueck 4711 Gemarkung Nord', 60, 700));
    const r = await viewRun(await save(s), { areas: [{ page: 1, rect: { x0: 55, y0: 595, x1: 250, y1: 715 } }], keepPages: [3, 4] });
    // page 4 kept too, knowingly: the result must say both
    if (r.status === 'handed-out') expect(r.pages).not.toContain(3);
    const out = r.bytes ? await readPages(r.bytes) : [];
    expect(out[1]?.items.map((x) => x.str).join('')).not.toContain('Hauptstrasse');
  });
});

/* ---------- D: untouched pages narrowed to what they draw: do they keep their look? ---------- */

/** Pixels that differ (any channel by more than 40) between page `a` of `x` and page `b` of `y`, both at scale 1. */
async function pixelDiff(x: Uint8Array, a: number, y: Uint8Array, b: number): Promise<number> {
  const p = await renderPage(x, a, [], 1);
  const q = await renderPage(y, b, [], 1);
  if (p.width !== q.width || p.height !== q.height) return Number.POSITIVE_INFINITY;
  let n = 0;
  for (let i = 0; i < p.rgba.length; i += 4) if ([0, 1, 2].some((k) => Math.abs((p.rgba[i + k] as number) - (q.rgba[i + k] as number)) > 40)) n += 1;
  return n;
}

/** Pixels that differ between page `n` of `x` and of `y`, drawn by pdf.js WITH annotations (as a reader shows them). */
async function withAnnotations(x: Uint8Array, y: Uint8Array, n: number): Promise<number> {
  const lib = canvasLib;
  if (!lib) return Number.POSITIVE_INFINITY;
  const draw = (bytes: Uint8Array) =>
    withPdfJs(bytes, async (doc) => {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: 1 });
      const canvas = lib.createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas: canvas as never, canvasContext: ctx as never, viewport, annotationMode: 1 } as never).promise;
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    });
  const p = await draw(x);
  const q = await draw(y);
  let d = 0;
  for (let i = 0; i < p.length; i += 4) if ([0, 1, 2].some((k) => Math.abs((p[i + k] as number) - (q[i + k] as number)) > 40)) d += 1;
  return d;
}

/** pdf.js's operators of page `n` (with annotations' appearances), and the images among them. */
const operators = (bytes: Uint8Array, n: number) =>
  withPdfJs(bytes, async (doc) => {
    const list = await (await doc.getPage(n)).getOperatorList(DRAWN_TEXT_OPTIONS as never);
    return Array.from(list.fnArray as ArrayLike<number>);
  });

describe('D: „Die anderen Seiten behalten ihr Aussehen“', () => {
  async function runOnPage1(build: (s: Src) => void): Promise<{ src: Uint8Array; r: ViewRun }> {
    const s = await source();
    content(s, 0, line('Bauherr Erika Mustermann'));
    build(s);
    const src = await save(s);
    return { src, r: await viewRun(src, { areas: [{ page: 1, rect: { x0: 55, y0: 695, x1: 250, y1: 715 } }] }) };
  }

  /** Page 2: a black square under a soft mask whose group (no resources of its own) draws the page's white image. */
  const softMask = (s: Src) => {
    const white = s.c.register(s.c.stream(new Uint8Array([255]), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
    const g = s.c.register(s.c.flateStream('q 200 0 0 200 100 300 cm /Im9 Do Q', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 600, 850], Group: { S: 'Transparency', CS: 'DeviceGray' } }));
    const gs = s.c.obj({ Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: g } });
    content(s, 1, `${line('Schnitt A-A')} q /GS1 gs 0 g 100 300 200 200 re f Q`, { ExtGState: { GS1: gs }, XObject: { Im9: white } });
  };

  // FINDING D1 (fixed): `usesWithInheritors` now follows an ExtGState's /SMask /G without resources of its own: the
  // page's image the mask draws is kept, the masked square stays.
  itPixels(withPixels('D1 a soft-mask group drawing an image from the page’s resources: page 2 looks the same'), async () => {
    const { src, r } = await runOnPage1(softMask);
    expect(r.status).toBe('handed-out');
    await dump(src, 2, 'D1-source-page2');
    await dump(r.bytes, 2, 'D1-output-page2');
    const diff = await pixelDiff(src, 2, r.bytes as Uint8Array, 2);
    if (process.env.ADV_LOG) console.info(JSON.stringify({ diff }));
    expect(diff).toBeLessThan(50);
  });

  it('D1 (plain data) page 2’s operators, the mask’s image among them, are the same before and after', async () => {
    const { src, r } = await runOnPage1(softMask);
    expect(r.status).toBe('handed-out');
    expect(await operators(r.bytes as Uint8Array, 2)).toEqual(await operators(src, 2));
  });

  // D2: a widget's appearance that takes its font from the AcroForm's /DR (no /Resources of its own; common in forms
  // filled by older tools). The new document has no AcroForm: does the field's value still show?
  it('D2 a widget appearance without resources, its font from /AcroForm /DR: page 2 looks the same', async () => {
    const s = await source();
    content(s, 0, line('Bauherr Erika Mustermann'));
    content(s, 1, line('Schnitt A-A'));
    const ap = s.c.register(s.c.flateStream('/Tx BMC BT /Helv 12 Tf 2 6 Td (Freigabe erteilt) Tj ET EMC', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 24] }));
    const w = s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of('Status'), V: PDFString.of('Freigabe erteilt'), Rect: [100, 300, 300, 324], F: 4, AP: { N: ap }, DA: PDFString.of('/Helv 12 Tf 0 g') }));
    (s.pages[1] as Src['pages'][number]).node.addAnnot(w);
    s.doc.catalog.set(N('AcroForm'), s.c.obj({ Fields: [w], DR: { Font: { Helv: s.helv } }, DA: PDFString.of('/Helv 12 Tf 0 g') }));
    const src = await save(s);
    const r = await viewRun(src, { areas: [{ page: 1, rect: { x0: 55, y0: 695, x1: 250, y1: 715 } }] });
    expect(r.status).toBe('handed-out');
    // the appearance as pdf.js draws it with annotations on (renderPage draws without): compare the drawn operator lists' glyphs and the pixels with annotations
    const before = (await readPages(src))[1]?.drawn.annotations.map((a) => a.text).join('');
    const after = (await readPages(r.bytes as Uint8Array))[1]?.drawn.annotations.map((a) => a.text).join('');
    if (process.env.ADV_LOG) console.info(JSON.stringify({ status: r.status, why: r.why, before, after }));
    expect(after).toBe(before);
    if (canvasLib) expect(await withAnnotations(src, r.bytes as Uint8Array, 2)).toBeLessThan(50);
  });
});

/* ---------- E: attacks on this round's design (the rule of the pictures) ---------- */

describe('E: attacks on the rule of the pictures', () => {
  it('E1 an area over half of a name: the whole run is barred; a forged plan with only the area is refused by the writer', async () => {
    const s = await source();
    content(s, 0, line(`Bauherr Erika ${SECRET} Musterstadt`, 60, 700));
    content(s, 1, line('Schnitt A-A'));
    const src = await save(s);
    // the planner's area reaches over „Bauherr Erika“ only
    const area = { x0: 55, y0: 695, x1: 130, y1: 715 };
    const r = await viewRun(src, { areas: [{ page: 1, rect: area }] });
    expect(r.status).toBe('handed-out');
    const p1 = r.plan[0] as PlannedPicture;
    const run = p1.hits.find((h) => h.how === 'text')?.place as PageRect;
    expect(run.x1).toBeGreaterThan(area.x1 + 50);
    expect(rectCovered(run, p1.bars)).toBe(true);
    // the same plan with the area alone as its bar: the run is not covered, and the writer refuses to write it
    const forged = [{ ...p1, bars: [area] }];
    expect(uncoveredHits(forged).map((h) => h.why)).toEqual(['ohne-balken']);
    const w = await writeRedacted(src, { images: r.images, dropOutline: [], dropLabels: [], clearInfo: true, terms: r.summary?.forbidden ?? [], plan: forged });
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.reason).toContain('an einer Stelle, die kein Balken ganz abdeckt');
  });

  it('E2 a placed hit AND a hit in a pattern of the same term on one page: the page is blackened whole, not just barred', async () => {
    const s = await source();
    content(s, 0, `${line(`Bauherr Erika ${SECRET}`)} q /Pattern cs /P1 scn 100 400 200 24 re f Q`, { Pattern: { P1: patternOf(s, `Kundin ${SECRET}`) } });
    content(s, 1, line('Schnitt A-A'));
    const r = await viewRun(await save(s), { term: SECRET });
    expect(r.marks.map((m) => m.ort ?? 'text').sort()).toEqual(['ohne-ort', 'text']);
    expect(r.plan.map((p) => [p.page, p.whole])).toEqual([[1, true]]);
    expect(r.status).toBe('handed-out');
    expect(await wholeBlack(r.bytes, 1)).toBe(true);
  });

  it('E2b the writer’s own look: a forged plan that barres the run but leaves the pattern’s page unblackened is refused', async () => {
    const s = await source();
    content(s, 0, `${line(`Bauherr Erika ${SECRET}`)} q /Pattern cs /P1 scn 100 400 200 24 re f Q`, { Pattern: { P1: patternOf(s, `Kundin ${SECRET}`) } });
    content(s, 1, line('Schnitt A-A'));
    const src = await save(s);
    const plan = [{ page: 1, whole: false, bars: [{ x0: 55, y0: 690, x1: 300, y1: 720 }], hits: [{ text: SECRET, how: 'text' as const, place: { x0: 60, y0: 695, x1: 200, y1: 712 } }], own: [], looked: false }];
    const w = await writeRedacted(src, { images: [{ page: 1, jpeg: jpegFixture(true) }], dropOutline: [], dropLabels: [], clearInfo: true, terms: [SECRET], plan });
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.reason).toContain('in einem Muster, einer Glyphe oder einer Maske');
    // without a plan at all, the same: a pattern's text on a picture page refuses
    const bare = await writeRedacted(src, { images: [{ page: 1, jpeg: jpegFixture(true) }], dropOutline: [], dropLabels: [], clearInfo: true, terms: [SECRET] });
    expect(bare.ok).toBe(false);
  });

  it('E3 an area’s text kept on page 3 is also in a note there: kept knowingly, said, and only on page 3', async () => {
    const s = await source(3);
    content(s, 0, line('Hauptstrasse 12a Musterstadt', 60, 700));
    content(s, 1, line('Schnitt A-A'));
    content(s, 2, line('Hauptstrasse 12a Musterstadt', 60, 700));
    (s.pages[2] as Src['pages'][number]).node.addAnnot(s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Text', Rect: [60, 60, 80, 80], Contents: PDFString.of('siehe Hauptstrasse 12a Musterstadt') })));
    const r = await viewRun(await save(s), { areas: [{ page: 1, rect: { x0: 55, y0: 695, x1: 250, y1: 715 } }], keepPages: [3] });
    expect(r.summary?.extra.map((e) => [e.page, e.choosable])).toEqual([[3, true]]);
    expect(r.status).toBe('handed-out');
    expect(r.pages).toEqual([1]);
    // the writer's report names the text kept on page 3 (the result sentence says it)
    expect(r.summary && keptElsewhereOf(r.summary, { 'seite:3': true })).toEqual([{ text: 'Hauptstrasse 12a Musterstadt', page: 3 }]);
    const out = await readPages(r.bytes as Uint8Array);
    expect(out.map((p) => JSON.stringify(p).includes('Hauptstrasse'))).toEqual([false, false, true]);
  });

  it('E4 a page blackened whole that carried a link whose URI names the term: no annotation, no URI, the term nowhere', async () => {
    const s = await source();
    content(s, 0, `${line('Lageplan Haus 3')} q /Pattern cs /P1 scn 100 400 200 24 re f Q`, { Pattern: { P1: patternOf(s, `Kundin ${SECRET}`) } });
    (s.pages[0] as Src['pages'][number]).node.addAnnot(s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Link', Rect: [60, 60, 200, 80], A: { S: 'URI', URI: PDFString.of(`https://example.invalid/kunden/${SECRET}`) } })));
    content(s, 1, line('Schnitt A-A'));
    const r = await viewRun(await save(s), { term: SECRET });
    expect(r.plan.map((p) => [p.page, p.whole])).toEqual([[1, true]]);
    expect(r.status).toBe('handed-out');
    expect(await wholeBlack(r.bytes, 1)).toBe(true);
    const bytes = r.bytes as Uint8Array;
    expect(new TextDecoder('latin1').decode(bytes).includes(SECRET)).toBe(false);
    expect((await readPages(bytes))[0]?.annotations).toEqual([]);
  });

  it('E5 the pictures written are the pictures planned: each image stream of the output is the JPEG handed in, byte for byte', async () => {
    const s = await source(3);
    content(s, 0, line(`Bauherr Erika ${SECRET}`));
    content(s, 1, line('Schnitt A-A'));
    content(s, 2, line(`Kundin ${SECRET}`, 60, 500));
    const r = await viewRun(await save(s), { term: SECRET });
    expect(r.status).toBe('handed-out');
    const doc = await PDFDocument.load((r.bytes as Uint8Array).slice(), { updateMetadata: false });
    const { PDFRawStream, PDFDict } = await import('@lv-studio/pdf-aendern/test-support');
    for (const img of r.images) {
      const xo = doc.getPage(img.page - 1).node.Resources()?.lookupMaybe(N('XObject'), PDFDict);
      const [, ref] = xo?.entries()[0] ?? [];
      const stream = doc.context.lookup(ref);
      if (!(stream instanceof PDFRawStream)) throw new Error(`page ${img.page} draws no image stream`);
      expect(imageKey(stream.getContents())).toBe(imageKey(img.jpeg));
    }
  });

  it('E6 a term found only in reading order by place (glyphs drawn backwards in a title block): barred, not missed', async () => {
    const s = await source();
    const glyphs = [...`Erika ${SECRET}`].map((ch, i) => `1 0 0 1 ${300 + i * 7} 120 Tm (${ch}) Tj`).reverse().join(' ');
    content(s, 0, `${line('Grundriss EG')} BT /F1 11 Tf ${glyphs} ET`);
    content(s, 1, line('Schnitt A-A'));
    const read = await readPages(await save(s));
    // in drawing order the page reads „nnamretsuM akirE“: only the order by place finds it
    expect(containsTerm(read[0]?.items.map((x) => x.str).join('') ?? '', SECRET)).toBe(false);
    expect(findTerm(read, `Erika ${SECRET}`).map((f) => [f.page, f.how])).toEqual([[1, 'text']]);
  });

  it('E7 a page with a hit without a place, taken over by the planner’s area: not written until she looked; then written with her area', async () => {
    const s = await source();
    content(s, 0, `${line('Lageplan Haus 3')} q /Pattern cs /P1 scn 100 400 200 24 re f Q`, { Pattern: { P1: patternOf(s, `Kundin ${SECRET}`) } });
    content(s, 1, line(`Bauherr Erika ${SECRET}`));
    const src = await save(s);
    const area = { page: 1, rect: { x0: 95, y0: 395, x1: 305, y1: 429 } };
    // taken over, not looked at: refused, by the plan and by the writer
    const open = await viewRun(src, { term: SECRET, areas: [area], takeOver: [1] });
    expect(open.status).toBe('refused-plan');
    expect(open.plan[0]?.whole).toBe(false);
    const w = await writeRedacted(src, { images: [1, 2].map((page) => ({ page, jpeg: jpegFixture(true) })), dropOutline: [], dropLabels: [], clearInfo: true, terms: [SECRET], plan: open.plan });
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.reason).toContain('die Seite wird nicht ganz geschwärzt');
    // looked at: written with her area, not blackened whole
    const done = await viewRun(src, { term: SECRET, areas: [area], takeOver: [1], looked: [1] });
    expect(done.status).toBe('handed-out');
    expect(await wholeBlack(done.bytes, 1)).toBe(false);
    // without an area of her own there is nothing to take over: the page stays whole
    const noArea = await viewRun(src, { term: SECRET, takeOver: [1], looked: [1] });
    expect(noArea.plan[0]?.whole).toBe(true);
  });

  itPixels(withPixels('E7 (pixels) her area over the pattern, looked at: the name is not readable in the written picture'), async () => {
    const s = await source();
    content(s, 0, `${line('Lageplan Haus 3')} q /Pattern cs /P1 scn 100 400 200 24 re f Q`, { Pattern: { P1: patternOf(s, `Kundin ${SECRET}`) } });
    content(s, 1, line(`Bauherr Erika ${SECRET}`));
    const done = await viewRun(await save(s), { term: SECRET, areas: [{ page: 1, rect: { x0: 95, y0: 395, x1: 305, y1: 429 } }], takeOver: [1], looked: [1] });
    expect(done.status).toBe('handed-out');
    expect(await placeShows(done.bytes as Uint8Array, 1, { x0: 100, y0: 400, x1: 300, y1: 424 })).toBe(false);
    // the title stays readable: the page was not blackened whole
    expect(await darkIn(done.bytes as Uint8Array, 1, { x0: 60, y0: 698, x1: 160, y1: 712 })).toBeGreaterThan(50);
  });
});
