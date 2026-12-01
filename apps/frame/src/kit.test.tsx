// @vitest-environment jsdom
/**
 * The shared Baukasten graph inside the frame's Baukasten window, with the flat demo the
 * shared node check is written for. A file of its own: the Lindenhof tests in functions.test.tsx
 * leave engine state behind that changes what an unwired block reports.
 *
 * Package A: in the frame a node clicked is selected for „Eigenschaften“ — the one place for its
 * settings, which opens when it is closed — and the parameter window does not open over the graph.
 * What that window offered is in „Eigenschaften“: settings with their lock ticks, the general part
 * (block, family, ports, „Aus dem Workflow nehmen“), help and state. So the shared `checkNode` (which
 * drives the parameter window of Tabelle, Klassisch and Explorer) is not the check here; this file
 * walks the same points through „Eigenschaften“.
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { closeProject, KIT_WINDOW_ID, PROPERTIES_WINDOW_ID, TRANSIT_WINDOW_ID } from '@lv-studio/gemeinsam';
import { clickNode } from '@lv-studio/gemeinsam/node-check';
import { addBlock, blockById, changeWorkflowAtPath, stationGroupOf, workflowAtPath } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FRAME_START, useFrame } from './design.js';
import { FrameLayout } from './layout.js';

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

async function flatDemo() {
  // The flat demo (one graph with the room list), the shape the shared node check is written for.
  render(<FrameLayout search="?demo=1" />);
  await waitFor(() => expect(useStack.getState().activeTrack).toContain('lv-erstellung'), T_OUT);
  // The level the Baukasten shows: the top of the flat graph (an earlier test may have left it inside a node).
  act(() => useStore.getState().kitJump([]));
  toggle(KIT_WINDOW_ID);
  await pause();
  await waitFor(() => expect(win(KIT_WINDOW_ID)?.querySelector('[data-node]')).toBeTruthy(), T_OUT);
}

const level = () => workflowAtPath(useStore.getState().workflow, useStore.getState().kitPath);

it('a node clicked in the Baukasten is shown in „Eigenschaften“ (which opens), never in a parameter window over the graph', async () => {
  await flatDemo();
  // „Eigenschaften“ closed first: the click opens it.
  toggle(PROPERTIES_WINDOW_ID);
  expect(win(PROPERTIES_WINDOW_ID)).toBeNull();
  const room = level().blocks.find((b) => b.definition === 'raumliste')?.id;
  if (!room) throw new Error('keine Raumliste im Workflow');
  clickNode(room);
  await pause();
  expect(document.querySelector('[data-knoten-parameter]')).toBeNull();
  const props = win(PROPERTIES_WINDOW_ID);
  expect(props).toBeTruthy();
  expect(props?.querySelector('[data-properties-kind="block"]')).toBeTruthy();
  expect(props?.querySelector('[data-properties-name]')?.textContent).toBe(blockById('raumliste')?.name);
  // The node stays marked in the graph.
  expect(document.querySelector(`[data-node="${room}"]`)?.hasAttribute('data-gewaehlt')).toBe(true);
  // What the parameter window had: the Baukasten's view of the settings (file button, lock ticks), …
  const settings = props?.querySelector('[data-properties-settings]');
  expect(settings?.getAttribute('data-properties-view')).toBe('kit');
  expect(settings?.querySelector('[data-kp-datei-laden="raumliste"]')).toBeTruthy();
  expect(settings?.querySelectorAll('[data-setting-lock-toggle]').length).toBeGreaterThan(0);
  // … the general part: block, family, ports, „Aus dem Workflow nehmen“ …
  const general = props?.querySelector('[data-properties-general]');
  expect(general?.querySelector('[data-kp-angaben]')?.textContent).toContain(blockById('raumliste')?.name ?? '?');
  expect(general?.querySelector(`[data-kp-entfernen="${room}"]`)).toBeTruthy();
  // … what the block does, and its state.
  const description = blockById('raumliste')?.description ?? '';
  expect(props?.querySelector('[data-properties-help]')?.textContent).toContain(description.slice(0, 30));
  expect(props?.querySelector('[data-properties-state-info] [data-kp-info-text]')).toBeTruthy();
}, 90000);

it('⊗ on a node without its input: the sign in words, and a click shows the node’s error in „Eigenschaften“', async () => {
  await flatDemo();
  let fresh = '';
  act(() => {
    const s = useStore.getState();
    const wf = changeWorkflowAtPath(s.workflow, s.kitPath, (w) => {
      const r = addBlock(w, 'mengencheck');
      fresh = r.instance.id;
      return r.workflow;
    });
    useStore.setState({ workflow: wf });
  });
  await pause();
  const x = document.querySelector(`[data-node="${fresh}"] [data-knoten-zeichen="fehler"]`) as HTMLElement | null;
  expect(x?.textContent).toBe('⊗');
  expect(x?.getAttribute('aria-label')).toMatch(/fehlt/i);
  act(() => void fireEvent.click(x as HTMLElement));
  await pause();
  expect(document.querySelector('[data-knoten-parameter]')).toBeNull();
  const props = win(PROPERTIES_WINDOW_ID);
  expect(props?.querySelector('[data-properties-state-info] [data-kp-fehler]')?.textContent).toMatch(/nicht verbunden/i);
  // „Aus dem Workflow nehmen“ from „Eigenschaften“ takes it out.
  act(() => void fireEvent.click(props?.querySelector(`[data-kp-entfernen="${fresh}"]`) as HTMLElement));
  await waitFor(() => expect(level().blocks.some((b) => b.id === fresh)).toBe(false), T_OUT);
}, 90000);

it('ports and wires carry the family of their kind (`data-fam`), a port names itself on hover, the node its family', async () => {
  await flatDemo();
  const graph = win(KIT_WINDOW_ID) as HTMLElement;
  const room = level().blocks.find((b) => b.definition === 'raumliste')?.id;
  const out = graph.querySelector(`[data-port-out="${room}"][data-kind="rooms"]`) as HTMLElement;
  expect(out.getAttribute('data-fam')).toBe('ELM');
  expect(out.getAttribute('title')).toBe('Räume');
  expect(graph.querySelector(`[data-node="${room}"]`)?.getAttribute('data-bk-family')).toBe('ELM');
  // Every drawn wire has one family, the family of the kind it carries.
  await waitFor(() => expect(graph.querySelectorAll('svg path[data-kabel]').length).toBeGreaterThan(0), T_OUT);
  for (const p of graph.querySelectorAll('svg path[data-kabel]')) expect(p.getAttribute('data-fam')).toMatch(/^[A-Z]{2,3}$/);
}, 90000);

it('a Baustein carries its group (input, data, work, output) in the Baukasten and in the Fahrplan (its shape there)', async () => {
  await flatDemo();
  const blocks = level().blocks.filter((b) => stationGroupOf(b.definition) !== null);
  expect(blocks.length).toBeGreaterThan(0);
  for (const b of blocks) expect(document.querySelector(`[data-node="${b.id}"]`)?.getAttribute('data-group')).toBe(stationGroupOf(b.definition));
  // Eingang and Ausgang are not Bausteine of a group.
  const plug = level().blocks.find((b) => stationGroupOf(b.definition) === null);
  if (plug) expect(document.querySelector(`[data-node="${plug.id}"]`)?.hasAttribute('data-group')).toBe(false);
  // The frame's Fahrplan (after „Netz fein“): lines with their letters, stops in the shape of their group.
  if (!win(TRANSIT_WINDOW_ID)) toggle(TRANSIT_WINDOW_ID);
  await pause();
  const map = win(TRANSIT_WINDOW_ID);
  await waitFor(() => expect(map?.querySelector('[data-net] [data-plaque][data-line]')).toBeTruthy(), T_OUT);
  for (const b of blocks.filter((x) => x.definition !== 'lv')) {
    const stop = map?.querySelector(`[data-stop$="/${b.id}"], [data-stop="${b.id}"]`);
    if (stop) expect(stop.getAttribute('data-stop-kind')).toBe(stationGroupOf(b.definition));
  }
  expect(map?.querySelector('[data-stop-kind="kapsel"]')).toBeTruthy();
}, 90000);
