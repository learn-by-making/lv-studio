import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFStream } from '@cantoo/pdf-lib';
import { DRAWN_TEXT_OPTIONS, type DrawnText, drawnTextOf, type OperatorListLike } from './drawn.js';
import { unreachableObjects } from './redact.js';
import { pageClosure, TermScanner } from './scan.js';
import { BYTE_CHECK_MIN_CHARS, containsTerm, foldText, tidyTerm } from './terms.js';

/**
 * The self-check of a redacted PDF before it is handed out (Schwärzen, PW12). Any finding means: no download, and the
 * sentences say what was found where. It asks the same two sources as the search before saving did, on the written file:
 *
 * (a) **What a reader shows** (pdf.js, read back by the caller, `readBackWith`): every redacted page has no text, draws
 *     no glyph (its content and every annotation's appearance, `drawnTextOf`) and has no annotation; the file has as
 *     many pages as the source.
 * (b) **The drawn text of every page** (pdf.js's operator list, annotations' appearances included, text outside the crop
 *     box or under a clip included) and its text content: no redacted term, no text of a redacted area (of at least
 *     `BYTE_CHECK_MIN_CHARS` characters; a shorter one on the redacted pages only) — but where the planner chose to keep
 *     an area's text on a page (`kept`); no such text in an outline title, a page label, the document information or
 *     the XMP metadata either.
 * (c) **The structure**, read with the library: no object that nothing refers to; a redacted page holds one image and
 *     draws it, nothing else (no text operator, no font, no annotation); no catalog entry of the source's
 *     document-level parts; no document information when it was to be cleared.
 * (d) **Every object** of the file (`TermScanner`: every string and name, every content read as tokens through its
 *     fonts, every stream decoded with its filters and parameters, text data folded, binary data byte for byte, embedded
 *     PDFs opened): no redacted text — but a kept one in what only the pages it is kept on carry. A stream that cannot
 *     be read and is no image is a finding of its own.
 *
 * The matching is `terms.ts`'s, the same as the search's.
 */

/** What pdf.js reads back from the written file. */
export interface PdfReadBack {
  pages: { text: string; annotations: number; drawn: DrawnText }[];
  outline: string[];
  labels: string[] | null;
  /** The document information as pdf.js gives it (`getMetadata().info`): its text values. */
  info: string[];
  /** The XMP packet as text, or `null`. */
  xmp: string | null;
}

/** The bits of pdf.js's document `readBackWith` asks (a structural type: this package does not load pdf.js). */
export interface PdfJsLikeDocument {
  numPages: number;
  getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }>; getAnnotations(): Promise<unknown[]>; getOperatorList(o: typeof DRAWN_TEXT_OPTIONS): Promise<OperatorListLike> }>;
  getOutline(): Promise<unknown[] | null>;
  getPageLabels(): Promise<string[] | null>;
  getMetadata(): Promise<{ info?: unknown; metadata?: { getRaw?: () => unknown } | null }>;
}

/** Strings of a value, nested (pdf.js's info has a `Custom` dictionary). */
function stringsOf(v: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 8) return out;
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) stringsOf(x, out, depth + 1);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) stringsOf(x, out, depth + 1);
  return out;
}

/** Read back what (a) and (b) ask, with a document pdf.js opened from the written bytes. */
export async function readBackWith(doc: PdfJsLikeDocument): Promise<PdfReadBack> {
  const pages: PdfReadBack['pages'] = [];
  for (let i = 1; i <= doc.numPages; i += 1) {
    const page = await doc.getPage(i);
    const items = (await page.getTextContent()).items as { str?: unknown }[];
    const drawn = drawnTextOf(await page.getOperatorList(DRAWN_TEXT_OPTIONS));
    pages.push({ text: items.map((x) => (typeof x.str === 'string' ? x.str : '')).join(' '), annotations: (await page.getAnnotations()).length, drawn });
  }
  const outline: string[] = [];
  const walk = (list: unknown[] | null, depth: number) => {
    for (const o of list ?? []) {
      const item = o as { title?: unknown; items?: unknown[] };
      if (typeof item.title === 'string') outline.push(item.title);
      if (depth < 32) walk(item.items ?? [], depth + 1);
    }
  };
  walk(await doc.getOutline(), 0);
  const meta = await doc.getMetadata();
  const raw = meta.metadata?.getRaw?.();
  return { pages, outline, labels: await doc.getPageLabels(), info: stringsOf(meta.info), xmp: typeof raw === 'string' ? raw : null };
}

export interface RedactionExpect {
  /** The source's page count. */
  pages: number;
  /** The redacted pages (1-based). */
  redacted: readonly number[];
  /** The search terms redacted everywhere. */
  terms: readonly string[];
  /** The texts that stood in the redacted areas: looked for everywhere (at least `BYTE_CHECK_MIN_CHARS` characters), on the redacted pages (shorter). */
  areaTexts: readonly string[];
  /** The document information was to be cleared. */
  infoCleared: boolean;
  /** Texts of the areas the planner chose to keep on pages not redacted (1-based): there they are no finding. */
  kept?: readonly { text: string; page: number }[];
}

export interface RedactionVerdict {
  ok: boolean;
  /** What was found, in German, one sentence each (empty when ok). */
  findings: string[];
  /** Texts looked for everywhere. */
  searched: number;
  /** Texts of areas shorter than `BYTE_CHECK_MIN_CHARS`: looked for on the redacted pages only. */
  tooShort: number;
}

const KEYS_GONE = ['AcroForm', 'StructTreeRoot', 'Names', 'Metadata', 'OCProperties', 'Threads', 'OpenAction', 'AA', 'PieceInfo', 'Collection', 'SpiderInfo', 'URI', 'Perms', 'Legal', 'Dests'];

const latin1 = (b: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return s;
};

/** Check a redacted PDF (see the file's comment). Never throws: what it cannot check is a finding. */
export async function verifyRedacted(bytes: Uint8Array, expect: RedactionExpect, read: PdfReadBack): Promise<RedactionVerdict> {
  const findings: string[] = [];
  const terms = [...new Set(expect.terms.map(tidyTerm).filter((t) => foldText(t) !== ''))];
  const areaTexts = [...new Set(expect.areaTexts.map(tidyTerm).filter((t) => foldText(t) !== ''))];
  const all = [...new Set([...terms, ...areaTexts])];
  // an area's short run („EG“, „1“) is on every sheet: looked for on the redacted pages only; a term, however short, everywhere
  const wide = [...new Set([...terms, ...areaTexts.filter((t) => foldText(t).length >= BYTE_CHECK_MIN_CHARS)])];
  const redacted = new Set(expect.redacted);
  const kept = (text: string, page: number) => !terms.includes(text) && (expect.kept ?? []).some((k) => k.page === page && containsTerm(k.text, text) && containsTerm(text, k.text));

  // (a) what a reader shows
  if (read.pages.length !== expect.pages) findings.push(`Die neue PDF hat ${read.pages.length} Seiten statt ${expect.pages}.`);
  read.pages.forEach((p, i) => {
    if (!redacted.has(i + 1)) return;
    if (p.text.trim() !== '' || p.drawn.content.trim() !== '') findings.push(`Auf der geschwärzten Seite ${i + 1} steht noch Text.`);
    if (p.annotations > 0 || p.drawn.annotations.length > 0) findings.push(`Die geschwärzte Seite ${i + 1} hat noch ${p.annotations <= 1 ? 'eine Anmerkung' : `${p.annotations} Anmerkungen`}.`);
  });
  // (b) the drawn text and the text of every page (an area's short text only on redacted pages), outline, labels, information, XMP
  read.pages.forEach((p, i) => {
    for (const t of redacted.has(i + 1) ? all : wide) {
      if (kept(t, i + 1)) continue;
      if (containsTerm(p.text, t) || containsTerm(p.drawn.content, t)) findings.push(`„${t}“ steht noch im Text der Seite ${i + 1}.`);
      if (p.drawn.annotations.some((a) => containsTerm(a.text, t))) findings.push(`„${t}“ steht noch in einer Anmerkung der Seite ${i + 1}.`);
    }
  });
  for (const t of wide) {
    for (const title of read.outline) if (containsTerm(title, t)) findings.push(`„${t}“ steht noch im Lesezeichen „${title}“.`);
    for (const [i, l] of (read.labels ?? []).entries()) if (containsTerm(l, t)) findings.push(`„${t}“ steht noch im Seitennamen der Seite ${i + 1}.`);
    if (read.info.some((v) => containsTerm(v, t))) findings.push(`„${t}“ steht noch in den Dokumentinformationen.`);
    if (read.xmp && containsTerm(read.xmp, t)) findings.push(`„${t}“ steht noch in den XMP-Metadaten.`);
  }

  // (c) the structure
  let doc: PDFDocument | null = null;
  try {
    doc = await PDFDocument.load(bytes.slice(), { updateMetadata: false });
  } catch (e) {
    findings.push(`Die neue PDF ließ sich zur Prüfung nicht lesen (${e instanceof Error ? e.message : String(e)}).`);
  }
  if (doc) {
    const loose = unreachableObjects(doc);
    if (loose.length > 0) findings.push(`Die neue PDF enthält ${loose.length === 1 ? 'ein Objekt' : `${loose.length} Objekte`}, auf das nichts verweist (Nr. ${loose.slice(0, 5).join(', ')}).`);
    for (const k of KEYS_GONE) if (doc.catalog.has(PDFName.of(k))) findings.push(`Der Katalog der neuen PDF hat noch „${k}“.`);
    if (expect.infoCleared && doc.context.trailerInfo.Info) findings.push('Die neue PDF hat noch Dokumentinformationen.');
    const pages = doc.getPages();
    for (const n of redacted) {
      const page = pages[n - 1];
      if (!page) continue;
      if (page.node.has(PDFName.of('Annots'))) findings.push(`Die geschwärzte Seite ${n} hat noch eine Liste von Anmerkungen.`);
      const res = page.node.Resources();
      if (res?.has(PDFName.of('Font'))) findings.push(`Die geschwärzte Seite ${n} hat noch Schriften.`);
      for (const [, v] of res?.lookupMaybe(PDFName.of('XObject'), PDFDict)?.entries() ?? []) {
        const x = doc.context.lookup(v);
        if (!(x instanceof PDFStream) || x.dict.lookup(PDFName.of('Subtype')) !== PDFName.of('Image')) findings.push(`Die geschwärzte Seite ${n} zeichnet etwas anderes als ein Bild.`);
      }
      const c = doc.context.lookup(page.node.get(PDFName.of('Contents')));
      const streams = c instanceof PDFArray ? c.asArray().map((x) => doc?.context.lookup(x)) : [c];
      for (const s of streams) {
        let content = '';
        try {
          content = s instanceof PDFRawStream ? latin1(decodePDFRawStream(s).decode()) : '';
        } catch {
          findings.push(`Der Inhalt der geschwärzten Seite ${n} ließ sich nicht lesen.`);
        }
        if (/(^|\s)(BT|Tj|TJ|'|"|BI|sh)(\s|$)/.test(content)) findings.push(`Der Inhalt der geschwärzten Seite ${n} zeichnet mehr als ein Bild.`);
      }
    }

    // (d) every object
    const scanner = new TermScanner(doc, [...new Set([...wide, ...areaTexts])]);
    if (!scanner.empty) {
      // which pages carry each object (for a kept text, and for the redacted pages' short area texts)
      const carriers = new Map<number, Set<number>>();
      for (let i = 0; i < pages.length; i += 1) for (const r of pageClosure(doc, i).refs) (carriers.get(r.objectNumber) ?? carriers.set(r.objectNumber, new Set()).get(r.objectNumber))?.add(i + 1);
      for (const h of await scanner.scanAll()) {
        const on = h.object !== null ? [...(carriers.get(h.object) ?? [])] : [];
        if (h.text === '') {
          findings.push(`Die neue PDF enthält ${h.where}${h.object !== null ? ` (Objekt ${h.object})` : ''}; so lässt sie sich nicht prüfen.`);
          continue;
        }
        // a short text of an area counts only where a redacted page carries it
        if (!wide.includes(h.text) && !on.some((p) => redacted.has(p))) continue;
        if (on.length > 0 && on.every((p) => kept(h.text, p))) continue;
        const place = h.where.startsWith('als') ? `${h.where}${h.object !== null ? ` in Objekt ${h.object}` : ''}` : `${h.where}${h.object !== null ? ` (Objekt ${h.object})` : ''}`;
        findings.push(`„${h.text}“ steht ${place} der neuen PDF.`);
      }
    }
  }
  return { ok: findings.length === 0, findings: [...new Set(findings)], searched: wide.length, tooShort: areaTexts.length - areaTexts.filter((t) => wide.includes(t)).length };
}
