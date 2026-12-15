/**
 * The window „Eigenschaften“ while nothing in the open Workflow is selected:
 * the open Workflow itself — its name, its kind, its LV (or the project), how many Bausteine it has and
 * the Baustein shown, and its phase. A selection left over from another Workflow is cleared by the layout
 * on a change of Workflow, so this is what the window shows after a tab, the LV list, the plus or a jump.
 * In the LV-Erstellung that is the open tab's Workflow node, shown as if chosen (15 Dec 2026): the track
 * around the tabs is no Workflow the planner opened.
 *
 * The LV-Erstellung itself (the track, `isLvTrack`; chosen as such from its line in the Projekt-Browser) is
 * never called „Workflow“ (15 Dec 2026): its type line is its kind's name („LV-Erstellung“,
 * `phaseLabel`) and the VE's name, then its phase, how many Workflows it holds and the one open; „Art“ and
 * „LV“ would only repeat the type line and are left out (`data-properties-lv-track` on the root).
 *
 * The phase is the one field to edit: a list of the project's phases (`phaseChoices`) and the layout's
 * lock sign beside it. Locked (`phaseLockOf`: by the planner, or the LV-Erstellung always, by its
 * kind) the list is set (grey) and cannot change; the lock is pressed and says the state in words
 * (its name and tooltip; for the LV-Erstellung the engine's reason, `phaseLockReason`, and it cannot
 * be unlocked). A change goes through the stack (`workflowPhaseSet`, `workflowPhaseLockSet`); a refusal
 * is reported in the engine's words.
 *
 * Built of the kit: the type line („Workflow“, or „LV-Erstellung“, and its name, no plaque), then its facts as set
 * fields, names right and values left, and a quiet note. Like every shared part it writes no class and
 * no colour of its own: the root is `data-properties` with `data-properties-kind="workflow"`, the name
 * `data-properties-name`, the facts `data-properties-workflow` (kind, lv, stations, station, phase), the
 * lock `data-properties-phase-lock` (`kind`, `set` or `open`); the words are the layout's
 * (`WorkflowPropertiesWords`), the lock's sign too (`lockSign`).
 */
import { phaseChoices, phaseLabel, stepsOfOpen, useStack, useStore } from '@lv-studio/app-state';
import { isLvTrack, phaseLockOf, phaseLockReason, trackTitle, workflowNodesOf } from '@lv-studio/stapel';
import { INPUT_NODE_ID, innerWorkflow, OUTPUT_NODE_ID, workflowKind } from '@lv-studio/workflow';
import type { ReactNode } from 'react';
import { useDesign } from '../controls/design.js';
import { Button, Field, FieldChoice, Fields, Note, TypeRow } from '../controls/kit.js';
import { useNavigation } from './frame.js';
import { stripWorkflows } from './tab-strip.js';
import { WorkflowInputs } from './workflow-inputs.js';

/** The words of the open Workflow in „Eigenschaften“, from the layout. */
export interface WorkflowPropertiesWords {
  /** The kind of thing in the type line („Workflow“). */
  type: string;
  kind: string;
  lv: string;
  /** The value of „LV“ for a project-wide Workflow. */
  projectWide: string;
  stations: string;
  /** The value of „Bausteine“ for a Workflow node: how many it holds besides IN and OUT, and which of those two stand there (NE16.4; only the ones that do are named). */
  stationsCount: (inner: number, boundaries: { in: boolean; out: boolean }) => string;
  station: string;
  /** The same two for the LV-Erstellung, which holds Workflows, not Bausteine: how many, and the one open. */
  workflows: string;
  workflow: string;
  /** For a Workflow node: what it stands in, the LV-Erstellung of its VE (its value „Bodenbelag · LV-Erstellung“, `trackTitle`). */
  within: string;
  /** Without an open Workflow. */
  none: string;
  /** The field of the Workflow's phase. */
  phase: string;
  /** The lock beside it, its name and tooltip by state: locked (a press unlocks), open (a press locks). */
  locked: string;
  open: string;
}

/**
 * The open Workflow: name, kind, LV, Bausteine, the Baustein shown (`station`, the layout's; or the open
 * Workflow node) and its phase with the lock (`lockSign`, the layout's sign of locking). `more`: the
 * layout's further fields of the Workflow, after these (the way to the table's Gliederung).
 *
 * `of` (NE1.3, a Workflow chosen as such, `select({ kind: 'workflow' })`): that Workflow instead of the open
 * one — a track itself (`node: null`), or one Workflow node of the LV-Erstellung: its name, its kind, its LV,
 * how many Bausteine it holds (IN and OUT named beside the number, NE16.4), the LV-Erstellung it stands in, and its inputs (`WorkflowInputs`).
 * Without `of`, in the LV-Erstellung with a tab open (`activeNode`), that Workflow node the same way, `more` after its fields.
 */
export function WorkflowProperties({
  words,
  station = null,
  lockSign,
  more,
  of,
}: {
  words: WorkflowPropertiesWords;
  station?: string | null;
  lockSign: ReactNode;
  more?: ReactNode;
  of?: { track: string; node: string | null };
}) {
  const { services } = useDesign();
  const nav = useNavigation();
  const stack = useStack((s) => s.stack);
  const active = useStack((s) => s.activeTrack);
  const activeNode = useStack((s) => s.activeNode);
  const live = useStore((s) => s.workflow);
  const track = useStack((s) => s.stack?.tracks.find((t) => t.id === (of?.track ?? s.activeTrack)) ?? null);
  const tradeName = useStack((s) => (track?.trade ? (s.stack?.trades.find((g) => g.id === track.trade)?.name ?? track.trade) : null));
  if (!track || !stack) return <Note>{words.none}</Note>;
  const lvTrack = isLvTrack(track);
  // The open track's graph is the engine's (a change in the Baukasten is there before the stack has it).
  const graphNodes = workflowNodesOf(track.id === active ? { workflow: live } : track);
  // Nothing chosen in the LV-Erstellung: its open tab, as if chosen; without one, the LV-Erstellung itself.
  const nodeId = of ? of.node : lvTrack && track.id === active ? activeNode : null;
  const node = nodeId ? graphNodes.find((n) => n.id === nodeId) : undefined;
  if (of?.node && !node) return <Note>{words.none}</Note>;
  if (node) {
    const all = innerWorkflow(node.block)?.blocks ?? [];
    const inner = all.filter((b) => b.definition !== INPUT_NODE_ID && b.definition !== OUTPUT_NODE_ID);
    return (
      <div data-properties="" data-properties-kind="workflow" data-properties-workflow-node={node.id}>
        <TypeRow kind={words.type} name={<span data-properties-name="">{node.label}</span>} data={{ 'data-properties-head': '' }} />
        <Fields>
          <Field name={words.kind} set data={{ 'data-properties-workflow': 'kind' }}>
            {node.kind ? workflowKind(node.kind).label : node.label}
          </Field>
          <Field name={words.lv} set data={{ 'data-properties-workflow': 'lv' }}>
            {tradeName ?? words.projectWide}
          </Field>
          <Field name={words.within} set data={{ 'data-properties-workflow': 'within' }}>
            {trackTitle(stack, track)}
          </Field>
          <Field name={words.stations} set data={{ 'data-properties-workflow': 'stations' }}>
            {words.stationsCount(inner.length, {
              in: all.some((b) => b.definition === INPUT_NODE_ID),
              out: all.some((b) => b.definition === OUTPUT_NODE_ID),
            })}
          </Field>
          {of ? null : more}
        </Fields>
        {/* NE6.0: what comes in at its IN, chosen here without the Baukasten (a file, or another Workflow's output). */}
        <WorkflowInputs node={node.id} />
      </div>
    );
  }
  const choices = phaseChoices(stack, track.id);
  const lock = phaseLockOf(track);
  const lockWord = lock === 'kind' ? (phaseLockReason(stack, track.id) ?? words.locked) : lock === 'set' ? words.locked : words.open;
  const report = (reason: string | null) => {
    if (reason) services.reportMessage(reason);
  };
  // The LV-Erstellung holds Workflow nodes (its own graph's, not the open track's tabs); any other track its steps or Bausteine.
  const steps = lvTrack ? [] : stepsOfOpen(nav);
  const nodes = steps.length > 0 ? [] : lvTrack ? graphNodes.map((n) => ({ label: n.label, active: track.id === active && n.id === activeNode })) : stripWorkflows(nav);
  const shown = steps.length > 0 ? (steps.find((s) => s.id === station)?.label ?? null) : (nodes.find((w) => w.active)?.label ?? null);
  return (
    <div data-properties="" data-properties-kind="workflow" {...(lvTrack ? { 'data-properties-lv-track': '' } : {})}>
      <TypeRow
        kind={lvTrack ? phaseLabel(track.phase) : words.type}
        name={<span data-properties-name="">{lvTrack ? (tradeName ?? track.name) : track.name}</span>}
        data={{ 'data-properties-head': '' }}
      />
      <Fields>
        {lvTrack ? null : (
          <Field name={words.kind} set data={{ 'data-properties-workflow': 'kind' }}>
            {phaseLabel(track.phase)}
          </Field>
        )}
        {lvTrack ? null : (
          <Field name={words.lv} set data={{ 'data-properties-workflow': 'lv' }}>
            {tradeName ?? words.projectWide}
          </Field>
        )}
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
        <Field name={steps.length > 0 ? words.stations : words.workflows} set data={{ 'data-properties-workflow': 'stations' }}>
          {String(steps.length + nodes.length)}
        </Field>
        {shown ? (
          <Field name={steps.length > 0 ? words.station : words.workflow} set data={{ 'data-properties-workflow': 'station' }}>
            {shown}
          </Field>
        ) : null}
        {more}
      </Fields>
    </div>
  );
}
