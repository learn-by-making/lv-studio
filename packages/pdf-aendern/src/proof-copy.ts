import { EncryptedPDFError, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef } from '@cantoo/pdf-lib';
import { contentOpSpans, type Operand, SHOW_TEXT } from './content.js';
import { decodeStreamData } from './streams.js';

/**
 * The two throwaway copies of the pixel proof of Schwärzen (PW12, third and fourth review). They are never written into
 * the new PDF and never handed out; the view opens them with pdf.js and throws them away.
 *
 * Both walk the same content streams in the same order — the content of each page named, then every form XObject a
 * stream draws (`Do`), followed into its own resources, each stream once — and number every text-showing operator
 * (`Tj`, `TJ`, `'`, `"`, ISO 32000-1 9.4.3) **per page**: the pair (page, index in that page's walk), `ProofOp`. A
 * stream first reached from page p keeps p's pairs wherever else it is drawn. The pair of an operator does not depend
 * on the other pages named (fourth review, N); the view still makes both copies with the same pages.
 * - `markedTextCopy` wraps every one of them as `/LVSop<page> <</MCID index>> BDC … EMC` (marked content with a
 *   property list, 14.6). pdf.js's text content of this copy, read with its marked content, says for each text item the
 *   pair of the operator it comes from (`@lv-studio/plaene`'s `itemsWithOps`). Marked content draws nothing and changes
 *   no state. With it, per page: how many marked sections pdf.js must see when it reads the page (each form counted
 *   each time it is drawn), which pairs it may see, and which operators paint nothing as far as the stream says (text
 *   rendering mode 3 or 7, font size 0, set in the same stream).
 * - `hiddenTextCopy` marks every operator the same way and wraps the pairs named, outside their marking, as
 *   `/LVShide BMC /OC /LVSaus BDC … EMC EMC`: optional content (8.11.3.2) of a group that the copy's default configuration switches off.
 *   Hidden optional content is not drawn, but its graphics state and text position are still applied (8.11.3.1: „the
 *   current text position shall be updated even for text wrapped in optional content“), so every other operator paints
 *   exactly where it painted before — for any font, Type 3 fonts included (whose glyphs ignore every text rendering mode
 *   but 3, 9.3.6, which is why a rendering mode is not used). pdf.js keeps to this: it skips a glyph's painting while
 *   the content is not visible and still advances. Its marking lets pdf.js say which pairs it reads as hidden.
 * Streams are rewritten only around those operators (their bytes spliced, never re-serialised), and only streams that
 * hold one; a stream that cannot be decoded is left as it is (its text has no pair: the proof of its page is not made).
 * Never throws.
 */

/** The tag of the marked sections (`markedTextCopy`), followed by the page number: `LVSop3`. */
export const PROOF_TAG = 'LVSop';
/** The name of the optional content group that hides (`hiddenTextCopy`), in the resources' `Properties`. */
export const PROOF_HIDE = 'LVSaus';
/** The tag around each hiding (`/LVShide BMC /OC /LVSaus BDC …`), so that pdf.js's reading tells it from the PDF's own optional content. */
export const PROOF_HIDE_TAG = 'LVShide';

/** A text operator of the copies: its page (1-based) and its index in that page's walk. */
export interface ProofOp {
  page: number;
  index: number;
}

/** The key of a pair, `"page:index"`. */
export const proofOpKey = (o: ProofOp): string => `${o.page}:${o.index}`;

/** What `markedTextCopy` knows of one page. */
export interface ProofCopyPage {
  page: number;
  /** The operators first reached from this page (its own pairs). */
  ops: number;
  /** How many marked sections pdf.js must see on this page: every operator it draws, a form's as often as it is drawn; `null`: a form draws itself. */
  sections: number | null;
  /** The pairs this page draws (its own, and those of forms first reached from another page), as keys. */
  reach: string[];
  /** Pairs whose operator paints nothing as far as its stream says (rendering mode 3 or 7, font size 0), as keys. */
  unpainted: string[];
}

export type ProofCopyResult =
  | {
      ok: true;
      bytes: Uint8Array;
      /** How many operators were marked (`markedTextCopy`) or hidden (`hiddenTextCopy`). */
      ops: number;
      group: string | null;
      pages: ProofCopyPage[];
      /** `hiddenTextCopy`: the pairs named that could not be wrapped in the hiding group (the proof of their pages is refused); empty: exactly those named are. */
      unwrapped: ProofOp[];
    }
  | { ok: false; reason: string };

const N = (s: string) => PDFName.of(s);
const enc = new TextEncoder();

interface Visit {
  stream: PDFRawStream;
  /** Where it is referred from, to put a rewritten stream in its place. */
  ref: PDFRef | null;
  /** The resources it draws with (its own, or its page's or caller's). */
  resources: PDFDict | undefined;
  /** Where resources are set when it has none: its page, or the form itself. */
  owner: PDFDict;
  bytes: Uint8Array;
  spans: { start: number; end: number }[];
  /** Each text operator of it: its index among the operators, its pair, and whether it paints nothing (as the stream says). */
  texts: { at: number; op: ProofOp; unpainted: boolean }[];
  /** The forms it draws, once per `Do`, in order. */
  forms: PDFRawStream[];
}

const num = (o: Operand | undefined): number | null => (o?.k === 'num' ? o.v : null);

/**
 * The text operators of one stream and whether each paints nothing as far as the stream itself says: rendering mode 3
 * (invisible) or 7 (clip only), or font size 0, set before it in the same stream (saved and restored with `q`/`Q`). A
 * page's content starts in mode 0; a form starts unknown (it may be drawn in any state).
 */
function textStates(ops: readonly { op: string; operands: Operand[] }[], form: boolean): { at: number; unpainted: boolean }[] {
  type State = { mode: number | null; size: number | null };
  let s: State = { mode: form ? null : 0, size: null };
  const saved: State[] = [];
  const out: { at: number; unpainted: boolean }[] = [];
  ops.forEach((o, at) => {
    if (o.op === 'q') saved.push({ ...s });
    else if (o.op === 'Q') s = saved.pop() ?? { mode: null, size: null };
    else if (o.op === 'Tr') s.mode = num(o.operands[0]);
    else if (o.op === 'Tf') s.size = num(o.operands[1]);
    // an ExtGState may set the font (and so its size)
    else if (o.op === 'gs') s.size = null;
    else if (SHOW_TEXT.has(o.op)) out.push({ at, unpainted: s.mode === 3 || s.mode === 7 || s.size === 0 });
  });
  return out;
}

/** The walk of both copies (see the file's comment): each stream once, its text operators numbered per page; per page what pdf.js must see. */
function walk(doc: PDFDocument, pages: readonly number[]): { visits: Visit[]; pages: ProofCopyPage[] } {
  const ctx = doc.context;
  const visits = new Map<PDFRawStream, Visit | null>();
  const order: Visit[] = [];
  let page = 0;
  let next = 0;
  const visit = (stream: PDFRawStream, ref: PDFRef | null, resources: PDFDict | undefined, owner: PDFDict, form: boolean): Visit | null => {
    if (visits.has(stream)) return visits.get(stream) ?? null;
    visits.set(stream, null);
    const d = decodeStreamData(stream);
    if (!d.ok) return null;
    const { ops, spans } = contentOpSpans(d.bytes);
    const states = textStates(ops, form);
    const texts = states.map((t) => ({ at: t.at, op: { page, index: next++ }, unpainted: t.unpainted }));
    const xo = resources?.lookupMaybe(N('XObject'), PDFDict);
    const drawn: { stream: PDFRawStream; ref: PDFRef | null }[] = [];
    for (const o of ops) {
      if (o.op !== 'Do') continue;
      const n = o.operands[o.operands.length - 1];
      if (n?.k !== 'name') continue;
      const raw = xo?.get(N(n.v));
      const x = ctx.lookup(raw);
      if (!(x instanceof PDFRawStream) || x.dict.lookup(N('Subtype')) !== N('Form')) continue;
      drawn.push({ stream: x, ref: raw instanceof PDFRef ? raw : null });
    }
    const v: Visit = { stream, ref, resources, owner, bytes: d.bytes, spans, texts, forms: drawn.map((f) => f.stream) };
    visits.set(stream, v);
    order.push(v);
    for (const f of drawn) visit(f.stream, f.ref, f.stream.dict.lookupMaybe(N('Resources'), PDFDict) ?? resources, f.stream.dict, true);
    return v;
  };
  const out: ProofCopyPage[] = [];
  for (const p of [...new Set(pages)].sort((a, b) => a - b)) {
    if (!Number.isInteger(p) || p < 1 || p > doc.getPageCount()) continue;
    page = p;
    next = 0;
    const node = doc.getPage(p - 1).node;
    const resources = node.Resources();
    const c = node.get(N('Contents'));
    const list = ctx.lookup(c) instanceof PDFArray ? (ctx.lookup(c) as PDFArray).asArray() : c === undefined ? [] : [c];
    const roots: Visit[] = [];
    let unreadable = false;
    for (const r of list) {
      const s = ctx.lookup(r);
      if (!(s instanceof PDFRawStream)) continue;
      const v = visit(s, r instanceof PDFRef ? r : null, resources, node, false);
      if (v) roots.push(v);
      else unreadable = true;
    }
    // what pdf.js must see when it reads this page: each operator of each stream it runs, a form as often as it is drawn
    const reach = new Set<string>();
    const unpainted = new Set<string>();
    const counted = new Map<Visit, number | null>();
    const count = (v: Visit, open: Set<Visit>): number | null => {
      if (counted.has(v)) return counted.get(v) ?? null;
      if (open.has(v)) return null;
      open.add(v);
      for (const t of v.texts) {
        reach.add(proofOpKey(t.op));
        if (t.unpainted) unpainted.add(proofOpKey(t.op));
      }
      let n: number | null = v.texts.length;
      for (const f of v.forms) {
        const fv = visits.get(f);
        // a form that cannot be read: its text has no pair, the page's text then reads unmarked
        const k = fv ? count(fv, open) : 0;
        n = n === null || k === null ? null : n + k;
      }
      open.delete(v);
      counted.set(v, n);
      return n;
    };
    let sections: number | null = unreadable ? null : 0;
    for (const v of roots) {
      const k = count(v, new Set());
      sections = sections === null || k === null ? null : sections + k;
    }
    out.push({ page: p, ops: next, sections, reach: [...reach], unpainted: [...unpainted] });
  }
  return { visits: order, pages: out };
}

/** `bytes` with `before(t)` and `after(t)` around each of `texts` whose `before` is not `null`. */
function splice(v: Visit, before: (t: Visit['texts'][number]) => string | null, after: (t: Visit['texts'][number]) => string): Uint8Array | null {
  const parts: Uint8Array[] = [];
  let at = 0;
  let changed = false;
  for (const t of v.texts) {
    const pre = before(t);
    const span = v.spans[t.at];
    if (pre === null || !span) continue;
    parts.push(v.bytes.subarray(at, span.start), enc.encode(pre), v.bytes.subarray(span.start, span.end), enc.encode(after(t)));
    at = span.end;
    changed = true;
  }
  if (!changed) return null;
  parts.push(v.bytes.subarray(at));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let k = 0;
  for (const p of parts) {
    out.set(p, k);
    k += p.length;
  }
  return out;
}

/** Put `bytes` (decoded) in the place of `v`'s stream: the same dictionary without its filters. */
function replace(doc: PDFDocument, v: Visit, bytes: Uint8Array): boolean {
  if (!v.ref) return false;
  const dict = v.stream.dict.clone(doc.context);
  dict.delete(N('Filter'));
  dict.delete(N('DecodeParms'));
  dict.delete(N('DL'));
  doc.context.assign(v.ref, PDFRawStream.of(dict, bytes));
  return true;
}

async function load(source: Uint8Array): Promise<PDFDocument | string> {
  try {
    return await PDFDocument.load(source.slice(), { updateMetadata: false });
  } catch (e) {
    if (e instanceof EncryptedPDFError) return 'Die PDF ist verschlüsselt.';
    return `Die PDF ließ sich nicht öffnen (${e instanceof Error ? e.message : String(e)}).`;
  }
}

const saveCopy = (doc: PDFDocument): Promise<Uint8Array> => doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });

/** The marking of one operator: `/LVSop<page> <</MCID index>> BDC`. */
const mark = (t: Visit['texts'][number]): string => `\n/${PROOF_TAG}${t.op.page} <</MCID ${t.op.index}>> BDC\n`;

/** The copy in which every text operator of `pages` (1-based) is marked with its pair (see the file's comment). */
export async function markedTextCopy(source: Uint8Array, pages: readonly number[]): Promise<ProofCopyResult> {
  const doc = await load(source);
  if (typeof doc === 'string') return { ok: false, reason: doc };
  try {
    const w = walk(doc, pages);
    let ops = 0;
    for (const v of w.visits) {
      const bytes = splice(v, mark, () => '\nEMC\n');
      if (bytes && replace(doc, v, bytes)) ops += v.texts.length;
    }
    return { ok: true, bytes: await saveCopy(doc), ops, group: null, pages: w.pages, unwrapped: [] };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * The copy in which every text operator of `pages` is marked as in `markedTextCopy` (made for the same `pages`) and
 * the pairs `hide` are hidden optional content (see the file's comment). `group`: pdf.js's id of the group that hides
 * („12R“), so the caller can make sure its configuration has it off. Only the pairs named are wrapped; `unwrapped`
 * says which of them could not be (not drawn by these pages, or in a stream that cannot be rewritten): the caller
 * refuses the proof of their pages.
 */
export async function hiddenTextCopy(source: Uint8Array, pages: readonly number[], hide: readonly ProofOp[]): Promise<ProofCopyResult> {
  const doc = await load(source);
  if (typeof doc === 'string') return { ok: false, reason: doc };
  try {
    const ctx = doc.context;
    const wanted = new Set(hide.map(proofOpKey));
    const ocg = ctx.register(ctx.obj({ Type: 'OCG', Name: 'LVS Pruefung' }));
    // the group is off in the default configuration, beside whatever groups the PDF has
    const props = doc.catalog.lookupMaybe(N('OCProperties'), PDFDict);
    if (props) {
      const groups = props.lookupMaybe(N('OCGs'), PDFArray);
      if (groups) groups.push(ocg);
      else props.set(N('OCGs'), ctx.obj([ocg]));
      let d = props.lookupMaybe(N('D'), PDFDict);
      if (!d) {
        d = ctx.obj({}) as PDFDict;
        props.set(N('D'), d);
      }
      const off = d.lookupMaybe(N('OFF'), PDFArray);
      if (off) off.push(ocg);
      else d.set(N('OFF'), ctx.obj([ocg]));
    } else doc.catalog.set(N('OCProperties'), ctx.obj({ OCGs: [ocg], D: { OFF: [ocg] } }));
    const w = walk(doc, pages);
    const found = new Set<string>();
    for (const v of w.visits) {
      const hides = (t: Visit['texts'][number]) => wanted.has(proofOpKey(t.op));
      const bytes = splice(v, (t) => (hides(t) ? `\n/${PROOF_HIDE_TAG} BMC /OC /${PROOF_HIDE} BDC${mark(t)}` : mark(t)), (t) => (hides(t) ? '\nEMC\nEMC\nEMC\n' : '\nEMC\n'));
      if (!bytes || v.ref === null) continue;
      if (v.texts.some(hides)) {
        // the group by name in the resources the stream draws with (a copy: shared dictionaries may change)
        let res = v.resources;
        if (!res) {
          res = ctx.obj({}) as PDFDict;
          v.owner.set(N('Resources'), res);
        }
        let p = res.lookupMaybe(N('Properties'), PDFDict);
        if (!p) {
          p = ctx.obj({}) as PDFDict;
          res.set(N('Properties'), p);
        }
        p.set(N(PROOF_HIDE), ocg);
      }
      if (!replace(doc, v, bytes)) continue;
      for (const t of v.texts) if (hides(t)) found.add(proofOpKey(t.op));
    }
    const unwrapped = hide.filter((o) => !found.has(proofOpKey(o)));
    return { ok: true, bytes: await saveCopy(doc), ops: found.size, group: `${ocg.objectNumber}R${ocg.generationNumber === 0 ? '' : ocg.generationNumber}`, pages: w.pages, unwrapped };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}
