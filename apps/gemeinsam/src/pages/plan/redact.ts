/**
 * „Schwärzen und speichern als …“ (PW12), the way through: read what the PDF holds and tell the planner before saving
 * (`prepareRedaction`), then draw each redacted page as a picture with the bars in its pixels, have
 * `@lv-studio/pdf-aendern` write the new PDF, check it, and only then hand it out (`redactAndSave`). One way for the
 * standalone tool and for LV-Studio; in LV-Studio nothing goes into the project.
 *
 * The drawing is injected (`RedactionRenderer`): in the browser `canvasRenderer` draws with pdf.js into a canvas of
 * its own; a test hands in pixels and a real JPEG instead (jsdom has no canvas). Each picture is drawn twice and proven
 * (`provePictures`, `redact-proof.ts`): every pixel of the hits' text lies under a bar. What is pure — the summary, the pixels, the
 * marking file of the new PDF — is `@lv-studio/plaene`'s (`redact.ts`); writing and the self-check are pdf-aendern's,
 * loaded on first use.
 *
 * The pages a redaction touches are found by the same two sources the self-check reads: what pdf.js draws on each page
 * (its text runs, and `drawnTextOf` of its operator list with every annotation's appearance) and what each page carries
 * or draws (`redactionScan`, the writer's own search of the structure). A page not marked on which a redacted text still
 * stands becomes a picture as well — or, when only a text of an area stands there, stays as the planner chooses, and the
 * result says it is still in the file.
 *
 * The rule of the pictures (`redactionPlan`, `uncoveredHits`, `unprovenPages` of plaene; the writer asks it again):
 * every hit on a page written as a picture is covered by a bar, in pixels too, or the page is blackened as a whole —
 * which a hit the tool cannot place, or text beyond its bars that growing them cannot cover, makes it, unless the
 * planner takes that page over with her own areas and says she looked at its result picture.
 * The result pictures are drawn before saving (`drawResults`) and shown; saving writes exactly these (no second drawing).
 *
 * The self-check before the download: pdf.js opens the written bytes and reads every page's text and drawn text, the
 * annotations, outline, labels, information and XMP (`readBackWith`); `verifyRedacted` checks them and every object of
 * the file. Any finding: no download, and the sentence says what was found where.
 *
 * Scanned pages (fifth review): on a scan with an invisible OCR text layer the tool reads only that layer, not the image
 * the reader sees, so a hit there has no reliable place (the page is blackened as a whole unless she takes it over), and
 * every scanned page on which the term was not found — and every page with characters the search cannot read — is
 * listed before saving for her to look at (`RedactionSummary.unchecked`): saving waits until each is decided.
 *
 * With the host's text recognition (PW15, the file „PDF-Werkzeug mit Texterkennung“; `readWithRecognition`) the check
 * also READS the result pictures, and for a term every scanned page left as it is (plain scans and scans with a text
 * layer): a redacted text the recognition reads outside the bars is handled like a hit not covered, a term it reads in
 * a scan left as it is makes that page go whole (or her own areas, looked at), and the result says in one sentence that
 * the pictures were read so and that this reading can miss text. Without it nothing here changes.
 *
 * Nothing here runs while „Schwärzen“ is not released (`redactionReleased`): the UI offers no way here then.
 */
import {
  choiceDropped,
  imageKey,
  keptElsewhereOf,
  type MarkingState,
  markingFileName,
  type PageRect,
  type PlannedPicture,
  type RedactedMarkings,
  REDACTION_JPEG_QUALITY,
  rasterFor,
  recognisedLeaks,
  recognisedPage,
  recognisedUnlooked,
  redactedMarkings,
  redactedPagesOf,
  redactionPlan,
  redactionReleased,
  type RedactionSummary,
  redactionSummary,
  splitState,
  uncheckedOpen,
  uncheckedState,
  uncoveredHits,
  unprovenPages,
  wordsSingly,
  writeMarkingFile,
} from '@lv-studio/plaene';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { download } from '../../controls/download.js';
import { openPdf } from '../../pdf-display.js';
import { canvasPictures } from './recognise.js';
import { provePictures, type RedactionRenderer } from './redact-proof.js';
import { type PlanSession, type RedactResult, type RedactView, today } from './session.js';

export type { RedactionRenderer } from './redact-proof.js';

/**
 * The browser's way: pdf.js draws the page (on white, without annotations: they are removed with the page) at
 * `rasterFor`'s size into a canvas made in `owner` and never shown, and hands back its pixels; the canvas is emptied.
 * Pixels with the bars in them are encoded as a JPEG in another such canvas. The unbarred pixels never leave the proof
 * (`provePictures`).
 */
export function canvasRenderer(owner: Document): RedactionRenderer {
  return {
    async pixels(doc, n, opts) {
      let page: Awaited<ReturnType<PDFDocumentProxy['getPage']>>;
      try {
        page = await (doc as PDFDocumentProxy).getPage(n);
      } catch {
        return 'ohne-seite';
      }
      const one = page.getViewport({ scale: 1 });
      const r = rasterFor(one.width, one.height);
      const viewport = page.getViewport({ scale: r.scale });
      const canvas = owner.createElement('canvas');
      canvas.width = r.width;
      canvas.height = r.height;
      try {
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return 'ohne-leinwand';
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, r.width, r.height);
        try {
          // annotationMode 0: pdf.js's AnnotationMode.DISABLE, the page's content alone
          const params = { canvas, viewport, annotationMode: 0, ...(opts?.optionalContent ? { optionalContentConfigPromise: Promise.resolve(opts.optionalContent) } : {}) };
          await page.render(params as Parameters<typeof page.render>[0]).promise;
        } catch {
          return 'ohne-seite';
        }
        const pixels = ctx.getImageData(0, 0, r.width, r.height);
        return { page: n, data: pixels.data, width: r.width, height: r.height, transform: viewport.transform };
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    },
    async jpeg(p) {
      const canvas = owner.createElement('canvas');
      canvas.width = p.width;
      canvas.height = p.height;
      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) return 'ohne-leinwand';
        ctx.putImageData(new ImageData(p.data as Uint8ClampedArray<ArrayBuffer>, p.width, p.height), 0, 0);
        const blob = await new Promise<Blob | null>((resolve) => {
          try {
            canvas.toBlob(resolve, 'image/jpeg', REDACTION_JPEG_QUALITY);
          } catch {
            resolve(null);
          }
        });
        return blob ? new Uint8Array(await blob.arrayBuffer()) : 'ohne-leinwand';
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    },
    // PW15: the written JPEG back as pixels, for the host's text recognition
    async decode(jpeg) {
      let bitmap: ImageBitmap;
      try {
        bitmap = await createImageBitmap(new Blob([jpeg as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }));
      } catch {
        return 'ohne-leinwand';
      }
      const canvas = owner.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      try {
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return 'ohne-leinwand';
        ctx.drawImage(bitmap, 0, 0);
        const img = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
        return { data: img.data, width: bitmap.width, height: bitmap.height };
      } finally {
        bitmap.close();
        canvas.width = 0;
        canvas.height = 0;
      }
    },
  };
}

/**
 * Read what saving will do for the marks of now into the session's `redact.check`: `redactionFacts` of pdf-aendern,
 * every page's text and what pdf.js draws on it (annotations' appearances included), the summary, then where the
 * redacted texts still stand on the pages not marked — the drawn text, and the structure each would carry
 * (`redactionScan`, the writer's own search) — so that those pages are redacted as well (or, an area's text, kept
 * knowingly), and the pictures' resolution. An encrypted or unreadable PDF: why it cannot be redacted. With `render`,
 * the result pictures are drawn then (`drawResults`).
 */
export async function prepareRedaction(session: PlanSession, render?: RedactionRenderer): Promise<void> {
  const marks = session.redactions;
  if (marks.length === 0 || !session.get().doc || !redactionReleased()) return;
  session.setRedact({ reading: true, said: null, check: null, keep: {}, looked: {}, results: { images: [], drawing: null, failed: null }, read: undefined });
  try {
    const { redactionFacts, redactionScan, viewTransform } = await import('@lv-studio/pdf-aendern');
    const facts = await redactionFacts(session.bytes);
    if (!facts.ok) {
      session.setRedact({ check: { marks, summary: null, rasters: [], refused: facts.reason } });
      return;
    }
    const texts = await session.allPageTexts();
    const drawn = await session.allDrawnTexts();
    // what each page draws besides its words: to tell the scanned pages (`scanKindOf`)
    const looks = await session.allPageLooks();
    const box = (p: number) => texts.find((t) => t.page === p)?.box ?? null;
    const input = { marks, texts, facts: facts.facts, state: session.markings, name: session.name, drawn, looks };
    const first = redactionSummary(input, box);
    const scan = first.forbidden.length > 0 ? await redactionScan(session.bytes, { redacted: first.marked, texts: first.forbidden }) : { ok: true as const, hits: [] };
    if (!scan.ok) {
      session.setRedact({ check: { marks, summary: null, rasters: [], refused: scan.reason } });
      return;
    }
    const summary = redactionSummary({ ...input, scan: scan.hits }, box);
    const rasters = summary.pages.map((page) => {
      const g = facts.facts.pages[page - 1]?.geometry;
      const v = g ? viewTransform(g.box, g.rotate) : { width: 595, height: 842 };
      const r = rasterFor(v.width, v.height);
      return { page, dpi: r.dpi, capped: r.capped };
    });
    session.setRedact({ check: { marks, summary, rasters, refused: null } });
  } catch (e) {
    session.setRedact({ check: { marks, summary: null, rasters: [], refused: e instanceof Error ? e.message : String(e) } });
  } finally {
    session.setRedact({ reading: false });
  }
  if (render) await drawResults(session, render);
}

/** The bars of a planned page as text (a picture is drawn anew when they change). */
const barsKey = (bars: readonly PageRect[]): string => bars.map((b) => [b.x0, b.y0, b.x1, b.y1].map((x) => Math.round(x * 100) / 100).join(',')).join(';');

/**
 * The pages as they will be written, for the summary read and the planner's choices now (`redactionPlan`): a page she
 * took over counts as looked at only when she confirmed the picture shown now (its key); each page's pixel proof is the
 * one of its picture drawn now with its bars. `null` without a summary.
 */
export function planNow(session: PlanSession): PlannedPicture[] | null {
  const view = session.get().redact;
  const summary = view.check?.summary;
  if (!view.check || !summary) return null;
  const marks = view.check.marks;
  const keep = view.keep;
  const seen = seenOnScans(view);
  const bare = redactionPlan(summary, marks, keep, undefined, undefined, undefined, seen);
  const picture = (page: number) => {
    const p = bare.find((x) => x.page === page);
    return p ? resultOf(view.results.images, p) : null;
  };
  return redactionPlan(
    summary,
    marks,
    keep,
    (page) => {
      const p = picture(page);
      return !!p && view.looked[page] === p.key;
    },
    (page) => picture(page)?.proof,
    // PW15: with the host's recognition, a redacted text it read in the picture outside the bars
    (page) => {
      const p = picture(page);
      return !!p && (view.read?.byKey[p.key]?.leaks.length ?? 0) > 0;
    },
    seen,
  );
}

/**
 * The pages she still has to look at and decide on before saving (`uncheckedOpen`), but a scan on which the host's
 * recognition read a term: that page is not kept anyway (`seenOnScans`).
 */
export const stillToLook = (view: RedactView, summary: RedactionSummary): number[] => uncheckedOpen(summary, view.keep).filter((page) => (view.read?.untouched?.[page]?.length ?? 0) === 0);

/** With the host's recognition: the terms it read in the image of a scanned page the summary keeps (that page then goes whole). */
const seenOnScans =
  (view: RedactView) =>
  (page: number): readonly string[] | null =>
    view.read?.untouched?.[page] ?? null;

/** The result picture of a planned page, when one is drawn with its bars now. */
export const resultOf = (images: readonly RedactResult[], p: PlannedPicture): RedactResult | null => images.find((r) => r.page === p.page && r.bars === barsKey(p.bars)) ?? null;

/** Open bytes with the view's pdf.js; `close` throws the document away. */
async function openCopy(bytes: Uint8Array) {
  const doc = await openPdf(bytes);
  return { doc: doc as never, close: async () => void (await (doc as { destroy?: () => Promise<void> }).destroy?.()) };
}

/**
 * Draw the result pictures of the plan as the summary makes it (without the proofs: `redactionPlan`), each page not
 * blackened as a whole with its bars, and prove each (`provePictures`: drawn twice, every pixel of the hits' text under
 * a bar, bars grown where glyphs stand beyond; a page whose proof fails is blackened as a whole by `planNow`'s plan
 * unless she takes it over). Kept in `redact.results` and shown — the JPEGs saving writes. A picture already drawn with
 * the same bars is kept. Stops when the summary changes.
 */
export async function drawResults(session: PlanSession, render: RedactionRenderer): Promise<void> {
  await drawPictures(session, render);
  await readWithRecognition(session, render);
}

/** The pictures of `drawResults`, drawn and proven. */
async function drawPictures(session: PlanSession, render: RedactionRenderer): Promise<void> {
  const check = session.get().redact.check;
  const doc = session.get().doc;
  const summary = check?.summary;
  if (!check || !summary || !doc) return;
  const plan = redactionPlan(summary, check.marks, session.get().redact.keep, undefined, undefined, undefined, seenOnScans(session.get().redact));
  const have = session.get().redact.results.images;
  const todo = plan.filter((p) => !p.whole && !resultOf(have, p));
  const kept = have.filter((r) => plan.some((p) => !p.whole && p.page === r.page && r.bars === barsKey(p.bars)));
  if (todo.length === 0) {
    session.setRedact({ results: { images: kept, drawing: null, failed: null } });
    return;
  }
  session.setRedact({ results: { images: kept, drawing: { done: 0, of: todo.length }, failed: null } });
  const texts = await session.allPageTexts();
  const r = await provePictures({
    source: session.bytes,
    doc,
    open: openCopy,
    pages: todo.map((p) => ({ page: p.page, bars: p.bars, own: p.own, items: texts.find((t) => t.page === p.page)?.items ?? [], hits: p.hits, scanLayer: p.scan === 'textschicht' })),
    texts: summary.forbidden,
    render,
    step: (done, of) => {
      if (session.get().redact.check === check) session.setRedact({ results: { images: kept, drawing: { done, of }, failed: null } });
    },
  }).catch(() => ({ ok: false as const, why: 'ohne-seite' as const, page: todo[0]?.page ?? 1 }));
  if (session.get().redact.check !== check) return;
  if (!r.ok) {
    session.setRedact({ results: { images: kept, drawing: null, failed: { why: r.why, page: r.page } } });
    return;
  }
  const images = [...kept, ...r.pictures.map((pic) => ({ page: pic.page, jpeg: pic.jpeg, key: imageKey(pic.jpeg), bars: barsKey(todo.find((p) => p.page === pic.page)?.bars ?? []), proof: pic.proof }))];
  session.setRedact({ results: { images: images.sort((a, b) => a.page - b.page), drawing: null, failed: null } });
}

/**
 * The self-check with the host's text recognition (PW15; without it nothing happens): every result picture drawn now is
 * decoded and read, and the redacted texts of the summary (`forbidden`) are looked for in its words with the redaction's
 * matcher (`recognisedLeaks`); one found outside the bars makes the page go the way of a hit not covered (`planNow` →
 * `redactionPlan`'s `erkannt`: blackened as a whole, or her own areas and the picture looked at). For a term, every
 * scanned page left as it is (`RedactionSummary.scans`: without text, or with an invisible text layer) is drawn and
 * read too; a term read there makes that page go whole, or her own areas looked at (`redactionPlan`'s `seenOnScan`).
 * A picture already read for the same texts is not read again. What it read goes into `redact.read`.
 */
export async function readWithRecognition(session: PlanSession, render: RedactionRenderer): Promise<void> {
  const cap = session.recognitionCapability();
  const view = session.get().redact;
  const check = view.check;
  const summary = check?.summary;
  const doc = session.get().doc as PDFDocumentProxy | null;
  if (!cap || !check || !summary || !doc || !render.decode || cap.unavailable() !== null) return;
  const textsKey = summary.forbidden.join('\u0000');
  const prior = view.read && view.read.texts === textsKey ? view.read : null;
  const byKey: Record<string, { page: number; leaks: readonly string[] }> = { ...(prior?.byKey ?? {}) };
  let untouched = prior?.untouched ?? null;
  let failed: string | null = null;
  const still = () => session.get().redact.check === check;
  const save = (reading: boolean) => {
    if (still()) session.setRedact({ read: { texts: textsKey, byKey: { ...byKey }, untouched, reading, failed } });
  };
  save(true);
  /** One picture read: its words in page units through the page's view at the picture's size. */
  const readPicture = async (page: number, px: { data: Uint8ClampedArray; width: number; height: number }) => {
    const p = await doc.getPage(page);
    const one = p.getViewport({ scale: 1 });
    const scale = px.width / Math.max(1, one.width);
    const reading = await cap.read(px);
    return recognisedPage(page, reading, p.getViewport({ scale }).transform, scale * 72, cap.engine, today());
  };
  try {
    const bare = redactionPlan(summary, check.marks, view.keep, () => false, (page) => view.results.images.find((r) => r.page === page)?.proof);
    for (const r of view.results.images) {
      if (byKey[r.key]) continue;
      const px = await render.decode(r.jpeg);
      if (!still()) return;
      if (typeof px === 'string') {
        failed = px;
        break;
      }
      const rp = await readPicture(r.page, px);
      if (!still()) return;
      const planned = bare.find((p) => p.page === r.page);
      const bars = planned ? [...planned.bars, ...planned.grown] : [];
      byKey[r.key] = { page: r.page, leaks: [...new Set(recognisedLeaks(rp?.woerter ?? [], summary.forbidden, bars).map((l) => l.text))] };
      save(true);
    }
    // a term on a scanned page left as it is — a plain scan, or a scan whose invisible text layer the tool reads (its
    // image is what the reader sees, fifth review): that page's own picture, read
    if (!failed && untouched === null && summary.terms.length > 0) {
      const redacted = new Set(redactedPagesOf(summary, view.keep));
      const scans = summary.scans.map((x) => x.page).filter((p) => !redacted.has(p));
      const pictures = session.hostPictures() ?? canvasPictures(document);
      const found: Record<number, readonly string[]> = {};
      for (const page of scans) {
        const pic = await pictures.picture(doc, page);
        if (!still()) return;
        if (typeof pic === 'string') {
          failed = pic;
          break;
        }
        const reading = await cap.read(pic);
        const rp = recognisedPage(page, reading, pic.transform, pic.dpi, cap.engine, today());
        const terms = [...new Set(recognisedLeaks(rp?.woerter ?? [], summary.terms).map((l) => l.text))];
        if (terms.length > 0) found[page] = terms;
      }
      if (!failed) untouched = found;
    }
  } catch (e) {
    failed = e instanceof Error ? e.message : String(e);
  }
  save(false);
}

/** The words of saving (the layout's `texts.planviewer.redact`). */
export interface RedactionWords {
  /** The marks changed since the summary was read. */
  stale: string;
  noCanvas: string;
  noPage: (page: number) => string;
  failed: (reason: string) => string;
  refused: (findings: readonly string[]) => string;
  written: (name: string, file: boolean) => string;
  /** `singly`: terms of several words whose words still stand singly on pages, as the planner said (not the term meant). */
  checked: (terms: number, singly?: readonly { term: string; pages: readonly number[] }[]) => string;
  /** Pages on which the words of a term stand singly and the planner has not said yet whether the term is meant. */
  splitOpen: (pages: readonly { term: string; page: number }[]) => string;
  /** The written file has the words of a term singly on a page the planner was never asked about. */
  splitNotAsked: (term: string, page: number) => string;
  /** Pages whose pixel proof is missing (should not happen: drawing ran). */
  unproven: (pages: readonly number[]) => string;
  dropped: (d: RedactedMarkings['dropped']) => string;
  links: (kept: number) => string;
  /** Texts of areas kept knowingly on pages not redacted: they are still in the file there. */
  keptElsewhere: (kept: readonly { text: string; page: number }[]) => string;
  /** What left the pages kept unchanged: attachments (their names), media, actions. */
  removedFromKept: (attachments: readonly string[], media: number, actions: number) => string;
  /** The new file has a neutral name, because the open PDF's name held a redacted text. */
  neutralName: (name: string) => string;
  /** Pages taken over with own areas whose result picture the planner has not confirmed yet. */
  lookFirst: (pages: readonly number[]) => string;
  /** The result pictures are not drawn yet. */
  resultsDrawing: (done: number, of: number) => string;
  /** Pages blackened as a whole. */
  wholeWritten: (pages: readonly number[]) => string;
  /** PW15, only with the host's text recognition: the result pictures are still being read. */
  recognitionReading?: string;
  /** PW15: the pictures were read by the text recognition (how many), or could not be read (why); it can miss text. */
  recognitionRead?: (pictures: number, scans: boolean, failed: string | null) => string;
  /** Pages she looks at herself (scans, unreadable characters) still undecided: not saved. */
  uncheckedOpen: (pages: readonly number[]) => string;
  /** What the tool read of the scans and what was decided for each page she looked at (`read`: the scans read by the recognition). */
  scansSaid: (p: { looked: readonly number[]; whole: readonly number[]; areas: readonly number[]; read: readonly number[] | null }) => string;
}

/**
 * What the words after saving say of the scanned pages and the pages with unreadable characters (fifth review), as the
 * plan wrote them: looked at by her, her own areas, blackened as a whole; `read`: the scans read by the host's
 * recognition. `null` when the document has none.
 */
export function scansDecided(summary: RedactionSummary, plan: readonly PlannedPicture[], keep: Readonly<Record<string, boolean>>, read: readonly number[] | null): { looked: number[]; whole: number[]; areas: number[]; read: number[] | null } | null {
  const pages = [...new Set([...summary.scans.map((x) => x.page), ...summary.unchecked.map((u) => u.page)])].sort((a, b) => a - b);
  if (pages.length === 0) return null;
  const out = { looked: [] as number[], whole: [] as number[], areas: [] as number[], read: read ? [...read] : null };
  for (const page of pages) {
    const p = plan.find((x) => x.page === page);
    const u = summary.unchecked.find((x) => x.page === page);
    if (p?.whole) out.whole.push(page);
    else if (p && p.own.length > 0) out.areas.push(page);
    else if (u && uncheckedState(u, keep) === 'angesehen') out.looked.push(page);
  }
  return out;
}

const hasAnything = (s: MarkingState): boolean =>
  s.markups.length + s.comments.length + s.calibrations.size + (s.regions?.length ?? 0) + (s.comparisons?.length ?? 0) + (s.columns?.length ?? 0) + (s.pageNames?.length ?? 0) + (s.nameFields ? 1 : 0) > 0;

/**
 * Write, check and hand out the redacted PDF for the summary read (`prepareRedaction`), the planner's choices in it and
 * the result pictures drawn and shown (`drawResults`: exactly those are written, none drawn anew), followed by its
 * marking file (`redactedMarkings`: what quotes, stands under or names a redacted text left out) when it has anything.
 * Nothing is written while a hit is uncovered (`uncoveredHits`: a page taken over whose picture was not confirmed), a
 * picture page with a text hit lacks its pixel proof (`unprovenPages`), or a page on which the words of a term stand
 * singly is still open (`splitState`); the writer asks the first two again with the plan. After the self-check, the
 * written file is read for the words of each term of several words standing singly on a page kept as it is: on a page
 * the planner waved through it is said, on any other it refuses. The open PDF and its markings stay as they are. What to
 * say: written and checked, or why not — then nothing was handed out.
 */
export async function redactAndSave(session: PlanSession, words: RedactionWords): Promise<{ ok: boolean; text: string }> {
  const view = session.get().redact;
  const check = view.check;
  const doc = session.get().doc;
  const summary = check?.summary;
  const plan = planNow(session);
  if (!redactionReleased()) return { ok: false, text: words.stale };
  if (!check || !summary || !plan || check.refused || check.marks !== session.redactions || !doc) return { ok: false, text: check?.refused ? words.failed(check.refused) : words.stale };
  const open = uncoveredHits(plan);
  if (open.length > 0) return { ok: false, text: words.lookFirst([...new Set(open.map((h) => h.page))]) };
  const failed = view.results.failed;
  if (failed) return { ok: false, text: failed.why === 'ohne-leinwand' ? words.noCanvas : words.noPage(failed.page) };
  const images: { page: number; jpeg: Uint8Array }[] = [];
  for (const p of plan) {
    if (p.whole) continue;
    const pic = resultOf(view.results.images, p);
    if (!pic) return { ok: false, text: words.resultsDrawing(view.results.drawing?.done ?? 0, view.results.drawing?.of ?? plan.filter((x) => !x.whole).length) };
    images.push({ page: p.page, jpeg: pic.jpeg });
  }
  const unproven = unprovenPages(plan);
  if (unproven.length > 0) return { ok: false, text: words.unproven(unproven) };
  const splitOpen = summary.split.filter((sp) => splitState(sp, view.waved) === 'offen');
  if (splitOpen.length > 0) return { ok: false, text: words.splitOpen(splitOpen) };
  // the scanned pages and the pages with unreadable characters she looks at herself: each decided (fifth review)
  const notLooked = stillToLook(view, summary);
  if (notLooked.length > 0) return { ok: false, text: words.uncheckedOpen(notLooked) };
  // PW15: with the host's text recognition, every picture written must have been read, and a page whose picture shows
  // a redacted text outside the bars is written only as her own areas she looked at (a term read on a scan left as it
  // is makes that page go whole: `planNow`)
  const recognition = session.recognitionCapability();
  const ocr = view.read && view.read.texts === summary.forbidden.join('\u0000') ? view.read : null;
  if (recognition && recognition.unavailable() === null) {
    const unread = (i: { page: number }) => {
      const p = plan.find((x) => x.page === i.page);
      const pic = p ? resultOf(view.results.images, p) : null;
      return !pic || !ocr?.byKey[pic.key];
    };
    if (!ocr || ocr.reading || (!ocr.failed && images.some(unread))) return { ok: false, text: words.recognitionReading ?? words.stale };
    const unlooked = recognisedUnlooked(plan);
    if (unlooked.length > 0) return { ok: false, text: words.lookFirst(unlooked) };
  }
  const pages = plan.map((p) => p.page);
  const keptElsewhere = keptElsewhereOf(summary, view.keep);
  session.setRedact({ writing: { done: 0, of: pages.length }, said: null });
  try {
    const pdf = await import('@lv-studio/pdf-aendern');
    session.setRedact({ writing: { done: pages.length, of: pages.length } });
    const dropped = (kind: string) => summary.choices.filter((c) => c.kind === kind && choiceDropped(c, view.keep)).map((c) => Number(c.key.slice(c.key.indexOf(':') + 1)));
    const r = await pdf.writeRedacted(session.bytes, { images, dropOutline: dropped('lesezeichen'), dropLabels: dropped('seitenname'), clearInfo: view.clearInfo, terms: summary.forbidden, keep: keptElsewhere, plan });
    if (!r.ok) return { ok: false, text: words.failed(r.reason) };
    // the self-check: pdf.js reads the new file back, then its text, structure and bytes are checked
    const back = await openPdf(r.bytes);
    let read: Awaited<ReturnType<typeof pdf.readBackWith>>;
    try {
      read = await pdf.readBackWith(back as never);
    } finally {
      void (back as { destroy?: () => Promise<void> }).destroy?.();
    }
    const verdict = await pdf.verifyRedacted(r.bytes, { pages: session.get().pages, redacted: pages, terms: summary.terms, areaTexts: summary.areaTexts, infoCleared: view.clearInfo, kept: keptElsewhere }, read);
    if (!verdict.ok) return { ok: false, text: words.refused(verdict.findings) };
    // the words of a term standing singly on a page of the written file: said where she waved it through, refused elsewhere
    const singly: { term: string; pages: number[] }[] = [];
    for (const term of summary.terms) {
      const on = read.pages.flatMap((p, i) => (wordsSingly(`${p.text} ${p.drawn.content}`, term) ? [i + 1] : []));
      const asked = on.filter((page) => summary.split.some((sp) => sp.page === page && sp.term === term && splitState(sp, view.waved) === 'nicht-gemeint'));
      const notAsked = on.find((page) => !asked.includes(page));
      if (notAsked !== undefined) return { ok: false, text: words.splitNotAsked(term, notAsked) };
      if (asked.length > 0) singly.push({ term, pages: asked });
    }
    const name = summary.outName.name;
    const marked = redactedMarkings(session.markings, check.marks, dropped('name'), { areaTexts: summary.areaTexts, keep: view.keep });
    download(name, r.bytes, 'application/pdf');
    const withFile = hasAnything(marked.state);
    if (withFile) download(markingFileName(name), writeMarkingFile({ pdf: { name, pages: r.report.pages }, state: marked.state }), 'application/json');
    const gone = r.report.untouchedRemoved;
    // the scanned pages: what the tool read there, and what was decided for each
    const readScans = recognition && ocr && !ocr.failed && ocr.untouched !== null ? summary.scans.map((x) => x.page).filter((p) => !plan.some((q) => q.page === p)) : null;
    const scans = scansDecided(summary, plan, view.keep, readScans);
    const text = [
      words.written(name, withFile),
      summary.outName.holds ? words.neutralName(name) : '',
      words.wholeWritten(r.report.wholePages),
      words.checked(summary.terms.length, singly),
      scans ? words.scansSaid(scans) : '',
      // PW15: one sentence that the pictures were read by the text recognition, which can miss text
      recognition && ocr && words.recognitionRead ? words.recognitionRead(Object.keys(ocr.byKey).length, summary.terms.length > 0 && ocr.untouched !== null, ocr.failed) : '',
      words.keptElsewhere(r.report.keptElsewhere),
      words.removedFromKept(gone.attachments, gone.media, gone.actions),
      words.dropped(marked.dropped),
      words.links(r.report.links.kept),
    ]
      .filter((x) => x !== '')
      .join(' ');
    return { ok: true, text };
  } catch (e) {
    return { ok: false, text: words.failed(e instanceof Error ? e.message : String(e)) };
  } finally {
    session.setRedact({ writing: null });
  }
}
