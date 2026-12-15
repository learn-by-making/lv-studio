import { drawObject, EncryptedPDFError, type PDFContext, PDFDocument, PDFHexString, type PDFObject, type PDFPage, type PDFRef, PDFString, popGraphicsState, pushGraphicsState, setFillingRgbColor, setFontAndSize, StandardFonts } from '@cantoo/pdf-lib';
import { type Appearance, appearanceOf, type Faces } from './appearance.js';
import type { PageBox, PdfAnnotationDraft } from './draft.js';
import { pdfDate } from './draft.js';

/**
 * Writing annotations into a **new** PDF: the bytes handed in are copied and never changed (the original is never
 * overwritten); the result is the copy with the drafts as annotations — visible and editable in other viewers — or,
 * „fest eingebrannt“ (`flatten`), the same appearances drawn into the pages' content, with no annotation at all.
 *
 * Both ways draw the same: every annotation gets an appearance stream of ours (`appearance.ts`), a form XObject.
 * Kept as an annotation, it is the annotation's normal appearance (`AP` → `N`); burnt in, the form is painted into
 * the page with `Do`, after everything else on the page. So a viewer that draws a highlight or a cloud its own way
 * still shows what the PDF tool showed, and a burnt-in page is the annotated page without the annotations.
 *
 * Sources of every key written (the rule: names, order and required entries of PDF dictionaries never from memory):
 * ISO 32000-1:2008 as published by Adobe (PDF32000_2008.pdf), read for this work: Table 164 (entries of every
 * annotation), 165 (flags), 166 (border style), 167 (border effect), 168 (appearance dictionary), 169 (types),
 * 170 (markup annotations), 172 (text), 174 (free text), 175 (line), 177 (square and circle), 178 (polygon and
 * polyline), 179 (text markup), 181 (rubber stamp), 95 (form XObject), 58 (graphics state parameters) and 7.9.4
 * (dates). The library's own writers are the second witness for `Type`/`Subtype` of a form (`PDFContext.formXObject`)
 * and for an ExtGState's `ca`, `CA`, `BM` (`PDFPage.maybeEmbedGraphicsState`); pdf.js reads every written file
 * back in the tests. Not written, because not verified against a read-back: `/Measure` (the values stand in the
 * text), `Popup`, the review `State` of a comment (its status stands in the text), `DA` font resources in an
 * AcroForm `DR`.
 */

export interface WriteOptions {
  /** Draw the annotations into the pages' content instead of writing annotations („fest eingebrannt“). */
  flatten: boolean;
}

/** A draft that was not written, and why (in German, for the person). */
export interface Skipped {
  name: string;
  reason: string;
}

export type WriteResult = { ok: true; bytes: Uint8Array; written: number; skipped: Skipped[] } | { ok: false; reason: string };

/** The annotation flag „Print“ (ISO 32000-1, Table 165: bit position 3, so the value 4). */
const FLAG_PRINT = 4;

const text = (s: string): PDFHexString => PDFHexString.fromText(s);
const boxArray = (b: PageBox): number[] => [Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.max(b.x0, b.x1), Math.max(b.y0, b.y1)];
const union = (a: PageBox, b: PageBox): PageBox => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
const around = (b: PageBox, pad: number): PageBox => ({ x0: b.x0 - pad, y0: b.y0 - pad, x1: b.x1 + pad, y1: b.y1 + pad });

/** Why a draft cannot be written as it is; `null` when it can. */
function problemOf(d: PdfAnnotationDraft, pages: number): string | null {
  if (!Number.isInteger(d.page) || d.page < 1 || d.page > pages) return `Seite ${d.page} gibt es in dieser PDF nicht.`;
  if (pdfDate(d.day) === null) return `Das Datum „${d.day}“ ist nicht JJJJ-MM-TT.`;
  const n = d.points.length;
  switch (d.subtype) {
    case 'Line':
      return n === 2 ? null : 'Eine Linie braucht zwei Punkte.';
    case 'PolyLine':
      return n >= 2 ? null : 'Eine Polylinie braucht mindestens zwei Punkte.';
    case 'Polygon':
      return n >= 3 ? null : 'Ein Polygon braucht mindestens drei Punkte.';
    case 'Square':
    case 'Circle':
      return d.box ? null : 'Ohne Rechteck kein Kreis und kein Rechteck.';
    case 'Highlight':
    case 'Underline':
    case 'StrikeOut':
      return d.boxes && d.boxes.length > 0 ? null : 'Eine Textmarkierung braucht die Stellen im Text.';
    default:
      return n >= 1 ? null : 'Ohne Punkt steht die Anmerkung nirgends.';
  }
}

/** The form XObject of an appearance (ISO 32000-1, Table 95: `BBox` required, `Matrix`, `Resources`; `Type`/`Subtype` by the library). */
function form(context: PDFContext, a: Appearance, rect: number[], faces: Faces): PDFRef {
  const resources: Record<string, PDFObject | Record<string, PDFObject | PDFRef>> = {};
  if (a.usesText) resources.Font = { [faces.regularKey]: faces.regular.ref, [faces.boldKey]: faces.bold.ref };
  if (a.states.length > 0) {
    // Table 58: Type ExtGState, `ca` (non-stroking alpha), `BM` (blend mode); the keys as the library writes them
    resources.ExtGState = Object.fromEntries(
      a.states.map((s) => [s.key, context.obj({ Type: 'ExtGState', ...(s.ca !== undefined ? { ca: s.ca } : {}), ...(s.multiply ? { BM: 'Multiply' } : {}) })]),
    );
  }
  return context.register(context.formXObject(a.operators, { BBox: rect, Matrix: [1, 0, 0, 1, 0, 0], Resources: context.obj(resources as never) }));
}

/** The annotation's own entries for its subtype (Tables 172–181). */
function subtypeEntries(d: PdfAnnotationDraft, a: Appearance): Record<string, unknown> {
  const flat = d.points.flatMap((p) => [p.x, p.y]);
  // Table 166: W the width, S solid or D dashed, D the dash array
  const bs = { W: d.stroke.width, S: d.stroke.dash.length > 0 ? 'D' : 'S', ...(d.stroke.dash.length > 0 ? { D: [...d.stroke.dash] } : {}) };
  switch (d.subtype) {
    case 'Line':
      return { L: flat, BS: bs }; // Table 175
    case 'PolyLine':
      return { Vertices: flat, BS: bs }; // Table 178
    case 'Polygon':
      // Table 178; a cloud: BE (Table 167: S C, I 0…2) and IT PolygonCloud
      return { Vertices: flat, BS: bs, ...(d.cloud ? { BE: { S: 'C', I: 1 }, IT: 'PolygonCloud' } : {}) };
    case 'Square':
    case 'Circle':
      return { BS: bs }; // Table 177: the shape is inscribed in Rect
    case 'Highlight':
    case 'Underline':
    case 'StrikeOut':
      // Table 179: QuadPoints, 8 numbers per rectangle. Written as top left, top right, bottom left, bottom right —
      // the order pdf.js reads back into (its getQuadPoints) and Acrobat writes; the text of Table 179 describes the
      // four corners counter-clockwise, which readers take by their extremes either way
      return { QuadPoints: (d.boxes ?? []).flatMap((b) => [Math.min(b.x0, b.x1), Math.max(b.y0, b.y1), Math.max(b.x0, b.x1), Math.max(b.y0, b.y1), Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.max(b.x0, b.x1), Math.min(b.y0, b.y1)]) };
    case 'Text':
      return { Name: 'Comment' }; // Table 172: one of the standard icon names; our appearance takes precedence
    case 'Stamp':
      return {}; // Table 181: Name optional, the appearance takes precedence
    case 'FreeText': {
      // Table 174: DA required (a default appearance string, 12.7.3.3); the operators' spelling by the library
      const da = `${setFontAndSize('Helv', d.text?.size ?? 10).toString()} ${setFillingRgbColor(...d.stroke.colour).toString()}`;
      if (!d.calloutTip || !a.calloutFrom) return { DA: PDFString.of(da), BS: { W: 0 } };
      const from = a.calloutFrom;
      // CL with four numbers: start (the tip) and end of the callout line; IT FreeTextCallout; LE the tip's ending (Table 176)
      return { DA: PDFString.of(da), IT: 'FreeTextCallout', CL: [d.calloutTip.x, d.calloutTip.y, from.x, from.y], LE: 'OpenArrow', BS: bs };
    }
  }
}

/** Write the drafts into a copy of `original`. Never throws; the original bytes are not changed. */
export async function writeAnnotations(original: Uint8Array, drafts: readonly PdfAnnotationDraft[], options: WriteOptions): Promise<WriteResult> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(original.slice(), { updateMetadata: false });
  } catch (e) {
    if (e instanceof EncryptedPDFError) return { ok: false, reason: 'Die PDF ist verschlüsselt; in sie schreibt das Werkzeug nichts.' };
    return { ok: false, reason: `Die PDF ließ sich nicht zum Schreiben öffnen (${e instanceof Error ? e.message : String(e)}).` };
  }
  try {
    const context = doc.context;
    const faces: Faces = { regular: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold), regularKey: 'Helv', boldKey: 'HeBo' };
    const pages = doc.getPages();
    const skipped: Skipped[] = [];
    const refs = new Map<string, PDFRef>();
    let written = 0;
    for (const d of drafts) {
      const problem = problemOf(d, pages.length);
      if (problem) {
        skipped.push({ name: d.name, reason: problem });
        continue;
      }
      const page = pages[d.page - 1] as PDFPage;
      const a = appearanceOf(d, faces);
      // Rect (Table 164) holds everything drawn, and the text markup's rectangles (Table 179: QuadPoints outside Rect are ignored)
      const covered = [d.box, ...(d.boxes ?? [])].reduce<PageBox>((acc, b) => (b ? union(acc, around(b, 0.5)) : acc), a.box);
      const rect = boxArray(covered);
      const appearance = form(context, a, rect, faces);
      if (options.flatten) {
        const key = page.node.newXObject('LvsAnm', appearance);
        page.pushOperators(pushGraphicsState(), drawObject(key), popGraphicsState());
        written += 1;
        continue;
      }
      const date = PDFString.of(pdfDate(d.day) as string);
      const parent = d.replyTo ?? d.groupWith;
      const irt = parent ? refs.get(parent) : undefined;
      const entries = {
        // Table 164
        Type: 'Annot',
        Subtype: d.subtype,
        Rect: rect,
        Contents: text(d.contents.join('\r')),
        NM: text(d.name),
        M: date,
        F: FLAG_PRINT,
        C: [...d.stroke.colour],
        AP: { N: appearance },
        // Table 170 (every subtype written here is a markup annotation, Table 169)
        ...(d.author.trim() !== '' ? { T: text(d.author.trim()) } : {}),
        Subj: text(d.subject),
        CreationDate: date,
        ...(irt ? { IRT: irt, RT: d.groupWith ? 'Group' : 'R' } : {}),
        ...subtypeEntries(d, a),
      };
      const ref = context.register(context.obj(entries as never));
      page.node.addAnnot(ref);
      refs.set(d.name, ref);
      written += 1;
    }
    const bytes = await doc.save();
    return { ok: true, bytes, written, skipped };
  } catch (e) {
    return { ok: false, reason: `Die PDF ließ sich nicht schreiben (${e instanceof Error ? e.message : String(e)}).` };
  }
}
