// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { parse } from '@lv-studio/stapel';
import { blockAt, innerWorkflow, isSettingLocked, type Workflow } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { LINDENHOF_IDS } from './example-lindenhof.js';
import { loadExample } from './examples.js';
import { runMarksNow } from './refresh.js';
import { setBlockSettingLock } from './setting-lock.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

const ROOT = fileURLToPath(new NodeURL('../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(ROOT)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
}

const MAIN = `wf-lv-assembly/${LINDENHOF_IDS.main}`;

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  useStore.getState().newProject();
});

describe('locking a setting in the app (3b-2)', () => {
  it('locks and unlocks a group on a block inside a Workflow node; the project is unsaved after', async () => {
    await loadExample('lindenhof', FILES);
    useStore.setState({ dirty: false, saved: true });
    setBlockSettingLock(MAIN, 'files', true);
    expect(isSettingLocked(blockAt(useStore.getState().workflow, MAIN) ?? { lockedSettings: [] }, 'files')).toBe(true);
    expect(useStore.getState().dirty).toBe(true);
    expect(useStore.getState().saved).toBe(false);
    setBlockSettingLock(MAIN, 'files', false);
    expect(blockAt(useStore.getState().workflow, MAIN)?.lockedSettings).toBeUndefined();
  });

  it('locking makes nothing stale: no ↻ anywhere', async () => {
    await loadExample('lindenhof', FILES);
    expect(runMarksNow().changed.size).toBe(0);
    setBlockSettingLock(MAIN, 'resultFormats', true);
    setBlockSettingLock(MAIN, 'name', true);
    expect(runMarksNow().changed.size).toBe(0);
  });

  it('the lock reaches the project file through the live stack', async () => {
    await loadExample('lindenhof', FILES);
    setBlockSettingLock(MAIN, 'refresh', true);
    const stack = parse(useStack.getState().saveStack());
    const track = stack.tracks.find((t) => t.id === useStack.getState().activeTrack);
    const [node, id] = MAIN.split('/') as [string, string];
    const inside = innerWorkflow(track?.workflow.blocks.find((b) => b.id === node) ?? { id: '', definition: '', config: {} }) as Workflow | null;
    expect(inside?.blocks.find((b) => b.id === id)?.lockedSettings).toEqual(['refresh']);
  });

  it('a report id that names no block changes nothing', async () => {
    await loadExample('lindenhof', FILES);
    const before = useStore.getState().workflow;
    setBlockSettingLock('wf-lv-assembly/gibt-es-nicht', 'files', true);
    expect(JSON.stringify(useStore.getState().workflow)).toBe(JSON.stringify(before));
  });
});
