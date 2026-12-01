import { type BlockInstance, type WorkflowKind, WORKFLOW_NODE_ID, workflowKindOf } from '@lv-studio/workflow';
import { isOldLvKind, OLD_LV_KINDS } from './phases.js';
import type { PhaseKey, Track } from './types.js';

/**
 * The LV track of a Gewerk: the one workflow (Spur) that builds the Gewerk's LV.
 *
 * Every place that asks „which track holds the LV of this Gewerk?“ goes through these helpers, so
 * the answer changes in one place. Since `lvprojekt/4` it is the track of phase `lv-erstellung`,
 * whose graph holds a Workflow node per workflow kind; an older file's LV kinds are merged into it
 * when the file is read (`mergeLvTracks`). A Mengen workflow that was put into another phase
 * is not merged and is no LV track.
 */

type TrackLike = Pick<Track, 'phase'>;
type StackLike = { readonly tracks: readonly Track[] } | null | undefined;

/** Whether a workflow kind is the kind of the LV track (`lv-erstellung`). */
export function isLvKind(phase: PhaseKey | string | null | undefined): boolean {
  return phase === 'lv-erstellung';
}

/** Whether a track is the LV track of its Gewerk. */
export function isLvTrack(track: TrackLike | null | undefined): boolean {
  return !!track && isLvKind(track.phase);
}

/** All LV tracks of the project, in file order. */
export function lvTracks(stack: StackLike): Track[] {
  return stack ? stack.tracks.filter(isLvTrack) : [];
}

/** The LV track of one Gewerk (`trade`), or undefined when it has none. */
export function lvTrackOf(stack: StackLike, trade: string | null): Track | undefined {
  return stack?.tracks.find((t) => isLvTrack(t) && (t.trade ?? null) === trade);
}

/** A workflow of the LV track: one nested Workflow node, one tab. */
export interface LvWorkflowNode {
  id: string;
  /** Its kind (`config.kind`); null for a Workflow node made by collapsing blocks. */
  kind: WorkflowKind | null;
  label: string;
  block: BlockInstance;
}

/**
 * The workflows of a track's graph: its top-level Workflow nodes in block order, which is the order
 * of the tabs. Empty for a track whose graph has none (every track before `lvprojekt/4`).
 */
export function workflowNodesOf(track: Pick<Track, 'workflow'>): LvWorkflowNode[] {
  return track.workflow.blocks
    .filter((b) => b.definition === WORKFLOW_NODE_ID)
    .map((b) => ({ id: b.id, kind: workflowKindOf(b), label: b.label ?? b.id, block: b }));
}

/**
 * Where an old LV kind of a Gewerk is now: in the LV track (`lv-erstellung`) the Workflow node of
 * the kind it became (`OLD_LV_KINDS`), or null when the graph has no such node; in a stack that is
 * not migrated (or a workflow of the old kind outside the LV-Erstellung), the old kind's own
 * track with no node. Undefined when neither exists. `lv-erstellung` itself answers the LV track.
 */
export function lvTrackFor(
  stack: StackLike,
  trade: string | null,
  oldKind: PhaseKey,
): { track: Track; node: string | null } | undefined {
  const merged = stack?.tracks.find((t) => t.phase === 'lv-erstellung' && (t.trade ?? null) === trade);
  if (merged && oldKind === 'lv-erstellung') return { track: merged, node: null };
  if (merged && isOldLvKind(oldKind)) {
    const kind = OLD_LV_KINDS[oldKind];
    const node = kind ? workflowNodesOf(merged).find((n) => n.kind === kind) : undefined;
    return { track: merged, node: node?.id ?? null };
  }
  const own = stack?.tracks.find((t) => t.phase === oldKind && (t.trade ?? null) === trade);
  return own ? { track: own, node: null } : undefined;
}
