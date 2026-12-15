/**
 * Saving and loading the marking file of a session (`@lv-studio/plaene`'s `marking-file.ts`: the
 * markings, the calibrations and the text comments), and the way to others: a new PDF with the markings as
 * annotations (`savePdfWithMarkings`). One way for the standalone tool and for LV-Studio. Saving hands the file to the browser as a download beside
 * the PDF's name; loading reads a chosen file, refuses what it cannot read with the reader's sentence,
 * and asks before it replaces markings or comments — in words when the file belongs to another PDF.
 */
import type { PagePlanReport } from '@lv-studio/pdf-aendern';
import {
  editedPdfName,
  extractedPdfName,
  extractPages,
  type LeftOut,
  type MarkingState,
  markingFileMismatch,
  markingFileName,
  namedPlan,
  type PagePlan,
  partPdfName,
  pdfAnnotationDrafts,
  planMarkings,
  positionOf,
  readMarkingFile,
  splitAt,
  splitEvery,
  withoutRecognised,
  writeMarkingFile,
} from '@lv-studio/plaene';
import { download } from '../../controls/download.js';
import { type PlanSession, today } from './session.js';

/** The words these two steps say (the layout's `texts.planviewer`). */
export interface MarkingFileWords {
  saved: (name: string) => string;
  loaded: (markings: number, comments: number) => string;
  loadRefused: (reason: string) => string;
  loadOther: (lines: string) => string;
  loadReplace: (markings: number, comments: number) => string;
}

/**
 * Save the session's markings as a file; the message to show. The recognised text of scans (PW15) goes with them unless
 * the planner switched „Erkannten Text in der Markierungsdatei speichern“ off.
 */
export function saveMarkings(session: PlanSession, words: MarkingFileWords): string {
  const name = markingFileName(session.name);
  const state = session.get().recognition.keepInFile ? session.markings : withoutRecognised(session.markings, null);
  const text = writeMarkingFile({ pdf: { name: session.name, pages: session.get().pages }, state });
  download(name, text, 'application/json');
  session.saved();
  return words.saved(name);
}

/**
 * Load a marking file into the session. `ask` asks a yes/no question (the browser's dialog in the
 * tools); without a yes nothing changes. The message to show, or `null` when the person said no.
 */
export function loadMarkings(session: PlanSession, text: string, words: MarkingFileWords, ask: (question: string) => boolean): string | null {
  const r = readMarkingFile(text);
  if (!r.ok) return words.loadRefused(r.reason);
  const other = markingFileMismatch(r.file, session.name, session.get().pages || r.file.pdf.pages);
  const markings = session.markings.markups.length;
  const comments = session.markings.comments.length;
  if (other.length > 0 && !ask(words.loadOther(other.join('\n')))) return null;
  if (other.length === 0 && markings + comments > 0 && !ask(words.loadReplace(markings, comments))) return null;
  session.replace(r.file.state);
  return words.loaded(r.file.state.markups.length, r.file.state.comments.length);
}

/** The words of „Als PDF mit Markierungen speichern“ (the layout's `texts.planviewer.pdfOut`). */
export interface PdfOutWords {
  nothing: string;
  written: (name: string, markings: number, comments: number, burnt: boolean) => string;
  skipped: (n: number, reasons: string) => string;
  failed: (reason: string) => string;
}

/** The proposed name of the new PDF: „Grundriss EG_markiert.pdf“, burnt in „Grundriss EG_markiert_fest.pdf“. */
export const pdfOutName = (pdfName: string, burnt: boolean): string => `${pdfName.replace(/\.pdf$/i, '')}_markiert${burnt ? '_fest' : ''}.pdf`;

/**
 * „Als PDF mit Markierungen speichern“ (PW8): the session's markings and comments as annotations (`pdfAnnotationDrafts`
 * in plaene) written into a **new** PDF by `@lv-studio/pdf-aendern` (loaded on first use), handed to the browser as a
 * download under the proposed name. The PDF the session shows is never changed; the marking file stays the tool's
 * own format and is not touched (the markings count as unsaved as before). `burnIn`: drawn into the pages instead of
 * annotations. The author is the person's initials, the day today. The message to show.
 */
export async function savePdfWithMarkings(session: PlanSession, words: PdfOutWords, burnIn: boolean): Promise<string> {
  const out = pdfAnnotationDrafts(session.markings, { author: session.initials(), day: today() });
  if (out.drafts.length === 0) return words.nothing;
  session.set({ writingPdf: true });
  try {
    const { writeAnnotations } = await import('@lv-studio/pdf-aendern');
    const r = await writeAnnotations(session.bytes, out.drafts, { flatten: burnIn });
    if (!r.ok) return words.failed(r.reason);
    const name = pdfOutName(session.name, burnIn);
    download(name, r.bytes, 'application/pdf');
    const said = words.written(name, out.markings, out.comments, burnIn);
    return r.skipped.length > 0 ? `${said} ${words.skipped(r.skipped.length, [...new Set(r.skipped.map((s) => s.reason))].join(' '))}` : said;
  } catch (e) {
    return words.failed(e instanceof Error ? e.message : String(e));
  } finally {
    session.set({ writingPdf: false });
  }
}

/* ---------- „Seiten“ (PW10): new PDFs from the working copy ---------- */

/** The words of the page editing's writing (the layout's `texts.planviewer.pagesEdit`). */
export interface PagesOutWords {
  written: (names: readonly string[], pages: number, markingFile: boolean) => string;
  report: (r: PagePlanReport) => string;
  leftOut: (l: LeftOut) => string;
  withoutMarkings: (names: readonly string[]) => string;
  failed: (reason: string) => string;
  noPages: string;
}

/** One new PDF written: its name, bytes and marking state (renumbered), and what to say about it. */
export interface PagesWritten {
  name: string;
  bytes: Uint8Array;
  markings: MarkingState;
}

const hasMarkings = (s: MarkingState): boolean =>
  s.markups.length + s.comments.length + s.calibrations.size + (s.regions?.length ?? 0) + (s.comparisons?.length ?? 0) + (s.columns?.length ?? 0) + (s.pageNames?.length ?? 0) + (s.nameFields ? 1 : 0) > 0;

/**
 * Write each part (a plan of pages and its proposed name) as a new PDF with `@lv-studio/pdf-aendern` (loaded on first
 * use; each page named by its document's page names, PW11, so they become the bookmarks and page labels) and hand it
 * to the browser, one download after the other, each followed by its marking file (version 4,
 * `<name>.markierungen.json`) when it has anything; the open PDFs are never changed. The message to show and what
 * was written (empty when writing failed: nothing is handed out then).
 */
export async function writePageParts(session: PlanSession, parts: readonly { plan: PagePlan; name: string }[], words: PagesOutWords): Promise<{ said: string; written: PagesWritten[] }> {
  if (parts.length === 0 || parts.some((p) => p.plan.length === 0)) return { said: words.noPages, written: [] };
  session.set({ writingPages: true });
  try {
    const { writePagePlan } = await import('@lv-studio/pdf-aendern');
    const docs = [...new Set(parts.flatMap((p) => p.plan.map((x) => x.doc)))];
    const sources = docs.map((id) => {
      const s = session.sourceSession(id);
      return { id, name: s?.name ?? id, bytes: s?.bytes ?? new Uint8Array() };
    });
    const results: { part: (typeof parts)[number]; bytes: Uint8Array; report: PagePlanReport; marked: ReturnType<typeof planMarkings> }[] = [];
    // all parts are written before any is handed out: a failure hands out nothing
    for (const part of parts) {
      // each page with its name (PW11), from its own document: bookmarks and page labels of the new PDF
      const r = await writePagePlan(sources, namedPlan(part.plan, session.planSources(part.plan)));
      if (!r.ok) return { said: words.failed(r.reason), written: [] };
      results.push({ part, bytes: r.bytes, report: r.report, marked: planMarkings(part.plan, session.planSources(part.plan), part.name) });
    }
    let withFile = false;
    for (const { part, bytes, marked } of results) {
      download(part.name, bytes, 'application/pdf');
      if (hasMarkings(marked.state)) {
        withFile = true;
        download(markingFileName(part.name), writeMarkingFile({ pdf: { name: part.name, pages: part.plan.length }, state: marked.state }), 'application/json');
      }
    }
    const pages = parts.reduce((n, p) => n + p.plan.length, 0);
    // what the outline, labels and links did, and what the markings left behind, summed over the parts
    const sum = results.reduce<PagePlanReport>(
      (a, { report: b }) => ({
        pages: a.pages + b.pages,
        outline: { inSources: Math.max(a.outline.inSources, b.outline.inSources), kept: a.outline.kept + b.outline.kept, pageGone: 0, noPage: Math.max(a.outline.noPage, b.outline.noPage), fromNames: a.outline.fromNames + b.outline.fromNames },
        labels: { sourcesWithLabels: Math.max(a.labels.sourcesWithLabels, b.labels.sourcesWithLabels), written: a.labels.written || b.labels.written },
        links: { kept: a.links.kept + b.links.kept, pageGone: a.links.pageGone + b.links.pageGone, notFollowed: a.links.notFollowed + b.links.notFollowed },
        formWidgets: a.formWidgets + b.formWidgets,
      }),
      { pages: 0, outline: { inSources: 0, kept: 0, pageGone: 0, noPage: 0, fromNames: 0 }, labels: { sourcesWithLabels: 0, written: false }, links: { kept: 0, pageGone: 0, notFollowed: 0 }, formWidgets: 0 },
    );
    // an item whose page is in no part is gone; with one part that is the writer's own count
    sum.outline.pageGone = results.length === 1 ? (results[0]?.report.outline.pageGone ?? 0) : Math.max(0, sum.outline.inSources - sum.outline.noPage - sum.outline.kept);
    const leftOut = results.length === 1 ? (results[0]?.marked.leftOut ?? null) : null;
    const without = [...new Set(results.flatMap((r) => r.marked.withoutMarkings))];
    const said = [
      words.written(
        parts.map((p) => p.name),
        pages,
        withFile,
      ),
      words.report(sum),
      leftOut ? words.leftOut(leftOut) : '',
      without.length > 0 ? words.withoutMarkings(without) : '',
    ]
      .filter((x) => x !== '')
      .join(' ');
    return { said, written: results.map((r) => ({ name: r.part.name, bytes: r.bytes, markings: r.marked.state })) };
  } catch (e) {
    return { said: words.failed(e instanceof Error ? e.message : String(e)), written: [] };
  } finally {
    session.set({ writingPages: false });
  }
}

/** „Speichern als …“: the whole working copy as a new PDF under the proposed name; the session remembers it as written. */
export async function savePagesAs(session: PlanSession, words: PagesOutWords): Promise<{ said: string; written: PagesWritten | null }> {
  const plan = session.pagePlan;
  const name = editedPdfName(session.name);
  const r = await writePageParts(session, [{ plan, name }], words);
  const written = r.written[0] ?? null;
  if (written) session.set({ pagesSaved: { plan, name } });
  return { said: r.said, written };
}

/** „Herausnehmen …“: the chosen pages as a new PDF; the working copy stays as it is. */
export async function extractChosenPages(session: PlanSession, words: PagesOutWords): Promise<string> {
  const sel = session.get().pageSelection;
  const r = await writePageParts(session, [{ plan: extractPages(session.pagePlan, sel), name: extractedPdfName(session.name, sel) }], words);
  return r.said;
}

/** „Teilen …“ every `n` pages: one new PDF per part („…_Teil_1.pdf“). */
export async function splitPagesEvery(session: PlanSession, n: number, words: PagesOutWords): Promise<string> {
  const parts = splitEvery(session.pagePlan, n).map((plan, i) => ({ plan, name: partPdfName(session.name, i + 1) }));
  return (await writePageParts(session, parts, words)).said;
}

/**
 * Where the working copy is cut at the PDF's own top-level bookmarks: each bookmark's page (its first place in the
 * working copy) starts a part named by its title; pages before the first bookmark are a part of their own. Bookmarks
 * whose page is not in the working copy are left out.
 */
export async function bookmarkCuts(session: PlanSession): Promise<{ at: number; title: string }[]> {
  const plan = session.pagePlan;
  const cuts: { at: number; title: string }[] = [];
  for (const b of session.get().bookmarks ?? []) {
    const page = await session.bookmarkPage(b);
    const at = page === null ? -1 : positionOf(plan, session.id, page);
    if (at >= 0 && !cuts.some((c) => c.at === at)) cuts.push({ at, title: b.title });
  }
  return cuts.sort((a, b) => a.at - b.at);
}

/** „Teilen …“ at the bookmarks: one new PDF per part, named by its bookmark („…_2_Schnitte.pdf“). */
export async function splitPagesAtBookmarks(session: PlanSession, cuts: readonly { at: number; title: string }[], words: PagesOutWords): Promise<string> {
  const plan = session.pagePlan;
  const parts = splitAt(
    plan,
    cuts.map((c) => c.at),
  );
  // the parts start at 0 and at each cut after it; a part starting at a cut carries its title
  let start = 0;
  const named = parts.map((p, i) => {
    const title = cuts.find((c) => c.at === start)?.title;
    start += p.length;
    return { plan: p, name: partPdfName(session.name, i + 1, title) };
  });
  return (await writePageParts(session, named, words)).said;
}
