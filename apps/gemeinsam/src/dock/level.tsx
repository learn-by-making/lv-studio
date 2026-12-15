import { type NavTarget, useStack, useStore } from '@lv-studio/app-state';
import { ALL_PHASES, isLvKind, isOldLvKind } from '@lv-studio/stapel';
import {
  allBlocks,
  instanceLabel,
  pathNames,
  reportId,
  WORKFLOW_NODE_ID,
  workflowAtPath,
} from '@lv-studio/workflow';
import type { ReactNode } from 'react';
import { surfaceOf } from '../blocks/index.js';
import { useDesign } from '../controls/design.js';
import { ProjectCrumb } from './project-graph.js';
import { navigate } from './frame.js';
import { openPageWindow } from './page-window.js';
import { KIT_WINDOW_ID, minimizeWindow } from './window-frame.js';
import { stationPage } from './workflow-tabs.js';

/**
 * The station of the phase `phase` that shows the page of a block of `definition`, or `null`: the
 * first of its record's `stations` the phase has.
 */
export function stationForBlock(definition: string, phase: string): string | null {
  // The LV-Erstellung (`lvprojekt/4`) holds the workflows of the old LV kinds: their stations count.
  const steps = ALL_PHASES.filter((p) => p.key === phase || (isLvKind(phase) && isOldLvKind(p.key))).flatMap((p) => p.steps);
  return (surfaceOf(definition)?.stations ?? []).find((id) => steps.some((s) => s.id === id)) ?? null;
}

/**
 * Where the page (the surface) of block `id` on the Baukasten's level is, as a navigation target, or
 * `null` when it has none: in the LV track inside a Workflow node the block itself at that node
 * (`stationPage`), else the station of the open Spur's kind that shows it (`stationForBlock`).
 * „Seite öffnen“, „Oberfläche öffnen“ and a double-click on an Arbeitsbaustein all ask here.
 */
export function surfaceTarget(id: string): NavTarget | null {
  const sp = useStack.getState();
  const st = useStore.getState();
  const track = sp.stack?.tracks.find((x) => x.id === sp.activeTrack);
  const block = workflowAtPath(st.workflow, st.kitPath).blocks.find((b) => b.id === id);
  if (!track || !block || block.definition === WORKFLOW_NODE_ID) return null;
  const lvNode = isLvKind(track.phase) ? (st.kitPath[0] ?? null) : null;
  if (lvNode) {
    return stationPage(block.definition) !== null
      ? { kind: 'workflow', phase: track.phase, track: track.id, trade: track.trade ?? null, station: block.id, node: lvNode }
      : null;
  }
  const station = stationForBlock(block.definition, track.phase);
  return station ? { kind: 'workflow', phase: track.phase, track: track.id, trade: track.trade ?? null, station } : null;
}

let surfaceInWindow: () => boolean = () => false;

/**
 * The layout's answer whether a surface opens in a window of its own instead of the middle (the
 * frame: while the Baukasten fills the work area, „Oberfläche öffnen“ opens a large floating window
 * over it). Without it the surface opens in the middle.
 */
export function setSurfaceInWindow(ask: () => boolean): void {
  surfaceInWindow = ask;
}

/**
 * Open block `id`'s surface; false when it has none (its settings are in the node's window). The
 * page opens in the main view, so the Baukasten window goes small (its bar at the foot), or the page
 * would lie under it and nothing seems to happen.
 */
export function openSurface(id: string): boolean {
  // The layout may want the surface in a window of its own now (the frame: Baukasten in Vollbild).
  if (surfaceInWindow() && openSurfaceWindow(id)) return true;
  const target = surfaceTarget(id);
  if (target) {
    navigate(target);
    minimizeWindow(KIT_WINDOW_ID);
  }
  return target !== null;
}

/**
 * Open block `id`'s page in a window of its own and stay in the Baukasten; false when it
 * cannot stand there — no page, or a page that is still the layout's own (outside the LV track).
 */
export function openSurfaceWindow(id: string): boolean {
  const target = surfaceTarget(id);
  if (target?.kind !== 'workflow' || !target.node) return false;
  const st = useStore.getState();
  const block = workflowAtPath(st.workflow, st.kitPath).blocks.find((b) => b.id === id);
  const page = stationPage(block?.definition);
  if (!block || !page) return false;
  openPageWindow({ key: `${target.track}/${target.node}/${id}`, page, name: instanceLabel(block), block: reportId(st.kitPath, id) });
  return true;
}

/**
 * The level line above a Baukasten: where the planner stands inside Workflow nodes and the way back out. The search
 * over every level is gone (NF2, 13 Dec 2026): the Baukasten shows one level, Workflows are switched by their
 * tabs. What can be done with chosen Bausteine is in their right-click menu and in „Eigenschaften“ (`KitMenu`,
 * `ChosenBlocksProperties`): the row of the choice went (14 Dec 2026).
 */
export function WorkflowLevel({
  action,
}: {
  /** The Baukasten's primary action („Baustein“), at the end of the row: the top right of the Baukasten's own area. */
  action?: ReactNode;
} = {}) {
  const { ui, texts, classes } = useDesign();
  const t = texts.level;
  const workflow = useStore((s) => s.workflow);
  const path = useStore((s) => s.kitPath);
  const trade = useStack((s) => {
    const track = s.stack?.tracks.find((x) => x.id === s.activeTrack);
    return track?.trade ? (s.stack?.trades?.find((g) => g.id === track.trade) ?? null) : null;
  });
  const names = pathNames(workflow, path);
  const nested = allBlocks(workflow).some((f) => f.block.definition === WORKFLOW_NODE_ID);
  // The top of an LV-Erstellung is its VE's level: the Fahrplan's row „Ebene“ names it the same.
  const top = (nested && trade?.name) || t.top;
  // The crumb up to the project level stands even when there is nothing else to show.
  if (names.length === 0 && !nested) {
    return (
      <div data-workflow-ebene="">
        <div data-level-head="">
          <nav aria-label={t.path} data-level-crumbs="">
            <ProjectCrumb />
          </nav>
          {action}
        </div>
      </div>
    );
  }

  return (
    <div data-workflow-ebene="">
      {/* One line: the crumbs „Projekt › Workflow › …“ on the left, the Baukasten's action on the right. */}
      <div data-level-head="">
        <nav aria-label={t.path} data-level-crumbs="">
          <ProjectCrumb />
          {names.length > 0 || nested ? (
            <span data-pfad="">
              {' › '}
              {/* The top of the Spur: with Workflow nodes, all Workflows of the VE, named by the VE (NE3); current when shown. */}
              {names.length === 0 ? (
                <span className={classes.strong} aria-current="location" data-level-top="">
                  {top}
                </span>
              ) : (
                <ui.Button kind="link" data={{ 'data-level-top': '' }} onClick={() => useStore.getState().kitOut(0)}>
                  {top}
                </ui.Button>
              )}
              {names.map((n, i) => (
                <span key={`${n.id}-${i}`}>
                  {' › '}
                  {i === names.length - 1 ? (
                    <span className={classes.strong} aria-current="location">
                      {n.name}
                    </span>
                  ) : (
                    <ui.Button kind="link" onClick={() => useStore.getState().kitOut(i + 1)}>
                      {n.name}
                    </ui.Button>
                  )}
                </span>
              ))}
            </span>
          ) : null}
        </nav>
        {action}
      </div>
    </div>
  );
}

/**
 * The way from „Eigenschaften“ to block `id`'s page: „Seite öffnen“ (`surfaceTarget`) and, where the page can
 * stand in a window of its own, „im eigenen Fenster“ (`openSurfaceWindow`). Nothing for a block without a page.
 * `NodeSettings` draws it in place of its own „Seite öffnen“ (`pageWays`). Until 14 Dec 2026 the Baukasten's
 * row of the choice offered these for one chosen block; the row went, the right-click menu has them too (`KitMenu`).
 */
export function BlockPageWays({ id }: { id: string }) {
  const { ui, texts } = useDesign();
  const t = texts.level;
  const block = useStore((s) => workflowAtPath(s.workflow, s.kitPath).blocks.find((b) => b.id === id));
  const target = block ? surfaceTarget(id) : null;
  if (!block || !target) return null;
  const page = stationPage(block.definition) ?? '';
  return (
    <div data-kp-seite={page}>
      <ui.Button data={{ 'data-seite-oeffnen': block.definition, 'data-kp-seite-oeffnen': page }} onClick={() => navigate(target)}>
        {t.openPage}
      </ui.Button>
      {target.kind === 'workflow' && target.node ? (
        <ui.Button data={{ 'data-page-window-open': id }} onClick={() => openSurfaceWindow(id)}>
          {t.openPageWindow}
        </ui.Button>
      ) : null}
    </div>
  );
}
