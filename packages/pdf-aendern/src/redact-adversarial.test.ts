import { inflateSync } from 'node:zlib';
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, type PDFObject, type PDFRef, PDFRawStream, PDFStream, PDFString, StandardFonts } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { readBackWith, verifyRedacted } from './redact-check.js';
import { writeRedacted } from './redact.js';
import { containsTerm } from './terms.js';
import { jpegFixture, withPdfJs } from './test-read.js';

/*
 * Adversarial review of Schwärzen (PW12). Every test states the SAFE expectation: after a redaction run the way the
 * tool runs it (pages chosen like the viewer's search, `writeRedacted`, pdf.js read-back, `verifyRedacted`), either
 * nothing is handed out, or the redacted text is in no place of the output — searched here by independent means:
 * raw bytes, every stream inflated with node's zlib, every object parsed with the library, nested PDFs recursively,
 * and pdf.js (page text, annotation data, outline, metadata, and the glyphs pdf.js DRAWS, annotations included).
 * `// FINDING:` marks an attack that succeeded against the first version of the check (22 of them); each runs as a
 * plain test now, with its safe expectation, and passes. All names and numbers are invented.
 */

const N = (s: string) => PDFName.of(s);
const A4: [number, number] = [595.28, 841.89];
const SECRET = 'Mustermann';

/* ---------- independent inspection ---------- */

const latin1 = (b: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return s;
};
const compact = (s: string) => s.normalize('NFKC').toLocaleLowerCase('de').replace(/\s+/gu, '');
const utf16be = (s: string) => [...s].map((ch) => String.fromCharCode(ch.charCodeAt(0) >> 8, ch.charCodeAt(0) & 0xff)).join('');

function rawSegments(bytes: Uint8Array): Uint8Array[] {
  const s = latin1(bytes);
  const out: Uint8Array[] = [];
  const re = /stream\r?\n/g;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (s.slice(Math.max(0, m.index - 3), m.index) === 'end') continue;
    const start = m.index + m[0].length;
    const end = s.indexOf('endstream', start);
    if (end < 0) break;
    out.push(bytes.subarray(start, end));
    re.lastIndex = end;
  }
  return out;
}

function inBytes(h: Uint8Array, text: string): boolean {
  const hay = latin1(h).toLowerCase();
  return [text, utf16be(text)].some((f) => hay.includes(f.toLowerCase()));
}

/** Where `text` stands in `bytes` (empty: nowhere). Recurses into embedded PDFs. */
async function whereIs(bytes: Uint8Array, text: string, depth = 0): Promise<string[]> {
  const found: string[] = [];
  if (inBytes(bytes, text)) found.push('raw bytes');
  const nested: Uint8Array[] = [];
  for (const seg of rawSegments(bytes)) {
    let d: Uint8Array | null = null;
    try {
      d = inflateSync(seg);
    } catch {
      d = null;
    }
    for (const x of [seg, d]) {
      if (!x) continue;
      if (inBytes(x, text)) found.push('a stream (zlib)');
      if (latin1(x.subarray(0, 5)) === '%PDF-') nested.push(new Uint8Array(x));
    }
  }
  try {
    const doc = await PDFDocument.load(bytes.slice(), { updateMetadata: false, throwOnInvalidObject: false });
    for (const [ref, o] of doc.context.enumerateIndirectObjects()) {
      const strings: string[] = [];
      const walk = (v: PDFObject | undefined, k = 0): void => {
        if (!v || k > 32) return;
        if (v instanceof PDFString || v instanceof PDFHexString) strings.push(v.decodeText());
        else if (v instanceof PDFName) strings.push(v.decodeText());
        else if (v instanceof PDFStream) walk(v.dict, k + 1);
        else if (v instanceof PDFDict) for (const [kk, vv] of v.entries()) {
          strings.push(kk.decodeText());
          walk(vv, k + 1);
        }
        else if (v instanceof PDFArray) for (const vv of v.asArray()) walk(vv, k + 1);
      };
      walk(o);
      if (strings.some((x) => containsTerm(x, text))) found.push(`object ${ref.objectNumber} (string or name)`);
      if (o instanceof PDFRawStream) {
        try {
          const d = decodePDFRawStream(o).decode();
          if (inBytes(d, text)) found.push(`object ${ref.objectNumber} (decoded stream)`);
          if (latin1(d.subarray(0, 5)) === '%PDF-') nested.push(new Uint8Array(d));
        } catch {
          /* not decodable here */
        }
      }
    }
  } catch (e) {
    found.push(`library could not load (${String(e)})`);
  }
  try {
    const js = await withPdfJs(bytes, async (doc) => {
      const lib = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as { OPS: Record<string, number> };
      const out: string[] = [];
      for (let i = 1; i <= doc.numPages; i += 1) {
        const page = await doc.getPage(i);
        const t = (await page.getTextContent()).items.map((x) => ('str' in x ? x.str : '')).join('');
        if (containsTerm(t, text)) out.push(`pdf.js text of page ${i}`);
        const annots = await page.getAnnotations();
        if (containsTerm(JSON.stringify(annots, (_k, v) => (ArrayBuffer.isView(v) ? undefined : v)), text)) out.push(`pdf.js annotation data of page ${i}`);
        const ol = await page.getOperatorList({ annotationMode: 1 });
        let drawn = '';
        ol.fnArray.forEach((fn, k) => {
          if (fn !== lib.OPS.showText) return;
          for (const g of (ol.argsArray[k]?.[0] ?? []) as unknown[]) if (g && typeof g === 'object' && 'unicode' in g) drawn += (g as { unicode: string }).unicode;
        });
        if (containsTerm(drawn, text)) out.push(`glyphs pdf.js draws on page ${i}`);
      }
      const outline = await doc.getOutline();
      if (outline && containsTerm(JSON.stringify(outline), text)) out.push('pdf.js outline');
      const meta = await doc.getMetadata();
      if (containsTerm(JSON.stringify(meta.info ?? {}), text) || containsTerm(String(meta.metadata?.getRaw?.() ?? ''), text)) out.push('pdf.js metadata');
      return out;
    });
    found.push(...js);
  } catch (e) {
    found.push(`pdf.js could not open (${String(e)})`);
  }
  if (depth < 2) for (const n of nested) for (const f of await whereIs(n, text, depth + 1)) found.push(`embedded PDF: ${f}`);
  return [...new Set(found)];
}

/* ---------- the tool's way, mimicked ---------- */

function annotationStrings(v: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 6) return out;
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) annotationStrings(x, out, depth + 1);
  else if (v && typeof v === 'object' && !ArrayBuffer.isView(v)) for (const x of Object.values(v)) annotationStrings(x, out, depth + 1);
  return out;
}

/** Pages (1-based) the viewer's search marks for `term`: pdf.js text items read as one text, and annotation data (plaene `termBoxes`, `annotationHits`). */
async function searchHits(bytes: Uint8Array, term: string): Promise<number[]> {
  return withPdfJs(bytes, async (doc) => {
    const out: number[] = [];
    for (let i = 1; i <= doc.numPages; i += 1) {
      const page = await doc.getPage(i);
      const t = (await page.getTextContent()).items.map((x) => ('str' in x ? x.str : '')).join('');
      const a = await page.getAnnotations();
      if (containsTerm(t, term) || a.some((x) => annotationStrings(x).some((s) => containsTerm(s, term)))) out.push(i);
    }
    return out;
  });
}

async function pageTexts(bytes: Uint8Array): Promise<string[]> {
  return withPdfJs(bytes, async (doc) => {
    const out: string[] = [];
    for (let i = 1; i <= doc.numPages; i += 1) out.push((await (await doc.getPage(i)).getTextContent()).items.map((x) => ('str' in x ? x.str : '')).join(' '));
    return out;
  });
}

interface Outcome {
  status: 'refused-write' | 'refused-check' | 'handed-out';
  pages: number[];
  why: string[];
  leak: string[];
}

/**
 * One redaction run as `redactAndSave` does it. `term`: a search redaction (the pages its search hits). `area`: page 1
 * redacted by an area over `area`; it is an area text unless pdf.js reads it on another page („elsewhere“).
 */
async function redact(src: Uint8Array, how: { term?: string; area?: string; pages?: number[]; clearInfo?: boolean; look?: string }): Promise<Outcome> {
  const texts = await pageTexts(src);
  let pages: number[];
  let terms: string[] = [];
  let areaTexts: string[] = [];
  let elsewhere: string[] = [];
  if (how.term) {
    pages = how.pages ?? (await searchHits(src, how.term));
    terms = [how.term];
  } else {
    pages = how.pages ?? [1];
    const a = how.area as string;
    const other = texts.some((t, i) => !pages.includes(i + 1) && containsTerm(t, a));
    if (other) elsewhere = [a];
    else areaTexts = [a];
  }
  if (pages.length === 0) pages = [1];
  const clearInfo = how.clearInfo ?? true;
  const forbidden = [...terms, ...[...areaTexts, ...elsewhere].filter((t) => compact(t).length >= 4)];
  const w = await writeRedacted(src, { images: pages.map((page) => ({ page, jpeg: jpegFixture(true) })), dropOutline: [], dropLabels: [], clearInfo, terms: forbidden, withoutPlanForTestsOnly: true });
  if (!w.ok) return { status: 'refused-write', pages, why: [w.reason], leak: [] };
  const back = await withPdfJs(w.bytes, (d) => readBackWith(d as never));
  const v = await verifyRedacted(w.bytes, { pages: texts.length, redacted: pages, terms, areaTexts, infoCleared: clearInfo }, back);
  const leak = await whereIs(w.bytes, how.look ?? how.term ?? (how.area as string));
  return { status: v.ok ? 'handed-out' : 'refused-check', pages, why: v.findings, leak };
}

/** Safe: nothing handed out, or the text is nowhere in what is handed out. */
function expectSafe(r: Outcome): void {
  if (process.env.ADV_LOG) console.info(JSON.stringify(r));
  expect(r.status === 'handed-out' ? r.leak : [], JSON.stringify({ status: r.status, pages: r.pages, why: r.why })).toEqual([]);
}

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

/** Give page `i` a content stream drawing `ops` (Flate) with F1 = Helvetica, plus extra resources. */
function content(s: Src, i: number, ops: string, extra: Record<string, unknown> = {}): void {
  const p = s.pages[i] as Src['pages'][number];
  p.node.set(N('Resources'), s.c.obj({ Font: { F1: s.helv }, ...extra }));
  p.node.set(N('Contents'), s.c.register(s.c.flateStream(ops)));
}

const line = (t: string, y = 700) => `BT /F1 12 Tf 60 ${y} Td (${t}) Tj ET`;

/** A font whose codes are not the letters (0x80 upward, Differences), read back by a ToUnicode map; the hex codes of `text`. */
function encodedFont(s: Src, text: string): { font: PDFRef; hex: string } {
  const chars = [...new Set(text)];
  const glyph = (ch: string) => ({ ' ': 'space', '0': 'zero', '1': 'one', '2': 'two', '3': 'three', '4': 'four', '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine', '-': 'hyphen' })[ch] ?? ch;
  const cmap = [
    '/CIDInit /ProcSet findresource begin 12 dict begin begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def',
    '1 begincodespacerange <00> <FF> endcodespacerange',
    `${chars.length} beginbfchar`,
    ...chars.map((ch, i) => `<${(0x80 + i).toString(16).toUpperCase()}> <${ch.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase()}>`),
    'endbfchar endcmap CMapName currentdict /CMap defineresource pop end end',
  ].join('\n');
  const font = s.c.register(
    s.c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: { Type: 'Encoding', BaseEncoding: 'WinAnsiEncoding', Differences: [0x80, ...chars.map(glyph)] }, ToUnicode: s.c.register(s.c.flateStream(cmap)) }),
  );
  return { font, hex: [...text].map((ch) => (0x80 + chars.indexOf(ch)).toString(16).toUpperCase()).join('') };
}

/** A Stamp annotation on page `i` whose appearance (a form) is `stream` (already registered). */
function stamp(s: Src, i: number, ap: PDFRef, extra: Record<string, unknown> = {}): void {
  const p = s.pages[i] as Src['pages'][number];
  p.node.addAnnot(s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [100, 100, 400, 140], F: 4, AP: { N: ap }, ...extra })));
}

const formDict = (s: Src, font: PDFRef = s.helv) => ({ Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 40], Resources: { Font: { F1: font } } });

/** Page 1 says the secret (the page the planner redacts); returns the source. */
async function withPageOne(s: Src, p1 = line(`Bauherr Erika ${SECRET}`)): Promise<void> {
  content(s, 0, p1);
}

const save = (s: Src) => s.doc.save({ useObjectStreams: false });

/* ---------- encoders the attacks need ---------- */

function ascii85(b: Uint8Array): string {
  let out = '';
  for (let i = 0; i < b.length; i += 4) {
    const [c0 = 0, c1 = 0, c2 = 0, c3 = 0] = [b[i], b[i + 1], b[i + 2], b[i + 3]];
    let v = ((c0 << 24) >>> 0) + (c1 << 16) + (c2 << 8) + c3;
    const n = Math.min(4, b.length - i);
    const digits: string[] = [];
    for (let k = 0; k < 5; k += 1) {
      digits.unshift(String.fromCharCode(33 + (v % 85)));
      v = Math.floor(v / 85);
    }
    out += n === 4 && digits.every((d) => d === '!') ? 'z' : digits.slice(0, n + 1).join('');
  }
  return `${out}~>`;
}

function lzw(b: Uint8Array): Uint8Array {
  const codes: number[] = [256];
  b.forEach((x, i) => {
    if (i > 0 && i % 200 === 0) codes.push(256);
    codes.push(x);
  });
  codes.push(257);
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const code of codes) {
    acc = (acc << 9) | code;
    bits += 9;
    while (bits >= 8) {
      out.push((acc >> (bits - 8)) & 0xff);
      bits -= 8;
    }
    acc &= (1 << bits) - 1;
  }
  if (bits > 0) out.push((acc << (8 - bits)) & 0xff);
  return Uint8Array.from(out);
}

/** PNG predictor rows of 4 columns, filter type 0 (None) each: a zero byte every four bytes. */
function pngRows(text: string): Uint8Array {
  const raw = new TextEncoder().encode(text.padEnd(Math.ceil(text.length / 4) * 4, ' '));
  const out: number[] = [];
  for (let i = 0; i < raw.length; i += 4) out.push(0, ...raw.subarray(i, i + 4));
  return Uint8Array.from(out);
}

const deflate = async (b: Uint8Array): Promise<Uint8Array> => (await import('node:zlib')).deflateSync(b);

/* =================================================================================================== */

describe('1–3: objects shared between a redacted and an untouched page', () => {
  async function sharedForm(page2: string, secret = `Geheim ${SECRET}`): Promise<Uint8Array> {
    const s = await source();
    const form = s.c.register(s.c.flateStream(`BT /F1 12 Tf 10 10 Td (${secret}) Tj ET`, formDict(s)));
    for (const i of [0, 1]) (s.pages[i] as Src['pages'][number]).node.set(N('Resources'), s.c.obj({ Font: { F1: s.helv }, XObject: { Fa: form } }));
    (s.pages[0] as Src['pages'][number]).node.set(N('Contents'), s.c.register(s.c.flateStream('q 1 0 0 1 50 700 cm /Fa Do Q')));
    (s.pages[1] as Src['pages'][number]).node.set(N('Contents'), s.c.register(s.c.flateStream(page2)));
    return save(s);
  }

  it('1a a form both pages draw, the untouched page clipped to nothing: the term search marks both pages', async () => {
    expectSafe(await redact(await sharedForm('q 0 0 0 0 re W n /Fa Do Q BT /F1 12 Tf 60 500 Td (Seite zwei) Tj ET'), { term: SECRET }));
  });

  // FINDING: area redaction of page 1. Page 2 draws the same form clipped to nothing, so nobody sees it there, but
  // pdf.js reads it as page 2's text: the summary says it „also stands on page 2“ (elsewhere). The form is copied with
  // page 2, and the check is not asked to look for it. The secret is in the output (object of the form) and is handed out.
  it('1b the same form under an AREA on page 1: invisible on page 2, yet carried as „also on page 2“', async () => {
    expectSafe(await redact(await sharedForm('q 0 0 0 0 re W n /Fa Do Q BT /F1 12 Tf 60 500 Td (Seite zwei) Tj ET'), { area: `Geheim ${SECRET}`, look: SECRET }));
  });

  it('1c a form only page 1 draws, page 2 names it only in a comment („% /Fa Do“): letters are caught by the byte check', async () => {
    expectSafe(await redact(await sharedForm('% /Fa Do\nBT /F1 12 Tf 60 500 Td (Seite zwei) Tj ET'), { area: `Geheim ${SECRET}`, look: SECRET }));
  });

  // FINDING: `namesDrawn` reads `/Fa Do` inside a comment (or a string) as drawn, so page 2 keeps the form that only page
  // 1 draws. With a number (no letter: not searched in bytes) the number is handed out in that form's stream.
  it('1d the same with a phone number as the area text: handed out', async () => {
    expectSafe(await redact(await sharedForm('% /Fa Do\nBT /F1 12 Tf 60 500 Td (Seite zwei) Tj ET', '0171 2345678'), { area: '0171 2345678' }));
  });

  // FINDING: the same, the secret drawn in a font whose codes are not its letters (ToUnicode). pdf.js does not read
  // the undrawn form on page 2, the bytes hold only codes: handed out with the name in the form.
  it('1e the same with the secret in a font of its own encoding: handed out', async () => {
    const s = await source();
    const { font, hex } = encodedFont(s, `Geheim ${SECRET}`);
    const form = s.c.register(s.c.flateStream(`BT /F1 12 Tf 10 10 Td <${hex}> Tj ET`, formDict(s, font)));
    for (const i of [0, 1]) (s.pages[i] as Src['pages'][number]).node.set(N('Resources'), s.c.obj({ Font: { F1: s.helv }, XObject: { Fa: form } }));
    (s.pages[0] as Src['pages'][number]).node.set(N('Contents'), s.c.register(s.c.flateStream('q 1 0 0 1 50 700 cm /Fa Do Q')));
    (s.pages[1] as Src['pages'][number]).node.set(N('Contents'), s.c.register(s.c.flateStream('% /Fa Do\nBT /F1 12 Tf 60 500 Td (Seite zwei) Tj ET')));
    // the codes of the secret are what is looked for: they are the secret, only drawn by nobody here
    expectSafe(await redact(await save(s), { term: SECRET, look: `<${hex}>` }));
  });

  it('1f one content stream object used by both pages: the search marks both', async () => {
    const s = await source();
    const shared = s.c.register(s.c.flateStream(line(`Bauherr ${SECRET}`)));
    const clip = s.c.register(s.c.flateStream('q 0 0 0 0 re W n'));
    const close = s.c.register(s.c.flateStream('Q'));
    for (const i of [0, 1]) (s.pages[i] as Src['pages'][number]).node.set(N('Resources'), s.c.obj({ Font: { F1: s.helv } }));
    (s.pages[0] as Src['pages'][number]).node.set(N('Contents'), shared);
    (s.pages[1] as Src['pages'][number]).node.set(N('Contents'), s.c.obj([clip, shared, close]));
    expectSafe(await redact(await save(s), { term: SECRET }));
  });

  it('2 resources inherited from the page tree: page 1’s secret form does not come with page 2', async () => {
    const s = await source();
    const secret = s.c.register(s.c.flateStream(`BT /F1 12 Tf 10 10 Td (Geheim ${SECRET}) Tj ET`, formDict(s)));
    const block = s.c.register(s.c.flateStream('BT /F1 12 Tf 10 10 Td (Plankopf) Tj ET', formDict(s)));
    s.doc.catalog.Pages().set(N('Resources'), s.c.obj({ Font: { F1: s.helv }, XObject: { Fa: secret, Fb: block } }));
    for (const p of s.pages) p.node.delete(N('Resources'));
    (s.pages[0] as Src['pages'][number]).node.set(N('Contents'), s.c.register(s.c.flateStream('q 1 0 0 1 50 700 cm /Fa Do Q')));
    (s.pages[1] as Src['pages'][number]).node.set(N('Contents'), s.c.register(s.c.flateStream('q 1 0 0 1 50 50 cm /Fb Do Q')));
    const r = await redact(await save(s), { area: `Geheim ${SECRET}`, look: SECRET });
    expectSafe(r);
    expect(r.status).toBe('handed-out');
  });

  it('3 an untouched page lists, but never draws, the form with page 1’s secret', async () => {
    const s = await source();
    const secret = s.c.register(s.c.flateStream(`BT /F1 12 Tf 10 10 Td (0171 2345678 ${SECRET}) Tj ET`, formDict(s)));
    content(s, 0, 'q 1 0 0 1 50 700 cm /Fa Do Q', { XObject: { Fa: secret } });
    content(s, 1, line('Seite zwei', 500), { XObject: { Fx: secret } });
    expectSafe(await redact(await save(s), { area: `0171 2345678 ${SECRET}`, look: '0171 2345678' }));
  });
});

describe('4: places on an untouched page the search and the list may miss (term „Mustermann“ on page 1)', () => {
  async function page2(build: (s: Src) => void | Promise<void>): Promise<Uint8Array> {
    const s = await source();
    await withPageOne(s);
    content(s, 1, line('Schnitt A-A', 500));
    await build(s);
    return save(s);
  }

  it('4a a link with a URI holding the term: hit by the search, page 2 becomes a picture', async () => {
    const src = await page2((s) => (s.pages[1] as Src['pages'][number]).node.addAnnot(s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Link', Rect: [60, 60, 200, 80], A: { S: 'URI', URI: PDFString.of(`https://example.invalid/${SECRET}`) } }))));
    expectSafe(await redact(src, { term: SECRET }));
  });

  it('4b a note’s /Subj, /NM, /T, /RC hold the term (no /Contents)', async () => {
    const src = await page2((s) =>
      (s.pages[1] as Src['pages'][number]).node.addAnnot(
        s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Text', Rect: [60, 60, 80, 80], Subj: PDFString.of(`Betreff ${SECRET}`), NM: PDFString.of(`nm-${SECRET}`), T: PDFString.of('Planer'), RC: PDFString.of(`<body>${SECRET}</body>`) })),
      ),
    );
    expectSafe(await redact(src, { term: SECRET }));
  });

  it('4c a stamp whose appearance draws the term in plain letters: the byte check refuses', async () => {
    const src = await page2((s) => stamp(s, 1, s.c.register(s.c.flateStream(`BT /F1 12 Tf 5 5 Td (Kundin ${SECRET}) Tj ET`, formDict(s)))));
    expectSafe(await redact(src, { term: SECRET }));
  });

  // FINDING: a Stamp (or Square, Circle, Ink … any non-FreeText) annotation on an untouched page whose appearance
  // draws the term in a font of its own encoding. pdf.js extracts no text from such appearances (only FreeText and
  // text fields have `hasTextContent`), so the search does not mark page 2; the annotation is copied; its stream holds
  // only codes. Visible on screen in every viewer, handed out.
  it('4d a stamp whose appearance draws the term in an encoded font: visible in the output, handed out', async () => {
    const src = await page2((s) => {
      const { font, hex } = encodedFont(s, `Kundin ${SECRET}`);
      stamp(s, 1, s.c.register(s.c.flateStream(`BT /F1 12 Tf 5 5 Td <${hex}> Tj ET`, formDict(s, font))));
    });
    expectSafe(await redact(src, { term: SECRET }));
  });

  // FINDING: the same stamp with the plain letters written by an octal escape (`Muster\155ann`): no font trick needed.
  it('4e a stamp appearance with the term written with an octal escape: handed out', async () => {
    const src = await page2((s) => stamp(s, 1, s.c.register(s.c.flateStream(`BT /F1 12 Tf 5 5 Td (Kundin Muster\\155ann) Tj ET`, formDict(s)))));
    expectSafe(await redact(src, { term: SECRET }));
  });

  // FINDING: mixed-case hex (`<4d7573...6D616E6E>`) or hex with blanks: `byteForms` has hex only all-upper or all-lower.
  it('4f a stamp appearance with the term as mixed-case hex: handed out', async () => {
    const hexMixed = [...`Kundin ${SECRET}`].map((ch, i) => ch.charCodeAt(0).toString(16)[i % 2 ? 'toUpperCase' : 'toLowerCase']()).join(' ');
    const src = await page2((s) => stamp(s, 1, s.c.register(s.c.flateStream(`BT /F1 12 Tf 5 5 Td <${hexMixed}> Tj ET`, formDict(s)))));
    expectSafe(await redact(src, { term: SECRET }));
  });

  // FINDING: `inName` treats a match right after „/“ as a name token, also inside a string: `(Kundin/Mustermann)`.
  it('4g a stamp appearance with the term after a slash inside a string: handed out', async () => {
    const src = await page2((s) => stamp(s, 1, s.c.register(s.c.flateStream(`BT /F1 12 Tf 5 5 Td (Kundin/${SECRET}) Tj ET`, formDict(s)))));
    expectSafe(await redact(src, { term: SECRET }));
  });

  // FINDING: a stream with Flate and a PNG predictor (`DecodeParms`): the check decodes without the predictor, so a
  // zero byte stands every four bytes. pdf.js draws it correctly.
  it('4h a stamp appearance compressed with a PNG predictor: handed out', async () => {
    const data = await deflate(pngRows(`BT /F1 12 Tf 5 5 Td (Kundin ${SECRET}) Tj ET`));
    const src = await page2((s) => {
      const dict = s.c.obj({ ...formDict(s), Filter: 'FlateDecode', DecodeParms: { Predictor: 10, Columns: 4 }, Length: data.length }) as PDFDict;
      stamp(s, 1, s.c.register(PDFRawStream.of(dict, data)));
    });
    expectSafe(await redact(src, { term: SECRET }));
  });

  // FINDING: any stream whose dictionary has `/Length1` (taken for a font program) or `/Alternate` (an ICC profile) is
  // not searched. An appearance stream carrying an extra `/Length1 0` is handed out with the term in it.
  it('4i a stamp appearance whose dictionary carries /Length1: not searched, handed out', async () => {
    const src = await page2((s) => stamp(s, 1, s.c.register(s.c.flateStream(`BT /F1 12 Tf 5 5 Td (Kundin ${SECRET}) Tj ET`, { ...formDict(s), Length1: 0 }))));
    expectSafe(await redact(src, { term: SECRET }));
  });

  it('4j page-level XMP (/Metadata) of page 2 with the term: the byte check refuses', async () => {
    const src = await page2((s) => (s.pages[1] as Src['pages'][number]).node.set(N('Metadata'), s.c.register(s.c.flateStream(`<x:xmpmeta><dc:creator>${SECRET}</dc:creator></x:xmpmeta>`, { Type: 'Metadata', Subtype: 'XML' }))));
    expectSafe(await redact(src, { term: SECRET }));
  });

  it('4k /PieceInfo, /VP name, an OCG name in page 2’s resources: the string check refuses', async () => {
    const src = await page2((s) => {
      const p = s.pages[1] as Src['pages'][number];
      p.node.set(N('PieceInfo'), s.c.obj({ X: { LastModified: PDFString.of('D:20261201'), Private: PDFString.of(SECRET) } }));
      p.node.set(N('VP'), s.c.obj([{ Type: 'Viewport', BBox: [0, 0, 10, 10], Name: PDFString.of(SECRET) }]));
      p.node.Resources()?.set(N('Properties'), s.c.obj({ MC0: s.c.register(s.c.obj({ Type: 'OCG', Name: PDFString.of(`Ebene ${SECRET}`) })) }));
    });
    expectSafe(await redact(src, { term: SECRET }));
  });

  it('4l catalog-level: a named destination, an attachment name, a JavaScript name, an outline item’s URI action', async () => {
    const s = await source();
    await withPageOne(s);
    content(s, 1, line('Schnitt A-A', 500));
    const p2 = (s.pages[1] as Src['pages'][number]).ref;
    s.doc.catalog.set(N('Names'), s.c.obj({ Dests: { Names: [PDFString.of(SECRET), [p2, 'Fit']] }, JavaScript: { Names: [PDFString.of(SECRET), { S: 'JavaScript', JS: PDFString.of('1') }] } }));
    await s.doc.attach(new TextEncoder().encode('x'), `${SECRET}.txt`, { mimeType: 'text/plain' });
    const item = s.c.nextRef();
    const outlines = s.c.register(s.c.obj({ Type: 'Outlines', First: item, Last: item, Count: 1 }));
    s.c.assign(item, s.c.obj({ Title: PDFString.of('Schnitt'), Parent: outlines, Dest: [p2, 'Fit'], A: { S: 'URI', URI: PDFString.of(`https://example.invalid/${SECRET}`) } }));
    s.doc.catalog.set(N('Outlines'), outlines);
    expectSafe(await redact(await save(s), { term: SECRET }));
  });

  // FINDING (minor): a font named by the term (`/BaseFont /Mustermann`) on page 2: names are never counted.
  it('4m a font on page 2 named by the term: handed out', async () => {
    const src = await page2((s) => {
      const f = s.c.register(s.c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: `${SECRET}-Handschrift`, Encoding: 'WinAnsiEncoding' }));
      content(s, 1, 'BT /F2 12 Tf 60 500 Td (Schnitt) Tj ET', { Font: { F1: s.helv, F2: f } });
    });
    expectSafe(await redact(src, { term: SECRET }));
  });

  it('4n an image on page 2 with its own /Metadata stream holding the term', async () => {
    const src = await page2((s) => {
      const meta = s.c.register(s.c.flateStream(`<x:xmpmeta>${SECRET}</x:xmpmeta>`, { Type: 'Metadata', Subtype: 'XML' }));
      const img = s.c.register(s.c.stream(new Uint8Array([0, 255, 0, 255]), { Type: 'XObject', Subtype: 'Image', Width: 2, Height: 2, BitsPerComponent: 8, ColorSpace: 'DeviceGray', Metadata: meta }));
      content(s, 1, `${line('Schnitt A-A', 500)} q 50 0 0 50 60 60 cm /Im Do Q`, { XObject: { Im: img } });
    });
    expectSafe(await redact(src, { term: SECRET }));
  });

  // FINDING (minor): an ICC profile (its `desc` tag) is never searched: a profile naming the term is handed out.
  it('4o an ICC profile on page 2 whose description holds the term: handed out', async () => {
    const src = await page2((s) => {
      const icc = s.c.register(s.c.flateStream(`fake-icc desc Profil ${SECRET}`, { N: 1, Alternate: 'DeviceGray' }));
      const img = s.c.register(s.c.stream(new Uint8Array([0, 255, 0, 255]), { Type: 'XObject', Subtype: 'Image', Width: 2, Height: 2, BitsPerComponent: 8, ColorSpace: ['ICCBased', icc] }));
      content(s, 1, `${line('Schnitt A-A', 500)} q 50 0 0 50 60 60 cm /Im Do Q`, { XObject: { Im: img } });
    });
    expectSafe(await redact(src, { term: SECRET }));
  });

  it('4p a file attachment annotation on page 2 whose attached text file holds the term: the byte check refuses', async () => {
    const src = await page2(async (s) => {
      const ef = s.c.register(s.c.flateStream(`Vertrag mit Frau ${SECRET}`, { Type: 'EmbeddedFile' }));
      (s.pages[1] as Src['pages'][number]).node.addAnnot(s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'FileAttachment', Rect: [60, 60, 80, 80], FS: { Type: 'Filespec', F: PDFString.of('Anlage.txt'), EF: { F: ef } } })));
    });
    expectSafe(await redact(src, { term: SECRET }));
  });

  // FINDING: a file attachment annotation on an untouched page carrying a PDF: the inner PDF's own streams are
  // compressed, the check does not look inside; the attachment is copied with the page. Page-level attachments are
  // not in `documentParts` and nothing in the summary names them.
  it('4q a file attachment annotation on page 2 carrying a PDF that names the term: handed out', async () => {
    const inner = await PDFDocument.create();
    const f = await inner.embedFont(StandardFonts.Helvetica);
    inner.addPage(A4).drawText(`Vertrag mit Frau Erika ${SECRET}`, { x: 60, y: 700, size: 12, font: f });
    const innerBytes = await inner.save();
    const src = await page2(async (s) => {
      const ef = s.c.register(s.c.flateStream(innerBytes, { Type: 'EmbeddedFile', Subtype: 'application/pdf' }));
      (s.pages[1] as Src['pages'][number]).node.addAnnot(
        s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'FileAttachment', Rect: [60, 60, 80, 80], Contents: PDFString.of('Anlage'), FS: { Type: 'Filespec', F: PDFString.of('Anlage.pdf'), EF: { F: ef } } })),
      );
    });
    expectSafe(await redact(src, { term: SECRET }));
  });

  it('4r a JavaScript action on a page-2 link, written as a string', async () => {
    const src = await page2((s) => (s.pages[1] as Src['pages'][number]).node.addAnnot(s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Link', Rect: [60, 60, 200, 80], A: { S: 'JavaScript', JS: PDFString.of(`app.alert('${SECRET}')`) } }))));
    expectSafe(await redact(src, { term: SECRET }));
  });
});

describe('5: encodings and spellings on an untouched page (search redaction)', () => {
  async function p2(ops: string, term = SECRET, fontExtra?: (s: Src) => Record<string, unknown>): Promise<Outcome> {
    const s = await source();
    await withPageOne(s, line(`Bauherr ${term}`));
    content(s, 1, ops, fontExtra ? fontExtra(s) : {});
    return redact(await save(s), { term });
  }

  it('5a the term split over two strings of a TJ array with kerning', async () => {
    expectSafe(await p2('BT /F1 12 Tf 60 500 Td [(Must) -30 (er) 40 (mann)] TJ ET'));
  });
  it('5b octal escapes and a backslash-newline inside a literal string', async () => {
    expectSafe(await p2('BT /F1 12 Tf 60 500 Td (\\115uster\\\nmann) Tj ET'));
  });
  it('5c the term broken over two lines without a hyphen („Erika“ / „Mustermann“, term „Erika Mustermann“)', async () => {
    const s = await source();
    await withPageOne(s, line('Erika Mustermann'));
    content(s, 1, 'BT /F1 12 Tf 60 500 Td (Bauherrin Erika) Tj 0 -14 Td (Mustermann, Musterweg 3) Tj ET');
    expectSafe(await redact(await save(s), { term: 'Erika Mustermann' }));
  });
  it('5d upper case on the plan', async () => {
    expectSafe(await p2(`BT /F1 12 Tf 60 500 Td (${SECRET.toUpperCase()}) Tj ET`));
  });
  it('5e „ß“ typed, „SS“ on the plan (HAUPTSTRASSE): the search misses page 2, the byte check refuses', async () => {
    expectSafe(await p2('BT /F1 12 Tf 60 500 Td (HAUPTSTRASSE 17) Tj ET', 'Hauptstraße 17'));
  });
  it('5f the term with an „fi“ ligature glyph', async () => {
    const s = await source();
    await withPageOne(s, line('Bauherr Fischer'));
    const lig = s.c.register(s.c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: { Type: 'Encoding', BaseEncoding: 'WinAnsiEncoding', Differences: [0x80, 'fi'] } }));
    content(s, 1, 'BT /F2 12 Tf 60 500 Td (\\200scher) Tj ET', { Font: { F1: s.helv, F2: lig } });
    expectSafe(await redact(await save(s), { term: 'Fischer' }));
  });
  it('5g the term drawn in a font of its own encoding with a ToUnicode map (pdf.js reads it)', async () => {
    const s = await source();
    await withPageOne(s);
    const { font, hex } = encodedFont(s, SECRET);
    content(s, 1, `BT /F2 12 Tf 60 500 Td <${hex}> Tj ET`, { Font: { F1: s.helv, F2: font } });
    expectSafe(await redact(await save(s), { term: SECRET }));
  });
  it('5h „ü“ written as u and a combining diaeresis by the ToUnicode map', async () => {
    const s = await source();
    await withPageOne(s, line('Bauherr M\\374ller'));
    const cmap = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X def /CMapType 2 def 1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfchar <FC> <00750308> endbfchar endcmap CMapName currentdict /CMap defineresource pop end end';
    const f = s.c.register(s.c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding', ToUnicode: s.c.register(s.c.flateStream(cmap)) }));
    content(s, 1, 'BT /F2 12 Tf 60 500 Td (M\\374ller) Tj ET', { Font: { F1: s.helv, F2: f } });
    expectSafe(await redact(await save(s), { term: 'Müller' }));
  });

  // FINDING: „ü“ set as u plus a spacing diaeresis glyph (as TeX and some CAD fonts draw umlauts). It looks like
  // „Müller“; pdf.js reads „Mu¨ller“; NFKC per string turns „¨“ into „ ̈“, the space breaks the composition, and
  // neither the search nor the check matches. Page 2 is handed out unchanged.
  it('5i „ü“ drawn as u with a positioned spacing diaeresis: page 2 is not redacted', async () => {
    const r = await p2('BT /F1 12 Tf 60 500 Td [(Mu) 556 (\\250) (ller)] TJ ET', 'Müller');
    // what page 2 still draws: „Mu“ „¨“ „ller“, as pdf.js reads it
    expectSafe({ ...r, leak: r.status === 'handed-out' && !r.pages.includes(2) ? ['page 2 kept unchanged: it draws Mu ¨ ller'] : [] });
  });
});

describe('6: filters and file structure', () => {
  async function xmpOn2(stream: (s: Src) => PDFRef): Promise<Outcome> {
    const s = await source();
    await withPageOne(s);
    content(s, 1, line('Schnitt A-A', 500));
    (s.pages[1] as Src['pages'][number]).node.set(N('Metadata'), stream(s));
    return redact(await save(s), { term: SECRET });
  }
  const xmp = new TextEncoder().encode(`<x:xmpmeta><dc:creator>Erika ${SECRET}</dc:creator></x:xmpmeta>`);

  it('6a [/ASCII85Decode /FlateDecode]', async () => {
    const a85 = new TextEncoder().encode(ascii85(await deflate(xmp)));
    expectSafe(await xmpOn2((s) => s.c.register(PDFRawStream.of(s.c.obj({ Type: 'Metadata', Subtype: 'XML', Filter: ['ASCII85Decode', 'FlateDecode'], Length: a85.length }) as PDFDict, a85))));
  });
  it('6b LZWDecode', async () => {
    const data = lzw(xmp);
    expectSafe(await xmpOn2((s) => s.c.register(PDFRawStream.of(s.c.obj({ Type: 'Metadata', Subtype: 'XML', Filter: 'LZWDecode', Length: data.length }) as PDFDict, data))));
  });
  it('6c the source with object streams and a cross-reference stream (library default)', async () => {
    const s = await source();
    await withPageOne(s);
    content(s, 1, line('Schnitt A-A', 500));
    s.doc.setTitle(`Akte ${SECRET}`);
    expectSafe(await redact(await s.doc.save({ useObjectStreams: true }), { term: SECRET, clearInfo: true }));
  });
  it('6d an incremental update: an earlier revision of page 1’s content (and an old object only it had) names the term', async () => {
    const s = await source();
    content(s, 0, line(`Altfassung ${SECRET}`));
    content(s, 1, line('Schnitt A-A', 500));
    const old = s.c.register(s.c.flateStream(`(Notiz ${SECRET})`));
    void old;
    const base = await save(s);
    const contentsRef = (s.pages[0] as Src['pages'][number]).node.get(N('Contents')) as PDFRef;
    const body = `${contentsRef.objectNumber} 0 obj\n<< /Length ${line('Neufassung Bauherr Mustermann').length} >>\nstream\n${line('Neufassung Bauherr Mustermann')}\nendstream\nendobj\n`;
    const start = base.length;
    const txt = latin1(base);
    const prev = Number(/startxref\s+(\d+)/.exec(txt.slice(txt.lastIndexOf('startxref')))?.[1]);
    const xrefAt = start + body.length;
    const size = s.c.largestObjectNumber + 1;
    const upd = `${body}xref\n0 1\n0000000000 65535 f \n${contentsRef.objectNumber} 1\n${String(start).padStart(10, '0')} 00000 n \ntrailer\n<< /Size ${size} /Root ${s.c.trailerInfo.Root?.toString()} /Prev ${prev} >>\nstartxref\n${xrefAt}\n%%EOF\n`;
    const src = new Uint8Array([...base, ...new TextEncoder().encode(upd)]);
    expectSafe(await redact(src, { term: SECRET, pages: [1], look: 'Altfassung' }));
    expectSafe(await redact(src, { term: SECRET, pages: [1], look: `Notiz ${SECRET}` }));
  });
});

describe('7: the document information and XMP', () => {
  /** The Info dictionary (the library keeps its getter private): set one entry so it exists, then look it up. */
  const infoDict = (s: Src): PDFDict => {
    s.doc.setCreator('Planwerkzeug (erfunden)');
    return s.c.lookup(s.c.trailerInfo.Info, PDFDict);
  };
  async function info(set: (s: Src) => void, clearInfo: boolean): Promise<Outcome> {
    const s = await source();
    await withPageOne(s);
    content(s, 1, line('Schnitt A-A', 500));
    set(s);
    return redact(await save(s), { term: SECRET, pages: [1], clearInfo });
  }
  it('7a the term in Author, information kept: refused', async () => {
    const r = await info((s) => s.doc.setAuthor(`Erika ${SECRET}`), false);
    expectSafe(r);
    expect(r.status).toBe('refused-write');
  });
  it('7b the term only in a custom Info key, information kept', async () => {
    expectSafe(await info((s) => infoDict(s).set(N('Bauherr'), PDFHexString.fromText(SECRET)), false));
  });
  it('7c the term only in the XMP, information kept', async () => {
    expectSafe(await info((s) => s.doc.catalog.set(N('Metadata'), s.c.register(s.c.flateStream(`<x:xmpmeta>${SECRET}</x:xmpmeta>`, { Type: 'Metadata', Subtype: 'XML' }))), false));
  });
  it('7d the term as the NAME of /Trapped, information kept', async () => {
    expectSafe(await info((s) => infoDict(s).set(N('Trapped'), N(SECRET)), false));
  });
});

describe('8: short terms and terms without a letter (not searched in the bytes)', () => {
  const PHONE = '0171 2345678';
  async function on2(build: (s: Src) => void, term: string): Promise<Outcome> {
    const s = await source();
    await withPageOne(s, line(`Telefon ${term}`));
    content(s, 1, line('Schnitt A-A', 500));
    build(s);
    return redact(await save(s), { term });
  }
  it('8a a phone number in a note’s /Contents on page 2: hit by the search', async () => {
    expectSafe(await on2((s) => (s.pages[1] as Src['pages'][number]).node.addAnnot(s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Text', Rect: [60, 60, 80, 80], Contents: PDFString.of(`Rückruf ${PHONE}`) }))), PHONE));
  });
  it('8b a phone number in a /PieceInfo string of page 2: the string check covers it', async () => {
    expectSafe(await on2((s) => (s.pages[1] as Src['pages'][number]).node.set(N('PieceInfo'), s.c.obj({ X: { LastModified: PDFString.of('D:2026'), Private: PDFString.of(PHONE) } })), PHONE));
  });
  // FINDING: a number drawn in plain digits by a stamp appearance on page 2: not in page text, not a string of an
  // object, and no letter, so not searched in the bytes. Visible on the page, handed out.
  it('8c a phone number drawn by a stamp appearance on page 2: handed out', async () => {
    expectSafe(await on2((s) => stamp(s, 1, s.c.register(s.c.flateStream(`BT /F1 12 Tf 5 5 Td (Tel. ${PHONE}) Tj ET`, formDict(s)))), PHONE));
  });
  // FINDING: a number in page 2's XMP (/Metadata of the page): handed out.
  it('8d a phone number in the page-level XMP of page 2: handed out', async () => {
    expectSafe(await on2((s) => (s.pages[1] as Src['pages'][number]).node.set(N('Metadata'), s.c.register(s.c.flateStream(`<x:xmpmeta>${PHONE}</x:xmpmeta>`, { Type: 'Metadata', Subtype: 'XML' }))), PHONE));
  });
  // FINDING: a three-letter term („Kim“) in a stream of page 2 (here its XMP): too short for the byte check.
  it('8e a three-letter name in the page-level XMP of page 2: handed out', async () => {
    expectSafe(await on2((s) => (s.pages[1] as Src['pages'][number]).node.set(N('Metadata'), s.c.register(s.c.flateStream('<x:xmpmeta><dc:creator>Kim</dc:creator></x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' }))), 'Kim'));
  });
});

describe('9: the self-check fed bad outputs directly', () => {
  /** A clean redacted output of a 2-page source (page 1 redacted), then `spoil` adds something to it. */
  async function spoiled(spoil: (d: PDFDocument) => void): Promise<{ ok: boolean; findings: string[]; leak: string[] }> {
    const s = await source();
    await withPageOne(s);
    content(s, 1, line('Schnitt A-A', 500));
    const w = await writeRedacted(await save(s), { images: [{ page: 1, jpeg: jpegFixture(true) }], dropOutline: [], dropLabels: [], clearInfo: true, terms: [SECRET], withoutPlanForTestsOnly: true });
    if (!w.ok) throw new Error(w.reason);
    const d = await PDFDocument.load(w.bytes, { updateMetadata: false });
    spoil(d);
    const bytes = await d.save({ useObjectStreams: false });
    const v = await verifyRedacted(bytes, { pages: 2, redacted: [1], terms: [SECRET], areaTexts: [], infoCleared: true }, await withPdfJs(bytes, (x) => readBackWith(x as never)));
    return { ok: v.ok, findings: v.findings, leak: await whereIs(bytes, SECRET) };
  }
  const page2Ref = (d: PDFDocument) => d.getPage(1);
  const addStamp = (d: PDFDocument, ops: string, extra: Record<string, unknown> = {}) => {
    const f = d.context.register(d.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' }));
    const ap = d.context.register(d.context.flateStream(ops, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 40], Resources: { Font: { F1: f } }, ...extra }));
    page2Ref(d).node.addAnnot(d.context.register(d.context.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [100, 100, 400, 140], AP: { N: ap } })));
  };

  it('9a the term in a compressed, unreferenced stream: found', async () => {
    const r = await spoiled((d) => d.context.register(d.context.flateStream(`(${SECRET}) Tj`)));
    expect(r.ok).toBe(false);
  });
  it('9b the term in a stamp appearance, plain: found', async () => {
    expect((await spoiled((d) => addStamp(d, `BT /F1 12 Tf 5 5 Td (${SECRET}) Tj ET`))).ok).toBe(false);
  });
  // FINDING: each of these outputs shows „Mustermann“ on page 2 and passes the self-check.
  it('9c-octal the term in a stamp appearance with an octal escape: passes', async () => {
    expect((await spoiled((d) => addStamp(d, 'BT /F1 12 Tf 5 5 Td (Muster\\155ann) Tj ET'))).ok).toBe(false);
  });
  it('9d-hex the term in mixed-case hex: passes', async () => {
    expect((await spoiled((d) => addStamp(d, 'BT /F1 12 Tf 5 5 Td <4d75737465726D616E6E> Tj ET'))).ok).toBe(false);
  });
  it('9e-slash the term after a slash inside a string: passes', async () => {
    expect((await spoiled((d) => addStamp(d, `BT /F1 12 Tf 5 5 Td (Frau/${SECRET}) Tj ET`))).ok).toBe(false);
  });
  it('9f-length1 the term in a stream whose dictionary has /Length1: passes', async () => {
    expect((await spoiled((d) => addStamp(d, `BT /F1 12 Tf 5 5 Td (${SECRET}) Tj ET`, { Length1: 0 }))).ok).toBe(false);
  });
  it('9g-alternate the term in a stream whose dictionary has /Alternate: passes', async () => {
    expect((await spoiled((d) => addStamp(d, `BT /F1 12 Tf 5 5 Td (${SECRET}) Tj ET`, { Alternate: 'DeviceRGB' }))).ok).toBe(false);
  });
  it('9h an unreferenced object: found', async () => {
    expect((await spoiled((d) => d.context.register(d.context.obj({ X: PDFNumber.of(1) })))).ok).toBe(false);
  });
});

describe('12: text an untouched page holds outside its crop box', () => {
  async function outsideCrop(text: string): Promise<Outcome> {
    const s = await source();
    await withPageOne(s, line(`Bauherr ${text}`));
    // page 2 shows only its lower half; the line above the crop box is in its content, invisible in every viewer
    content(s, 1, `${line('Schnitt A-A', 300)} ${line(`Bauherr ${text}`, 700)}`);
    (s.pages[1] as Src['pages'][number]).node.set(N('CropBox'), s.c.obj([0, 0, 595.28, 420]));
    return redact(await save(s), { term: text });
  }
  it('12a a name outside the crop box of page 2: pdf.js does not read it, the byte check refuses', async () => {
    expectSafe(await outsideCrop(SECRET));
  });
  // FINDING: the same with a number: pdf.js drops text outside the crop box from the text content (the search does not
  // mark page 2), the copy keeps the whole content stream, and a text without a letter is not searched in the bytes.
  it('12b a phone number outside the crop box of page 2: handed out', async () => {
    expectSafe(await outsideCrop('0171 2345678'));
  });
});

/* =================================================================================================== */
/* 13: new attacks against the second version (the drawn-text source, the token walk, the parse-based scan) */

describe('13: new attacks against the fix (term „Mustermann“ on page 1, the attack on page 2)', () => {
  async function on2(build: (s: Src) => void | Promise<void>, term = SECRET, p1 = line(`Bauherr Erika ${SECRET}`)): Promise<Outcome> {
    const s = await source();
    content(s, 0, p1);
    content(s, 1, line('Schnitt A-A', 500));
    await build(s);
    return redact(await save(s), { term });
  }

  it('13a a Type 3 font whose glyph procedure draws the term in Helvetica (the page shows only a glyph „x“)', async () => {
    const r = await on2((s) => {
      const proc = s.c.register(s.c.flateStream(`0 0 d0 BT /F1 1 Tf 0 0 Td (Kundin ${SECRET}) Tj ET`));
      const t3 = s.c.register(s.c.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 10, 10], FontMatrix: [0.1, 0, 0, 0.1, 0, 0], CharProcs: { x: proc }, Encoding: { Type: 'Encoding', Differences: [120, 'x'] }, FirstChar: 120, LastChar: 120, Widths: [10], Resources: { Font: { F1: s.helv } } }));
      content(s, 1, `${line('Schnitt A-A', 500)} BT /T3 12 Tf 60 400 Td (x) Tj ET`, { Font: { F1: s.helv, T3: t3 } });
    });
    expectSafe(r);
    expect(r.status).not.toBe('handed-out');
  });

  it('13b the term in a shading dictionary and in a tiling pattern’s content, both drawn by page 2', async () => {
    const r = await on2((s) => {
      const sh = s.c.obj({ ShadingType: 2, ColorSpace: 'DeviceGray', Coords: [0, 0, 100, 0], Function: { FunctionType: 2, Domain: [0, 1], C0: [0], C1: [1], N: 1 }, LVSNotiz: PDFString.of(`Verlauf ${SECRET}`) });
      const pat = s.c.register(s.c.flateStream(`BT /F1 6 Tf 0 0 Td (${SECRET}) Tj ET`, { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 60, 10], XStep: 60, YStep: 10, Resources: { Font: { F1: s.helv } } }));
      content(s, 1, `${line('Schnitt A-A', 500)} q /Sh1 sh Q /Pattern cs /P1 scn 60 60 200 100 re f`, { Shading: { Sh1: sh }, Pattern: { P1: pat } });
    });
    expectSafe(r);
    expect(r.status).not.toBe('handed-out');
  });

  it('13c a note’s rich text /RC with XML entities (Muster&#x6D;ann), no /Contents', async () => {
    expectSafe(await on2((s) => (s.pages[1] as Src['pages'][number]).node.addAnnot(s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Text', Rect: [60, 60, 80, 80], RC: PDFString.of('<body><p>Kundin Muster&#x6D;ann</p></body>') })))));
  });

  it('13d the term with a no-break space and a thin space between its words (term „Erika Mustermann“)', async () => {
    const s = await source();
    content(s, 0, line('Bauherr Erika Mustermann'));
    const tu = s.c.register(s.c.flateStream('1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfchar <A0> <2009> endbfchar'));
    const thin = s.c.register(s.c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding', ToUnicode: tu }));
    content(s, 1, 'BT /F1 12 Tf 60 500 Td (Erika\\240Mustermann) Tj 0 -20 Td /F2 12 Tf (Erika\\240Mustermann) Tj ET', { Font: { F1: s.helv, F2: thin } });
    const r = await redact(await save(s), { term: 'Erika Mustermann' });
    expectSafe(r);
    // the search finds it on page 2 and redacts that page: handed out, page 2 a picture
    expect(r.pages).toEqual([1, 2]);
  });

  it('13e a form field’s value /V on a widget of page 2 with only /DA (no appearance): the field has no parent to drop', async () => {
    expectSafe(await on2((s) => (s.pages[1] as Src['pages'][number]).node.addAnnot(s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of('kunde'), V: PDFString.of(`Erika ${SECRET}`), DA: PDFString.of('/Helv 10 Tf 0 g'), Rect: [60, 60, 260, 80] })))));
  });

  it('13f text in an optional-content group switched off: invisible, yet in the file', async () => {
    const r = await on2(async (s) => {
      const ocg = s.c.register(s.c.obj({ Type: 'OCG', Name: PDFString.of('Ebene aus') }));
      s.doc.catalog.set(N('OCProperties'), s.c.obj({ OCGs: [ocg], D: { OFF: [ocg] } }));
      content(s, 1, `${line('Schnitt A-A', 500)} /OC /MC0 BDC ${line(`Geheim ${SECRET}`, 300)} EMC`, { Properties: { MC0: ocg } });
    });
    expectSafe(r);
  });

  it('13g a link’s URI with the term percent-encoded (Muster%6Dann)', async () => {
    expectSafe(await on2((s) => (s.pages[1] as Src['pages'][number]).node.addAnnot(s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Link', Rect: [60, 60, 200, 80], A: { S: 'URI', URI: PDFString.of('https://example.invalid/akte/Muster%6Dann') } })))));
  });

  it('13h a PDF naming the term, hidden as an embedded file under a private key of a square annotation on page 2', async () => {
    const inner = await PDFDocument.create();
    const f = await inner.embedFont(StandardFonts.Helvetica);
    inner.addPage(A4).drawText(`Vertrag mit Frau ${SECRET}`, { x: 60, y: 700, size: 12, font: f });
    const innerBytes = await inner.save();
    const r = await on2((s) => {
      const ef = s.c.register(s.c.flateStream(innerBytes, { Type: 'EmbeddedFile' }));
      (s.pages[1] as Src['pages'][number]).node.addAnnot(s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Square', Rect: [60, 60, 80, 80], LVSAnhang: { Type: 'Filespec', F: PDFString.of('x.pdf'), EF: { F: ef } } })));
    });
    expectSafe(r);
    expect(r.status).toBe('refused-write');
    expect(r.why[0]).toMatch(/^„Mustermann“ steht auf Seite 2 noch im gezeichneten Inhalt im Anhang „x\.pdf“\. Bitte Seite 2 zusätzlich schwärzen; es wurde nichts geschrieben\.$/);
  });

  it('13i the term only in a stamp’s down appearance (/AP /D), which pdf.js does not draw', async () => {
    const r = await on2((s) => {
      const n = s.c.register(s.c.flateStream('BT /F1 12 Tf 5 5 Td (Freigegeben) Tj ET', formDict(s)));
      const d = s.c.register(s.c.flateStream(`BT /F1 12 Tf 5 5 Td (${SECRET}) Tj ET`, formDict(s)));
      (s.pages[1] as Src['pages'][number]).node.addAnnot(s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [100, 100, 400, 140], AP: { N: n, D: d } })));
    });
    expectSafe(r);
    expect(r.status).toBe('refused-write');
  });

  it('13j the term split over two content streams of page 2 ([c1 c2]): „Muster“ in one, „mann“ in the other', async () => {
    const s = await source();
    content(s, 0, line(`Bauherr Erika ${SECRET}`));
    const p = s.pages[1] as Src['pages'][number];
    p.node.set(N('Resources'), s.c.obj({ Font: { F1: s.helv } }));
    p.node.set(N('Contents'), s.c.obj([s.c.register(s.c.flateStream('BT /F1 12 Tf 60 500 Td (Muster) Tj')), s.c.register(s.c.flateStream('(mann) Tj ET'))]));
    const r = await redact(await save(s), { term: SECRET });
    expectSafe(r);
    expect(r.pages).toEqual([1, 2]);
  });

  it('13k a phone number in a widget’s /MK caption (/CA) on page 2', async () => {
    const PHONE = '0171 2345678';
    expectSafe(await on2((s) => (s.pages[1] as Src['pages'][number]).node.addAnnot(s.c.register(s.c.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Btn', Rect: [60, 60, 160, 80], MK: { CA: PDFString.of(`Tel. ${PHONE}`) } }))), PHONE, line(`Telefon ${PHONE}`)));
  });
});
