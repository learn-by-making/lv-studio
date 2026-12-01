import { outputLabel } from './phases.js';
import { replaceTrack, withLog, trackById, trackTitle, inflowKey } from './stack.js';
import type { Output, OutputName, CatchUp, ProjectStack } from './types.js';

/**
 * Handing data on between Spuren.
 *
 * A Spur publishes a named output; each publication is a new revision. A Spur
 * that reads it remembers which revision it last worked with
 * (`verarbeitet[<spur>#<ausgang>]`). Whenever that is older than the latest
 * revision, the Spur has to „nachziehen“ — and that is **a report, never an
 * action**: nothing here changes the reading Spur's content. The planner looks
 * at what changed and acknowledges it with `acknowledge()`, which is logged.
 */

/** The latest publication of an output, or undefined when none exists yet. */
export function latestVersion(
  stack: ProjectStack,
  track: string,
  output: OutputName,
): Output | undefined {
  let best: Output | undefined;
  for (const a of stack.outputs) {
    if (a.track === track && a.name === output && (!best || a.revision > best.revision)) best = a;
  }
  return best;
}

export interface Publication {
  track: string;
  output: OutputName;
  occasion: string;
  checksum?: string;
  at: string;
  who?: string;
}

/**
 * Publish a new revision of an output.
 *
 * When a checksum is given and equals the latest revision's checksum, nothing
 * changed and the stack is returned as it was — the LV is recomputed on every
 * input change (0012), and a recompute that gives the same LV must not flag
 * every consumer for nachziehen.
 */
export function publish(stack: ProjectStack, v: Publication): ProjectStack {
  const track = trackById(stack, v.track);
  const latest = latestVersion(stack, v.track, v.output);
  if (latest && v.checksum && latest.checksum === v.checksum) return stack;
  const output: Output = {
    track: v.track,
    name: v.output,
    revision: (latest?.revision ?? 0) + 1,
    occasion: v.occasion,
    at: v.at,
  };
  if (v.checksum) output.checksum = v.checksum;
  const out = replaceTrack(
    { ...stack, outputs: [...stack.outputs, output] },
    v.track,
    (s) => ({
      ...s,
      changed: v.at,
    }),
  );
  return withLog(
    out,
    { now: v.at, who: v.who ?? 'planer' },
    `${outputLabel(v.output)} aus ${trackTitle(stack, track)} weitergegeben, Fassung ${output.revision}: ${v.occasion}`,
    v.track,
  );
}

/**
 * Every incoming output a Spur has not caught up with, for every Spur. A Spur
 * that never processed an output counts once something was published.
 * Sorted by reading Spur, then source, so the report reads the same each time.
 */
export function catchUp(stack: ProjectStack, onlyTrack?: string): CatchUp[] {
  const out: CatchUp[] = [];
  for (const z of stack.inflows) {
    if (onlyTrack && z.to.track !== onlyTrack) continue;
    const reader = stack.tracks.find((s) => s.id === z.to.track);
    if (!reader) continue;
    const latest = latestVersion(stack, z.from.track, z.from.output);
    if (!latest) continue;
    const had = reader.processed[inflowKey(z.from.track, z.from.output)] ?? 0;
    if (had >= latest.revision) continue;
    out.push({
      track: reader.id,
      output: z.from.output,
      from: z.from.track,
      has: had,
      current: latest.revision,
      occasion: latest.occasion,
    });
  }
  return out;
}

export interface Acknowledgement {
  track: string;
  /** Only this output; all incoming ones when left out. */
  output?: OutputName;
  /** Only from this source Spur. */
  from?: string;
  at: string;
  who?: string;
}

/** Mark incoming outputs as processed up to their latest revision. Logged per output; nothing else changes. */
export function acknowledge(stack: ProjectStack, k: Acknowledgement): ProjectStack {
  const track = trackById(stack, k.track);
  const open = catchUp(stack, k.track).filter(
    (n) => (!k.output || n.output === k.output) && (!k.from || n.from === k.from),
  );
  if (open.length === 0) return stack;
  const processed = { ...track.processed };
  for (const n of open) processed[inflowKey(n.from, n.output)] = n.current;
  let out = replaceTrack(stack, k.track, (s) => ({ ...s, processed: processed, changed: k.at }));
  for (const n of open) {
    const source = stack.tracks.find((s) => s.id === n.from);
    out = withLog(
      out,
      { now: k.at, who: k.who ?? 'planer' },
      `Nachgezogen in ${trackTitle(stack, track)}: ${outputLabel(n.output)} aus ${source ? trackTitle(stack, source) : n.from}, Fassung ${n.has} → ${n.current}`,
      k.track,
    );
  }
  return out;
}
