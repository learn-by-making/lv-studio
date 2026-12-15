// @vitest-environment jsdom
/**
 * The Workflow tabs behave like browser tabs (finding of 14 Dec 2026): a cross right of the name of each tab of a
 * Workflow node. It asks first (the shared `RemoveWorkflowConfirm`, under the tab) and never chooses the tab; „Löschen“
 * removes the Workflow and its tab, and the app stands in a Workflow that is still there, chosen as such for
 * „Eigenschaften“. A Workflow that may not go (the one authority `removeWorkflowNodeProblem`, or the graph's lock) has
 * a grey cross with the reason. Delete on a focused tab does what the cross does. On the first arrival at a project
 * whose bar shows Workflow tabs, one floating hint (`leiste.workflows`) explains them, once, and not while hints are off.
 */
import { GRAPH_LOCKED_REASON, useGraphLock, useStack, useStore } from '@lv-studio/app-state';
import { closeProject, loadExampleFiles } from '@lv-studio/gemeinsam/app';
import { closeHint, setHintsOn } from '@lv-studio/gemeinsam/controls';
import { select, selectionNow } from '@lv-studio/gemeinsam/dock';
import { removeWorkflowNodeProblem, WORKFLOW_NODE_ID } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FRAME_START, useFrame } from './design.js';
import { FrameLayout, resetWorkflowTabsHint } from './layout.js';
import { BEISPIEL_DATEIEN } from './lib/beispiele-daten.gen.js';
import { T, TOP_TABS_WORDS } from './strings.js';

const T_OUT = { timeout: 30000 };

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  useFrame.setState({ ...FRAME_START, theme: 'hell', stationsView: 'ablauf' });
  setHintsOn(true);
  resetWorkflowTabsHint();
});

afterEach(() => {
  act(() => closeHint());
  act(() => useGraphLock.setState({ locked: false }));
  cleanup();
  closeProject();
  select(null);
});

/** The fictional example Kita Lerchenbühl, loaded; it stands on the Workflow of its main LV. */
async function load(): Promise<void> {
  await act(async () => void (await loadExampleFiles('lerchenbuehl', BEISPIEL_DATEIEN)));
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
}

const nodeTabs = () => [
  ...document.querySelectorAll<HTMLElement>('[data-top-tabs-list] [data-top-tab][data-node]'),
];
const tabOf = (node: string) =>
  nodeTabs().find((t) => t.getAttribute('data-node') === node) ?? null;
const crossOf = (node: string) =>
  tabOf(node)?.querySelector<HTMLButtonElement>('[data-top-tab-close]') ?? null;
const sheet = () => document.querySelector<HTMLElement>('[data-frame-remove-workflow]');
const graph = () => useStore.getState().workflow;
const labelOf = (node: string) => graph().blocks.find((b) => b.id === node)?.label ?? node;
/** The Workflow nodes the authority lets go, and those it keeps (with its reason). */
const removable = () =>
  graph()
    .blocks.filter(
      (b) => b.definition === WORKFLOW_NODE_ID && removeWorkflowNodeProblem(graph(), b.id) === null,
    )
    .map((b) => b.id);
const kept = () =>
  graph()
    .blocks.filter(
      (b) => b.definition === WORKFLOW_NODE_ID && removeWorkflowNodeProblem(graph(), b.id) !== null,
    )
    .map((b) => b.id);

it('every tab of a Workflow node has a cross, as the authority says: grey with its reason for the only LV, grey for a locked graph', async () => {
  render(<FrameLayout />);
  await load();
  const tabs = nodeTabs();
  expect(tabs.length).toBeGreaterThan(1);
  for (const t of tabs) {
    const node = t.getAttribute('data-node') as string;
    const cross = crossOf(node) as HTMLButtonElement;
    expect(cross, node).not.toBeNull();
    // right of the name, no tab stop, named after the Workflow
    expect(t.lastElementChild).toBe(cross);
    expect(cross.tabIndex).toBe(-1);
    expect(cross.getAttribute('aria-label')).toBe(TOP_TABS_WORDS.close?.(labelOf(node)));
    const problem = removeWorkflowNodeProblem(graph(), node);
    expect(cross.disabled).toBe(problem !== null);
    expect(cross.title).toBe(problem ?? `Workflow „${labelOf(node)}“ löschen`);
  }
  // The Workflow with the only LV keeps its tab: the cross is grey, its reason is the authority's.
  const only = kept()[0];
  expect(only, 'the example has a Workflow with the only LV').toBeDefined();
  const grey = crossOf(only as string) as HTMLButtonElement;
  const why = removeWorkflowNodeProblem(graph(), only as string);
  expect(why).toMatch(/einzige LV/);
  expect(grey.disabled).toBe(true);
  expect(grey.title).toBe(why);
  expect(grey.getAttribute('aria-description')).toBe(why);
  // Pressed or asked by Delete: nothing opens, nothing goes, no hint.
  act(() => void fireEvent.click(grey));
  (tabOf(only as string) as HTMLElement).focus();
  act(() => void fireEvent.keyDown(tabOf(only as string) as HTMLElement, { key: 'Delete' }));
  expect(sheet()).toBeNull();
  expect(document.querySelector('[data-hint]')).toBeNull();
  expect(graph().blocks.some((b) => b.id === only)).toBe(true);
  // A tab without a Workflow node has none.
  for (const t of document.querySelectorAll('[data-top-tabs-list] [data-top-tab]:not([data-node])'))
    expect(t.querySelector('[data-top-tab-close]')).toBeNull();
  // The graph locked: every cross grey, with the lock's reason.
  act(() => useGraphLock.setState({ locked: true }));
  for (const t of nodeTabs()) {
    const cross = t.querySelector('[data-top-tab-close]') as HTMLButtonElement;
    expect(cross.disabled).toBe(true);
    expect(cross.title).toBe(GRAPH_LOCKED_REASON);
  }
}, 90000);

it('the cross asks first and does not choose the tab; „Behalten“ and Escape keep it; „Löschen“ removes the Workflow and its tab, the open one stays open', async () => {
  render(<FrameLayout />);
  await load();
  const open = useStack.getState().activeNode as string;
  const track = useStack.getState().activeTrack as string;
  const victim = removable().find((n) => n !== open);
  expect(victim, 'the example has a Workflow that may go beside the open one').toBeDefined();
  const node = victim as string;
  const label = labelOf(node);

  // The question, under the tab: its name; the tab is not chosen, the open Workflow stays open.
  act(() => void fireEvent.click(crossOf(node) as HTMLElement));
  expect(sheet()?.getAttribute('data-frame-remove-workflow')).toBe(node);
  expect(sheet()?.querySelector('[data-workflow-dialog="remove"]')?.textContent).toContain(
    `„${label}“`,
  );
  expect(useStack.getState().activeNode).toBe(open);
  expect(tabOf(node)?.getAttribute('aria-selected')).toBe('false');
  // „Behalten“: nothing goes.
  const keep = [...(sheet()?.querySelectorAll('button') ?? [])].find(
    (b) => !b.hasAttribute('data-workflow-remove-yes'),
  ) as HTMLElement;
  act(() => void fireEvent.click(keep));
  expect(sheet()).toBeNull();
  expect(tabOf(node)).not.toBeNull();
  // Escape keeps it too.
  act(() => void fireEvent.click(crossOf(node) as HTMLElement));
  expect(sheet()).not.toBeNull();
  act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
  expect(sheet()).toBeNull();
  expect(graph().blocks.some((b) => b.id === node)).toBe(true);

  // „Löschen“: the Workflow and its tab go; the open Workflow is open again, chosen as such, nothing dangles.
  act(() => void fireEvent.click(crossOf(node) as HTMLElement));
  await act(
    async () =>
      void fireEvent.click(sheet()?.querySelector('[data-workflow-remove-yes]') as HTMLElement),
  );
  expect(graph().blocks.some((b) => b.id === node)).toBe(false);
  await waitFor(() => expect(useStack.getState().activeNode).toBe(open), T_OUT);
  expect(sheet()).toBeNull();
  await waitFor(() => expect(tabOf(node)).toBeNull(), T_OUT);
  expect(tabOf(open)?.getAttribute('aria-selected')).toBe('true');
  await waitFor(
    () => expect(selectionNow()).toEqual({ kind: 'workflow', track, node: open }),
    T_OUT,
  );
  expect(useStore.getState().kitPath[0]).toBe(open);
  expect(useFrame.getState().missing).toBeNull();
  // The window „Workflow“ names the open one.
  const named = document.querySelector('[data-window="stationen"] [data-workflow-tab]');
  if (named) expect(named.getAttribute('data-workflow-tab')).toBe(open);
}, 90000);

it('Delete on the focused open tab asks the same; after „Löschen“ its neighbour opens and stands in „Eigenschaften“', async () => {
  render(<FrameLayout />);
  await load();
  const track = useStack.getState().activeTrack as string;
  const victim = removable().find((n) => n !== useStack.getState().activeNode);
  expect(victim, 'the example has a Workflow that may go beside the open one').toBeDefined();
  const node = victim as string;
  // Open it by its tab.
  await act(async () => void fireEvent.click(tabOf(node) as HTMLElement));
  await waitFor(() => expect(useStack.getState().activeNode).toBe(node), T_OUT);
  // Its neighbour: the next Workflow tab to the right, else to the left.
  const order = nodeTabs().map((t) => t.getAttribute('data-node') as string);
  const at = order.indexOf(node);
  const neighbour = order[at + 1] ?? order[at - 1];
  expect(neighbour).toBeDefined();

  const tab = tabOf(node) as HTMLElement;
  tab.focus();
  act(() => void fireEvent.keyDown(tab, { key: 'Delete' }));
  expect(sheet()?.getAttribute('data-frame-remove-workflow')).toBe(node);
  // The question takes the focus; its first button is „Löschen“.
  expect(sheet()?.contains(document.activeElement)).toBe(true);
  await act(
    async () =>
      void fireEvent.click(sheet()?.querySelector('[data-workflow-remove-yes]') as HTMLElement),
  );
  expect(graph().blocks.some((b) => b.id === node)).toBe(false);
  await waitFor(() => expect(useStack.getState().activeNode).toBe(neighbour), T_OUT);
  await waitFor(
    () => expect(selectionNow()).toEqual({ kind: 'workflow', track, node: neighbour }),
    T_OUT,
  );
  expect(useStore.getState().kitPath[0]).toBe(neighbour);
  expect(tabOf(node)).toBeNull();
  expect(tabOf(neighbour as string)?.getAttribute('aria-selected')).toBe('true');
  expect(useFrame.getState().missing).toBeNull();
}, 90000);

/** The row of tabs laid out (jsdom lays nothing out): a hint needs its place on screen. */
function layTabsOut(): () => void {
  const rect = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this.hasAttribute('data-top-tabs-list'))
      return {
        x: 120,
        y: 0,
        left: 120,
        top: 0,
        right: 620,
        bottom: 26,
        width: 500,
        height: 26,
        toJSON: () => ({}),
      } as DOMRect;
    return rect.call(this);
  };
  return () => {
    HTMLElement.prototype.getBoundingClientRect = rect;
  };
}

it('on the first arrival at a project with Workflow tabs one hint explains them, at the row of tabs, once', async () => {
  const undo = layTabsOut();
  try {
    render(<FrameLayout />);
    await load();
    await waitFor(
      () =>
        expect(document.querySelector('[data-hint]')?.getAttribute('data-hint')).toBe(
          'leiste.workflows',
        ),
      T_OUT,
    );
    expect(document.querySelector('[data-hint] [data-hint-text]')?.textContent).toBe(
      T.top.tabsHint,
    );
    // Once in this visit: the next project says nothing.
    act(() => closeHint());
    act(() => closeProject());
    await load();
    await act(async () => new Promise<void>((r) => setTimeout(r, 60)));
    expect(document.querySelector('[data-hint]')).toBeNull();
  } finally {
    undo();
  }
}, 90000);

it('while hints are off the tabs say nothing', async () => {
  const undo = layTabsOut();
  try {
    setHintsOn(false);
    render(<FrameLayout />);
    await load();
    await act(async () => new Promise<void>((r) => setTimeout(r, 60)));
    expect(document.querySelector('[data-hint]')).toBeNull();
  } finally {
    undo();
  }
}, 90000);
