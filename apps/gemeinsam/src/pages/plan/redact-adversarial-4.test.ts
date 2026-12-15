import { hiddenTextCopy, markedTextCopy, readBackWith, redactionFacts, redactionScan, verifyRedacted, writeRedacted } from '@lv-studio/pdf-aendern';
import {
  DRAWN_TEXT_OPTIONS,
  type DrawnText,
  drawnTextOf,
  findTerm,
  itemsWithOps,
  keptElsewhereOf,
  mappingProblem,
  marksOfFinds,
  opsUnderBars,
  type PageRect,
  padRect,
  type PdfTextItem,
  type PixelBox,
  type PlannedPicture,
  proofOpKey,
  proofPages,
  REDACTION_PAD,
  type RedactionMark,
  type RedactionSummary,
  sameText,
  splitPages,
  splitState,
  takeOverKey,
  uncoveredHits,
  unprovenPages,
  wordRuns,
  wordsSingly,
  redactionSummary,
  redactionPlan,
  setRedactionReleasedForTests,
} from '@lv-studio/plaene';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PDFDocument, PDFHexString, PDFName, type PDFRef, withPdfJs } from '@lv-studio/pdf-aendern/test-support';
import { TEXTS_PLANVIEWER } from '../texts-planviewer.js';
import { type PagePixels, provePictures } from './redact-proof.js';
import { openTestPdf, testCanvas, testPictures, testRenderer, textBoxPixels } from './redact-test-render.js';

// „Schwärzen“ switched on for these tests, whatever the release switch says (`release.ts` of plaene)
beforeAll(() => setRedactionReleasedForTests(true));
afterAll(() => setRedactionReleasedForTests(null));

/*
 * Fourth adversarial review of Schwärzen (PW12): attacks on what round 3 added (the pixel proof with its two copies,
 * column/direction readings, the single-words fallback). The harness mirrors the view as `redact-adversarial-3.test.ts`
 * does (`findTerm` → `marksOfFinds` → `redactionSummary` with `redactionScan` → `testPictures` (= `drawResults` →
 * `provePictures`) → `redactionPlan` with the proofs → `writeRedacted` → `verifyRedacted`, then the words of
 * `redactAndSave`). `// FINDING:` marks a working hole (skipped; its safe expectation written out). Names invented.
 */

const itPixels = it.skipIf(!testCanvas);
const px = (name: string) => `${name}${testCanvas ? '' : ' [skipped: @napi-rs/canvas cannot be loaded, no real pixels]'}`;
const DUMP = process.env.ADV_DUMP;
const LOG = !!process.env.ADV_LOG;

const N = (s: string) => PDFName.of(s);
const A4: [number, number] = [595.28, 841.89];
const W = TEXTS_PLANVIEWER.redact;

interface Src {
  doc: PDFDocument;
  c: PDFDocument['context'];
  helv: PDFRef;
  pages: ReturnType<PDFDocument['addPage']>[];
}
async function source(n = 1): Promise<Src> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const c = doc.context;
  const helv = c.register(c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
  return { doc, c, helv, pages: Array.from({ length: n }, () => doc.addPage(A4)) };
}
/** Helvetica with /Widths 150: each glyph about four times wider than its advance (the last letter stands beyond the run's box; round 3's W1). */
const narrow = (s: Src): PDFRef => s.c.register(s.c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding', FirstChar: 32, LastChar: 126, Widths: Array.from({ length: 95 }, () => 150) }));
function content(s: Src, i: number, ops: string | Uint8Array, extra: Record<string, unknown> = {}): void {
  const p = s.pages[i] as Src['pages'][number];
  p.node.set(N('Resources'), s.c.obj({ Font: { F1: s.helv }, ...extra }));
  p.node.set(N('Contents'), s.c.register(typeof ops === 'string' ? s.c.flateStream(ops) : s.c.stream(ops)));
}
const save = (s: Src) => s.doc.save({ useObjectStreams: false });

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
      const items = (await p.getTextContent()).items.filter((x) => 'str' in x) as unknown as PdfTextItem[];
      const [x0, y0, x1, y1] = p.view as number[];
      out.push({ page: i, items, annotations: await p.getAnnotations(), drawn: drawnTextOf(await p.getOperatorList(DRAWN_TEXT_OPTIONS as never)), box: { x0: x0 as number, y0: y0 as number, x1: x1 as number, y1: y1 as number } });
    }
    return out;
  });
}

/** What `provePictures` reads from the marked copy for one page (diagnosis): the reading, what the walk expects, and what the bars choose. */
async function markedRead(src: Uint8Array, pages: number[], page: number, bars: readonly PageRect[]) {
  const m = await markedTextCopy(src, pages);
  if (!m.ok) throw new Error(m.reason);
  const o = await openTestPdf(m.bytes);
  try {
    const pg = (await o.doc.getPage(page)) as { getTextContent(x: { includeMarkedContent: boolean }): Promise<{ items: unknown[] }> };
    const r = itemsWithOps((await pg.getTextContent({ includeMarkedContent: true })).items);
    const expected = m.pages.find((p) => p.page === page) ?? { sections: null, reach: [] };
    return { ...r, expected, selected: opsUnderBars(r, bars) };
  } finally {
    await o.close();
  }
}

/** The view's text hits of `term` on a page as the summary has them (one per run, its box), and their bars. */
function textHits(page: PageRead, term: string): { hits: { text: string; how: string; place: PageRect }[]; bars: PageRect[] } {
  const marks = marksOfFinds([page], findTerm([page], term), term, () => 'm');
  const hits = marks.filter((m) => !m.ort).map((m) => ({ text: term, how: 'text', place: m.rechteck }));
  return { hits, bars: hits.map((h) => padRect(h.place, REDACTION_PAD)) };
}

/* ---------- one run the way the view runs it ---------- */

interface Picture {
  page: number;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  transform: number[];
  boxes: readonly PixelBox[];
}
interface How {
  term?: string;
  areas?: { page: number; rect: PageRect }[];
  waved?: Record<string, boolean>;
  keep?: Record<string, boolean>;
  looked?: number[];
}
interface ViewRun {
  status: 'refused-summary' | 'refused-plan' | 'refused-save' | 'refused-write' | 'refused-check' | 'handed-out';
  why: string[];
  summary: RedactionSummary | null;
  plan: PlannedPicture[];
  pictures: Picture[];
  bytes: Uint8Array | null;
  /** The sentences she reads: before saving (the summary's lines this review checks) and after. */
  words: string[];
  marks: RedactionMark[];
}

async function viewRun(src: Uint8Array, how: How): Promise<ViewRun> {
  const read = await readPages(src);
  const finds = how.term ? findTerm(read, how.term) : [];
  let id = 0;
  const marks: RedactionMark[] = [...(how.term && finds.length > 0 ? marksOfFinds(read, finds, how.term, () => `m${id++}`) : []), ...(how.areas ?? []).map((a, k) => ({ id: `a${k}`, seite: a.page, rechteck: a.rect }))];
  const words: string[] = [];
  if (how.term) words.push(W.hitsMarked(how.term, marks.filter((m) => m.begriff).length));
  const none = { plan: [], pictures: [], bytes: null, words, marks };
  const facts = await redactionFacts(src);
  if (!facts.ok) return { ...none, status: 'refused-summary', why: [facts.reason], summary: null };
  const texts = read.map((p) => ({ page: p.page, items: p.items }));
  const input = { marks, texts, facts: facts.facts as never, state: { markups: [], comments: [], calibrations: new Map() } as never, name: 'Plan.pdf', drawn: read.map((p) => ({ page: p.page, drawn: p.drawn })) };
  const box = (p: number) => read.find((r) => r.page === p)?.box ?? null;
  const first = redactionSummary(input, box);
  const scan = first.forbidden.length > 0 ? await redactionScan(src, { redacted: first.marked, texts: first.forbidden }) : { ok: true as const, hits: [] };
  if (!scan.ok) return { ...none, status: 'refused-summary', why: [scan.reason], summary: null };
  const summary = redactionSummary({ ...input, scan: scan.hits }, box);
  const keep = how.keep ?? {};
  const looked = new Set(how.looked ?? []);
  const bare = redactionPlan(summary, marks, keep, (p) => looked.has(p));
  if (bare.length === 0) return { ...none, status: 'refused-summary', why: ['nothing marked'], summary };
  if (uncoveredHits(bare).length > 0) return { ...none, plan: bare, status: 'refused-plan', why: uncoveredHits(bare).map((h) => `${h.page} ${h.text} ${h.why}`), summary };
  const made = await testPictures(src, summary, marks, keep, (p) => looked.has(p), texts);
  if (made.failed) return { ...none, plan: bare, status: 'refused-plan', why: [made.failed], summary };
  const plan = made.plan;
  // the summary's sentences this review checks (redaction.tsx; fourth review: the proof's line per page)
  words.push(W.asImage(plan.length), W.pixelProof(proofPages(plan)));
  const grown = plan.filter((p) => !p.whole && p.grown.length > 0).map((p) => p.page);
  if (grown.length > 0) words.push(W.grown(grown));
  for (const p of plan) if (p.overhang) words.push(W.overhang(p.page, p.overhang));
  const pictures: Picture[] = made.images.map((img) => {
    const b = made.burnt.get(img.page) as PagePixels;
    return { page: img.page, rgba: b.data as Uint8ClampedArray, width: b.width, height: b.height, transform: [...b.transform], boxes: made.boxes.get(img.page) ?? [] };
  });
  // redactAndSave's own gates
  if (uncoveredHits(plan).length > 0) return { ...none, plan, pictures, status: 'refused-save', why: [W.lookFirst([...new Set(uncoveredHits(plan).map((h) => h.page))])], summary };
  if (unprovenPages(plan).length > 0) return { ...none, plan, pictures, status: 'refused-save', why: [W.unproven(unprovenPages(plan))], summary };
  const open = summary.split.filter((sp) => splitState(sp, how.waved ?? {}) === 'offen');
  if (open.length > 0) return { ...none, plan, pictures, status: 'refused-save', why: [W.splitOpen(open)], summary };
  const kept = keptElsewhereOf(summary, keep);
  const w = await writeRedacted(src, { images: made.images, dropOutline: [], dropLabels: [], clearInfo: true, terms: summary.forbidden, keep: kept, plan });
  if (!w.ok) return { ...none, plan, pictures, status: 'refused-write', why: [w.reason], summary };
  const back = await withPdfJs(w.bytes, (d) => readBackWith(d as never));
  const v = await verifyRedacted(w.bytes, { pages: read.length, redacted: plan.map((p) => p.page), terms: summary.terms, areaTexts: summary.areaTexts, infoCleared: true, kept }, back);
  if (!v.ok) return { ...none, plan, pictures, status: 'refused-check', why: v.findings, summary, bytes: w.bytes };
  const singly: { term: string; pages: number[] }[] = [];
  for (const term of summary.terms) {
    const on = back.pages.flatMap((p, i) => (wordsSingly(`${p.text} ${p.drawn.content}`, term) ? [i + 1] : []));
    const asked = on.filter((page) => summary.split.some((sp) => sp.page === page && sp.term === term && splitState(sp, how.waved ?? {}) === 'nicht-gemeint'));
    const notAsked = on.find((page) => !asked.includes(page));
    if (notAsked !== undefined) return { ...none, plan, pictures, status: 'refused-check', why: [W.splitNotAsked(term, notAsked)], summary };
    if (asked.length > 0) singly.push({ term, pages: asked });
  }
  words.push(W.written(summary.outName.name, false), W.wholeWritten(w.report.wholePages), W.checked(summary.terms.length, singly));
  return { status: 'handed-out', why: [], summary, plan, pictures, bytes: w.bytes, words: words.filter((x) => x !== ''), marks };
}

const lum = (d: Uint8ClampedArray, i: number) => 0.299 * (d[i] as number) + 0.587 * (d[i + 1] as number) + 0.114 * (d[i + 2] as number);

/** Dark pixels (luminance < 160) of a written picture outside its burnt boxes, inside `rect` (page units) when given. */
function darkOutside(p: Picture, rect?: PageRect): { dark: number; box: [number, number, number, number] | null } {
  let lim = { x0: 0, y0: 0, x1: p.width, y1: p.height };
  if (rect) {
    const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = p.transform;
    const pts = [
      [rect.x0, rect.y0],
      [rect.x1, rect.y0],
      [rect.x0, rect.y1],
      [rect.x1, rect.y1],
    ].map(([x = 0, y = 0]) => [a * x + c * y + e, b * x + d * y + f]);
    lim = { x0: Math.max(0, Math.floor(Math.min(...pts.map((q) => q[0] as number)))), y0: Math.max(0, Math.floor(Math.min(...pts.map((q) => q[1] as number)))), x1: Math.min(p.width, Math.ceil(Math.max(...pts.map((q) => q[0] as number)))), y1: Math.min(p.height, Math.ceil(Math.max(...pts.map((q) => q[1] as number)))) };
  }
  let dark = 0;
  const bb = [Infinity, Infinity, -Infinity, -Infinity] as [number, number, number, number];
  for (let y = lim.y0; y < lim.y1; y += 1) {
    const row = p.boxes.filter((q) => y >= q.y && y < q.y + q.h);
    for (let x = lim.x0; x < lim.x1; x += 1) {
      if (row.some((q) => x >= q.x && x < q.x + q.w)) continue;
      if (lum(p.rgba, (y * p.width + x) * 4) < 160) {
        dark += 1;
        bb[0] = Math.min(bb[0], x);
        bb[1] = Math.min(bb[1], y);
        bb[2] = Math.max(bb[2], x);
        bb[3] = Math.max(bb[3], y);
      }
    }
  }
  return { dark, box: dark > 0 ? bb : null };
}

/** With ADV_DUMP=<folder>: the picture around `rect` (page units, 40 px margin) as a PNG. */
async function dump(p: Picture, rect: PageRect, name: string): Promise<void> {
  const lib = testCanvas;
  if (!DUMP || !lib) return;
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = p.transform;
  const xs = [rect.x0, rect.x1].flatMap((x) => [rect.y0, rect.y1].map((y) => a * x + c * y + e));
  const ys = [rect.x0, rect.x1].flatMap((x) => [rect.y0, rect.y1].map((y) => b * x + d * y + f));
  const x0 = Math.max(0, Math.floor(Math.min(...xs)) - 40);
  const y0 = Math.max(0, Math.floor(Math.min(...ys)) - 40);
  const w = Math.min(p.width, Math.ceil(Math.max(...xs)) + 40) - x0;
  const h = Math.min(p.height, Math.ceil(Math.max(...ys)) + 40) - y0;
  const canvas = lib.createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y += 1) img.data.set(p.rgba.subarray(((y + y0) * p.width + x0) * 4, ((y + y0) * p.width + x0 + w) * 4), y * w * 4);
  ctx.putImageData(img, 0, 0);
  const { writeFileSync } = await import('node:fs');
  writeFileSync(`${DUMP}/${name}.png`, await canvas.encode('png'));
}
const log = (name: string, x: unknown) => {
  if (LOG) console.info(name, JSON.stringify(x));
};

/* =================================================================================================== */

describe('V: the proof can be vacuous — the marked copy reads the page in other pieces than the view', () => {
  /*
   * A label and the first word of the name as two Tj of one text object (pdf.js joins them into ONE item for the view;
   * in the marked copy each operator is wrapped in its own marked section, so pdf.js gives two items), the cell beside
   * drawn between the lines, the surname wrapped onto the next line at the cell's left edge. The view finds the term
   * down the column: the joined item overlaps the surname. The marked copy's „Erika“ item does not overlap it: no
   * reading of the marked copy holds the term, `hitOps` returns no operator and nothing unmapped, the page is „proven“
   * with an empty hidden set — both drawings are identical.
   */
  async function wrapped(surnameFont: 'F1' | 'W1'): Promise<Uint8Array> {
    const s = await source(1);
    content(
      s,
      0,
      `BT /F1 14 Tf 60 700 Td (Ansprechpartnerin: ) Tj (Erika) Tj ET BT /F1 14 Tf 380 700 Td (Datum: 01.02.2026) Tj ET BT /${surnameFont} 14 Tf 60 683 Td (Mustermann) Tj ET BT /F1 14 Tf 380 683 Td (Index: B) Tj ET`,
      { Font: { F1: s.helv, W1: narrow(s) } },
    );
    return save(s);
  }
  const TERM = 'Erika Mustermann';

  // (fourth review, fixed) the diagnosis rewritten: no second search runs on the marked copy any more; the bars choose
  it('V0 (diagnosis) the view reads one item „Ansprechpartnerin: Erika“, the marked copy two; the bars choose both Tj and the surname, not the cells beside; the reading holds up', async () => {
    const src = await wrapped('F1');
    const view = (await readPages(src))[0] as PageRead;
    expect(view.items.map((i) => i.str ?? '').filter((x) => x.trim() !== '')).toContain('Ansprechpartnerin: Erika');
    expect(findTerm([view], TERM).map((f) => f.how)).toEqual(['text']);
    const { hits, bars } = textHits(view, TERM);
    const m = await markedRead(src, [1], 1, bars);
    log('V0 marked', m.items.map((i, k) => [i.str, m.ops[k]]));
    expect(sameText(m.items, view.items)).toBe(true);
    // the copy reads the two Tj apart
    expect(m.items.map((i) => (i.str ?? '').trim()).filter((x) => x !== '')).toEqual(['Ansprechpartnerin:', 'Erika', 'Datum: 01.02.2026', 'Mustermann', 'Index: B']);
    expect(m.selected.map(proofOpKey)).toEqual(['1:0', '1:1', '1:3']);
    expect(mappingProblem({ reading: m, view: view.items, expected: m.expected, hits, selected: m.selected })).toBeNull();
  });

  // FINDING V1 (the proof proves nothing; ordinary documents reach the vacuous proof): with the surname in a font whose
  // glyphs are wider than its advances (round 3's W1), the last letters of „Mustermann“ stand beyond the run's bar, the
  // page is said to be proven („prüft, dass jeder Bildpunkt dieses Textes unter einem Balken liegt“), nothing grown,
  // handed out. Proof: V1.png.
  // FIXED (fourth review): the bars choose the operators (both Tj and the surname are hidden); the surname's last letter
  // differs beside its bar and the bar grows over it.
  itPixels(px('V1 FINDING the surname with an overhang on such a page: no pixel of it may stand outside the bars'), async () => {
    const r = await viewRun(await wrapped('W1'), { term: TERM });
    const pic = r.pictures.find((p) => p.page === 1) as Picture;
    const zone = { x0: 40, y0: 670, x1: 300, y1: 700 };
    const left = darkOutside(pic, zone);
    log('V1', { status: r.status, plan: r.plan.map((p) => [p.whole, p.pixelProof, p.grown.length]), left, words: r.words });
    await dump(pic, zone, 'V1');
    expect(r.status === 'handed-out' && left.dark > 0).toBe(false);
  });
  itPixels(px('V1 (what happens now, fourth review) handed out, page 1 proven with a bar grown over the surname’s overhang, nothing of it outside; the words name page 1 as proven'), async () => {
    const r = await viewRun(await wrapped('W1'), { term: TERM });
    const pic = r.pictures.find((p) => p.page === 1) as Picture;
    const zone = { x0: 40, y0: 670, x1: 300, y1: 700 };
    const left = darkOutside(pic, zone);
    await dump(pic, zone, 'V1');
    log('V1', { status: r.status, plan: r.plan.map((p) => [p.whole, p.pixelProof, p.grown.length]), left, words: r.words });
    expect(r.status).toBe('handed-out');
    expect(r.plan[0]).toMatchObject({ whole: false, pixelProof: true, pixelChecked: true });
    expect(r.plan[0]?.grown.length).toBeGreaterThan(0);
    expect(left.dark).toBe(0);
    expect(r.words).toContain(W.pixelProof({ proven: [1], whole: [], looked: [], lookedChecked: [] }));
  });
});

describe('V2: the vacuous proof with glyphs drawn away from their run (Type 3, d0, 3 em above: round 3’s T1b)', () => {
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
  function lifted(s: Src, lift: number): PDFRef {
    const procs: Record<string, PDFRef> = {};
    for (const [ch, rows] of Object.entries(BLOCK)) {
      const sq: string[] = [];
      for (const [r, row] of rows.entries()) for (const [k, bit] of [...row].entries()) if (bit === '1') sq.push(`${k * 100} ${lift + (6 - r) * 100} 100 100 re`);
      procs[ch] = s.c.register(s.c.flateStream(`600 0 d0 ${sq.join(' ')} f`));
    }
    const codes = Object.keys(BLOCK).map((ch) => ch.charCodeAt(0));
    const first = Math.min(...codes);
    const last = Math.max(...codes);
    const diffs: (number | PDFName)[] = Object.keys(BLOCK).flatMap((ch) => [ch.charCodeAt(0), N(ch)]);
    return s.c.register(s.c.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 500, 700], FontMatrix: [0.001, 0, 0, 0.001, 0, 0], CharProcs: procs, Encoding: { Type: 'Encoding', Differences: diffs }, FirstChar: first, LastChar: last, Widths: Array.from({ length: last - first + 1 }, () => 600), Resources: {} }));
  }
  async function build(): Promise<Uint8Array> {
    const s = await source(1);
    content(s, 0, 'BT /F1 14 Tf 60 700 Td (Ansprechpartnerin: ) Tj (Erika) Tj ET BT /F1 14 Tf 380 700 Td (Datum: 01.02.2026) Tj ET BT /T3 14 Tf 60 683 Td (MUSTERMANN) Tj ET BT /F1 14 Tf 380 683 Td (Index: B) Tj ET', { Font: { F1: s.helv, T3: lifted(s, 3000) } });
    return save(s);
  }
  // FINDING V2 (crafted font, ordinary layout): the whole surname drawn 3 em above its run; the proof is empty (V0),
  // the bar stays on the run's box, the name stands readable above it. Round 3 fixed exactly this (T1b) — on a page
  // whose term the marked copy reads, not on this one. Proof: V2.png.
  // FIXED (fourth review): the bars choose the surname's operator; hiding it shows where its glyphs are, the bars grow
  // over them (pdf.js read the hidden copy as hiding exactly that operator, so a bar without a difference under it is
  // the glyphs standing away from their run).
  itPixels(px('V2 FINDING no pixel of the surname outside the bars'), async () => {
    const r = await viewRun(await build(), { term: 'Erika Mustermann' });
    const pic = r.pictures.find((p) => p.page === 1) as Picture;
    expect(r.status === 'handed-out' && darkOutside(pic, { x0: 40, y0: 719, x1: 300, y1: 780 }).dark > 0).toBe(false);
  });
  itPixels(px('V2 (what happens now, fourth review) handed out, proven, bars grown over the lifted surname: nothing of it outside'), async () => {
    const r = await viewRun(await build(), { term: 'Erika Mustermann' });
    const pic = r.pictures.find((p) => p.page === 1) as Picture;
    // above the first line's bar: only the lifted surname is drawn there
    const left = darkOutside(pic, { x0: 40, y0: 719, x1: 300, y1: 780 });
    await dump(pic, { x0: 40, y0: 660, x1: 400, y1: 780 }, 'V2');
    log('V2', { status: r.status, plan: r.plan.map((p) => [p.whole, p.pixelProof, p.grown.length]), left });
    expect(r.status).toBe('handed-out');
    expect(r.plan[0]).toMatchObject({ whole: false, pixelProof: true, pixelChecked: true });
    expect(r.plan[0]?.grown.length).toBeGreaterThan(0);
    expect(left.dark).toBe(0);
  });
});

describe('N: the numbers of the two copies — markedTextCopy(needing) against hiddenTextCopy(the pages that mapped)', () => {
  /*
   * Page 1 holds the name in a way the marked copy cannot number (here: text after an inline image whose data ends,
   * for pdf.js, at „<01>EI“ — pdf.js does not ask for white space before EI, `contentOpSpans` does — so the walk takes
   * the following Tj for image data), plus one ordinary Tj. Page 1 is „nicht-zuordenbar“ (blackened whole: safe). But
   * the hidden copy is then made for page 2 alone, and the walk numbers page 2 from 0 instead of after page 1's one
   * operator: the operator hidden on page 2 is the one AFTER the name.
   */
  async function twoPages(): Promise<Uint8Array> {
    const s = await source(2);
    const enc = new TextEncoder();
    const p1 = new Uint8Array([
      ...enc.encode('BT /F1 12 Tf 60 760 Td (Blatt eins) Tj ET\nBI /W 1 /H 1 /BPC 8 /CS /G ID '),
      0x01,
      ...enc.encode('EI\nBT /F1 12 Tf 60 700 Td (Mustermann) Tj ET\n% EI\n'),
    ]);
    content(s, 0, p1);
    content(s, 1, 'BT /W1 40 Tf 60 600 Td (Mustermann) Tj ET BT /F1 12 Tf 60 300 Td (Anlage 1 zum Vertrag) Tj ET BT /F1 12 Tf 60 200 Td (Seite 2) Tj ET', { Font: { F1: s.helv, W1: narrow(s) } });
    return save(s);
  }

  // (fourth review, fixed) the diagnosis rewritten: page 1 now reads as pdf.js reads it (the inline image's dictionary
  // says its data is one byte), and an operator's pair is the same whatever pages a copy is made for
  it('N0 (diagnosis) page 1 is read as pdf.js reads it; on page 2 the name is (2, 0) and „Anlage 1 zum Vertrag“ (2, 1) in copies made for pages 1 and 2 or for page 2 alone; the hidden copy hides (2, 0)', async () => {
    const src = await twoPages();
    const view = await readPages(src);
    expect(view[0]?.items.map((i) => i.str ?? '')).toContain('Mustermann');
    const p1 = textHits(view[0] as PageRead, 'Mustermann');
    const m1 = await markedRead(src, [1, 2], 1, p1.bars);
    expect(mappingProblem({ reading: m1, view: view[0]?.items ?? [], expected: m1.expected, hits: p1.hits, selected: m1.selected })).toBeNull();
    for (const pages of [[1, 2], [2]]) {
      const m2 = await markedRead(src, pages, 2, textHits(view[1] as PageRead, 'Mustermann').bars);
      const named = (k: string) =>
        m2.items
          .filter((it, i) => {
            const op = m2.ops[i];
            return !!op && proofOpKey(op) === k && (it.str ?? '').trim() !== '';
          })
          .map((it) => it.str);
      expect(named('2:0')).toEqual(['Mustermann']);
      expect(named('2:1')).toEqual(['Anlage 1 zum Vertrag']);
      expect(m2.selected).toEqual([{ page: 2, index: 0 }]);
    }
    const h = await hiddenTextCopy(src, [1, 2], [{ page: 2, index: 0 }]);
    expect(h.ok && h.unwrapped).toEqual([]);
  });

  // FINDING N1 (crafted page 1, ordinary page 2): page 2 handed out „proven“; the name's operator was never hidden, the
  // proof compared the wrong text (it grew a bar over „Anlage 1 zum Vertrag“), and the name's last letters stand beside
  // its bar. Proof: N1.png.
  // FIXED (fourth review): operators are numbered per page, both copies are made for the same pages, and pdf.js must
  // read the hidden copy as hiding exactly the operators chosen; page 1's inline image is read as pdf.js reads it.
  itPixels(px('N1 FINDING page 2: no pixel of the name outside the bars'), async () => {
    const r = await viewRun(await twoPages(), { term: 'Mustermann' });
    const pic = r.pictures.find((p) => p.page === 2) as Picture;
    expect(r.status === 'handed-out' && darkOutside(pic, { x0: 40, y0: 580, x1: 300, y1: 650 }).dark > 0).toBe(false);
  });
  itPixels(px('N1 (what happens now, fourth review) both pages proven; on page 2 the bar grows over the name’s last letter, none over „Anlage 1 zum Vertrag“; nothing of the name outside'), async () => {
    const r = await viewRun(await twoPages(), { term: 'Mustermann' });
    const pic = r.pictures.find((p) => p.page === 2) as Picture;
    const zone = { x0: 40, y0: 580, x1: 300, y1: 650 };
    const left = darkOutside(pic, zone);
    await dump(pic, { x0: 40, y0: 190, x1: 300, y1: 650 }, 'N1');
    log('N1', { status: r.status, why: r.why, plan: r.plan.map((p) => [p.page, p.whole, p.pixelProof, p.overhang, p.grown.map((g) => [g.x0, g.y0, g.x1, g.y1].map(Math.round))]), left, words: r.words });
    expect(r.status).toBe('handed-out');
    expect(r.plan.map((p) => [p.page, p.whole, p.pixelChecked])).toEqual([
      [1, false, true],
      [2, false, true],
    ]);
    const p2 = r.plan[1] as PlannedPicture;
    expect(p2.grown.some((g) => g.y0 < 310 && g.y1 > 295)).toBe(false);
    expect(p2.grown.some((g) => g.y1 > 590)).toBe(true);
    expect(left.dark).toBe(0);
  });

  /**
   * (fourth review) An earlier page that cannot be mapped, for real now: its inline image holds `xEI ` followed by bytes
   * pdf.js takes for data, so pdf.js reads on to the next `EI` and the walk does not — the counts of sections differ.
   */
  async function unmappableFirst(): Promise<Uint8Array> {
    const s = await source(2);
    const enc = new TextEncoder();
    const p1 = new Uint8Array([...enc.encode('BT /F1 12 Tf 60 760 Td (Blatt eins) Tj ET\nBI /W 4 /H 1 /BPC 8 /CS /G /F /Fl ID xEI '), 0x80, 0x81, ...enc.encode(' BT /F1 12 Tf 60 650 Td (Fake) Tj ET EI\nBT /F1 12 Tf 60 700 Td (Mustermann) Tj ET\n')]);
    content(s, 0, p1);
    content(s, 1, 'BT /W1 40 Tf 60 600 Td (Mustermann) Tj ET BT /F1 12 Tf 60 300 Td (Anlage 1 zum Vertrag) Tj ET BT /F1 12 Tf 60 200 Td (Seite 2) Tj ET', { Font: { F1: s.helv, W1: narrow(s) } });
    return save(s);
  }
  it('N2 (diagnosis) page 1 cannot be mapped (pdf.js sees another number of sections than the walk numbered); page 2 still names its own operators', async () => {
    const src = await unmappableFirst();
    const view = await readPages(src);
    const p1 = textHits(view[0] as PageRead, 'Mustermann');
    const m1 = await markedRead(src, [1, 2], 1, p1.bars);
    expect(mappingProblem({ reading: m1, view: view[0]?.items ?? [], expected: m1.expected, hits: p1.hits, selected: m1.selected })).not.toBeNull();
    const m2 = await markedRead(src, [1, 2], 2, textHits(view[1] as PageRead, 'Mustermann').bars);
    expect(m2.selected).toEqual([{ page: 2, index: 0 }]);
  });
  itPixels(px('N2 an earlier page that cannot be mapped: page 1 blackened whole, page 2 hides exactly its own hit — proven, the bar over the name, nothing of it outside'), async () => {
    const r = await viewRun(await unmappableFirst(), { term: 'Mustermann' });
    log('N2', { status: r.status, why: r.why, plan: r.plan.map((p) => [p.page, p.whole, p.pixelChecked, p.overhang, p.grown.length]), words: r.words });
    expect(r.status).toBe('handed-out');
    expect(r.plan.map((p) => [p.page, p.whole, p.overhang])).toEqual([
      [1, true, 'nicht-zuordenbar'],
      [2, false, null],
    ]);
    const p2 = r.plan[1] as PlannedPicture;
    expect(p2.pixelChecked).toBe(true);
    expect(p2.grown.some((g) => g.y0 < 310 && g.y1 > 295)).toBe(false);
    expect(p2.grown.some((g) => g.y1 > 590)).toBe(true);
    const pic = r.pictures.find((p) => p.page === 2) as Picture;
    expect(darkOutside(pic, { x0: 40, y0: 580, x1: 300, y1: 650 }).dark).toBe(0);
    expect(r.words).toContain(W.pixelProof({ proven: [2], whole: [1], looked: [], lookedChecked: [] }));
  });
});

describe('O: optional content and the operators that hide', () => {
  itPixels(px("O1 the name shown by ' (next line): hidden, the line move still applies — nothing after it moves, nothing grown beyond the name"), async () => {
    const s = await source(1);
    content(s, 0, 'BT /F1 14 Tf 18 TL 60 700 Td (Kopfzeile) Tj (Mustermann) \' (Folgezeile eins) \' 2 1 (Folgezeile zwei) " ET');
    const r = await viewRun(await save(s), { term: 'Mustermann' });
    log('O1', { status: r.status, plan: r.plan.map((p) => [p.whole, p.pixelProof, p.grown]) });
    expect(r.status).toBe('handed-out');
    expect(r.plan[0]).toMatchObject({ whole: false, pixelProof: true, grown: [] });
  });

  itPixels(px('O2 the source has its own OCProperties (a group OFF by default, BaseState OFF, a group named like the tool’s, /LVSaus already in Properties): proven, nothing of the name outside'), async () => {
    const s = await source(1);
    const mine = s.c.register(s.c.obj({ Type: 'OCG', Name: 'LVS Pruefung' }));
    const other = s.c.register(s.c.obj({ Type: 'OCG', Name: 'Bemassung' }));
    s.doc.catalog.set(N('OCProperties'), s.c.obj({ OCGs: [mine, other], D: { BaseState: N('OFF'), ON: [mine, other] }, Configs: [{ BaseState: N('ON') }] }));
    content(s, 0, `/OC /LVSaus BDC BT /F1 12 Tf 60 760 Td (Kopf) Tj ET EMC /P <</MCID 0>> BDC BT /W1 40 Tf 60 600 Td (Mustermann) Tj ET EMC /OC /oc2 BDC BT /F1 12 Tf 60 300 Td (Masse) Tj ET EMC`, { Font: { F1: s.helv, W1: narrow(s) }, Properties: { LVSaus: mine, oc2: other } });
    const r = await viewRun(await save(s), { term: 'Mustermann' });
    const pic = r.pictures.find((p) => p.page === 1) as Picture;
    log('O2', { status: r.status, plan: r.plan.map((p) => [p.whole, p.pixelProof, p.grown.length, p.overhang]) });
    expect(r.status).toBe('handed-out');
    if (pic) expect(darkOutside(pic, { x0: 40, y0: 580, x1: 300, y1: 650 }).dark).toBe(0);
  });

  itPixels(px('O3 a string holding „) Tj“, a hex string, a dictionary operand and a comment before the name: the right operator is hidden'), async () => {
    const s = await source(1);
    content(s, 0, `/Span <</ActualText (x\\) Tj)>> BDC BT /F1 12 Tf 60 760 Td (a\\) Tj \\(b) Tj ET EMC % (Mustermann) Tj\nBT /W1 40 Tf 60 600 Td <4D7573746572 6D616E6E> Tj ET BT /F1 12 Tf 60 300 Td (Folgetext) Tj ET`, { Font: { F1: s.helv, W1: narrow(s) } });
    const r = await viewRun(await save(s), { term: 'Mustermann' });
    const pic = r.pictures.find((p) => p.page === 1) as Picture;
    expect(r.status).toBe('handed-out');
    expect(r.plan[0]?.pixelProof).toBe(true);
    expect(darkOutside(pic, { x0: 40, y0: 580, x1: 300, y1: 650 }).dark).toBe(0);
  });
});

describe('D: the name painted twice — once as text, once as something the search does not read as text', () => {
  /** „MUSTERMANN“ in block letters drawn as filled rectangles (vector outlines, no text), at (x, y), cell `u`. */
  const outlines = (x: number, y: number, u: number) => {
    const rows: Record<string, string[]> = {
      M: ['10001', '11011', '10101', '10001', '10001'],
      U: ['10001', '10001', '10001', '10001', '01110'],
      S: ['01111', '10000', '01110', '00001', '11110'],
      T: ['11111', '00100', '00100', '00100', '00100'],
      E: ['11111', '10000', '11110', '10000', '11111'],
      R: ['11110', '10001', '11110', '10100', '10010'],
      A: ['01110', '10001', '11111', '10001', '10001'],
      N: ['10001', '11001', '10101', '10011', '10001'],
    };
    return [...'MUSTERMANN']
      .flatMap((ch, k) => (rows[ch] as string[]).flatMap((row, r) => [...row].flatMap((bit, c) => (bit === '1' ? [`${x + (k * 6 + c) * u} ${y + (4 - r) * u} ${u} ${u} re`] : []))))
      .join(' ');
  };
  itPixels(px('D1 text „Mustermann“ found and barred; the same name as outlines beside it stays readable; the words say „soweit das Werkzeug ihn als Buchstaben lesen kann“ and ask her to look at the pictures'), async () => {
    const s = await source(1);
    content(s, 0, `BT /F1 12 Tf 60 700 Td (Bauherr: Mustermann) Tj ET 0 g ${outlines(60, 500, 3)} f`);
    const r = await viewRun(await save(s), { term: 'Mustermann' });
    const pic = r.pictures.find((p) => p.page === 1) as Picture;
    expect(r.status).toBe('handed-out');
    expect(r.plan[0]).toMatchObject({ whole: false, pixelProof: true, grown: [] });
    expect(darkOutside(pic, { x0: 50, y0: 490, x1: 260, y1: 520 }).dark).toBeGreaterThan(500);
    await dump(pic, { x0: 40, y0: 480, x1: 300, y1: 720 }, 'D1');
    log('D1 words', r.words);
    expect(r.words.join(' ')).toContain('soweit das Werkzeug ihn als Buchstaben lesen kann');
    expect(r.words.join(' ')).toContain('als Linien gezeichnet');
  });
});

describe('F: the single-words fallback and the search’s false negatives', () => {
  it('F1 „Erika¹ Mustermann“ (footnote mark between the words): not the term; the fallback asks for the page', async () => {
    const s = await source(1);
    content(s, 0, 'BT /F1 12 Tf 60 700 Td (Bauherrin Erika\\271 Mustermann) Tj ET');
    const read = await readPages(await save(s));
    expect(findTerm(read, 'Erika Mustermann')).toEqual([]);
    expect(splitPages(read, 'Erika Mustermann').map((p) => p.page)).toEqual([1]);
  });
  it('F2 „Erika M. Mustermann“ for the term „Erika Mustermann“: the fallback asks', async () => {
    const s = await source(1);
    content(s, 0, 'BT /F1 12 Tf 60 700 Td (Erika M. Mustermann) Tj ET');
    expect(splitPages(await readPages(await save(s)), 'Erika Mustermann').map((p) => p.page)).toEqual([1]);
  });
  // FINDING F3 (ordinary, silent): a term with only one word of 3+ letters („Dr. Li Mustermann“, „Al Sayed“) has no
  // fallback at all: wrapped so the tool cannot join it, nothing is found, nothing is asked, and the guide's sentence
  // („Bei einem Begriff aus mehreren Wörtern (je mindestens 3 Buchstaben …) nennt die Suche jede Seite …“) reads as if
  // such a term were covered. The search's own limit sentence does say „suchen Sie auch die einzelnen Wörter“.
  // FIXED (fourth review): the words under three letters do not count, the remaining one does: „Sayed“ alone asks.
  it('F3 „Al Sayed“ with its words standing apart: no hit, the page is asked for „Sayed“, and the head says so', async () => {
    const s = await source(1);
    content(s, 0, 'BT /F1 12 Tf 60 700 Td (Ansprechpartner Herr Al) Tj ET BT /F1 12 Tf 300 700 Td (Datum: 01.02.2026) Tj ET BT /F1 12 Tf 400 640 Td (Sayed) Tj ET');
    const read = await readPages(await save(s));
    expect(findTerm(read, 'Al Sayed')).toEqual([]);
    expect(splitPages(read, 'Al Sayed')).toEqual([{ page: 1, term: 'Al Sayed', words: ['Sayed'] }]);
    expect(W.splitHead(1, 'Al Sayed', ['Sayed'])).toBe('Das Wort „Sayed“ aus „Al Sayed“ steht auf Seite 1');
    expect(W.splitRule).toContain('Wörter unter drei Buchstaben');
  });
  it('F4 a name split across two pages: no page has both words, no fallback (the guide says it asks only when all words stand on one page)', async () => {
    const s = await source(2);
    content(s, 0, 'BT /F1 12 Tf 60 60 Td (Bauherrin: Erika) Tj ET');
    content(s, 1, 'BT /F1 12 Tf 60 780 Td (Mustermann, Musterstadt) Tj ET');
    const read = await readPages(await save(s));
    expect(findTerm(read, 'Erika Mustermann')).toEqual([]);
    expect(splitPages(read, 'Erika Mustermann')).toEqual([]);
  });
  it('F5 a name wrapped onto a centred line (no overlap with the first line’s run) with a cell between: found? (column needs overlap)', async () => {
    const s = await source(1);
    content(s, 0, 'BT /F1 12 Tf 60 700 Td (Bauherrin ist Frau Erika) Tj ET BT /F1 12 Tf 400 700 Td (Datum) Tj ET BT /F1 12 Tf 230 686 Td (Mustermann) Tj ET');
    const read = await readPages(await save(s));
    const finds = findTerm(read, 'Erika Mustermann');
    const asked = splitPages(read, 'Erika Mustermann');
    log('F5', { finds: finds.length, asked: asked.length });
    // either found or asked: never silent
    expect(finds.length + asked.length).toBeGreaterThan(0);
  });
  it('F6 a line distance of 1.8 lines with a cell between: found or asked, never silent', async () => {
    const s = await source(1);
    content(s, 0, 'BT /F1 10 Tf 60 700 Td (Bauherrin: Erika) Tj ET BT /F1 10 Tf 300 700 Td (Datum) Tj ET BT /F1 10 Tf 60 682 Td (Mustermann) Tj ET');
    const read = await readPages(await save(s));
    expect(findTerm(read, 'Erika Mustermann').length + splitPages(read, 'Erika Mustermann').length).toBeGreaterThan(0);
  });
});

describe('Z: the words she reads in three runs that end in success', () => {
  it('Z(a) a clean term redaction on an ordinary text PDF', async () => {
    const s = await source(2);
    content(s, 0, 'BT /F1 11 Tf 60 760 Td (Leistungsverzeichnis Trockenbau) Tj ET BT /F1 11 Tf 60 740 Td (Bauherrin: Erika Mustermann, Musterweg 3) Tj ET');
    content(s, 1, 'BT /F1 11 Tf 60 760 Td (Position 1.1 Innenwand) Tj ET');
    const r = await viewRun(await save(s), { term: 'Erika Mustermann' });
    log('Z(a)', r.words);
    expect(r.status).toBe('handed-out');
    expect(r.words.length).toBeGreaterThan(3);
  });
  it('Z(b) the wrapped name on page 2 that the fallback names, „nicht gemeint“ chosen', async () => {
    const s = await source(2);
    content(s, 0, 'BT /F1 11 Tf 60 740 Td (Bauherrin: Erika Mustermann) Tj ET');
    content(s, 1, 'BT /F1 11 Tf 60 740 Td (Erika M. Mustermann) Tj ET');
    const src = await save(s);
    const read = await readPages(src);
    const sp = splitPages(read, 'Erika Mustermann');
    expect(sp.map((p) => p.page)).toEqual([2]);
    const refused = await viewRun(src, { term: 'Erika Mustermann' });
    log('Z(b) open', [refused.status, refused.why]);
    expect(refused.status).toBe('refused-save');
    const r = await viewRun(src, { term: 'Erika Mustermann', waved: { 'woerter:2:Erika Mustermann': true } });
    log('Z(b)', [r.status, r.why, r.words]);
    expect(r.status).toBe('handed-out');
  });
  it('Z(b2) „Wörter einzeln schwärzen“ on page 2: what that marks, and what it does to the other pages', async () => {
    const s = await source(3);
    content(s, 0, 'BT /F1 11 Tf 60 740 Td (Bauherrin: Erika Mustermann) Tj ET');
    content(s, 1, 'BT /F1 11 Tf 60 740 Td (Erika M. Mustermann) Tj ET');
    content(s, 2, 'BT /F1 11 Tf 60 740 Td (Gutachterin Erika Beispiel) Tj ET');
    const src = await save(s);
    const read = await readPages(src);
    const p2 = read[1] as PageRead;
    const runs = wordRuns(p2.items, ['Erika', 'Mustermann']);
    // the view marks each such run's box as an area (splitMark)
    const areas = runs.flatMap((i) => {
      const it = p2.items[i] as PdfTextItem;
      const t = it.transform ?? [];
      return [{ page: 2, rect: { x0: (t[4] ?? 0) - 1, y0: (t[5] ?? 0) - 3, x1: (t[4] ?? 0) + (it.width ?? 0) + 1, y1: (t[5] ?? 0) + (it.height ?? 0) + 1 } }];
    });
    const r = await viewRun(src, { term: 'Erika Mustermann', areas });
    log('Z(b2)', { status: r.status, why: r.why, pages: r.plan.map((p) => p.page), words: r.words, split: r.summary?.split, extra: r.summary?.extra.map((e) => [e.page, e.choosable]) });
    expect(r.status).toBe('handed-out');
  });
  it('Z(c) a page taken over with her own area (a hit without a place on it)', async () => {
    const s = await source(1);
    const pattern = s.c.register(s.c.flateStream(`BT /F1 14 Tf 2 6 Td (Kundin Mustermann) Tj ET`, { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 200, 24], XStep: 200, YStep: 24, Resources: { Font: { F1: s.helv } } }));
    content(s, 0, `BT /F1 12 Tf 60 700 Td (Bauherr Mustermann) Tj ET q /Pattern cs /P1 scn 100 400 200 24 re f Q`, { Pattern: { P1: pattern } });
    const area = { page: 1, rect: { x0: 95, y0: 395, x1: 305, y1: 430 } };
    const r = await viewRun(await save(s), { term: 'Mustermann', areas: [area], keep: { [takeOverKey(1)]: true }, looked: [1] });
    log('Z(c)', [r.status, r.why, r.words]);
    expect(r.status).toBe('handed-out');
    // (fourth review) the line about the proof no longer says every page was proven: here her look holds
    expect(r.words).toContain('Seite 1: Ihre Bereiche, von Ihnen angesehen; in Bildpunkten geprüft ist dort nur der gefundene Text.');
    expect(r.words.join(' ')).not.toContain('Das Werkzeug zeichnet jede geschwärzte Seite');
  });

  it('Z(d) the line about the proof, page by page, as the planner reads it', () => {
    expect(W.pixelProof({ proven: [1, 3, 4], whole: [2], looked: [5], lookedChecked: [] })).toBe(
      'Das Werkzeug zeichnet jede geschwärzte Seite, auf der gefundener Text unter einem Balken steht, ein zweites Mal ohne diesen Text und prüft, dass jeder Bildpunkt davon unter einem Balken liegt. Für die Seiten 1, 3 und 4 in Bildpunkten geprüft. Seite 2: ganz geschwärzt. Seite 5: Ihre Bereiche, von Ihnen angesehen; hier hat das Werkzeug keine Bildpunkte geprüft.',
    );
    expect(W.pixelProof({ proven: [], whole: [2, 6], looked: [], lookedChecked: [] })).toBe('In Bildpunkten geprüft wurde keine Seite. Seiten 2 und 6: ganz geschwärzt.');
    expect(W.pixelProof({ proven: [], whole: [], looked: [], lookedChecked: [] })).toBe('In Bildpunkten geprüft wurde keine Seite.');
  });
});

/* =================================================================================================== */

describe('A4: attacks on this round’s rules (selection by bars, the fail-closed conditions, the last line)', () => {
  const ZONE = { x0: 40, y0: 580, x1: 330, y1: 660 };

  itPixels(px('A4-1 an invisible run (rendering mode 3) laid over the name: both under the bar are hidden; the name’s own pixels differ, its overhang is grown over; nothing outside'), async () => {
    const s = await source(1);
    content(s, 0, 'BT /F1 40 Tf 3 Tr 62 600 Td (Ab) Tj ET BT /W1 40 Tf 0 Tr 60 600 Td (Mustermann) Tj ET BT /F1 12 Tf 60 300 Td (Anlage) Tj ET', { Font: { F1: s.helv, W1: narrow(s) } });
    const r = await viewRun(await save(s), { term: 'Mustermann' });
    log('A4-1', { status: r.status, plan: r.plan.map((p) => [p.whole, p.pixelChecked, p.grown.length, p.overhang]) });
    expect(r.status).toBe('handed-out');
    const pic = r.pictures.find((p) => p.page === 1);
    expect(r.plan[0]?.whole || darkOutside(pic as Picture, ZONE).dark === 0).toBe(true);
    expect(r.plan[0]).toMatchObject({ whole: false, pixelChecked: true });
  });

  itPixels(px('A4-1b the name itself invisible (mode 3) under a visible decoy at its place: the decoy is under the bar and hidden with it; the name paints nothing; nothing outside'), async () => {
    const s = await source(1);
    content(s, 0, 'BT /F1 40 Tf 3 Tr 60 600 Td (Mustermann) Tj ET BT /F1 40 Tf 0 Tr 70 600 Td (Xx) Tj ET', { Font: { F1: s.helv } });
    const r = await viewRun(await save(s), { term: 'Mustermann' });
    log('A4-1b', { status: r.status, plan: r.plan.map((p) => [p.whole, p.pixelChecked, p.grown.length, p.overhang]) });
    expect(r.status).toBe('handed-out');
    const pic = r.pictures.find((p) => p.page === 1);
    expect(r.plan[0]?.whole || darkOutside(pic as Picture, ZONE).dark === 0).toBe(true);
  });

  itPixels(px('A4-1c the combination: the name in Type 3 glyphs lifted 3 em above its run, an invisible run over its bar: the bar shows no difference, yet the hiding pdf.js read is exactly the name’s and the bars grow over the lifted glyphs — or the page goes whole; nothing outside'), async () => {
    const s = await source(1);
    const procs: Record<string, PDFRef> = {};
    for (const ch of 'MUSTERAN') procs[ch] = s.c.register(s.c.flateStream(`600 0 d0 0 3000 500 700 re f`));
    const diffs: (number | PDFName)[] = [...'MUSTERAN'].flatMap((ch) => [ch.charCodeAt(0), N(ch)]);
    const t3 = s.c.register(s.c.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 500, 700], FontMatrix: [0.001, 0, 0, 0.001, 0, 0], CharProcs: procs, Encoding: { Type: 'Encoding', Differences: diffs }, FirstChar: 65, LastChar: 85, Widths: Array.from({ length: 21 }, () => 600), Resources: {} }));
    content(s, 0, 'BT /T3 14 Tf 60 600 Td (MUSTERMANN) Tj ET BT /F1 14 Tf 3 Tr 64 600 Td (Ab) Tj ET', { Font: { F1: s.helv, T3: t3 } });
    const r = await viewRun(await save(s), { term: 'Mustermann' });
    log('A4-1c', { status: r.status, plan: r.plan.map((p) => [p.whole, p.pixelChecked, p.grown.length, p.overhang]) });
    expect(r.status).toBe('handed-out');
    const pic = r.pictures.find((p) => p.page === 1);
    expect(r.plan[0]?.whole || darkOutside(pic as Picture, { x0: 40, y0: 580, x1: 330, y1: 680 }).dark === 0).toBe(true);
  });

  itPixels(px('A4-2 two hits sharing one bar (two runs of the name laid over each other, overhanging): nothing outside'), async () => {
    const s = await source(1);
    content(s, 0, 'BT /W1 40 Tf 60 600 Td (Mustermann) Tj ET BT /W1 40 Tf 64 603 Td (Mustermann) Tj ET', { Font: { F1: s.helv, W1: narrow(s) } });
    const r = await viewRun(await save(s), { term: 'Mustermann' });
    log('A4-2', { status: r.status, hits: r.plan[0]?.hits.length, plan: r.plan.map((p) => [p.whole, p.pixelChecked, p.grown.length, p.overhang]) });
    expect(r.status).toBe('handed-out');
    const pic = r.pictures.find((p) => p.page === 1);
    expect(r.plan[0]?.whole || darkOutside(pic as Picture, ZONE).dark === 0).toBe(true);
  });

  // pdf.js gives no text run for the drawing off the page, but draws it: a hit without a place, the page goes whole
  // (the rule of the pictures, before any proof). Drawn twice on the page, the form's one operator is hidden in both
  // drawings and counted twice (A4-3b).
  itPixels(px('A4-3 a form with the name drawn twice, once off the page: the drawing off the page has no run — a hit without a place, the page goes whole'), async () => {
    const s = await source(1);
    const fm = s.c.register(s.c.flateStream('BT /W1 40 Tf 0 0 Td (Mustermann) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 40], Resources: { Font: { W1: narrow(s) } } }));
    content(s, 0, 'q 1 0 0 1 60 600 cm /Fm Do Q q 1 0 0 1 60 -500 cm /Fm Do Q', { XObject: { Fm: fm } });
    const r = await viewRun(await save(s), { term: 'Mustermann' });
    log('A4-3', { status: r.status, hits: r.plan[0]?.hits, plan: r.plan.map((p) => [p.whole, p.pixelChecked, p.grown.length, p.overhang]) });
    expect(r.status).toBe('handed-out');
    expect(r.plan[0]?.hits.map((h) => h.how)).toEqual(['text', 'ohne-ort']);
    expect(r.plan[0]).toMatchObject({ whole: true, unplaced: true });
  });
  itPixels(px('A4-3b the same form drawn twice on the page, overhanging: one operator, two sections counted, hidden in both drawings; proven with bars grown over both; nothing outside'), async () => {
    const s = await source(1);
    const fm = s.c.register(s.c.flateStream('BT /W1 40 Tf 0 0 Td (Mustermann) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 40], Resources: { Font: { W1: narrow(s) } } }));
    content(s, 0, 'q 1 0 0 1 60 600 cm /Fm Do Q q 1 0 0 1 60 200 cm /Fm Do Q', { XObject: { Fm: fm } });
    const r = await viewRun(await save(s), { term: 'Mustermann' });
    log('A4-3b', { status: r.status, plan: r.plan.map((p) => [p.whole, p.pixelChecked, p.grown.length, p.overhang]) });
    expect(r.status).toBe('handed-out');
    expect(r.plan[0]).toMatchObject({ whole: false, pixelChecked: true });
    expect(r.plan[0]?.grown.length).toBeGreaterThanOrEqual(2);
    const pic = r.pictures.find((p) => p.page === 1) as Picture;
    expect(darkOutside(pic, ZONE).dark + darkOutside(pic, { x0: 40, y0: 180, x1: 330, y1: 260 }).dark).toBe(0);
  });

  itPixels(px('A4-4 her own area over a picture, no text under it, and the term elsewhere on the page: areas are no hits — proven, not whole; an area alone: nothing to prove, not refused'), async () => {
    const s = await source(2);
    const img = s.c.register(s.c.stream(new Uint8Array(16 * 16).fill(40), { Type: 'XObject', Subtype: 'Image', Width: 16, Height: 16, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
    content(s, 0, 'q 200 0 0 200 300 300 cm /Im Do Q BT /F1 12 Tf 60 700 Td (Bauherr Mustermann) Tj ET', { XObject: { Im: img } });
    content(s, 1, 'q 200 0 0 200 300 300 cm /Im Do Q BT /F1 12 Tf 60 700 Td (Grundriss EG) Tj ET', { XObject: { Im: img } });
    const area = (page: number) => ({ page, rect: { x0: 290, y0: 290, x1: 510, y1: 510 } });
    const r = await viewRun(await save(s), { term: 'Mustermann', areas: [area(1), area(2)] });
    log('A4-4', { status: r.status, plan: r.plan.map((p) => [p.page, p.whole, p.pixelProof, p.pixelChecked, p.overhang]), words: r.words });
    expect(r.status).toBe('handed-out');
    expect(r.plan.map((p) => [p.page, p.whole, p.pixelProof, p.pixelChecked])).toEqual([
      [1, false, true, true],
      [2, false, true, false],
    ]);
    expect(r.words).toContain(W.pixelProof({ proven: [1], whole: [], looked: [], lookedChecked: [] }));
  });

  itPixels(px('A4-5 a page whose only hit is in an annotation (text of the page under its rectangle): no text hit, no pixel proof needed, not refused'), async () => {
    const s = await source(1);
    content(s, 0, 'BT /F1 12 Tf 60 700 Td (Grundriss EG) Tj ET');
    const annot = s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Text', Rect: [50, 690, 200, 720], Contents: PDFHexString.fromText('Rückfrage an Frau Mustermann') }));
    s.pages[0]?.node.set(N('Annots'), s.c.obj([annot]));
    const r = await viewRun(await save(s), { term: 'Mustermann' });
    log('A4-5', { status: r.status, why: r.why, hits: r.plan[0]?.hits, plan: r.plan.map((p) => [p.whole, p.pixelProof, p.pixelChecked, p.overhang]) });
    expect(r.status).toBe('handed-out');
    expect(r.plan[0]?.hits.map((h) => h.how)).toEqual(['anmerkung']);
    expect(r.plan[0]).toMatchObject({ whole: false, pixelProof: true, overhang: null });
  });

  /** `provePictures` on page 1 of `src` for `term`, with the copies opened by `open` and drawn by `render`. */
  async function proveOne(src: Uint8Array, term: string, open: typeof openTestPdf, render = testRenderer()) {
    const page = (await readPages(src))[0] as PageRead;
    const { hits, bars } = textHits(page, term);
    const opened = await openTestPdf(src);
    try {
      return await provePictures({ source: src, doc: opened.doc, open, pages: [{ page: 1, bars, own: [], items: page.items, hits }], texts: [term], render });
    } finally {
      await opened.close();
    }
  }
  const plainName = async () => {
    const s = await source(1);
    content(s, 0, 'BT /F1 14 Tf 60 600 Td (Bauherr Mustermann) Tj ET BT /F1 12 Tf 60 300 Td (Anlage) Tj ET');
    return save(s);
  };

  it('A4-7 pdf.js cannot read the marked copy’s text: the proof is refused (`nicht-zuordenbar`), nothing drawn twice', async () => {
    const src = await plainName();
    const r = await proveOne(src, 'Mustermann', async (bytes) => {
      const o = await openTestPdf(bytes);
      return { doc: { numPages: 1, getPage: async () => ({ getTextContent: async () => Promise.reject(new Error('kaputt')) }), getOptionalContentConfig: () => o.doc.getOptionalContentConfig?.() ?? Promise.resolve(null) }, close: o.close };
    });
    expect(r.ok && r.pictures.map((p) => [p.page, p.proof.covered, p.proof.why, p.proof.checked])).toEqual([[1, false, 'nicht-zuordenbar', false]]);
  });

  it('A4-8 the last line: a second drawing that hides nothing (as if the hiding missed the hit) — the hit’s bar shows no difference, nothing grew: refused', async () => {
    const src = await plainName();
    const real = testRenderer();
    const blind = { ...real, pixels: (doc: unknown, n: number) => textBoxPixels(doc, n) };
    const r = await proveOne(src, 'Mustermann', openTestPdf, blind as never);
    expect(r.ok && r.pictures.map((p) => [p.proof.covered, p.proof.why])).toEqual([[false, 'nicht-zuordenbar']]);
    // the same with the drawing that hides: proven
    const ok = await proveOne(src, 'Mustermann', openTestPdf, { ...real, pixels: textBoxPixels } as never);
    expect(ok.ok && ok.pictures.map((p) => [p.proof.covered, p.proof.why, p.proof.checked])).toEqual([[true, null, true]]);
  });

  itPixels(px('A4-6 the source carries the tool’s own markings (a section tagged `LVSop1`, a hiding `LVShide`/OC around other text): the readings do not hold up, the page goes whole; nothing outside'), async () => {
    const s = await source(2);
    const ocg = s.c.register(s.c.obj({ Type: 'OCG', Name: 'Ebene' }));
    s.doc.catalog.set(N('OCProperties'), s.c.obj({ OCGs: [ocg], D: { ON: [ocg] } }));
    content(s, 0, '/LVSop1 <</MCID 0>> BDC BT /F1 12 Tf 60 500 Td (Fremd) Tj ET EMC BT /W1 40 Tf 60 600 Td (Mustermann) Tj ET', { Font: { F1: s.helv, W1: narrow(s) } });
    content(s, 1, '/LVShide BMC /OC /oc1 BDC BT /F1 12 Tf 60 500 Td (Anlage) Tj ET EMC EMC BT /W1 40 Tf 60 600 Td (Mustermann) Tj ET', { Font: { F1: s.helv, W1: narrow(s) }, Properties: { oc1: ocg } });
    const r = await viewRun(await save(s), { term: 'Mustermann' });
    log('A4-6', { status: r.status, plan: r.plan.map((p) => [p.page, p.whole, p.pixelChecked, p.overhang]) });
    expect(r.status).toBe('handed-out');
    expect(r.plan.map((p) => [p.page, p.whole, p.overhang])).toEqual([
      [1, true, 'nicht-zuordenbar'],
      [2, true, 'nicht-zuordenbar'],
    ]);
  });
});
