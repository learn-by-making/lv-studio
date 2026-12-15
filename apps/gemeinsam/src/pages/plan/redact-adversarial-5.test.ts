import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { readBackWith, redactionFacts, redactionScan, unreadableChars, verifyRedacted, writeRedacted } from '@lv-studio/pdf-aendern';
import { decodedStreams, PDFDocument, PDFHexString, PDFName, type PDFRef, PDFString, withPdfJs } from '@lv-studio/pdf-aendern/test-support';
import {
  choiceDropped,
  containsTerm,
  DRAWN_TEXT_OPTIONS,
  type DrawnText,
  drawnTextOf,
  findTerm,
  keptElsewhereOf,
  marksOfFinds,
  type PageLook,
  type PageRect,
  pageLookOf,
  type PdfTextItem,
  type PixelBox,
  type PlannedPicture,
  proofPages,
  type RedactionMark,
  type RedactionSummary,
  redactionPlan,
  redactionSummary,
  SCAN_LAYER_WHERE,
  setRedactionReleasedForTests,
  splitPages,
  splitState,
  uncheckedKey,
  uncheckedOpen,
  uncoveredHits,
  unprovenPages,
  wordsSingly,
} from '@lv-studio/plaene';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEXTS_PLANVIEWER } from '../texts-planviewer.js';
import type { PagePixels } from './redact-proof.js';
import { testCanvas, testPictures } from './redact-test-render.js';

// „Schwärzen“ switched on for these tests, whatever the release switch says (`release.ts` of plaene)
beforeAll(() => setRedactionReleasedForTests(true));
afterAll(() => setRedactionReleasedForTests(null));

/*
 * Fifth adversarial review of Schwärzen (PW12): ORDINARY documents with ordinary use. The documents copy the structure
 * real producers write (an embedded TrueType font as Type 0 / CIDFontType2 / Identity-H with a ToUnicode CMap, as Word,
 * LibreOffice, Chrome and CAD exports write it; kerning TJ; a letterhead as a form XObject; per-glyph positioning in a
 * CAD title block; a scan with an invisible OCR text layer; a filled form; comments). The font program is pdf.js's own
 * Liberation Sans (pdfjs-dist/standard_fonts), wrapped by hand. The harness is round 4's `viewRun`, plus the outline and
 * labels dropped as the view drops them (`choiceDropped`, which round 4's harness left out). Names invented.
 * `// FINDING:` marks a working hole (skipped; its safe expectation written out).
 *
 * Fixed (PW12, fifth review fixes): the harness now also reads each page's look (`pageLookOf`, the view's
 * `allPageLooks`) and the characters its fonts do not map (`unreadableChars`, the view's `unmappedChars`), and refuses
 * to save while a page the planner looks at herself is undecided (`uncheckedOpen`, as `redactAndSave`). The three
 * FINDINGs run with their safe expectation unchanged; their „what happens now“ twins say the new behaviour.
 */

const itPixels = it.skipIf(!testCanvas);
const px = (name: string) => `${name}${testCanvas ? '' : ' [skipped: @napi-rs/canvas cannot be loaded, no real pixels]'}`;
const DUMP = process.env.ADV_DUMP;
const LOG = !!process.env.ADV_LOG;
const log = (name: string, x: unknown) => {
  if (LOG) console.info(name, JSON.stringify(x));
};
const N = (s: string) => PDFName.of(s);
const A4: [number, number] = [595.28, 841.89];
const A1: [number, number] = [2383.94, 1683.78];
const W = TEXTS_PLANVIEWER.redact;
const T = 120_000;

/* ---------- an embedded TrueType font as Word and CAD exports write it ---------- */

const req = createRequire(import.meta.url);
const TTF = new Uint8Array(readFileSync(req.resolve('pdfjs-dist/package.json').replace(/package\.json$/, 'standard_fonts/LiberationSans-Regular.ttf')));

function parseTtf(b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const t: Record<string, number> = {};
  for (let i = 0; i < v.getUint16(4); i += 1) {
    const o = 12 + 16 * i;
    t[String.fromCharCode(b[o] as number, b[o + 1] as number, b[o + 2] as number, b[o + 3] as number)] = v.getUint32(o + 8);
  }
  const head = t.head as number;
  const hhea = t.hhea as number;
  const hmtx = t.hmtx as number;
  const cmap = t.cmap as number;
  const upem = v.getUint16(head + 18);
  const nh = v.getUint16(hhea + 34);
  let sub = -1;
  for (let i = 0; i < v.getUint16(cmap + 2); i += 1) if (v.getUint16(cmap + 4 + 8 * i) === 3 && v.getUint16(cmap + 6 + 8 * i) === 1) sub = cmap + v.getUint32(cmap + 8 + 8 * i);
  const segX2 = v.getUint16(sub + 6);
  const ends = sub + 14;
  const starts = ends + segX2 + 2;
  const deltas = starts + segX2;
  const ranges = deltas + segX2;
  const gid = (cp: number): number => {
    for (let i = 0; i < segX2 / 2; i += 1) {
      if (cp > v.getUint16(ends + 2 * i)) continue;
      const st = v.getUint16(starts + 2 * i);
      if (cp < st) return 0;
      const d = v.getInt16(deltas + 2 * i);
      const ro = v.getUint16(ranges + 2 * i);
      if (ro === 0) return (cp + d) & 0xffff;
      const g = v.getUint16(ranges + 2 * i + ro + 2 * (cp - st));
      return g === 0 ? 0 : (g + d) & 0xffff;
    }
    return 0;
  };
  return { upem, adv: (g: number) => v.getUint16(hmtx + 4 * Math.min(g, nh - 1)), gid };
}
const FONT = parseTtf(TTF);
const CHARSET = [...Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)), ...'ÄÖÜäöüß€–©  ﬁﬂ'];
const hex4 = (n: number) => n.toString(16).padStart(4, '0').toUpperCase();
const u16 = (s: string) => [...s].map((ch) => hex4(ch.charCodeAt(0))).join('');

interface Embedded {
  ref: PDFRef;
  /** The string as glyph ids, `<…>`. */
  hex: (s: string) => string;
  /** Advance of `s` at `size`, in points. */
  width: (s: string, size: number) => number;
}
/** A Type 0 font (Identity-H, CIDFontType2, FontFile2, ToUnicode) around Liberation Sans; `omit`: characters left out of the ToUnicode CMap. */
function type0(c: PDFDocument['context'], name = 'ABCDEF+LiberationSans', omit: readonly string[] = []): Embedded {
  const used = CHARSET.map((ch) => ({ ch, g: FONT.gid(ch.codePointAt(0) as number) })).filter((x) => x.g !== 0 || x.ch === ' ');
  const w: unknown[] = [];
  for (const { g } of used) w.push(g, [Math.round((FONT.adv(g) * 1000) / FONT.upem)]);
  const uni = used
    .filter((x) => !omit.includes(x.ch))
    .map((x) => {
      // a ligature's glyph is mapped to its letters, as Word and LibreOffice write it
      const to = x.ch === 'ﬁ' ? 'fi' : x.ch === 'ﬂ' ? 'fl' : x.ch === ' ' ? ' ' : x.ch;
      return `<${hex4(x.g)}> <${u16(to)}>`;
    });
  const blocks: string[] = [];
  for (let i = 0; i < uni.length; i += 100) blocks.push(`${uni.slice(i, i + 100).length} beginbfchar\n${uni.slice(i, i + 100).join('\n')}\nendbfchar`);
  const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange\n${blocks.join('\n')}\nendcmap CMapName currentdict /CMap defineresource pop end end`;
  const file = c.register(c.flateStream(TTF, { Length1: TTF.length }));
  const desc = c.register(c.obj({ Type: 'FontDescriptor', FontName: N(name), Flags: 32, FontBBox: [-203, -303, 1050, 910], ItalicAngle: 0, Ascent: 905, Descent: -212, CapHeight: 729, StemV: 80, FontFile2: file }));
  const cid = c.register(c.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: N(name), CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 }, FontDescriptor: desc, DW: 1000, W: w as never, CIDToGIDMap: N('Identity') }));
  const ref = c.register(c.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: N(name), Encoding: N('Identity-H'), DescendantFonts: [cid], ToUnicode: c.register(c.flateStream(cmap)) }));
  const gidOf = (ch: string) => FONT.gid(ch.codePointAt(0) as number);
  return {
    ref,
    hex: (s) => `<${[...s].map((ch) => hex4(gidOf(ch))).join('')}>`,
    width: (s, size) => [...s].reduce((a, ch) => a + (FONT.adv(gidOf(ch)) * size) / FONT.upem, 0),
  };
}

/* ---------- documents ---------- */

interface Src {
  doc: PDFDocument;
  c: PDFDocument['context'];
  f: Embedded;
  pages: ReturnType<PDFDocument['addPage']>[];
}
async function source(n: number, size: [number, number] = A4, omit: readonly string[] = []): Promise<Src> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const c = doc.context;
  return { doc, c, f: type0(c, 'ABCDEF+LiberationSans', omit), pages: Array.from({ length: n }, () => doc.addPage(size)) };
}
function content(s: Src, i: number, ops: string, extra: Record<string, unknown> = {}, annots?: PDFRef[]): void {
  const p = s.pages[i] as Src['pages'][number];
  const { Font, ...rest } = extra as { Font?: Record<string, unknown> };
  p.node.set(N('Resources'), s.c.obj({ Font: { F1: s.f.ref, ...(Font ?? {}) }, ProcSet: [N('PDF'), N('Text'), N('ImageB')], ...rest }));
  p.node.set(N('Contents'), s.c.register(s.c.flateStream(ops)));
  if (annots) p.node.set(N('Annots'), s.c.obj(annots));
}
const save = (s: Src) => s.doc.save({ useObjectStreams: false });
/** One line as Word writes it: BT, absolute Tm, a TJ of hex glyph strings with kerning numbers between words. */
const wordLine = (s: Src, x: number, y: number, size: number, words: string[], gap = -20) => `BT /F1 ${size} Tf 1 0 0 1 ${x} ${y} Tm 0 g [${words.map((w) => s.f.hex(w)).join(` ${gap} `)}] TJ ET`;

function outline(s: Src, items: { title: string; page: number }[]): void {
  const root = s.c.obj({ Type: 'Outlines', Count: items.length });
  const rootRef = s.c.register(root);
  const refs = items.map((it) => s.c.register(s.c.obj({ Title: PDFHexString.fromText(it.title), Parent: rootRef, Dest: [(s.pages[it.page - 1] as Src['pages'][number]).ref, N('Fit')] })));
  refs.forEach((r, k) => {
    const d = s.c.lookup(r) as unknown as { set(k: PDFName, v: unknown): void };
    if (k > 0) d.set(N('Prev'), refs[k - 1]);
    if (k < refs.length - 1) d.set(N('Next'), refs[k + 1]);
  });
  root.set(N('First'), refs[0] as PDFRef);
  root.set(N('Last'), refs[refs.length - 1] as PDFRef);
  s.doc.catalog.set(N('Outlines'), rootRef);
}

/* ---------- reading, and one run the way the view runs it (round 4's harness) ---------- */

interface PageRead {
  page: number;
  items: PdfTextItem[];
  annotations: unknown[];
  drawn: DrawnText;
  box: PageRect;
  /** (fixes) what the page draws besides its words, as the view reads it with the drawn text (`allPageLooks`). */
  look: PageLook;
  /** (fixes) the characters pdf.js reads for codes its fonts do not map, as the view's search reads them (`unmappedChars`). */
  unreadable?: string;
}
async function readPages(bytes: Uint8Array): Promise<PageRead[]> {
  const unmapped = new Map(((await unreadableChars(bytes)) ?? []).map((x) => [x.page, x.chars]));
  return withPdfJs(bytes, async (doc) => {
    const out: PageRead[] = [];
    for (let i = 1; i <= doc.numPages; i += 1) {
      const p = await doc.getPage(i);
      const items = (await p.getTextContent()).items.filter((x) => 'str' in x) as unknown as PdfTextItem[];
      const [x0, y0, x1, y1] = p.view as number[];
      const list = await p.getOperatorList(DRAWN_TEXT_OPTIONS as never);
      const unreadable = unmapped.get(i);
      out.push({ page: i, items, annotations: await p.getAnnotations(), drawn: drawnTextOf(list), box: { x0: x0 as number, y0: y0 as number, x1: x1 as number, y1: y1 as number }, look: pageLookOf(list), ...(unreadable ? { unreadable } : {}) });
    }
    return out;
  });
}

interface Picture {
  page: number;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  transform: number[];
  boxes: readonly PixelBox[];
}
interface How {
  terms?: string[];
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
  words: string[];
  marks: RedactionMark[];
}

async function viewRun(src: Uint8Array, how: How): Promise<ViewRun> {
  const read = await readPages(src);
  let id = 0;
  const words: string[] = [];
  const marks: RedactionMark[] = [];
  for (const term of how.terms ?? []) {
    const finds = findTerm(read, term);
    const m = finds.length > 0 ? marksOfFinds(read, finds, term, () => `m${id++}`) : [];
    marks.push(...m);
    words.push(W.hitsMarked(term, m.length));
  }
  marks.push(...(how.areas ?? []).map((a, k) => ({ id: `a${k}`, seite: a.page, rechteck: a.rect })));
  const none = { plan: [], pictures: [], bytes: null, words, marks };
  const facts = await redactionFacts(src);
  if (!facts.ok) return { ...none, status: 'refused-summary', why: [facts.reason], summary: null };
  const texts = read.map((p) => ({ page: p.page, items: p.items }));
  // (fixes) with each page's look, as `prepareRedaction` hands it in
  const input = { marks, texts, facts: facts.facts as never, state: { markups: [], comments: [], calibrations: new Map() } as never, name: 'Plan.pdf', drawn: read.map((p) => ({ page: p.page, drawn: p.drawn })), looks: read.map((p) => ({ page: p.page, look: p.look })) };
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
  words.push(W.asImage(plan.length), W.pixelProof(proofPages(plan)));
  const grown = plan.filter((p) => !p.whole && p.grown.length > 0).map((p) => p.page);
  if (grown.length > 0) words.push(W.grown(grown));
  for (const p of plan) if (p.overhang) words.push(W.overhang(p.page, p.overhang));
  const pictures: Picture[] = made.images.map((img) => {
    const b = made.burnt.get(img.page) as PagePixels;
    return { page: img.page, rgba: b.data as Uint8ClampedArray, width: b.width, height: b.height, transform: [...b.transform], boxes: made.boxes.get(img.page) ?? [] };
  });
  if (uncoveredHits(plan).length > 0) return { ...none, plan, pictures, status: 'refused-save', why: [W.lookFirst([...new Set(uncoveredHits(plan).map((h) => h.page))])], summary };
  if (unprovenPages(plan).length > 0) return { ...none, plan, pictures, status: 'refused-save', why: [W.unproven(unprovenPages(plan))], summary };
  const open = summary.split.filter((sp) => splitState(sp, how.waved ?? {}) === 'offen');
  if (open.length > 0) return { ...none, plan, pictures, status: 'refused-save', why: [W.splitOpen(open)], summary };
  // (fixes) as redactAndSave: the scanned pages and the pages with unreadable characters she looks at, each decided
  const notLooked = uncheckedOpen(summary, keep);
  if (notLooked.length > 0) return { ...none, plan, pictures, status: 'refused-save', why: [W.uncheckedOpen(notLooked)], summary };
  const kept = keptElsewhereOf(summary, keep);
  // (fifth review) as redactAndSave: the bookmarks and labels the summary drops
  const dropped = (kind: string) => summary.choices.filter((c) => c.kind === kind && choiceDropped(c, keep)).map((c) => Number(c.key.slice(c.key.indexOf(':') + 1)));
  const w = await writeRedacted(src, { images: made.images, dropOutline: dropped('lesezeichen'), dropLabels: dropped('seitenname'), clearInfo: true, terms: summary.forbidden, keep: kept, plan });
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

/** Independently of the tool's self-check: where a text still stands in the written file (pdf.js text, annotations, outline, info, XMP, attachments, form fields; every decoded stream). */
async function leftIn(bytes: Uint8Array, text: string): Promise<string[]> {
  const out: string[] = [];
  await withPdfJs(bytes, async (doc) => {
    for (let i = 1; i <= doc.numPages; i += 1) {
      const p = await doc.getPage(i);
      const t = (await p.getTextContent()).items.map((x) => ('str' in x ? x.str : '')).join(' ');
      if (containsTerm(t, text)) out.push(`text p${i}`);
      if (containsTerm(JSON.stringify(await p.getAnnotations()), text)) out.push(`annotation p${i}`);
    }
    if (containsTerm(JSON.stringify((await doc.getOutline()) ?? []), text)) out.push('outline');
    const md = await doc.getMetadata();
    if (containsTerm(JSON.stringify(md.info ?? {}) + (md.metadata ? JSON.stringify([...md.metadata]) : ''), text)) out.push('info/xmp');
    if (containsTerm(JSON.stringify((await doc.getAttachments()) ?? {}), text)) out.push('attachments');
    if (containsTerm(JSON.stringify((await doc.getFieldObjects()) ?? {}), text)) out.push('fields');
  });
  for (const s of await decodedStreams(bytes)) if (containsTerm(new TextDecoder('latin1').decode(s), text)) out.push('stream bytes');
  if (containsTerm(new TextDecoder('latin1').decode(bytes), text)) out.push('file bytes');
  return out;
}

const lum = (d: Uint8ClampedArray, i: number) => 0.299 * (d[i] as number) + 0.587 * (d[i + 1] as number) + 0.114 * (d[i + 2] as number);
function toPx(p: Picture, rect: PageRect) {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = p.transform;
  const pts = [
    [rect.x0, rect.y0],
    [rect.x1, rect.y0],
    [rect.x0, rect.y1],
    [rect.x1, rect.y1],
  ].map(([x = 0, y = 0]) => [a * x + c * y + e, b * x + d * y + f]);
  return { x0: Math.max(0, Math.floor(Math.min(...pts.map((q) => q[0] as number)))), y0: Math.max(0, Math.floor(Math.min(...pts.map((q) => q[1] as number)))), x1: Math.min(p.width, Math.ceil(Math.max(...pts.map((q) => q[0] as number)))), y1: Math.min(p.height, Math.ceil(Math.max(...pts.map((q) => q[1] as number)))) };
}
/**
 * Dark pixels (luminance < 160) of a written picture outside its burnt boxes, inside `rect` (page units). (fixes) No
 * picture: the page is written blackened as a whole (one black area, nothing of the page drawn) — nothing outside.
 */
function darkOutside(p: Picture | undefined, rect: PageRect): number {
  if (!p) return 0;
  const lim = toPx(p, rect);
  let dark = 0;
  for (let y = lim.y0; y < lim.y1; y += 1) {
    const row = p.boxes.filter((q) => y >= q.y && y < q.y + q.h);
    for (let x = lim.x0; x < lim.x1; x += 1) {
      if (row.some((q) => x >= q.x && x < q.x + q.w)) continue;
      if (lum(p.rgba, (y * p.width + x) * 4) < 160) dark += 1;
    }
  }
  return dark;
}
/** The share of `rect` (page units) the burnt boxes cover; (fixes) a page blackened as a whole: all of it. */
function barredShare(p: Picture | undefined, rect: PageRect): number {
  if (!p) return 1;
  const lim = toPx(p, rect);
  let n = 0;
  let k = 0;
  for (let y = lim.y0; y < lim.y1; y += 1)
    for (let x = lim.x0; x < lim.x1; x += 1) {
      n += 1;
      if (p.boxes.some((q) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h)) k += 1;
    }
  return n === 0 ? 0 : k / n;
}
async function dump(p: Picture | undefined, rect: PageRect, name: string): Promise<void> {
  const lib = testCanvas;
  if (!DUMP || !lib || !p) return;
  const l = toPx(p, rect);
  const x0 = Math.max(0, l.x0 - 30);
  const y0 = Math.max(0, l.y0 - 30);
  const w = Math.min(p.width, l.x1 + 30) - x0;
  const h = Math.min(p.height, l.y1 + 30) - y0;
  const canvas = lib.createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y += 1) img.data.set(p.rgba.subarray(((y + y0) * p.width + x0) * 4, ((y + y0) * p.width + x0 + w) * 4), y * w * 4);
  ctx.putImageData(img, 0, 0);
  const { writeFileSync } = await import('node:fs');
  writeFileSync(`${DUMP}/${name}.png`, await canvas.encode('png'));
}
const summaryOf = (r: ViewRun) => ({ status: r.status, why: r.why, plan: r.plan.map((p) => ({ page: p.page, whole: p.whole, checked: p.pixelChecked, overhang: p.overhang, grown: p.grown.length, bars: p.bars.length })), words: r.words });

/* =================================================================================================== */

describe('E0: the embedded Type 0 font reads as Word’s does', () => {
  it('E0 pdf.js reads the Identity-H font through its ToUnicode; a mapped fi ligature reads „fi“', async () => {
    const s = await source(1);
    content(s, 0, `${wordLine(s, 72, 700, 11, ['Bauherrin:', 'Erika', 'Mustermann'])} BT /F1 11 Tf 1 0 0 1 72 680 Tm ${s.f.hex('Hoﬁnger')} Tj ET`);
    const read = await readPages(await save(s));
    const strs = read[0]?.items.map((i) => i.str) ?? [];
    log('E0', strs);
    expect(strs.join(' ')).toContain('Mustermann');
    expect(findTerm(read, 'Erika Mustermann').length).toBe(1);
    expect(findTerm(read, 'Hofinger').length).toBe(1);
  });
});

/* ---------- A1: a letter as Word writes it (two pages) ---------- */

async function wordLetter(): Promise<Uint8Array> {
  const s = await source(2);
  const f = s.f;
  // the letterhead: a logo with the firm's name, a form XObject drawn on both pages (as a pasted EMF/PDF logo is)
  const head = s.c.register(s.c.flateStream(`0.2 0.3 0.6 rg 0 0 40 40 re f 0 g BT /F1 14 Tf 50 22 Td ${f.hex('Musterbau GmbH & Co. KG')} Tj /F1 8 Tf 0 -12 Td ${f.hex('Lindenallee 3 · 12345 Beispielstadt')} Tj ET`.replace('·', '-'), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 40], Resources: { Font: { F1: f.ref } } }));
  const footer = (n: number) => `/Artifact BMC ${wordLine(s, 72, 40, 8, ['Musterbau', 'GmbH', '&', 'Co.', 'KG', '-', 'IBAN', 'DE12', '3456', '7890', '1234', '5678', '90', `-`, `Seite ${n} von 2`])} EMC`;
  const link = s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Link', Rect: [150, 556, 330, 568], Border: [0, 0, 0], A: { S: 'URI', URI: PDFString.of('mailto:erika.mustermann@example.org') } }));
  content(
    s,
    0,
    [
      `/Artifact BMC q 1 0 0 1 72 760 cm /Logo Do Q EMC`,
      `/P <</MCID 0>> BDC ${wordLine(s, 72, 690, 11, ['Frau'])} ${wordLine(s, 72, 676, 11, ['Erika', 'Mustermann'])} ${wordLine(s, 72, 662, 11, ['Lindenallee', '3'])} ${wordLine(s, 72, 648, 11, ['12345', 'Beispielstadt'])} EMC`,
      `/P <</MCID 1>> BDC ${wordLine(s, 400, 690, 9, ['Projekt-Nr.', '2026-0815'])} ${wordLine(s, 400, 678, 9, ['Tel.', '030/123', '45', '67'])} EMC`,
      `/P <</MCID 2>> BDC ${wordLine(s, 72, 610, 11, ['Sehr', 'geehrte', 'Frau', 'Mustermann,'])} EMC`,
      // justified, hyphenated at the line's end (a real hyphen), the line split over two TJ
      `/P <</MCID 3>> BDC ${wordLine(s, 72, 590, 11, ['wie', 'besprochen', 'erhalten', 'Sie', 'die', 'Unterlagen', 'für', 'Frau', 'Erika', 'Muster-'], -180)} ${wordLine(s, 72, 576, 11, ['mann', 'sowie', 'die', 'Rechnung', 'über', '12.345,67', '€.'], -60)} EMC`,
      `/P <</MCID 4>> BDC ${wordLine(s, 72, 560, 11, ['Rückfragen:', 'erika.mustermann@example.org'])} EMC`,
      // the IBAN over two lines
      `/P <</MCID 5>> BDC ${wordLine(s, 72, 530, 11, ['Bitte', 'überweisen', 'Sie', 'auf', 'IBAN', 'DE12', '3456'])} ${wordLine(s, 72, 516, 11, ['7890', '1234', '5678', '90.'])} EMC`,
      footer(1),
    ].join('\n'),
    { XObject: { Logo: head } },
    [link],
  );
  const note = s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Text', Rect: [500, 700, 520, 720], Contents: PDFHexString.fromText('Bitte Frist prüfen'), T: PDFHexString.fromText('Erika Mustermann'), Name: N('Comment') }));
  content(s, 1, [`/Artifact BMC q 1 0 0 1 72 760 cm /Logo Do Q EMC`, `/P <</MCID 0>> BDC ${wordLine(s, 72, 690, 11, ['Anlage:', 'Terminplan', 'Rohbau'])} EMC`, footer(2)].join('\n'), { XObject: { Logo: head } }, [note]);
  s.doc.setTitle('Schreiben an Erika Mustermann');
  s.doc.setAuthor('Erika Mustermann');
  s.doc.setProducer('Microsoft® Word für Microsoft 365');
  outline(s, [
    { title: 'Schreiben an Frau Erika Mustermann', page: 1 },
    { title: 'Anlage Terminplan', page: 2 },
  ]);
  return save(s);
}

describe('A1: a Word letter (Type 0 font, TJ with kerning, letterhead form, footer per page, link, comment, info, bookmarks)', () => {
  it(
    'A1a „Erika Mustermann“ → Alle Treffer schwärzen → saved: found in the address, the hyphenated line, the e-mail (text and link), the comment’s author; nothing left anywhere',
    async () => {
      const src = await wordLetter();
      const read = await readPages(src);
      const finds = findTerm(read, 'Erika Mustermann');
      log('A1a finds', finds.map((f) => [f.page, f.how, f.snippet]));
      const r = await viewRun(src, { terms: ['Erika Mustermann'] });
      log('A1a', summaryOf(r));
      expect(r.status).toBe('handed-out');
      expect(await leftIn(r.bytes as Uint8Array, 'Erika Mustermann')).toEqual([]);
      expect(await leftIn(r.bytes as Uint8Array, 'erika.mustermann')).toEqual([]);
      // the comment's author makes page 2 a picture
      expect(r.plan.map((p) => p.page)).toEqual([1, 2]);
      expect(r.plan.every((p) => !p.whole)).toBe(true);
    },
    T,
  );
  it(
    'A1b over-blackening: the bars are whole runs — the address line, the salutation … and the hyphenated two lines are barred end to end',
    async () => {
      const r = await viewRun(await wordLetter(), { terms: ['Erika Mustermann'] });
      const p1 = r.plan.find((p) => p.page === 1) as PlannedPicture;
      const widths = p1.bars.map((b) => Math.round(b.x1 - b.x0));
      log('A1b bar widths', widths);
      // the justified line holding „Erika Muster-“ is barred as a whole (≈ 450 pt for a name of ≈ 90 pt)
      expect(Math.max(...widths)).toBeGreaterThan(300);
    },
    T,
  );
  it(
    'A1c „Musterbau GmbH & Co. KG“ in the letterhead form and the footer of both pages: both pages pictures, nothing left',
    async () => {
      const r = await viewRun(await wordLetter(), { terms: ['Musterbau GmbH & Co. KG'] });
      log('A1c', summaryOf(r));
      expect(r.status).toBe('handed-out');
      expect(r.plan.map((p) => [p.page, p.whole])).toEqual([
        [1, false],
        [2, false],
      ]);
      expect(await leftIn(r.bytes as Uint8Array, 'Musterbau GmbH & Co. KG')).toEqual([]);
    },
    T,
  );
  it(
    'A1d phone, IBAN, price and project number as typed by the planner',
    async () => {
      const src = await wordLetter();
      const read = await readPages(src);
      const n = (t: string) => findTerm(read, t).map((f) => f.page);
      const got = { tel: n('030 1234567'), telIntl: n('+49 30 1234567'), iban: n('DE12 3456 7890 1234 5678 90'), price: n('12.345,67 €'), price2: n('12345,67'), project: n('2026-0815'), mail: n('erika.mustermann@example.org') };
      log('A1d', got);
      expect(got.tel).toEqual([1]);
      // the international form is not the printed one: no hit, and the search says so
      expect(got.telIntl).toEqual([]);
      expect(got.iban).toEqual([1, 1, 2]);
      expect(got.price.length).toBeGreaterThan(0);
      const r = await viewRun(src, { terms: ['030 1234567', 'DE12 3456 7890 1234 5678 90', '12.345,67 €', '2026-0815'] });
      log('A1d run', summaryOf(r));
      expect(r.status).toBe('handed-out');
      for (const t of ['0301234567', 'DE12345678901234567890', '1234567', '20260815']) expect(await leftIn(r.bytes as Uint8Array, t)).toEqual([]);
    },
    T,
  );
});

/* ---------- A2: a CAD sheet (A1 landscape, title block as a block, glyph by glyph, rotated text, layers) ---------- */

async function cadSet(): Promise<Uint8Array> {
  const s = await source(2, A1);
  const f = s.f;
  /** One glyph per BT … Tj with an absolute Tm, as AutoCAD/Archicad write TrueType text. */
  const glyphs = (x: number, y: number, size: number, text: string, rot = 0) => {
    const c = Math.cos((rot * Math.PI) / 180);
    const sn = Math.sin((rot * Math.PI) / 180);
    let at = 0;
    return [...text]
      .map((ch) => {
        const gx = x + c * at;
        const gy = y + sn * at;
        at += f.width(ch, size);
        return ch === ' ' ? '' : `BT /F1 ${size} Tf ${c.toFixed(4)} ${sn.toFixed(4)} ${(-sn).toFixed(4)} ${c.toFixed(4)} ${gx.toFixed(3)} ${gy.toFixed(3)} Tm ${f.hex(ch)} Tj ET`;
      })
      .join('\n');
  };
  const field = (y: number, label: string, value: string) => `0.25 w 0 ${y - 4} 480 14 re S ${glyphs(4, y, 6, label)} ${glyphs(90, y, 9, value)}`;
  const block = s.c.register(
    s.c.flateStream(
      [`/OC /oc1 BDC`, field(150, 'Bauherr', 'Erika Mustermann'), field(136, 'Anschrift', 'Lindenallee 3, 12345 Beispielstadt'), field(122, 'Planverfasser', 'Musterbau GmbH & Co. KG'), field(108, 'Projekt', 'Kita Lerchenbühl, Neubau'), field(94, 'Plan-Nr.', 'A-101 Grundriss EG'), `EMC`].join('\n'),
      { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 480, 170], Resources: { Font: { F1: f.ref }, Properties: { oc1: s.c.register(s.c.obj({ Type: 'OCG', Name: 'A-Plankopf' })) } } },
    ),
  );
  const geo = Array.from({ length: 40 }, (_, k) => `${200 + k * 40} 300 m ${200 + k * 40} 1300 l`).join(' ');
  for (const i of [0, 1])
    content(
      s,
      i,
      [
        `q 0.5 w ${geo} S Q`,
        `q 1 0 0 1 1860 40 cm /TB Do Q`,
        // a room label and the firm's name written vertically along the sheet's edge, glyph by glyph
        glyphs(600, 800, 12, 'Büro 0.12  24,50 m²'),
        glyphs(2340, 300, 10, 'Musterbau GmbH & Co. KG - Planstand 01.02.2026', 90),
      ].join('\n'),
      { XObject: { TB: block } },
    );
  s.doc.catalog.set(N('OCProperties'), s.c.obj({ OCGs: [], D: { Order: [] } }));
  return save(s);
}

describe('A2: a CAD sheet set (A1, title block form, glyph by glyph, vertical text)', () => {
  it(
    'A2a „Erika Mustermann“ in the title block of both sheets: found glyph by glyph, both sheets pictures, proven, not whole; nothing left',
    async () => {
      const src = await cadSet();
      const read = await readPages(src);
      log('A2a items', read[0]?.items.slice(0, 6).map((i) => i.str));
      const r = await viewRun(src, { terms: ['Erika Mustermann'] });
      log('A2a', summaryOf(r));
      expect(r.status).toBe('handed-out');
      expect(r.plan.map((p) => [p.page, p.whole, p.pixelChecked])).toEqual([
        [1, false, true],
        [2, false, true],
      ]);
      expect(await leftIn(r.bytes as Uint8Array, 'Erika Mustermann')).toEqual([]);
      const pic = r.pictures[0] as Picture;
      // the Bauherr field: nothing dark outside the bars in the value's place
      await dump(pic, { x0: 1860, y0: 120, x1: 2100, y1: 215 }, 'A2a');
      expect(darkOutside(pic, { x0: 1947, y0: 187, x1: 2024, y1: 199 })).toBe(0);
    },
    T,
  );
  it(
    'A2b the vertical „Musterbau GmbH & Co. KG“ (90°) and the block’s line: both sheets, nothing left',
    async () => {
      const r = await viewRun(await cadSet(), { terms: ['Musterbau GmbH & Co. KG'] });
      log('A2b', summaryOf(r));
      expect(r.status).toBe('handed-out');
      expect(r.plan.every((p) => !p.whole)).toBe(true);
      expect(await leftIn(r.bytes as Uint8Array, 'Musterbau')).toEqual([]);
    },
    T,
  );
  it(
    'A2c an AREA over the Bauherr field on sheet 1 only: sheet 2’s same field is found and redacted too (default), nothing left',
    async () => {
      const r = await viewRun(await cadSet(), { areas: [{ page: 1, rect: { x0: 1860, y0: 186, x1: 2340, y1: 204 } }] });
      log('A2c', { ...summaryOf(r), areaTexts: r.summary?.areaTexts, extra: r.summary?.extra.map((e) => [e.page, e.choosable]) });
      expect(r.status).toBe('handed-out');
      expect(r.plan.map((p) => p.page)).toEqual([1, 2]);
      expect(await leftIn(r.bytes as Uint8Array, 'Mustermann')).toEqual([]);
    },
    T,
  );
});

/* ---------- A3: an Excel export (cells clipped by their column) ---------- */

async function excel(): Promise<Uint8Array> {
  const s = await source(1, [A4[1], A4[0]]);
  const f = s.f;
  const rows = [
    ['Nr.', 'Firma', 'Ansprechpartner', 'Telefon', 'Summe'],
    ['1', 'Musterbau GmbH & Co. KG', 'Erika Mustermann', '030/123 45 67', '12.345,67 €'],
    ['2', 'Beispiel Trockenbau GmbH', 'Max Beispiel', '040 765 43 21', '8.100,00 €'],
    ['3', 'Holzbau Lerche', 'Erika Mustermann-Schulz (Bauleitung)', '0711 55 66 77', '2.050,00 €'],
  ];
  const xs = [40, 70, 230, 350, 450, 540];
  const ops: string[] = [];
  rows.forEach((row, r) => {
    const y = 520 - r * 16;
    row.forEach((cell, k) => {
      const x0 = xs[k] as number;
      const x1 = xs[k + 1] as number;
      ops.push(`0.5 w ${x0} ${y - 4} ${x1 - x0} 16 re S`);
      // Excel clips each cell's text to its column
      ops.push(`q ${x0} ${y - 4} ${x1 - x0} 16 re W n BT /F1 9 Tf 1 0 0 1 ${x0 + 2} ${y} Tm ${f.hex(cell)} Tj ET Q`);
    });
  });
  content(s, 0, ops.join('\n'));
  return save(s);
}

describe('A3: an Excel export', () => {
  it(
    'A3a the name in a cell and in a clipped cell („…Mustermann-Schulz (Bauleitung)“ beyond its column): both found, barred, nothing left',
    async () => {
      const r = await viewRun(await excel(), { terms: ['Erika Mustermann'] });
      log('A3a', summaryOf(r));
      expect(r.status).toBe('handed-out');
      expect(r.plan[0]?.whole).toBe(false);
      expect(await leftIn(r.bytes as Uint8Array, 'Mustermann')).toEqual([]);
    },
    T,
  );
  it(
    'A3b a whole column as an AREA (Ansprechpartner): nothing of it left',
    async () => {
      const r = await viewRun(await excel(), { areas: [{ page: 1, rect: { x0: 231, y0: 460, x1: 349, y1: 534 } }] });
      log('A3b', { ...summaryOf(r), areaTexts: r.summary?.areaTexts });
      expect(r.status).toBe('handed-out');
      expect(await leftIn(r.bytes as Uint8Array, 'Mustermann')).toEqual([]);
      expect(await leftIn(r.bytes as Uint8Array, 'Max Beispiel')).toEqual([]);
    },
    T,
  );
});

/* ---------- A4: a scanned page with an invisible OCR text layer ---------- */

/**
 * A scan at 150 dpi: the image shows „Bauherrin: Erika Mustermann“ at (72, 700), 14 pt; an OCR layer (rendering mode 3,
 * the Type 0 font, one word per BT with Tz fitting it to its box, as Tesseract's PDF renderer writes it) laid at its
 * place shifted by `dy` points (0: aligned), and on page 2 the scan of the same line read by the OCR as `misread`.
 */
async function scanned(dy: number, misread?: string): Promise<Uint8Array | null> {
  const lib = testCanvas;
  if (!lib) return null;
  const pages = misread ? 2 : 1;
  const s = await source(pages);
  const scale = 150 / 72;
  const wPx = Math.round(A4[0] * scale);
  const hPx = Math.round(A4[1] * scale);
  const words = [
    { w: 'Bauherrin:', x: 72 },
    { w: 'Erika', x: 145 },
    { w: 'Mustermann', x: 187 },
  ];
  const canvas = lib.createCanvas(wPx, hPx) as unknown as { getContext(k: '2d'): Record<string, unknown> & { fillRect(...a: number[]): void; fillText(t: string, x: number, y: number): void; getImageData(...a: number[]): { data: Uint8ClampedArray } } };
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, wPx, hPx);
  ctx.fillStyle = '#000000';
  ctx.font = `${Math.round(14 * scale)}px Arial`;
  for (const { w, x } of words) ctx.fillText(w, x * scale, (A4[1] - 700) * scale);
  ctx.fillText('Seite 1', 72 * scale, (A4[1] - 60) * scale);
  const rgba = ctx.getImageData(0, 0, wPx, hPx).data;
  const gray = new Uint8Array(wPx * hPx);
  for (let i = 0; i < gray.length; i += 1) gray[i] = Math.round(lum(rgba, i * 4));
  const img = s.c.register(s.c.flateStream(gray, { Type: 'XObject', Subtype: 'Image', Width: wPx, Height: hPx, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
  const ocr = (list: { w: string; x: number }[]) =>
    list
      .map(({ w, x }, k) => {
        const next = list[k + 1]?.x ?? x + s.f.width(w, 14) + 4;
        const tz = (100 * (next - x - 4)) / s.f.width(w, 14);
        return `BT 3 Tr /F1 14 Tf ${tz.toFixed(1)} Tz 1 0 0 1 ${x} ${700 + dy} Tm ${s.f.hex(w)} Tj ET`;
      })
      .join('\n');
  content(s, 0, `q ${A4[0]} 0 0 ${A4[1]} 0 0 cm /Im0 Do Q\n${ocr(words)}`, { XObject: { Im0: img } });
  if (misread) content(s, 1, `q ${A4[0]} 0 0 ${A4[1]} 0 0 cm /Im0 Do Q\n${ocr([{ w: 'Bauherrin:', x: 72 }, { w: 'Erika', x: 145 }, { w: misread, x: 187 }])}`, { XObject: { Im0: img } });
  return save(s);
}
/** The name's place in the scan image (page units). */
const SCAN_NAME: PageRect = { x0: 143, y0: 695, x1: 280, y1: 712 };

describe('A4: a scan with an invisible OCR text layer', () => {
  itPixels(
    px('A4a OCR layer aligned with the scan: found in the layer; (fixes) the page, a scan with a text layer, is blackened as a whole by default — nothing of the scan’s name left'),
    async () => {
      const r = await viewRun((await scanned(0)) as Uint8Array, { terms: ['Erika Mustermann'] });
      const pic = r.pictures[0] as Picture;
      const left = darkOutside(pic, SCAN_NAME);
      await dump(pic, { x0: 60, y0: 660, x1: 300, y1: 740 }, 'A4a-aligned');
      log('A4a', { ...summaryOf(r), left });
      expect(r.status).toBe('handed-out');
      expect(left).toBe(0);
      // (fixes) a scan with a text layer: its hit has no reliable place, so the page goes whole unless she takes it over
      expect(r.summary?.scans).toEqual([{ page: 1, kind: 'textschicht' }]);
      expect(r.plan[0]).toMatchObject({ page: 1, whole: true, unplaced: true, pixelChecked: false, scan: 'textschicht' });
    },
    T,
  );
  itPixels(
    px('A4a (fixes) the take-over path: her own area over the name in the image, the picture looked at — drawn with it, never „in Bildpunkten geprüft“'),
    async () => {
      const r = await viewRun((await scanned(0)) as Uint8Array, { terms: ['Erika Mustermann'], areas: [{ page: 1, rect: { x0: 140, y0: 690, x1: 285, y1: 716 } }], keep: { 'eigene:1': true }, looked: [1] });
      log('A4a take-over', summaryOf(r));
      expect(r.status).toBe('handed-out');
      expect(r.plan[0]).toMatchObject({ page: 1, whole: false, takenOver: true, looked: true, pixelChecked: false });
      expect(darkOutside(r.pictures[0], SCAN_NAME)).toBe(0);
      expect(r.words).toContain(W.pixelProof({ proven: [], whole: [], looked: [1], lookedChecked: [] }));
      expect(W.pixelProof({ proven: [], whole: [], looked: [1], lookedChecked: [] })).toBe('In Bildpunkten geprüft wurde keine Seite. Seite 1: Ihre Bereiche, von Ihnen angesehen; hier hat das Werkzeug keine Bildpunkte geprüft.');
    },
    T,
  );
  itPixels(
    px('A4b OCR layer half a line (7 pt) above its scan: (fixes) blackened as a whole, nothing of the scanned name left'),
    async () => {
      const r = await viewRun((await scanned(7)) as Uint8Array, { terms: ['Erika Mustermann'] });
      const pic = r.pictures[0] as Picture;
      await dump(pic, { x0: 60, y0: 660, x1: 300, y1: 740 }, 'A4-7');
      expect(r.status).toBe('handed-out');
      expect(darkOutside(pic, SCAN_NAME)).toBe(0);
      expect(r.plan[0]).toMatchObject({ whole: true });
    },
    T,
  );
  // FINDING A4c (ordinary document, uncommon alignment): the OCR layer's words lie a line (16 pt) above the scanned
  // words (an OCR made on another crop of the image; a scan app that straightens the picture after the OCR). The hit is
  // in the invisible text; its bar lies on the invisible run; the hidden copy changes no pixel and exception (1)
  // („paints nothing“: mode 3) lets the page pass as „in Bildpunkten geprüft“; the scan's name stays readable below the
  // bar; success. The limits say „Teil eines Bildes“; the success message names only „als Linien gezeichnet, in
  // Mustern“. The file with text recognition would read this result picture (it reads every result picture).
  // Proof: A4-16.png in the scratch folder.
  // Fixed: a scan with a text layer (`scanKindOf`): its hits have no reliable place; the page is blackened as a whole
  // unless she takes it over with her own areas, and it is never „in Bildpunkten geprüft“.
  for (const [name, dy] of [['A4c one line (16 pt)', 16]] as const) {
    itPixels(
      px(`${name} FINDING: an OCR layer off its scan — no pixel of the scan’s name may stay outside the bars while the page is called proven`),
      async () => {
        const r = await viewRun((await scanned(dy)) as Uint8Array, { terms: ['Erika Mustermann'] });
        const pic = r.pictures[0] as Picture;
        expect(r.status === 'handed-out' && darkOutside(pic, SCAN_NAME) > 0).toBe(false);
      },
      T,
    );
    itPixels(
      px(`${name} (what happens now, fixed) page 1 is a scan with a text layer: blackened as a whole, never „in Bildpunkten geprüft“; with her own area over the name in the image and the picture looked at, drawn with it`),
      async () => {
        const r = await viewRun((await scanned(dy)) as Uint8Array, { terms: ['Erika Mustermann'] });
        log(name, summaryOf(r));
        expect(r.status).toBe('handed-out');
        expect(r.plan[0]).toMatchObject({ whole: true, unplaced: true, pixelChecked: false, scan: 'textschicht' });
        expect(r.plan[0]?.hits).toContainEqual({ text: 'Erika Mustermann', how: 'ohne-ort', where: SCAN_LAYER_WHERE });
        expect(r.words).toContain(W.pixelProof({ proven: [], whole: [1], looked: [], lookedChecked: [] }));
        expect(W.pixelProof({ proven: [], whole: [1], looked: [], lookedChecked: [] })).toBe('In Bildpunkten geprüft wurde keine Seite. Seite 1: ganz geschwärzt.');
        expect(W.scanLayerWhole(1)).toBe('Seite 1 ist ein Scan mit unsichtbarer Textschicht: Das Werkzeug liest dort nur diese Textschicht, nicht das Bild. Die Seite wird ganz geschwärzt.');
        // the take-over path: her area over the name as the IMAGE shows it, looked at
        const t = await viewRun((await scanned(dy)) as Uint8Array, { terms: ['Erika Mustermann'], areas: [{ page: 1, rect: { x0: 140, y0: 690, x1: 285, y1: 716 } }], keep: { 'eigene:1': true }, looked: [1] });
        const pic = t.pictures[0] as Picture;
        await dump(pic, { x0: 60, y0: 660, x1: 300, y1: 740 }, `A4-${dy}`);
        log(`${name} take-over`, { ...summaryOf(t), barred: barredShare(pic, SCAN_NAME) });
        expect(t.status).toBe('handed-out');
        expect(t.plan[0]).toMatchObject({ whole: false, takenOver: true, looked: true, pixelChecked: false });
        expect(darkOutside(pic, SCAN_NAME)).toBe(0);
        expect(t.words.join(' ')).not.toContain('in Bildpunkten geprüft.');
      },
      T,
    );
  }
  // FINDING A4d (ORDINARY): the scanner's OCR misread the name on page 2 („Musterrnann“, rn for m); page 1 reads it.
  // The search finds page 1 only, the single-words question does not ask (one word is missing), page 2 is no scan
  // without text (it has its OCR text), so even the file with text recognition does not read it; page 2 is kept as it
  // is, the scanned name readable; success. Proof: A4d.png (page 2 of the output, rendered).
  // Fixed: every scanned page on which the term was not found is listed for her to look at; saving waits until each is
  // decided — looked at (the term is not there), blackened as a whole, or her own area set there.
  itPixels(
    px('A4d FINDING: OCR misread the name on page 2 — the tool must not report success while the scan on page 2 shows it unasked'),
    async () => {
      const r = await viewRun((await scanned(0, 'Musterrnann')) as Uint8Array, { terms: ['Erika Mustermann'] });
      expect(r.status === 'handed-out' && !r.plan.some((p) => p.page === 2)).toBe(false);
    },
    T,
  );
  itPixels(
    px('A4d (what happens now, fixed) page 2 is listed (a scan with a text layer, the term not found), saving waits; each of the three choices'),
    async () => {
      const src = (await scanned(0, 'Musterrnann')) as Uint8Array;
      const read = await readPages(src);
      expect(findTerm(read, 'Erika Mustermann').map((f) => f.page)).toEqual([1]);
      expect(splitPages(read, 'Erika Mustermann')).toEqual([]);
      const r = await viewRun(src, { terms: ['Erika Mustermann'] });
      log('A4d', summaryOf(r));
      expect(r.summary?.unchecked).toEqual([{ page: 2, key: uncheckedKey(2), why: 'textschicht', area: false }]);
      expect(r.status).toBe('refused-save');
      expect(r.why).toEqual([W.uncheckedOpen([2])]);
      expect(W.uncheckedOpen([2])).toBe('Seite 2: bitte ansehen und entscheiden (angesehen, ganz schwärzen oder Bereich setzen). So wird noch nicht gespeichert.');
      expect(W.uncheckedScans([2], false)).toBe(
        'Gescannte Seiten, auf denen der Begriff nicht gefunden wurde: 2. Das Werkzeug liest dort nur die Textschicht des Scanners (sie kann falsch gelesen sein) oder gar keinen Text. Bitte diese Seiten ansehen.',
      );
      // „angesehen: der Begriff steht dort nicht“ — her word: page 2 is kept as it is (here the scan does show the name:
      // that is what her look is for)
      const looked = await viewRun(src, { terms: ['Erika Mustermann'], keep: { [uncheckedKey(2)]: true } });
      expect(looked.status).toBe('handed-out');
      expect(looked.plan.map((p) => [p.page, p.whole])).toEqual([[1, true]]);
      // „diese Seite ganz schwärzen“
      const whole = await viewRun(src, { terms: ['Erika Mustermann'], keep: { [uncheckedKey(2)]: false } });
      expect(whole.status).toBe('handed-out');
      expect(whole.plan.map((p) => [p.page, p.whole])).toEqual([
        [1, true],
        [2, true],
      ]);
      // „Bereich setzen“: her area over the name as the image shows it — decided. The layer's run under it (its text)
      // paints nothing, which proves nothing on a scan: the page goes whole unless she takes it over and looks
      const rect = { x0: 145, y0: 690, x1: 285, y1: 716 };
      const set = await viewRun(src, { terms: ['Erika Mustermann'], areas: [{ page: 2, rect }] });
      log('A4d area', { ...summaryOf(set), hits: set.plan.map((p) => p.hits), areaTexts: set.summary?.areaTexts });
      expect(set.summary?.unchecked).toEqual([{ page: 2, key: uncheckedKey(2), why: 'textschicht', area: true }]);
      expect(set.status).toBe('handed-out');
      expect(set.plan.find((p) => p.page === 2)).toMatchObject({ whole: true, overhang: 'nicht-zuordenbar', pixelChecked: false });
      const area = await viewRun(src, { terms: ['Erika Mustermann'], areas: [{ page: 2, rect }], keep: { 'eigene:2': true }, looked: [2] });
      expect(area.status).toBe('handed-out');
      expect(area.plan.find((p) => p.page === 2)).toMatchObject({ whole: false, takenOver: true, looked: true, pixelChecked: false });
      expect(darkOutside(area.pictures.find((p) => p.page === 2), SCAN_NAME)).toBe(0);
      // page 2 of the output, after „angesehen“, still carries the scan image and the OCR text: her decision
      expect(await leftIn(looked.bytes as Uint8Array, 'Musterrnann')).toContain('text p2');
      if (DUMP && testCanvas) {
        const lib = testCanvas;
        const { openTestPdf } = await import('./redact-test-render.js');
        const o = await openTestPdf(looked.bytes as Uint8Array);
        try {
          const page = (await o.doc.getPage(2)) as { getViewport(o: { scale: number }): { width: number; height: number; transform: number[] }; render(p: unknown): { promise: Promise<void> } };
          const v = page.getViewport({ scale: 2 });
          const canvas = lib.createCanvas(Math.ceil(v.width), Math.ceil(v.height));
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, Math.ceil(v.width), Math.ceil(v.height));
          await page.render({ canvas, canvasContext: ctx, viewport: v }).promise;
          const data = ctx.getImageData(0, 0, Math.ceil(v.width), Math.ceil(v.height)).data;
          await dump({ page: 2, rgba: data, width: Math.ceil(v.width), height: Math.ceil(v.height), transform: v.transform, boxes: [] }, { x0: 60, y0: 680, x1: 300, y1: 720 }, 'A4d');
        } finally {
          await o.close();
        }
      }
    },
    T,
  );
});

/* ---------- A5: a filled form, a stamp and ink ---------- */

async function formDoc(): Promise<Uint8Array> {
  const s = await source(2);
  const ap = s.c.register(s.c.flateStream(`/Tx BMC q BT /F1 10 Tf 2 5 Td ${s.f.hex('Erika Mustermann')} Tj ET Q EMC`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 18], Resources: { Font: { F1: s.f.ref } } }));
  const field = s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of('bauherr'), V: PDFHexString.fromText('Erika Mustermann'), Rect: [180, 700, 380, 718], DA: PDFString.of('/F1 10 Tf 0 g'), AP: { N: ap }, F: 4, P: (s.pages[0] as Src['pages'][number]).ref }));
  const stampAp = s.c.register(s.c.flateStream(`1 0 0 RG 2 w 2 2 156 36 re S 1 0 0 rg BT /F1 12 Tf 8 14 Td ${s.f.hex('GEPRÜFT')} Tj ET`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 160, 40], Resources: { Font: { F1: s.f.ref } } }));
  const stamp = s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [380, 500, 540, 540], AP: { N: stampAp }, T: PDFHexString.fromText('Bauleitung'), F: 4 }));
  const ink = s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Ink', Rect: [100, 400, 300, 450], InkList: [[110, 410, 150, 440, 200, 405, 290, 445]], C: [0, 0, 1], F: 4, T: PDFHexString.fromText('Erika Mustermann') }));
  content(s, 0, `BT /F1 10 Tf 1 0 0 1 72 705 Tm ${s.f.hex('Bauherr/in:')} Tj ET BT /F1 10 Tf 1 0 0 1 72 600 Tm ${s.f.hex('Bauvorhaben: Kita Lerchenbühl')} Tj ET`, {}, [field, stamp]);
  content(s, 1, `BT /F1 10 Tf 1 0 0 1 72 705 Tm ${s.f.hex('Unterschrift')} Tj ET`, {}, [ink]);
  s.doc.catalog.set(N('AcroForm'), s.c.obj({ Fields: [field], DA: PDFString.of('/F1 10 Tf 0 g'), DR: { Font: { F1: s.f.ref } } }));
  return save(s);
}

describe('A5: a filled form, a stamp, an ink signature by the name', () => {
  it(
    'A5a the field value „Erika Mustermann“ (page 1) and the ink annotation’s author (page 2): both pages pictures, nothing left — fields, annotations, AcroForm',
    async () => {
      const r = await viewRun(await formDoc(), { terms: ['Erika Mustermann'] });
      log('A5a', { ...summaryOf(r), finds: r.marks.map((m) => [m.seite, m.ort]) });
      expect(r.status).toBe('handed-out');
      expect(r.plan.map((p) => [p.page, p.whole])).toEqual([
        [1, false],
        [2, false],
      ]);
      expect(await leftIn(r.bytes as Uint8Array, 'Erika Mustermann')).toEqual([]);
    },
    T,
  );
});

/* ---------- A6: ligatures in an embedded font ---------- */

describe('A6: a name with a ligature (Ho-fi-nger)', () => {
  it(
    'A6a the fi glyph mapped to „fi“ in the ToUnicode (Word, LibreOffice): found, nothing left',
    async () => {
      const s = await source(1);
      content(s, 0, `BT /F1 11 Tf 1 0 0 1 72 700 Tm ${s.f.hex('Bauherr: Max Hoﬁnger, Beispielstadt')} Tj ET`);
      const r = await viewRun(await save(s), { terms: ['Hofinger'] });
      expect(r.status).toBe('handed-out');
      expect(await leftIn(r.bytes as Uint8Array, 'Hofinger')).toEqual([]);
    },
    T,
  );
  /** Line 1 „Bauherr: Max Ho‹fi›nger, Beispielstadt“ with the ligature glyph; line 2 „Rechnung an Max Hofinger“ without. */
  async function ligatureDoc(): Promise<{ src: Uint8Array; name: PageRect }> {
    const s = await source(1, A4, ['ﬁ']);
    content(s, 0, `BT /F1 11 Tf 1 0 0 1 72 700 Tm ${s.f.hex('Bauherr: Max Hoﬁnger, Beispielstadt')} Tj ET BT /F1 11 Tf 1 0 0 1 72 680 Tm ${s.f.hex('Rechnung an Max Hofinger')} Tj ET`);
    const x0 = 72 + s.f.width('Bauherr: Max ', 11);
    return { src: await save(s), name: { x0, y0: 697, x1: x0 + s.f.width('Hoﬁnger', 11), y1: 709 } };
  }
  // FINDING A6b (stated limit „eine Schrift, deren Buchstaben falsch zugeordnet sind“; producer defect, not rare in
  // DTP/older PDFs): the ligature glyph has no ToUnicode entry, pdf.js reads „Hoʕnger“ (the glyph id as a code), the
  // search finds line 2 only, page 1 becomes a picture with a bar on line 2 and is said to be „in Bildpunkten geprüft“;
  // line 1 shows „Hofinger“ in the result picture; success. Proof: A6b.png.
  // Fixed: pdf-aendern's font walk names the code the ToUnicode map lacks (`unreadableChars`: here U+0295, the glyph id
  // read as a character); between two letters it is an unreadable character (`oddChars`) and stands for a ligature of the
  // term (`termOccurrences`' wildcard), so line 1 is found and barred too; and the page is listed for her to look at.
  itPixels(
    px('A6b FINDING the name with an unmapped ligature on the same page as a found one: it must not stay readable with success'),
    async () => {
      const { src, name } = await ligatureDoc();
      const r = await viewRun(src, { terms: ['Hofinger'] });
      const pic = r.pictures[0] as Picture;
      expect(r.status === 'handed-out' && darkOutside(pic, name) > 0).toBe(false);
    },
    T,
  );
  itPixels(
    px('A6b (what happens now, fixed) the unmapped code counts as unreadable: both lines found („Ho?nger“ for „Hofinger“), the page listed, saving waits; looked at: handed out, both names under bars'),
    async () => {
      const { src, name } = await ligatureDoc();
      const read = await readPages(src);
      const strs = read[0]?.items.map((i) => [...(i.str ?? '')].map((ch) => (ch.charCodeAt(0) > 126 ? `U+${hex4(ch.charCodeAt(0))}` : ch)).join(''));
      log('A6b', { strs });
      expect(read[0]?.unreadable).toBe('ʕ');
      expect(findTerm(read, 'Hofinger').map((f) => f.snippet)).toEqual(['Rechnung an Max Hofinger', 'Bauherr: Max Hoʕnger, Beispielstadt']);
      const r = await viewRun(src, { terms: ['Hofinger'] });
      log('A6b run', summaryOf(r));
      expect(r.summary?.unreadable).toEqual([{ page: 1, chars: 'ʕ' }]);
      expect(r.summary?.unchecked).toEqual([{ page: 1, key: uncheckedKey(1), why: 'zeichen', area: false }]);
      expect(r.status).toBe('refused-save');
      expect(W.uncheckedChars([1])).toBe('Auf Seite 1 stehen Zeichen, die das Werkzeug nicht lesen kann (die Schrift ordnet sie keinem Buchstaben zu). Ein Begriff kann dort stehen, ohne gefunden zu werden.');
      const looked = await viewRun(src, { terms: ['Hofinger'], keep: { [uncheckedKey(1)]: true } });
      const pic = looked.pictures[0] as Picture;
      await dump(pic, { x0: 60, y0: 670, x1: 300, y1: 715 }, 'A6b');
      expect(looked.status).toBe('handed-out');
      expect(looked.plan[0]).toMatchObject({ whole: false, pixelChecked: true });
      expect(darkOutside(pic, name)).toBe(0);
    },
    T,
  );
});

/* =================================================================================================== */
/* Part B: the centre rule on ordinary lines                                                            */

describe('B: the name inside long lines (bars are whole runs, the centre of a run is under its own bar)', () => {
  const filler = 'Die Leistungen umfassen die Ausfuehrungsplanung nach HOAI Leistungsphase 5 fuer das Bauvorhaben Kita Lerchenbuehl';
  for (const [name, line] of [
    ['B1 name at the start of a 150-character Tj', `Erika Mustermann, ${filler}, Beispielstadt.`],
    ['B2 name at the end of a 150-character Tj', `${filler}, vertreten durch Erika Mustermann`],
  ] as const) {
    it(
      `${name}: proven, not whole; the bar is the whole line`,
      async () => {
        const s = await source(1);
        content(s, 0, `BT /F1 6.5 Tf 1 0 0 1 40 700 Tm ${s.f.hex(line)} Tj ET BT /F1 6.5 Tf 1 0 0 1 40 690 Tm ${s.f.hex('Folgezeile ohne Namen')} Tj ET`);
        expect(s.f.width(line, 6.5) + 40).toBeLessThan(A4[0] - 20);
        const r = await viewRun(await save(s), { terms: ['Erika Mustermann'] });
        log(name, { ...summaryOf(r), len: line.length, bar: r.plan[0]?.bars.map((b) => Math.round(b.x1 - b.x0)) });
        expect(r.status).toBe('handed-out');
        expect(r.plan[0]).toMatchObject({ whole: false, pixelChecked: true });
      },
      T,
    );
  }
  it(
    'B3 justified paragraph, one TJ per line, the name split over the line end: both lines, proven',
    async () => {
      const s = await source(1);
      const words = filler.split(' ');
      content(s, 0, `${wordLine(s, 40, 700, 10, [...words.slice(0, 8), 'Erika'], -250)} ${wordLine(s, 40, 686, 10, ['Mustermann', ...words.slice(8)], -120)} ${wordLine(s, 40, 672, 10, ['Ende'], 0)}`);
      const r = await viewRun(await save(s), { terms: ['Erika Mustermann'] });
      log('B3', summaryOf(r));
      expect(r.status).toBe('handed-out');
      expect(r.plan[0]).toMatchObject({ whole: false, pixelChecked: true });
    },
    T,
  );
  it(
    'B4 the name in white text on white, and under a white rectangle („covered“ by the author): found, and the page — refused whole (no pixel differs) or proven?',
    async () => {
      const s = await source(1);
      content(s, 0, `BT /F1 10 Tf 1 0 0 1 72 700 Tm ${s.f.hex('Bauherr: ')} Tj ET BT 1 g /F1 10 Tf 1 0 0 1 120 700 Tm ${s.f.hex('Erika Mustermann')} Tj ET BT 0 g /F1 10 Tf 1 0 0 1 72 600 Tm ${s.f.hex('Max Beispiel')} Tj ET 1 g 70 596 80 14 re f`);
      const r = await viewRun(await save(s), { terms: ['Erika Mustermann', 'Max Beispiel'] });
      log('B4', summaryOf(r));
      expect(r.status).toBe('handed-out');
      expect(await leftIn(r.bytes as Uint8Array, 'Mustermann')).toEqual([]);
      expect(await leftIn(r.bytes as Uint8Array, 'Max Beispiel')).toEqual([]);
    },
    T,
  );
  for (const gap of [-3000, -20000]) {
    itPixels(
      px(`B5 a label and the name in ONE TJ separated by a tab-like gap (${gap}): what is barred, hidden, grown`),
      async () => {
        const s = await source(1);
        content(s, 0, `BT /F1 10 Tf 1 0 0 1 60 700 Tm [${s.f.hex('Bauherr:')} ${gap} ${s.f.hex('Erika Mustermann')}] TJ ET BT /F1 10 Tf 1 0 0 1 60 680 Tm ${s.f.hex('Folgezeile')} Tj ET`);
        const src = await save(s);
        const read = await readPages(src);
        const r = await viewRun(src, { terms: ['Erika Mustermann'] });
        log(`B5 ${gap}`, { items: read[0]?.items.map((i) => [i.str, Math.round(i.transform?.[4] ?? 0), Math.round(i.width ?? 0)]), ...summaryOf(r), grown: r.plan[0]?.grown.map((g) => [g.x0, g.y0, g.x1, g.y1].map(Math.round)) });
        expect(r.status).toBe('handed-out');
        if (r.bytes) expect(await leftIn(r.bytes, 'Mustermann')).toEqual([]);
      },
      T,
    );
  }
  itPixels(
    px('B6 exception (2): hit A in a clipped cell whose bar grows, hit B under the author’s white box (no pixel differs) on the same page: what the proof says; nothing of either readable'),
    async () => {
      const s = await source(1);
      content(s, 0, `q 60 696 60 14 re W n BT /F1 10 Tf 1 0 0 1 62 700 Tm ${s.f.hex('Erika Mustermann (Bauleitung)')} Tj ET Q 0.5 w 60 696 60 14 re S BT /F1 10 Tf 1 0 0 1 72 600 Tm ${s.f.hex('Erika Mustermann')} Tj ET 1 g 70 596 100 14 re f`);
      const r = await viewRun(await save(s), { terms: ['Erika Mustermann'] });
      log('B6', summaryOf(r));
      expect(r.status).toBe('handed-out');
      const pic = r.pictures[0] as Picture | undefined;
      if (pic) expect(darkOutside(pic, { x0: 64, y0: 690, x1: 240, y1: 715 })).toBe(0);
    },
    T,
  );
});

/* =================================================================================================== */
/* Fixes of the fifth review: usability — what stays as it was, and what a scanned letter now asks      */

describe('Fixes: the clean documents of this review stay as they were (no scan, no unreadable character, no new question)', () => {
  // pages as written: [page, whole, „in Bildpunkten geprüft“] — the Word letter's page 2 has no text hit (only the
  // comment's author, an annotation, which goes with the page), so nothing there is compared in pixels, as before
  for (const [name, make, term, pages] of [
    ['Word letter', wordLetter, 'Erika Mustermann', [[1, false, true], [2, false, false]]],
    ['CAD set', cadSet, 'Erika Mustermann', [[1, false, true], [2, false, true]]],
    ['Excel export', excel, 'Erika Mustermann', [[1, false, true]]],
  ] as const) {
    it(
      `${name}: the same pages, none whole, proven as before; nothing listed to look at; the words of before`,
      async () => {
        const r = await viewRun(await make(), { terms: [term] });
        log(`clean ${name}`, summaryOf(r));
        expect(r.status).toBe('handed-out');
        expect(r.summary).toMatchObject({ scans: [], unreadable: [], unchecked: [] });
        expect(r.plan.map((p) => [p.page, p.whole, p.pixelChecked])).toEqual(pages);
        // the summary's line on the term reads as before: no scan, so „auf jeder Seite“
        expect(W.termsEverywhere([term])).toBe(`Der Begriff „${term}“ wird auf jeder Seite geschwärzt; die neue Datei wird geprüft, dass er nirgends mehr vorkommt.`);
      },
      T,
    );
  }
});

/** A scanned letter of three pages with a good OCR layer (aligned, read right): the name on page 1 only. */
async function scannedLetter(): Promise<Uint8Array | null> {
  const lib = testCanvas;
  if (!lib) return null;
  const s = await source(3);
  const scale = 150 / 72;
  const wPx = Math.round(A4[0] * scale);
  const hPx = Math.round(A4[1] * scale);
  const pages: { w: string; x: number }[][] = [
    [
      { w: 'Bauherrin:', x: 72 },
      { w: 'Erika', x: 145 },
      { w: 'Mustermann', x: 187 },
    ],
    [
      { w: 'Leistungsbeschreibung', x: 72 },
      { w: 'Rohbau', x: 240 },
    ],
    [
      { w: 'Mit', x: 72 },
      { w: 'freundlichen', x: 100 },
      { w: 'Grüßen', x: 190 },
    ],
  ];
  pages.forEach((words, i) => {
    const canvas = lib.createCanvas(wPx, hPx) as unknown as { getContext(k: '2d'): Record<string, unknown> & { fillRect(...a: number[]): void; fillText(t: string, x: number, y: number): void; getImageData(...a: number[]): { data: Uint8ClampedArray } } };
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, wPx, hPx);
    ctx.fillStyle = '#000000';
    ctx.font = `${Math.round(14 * scale)}px Arial`;
    for (const { w, x } of words) ctx.fillText(w, x * scale, (A4[1] - 700) * scale);
    const rgba = ctx.getImageData(0, 0, wPx, hPx).data;
    const gray = new Uint8Array(wPx * hPx);
    for (let k = 0; k < gray.length; k += 1) gray[k] = Math.round(lum(rgba, k * 4));
    const img = s.c.register(s.c.flateStream(gray, { Type: 'XObject', Subtype: 'Image', Width: wPx, Height: hPx, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
    const ocr = words
      .map(({ w, x }, k) => {
        const next = words[k + 1]?.x ?? x + s.f.width(w, 14) + 4;
        return `BT 3 Tr /F1 14 Tf ${((100 * (next - x - 4)) / s.f.width(w, 14)).toFixed(1)} Tz 1 0 0 1 ${x} 700 Tm ${s.f.hex(w)} Tj ET`;
      })
      .join('\n');
    content(s, i, `q ${A4[0]} 0 0 ${A4[1]} 0 0 cm /Im0 Do Q\n${ocr}`, { XObject: { Im0: img } });
  });
  return save(s);
}

describe('Fixes: a scanned letter of three pages with a good OCR layer, the name on page 1', () => {
  itPixels(
    px('what she sees and decides: page 1 blackened as a whole (or her area over the name, looked at); pages 2 and 3 listed — two decisions before saving'),
    async () => {
      const src = (await scannedLetter()) as Uint8Array;
      const r = await viewRun(src, { terms: ['Erika Mustermann'] });
      log('letter', summaryOf(r));
      expect(r.summary?.scans).toEqual([
        { page: 1, kind: 'textschicht' },
        { page: 2, kind: 'textschicht' },
        { page: 3, kind: 'textschicht' },
      ]);
      expect(r.summary?.unchecked.map((u) => [u.page, u.why])).toEqual([
        [2, 'textschicht'],
        [3, 'textschicht'],
      ]);
      expect(r.status).toBe('refused-save');
      expect(r.why).toEqual([W.uncheckedOpen([2, 3])]);
      // two decisions („angesehen“ on pages 2 and 3): saved, page 1 whole
      const saved = await viewRun(src, { terms: ['Erika Mustermann'], keep: { [uncheckedKey(2)]: true, [uncheckedKey(3)]: true } });
      expect(saved.status).toBe('handed-out');
      expect(saved.plan.map((p) => [p.page, p.whole])).toEqual([[1, true]]);
      // to keep page 1 legible but the name: her area, „stattdessen nur meine Bereiche“, the picture looked at — three more
      const kept = await viewRun(src, { terms: ['Erika Mustermann'], areas: [{ page: 1, rect: { x0: 140, y0: 690, x1: 285, y1: 716 } }], keep: { [uncheckedKey(2)]: true, [uncheckedKey(3)]: true, 'eigene:1': true }, looked: [1] });
      expect(kept.status).toBe('handed-out');
      expect(kept.plan.map((p) => [p.page, p.whole, p.takenOver])).toEqual([[1, false, true]]);
      expect(darkOutside(kept.pictures[0], SCAN_NAME)).toBe(0);
    },
    T,
  );
});
