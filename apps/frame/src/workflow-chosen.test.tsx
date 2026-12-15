// @vitest-environment jsdom
/**
 * A Workflow can be chosen as such (NE1.3, 09.12.2026): a click on its tab in the top bar, on its name
 * in the window „Workflow“ or on its name in the Fahrplan shows it in „Eigenschaften“, wherever the planner
 * is and whatever was chosen before; choosing a Baustein or a row of the LV replaces it as before. The one
 * authority is the selection module (`select({ kind: 'workflow' })`), no second flag.
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { closeProject, loadExampleFiles } from '@lv-studio/gemeinsam/app';
import { KIT_WINDOW_ID, PROPERTIES_WINDOW_ID, select, selectionNow } from '@lv-studio/gemeinsam/dock';
import { clickNode } from '@lv-studio/gemeinsam/node-check';
import { INPUT_NODE_ID, innerWorkflow, OUTPUT_NODE_ID, WORKFLOW_NODE_ID } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FRAME_START, useFrame } from './design.js';
import { FrameLayout } from './layout.js';
import { BEISPIEL_DATEIEN } from './lib/beispiele-daten.gen.js';

const T_OUT = { timeout: 30000 };

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  useFrame.setState({ ...FRAME_START, theme: 'hell', stationsView: 'ablauf' });
});

afterEach(() => {
  cleanup();
  closeProject();
  select(null);
});

const props = () => document.querySelector(`[data-window="${PROPERTIES_WINDOW_ID}"]`) as HTMLElement;
const shown = () => props().querySelector('[data-properties]')?.getAttribute('data-properties-kind');
const name = () => props().querySelector('[data-properties-name]')?.textContent;
const click = (el: Element | null) => act(() => void fireEvent.click(el as HTMLElement));

it('its tab, its row in „Workflow“ and its name in the Fahrplan show a Workflow in „Eigenschaften“; a Baustein or a row of the LV replaces it', async () => {
  render(<FrameLayout />);
  await act(async () => void (await loadExampleFiles('lerchenbuehl', BEISPIEL_DATEIEN)));
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
  const track = useStack.getState().stack?.tracks.find((t) => t.id === useStack.getState().activeTrack);
  if (!track) throw new Error('kein Workflow offen');
  // A row of the LV is chosen: „Eigenschaften“ shows the position.
  const position = useStore.getState().project?.positions[0]?.key as string;
  act(() => select({ kind: 'position', key: position }));
  await waitFor(() => expect(shown()).toBe('position'), T_OUT);

  // The open Workflow's tab in the top bar (one tab per Workflow node, NF1): that Workflow itself.
  const openNode = useStack.getState().activeNode as string;
  const openBlock = useStore.getState().workflow.blocks.find((b) => b.id === openNode);
  click(document.querySelector(`[data-top-tab][data-node="${openNode}"]`));
  await waitFor(() => expect(shown()).toBe('workflow'), T_OUT);
  expect(selectionNow()).toEqual({ kind: 'workflow', track: track.id, node: openNode });
  expect(name()).toBe(openBlock?.label ?? openNode);
  expect(props().querySelector('[data-properties-workflow="within"]')?.textContent).toContain(track.name);

  // A Baustein in the Baukasten replaces it.
  act(() => void fireEvent.click(document.querySelector(`[data-dock-toggle="${KIT_WINDOW_ID}"]`) as HTMLElement));
  await waitFor(() => expect(document.querySelector('[data-frame-kit] [data-bk-ebene] > [data-node]')).toBeTruthy(), T_OUT);
  const first = document.querySelector('[data-frame-kit] [data-bk-ebene] > [data-node]')?.getAttribute('data-node') as string;
  clickNode(first);
  await waitFor(() => expect(shown()).toBe('block'), T_OUT);

  // The open Workflow's name in the window „Workflow“: chosen as such, nothing opens (NF1).
  click(document.querySelector(`[data-window="stationen"] [data-workflow-tab="${openNode}"]`));
  await waitFor(() => expect(selectionNow()).toEqual({ kind: 'workflow', track: track.id, node: openNode }), T_OUT);
  expect(useStack.getState().activeNode).toBe(openNode);
  // The window lists no other Workflow: the tabs switch.
  expect(document.querySelectorAll('[data-window="stationen"] [data-workflow-tab]')).toHaveLength(1);

  // Another Workflow's tab: it opens, and that Workflow node, chosen as such, is what „Eigenschaften“ shows.
  const nodes = useStore.getState().workflow.blocks.filter((b) => b.definition === WORKFLOW_NODE_ID);
  const other = nodes.find((n) => n.id !== useStack.getState().activeNode) ?? nodes[0];
  if (!other) throw new Error('kein Workflow-Knoten');
  click(document.querySelector(`[data-top-tab][data-node="${other.id}"]`));
  await waitFor(() => expect(selectionNow()).toEqual({ kind: 'workflow', track: track.id, node: other.id }), T_OUT);
  expect(useStack.getState().activeNode).toBe(other.id);
  await waitFor(() => expect(shown()).toBe('workflow'), T_OUT);
  expect(props().querySelector('[data-properties-workflow-node]')?.getAttribute('data-properties-workflow-node')).toBe(other.id);
  expect(name()).toBe(other.label ?? other.id);
  expect(props().querySelector('[data-properties-workflow="within"]')?.textContent).toContain(track.name);
  const inner = innerWorkflow(other)?.blocks.filter((b) => b.definition !== INPUT_NODE_ID && b.definition !== OUTPUT_NODE_ID).length ?? 0;
  expect(props().querySelector('[data-properties-workflow="stations"]')?.textContent).toContain(String(inner));

  // A row of the LV replaces it.
  act(() => select({ kind: 'position', key: position }));
  await waitFor(() => expect(shown()).toBe('position'), T_OUT);

  // The Workflow's name in the row under the Fahrplan's head: the open Workflow, the one the Fahrplan shows (NE3).
  click(document.querySelector('[data-window="fahrplan"] [data-net-level-choose]'));
  await waitFor(() => expect(shown()).toBe('workflow'), T_OUT);
  expect(selectionNow()).toEqual({ kind: 'workflow', track: track.id, node: other.id });
  expect(name()).toBe(other.label ?? other.id);
}, 90000);

it('the LV-Erstellung is never called „Workflow“ (15 Dec 2026): nothing chosen shows the open tab; its line in the Projekt-Browser shows the LV-Erstellung of the VE', async () => {
  render(<FrameLayout />);
  await act(async () => void (await loadExampleFiles('lerchenbuehl', BEISPIEL_DATEIEN)));
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
  const stack = useStack.getState().stack;
  const track = stack?.tracks.find((t) => t.id === useStack.getState().activeTrack);
  if (!stack || !track) throw new Error('kein Workflow offen');
  const ve = stack.trades.find((g) => g.id === track.trade)?.name as string;

  // Nothing chosen: the open tab's Workflow node, as if chosen; it stands in the LV-Erstellung of its VE.
  act(() => select(null));
  const openNode = useStack.getState().activeNode as string;
  const openBlock = useStore.getState().workflow.blocks.find((b) => b.id === openNode);
  await waitFor(() => expect(props().querySelector('[data-properties-workflow-node]')?.getAttribute('data-properties-workflow-node')).toBe(openNode), T_OUT);
  expect(name()).toBe(openBlock?.label ?? openNode);
  expect(props().querySelector('[data-kit-type-kind]')?.textContent).toBe('Workflow');
  expect(props().querySelector('[data-properties-workflow="within"]')?.textContent).toBe(`${ve} · LV-Erstellung`);
  // The way to the table's Gliederung stays where nothing is chosen.
  expect(props().querySelector('[data-settings-table-link]')).not.toBeNull();

  // Its line in the Projekt-Browser: the LV-Erstellung itself — its kind and the VE's name, no „Workflow“, no field repeating them.
  act(() => void fireEvent.click(document.querySelector('[data-rail-item="projekt"]') as HTMLElement));
  await act(async () => void fireEvent.click(document.querySelector(`[data-browser-workflow="${track.id}"]`) as HTMLElement));
  await waitFor(() => expect(selectionNow()).toEqual({ kind: 'workflow', track: track.id, node: null }), T_OUT);
  const hull = () => props().querySelector('[data-properties][data-properties-lv-track]');
  await waitFor(() => expect(hull()).not.toBeNull(), T_OUT);
  expect(hull()?.querySelector('[data-kit-type-kind]')?.textContent).toBe('LV-Erstellung');
  expect(name()).toBe(ve);
  expect(hull()?.querySelector('[data-properties-head]')?.textContent).not.toContain('Workflow');
  expect(hull()?.querySelector('[data-properties-workflow="kind"]')).toBeNull();
  expect(hull()?.querySelector('[data-properties-workflow="lv"]')).toBeNull();
  const nodes = useStore.getState().workflow.blocks.filter((b) => b.definition === WORKFLOW_NODE_ID);
  expect(hull()?.querySelector('[data-properties-workflow="stations"]')?.textContent).toBe(String(nodes.length));
  const open = nodes.find((n) => n.id === useStack.getState().activeNode);
  expect(hull()?.querySelector('[data-properties-workflow="station"]')?.textContent).toBe(open?.label ?? open?.id);
  expect((hull()?.querySelector('[data-properties-workflow="phase"] select') as HTMLSelectElement | null)?.disabled).toBe(true);
  // It stays: the open tab is shown only while nothing is chosen.
  await new Promise((r) => setTimeout(r, 50));
  expect(selectionNow()).toEqual({ kind: 'workflow', track: track.id, node: null });

  // Nothing chosen and no tab open: the LV-Erstellung itself.
  act(() => {
    useStack.setState({ activeNode: null });
    select(null);
  });
  await waitFor(() => expect(hull()).not.toBeNull(), T_OUT);
  expect(name()).toBe(ve);
}, 90000);
