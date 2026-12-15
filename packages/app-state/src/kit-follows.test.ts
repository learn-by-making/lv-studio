// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { type ProjectStack, serialize } from '@lv-studio/stapel';
import {
  allBlocks,
  changeWorkflowAtPath,
  collapse,
  defaultWorkflow,
  levelView,
  type Workflow,
  WORKFLOW_IN_WORKFLOW,
  workflowAtPath,
} from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { withLiveGraph } from './live-stack.js';
import { navigationModel } from './navigation.js';
import { useStack } from './stack-store.js';
import { TOP_LEVEL_REFUSAL, useStore } from './store.js';

/**
 * 1a: tabs, stations and Fahrplan follow the Baukasten. The kit edits the engine's graph; the
 * stack gets it only on write-back, so every view reads it through `withLiveGraph`, and the kit's
 * place (`kitPath`) and the open tab (`activeNode`) move together.
 */

let clock = 0;
beforeEach(() => {
  clock = 0;
  useStack.setState({
    stack: null,
    activeTrack: null,
    activeNode: null,
    loaded: null,
    message: null,
    now: () => `2026-11-17T10:00:${String(clock++).padStart(2, '0')}.000Z`,
  });
  useStore.getState().newProject();
  useStore.setState({ kitPath: [] });
  useStack.getState().newProject('2d', 'Bürohaus Lindenhof', ['Bodenbelag', 'Maler']);
});

const engine = () => useStore.getState();
const st = () => useStack.getState();
const TRACK = 'bodenbelag/lv-erstellung';

/** The navigation as the layouts get it (`useNavigation`): the live graph over the stack. */
const nav = () => navigationModel(withLiveGraph(st().stack!, st().activeTrack, engine().workflow), st().activeTrack, st().activeTrade, st().activeNode);
const lvTabs = () => nav().workflows.filter((w) => w.track === TRACK);
const activeTab = () => lvTabs().find((w) => w.active)?.node;
const idsIn = (node: string) => workflowAtPath(engine().workflow, [node]).blocks.map((b) => b.id);

describe('tabs, stations and Fahrplan follow the Baukasten', () => {
  it('(a) a block added inside a node is a station of that node, and that node is the open tab', () => {
    expect(st().activeTrack).toBe(TRACK);
    engine().kitIn('wf-texts');
    const before = new Set(idsIn('wf-texts'));
    expect(engine().addBlockToWorkflow('mengencheck', { level: true })).toBeNull();
    const added = idsIn('wf-texts').find((id) => !before.has(id));
    expect(added).toBeDefined();
    expect(activeTab()).toBe('wf-texts');
    const tab = lvTabs().find((w) => w.node === 'wf-texts');
    expect(tab?.stations.map((s) => s.id)).toContain(added);
    // Nothing was written back: the stack still has the old graph.
    const stored = st().stack!.tracks.find((t) => t.id === TRACK)!.workflow;
    expect(allBlocks(stored).map((f) => f.block.id)).not.toContain(added);
  });

  it('(b) the Fahrplan of that node has the new stop without a save', () => {
    engine().kitIn('wf-texts');
    const before = new Set(idsIn('wf-texts'));
    engine().addBlockToWorkflow('mengencheck', { level: true });
    const added = idsIn('wf-texts').find((id) => !before.has(id))!;
    // The Fahrplan draws `levelView` of the live graph (`useShownLevel`), never the stack's copy.
    const stops = (root: Workflow) => levelView(root, ['wf-texts']).blocks.map((b) => b.id);
    const tracked = (stack: ProjectStack) => stack.tracks.find((t) => t.id === TRACK)!.workflow;
    expect(stops(tracked(st().stack!))).not.toContain(added);
    expect(stops(engine().workflow)).toContain(added);
    expect(stops(tracked(withLiveGraph(st().stack!, st().activeTrack, engine().workflow)))).toContain(added);
  });

  it('(c) entering a node in the kit opens its tab; opening a tab puts the kit into its node', () => {
    engine().kitIn('wf-prices');
    expect(st().activeNode).toBe('wf-prices');
    expect(activeTab()).toBe('wf-prices');
    useStack.setState({ activeNode: 'wf-quantities' });
    expect(engine().kitPath).toEqual(['wf-quantities']);
    // Stepping out to the top level leaves the tab: the top level is no tab of its own.
    engine().kitOut(0);
    expect(engine().kitPath).toEqual([]);
    expect(st().activeNode).toBe('wf-quantities');
  });

  it('(d) the kit adds nothing beside the Workflow nodes, and says what to do instead', () => {
    const before = engine().workflow;
    expect(engine().addBlockToWorkflow('mengencheck', { level: true })).toBe(TOP_LEVEL_REFUSAL);
    expect(engine().workflow).toBe(before);
    expect(TOP_LEVEL_REFUSAL).toMatch(/über seinen Tab öffnen/);
    expect(TOP_LEVEL_REFUSAL).not.toMatch(/hineinsteigen/);
  });

  it('(d) a page at the top level adds into the open tab’s workflow; with none chosen, into the first, as the tabs show it', () => {
    useStack.setState({ activeNode: 'wf-texts' });
    engine().kitOut(0);
    expect(engine().addBlockToWorkflow('mengencheck')).toBeNull();
    expect(engine().workflow.blocks.every((b) => b.definition === 'workflow')).toBe(true);
    expect(workflowAtPath(engine().workflow, ['wf-texts']).blocks.map((b) => b.definition)).toContain('mengencheck');

    useStack.setState({ activeNode: null });
    engine().kitOut(0);
    const first = lvTabs()[0]?.node;
    expect(activeTab()).toBe(first);
    engine().addBlockToWorkflow('produktcheck');
    expect(workflowAtPath(engine().workflow, [first!]).blocks.map((b) => b.definition)).toContain('produktcheck');
  });

  it('(d) a flat chain is unchanged: a page adds on its top level', () => {
    useStore.setState({ workflow: { ...defaultWorkflow(), id: 'flach' }, kitPath: [] });
    expect(engine().addBlockToWorkflow('mengencheck')).toBeNull();
    expect(engine().workflow.blocks.map((b) => b.definition)).toContain('mengencheck');
  });
});

describe('the two subscriptions settle', () => {
  it('(1) no loop: one change in either direction settles after one pass', () => {
    let kitWrites = 0;
    let tabWrites = 0;
    const offKit = useStore.subscribe((s, b) => {
      if (s.kitPath !== b.kitPath) kitWrites += 1;
    });
    const offTab = useStack.subscribe((s, b) => {
      if (s.activeNode !== b.activeNode) tabWrites += 1;
    });
    engine().kitIn('wf-texts');
    expect([kitWrites, tabWrites]).toEqual([1, 1]);
    useStack.setState({ activeNode: 'wf-prices' });
    expect([kitWrites, tabWrites]).toEqual([2, 2]);
    expect(engine().kitPath).toEqual(['wf-prices']);
    offKit();
    offTab();
  });

  it('(2) nested: with the kit in a workflow inside a workflow, the same tab again does not throw it back up', () => {
    engine().kitIn('wf-texts');
    const inner = workflowAtPath(engine().workflow, ['wf-texts']).blocks.find((b) => b.definition !== 'eingang' && b.definition !== 'ausgang');
    expect(inner).toBeDefined();
    // Q40 (NE16.7): collapsing inside a Workflow is refused now; an older file with one still opens, so it is built here.
    expect(engine().kitCollapse([inner!.id], 'Innen')).toBe(WORKFLOW_IN_WORKFLOW);
    const r = collapse(workflowAtPath(engine().workflow, ['wf-texts']), [inner!.id], 'Innen');
    if (!r.ok) throw new Error(r.reason);
    useStore.setState({ workflow: changeWorkflowAtPath(engine().workflow, ['wf-texts'], () => r.workflow) });
    const nested = r.id;
    engine().kitIn(nested);
    expect(engine().kitPath).toEqual(['wf-texts', nested]);
    expect(st().activeNode).toBe('wf-texts');
    // Another tab first, then the kit deep in wf-texts: the tab follows, the kit stays deep.
    useStack.setState({ activeNode: 'wf-prices' });
    engine().kitJump(['wf-texts', nested]);
    expect(st().activeNode).toBe('wf-texts');
    expect(engine().kitPath).toEqual(['wf-texts', nested]);
    // A tab action naming the same node (`showLvGrid`-style) leaves it where it stands.
    useStack.setState({ activeNode: null });
    useStack.setState({ activeNode: 'wf-texts' });
    expect(engine().kitPath).toEqual(['wf-texts', nested]);
  });

  it('(3) another graph in the same Spur resets the kit to the top level and keeps the open tab', () => {
    engine().kitIn('wf-prices');
    expect(st().activeNode).toBe('wf-prices');
    useStore.setState({ workflow: { ...engine().workflow, id: 'neu-geladen' } });
    expect(engine().kitPath).toEqual([]);
    expect(st().activeNode).toBe('wf-prices');
    expect(activeTab()).toBe('wf-prices');
  });

  it('(3) switching the Spur: nothing of the old one sticks, though both Gewerke have the same node ids', () => {
    engine().kitIn('wf-prices');
    expect(st().openTrack('maler/lv-erstellung')).toBe(true);
    expect(engine().kitPath).toEqual([]);
    expect(st().activeNode).toBeNull();
    const malerTabs = nav().workflows.filter((w) => w.track === 'maler/lv-erstellung');
    expect(malerTabs.find((w) => w.active)?.node).toBe(malerTabs[0]?.node);
    // A step into the new Spur's node is followed as before.
    engine().kitIn('wf-texts');
    expect(st().activeNode).toBe('wf-texts');
  });

  it('(3) loading a project starts with no tab of the old one and the kit on the top level', () => {
    engine().kitIn('wf-prices');
    const text = serialize(st().stack!);
    expect(st().loadStack(text).ok).toBe(true);
    expect(engine().kitPath).toEqual([]);
    expect(st().activeNode).toBeNull();
  });

  it('a step into a node of a track that is no LV track leaves the tab alone', () => {
    useStore.setState({ workflow: { ...defaultWorkflow(), id: 'flach' }, kitPath: [] });
    const r = engine().kitCollapse([engine().workflow.blocks[0]!.id], 'Knoten');
    expect(r).toBeNull();
    useStack.setState({ activeTrack: 'grundlagen', activeNode: null });
    engine().kitIn(engine().selectedBlock!);
    expect(st().activeNode).toBeNull();
  });
});
