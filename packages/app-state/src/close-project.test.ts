// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { closeOpenProject, projectUnsavedNow } from './close-project.js';
import { listEnsure } from './examples-sources.js';
import { useRunProgress } from './frozen-output.js';
import { useProjectFolder } from './project-folder.js';
import { discardBackup, useRecovery, writeBackup } from './recovery.js';
import { useStack } from './stack-store.js';
import { backupGet } from './storage/backup-store.js';
import { closedProjectFields, useStore } from './store.js';

/**
 * „Zur Startseite“ (14 Dec 2026): closing the open project leaves nothing of it behind and asks nothing itself;
 * whether there is unsaved work is `projectUnsavedNow`. Fictional data only.
 */
const bytes = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new NodeURL(`../../../beispiele/${name}`, import.meta.url))));
const s = () => useStore.getState();
const sp = () => useStack.getState();

/** A project with a position by hand, a room list at IN and a run: unsaved work of every kind. */
async function projectWithWork(): Promise<void> {
  sp().newProject('2d', 'Testbau Am Kiesweg', ['Bodenbelag']);
  const first = (sp().stack?.tracks ?? []).find((t) => t.phase === 'lv-erstellung');
  sp().openTrack(first!.id);
  s().addManualPosition();
  const liste = listEnsure('raeume');
  await s().inFileLoad('liste', { name: 'Raumliste_Sonnenhof.csv', inhalt: bytes('Raumliste_Sonnenhof.csv') }, { instanceId: liste });
  await s().generateLv();
  useStore.setState({ selectedBlock: 'liste', kitPath: [first!.id], openFinding: 'x' });
}

beforeEach(async () => {
  await discardBackup();
  closeOpenProject();
});

describe('closing the open project (zurück zur Startseite)', () => {
  it('says unsaved work only while a project is open and changed', async () => {
    expect(projectUnsavedNow()).toBe(false);
    sp().newProject('2d', 'Testbau Am Kiesweg', ['Bodenbelag']);
    expect(projectUnsavedNow()).toBe(false);
    await projectWithWork();
    expect(s().dirty).toBe(true);
    expect(projectUnsavedNow()).toBe(true);
    // The flag alone is not enough: without a project there is nothing to lose.
    closeOpenProject();
    useStore.setState({ dirty: true });
    expect(projectUnsavedNow()).toBe(false);
    useStore.setState({ dirty: false });
  });

  it('leaves no project, no Workflow, no LV, no run, no selection and nothing unsaved', async () => {
    await projectWithWork();
    expect(s().project?.positions.length).toBeGreaterThan(0);
    useProjectFolder.setState({ status: 'verbunden', name: 'Ordner Kiesweg' });
    useStore.setState({ folderName: 'Ordner Kiesweg' });
    useRunProgress.setState({ progress: { done: 1, of: 3 } as never, target: 'x' });
    closeOpenProject();
    expect(sp()).toMatchObject({ stack: null, activeTrack: null, activeTrade: null, activeNode: null, loaded: null, message: null, ifcPerTrack: {} });
    const st = s();
    expect(st.project).toBeNull();
    expect(st.screen).toBe('start');
    expect(st.dirty).toBe(false);
    expect(st.rooms).toEqual([]);
    expect(st.blockFiles).toEqual({});
    expect(st.runReport).toBeNull();
    expect(st.runFingerprints).toBeNull();
    expect(st.pendingSources).toEqual([]);
    expect(st.kitPath).toEqual([]);
    expect(st.selectedBlock).toBeNull();
    expect(st.selected).toBeNull();
    expect(st.openFinding).toBeNull();
    expect(st.trackContext).toBeNull();
    // The undo history is the project's: with no project there is nothing to undo.
    expect(st.canUndoLv()).toBe(false);
    expect(useProjectFolder.getState()).toMatchObject({ status: 'kein', name: null, check: null });
    expect(st.folderName).toBeNull();
    expect(useRunProgress.getState()).toEqual({ progress: null, target: null });
  });

  it('is the store as an empty project would start it, with no project', () => {
    const f = closedProjectFields();
    expect(f).toMatchObject({ project: null, screen: 'start', dirty: false, saved: false, kitPath: [], runReport: null, selectedBlock: null });
    // Pure: two calls give equal fields and write nothing.
    expect(closedProjectFields()).toEqual(f);
  });

  it('keeps what belongs to this browser', async () => {
    useStore.setState({ mode: 'dark' });
    await projectWithWork();
    closeOpenProject();
    expect(s().mode).toBe('dark');
  });

  it('asks nothing and touches no backup; a project opened afterwards starts clean', async () => {
    await projectWithWork();
    await writeBackup('2026-12-14T10:00:00.000Z');
    closeOpenProject();
    // Whether the backup goes is the caller's choice („Nicht speichern“ forgets it).
    expect(await backupGet()).toBeTruthy();
    expect(useRecovery.getState().offer).toBeNull();
    sp().newProject('2d', 'Zweitbau Am Weiher', ['Maler']);
    expect(s().project?.name).toBe('Zweitbau Am Weiher');
    expect(s().project?.positions).toEqual([]);
    expect(s().blockFiles).toEqual({});
    expect(s().dirty).toBe(false);
  });
});
