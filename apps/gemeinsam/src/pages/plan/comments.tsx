/**
 * The window „Kommentare“ of the comment view (`EigenstaendigPDFKommentar`): the filter Alle · Offen ·
 * Erledigt with its counts, the download of the list (CSV), „Als PDF mit Markierungen speichern“ (PW8,
 * `pdf-out.tsx`) and „Bericht (PDF)“ (PW9, `report.tsx`); then every comment in reading order: its number, title,
 * status word, text, „JA · S. 12 · 08.12.2026“ and its replies beneath it. A click chooses a comment and
 * shows its page; the chosen one can be edited (title, text), set offen or erledigt, deleted, and the
 * field „Antworten …“ at the foot adds a reply to it. Everything goes through the session (one undo
 * history with the markings, counted as unsaved). After them, the PDF's own notes, text marks and free texts
 * („aus der PDF“, read only, each to take over: `PlanForeign`).
 *
 * Without initials (Einstellungen → Benutzerdefiniert) comments are made without them, and the window
 * says once where to enter them; none are ever made up.
 *
 * A shared part: no class, no colour, no word of its own (`texts.planviewer`). The chosen comment is
 * marked by `aria-pressed` and drawn with a ground and a line at its left; the status by its word.
 */
import {
  COMMENT_FILTERS,
  type CommentFilter,
  type CommentStatus,
  commentCounts,
  commentsCsv,
  filteredComments,
  germanDate,
  openShownCount,
  type TextComment,
} from '@lv-studio/plaene';
import { type KeyboardEvent, useState } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { download } from '../../controls/download.js';
import { Bar, Button, Field, Fields, FieldText, Note, Segments } from '../../controls/kit.js';
import { Explain } from './explain.js';
import { PlanForeign, PlanPdfOut } from './pdf-out.js';
import { PlanReport } from './report.js';
import { type PlanSession, usePlan, useInitialsOf } from './session.js';

/** The count in the window's head: „3“, or „2 von 3“ while the filter holds some back. */
export function PlanCommentsCount({ session }: { session: PlanSession }) {
  const { texts } = useDesign();
  const comments = usePlan(session, (s) => s.history.present.comments) ?? [];
  const filter = usePlan(session, (s) => s.commentFilter) ?? 'alle';
  return (
    <span data-plan-comments-count="">
      {texts.planviewer.markingsCount(filteredComments(comments, filter).length, comments.length)}
    </span>
  );
}

/** One comment of the list; the chosen one with its fields. */
function CommentItem({
  session,
  c,
  chosen,
}: {
  session: PlanSession;
  c: TextComment;
  chosen: boolean;
}) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const textHint = c.art === 'text' ? t.freeTextHint : t.commentTextHint;
  return (
    <li
      data-plan-comment-item={c.id}
      data-plan-comment-status={c.status}
      data-plan-selected={chosen ? '' : undefined}
    >
      <button
        type="button"
        data-plan-comment-choose=""
        aria-pressed={chosen}
        onClick={() => session.selectComment(chosen ? null : c.id)}
      >
        <span data-plan-comment-head="">
          <span data-plan-comment-number={c.status} aria-hidden="true">
            {c.nummer}
          </span>
          <b data-plan-comment-title="">{c.titel}</b>
          <span data-plan-comment-status-word={c.status}>{t.commentStatusWord[c.status]}</span>
        </span>
        {c.text.trim() !== '' && !chosen ? <span data-plan-comment-body="">{c.text}</span> : null}
        <span data-plan-comment-meta="">
          {t.commentMeta(c.kuerzel, c.seite, germanDate(c.datum))}
        </span>
        {/* PW15: the quote is recognised text of a scan */}
        {c.ausErkennung ? <span data-plan-comment-recognised="">{t.recognition.mark}</span> : null}
      </button>
      {chosen ? (
        <div data-plan-comment-edit="">
          <Fields names="narrow">
            <FieldText
              name={t.commentTitle}
              value={c.titel}
              onChange={(v) =>
                session.changeComment(c.id, (x) => ({ ...x, titel: v }), `${c.id}:titel`)
              }
              data={{ 'data-plan-comment-field': 'titel' }}
            />
            {c.zitat ? (
              <Field name={t.commentQuote} set data={{ 'data-plan-comment-field': 'zitat' }}>
                {c.zitat}
                {c.ausErkennung ? <span data-plan-comment-recognised="">{` · ${t.recognition.mark}`}</span> : null}
              </Field>
            ) : null}
          </Fields>
          <textarea
            data-plan-comment-text=""
            aria-label={t.commentText}
            placeholder={textHint}
            value={c.text}
            rows={3}
            onChange={(e) =>
              session.changeComment(c.id, (x) => ({ ...x, text: e.target.value }), `${c.id}:text`)
            }
          />
          <span data-plan-comment-actions="">
            <Segments
              label={t.commentStatus}
              value={c.status}
              options={(['offen', 'erledigt'] as const).map(
                (s) => [s, t.commentStatusWord[s]] as const,
              )}
              onChoose={(s: CommentStatus) => session.setCommentStatus(c.id, s)}
              each="data-plan-comment-set-status"
            />
            <Button
              small
              onClick={() => session.removeComment(c.id)}
              data={{ 'data-plan-comment-delete': '' }}
            >
              {t.deleteComment}
            </Button>
          </span>
        </div>
      ) : null}
      {c.antworten.length > 0 ? (
        <ul data-plan-replies="" aria-label={t.replies}>
          {c.antworten.map((r, i) => (
            // replies only grow at the end (undo takes the last one back), so the place is the reply's key
            <li key={`${i}-${r.datum}`} data-plan-reply-item="">
              <span data-plan-reply-text="">{r.text}</span>
              <span data-plan-comment-meta="">
                {[r.kuerzel, germanDate(r.datum)].filter((x) => x !== '').join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function PlanComments({ session }: { session: PlanSession | null }) {
  const { texts, services } = useDesign();
  const t = texts.planviewer;
  const comments = usePlan(session, (s) => s.history.present.comments) ?? [];
  const filter = (usePlan(session, (s) => s.commentFilter) ?? 'alle') as CommentFilter;
  const chosenId = usePlan(session, (s) => s.selectedComment) ?? null;
  const initials = useInitialsOf(session);
  const [reply, setReply] = useState('');
  if (!session) return <Note data={{ 'data-plan-comments': 'leer' }}>{t.noDocument}</Note>;
  const counts = commentCounts(comments);
  const shown = filteredComments(comments, filter);
  const openShown = openShownCount(comments, filter);
  const chosen = comments.find((c) => c.id === chosenId) ?? null;
  const base = session.name.replace(/\.pdf$/i, '');
  const send = () => {
    if (!chosen || reply.trim() === '') return;
    session.reply(chosen.id, reply);
    setReply('');
  };
  const replyKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      send();
    }
  };
  return (
    <div data-plan-comments="">
      <Bar data={{ 'data-plan-comment-filter': '' }}>
        <Segments
          wide
          label={t.commentFilter}
          value={filter}
          options={COMMENT_FILTERS.map(
            (f) => [f, t.filterCount(t.filterWord[f], counts[f])] as const,
          )}
          onChoose={(f: CommentFilter) => session.set({ commentFilter: f })}
          each="data-plan-comment-filter-choice"
        />
        {/* every open comment the filter shows, at once, one undo step; greyed with its reason when none is open */}
        <Button
          small
          disabled={openShown === 0}
          tip={openShown === 0 ? t.resolveAllNone : t.resolveAllTip(openShown)}
          onClick={() => {
            const n = session.resolveShownComments();
            if (n > 0) services.reportMessage(t.resolvedAll(n));
          }}
          data={{ 'data-plan-comments-resolve-all': '' }}
        >
          {t.resolveAll}
        </Button>
      </Bar>
      <Bar data={{ 'data-plan-comment-exports': '' }}>
        <Button
          small
          disabled={comments.length === 0}
          label={t.commentsExportTip}
          onClick={() =>
            download(`${base}_Kommentare.csv`, commentsCsv(comments), 'text/csv;charset=utf-8')
          }
          data={{ 'data-plan-comments-csv': '' }}
        >
          {t.commentsCsv}
        </Button>
        <PlanPdfOut session={session} />
        <PlanReport session={session} kind="kommentare" />
      </Bar>
      {/* states in a word, the explanation as a tip (PF) */}
      {initials === '' ? (
        <Note data={{ 'data-plan-no-initials': '' }}>
          {t.noInitialsWord}
          <Explain text={t.noInitials} />
        </Note>
      ) : null}
      {comments.length === 0 ? (
        <Note>
          {t.noComments}
          <Explain text={t.noCommentsTip} />
        </Note>
      ) : shown.length === 0 ? (
        <Note>{t.noneFilteredComments}</Note>
      ) : null}
      {shown.length > 0 ? (
        <ul data-plan-comment-list="" aria-label={t.commentList}>
          {shown.map((c) => (
            <CommentItem key={c.id} session={session} c={c} chosen={c.id === chosenId} />
          ))}
        </ul>
      ) : null}
      <PlanForeign session={session} window="kommentare" />
      <div data-plan-reply="">
        <textarea
          data-plan-reply-field=""
          aria-label={chosen ? t.replyLabel(chosen.nummer) : t.chooseToReply}
          placeholder={chosen ? t.replyField : t.chooseToReply}
          disabled={!chosen}
          value={reply}
          rows={2}
          onChange={(e) => setReply(e.target.value)}
          onKeyDown={replyKey}
        />
        <Button
          small
          disabled={!chosen || reply.trim() === ''}
          label={t.replyTip}
          onClick={send}
          data={{ 'data-plan-reply-send': '' }}
        >
          {t.reply}
        </Button>
      </div>
    </div>
  );
}
