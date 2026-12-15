// @vitest-environment jsdom
/**
 * The shared Baukasten graph inside the frame's Baukasten window, with the flat demo the
 * shared node check is written for. A file of its own: the Lindenhof tests in functions.test.tsx
 * leave engine state behind that changes what an unwired block reports.
 *
 * Package A: in the frame a node clicked is selected for „Eigenschaften“ — the one place for its
 * settings, which opens when it is closed — and the parameter window does not open over the graph.
 * What that window offered is in „Eigenschaften“: settings with their lock ticks, the general part
 * (block, family, ports, „Löschen“), help and state. So the shared `checkNode` (which
 * drives the parameter window of Tabelle, Klassisch and Explorer) is not the check here; this file
 * walks the same points through „Eigenschaften“.
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { closeProject } from '@lv-studio/gemeinsam/app';
import { KIT_WINDOW_ID, PROPERTIES_WINDOW_ID, selectionNow, TRANSIT_WINDOW_ID } from '@lv-studio/gemeinsam/dock';
import { clickNode } from '@lv-studio/gemeinsam/node-check';
import { addBlock, blockById, changeWorkflowAtPath, ROLE_NAME, roleOf, shippedBlock, workflowAtPath } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { setHintsOn } from '@lv-studio/gemeinsam/controls';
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
const click = (el: Element | null | undefined) => act(() => void fireEvent.click(el as HTMLElement));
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
  await waitFor(() => expect(document.querySelector<HTMLElement>("[data-frame-kit]")?.querySelector('[data-node]')).toBeTruthy(), T_OUT);
}

const level = () => workflowAtPath(useStore.getState().workflow, useStore.getState().kitPath);

it('a node clicked in the Baukasten is shown in „Eigenschaften“ (which opens), never in a parameter window over the graph', async () => {
  await flatDemo();
  // „Eigenschaften“ closed first: the click opens it.
  toggle(PROPERTIES_WINDOW_ID);
  expect(win(PROPERTIES_WINDOW_ID)).toBeNull();
  const room = level().blocks.find((b) => b.definition === 'liste')?.id;
  if (!room) throw new Error('keine Liste im Workflow');
  clickNode(room);
  await pause();
  expect(document.querySelector('[data-knoten-parameter]')).toBeNull();
  const props = win(PROPERTIES_WINDOW_ID);
  expect(props).toBeTruthy();
  expect(props?.querySelector('[data-properties-kind="block"]')).toBeTruthy();
  expect(props?.querySelector('[data-properties-name]')?.textContent).toBe(blockById('liste')?.name);
  // The node stays marked in the graph.
  expect(document.querySelector(`[data-node="${room}"]`)?.hasAttribute('data-gewaehlt')).toBe(true);
  // Tabs Baustein · Zustand · Eingänge · Ausgang (the design's); the first shows the block itself.
  const tab = (t: string) => click(props?.querySelector(`[data-properties-tab="${t}"]`));
  expect([...(props?.querySelectorAll('[data-properties-tab]') ?? [])].map((t) => t.textContent)).toEqual(['Baustein', 'Zustand', 'Eingänge', 'Ausgang']);
  tab('baustein');
  // No Kürzel outside the Baukasten (07.12.2026): the family by its name, no „LST“, no „LIS“.
  expect(props?.querySelector('[data-properties-block="code"]')).toBeNull();
  expect(props?.querySelector('[data-properties-block="family"]')?.textContent).toBe('Listen');
  // What the parameter window had: the Baukasten's view of the settings (file button, lock ticks), …
  const settings = props?.querySelector('[data-properties-settings]');
  expect(settings?.getAttribute('data-properties-view')).toBe('kit');
  expect(settings?.querySelector('[data-kp-datei-laden="liste"]')).toBeTruthy();
  expect(settings?.querySelectorAll('[data-setting-lock-toggle]').length).toBeGreaterThan(0);
  // … the block itself and „Löschen“ …
  expect(props?.querySelector('[data-properties-block="block"]')?.textContent).toBe(blockById('liste')?.name);
  const general = props?.querySelector('[data-properties-general]');
  expect(general?.querySelector('[data-kp-angaben]')).toBeNull();
  expect(general?.querySelector(`[data-kp-entfernen="${room}"]`)).toBeTruthy();
  // … what the block does; its state under „Zustand“, its ports under „Eingänge“ and „Ausgang“.
  const description = blockById('liste')?.description ?? '';
  expect(props?.querySelector('[data-properties-help]')?.textContent).toContain(description.slice(0, 30));
  tab('zustand');
  expect(props?.querySelector('[data-properties-state-info] [data-kp-info-text]')).toBeTruthy();
  tab('ausgang');
  expect(props?.querySelector('[data-properties-port="out:list"]')?.textContent).not.toBe('nicht verbunden');
  tab('eingaenge');
  expect(props?.querySelector('[data-properties-panel="eingaenge"]')?.textContent).toBeTruthy();
  // No way to a table's Gliederung: a Liste has none; the LV has (`stationPage` is the LV grid).
  expect(props?.querySelector('[data-properties-outline-link]')).toBeNull();
  tab('baustein');
}, 90000);

it('the tab „Baustein“ explains the block with its help (short, the long text folded below) only while the switch „Hinweise“ is on (NB5.1, NF8a)', async () => {
  await flatDemo();
  const room = level().blocks.find((b) => b.definition === 'liste')?.id;
  if (!room) throw new Error('keine Liste im Workflow');
  clickNode(room);
  await pause();
  const props = win(PROPERTIES_WINDOW_ID);
  click(props?.querySelector('[data-properties-tab="baustein"]'));
  const help = shippedBlock('liste')?.help;
  if (!help) throw new Error('Liste ohne Hilfe');
  const explanation = () => props?.querySelector('[data-properties-explanation]');
  expect(explanation()?.querySelector('[data-properties-explanation-short]')?.textContent).toBe(help.short);
  const long = explanation()?.querySelector('details[data-properties-explanation-long]') as HTMLDetailsElement | null;
  expect(long?.open).toBe(false);
  expect(long?.querySelector('summary')?.textContent).toBe('Mehr dazu');
  expect(long?.textContent).toContain(help.long);
  // The switch „Hinweise“ off (Einstellungen → Darstellung, ☰ → „Hinweise zeigen“): the help goes, the description stays.
  act(() => setHintsOn(false));
  expect(explanation()).toBeNull();
  expect(props?.querySelector('[data-properties-help]')?.textContent).toContain((blockById('liste')?.description ?? '').slice(0, 30));
  act(() => setHintsOn(true));
  expect(explanation()).toBeTruthy();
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
  click(props?.querySelector('[data-properties-tab="zustand"]'));
  expect(props?.querySelector('[data-properties-state-info] [data-kp-fehler]')?.textContent).toMatch(/nicht verbunden/i);
  click(props?.querySelector('[data-properties-tab="baustein"]'));
  // „Löschen“ from „Eigenschaften“ takes it out.
  act(() => void fireEvent.click(props?.querySelector(`[data-kp-entfernen="${fresh}"]`) as HTMLElement));
  await waitFor(() => expect(level().blocks.some((b) => b.id === fresh)).toBe(false), T_OUT);
}, 90000);

it('ports and wires carry the family of their kind (`data-fam`), a port names itself on hover, the node its family', async () => {
  await flatDemo();
  const graph = document.querySelector<HTMLElement>("[data-frame-kit]") as HTMLElement;
  const room = level().blocks.find((b) => b.definition === 'liste')?.id;
  const out = graph.querySelector(`[data-port-out="${room}"][data-kind="list"]`) as HTMLElement;
  expect(out.getAttribute('data-fam')).toBe('LIS');
  expect(out.getAttribute('title')).toBe('Liste');
  expect(graph.querySelector(`[data-node="${room}"]`)?.getAttribute('data-bk-family')).toBe('LIS');
  // Every drawn wire has one family, the family of the kind it carries.
  await waitFor(() => expect(graph.querySelectorAll('svg path[data-kabel]').length).toBeGreaterThan(0), T_OUT);
  for (const p of graph.querySelectorAll('svg path[data-kabel]')) expect(p.getAttribute('data-fam')).toMatch(/^[A-Z]{2,3}$/);
}, 90000);

it('a Baustein carries its Art (roleOf) in the Baukasten and in the Fahrplan; no old group is left', async () => {
  await flatDemo();
  const blocks = level().blocks;
  expect(blocks.length).toBeGreaterThan(0);
  for (const b of blocks) expect(document.querySelector(`[data-node="${b.id}"]`)?.hasAttribute('data-group')).toBe(false);
  // The sign in a node's head is its Art (NB5.2), every node has one, IN and OUT the Strukturbaustein's; named by the Art's word.
  for (const b of level().blocks) {
    const sign = document.querySelector(`[data-node="${b.id}"] [data-kn-kopf] [data-art-sign]`);
    expect(sign?.getAttribute('data-art-sign'), b.definition).toBe(roleOf(b.definition));
    expect(sign?.getAttribute('aria-label')).toBe(ROLE_NAME[roleOf(b.definition) ?? 'uebersetzer']);
  }
  // „Eigenschaften“ says the Art in words: a sign is never its only carrier.
  const room = level().blocks.find((b) => b.definition === 'liste')?.id;
  if (!room) throw new Error('keine Liste im Workflow');
  clickNode(room);
  await pause();
  click(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-properties-tab="baustein"]'));
  expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-properties-block="kind"]')?.textContent).toBe('Übersetzer');
  // The frame's Fahrplan (NE3): the Baukasten's level, every node a stop with the sign of its block's Art.
  if (!win(TRANSIT_WINDOW_ID)) toggle(TRANSIT_WINDOW_ID);
  await pause();
  const map = win(TRANSIT_WINDOW_ID);
  await waitFor(() => expect(map?.querySelector('[data-net] [data-stop]')).toBeTruthy(), T_OUT);
  expect([...(map?.querySelectorAll('[data-stop]') ?? [])].map((s) => s.getAttribute('data-stop')).sort()).toEqual(blocks.map((b) => b.id).sort());
  for (const b of blocks) expect(map?.querySelector(`[data-stop="${b.id}"]`)?.getAttribute('data-stop-art')).toBe(roleOf(b.definition) ?? 'uebersetzer');
}, 90000);

it('a Baustein with a table (the LV) leads from its properties to the table’s Gliederung in „Eigenschaften“', async () => {
  await flatDemo();
  const lv = level().blocks.find((b) => b.definition === 'lv')?.id;
  if (!lv) throw new Error('kein LV im Workflow');
  clickNode(lv);
  await pause();
  const props = win(PROPERTIES_WINDOW_ID);
  click(props?.querySelector('[data-properties-tab="baustein"]'));
  const link = props?.querySelector('[data-properties-outline-link]');
  expect(link).toBeTruthy();
  click(link);
  await pause();
  expect(selectionNow()).toEqual({ kind: 'table' });
  expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-properties-kind="table"] [data-properties-panel="gliederung"]')).toBeTruthy();
}, 90000);
