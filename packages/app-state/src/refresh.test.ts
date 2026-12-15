// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { blockAt, changeBlockAt } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { LINDENHOF_IDS } from './example-lindenhof.js';
import { loadExample } from './examples.js';
import { bundleFromJson, bundleToJson, useRunProgress } from './frozen-output.js';
import { nodeState } from './node-state.js';
import { confirmBlockCheckpoint, refreshAll, refreshNode, runMarksNow, setBlockCheckpoint, setBlockFrozen } from './refresh.js';
import { resultFilesNow } from './result-files.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

const ROOT = fileURLToPath(new NodeURL('../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(ROOT)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
}

const MAIN = `wf-lv-assembly/${LINDENHOF_IDS.main}`;
const ASSIGN = `wf-quantities/${LINDENHOF_IDS.assign}`;
const FLOORS = `wf-part-floors/${LINDENHOF_IDS.floors}`;

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  useStore.getState().newProject();
});

describe('refresh by hand in the app', () => {
  it('↻ with nothing changed runs nothing again and keeps every file; the report is a new one', async () => {
    await loadExample('lindenhof', FILES);
    const first = useStore.getState().runReport;
    const lv = useStore.getState().project?.positions;
    await refreshNode(MAIN);
    const r = useStore.getState().runReport;
    expect(r).not.toBe(first);
    expect([...(r?.ran ?? [])].sort()).toEqual([...(first?.ran ?? [])].sort());
    expect(r?.ran.every((id) => r.reused?.includes(id))).toBe(true);
    expect(useStore.getState().project?.positions).toBe(lv);
    expect(resultFilesNow(MAIN).length).toBeGreaterThan(0);
  });

  it('↻ refreshes only what is stale before the node; what follows stays and shows ↻', async () => {
    await loadExample('lindenhof', FILES);
    const flg = 'wf-quantities/flaechengewerke';
    const old = useStore.getState().runReport?.outputs.get(ASSIGN);
    useStore.setState({ workflow: changeBlockAt(useStore.getState().workflow, flg, (b) => ({ ...b, config: { ...b.config, probe: 1 } })) });
    expect(runMarksNow().changed.has(ASSIGN)).toBe(true);
    await refreshNode(flg);
    const r = useStore.getState().runReport;
    const fresh = r?.ran.filter((id) => !r.reused?.includes(id) && !r.frozen?.includes(id));
    expect(fresh).toEqual([flg]);
    // MZU after it was not needed: its output is the old one, and it is still out of date.
    expect(r?.outputs.get(ASSIGN)).toBe(old);
    expect(runMarksNow().changed.has(ASSIGN)).toBe(true);
    expect(runMarksNow().changed.has(flg)).toBe(false);
  });

  it('the first ↻ after a reload creates what the node needs', async () => {
    await loadExample('lindenhof', FILES);
    useStore.setState({ runReport: null, runFingerprints: null });
    await refreshNode(FLOORS);
    const r = useStore.getState().runReport;
    expect(r?.ran).toContain(FLOORS);
    expect(r?.ran).not.toContain(MAIN);
    expect(resultFilesNow(FLOORS).length).toBeGreaterThan(0);
  });

  it('„alle aktualisieren“ shows progress while it runs and none after', async () => {
    await loadExample('lindenhof', FILES);
    const seen: { done: number; total: number }[] = [];
    const stop = useRunProgress.subscribe((s) => {
      if (s.progress) seen.push(s.progress);
    });
    await refreshAll();
    stop();
    expect(seen.length).toBeGreaterThan(5);
    expect(seen.at(-1)?.done).toBe(seen.at(-1)?.total);
    expect(useRunProgress.getState().progress).toBeNull();
  });

  it('„aktualisieren aus“ keeps the output in the project and passes it on', async () => {
    await loadExample('lindenhof', FILES);
    expect(setBlockFrozen('nirgends', true).refused).toBe('noOutput');
    expect(setBlockFrozen(FLOORS, true)).toEqual({});
    const block = blockAt(useStore.getState().workflow, FLOORS);
    expect(block?.frozen).toBe(true);
    expect(block?.frozenOutput?.json).toBeTruthy();
    await refreshAll();
    const r = useStore.getState().runReport;
    expect(r?.frozen).toEqual([FLOORS]);
    const state = nodeState({ workflow: useStore.getState().workflow.blocks.find((b) => b.id === 'wf-part-floors')?.config.workflow as never, report: r ?? null, path: ['wf-part-floors'] }, LINDENHOF_IDS.floors);
    expect(state.frozen).toBe(true);
    setBlockFrozen(FLOORS, false);
    expect(blockAt(useStore.getState().workflow, FLOORS)?.frozenOutput).toBeUndefined();
  });

  it('bytes survive the kept output', () => {
    const { json, lost } = bundleToJson({ pdf: [{ name: 'a.pdf', bytes: new Uint8Array([37, 80, 68, 70]) }], notes: [new Map()] });
    expect(lost).toEqual(['notes']);
    expect((bundleFromJson(json)?.pdf?.[0] as { bytes: Uint8Array } | undefined)?.bytes).toEqual(new Uint8Array([37, 80, 68, 70]));
  });

  it('an open Prüfpunkt is a mark and a task, not the node’s state (NF3); what follows runs and is „ungeprüft“ until confirmed', async () => {
    await loadExample('lindenhof', FILES);
    setBlockCheckpoint(FLOORS, true);
    const marks = runMarksNow();
    expect(marks.checkpoints.get(FLOORS)).toBe('open');
    expect(marks.unchecked.has(MAIN)).toBe(true);
    expect(marks.unchecked.has('wf-lv-assembly')).toBe(true);
    const inner = useStore.getState().workflow.blocks.find((b) => b.id === 'wf-part-floors')?.config.workflow as never;
    const z = nodeState({ workflow: inner, report: useStore.getState().runReport, path: ['wf-part-floors'], marks }, LINDENHOF_IDS.floors);
    expect(z.checkpoint).toBe('open');
    expect(z.warnings.some((w) => w.kind === 'checkpoint')).toBe(true);
    // The node keeps the state it has without the Prüfpunkt: no „prüfen“ from the Prüfpunkt alone.
    const without = nodeState({ workflow: inner, report: useStore.getState().runReport, path: ['wf-part-floors'], marks: { ...marks, checkpoints: new Map() } }, LINDENHOF_IDS.floors);
    expect(z.stage).toBe(without.stage);
    confirmBlockCheckpoint(FLOORS);
    expect(runMarksNow().checkpoints.get(FLOORS)).toBe('confirmed');
    expect(runMarksNow().unchecked.size).toBe(0);
    expect(blockAt(useStore.getState().workflow, FLOORS)?.checkpoint?.confirmed?.by).toBe(useStack.getState().who);
  });
});
