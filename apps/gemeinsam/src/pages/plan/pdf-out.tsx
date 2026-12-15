/**
 * The PDF as the way to others (PW8), in the windows „Kommentare“ and „Markierungen“ of both hosts:
 *
 * - `PlanPdfOut`: „Als PDF mit Markierungen speichern“ with the switch „fest eingebrannt“ — a new PDF under a proposed
 *   name (`savePdfWithMarkings`); the open PDF and the marking file stay as they are.
 * - `PlanForeign`: the PDF's own annotations of the window's kinds („aus der PDF“, read only), each with its author,
 *   page and date, its text and replies, and „Übernehmen“; then, in words, what the tool does not show
 *   („3 weitere Anmerkungen (Link, Widget) werden nicht gezeigt.“). What the tool wrote itself, while its marking is
 *   open, and what was taken over already are not listed again (`foreignToList` in plaene).
 *
 * Shared parts: no class, no colour, no word of their own. A foreign entry wears the comment list's attributes, so the
 * layout draws it as a comment; „aus der PDF · nur lesen“ says in words that it is not the tool's own.
 */
import { FOREIGN_KIND_WORD, type ForeignAnnotation, foreignToList, foreignWindow, germanDate, othersSentence } from '@lv-studio/plaene';
import { useState } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { Bar, Button, Note } from '../../controls/kit.js';
import { Explain } from './explain.js';
import { savePdfWithMarkings } from './file.js';
import { type PlanSession, usePlan } from './session.js';

/** „Als PDF mit Markierungen speichern“ and „fest eingebrannt“, for a window's bar of exports. */
export function PlanPdfOut({ session }: { session: PlanSession }) {
  const { texts, services } = useDesign();
  const t = texts.planviewer.pdfOut;
  const burnIn = usePlan(session, (s) => s.burnIn) === true;
  const writing = usePlan(session, (s) => s.writingPdf) === true;
  const empty = usePlan(session, (s) => s.history.present.markups.length + s.history.present.comments.length === 0) === true;
  const [said, setSaid] = useState<string | null>(null);
  const write = () => {
    void savePdfWithMarkings(session, t, burnIn).then((s) => {
      setSaid(s);
      services.reportMessage(s);
    });
  };
  return (
    <>
      <Button small disabled={empty || writing} label={t.tip} onClick={write} data={{ 'data-plan-pdf-out': '', 'data-tip-anchor': 'pdf-mit-markierungen' }}>
        {writing ? t.writing : t.button}
      </Button>
      <label data-plan-input="">
        <input type="checkbox" checked={burnIn} onChange={(e) => session.set({ burnIn: e.target.checked })} data-plan-burn-in="" />
        <span>{t.burnIn}</span>
      </label>
      {/* what „fest eingebrannt“ means (the maintainer, 14 Dec 2026): the ⓘ beside the option, the tooltip of every explanation */}
      <Explain text={t.burnInTip} data={{ 'data-plan-burn-in-explain': '' }} />
      {said ? (
        <span data-plan-pdf-out-said="" role="status" title={said}>
          {said}
        </span>
      ) : null}
    </>
  );
}

function ForeignItem({ session, f }: { session: PlanSession; f: ForeignAnnotation }) {
  const { texts } = useDesign();
  const t = texts.planviewer.foreign;
  return (
    <li data-plan-comment-item={f.id} data-plan-foreign-item={f.art}>
      <button type="button" data-plan-comment-choose="" aria-pressed={false} title={t.showTip} onClick={() => session.goPage(f.seite)}>
        <span data-plan-comment-head="">
          <b data-plan-comment-title="">{FOREIGN_KIND_WORD[f.art]}</b>
          <span data-plan-comment-status-word="" data-plan-foreign-mark="">
            {t.mark}
          </span>
        </span>
        <span data-plan-comment-body="">{f.inhalt.trim() === '' ? t.noText : f.inhalt}</span>
        <span data-plan-comment-meta="">{t.meta(f.verfasser, f.seite, f.datum ? germanDate(f.datum) : '')}</span>
      </button>
      {f.antworten.length > 0 ? (
        <ul data-plan-replies="" aria-label={texts.planviewer.replies}>
          {f.antworten.map((r) => (
            <li key={r.id} data-plan-reply-item="">
              <span data-plan-reply-text="">{r.text}</span>
              <span data-plan-comment-meta="">{[r.verfasser, r.datum ? germanDate(r.datum) : ''].filter((x) => x !== '').join(' · ')}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <span data-plan-comment-actions="" data-plan-foreign-actions="">
        <Button small label={foreignWindow(f.art) === 'kommentare' ? t.takeOverComment : t.takeOverMarking} onClick={() => session.takeOver(f.id)} data={{ 'data-plan-foreign-take': f.id }}>
          {t.takeOver}
        </Button>
      </span>
    </li>
  );
}

/** The PDF's own annotations of one window's kinds, read only, each to take over. Nothing when the PDF has none. */
export function PlanForeign({ session, window }: { session: PlanSession; window: 'kommentare' | 'markierungen' }) {
  const { texts } = useDesign();
  const t = texts.planviewer.foreign;
  const read = usePlan(session, (s) => s.foreign) ?? null;
  const state = usePlan(session, (s) => s.history.present);
  if (!read || !state) return null;
  const items = foreignToList(read, state, window);
  const others = othersSentence(read);
  if (items.length === 0 && !others) return null;
  return (
    <div data-plan-foreign={window} role="group" aria-label={t.head(items.length)} data-tip-anchor="aus-der-pdf">
      {items.length > 0 ? (
        <>
          <Bar data={{ 'data-plan-foreign-head': '' }}>
            <b>{t.head(items.length)}</b>
          </Bar>
          <ul data-plan-comment-list="" aria-label={t.head(items.length)}>
            {items.map((f) => (
              <ForeignItem key={f.id} session={session} f={f} />
            ))}
          </ul>
        </>
      ) : null}
      {others ? <Note data={{ 'data-plan-foreign-others': '' }}>{others}</Note> : null}
    </div>
  );
}
