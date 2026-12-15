// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ablageFileIn, ablageOf } from './ablage.js';
import { BACKUP_KIND, type Backup } from './backup.js';
import { listEnsure } from './examples-sources.js';
import { saveProjectFile } from './project-folder.js';
import { checkBackup, discardBackup, restoreBackup, useRecovery, writeBackup } from './recovery.js';
import { projectFrom, useStack } from './stack-store.js';
import { backupGet, backupPut } from './storage/backup-store.js';
import { idbPut, STORE_AUTOSAVE } from './storage/idb.js';
import { useStore } from './store.js';

/**
 * NB2: the backup holds the whole project — both LVs, the Ablage's file, a phase — and
 * „Wiederherstellen“ after a reload brings all of it back, marked unsaved. Fictional data only.
 */
const bytes = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new NodeURL(`../../../beispiele/${name}`, import.meta.url))));
const s = () => useStore.getState();
const sp = () => useStack.getState();

/** The reload: nothing of the project is left in memory. */
function reload(): void {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, activeNode: null, loaded: null, message: null });
  s().closeProject();
  useStore.setState({ dirty: false, saved: false });
}

/** A project with two Gewerke, a position in each LV, a file in the Ablage and a phase of its own. */
async function projectWithWork(): Promise<void> {
  sp().newProject('2d', 'Testbau Am Kiesweg', ['Bodenbelag', 'Maler']);
  const [first, second] = (sp().stack?.tracks ?? []).filter((t) => t.phase === 'lv-erstellung');
  expect(second).toBeDefined();
  sp().openTrack(first!.id);
  s().addManualPosition();
  const liste = listEnsure('raeume');
  const r = await s().inFileLoad('liste', { name: 'Raumliste_Sonnenhof.csv', inhalt: bytes('Raumliste_Sonnenhof.csv') }, { instanceId: liste });
  expect(r.atIn).toBe(true);
  sp().openTrack(second!.id);
  s().addManualPosition();
  s().addManualPosition();
  expect(sp().phaseCreate('Nachtrag Ost')).not.toBeNull();
}

beforeEach(async () => {
  useStack.setState({ now: () => new Date().toISOString() });
  await discardBackup();
  reload();
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
});

describe('the backup of the whole project (NB2)', () => {
  it('is written as the project file is, with every LV, the Ablage and the phases', async () => {
    useStack.setState({ now: () => '2026-12-09T16:40:00.000Z' });
    await projectWithWork();
    const open = sp().stack;
    expect(await writeBackup('2026-12-09T16:45:00.000Z')).toBe(true);
    // Writing a backup writes nothing back into the stack: the open Spur stays as it was.
    expect(sp().stack).toBe(open);
    const kept = (await backupGet()) as { kind: string; name: string; at: string; text: string };
    expect(kept).toMatchObject({ kind: BACKUP_KIND, name: 'Testbau Am Kiesweg', at: '2026-12-09T16:45:00.000Z' });
    // The same text saving writes.
    expect(kept.text).toBe(sp().saveStack());
  });

  it('is recognised at the start and offered with the name and the time', async () => {
    await projectWithWork();
    await writeBackup('2026-12-09T16:45:00.000Z');
    reload();
    await checkBackup();
    expect(useRecovery.getState()).toEqual({ offer: { name: 'Testbau Am Kiesweg', at: '2026-12-09T16:45:00.000Z' }, unreadable: false });
  });

  it('„Wiederherstellen“ rebuilds the whole project and marks it unsaved', async () => {
    await projectWithWork();
    await writeBackup();
    reload();
    expect(sp().stack).toBeNull();
    await checkBackup();
    expect(await restoreBackup()).toBe(true);
    expect(useRecovery.getState().offer).toBeNull();
    const stack = sp().stack!;
    expect(stack.name).toBe('Testbau Am Kiesweg');
    expect(stack.trades.map((t) => t.name)).toEqual(['Bodenbelag', 'Maler']);
    expect(stack.phases.map((p) => p.name)).toContain('Nachtrag Ost');
    // Both LVs: the first track's in its content, the second's (the one open at the backup) too.
    const lvs = stack.tracks.filter((t) => t.phase === 'lv-erstellung').map((t) => (t.content === undefined ? 0 : projectFrom(t.content).positions.length));
    expect(lvs).toEqual([1, 2]);
    expect(s()).toMatchObject({ dirty: true, saved: false });
    // The Ablage's file, with its content, in the first Gewerk's LV.
    sp().openTrack(stack.tracks.find((t) => t.phase === 'lv-erstellung')!.id);
    expect(ablageOf(s().workflow, s().blockFiles).map((e) => e.name)).toEqual(['Raumliste_Sonnenhof.csv']);
    expect(ablageFileIn(s().workflow, s().blockFiles, 'Raumliste_Sonnenhof.csv')?.inhalt).toEqual(bytes('Raumliste_Sonnenhof.csv'));
  });

  it('„Verwerfen“ forgets the backup', async () => {
    await projectWithWork();
    await writeBackup();
    reload();
    await checkBackup();
    await discardBackup();
    expect(useRecovery.getState()).toEqual({ offer: null, unreadable: false });
    expect(await backupGet()).toBeNull();
    await checkBackup();
    expect(useRecovery.getState().offer).toBeNull();
  });

  it('a backup that cannot be read is said and never loaded', async () => {
    await projectWithWork();
    await writeBackup();
    const kept = (await backupGet()) as { text: string };
    // A broken LV inside an otherwise readable project file: nothing of it is loaded.
    const stack = JSON.parse(kept.text) as { tracks: { content?: unknown }[] };
    stack.tracks.find((t) => t.content !== undefined)!.content = { schemaVersion: 'gbn/999' };
    await idbPut(STORE_AUTOSAVE, { ...kept, text: JSON.stringify(stack) }, 'projekt-sicherung');
    reload();
    await checkBackup();
    expect(useRecovery.getState()).toEqual({ offer: null, unreadable: true });
    expect(await restoreBackup()).toBe(false);
    expect(sp().stack).toBeNull();
    // Half a write: no JSON at all.
    await backupPut({ ...(kept as Backup), text: '{ "format": "lvstudio/7", ' });
    await checkBackup();
    expect(useRecovery.getState().unreadable).toBe(true);
  });

  it('a save forgets the backup, so a backup is always newer than the last save', async () => {
    await projectWithWork();
    await writeBackup();
    expect(await saveProjectFile()).toMatchObject({ where: 'download' });
    expect(await backupGet()).toBeNull();
  });

  it('the offer goes when a project is opened another way', async () => {
    await projectWithWork();
    await writeBackup();
    reload();
    await checkBackup();
    expect(useRecovery.getState().offer).not.toBeNull();
    sp().newProject('2d', 'Neues Projekt', ['Maler']);
    expect(useRecovery.getState().offer).toBeNull();
    // The backup itself stays until it is overwritten or discarded.
    expect(await backupGet()).not.toBeNull();
  });
});
