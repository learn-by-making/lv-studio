/**
 * The station model of one Workflow node of the LV track: for every station
 * the facts a row of stations, a Fahrplan stop or a station page needs — its group, its state, its
 * signs (edited by hand, to refresh, changed, files), its neighbours and whether it has a table.
 *
 * Nothing here is derived anew. The stations are `nodeStations` (same ids, same order); the state is
 * `nodeStates` with the marks of `runMarksOf`; the group is `stationGroupOf`; the LV is `lvOfBlock`
 * counted by `countManualChanges`; the files are `resultFilesOf`; the table is `blockTablesOf`.
 *
 * Pure: everything comes in as arguments, no store is read. Blocks are named by their report id
 * (`wf-x/id`), never by their kind. A value nobody can know stays `null`, never 0.
 */
import { countManualChanges } from '@lv-studio/lv-model';
import type { LvWorkflowNode, Track } from '@lv-studio/stapel';
import {
  type BlockInstance,
  definitionOf,
  type FingerprintFile,
  innerWorkflow,
  reportId,
  type RunReport,
  STATION_GROUP_LABEL,
  STATION_GROUP_OPEN,
  STATION_GROUPS,
  type StationGroup,
  stationGroupOf,
} from '@lv-studio/workflow';
import { type NavStation, nodeStations } from './navigation.js';
import { type NodeState, nodeStates, runMarksOf } from './node-state.js';
import { blockTablesOf, lvOfBlock, type ResultContext, resultFilesOf } from './result-files.js';

/** The run data of the track the node belongs to; the store keeps it for the open track. */
export interface StationRun {
  /** The last run of the track's graph (`runReport`); null: no run yet. */
  report: RunReport | null;
  /** What each block looked like at that run (`runFingerprints`); without it nothing counts as changed. */
  fingerprints?: Readonly<Record<string, string>> | null;
  /** The files the blocks hold, by plain block id (`blockFiles`). */
  blockFiles?: Readonly<Record<string, readonly FingerprintFile[]>>;
  /** Names and writers for the result files (`resultContextNow`); without it `files` is null. */
  context?: ResultContext;
}

export interface StationSigns {
  /**
   * Manual values in the LV the block gave in the run (`countManualChanges` over `lvOfBlock`).
   * `null` when there is no such LV: the block gives none, or it did not run — not applicable is
   * not zero.
   */
  handEdited: number | null;
  /** It ran, and something changed since (stage `veraltet`). */
  refresh: boolean;
  /**
   * Changed since the run, or behind something that did (`RunMarks.changed`). `null` when the run
   * data carries no fingerprints to compare with.
   */
  changed: boolean | null;
  /** The number of result files of the block in the run (`resultFilesOf`); `null` without a context. */
  files: number | null;
}

export interface StationEntry {
  /** The block id inside the node (the station id of `nodeStations`). */
  id: string;
  /** The block's report id (`wf-x/id`). */
  reportId: string;
  label: string;
  /** The block type (`BlockInstance.definition`). */
  type: string;
  /** Its station group (`stationGroupOf`); null when the catalogue gives none. */
  group: StationGroup | null;
  /** The group is a proposal still to be decided (`STATION_GROUP_OPEN`). */
  groupOpen: boolean;
  /** The state of the block in its node (`nodeStates`, with the marks of `runMarksOf`). */
  state: NodeState;
  signs: StationSigns;
  /** Station ids in the same node wired into this one, in station order. */
  inputs: string[];
  /** Station ids in the same node this one is wired into, in station order. */
  outputs: string[];
  /** The block has at least one table in the run (`blockTablesOf`). */
  hasTable: boolean;
  /** Why there is no table, as `blockTablesOf` says it (German); null when there is one. */
  tableReason: string | null;
  /** The station as the navigation has it (target, count, needsWork). */
  nav: NavStation;
}

export interface StationBucket {
  /** The group; null for the last bucket, the stations without a group. */
  group: StationGroup | null;
  /** German: the group's label, or „ohne Gruppe“. */
  label: string;
  stations: StationEntry[];
}

export interface StationModel {
  /** One entry per station, in the order of `nodeStations`. */
  stations: StationEntry[];
  /** The four groups in their fixed order, then the stations without a group; every bucket always present. */
  groups: StationBucket[];
}

/** The label of the last bucket: stations whose block has no station group. */
export const NO_STATION_GROUP_LABEL = 'ohne Gruppe';

const NO_FILES: Readonly<Record<string, readonly FingerprintFile[]>> = Object.freeze({});

/**
 * The station model of `node` in `track` (arguments as `nodeStations`), with the run data of that
 * track. `run` null: no run data at all — every station waits or is open, has no table, no LV and
 * no files.
 */
export function stationModel(track: Track, node: LvWorkflowNode, trade: string | null, run: StationRun | null): StationModel {
  const navs = nodeStations(track, node, trade);
  const inside = innerWorkflow(node.block);
  const report = run?.report ?? null;
  const fingerprints = run?.fingerprints ?? null;
  const blockFiles = run?.blockFiles ?? NO_FILES;
  const path = [node.id];
  const marks = runMarksOf(track.workflow, fingerprints, blockFiles);
  const states = inside
    ? nodeStates({
        workflow: inside,
        report,
        path,
        state: fingerprints ? { run: fingerprints, files: (id) => blockFiles[id] ?? [] } : undefined,
        marks,
      })
    : new Map<string, NodeState>();
  const blocks = new Map<string, BlockInstance>((inside?.blocks ?? []).map((b) => [b.id, b]));
  const order = new Map(navs.map((s, i) => [s.id, i]));
  const byOrder = (a: string, b: string) => (order.get(a) ?? 0) - (order.get(b) ?? 0);
  const wires = inside?.connections ?? [];
  const neighbours = (pick: (c: (typeof wires)[number]) => string, keep: (c: (typeof wires)[number]) => boolean) =>
    [...new Set(wires.filter(keep).map(pick))].filter((id) => order.has(id)).sort(byOrder);

  const stations = navs.map((nav): StationEntry => {
    const block = blocks.get(nav.id);
    const type = block?.definition ?? nav.definition ?? '';
    const rid = reportId(path, nav.id);
    const state = states.get(nav.id) ?? { id: nav.id, stage: 'offen', error: null, warnings: [], ran: false, run: report !== null, results: [] };
    const lv = lvOfBlock(report, rid);
    const tables = blockTablesOf(report?.outputs, rid);
    return {
      id: nav.id,
      reportId: rid,
      label: nav.label,
      type,
      group: stationGroupOf((block ? definitionOf(block) : undefined) ?? type),
      groupOpen: type in STATION_GROUP_OPEN,
      state,
      signs: {
        handEdited: lv ? countManualChanges(lv.positions) : null,
        refresh: state.stage === 'veraltet',
        changed: fingerprints ? marks.changed.has(rid) : null,
        files: run?.context ? resultFilesOf(report, rid, run.context, block).length : null,
      },
      inputs: neighbours((c) => c.from, (c) => c.to === nav.id),
      outputs: neighbours((c) => c.to, (c) => c.from === nav.id),
      hasTable: tables.hasTable,
      tableReason: tables.hasTable ? null : tables.reason,
      nav,
    };
  });

  const groups: StationBucket[] = [
    ...STATION_GROUPS.map((g): StationBucket => ({ group: g, label: STATION_GROUP_LABEL[g], stations: stations.filter((s) => s.group === g) })),
    { group: null, label: NO_STATION_GROUP_LABEL, stations: stations.filter((s) => s.group === null) },
  ];
  return { stations, groups };
}
