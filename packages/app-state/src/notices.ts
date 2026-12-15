/**
 * „Hinweise“ of the open LV (sorted into tasks and missing
 * values):
 *
 * 1. **A notice is a task.** It names what to do (the layout's word for its kind), leads to the place
 *    where it is done (`target`), and is gone when it is done. Only tasks are counted.
 * 2. **Missing values are not notices.** Missing quantities, unit prices and what the modules report as
 *    missing come as a second list, one line per kind with its count, not counted at the button.
 * 3. **Plain information is no notice** (a module's „… als Teppich erkannt“).
 * 4. **The same thing once**: a sentence handed on by a block behind is said at the first block; a
 *    missing quantity or price is counted from the LV, never again from a module's line about it.
 *
 * Every message is sorted by a field its source set (`role` on a module warning or a finding, see
 * `MessageRole` in `@lv-studio/module-api`; absent: a task), never by
 * reading the German sentence.
 *
 * Tasks collected — nothing is judged anew:
 * - blocks that did not run for a reason of their own (`report.skipped`, not `upstream`);
 * - unconfirmed rule values that are set, per block that uses them (an empty value is „not applied“,
 *   not „to confirm“);
 * - per block from the node states on every level: conflicts (once, at the LVZ), a generator's
 *   warnings and a check's findings that are tasks, open Prüfpunkte;
 * - the open Prüfmarken of the open LV (`openMarksIn`) as one notice;
 * - „nicht aktuell“ as one notice with the number of blocks;
 * - the project folder: files missing or changed, a refused write.
 *
 * Not collected: checks not applied for an empty threshold (an empty value is not a task) and
 * „same content, not loaded again“ after an import (the message line says it; plain information).
 *
 * `projectNoticesOf` is pure (everything comes in as arguments); `projectNoticesNow` reads the stores.
 * An empty answer is an answer; nothing here throws.
 */
import {
  type FingerprintFile,
  innerWorkflow,
  LV_BLOCK_ID,
  executionOrder,
  instanceLabel,
  type RunReport,
  WORKFLOW_NODE_ID,
  type Workflow,
} from '@lv-studio/workflow';
import { hasQuantityAndPrice, type Position, quantityMissing } from '@lv-studio/lv-model';
import type { PhaseKey } from '@lv-studio/stapel';
import type { NavTarget } from './navigation.js';
import { behaviourOf } from './blocks/index.js';
import { type OpenMarks, openMarks } from './check-marks.js';
import { type NodeMarks, type NodeWarningItem, type NodeWarningKind, nodeStates, runMarksOf } from './node-state.js';
import { type LinkedCheck, useProjectFolder } from './project-folder.js';
import { useStack } from './stack-store.js';
import { fingerprintFilesNow } from './stands.js';
import { useStore } from './store.js';

/** The kinds of task. The layout gives each its word, naming what to do. */
export type ProjectNoticeKind =
  /** A block did not run, for a reason of its own (the run report): an error to remove. */
  | 'nichtGelaufen'
  /** Open conflicts in an LV (source value moved against a value set by hand): to decide. */
  | 'konflikt'
  /** Rule values that are set and not confirmed, per block that uses them: to confirm. */
  | 'regeln'
  /** Warnings of a generator that ask for something to be done. */
  | 'pruefen'
  /** Findings of a check (Mengen zuordnen, Qualitätsprüfung …) that ask for something to be done. */
  | 'befunde'
  /** A Prüfpunkt ◆ waits to be confirmed. */
  | 'checkpoint'
  /** Prüfmarken set by hand (or „Duplikat“) that are still open, counted once. */
  | 'pruefmarken'
  /** Blocks whose result is not the current one (stage `veraltet`), counted once: to update. */
  | 'nichtAktuell'
  /** The project folder: files missing or changed, a refused write. */
  | 'ordner';

/**
 * Kinds the list gave before and gives no more: checks not applied (an empty threshold is not
 * a task) and „not loaded again“ (plain information). Kept as names so a layout's words still read.
 */
export type RetiredNoticeKind = 'nichtGeprueft' | 'version';

export interface ProjectNotice {
  /** Stable within one list: kind and where it comes from. */
  id: string;
  kind: ProjectNoticeKind;
  /** Where: the block's name, or the source's own sentence where it has one (a folder message). */
  text: string;
  /** How many (conflicts, findings, rule values, blocks …) where the source counts. */
  count?: number;
  /** The sentences behind it, as the source wrote them (a generator's warnings, findings). */
  lines?: string[];
  /** Where a click leads, where the source knows its place. */
  target?: NavTarget;
}

/** The kinds of missing value, in this order: from the LV itself, then what the modules report. */
export type MissingValueKind =
  /** Live positions whose quantity is missing (`quantityMissing`, as the status line counts them). */
  | 'mengen'
  /** Live positions without a unit price. */
  | 'preise'
  /** Entries of a source a module has no position template for: not tendered. */
  | 'vorlagen'
  /** Anything else a module reports as missing. */
  | 'sonstige';

/** One kind of missing value with its count and a way to the first one. */
export interface MissingValue {
  id: string;
  kind: MissingValueKind;
  count: number;
  /** The sentences behind it, where a module wrote them (one per entry). */
  lines?: string[];
  target?: NavTarget;
}

/** „Hinweise“: the tasks (counted at the button) and the missing values (not counted). */
export interface ProjectNotices {
  tasks: ProjectNotice[];
  missing: MissingValue[];
}

/** Order of the tasks: what stops a result, what is to decide and check, the rest. */
export const NOTICE_ORDER: readonly ProjectNoticeKind[] = [
  'nichtGelaufen',
  'konflikt',
  'regeln',
  'pruefen',
  'befunde',
  'checkpoint',
  'pruefmarken',
  'nichtAktuell',
  'ordner',
];

export const MISSING_ORDER: readonly MissingValueKind[] = ['mengen', 'preise', 'vorlagen', 'sonstige'];

/** The warnings of a node state that become tasks (the others are said elsewhere or not at all). */
const FROM_WARNING: Partial<Record<NodeWarningKind, ProjectNoticeKind>> = {
  konflikt: 'konflikt',
  pruefen: 'pruefen',
  befunde: 'befunde',
  checkpoint: 'checkpoint',
};

/** A rule value as the settings keep it: only what this file reads. */
export interface RuleValueState {
  value: unknown;
  confirmed?: boolean;
}

export interface NoticeSources {
  /** The open track's graph (`useStore.workflow`). */
  workflow: Workflow;
  /** Its last run; null: no run yet. */
  report: RunReport | null;
  /** What each block looked like at that run; without it nothing counts as „nicht aktuell“. */
  runFingerprints?: Readonly<Record<string, string>> | null;
  /** The files the blocks hold, by plain block id (`fingerprintFilesNow`). */
  files?: Readonly<Record<string, readonly FingerprintFile[]>>;
  /** Where a station lies: the open track, its phase and Gewerk (for the targets); null: no targets. */
  place?: { track: string; phase: PhaseKey; trade: string | null } | null;
  /** The project folder now (`useProjectFolder`). */
  folder?: { message: string | null; check: LinkedCheck | null } | null;
  /** The open Prüfmarken of the open LV (`openMarksIn`); absent or none: no notice. */
  marks?: OpenMarks | null;
  /** The open LV's positions: its missing quantities and prices. Absent: none counted. */
  positions?: readonly Position[] | null;
  /** The project's rule values (`settings.rules`). Absent: no task to confirm them. */
  rules?: Readonly<Record<string, RuleValueState | undefined>> | null;
}

const NO_FILES: Readonly<Record<string, readonly FingerprintFile[]>> = Object.freeze({});

/** Where a block's report id leads: the station `inner` of the Workflow node `node`. */
function targetOf(place: NoticeSources['place'], rid: string): NavTarget | undefined {
  if (!place) return undefined;
  const [node, station] = rid.split('/');
  if (!node) return undefined;
  return {
    kind: 'workflow',
    phase: place.phase,
    track: place.track,
    trade: place.trade,
    node,
    station: station ?? null,
  };
}

/** Every level of the graph with its path, the outer one first; blocks in run order. */
function levels(workflow: Workflow): { workflow: Workflow; path: string[] }[] {
  const out: { workflow: Workflow; path: string[] }[] = [];
  const walk = (w: Workflow, path: string[]) => {
    out.push({ workflow: w, path });
    for (const b of executionOrder(w) ?? w.blocks) {
      if (b.definition !== WORKFLOW_NODE_ID) continue;
      const inner = innerWorkflow(b);
      if (inner) walk(inner, [...path, b.id]);
    }
  };
  walk(workflow, []);
  return out;
}

/** Missing values a module reported, by kind: the sentences (each said once) and the first block. */
type ModuleGaps = Map<MissingValueKind, { lines: string[]; rid: string }>;

/** „Hinweise“ of the open LV: tasks in the order of `NOTICE_ORDER`, missing values in `MISSING_ORDER`. Never throws. */
export function projectNoticesOf(src: NoticeSources): ProjectNotices {
  const tasks: ProjectNotice[] = [];
  const gaps: ModuleGaps = new Map();
  try {
    collectRun(src, tasks, gaps);
  } catch {
    /* a graph that cannot be read gives no notice rather than none at all of the others */
  }
  try {
    collectRules(src, tasks);
  } catch {
    /* as above */
  }
  collectFolder(src, tasks);
  collectMarks(src, tasks);
  const rank = (k: ProjectNoticeKind) => NOTICE_ORDER.indexOf(k);
  // A stable sort: inside one kind the run order stays.
  const sorted = tasks
    .map((n, i) => ({ n, i }))
    .sort((a, b) => rank(a.n.kind) - rank(b.n.kind) || a.i - b.i)
    .map((x) => x.n);
  return { tasks: sorted, missing: missingValues(src, gaps) };
}

/** A message that is a task: no role, or `aufgabe`. */
const isTask = (item: NodeWarningItem): boolean => item.role === undefined || item.role === 'aufgabe';

/** Missing values among a warning's messages go to their list (said once); quantities and prices are counted from the LV. */
function takeGaps(items: readonly NodeWarningItem[], rid: string, gaps: ModuleGaps, seen: Set<string>): void {
  for (const item of items) {
    if (item.role !== 'fehlt') continue;
    if (item.missing === 'menge' || item.missing === 'preis') continue;
    if (seen.has(item.text)) continue;
    seen.add(item.text);
    const kind: MissingValueKind = item.missing === 'vorlage' ? 'vorlagen' : 'sonstige';
    const gap = gaps.get(kind) ?? { lines: [], rid };
    gap.lines.push(item.text);
    gaps.set(kind, gap);
  }
}

function collectRun(src: NoticeSources, out: ProjectNotice[], gaps: ModuleGaps): void {
  const { workflow, report, place } = src;
  const fingerprints = src.runFingerprints ?? null;
  const files = src.files ?? NO_FILES;
  // Blocks that did not run for a reason of their own; those behind them (`upstream`) are not listed.
  for (const s of report?.skipped ?? []) {
    if (s.upstream) continue;
    out.push({
      id: `nichtGelaufen:${s.id}`,
      kind: 'nichtGelaufen',
      text: `${s.label}: ${s.reason}`,
      target: targetOf(place, s.id),
    });
  }
  if (!report) return;
  const marks: NodeMarks = runMarksOf(workflow, fingerprints, files);
  const seen = new Map<ProjectNoticeKind, Set<string>>();
  const gapSeen = new Set<string>();
  const stale: string[] = [];
  for (const level of levels(workflow)) {
    const states = nodeStates({
      workflow: level.workflow,
      report,
      path: level.path,
      state: fingerprints ? { run: fingerprints, files: (id) => files[id] ?? [] } : undefined,
      marks,
    });
    for (const block of executionOrder(level.workflow) ?? level.workflow.blocks) {
      const z = states.get(block.id);
      if (!z) continue;
      const rid = [...level.path, block.id].join('/');
      // A Workflow node says what is inside it; its blocks are listed themselves.
      const isNode = block.definition === WORKFLOW_NODE_ID;
      if (z.stage === 'veraltet' && !isNode) stale.push(rid);
      // Q40 (NE16.7): a Workflow inside a Workflow is said once, at its node, as a Meldung to clear.
      const nested = z.warnings.find((w) => w.kind === 'workflowImWorkflow');
      if (nested) out.push({ id: `pruefen:${rid}`, kind: 'pruefen', text: instanceLabel(block), count: 1, lines: nested.texts, target: targetOf(place, rid) });
      if (isNode) continue;
      for (const w of z.warnings) {
        const kind = FROM_WARNING[w.kind];
        if (!kind) continue;
        // An LV passes through the blocks behind its LVZ: its conflicts are the LVZ's, said once.
        if (kind === 'konflikt' && block.definition !== LV_BLOCK_ID) continue;
        // Sorted by the field each message carries: tasks stay, missing values go to their list,
        // information goes nowhere.
        if (w.items) takeGaps(w.items, rid, gaps, gapSeen);
        const texts = w.items ? [...new Set(w.items.filter(isTask).map((x) => x.text))] : w.texts;
        // A warning whose messages are all missing values or information is no task.
        if (w.items && texts.length === 0) continue;
        // The same sentence handed on by a block behind is said once, at the first block.
        const said = seen.get(kind) ?? new Set<string>();
        seen.set(kind, said);
        const fresh = texts.filter((t) => !said.has(t));
        if (texts.length > 0 && fresh.length === 0) continue;
        for (const t of fresh) said.add(t);
        const count = w.items || (texts.length > 0 && fresh.length < texts.length) ? fresh.length : w.count;
        out.push({
          id: `${kind}:${rid}`,
          kind,
          text: instanceLabel(block),
          ...(count > 0 ? { count } : {}),
          ...(fresh.length > 0 ? { lines: fresh } : {}),
          target: targetOf(place, rid),
        });
      }
    }
  }
  if (stale.length > 0)
    out.push({
      id: 'nichtAktuell',
      kind: 'nichtAktuell',
      text: '',
      count: stale.length,
      target: targetOf(place, stale[0] as string),
    });
}

/**
 * „Regeln bestätigen“: per block that applies the project's rule values, how many are set and not
 * confirmed. An empty value (`null`) is „not applied“, not „to confirm“, and is not counted; once all
 * set values are confirmed the task is gone.
 */
function collectRules(src: NoticeSources, out: ProjectNotice[]): void {
  const rules = src.rules;
  if (!rules) return;
  const open = Object.values(rules).filter((r) => r != null && r.value != null && r.confirmed !== true).length;
  if (open === 0) return;
  for (const level of levels(src.workflow)) {
    for (const block of executionOrder(level.workflow) ?? level.workflow.blocks) {
      if (behaviourOf(block.definition)?.appliesRuleValues !== true) continue;
      const rid = [...level.path, block.id].join('/');
      out.push({ id: `regeln:${rid}`, kind: 'regeln', text: instanceLabel(block), count: open, target: targetOf(src.place, rid) });
    }
  }
}

/** The missing values: quantities and prices from the open LV, then what the modules reported. */
function missingValues(src: NoticeSources, gaps: ModuleGaps): MissingValue[] {
  const out: MissingValue[] = [];
  const live = (src.positions ?? []).filter((p) => !p.flags.isRemoved && hasQuantityAndPrice(p));
  const quantities = live.filter((p) => quantityMissing(p));
  const prices = live.filter((p) => p.unitPrice == null);
  const first = (list: readonly Position[]): NavTarget | undefined => (list[0] ? { kind: 'position', key: list[0].key } : undefined);
  if (quantities.length > 0) out.push({ id: 'fehlt:mengen', kind: 'mengen', count: quantities.length, target: first(quantities) });
  if (prices.length > 0) out.push({ id: 'fehlt:preise', kind: 'preise', count: prices.length, target: first(prices) });
  for (const kind of MISSING_ORDER) {
    const gap = gaps.get(kind);
    if (!gap || gap.lines.length === 0) continue;
    out.push({ id: `fehlt:${kind}`, kind, count: gap.lines.length, lines: gap.lines, target: targetOf(src.place, gap.rid) });
  }
  return out;
}

/** „Hinweise“ of the open LV now, from the stores (the open track's run, rules, LV, folder, marks). */
export function projectNoticesNow(): ProjectNotices {
  const s = useStore.getState();
  const { stack, activeTrack } = useStack.getState();
  if (!s.project || !stack) return { tasks: [], missing: [] };
  const track = activeTrack ? stack.tracks.find((t) => t.id === activeTrack) : undefined;
  const folder = useProjectFolder.getState();
  return projectNoticesOf({
    workflow: s.workflow,
    report: s.runReport,
    runFingerprints: s.runFingerprints,
    files: fingerprintFilesNow(s),
    place: track ? { track: track.id, phase: track.phase, trade: track.trade ?? null } : null,
    folder: { message: folder.message, check: folder.check },
    marks: openMarks(s),
    positions: s.project.positions,
    rules: s.settings.rules as unknown as Record<string, RuleValueState>,
  });
}

/**
 * The open Prüfmarken as one task: their number, one line per mark („01.02 Menge · „Aufmaß prüfen““)
 * and the way to the first marked position. A mark on a position out of the LV still counts.
 */
function collectMarks(src: NoticeSources, out: ProjectNotice[]): void {
  const marks = src.marks;
  if (!marks || marks.count === 0) return;
  const first = marks.items[0];
  out.push({
    id: 'pruefmarken',
    kind: 'pruefmarken',
    text: '',
    count: marks.count,
    lines: marks.items.map((m) => `${m.oz} ${m.place}${m.note ? ` · „${m.note}“` : ''}`),
    ...(first ? { target: first.target } : {}),
  });
}

function collectFolder(src: NoticeSources, out: ProjectNotice[]): void {
  const folder = src.folder;
  if (!folder) return;
  const page: NavTarget = { kind: 'werkzeug', id: 'ablage' };
  const report = folder.check?.report;
  const problems = (report?.fehlend.length ?? 0) + (report?.veraendert.length ?? 0);
  if (report && problems > 0 && report.zusammenfassung)
    out.push({
      id: 'ordner:pruefung',
      kind: 'ordner',
      text: report.zusammenfassung,
      count: problems,
      target: page,
    });
  if (folder.message)
    out.push({ id: 'ordner:meldung', kind: 'ordner', text: folder.message, target: page });
}
