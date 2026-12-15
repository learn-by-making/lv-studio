/**
 * „Gleiche finden“ (PW13), a panel under the plan's bar in both hosts (`PlanWorkspace`), open while the session's
 * `symbolSearch` is: first what to do (two corners round one symbol on the plan), then the search page by page with its
 * progress in words and „Abbrechen“, then the proposals — each with its number (the same as at its dashed frame on the
 * plan), its page, what sets it apart in words („Vorlage“, „gedreht 90°“, „Maßstab 1,14“, „gespiegelt“), its match in
 * words and a tick; one already counted says so and cannot be ticked. Where to look („dieser Seite · allen Seiten“), how
 * close („streng · normal · locker“, the one control; its sentence says what it means) and the count the marks go into
 * stand in its bar. Only „übernehmen“ makes count marks, „aus Symbolsuche“, as one undo step; „Verwerfen“ closes it and
 * nothing is counted. A page without line work is named, never passed over silently; a refusal says why.
 *
 * A shared part: no class, no colour, no word of its own (`texts.planviewer.symbolSearch`, and plaene's sentences for the
 * template's refusals and a proposal's words); `data-plan-symbol-*` for the layout. A proposal's state is said in words,
 * never by colour alone.
 */
import { findDifference, findQuality, MAX_FINDS, SEARCH_STRICTNESS, type SearchStrictness, strictnessSentence } from '@lv-studio/plaene';
import { useDesign } from '../../controls/design-core.js';
import { Bar, Button, Note, Segments } from '../../controls/kit.js';
import { Explain } from './explain.js';
import { type PlanSession, type SymbolScope, type SymbolSearchView, type SymbolTake, usePlan } from './session.js';

const SCOPES: readonly SymbolScope[] = ['seite', 'alle'];

export function PlanSymbolSearch({ session }: { session: PlanSession }) {
  const { texts, services } = useDesign();
  const t = texts.planviewer.symbolSearch;
  const view = usePlan(session, (s) => s.symbolSearch) ?? null;
  const markups = usePlan(session, (s) => s.history.present.markups) ?? [];
  const page = usePlan(session, (s) => s.page) as number;
  if (!view) return null;
  const counted = session.symbolCounted();
  const open = view.proposals.filter((p) => !counted.has(p.id));
  const unmirrored = open.filter((p) => !p.fund.gespiegelt);
  const ticked = open.filter((p) => view.chosen[p.id] === true);
  const counts = markups.filter((m) => m.art === 'zaehlen');
  const take = (which: SymbolTake) => {
    const r = session.confirmSymbols(which);
    if (r.added === 0) return;
    const said = t.confirmed(
      r.added,
      r.counts.map((m) => m.bezeichnung),
    );
    session.say(said);
    services.reportMessage(said);
  };
  const scans = view.skipped.filter((s) => s.grund === null).map((s) => s.seite);
  const unread = view.skipped.filter((s): s is { seite: number; grund: string } => s.grund !== null);
  return (
    <section data-plan-symbol-search={view.step} aria-label={t.title} data-tip-anchor="gleiche-finden">
      <Bar data={{ 'data-plan-symbol-bar': '' }}>
        <b>{t.title}</b>
        <Segments
          label={t.scope}
          value={view.scope}
          options={SCOPES.map((s) => [s, s === 'seite' && view.frame && view.frame.seite !== page ? t.scopeFrame(view.frame.seite) : (t.scopes[s] ?? s)] as const)}
          onChoose={(s: SymbolScope) => session.setSymbolScope(s)}
          each="data-plan-symbol-scope"
        />
        <Segments
          label={t.strictness}
          value={view.strictness}
          options={SEARCH_STRICTNESS.map((s) => [s, t.strictnessWord[s] ?? s] as const)}
          onChoose={(s: SearchStrictness) => session.setSymbolStrictness(s)}
          each="data-plan-symbol-strictness"
        />
        <label data-plan-input="" title={t.targetTip}>
          <span>{t.target}</span>
          <select aria-label={t.target} data-plan-symbol-target="" value={view.target ?? ''} onChange={(e) => session.setSymbolTarget(e.target.value === '' ? null : e.target.value)}>
            <option value="">{t.newCount}</option>
            {counts.map((m) => (
              <option key={m.id} value={m.id}>
                {t.targetOption(m.bezeichnung, m.seite, m.punkte.length)}
              </option>
            ))}
          </select>
        </label>
        {view.step !== 'rahmen' ? (
          <Button small kind="link" label={t.reframeTip} onClick={() => session.reframeSymbol()} data={{ 'data-plan-symbol-reframe': '' }}>
            {t.reframe}
          </Button>
        ) : null}
        <Button small kind="link" label={t.discardTip} onClick={() => session.endSymbolSearch()} data={{ 'data-plan-symbol-discard': '' }}>
          {t.discard}
        </Button>
        {/* what the strictness means and what the search cannot do: a tip, not a sentence on the surface (PF) */}
        <Explain text={`${strictnessSentence(view.strictness)} ${t.limits}`} data={{ 'data-plan-symbol-limits': '' }} />
      </Bar>
      {view.step === 'rahmen' ? (
        <Note data={{ 'data-plan-symbol-step': '' }}>
          {view.corner ? t.frameSecond : t.frameFirst}
          {view.corner ? null : <Explain text={t.frameFirstTip} />}
        </Note>
      ) : null}
      {view.step === 'suchen' && view.progress ? (
        <p data-plan-symbol-said="" role="status">
          {t.searching(view.progress.done, view.progress.of)}{' '}
          <Button small kind="link" label={t.stopTip} onClick={() => session.stopSymbolSearch()} data={{ 'data-plan-symbol-stop': '' }}>
            {t.stop}
          </Button>
        </p>
      ) : null}
      {view.step !== 'rahmen' ? <SearchSaid t={t} view={view} counted={counted.size} /> : null}
      {scans.length > 0 ? <Note data={{ 'data-plan-symbol-skipped': '' }}>{t.skippedScan(scans)}</Note> : null}
      {unread.map((s) => (
        <Note key={s.seite} data={{ 'data-plan-symbol-skipped': '' }}>
          {t.skippedRead(s.seite, s.grund)}
        </Note>
      ))}
      {view.proposals.length > 0 ? (
        <ul data-plan-symbol-list="" aria-label={t.list}>
          {view.proposals.map((p) => {
            const done = counted.has(p.id);
            const words = findDifference(p.fund);
            return (
              <li key={p.id} data-plan-symbol-item={done ? 'gezaehlt' : p.fund.vorlage ? 'vorlage' : 'vorschlag'} data-plan-symbol-chosen={view.chosen[p.id] && !done ? '' : undefined}>
                <label data-plan-input="">
                  <input type="checkbox" aria-label={t.choose(p.nr)} checked={!done && view.chosen[p.id] === true} disabled={done || view.step !== 'vorschlaege'} onChange={(e) => session.chooseSymbol(p.id, e.target.checked)} data-plan-symbol-choose={p.id} />
                </label>
                <Button small kind="link" label={t.showTip(p.nr, p.fund.seite)} onClick={() => session.goPage(p.fund.seite)} data={{ 'data-plan-symbol-show': p.id }}>
                  {t.proposalHead(p.nr, p.fund.seite)}
                </Button>
                <span data-plan-symbol-words="">{t.words([...(words.length > 0 ? words : [t.same]), ...(done ? [t.counted] : [])])}</span>
                <span data-plan-symbol-quality="">{findQuality(p.fund)}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
      {view.step === 'vorschlaege' && open.length > 0 ? (
        <Bar data={{ 'data-plan-symbol-actions': '' }}>
          <Button small kind="primary" label={t.takeTip} onClick={() => take('alle')} data={{ 'data-plan-symbol-take': 'alle' }}>
            {t.takeAll(open.length)}
          </Button>
          <Button small label={t.takeTip} disabled={unmirrored.length === 0 || unmirrored.length === open.length} onClick={() => take('ungespiegelt')} data={{ 'data-plan-symbol-take': 'ungespiegelt' }}>
            {t.takeUnmirrored(unmirrored.length)}
          </Button>
          <Button small label={t.takeTip} disabled={ticked.length === 0} onClick={() => take('gewaehlt')} data={{ 'data-plan-symbol-take': 'gewaehlt' }}>
            {t.takeChosen(ticked.length)}
          </Button>
        </Bar>
      ) : null}
    </section>
  );
}

/** What the search gave, in words: the template, the count of proposals (mirrored, already counted), where it stopped, or why nothing. */
function SearchSaid({ t, view, counted }: { t: ReturnType<typeof useDesign>['texts']['planviewer']['symbolSearch']; view: SymbolSearchView; counted: number }) {
  if (view.refusal !== null) {
    return (
      <Note data={{ 'data-plan-symbol-refusal': '' }}>{view.refusal === 'zu-viele' ? t.tooMany(MAX_FINDS) : t.refused(view.refusal)}</Note>
    );
  }
  const lines: string[] = [];
  if (view.template) lines.push(t.template(view.template.segmente, view.template.abgeschnitten));
  if (view.step === 'vorschlaege') {
    const all = view.proposals.length;
    if (all === 0) lines.push(t.nothing);
    else if (all === 1 && view.proposals[0]?.fund.vorlage) lines.push(t.onlyTemplate);
    else lines.push(t.found(all, view.proposals.filter((p) => p.fund.gespiegelt).length, counted));
    if (view.stopped) lines.push(t.stopped(view.stopped.done, view.stopped.of));
  }
  if (lines.length === 0) return null;
  return (
    <p data-plan-symbol-said="" role={view.step === 'vorschlaege' ? 'status' : undefined}>
      {lines.join(' ')}
    </p>
  );
}
