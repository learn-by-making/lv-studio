/**
 * „Seiten benennen“ (PW11) in the window „Seiten“: the three fields of the title block asked for one after the other
 * (drawn on the plan by two corners, `PlanCanvas`), then the proposal as a table — page, Plannummer, Titel, Index and
 * the name, each cell editable — with what could not be read in words, „Übernehmen“, „Erneut lesen“, „Felder neu
 * aufziehen“, „Namen entfernen“ and „Planliste (Excel)“. Everything is computed in plaene (`page-names.ts`); the session
 * holds the fields and the names in its marking state (undo, the marking file) and the rows while they are changed.
 * A shared part of both hosts: no class, no colour, no word of its own. A page without a name says „ohne Namen“ and its
 * reason, never by colour alone.
 */
import { NAME_FIELD_KINDS, type NameFieldKind, nameMisses, planListName, planListXlsx } from '@lv-studio/plaene';
import { useState } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { download } from '../../controls/download.js';
import { Button, Note } from '../../controls/kit.js';
import { Explain } from './explain.js';
import { type PlanSession, usePlan } from './session.js';

const CELLS: readonly (NameFieldKind | 'name')[] = ['plannummer', 'titel', 'index', 'name'];

export function PlanPageNames({ session }: { session: PlanSession }) {
  const { texts, services } = useDesign();
  const w = texts.planviewer.pageNames;
  const naming = usePlan(session, (s) => s.naming) ?? null;
  const fields = usePlan(session, (s) => s.history.present.nameFields);
  const names = usePlan(session, (s) => s.history.present.pageNames) ?? [];
  const [said, setSaid] = useState<string | null>(null);
  if (!naming) return null;
  const tell = (s: string | null) => {
    setSaid(s);
    if (s) services.reportMessage(s);
  };
  const step = naming.step;
  const rows = naming.rows;
  const planList = () => {
    if (names.length === 0) {
      tell(w.planListNone);
      return;
    }
    const name = planListName(session.name);
    download(name, planListXlsx(names, session.name), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    tell(w.planListSaved(name, names.length));
  };
  const misses = rows ? nameMisses(rows) : [];
  const named = rows ? rows.filter((r) => r.name.trim() !== '').length : 0;
  return (
    <div data-plan-pages-panel="benennen" data-plan-naming={step} role="group" aria-label={w.head} data-tip-anchor="seiten-benennen">
      <b>
        {w.head}
        {/* how the names are read: a tip, not a sentence on the surface (PF) */}
        <Explain text={w.rule} data={{ 'data-plan-names-rule': '' }} />
      </b>
      <ol data-plan-name-steps="" aria-label={w.steps}>
        {NAME_FIELD_KINDS.map((k) => (
          <li key={k} data-plan-name-step={k} aria-current={step === k ? 'step' : undefined}>
            {w.fieldState(w.fieldWord[k] ?? k, fields?.[k] ? fields.seite : null, k === 'index')}
            {step === k ? ` · ${w.current}` : ''}
          </li>
        ))}
      </ol>
      {step !== 'liste' ? (
        <>
          <Note data={{ 'data-plan-name-ask': step }}>
            <strong>{w.ask[step]}</strong> {w.corner(naming.corner !== null)}
          </Note>
          {step === 'index' ? (
            <Button small label={w.skipIndexTip} onClick={() => void session.skipIndex()} data={{ 'data-plan-names-action': 'ohne-index' }}>
              {w.skipIndex}
            </Button>
          ) : null}
          <Button small kind="link" onClick={() => session.endNaming()} data={{ 'data-plan-names-action': 'abbrechen' }}>
            {w.cancel}
          </Button>
        </>
      ) : naming.reading ? (
        <Note data={{ 'data-plan-names-reading': '' }}>{w.reading}</Note>
      ) : !rows ? (
        <>
          <Note>{w.noFields}</Note>
          <Button small onClick={() => session.redrawNameFields()} data={{ 'data-plan-names-action': 'felder' }}>
            {w.drawFields}
          </Button>
        </>
      ) : (
        <>
          <div data-plan-names-table-wrap="">
            <table data-plan-names-table="" aria-label={w.table}>
              <thead>
                <tr>
                  <th scope="col">{w.column.seite}</th>
                  {CELLS.map((c) => (
                    <th key={c} scope="col">
                      {w.column[c]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.seite} data-plan-name-row={r.seite} data-plan-name-missing={r.name.trim() === '' ? '' : undefined}>
                    <th scope="row">
                      {r.seite}
                      {/* PW15: read from a scan's recognised text */}
                      {r.erkannt ? <span data-plan-name-recognised="">{` · ${texts.planviewer.recognition.mark}`}</span> : null}
                    </th>
                    {CELLS.map((c) => (
                      <td key={c}>
                        <input
                          value={r[c]}
                          placeholder={c === 'name' ? w.noName : undefined}
                          aria-label={w.cell(w.column[c] ?? c, r.seite)}
                          title={c === 'name' && r.problem ? w.problem(r.seite, r.problem) : undefined}
                          onChange={(e) => session.editNameRow(r.seite, c, e.target.value)}
                          data-plan-name-cell={c}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Note data={{ 'data-plan-names-summary': '' }}>{w.summary(named, rows.length)}</Note>
          {misses.length > 0 ? (
            <ul data-plan-name-misses="">
              {misses.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          ) : null}
          <span role="group" aria-label={w.head} data-plan-names-actions="">
            <Button small kind="primary" label={w.applyTip} onClick={() => tell(w.applied(session.applyNames(), rows.length))} data={{ 'data-plan-names-action': 'uebernehmen' }}>
              {w.apply}
            </Button>
            <Button small label={w.rereadTip} onClick={() => void session.readNames(true)} data={{ 'data-plan-names-action': 'erneut-lesen' }}>
              {w.reread}
            </Button>
            <Button small label={w.redrawFieldsTip} onClick={() => session.redrawNameFields()} data={{ 'data-plan-names-action': 'felder' }}>
              {w.redrawFields}
            </Button>
            <Button
              small
              disabled={names.length === 0}
              label={w.removeTip}
              onClick={() => {
                session.removeNames();
                tell(w.removed);
              }}
              data={{ 'data-plan-names-action': 'entfernen' }}
            >
              {w.remove}
            </Button>
            <Button small disabled={names.length === 0} label={names.length === 0 ? w.planListNone : w.planListTip} onClick={planList} data={{ 'data-plan-names-action': 'planliste' }}>
              {w.planList}
            </Button>
            <Button small kind="link" label={w.closeTip} onClick={() => session.endNaming()} data={{ 'data-plan-names-action': 'schliessen' }}>
              {w.close}
            </Button>
          </span>
        </>
      )}
      {said ? (
        <p data-plan-pages-said="" role="status">
          {said}
        </p>
      ) : null}
    </div>
  );
}
