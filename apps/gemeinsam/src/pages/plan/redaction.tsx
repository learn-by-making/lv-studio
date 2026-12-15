/**
 * „Schwärzen“ (PW12), a panel under the plan's bar in both hosts (`PlanWorkspace`), shown while the tool „Schwärzen“
 * is chosen or something is marked: what is marked (each area with its page, each term with its hits, removable; undo
 * covers both), „Vorschau“ (solid bars on the plan instead of hatched frames), „Dokumentinformationen leeren“,
 * „Schwärzen und speichern als …“; then, before anything is written, the summary in words — how many pages become
 * pictures and what that costs, the resolution, what is removed (also from the pages kept: attachments, media,
 * scripts), the file's name — then the pages not marked on which a redacted text still stands (redacted as well; an
 * area's text kept knowingly if the planner says so), the list of bookmarks, page names and marking-file entries to
 * keep or drop, the pages blackened as a whole (a hit the tool cannot place: „stattdessen nur meine Bereiche“ with the
 * confirmation after looking at the picture; also a page whose text stands beyond its bars further than growing them
 * may cover), the pages on which the words of a term stand singly („diese Seite ist nicht gemeint“), the result
 * pictures exactly as they are saved (the summary says page by page which were proven in pixels), the pages she looks at
 * herself (scans on which the text was not found, pages with characters the search cannot read: angesehen, ganz
 * schwärzen, Bereich setzen; „alle angesehen“ for many), and „Jetzt schwärzen und speichern“; afterwards what the
 * self-check said. In LV-Studio nothing is written into the project. Not shown at all while „Schwärzen“ is not released.
 *
 * A shared part: no class, no colour, no word of its own (`texts.planviewer.redact`); `data-plan-redact-*` for the
 * layout. What a line means is said in words, never by colour alone.
 */
import {
  choiceDropped,
  type ExtraPage,
  extraRedacted,
  type PlannedPicture,
  proofPages,
  type RedactionChoice,
  redactedPagesOf,
  redactionPages,
  redactionReleased,
  redactionTerms,
  type RedactionSummary,
  SCAN_LAYER_WHERE,
  splitKey,
  splitState,
  takeOverKey,
  type UncheckedPage,
  uncheckedState,
  uncoveredHits,
  untouchedRemovedOf,
} from '@lv-studio/plaene';
import { useMemo } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { Bar, Button, Note } from '../../controls/kit.js';
import { canvasRenderer, drawResults, planNow, prepareRedaction, redactAndSave, type RedactionRenderer, resultOf, stillToLook } from './redact.js';
import { type PlanSession, type RedactCheck, type RedactResult, type RedactView, usePlan } from './session.js';

/** A JPEG as a data URL, to show it as it is (no second drawing). */
function jpegUrl(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:image/jpeg;base64,${btoa(s)}`;
}

/** A choice changed: kept, and the result pictures drawn anew where their bars changed. */
function choose(session: PlanSession, patch: Partial<RedactView>, render: RedactionRenderer): void {
  session.setRedact(patch);
  void drawResults(session, render);
}

/** The summary's sentences, in order (`keep`: the planner's choices so far; `plan`: the pages as they will be written now). */
function summaryLines(t: ReturnType<typeof useDesign>['texts']['planviewer']['redact'], s: RedactionSummary, check: RedactCheck, clearInfo: boolean, keep: RedactView['keep'], plan: readonly PlannedPicture[]): string[] {
  const pages = new Set(redactedPagesOf(s, keep));
  const lines: string[] = [t.asImage(pages.size)];
  const rasters = check.rasters.filter((r) => pages.has(r.page));
  const capped = rasters.filter((r) => r.capped);
  const full = rasters.find((r) => !r.capped);
  lines.push(t.resolution(full?.dpi ?? Math.min(...rasters.map((r) => r.dpi))));
  // per page what the pixel proof holds: proven, blackened whole, or her own areas looked at
  lines.push(t.pixelProof(proofPages(plan)));
  const grown = plan.filter((p) => !p.whole && p.grown.length > 0).map((p) => p.page);
  if (grown.length > 0) lines.push(t.grown(grown));
  if (capped.length > 0)
    lines.push(
      t.capped(
        capped.map((r) => r.page),
        Math.min(...capped.map((r) => r.dpi)),
      ),
    );
  if (s.annotations > 0) lines.push(t.annotations(s.annotations));
  if (s.terms.length > 0) lines.push(t.termsEverywhere(s.terms, s.scans.length > 0 || s.unreadable.length > 0));
  if (s.shortAreaTexts > 0) lines.push(t.shortAreaTexts(s.shortAreaTexts));
  const gone = untouchedRemovedOf(s, keep);
  const removed = t.removedFromKept(gone.attachments, gone.media, gone.actions, gone.pageData);
  if (removed !== '') lines.push(removed);
  if (s.outName.holds) lines.push(t.outName(s.outName.name, s.outName.holds));
  if (s.withoutText.length > 0) lines.push(t.withoutText(s.withoutText));
  lines.push(s.hasInfo ? (clearInfo ? t.infoClear : t.infoKeep) : t.infoNone);
  if (s.xmp) lines.push(t.xmp);
  const parts = s.documentParts.filter((p) => p !== 'Metadata' && t.partWord[p]).map((p) => t.partWord[p] as string);
  if (parts.length > 0) lines.push(t.parts(parts));
  if (s.kept.markups + s.kept.calibrations > 0) lines.push(t.kept(s.kept.markups, s.kept.calibrations));
  return lines;
}

/** A page not marked on which a redacted text still stands: what stands there, and (an area's text only) „behalten“. */
function ExtraRow({ session, e, keep, render }: { session: PlanSession; e: ExtraPage; keep: RedactView['keep']; render: RedactionRenderer }) {
  const { texts } = useDesign();
  const t = texts.planviewer.redact;
  const redacted = extraRedacted(e, keep);
  const unplaced = redacted && e.found.some((f) => f.how === 'ohne-ort');
  return (
    <li data-plan-redact-extra={e.page} data-plan-redact-dropped={redacted ? '' : undefined}>
      {e.choosable ? (
        <label data-plan-input="" title={t.keepPageTip}>
          <input type="checkbox" checked={!redacted} onChange={(ev) => choose(session, { keep: { ...session.get().redact.keep, [e.key]: ev.target.checked } }, render)} data-plan-redact-keep={e.key} />
          <span>{t.keepPage}</span>
        </label>
      ) : null}
      <b data-plan-redact-extra-head="">{e.choosable ? t.areaElsewhere(e.page) : t.termElsewhere(e.page)}</b> <span data-plan-redact-extra-found="">{t.foundOn(e.found)}</span>
      {unplaced ? <span data-plan-redact-extra-unplaced="">{t.unplaced(e.page)}</span> : null}
    </li>
  );
}

/**
 * A page with a hit the tool cannot place: blackened as a whole, said so; „stattdessen nur meine Bereiche“ when the
 * planner drew areas on it, and then the confirmation that she looked at its result picture.
 */
function WholeRow({ session, p, picture, render }: { session: PlanSession; p: PlannedPicture; picture: RedactResult | null; render: RedactionRenderer }) {
  const { texts } = useDesign();
  const t = texts.planviewer.redact;
  const view = session.get().redact;
  const found = p.hits.filter((h) => h.how === 'ohne-ort');
  // a hit without a place says where it was found; text beyond its bars says that; a hit in a scan's invisible text
  // layer says that the tool reads only that layer there, not the image
  const layer = p.hits.some((h) => h.how === 'ohne-ort' && h.where === SCAN_LAYER_WHERE);
  const head = p.whole ? (layer ? t.scanLayerWhole(p.page) : p.unplaced || !p.overhang ? t.unplaced(p.page) : t.overhang(p.page, p.overhang)) : texts.planviewer.pageLabel(p.page);
  return (
    <li data-plan-redact-whole={p.page} data-plan-redact-whole-state={p.whole ? 'ganz' : p.looked ? 'angesehen' : 'offen'} data-plan-redact-whole-why={p.unplaced ? 'ohne-ort' : (p.overhang ?? undefined)}>
      <b data-plan-redact-whole-head="">{head}</b>{' '}
      <span data-plan-redact-whole-found="">{found.length > 0 ? t.foundOn(found) : p.overhang && !p.whole ? t.overhang(p.page, p.overhang) : ''}</span>
      {p.own.length > 0 ? (
        <label data-plan-input="" title={t.takeOverTip}>
          <input type="checkbox" checked={p.takenOver} onChange={(ev) => choose(session, { keep: { ...view.keep, [takeOverKey(p.page)]: ev.target.checked } }, render)} data-plan-redact-take-over={p.page} />
          <span>{t.takeOver}</span>
        </label>
      ) : (
        <span data-plan-redact-whole-how="">{t.takeOverNeedsArea(p.page)}</span>
      )}
      {p.takenOver ? (
        <label data-plan-input="">
          <input
            type="checkbox"
            checked={p.looked}
            disabled={!picture}
            onChange={(ev) => {
              const looked = { ...view.looked };
              if (ev.target.checked && picture) looked[p.page] = picture.key;
              else delete looked[p.page];
              session.setRedact({ looked });
            }}
            data-plan-redact-looked={p.page}
          />
          <span>{t.looked}</span>
        </label>
      ) : null}
    </li>
  );
}

/** A page on which the words of a term stand singly: its words, how it stands, and „diese Seite ist nicht gemeint“. */
function SplitRow({ session, sp, waved }: { session: PlanSession; sp: RedactionSummary['split'][number]; waved: RedactView['waved'] }) {
  const { texts } = useDesign();
  const t = texts.planviewer.redact;
  const state = splitState(sp, waved);
  return (
    <li data-plan-redact-split={sp.page} data-plan-redact-split-state={state}>
      <b data-plan-redact-split-head="">{t.splitHead(sp.page, sp.term, sp.words)}</b> <span>{`„${sp.term}“: ${t.splitWords(sp.words)}`}</span> <span data-plan-redact-split-said="">{t.splitState[state]}</span>
      {sp.covered ? null : (
        <label data-plan-input="" title={t.splitNotMeantTip}>
          <input type="checkbox" checked={state === 'nicht-gemeint'} onChange={(ev) => session.waveSplit(splitKey(sp.page, sp.term), ev.target.checked)} data-plan-redact-split-wave={splitKey(sp.page, sp.term)} />
          <span>{t.splitNotMeant}</span>
        </label>
      )}
    </li>
  );
}

/** More pages than this in the list she looks at: „alle angesehen“ is offered (with one question naming their number). */
export const ALL_LOOKED_FROM = 21;

/**
 * A page she looks at herself (a scan on which the text was not found, or a page with characters the search cannot
 * read): why, what the host's recognition read there, how it stands, and the three choices — angesehen, ganz schwärzen,
 * Bereich setzen (shows the page and chooses „Schwärzen“; she draws her area and asks again).
 */
function UncheckedRow({ session, u, keep, area, render }: { session: PlanSession; u: UncheckedPage; keep: RedactView['keep']; area: boolean; render: RedactionRenderer }) {
  const { texts } = useDesign();
  const t = texts.planviewer.redact;
  const view = session.get().redact;
  const state = uncheckedState(u, keep);
  const read = view.read?.untouched;
  const found = read?.[u.page];
  const readWord = u.why === 'zeichen' || !read || view.read?.failed ? null : found && found.length > 0 ? t.uncheckedReadFound(found) : t.uncheckedRead;
  const set = (v: boolean | null) => {
    const next = { ...session.get().redact.keep };
    if (v === null) delete next[u.key];
    else next[u.key] = v;
    choose(session, { keep: next }, render);
  };
  return (
    <li data-plan-redact-unchecked={u.page} data-plan-redact-unchecked-state={found && found.length > 0 ? 'ganz' : state} data-plan-redact-unchecked-why={u.why}>
      <b data-plan-redact-unchecked-head="">{texts.planviewer.pageLabel(u.page)}</b> <span>{t.uncheckedWhy[u.why]}</span>
      {readWord ? <span data-plan-redact-unchecked-read="">{readWord}</span> : null} <span data-plan-redact-unchecked-said="">{t.uncheckedState[found && found.length > 0 ? 'ganz' : state]}</span>
      {u.area || (found && found.length > 0) ? null : (
        <>
          <label data-plan-input="">
            <input type="checkbox" checked={state === 'angesehen'} onChange={(ev) => set(ev.target.checked ? true : null)} data-plan-redact-unchecked-looked={u.page} />
            <span>{t.uncheckedLooked(area)}</span>
          </label>
          <label data-plan-input="">
            <input type="checkbox" checked={state === 'ganz'} onChange={(ev) => set(ev.target.checked ? false : null)} data-plan-redact-unchecked-whole={u.page} />
            <span>{t.uncheckedWhole}</span>
          </label>
          <Button
            small
            kind="link"
            label={t.uncheckedAreaTip}
            onClick={() => {
              session.goPage(u.page);
              session.setTool('schwaerzen');
            }}
            data={{ 'data-plan-redact-unchecked-area': String(u.page) }}
          >
            {t.uncheckedArea}
          </Button>
        </>
      )}
    </li>
  );
}

/** The list of the pages she looks at herself, with its rule and — for many pages — „alle angesehen“ (one question naming their number). */
function UncheckedList({ session, s, keep, render }: { session: PlanSession; s: RedactionSummary; keep: RedactView['keep']; render: RedactionRenderer }) {
  const { texts, services } = useDesign();
  const t = texts.planviewer.redact;
  const area = s.terms.length === 0;
  const scans = s.unchecked.filter((u) => u.why !== 'zeichen').map((u) => u.page);
  const chars = s.unchecked.filter((u) => u.why === 'zeichen').map((u) => u.page);
  const open = s.unchecked.filter((u) => uncheckedState(u, keep) === 'offen');
  const ask = (q: string) => (services.confirm ? services.confirm(q) : globalThis.confirm?.(q) === true);
  const allLooked = () => {
    if (!ask(t.allLookedQuestion(open.length))) return;
    const next = { ...session.get().redact.keep };
    for (const u of open) next[u.key] = true;
    choose(session, { keep: next }, render);
  };
  return (
    <fieldset data-plan-redact-uncheckeds="">
      <legend>{t.uncheckedTitle}</legend>
      {scans.length > 0 ? <p data-plan-redact-rule="">{t.uncheckedScans(scans, area)}</p> : null}
      {chars.length > 0 ? <p data-plan-redact-rule="">{t.uncheckedChars(chars)}</p> : null}
      <p data-plan-redact-rule="">{t.uncheckedRule}</p>
      {s.unchecked.length >= ALL_LOOKED_FROM && open.length > 0 ? (
        <Bar>
          <Button small label={t.allLookedTip} onClick={allLooked} data={{ 'data-plan-redact-all-looked': '' }}>
            {t.allLooked}
          </Button>
        </Bar>
      ) : null}
      <ul>
        {s.unchecked.map((u) => (
          <UncheckedRow key={u.key} session={session} u={u} keep={keep} area={area} render={render} />
        ))}
      </ul>
    </fieldset>
  );
}

/** One result picture as it is saved, or the words of a page blackened as a whole. */
function ResultPicture({ p, picture }: { p: PlannedPicture; picture: RedactResult | null }) {
  const { texts } = useDesign();
  const t = texts.planviewer.redact;
  const url = useMemo(() => (picture ? jpegUrl(picture.jpeg) : null), [picture]);
  if (p.whole) return <li data-plan-redact-result={p.page} data-plan-redact-result-whole="">{t.resultWhole(p.page)}</li>;
  return (
    <li data-plan-redact-result={p.page}>
      <span>{t.resultPage(p.page)}</span>
      {url && picture ? <img src={url} alt={t.resultPage(p.page)} data-plan-redact-result-image={picture.key} /> : null}
    </li>
  );
}

function ChoiceRow({ session, c, keep }: { session: PlanSession; c: RedactionChoice; keep: RedactView['keep'] }) {
  const { texts } = useDesign();
  const t = texts.planviewer.redact;
  const kept = !choiceDropped(c, keep);
  const why = c.holds !== null ? t.holds(c.holds) : c.word ? t.sharesWord(c.word) : c.kind === 'name' && c.dropFirst ? t.fromField : '';
  return (
    <li data-plan-redact-choice={c.kind} data-plan-redact-dropped={kept ? undefined : ''}>
      <label data-plan-input="">
        <input type="checkbox" checked={kept} disabled={c.holds !== null} onChange={(e) => session.setRedact({ keep: { ...session.get().redact.keep, [c.key]: e.target.checked } })} data-plan-redact-keep={c.key} />
        <span>{t.keep}</span>
      </label>
      <span data-plan-redact-choice-kind="">{t.choiceKind[c.kind]}</span>
      <b data-plan-redact-choice-text="">{c.text}</b>
      {c.page !== null ? <span data-plan-redact-choice-page="">{texts.planviewer.pageShort(c.page)}</span> : null}
      {why ? <span data-plan-redact-choice-why="">{why}</span> : null}
    </li>
  );
}

/** The summary before saving, the list to check, and „Jetzt schwärzen und speichern“. */
function RedactionCheckPanel({ session, check, view, render }: { session: PlanSession; check: RedactCheck; view: RedactView; render: RedactionRenderer }) {
  const { texts, services } = useDesign();
  const t = texts.planviewer.redact;
  const s = check.summary;
  const run = () => {
    void redactAndSave(session, t).then((said) => {
      session.setRedact({ said, ...(said.ok ? { check: null } : {}) });
      services.reportMessage(said.text);
    });
  };
  if (!s) {
    return (
      <div data-plan-redact-check="" role="group" aria-label={t.checkTitle}>
        <Note data={{ 'data-plan-redact-refusal': '' }}>{t.failed(check.refused ?? '')}</Note>
      </div>
    );
  }
  const infoBlocked = s.info !== null && !view.clearInfo;
  const plan = planNow(session) ?? [];
  const unplaced = plan.filter((p) => p.unplaced || p.overhang !== null);
  const open = [...new Set(uncoveredHits(plan).map((h) => h.page))];
  const splitOpen = s.split.filter((sp) => splitState(sp, view.waved) === 'offen');
  const notLooked = stillToLook(view, s);
  const results = view.results;
  return (
    <div data-plan-redact-check="" role="group" aria-label={t.checkTitle}>
      <b>{t.checkTitle}</b>
      <ul data-plan-redact-summary="">
        {summaryLines(t, s, check, view.clearInfo, view.keep, plan).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {s.extra.length > 0 ? (
        <fieldset data-plan-redact-extras="">
          <legend>{t.extraTitle}</legend>
          <p data-plan-redact-rule="">{t.extraRule}</p>
          <ul>
            {s.extra.map((e) => (
              <ExtraRow key={e.key} session={session} e={e} keep={view.keep} render={render} />
            ))}
          </ul>
        </fieldset>
      ) : null}
      {unplaced.length > 0 ? (
        <fieldset data-plan-redact-wholes="">
          <legend>{t.wholeTitle}</legend>
          <p data-plan-redact-rule="">{t.wholeRule}</p>
          <ul>
            {unplaced.map((p) => (
              <WholeRow key={p.page} session={session} p={p} picture={resultOf(results.images, p)} render={render} />
            ))}
          </ul>
        </fieldset>
      ) : null}
      {s.unchecked.length > 0 ? <UncheckedList session={session} s={s} keep={view.keep} render={render} /> : null}
      {s.split.length > 0 ? (
        <fieldset data-plan-redact-splits="">
          <legend>{t.splitTitle}</legend>
          <p data-plan-redact-rule="">{t.splitRule}</p>
          <ul>
            {s.split.map((sp) => (
              <SplitRow key={splitKey(sp.page, sp.term)} session={session} sp={sp} waved={view.waved} />
            ))}
          </ul>
        </fieldset>
      ) : null}
      {s.choices.length > 0 ? (
        <fieldset data-plan-redact-choices="">
          <legend>{t.choicesTitle}</legend>
          <p data-plan-redact-rule="">{t.choicesRule}</p>
          <ul>
            {s.choices.map((c) => (
              <ChoiceRow key={c.key} session={session} c={c} keep={view.keep} />
            ))}
          </ul>
        </fieldset>
      ) : null}
      <fieldset data-plan-redact-results="">
        <legend>{t.resultsTitle}</legend>
        <p data-plan-redact-rule="">{t.resultsRule}</p>
        {results.drawing ? (
          <p data-plan-redact-results-drawing="" role="status">
            {t.resultsDrawing(results.drawing.done, results.drawing.of)}
          </p>
        ) : null}
        {results.failed ? <Note data={{ 'data-plan-redact-refusal': '' }}>{results.failed.why === 'ohne-leinwand' ? t.noCanvas : t.noPage(results.failed.page)}</Note> : null}
        {/* PW15, only with the host's text recognition: the pictures are read before saving */}
        {view.read?.reading ? (
          <p data-plan-redact-results-drawing="" role="status">
            {t.recognitionReading}
          </p>
        ) : null}
        <ul>
          {plan.map((p) => (
            <ResultPicture key={p.page} p={p} picture={resultOf(results.images, p)} />
          ))}
        </ul>
      </fieldset>
      {infoBlocked && s.info ? <Note data={{ 'data-plan-redact-refusal': '' }}>{t.infoRefused(s.info.key, s.info.holds)}</Note> : null}
      {open.length > 0 ? <Note data={{ 'data-plan-redact-look-first': '' }}>{t.lookFirst(open)}</Note> : null}
      {splitOpen.length > 0 ? <Note data={{ 'data-plan-redact-split-open': '' }}>{t.splitOpen(splitOpen)}</Note> : null}
      {notLooked.length > 0 ? <Note data={{ 'data-plan-redact-unchecked-open': '' }}>{t.uncheckedOpen(notLooked)}</Note> : null}
      <Bar data={{ 'data-plan-redact-actions': '' }}>
        <Button kind="primary" small disabled={infoBlocked || open.length > 0 || splitOpen.length > 0 || notLooked.length > 0 || results.drawing !== null || view.read?.reading === true || view.writing !== null} label={t.runTip} onClick={run} data={{ 'data-plan-redact-run': '' }}>
          {t.run}
        </Button>
        <Button kind="link" small disabled={view.writing !== null} onClick={() => session.setRedact({ check: null })} data={{ 'data-plan-redact-cancel': '' }}>
          {t.cancel}
        </Button>
      </Bar>
    </div>
  );
}

export interface PlanRedactionProps {
  session: PlanSession;
  /** How a redacted page becomes a picture; the browser's canvas by default (a test hands in its own). */
  render?: RedactionRenderer;
}

export function PlanRedaction({ session, render }: PlanRedactionProps) {
  const { texts } = useDesign();
  const t = texts.planviewer.redact;
  const tool = usePlan(session, (s) => s.tool);
  const marks = usePlan(session, (s) => s.history.present.redactions) ?? [];
  const view = usePlan(session, (s) => s.redact) as RedactView;
  // not released (`redactionReleased`): the panel never opens; marks of a marking file stay in the state, unshown
  if (!redactionReleased()) return null;
  if (tool !== 'schwaerzen' && marks.length === 0 && !view.said) return null;
  const terms = redactionTerms(marks);
  const areas = marks.filter((m) => !m.begriff);
  const check = view.check && view.check.marks === marks ? view.check : null;
  const busy = view.reading || view.writing !== null;
  return (
    <section data-plan-redact="" aria-label={t.title} data-tip-anchor="schwaerzen">
      <Bar data={{ 'data-plan-redact-bar': '' }}>
        <b>{t.title}</b>
        <span data-plan-redact-count="">{t.count(areas.length, terms.length, redactionPages(marks).length)}</span>
        <Button small pressed={view.preview} disabled={marks.length === 0} label={t.previewTip} onClick={() => session.setRedact({ preview: !view.preview })} data={{ 'data-plan-redact-preview': '' }}>
          {t.preview}
        </Button>
        <label data-plan-input="" title={t.clearInfoTip}>
          <input type="checkbox" checked={view.clearInfo} onChange={(e) => session.setRedact({ clearInfo: e.target.checked })} data-plan-redact-clear-info="" />
          <span>{t.clearInfo}</span>
        </label>
        <Button kind="primary" small disabled={marks.length === 0 || busy} label={t.saveTip} onClick={() => void prepareRedaction(session, render ?? canvasRenderer(document))} data={{ 'data-plan-redact-save': '' }}>
          {view.reading ? t.reading : t.save}
        </Button>
      </Bar>
      {marks.length === 0 ? (
        <Note>{t.empty}</Note>
      ) : (
        <ul data-plan-redact-list="" aria-label={t.list}>
          {areas.map((m) => (
            <li key={m.id} data-plan-redact-item="bereich">
              <Button small kind="link" label={t.showTip} onClick={() => session.goPage(m.seite)} data={{ 'data-plan-redact-show': m.id }}>
                {t.area(m.seite)}
              </Button>
              <Button small kind="link" label={t.removeTip} disabled={busy} onClick={() => session.removeRedaction(m.id)} data={{ 'data-plan-redact-remove': m.id }}>
                {t.remove}
              </Button>
            </li>
          ))}
          {terms.map((term) => {
            const own = marks.filter((m) => m.begriff === term);
            const places = t.termPlaces(redactionPages(own.filter((m) => m.ort === 'anmerkung')), redactionPages(own.filter((m) => m.ort === 'ohne-ort')));
            return (
              <li key={term} data-plan-redact-item="begriff">
                <Button small kind="link" label={t.showTip} onClick={() => session.goPage((own[0]?.seite as number) ?? 1)} data={{ 'data-plan-redact-show': term }}>
                  {t.term(term, own.length, redactionPages(own))}
                </Button>
                {places ? <span data-plan-redact-places="">{places}</span> : null}
                <Button small kind="link" label={t.removeTermTip} disabled={busy} onClick={() => session.removeRedactionTerm(term)} data={{ 'data-plan-redact-remove': term }}>
                  {t.remove}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <Note data={{ 'data-plan-redact-limits': '' }}>{t.limits}</Note>
      {check ? <RedactionCheckPanel session={session} check={check} view={view} render={render ?? canvasRenderer(document)} /> : null}
      {view.writing ? (
        <p data-plan-redact-said="" role="status">
          {t.progress(view.writing.done, view.writing.of)}
        </p>
      ) : view.said ? (
        <p data-plan-redact-said={view.said.ok ? 'geprueft' : 'abgelehnt'} role="status">
          {view.said.text}
        </p>
      ) : null}
    </section>
  );
}
