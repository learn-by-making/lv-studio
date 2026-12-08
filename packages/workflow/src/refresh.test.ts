import { describe, expect, it } from 'vitest';
import {
  changedSince,
  checkpointBasis,
  checkpointState,
  checkpointsIn,
  confirmCheckpoint,
  setCheckpoint,
  setFrozen,
  uncheckedBehind,
} from './checkpoint.js';
import { blockFingerprint, blockFingerprints, type FingerprintFile } from './fingerprint.js';
import { collapse } from './nesting.js';
import { type Bundle, FROZEN_WITHOUT_OUTPUT, neededFor, type RunProgress, type Runners, runWorkflow, valuesOf } from './run.js';
import { addBlock, connect, emptyWorkflow, type Workflow } from './workflow.js';

/** Refresh by hand, frozen blocks, Prüfpunkte. */

const calls: string[] = [];
const RUNNERS: Runners = {
  liste: ({ instance }) => {
    calls.push(instance.id);
    return { list: [`${instance.id}:${String(instance.config.n ?? 0)}`] };
  },
  flaechengewerke: ({ instance, inputs }) => {
    calls.push(instance.id);
    return { positions: [`p(${valuesOf<string>(inputs, 'list').join('+')})`] };
  },
  lv: ({ instance, inputs }) => {
    calls.push(instance.id);
    return { lv: [`lv(${valuesOf<string>(inputs, 'positions').join('+')})`] };
  },
};

/** liste → flaechengewerke → lv, and a second liste-2 → flaechengewerke-2 beside it. */
function flat(): Workflow {
  let w = emptyWorkflow('Test');
  for (const d of ['liste', 'flaechengewerke', 'lv', 'liste', 'flaechengewerke']) w = addBlock(w, d).workflow;
  w = connect(w, 'liste', 'flaechengewerke');
  w = connect(w, 'flaechengewerke', 'lv');
  w = connect(w, 'liste-2', 'flaechengewerke-2');
  return w;
}

/** The same with flaechengewerke and lv inside a Workflow node. */
function nested(): { w: Workflow; node: string } {
  const r = collapse(flat(), ['flaechengewerke', 'lv'], 'Mengen');
  if (!r.ok) throw new Error(r.reason);
  return { w: r.workflow, node: r.id };
}

const withRoomCount = (w: Workflow, n: number): Workflow => ({
  ...w,
  blocks: w.blocks.map((b) => (b.id === 'liste' ? { ...b, config: { ...b.config, n } } : b)),
});

describe('runWorkflow with a target', () => {
  it('without options the report is as before', async () => {
    const r = await runWorkflow(flat(), RUNNERS);
    expect(r.reused).toBeUndefined();
    expect(r.ran.sort()).toEqual(['flaechengewerke', 'flaechengewerke-2', 'liste', 'liste-2', 'lv']);
  });

  it('runs only the hull before the target; the rest keeps the last run', async () => {
    const first = await runWorkflow(flat(), RUNNERS);
    calls.length = 0;
    const r = await runWorkflow(flat(), RUNNERS, { target: 'flaechengewerke', reuse: first });
    expect(calls).toEqual(['liste', 'flaechengewerke']);
    // lv and the second chain were not needed: their outputs stay, as reused.
    expect(r.ran.sort()).toEqual([...first.ran].sort());
    expect(r.reused?.sort()).toEqual(['flaechengewerke-2', 'liste-2', 'lv']);
    expect(r.outputs.get('lv')).toEqual(first.outputs.get('lv'));
  });

  it('reuses what is current, runs what is stale', async () => {
    const first = await runWorkflow(flat(), RUNNERS);
    const changed = withRoomCount(flat(), 3);
    const stale = changedSince(changed, blockFingerprints(flat()));
    expect([...stale].sort()).toEqual(['flaechengewerke', 'liste', 'lv']);
    calls.length = 0;
    const r = await runWorkflow(changed, RUNNERS, { target: 'lv', reuse: first, isStale: (id) => stale.has(id) });
    expect(calls).toEqual(['liste', 'flaechengewerke', 'lv']);
    expect(valuesOf(r.outputs.get('lv'), 'lv')).toEqual(['lv(p(liste:3))']);
    calls.length = 0;
    const all = await runWorkflow(flat(), RUNNERS, { reuse: first, isStale: () => false });
    expect(calls).toEqual([]);
    expect(all.reused?.length).toBe(5);
  });

  it('the first refresh without a last run creates what the target needs', async () => {
    calls.length = 0;
    const r = await runWorkflow(flat(), RUNNERS, { target: 'lv', reuse: null });
    expect(calls).toEqual(['liste', 'flaechengewerke', 'lv']);
    expect(r.ran).toEqual(['liste', 'flaechengewerke', 'lv']);
  });

  it('a frozen block passes its kept output on and does not run; without one it says so', async () => {
    const w = setFrozen(flat(), 'flaechengewerke', true);
    const kept: Bundle = { positions: ['kept'] };
    calls.length = 0;
    const r = await runWorkflow(w, RUNNERS, { frozen: (id) => (id === 'flaechengewerke' ? kept : undefined) });
    expect(calls).not.toContain('flaechengewerke');
    expect(r.frozen).toEqual(['flaechengewerke']);
    expect(valuesOf(r.outputs.get('lv'), 'lv')).toEqual(['lv(kept)']);
    const none = await runWorkflow(w, RUNNERS, {});
    expect(none.skipped.find((x) => x.id === 'flaechengewerke')?.reason).toBe(FROZEN_WITHOUT_OUTPUT);
  });

  it('counts progress over the blocks it has to look at', async () => {
    const seen: RunProgress[] = [];
    await runWorkflow(flat(), RUNNERS, { target: 'lv', onProgress: (p) => seen.push(p) });
    expect(seen.map((p) => `${p.done}/${p.total}`)).toEqual(['1/3', '2/3', '3/3']);
  });

  it('a nested target needs its ancestors on every level', async () => {
    const { w, node } = nested();
    expect(neededFor(w, [node, 'lv'])).toEqual(['liste', `${node}/flaechengewerke`, `${node}/lv`]);
    const first = await runWorkflow(w, RUNNERS);
    calls.length = 0;
    const r = await runWorkflow(w, RUNNERS, { target: `${node}/flaechengewerke`, reuse: first });
    expect(calls).toEqual(['liste', 'flaechengewerke']);
    // The block after it inside the node keeps its output and its tile.
    expect(r.reused).toContain(`${node}/lv`);
    expect(r.outputs.get(`${node}/lv`)).toEqual(first.outputs.get(`${node}/lv`));
  });

  it('what changed before a Workflow node makes the blocks inside it stale', () => {
    const { w, node } = nested();
    const then = blockFingerprints(w);
    const stale = changedSince(withRoomCount(w, 2), then);
    expect([...stale].sort()).toEqual(['liste', `${node}/flaechengewerke`, `${node}/lv`].sort());
    // A frozen block stops it.
    const frozen = setFrozen(withRoomCount(w, 2), `${node}/flaechengewerke`, true);
    expect([...changedSince(frozen, then)]).toEqual(['liste']);
  });
});

const PINNED_BYTES = '13dj210';
const PINNED_TEXT = '1q2zzq8';

describe('a file stamp in the fingerprint', () => {
  const w = flat();
  const at = (files: FingerprintFile[]) => blockFingerprint(w, 'liste', files);

  it('without a stamp the fingerprint is the one stored before stamps existed', () => {
    // Literal values computed with the formula before `stamp`: a saved project keeps its marks.
    // They were pinned on a block of the definition „raumliste“ (before KA2); a stored definition
    // is any string, so the formula is checked on that one.
    const before: Workflow = { ...w, blocks: w.blocks.map((b) => (b.id === 'liste' ? { ...b, definition: 'raumliste' } : b)) };
    const pinned = (files: FingerprintFile[]) => blockFingerprint(before, 'liste', files);
    expect(pinned([{ name: 'raeume.xlsx', inhalt: new Uint8Array(10) }])).toBe(PINNED_BYTES);
    expect(pinned([{ name: 'raeume.csv', inhalt: 'Raum;Fläche' }])).toBe(PINNED_TEXT);
  });

  it('same name and size, different stamp: a different fingerprint', () => {
    const a = at([{ name: 'raeume.xlsx', inhalt: new Uint8Array(10), stamp: 'sha-a' }]);
    const b = at([{ name: 'raeume.xlsx', inhalt: new Uint8Array(10), stamp: 'sha-b' }]);
    expect(a).not.toBe(b);
    expect(a).not.toBe(at([{ name: 'raeume.xlsx', inhalt: new Uint8Array(10) }]));
  });

  it('same stamp, different size: the same fingerprint (the stamp stands for the content)', () => {
    const a = at([{ name: 'raeume.xlsx', inhalt: new Uint8Array(10), stamp: 'sha-a' }]);
    const b = at([{ name: 'raeume.xlsx', inhalt: new Uint8Array(12), stamp: 'sha-a' }]);
    expect(a).toBe(b);
  });

  it('a stamp that changed makes the block and everything behind it stale', () => {
    const then = blockFingerprints(w, (id) => (id === 'liste' ? [{ name: 'r.xlsx', inhalt: new Uint8Array(5), stamp: 'a' }] : []));
    const stale = changedSince(w, then, (id) => (id === 'liste' ? [{ name: 'r.xlsx', inhalt: new Uint8Array(5), stamp: 'b' }] : []));
    expect([...stale].sort()).toEqual(['flaechengewerke', 'liste', 'lv']);
  });
});

describe('Prüfpunkte', () => {
  it('freezing and a Prüfpunkt change no fingerprint, on any level', () => {
    const { w, node } = nested();
    const marked = setCheckpoint(setFrozen(w, `${node}/lv`, true, { at: 'x', json: '{}' }), `${node}/flaechengewerke`, true);
    expect(blockFingerprints(marked)).toEqual(blockFingerprints(w));
  });

  it('open until confirmed; a change before it opens it again', () => {
    const { w, node } = nested();
    const rid = `${node}/flaechengewerke`;
    expect(checkpointState(w, rid)).toBe('none');
    const set = setCheckpoint(w, rid, true);
    expect(checkpointState(set, rid)).toBe('open');
    const ok = confirmCheckpoint(set, rid, { at: '2026-11-08T10:00:00', by: 'A. Muster' });
    expect(checkpointState(ok, rid)).toBe('confirmed');
    expect(checkpointsIn(ok)).toEqual([{ rid, state: 'confirmed' }]);
    // The room list before the node changes: open again.
    expect(checkpointBasis(withRoomCount(ok, 5), rid)).not.toBe(checkpointBasis(ok, rid));
    expect(checkpointState(withRoomCount(ok, 5), rid)).toBe('open');
    // Something after it does not.
    const after = { ...ok, blocks: ok.blocks.map((b) => (b.id === 'liste-2' ? { ...b, config: { n: 9 } } : b)) };
    expect(checkpointState(after, rid)).toBe('confirmed');
    expect(checkpointState(setCheckpoint(ok, rid, false), rid)).toBe('none');
  });

  it('what runs behind an open Prüfpunkt is unchecked, and the node it sits in', () => {
    const { w, node } = nested();
    const open = setCheckpoint(w, 'liste', true);
    expect([...uncheckedBehind(open)].sort()).toEqual([node, `${node}/flaechengewerke`, `${node}/lv`].sort());
    const ok = confirmCheckpoint(open, 'liste', { at: 'x', by: 'A. Muster' });
    expect(uncheckedBehind(ok).size).toBe(0);
  });
});
