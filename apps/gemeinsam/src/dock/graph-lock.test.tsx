// @vitest-environment jsdom
import { GRAPH_LOCKED_REASON, type NavTarget, useGraphLock, usePalette, useStack, useStore } from '@lv-studio/app-state';
import { changeWorkflowAtPath, collapse, defaultWorkflow, INPUT_NODE_ID, WORKFLOW_NODE_ID, workflowAtPath } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { setNavigator } from './frame.js';
import { KitGraph } from './graph.js';
import { GraphLockNote, GraphLockSwitch } from './graph-lock.js';
import { surfaceTarget } from './level.js';
import { addBlockNow } from '../motor.js';
import { closePageWindow, usePageWindows } from './page-window.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

/** The double-click on any node, the page in its own window, „Graph gesperrt“. */

let said: string[] = [];
let targets: NavTarget[] = [];
let unregister: () => void = () => undefined;
let node = '';

const level = () => {
  const s = useStore.getState();
  return workflowAtPath(s.workflow, s.kitPath);
};

beforeEach(() => {
  said = [];
  targets = [];
  unregister = setNavigator((z) => {
    targets.push(z);
  });
  useGraphLock.getState().setLocked(false);
  useStore.getState().newProject();
  // The LV track of a Gewerk: Raumliste on top, Flächengewerke → LV inside one Workflow node.
  useStore.setState({ workflow: { ...defaultWorkflow(), id: 'f-test' }, kitPath: [] });
  useStore.getState().kitCollapse(['flaechengewerke', 'lv'], 'Mengen');
  node = useStore.getState().workflow.blocks.find((b) => b.definition === WORKFLOW_NODE_ID)?.id ?? '';
  useStack.setState({ stack: { tracks: [{ id: 't1', phase: 'lv-erstellung', trade: 'boden' }] } as never, activeTrack: 't1' });
});
afterEach(() => {
  unregister();
  cleanup();
  useGraphLock.getState().setLocked(false);
  useStack.setState({ stack: null, activeTrack: null });
});

const frame = (children: React.ReactNode) => (
  <DesignFrame value={{ ...BARE, services: { ...BARE.services, reportMessage: (x) => said.push(x) } }}>{children}</DesignFrame>
);

/** The open page windows, read through a part (they live outside the stores). */
let windows: readonly { key: string; page: string }[] = [];
function Windows() {
  windows = usePageWindows();
  return null;
}

describe('a double-click on any node', () => {
  it('a Workflow node on the top of the LV track opens its Workflow, as its tab does', () => {
    render(frame(<KitGraph />));
    fireEvent.doubleClick(document.querySelector(`[data-node="${node}"]`) as HTMLElement);
    // The layout's navigator opens it (and steps the Baukasten in with it, `standAt`).
    expect(targets).toEqual([{ kind: 'workflow', phase: 'lv-erstellung', track: 't1', trade: 'boden', station: null, node }]);
  });

  it('a Workflow node below the top is stepped into', () => {
    // A Workflow node inside the Workflow node (a file from before Q40, which no insert makes now, NE16.7): no tab of its own.
    act(() => useStore.getState().kitIn(node));
    const r = collapse(level(), ['flaechengewerke', 'lv'], 'Innen');
    if (!r.ok) throw new Error(r.reason);
    act(() => useStore.setState({ workflow: changeWorkflowAtPath(useStore.getState().workflow, [node], () => r.workflow) }));
    const inner = level().blocks.find((b) => b.definition === WORKFLOW_NODE_ID)?.id ?? '';
    expect(inner).not.toBe('');
    render(frame(<KitGraph />));
    fireEvent.doubleClick(document.querySelector(`[data-node="${inner}"]`) as HTMLElement);
    expect(useStore.getState().kitPath).toEqual([node, inner]);
    expect(targets).toEqual([]);
  });

  it('a block with a page opens that page; with Shift in a window of its own, the Baukasten staying', () => {
    useStore.getState().kitIn(node);
    render(frame(<><KitGraph /><Windows /></>));
    const want = surfaceTarget('flaechengewerke');
    expect(want).toMatchObject({ kind: 'workflow', track: 't1', node, station: 'flaechengewerke' });
    fireEvent.doubleClick(document.querySelector('[data-node="flaechengewerke"]') as HTMLElement);
    expect(targets).toEqual([want]);

    fireEvent.doubleClick(document.querySelector('[data-node="flaechengewerke"]') as HTMLElement, { shiftKey: true });
    expect(targets.length).toBe(1);
    expect(windows.map((w) => [w.key, w.page])).toEqual([[`t1/${node}/flaechengewerke`, 'vorgaben']]);
    // The LVZ (an Arbeitsbaustein) opens its LV grid in the window the same way.
    fireEvent.doubleClick(document.querySelector('[data-node="lv"]') as HTMLElement, { shiftKey: true });
    expect(windows.map((w) => w.page)).toEqual(['vorgaben', 'lv']);
    for (const w of windows) act(() => closePageWindow(w.key));
  });

  it('a block without a page opens its node window with the settings', () => {
    useStore.getState().kitIn(node);
    const input = level().blocks.find((b) => b.definition === INPUT_NODE_ID)?.id ?? '';
    expect(surfaceTarget(input)).toBeNull();
    render(frame(<KitGraph />));
    fireEvent.doubleClick(document.querySelector(`[data-node="${input}"]`) as HTMLElement);
    expect(targets).toEqual([]);
    expect(document.querySelector(`[data-knoten-parameter="${input}"]`)).toBeTruthy();
  });
});

describe('„Graph gesperrt“', () => {

  it('the switch beside „Dateien am Knoten“ locks, and the footer says so quietly', () => {
    render(frame(<><GraphLockSwitch /><GraphLockNote /></>));
    expect(document.querySelector('[data-graph-locked-note]')).toBeNull();
    fireEvent.click(document.querySelector('[data-graph-lock] input') as HTMLElement);
    expect(useGraphLock.getState().locked).toBe(true);
    expect(document.querySelector('[data-graph-lock]')?.getAttribute('data-graph-lock')).toBe('on');
    expect(document.querySelector('[data-graph-locked-note]')?.textContent).toContain(TEXTS.node.lockedNote);
    expect(globalThis.localStorage.getItem('lvs.graph-locked')).toBe('on');
  });

  it('the store refuses moving, wiring, loosening, removing and inserting — every way in', async () => {
    useGraphLock.getState().setLocked(true);
    const before = useStore.getState().workflow;
    const s = useStore.getState();
    s.nodeMove('raumliste', { x: 500, y: 500 });
    s.removeBlockFromWorkflow('raumliste');
    s.disconnectBlocks('raumliste', node);
    expect(useStore.getState().workflow).toBe(before);
    expect(s.kitCollapse(['raumliste'], 'X')).toBe(GRAPH_LOCKED_REASON);
    expect(s.kitExpand(node)).toBe(GRAPH_LOCKED_REASON);
    expect(await addBlockNow('mengencheck', { level: true })).toBe(GRAPH_LOCKED_REASON);
    expect(usePalette.getState().insert('nichts').text).toBe(GRAPH_LOCKED_REASON);
    expect(useStore.getState().ownBlockInsert('nichts').text).toBe(GRAPH_LOCKED_REASON);
    expect(useStore.getState().workflow).toBe(before);
  });

  it('refreshing, choosing and stepping in stay', async () => {
    await useStore.getState().generateLv();
    const open = useStore.getState().runReport;
    useStore.setState({ runReport: null });
    useGraphLock.getState().setLocked(true);
    await useStore.getState().generateLv();
    const locked = useStore.getState().runReport;
    expect(locked).not.toBeNull();
    expect([...(locked?.ran ?? [])].sort()).toEqual([...(open?.ran ?? [])].sort());
    expect([...(locked?.skipped ?? [])].length).toBe([...(open?.skipped ?? [])].length);
    useStore.getState().kitIn(node);
    expect(useStore.getState().kitPath).toEqual([node]);
  });
});
