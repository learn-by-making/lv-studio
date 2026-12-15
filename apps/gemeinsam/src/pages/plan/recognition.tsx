/**
 * „Text erkennen“ (PW15), shared by both hosts:
 *
 * - `PlanRecognition`, a panel of the window „Seiten“ (`PlanPages`): with the host's recognition, „Text erkennen“ (the
 *   page shown) and „Alle Seiten ohne Text“, how many pages have no text, the reading in words („Seite 3 (2 von 12) wird
 *   gelesen …“) with „Abbrechen“, and what it did („412 Wörter erkannt, 9 unsicher; Drehung 90°.“). Wherever there is
 *   recognised text (read here, or loaded from a marking file — in LV-Studio too): the page's words in words with
 *   „erkannt, nicht geprüft“, „Erkannten Text zeigen“, „In der Markierungsdatei speichern“, „verwerfen“, the list of the
 *   page's words to correct (a corrected word is „geprüft“), and what the recognition cannot do (a tip beside the title,
 *   PF). Without the host's recognition and without recognised text it draws nothing: no dead button.
 * - `PlanRecognitionNote`, in the bar's notes beside „kein Text auf der Seite“: „Text erkennen“ with the host's
 *   recognition, else a tip that the file „PDF-Werkzeug mit Texterkennung“ reads scans; on a page whose text is
 *   recognised, that it is „erkannt, nicht geprüft“.
 * - `RecognisedWords`, on the plan: the recognised words of the page shown as thin boxes, an unsure one with a dotted
 *   line under it and „unsicher“ in its title — never by colour alone.
 *
 * A shared part: no class, no colour, no word of its own (`texts.planviewer.recognition`); `data-plan-recognition-*` and
 * `data-plan-recognised-*` for the layout. The engine is never imported here: the session asks its host.
 */
import { isUnsure, type Matrix, type RecognisedPage, recognisedFileSize, recognitionCounts } from '@lv-studio/plaene';
import { useEffect, useState } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { Bar, Button, Note } from '../../controls/kit.js';
import { screenRect } from './comment-marks.js';
import { Explain } from './explain.js';
import { recognisePages } from './recognise.js';
import { type PlanSession, type PlanState, type RecognitionView, usePlan } from './session.js';

/** A size in words: „120 KB“, „1,4 MB“. */
const sizeWords = (bytes: number): string => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1).replace('.', ',')} MB`);

export function PlanRecognition({ session }: { session: PlanSession }) {
  const { texts, services } = useDesign();
  const t = texts.planviewer.recognition;
  const view = usePlan(session, (s) => s.recognition) as RecognitionView;
  const page = usePlan(session, (s) => s.page) as number;
  const doc = usePlan(session, (s) => s.doc);
  const all = (usePlan(session, (s) => s.history.present.recognised) ?? []) as readonly RecognisedPage[];
  const cap = session.recognitionCapability();
  const [onlyUnsure, setOnlyUnsure] = useState(true);
  // the pages without text, read once the PDF is open (only where the host can recognise)
  useEffect(() => {
    if (cap && doc) void session.textlessPages();
  }, [cap, doc, session]);
  if (!cap && all.length === 0) return null;
  const here = all.find((p) => p.seite === page);
  const running = view.running;
  const start = (which: 'seite' | 'ohne-text') =>
    void recognisePages(session, which).then(() => {
      const said = session.get().recognition.said;
      if (said) services.reportMessage(saidWords(said, t));
    });
  const counts = here ? recognitionCounts(here) : null;
  const words = here ? here.woerter.map((w, i) => ({ w, i })).filter(({ w }) => !onlyUnsure || isUnsure(w)) : [];
  return (
    <section data-plan-recognition={running ? 'lesen' : here ? 'erkannt' : 'bereit'} aria-label={t.title} data-tip-anchor="texterkennung">
      <Bar data={{ 'data-plan-recognition-bar': '' }}>
        <b>{t.title}</b>
        {/* what the recognition cannot do, and which file reads scans: tips beside the title, not sentences (PF) */}
        {cap || here ? <Explain text={t.limits} data={{ 'data-plan-recognition-limits': '' }} /> : null}
        {cap ? null : <Explain text={t.elsewhere} data={{ 'data-plan-recognition-elsewhere': '' }} />}
        {cap ? (
          <>
            <Button small kind="primary" disabled={!doc || running !== null} label={t.pageTip} onClick={() => start('seite')} data={{ 'data-plan-recognition-start': 'seite' }}>
              {t.page}
            </Button>
            <Button small disabled={!doc || running !== null} label={t.allTip} onClick={() => start('ohne-text')} data={{ 'data-plan-recognition-start': 'ohne-text' }}>
              {t.all}
            </Button>
            {running ? (
              <Button small kind="link" label={t.cancelTip} onClick={() => session.cancelRecognition()} data={{ 'data-plan-recognition-cancel': '' }}>
                {t.cancel}
              </Button>
            ) : null}
          </>
        ) : null}
      </Bar>
      {cap && view.textless ? <Note data={{ 'data-plan-recognition-textless': '' }}>{t.textless(view.textless)}</Note> : null}
      {running ? (
        <p role="status" data-plan-recognition-progress="">
          {t.reading(
            running.pages[Math.min(running.done, running.pages.length - 1)] ?? page,
            Math.min(running.done + 1, running.pages.length),
            running.pages.length,
            running.progress ? [t.steps[running.progress.step], running.progress.step === 'lesen' && running.progress.of > 1 ? t.pieces(running.progress.done, running.progress.of) : null].filter((x) => x).join(', ') || null : null,
          )}
        </p>
      ) : null}
      {!running && view.said ? (
        <p role="status" data-plan-recognition-said={view.said.ok ? (view.said.stopped ? 'abgebrochen' : 'erkannt') : 'fehler'}>
          {saidWords(view.said, t)}
        </p>
      ) : null}
      {here && counts ? (
        <>
          <p data-plan-recognition-page="">
            {t.onPage(counts.words, counts.unsure, counts.checked, counts.turn, here.dpi, here.datum)} <b data-plan-recognition-mark="">{t.mark}</b>
          </p>
          <Bar data={{ 'data-plan-recognition-options': '' }}>
            <label data-plan-input="" title={t.showTip}>
              <input type="checkbox" checked={view.show} onChange={(e) => session.setRecognition({ show: e.target.checked })} data-plan-recognition-show="" />
              <span>{t.show}</span>
            </label>
            <label data-plan-input="" title={t.keepInFileTip(sizeWords(recognisedFileSize(all)))}>
              <input type="checkbox" checked={view.keepInFile} onChange={(e) => session.setRecognition({ keepInFile: e.target.checked })} data-plan-recognition-keep="" />
              <span>{t.keepInFile}</span>
            </label>
            <Button small kind="link" label={t.discardTip} onClick={() => session.discardRecognised([page])} data={{ 'data-plan-recognition-discard': 'seite' }}>
              {t.discardPage}
            </Button>
            {all.length > 1 ? (
              <Button small kind="link" label={t.discardTip} onClick={() => session.discardRecognised(null)} data={{ 'data-plan-recognition-discard': 'alle' }}>
                {t.discardAll}
              </Button>
            ) : null}
          </Bar>
          <div data-plan-recognition-words-head="">
            <span title={t.wordsTip}>{t.words}</span>
            <label data-plan-input="">
              <input type="checkbox" checked={onlyUnsure} onChange={(e) => setOnlyUnsure(e.target.checked)} data-plan-recognition-only-unsure="" />
              <span>{t.onlyUnsure}</span>
            </label>
          </div>
          <ul data-plan-recognition-words="" aria-label={t.words}>
            {words.map(({ w, i }) => (
              <li key={`${i}-${w.text}`} data-plan-recognition-word={isUnsure(w) ? 'unsicher' : w.geprueft ? 'geprueft' : 'erkannt'}>
                <WordField word={w.text} label={t.correct(w.text)} title={t.wordTitle(w.text, w.sicherheit, isUnsure(w), w.geprueft === true)} onSet={(text) => session.correctRecognised(page, i, text)} />
                <span data-plan-recognition-word-state="">{isUnsure(w) ? t.unsure : w.geprueft ? t.checked : `${w.sicherheit} %`}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

/** A word to correct: typed, then Enter or leaving the field sets it (an unchanged word stays as it was). */
function WordField({ word, label, title, onSet }: { word: string; label: string; title: string; onSet: (text: string) => void }) {
  const [typed, setTyped] = useState(word);
  useEffect(() => setTyped(word), [word]);
  const set = () => {
    if (typed !== word) onSet(typed);
  };
  return (
    <input
      aria-label={label}
      title={title}
      value={typed}
      size={Math.max(4, word.length + 1)}
      onChange={(e) => setTyped(e.target.value)}
      onBlur={set}
      onKeyDown={(e) => {
        if (e.key === 'Enter') set();
        if (e.key === 'Escape') setTyped(word);
      }}
      data-plan-recognition-word-field=""
    />
  );
}

type RecognitionWords = ReturnType<typeof useDesign>['texts']['planviewer']['recognition'];

/** What the last reading said, in words. */
export function saidWords(said: NonNullable<RecognitionView['said']>, t: RecognitionWords): string {
  if (!said.ok) return `${t.refused(said.reason, said.page)}${t.readBefore(said.pages)}`;
  const parts = [said.stopped ? t.stopped(said.pages) : null, said.pages.length > 0 ? t.result(said.words, said.unsure, said.turns, said.pages.length) : null, said.skipped.length > 0 ? t.skipped(said.skipped) : null];
  return parts.filter((x) => x).join(' ');
}

/**
 * In the bar's notes on a page without text of its own: „Text erkennen“ where the host can, else the one line that the
 * other file can; on a page whose text is recognised: that it is „erkannt, nicht geprüft“.
 */
export function PlanRecognitionNote({ session, st, noText }: { session: PlanSession; st: PlanState; noText: boolean }) {
  const { texts, services } = useDesign();
  const t = texts.planviewer.recognition;
  const runs = st.pageTexts[st.page];
  if (runs?.some((r) => r.erkannt)) {
    return (
      <span data-plan-note="" data-plan-recognition-note="erkannt">
        {t.pageMark}
      </span>
    );
  }
  if (!noText) return null;
  const cap = session.recognitionCapability();
  if (!cap) return <Explain text={t.elsewhere} data={{ 'data-plan-recognition-elsewhere': '' }} />;
  return (
    <Button
      small
      disabled={st.recognition.running !== null}
      label={t.pageTip}
      onClick={() =>
        void recognisePages(session, 'seite').then(() => {
          const said = session.get().recognition.said;
          if (said) services.reportMessage(saidWords(said, t));
        })
      }
      data={{ 'data-plan-recognition-start': 'leiste' }}
    >
      {t.page}
    </Button>
  );
}

/** The recognised words of the page shown, thin over the scan; an unsure word with a dotted line under it. */
export function RecognisedWords({ page, vm, title }: { page: RecognisedPage; vm: Matrix; title: (word: string, confidence: number, unsure: boolean, checked: boolean) => string }) {
  return (
    <g data-plan-recognised="">
      {page.woerter.map((w, i) => {
        const r = screenRect(vm, w.rechteck);
        const unsure = isUnsure(w);
        return (
          <g key={`${i}-${w.text}`} data-plan-recognised-word={unsure ? 'unsicher' : w.geprueft ? 'geprueft' : 'erkannt'}>
            <title>{title(w.text, w.sicherheit, unsure, w.geprueft === true)}</title>
            <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="none" />
            {unsure ? <line x1={r.x} y1={r.y + r.h + 1.5} x2={r.x + r.w} y2={r.y + r.h + 1.5} data-plan-recognised-unsure="" /> : null}
          </g>
        );
      })}
    </g>
  );
}
