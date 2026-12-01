import { type NavTarget, useStack, useStore } from '@lv-studio/app-state';
import { ALL_PHASES, isLvKind, isOldLvKind } from '@lv-studio/stapel';
import {
  OUTPUT_NODE_ID,
  allBlocks,
  INPUT_NODE_ID,
  type FoundBlock,
  innerWorkflow,
  instanceLabel,
  pathNames,
  reportId,
  WORKFLOW_NODE_ID,
  type Workflow,
  workflowAtPath,
} from '@lv-studio/workflow';
import { useState } from 'react';
import { useDesign } from './design.js';
import { ProjectCrumb } from './project-graph.js';
import { navigate } from './frame.js';
import { openPageWindow } from './page-window.js';
import { KIT_WINDOW_ID, minimizeWindow } from './window-frame.js';
import { stationPage } from './workflow-tabs.js';

/**
 * Which station of a workflow shows a block's page (0058, D3 rest), first match in the open Spur's
 * phase. A block with no station of its own has no page there; its settings stay in the Baukasten.
 */
const BLOCK_STATIONS: Readonly<Record<string, readonly string[]>> = {
  raumliste: ['quellen', 'raumliste'],
  tuerliste: ['quellen'],
  einbauten: ['quellen'],
  bim: ['quellen'],
  flaechengewerke: ['mengen'],
  lv: ['mengen'],
  list2lv: ['mengen'],
  mengenfaecher: ['mengen'],
  mengencheck: ['mengen'],
  schaetzpreise: ['schaetzpreise'],
  kostenabgleich: ['abgleich-kb'],
  'kostenberechnung-lesen': ['kostenberechnung', 'abgleich-kb'],
  'leitfabrikat-liste': ['leitfabrikate'],
  neutralisieren: ['neutralisieren'],
  vorbemerkungen: ['vorbemerkungen'],
  baustelleneinrichtung: ['baustelleneinrichtung'],
  geruest: ['geruest'],
  'ava-rueckimport': ['rueckimport'],
  preisspiegel: ['preisspiegel'],
};

/** The station of the phase `phase` that shows the page of a block of `definition`, or `null`. */
export function stationForBlock(definition: string, phase: string): string | null {
  // The LV-Erstellung (`lvprojekt/4`) holds the workflows of the old LV kinds: their stations count.
  const steps = ALL_PHASES.filter((p) => p.key === phase || (isLvKind(phase) && isOldLvKind(p.key))).flatMap((p) => p.steps);
  return (BLOCK_STATIONS[definition] ?? []).find((id) => steps.some((s) => s.id === id)) ?? null;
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

/**
 * Open block `id`'s surface; false when it has none (its settings are in the node's window). The
 * page opens in the main view, so the Baukasten window goes small (its bar at the foot), or the page
 * would lie under it and nothing seems to happen.
 */
export function openSurface(id: string): boolean {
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

/** Blocks on every level whose name contains `frage`, without the Eingang and Ausgang of a node. */
export function searchBlock(workflow: Workflow, question: string): FoundBlock[] {
  const f = question.trim().toLocaleLowerCase('de');
  if (!f) return [];
  return allBlocks(workflow).filter(
    (x) => x.block.definition !== INPUT_NODE_ID && x.block.definition !== OUTPUT_NODE_ID && instanceLabel(x.block).toLocaleLowerCase('de').includes(f),
  );
}

/**
 * The level line above a Baukasten (0058): where the planner stands inside Workflow nodes, the
 * way back out, and what can be done with the selection — collapse it into a node, step into a
 * node, open a node up, open a block's page. Inside a node a connection is added to its Eingang or
 * Ausgang; once there are nodes, a search finds a block on any level and steps there. Both layouts
 * draw it above their graph; the graph itself stays theirs until the shared Baukasten (F4 rest).
 */
export function WorkflowLevel({
  selection,
  onSelectionClear,
  onChoose,
}: {
  selection: readonly string[];
  onSelectionClear: () => void;
  /** Select a block on the level shown (after a search jumped there). */
  onChoose?: (id: string) => void;
}) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.level;
  const workflow = useStore((s) => s.workflow);
  const path = useStore((s) => s.kitPath);
  const track = useStack((s) => s.stack?.tracks.find((x) => x.id === s.activeTrack) ?? null);
  const [name, setName] = useState('');
  const [question, setQuestion] = useState('');
  const level = workflowAtPath(workflow, path);
  const names = pathNames(workflow, path);
  const chosen = selection.filter((id) => level.blocks.some((b) => b.id === id));
  const single = chosen.length === 1 ? level.blocks.find((b) => b.id === chosen[0]) : undefined;
  const node = single?.definition === WORKFLOW_NODE_ID ? single : undefined;
  // In the LV track a station is the block itself, inside the workflow node the Baukasten shows.
  const target = single && !node ? surfaceTarget(single.id) : null;
  const nested = allBlocks(workflow).some((f) => f.block.definition === WORKFLOW_NODE_ID);
  const hit = searchBlock(workflow, question);
  // The crumb up to the project level stands even when there is nothing else to show.
  if (names.length === 0 && chosen.length === 0 && !nested) {
    return (
      <div data-workflow-ebene="">
        <div data-level-head="">
          <nav aria-label={t.path} data-level-crumbs="">
            <ProjectCrumb />
          </nav>
        </div>
      </div>
    );
  }

  const collapse = () => {
    const n = name.trim() || t.namePreset;
    const reason = useStore.getState().kitCollapse(chosen, n);
    services.reportMessage(reason ?? t.collapsed(n));
    if (!reason) {
      setName('');
      onSelectionClear();
    }
  };
  const expand = (id: string, n: string) => {
    const reason = useStore.getState().kitExpand(id);
    services.reportMessage(reason ?? t.expanded(n));
    if (!reason) onSelectionClear();
  };
  const jump = (f: FoundBlock) => {
    onSelectionClear();
    useStore.getState().kitJump(f.path);
    onChoose?.(f.block.id);
    setQuestion('');
    services.reportMessage(t.jumped(instanceLabel(f.block), f.path.length === 0 ? t.top : (pathNames(workflow, f.path).at(-1)?.name ?? t.top)));
  };
  const where = (f: FoundBlock) => [t.top, ...pathNames(workflow, f.path).map((n) => n.name)].join(' › ');

  return (
    <div data-workflow-ebene="">
      {/* One line: the crumbs „Projekt › Workflow › …“ on the left, the search on the right. */}
      <div data-level-head="">
        <nav aria-label={t.path} data-level-crumbs="">
          <ProjectCrumb />
          {names.length > 0 ? (
            <span data-pfad="">
              {' › '}
              <ui.Button kind="link" onClick={() => useStore.getState().kitOut(0)}>
                {t.top}
              </ui.Button>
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
        {nested ? (
          <span data-baustein-suche="">
            <ui.Input
              label={t.search}
              value={question}
              wide
              onChange={setQuestion}
              onEnter={() => {
                const first = hit[0];
                if (first) jump(first);
              }}
            />
            {question.trim() && hit.length === 0 ? <span className={classes.quiet}>{t.noHit}</span> : null}
          </span>
        ) : null}
      </div>
      {hit.length > 0 ? (
        <ui.Row kind="aktionen" data={{ 'data-search-hits': String(hit.length) }}>
          {hit.slice(0, 8).map((f) => (
            <ui.Button key={[...f.path, f.block.id].join('/')} kind="link" data={{ 'data-treffer': [...f.path, f.block.id].join('/') }} onClick={() => jump(f)}>
              {`${instanceLabel(f.block)} (${where(f)})`}
            </ui.Button>
          ))}
          {hit.length > 8 ? <span className={classes.quiet}>{t.moreHit(hit.length - 8)}</span> : null}
        </ui.Row>
      ) : null}
      {chosen.length > 0 ? (
        <ui.Row kind="aktionen" data={{ 'data-auswahl': String(chosen.length) }}>
          <span className={classes.small}>{t.selection(chosen.length)}</span>
          <ui.Input label={t.nameQuestion} value={name} placeholder={t.namePreset} onChange={setName} />
          <ui.Button kind="link" onClick={collapse}>
            {t.collapse(chosen.length)}
          </ui.Button>
          {node ? (
            <>
              <ui.Button kind="link" onClick={() => useStore.getState().kitIn(node.id)}>
                {t.into}
              </ui.Button>
              <ui.Button kind="link" onClick={() => expand(node.id, instanceLabel(node))}>
                {t.expand}
              </ui.Button>
              <span className={classes.quiet}>{t.inside((innerWorkflow(node)?.blocks.length ?? 2) - 2)}</span>
            </>
          ) : null}
          {single && !node && track ? (
            target ? (
              <>
                <ui.Button kind="link" data={{ 'data-seite-oeffnen': single.definition }} onClick={() => navigate(target)}>
                  {t.openPage}
                </ui.Button>
                {target.kind === 'workflow' && target.node ? (
                  <ui.Button kind="link" data={{ 'data-page-window-open': single.id }} onClick={() => openSurfaceWindow(single.id)}>
                    {t.openPageWindow}
                  </ui.Button>
                ) : null}
              </>
            ) : (
              <span className={classes.quiet}>{t.noPage}</span>
            )
          ) : null}
          <ui.Button kind="link" onClick={onSelectionClear}>
            {t.clearSelection}
          </ui.Button>
        </ui.Row>
      ) : null}
    </div>
  );
}
