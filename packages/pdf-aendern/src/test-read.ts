/**
 * For the tests only: a plan page written by the repository's own PDF writer (`@lv-studio/pdf`), and what pdf.js
 * (the reader the PDF tool shows with) reads back from a PDF — its annotations per page and the length of a page's
 * operator list. pdf.js's legacy build runs in Node without a worker of its own.
 *
 * Tests outside this workspace import it as `@lv-studio/pdf-aendern/test-support` (no part of an app does): this
 * workspace is the only one that declares `@cantoo/pdf-lib`, so they build their own test PDFs with the library's names
 * re-exported here and never import the library themselves.
 */
import { decodePDFRawStream, type PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFOperator, PDFOperatorNames, PDFRawStream, PDFString, StandardFonts } from '@cantoo/pdf-lib';
import { Page, render } from '@lv-studio/pdf';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { writeOutline } from './outline.js';

/** The library's names the tests of other workspaces build their PDFs with. */
export { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFRef, PDFString, StandardFonts } from '@cantoo/pdf-lib';

export type PdfJsAnnotation = Record<string, unknown> & {
  id: string;
  subtype: string;
  rect: number[];
  contentsObj?: { str: string };
  titleObj?: { str: string };
  modificationDate?: string | null;
  creationDate?: string | null;
  lineCoordinates?: number[];
  vertices?: ArrayLike<number> | null;
  quadPoints?: ArrayLike<number> | null;
  inReplyTo?: string;
  replyType?: string;
  it?: string;
  hasAppearance?: boolean;
  borderStyle?: { width: number; style: number; dashArray: number[] };
  color?: ArrayLike<number> | null;
};

/** A fictional plan sheet: two pages A3 landscape with a few lines and words. */
export function planPdf(): Uint8Array {
  const pages = [1, 2].map((n) => {
    const p = new Page(n, 1190, 842);
    p.text(60, 60, `Grundriss EG · Blatt ${n} (erfunden)`, { size: 14, bold: true });
    p.line(100, 200, 900, 200);
    p.line(100, 600, 900, 600);
    p.line(100, 200, 100, 600);
    p.line(900, 200, 900, 600);
    p.text(120, 230, 'Raum 0.21 Flur', { size: 10 });
    return p;
  });
  return render(pages, { title: 'Grundriss EG (erfunden)', producer: 'LV-Studio Test' });
}

/**
 * A copy of `bytes` with a link on page 1 (ISO 32000-1, Table 173 and its example: Subtype Link, Rect, Border,
 * Dest) — an annotation the PDF tool does not show, for the tests that it is counted and named, never dropped.
 */
export async function withLink(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes.slice());
  const page = doc.getPage(0);
  const link = doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [60, 760, 200, 780], Border: [0, 0, 0], Dest: [page.ref, 'Fit'] });
  page.node.addAnnot(doc.context.register(link));
  return doc.save();
}

/** A fictional plan set of `n` pages A3 landscape, each saying its sheet in words („Werkplan Blatt 2 von 3“). */
export function sheetsPdf(name: string, n: number): Uint8Array {
  const pages = Array.from({ length: n }, (_, i) => {
    const p = new Page(i + 1, 1190, 842);
    p.text(60, 60, `${name} Blatt ${i + 1} von ${n} (erfunden)`, { size: 14 });
    p.line(100, 200, 900, 200);
    return p;
  });
  return render(pages, { title: `${name} (erfunden)`, producer: 'LV-Studio Test' });
}

/**
 * A fictional plan set of four sheets (the plan twice), with an outline „Grundriss“ → page 1, „Schnitt“ → page 3
 * (written by `writeOutline`, proven in `pages.test.ts`) and the link of `withLink` on page 1 (to page 1).
 */
export async function planSet(): Promise<Uint8Array> {
  const a = await PDFDocument.load(await withLink(planPdf()));
  const [p3, p4] = await a.copyPages(await PDFDocument.load(planPdf()), [0, 1]);
  if (p3) a.addPage(p3);
  if (p4) a.addPage(p4);
  writeOutline(a, [
    { title: 'Grundriss', page: 1 },
    { title: 'Schnitt', page: 3 },
  ]);
  return a.save();
}

type PdfJs = typeof import('pdfjs-dist');
let pdfjs: Promise<PdfJs> | null = null;
const load = (): Promise<PdfJs> => {
  pdfjs ??= import('pdfjs-dist/legacy/build/pdf.mjs') as unknown as Promise<PdfJs>;
  return pdfjs;
};

/** Open `bytes` with pdf.js, hand the document to `use`, and close it again. */
export async function withPdfJs<T>(bytes: Uint8Array, use: (doc: PDFDocumentProxy) => Promise<T>): Promise<T> {
  const lib = await load();
  const task = lib.getDocument({ data: bytes.slice(), verbosity: 0 });
  try {
    return await use(await task.promise);
  } finally {
    await task.destroy();
  }
}

/** Every page's annotations as pdf.js's `getAnnotations` gives them (index 0 = page 1). */
export function readAnnotations(bytes: Uint8Array): Promise<PdfJsAnnotation[][]> {
  return withPdfJs(bytes, async (doc) => {
    const out: PdfJsAnnotation[][] = [];
    for (let i = 1; i <= doc.numPages; i += 1) out.push((await (await doc.getPage(i)).getAnnotations()) as unknown as PdfJsAnnotation[]);
    return out;
  });
}

/** How many operators pdf.js draws page `n` with (the page's content and, by default, its annotations' appearances). */
export function operatorCount(bytes: Uint8Array, n: number): Promise<number> {
  return withPdfJs(bytes, async (doc) => (await (await doc.getPage(n)).getOperatorList()).fnArray.length);
}

/** An outline item as pdf.js reads it: its title, the page it opens (1-based; `null`: none) and its children. */
export interface PdfJsOutlineItem {
  title: string;
  page: number | null;
  items: PdfJsOutlineItem[];
}

type DestDoc = PDFDocumentProxy & { getDestination(id: string): Promise<unknown[] | null>; getPageIndex(ref: unknown): Promise<number> };

/** The 1-based page a destination (explicit, or named) opens, as pdf.js resolves it; `null` when none. */
async function pageOfDest(doc: PDFDocumentProxy, dest: unknown): Promise<number | null> {
  const d = doc as DestDoc;
  try {
    const explicit = typeof dest === 'string' ? await d.getDestination(dest) : dest;
    if (!Array.isArray(explicit) || explicit.length === 0) return null;
    const ref = explicit[0];
    return (typeof ref === 'number' ? ref : await d.getPageIndex(ref)) + 1;
  } catch {
    return null;
  }
}

/** The outline as pdf.js reads it (`getOutline`), each item's page resolved (`getDestination`, `getPageIndex`). */
export function readOutlineJs(bytes: Uint8Array): Promise<PdfJsOutlineItem[]> {
  return withPdfJs(bytes, async (doc) => {
    const walk = async (list: { title: string; dest: unknown; items: unknown[] }[]): Promise<PdfJsOutlineItem[]> => {
      const out: PdfJsOutlineItem[] = [];
      for (const o of list) out.push({ title: o.title, page: await pageOfDest(doc, o.dest), items: await walk(o.items as never) });
      return out;
    };
    return walk(((await doc.getOutline()) ?? []) as never);
  });
}

/** The page labels as pdf.js reads them (`getPageLabels`; `null` when the PDF has none). */
export function readLabelsJs(bytes: Uint8Array): Promise<string[] | null> {
  return withPdfJs(bytes, (doc) => doc.getPageLabels());
}

/** Each page's rotation (pdf.js's `rotate`, from `/Rotate`) and its text, in order. */
export function readPagesJs(bytes: Uint8Array): Promise<{ rotate: number; text: string }[]> {
  return withPdfJs(bytes, async (doc) => {
    const out: { rotate: number; text: string }[] = [];
    for (let i = 1; i <= doc.numPages; i += 1) {
      const page = await doc.getPage(i);
      const text = (await page.getTextContent()).items.map((x) => ('str' in x ? x.str : '')).join(' ');
      out.push({ rotate: page.rotate, text });
    }
    return out;
  });
}

/** Each page's links as pdf.js reads them: the page a link opens (1-based, `null`: none of this PDF) or its URL. */
export function readLinksJs(bytes: Uint8Array): Promise<{ page: number | null; url: string | null }[][]> {
  return withPdfJs(bytes, async (doc) => {
    const out: { page: number | null; url: string | null }[][] = [];
    for (let i = 1; i <= doc.numPages; i += 1) {
      const annots = (await (await doc.getPage(i)).getAnnotations()) as { subtype: string; dest?: unknown; url?: string }[];
      const links: { page: number | null; url: string | null }[] = [];
      for (const a of annots) if (a.subtype === 'Link') links.push({ page: a.dest === undefined ? null : await pageOfDest(doc, a.dest), url: a.url ?? null });
      out.push(links);
    }
    return out;
  });
}

/* ---------- Schwärzen (PW12): real JPEGs and a source with text in every hiding place ---------- */

const JPEG_PORTRAIT =
  '/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCABjAEYDASIAAhEBAxEB/8QAGAABAQEBAQAAAAAAAAAAAAAAAAgGBwX/xAAlEAEAAAQGAgIDAAAAAAAAAAAAAQIDBQQGBxIUIhMhGEFWpNP/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AqkEga96xZ7yrqxfbNYb7xLbhvB4qPDoVNu6hTnm7TSRjHtNGPuP2CvxAHyD1P/Jv0ML/ADdA0E1iz3mrVixWa/X3l23E+fy0eHQp7ttCpPL2lkhGHaWEfUfoFfgAAAAAMBmnR3Imar7irzfrFy7lidvlrcyvT3bZYSS9ZZ4Qh1lhD1D6b8Byr4+aYfjP7+K/o9bK2juRMq33C3mw2LiXLDbvFW5lept3Sxkm6zTxhHrNGHuH234AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/9k=';
const JPEG_LANDSCAPE =
  '/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCABGAGMDASIAAhEBAxEB/8QAGAABAQEBAQAAAAAAAAAAAAAAAAgGBwX/xAAlEAEAAAQGAgIDAAAAAAAAAAAAAQIDBQQGBxIUIhMhGEFWpNP/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AqkEga96xZ7yrqxfbNYb7xLbhvB4qPDoVNu6hTnm7TSRjHtNGPuP2CvxAHyD1P/Jv0ML/ADdA0E1iz3mrVixWa/X3l23E+fy0eHQp7ttCpPL2lkhGHaWEfUfoFfgAAAAAAAAAMBmnR3Imar7irzfrFy7lidvlrcyvT3bZYSS9ZZ4Qh1lhD1D6b8Byr4+aYfjP7+K/o9bK2juRMq33C3mw2LiXLDbvFW5lept3Sxkm6zTxhHrNGHuH234AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/9k=';

const fromBase64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/**
 * A real JPEG (drawn once with a canvas, white with a black bar): 70 × 99 pixels upright, 99 × 70 lying — the sides of
 * the A sizes, so it fits an A4 or A3 page as the redacted page's picture.
 */
export const jpegFixture = (upright: boolean): Uint8Array => fromBase64(upright ? JPEG_PORTRAIT : JPEG_LANDSCAPE);

/** The text of the fictional source, each a place a redaction has to reach (`privatePdf`). */
export const PRIVATE = {
  /** Page 1's line under the area redacted in the tests; the name also stands on page 2. */
  areaLine: 'Bauherr: Erika Mustermann',
  term: 'Mustermann',
  /** On page 2, outside any area. */
  page2Line: 'Ansprechpartnerin Erika Mustermann',
  /** Page 1, drawn by a font whose codes are not its letters (its own encoding and a ToUnicode map). */
  encoded: 'Musterweg 12',
  note: 'Rückruf bei Frau Mustermann',
  freeText: 'Freitext Kundin Mustermann',
  richText: 'Reichtext Kundin Mustermann',
  fieldValue: 'Kundennummer KD-0815',
  piece: 'Seitenstück Musterhaus',
  thumb: 'DAUMENBILD',
  bead: 'Artikel Musterhaus',
  actualText: 'Ersatztext Mustermann',
  alt: 'Alternativtext Musterhaus',
  script: 'Skript Musterhaus',
  attachment: 'Anhang Musterhaus',
  layer: 'Ebene Musterhaus',
} as const;

/** The codes of `PRIVATE.encoded` in its font: 0x80 upward, one per distinct character. */
const ENCODED_CHARS = [...new Set(PRIVATE.encoded)];
const GLYPH: Record<string, string> = { ' ': 'space', '1': 'one', '2': 'two' };

/**
 * A fictional three-page PDF written with the library (content streams Flate-compressed, objects in compressed object
 * streams, as the library saves by default), with redactable text in every place it can hide:
 * - page 1 (A4): „Grundriss EG (erfunden)“, `PRIVATE.areaLine`, „Raum 0.21 Flur“, and `PRIVATE.encoded` in a font of
 *   its own encoding (Differences) with a ToUnicode CMap (9.10.3), so its bytes are not its letters; a note with a
 *   pop-up (Tables 172, 183), a free text with rich text `RC` (Tables 174, 170), a form field's widget with its value
 *   (Tables 188, 220), a thumbnail (Table 30 `Thumb`), a page-piece dictionary (`PieceInfo`, 14.5), an article bead
 *   (`B`, 12.4.3, with the catalog's `Threads`), an optional content group named `PRIVATE.layer` in its resources;
 * - page 2 (A4): „Schnitt A-A (erfunden)“ and `PRIVATE.page2Line`;
 * - page 3 (A3 lying): „Ansicht Süd (erfunden)“ and a link to page 1;
 * - an outline „Grundriss EG“ → 1, „Unterlagen Mustermann“ → 2, „Ansicht“ → 3; page labels „A-101“, „Mustermann“,
 *   „A-301“; document information naming Erika Mustermann; XMP naming her; a structure tree with `ActualText` and
 *   `Alt` (14.9.4, 14.9.3); a document JavaScript (12.6.4.16) and an attachment (7.11.4), both by the library's API.
 */
export async function privatePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const c = doc.context;
  const N = (s: string) => PDFName.of(s);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p1 = doc.addPage([595.28, 841.89]);
  const p2 = doc.addPage([595.28, 841.89]);
  const p3 = doc.addPage([1190.55, 841.89]);
  p1.drawText('Grundriss EG (erfunden)', { x: 60, y: 780, size: 16, font });
  p1.drawText(PRIVATE.areaLine, { x: 60, y: 700, size: 12, font });
  p1.drawText('Raum 0.21 Flur', { x: 60, y: 560, size: 10, font });
  p2.drawText('Schnitt A-A (erfunden)', { x: 60, y: 780, size: 16, font });
  p2.drawText(PRIVATE.page2Line, { x: 60, y: 500, size: 12, font });
  p3.drawText('Ansicht Süd (erfunden)', { x: 60, y: 780, size: 16, font });
  // the encoded run: codes 0x80… drawn as the glyphs of its letters (Differences), read back by its ToUnicode map
  const cmap = [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<00> <FF>',
    'endcodespacerange',
    `${ENCODED_CHARS.length} beginbfchar`,
    ...ENCODED_CHARS.map((ch, i) => `<${(0x80 + i).toString(16).toUpperCase()}> <${ch.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase()}>`),
    'endbfchar',
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end',
    'end',
  ].join('\n');
  const toUnicode = c.register(c.flateStream(cmap));
  const encodedFont = c.register(
    c.obj({
      Type: 'Font',
      Subtype: 'Type1',
      BaseFont: 'Helvetica',
      Encoding: { Type: 'Encoding', BaseEncoding: 'WinAnsiEncoding', Differences: [0x80, ...ENCODED_CHARS.map((ch) => GLYPH[ch] ?? ch)] },
      ToUnicode: toUnicode,
    }),
  );
  p1.node.setFontDictionary(N('FVerdeckt'), encodedFont);
  const codes = [...PRIVATE.encoded].map((ch) => (0x80 + ENCODED_CHARS.indexOf(ch)).toString(16).toUpperCase()).join('');
  p1.pushOperators(
    PDFOperator.of(PDFOperatorNames.BeginText),
    PDFOperator.of(PDFOperatorNames.SetFontAndSize, [N('FVerdeckt'), PDFNumber.of(12)]),
    PDFOperator.of(PDFOperatorNames.MoveText, [PDFNumber.of(60), PDFNumber.of(640)]),
    PDFOperator.of(PDFOperatorNames.ShowText, [PDFHexString.of(codes)]),
    PDFOperator.of(PDFOperatorNames.EndText),
  );
  // the annotations of page 1
  const popup = c.register(c.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [420, 600, 560, 680], Open: false }));
  const note = c.register(c.obj({ Type: 'Annot', Subtype: 'Text', Rect: [400, 700, 420, 720], Contents: PDFHexString.fromText(PRIVATE.note), T: PDFHexString.fromText('E. Mustermann'), Popup: popup, P: p1.ref }));
  (c.lookup(popup) as PDFDict).set(N('Parent'), note);
  const free = c.register(
    c.obj({ Type: 'Annot', Subtype: 'FreeText', Rect: [300, 400, 560, 430], Contents: PDFHexString.fromText(PRIVATE.freeText), DA: PDFString.of('/Helv 10 Tf 0 g'), RC: PDFHexString.fromText(`<body><p>${PRIVATE.richText}</p></body>`), P: p1.ref }),
  );
  for (const a of [note, popup, free]) p1.node.addAnnot(a);
  const field = doc.getForm().createTextField('kundennummer');
  field.setText(PRIVATE.fieldValue);
  field.addToPage(p1, { x: 300, y: 300, width: 220, height: 20, font });
  // the thumbnail, the page piece, the article bead, the layer
  p1.node.set(N('Thumb'), c.register(c.stream(PRIVATE.thumb, { Width: PRIVATE.thumb.length, Height: 1, BitsPerComponent: 8, ColorSpace: 'DeviceGray' })));
  p1.node.set(N('PieceInfo'), c.obj({ LVSTest: { LastModified: PDFString.of('D:20261209120000'), Private: PDFHexString.fromText(PRIVATE.piece) } }));
  p1.node.set(N('LastModified'), PDFString.of('D:20261209120000'));
  const thread = c.nextRef();
  const bead = c.nextRef();
  c.assign(bead, c.obj({ Type: 'Bead', T: thread, N: bead, V: bead, P: p1.ref, R: [60, 500, 500, 720] }));
  c.assign(thread, c.obj({ Type: 'Thread', F: bead, I: { Title: PDFHexString.fromText(PRIVATE.bead) } }));
  p1.node.set(N('B'), c.obj([bead]));
  doc.catalog.set(N('Threads'), c.register(c.obj([thread])));
  const ocg = c.register(c.obj({ Type: 'OCG', Name: PDFHexString.fromText(PRIVATE.layer) }));
  p1.node.Resources()?.set(N('Properties'), c.obj({ MC0: ocg }));
  doc.catalog.set(N('OCProperties'), c.obj({ OCGs: [ocg], D: { Order: [ocg], ON: [ocg] } }));
  // the structure tree: a paragraph of page 1 with its actual text and alternate description
  const root = c.nextRef();
  const elem = c.register(c.obj({ Type: 'StructElem', S: 'P', P: root, Pg: p1.ref, ActualText: PDFHexString.fromText(PRIVATE.actualText), Alt: PDFHexString.fromText(PRIVATE.alt), K: 0 }));
  c.assign(root, c.obj({ Type: 'StructTreeRoot', K: elem }));
  doc.catalog.set(N('StructTreeRoot'), root);
  p1.node.set(N('StructParents'), PDFNumber.of(0));
  // a link on page 3 to page 1
  p3.node.addAnnot(c.register(c.obj({ Type: 'Annot', Subtype: 'Link', Rect: [60, 700, 300, 720], Border: [0, 0, 0], Dest: [p1.ref, 'Fit'], P: p3.ref })));
  // the outline and the page labels
  writeOutline(doc, [
    { title: 'Grundriss EG', page: 1 },
    { title: 'Unterlagen Mustermann', page: 2 },
    { title: 'Ansicht', page: 3 },
  ]);
  doc.catalog.set(N('PageLabels'), c.obj({ Nums: [0, { P: PDFString.of('A-101') }, 1, { P: PDFString.of('Mustermann') }, 2, { P: PDFString.of('A-301') }] }));
  // the document information and the XMP packet
  doc.setTitle('Wohnhaus Mustermann (erfunden)');
  doc.setAuthor('Erika Mustermann');
  doc.setSubject('Umbau Musterhaus');
  doc.setKeywords(['Mustermann', 'Umbau']);
  doc.setCreator('Planwerkzeug (erfunden)');
  doc.setProducer('Testwerkzeug 1.0');
  doc.setCreationDate(new Date(Date.UTC(2026, 11, 1)));
  doc.setModificationDate(new Date(Date.UTC(2026, 11, 2)));
  const xmp = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator><rdf:Seq><rdf:li>Erika Mustermann</rdf:li></rdf:Seq></dc:creator></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
  doc.catalog.set(N('Metadata'), c.register(c.flateStream(xmp, { Type: 'Metadata', Subtype: 'XML' })));
  // a document JavaScript and an attachment, by the library's own API
  doc.addJavaScript('hinweis', `app.alert('${PRIVATE.script}');`);
  await doc.attach(new TextEncoder().encode(PRIVATE.attachment), 'anhang.txt', { mimeType: 'text/plain', description: 'Anhang (erfunden)' });
  return doc.save();
}

/**
 * A copy of `bytes` with, on page `page` (1-based): a stamp (Table 181) whose appearance alone draws `stamp` in
 * Helvetica (no text of its own: only pdf.js's drawing shows it), and a file attachment (Table 184) „Anlage.txt“
 * holding `attached`.
 */
export async function withStampAndAttachment(bytes: Uint8Array, page: number, stamp: string, attached: string): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes.slice(), { updateMetadata: false });
  const c = doc.context;
  const p = doc.getPage(page - 1);
  const helv = c.register(c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
  const ap = c.register(c.flateStream(`BT /F1 12 Tf 5 5 Td (${stamp}) Tj ET`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 40], Resources: { Font: { F1: helv } } }));
  p.node.addAnnot(c.register(c.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [100, 100, 400, 140], F: 4, AP: { N: ap } })));
  const ef = c.register(c.flateStream(attached, { Type: 'EmbeddedFile' }));
  p.node.addAnnot(c.register(c.obj({ Type: 'Annot', Subtype: 'FileAttachment', Rect: [60, 60, 80, 80], FS: { Type: 'Filespec', F: PDFString.of('Anlage.txt'), EF: { F: ef } } })));
  return doc.save();
}

/** A copy of `bytes` encrypted with an empty user password (it opens without one) and an owner password: a PDF the tool must refuse to redact. */
export async function encryptedCopy(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes.slice());
  doc.encrypt({ userPassword: '', ownerPassword: 'eigner' });
  return doc.save();
}

/** The library's decoded bytes of every stream of `bytes` (for the tests' own byte search). */
export async function decodedStreams(bytes: Uint8Array): Promise<Uint8Array[]> {
  const doc = await PDFDocument.load(bytes.slice(), { updateMetadata: false });
  const out: Uint8Array[] = [];
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    if (!(o instanceof PDFRawStream)) continue;
    try {
      out.push(decodePDFRawStream(o).decode());
    } catch {
      out.push(o.contents);
    }
  }
  return out;
}

/** Whether `text` stands in `hay` as UTF-8, UTF-16BE or Latin-1 (a plain test of its own, beside the check under test). */
export function bytesHold(hay: Uint8Array, text: string): boolean {
  const forms = [new TextEncoder().encode(text), Uint8Array.from([...text].flatMap((ch) => [ch.charCodeAt(0) >> 8, ch.charCodeAt(0) & 0xff])), Uint8Array.from([...text].map((ch) => ch.charCodeAt(0) & 0xff))];
  return forms.some((f) => {
    for (let i = hay.indexOf(f[0] as number); i >= 0 && i <= hay.length - f.length; i = hay.indexOf(f[0] as number, i + 1)) {
      let k = 1;
      while (k < f.length && hay[i + k] === f[k]) k += 1;
      if (k === f.length) return true;
    }
    return false;
  });
}

/**
 * The tests' own byte forms of a text, beside the check under test: as given, lower and upper case, each as UTF-8,
 * UTF-16BE and LE, Latin-1, and the last and UTF-16BE as hex digits in both cases.
 */
export function byteForms(text: string): Uint8Array[] {
  const enc = new TextEncoder();
  const forms = new Map<string, Uint8Array>();
  const add = (b: Uint8Array | null) => {
    if (b && b.length > 0) forms.set(Array.from(b).join(','), b);
  };
  const utf16 = (s: string, little: boolean) => Uint8Array.from([...s].flatMap((ch) => (little ? [ch.charCodeAt(0) & 0xff, ch.charCodeAt(0) >> 8] : [ch.charCodeAt(0) >> 8, ch.charCodeAt(0) & 0xff])));
  const l1 = (s: string) => ([...s].every((c) => c.charCodeAt(0) <= 0xff) ? Uint8Array.from([...s].map((c) => c.charCodeAt(0))) : null);
  const hex = (b: Uint8Array, upper: boolean) => enc.encode(Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')[upper ? 'toUpperCase' : 'toLowerCase']());
  for (const v of [text, text.toLocaleLowerCase('de'), text.toLocaleUpperCase('de')]) {
    add(enc.encode(v));
    add(utf16(v, false));
    add(utf16(v, true));
    const b = l1(v);
    add(b);
    for (const upper of [true, false]) {
      add(hex(utf16(v, false), upper));
      if (b) add(hex(b, upper));
    }
  }
  return [...forms.values()];
}

/** pdf.js's plain text of page `n` (to see that burnt-in words are on the page). */
export function pageText(bytes: Uint8Array, n: number): Promise<string> {
  return withPdfJs(bytes, async (doc) => (await (await doc.getPage(n)).getTextContent()).items.map((i) => ('str' in i ? i.str : '')).join(' '));
}
