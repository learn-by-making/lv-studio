/**
 * „Phasen bearbeiten“ as a shared part: the
 * project's phases as a list — rename in place, move up and down, remove an empty one, add one.
 * Every change goes through `useStapel` into the pure functions of `@lv-studio/stapel`, which
 * decide and give the reason; this part only shows it. A phase that still holds workflows keeps
 * its remove button switched off, with the reason written beside it (never by colour alone).
 * Below the list, each workflow can be put into another phase; a workflow whose phase is locked (the
 * LV-Erstellung always, `phaseLockOf`) shows its phase with the word „gesperrt“ and the engine's reason
 * (`phaseLockReason`) instead of the choice.
 */
import { useStack } from '@lv-studio/app-state';
import {
  type ProcessPhase,
  removePhaseProblem,
  phaseIdOfTrack,
  phaseIndex,
  phaseLockReason,
  phasesOf,
  type ProjectStack,
  trackTitle,
  workflowsOfPhase,
} from '@lv-studio/stapel';
import { useEffect, useState } from 'react';
import { useDesign } from '../controls/design.js';

/** The name of one phase: saved when left or on Enter, so typing is not cut short. */
function NameField({ id, name, onReason }: { id: string; name: string; onReason: (g: string | null) => void }) {
  const { ui, texts, services } = useDesign();
  const t = texts.phases;
  const [text, setText] = useState(name);
  useEffect(() => setText(name), [name]);
  const done = () => {
    if (text.trim() === name) return setText(name);
    const reason = useStack.getState().phaseUmbenennen(id, text);
    onReason(reason);
    if (reason) setText(name);
    else services.reportMessage(t.renamed(text.trim()));
  };
  return <ui.Input label={t.nameOf(name)} value={text} onChange={setText} onDone={done} />;
}

/**
 * „Workflows zuordnen“: each workflow of the open Gewerk and each project-wide one
 * with „Phase: [Auswahl]“. The choice goes through `setWorkflowPhase`; an empty phase is in the
 * list too, so a workflow can be put into it. A locked one has no choice: its phase, „gesperrt“, and
 * why (`data-phase-locked`).
 */
function AssignWorkflows({ stack, phases, onReason }: { stack: ProjectStack; phases: readonly ProcessPhase[]; onReason: (g: string | null) => void }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.phases;
  const activeTrack = useStack((s) => s.activeTrack);
  const activeTrade = useStack((s) => s.activeTrade);
  const trade = stack.tracks.find((s) => s.id === activeTrack)?.trade ?? activeTrade ?? stack.trades[0]?.id ?? null;
  const tracks = stack.tracks.filter((s) => s.trade === null || s.trade === trade).sort((a, b) => phaseIndex(a.phase) - phaseIndex(b.phase));
  const options = phases.map((p) => ({ value: p.id, label: p.name }));
  const set = (trackId: string, title: string, phaseId: string) => {
    const reason = useStack.getState().workflowPhaseSet(trackId, phaseId);
    onReason(reason);
    if (!reason) services.reportMessage(t.assigned(title, phases.find((p) => p.id === phaseId)?.name ?? phaseId));
  };
  return (
    <div data-workflows-zuordnen="">
      <p className={classes.quiet}>
        <b>{t.assignTitle}</b> · {t.assignLead}
      </p>
      {tracks.length === 0 ? (
        <p className={classes.quiet}>{t.noWorkflows}</p>
      ) : (
        <ui.Table
          data={{ 'data-zuordnen-liste': '' }}
          columns={[
            { key: 'workflow', label: t.assignColumns.workflow },
            { key: 'phase', label: t.assignColumns.phase },
          ]}
          rows={tracks.map((s) => {
            const title = trackTitle(stack, s);
            const locked = phaseLockReason(stack, s.id);
            return {
              key: s.id,
              cells: {
                workflow: title,
                phase: locked ? (
                  <span data-workflow-phase={s.id} data-phase-locked="" title={locked}>
                    {phases.find((p) => p.id === phaseIdOfTrack(s))?.name} · {t.locked}
                  </span>
                ) : (
                  <span data-workflow-phase={s.id}>
                    <ui.Choice label={t.phaseOf(title)} name={`phase-${s.id}`} value={phaseIdOfTrack(s)} options={options} list onChoice={(id) => set(s.id, title, id)} />
                  </span>
                ),
              },
            };
          })}
        />
      )}
    </div>
  );
}

/** The list of phases with its actions and „Phase anlegen“. */
export function EditPhases() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.phases;
  const stack = useStack((s) => s.stack);
  const [fresh, setNew] = useState('');
  const [reason, setReason] = useState<string | null>(null);
  if (!stack) {
    return (
      <ui.Section title={t.title} data={{ 'data-phasen-bearbeiten': '' }}>
        <p className={classes.quiet}>{t.noProject}</p>
      </ui.Section>
    );
  }
  const phases = phasesOf(stack);
  const sp = () => useStack.getState();
  const create = () => {
    const name = fresh.trim();
    const id = sp().phaseCreate(name);
    if (id === null) return setReason(sp().message);
    setReason(null);
    setNew('');
    services.reportMessage(t.created(name));
  };
  const remove = (id: string, name: string) => {
    if (services.confirm && !services.confirm(t.removeQuestion(name))) return;
    const g = sp().phaseRemove(id);
    setReason(g);
    if (!g) services.reportMessage(t.removed(name));
  };
  return (
    <ui.Section title={t.title} lead={t.lead} data={{ 'data-phasen-bearbeiten': '' }}>
      {reason ? (
        <ui.Hint kind="meldung" data={{ 'data-phasen-grund': '' }}>
          {reason}
        </ui.Hint>
      ) : null}
      <ui.Table
        data={{ 'data-phasen-liste': '' }}
        columns={[
          { key: 'nr', label: t.columns.number, count: true },
          { key: 'name', label: t.columns.name },
          { key: 'workflows', label: t.columns.workflows },
          { key: 'reihenfolge', label: t.columns.order },
          { key: 'entfernen', label: t.columns.remove },
        ]}
        rows={phases.map((p, i) => {
          const problem = removePhaseProblem(stack, p.id);
          return {
            key: p.id,
            cells: {
              nr: String(i + 1),
              name: <NameField id={p.id} name={p.name} onReason={setReason} />,
              workflows: t.workflows(workflowsOfPhase(stack, p.id).length),
              reihenfolge: (
                <ui.Row kind="aktionen">
                  <ui.Button kind="link" label={t.upOf(p.name)} disabled={i === 0} data={{ 'data-phase-hoch': p.id }} onClick={() => setReason(sp().phaseMove(p.id, 'hoch'))}>
                    {t.up}
                  </ui.Button>
                  <ui.Button
                    kind="link"
                    label={t.downOf(p.name)}
                    disabled={i === phases.length - 1}
                    data={{ 'data-phase-runter': p.id }}
                    onClick={() => setReason(sp().phaseMove(p.id, 'runter'))}
                  >
                    {t.down}
                  </ui.Button>
                </ui.Row>
              ),
              entfernen: (
                <>
                  <ui.Button kind="link" label={t.removeOf(p.name)} disabled={problem !== null} data={{ 'data-phase-entfernen': p.id }} onClick={() => remove(p.id, p.name)}>
                    {t.remove}
                  </ui.Button>
                  {problem ? (
                    <span className={`${classes.quiet} ${classes.small}`} data-phase-gesperrt={p.id}>
                      {' '}
                      {problem}
                    </span>
                  ) : null}
                </>
              ),
            },
          };
        })}
      />
      <div data-phase-neu="">
        <ui.Row kind="aktionen">
          <ui.Input label={t.newName} placeholder={t.newPlaceholder} value={fresh} onChange={setNew} onEnter={create} />
          <ui.Button kind="haupt" disabled={fresh.trim() === ''} data={{ 'data-phase-anlegen': '' }} onClick={create}>
            {t.create}
          </ui.Button>
        </ui.Row>
      </div>
      <AssignWorkflows stack={stack} phases={phases} onReason={setReason} />
    </ui.Section>
  );
}
