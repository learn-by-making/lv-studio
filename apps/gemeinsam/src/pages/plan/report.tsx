/**
 * „Bericht (PDF)“ (PW9), in the export bars of „Markierungen“ (view „Liste“) and „Kommentare“ of both hosts: what the
 * list shows (its filter holds, and the report's head says so) as a new PDF, one block per entry with a picture of its
 * place, for markings the sums per Betreff at the end. The report itself is pure (`markingReport`,
 * `commentReport` in plaene, written with `@lv-studio/pdf`); here the pictures are drawn and the file handed out.
 *
 * - **The pictures**: a copy of the PDF with the report's markings or comments burnt in (`pdfAnnotationDrafts` →
 *   `@lv-studio/pdf-aendern`, loaded on first use, as „fest eingebrannt“), opened with pdf.js; one piece of a page per
 *   entry, one after the other (`cropPicture`), the progress in words, „Abbrechen“ between two pictures. Where the
 *   copy cannot be written, the pictures show the page without the markings and the head says so; where no picture
 *   can be drawn at all (no canvas), the report is written without pictures and its head says why.
 * - **The day** is today's, handed to the report (never read inside it). The PDF the session shows, the marking file
 *   and the list stay as they are; the report is a new file under a proposed name.
 * - The PDF's own annotations („aus der PDF“) are not in the report until taken over: they are not the list's entries.
 *
 * A shared part: no class, no colour, no word of its own (`texts.planviewer.report`).
 */
import {
  commentBounds,
  commentFilterWords,
  commentReport,
  filteredComments,
  markingFilterWords,
  markingReport,
  markupBounds,
  markupRows,
  ownAnnotationId,
  type PageRect,
  pdfAnnotationDrafts,
  type ReportPicture,
  reportFileName,
} from '@lv-studio/plaene';
import { useEffect, useRef, useState } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { download } from '../../controls/download.js';
import { Button } from '../../controls/kit.js';
import { openPdf } from '../../pdf-display.js';
import { type CropFailure, cropPicture } from './report-crops.js';
import { type PlanSession, passesFilter, today, usePlan } from './session.js';

export type ReportKind = 'markierungen' | 'kommentare';

/** The words of „Bericht (PDF)“ (the layout's `texts.planviewer.report`). */
export interface ReportWords {
  nothing: string;
  cancelled: string;
  written: (name: string, entries: number, pages: number) => string;
  failed: (reason: string) => string;
  noPictures: (reason: string) => string;
  somePictures: (n: number) => string;
  unmarked: (reason: string) => string;
  noCanvas: string;
  noPage: string;
  notOpened: (reason: string) => string;
}

export interface ReportRun {
  /** The document the pictures' canvases are made in (never shown: they are drawn off screen). */
  owner: Document;
  /** Told before each picture: how many are drawn, of how many. */
  progress?: (done: number, total: number) => void;
  /** Asked between two pictures: stop, nothing is handed out. */
  cancelled?: () => boolean;
}

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** One entry of the report: its id, its page and where it stands. */
interface Place {
  id: string;
  page: number;
  bounds: PageRect | null;
}

/**
 * Write the report of what the list of `kind` shows now and hand it to the browser as a download. The message to show:
 * written (name, entries, pages), nothing to report, cancelled, or why it failed.
 */
export async function writePlanReport(session: PlanSession, kind: ReportKind, words: ReportWords, run: ReportRun): Promise<string> {
  const state = session.get();
  const marks = session.markings;
  const day = today();
  let places: Place[];
  let filter: string;
  let rows: ReturnType<typeof markupRows> = [];
  let comments: ReturnType<typeof filteredComments> = [];
  if (kind === 'markierungen') {
    const all = markupRows(marks.markups, marks.calibrations, marks.regions);
    rows = all.filter((z) => passesFilter(z, state.filter));
    filter = markingFilterWords(state.filter.layer, rows.length, all.length);
    const byId = new Map(marks.markups.map((m) => [m.id, m]));
    places = rows.map((z) => {
      const m = byId.get(z.id);
      return { id: z.id, page: z.seite, bounds: m ? markupBounds(m) : null };
    });
  } else {
    comments = filteredComments(marks.comments, state.commentFilter);
    filter = commentFilterWords(state.commentFilter, comments.length, marks.comments.length);
    places = comments.map((c) => ({ id: c.id, page: c.seite, bounds: commentBounds(c) }));
  }
  if (places.length === 0) return words.nothing;
  const stop = () => run.cancelled?.() === true;
  run.progress?.(0, places.length);

  // the pictures: a copy with the report's own entries burnt in, one piece of a page per entry
  const notes: string[] = [];
  const pictures = new Map<string, ReportPicture | null>();
  let failure: CropFailure | null = null;
  let notOpened: string | null = null;
  const ids = new Set(places.map((p) => p.id));
  let bytes = session.bytes;
  const drafts = pdfAnnotationDrafts(marks, { author: session.initials(), day }).drafts.filter((d) => ids.has(ownAnnotationId(d.name) ?? ''));
  if (drafts.length > 0) {
    try {
      const { writeAnnotations } = await import('@lv-studio/pdf-aendern');
      const r = await writeAnnotations(session.bytes, drafts, { flatten: true });
      if (r.ok) bytes = r.bytes;
      else notes.push(words.unmarked(r.reason));
    } catch (e) {
      notes.push(words.unmarked(reason(e)));
    }
  }
  if (stop()) return words.cancelled;
  let doc: Awaited<ReturnType<typeof openPdf>> | null = null;
  try {
    doc = await openPdf(bytes, run.owner);
  } catch (e) {
    notOpened = words.notOpened(reason(e));
  }
  try {
    if (doc) {
      for (const [i, p] of places.entries()) {
        if (stop()) return words.cancelled;
        run.progress?.(i, places.length);
        // no canvas in this window: no use asking for the next picture
        if (failure === 'ohne-leinwand' || !p.bounds) {
          pictures.set(p.id, null);
          continue;
        }
        const picture = await cropPicture(doc, p.page, p.bounds, run.owner);
        if (typeof picture === 'string') {
          failure = picture;
          pictures.set(p.id, null);
        } else pictures.set(p.id, picture);
      }
    }
  } finally {
    void (doc as { destroy?: () => Promise<void> } | null)?.destroy?.();
  }
  if (stop()) return words.cancelled;
  run.progress?.(places.length, places.length);
  const drawn = [...pictures.values()].filter((x) => x !== null).length;
  if (drawn === 0) {
    // the report then has no pictures at all, and its head says why
    notes.length = 0;
    notes.push(words.noPictures(notOpened ?? (failure === 'ohne-seite' ? words.noPage : words.noCanvas)));
  } else if (drawn < places.length) notes.push(words.somePictures(places.length - drawn));

  try {
    const base = { fileName: session.name, day, filter, notes, pictures: drawn > 0 ? pictures : null };
    const r = kind === 'markierungen' ? markingReport({ ...base, rows, columns: marks.columns ?? [] }) : commentReport({ ...base, comments });
    const name = reportFileName(session.name, kind);
    download(name, r.bytes, 'application/pdf');
    return words.written(name, places.length, r.pages);
  } catch (e) {
    return words.failed(reason(e));
  }
}

/** „Bericht (PDF)“ for a window's bar of exports; while it writes, the progress in words and „Abbrechen“. */
export function PlanReport({ session, kind }: { session: PlanSession; kind: ReportKind }) {
  const { texts, services } = useDesign();
  const t = texts.planviewer.report;
  const empty = usePlan(session, (s) => (kind === 'markierungen' ? s.history.present.markups.length : s.history.present.comments.length) === 0) === true;
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const cancel = useRef(false);
  const shown = useRef(true);
  // leaving the window stops a report being written
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
      cancel.current = true;
    };
  }, []);
  const write = (owner: Document) => {
    cancel.current = false;
    setSaid(null);
    setProgress({ done: 0, total: 0 });
    void writePlanReport(session, kind, t, {
      owner,
      progress: (done, total) => {
        if (shown.current) setProgress({ done, total });
      },
      cancelled: () => cancel.current,
    }).then((s) => {
      services.reportMessage(s);
      if (!shown.current) return;
      setProgress(null);
      setSaid(s);
    });
  };
  return (
    <>
      {progress ? (
        <Button small label={t.cancelTip} onClick={() => {
            cancel.current = true;
          }} data={{ 'data-plan-report-cancel': '' }}>
          {t.cancel}
        </Button>
      ) : (
        <Button small disabled={empty} label={t.tip} onClick={() => write(document)} data={{ 'data-plan-report': kind, 'data-tip-anchor': 'bericht' }}>
          {t.button}
        </Button>
      )}
      {progress || said ? (
        <span data-plan-report-said="" role="status" title={progress ? undefined : (said ?? undefined)}>
          {progress ? t.progress(progress.done, progress.total) : said}
        </span>
      ) : null}
    </>
  );
}
