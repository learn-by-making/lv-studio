/**
 * Prüfpunkte and freezing.
 *
 * - A **Prüfpunkt ◆** sits at a block's output (`BlockInstance.checkpoint`): someone looks at what
 *   came out and confirms it. Confirming keeps a `basis`, a hash of the fingerprints of the block
 *   and of everything before it, on every level; when one of them changes, the Prüfpunkt is open
 *   again by itself. An open Prüfpunkt does not stop the run: what runs behind it is
 *   „ungeprüft“ (`uncheckedBehind`).
 * - **Freezing** (on screen „Ergebnis festhalten“, `BlockInstance.frozen`): the block passes its kept output on
 *   (`runWorkflow` options `frozen`) instead of running.
 *
 * Pure: report ids (`wf-x/id`) name blocks on every level; files come as a function of the plain id
 * (block files are keyed by id, unique across levels). Data the stores hold
 * (rooms loaded on a page) is not part of the basis — as with ↻ today.
 */
import { neededFor } from './run.js';
import { blockFingerprint, type FingerprintFile, fnv } from './fingerprint.js';
import { changeWorkflowAtPath, workflowAtPath } from './nesting.js';
import { INPUT_NODE_ID, OUTPUT_NODE_ID, WORKFLOW_NODE_ID } from './nodes.js';
import { type BlockInstance, executionOrder, innerWorkflow, type Workflow } from './workflow.js';

export type CheckpointState = 'none' | 'open' | 'confirmed';

type Files = (id: string) => readonly FingerprintFile[];

function split(rid: string): { path: string[]; id: string } {
  const parts = rid.split('/');
  const id = parts.pop() as string;
  return { path: parts, id };
}

/** The block at a report id, or undefined. */
export function blockAt(root: Workflow, rid: string): BlockInstance | undefined {
  const { path, id } = split(rid);
  return workflowAtPath(root, path).blocks.find((b) => b.id === id);
}

/** The fingerprint of the block at a report id, on its own level. */
function fingerprintAt(root: Workflow, rid: string, files?: Files): string {
  const { path, id } = split(rid);
  return blockFingerprint(workflowAtPath(root, path), id, files?.(id));
}

/**
 * What a confirmation is about: the fingerprints of the block and of every block before it, on
 * every level (the blocks a refresh of it would need, `neededFor`), in one short hash.
 */
export function checkpointBasis(root: Workflow, rid: string, files?: Files): string {
  const ids = neededFor(root, rid.split('/'));
  return fnv(ids.map((id) => `${id}=${fingerprintAt(root, id, files)}`).join(';'));
}

/** none: no Prüfpunkt; open: set and not confirmed for the state now; confirmed. */
export function checkpointState(root: Workflow, rid: string, files?: Files): CheckpointState {
  const cp = blockAt(root, rid)?.checkpoint;
  if (!cp) return 'none';
  return cp.confirmed && cp.confirmed.basis === checkpointBasis(root, rid, files) ? 'confirmed' : 'open';
}

/** `root` with the block at `rid` changed by `change`; unchanged when the block is not there. */
export function changeBlockAt(root: Workflow, rid: string, change: (b: BlockInstance) => BlockInstance): Workflow {
  const { path, id } = split(rid);
  return changeWorkflowAtPath(root, path, (w) =>
    w.blocks.some((b) => b.id === id) ? { ...w, blocks: w.blocks.map((b) => (b.id === id ? change(b) : b)) } : w,
  );
}

/** Put a Prüfpunkt on the block's output, or take it away. */
export function setCheckpoint(root: Workflow, rid: string, on: boolean): Workflow {
  return changeBlockAt(root, rid, (b) => {
    if (on) return b.checkpoint ? b : { ...b, checkpoint: {} };
    const { checkpoint: _, ...rest } = b;
    return rest;
  });
}

/** Confirm the Prüfpunkt for the state now (`at`, `by`); a block without one gets one. */
export function confirmCheckpoint(root: Workflow, rid: string, who: { at: string; by: string }, files?: Files): Workflow {
  const basis = checkpointBasis(root, rid, files);
  return changeBlockAt(root, rid, (b) => ({ ...b, checkpoint: { confirmed: { at: who.at, by: who.by, basis } } }));
}

/**
 * Freeze a block („aktualisieren aus“) with what it passes on (`kept`, JSON from the app), or thaw
 * it (the kept output goes with it). A Workflow node is not frozen: its blocks are.
 */
export function setFrozen(root: Workflow, rid: string, frozen: boolean, kept?: { at: string; json: string }): Workflow {
  return changeBlockAt(root, rid, (b) => {
    if (b.definition === WORKFLOW_NODE_ID) return b;
    const { frozen: _, frozenOutput: __, ...rest } = b;
    if (!frozen) return rest;
    return { ...rest, frozen: true, ...(kept ? { frozenOutput: kept } : {}) };
  });
}

/** Every block on every level by report id (Workflow nodes too). */
function everyBlock(root: Workflow, path = ''): { rid: string; block: BlockInstance }[] {
  const out: { rid: string; block: BlockInstance }[] = [];
  for (const block of root.blocks) {
    out.push({ rid: path + block.id, block });
    const inside = innerWorkflow(block);
    if (inside) out.push(...everyBlock(inside, `${path + block.id}/`));
  }
  return out;
}

/** Every Prüfpunkt on every level with its state. */
export function checkpointsIn(root: Workflow, files?: Files): { rid: string; state: Exclude<CheckpointState, 'none'> }[] {
  return everyBlock(root)
    .filter((x) => x.block.checkpoint)
    .map((x) => ({ rid: x.rid, state: checkpointState(root, x.rid, files) as Exclude<CheckpointState, 'none'> }));
}

/**
 * What runs behind an open Prüfpunkt: „ungeprüft“. Report ids of the blocks (and of the
 * Workflow nodes holding them) that have an open Prüfpunkt before them, on any level; the block with
 * the open Prüfpunkt itself is not in it (it says ! prüfen).
 */
export function uncheckedBehind(root: Workflow, files?: Files): Set<string> {
  const open = new Set(checkpointsIn(root, files).filter((c) => c.state === 'open').map((c) => c.rid));
  const out = new Set<string>();
  if (open.size === 0) return out;
  for (const { rid, block } of everyBlock(root)) {
    if (innerWorkflow(block) || block.definition === INPUT_NODE_ID || block.definition === OUTPUT_NODE_ID) continue;
    const before = neededFor(root, rid.split('/'));
    if (before.some((id) => id !== rid && open.has(id))) {
      out.add(rid);
      // The Workflow nodes it sits in are unchecked too (tabs, the Fahrplan).
      const parts = rid.split('/');
      for (let i = 1; i < parts.length; i++) out.add(parts.slice(0, i).join('/'));
    }
  }
  return out;
}

/**
 * What changed since a run, on every level (↻ aktualisieren): the report ids of the
 * blocks whose fingerprint differs from `then` (the run's `blockFingerprints`), and of every block
 * behind one of them — across Workflow nodes too: a block inside a node is behind what feeds the
 * node. A block the run did not know (`then` has no entry) is not „changed“; whether it ran is the
 * report's business. Frozen blocks never change: they do not run.
 */
export function changedSince(root: Workflow, then: Readonly<Record<string, string>>, files?: Files): Set<string> {
  const out = new Set<string>();
  const walk = (w: Workflow, path: string, fed: boolean): boolean => {
    const local = new Set<string>();
    for (const b of executionOrder(w) ?? w.blocks) {
      const rid = path + b.id;
      const upstream = (b.definition === INPUT_NODE_ID && fed) || w.connections.some((c) => c.to === b.id && local.has(c.from));
      const inside = innerWorkflow(b);
      if (inside) {
        if (walk(inside, `${rid}/`, upstream) || upstream) local.add(b.id);
        continue;
      }
      // A frozen block passes on what it kept: what changed before it does not reach past it.
      if (b.frozen) continue;
      const own = then[rid] !== undefined && then[rid] !== blockFingerprint(w, b.id, files?.(b.id));
      if (!own && !upstream) continue;
      local.add(b.id);
      if (b.definition !== INPUT_NODE_ID && b.definition !== OUTPUT_NODE_ID) out.add(rid);
    }
    return local.size > 0;
  };
  walk(root, '', false);
  return out;
}
