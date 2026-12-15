import {
  concatTransformationMatrix,
  decodePDFRawStream,
  degrees,
  drawObject,
  EncryptedPDFError,
  fill,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  type PDFObject,
  PDFPageLeaf,
  type PDFPage,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  setFillingGrayscaleColor,
} from '@cantoo/pdf-lib';
import { contentOps, emptyUse, RESOURCE_KINDS, type ResourceUse, resourcesUsed } from './content.js';
import { type PlannedPage, type UncoveredHit, uncoveredHits, unprovenPages } from './cover.js';
import { destinationOf, explicitDestination, destinationPage, labelRanges, labelText, type OutlineEntry, type PageLabel, pageIndexOf, type ReadOutlineItem, readOutline, readPageLabels, writeOutline, writePageLabels } from './outline.js';
import { drawnHits, drawnStreams, drawnWithoutRun, pageHits, type TermHit, TermScanner } from './scan.js';
import { decodeStreamData } from './streams.js';
import { unmappedChars } from './unmapped.js';
import { containsTerm, termIn, tidyTerm } from './terms.js';

/**
 * Schwärzen (PW12): a **new** PDF in which every page with a redaction is a picture and nothing else — the page drawn
 * by pdf.js with the black bars burnt into its pixels (the caller's renderer), embedded as one JPEG — and every other
 * page is copied as it is. The source's bytes are never changed and never written on (no incremental update).
 *
 * How the new document is assembled (`writeRedacted`):
 * - A fresh document (`PDFDocument.create`, no metadata of the library's own: `updateMetadata: false`). Its catalog is
 *   new, so nothing of the source's catalog comes along (ISO 32000-1, Table 28): no `AcroForm`, `StructTreeRoot`,
 *   `Names` (with `EmbeddedFiles`, `JavaScript`, `Dests`, Table 31), `Metadata` (XMP), `OCProperties`, `Threads`,
 *   `OpenAction`, `AA`, `PieceInfo`, `Collection` … `redactionFacts` says which the source had (`documentParts`).
 * - Untouched pages are copied with the library's `copyPages`, which copies a page and everything it refers to except
 *   its `Parent`. Before copying, in the loaded copy of the source: a page's beads `B` (Table 30) go; on untouched pages
 *   an annotation's `P` (Table 164) goes (set again afterwards), a widget's `Parent` (Table 188: the field, with its
 *   value `V` and its other widgets, Table 220) goes, a `Popup` or `IRT` (Table 170) or a pop-up's `Parent` (Table 183)
 *   that names an annotation not on the same page goes; a link's destination becomes the target's page index (as in
 *   `writePagePlan`), and after copying the reference of the new page — of the picture page when the target was
 *   redacted, so a link stays a plain page jump. An untouched page keeps only what draws it and what it shows
 *   (`PAGE_KEYS`: boxes, contents, resources, rotation, group, annotations, user unit, tab order): its thumbnail, page
 *   piece, metadata, structure parents, actions and the like go. Its annotations that carry files or media
 *   (`FileAttachment`, `Sound`, `Movie`, `Screen`, `RichMedia`, `3D`) go, and of the others every additional action
 *   `AA` and an action that runs code, opens or sends a file or plays media (`RISKY_ACTIONS`); the summary names them
 *   before saving (`untouchedExtras`). The resources (Table 33) of an untouched page, of every appearance of its
 *   annotations and of every form and pattern they draw keep, of each kind, only the names their content uses — read
 *   as tokens (`content.ts`), so a comment or a string that names a form draws nothing — and nothing of an unknown
 *   kind: a resource dictionary shared with a redacted page does not drag that page's images, forms and fonts along.
 * - Then two checks before anything is written. `leakOf`: from each untouched page, every object the copy will reach is
 *   walked; reaching a page object other than itself, or an object that belongs to a redacted page alone (the page,
 *   its content, its annotations and their appearances, its thumbnail, the forms and images only it draws), refuses.
 *   The gate: every redacted text (`terms`: the terms and the texts of the redacted areas) is searched in all an
 *   untouched page carries (`TermScanner`, `pageHits`: strings, names, content through its fonts, decoded streams,
 *   embedded files); a hit refuses with the page to redact as well — but a text of an area the planner chose to keep
 *   on that page (`keep`). A place that cannot be read refuses too. `redactionScan` is the same search before saving.
 * - A redacted page becomes a new page object: `MediaBox` = the old page's visible box (its `CropBox` within its
 *   `MediaBox`, as pdf.js shows it), the same `Rotate` and `UserUnit` (Table 30), and one content stream that draws one
 *   image (Table 89, written by the library's `embedJpg`) over the whole box through the matrix that undoes pdf.js's
 *   view (`viewTransform`). Nothing else: no annotations, no fonts, no thumbnail, no metadata. A page the plan blackens
 *   as a whole (`RedactionWrite.plan`, `cover.ts`) is drawn by the writer itself: one black area over the box, no image.
 * - Before that, the rule of the pictures: with a plan, every hit on a picture page is covered (`uncoveredHits`), and a
 *   picture page with a text hit carries the view's pixel proof (`unprovenPages`: every pixel of the hits' text under a
 *   burnt bar, proven on two drawings of the page); and in any case the writer looks itself at what each picture page draws (`drawnHits`): a redacted text drawn by a pattern,
 *   a glyph procedure or a soft mask, or one the plan does not know of, refuses unless the page is blackened as a whole
 *   or the planner looked at its picture with her own areas.
 * - The outline (Tables 152, 153) and page labels (Table 159) are written anew from the source's (`outline.ts`); an
 *   item or a label the caller drops is left out (children lifted; a label becomes the page's number). The caller
 *   names the redacted texts; an item, a label or (when it is kept) an Info entry that contains one refuses (the name
 *   `Trapped` read as text too).
 * - The document information (Table 317) is either left out entirely (no `Info` in the trailer, Table 15) or carried as
 *   its eight standard entries (Title, Author, Subject, Keywords, Creator, Producer, CreationDate, ModDate, and the name
 *   Trapped); other keys never. The XMP metadata stream is never carried.
 * - Objects no longer reachable from the trailer are deleted before saving, and the file is written without object
 *   streams (`useObjectStreams: false`) in one piece.
 *
 * `verifyRedacted` is the self-check of the written bytes (see there).
 */

/** A page's visible box and turn, as pdf.js shows it. */
export interface PageGeometry {
  /** The visible box `[x0, y0, x1, y1]`: the CropBox within the MediaBox (default user space). */
  box: [number, number, number, number];
  /** `/Rotate`, normalised to 0, 90, 180 or 270 as pdf.js does. */
  rotate: 0 | 90 | 180 | 270;
}

/** An outline item, flattened in reading order (pre-order): its index is how the caller names it. */
export interface FlatOutlineItem {
  index: number;
  title: string;
  /** The page it opens (0-based), or `null`. */
  page: number | null;
  depth: number;
}

/** What a source PDF holds that a redaction has to decide about. */
export interface RedactionFacts {
  /**
   * Each page: its view, its annotations, what leaves it when it is kept unchanged (`untouchedExtras`), and the
   * characters pdf.js reads there for codes its fonts do not map to text, between two letters (`unmappedChars`).
   */
  pages: { geometry: PageGeometry; annotations: number; widgets: number; extras: PageExtras; unreadable: string }[];
  outline: FlatOutlineItem[];
  /** Each page's label as a reader shows it, or `null` when the PDF has none. */
  labels: string[] | null;
  /** The text entries of the document information (Table 317), as text. */
  info: { key: string; value: string }[];
  /** The catalog has an XMP metadata stream (Table 28 `Metadata`). */
  xmp: boolean;
  /** Its text, when it could be read (to look for a term). */
  xmpText: string | null;
  /** Document-level parts the source has that a new document does not carry: their keys (Table 28; `EmbeddedFiles`, `JavaScript` of Table 31). */
  documentParts: string[];
}

export type RedactionFactsResult = { ok: true; facts: RedactionFacts } | { ok: false; reason: string };

/** One redacted page's picture: the page (1-based) and the JPEG (the page as pdf.js shows it, the bars in its pixels). */
export interface RedactedPageImage {
  page: number;
  jpeg: Uint8Array;
}

export interface RedactionWrite {
  images: readonly RedactedPageImage[];
  /** Outline items to leave out, by their index (`FlatOutlineItem.index`). */
  dropOutline: readonly number[];
  /** Pages (0-based) whose label is replaced by their number. */
  dropLabels: readonly number[];
  /** Leave the document information out („Dokumentinformationen leeren“). */
  clearInfo: boolean;
  /**
   * The redacted texts (the terms, and the texts of the redacted areas): carried by no outline item, label or kept
   * Info entry, and by nothing an untouched page carries (`redactionScan`) — unless `keep` names that text on that page.
   */
  terms: readonly string[];
  /** A text of a redacted area the planner chose to keep on a page not redacted (1-based): it stays there, knowingly. */
  keep?: readonly { text: string; page: number }[];
  /**
   * The plan of the pages written as pictures (`cover.ts`), as `@lv-studio/plaene`'s `redactionPlan` made it: each page
   * with its bars, its hits and whether it is blackened as a whole. Given, every page of it is written so — a page
   * blackened as a whole by the writer itself, as one black area (an image given for it is not used) — and nothing is
   * written unless every hit is covered (`uncoveredHits`) and the writer's own search of what each page draws
   * (`drawnHits`) finds no text the plan does not know of. Without it, each image is a page and only that own search
   * applies: a text drawn without a text run (a pattern, a glyph, a soft mask) on a picture page refuses — and only
   * with `withoutPlanForTestsOnly`: without a plan, the writer writes no picture page (fourth review).
   */
  plan?: readonly PlannedPage[];
  /**
   * For tests of the writer alone (the first reviews' harness): write the pictures given without a plan, so without the
   * rule of the pictures and the pixel proof. No part of the app sets it; without it a call without `plan` that would
   * write a picture page is refused.
   */
  withoutPlanForTestsOnly?: true;
}

export interface RedactionReport {
  pages: number;
  /** The pages written as pictures (1-based), those blackened as a whole among them. */
  imagePages: number[];
  /** The pages blackened as a whole (1-based): one black area each. */
  wholePages: number[];
  /** Annotations on the redacted pages, removed with them. */
  annotationsRemoved: number;
  outline: { kept: number; dropped: number };
  labels: { written: boolean; dropped: number };
  links: { kept: number; notFollowed: number };
  /** Widgets on untouched pages that were part of a form: their look stays, the form does not. */
  formWidgets: number;
  /** `geleert`: no Info at all; `uebernommen`: the standard entries carried; `keine`: the source had none. */
  info: 'geleert' | 'uebernommen' | 'keine';
  /** The document-level parts of the source that are not in the new PDF (keys, see `RedactionFacts.documentParts`). */
  notCarried: string[];
  /** Resource dictionaries of untouched pages or forms that were narrowed to what they draw. */
  prunedResources: number;
  /** What left the untouched pages besides their look: attachments (their files' names), media, actions and scripts. */
  untouchedRemoved: { attachments: string[]; media: number; actions: number };
  /** Texts of redacted areas that stay on untouched pages, as the planner chose (`RedactionWrite.keep`), where they were found. */
  keptElsewhere: { text: string; page: number }[];
}

export type RedactionWriteResult = { ok: true; bytes: Uint8Array; report: RedactionReport } | { ok: false; reason: string };

/* ---------- geometry ---------- */

type Matrix = [number, number, number, number, number, number];

/** pdf.js's `/Rotate`: a multiple of 90 brought into 0…270; anything else counts as 0. */
export function normalRotate(r: number | undefined): 0 | 90 | 180 | 270 {
  if (typeof r !== 'number' || !Number.isFinite(r) || r % 90 !== 0) return 0;
  return (((r % 360) + 360) % 360) as 0 | 90 | 180 | 270;
}

/**
 * pdf.js's view of a page at scale 1 (its `PageViewport.transform`): default user space → the view's pixels, y down,
 * the turn applied, the box's corner at the view's origin. Proven equal to pdf.js in the tests for every turn.
 */
export function viewTransform(box: readonly [number, number, number, number], rotate: 0 | 90 | 180 | 270): { transform: Matrix; width: number; height: number } {
  const [x0, y0, x1, y1] = box;
  const w = x1 - x0;
  const h = y1 - y0;
  switch (rotate) {
    case 90:
      return { transform: [0, 1, 1, 0, -y0, -x0], width: h, height: w };
    case 180:
      return { transform: [-1, 0, 0, 1, x1, -y0], width: w, height: h };
    case 270:
      return { transform: [0, -1, -1, 0, y1, x1], width: h, height: w };
    default:
      return { transform: [1, 0, 0, -1, -x0, y1], width: w, height: h };
  }
}

const apply = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

function invert(m: Matrix): Matrix {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/**
 * The matrix (`cm`) that puts an image — its unit square, first row of samples at the top (8.9.5) — over the whole
 * visible box so that the page, turned by its `/Rotate`, shows the image upright: the view (`viewTransform`) undone.
 */
export function imageMatrix(box: readonly [number, number, number, number], rotate: 0 | 90 | 180 | 270): Matrix {
  const v = viewTransform(box, rotate);
  const back = invert(v.transform);
  // the unit square's (s, t) is the view's (W·s, H·(1 − t))
  const at = (s: number, t: number) => apply(back, v.width * s, v.height * (1 - t));
  const [e, f] = at(0, 0);
  const [ax, ay] = at(1, 0);
  const [cx, cy] = at(0, 1);
  return [ax - e, ay - f, cx - e, cy - f, e, f];
}

const numberOf = (o: PDFObject | undefined): number | undefined => (o instanceof PDFNumber ? o.asNumber() : undefined);

function rectOf(o: PDFObject | undefined): [number, number, number, number] | null {
  if (!(o instanceof PDFArray) || o.size() !== 4) return null;
  const n = o.asArray().map((x) => numberOf(x));
  if (n.some((x) => x === undefined || !Number.isFinite(x))) return null;
  const [a, b, c, d] = n as number[];
  return [Math.min(a as number, c as number), Math.min(b as number, d as number), Math.max(a as number, c as number), Math.max(b as number, d as number)];
}

/** The visible box and turn of a page as pdf.js has them: the CropBox within the MediaBox (US Letter without either). */
export function geometryOf(node: PDFPageLeaf): PageGeometry {
  const ctx = node.context;
  const media = rectOf(ctx.lookup(node.getInheritableAttribute(PDFName.of('MediaBox')))) ?? [0, 0, 612, 792];
  const crop = rectOf(ctx.lookup(node.getInheritableAttribute(PDFName.of('CropBox'))));
  let box = media;
  if (crop) {
    const i: [number, number, number, number] = [Math.max(crop[0], media[0]), Math.max(crop[1], media[1]), Math.min(crop[2], media[2]), Math.min(crop[3], media[3])];
    if (i[2] > i[0] && i[3] > i[1]) box = i;
  }
  return { box, rotate: normalRotate(numberOf(ctx.lookup(node.getInheritableAttribute(PDFName.of('Rotate'))))) };
}

/* ---------- reading the source ---------- */

const N = (s: string) => PDFName.of(s);
const text = (o: PDFObject | undefined): string | null => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : null);

/** The standard entries of the document information (Table 317). */
export const INFO_KEYS = ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate', 'Trapped'] as const;

/** The catalog keys (Table 28) whose parts a new document does not carry, and the name trees of Table 31 told apart. */
const CATALOG_PARTS = ['AcroForm', 'StructTreeRoot', 'Metadata', 'OCProperties', 'Threads', 'OpenAction', 'AA', 'PieceInfo', 'Collection', 'SpiderInfo', 'URI', 'Perms', 'Legal', 'Dests', 'OutputIntents', 'MarkInfo', 'ViewerPreferences', 'Lang'] as const;
const NAME_TREES = ['EmbeddedFiles', 'JavaScript', 'Dests', 'AP', 'Pages', 'Templates', 'IDS', 'URLS', 'AlternatePresentations', 'Renditions'] as const;

function flatten(items: readonly ReadOutlineItem[], depth = 0, out: FlatOutlineItem[] = []): FlatOutlineItem[] {
  for (const i of items) {
    out.push({ index: out.length, title: i.title, page: i.page, depth });
    flatten(i.children, depth + 1, out);
  }
  return out;
}

async function loadSource(bytes: Uint8Array): Promise<PDFDocument | string> {
  try {
    return await PDFDocument.load(bytes.slice(), { updateMetadata: false });
  } catch (e) {
    if (e instanceof EncryptedPDFError) return 'Die PDF ist verschlüsselt; aus ihr schreibt das Werkzeug keine geschwärzte Fassung. Bitte zuerst eine unverschlüsselte Fassung öffnen.';
    return `Die PDF ließ sich zum Schwärzen nicht öffnen (${e instanceof Error ? e.message : String(e)}).`;
  }
}

function infoOf(doc: PDFDocument): PDFDict | undefined {
  const ref = doc.context.trailerInfo.Info;
  return ref ? doc.context.lookupMaybe(ref, PDFDict) : undefined;
}

function infoEntries(doc: PDFDocument): { key: string; value: string }[] {
  const info = infoOf(doc);
  if (!info) return [];
  const out: { key: string; value: string }[] = [];
  for (const [k, v] of info.entries()) {
    const o = doc.context.lookup(v);
    // a text, or a name (`Trapped`), as text
    const value = text(o) ?? (o instanceof PDFName ? o.decodeText() : null);
    if (value !== null) out.push({ key: k.decodeText(), value });
  }
  return out;
}

function documentParts(doc: PDFDocument): string[] {
  const out: string[] = CATALOG_PARTS.filter((k) => doc.catalog.has(N(k)));
  const names = doc.catalog.lookupMaybe(N('Names'), PDFDict);
  if (names) for (const k of NAME_TREES) if (names.has(N(k)) && !out.includes(k)) out.push(k);
  if (names && !NAME_TREES.some((k) => names.has(N(k)))) out.push('Names');
  return out;
}

const annotsOf = (page: PDFPage): PDFArray | undefined => page.node.lookupMaybe(N('Annots'), PDFArray);

/** What `bytes` holds that a redaction has to decide about; encrypted or unreadable: why not. Never throws. */
export async function redactionFacts(bytes: Uint8Array): Promise<RedactionFactsResult> {
  const doc = await loadSource(bytes);
  if (typeof doc === 'string') return { ok: false, reason: doc };
  try {
    const pages = doc.getPages().map((p, i) => {
      const annots = annotsOf(p);
      let widgets = 0;
      for (let k = 0; annots && k < annots.size(); k += 1) if (annots.lookupMaybe(k, PDFDict)?.lookup(N('Subtype')) === N('Widget')) widgets += 1;
      return { geometry: geometryOf(p.node), annotations: annots?.size() ?? 0, widgets, extras: untouchedExtras(p), unreadable: unmappedChars(doc, i) };
    });
    const labels = readPageLabels(doc);
    const meta = doc.catalog.lookup(N('Metadata'));
    let xmpText: string | null = null;
    if (meta instanceof PDFRawStream) {
      try {
        xmpText = new TextDecoder('utf-8').decode(decodePDFRawStream(meta).decode());
      } catch {
        xmpText = null;
      }
    }
    return {
      ok: true,
      facts: { pages, outline: flatten(readOutline(doc)), labels: labels ? labels.map(labelText) : null, info: infoEntries(doc), xmp: meta !== undefined, xmpText, documentParts: documentParts(doc) },
    };
  } catch (e) {
    return { ok: false, reason: `Die PDF ließ sich zum Schwärzen nicht lesen (${e instanceof Error ? e.message : String(e)}).` };
  }
}

/**
 * For the search (fifth review, A6b): per page (1-based) the characters pdf.js reads for codes its fonts do not map to
 * text, between two letters (`unmappedChars`); only pages with any. `null` when the PDF cannot be read. Never throws.
 */
export async function unreadableChars(bytes: Uint8Array): Promise<{ page: number; chars: string }[] | null> {
  const doc = await loadSource(bytes);
  if (typeof doc === 'string') return null;
  try {
    return doc.getPages().flatMap((_, i) => {
      const chars = unmappedChars(doc, i);
      return chars !== '' ? [{ page: i + 1, chars }] : [];
    });
  } catch {
    return null;
  }
}

/* ---------- what a page draws ---------- */

/** The decoded bytes of a stream (its whole filter chain and parameters), or `null` when they cannot be decoded here. */
function decoded(s: PDFObject | undefined): Uint8Array | null {
  if (!(s instanceof PDFRawStream)) return null;
  const d = decodeStreamData(s);
  return d.ok ? d.bytes : null;
}

/** The resource names content streams use, read as tokens (`content.ts`): a comment or a string that names one does not count. */
function usesOf(contents: readonly Uint8Array[]): ResourceUse {
  const use = emptyUse();
  for (const c of contents) resourcesUsed(contentOps(c), use);
  return use;
}

/** The names a content stream draws with `Do` (8.8, an XObject by its resource name). */
function namesDrawn(content: Uint8Array): Set<string> {
  return usesOf([content]).XObject;
}

/** A page's content streams, decoded; `null` when one of them cannot be decoded. */
function pageContents(node: PDFPageLeaf): Uint8Array[] | null {
  const c = node.context.lookup(node.get(N('Contents')));
  const list = c instanceof PDFArray ? c.asArray().map((x) => node.context.lookup(x)) : c === undefined ? [] : [c];
  const out: Uint8Array[] = [];
  for (const s of list) {
    const b = decoded(s);
    if (!b) return null;
    out.push(b);
  }
  return out;
}

const isForm = (s: PDFObject | undefined): s is PDFRawStream => s instanceof PDFRawStream && s.dict.lookup(N('Subtype')) === N('Form');

/**
 * The XObjects (resolved) a page or a form draws, and the forms among them, followed into their own resources; a
 * form without resources of its own draws from its page's. `null` for „cannot tell“ (a content that does not decode):
 * then every XObject of the resources counts as drawn.
 */
function drawnXObjects(ctx: PDFDocument['context'], resources: PDFDict | undefined, contents: Uint8Array[] | null, into: Set<PDFObject>, seen = new Set<PDFObject>()): void {
  const xo = resources?.lookupMaybe(N('XObject'), PDFDict);
  if (!xo) return;
  const used = contents ? new Set(contents.flatMap((c) => [...namesDrawn(c)])) : null;
  for (const [k, v] of xo.entries()) {
    if (used && !used.has(k.decodeText())) continue;
    const o = ctx.lookup(v);
    if (!o || into.has(o)) continue;
    into.add(o);
    if (isForm(o) && !seen.has(o)) {
      seen.add(o);
      const own = o.dict.lookupMaybe(N('Resources'), PDFDict);
      const b = decoded(o);
      drawnXObjects(ctx, own ?? resources, b ? [b] : null, into, seen);
    }
  }
}

/**
 * The names a content uses (`usesOf`), with those of what draws from the same resources: a form, a tiling pattern, a
 * Type 3 font's glyph procedures and the group of a soft mask (an ExtGState's `SMask` `G`, ISO 32000-1 11.6.5.2)
 * without resources of their own. `null` — narrowing does not understand the content, so it is not narrowed — when one
 * of them cannot be decoded, or a soft mask used names a group that is not a stream.
 */
function usesWithInheritors(ctx: PDFDocument['context'], resources: PDFDict, contents: readonly Uint8Array[]): ResourceUse | null {
  const use = usesOf(contents);
  const done = new Set<PDFObject>();
  for (let grew = true; grew; ) {
    grew = false;
    const streams: PDFObject[] = [];
    for (const n of use.XObject) streams.push(ctx.lookup(resources.lookupMaybe(N('XObject'), PDFDict)?.get(N(n))) as PDFObject);
    for (const n of use.Pattern) streams.push(ctx.lookup(resources.lookupMaybe(N('Pattern'), PDFDict)?.get(N(n))) as PDFObject);
    for (const n of use.Font) {
      const f = resources.lookupMaybe(N('Font'), PDFDict)?.lookupMaybe(N(n), PDFDict);
      if (f?.lookup(N('Subtype')) === N('Type3') && !f.has(N('Resources'))) for (const [, p] of f.lookupMaybe(N('CharProcs'), PDFDict)?.entries() ?? []) streams.push(ctx.lookup(p) as PDFObject);
    }
    for (const n of use.ExtGState) {
      const gs = ctx.lookup(resources.lookupMaybe(N('ExtGState'), PDFDict)?.get(N(n)));
      const mask = gs instanceof PDFDict ? gs.lookup(N('SMask')) : undefined;
      if (!(mask instanceof PDFDict)) continue;
      const g = mask.lookup(N('G'));
      if (!(g instanceof PDFRawStream)) return null;
      streams.push(g);
    }
    for (const s of streams) {
      if (!(s instanceof PDFRawStream) || done.has(s) || s.dict.has(N('Resources')) || s.dict.lookup(N('Subtype')) === N('Image')) continue;
      done.add(s);
      const b = decoded(s);
      if (!b) return null;
      resourcesUsed(contentOps(b), use);
      grew = true;
    }
  }
  return use;
}

/**
 * Narrow the resources of a page (`holder` its node), a form or an appearance (`holder` its dictionary) to what its
 * content uses, read as tokens: of each kind of Table 33 (`XObject`, `Font`, `ExtGState`, `Shading`, `Pattern`,
 * `ColorSpace`, `Properties`) only the names it uses, `ProcSet` as it is, nothing else — by a new resource dictionary
 * (a shared one stays as it is for the others). Then the same for every form, pattern and glyph procedure it draws.
 * Nothing changes where a content cannot be decoded. The number of dictionaries narrowed.
 */
function narrowResources(ctx: PDFDocument['context'], holder: PDFDict, resources: PDFDict | undefined, contents: Uint8Array[] | null, seen: Set<PDFObject>): number {
  if (!resources || !contents) return 0;
  const use = usesWithInheritors(ctx, resources, contents);
  if (!use) return 0;
  const next = ctx.obj({}) as PDFDict;
  let changed = false;
  for (const [k, v] of resources.entries()) {
    const kind = k.decodeText();
    if (kind === 'ProcSet') {
      next.set(k, v);
      continue;
    }
    const sub = ctx.lookup(v);
    if (!(RESOURCE_KINDS as readonly string[]).includes(kind) || !(sub instanceof PDFDict)) {
      changed = true;
      continue;
    }
    const used = use[kind as keyof ResourceUse];
    const kept = sub.entries().filter(([n]) => used.has(n.decodeText()));
    if (kept.length === 0) {
      changed = true;
      continue;
    }
    if (kept.length < sub.entries().length) {
      const d = ctx.obj({}) as PDFDict;
      for (const [n, x] of kept) d.set(n, x);
      next.set(k, d);
      changed = true;
    } else next.set(k, v);
  }
  let narrowed = 0;
  if (changed) {
    holder.set(N('Resources'), next);
    narrowed += 1;
  }
  const res = changed ? next : resources;
  // what it draws, with resources of its own: the same, there
  const inner: PDFRawStream[] = [];
  for (const [, v] of res.lookupMaybe(N('XObject'), PDFDict)?.entries() ?? []) {
    const o = ctx.lookup(v);
    if (isForm(o)) inner.push(o);
  }
  for (const [, v] of res.lookupMaybe(N('Pattern'), PDFDict)?.entries() ?? []) {
    const o = ctx.lookup(v);
    if (o instanceof PDFRawStream) inner.push(o);
  }
  for (const o of inner) {
    if (seen.has(o)) continue;
    seen.add(o);
    const own = o.dict.lookupMaybe(N('Resources'), PDFDict);
    const b = decoded(o);
    if (own && b) narrowed += narrowResources(ctx, o.dict, own, [b], seen);
  }
  return narrowed;
}

/** The keys an untouched page keeps (Table 30): what draws it and what it shows. Thumbnails, page pieces, metadata, beads, structure, actions and the like go. */
const PAGE_KEYS = new Set(['Type', 'Parent', 'MediaBox', 'CropBox', 'BleedBox', 'TrimBox', 'ArtBox', 'BoxColorInfo', 'Contents', 'Rotate', 'Group', 'Annots', 'UserUnit', 'Resources', 'Tabs']);

/** Annotations of kinds that carry files or media (Table 169): never carried with an untouched page. */
const CARRIERS: Record<string, 'attachment' | 'media'> = { FileAttachment: 'attachment', Sound: 'media', Movie: 'media', Screen: 'media', RichMedia: 'media', '3D': 'media' };

/** Actions (Table 198) that run code, open or send files or play media: taken off the annotations of an untouched page. */
const RISKY_ACTIONS = new Set(['JavaScript', 'Launch', 'ImportData', 'SubmitForm', 'ResetForm', 'Rendition', 'Sound', 'Movie', 'GoToE', 'GoToR', 'RichMediaExecute', 'GoTo3DView']);

/** What leaves an untouched page besides its look (`untouchedExtras`). */
export interface PageExtras {
  /** The names of the files of its attachment annotations (or „Anhang“). */
  attachments: string[];
  /** Its sound, movie, screen, rich media and 3D annotations. */
  media: number;
  /** Actions and scripts taken off its annotations and the page. */
  actions: number;
  /** Other keys of the page dictionary that go (Table 30: `PieceInfo`, `Metadata`, `Thumb` …). */
  pageData: string[];
}

const fileNameOf = (a: PDFDict): string => {
  const fs = a.lookup(N('FS'));
  const d = fs instanceof PDFDict ? fs : null;
  const name = d ? [d.lookup(N('UF')), d.lookup(N('F'))].map((x) => text(x) ?? '').find((x) => x !== '') : text(fs);
  return name || 'Anhang';
};

/** What `prepare` takes from an untouched page besides its look: attachments, media, actions, other page data. */
export function untouchedExtras(page: PDFPage): PageExtras {
  const out: PageExtras = { attachments: [], media: 0, actions: 0, pageData: [] };
  for (const [k] of page.node.entries()) if (!PAGE_KEYS.has(k.decodeText()) && k.decodeText() !== 'B') out.pageData.push(k.decodeText());
  if (page.node.has(N('AA'))) out.actions += 1;
  const annots = annotsOf(page);
  for (let k = 0; annots && k < annots.size(); k += 1) {
    const a = annots.lookupMaybe(k, PDFDict);
    if (!a) continue;
    const kind = CARRIERS[(a.lookup(N('Subtype')) as PDFName | undefined)?.decodeText() ?? ''];
    if (kind === 'attachment') out.attachments.push(fileNameOf(a));
    else if (kind === 'media') out.media += 1;
    else {
      if (a.has(N('AA'))) out.actions += 1;
      const act = a.lookup(N('A'));
      const s = act instanceof PDFDict ? act.lookup(N('S')) : undefined;
      if (s instanceof PDFName && RISKY_ACTIONS.has(s.decodeText())) out.actions += 1;
    }
  }
  return out;
}

/* ---------- preparing the untouched pages, and the check that nothing of a redacted page comes along ---------- */

const LINK = N('Link');
const WIDGET = N('Widget');

interface Prepared {
  notFollowed: Map<number, number>;
  formWidgets: number;
  pruned: number;
}

/** See the file's comment: beads, `P`, a widget's `Parent`, references to annotations of other pages, links' destinations, resources. */
function prepare(doc: PDFDocument, redacted: ReadonlySet<number>): Prepared {
  const ctx = doc.context;
  const pages = pageIndexOf(doc);
  const count = doc.getPageCount();
  const out: Prepared = { notFollowed: new Map(), formWidgets: 0, pruned: 0 };
  const seenForms = new Set<PDFObject>();
  doc.getPages().forEach((page, i) => {
    page.node.delete(N('B'));
    if (redacted.has(i)) return;
    // the page keeps what draws it and what it shows (`PAGE_KEYS`); its inherited attributes stay inherited
    for (const [k] of page.node.entries()) if (!PAGE_KEYS.has(k.decodeText())) page.node.delete(k);
    const annots = annotsOf(page);
    // attachments and media never come along; their annotations go
    for (let k = annots ? annots.size() - 1 : -1; annots && k >= 0; k -= 1) {
      const a = annots.lookupMaybe(k, PDFDict);
      const sub = a?.lookup(N('Subtype'));
      if (!a || (sub instanceof PDFName && CARRIERS[sub.decodeText()])) annots.remove(k);
    }
    const own = new Set<PDFObject>();
    for (let k = 0; annots && k < annots.size(); k += 1) {
      const a = annots.lookupMaybe(k, PDFDict);
      if (a) own.add(a);
    }
    for (const a of own as Set<PDFDict>) {
      a.delete(N('P'));
      // no script, no file opened or sent, no media played
      a.delete(N('AA'));
      const act = a.lookup(N('A'));
      const s = act instanceof PDFDict ? act.lookup(N('S')) : undefined;
      if (s instanceof PDFName && RISKY_ACTIONS.has(s.decodeText())) a.delete(N('A'));
      // an appearance's resources narrowed to what it draws
      const ap = a.lookupMaybe(N('AP'), PDFDict);
      for (const [, v] of ap?.entries() ?? []) {
        const o = ctx.lookup(v);
        const streams = o instanceof PDFRawStream ? [o] : o instanceof PDFDict ? o.entries().map(([, w]) => ctx.lookup(w)) : [];
        for (const st of streams) {
          if (!(st instanceof PDFRawStream) || seenForms.has(st)) continue;
          seenForms.add(st);
          const b = decoded(st);
          out.pruned += narrowResources(ctx, st.dict, st.dict.lookupMaybe(N('Resources'), PDFDict), b ? [b] : null, seenForms);
        }
      }
      const subtype = a.lookup(N('Subtype'));
      if (subtype === WIDGET && a.has(N('Parent'))) {
        a.delete(N('Parent'));
        out.formWidgets += 1;
      } else if (subtype === WIDGET) out.formWidgets += doc.catalog.has(N('AcroForm')) ? 1 : 0;
      for (const key of ['Popup', 'IRT', 'Parent']) {
        const target = ctx.lookup(a.get(N(key)));
        if (target !== undefined && !own.has(target)) a.delete(N(key));
      }
      if (subtype !== LINK) continue;
      const d = destinationOf(a);
      if (!d) continue;
      const explicit = explicitDestination(doc, d.dest);
      const target = destinationPage(explicit, pages, count);
      if (target === null || !explicit) {
        out.notFollowed.set(i, (out.notFollowed.get(i) ?? 0) + 1);
        // a destination in none of this PDF's pages names no page: nothing is dragged along
        continue;
      }
      d.holder.set(N(d.key), ctx.obj([PDFNumber.of(target), ...explicit.asArray().slice(1)]));
    }
    out.pruned += narrowResources(ctx, page.node, page.node.Resources(), pageContents(page.node), seenForms);
  });
  return out;
}

/** Everything a redacted page owns: the page, its content, its annotations and their appearances, its thumbnail, the XObjects it draws. */
function ownedBy(doc: PDFDocument, i: number, into: Set<PDFObject>): void {
  const ctx = doc.context;
  const node = doc.getPage(i).node;
  into.add(node);
  const contents = ctx.lookup(node.get(N('Contents')));
  if (contents) into.add(contents);
  if (contents instanceof PDFArray) for (const c of contents.asArray()) into.add(ctx.lookup(c) as PDFObject);
  const thumb = ctx.lookup(node.get(N('Thumb')));
  if (thumb) into.add(thumb);
  const annots = ctx.lookup(node.get(N('Annots')));
  if (annots instanceof PDFArray) {
    into.add(annots);
    for (const r of annots.asArray()) {
      const a = ctx.lookup(r);
      if (!(a instanceof PDFDict)) continue;
      into.add(a);
      const ap = a.lookupMaybe(N('AP'), PDFDict);
      for (const [, v] of ap?.entries() ?? []) {
        const o = ctx.lookup(v);
        if (o) into.add(o);
        if (o instanceof PDFDict && !(o instanceof PDFStream)) for (const [, w] of o.entries()) into.add(ctx.lookup(w) as PDFObject);
      }
    }
  }
  drawnXObjects(ctx, node.Resources(), pageContents(node), into);
}

/** What an untouched page itself shows (its content, its annotations, the XObjects it draws): never a leak, even when a redacted page shares it. */
function shownBy(doc: PDFDocument, i: number, into: Set<PDFObject>): void {
  const ctx = doc.context;
  const node = doc.getPage(i).node;
  const contents = ctx.lookup(node.get(N('Contents')));
  if (contents) into.add(contents);
  if (contents instanceof PDFArray) for (const c of contents.asArray()) into.add(ctx.lookup(c) as PDFObject);
  const annots = ctx.lookup(node.get(N('Annots')));
  if (annots instanceof PDFArray) for (const r of annots.asArray()) into.add(ctx.lookup(r) as PDFObject);
  drawnXObjects(ctx, node.Resources(), pageContents(node), into);
}

/**
 * Walk what copying untouched page `i` will copy (the library's `copyPages`: everything but the page's `Parent`; its
 * inherited attributes as its own); the first leak, in words, or `null`.
 */
function leakOf(doc: PDFDocument, i: number, forbidden: ReadonlySet<PDFObject>): string | null {
  const ctx = doc.context;
  const start = doc.getPage(i).node;
  const seen = new Set<PDFObject>([start]);
  const queue: PDFObject[] = [];
  for (const [k, v] of start.entries()) if (k !== N('Parent')) queue.push(v);
  for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) {
    const v = start.getInheritableAttribute(N(k));
    if (v) queue.push(v);
  }
  while (queue.length > 0) {
    const raw = queue.pop() as PDFObject;
    const o = raw instanceof PDFRef ? ctx.lookup(raw) : raw;
    if (!o || seen.has(o)) continue;
    seen.add(o);
    if (o instanceof PDFPageLeaf || (o instanceof PDFDict && (o.lookup(N('Type')) === N('Page') || o.lookup(N('Type')) === N('Pages')))) return `Seite ${i + 1} verweist auf eine andere Seite der PDF (über eine Anmerkung, eine Aktion oder ein Lesezeichen).`;
    if (forbidden.has(o)) return `Seite ${i + 1} teilt Inhalt mit einer geschwärzten Seite (Bild, Form, Anmerkung oder Seiteninhalt), der beim Kopieren mitkäme.`;
    if (o instanceof PDFStream) queue.push(...o.dict.entries().map(([, v]) => v));
    else if (o instanceof PDFDict) queue.push(...o.entries().map(([, v]) => v));
    else if (o instanceof PDFArray) queue.push(...o.asArray());
  }
  return null;
}

/* ---------- where redacted texts stand on the pages kept unchanged ---------- */

/** A redacted text on a page (1-based) kept unchanged: where (`TermHit`); an empty `text` is a place that cannot be read. */
export interface PageTermHit extends TermHit {
  page: number;
}

/** The hits of `texts` in what each of `pages` (0-based, already `prepare`d) carries. */
async function untouchedHits(doc: PDFDocument, pages: readonly number[], texts: readonly string[]): Promise<PageTermHit[]> {
  const scanner = new TermScanner(doc, texts);
  if (scanner.empty) return [];
  const out: PageTermHit[] = [];
  for (const i of pages) for (const h of await pageHits(scanner, i)) out.push({ ...h, page: i + 1 });
  return out;
}

/** A hit in words: „„Mustermann“ steht auf Seite 2 noch als Text.“ / „Seite 2 enthält … , das sich nicht lesen lässt.“ */
export function hitSentence(h: PageTermHit): string {
  return h.text === '' ? `Seite ${h.page} enthält ${h.where}; so lässt sich nicht prüfen, ob dort ein geschwärzter Text steht.` : `„${h.text}“ steht auf Seite ${h.page} noch ${h.where}.`;
}

/** A hit the plan leaves uncovered, in words. */
export function uncoveredSentence(h: UncoveredHit): string {
  const what = h.text === '' ? 'Etwas, das sich nicht lesen lässt,' : `„${h.text}“`;
  return h.why === 'ohne-balken'
    ? `${what} steht auf Seite ${h.page} an einer Stelle, die kein Balken ganz abdeckt.`
    : `${what} steht auf Seite ${h.page} an einer Stelle, die das Werkzeug nicht zeigen kann (sie kann sichtbar sein), und die Seite wird nicht ganz geschwärzt.`;
}

/** Pages with a text hit whose pixels were not proven under the bars, in words. */
export function unprovenSentence(pages: readonly number[]): string {
  return `Für ${pages.length === 1 ? 'Seite' : 'die Seiten'} ${pages.join(', ')} ist nicht nachgewiesen, dass jeder Bildpunkt des gefundenen Textes unter einem Balken liegt.`;
}

export type RedactionScanResult = { ok: true; hits: PageTermHit[] } | { ok: false; reason: string };

/**
 * Before saving: where `texts` (the redacted terms and the texts of the redacted areas) still stand — the same search
 * as the writer's gate and the self-check (`TermScanner`), on the source prepared as the writer prepares it (resources
 * narrowed to what is drawn, attachments, media, scripts and page data gone):
 * - on each page not in `redacted` (1-based), in everything it would carry into the new PDF: each hit makes its page one
 *   to redact as well, or (an area's text) one the planner keeps knowingly;
 * - on each page in `redacted`, in what it draws (`drawnHits`): a text drawn by a pattern, a glyph procedure or a soft
 *   mask, or read from its content differently than pdf.js's text runs read it, has no place for a bar.
 * A hit in a content stream the page draws says what draws it (`drawn`). pdf.js's drawn text is the caller's half
 * (`drawnTextOf`). Never throws.
 */
export async function redactionScan(source: Uint8Array, input: { redacted: readonly number[]; texts: readonly string[] }): Promise<RedactionScanResult> {
  const doc = await loadSource(source);
  if (typeof doc === 'string') return { ok: false, reason: doc };
  try {
    const redacted = new Set(input.redacted.map((p) => p - 1));
    prepare(doc, redacted);
    const texts = input.texts.map(tidyTerm).filter((t) => t !== '');
    const scanner = new TermScanner(doc, texts);
    if (scanner.empty) return { ok: true, hits: [] };
    const hits: PageTermHit[] = [];
    for (let i = 0; i < doc.getPageCount(); i += 1) {
      if (redacted.has(i)) {
        for (const h of await drawnHits(scanner, i)) hits.push({ ...h, page: i + 1 });
        continue;
      }
      const drawn = drawnStreams(doc, i);
      for (const h of await pageHits(scanner, i)) {
        const by = h.object !== null ? drawn.get(h.object)?.by : undefined;
        hits.push({ ...h, page: i + 1, ...(by ? { drawn: by } : {}) });
      }
    }
    return { ok: true, hits };
  } catch (e) {
    return { ok: false, reason: `Die PDF ließ sich zum Schwärzen nicht lesen (${e instanceof Error ? e.message : String(e)}).` };
  }
}

/* ---------- writing ---------- */

/** The refs reachable from the trailer of `doc`. */
function reachable(doc: PDFDocument): Set<string> {
  const ctx = doc.context;
  const seen = new Set<string>();
  const queue: PDFObject[] = [ctx.trailerInfo.Root, ctx.trailerInfo.Info].filter((x): x is PDFObject => x !== undefined);
  while (queue.length > 0) {
    const o = queue.pop() as PDFObject;
    if (o instanceof PDFRef) {
      if (seen.has(o.tag)) continue;
      seen.add(o.tag);
      const v = ctx.lookup(o);
      if (v) queue.push(v);
    } else if (o instanceof PDFStream) queue.push(...o.dict.entries().map(([, v]) => v));
    else if (o instanceof PDFDict) queue.push(...o.entries().map(([, v]) => v));
    else if (o instanceof PDFArray) queue.push(...o.asArray());
  }
  return seen;
}

/** The objects of `doc` that nothing reaches from the trailer (by number). */
export function unreachableObjects(doc: PDFDocument): number[] {
  const seen = reachable(doc);
  return doc.context
    .enumerateIndirectObjects()
    .filter(([ref]) => !seen.has(ref.tag))
    .map(([ref]) => ref.objectNumber);
}

const isJpeg = (b: Uint8Array): boolean => b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/** A copy of an Info value as an object of the new document (strings as they are written; Trapped a name). */
function infoValue(v: PDFObject | undefined): PDFObject | null {
  if (v instanceof PDFHexString) return PDFHexString.of(v.asString());
  if (v instanceof PDFString) return PDFString.of(v.asString());
  if (v instanceof PDFName) return v;
  return null;
}

/**
 * Write the redacted PDF (see the file's comment). Never throws; the source's bytes are not changed. Refused: an
 * encrypted or unreadable source, a page that is not there or given twice, a picture that is no JPEG or whose sides
 * do not fit its page, an item, a label or a kept Info entry that holds one of `terms`, and anything of a redacted page
 * that copying an untouched page would carry along.
 */
export async function writeRedacted(source: Uint8Array, input: RedactionWrite): Promise<RedactionWriteResult> {
  const doc = await loadSource(source);
  if (typeof doc === 'string') return { ok: false, reason: doc };
  try {
    const count = doc.getPageCount();
    const plan = input.plan ? new Map(input.plan.map((p) => [p.page - 1, p])) : null;
    const whole = new Set(input.plan?.filter((p) => p.whole).map((p) => p.page - 1) ?? []);
    if (input.images.length === 0 && (input.plan?.length ?? 0) === 0) return { ok: false, reason: 'Es ist keine Seite zum Schwärzen vorgemerkt.' };
    const byPage = new Map<number, RedactedPageImage>();
    for (const img of input.images) {
      if (!Number.isInteger(img.page) || img.page < 1 || img.page > count) return { ok: false, reason: `Seite ${img.page} gibt es in dieser PDF nicht.` };
      if (byPage.has(img.page - 1)) return { ok: false, reason: `Seite ${img.page} ist zweimal als Bild angegeben.` };
      if (!isJpeg(img.jpeg)) return { ok: false, reason: `Das Bild der Seite ${img.page} ist kein JPEG.` };
      if (plan && !plan.has(img.page - 1)) return { ok: false, reason: `Seite ${img.page} hat ein Bild, steht aber nicht im Plan der geschwärzten Seiten.` };
      if (!whole.has(img.page - 1)) byPage.set(img.page - 1, img);
    }
    // no picture page without the plan that carries the rule of the pictures and the pixel proof
    if (!plan && byPage.size > 0 && input.withoutPlanForTestsOnly !== true) return { ok: false, reason: 'Ohne den Plan der geschwärzten Seiten (mit dem Nachweis in Bildpunkten) wird keine Seite als Bild geschrieben; es wurde nichts geschrieben.' };
    // the rule of the pictures (`cover.ts`): every hit covered, or the page blackened as a whole
    if (plan) {
      for (const [i, p] of plan) {
        if (!Number.isInteger(p.page) || i < 0 || i >= count) return { ok: false, reason: `Seite ${p.page} gibt es in dieser PDF nicht.` };
        if (!p.whole && !byPage.has(i)) return { ok: false, reason: `Für Seite ${p.page} fehlt das Bild.` };
      }
      const open = uncoveredHits([...plan.values()]);
      const first = open[0];
      if (first) return { ok: false, reason: `${uncoveredSentence(first)} So wird nicht geschrieben; es wurde nichts geschrieben.` };
    }
    // read before anything changes: the outline and the labels name the source's own pages
    const outline = readOutline(doc);
    const flat = flatten(outline);
    const labels = readPageLabels(doc);
    const info = infoOf(doc);
    const terms = input.terms.filter((t) => t.trim() !== '');
    const drop = new Set(input.dropOutline);
    for (const item of flat) {
      const t = termIn(item.title, terms);
      if (t && !drop.has(item.index)) return { ok: false, reason: `Das Lesezeichen „${item.title}“ enthält „${t}“ und ist nicht zum Entfernen gewählt.` };
    }
    const dropLabels = new Set(input.dropLabels);
    for (const [i, l] of (labels ?? []).entries()) {
      const t = termIn(labelText(l), terms);
      if (t && !dropLabels.has(i)) return { ok: false, reason: `Der Seitenname der Seite ${i + 1} enthält „${t}“ und ist nicht zum Entfernen gewählt.` };
    }
    if (!input.clearInfo) {
      for (const e of infoEntries(doc)) {
        const t = termIn(e.value, terms);
        if (t) return { ok: false, reason: `Die Dokumentinformationen (${e.key}) enthalten „${t}“. Bitte „Dokumentinformationen leeren“ wählen.` };
      }
    }
    const redacted = new Set([...byPage.keys(), ...whole]);
    // the writer's own look at what each picture page draws: a text with no text run (a pattern, a glyph procedure, a
    // soft mask, a place that cannot be read), or one the plan does not know of, is covered only by blackening the page
    // as a whole or by the planner's own areas she looked at
    const drawnScanner = new TermScanner(doc, terms);
    for (const i of byPage.keys()) {
      if (drawnScanner.empty) break;
      const p = plan?.get(i);
      if (p?.looked && p.own.length > 0) continue;
      for (const h of await drawnHits(drawnScanner, i)) {
        const known = !!p && p.hits.some((x) => x.how === 'text' && x.text !== '' && containsTerm(x.text, h.text) && containsTerm(h.text, x.text));
        if (h.text !== '' && !drawnWithoutRun(h.drawn) && (!plan || known)) continue;
        const what = h.text === '' ? `Seite ${i + 1} zeichnet ${h.where}` : `„${h.text}“ wird auf Seite ${i + 1} ${drawnWithoutRun(h.drawn) ? 'in einem Muster, einer Glyphe oder einer Maske' : 'an einer Stelle ohne Textstück'} gezeichnet`;
        return { ok: false, reason: `${what}, die kein Balken sicher abdeckt (sie kann sichtbar sein). Bitte die Seite ganz schwärzen; es wurde nichts geschrieben.` };
      }
    }
    // a bar over a run's reported box is not yet proof that the glyphs lie under it: the pixel proof must be there
    const unproven = plan ? unprovenPages([...plan.values()]) : [];
    if (unproven.length > 0) return { ok: false, reason: `${unprovenSentence(unproven)} So wird nicht geschrieben; es wurde nichts geschrieben.` };
    const annotationsRemoved = [...redacted].reduce((n, i) => n + (annotsOf(doc.getPage(i))?.size() ?? 0), 0);
    const parts = documentParts(doc);
    const removed = { attachments: [] as string[], media: 0, actions: 0 };
    doc.getPages().forEach((p, i) => {
      if (redacted.has(i)) return;
      const e = untouchedExtras(p);
      removed.attachments.push(...e.attachments);
      removed.media += e.media;
      removed.actions += e.actions;
    });
    const prepared = prepare(doc, redacted);
    // nothing of a redacted page may come along with an untouched one
    const owned = new Set<PDFObject>();
    for (const i of redacted) ownedBy(doc, i, owned);
    const shown = new Set<PDFObject>();
    const untouched = Array.from({ length: count }, (_, i) => i).filter((i) => !redacted.has(i));
    for (const i of untouched) shownBy(doc, i, shown);
    const forbidden = new Set([...owned].filter((o) => !shown.has(o)));
    for (const i of untouched) {
      const leak = leakOf(doc, i, forbidden);
      if (leak) return { ok: false, reason: `${leak} So lässt sich nicht sicher schwärzen; es wurde nichts geschrieben.` };
    }
    // the gate: no redacted text in what an untouched page carries, but where the planner chose to keep it
    const gate = await untouchedHits(doc, untouched, terms);
    const keptHit = (h: { text: string; page: number }) => h.text !== '' && (input.keep ?? []).some((k) => k.page === h.page && containsTerm(k.text, h.text) && containsTerm(h.text, k.text));
    const open = gate.find((h) => !keptHit(h));
    if (open) return { ok: false, reason: `${hitSentence(open)} Bitte Seite ${open.page} zusätzlich schwärzen; es wurde nichts geschrieben.` };

    const out = await PDFDocument.create({ updateMetadata: false });
    const copies = untouched.length > 0 ? await out.copyPages(doc, untouched) : [];
    const written: PDFPage[] = [];
    let k = 0;
    for (let i = 0; i < count; i += 1) {
      const img = byPage.get(i);
      if (!img && !whole.has(i)) {
        const page = copies[k++] as PDFPage;
        out.addPage(page);
        written.push(page);
        continue;
      }
      const src = doc.getPage(i).node;
      const g = geometryOf(src);
      if (!img) {
        // blackened as a whole: one black area over the visible box, nothing of the page
        const page = out.addPage([g.box[2] - g.box[0], g.box[3] - g.box[1]]);
        page.setMediaBox(g.box[0], g.box[1], g.box[2] - g.box[0], g.box[3] - g.box[1]);
        if (g.rotate !== 0) page.setRotation(degrees(g.rotate));
        const unit = numberOf(src.lookup(N('UserUnit')));
        if (unit !== undefined && unit > 0 && unit !== 1) page.node.set(N('UserUnit'), PDFNumber.of(unit));
        page.pushOperators(pushGraphicsState(), setFillingGrayscaleColor(0), rectangle(g.box[0], g.box[1], g.box[2] - g.box[0], g.box[3] - g.box[1]), fill(), popGraphicsState());
        page.node.delete(N('Annots'));
        page.node.delete(N('Resources'));
        written.push(page);
        continue;
      }
      const view = viewTransform(g.box, g.rotate);
      const want = view.width / view.height;
      // the JPEG's own size, as the library reads it from the file (the caller's numbers are not trusted)
      const image = await out.embedJpg(img.jpeg);
      if (!(image.width > 0 && image.height > 0) || Math.abs(image.width / image.height - want) / want > 0.02) {
        return { ok: false, reason: `Das Bild der Seite ${i + 1} passt nicht zur Seite (${image.width} × ${image.height} Bildpunkte für ${Math.round(view.width)} × ${Math.round(view.height)} pt).` };
      }
      const page = out.addPage([g.box[2] - g.box[0], g.box[3] - g.box[1]]);
      page.setMediaBox(g.box[0], g.box[1], g.box[2] - g.box[0], g.box[3] - g.box[1]);
      if (g.rotate !== 0) page.setRotation(degrees(g.rotate));
      const unit = numberOf(src.lookup(N('UserUnit')));
      if (unit !== undefined && unit > 0 && unit !== 1) page.node.set(N('UserUnit'), PDFNumber.of(unit));
      const name = page.node.newXObject('Bild', image.ref);
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...imageMatrix(g.box, g.rotate)), drawObject(name), popGraphicsState());
      // the library's new page comes with an empty annotation list and empty font and graphics-state resources: gone,
      // so the page holds the image and nothing else
      page.node.delete(N('Annots'));
      const res = page.node.Resources();
      for (const k of res?.keys() ?? []) if (k !== N('XObject')) res?.delete(k);
      written.push(page);
    }
    // the annotations of the untouched pages: their page again, a link to its target's new page (a picture page: a plain jump)
    const links = { kept: 0, notFollowed: 0 };
    written.forEach((page, i) => {
      if (redacted.has(i)) return;
      links.notFollowed += prepared.notFollowed.get(i) ?? 0;
      const annots = annotsOf(page);
      for (let a = annots ? annots.size() - 1 : -1; annots && a >= 0; a -= 1) {
        const d0 = annots.lookupMaybe(a, PDFDict);
        if (!d0) continue;
        d0.set(N('P'), page.ref);
        if (d0.lookup(N('Subtype')) !== LINK) continue;
        const d = destinationOf(d0);
        const dest = d?.dest instanceof PDFArray ? d.dest : null;
        const index = dest?.get(0);
        if (!d || !dest || !(index instanceof PDFNumber)) continue;
        const target = written[index.asNumber()];
        if (!target) {
          annots.remove(a);
          continue;
        }
        d.holder.set(N(d.key), out.context.obj([target.ref, ...dest.asArray().slice(1)]));
        links.kept += 1;
      }
    });
    // the outline, without the items dropped (their children take their place); every page keeps its number
    let dropped = 0;
    let at = 0;
    const carry = (items: readonly ReadOutlineItem[]): OutlineEntry[] =>
      items.flatMap((item) => {
        const index = at++;
        const children = carry(item.children);
        if (drop.has(index) || item.page === null) {
          if (drop.has(index)) dropped += 1;
          return children;
        }
        return [{ title: item.title, page: item.page + 1, children }];
      });
    const kept = writeOutline(out, carry(outline));
    // the page labels, a dropped one as the page's number
    let labelsWritten = false;
    if (labels) {
      const next: PageLabel[] = labels.map((l, i) => (dropLabels.has(i) ? { style: 'D', number: i + 1 } : l));
      writePageLabels(out, labelRanges(next));
      labelsWritten = true;
    }
    // the document information: none, or the standard entries as they were
    let infoWay: RedactionReport['info'] = info ? 'geleert' : 'keine';
    if (info && !input.clearInfo) {
      const entries: Record<string, PDFObject> = {};
      for (const key of INFO_KEYS) {
        const v = infoValue(doc.context.lookup(info.get(N(key))));
        if (v) entries[key] = v;
      }
      if (Object.keys(entries).length > 0) {
        out.context.trailerInfo.Info = out.context.register(out.context.obj(entries));
        infoWay = 'uebernommen';
      } else infoWay = 'keine';
    }
    // nothing that is not reachable is written
    const reach = reachable(out);
    for (const [ref] of out.context.enumerateIndirectObjects()) if (!reach.has(ref.tag)) out.context.delete(ref);
    const bytes = await out.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
    return {
      ok: true,
      bytes,
      report: {
        pages: count,
        imagePages: [...redacted].sort((a, b) => a - b).map((i) => i + 1),
        wholePages: [...whole].sort((a, b) => a - b).map((i) => i + 1),
        annotationsRemoved,
        outline: { kept, dropped },
        labels: { written: labelsWritten, dropped: labels ? dropLabels.size : 0 },
        links,
        formWidgets: prepared.formWidgets,
        info: infoWay,
        notCarried: parts,
        prunedResources: prepared.pruned,
        untouchedRemoved: removed,
        keptElsewhere: [...new Map(gate.filter(keptHit).map((h) => [`${h.page}\u0000${h.text}`, { text: h.text, page: h.page }])).values()],
      },
    };
  } catch (e) {
    return { ok: false, reason: `Die geschwärzte PDF ließ sich nicht schreiben (${e instanceof Error ? e.message : String(e)}).` };
  }
}
