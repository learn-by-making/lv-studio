// @vitest-environment jsdom
/**
 * A click on a Baustein in the Baukasten moves nothing (NE1.1, 09.12.2026: „der Baukasten zittert“).
 *
 * Found in the running app (Kita Lerchenbühl, 1440×900): the first click put the row of what can be done
 * with the choice („1 ausgewählt … zusammenklappen … Seite öffnen“) above the plane, which pushed the
 * plane and every node 82 px down; the next click on the empty plane took it away again. The row then lay
 * over the foot of the plane; since 14 Dec 2026 it is gone: what can be done with chosen Bausteine is in
 * their right-click menu and in „Eigenschaften“. A hand that shakes while it clicks (less than `DRAG_START` px)
 * moves no node.
 *
 * jsdom draws no layout, so this test holds what decides the layout: every node's place, the plane's
 * size and everything drawn above the plane.
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { closeProject } from '@lv-studio/gemeinsam/app';
import { KIT_WINDOW_ID, select } from '@lv-studio/gemeinsam/dock';
import { workflowAtPath } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FRAME_START, useFrame } from './design.js';
import { FrameLayout } from './layout.js';

const T_OUT = { timeout: 30000 };

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
  useFrame.setState({ ...FRAME_START });
});

afterEach(() => {
  cleanup();
  closeProject();
  select(null);
});

const pause = () => act(() => new Promise<void>((r) => setTimeout(r, 60)));
const kit = () => document.querySelector('[data-frame-kit]') as HTMLElement;

/** What decides where the nodes stand: each node's place, the plane's size, and what is drawn above the plane. */
function layout(): string {
  const k = kit();
  const nodes = [...k.querySelectorAll<HTMLElement>('[data-bk-ebene] > [data-node]')].map((n) => `${n.getAttribute('data-node')} ${n.style.left} ${n.style.top}`);
  const plane = k.querySelector<HTMLElement>('[data-bk-ebene]');
  const graph = k.querySelector('[data-bk-graph]') as HTMLElement;
  const above: string[] = [];
  for (const child of graph.children) {
    if (child.hasAttribute('data-bk-graph-rahmen')) break;
    above.push(child.outerHTML);
  }
  return JSON.stringify({ nodes, plane: [plane?.style.width, plane?.style.height], above });
}

/** A press and a let go on node `id`, the pointer travelling `shake` px between them. */
function press(id: string, shake = 0, shift = false): void {
  const el = kit().querySelector(`[data-bk-ebene] > [data-node="${id}"]`) as HTMLElement;
  act(() => {
    fireEvent.pointerDown(el, { clientX: 50, clientY: 50, button: 0, shiftKey: shift });
    if (shake) window.dispatchEvent(new MouseEvent('pointermove', { clientX: 50 + shake, clientY: 50 + shake / 2 }));
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 50 + shake, clientY: 50 + shake / 2 }));
  });
}

it('a click on a Baustein never moves a node and never changes the plane: not the first, not the next, not with a shaking hand or Shift', async () => {
  render(<FrameLayout search="?beispiel=lerchenbuehl" />);
  await waitFor(() => expect(useStack.getState().activeTrack).toContain('lv-erstellung'), T_OUT);
  act(() => void fireEvent.click(document.querySelector(`[data-dock-toggle="${KIT_WINDOW_ID}"]`) as HTMLElement));
  await pause();
  await waitFor(() => expect(kit()?.querySelector('[data-bk-ebene] > [data-node]')).toBeTruthy(), T_OUT);
  await pause();
  const ids = workflowAtPath(useStore.getState().workflow, useStore.getState().kitPath).blocks.map((b) => b.id);
  expect(ids.length).toBeGreaterThan(2);
  const saved = JSON.stringify(workflowAtPath(useStore.getState().workflow, useStore.getState().kitPath).positions ?? {});
  const before = layout();
  for (const id of ids) {
    press(id);
    await pause();
    expect(layout(), `Klick auf ${id}`).toBe(before);
    // No row of the choice (14 Dec 2026): it is all in „Eigenschaften“ and the menu.
    expect(kit().querySelector('[data-auswahl]'), id).toBeNull();
  }
  // A hand that shakes a little: still a click, nothing moves and nothing is saved.
  press(ids[0] as string, 4);
  await pause();
  expect(layout()).toBe(before);
  // Shift picks a second one: two chosen (both marked), no row, and nothing moves.
  press(ids[1] as string, 0, true);
  await pause();
  expect(kit().querySelectorAll('[data-bk-ebene] > [data-node][data-gewaehlt]')).toHaveLength(2);
  expect(kit().querySelector('[data-auswahl]')).toBeNull();
  expect(layout()).toBe(before);
  // A click on the empty plane clears the choice, and nothing moves either.
  act(() => void fireEvent.click(kit().querySelector('[data-bk-flaeche]') as HTMLElement));
  await pause();
  expect(kit().querySelector('[data-bk-ebene] > [data-node][data-gewaehlt]')).toBeNull();
  expect(layout()).toBe(before);
  expect(JSON.stringify(workflowAtPath(useStore.getState().workflow, useStore.getState().kitPath).positions ?? {})).toBe(saved);
  // A pull beyond the threshold still moves the node and saves where it stands.
  press(ids[0] as string, 40);
  await pause();
  expect(workflowAtPath(useStore.getState().workflow, useStore.getState().kitPath).positions?.[ids[0] as string]).toBeTruthy();
}, 90000);
