// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { isLvTrack, workflowNodesOf } from '@lv-studio/stapel';
import { EMPTY_WORKFLOW_NAME_MISSING, innerWorkflow, isKindGraph, workflowAtPath, workflowKindOf } from '@lv-studio/workflow';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadExample } from './examples.js';
import { GRAPH_LOCKED_REASON, useGraphLock } from './graph-lock.js';
import { withLiveGraph } from './live-stack.js';
import { navigationModel } from './navigation.js';
import { refreshAll } from './refresh.js';
import { EMPTY_WORKFLOW_NOT_LV, useStack } from './stack-store.js';
import { useStore } from './store.js';

/**
 * 1b: an empty workflow with a free name in the open LV track — a Workflow node without a kind,
 * next to the kind nodes of the Lindenhof example. No button yet; this is the store action.
 */

const ROOT = fileURLToPath(new NodeURL('../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(ROOT)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
}

const engine = () => useStore.getState();
const st = () => useStack.getState();
const nav = () => navigationModel(withLiveGraph(st().stack!, st().activeTrack, engine().workflow), st().activeTrack, st().activeTrade, st().activeNode);
const lvTabs = () => nav().workflows.filter((w) => w.track === st().activeTrack && w.node !== null);

beforeEach(async () => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, activeNode: null, loaded: null, message: null });
  useStore.getState().newProject();
  useStore.setState({ kitPath: [] });
  await loadExample('lindenhof', FILES);
});

afterEach(() => useGraphLock.setState({ locked: false }));

function addEmpty(name = 'Eigene Prüfung'): string {
  const r = st().workflowAddEmpty(name);
  if (!r.ok) throw new Error(r.reason);
  return r.id;
}

describe('an empty workflow with a free name', () => {
  it('is created in the open LV track and is the last tab, after the kinds of Lindenhof', () => {
    const before = lvTabs().map((w) => w.node);
    expect(before.length).toBeGreaterThan(1);
    const id = addEmpty();
    const tabs = lvTabs();
    expect(tabs.map((w) => w.node)).toEqual([...before, id]);
    expect(tabs.at(-1)?.label).toBe('Eigene Prüfung');
    // Written back like „+ Workflow“: the stack has it without a save.
    const stored = st().stack!.tracks.find((t) => t.id === st().activeTrack)!;
    expect(workflowNodesOf(stored).map((n) => n.id)).toContain(id);
    expect(st().message).toBeNull();
  });

  it('leaves the graph an LV graph', () => {
    const id = addEmpty();
    const root = engine().workflow;
    expect(isKindGraph(root)).toBe(true);
    expect(workflowKindOf(root.blocks.find((b) => b.id === id)!)).toBeNull();
    expect(root.blocks.filter((b) => workflowKindOf(b) !== null).length).toBeGreaterThan(1);
  });

  it('takes a block inside, which becomes its station', () => {
    const id = addEmpty();
    // After loading, the kit stands inside the main LV's node: one level up, then in.
    engine().kitJump([]);
    engine().kitIn(id);
    expect(st().activeNode).toBe(id);
    expect(engine().addBlockToWorkflow('mengencheck', { level: true })).toBeNull();
    const inside = workflowAtPath(engine().workflow, [id]).blocks.find((b) => b.definition === 'mengencheck');
    expect(inside).toBeDefined();
    expect(lvTabs().find((w) => w.node === id)?.stations.map((s) => s.id)).toContain(inside!.id);
  });

  it('runs: the run reports nothing broken for the empty node', async () => {
    const id = addEmpty();
    await refreshAll();
    const r = engine().runReport!;
    expect(r.cyclic).toBe(false);
    expect(r.skipped.filter((s) => s.id === id || s.id.startsWith(`${id}/`))).toEqual([]);
    // The rest of Lindenhof still runs as before: the main LV is there.
    expect(engine().project?.positions.length).toBeGreaterThan(0);
  });

  it('survives saving and reading the project file', () => {
    const id = addEmpty();
    const text = st().saveStack();
    expect(st().loadStack(text, 'lindenhof.lvstudio').ok).toBe(true);
    const track = st().stack!.tracks.find((t) => isLvTrack(t) && t.trade === 'bodenbelag') ?? st().stack!.tracks.find((t) => isLvTrack(t))!;
    const node = track.workflow.blocks.find((b) => b.id === id);
    expect(node?.label).toBe('Eigene Prüfung');
    expect(workflowKindOf(node!)).toBeNull();
    expect(innerWorkflow(node!)?.blocks.map((b) => b.definition)).toEqual(['eingang', 'ausgang']);
  });

  it('is refused without a name, while the graph is locked, and outside an LV track', () => {
    const count = () => engine().workflow.blocks.length;
    const n = count();
    expect(st().workflowAddEmpty('  ')).toEqual({ ok: false, reason: EMPTY_WORKFLOW_NAME_MISSING });
    expect(st().message).toBe(EMPTY_WORKFLOW_NAME_MISSING);
    useGraphLock.setState({ locked: true });
    expect(st().workflowAddEmpty('Eigene Prüfung')).toEqual({ ok: false, reason: GRAPH_LOCKED_REASON });
    useGraphLock.setState({ locked: false });
    expect(count()).toBe(n);
    const other = st().stack!.tracks.find((t) => !isLvTrack(t));
    expect(other).toBeDefined();
    expect(st().openTrack(other!.id)).toBe(true);
    expect(st().workflowAddEmpty('Eigene Prüfung')).toEqual({ ok: false, reason: EMPTY_WORKFLOW_NOT_LV });
  });
});
