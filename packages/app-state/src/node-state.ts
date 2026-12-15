/**
 * The state of one node in the Baukasten graph:
 * can it run, did it run, what did it give, what does it want looked at. Pure — the graph, the
 * parameter window and later the Fahrplan/Dashboard ask here; no component derives it on its own.
 *
 * Six answers matter on the node:
 * - `fehler` (⊗ fehlt): the node cannot run — an input is not wired, or the run report says it did
 *   not run for a reason of its own;
 * - `veraltet` (↻ aktualisieren): it ran, but its settings, its files or its wiring changed since
 *   then, or a block before it is out of date — the result on screen is not the current one;
 * - `warnung` (! prüfen): it ran, and something is to be looked at — findings, conflicts, warnings
 *   of the generator, checks that were not applied, a Workflow node with blocks inside that did not run
 *   (an open Prüfpunkt is not: it is the mark `checkpoint` with its own sign ◆, its task in `warnings`);
 * - `wartet` (◌): it did not run, or cannot yet, because a block before it has an error or waits
 *   itself. The cause sits there, so the Fahrplan lists only causes;
 * - `gut` (✓ fertig): it ran without anything to look at; `offen` (○): it has not run yet.
 * `geplant` (no code yet) keeps its own mark.
 *
 * Words are the screen's: this returns kinds, counts and the reasons the run report already wrote.
 */
import type { CheckResult } from '@lv-studio/check';
import type { GenerationResult } from '@lv-studio/core';
import { countConflicts } from '@lv-studio/lv-model';
import type { MessageRole, MissingSubject, ProposalResult } from '@lv-studio/module-api';
import {
  reportId,
  type Bundle,
  definitionOf,
  inputWireMissing,
  instanceLabel,
  type FingerprintFile,
  blockFingerprint,
  blockFingerprints,
  type PortKind,
  type RunReport,
  WORKFLOW_NODE_ID,
  type Workflow,
  type CheckpointState,
  changedSince,
  INPUT_NODE_ID,
  LV_BLOCK_ID,
  OUTPUT_NODE_ID,
  checkpointsIn,
  isBuilt,
  uncheckedBehind,
  WORKFLOW_IN_WORKFLOW,
  workflowInWorkflowProblem,
} from '@lv-studio/workflow';

export type NodeStage = 'fehler' | 'veraltet' | 'warnung' | 'wartet' | 'gut' | 'offen' | 'geplant';

/** Every state, worst first: the order a Fahrplan sorts by and a Spur takes its state from. */
export const NODE_STAGES: readonly NodeStage[] = ['fehler', 'veraltet', 'warnung', 'wartet', 'offen', 'gut', 'geplant'];

export type NodeErrorKind =
  /** An input is not wired, so the block cannot run (before or without a run). */
  | 'eingangFehlt'
  /** The run report: it did not run, for a reason of its own. */
  | 'nichtGelaufen';

export type NodeWarningKind =
  /** Findings of a check (Mengencheck, Produktcheck, BIM-Prüfung …). */
  | 'befunde'
  /** Open conflicts in the LV the block produced (source value moved, price, Positionsart). */
  | 'konflikt'
  /** Warnings of a generator: things to look at (missing heights, duplicate rooms …). */
  | 'pruefen'
  /** Checks with an empty threshold: „nicht geprüft" is not „nichts gefunden". */
  | 'nichtGeprueft'
  /** A Workflow node with blocks inside that did not run. */
  | 'teilweise'
  /** It did not run because a block before it did not (the cause is there, not here; stufe `wartet`). */
  | 'vorgelagert'
  /** Settings, files or wiring changed since the run, here or before it (stufe `veraltet`). */
  | 'geaendert'
  /** A Prüfpunkt ◆ at its output waits to be confirmed. */
  | 'checkpoint'
  /** The text written by hand in a Hauptbaustein of texts, its source moved under it (NE16.6, `textMoved`). */
  | 'quelleGeaendert'
  /** A Workflow node inside a Workflow (Q40: a Workflow contains no Workflows): an older file, reported, never changed. */
  | 'workflowImWorkflow';

export interface NodeWarning {
  kind: NodeWarningKind;
  count: number;
  /** The texts behind it, as the block or the report wrote them (may be empty). */
  texts: string[];
  /**
   * For `pruefen` and `befunde`: each message with what it asks of the planner (`role`, absent: a
   * task), as its source set it — „Hinweise“ sorts by this field, never by the sentence.
   */
  items?: NodeWarningItem[];
}

/** One message behind a warning, with its role as the source set it. */
export interface NodeWarningItem {
  text: string;
  role?: MessageRole;
  missing?: MissingSubject;
}

/** A message's role and subject, only where the source set them. */
function itemOf(m: { text: string; role?: unknown; missing?: unknown }): NodeWarningItem {
  return {
    text: m.text,
    ...(typeof m.role === 'string' ? { role: m.role as MessageRole } : {}),
    ...(typeof m.missing === 'string' ? { missing: m.missing as MissingSubject } : {}),
  };
}

export interface NodeResult {
  port: PortKind;
  /** Positions, findings, rows … — what a planner would count, not the number of bundles. */
  count: number;
}

export interface NodeState {
  id: string;
  stage: NodeStage;
  error: { kind: NodeErrorKind; text: string } | null;
  warnings: NodeWarning[];
  /** Ran in the last run. */
  ran: boolean;
  /** There was a run at all (`false`: „noch kein Lauf"). */
  run: boolean;
  results: NodeResult[];
  /** „aktualisieren aus“: it passes its kept output on. Only when true. */
  frozen?: boolean;
  /** Its Prüfpunkt ◆, when it has one. */
  checkpoint?: 'open' | 'confirmed';
  /** Behind an open Prüfpunkt: what it gives is „ungeprüft“. Only when true. */
  unchecked?: boolean;
}

/** Marks over every level (`runMarksOf` in refresh.ts), by report id. */
export interface NodeMarks {
  changed?: ReadonlySet<string>;
  unchecked?: ReadonlySet<string>;
  checkpoints?: ReadonlyMap<string, 'open' | 'confirmed'>;
  /** Workflow nodes whose LV is current and only blocks behind it are not (`RunMarks.behind`). */
  behind?: ReadonlySet<string>;
  /** Hauptbausteine of texts whose text by hand had its source move under it (`blockTextsMoved`, NE16.6). */
  textMoved?: ReadonlySet<string>;
}

export interface NodeInput {
  /** The workflow on the level shown (`workflowAmPfad`). */
  workflow: Workflow;
  report: RunReport | null;
  /** The level's path (`bkPfad`): the report names a block by its path. */
  path: readonly string[];
  /**
   * What each block looked like when the report was made (`blockFingerprints`, by report id),
   * and how to read its files now. Without it nothing counts as out of date.
   */
  state?: RunBase;
  /** What changed on other levels, Prüfpunkte and „ungeprüft“. */
  marks?: NodeMarks;
}

export interface RunBase {
  run: Readonly<Record<string, string>>;
  files?: (id: string) => readonly FingerprintFile[];
}

export { blockFingerprint, blockFingerprints };


function countFrom(port: PortKind, values: readonly unknown[]): number {
  if (port === 'positions') return (values as ProposalResult[]).reduce((n, r) => n + (r?.proposals?.length ?? 0), 0);
  if (port === 'lv') return (values as GenerationResult[]).reduce((n, r) => n + (Array.isArray(r?.positions) ? r.positions.length : 0), 0);
  if (port === 'findings') {
    return values.reduce<number>((n, r) => n + (Array.isArray((r as { findings?: unknown[] })?.findings) ? (r as { findings: unknown[] }).findings.length : 1), 0);
  }
  return values.length;
}

function resultsFrom(bundle: Bundle | undefined): NodeResult[] {
  if (!bundle) return [];
  return (Object.entries(bundle) as [PortKind, unknown[] | undefined][])
    .filter(([, w]) => Array.isArray(w) && w.length > 0)
    .map(([port, w]) => ({ port, count: countFrom(port, w as unknown[]) }));
}

function warningsFrom(bundle: Bundle | undefined): NodeWarning[] {
  if (!bundle) return [];
  const out: NodeWarning[] = [];
  const hints = [
    ...((bundle.positions ?? []) as ProposalResult[]).flatMap((r) => [...(r?.warnings ?? [])]),
    // What the LV block or a price block said on the way (LV parts, differing prices).
    ...((bundle.lv ?? []) as { warnings?: { text: string }[] }[]).flatMap((l) => (Array.isArray(l?.warnings) ? l.warnings : [])),
  ];
  if (hints.length > 0) out.push({ kind: 'pruefen', count: hints.length, texts: [...new Set(hints.map((w) => w.text))], items: hints.map(itemOf) });
  const findings = (bundle.findings ?? []) as Partial<CheckResult>[];
  const found = findings.flatMap((r) => (Array.isArray(r?.findings) ? r.findings : []));
  if (found.length > 0) out.push({ kind: 'befunde', count: found.length, texts: [...new Set(found.map((f) => f.text))], items: found.map(itemOf) });
  const not = findings.flatMap((r) => (Array.isArray(r?.notRun) ? r.notRun : []));
  if (not.length > 0) out.push({ kind: 'nichtGeprueft', count: not.length, texts: [...new Set(not.map((x) => x.reason))] });
  const lvs = ((bundle.lv ?? []) as (GenerationResult & { kind?: unknown })[]).filter((lv) => lv?.kind === undefined && Array.isArray(lv?.positions));
  const conflicts = lvs.reduce((n, lv) => n + countConflicts(lv.positions), 0);
  if (conflicts > 0) out.push({ kind: 'konflikt', count: conflicts, texts: [] });
  return out;
}

/** The state of the node `id` on the level `eingabe.workflow`. */
export function nodeState(input: NodeInput, id: string): NodeState {
  return stateWith(input, id, new Map());
}

function stateWith(input: NodeInput, id: string, already: Map<string, NodeState | null>): NodeState {
  const done = already.get(id);
  if (done) return done;
  // A wire loop is refused when drawn; a file could still carry one. Inside the loop it is open.
  if (already.has(id)) return { id, stage: 'offen', error: null, warnings: [], ran: false, run: input.report !== null, results: [] };
  already.set(id, null);
  const z = withMarks(input, id, ownState(input, id, already));
  already.set(id, z);
  return z;
}

/** Frozen, Prüfpunkt and „ungeprüft“ on top of the node's state. */
function withMarks(input: NodeInput, id: string, z: NodeState): NodeState {
  const block = input.workflow.blocks.find((b) => b.id === id);
  const rid = reportId(input.path, id);
  let out = z;
  if (block?.frozen) out = { ...out, frozen: true };
  const cp = input.marks?.checkpoints?.get(rid);
  if (cp) {
    out = { ...out, checkpoint: cp };
    // Open, once it gave something: a task for „Hinweise“, but no state of the node (NF3, Befund 14): the
    // Prüfpunkt is a mark at its output with a sign of its own (◆), and the word „prüfen“ would read as if the
    // whole Baustein were to be looked at. The run behind it goes on; what follows is „ungeprüft“.
    if (cp === 'open' && out.ran) out = { ...out, warnings: [...out.warnings, { kind: 'checkpoint', count: 1, texts: [] }] };
  }
  if (input.marks?.unchecked?.has(rid)) out = { ...out, unchecked: true };
  // Q40 (NE16.7): a Workflow node inside a Workflow opens and runs as it is; its node says the rule.
  if (block?.definition === WORKFLOW_NODE_ID && workflowInWorkflowProblem(input.path)) {
    out = {
      ...out,
      stage: out.stage === 'gut' || out.stage === 'offen' ? 'warnung' : out.stage,
      warnings: [...out.warnings, { kind: 'workflowImWorkflow', count: 1, texts: [WORKFLOW_IN_WORKFLOW] }],
    };
  }
  // A text by hand whose source moved (Vorbemerkungen, Projektbeschreibung): ! until the planner chooses; a run never
  // settles it, because a run never overwrites her text (NE16.6).
  if (input.marks?.textMoved?.has(rid)) {
    out = {
      ...out,
      stage: out.stage === 'gut' || out.stage === 'offen' ? 'warnung' : out.stage,
      warnings: [...out.warnings, { kind: 'quelleGeaendert', count: 1, texts: [] }],
    };
  }
  return out;
}

/** The blocks wired into `id`, with their states (each computed once per level). */
function before(input: NodeInput, id: string, already: Map<string, NodeState | null>): NodeState[] {
  const from = [...new Set(input.workflow.connections.filter((c) => c.to === id).map((c) => c.from))];
  return from.map((v) => stateWith(input, v, already));
}

/**
 * Eingang and Ausgang inside a Workflow node pass values through and never run themselves (run.ts):
 * they show the run of their workflow — ran once a block inside it ran, as the node outside says
 * „innen N gelaufen“. `undefined` for every other block, and on the top level.
 */
export function passThroughRan(report: RunReport | null, path: readonly string[], definition: string): boolean | undefined {
  if (path.length === 0 || (definition !== INPUT_NODE_ID && definition !== OUTPUT_NODE_ID)) return undefined;
  const inside = `${path.join('/')}/`;
  return report?.ran.some((x) => x.startsWith(inside)) ?? false;
}

function nameFrom(workflow: Workflow, id: string): string {
  const b = workflow.blocks.find((x) => x.id === id);
  return b ? instanceLabel(b) : id;
}

function ownState(input: NodeInput, id: string, already: Map<string, NodeState | null>): NodeState {
  const { workflow, report, path, state } = input;
  const block = workflow.blocks.find((b) => b.id === id);
  const def = block ? definitionOf(block) : undefined;
  const empty: NodeState = { id, stage: 'offen', error: null, warnings: [], ran: false, run: report !== null, results: [] };
  if (!block || !def) return empty;
  if (!isBuilt(def)) return { ...empty, stage: 'geplant' };
  const through = passThroughRan(report, path, block.definition);
  if (through !== undefined) return through ? { ...empty, stage: 'gut', ran: true } : empty;
  const rid = reportId(path, id);
  const beforeStates = before(input, id, already);
  const waiting = (texts: string[]): NodeState => ({
    ...empty,
    stage: 'wartet',
    warnings: [{ kind: 'vorgelagert', count: texts.length, texts }],
  });
  const skipped = report?.skipped.find((x) => x.id === rid);
  if (skipped) {
    if (skipped.upstream) return waiting([skipped.reason]);
    // Nothing to read yet and nothing wrong (KB6.4): a Hinweis, not ⊗. It gave nothing: missing stays missing.
    if (skipped.hint) {
      const item: NodeWarningItem = { text: skipped.reason, role: 'information' };
      return { ...empty, stage: 'warnung', warnings: [{ kind: 'pruefen', count: 1, texts: [skipped.reason], items: [item] }] };
    }
    return { ...empty, stage: 'fehler', error: { kind: 'nichtGelaufen', text: skipped.reason } };
  }
  // It ran: out of date when it, its wires or a block before it changed since; else its findings.
  const current = (z: NodeState): NodeState => {
    // A frozen block does not run: nothing about it goes out of date.
    if (!state || block.frozen) return z;
    const then = state.run[rid];
    const self = then !== undefined && then !== blockFingerprint(workflow, id, state.files?.(id));
    const stale = beforeStates.filter((v) => v.stage === 'veraltet');
    // Changed on another level: before the Workflow node this block sits in.
    const elsewhere = !self && stale.length === 0 && !!input.marks?.changed?.has(rid) && !block.frozen;
    // A Workflow node is not current while a block inside it is not: `changedSince`
    // walks into the node but never names the node itself.
    const inside =
      !self && stale.length === 0 && !elsewhere && block.definition === WORKFLOW_NODE_ID && [...(input.marks?.changed ?? [])].some((k) => k.startsWith(`${rid}/`));
    if (!self && stale.length === 0 && !elsewhere && !inside) return z;
    // `'!'`: kept from an earlier run while a block before it ran again (`sourceLoaded`, ↻ on a block before it).
    const texts = self
      ? [then === '!' ? 'Ein Baustein davor wurde aktualisiert.' : 'Einstellungen, Dateien oder Kabel haben sich seit dem Lauf geändert.']
      : elsewhere
        ? ['Ein Baustein davor ist nicht aktuell.']
        : inside
          ? [input.marks?.behind?.has(rid) ? 'Das LV ist aktuell; Bausteine dahinter sind nicht aktuell.' : 'Ein Baustein darin ist nicht aktuell.']
          : stale.map((v) => `„${nameFrom(workflow, v.id)}“ ist nicht aktuell.`);
    return { ...z, stage: 'veraltet', warnings: [{ kind: 'geaendert', count: texts.length, texts }, ...z.warnings] };
  };
  if (block.definition === WORKFLOW_NODE_ID && report) {
    const inside = report.skipped.filter((x) => x.id.startsWith(`${rid}/`));
    const ran = report.ran.some((x) => x.startsWith(`${rid}/`));
    const warnings: NodeWarning[] =
      inside.length > 0 ? [{ kind: 'teilweise', count: inside.length, texts: inside.map((x) => `${x.label}: ${x.reason}`) }] : [];
    const stage: NodeStage = warnings.length > 0 ? 'warnung' : ran ? 'gut' : 'offen';
    const z: NodeState = { ...empty, stage, warnings, ran, results: resultsFrom(report.outputs.get(rid)) };
    return ran ? current(z) : z;
  }
  if (report?.ran.includes(rid)) {
    const bundle = report.outputs.get(rid);
    const warnings = warningsFrom(bundle);
    return current({ ...empty, stage: warnings.length > 0 ? 'warnung' : 'gut', warnings, ran: true, results: resultsFrom(bundle) });
  }
  if (inputWireMissing(workflow, block)) {
    return { ...empty, stage: 'fehler', error: { kind: 'eingangFehlt', text: '' } };
  }
  const waitsOn = beforeStates.filter((v) => v.stage === 'fehler' || v.stage === 'wartet');
  if (waitsOn.length > 0) return waiting(waitsOn.map((v) => `wartet auf „${nameFrom(workflow, v.id)}“`));
  return empty;
}

/**
 * Every node of a level at once — what a Fahrplan or Dashboard would read („wo stehe ich, wo ist
 * etwas zu tun"), from the same answer the graph shows.
 */
export function nodeStates(input: NodeInput): Map<string, NodeState> {
  const already = new Map<string, NodeState | null>();
  return new Map(input.workflow.blocks.map((b) => [b.id, stateWith(input, b.id, already)]));
}

/** How many nodes of a level are in each state: the line a Fahrplan would print. */
export function nodeBalance(input: NodeInput): Record<NodeStage, number> {
  const balance: Record<NodeStage, number> = { fehler: 0, veraltet: 0, warnung: 0, wartet: 0, gut: 0, offen: 0, geplant: 0 };
  for (const z of nodeStates(input).values()) balance[z.stage] += 1;
  return balance;
}

/** What the graph marks beside a node's own state, for every level at once. */
export interface RunMarks {
  /** Changed since the run, or behind something that did (`changedSince`). */
  changed: ReadonlySet<string>;
  /** Behind an open Prüfpunkt. */
  unchecked: ReadonlySet<string>;
  /** Every Prüfpunkt and its state. */
  checkpoints: ReadonlyMap<string, Exclude<CheckpointState, 'none'>>;
  /**
   * Workflow nodes whose LV is current while blocks behind it inside the node are not („Das LV
   * ist aktuell, nur die Knoten danach nicht“): every block of the node that is
   * not current lies behind an LV block of the node, and no LV block of the node is out of date.
   * A subset of the nodes `changed` names or has a block inside of.
   */
  behind: ReadonlySet<string>;
  /**
   * Hauptbausteine of texts whose text by hand had its source move under it (NE16.6): not of the run, so not
   * from `runMarksOf`; the store adds them (`blockTextsMoved`, in `runMarksNow` and the shared `useRunMarks`).
   */
  textMoved?: ReadonlySet<string>;
}

/**
 * The Workflow nodes, on every level, whose main product — the LV blocks directly inside them — is
 * current while blocks behind it are not (`RunMarks.behind`). Read from `changed` and the wires only.
 */
export function behindProduct(workflow: Workflow, changed: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  const walk = (level: Workflow, prefix: string) => {
    for (const block of level.blocks) {
      const inner = (block.config as { workflow?: Workflow } | undefined)?.workflow;
      if (block.definition !== WORKFLOW_NODE_ID || !inner) continue;
      const rid = `${prefix}${block.id}`;
      walk(inner, `${rid}/`);
      const lvs = inner.blocks.filter((b) => b.definition === LV_BLOCK_ID).map((b) => b.id);
      if (lvs.length === 0 || changed.has(rid) || lvs.some((id) => changed.has(`${rid}/${id}`))) continue;
      const stale = new Set([...changed].filter((k) => k.startsWith(`${rid}/`)).map((k) => k.slice(rid.length + 1).split('/')[0] as string));
      if (stale.size === 0) continue;
      // What lies behind an LV block of the node, along its wires.
      const reach = new Set<string>();
      const queue = [...lvs];
      while (queue.length > 0) {
        const id = queue.shift() as string;
        for (const c of inner.connections) {
          if (c.from !== id || reach.has(c.to)) continue;
          reach.add(c.to);
          queue.push(c.to);
        }
      }
      if ([...stale].every((id) => reach.has(id))) out.add(rid);
    }
  };
  walk(workflow, '');
  return out;
}

const known = new WeakMap<Workflow, { run: unknown; files: unknown; marks: RunMarks }>();

/** The marks for a workflow, its run's fingerprints and the files the blocks hold; kept per state. */
export function runMarksOf(
  workflow: Workflow,
  run: Readonly<Record<string, string>> | null,
  files: Readonly<Record<string, readonly FingerprintFile[]>>,
): RunMarks {
  const hit = known.get(workflow);
  if (hit && hit.run === run && hit.files === files) return hit.marks;
  const of = (id: string) => files[id] ?? [];
  const changed: ReadonlySet<string> = run ? changedSince(workflow, run, of) : new Set();
  const marks: RunMarks = {
    changed,
    unchecked: uncheckedBehind(workflow, of),
    checkpoints: new Map(checkpointsIn(workflow, of).map((c) => [c.rid, c.state])),
    behind: behindProduct(workflow, changed),
  };
  known.set(workflow, { run, files, marks });
  return marks;
}

/**
 * What a reading block wrote about its file: „Excel → Tabelle“ the sheet, the
 * header row and merged cells (`note`, `hinweise` of its table), „LV lesen“ the GAEB phase, the
 * check note of X84/X86 and the reader's warnings (`bericht` of its LV), „Mengen zuordnen“ how many
 * list positions got a quantity. Only these payloads;
 * the lines are the block's own, in its order. Empty when the block wrote none or did not run.
 */
export function readingReportOf(bundle: Bundle | undefined): string[] {
  if (!bundle) return [];
  const lines: string[] = [];
  for (const v of (bundle.list ?? []) as { kind?: unknown; note?: unknown; hinweise?: unknown }[]) {
    if (v?.kind !== 'liste') continue;
    if (typeof v.note === 'string') lines.push(v.note);
    if (Array.isArray(v.hinweise)) lines.push(...v.hinweise.filter((x): x is string => typeof x === 'string'));
  }
  for (const v of (bundle.lv ?? []) as { kind?: unknown; bericht?: unknown }[]) {
    if (v?.kind === 'gaeb-lv' && Array.isArray(v.bericht)) lines.push(...v.bericht.filter((x): x is string => typeof x === 'string'));
  }
  // „Mengen zuordnen“: „x von y Position(en) mit Menge.“ and what arrived twice.
  for (const v of (bundle.findings ?? []) as { kind?: unknown; bericht?: unknown }[]) {
    if (v?.kind === 'mengen-zuordnen' && Array.isArray(v.bericht)) lines.push(...v.bericht.filter((x): x is string => typeof x === 'string'));
  }
  return lines;
}
