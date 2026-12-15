/**
 * The tabs and stations of the LV-Erstellung: one tab per
 * Workflow node of the Gewerk's LV track, under it the station bar — the node's blocks in run order.
 * Built once for every layout: Stapel and Reiter only arrange and style these parts.
 *
 * - A station leads to the page of its block (`stationPage`: the LV grid for an LVZ, else
 *   `pageForBlock`); a block without a page shows the general station view (`StationView`:
 *   what it gave, read only), never the Baukasten.
 * - „+ Workflow“ takes a kind (`offeredWorkflowKinds`: a retired kind is not offered)
 *   or a workflow from the palette, as an unconnected node; then the connection proposals ask —
 *   never a silent wire.
 * - A node of a retired kind in a saved project keeps its tab and stations; its page says once that
 *   the kind is no longer offered (`data-retired`).
 * - Removing a workflow asks first and says which wires go with it; the reason when it may not.
 *
 * Like every shared part it writes no class and no colour: tabs and stations carry `data-*`
 * attributes and `data-state`, the layout's CSS draws them. The state is a word as well (sr text,
 * label), never colour alone.
 */
import { WorkflowInputs } from './workflow-inputs.js';
import { GRAPH_LOCKED_REASON, graphLockProblem, lvOfBlock, type NavModel, type NavStation, type NavTarget, type NavWorkflow, type RunMarks, type StationEntry, type StationModel, useGraphLock, useStack, useStore, usePalette } from '@lv-studio/app-state';
import type { Position } from '@lv-studio/lv-model';
import { isLvTrack, STATE_WORD } from '@lv-studio/stapel';
import {
  addWorkflowKind,
  applyProposal,
  kindRetiredRefusal,
  mainLvBlock,
  offeredWorkflowKinds,
  proposeConnections,
  removeBlock,
  removeWorkflowNodeProblem,
  reportId,
  innerWorkflow,
  INPUT_NODE_ID,
  OUTPUT_NODE_ID,
  WORKFLOW_NODE_ID,
  type Workflow,
  type WorkflowKind,
  workflowKind,
  workflowKindOf,
} from '@lv-studio/workflow';
import { Fragment, type ReactNode, useState, useSyncExternalStore } from 'react';
import { useDesign } from '../controls/design.js';
import { navigate, navigationNow, useNavigation } from './frame.js';
import type { LvTable } from '../lv/lv-table.js';
import { pageForBlock, RetiredNote } from './node.js';
import { isMainLv, TeilLvPage } from './part-lv.js';
import { GonePositions, LvStatusLine } from './lv-status.js';
import { LvStandsArea } from './lv-stands.js';
import { BlockHead } from './block-head.js';
import { RefreshAllWhileStale, StaleRefresh, staleIn, useRunMarks } from './refresh.js';
import { select } from './selection.js';
import { SharedPage } from '../pages.js';
import { stationEntryOf, StationView, useStationModelOf } from './station-view.js';

type WorkflowTarget = Extract<NavTarget, { kind: 'workflow' }>;

/* ---------- which page a station shows ---------- */

/** The page id of the LV grid: each layout draws its own LV table there. */
export const LV_GRID = 'lv';

/**
 * The page of a station of the LV track: the LV grid for an LVZ (the LV is what it makes), else the
 * shared page of the block's values (`pageForBlock`), else `null` — it opens in the Baukasten.
 * The one answer for LV tracks; Vergabe, Bau, Offene Punkte and Grundlagen keep `pageForStation`.
 */
export function stationPage(definition: string | undefined): string | null {
  if (!definition) return null;
  return definition === 'lv' ? LV_GRID : pageForBlock(definition);
}

/**
 * Where a click on a station leads: the station itself — its page, or for a block without one the
 * general station view with what it gave. Until then such a station opened in the
 * Baukasten (reversed here). The view has no button into the Baukasten: that way is the
 * layout's own button only.
 */
export function stationTarget(s: NavStation): NavTarget {
  return s.target;
}

/* ---------- the station shown per workflow (per session, like Reiter's step per tab) ---------- */

let shown: Readonly<Record<string, string>> = {};
const listeners = new Set<() => void>();

/** Remember the station shown in a workflow (`NavWorkflow.key`). */
export function rememberStation(workflowKey: string, station: string): void {
  if (shown[workflowKey] === station) return;
  shown = { ...shown, [workflowKey]: station };
  for (const l of listeners) l();
}

function useShown(): Readonly<Record<string, string>> {
  return useSyncExternalStore(
    (h) => {
      listeners.add(h);
      return () => listeners.delete(h);
    },
    () => shown,
  );
}

/** The LV workflow whose tab is open, or null (another workflow is open, or no project). */
export function activeLvWorkflow(nav: NavModel | null): NavWorkflow | null {
  return nav?.active?.node ? nav.active : null;
}

/**
 * The station a workflow shows: the one chosen last, else its LVZ, else its first station with a
 * page, else its first. Null without stations.
 */
export function currentStation(w: NavWorkflow, chosen: Readonly<Record<string, string>> = shown): NavStation | null {
  return (
    w.stations.find((s) => s.id === chosen[w.key]) ??
    w.stations.find((s) => s.definition === 'lv') ??
    w.stations.find((s) => stationPage(s.definition) !== null) ??
    w.stations[0] ??
    null
  );
}

/** The open LV workflow and the station it shows, for the layout's headline and keyboard. */
export function useLvStation(): { workflow: NavWorkflow | null; station: NavStation | null } {
  const nav = useNavigation();
  const chosen = useShown();
  const workflow = activeLvWorkflow(nav);
  return { workflow, station: workflow ? currentStation(workflow, chosen) : null };
}

/**
 * The station model of the open LV workflow and the entry of the station it shows: group,
 * state, signs, neighbours, table. Null when no LV workflow of the open track is open.
 */
export function useStationModel(): { model: StationModel; entry: StationEntry | null } | null {
  const { workflow, station } = useLvStation();
  const model = useStationModelOf(workflow);
  return model ? { model, entry: stationEntryOf(model, station?.id) } : null;
}

/** The part LV the open station shows (`PartLv`): its report id, its name and the LV it gave. */
export interface PartLvStation {
  block: string;
  name: string;
  /** The live positions of its last run, empty before a run. */
  positions: Position[];
}

/**
 * The part LV of the open station, or null on any other page — the main LV's grid
 * included. A layout's foot and toolbar ask here, so they speak of the LV the page shows, not the
 * Gewerk's main LV.
 */
export function usePartLvStation(): PartLvStation | null {
  const { workflow: w, station } = useLvStation();
  const root = useStore((s) => s.workflow);
  const report = useStore((s) => s.runReport);
  const held = useStore((s) => s.project?.lvHeld?.block ?? null);
  if (!w || !station || stationPage(station.definition) !== LV_GRID) return null;
  const block = `${w.node}/${station.id}`;
  // A held Teil-LV stands in the project's LV fields (NE10): the foot reads it there like the main LV.
  if (isMainLv(root, block) || held === block) return null;
  const positions = (lvOfBlock(report, block)?.positions ?? []).filter((p) => !p.flags.isRemoved);
  return { block, name: station.label, positions };
}

/** Whether the open LV workflow shows the LV grid (the keyboard of the table only acts then). */
export function lvGridShown(): boolean {
  const w = activeLvWorkflow(navigationNow());
  const s = w ? currentStation(w) : null;
  return stationPage(s?.definition) === LV_GRID;
}

/**
 * For a layout's navigator, after it opened the target's Spur: stand at the target's node (the
 * Baukasten path follows, `openTrack(id, [node])`) and remember its station. True when the target
 * is a workflow of the LV track.
 *
 * Every layout's navigator comes through here for a workflow of the LV track, so this is the one
 * place where opening a station selects its Baustein for „Eigenschaften“: the station the
 * target names, or — a workflow's tab, a line of the Fahrplan (`station: null`) — the station the
 * workflow shows now (`currentStation`). Not in `rememberStation`, which also runs on its
 * own (`showLvGrid`); not for `kit` (the Baukasten selects its node itself).
 */
export function standAt(target: WorkflowTarget): boolean {
  // A block on the top level beside the Workflow nodes (`outsideStations`): the Baukasten stands on
  // the top level, the block chosen for „Eigenschaften“ as the Baukasten chooses it.
  if (target.track && !target.node && target.kit && target.station) {
    useStack.getState().openTrack(target.track, []);
    select({ kind: 'block', track: target.track, node: null, id: target.station, reportId: reportId([], target.station), view: 'kit' });
    return true;
  }
  if (!target.track || !target.node) return false;
  useStack.getState().openTrack(target.track, [target.node]);
  if (target.kit) return true;
  const key = `${target.track}#${target.node}`;
  if (target.station) rememberStation(key, target.station);
  const shown = target.station ?? shownStation(key);
  if (shown) select({ kind: 'block', track: target.track, node: target.node, id: shown, reportId: reportId([target.node], shown) });
  return true;
}

/** The station workflow `key` (`track#node`) shows now, after the navigation stood there. */
function shownStation(key: string): string | null {
  const w = navigationNow()?.workflows.find((x) => x.key === key);
  return w ? (currentStation(w)?.id ?? null) : null;
}

/**
 * Show the LV grid of the open LV track: the workflow that holds the Gewerk's main LVZ (`mainLvBlock`)
 * becomes the open tab, its LVZ the station. False when the open Spur is no LV track or has no LVZ
 * inside a node — the layout then shows its own table.
 */
export function showLvGrid(): boolean {
  const sp = useStack.getState();
  const track = sp.stack?.tracks.find((t) => t.id === sp.activeTrack);
  if (!track || !isLvTrack(track)) return false;
  const found = mainLvBlock(useStore.getState().workflow);
  const node = found?.path[0];
  if (!found || !node) return false;
  rememberStation(`${track.id}#${node}`, found.block.id);
  if (sp.activeNode !== node) useStack.setState({ activeNode: node });
  // The Baukasten, the Fahrplan and the window „Workflow“ stand in that Workflow too (NE3), even when
  // the tab was open already and only the level above was shown.
  if (useStore.getState().kitPath[0] !== node) useStore.getState().kitJump([node]);
  return true;
}

/* ---------- changing the graph: the open LV track's, through the pure functions ---------- */

/** The new graph into the engine and back into the stack, so the tabs see it at once. */
function writeGraph(next: Workflow): void {
  useStore.setState({ workflow: next, dirty: true, saved: false });
  useStack.getState().zurueckschreiben();
}

/** The open LV track's workflow target for a node. */
function nodeTarget(node: string): WorkflowTarget | null {
  const sp = useStack.getState();
  const track = sp.stack?.tracks.find((t) => t.id === sp.activeTrack);
  if (!track || !isLvTrack(track)) return null;
  return { kind: 'workflow', phase: track.phase, track: track.id, trade: track.trade ?? null, station: null, node };
}

/**
 * A workflow of a kind into the open LV track, unconnected. Returns the new node's id; throws
 * for a retired kind, which no list offers.
 */
export function addWorkflowOfKind(kind: WorkflowKind): string {
  const retired = kindRetiredRefusal(kind);
  if (retired) throw new Error(retired);
  const r = addWorkflowKind(useStore.getState().workflow, kind);
  writeGraph(r.workflow);
  return r.id;
}

/** A palette workflow into the open LV track as a node on the top level. */
export function addPaletteWorkflow(id: string): { text: string; node: string | null } {
  useStore.getState().kitJump([]);
  const before = new Set(useStore.getState().workflow.blocks.map((b) => b.id));
  const r = usePalette.getState().insert(id);
  const node = useStore.getState().workflow.blocks.find((b) => !before.has(b.id) && b.definition === WORKFLOW_NODE_ID)?.id ?? null;
  if (r.ok) useStack.getState().zurueckschreiben();
  return { text: r.text, node };
}

/** Make the proposals chosen; the reasons of those that could not be made. */
export function connectProposals(list: readonly { from: string; to: string; kind: Parameters<typeof applyProposal>[1]['kind'] }[]): { made: number; reasons: string[] } {
  let wf = useStore.getState().workflow;
  let made = 0;
  const reasons: string[] = [];
  for (const p of list) {
    const r = applyProposal(wf, p);
    if (r.ok) {
      wf = r.workflow;
      made += 1;
    } else reasons.push(r.reason);
  }
  if (made > 0) writeGraph(wf);
  return { made, reasons };
}

/** Remove a workflow of the open LV track with its wires. The reason when it may not go. */
export function removeWorkflow(node: string): string | null {
  const root = useStore.getState().workflow;
  const problem = graphLockProblem() ?? removeWorkflowNodeProblem(root, node);
  if (problem) return problem;
  useStore.getState().kitJump([]);
  writeGraph(removeBlock(root, node));
  useStack.setState({ activeNode: null });
  return null;
}

/* ---------- the parts ---------- */

/**
 * The tabs: one per workflow of the open Gewerk's LV track, the open one marked; „+ Workflow“ at the
 * end. `current` false: the layout shows another workflow's page (Reiter's Vergabe tab before its
 * Spur is open), so none of these is marked.
 */
export function WorkflowTabs({ current = true }: { current?: boolean } = {}) {
  const { texts } = useDesign();
  const t = texts.workflowTabs;
  const nav = useNavigation();
  const marks = useRunMarks();
  const tabs = (nav?.workflows ?? []).filter((w) => w.node !== null);
  const lvOpen = useStack((s) => {
    const track = s.stack?.tracks.find((x) => x.id === s.activeTrack);
    return !!track && isLvTrack(track);
  });
  if (tabs.length === 0 && !lvOpen) return null;
  return (
    <span data-workflow-tabs="" role="group" aria-label={t.tabs}>
      {tabs.map((w) => {
        const open = w.stations.filter((s) => s.needsWork).length;
        const label = t.tab(w.label, STATE_WORD[w.state], open);
        const rid = w.node ?? '';
        return (
          <Fragment key={w.key}>
          <button
            type="button"
            data-workflow-tab={w.node ?? ''}
            data-state={w.state}
            data-group-start={w.groupStart ? '' : undefined}
            aria-current={current && w.active ? 'page' : undefined}
            aria-label={label}
            title={label}
            onClick={() => navigate(w.target)}
          >
            <span data-tab-label="">{w.label}</span>
            <WorkflowMarks marks={marks} rid={w.node ?? ''} inside />
            {w.needsWork ? (
              <span data-dot="" aria-hidden="true">
                ●
              </span>
            ) : null}
          </button>
          {/* ↻ right at the mark: beside the tab, never inside its button. */}
          {current && staleIn(marks, rid, true) ? <StaleRefresh rid={rid} /> : null}
          </Fragment>
        );
      })}
      {tabs.length === 0 ? (
        <span data-workflow-empty="" title={t.noLvTip}>
          {t.noLv}
        </span>
      ) : null}
      {lvOpen ? <AddWorkflowButton /> : null}
    </span>
  );
}

/** „+ Workflow“: the kinds and the palette's workflows; after adding, the connection proposals ask. */
export function AddWorkflowButton() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.workflowTabs;
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const palette = usePalette((p) => p.palette);
  const workflow = useStore((s) => s.workflow);
  const present = new Set(workflow.blocks.map(workflowKindOf).filter((k) => k !== null));
  const workflows = [...palette.eintraege, ...usePalette.getState().examples()].filter((e) => e.art === 'workflow');
  const added = (node: string | null, text: string) => {
    setOpen(false);
    services.reportMessage(text);
    if (!node) return;
    const target = nodeTarget(node);
    if (target) navigate(target);
    void services.recalculate();
    setAsking(node);
  };
  return (
    <>
      <button type="button" data-workflow-add="" aria-expanded={open} aria-label={t.addLong} title={t.addLong} onClick={() => setOpen(!open)}>
        {t.add}
      </button>
      {open ? (
        <div data-workflow-dialog="add" role="dialog" aria-label={t.addLong}>
          <p className={classes.strong}>{t.kinds}</p>
          <ul>
            {offeredWorkflowKinds().map((k) => (
              <li key={k.kind}>
                <ui.Button
                  kind="link"
                  data={{ 'data-workflow-kind': k.kind }}
                  onClick={() => {
                    const node = addWorkflowOfKind(k.kind);
                    added(node, t.added(k.label));
                  }}
                >
                  {k.label}
                </ui.Button>{' '}
                <span className={classes.quiet}>
                  {k.purpose}
                  {k.planned ? ` · ${t.planned}` : ''}
                  {present.has(k.kind) ? ` · ${t.already}` : ''}
                </span>
              </li>
            ))}
          </ul>
          {workflows.length > 0 ? (
            <>
              <p className={classes.strong}>{t.palette}</p>
              <ul>
                {workflows.map((e) => (
                  <li key={e.id}>
                    <ui.Button
                      kind="link"
                      data={{ 'data-workflow-palette': e.id }}
                      onClick={() => {
                        const r = addPaletteWorkflow(e.id);
                        added(r.node, r.text);
                      }}
                    >
                      {e.name}
                    </ui.Button>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <ui.Button kind="link" onClick={() => setOpen(false)}>
            {t.close}
          </ui.Button>
        </div>
      ) : null}
      {asking ? <ConnectionProposalsDialog node={asking} onClose={() => setAsking(null)} /> : null}
    </>
  );
}

/** What a workflow could exchange with the others, by kind: ticked, then made on one click. */
export function ConnectionProposalsDialog({ node, onClose }: { node: string; onClose: () => void }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.workflowTabs;
  const workflow = useStore((s) => s.workflow);
  const proposals = proposeConnections(workflow, node);
  const [off, setOff] = useState<ReadonlySet<number>>(new Set());
  const label = workflow.blocks.find((b) => b.id === node)?.label ?? node;
  const connect = () => {
    const r = connectProposals(proposals.filter((_, i) => !off.has(i)));
    services.reportMessage([t.connected(r.made), ...r.reasons].join(' '));
    if (r.made > 0) void services.recalculate();
    onClose();
  };
  return (
    <div data-workflow-dialog="proposals" role="dialog" aria-label={t.proposalsLong(label)}>
      <p className={classes.strong}>{t.proposalsLong(label)}</p>
      {proposals.length === 0 ? (
        <p className={classes.quiet} title={t.noProposalsTip}>
          {t.noProposals}
        </p>
      ) : null}
      {proposals.map((p, i) => (
        <ui.Tick
          key={`${p.from}-${p.to}-${p.kind}`}
          label={p.reason}
          on={!off.has(i)}
          onSwitch={() => {
            const next = new Set(off);
            if (next.has(i)) next.delete(i);
            else next.add(i);
            setOff(next);
          }}
        />
      ))}
      <ui.Row kind="aktionen">
        {proposals.length > 0 ? (
          <ui.Button kind="haupt" onClick={connect} disabled={off.size === proposals.length} data={{ 'data-proposals-connect': '' }}>
            {t.connect}
          </ui.Button>
        ) : null}
        <ui.Button kind="link" onClick={onClose}>
          {t.close}
        </ui.Button>
      </ui.Row>
    </div>
  );
}

/**
 * Why a Workflow node of the open LV track may not be removed now, in German, or null: the graph's lock, then the
 * one authority `removeWorkflowNodeProblem`. Redrawn when the graph or the lock changes. What the confirmation
 * asks and what a layout's cross says before it is pressed.
 */
export function useRemoveWorkflowProblem(): (node: string) => string | null {
  const workflow = useStore((s) => s.workflow);
  const locked = useGraphLock((s) => s.locked);
  return (node) => (locked ? GRAPH_LOCKED_REASON : null) ?? removeWorkflowNodeProblem(workflow, node);
}

/**
 * Ask before a workflow goes; say which wires go with it, or why it may not go. `onRemoved` after it went (before
 * `onClose`): the layout leads to a Workflow that is still there.
 */
export function RemoveWorkflowConfirm({ node, onClose, onRemoved }: { node: string; onClose: () => void; onRemoved?: () => void }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.workflowTabs;
  const workflow = useStore((s) => s.workflow);
  const block = workflow.blocks.find((b) => b.id === node);
  const label = block?.label ?? node;
  const problem = useRemoveWorkflowProblem()(node);
  const wires = workflow.connections.filter((c) => c.from === node || c.to === node).length;
  return (
    <div data-workflow-dialog="remove" role="dialog" aria-label={t.remove}>
      <p className={problem ? classes.warning : undefined}>{problem ?? t.removeAsk(label, wires)}</p>
      <ui.Row kind="aktionen">
        {problem ? null : (
          <ui.Button
            kind="haupt"
            data={{ 'data-workflow-remove-yes': '' }}
            onClick={() => {
              const reason = removeWorkflow(node);
              services.reportMessage(reason ?? t.removed(label));
              if (!reason) {
                void services.recalculate();
                onRemoved?.();
              }
              onClose();
            }}
          >
            {t.removeYes}
          </ui.Button>
        )}
        <ui.Button kind="link" onClick={onClose}>
          {problem ? t.close : t.removeNo}
        </ui.Button>
      </ui.Row>
    </div>
  );
}

/** The stations of the open LV workflow, the shown one marked; proposals and removal at the end. */
/** ◆ for a Prüfpunkt (inside a tab's node, or at a station) and „ungeprüft“. */
function WorkflowMarks({ marks, rid, inside = false }: { marks: RunMarks; rid: string; inside?: boolean }) {
  const { texts } = useDesign();
  const t = texts.refresh;
  if (!rid) return null;
  const cps = inside ? [...marks.checkpoints].filter(([k]) => k.startsWith(`${rid}/`)).map(([, v]) => v) : [marks.checkpoints.get(rid)].filter((v) => v !== undefined);
  const cp = cps.includes('open') ? 'open' : cps.length > 0 ? 'confirmed' : null;
  // Not current: the block, or a block inside the tab's node, reads „veraltet“ in `runMarksOf`.
  const stale = staleIn(marks, rid, inside);
  // The LV of the tab's workflow is current and only Bausteine behind it are not (`RunMarks.behind`).
  const behind = stale && inside && marks.behind.has(rid);
  return (
    <>
      {stale ? (
        <span data-node-stale={behind ? 'behind' : ''} title={behind ? t.staleBehindTitle : t.staleTitle}>
          {` ${t.refreshSign} ${behind ? t.staleBehind : t.stale}`}
        </span>
      ) : null}
      {cp ? (
        <span data-node-checkpoint={cp} title={cp === 'open' ? t.checkpointOpen : t.checkpointConfirmed}>
          {' '}
          {cp === 'open' ? t.checkpointSign : t.checkpointConfirmedSign}
        </span>
      ) : null}
      {marks.unchecked.has(rid) ? (
        <span data-node-unchecked="" title={t.uncheckedTitle}>
          {' '}
          {t.unchecked}
        </span>
      ) : null}
    </>
  );
}

export function StationBar() {
  const { ui, texts, classes } = useDesign();
  const t = texts.workflowTabs;
  const marks = useRunMarks();
  const { workflow: w, station: cur } = useLvStation();
  const root = useStore((st) => st.workflow);
  const [dialog, setDialog] = useState<'proposals' | 'remove' | 'inputs' | null>(null);
  if (!w?.node) return null;
  const node = w.node;
  return (
    <nav data-station-bar="" aria-label={t.stations}>
      {w.stations.map((s, i) => {
        const page = stationPage(s.definition) !== null;
        const word = t.stationState[s.state] ?? s.state;
        const rid = `${node}/${s.id}`;
        return (
          <Fragment key={s.id}>
          <button
            type="button"
            data-lv-station={s.id}
            data-state={s.state}
            data-page={page ? '' : undefined}
            aria-current={cur?.id === s.id ? 'step' : undefined}
            aria-label={t.station(s.label, word, page)}
            title={t.station(s.label, word, page)}
            onClick={() => navigate(stationTarget(s))}
          >
            <span data-rail="" aria-hidden="true">
              {i > 0 ? <span data-rail-left="" /> : null}
              {i < w.stations.length - 1 ? <span data-rail-right="" /> : null}
              <span data-ring="" />
            </span>
            <span data-station-label="">
              {s.label}
              {s.count ? <span data-count=""> {s.count}</span> : null}
              <WorkflowMarks marks={marks} rid={rid} />
            </span>
          </button>
          {/* ↻ right at the mark: beside the station, never inside its button. */}
          {staleIn(marks, rid) ? <StaleRefresh rid={rid} /> : null}
          </Fragment>
        );
      })}
      {w.stations.length === 0 ? <span className={classes.quiet}>{holdsBoundaries(root, node) ? t.onlyBoundaries : t.noStations}</span> : null}
      <span data-station-actions="">
        {/* While anything in the Gewerk is not current. */}
        <RefreshAllWhileStale />
        <ui.Button kind="link" onClick={() => setDialog(dialog === 'inputs' ? null : 'inputs')} data={{ 'data-workflow-inputs-open': node }} pressed={dialog === 'inputs'}>
          {t.inputs}
        </ui.Button>
        <ui.Button kind="link" onClick={() => setDialog(dialog === 'proposals' ? null : 'proposals')} data={{ 'data-proposals-open': node }}>
          {t.proposals}
        </ui.Button>
        <ui.Button kind="link" onClick={() => setDialog(dialog === 'remove' ? null : 'remove')} data={{ 'data-workflow-remove': node }}>
          {t.remove}
        </ui.Button>
      </span>
      {dialog === 'inputs' ? <WorkflowInputs node={node} /> : null}
      {dialog === 'proposals' ? <ConnectionProposalsDialog node={node} onClose={() => setDialog(null)} /> : null}
      {dialog === 'remove' ? <RemoveWorkflowConfirm node={node} onClose={() => setDialog(null)} /> : null}
    </nav>
  );
}

/** Whether a Workflow node holds IN or OUT (NE16.4): then „no Bausteine“ is said with them, as the Fahrplan shows them. */
function holdsBoundaries(root: Workflow, node: string): boolean {
  const block = root.blocks.find((b) => b.id === node);
  const inner = block ? (innerWorkflow(block)?.blocks ?? []) : [];
  return inner.some((b) => b.definition === INPUT_NODE_ID || b.definition === OUTPUT_NODE_ID);
}

/**
 * Said once on the page of a Workflow node whose kind is retired: ⊘ and that the kind is no longer offered; the
 * reason and that the workflow stays and runs here are its tooltip (NF8b). Nothing for another node.
 */
export function KindRetiredNote({ node }: { node: string | null }) {
  const { texts, classes } = useDesign();
  const block = useStore((s) => (node ? s.workflow.blocks.find((b) => b.id === node) : undefined));
  const kind = block ? workflowKindOf(block) : null;
  const def = kind ? workflowKind(kind) : null;
  if (!block || !def?.retired) return null;
  return (
    <p data-retired="kind" className={classes.strong} title={texts.workflowTabs.kindRetiredTip(def.retired.reason)}>
      {texts.workflowTabs.kindRetired(block.label ?? def.label)}
    </p>
  );
}

/**
 * Whether `LvStationPage` shows an LV grid now (the station's page is the LV grid: the main LV's, or a
 * Teil-LV's held in the LV fields, NE10): what the window „Gliederung“ asks before it shows the LV's
 * structure.
 */
export function useLvGridShown(): boolean {
  const { workflow: w, station } = useLvStation();
  const root = useStore((s) => s.workflow);
  const held = useStore((s) => s.project?.lvHeld?.block ?? null);
  if (!w || !station || stationPage(station.definition) !== LV_GRID) return false;
  const block = `${w.node}/${station.id}`;
  return isMainLv(root, block) || held === block;
}

/**
 * What `LvStationPage` shows now, by kind, for a head that names the view and not the thing: an LV
 * (the grid or a part LV), a block's shared page (its id), the general view of a block, or the
 * workflow's introduction; null without an LV workflow.
 */
export type LvStationView = { kind: 'lv' } | { kind: 'page'; page: string } | { kind: 'station' } | { kind: 'workflow' };

export function useLvStationView(): LvStationView | null {
  const { workflow: w, station } = useLvStation();
  if (!w) return null;
  const page = stationPage(station?.definition);
  if (page === LV_GRID) return { kind: 'lv' };
  if (page && station) return { kind: 'page', page };
  return station ? { kind: 'station' } : { kind: 'workflow' };
}

/**
 * The page of the open LV workflow's station: the layout's LV grid for an LVZ, a shared page for a
 * block that has one, else the general station view; a workflow without stations says what it is
 * for and its inputs; the Baukasten is reached only by its own sign (NF1).
 */
export function LvStationPage({ lvGrid, table, toLv }: { lvGrid: ReactNode; table: LvTable; toLv: () => void }) {
  const { texts, classes } = useDesign();
  const t = texts.workflowTabs;
  const { workflow: w, station } = useLvStation();
  const root = useStore((s) => s.workflow);
  if (!w)
    return (
      <p className={classes.quiet} title={t.noLvTip}>
        {t.noLv}
      </p>
    );
  const page = stationPage(station?.definition);
  // The block's report id: the LV and the values of this station, never the Gewerk's by kind.
  const block = station ? `${w.node}/${station.id}` : '';
  // The main LV begins with its table (NF5f): no heading, no sentence above it. Only states stand there:
  // „nicht aktuell“ with ↻, or „LV erzeugen“ while there is none.
  if (page === LV_GRID)
    return isMainLv(root, block) ? (
      <>
        {/* Its Prüfpunkt's „bestätigen“ at the top (NF5a); ↻ is the line „nicht aktuell“ below, with „LV erzeugen“. */}
        <BlockHead rid={block} refresh={false} />
        <LvStatusLine />
        {/* The Stände of the LV (NE9) in the grid's bar (NF5f); a Stand looked at or two compared in place of the grid. */}
        <LvStandsArea block={block} lv={lvGrid} />
        <GonePositions />
      </>
    ) : (
      // A Teil-LV is a Hauptbaustein too (NE10): its own grid, held while its page shows.
      <TeilLvPage block={block} lvGrid={lvGrid} toLv={toLv} />
    );
  if (page && station)
    return (
      <>
        <KindRetiredNote node={w.node} />
        <RetiredNote definition={station.definition} />
        {/* Right under the page's head: the state in a word, ↻ and the Prüfpunkt's „bestätigen“ (NF5a). */}
        <BlockHead rid={block} />
        <SharedPage id={page} title={station.label} table={table} toLv={toLv} block={block} />
      </>
    );
  // A block without a page of its own: the general station view — what it gave, read only.
  if (station)
    return (
      <>
        <KindRetiredNote node={w.node} />
        <StationView workflow={w} station={station} />
      </>
    );
  const node = root.blocks.find((b) => b.id === w.node);
  const kind = node ? workflowKindOf(node) : null;
  return (
    <div data-workflow-intro={w.node ?? ''}>
      {/* What the Workflow is for is the tooltip of its name (NF8b). */}
      <p className={classes.strong} title={kind ? workflowKind(kind).purpose : undefined}>
        {w.label}
      </p>
      <KindRetiredNote node={w.node} />
      <p className={classes.quiet}>{w.node && holdsBoundaries(root, w.node) ? t.onlyBoundaries : t.noStations}</p>
      {w.node ? <WorkflowInputs node={w.node} /> : null}
      {/* No way into the Baukasten here (NF1): it is reached only by its own sign. */}
    </div>
  );
}
