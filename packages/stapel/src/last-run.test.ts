import { blockFingerprints } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { serialize, parse } from './file.js';
import { lastRunTally, lastRunStateOfTrack, lastRunStates, setLastRun } from './last-run.js';
import { createStack, setWorkflow, trackById } from './stack.js';
import type { ProjectStack, RunMemory, When } from './types.js';

const T0 = '2026-11-07T08:00:00.000Z';
const W: When = { now: '2026-11-07T09:00:00.000Z' };

function lindenhof(): ProjectStack {
  return createStack({ name: 'Bürohaus Lindenhof', template: '2d', trades: ['Maler'], now: T0 });
}

/** A run where every top-level node of the Spur came out `gut`, with the fingerprints of now. */
function allGood(s: ProjectStack, trackId: string): RunMemory {
  const w = trackById(s, trackId).workflow;
  return {
    at: W.now,
    nodes: Object.fromEntries(w.blocks.map((b) => [b.id, { state: 'gut' as const }])),
    fingerprints: blockFingerprints(w),
  };
}

describe('Spur.lastRun: the run each Spur remembers', () => {
  it('without a run every node is open, and so is the Spur', () => {
    const s = lindenhof();
    const track = s.tracks[0]!;
    expect([...lastRunStates(track).values()].every((x) => x === 'offen')).toBe(true);
    expect(lastRunStateOfTrack(track)).toBe('offen');
  });

  it('keeps the run, reads it back from the file, and forgets it on undefined', () => {
    const s0 = lindenhof();
    const id = s0.tracks.find((x) => x.workflow.blocks.length > 1)!.id;
    const s1 = setLastRun(s0, id, allGood(s0, id));
    expect(lastRunStateOfTrack(trackById(s1, id))).toBe('gut');
    expect(setLastRun(s1, id, allGood(s0, id))).toBe(s1);
    expect(s1.log.length).toBe(s0.log.length);
    const backwards = parse(serialize(s1));
    expect(trackById(backwards, id).lastRun).toEqual(trackById(s1, id).lastRun);
    expect(trackById(setLastRun(s1, id, undefined), id).lastRun).toBeUndefined();
  });

  it('a block changed since the run is out of date, and every block behind it', () => {
    const s0 = lindenhof();
    const track0 = s0.tracks.find((x) => x.workflow.connections.length > 0)!;
    const s1 = setLastRun(s0, track0.id, allGood(s0, track0.id));
    const wire = track0.workflow.connections[0]!;
    const w = track0.workflow;
    const modified = { ...w, blocks: w.blocks.map((b) => (b.id === wire.from ? { ...b, config: { ...b.config, neu: true } } : b)) };
    const s2 = setWorkflow(s1, track0.id, modified, W);
    const stages = lastRunStates(trackById(s2, track0.id));
    expect(stages.get(wire.from)).toBe('veraltet');
    expect(stages.get(wire.to)).toBe('veraltet');
    expect(lastRunStateOfTrack(trackById(s2, track0.id))).toBe('veraltet');
    expect(lastRunTally(trackById(s2, track0.id)).veraltet).toBeGreaterThanOrEqual(2);
  });

  it('the Spur takes its worst node: an error before a warning before waiting', () => {
    const s0 = lindenhof();
    const id = s0.tracks.find((x) => x.workflow.blocks.length > 1)!.id;
    const ranFlag = allGood(s0, id);
    const [a, b] = Object.keys(ranFlag.nodes);
    if (!a || !b) return;
    ranFlag.nodes[a] = { state: 'wartet' };
    ranFlag.nodes[b] = { state: 'fehler', reason: 'Keine Raumliste geladen.' };
    expect(lastRunStateOfTrack(trackById(setLastRun(s0, id, ranFlag), id))).toBe('fehler');
  });
});
