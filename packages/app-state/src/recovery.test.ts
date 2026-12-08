// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { ablageFileIn, ablageOf } from './ablage.js';
import { listEnsure } from './examples-sources.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

/**
 * KB9: the recovery after a reload. A planner who has only loaded files at IN (the Ablage, no rooms
 * and no positions yet) is offered the autosave too, and „Wiederherstellen“ brings the files back.
 */
const bytes = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new NodeURL(`../../../beispiele/${name}`, import.meta.url))));
const s = () => useStore.getState();
const sp = () => useStack.getState();

beforeEach(async () => {
  await s().dismissRecovery();
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  sp().newProject('2d', 'Testbau Am Kiesweg', ['Bodenbelag']);
  const track = sp().stack?.tracks.find((t) => t.phase === 'lv-erstellung');
  if (track) sp().openTrack(track.id);
});

describe('the recovery after a reload (KB9)', () => {
  it('is offered when the autosave holds only files of the Ablage, and brings them back with their plugs', async () => {
    const liste = listEnsure('raeume');
    const r = await s().inFileLoad('liste', { name: 'Raumliste_Sonnenhof.csv', inhalt: bytes('Raumliste_Sonnenhof.csv') }, { instanceId: liste });
    expect(r.atIn).toBe(true);
    // Only a file: no rooms and no positions in the project yet (loading does not recalculate).
    expect(s().project?.positions ?? []).toHaveLength(0);
    expect(s().project?.rooms ?? []).toHaveLength(0);
    const before = ablageOf(s().workflow, s().blockFiles);
    expect(before.map((e) => e.name)).toEqual(['Raumliste_Sonnenhof.csv']);
    expect(before[0]?.plugs.length).toBe(1);

    await s().refreshRecent();
    expect(s().autosaveAvailable).toBe(true);
    await s().autosaveNow();

    // The reload: the engine starts empty and looks for an autosave.
    s().newProject();
    expect(ablageOf(s().workflow, s().blockFiles)).toEqual([]);
    useStore.setState({ recovery: null });
    await s().checkRecovery();
    expect(s().recovery).not.toBeNull();

    s().acceptRecovery();
    expect(s().recovery).toBeNull();
    const after = ablageOf(s().workflow, s().blockFiles);
    expect(after).toEqual(before);
    // The name on the plug of IN resolves to the file again.
    const file = ablageFileIn(s().workflow, s().blockFiles, 'Raumliste_Sonnenhof.csv');
    expect(file?.name).toBe('Raumliste_Sonnenhof.csv');
    expect(file?.inhalt).toEqual(bytes('Raumliste_Sonnenhof.csv'));
  });

  it('is not offered for an autosave with nothing in it', async () => {
    await s().refreshRecent();
    await s().autosaveNow();
    s().newProject();
    useStore.setState({ recovery: null });
    await s().checkRecovery();
    expect(s().recovery).toBeNull();
  });
});
