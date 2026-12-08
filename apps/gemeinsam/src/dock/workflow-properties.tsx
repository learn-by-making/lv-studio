/**
 * The window „Eigenschaften“ while nothing in the open Workflow is selected:
 * the open Workflow itself — its name, its kind, its LV (or the project), how many Stationen it has and
 * the Station shown, and its phase. A selection left over from another Workflow is cleared by the layout
 * on a change of Workflow, so this is what the window shows after a tab, the LV list, the plus or a jump.
 *
 * The phase is the one field to edit: a list of the project's phases (`phaseChoices`) and the layout's
 * lock sign beside it. Locked (`phaseLockOf`: by the planner, or the LV-Erstellung always, by its
 * kind) the list is set (grey) and cannot change; the lock is pressed and says the state in words
 * (its name and tooltip; for the LV-Erstellung the engine's reason, `phaseLockReason`, and it cannot
 * be unlocked). A change goes through the stack (`workflowPhaseSet`, `workflowPhaseLockSet`); a refusal
 * is reported in the engine's words.
 *
 * Built of the kit: the type line („Workflow“ and its name, no plaque), then its facts as set
 * fields, names right and values left, and a quiet note. Like every shared part it writes no class and
 * no colour of its own: the root is `data-properties` with `data-properties-kind="workflow"`, the name
 * `data-properties-name`, the facts `data-properties-workflow` (kind, lv, stations, station, phase), the
 * lock `data-properties-phase-lock` (`kind`, `set` or `open`); the words are the layout's
 * (`WorkflowPropertiesWords`), the lock's sign too (`lockSign`).
 */
import { phaseChoices, phaseLabel, stepsOfOpen, useStack } from '@lv-studio/app-state';
import { phaseLockOf, phaseLockReason } from '@lv-studio/stapel';
import type { ReactNode } from 'react';
import { useDesign } from '../controls/design.js';
import { Button, Field, FieldChoice, Fields, Note, TypeRow } from '../controls/kit.js';
import { useNavigation } from './frame.js';
import { stripWorkflows } from './tab-strip.js';

/** The words of the open Workflow in „Eigenschaften“, from the layout. */
export interface WorkflowPropertiesWords {
  /** The kind of thing in the type line („Workflow“). */
  type: string;
  kind: string;
  lv: string;
  /** The value of „LV“ for a project-wide Workflow. */
  projectWide: string;
  stations: string;
  station: string;
  /** Below the facts: how to see a Station's or a row's properties. */
  hint: string;
  /** Without an open Workflow. */
  none: string;
  /** The field of the Workflow's phase. */
  phase: string;
  /** The lock beside it, its name and tooltip by state: locked (a press unlocks), open (a press locks). */
  locked: string;
  open: string;
}

/**
 * The open Workflow: name, kind, LV, Stationen, the Station shown (`station`, the layout's; or the open
 * Workflow node) and its phase with the lock (`lockSign`, the layout's sign of locking). `more`: the
 * layout's further fields of the Workflow, after these (the way to the table's Gliederung).
 */
export function WorkflowProperties({ words, station = null, lockSign, more }: { words: WorkflowPropertiesWords; station?: string | null; lockSign: ReactNode; more?: ReactNode }) {
  const { services } = useDesign();
  const nav = useNavigation();
  const stack = useStack((s) => s.stack);
  const track = useStack((s) => s.stack?.tracks.find((t) => t.id === s.activeTrack) ?? null);
  const tradeName = useStack((s) => (track?.trade ? (s.stack?.trades.find((g) => g.id === track.trade)?.name ?? track.trade) : null));
  if (!track || !stack) return <Note>{words.none}</Note>;
  const choices = phaseChoices(stack, track.id);
  const lock = phaseLockOf(track);
  const lockWord = lock === 'kind' ? (phaseLockReason(stack, track.id) ?? words.locked) : lock === 'set' ? words.locked : words.open;
  const report = (reason: string | null) => {
    if (reason) services.reportMessage(reason);
  };
  const steps = stepsOfOpen(nav);
  const nodes = steps.length > 0 ? [] : stripWorkflows(nav);
  const shown = steps.length > 0 ? (steps.find((s) => s.id === station)?.label ?? null) : (nodes.find((w) => w.active)?.label ?? null);
  return (
    <div data-properties="" data-properties-kind="workflow">
      <TypeRow kind={words.type} name={<span data-properties-name="">{track.name}</span>} data={{ 'data-properties-head': '' }} />
      <Fields>
        <Field name={words.kind} set data={{ 'data-properties-workflow': 'kind' }}>
          {phaseLabel(track.phase)}
        </Field>
        <Field name={words.lv} set data={{ 'data-properties-workflow': 'lv' }}>
          {tradeName ?? words.projectWide}
        </Field>
        <FieldChoice
          name={words.phase}
          value={choices.find((c) => c.current)?.id ?? ''}
          options={choices.map((c) => [c.id, c.name] as const)}
          disabled={lock !== null}
          onChoose={(phase) => report(useStack.getState().workflowPhaseSet(track.id, phase))}
          data={{ 'data-properties-workflow': 'phase' }}
          after={
            <Button
              small
              label={lockWord}
              pressed={lock !== null}
              disabled={lock === 'kind'}
              onClick={() => report(useStack.getState().workflowPhaseLockSet(track.id, lock === null))}
              data={{ 'data-properties-phase-lock': lock ?? 'open' }}
            >
              {lockSign}
            </Button>
          }
        />
        <Field name={words.stations} set data={{ 'data-properties-workflow': 'stations' }}>
          {String(steps.length + nodes.length)}
        </Field>
        {shown ? (
          <Field name={words.station} set data={{ 'data-properties-workflow': 'station' }}>
            {shown}
          </Field>
        ) : null}
        {more}
      </Fields>
      <Note>{words.hint}</Note>
    </div>
  );
}
