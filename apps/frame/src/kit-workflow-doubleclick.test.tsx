// @vitest-environment jsdom
/**
 * A double-click on a Workflow node on the top level of the LV-Erstellung
 * in the Baukasten opens that Workflow, as its tab does, and „Eigenschaften“ never says „Dieser
 * Baustein ist im offenen Workflow nicht zu finden.“ The trap: the first click of the double-click
 * chooses the node for „Eigenschaften“, the double-click steps into it, and the node chosen is then
 * not on the level shown.
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { closeProject, loadExampleFiles } from '@lv-studio/gemeinsam/app';
import { KIT_WINDOW_ID, PROPERTIES_WINDOW_ID } from '@lv-studio/gemeinsam/dock';
import { clickNode } from '@lv-studio/gemeinsam/node-check';
import { WORKFLOW_NODE_ID, workflowAtPath } from '@lv-studio/workflow';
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
  useFrame.setState({ ...FRAME_START });
});

afterEach(() => {
  cleanup();
  closeProject();
});

const toggle = (id: string) => act(() => void fireEvent.click(document.querySelector(`[data-dock-toggle="${id}"]`) as HTMLElement));
const win = (id: string) => document.querySelector(`[data-window="${id}"]`) as HTMLElement | null;
const pause = () => act(() => new Promise<void>((r) => setTimeout(r, 60)));

it('a double-click on a Workflow node opens that Workflow, without „nicht zu finden“ in „Eigenschaften“', async () => {
  render(<FrameLayout />);
  await act(async () => void (await loadExampleFiles('lindenhof', BEISPIEL_DATEIEN)));
  await waitFor(() => expect(useStack.getState().activeTrack).toContain('lv-erstellung'), T_OUT);
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
  // The Baukasten on the top level of the LV-Erstellung: the Workflow nodes.
  act(() => useStore.getState().kitJump([]));
  toggle(KIT_WINDOW_ID);
  if (!win(PROPERTIES_WINDOW_ID)) toggle(PROPERTIES_WINDOW_ID);
  await pause();
  const top = workflowAtPath(useStore.getState().workflow, []);
  const before = useStack.getState().activeNode;
  // A Workflow node other than the open one, so opening it shows.
  const node = top.blocks.find((b) => b.definition === WORKFLOW_NODE_ID && b.id !== before)?.id;
  if (!node) throw new Error('kein zweiter Workflow-Knoten in Lindenhof');
  await waitFor(() => expect(document.querySelector<HTMLElement>("[data-frame-kit]")?.querySelector(`[data-node="${node}"]`)).toBeTruthy(), T_OUT);
  // A double-click is two clicks first: the node is chosen, then opened.
  clickNode(node);
  await pause();
  act(() => void fireEvent.doubleClick(document.querySelector<HTMLElement>("[data-frame-kit]")?.querySelector(`[data-node="${node}"]`) as HTMLElement));
  await pause();
  await waitFor(() => expect(useStack.getState().activeNode).toBe(node), T_OUT);
  expect(useStore.getState().kitPath).toEqual([node]);
  expect(win(PROPERTIES_WINDOW_ID)?.textContent).not.toContain('nicht zu finden');
}, 90000);
