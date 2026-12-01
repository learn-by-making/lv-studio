/**
 * The window „Eigenschaften“ while nothing in the open Workflow is selected:
 * the open Workflow itself — its name, its kind, its LV (or the project), how many Stationen it has and
 * the Station shown. A selection left over from another Workflow is cleared by the layout on a change
 * of Workflow, so this is what the window shows after a tab, the LV list, the plus or a jump.
 *
 * Like every shared part it writes no class and no colour of its own: the root is `data-properties`
 * with `data-properties-kind="workflow"`, the facts `data-properties-workflow` (name, kind, lv,
 * stations, station); the words are the layout's (`WorkflowPropertiesWords`).
 */
import { phaseLabel, stepsOfOpen, useStack } from '@lv-studio/app-state';
import { useDesign } from './design.js';
import { useNavigation } from './frame.js';
import { stripWorkflows } from './tab-strip.js';

/** The words of the open Workflow in „Eigenschaften“, from the layout. */
export interface WorkflowPropertiesWords {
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
}

/** The open Workflow: name, kind, LV, Stationen and the Station shown (`station`, the layout's; or the open Workflow node). */
export function WorkflowProperties({ words, station = null }: { words: WorkflowPropertiesWords; station?: string | null }) {
  const { classes } = useDesign();
  const nav = useNavigation();
  const track = useStack((s) => s.stack?.tracks.find((t) => t.id === s.activeTrack) ?? null);
  const tradeName = useStack((s) => (track?.trade ? (s.stack?.trades.find((g) => g.id === track.trade)?.name ?? track.trade) : null));
  if (!track) return <p className={classes.quiet}>{words.none}</p>;
  const steps = stepsOfOpen(nav);
  const nodes = steps.length > 0 ? [] : stripWorkflows(nav);
  const shown = steps.length > 0 ? (steps.find((s) => s.id === station)?.label ?? null) : (nodes.find((w) => w.active)?.label ?? null);
  const fact = (key: string, term: string, value: string) => [
    <dt key={`${key}-t`}>{term}</dt>,
    <dd key={`${key}-d`} data-properties-workflow={key}>
      {value}
    </dd>,
  ];
  return (
    <div data-properties="" data-properties-kind="workflow">
      <p data-properties-head="">
        <span className={classes.strong} data-properties-name="">
          {track.name}
        </span>
      </p>
      <dl>
        {fact('kind', words.kind, phaseLabel(track.phase))}
        {fact('lv', words.lv, tradeName ?? words.projectWide)}
        {fact('stations', words.stations, String(steps.length + nodes.length))}
        {shown ? fact('station', words.station, shown) : null}
      </dl>
      <p className={classes.quiet}>{words.hint}</p>
    </div>
  );
}
