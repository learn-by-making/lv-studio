import { describe, expect, it } from 'vitest';
import { changedSince } from './checkpoint.js';
import { blockFingerprint, blockFingerprints } from './fingerprint.js';
import { collapse } from './nesting.js';
import { isSettingLocked, lockedSettingsOf, SETTING_KEYS, setSettingLock, withSettingLock } from './setting-lock.js';
import { addBlock, type BlockInstance, connect, emptyWorkflow, innerWorkflow, type Workflow } from './workflow.js';

/** 3b-2: a setting group of a Baustein locked in the Baukasten, read only in the window „Eigenschaften“. */

const block = (extra: Partial<BlockInstance> = {}): BlockInstance => ({ id: 'raumliste', definition: 'raumliste', config: {}, ...extra });

function flat(): Workflow {
  let w = emptyWorkflow('Test');
  for (const d of ['raumliste', 'flaechengewerke', 'lv']) w = addBlock(w, d).workflow;
  w = connect(w, 'raumliste', 'flaechengewerke');
  return connect(w, 'flaechengewerke', 'lv');
}

describe('locking a setting of a Baustein (3b-2)', () => {
  it('names the four groups the window shows; the plugs of IN and OUT are not among them', () => {
    expect([...SETTING_KEYS]).toEqual(['name', 'files', 'resultFormats', 'refresh']);
  });

  it('a block without the field has nothing locked', () => {
    for (const k of SETTING_KEYS) expect(isSettingLocked(block(), k)).toBe(false);
    expect(lockedSettingsOf(block())).toEqual([]);
  });

  it('locks and unlocks one group, the others stay as they were', () => {
    const b = withSettingLock(block(), 'files', true);
    expect(b.lockedSettings).toEqual(['files']);
    expect(isSettingLocked(b, 'files')).toBe(true);
    expect(isSettingLocked(b, 'name')).toBe(false);
    const two = withSettingLock(b, 'name', true);
    expect(isSettingLocked(two, 'name')).toBe(true);
    expect(isSettingLocked(withSettingLock(two, 'files', false), 'files')).toBe(false);
    expect(isSettingLocked(withSettingLock(two, 'files', false), 'name')).toBe(true);
  });

  it('keeps the order of the groups stable, whichever is locked first', () => {
    const a = withSettingLock(withSettingLock(block(), 'refresh', true), 'name', true);
    const b = withSettingLock(withSettingLock(block(), 'name', true), 'refresh', true);
    expect(a.lockedSettings).toEqual(['name', 'refresh']);
    expect(b.lockedSettings).toEqual(a.lockedSettings);
  });

  it('never writes an empty list: the last unlock removes the field', () => {
    const b = withSettingLock(withSettingLock(block(), 'files', true), 'files', false);
    expect(Object.hasOwn(b, 'lockedSettings')).toBe(false);
    expect(Object.hasOwn(withSettingLock(block(), 'files', false), 'lockedSettings')).toBe(false);
  });

  it('locking twice or unlocking what is open returns the same block', () => {
    const b = withSettingLock(block(), 'files', true);
    expect(withSettingLock(b, 'files', true)).toBe(b);
    const open = block();
    expect(withSettingLock(open, 'name', false)).toBe(open);
  });

  it('ignores what it does not know from a file, and keeps it (a newer version may know it)', () => {
    const read = block({ lockedSettings: ['plugs', 'files', 'files', 7] as unknown as BlockInstance['lockedSettings'] });
    expect(lockedSettingsOf(read)).toEqual(['files']);
    expect(isSettingLocked(read, 'files')).toBe(true);
    const locked = withSettingLock(read, 'name', true);
    expect(lockedSettingsOf(locked)).toEqual(['name', 'files']);
    expect(locked.lockedSettings).toContain('plugs');
    // A field that is no list at all locks nothing and is replaced on the next change.
    const broken = block({ lockedSettings: 'files' as unknown as BlockInstance['lockedSettings'] });
    expect(isSettingLocked(broken, 'files')).toBe(false);
    expect(withSettingLock(broken, 'name', true).lockedSettings).toEqual(['name']);
  });

  it('locking changes no fingerprint: the block does not become stale', () => {
    const w = flat();
    const before = blockFingerprints(w);
    const locked = setSettingLock(w, 'raumliste', 'files', true);
    expect(locked.blocks.find((b) => b.id === 'raumliste')?.lockedSettings).toEqual(['files']);
    expect(blockFingerprint(locked, 'raumliste')).toBe(blockFingerprint(w, 'raumliste'));
    expect(blockFingerprints(locked)).toEqual(before);
    expect(changedSince(locked, before).size).toBe(0);
  });

  it('reaches a block inside a Workflow node by its report id, and its node stays fresh', () => {
    const r = collapse(flat(), ['flaechengewerke', 'lv'], 'Mengen');
    if (!r.ok) throw new Error(r.reason);
    const before = blockFingerprints(r.workflow);
    const locked = setSettingLock(r.workflow, `${r.id}/lv`, 'resultFormats', true);
    const node = locked.blocks.find((b) => b.id === r.id);
    const inner = node ? innerWorkflow(node) : null;
    expect(inner?.blocks.find((b) => b.id === 'lv')?.lockedSettings).toEqual(['resultFormats']);
    expect(blockFingerprints(locked)).toEqual(before);
    expect(changedSince(locked, before).size).toBe(0);
  });
});
