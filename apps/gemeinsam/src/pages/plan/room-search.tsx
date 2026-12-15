/**
 * „Raum per Klick“ (PW14), a panel under the plan's bar in both hosts (`PlanWorkspace`), open while „Fläche“ is in that
 * form (the session's `room`): which lines bound („dicken Linien · mittleren und dicken · allen Linien“, the one control
 * of the lines), how wide an opening is closed (metres where a confirmed scale holds, else mm on paper, and it says
 * so), then what to do (click into a room), the search, and the proposal — its area and perimeter, the openings closed
 * with their widths, an arc approximated, what to look at, and each inner outline as a proposed deduction with a tick
 * (ticked: taken with the mode „abziehen“; the sentence says that the decision is hers). „Übernehmen“ makes the area
 * „aus Raumerkennung“ as one undo step, „Ecken bearbeiten“ takes it over and chooses it, „Verwerfen“ makes nothing.
 * Without a closed boundary the reason stands, and where a wider gap would close the room, a button to search with it.
 *
 * A shared part: no class, no colour, no word of its own (`texts.planviewer.room`, and plaene's sentences for the
 * reasons, the hints and the widths); `data-plan-room-*` for the layout. Nothing here is said by colour alone.
 */
import { ARC_TOLERANCE_MM, BOUNDARY_RULES, type BoundaryRule, bridgesSentence, gapText, germanNumber, readGermanNumber } from '@lv-studio/plaene';
import { useEffect, useState } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { Bar, Button, Note, Segments } from '../../controls/kit.js';
import { Explain } from './explain.js';
import { type PlanSession, usePlan } from './session.js';

export function PlanRoomSearch({ session }: { session: PlanSession }) {
  const { texts, services } = useDesign();
  const t = texts.planviewer.room;
  const view = usePlan(session, (s) => (s.tool === 'flaeche' && s.shape === 'raum' ? s.room : null)) ?? null;
  // the gap's unit follows the scale that holds (at the click, or on the page): read with the calibrations
  usePlan(session, (s) => s.history.present.calibrations);
  usePlan(session, (s) => s.page);
  const paper = view ? session.roomGapOnPaper() : false;
  const gapNow = view ? (paper ? view.lueckePapier : view.lueckeM) : 0;
  const [typed, setTyped] = useState('');
  const shown = germanNumber(gapNow, paper ? 1 : 2);
  useEffect(() => setTyped(shown), [shown]);
  if (!view) return null;
  const apply = () => {
    const v = readGermanNumber(typed);
    if (v === null || !(v >= 0)) setTyped(shown);
    else session.setRoomGap(v);
  };
  const r = view.ergebnis;
  const m = view.meterJeEinheit;
  const m2 = (units: number) => (m === null ? null : `${germanNumber(units * m * m, 2)} m²`);
  const take = (edit: boolean) => {
    const made = session.confirmRoom(edit);
    if (!made) return;
    const said = t.taken(made.bezeichnung);
    session.say(said);
    services.reportMessage(said);
  };
  let perimeter: string | null = null;
  if (r?.ok && m !== null) {
    let u = 0;
    r.punkte.forEach((p, i) => {
      const q = r.punkte[(i + 1) % r.punkte.length] ?? p;
      u += Math.hypot(q.x - p.x, q.y - p.y);
    });
    perimeter = `${germanNumber(u * m, 2)} m`;
  }
  return (
    <section data-plan-room-search={view.suchen ? 'suchen' : r ? (r.ok ? 'vorschlag' : 'keiner') : 'klick'} aria-label={t.title} data-tip-anchor="raum-per-klick">
      <Bar data={{ 'data-plan-room-bar': '' }}>
        <b>{t.title}</b>
        <Segments
          label={t.lines}
          value={view.linien}
          options={BOUNDARY_RULES.map((rule) => [rule, t.linesWord[rule] ?? rule] as const)}
          onChoose={(rule: BoundaryRule) => session.setRoomLines(rule)}
          each="data-plan-room-lines"
        />
        <label data-plan-input="" title={t.gapTip}>
          <span>{t.gap}</span>
          <input
            aria-label={t.gap}
            data-plan-room-gap=""
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={apply}
            onKeyDown={(e) => {
              if (e.key === 'Enter') apply();
            }}
          />
          <span>{paper ? t.unitPaper : t.unitMetres}</span>
        </label>
        {paper ? <Explain text={t.paperNote} data={{ 'data-plan-room-paper': '' }} /> : null}
        {view.klick ? (
          <Button small kind="link" label={t.discardTip} onClick={() => session.discardRoom()} data={{ 'data-plan-room-discard': '' }}>
            {t.discard}
          </Button>
        ) : null}
        <Button small kind="link" label={t.closeTip} onClick={() => session.setShape('polygon')} data={{ 'data-plan-room-close': '' }}>
          {t.close}
        </Button>
        {/* what the search can and cannot do: a tip, not a sentence on the surface (PF) */}
        <Explain text={t.limits} data={{ 'data-plan-room-limits': '' }} />
      </Bar>
      {!view.klick ? (
        <Note data={{ 'data-plan-room-step': '' }}>
          {t.stepClick}
          <Explain text={t.stepClickTip} />
        </Note>
      ) : null}
      {view.suchen ? (
        <p data-plan-room-said="" role="status">
          {t.searching}
        </p>
      ) : null}
      {r && !view.suchen && !r.ok ? (
        <div data-plan-room-refusal="" role="status">
          <span>{r.grund}</span>{' '}
          {r.kleinsteLuecke !== null ? (
            <Button small label={t.retryTip} onClick={() => session.setRoomGap(r.kleinsteLuecke ?? 0)} data={{ 'data-plan-room-retry': '' }}>
              {t.retry(gapText(r.kleinsteLuecke, paper))}
            </Button>
          ) : null}
        </div>
      ) : null}
      {r?.ok && !view.suchen ? (
        <>
          <p data-plan-room-said="" role="status">
            {[t.found(m2(r.flaeche), perimeter, r.punkte.length), `${capital(bridgesSentence(r.bruecken.map((b) => b.breite), m === null))}.`, ...(r.bogenAngenaehert ? [t.arcs(germanNumber(ARC_TOLERANCE_MM, 2))] : []), t.notArea].join(' ')}
          </p>
          {r.hinweise.map((h) => (
            <Note key={h} data={{ 'data-plan-room-hint': '' }}>
              {h}
            </Note>
          ))}
          {r.durchOeffnung !== null ? (
            <Button small label={t.retryTip} onClick={() => session.setRoomGap(r.durchOeffnung ?? 0)} data={{ 'data-plan-room-retry': '' }}>
              {t.retry(gapText(r.durchOeffnung, paper))}
            </Button>
          ) : null}
          {r.loecher.length > 0 ? (
            <>
              <ul data-plan-room-list="" aria-label={t.holes}>
                {r.loecher.map((h, i) => (
                  <li key={`${h.punkte[0]?.x}-${h.punkte[0]?.y}`} data-plan-room-hole-item={view.abzuege[i] !== false ? 'abziehen' : 'nicht'}>
                    <label data-plan-input="">
                      <input type="checkbox" aria-label={t.holeTip(i + 1)} checked={view.abzuege[i] !== false} onChange={(e) => session.chooseRoomHole(i, e.target.checked)} data-plan-room-hole-choose={i + 1} />
                      <span>{t.holeItem(i + 1, m2(h.flaeche))}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <Explain text={t.holesSentence} data={{ 'data-plan-room-holes-said': '' }} />
            </>
          ) : null}
          <Bar data={{ 'data-plan-room-actions': '' }}>
            <Button small kind="primary" label={t.takeTip} onClick={() => take(false)} data={{ 'data-plan-room-take': '' }}>
              {t.take}
            </Button>
            <Button small label={t.editTip} onClick={() => take(true)} data={{ 'data-plan-room-edit': '' }}>
              {t.edit}
            </Button>
            <Button small kind="link" label={t.discardTip} onClick={() => session.discardRoom()} data={{ 'data-plan-room-discard': '' }}>
              {t.discard}
            </Button>
          </Bar>
        </>
      ) : null}
    </section>
  );
}

/** A sentence's first letter in capitals („keine Öffnung …“ → „Keine Öffnung …“). */
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
