/**
 * The result pictures of „Schwärzen“ (PW12) with their pixel proof (third and fourth review): a bar laid over a text
 * run's box as pdf.js reports it does not by itself cover what the font paints (a thick stroke, an italic overhang,
 * wrong widths, a Type 3 glyph drawn away from its origin). So every picture page on which text stands under a bar is
 * drawn twice at the picture's resolution with the same renderer: (i) the page as it is — this drawing becomes the
 * picture — and (ii) the same page of a copy in which the text operators under its bars are hidden (`hiddenTextCopy` of
 * pdf-aendern, optional content switched off). Every pixel that differs belongs to that text; `proveCover` (plaene)
 * says whether all of them lie under the burnt bars, grows bars over those that do not, or fails (then the page is
 * blackened as a whole: `redactionPlan`).
 *
 * Which operators to hide is chosen by the bars, not by a second search (fourth review, V): a second copy marks each
 * text operator with its pair (page, index; `markedTextCopy`), pdf.js reads its text with the marked content
 * (`itemsWithOps`), and every operator with an item under a bar of the page is hidden (`opsUnderBars`). Both copies are
 * made for the same pages and name an operator by the same pair (fourth review, N). The proof of a page is refused —
 * `nicht-zuordenbar`, the page blackened as a whole — when pdf.js could not read the marked copy, when that reading does
 * not hold up (`mappingProblem`: other text than the page, text without a pair, another number of sections than the
 * walk numbered, a page with a text hit and nothing to hide, a hit without an operator at its place with its letters),
 * when the hidden copy does not hide exactly those operators as pdf.js reads it (`hiddenAsSelected`, the copy's
 * `unwrapped`) or its group is not off, and — the last line — when a hit's bar shows no differing pixel at all
 * (`hitsWithoutDifference`), unless its operators paint nothing as their stream says (rendering mode 3 or 7, size 0) or
 * its text stands away from its run and the bars grew over it. The first exception never holds on a scan with an
 * invisible text layer (`ProofPage.scanLayer`, fifth review): there the visible text is in the image.
 *
 * The drawing and the opening of PDFs are injected (`RedactionRenderer`, `open`): the browser's canvas and pdf.js in the
 * view (`redact.ts`), a canvas package in the tests. Neither copy leaves this function.
 */
import {
  blackenPixels,
  hiddenAsSelected,
  hitsWithoutDifference,
  itemBox,
  itemsWithOps,
  type MarkedReading,
  mappingProblem,
  opsOfHit,
  opsUnderBars,
  type PagePixelProof,
  type PageRect,
  padRect,
  type PdfTextItem,
  type PixelBox,
  type ProofOp,
  pageRectsOf,
  pixelBoxes,
  proofOpKey,
  proveCover,
  REDACTION_PAD,
  rectsMeet,
} from '@lv-studio/plaene';

/** One drawing of a page: RGBA pixels at the picture's size, and pdf.js's view (page units → pixels). */
export interface PagePixels {
  page: number;
  data: Uint8ClampedArray;
  width: number;
  height: number;
  transform: readonly number[];
}

/** No 2D canvas (or no JPEG from it), or pdf.js could not draw the page. */
export type DrawFailure = 'ohne-leinwand' | 'ohne-seite';

/**
 * How a redacted page becomes a picture: `pixels` draws page `page` of a pdf.js document as pdf.js shows it, without
 * annotations, at `rasterFor`'s size, on white — with `optionalContent` (pdf.js's `OptionalContentConfig`) when given;
 * `jpeg` encodes pixels (the bars already in them) as the JPEG that is written.
 */
export interface RedactionRenderer {
  pixels(doc: unknown, page: number, opts?: { optionalContent?: unknown }): Promise<PagePixels | DrawFailure>;
  jpeg(p: PagePixels): Promise<Uint8Array | DrawFailure>;
  /**
   * A written result picture (its JPEG) back as RGBA pixels, for the host's text recognition to read (PW15); without it
   * the pictures are not read.
   */
  decode?(jpeg: Uint8Array): Promise<{ data: Uint8ClampedArray; width: number; height: number } | DrawFailure>;
}

/** The bits of a pdf.js document the proof asks (structural). */
export interface ProofPdf {
  getPage(n: number): Promise<unknown>;
  getOptionalContentConfig?(): Promise<unknown>;
}

/** A page to draw: its bars (page units, as planned), the planner's own areas on it, its text items as the view read them, and its hits. */
export interface ProofPage {
  page: number;
  bars: readonly PageRect[];
  own: readonly PageRect[];
  items: readonly PdfTextItem[];
  /** The summary's hits on it; its text hits (`text`, with their run's box `place`) are what the proof is about. */
  hits: readonly { text: string; how: string; place?: PageRect | null }[];
  /**
   * The page is a scan with an invisible text layer (`scanKindOf`, fifth review): its text paints nothing and proves
   * nothing about the image the reader sees, so the exception „its operators paint nothing“ does not hold there.
   */
  scanLayer?: boolean;
}

/** A picture drawn and proven: the JPEG (bars and grown bars in its pixels) and its proof. */
export interface ProvenPicture {
  page: number;
  jpeg: Uint8Array;
  proof: PagePixelProof;
  /** The boxes burnt into its pixels: the bars and the grown bars. */
  burnt: PixelBox[];
}

export type ProveResult = { ok: true; pictures: ProvenPicture[] } | { ok: false; why: DrawFailure; page: number };

export interface ProveInput {
  /** The PDF's bytes (the copies are made from them). */
  source: Uint8Array;
  /** The open pdf.js document of `source` (drawing (i)). */
  doc: unknown;
  /** Open bytes with pdf.js; `close` throws the document away. */
  open: (bytes: Uint8Array) => Promise<{ doc: ProofPdf; close: () => Promise<void> }>;
  pages: readonly ProofPage[];
  /** The redacted texts (terms and the areas' texts), as the summary has them. */
  texts: readonly string[];
  render: RedactionRenderer;
  /** Progress: pages done of how many. */
  step?: (done: number, of: number) => void;
}

const failed = (why: PagePixelProof['why']): PagePixelProof => ({ covered: false, grown: [], why, checked: false });
/** Nothing of the page's text stands under a bar, or no text hit and nothing to hide: there is nothing to prove in pixels. */
const NOTHING_TO_PROVE: PagePixelProof = { covered: true, grown: [], why: null, checked: false };

const textHitsOf = (p: ProofPage) => p.hits.filter((h): h is { text: string; how: string; place: PageRect } => h.how === 'text' && !!h.place);

/** Whether the page needs the proof: a text hit on it, or text of it under one of its bars. */
const needsProof = (p: ProofPage): boolean =>
  textHitsOf(p).length > 0 ||
  p.items.some((it) => {
    const b = itemBox(it);
    return b !== null && p.bars.some((r) => rectsMeet(r, b));
  });

/** pdf.js's reading of page `n` of an open copy, with its marked content; `null` when pdf.js cannot read it. */
async function readCopy(doc: ProofPdf, n: number): Promise<MarkedReading | null> {
  try {
    const page = (await doc.getPage(n)) as { getTextContent(o: { includeMarkedContent: boolean }): Promise<{ items: unknown[] }> };
    return itemsWithOps((await page.getTextContent({ includeMarkedContent: true })).items);
  } catch {
    return null;
  }
}

/** What the proof of a page hides, and what it knows of its hits' operators. */
interface Hiding {
  selected: ProofOp[];
  /** Per text hit (in the order of `textHitsOf`): its own operators among `selected`. */
  hitOps: ProofOp[][];
  /** Pairs whose operator paints nothing as its stream says. */
  unpainted: Set<string>;
  sections: number | null;
}

/** Draw, prove and encode the result pictures of `pages` (see the file's comment). */
export async function provePictures(input: ProveInput): Promise<ProveResult> {
  const { pages, render } = input;
  const needing = pages.filter(needsProof);
  const listed = needing.map((p) => p.page);
  // per page: what to hide, or why the proof cannot be made
  const hiding = new Map<number, Hiding>();
  const reason = new Map<number, PagePixelProof['why']>();
  const refuse = (page: number) => {
    reason.set(page, 'nicht-zuordenbar');
    hiding.delete(page);
  };
  let hidden: { doc: ProofPdf; close: () => Promise<void>; config: unknown } | null = null;
  if (needing.length > 0) {
    const pdf = await import('@lv-studio/pdf-aendern');
    const marked = await pdf.markedTextCopy(input.source, listed);
    if (marked.ok) {
      const m = await input.open(marked.bytes);
      try {
        for (const p of needing) {
          const expected = marked.pages.find((x) => x.page === p.page);
          const reading = await readCopy(m.doc, p.page);
          if (!expected || !reading) {
            refuse(p.page);
            continue;
          }
          const selected = opsUnderBars(reading, p.bars, p.own);
          if (mappingProblem({ reading, view: p.items, expected, hits: p.hits, selected }) !== null) refuse(p.page);
          else if (selected.length > 0)
            hiding.set(p.page, { selected, hitOps: textHitsOf(p).map((h) => opsOfHit(reading, selected, h.place, h.text)), unpainted: new Set(expected.unpainted), sections: expected.sections });
        }
      } finally {
        await m.close();
      }
    } else for (const p of needing) refuse(p.page);
    if (hiding.size > 0) {
      // the same pages as the marked copy: the same pairs
      const copy = await pdf.hiddenTextCopy(
        input.source,
        listed,
        [...hiding.values()].flatMap((h) => h.selected),
      );
      if (copy.ok && copy.group) {
        for (const o of copy.unwrapped) refuse(o.page);
        const h = await input.open(copy.bytes);
        // the second drawing uses this configuration, and in it the group that hides is off — else no proof
        const config = (await h.doc.getOptionalContentConfig?.()) as { getGroup?: (id: string) => { visible?: boolean } | null } | undefined;
        if (config?.getGroup?.(copy.group)?.visible === false) {
          // pdf.js reads the hidden copy as hiding exactly what was chosen, page by page
          for (const [page, hd] of [...hiding.entries()]) {
            const reading = await readCopy(h.doc, page);
            if (!reading || !hiddenAsSelected(reading, hd.selected, hd.sections)) refuse(page);
          }
          hidden = { ...h, config };
        } else {
          await h.close();
          for (const page of [...hiding.keys()]) refuse(page);
        }
      } else for (const page of [...hiding.keys()]) refuse(page);
    }
  }
  try {
    const pictures: ProvenPicture[] = [];
    for (const [k, p] of pages.entries()) {
      input.step?.(k + 1, pages.length);
      const before = await render.pixels(input.doc, p.page);
      if (typeof before === 'string') return { ok: false, why: before, page: p.page };
      const boxes = pixelBoxes(p.bars, before.transform, before.width, before.height);
      let proof = NOTHING_TO_PROVE;
      let burn: PixelBox[] = boxes;
      const hd = hiding.get(p.page);
      if (hidden && hd) {
        const after = await render.pixels(hidden.doc, p.page, { optionalContent: hidden.config });
        if (typeof after === 'string') return { ok: false, why: after, page: p.page };
        const r = proveCover(before, after, boxes);
        burn = [...boxes, ...r.grown];
        // the last line: each text hit's own pixels changed — inside its bar, or (its text drawn away from its run)
        // under the bars grown over it; a hit whose operators paint nothing as their stream says has no pixels
        // (a bar wholly outside the picture holds no pixel: such a hit counts as without difference)
        const hitBars = textHitsOf(p).map((h) => pixelBoxes([padRect(h.place, REDACTION_PAD)], before.transform, before.width, before.height)[0] ?? { x: 0, y: 0, w: 0, h: 0 });
        const blind = hitsWithoutDifference(before, after, hitBars).filter((i) => {
          const ops = hd.hitOps[i] ?? [];
          // on a scan with a text layer the invisible text proves nothing about the picture: no exception there
          const paintsNothing = !p.scanLayer && ops.length > 0 && ops.every((o) => hd.unpainted.has(proofOpKey(o)));
          return !paintsNothing && r.grown.length === 0;
        });
        proof = blind.length > 0 ? { ...failed('nicht-zuordenbar'), grown: pageRectsOf(r.grown, before.transform) } : { covered: r.covered, grown: pageRectsOf(r.grown, before.transform), why: r.why, checked: true };
      } else if (reason.has(p.page)) proof = failed(reason.get(p.page) ?? 'nicht-zuordenbar');
      blackenPixels(before.data, before.width, before.height, burn);
      const jpeg = await render.jpeg(before);
      if (typeof jpeg === 'string') return { ok: false, why: jpeg, page: p.page };
      pictures.push({ page: p.page, jpeg, proof, burnt: burn });
    }
    return { ok: true, pictures };
  } finally {
    await hidden?.close();
  }
}
