import { blockFingerprint } from '@lv-studio/workflow';
import { replaceTrack, trackById } from './stack.js';
import { NODE_STATES, type NodeState, type ProjectStack, type RunMemory, type Track } from './types.js';

/**
 * The run each Spur remembers: what the Fahrplan reads for the Spuren that are not
 * open. The open Spur reports its run here (`trackLastRun` in app-state); this file only stores and
 * reads it. A changed block counts as out of date by its fingerprint — the same rule the graph uses.
 */

/** Store the Spur's last run; `undefined` forgets it. Not a change of the project: no log line. */
export function setLastRun(stack: ProjectStack, trackId: string, run: RunMemory | undefined): ProjectStack {
  const track = trackById(stack, trackId);
  if (JSON.stringify(track.lastRun) === JSON.stringify(run)) return stack;
  return replaceTrack(stack, trackId, (s) => {
    const { lastRun: _old, ...rest } = s;
    return run ? { ...rest, lastRun: run } : rest;
  });
}

/**
 * Each top-level node's state from the remembered run, with what changed since: a block whose
 * settings or wires differ from the run is out of date, and so is every block behind it.
 * Missing run: every node `offen`.
 */
export function lastRunStates(track: Track): Map<string, NodeState> {
  const w = track.workflow;
  const out = new Map<string, NodeState>();
  const run = track.lastRun;
  for (const b of w.blocks) out.set(b.id, run?.nodes[b.id]?.state ?? 'offen');
  if (!run) return out;
  const changed = new Set(
    w.blocks
      .filter((b) => run.fingerprints[b.id] !== undefined && run.fingerprints[b.id] !== blockFingerprint(w, b.id))
      .map((b) => b.id),
  );
  // Out of date travels along the wires, like in the graph.
  let fresh = [...changed];
  while (fresh.length > 0) {
    const next = w.connections.filter((c) => fresh.includes(c.from) && !changed.has(c.to)).map((c) => c.to);
    for (const id of next) changed.add(id);
    fresh = next;
  }
  for (const id of changed) {
    const before = out.get(id);
    if (before === 'gut' || before === 'warnung') out.set(id, 'veraltet');
  }
  return out;
}

/** How many nodes of the Spur are in each state. */
export function lastRunTally(track: Track): Record<NodeState, number> {
  const tally = Object.fromEntries(NODE_STATES.map((x) => [x, 0])) as Record<NodeState, number>;
  for (const state of lastRunStates(track).values()) tally[state] += 1;
  return tally;
}

/** The Spur's state: its worst node (planned blocks do not count); an empty Spur is `offen`. */
export function lastRunStateOfTrack(track: Track): NodeState {
  const present = new Set<NodeState>([...lastRunStates(track).values()].filter((x) => x !== 'geplant'));
  return NODE_STATES.find((x) => present.has(x)) ?? 'offen';
}
