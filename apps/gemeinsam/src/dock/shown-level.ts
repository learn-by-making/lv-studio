/**
 * Where the planner stands, for the Baukasten, the Fahrplan and the window „Workflow“ at once (NE3):
 * the one level they all show. It is the Baukasten's place (`kitPath` in the store), read from the
 * live graph of the open Spur (`useStore.workflow`, never the stack's copy, which a Baukasten edit
 * reaches only when it is written back), and its blocks come from the one derivation `levelView()`.
 * Nothing is kept here, so a change in the Baukasten is in all three pictures at once.
 *
 * Two levels go together (C2 of the run NE): the open Workflow (default: `kitPath` is its node), and one
 * level up, entered on purpose, all Workflows of the Vergabeeinheit and the wires between them (the top
 * level of its LV-Erstellung, `kitPath` empty). The Baukasten's project level (its crumb „Projekt“) counts
 * as the upper level for the Fahrplan and the window: a Fahrplan of the whole project does not exist.
 * One navigation moves all three: the Baukasten's crumbs and `kitJump`, a Workflow opened anywhere
 * (`openTrack(track, [node])`), the Fahrplan's row „Ebene“.
 */
import { isBoundary, type NavTarget, type NodeState, nodeStates, useStack, useStore } from '@lv-studio/app-state';
import { isLvTrack, type Track, workflowNodesOf } from '@lv-studio/stapel';
import { type LevelView, levelView, reportId, WORKFLOW_NODE_ID, workflowAtPath } from '@lv-studio/workflow';
import { useMemo } from 'react';
import { navigate } from './frame.js';
import { surfaceTarget } from './level.js';
import { useRunBase } from './node.js';
import { projectLevelNow, useProjectLevel } from './project-graph.js';
import { useRunMarks } from './refresh.js';
import { select } from './selection.js';
import { stationPage } from './workflow-tabs.js';

export interface ShownLevel {
  /** The open Spur, as the stack holds it (name, Gewerk, phase); its graph is the live one below. */
  track: Track;
  /** The level's path in the Spur's graph: the Baukasten's, or the top level while its project level is shown. */
  path: readonly string[];
  /** The level above the open Workflow: the top level of an LV-Erstellung that has Workflow nodes. */
  upper: boolean;
  /** The level's blocks in the order of the run and its wires (`levelView`). */
  view: LevelView;
  /** The Spur's top level (its Workflow nodes in the order of the run), for the window's rows. */
  top: LevelView;
}

/** The level the Baukasten, the Fahrplan and the window „Workflow“ show now; null without an open Spur. */
export function useShownLevel(): ShownLevel | null {
  const stack = useStack((s) => s.stack);
  const active = useStack((s) => s.activeTrack);
  const live = useStore((s) => s.workflow);
  const kitPath = useStore((s) => s.kitPath);
  const projectShown = useProjectLevel();
  return useMemo(() => shownLevelOf(stack, active, live, kitPath, projectShown), [stack, active, live, kitPath, projectShown]);
}

/** The shown level from the stores' values (the hook's and `shownLevelNow`'s one derivation). */
function shownLevelOf(
  stack: ReturnType<typeof useStack.getState>['stack'],
  active: string | null,
  live: ReturnType<typeof useStore.getState>['workflow'],
  kitPath: readonly string[],
  projectShown: boolean,
): ShownLevel | null {
  const track = stack?.tracks.find((t) => t.id === active);
  if (!track) return null;
  const lv = isLvTrack(track) && live.blocks.some((b) => b.definition === WORKFLOW_NODE_ID);
  const path = projectShown && lv ? [] : kitPath;
  return { track, path, upper: lv && path.length === 0, view: levelView(live, path), top: levelView(live, []) };
}

/** The shown level outside React (a layout's command reads it once). */
export function shownLevelNow(): ShownLevel | null {
  const sp = useStack.getState();
  const st = useStore.getState();
  return shownLevelOf(sp.stack, sp.activeTrack, st.workflow, st.kitPath, projectLevelNow());
}

/** The state of every block of the shown level (`nodeStates`, as the Baukasten's nodes have it), by id. */
export function useLevelStates(level: ShownLevel | null): Map<string, NodeState> {
  const live = useStore((s) => s.workflow);
  const report = useStore((s) => s.runReport);
  const base = useRunBase();
  const marks = useRunMarks();
  const path = level?.path;
  return useMemo(
    () => (path ? nodeStates({ workflow: workflowAtPath(live, path), report, path, state: base, marks }) : new Map<string, NodeState>()),
    [live, path, report, base, marks],
  );
}

/**
 * Open block `id` of the shown level, wherever it is clicked (a stop of the Fahrplan, a row of the window
 * „Workflow“): a block with a page opens it (`surfaceTarget`); a block of a Workflow without a page shows
 * what it gave (the general view, as a row of the window does); anything else is chosen in the Baukasten.
 * Two never lead anywhere (NF1): a Workflow of the upper level is only chosen, so „Eigenschaften“ shows it —
 * Workflows are switched by the tabs alone —, and IN or OUT is only chosen — the caller lists its files in
 * place (`BoundaryFiles`), the Baukasten is reached only by its own sign. Each way chooses the block, so
 * „Eigenschaften“ shows it.
 */
export function openLevelBlock(level: ShownLevel, id: string): void {
  const { track, path } = level;
  const block = level.view.blocks.find((b) => b.id === id);
  if (!block) return;
  const trade = track.trade ?? null;
  const base = { kind: 'workflow', phase: track.phase, track: track.id, trade } as const;
  if (level.upper && block.definition === WORKFLOW_NODE_ID && workflowNodesOf({ workflow: useStore.getState().workflow }).some((n) => n.id === id)) {
    select({ kind: 'workflow', track: track.id, node: id });
    return;
  }
  const node = path[0] ?? null;
  if (isBoundary(block)) {
    select({ kind: 'block', track: track.id, node: path.length === 1 ? node : null, id, reportId: reportId(path, id) });
    return;
  }
  const target: NavTarget | null = level.upper ? null : surfaceTarget(id);
  if (target) {
    navigate(target);
    return;
  }
  if (isLvTrack(track) && node && path.length === 1 && stationPage(block.definition) === null) {
    navigate({ ...base, node, station: id });
    return;
  }
  // Chosen in the Baukasten (a deeper level is the Baukasten's already: no jump that would leave it).
  if (path.length <= 1) navigate({ ...base, node, station: id, kit: true });
  select({ kind: 'block', track: track.id, node: path.length === 1 ? node : null, id, reportId: reportId(path, id), view: 'kit' });
}
