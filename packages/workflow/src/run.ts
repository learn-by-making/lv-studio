import { isBuilt } from './block-status.js';
import type { BlockId, PortKind } from './catalogue.js';
import { OUTPUT_NODE_ID, INPUT_NODE_ID, WORKFLOW_NODE_ID } from './nodes.js';
import { filePlugs, readPlugs } from './plug.js';
import { bundleWithRole, withPlugRole } from './plug-role.js';
import { inputKinds } from './ports.js';
import {
  type BlockInstance,
  definitionOf,
  executionOrder,
  innerWorkflow,
  instanceLabel,
  type Workflow,
} from './workflow.js';

/**
 * Running a workflow.
 *
 * The chain is executed, not drawn: a pipeline hardcoded in the app works for
 * exactly one shape — one room list, one generator, one LV — and silently does
 * nothing for any other, which is the worst way for a composable tool to fail.
 *
 * This file is the generic part: walk the graph, carry values along the wires,
 * and say precisely what did not run and why. It knows nothing about rooms or
 * positions — the domain lives in the runners the app registers, so this stays
 * pure and testable.
 */

/**
 * What travels on the wires: a list of values per port kind.
 *
 * A list, not a single value, because two blocks may feed the same input —
 * two room lists into one generator is a real case, and the generator should
 * see both rather than one of them winning silently.
 */
export type Bundle = Partial<Record<PortKind, unknown[]>>;

export interface RunInput {
  instance: BlockInstance;
  /** Everything that arrived on this block's inputs, gathered per kind. */
  inputs: Bundle;
  /**
   * For the runner of the Eingang (`INPUT_NODE_ID`, KA3): the plug whose file of the Ablage is to be
   * read. The runner gives that file's data on the plug's kind, or throws its German reason.
   */
  plug?: { index: number; kind: PortKind; file: string };
}

/** What a block actually does. Registered by the app, which owns the domain. */
export type BlockRunner = (input: RunInput) => Bundle | Promise<Bundle>;

/** Runners by catalogue id. A definition without one can be drawn, not run. */
export type Runners = Readonly<Record<string, BlockRunner>>;

/**
 * The runners of shipped blocks, for `satisfies`: a key that is no `BlockId` is a compile error,
 * while the table stays `Runners`, so runners of own blocks (ids made at run time) join it.
 */
export type BuiltInRunners = { readonly [K in BlockId]?: BlockRunner };

export interface SkippedBlock {
  id: string;
  label: string;
  /** Why it did not run, in the planner's words. */
  reason: string;
  /** True when the cause is upstream rather than this block itself. */
  upstream: boolean;
  /**
   * Nothing is wrong: the block has nothing to read yet, and the planner may not need it (a door
   * list while the project has no doors, KB6.4). A Hinweis, not an error; it still gave nothing.
   */
  hint?: true;
}

/**
 * Thrown by a runner that has nothing to read yet and is not at fault for it: the run reports it as
 * a Hinweis (`SkippedBlock.hint`), not as an error. What is missing stays missing; nothing is given.
 */
export class NothingToReadYet extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NothingToReadYet';
  }
}

export interface RunReport {
  /** Instance ids that ran, in the order they ran. */
  ran: string[];
  skipped: SkippedBlock[];
  /** What each block that ran produced. */
  outputs: Map<string, Bundle>;
  /** True when the graph could not be ordered at all. */
  cyclic: boolean;
  /**
   * What reached the workflow's Ausgänge on the top level: what the workflow gives out.
   * Empty without an Ausgang.
   */
  workflowOutput?: Bundle;
  /**
   * Of `ran`: the blocks whose output was taken over from the last run (`RunOptions.reuse`) because
   * they were current or not needed for the target. Absent without options.
   */
  reused?: string[];
  /** Of `ran`: frozen blocks (`BlockInstance.frozen`) that passed their kept output on. */
  frozen?: string[];
}

/** How far a run is: blocks done of those it has to look at, and the one just done. */
export interface RunProgress {
  done: number;
  total: number;
  label: string;
}

/**
 * Refreshing by hand. Without options a run runs everything, as before.
 */
export interface RunOptions {
  /**
   * Refresh only what this block (report id, `wf-x/id`) needs: itself and every block before it, on
   * every level (the Workflow nodes it sits in and what feeds them). Blocks not needed keep their
   * output from `reuse`.
   */
  target?: string;
  /** The last run: a block that is current (`isStale` says no) passes its output on from there. */
  reuse?: RunReport | null;
  /** Is the block at this report id out of date? Without it nothing counts as current. */
  isStale?: (id: string) => boolean;
  /** The kept output of a frozen block, by report id; none: the block cannot pass anything on. */
  frozen?: (id: string) => Bundle | undefined;
  onProgress?: (progress: RunProgress) => void;
  /** Give the screen a turn between blocks, so a progress bar can draw (a person pressed ↻). */
  breathe?: boolean;
}

/** What a frozen block („festgehalten“ on screen) without a kept output says. */
export const FROZEN_WITHOUT_OUTPUT = 'Festgehalten, aber ohne Ergebnis — einmal aktualisieren.';

function merge(target: Bundle, source: Bundle): Bundle {
  const next: Bundle = { ...target };
  for (const [kind, values] of Object.entries(source) as [PortKind, unknown[]][]) {
    if (values === undefined || values.length === 0) continue;
    next[kind] = [...(next[kind] ?? []), ...values];
  }
  return next;
}

/** The values a block receives: everything its feeders put on a matching port. */
export function inputsFor(
  workflow: Workflow,
  instance: BlockInstance,
  outputs: ReadonlyMap<string, Bundle>,
  /** What each plug of an Eingang that holds a file handed on, by the Eingang's id and the plug. */
  plugOutputs?: ReadonlyMap<string, ReadonlyMap<number, Bundle>>,
): Bundle {
  const definition = definitionOf(instance);
  if (!definition) return {};

  let gathered: Bundle = {};
  for (const connection of workflow.connections) {
    if (connection.to !== instance.id) continue;
    const produced = outputs.get(connection.from);
    if (!produced) continue;
    // Only what this wire carries, and only into a port the block has.
    // A block that emits `positions` and `lv` into something wired on
    // `positions` must not have the `lv` appear out of nowhere.
    if (connection.fromPort !== connection.toPort) continue;
    if (!inputKinds(definition).includes(connection.toPort)) continue;
    // A wire from a plug that holds a file carries that file's data only.
    const plugs = connection.plug !== undefined ? plugOutputs?.get(connection.from) : undefined;
    const values = plugs ? plugs.get(connection.plug as number)?.[connection.fromPort] : produced[connection.fromPort];
    if (values && values.length > 0) gathered = merge(gathered, { [connection.toPort]: values });
  }
  return gathered;
}

/**
 * Walk the workflow and run what can run.
 *
 * Nothing throws: a block that fails is reported with its reason and its
 * dependants are reported as blocked by it. A half-run chain with a clear
 * account of where it stopped is more use than an exception.
 */
export async function runWorkflow(workflow: Workflow, runners: Runners, options?: RunOptions): Promise<RunReport> {
  const target = options?.target ? options.target.split('/') : null;
  const ctx: RunContext = {
    runners,
    options: options ?? {},
    progress: { done: 0, total: options?.onProgress ? neededFor(workflow, target).length : 0 },
    reused: [],
    frozen: [],
  };
  const report = await runLevel(workflow, ctx, '', '', {}, false, target);
  return options ? { ...report, reused: ctx.reused, frozen: ctx.frozen } : report;
}

interface RunContext {
  runners: Runners;
  options: RunOptions;
  progress: { done: number; total: number };
  reused: string[];
  frozen: string[];
}

/** A block that does something (not an Eingang, Ausgang or Workflow node). */
function isLeaf(block: BlockInstance): boolean {
  return block.definition !== INPUT_NODE_ID && block.definition !== OUTPUT_NODE_ID && block.definition !== WORKFLOW_NODE_ID;
}

/** `id` and every block wired into it, directly or not, on one level. */
export function ancestorsOn(workflow: Workflow, id: string): Set<string> {
  const out = new Set<string>([id]);
  const todo = [id];
  while (todo.length > 0) {
    const at = todo.pop() as string;
    for (const c of workflow.connections) {
      if (c.to === at && !out.has(c.from)) {
        out.add(c.from);
        todo.push(c.from);
      }
    }
  }
  return out;
}

/**
 * The report ids of the blocks a refresh of `target` (path parts) needs: on each level the block on
 * the path and its ancestors; an ancestor that is a Workflow node with everything inside. Null: all.
 */
export function neededFor(workflow: Workflow, target: readonly string[] | null, path = ''): string[] {
  const need = target && target.length > 0 ? ancestorsOn(workflow, target[0] as string) : null;
  const out: string[] = [];
  for (const block of workflow.blocks) {
    if (need && !need.has(block.id)) continue;
    const inside = block.definition === WORKFLOW_NODE_ID ? innerWorkflow(block) : null;
    if (inside) {
      const rest = target && block.id === target[0] && target.length > 1 ? target.slice(1) : null;
      out.push(...neededFor(inside, rest, `${path + block.id}/`));
    } else if (isLeaf(block)) out.push(path + block.id);
  }
  return out;
}

/**
 * One level of a run. Inside a Workflow node `pfad` is the node's id path („gruppe/“) and
 * `titel` its name path („Gruppe › “): a block inside is reported under its path id, so two blocks
 * with the same id on different levels stay apart in the report. The Eingang hands on
 * what reached the node, and what reaches the Ausgang is the node's output (`workflowOutput`). The node
 * and its Eingang and Ausgang are not counted as run: they do nothing but carry, and `collect()`
 * must not see a value twice.
 */
async function runLevel(
  workflow: Workflow,
  ctx: RunContext,
  path: string,
  title: string,
  typed: Bundle,
  /** Nothing reached the node because a block before it failed: the Eingang counts as failed. */
  inputFailed = false,
  /** The rest of the target's path on this level; null: everything here is needed. */
  target: readonly string[] | null = null,
): Promise<RunReport & { workflowOutput: Bundle }> {
  const { runners, options } = ctx;
  const order = executionOrder(workflow);
  if (order === null) {
    return {
      ran: [],
      skipped: workflow.blocks.map((block) => ({
        id: path + block.id,
        label: title + instanceLabel(block),
        reason: 'Der Workflow enthält einen Kreis und kann nicht ausgeführt werden.',
        upstream: true,
      })),
      outputs: new Map(),
      cyclic: true,
      workflowOutput: {},
    };
  }

  // Keyed by the id on this level; the report carries path ids.
  const outputs = new Map<string, Bundle>();
  const plugOutputs = new Map<string, Map<number, Bundle>>();
  const reported = new Map<string, Bundle>();
  const ran: string[] = [];
  const skipped: SkippedBlock[] = [];
  const failed = new Set<string>();
  let workflowOutput: Bundle = {};

  const step = (block: BlockInstance) => {
    if (!options.onProgress || !isLeaf(block)) return;
    ctx.progress.done += 1;
    options.onProgress({ done: ctx.progress.done, total: ctx.progress.total, label: title + instanceLabel(block) });
  };
  const skip = (block: BlockInstance, reason: string, upstream: boolean, hint = false) => {
    failed.add(block.id);
    skipped.push({ id: path + block.id, label: title + instanceLabel(block), reason, upstream, ...(hint ? { hint: true as const } : {}) });
    step(block);
  };
  /** Pass a block's output on without running it: reused from the last run, or frozen. */
  const pass = (block: BlockInstance, rid: string, bundle: Bundle, list: string[]) => {
    outputs.set(block.id, bundle);
    reported.set(rid, bundle);
    ran.push(rid);
    list.push(rid);
    step(block);
  };
  const last = options.reuse ?? null;
  // Only what the target needs runs; the rest keeps what the last run gave.
  const need = target && target.length > 0 ? ancestorsOn(workflow, target[0] as string) : null;

  for (const block of order) {
    // Let the screen draw the progress bar between blocks.
    if (options.breathe && isLeaf(block)) await new Promise((resolve) => setTimeout(resolve, 0));
    if (need && !need.has(block.id)) {
      const rid = path + block.id;
      if (!last) continue;
      // Everything the last run said about it (and inside it) stays: its files and tiles too.
      for (const id of last.ran) {
        if ((id === rid || id.startsWith(`${rid}/`)) && last.outputs.has(id)) {
          reported.set(id, last.outputs.get(id) as Bundle);
          ran.push(id);
          ctx.reused.push(id);
        }
      }
      skipped.push(...last.skipped.filter((x) => x.id === rid || x.id.startsWith(`${rid}/`)));
      continue;
    }
    if (block.definition === INPUT_NODE_ID) {
      // What reached the node, and the files of the Ablage its plugs hold, read here (KA3). A plug's Rolle
      // goes with what it hands on (NE14): a cable's values and a file's alike.
      const plugs = readPlugs(block.config);
      let handed = typed;
      for (const p of plugs) if (p.kind && !p.source && p.role) handed = bundleWithRole(handed, p.kind, p.role);
      const reader = runners[INPUT_NODE_ID];
      const byPlug = new Map<number, Bundle>();
      // A wire that names a plug taking a cable carries what came from outside on its kind (NE14).
      plugs.forEach((p, i) => {
        if (p.kind && !p.source) byPlug.set(i, { [p.kind]: handed[p.kind] ?? [] });
      });
      for (const plug of filePlugs(block.config)) {
        if (!reader) continue;
        try {
          const read = await reader({ instance: block, inputs: {}, plug });
          const role = plugs[plug.index]?.role;
          const values = read[plug.kind] ?? [];
          const only: Bundle = { [plug.kind]: role ? withPlugRole(values, role) : values };
          byPlug.set(plug.index, only);
          handed = merge(handed, only);
        } catch (error) {
          // The wire from this plug carries nothing; the block behind says what it misses.
          byPlug.set(plug.index, {});
          skipped.push({
            id: path + block.id,
            label: `${title + instanceLabel(block)} · ${plug.file}`,
            reason: error instanceof Error ? error.message : 'Unbekannter Fehler.',
            upstream: false,
          });
        }
      }
      plugOutputs.set(block.id, byPlug);
      outputs.set(block.id, handed);
      if (inputFailed) failed.add(block.id);
      continue;
    }
    if (block.definition === OUTPUT_NODE_ID) {
      workflowOutput = merge(workflowOutput, inputsFor(workflow, block, outputs, plugOutputs));
      continue;
    }

    const definition = definitionOf(block);

    if (!definition) {
      skip(block, `„${block.definition}“ steht nicht im Baukasten.`, false);
      continue;
    }

    if (!isBuilt(definition)) {
      skip(block, `„${definition.name}“ ist noch nicht verfügbar.`, false);
      continue;
    }

    const inputs = inputsFor(workflow, block, outputs, plugOutputs);

    if (block.definition === WORKFLOW_NODE_ID) {
      const inside = innerWorkflow(block);
      if (!inside) {
        skip(block, `„${instanceLabel(block)}“ enthält keinen lesbaren Workflow.`, false);
        continue;
      }
      const nothingCame = Object.keys(inputs).length === 0;
      const predecessorMissing = workflow.connections.some((c) => c.to === block.id && failed.has(c.from));
      const innerTarget = target && block.id === target[0] && target.length > 1 ? target.slice(1) : null;
      const sub = await runLevel(inside, ctx, `${path + block.id}/`, `${title + instanceLabel(block)} › `, inputs, nothingCame && predecessorMissing, innerTarget);
      ran.push(...sub.ran);
      skipped.push(...sub.skipped);
      for (const [id, bundle] of sub.outputs) reported.set(id, bundle);
      if (sub.cyclic) {
        skip(block, `In „${instanceLabel(block)}“ ist ein Kreis; der Workflow wurde nicht ausgeführt.`, false);
        continue;
      }
      outputs.set(block.id, sub.workflowOutput);
      // Nothing came out and something inside failed: what waits on the node waits on that.
      if (Object.keys(sub.workflowOutput).length === 0 && sub.skipped.length > 0) failed.add(block.id);
      continue;
    }

    const rid = path + block.id;
    // Frozen („aktualisieren aus“): it passes on what it kept and never runs.
    if (block.frozen) {
      const kept = options.frozen?.(rid);
      if (kept) pass(block, rid, kept, ctx.frozen);
      else skip(block, FROZEN_WITHOUT_OUTPUT, false);
      continue;
    }
    // Current since the last run: its output from there (↻ refreshes only what is stale).
    const before = last?.ran.includes(rid) ? last.outputs.get(rid) : undefined;
    if (before && options.isStale && !options.isStale(rid)) {
      pass(block, rid, before, ctx.reused);
      continue;
    }

    const runner = runners[definition.id];
    // A block without any port holds settings that other blocks read (Eigene Regeln, Bauteilvorgaben
    // in „Positionen“): with nothing to run it has nothing missing either — no error.
    if (!runner && definition.inputs.length === 0 && definition.outputs.length === 0) {
      step(block);
      continue;
    }
    if (!runner) {
      // Different from "not built": the catalogue says it works, but this
      // build has nothing wired up for it. Saying so beats doing nothing.
      skip(block, `Für „${definition.name}“ ist keine Ausführung hinterlegt.`, false);
      continue;
    }

    if (definition.inputs.length > 0) {
      // At least one input port has to have carried something. Not all of
      // them: the LV takes `positions` and `text`, and an LV without
      // preliminary notes is perfectly normal.
      //
      // And deliberately not "no feeder may have failed": with two sources,
      // one empty IFC block must not stop a generator that got a good room
      // list. A partial result with the gap named beats no result.
      const arrived = definition.inputs.filter((kind) => (inputs[kind]?.length ?? 0) > 0);
      if (arrived.length === 0) {
        const blockedBy = workflow.connections
          .filter((connection) => connection.to === block.id && failed.has(connection.from))
          .map((connection) => {
            const feeder = workflow.blocks.find((entry) => entry.id === connection.from);
            return feeder ? instanceLabel(feeder) : connection.from;
          });
        // A block that holds its own files (`files.inputs`) is asked
        // anyway: a LV-Vergleich of two held files does not need the LV wire.
        const holds = (definition.files?.inputs.length ?? 0) > 0;
        if (blockedBy.length > 0 && !holds) {
          skip(block, `Wartet auf: ${blockedBy.join(', ')}.`, true);
          continue;
        }
        // Nothing arrived and nothing upstream failed. That is not the same as
        // „cannot run": a tool block may **hold** what it needs — a planner who
        // loaded a spreadsheet into „Listen → LV" has given it its list without
        // a wire. So the runner is asked rather than pre-empted; it either
        // produces a result or throws its own reason, which is better than the
        // graph guessing one on its behalf.
      }
    }

    try {
      // The runner sees the block under its own id: what the planner loaded into it (files, settings
      // keyed by id) stays with it when it moves into a Workflow node. Only the report carries the path.
      const result = await runner({ instance: block, inputs });
      outputs.set(block.id, result);
      reported.set(rid, result);
      ran.push(rid);
      step(block);
    } catch (error) {
      skip(block, error instanceof Error ? error.message : 'Unbekannter Fehler.', false, error instanceof NothingToReadYet);
    }
  }

  return { ran, skipped, outputs: reported, cyclic: false, workflowOutput: workflowOutput };
}

/** Values of one kind from one block's output, typed by the caller. */
export function valuesOf<T>(bundle: Bundle | undefined, kind: PortKind): T[] {
  return (bundle?.[kind] ?? []) as T[];
}

/**
 * Everything of one kind the whole run produced.
 *
 * Used for the end of the chain: whichever block ended up holding the LV, the
 * app wants it without having to know which instance that was.
 */
export function collect<T>(report: RunReport, kind: PortKind): T[] {
  const found: T[] = [];
  for (const id of report.ran) found.push(...valuesOf<T>(report.outputs.get(id), kind));
  return found;
}

/** One line for the toast and the log: what ran, what did not. */
export function runSummary(report: RunReport): string {
  if (report.cyclic) return 'Workflow enthält einen Kreis — nichts ausgeführt.';
  const parts = [`${report.ran.length} ${report.ran.length === 1 ? 'Baustein' : 'Bausteine'} ausgeführt`];
  const real = report.skipped.filter((entry) => !entry.upstream);
  if (real.length > 0) parts.push(`${real.length} übersprungen`);
  const blocked = report.skipped.filter((entry) => entry.upstream);
  if (blocked.length > 0) parts.push(`${blocked.length} ohne Vorgänger`);
  return parts.join(' · ');
}
