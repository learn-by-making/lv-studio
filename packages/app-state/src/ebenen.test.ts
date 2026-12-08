// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { defaultWorkflow, innerWorkflow, readPlugs, workflowAtPath } from '@lv-studio/workflow';
import { blockInsert } from './kette.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from './store.js';

/** Stepping into Workflow nodes in the Baukasten: every edit lands on the level shown. */

const s = () => useStore.getState();

beforeEach(() => {
  s().newProject();
  useStore.setState({ workflow: { ...defaultWorkflow(), id: 'test' }, kitPath: [] });
});

describe('plugs of Eingang and Ausgang in the store', () => {
  it('a plug added in the node window takes the kind from a cable outside, and is free again without it', () => {
    expect(s().kitCollapse(['flaechengewerke'], 'Flächen')).toBeNull();
    s().kitIn('workflow');
    expect(s().kitPlugs('eingang', { op: 'add' })).toBeNull();
    expect(s().kitPlugs('eingang', { op: 'rename', index: 0, name: 'Raumbuch' })).toBeNull();
    expect(readPlugs(workflowAtPath(s().workflow, ['workflow']).blocks.find((b) => b.id === 'eingang')?.config ?? {})).toEqual([
      { kind: 'list', name: 'Raumbuch', renamed: true },
      {},
    ]);
    expect(s().kitPlugs('eingang', { op: 'remove', index: 0 })).toMatch(/Kabel/);
    s().kitOut(0);
    s().addBlockToWorkflow('vorbemerkungen');
    // The Vorbemerkungen wired onto the free plug: it takes Text (one plug per kind, and the first
    // plug carries Liste already). KA3: „Termine lesen“ went.
    expect(s().kitPlugTake('vorbemerkungen', 'workflow', 'text', { block: 'workflow', side: 'in', plug: 1 })).toBeNull();
    s().startConnection('vorbemerkungen');
    s().finishConnection('workflow', 'text');
    const plugs = () => readPlugs(workflowAtPath(s().workflow, ['workflow']).blocks.find((b) => b.id === 'eingang')?.config ?? {});
    expect(plugs()[1]).toEqual({ kind: 'text' });
    expect(s().workflow.connections).toContainEqual({ from: 'vorbemerkungen', to: 'workflow', fromPort: 'text', toPort: 'text' });
    // Loosened: nothing inside takes the Termine either, so the plug is free again.
    s().disconnectBlocks('vorbemerkungen', 'workflow', 'text');
    expect(plugs()[1]).toEqual({});
    // The renamed one is still cabled inside and keeps its kind when its outside cable goes.
    s().disconnectBlocks('liste', 'workflow', 'list');
    expect(plugs()[0]).toEqual({ kind: 'list', name: 'Raumbuch', renamed: true });
  });
});

describe('levels of the Baukasten', () => {
  it('collapses, steps in, edits inside, steps out and opens the node again — all in the log', () => {
    expect(s().kitCollapse(['flaechengewerke', 'lv'], 'Flächen')).toBeNull();
    expect(s().workflow.blocks.map((b) => b.id)).toEqual(['liste', 'workflow']);
    s().kitIn('workflow');
    expect(s().kitPath).toEqual(['workflow']);

    s().nodeMove('lv', { x: 50, y: 60 });
    s().disconnectBlocks('flaechengewerke', 'lv');
    s().startConnection('flaechengewerke');
    s().finishConnection('lv');
    s().addBlockToWorkflow('mengencheck', { level: true });
    const inside = workflowAtPath(s().workflow, ['workflow']);
    expect(inside.positions).toEqual({ lv: { x: 50, y: 60 } });
    expect(inside.blocks.map((b) => b.id)).toContain('mengencheck');
    expect(inside.connections.some((c) => c.from === 'flaechengewerke' && c.to === 'lv')).toBe(true);
    // A module adding a block still adds it on the top level.
    s().addBlockToWorkflow('vorbemerkungen');
    expect(s().workflow.blocks.map((b) => b.id)).toContain('vorbemerkungen');
    s().removeBlockFromWorkflow('mengencheck');
    expect(workflowAtPath(s().workflow, ['workflow']).blocks.map((b) => b.id)).not.toContain('mengencheck');

    s().kitOut(0);
    expect(s().kitPath).toEqual([]);
    expect(s().kitExpand('workflow')).toBeNull();
    expect(s().workflow.blocks.some((b) => b.id === 'workflow')).toBe(false);
    const log = s().project?.log.map((l) => l.text) ?? [];
    expect(log.some((t) => t === 'Workflow-Knoten „Flächen“ aus 2 Bausteinen zusammengeklappt')).toBe(true);
    expect(log.some((t) => t === 'Workflow-Knoten „Flächen“ aufgeklappt')).toBe(true);
  });

  it('a refused collapse says why and changes nothing; a block that is no node cannot be entered', () => {
    const before = s().workflow;
    expect(s().kitCollapse(['liste', 'lv'], 'X')).toMatch(/Kreis/);
    expect(s().workflow).toBe(before);
    s().kitIn('lv');
    expect(s().kitPath).toEqual([]);
  });

  it('another workflow starts on its top level', () => {
    s().kitCollapse(['flaechengewerke'], 'F');
    s().kitIn('workflow');
    const node = s().workflow.blocks.find((b) => b.id === 'workflow');
    expect(node && innerWorkflow(node)).toBeTruthy();
    useStore.setState({ workflow: { ...defaultWorkflow(), id: 'andere' } });
    expect(s().kitPath).toEqual([]);
  });
});

describe('blocks inside a node, found from outside (D3 rest)', () => {
  it('a page changes, opens and finds a block where it sits; a module does not add it a second time', () => {
    s().kitCollapse(['flaechengewerke', 'lv'], 'Gruppe');
    s().setBlockConfig('lv', { probe: 1 });
    expect(workflowAtPath(s().workflow, ['workflow']).blocks.find((b) => b.id === 'lv')?.config).toMatchObject({ probe: 1 });
    expect(s().workflow.blocks.some((b) => b.id === 'lv')).toBe(false);
    s().openBlockOnWorkspace('lv');
    expect(s().openBlock).toBe('lv');
    expect(s().flowStep).toBe(4);
    const r = blockInsert(s().workflow, 'lv');
    expect(r.instanceId).toBe('lv');
    expect(r.workflow).toBe(s().workflow);
  });

  it('jumps to a level, a stale path ends where it still leads', () => {
    s().kitCollapse(['flaechengewerke'], 'F');
    s().kitJump(['workflow', 'gibtsnicht']);
    expect(s().kitPath).toEqual(['workflow']);
    s().kitJump([]);
    expect(s().kitPath).toEqual([]);
  });
});
