// @vitest-environment jsdom
/**
 * NF2 (13 Dec 2026): the Baukasten is a window again. Its sign in the top bar opens it filling the middle, as
 * it stood there before; it docks at the top or the bottom and floats like the Fahrplan, and a double-click on its
 * head or Escape changes Vollbild. Fahrplan and Baukasten have no signs at the top right of their heads; the
 * commands „Fahrplan: …“ and „Baukasten: …“ place them. A click on a Baustein shows it in „Eigenschaften“, a
 * double-click opens its page, and the page's head offers „zurück zum Baukasten“ (D5).
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { closeProject, loadExampleFiles } from '@lv-studio/gemeinsam/app';
import { KIT_WINDOW_ID, PROPERTIES_WINDOW_ID, selectionNow, TRANSIT_WINDOW_ID } from '@lv-studio/gemeinsam/dock';
import { clickNode } from '@lv-studio/gemeinsam/node-check';
import { WORKFLOW_NODE_ID, workflowAtPath } from '@lv-studio/workflow';
import { act, cleanup, createEvent, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FRAME_START, useFrame } from './design.js';
import { FRAME_DOCK, FrameLayout, paletteCommands } from './layout.js';
import { BEISPIEL_DATEIEN } from './lib/beispiele-daten.gen.js';
import { T } from './strings.js';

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

const toggle = (id: string) => act(() => void fireEvent.click(document.querySelector(`[data-dock-top] [data-dock-toggle="${id}"]`) as HTMLElement));
const win = (id: string) => document.querySelector(`[data-window="${id}"]`) as HTMLElement | null;
const zoneOf = (id: string) => win(id)?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone') ?? null;
const large = (id: string) => win(id)?.closest('[data-dock-large-slot]') !== null && win(id) !== null;
const pause = () => act(() => new Promise<void>((r) => setTimeout(r, 60)));
const run = (id: string) => act(() => void paletteCommands().find((c) => c.id === id)?.run(''));

async function lindenhof() {
  render(<FrameLayout />);
  await act(async () => void (await loadExampleFiles('lindenhof', BEISPIEL_DATEIEN)));
  await waitFor(() => expect(useStack.getState().activeTrack).toContain('lv-erstellung'), T_OUT);
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
}

it('the sign opens the Baukasten filling the middle; Escape docks it at the top; closed docked it opens docked, closed large it opens large', async () => {
  await lindenhof();
  expect(win(KIT_WINDOW_ID)).toBeNull();
  toggle(KIT_WINDOW_ID);
  await waitFor(() => expect(win(KIT_WINDOW_ID)?.querySelector('[data-frame-kit] [data-bk-graph]')).toBeTruthy(), T_OUT);
  expect(large(KIT_WINDOW_ID)).toBe(true);
  expect(useFrame.getState().kitLarge).toBe(true);
  expect(document.querySelector(`[data-dock-top] [data-dock-toggle="${KIT_WINDOW_ID}"]`)?.getAttribute('aria-pressed')).toBe('true');
  // The middle's work lies under it, and „Gliederung“ says the Baukasten has none.
  expect(document.querySelector('[data-frame-outline-none]')?.textContent).toBe(T.outline.none);
  act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
  await pause();
  expect(zoneOf(KIT_WINDOW_ID)).toBe('top');
  expect(useFrame.getState().kitLarge).toBe(false);
  toggle(KIT_WINDOW_ID);
  expect(win(KIT_WINDOW_ID)).toBeNull();
  toggle(KIT_WINDOW_ID);
  expect(zoneOf(KIT_WINDOW_ID)).toBe('top');
  // A double-click on its head: Vollbild; the same again: back at the top.
  act(() => void fireEvent.doubleClick(win(KIT_WINDOW_ID)?.querySelector('[data-window-bar]') as HTMLElement));
  expect(large(KIT_WINDOW_ID)).toBe(true);
  toggle(KIT_WINDOW_ID);
  toggle(KIT_WINDOW_ID);
  expect(large(KIT_WINDOW_ID)).toBe(true);
}, 90000);

it('Fahrplan and Baukasten carry unten · oben · schwebend · Vollbild · × in their heads (14 Dec 2026), no ⧉ and no lock; the Fahrplan keeps „Legende“ and „Einpassen“', async () => {
  await lindenhof();
  toggle(KIT_WINDOW_ID);
  await waitFor(() => expect(win(KIT_WINDOW_ID)).toBeTruthy(), T_OUT);
  for (const id of [TRANSIT_WINDOW_ID, KIT_WINDOW_ID]) {
    const head = win(id)?.querySelector('[data-window-bar]') as HTMLElement;
    const kinds = [...head.querySelectorAll('[data-window-buttons] button')].map(
      (b) => b.getAttribute('data-dock-to') ?? (b.hasAttribute('data-dock-large') ? 'large' : b.hasAttribute('data-window-popout') ? 'popout' : b.hasAttribute('data-window-close') ? 'close' : 'other'),
    );
    expect(kinds, id).toEqual(['bottom', 'top', 'float', 'large', 'close']);
    for (const sel of ['[data-window-popout]', '[data-dock-lock]']) expect(head.querySelector(sel), `${id} ${sel}`).toBeNull();
  }
  // The Baukasten opened filling the middle: its Vollbild is pressed, no place sign is.
  expect(win(KIT_WINDOW_ID)?.querySelector('[data-dock-large]')?.getAttribute('aria-pressed')).toBe('true');
  expect(win(TRANSIT_WINDOW_ID)?.querySelector('[data-dock-to="bottom"]')?.getAttribute('aria-pressed')).toBe('true');
  expect(win(TRANSIT_WINDOW_ID)?.querySelector('[data-window-tools] [data-frame-legend-button]')).toBeTruthy();
  expect(win(TRANSIT_WINDOW_ID)?.querySelector('[data-window-tools] [data-frame-fit-button]')).toBeTruthy();
  // The other windows keep theirs, ⧉ included.
  expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-window-buttons] [data-window-close]')).toBeTruthy();
  expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-window-buttons] [data-window-popout]')).toBeTruthy();
  // × closes the Fahrplan as its switch does; the switch opens it again where it was.
  act(() => void fireEvent.click(win(TRANSIT_WINDOW_ID)?.querySelector('[data-window-close]') as HTMLElement));
  expect(win(TRANSIT_WINDOW_ID)).toBeNull();
  toggle(TRANSIT_WINDOW_ID);
  expect(zoneOf(TRANSIT_WINDOW_ID)).toBe('bottom');
  // Both may stand at the top, the bottom or float, and be large.
  for (const id of [TRANSIT_WINDOW_ID, KIT_WINDOW_ID]) {
    const spec = FRAME_DOCK.windows.find((w) => w.id === id);
    expect(spec?.places, id).toEqual(['top', 'bottom', 'float']);
    expect(spec?.canBeLarge, id).toBe(true);
    expect(spec?.noPopOut, id).toBe(true);
  }
}, 90000);

it('the commands place them: „Fahrplan: oben andocken“ … „Baukasten: Vollbild“', async () => {
  await lindenhof();
  const names = paletteCommands().map((c) => c.id);
  for (const id of ['fahrplan-oben', 'fahrplan-unten', 'fahrplan-schwebend', 'fahrplan-vollbild', 'baukasten-oben', 'baukasten-unten', 'baukasten-schwebend', 'baukasten-vollbild'])
    expect(names, id).toContain(id);
  run('fahrplan-oben');
  expect(zoneOf(TRANSIT_WINDOW_ID)).toBe('top');
  run('fahrplan-schwebend');
  expect(win(TRANSIT_WINDOW_ID)?.closest('[data-dock-in="float"]')).toBeTruthy();
  run('fahrplan-vollbild');
  expect(large(TRANSIT_WINDOW_ID)).toBe(true);
  run('fahrplan-unten');
  expect(zoneOf(TRANSIT_WINDOW_ID)).toBe('bottom');
  // The Baukasten closed: a command opens it where it says.
  expect(win(KIT_WINDOW_ID)).toBeNull();
  run('baukasten-unten');
  expect(zoneOf(KIT_WINDOW_ID)).toBe('bottom');
  run('baukasten-vollbild');
  expect(large(KIT_WINDOW_ID)).toBe(true);
  run('baukasten-oben');
  expect(zoneOf(KIT_WINDOW_ID)).toBe('top');
  run('baukasten-schwebend');
  expect(win(KIT_WINDOW_ID)?.closest('[data-dock-in="float"]')).toBeTruthy();
}, 90000);

it('a click on a Baustein shows it in „Eigenschaften“; a double-click opens its page with „zurück zum Baukasten“, which brings the Baukasten back (D5)', async () => {
  await lindenhof();
  toggle(KIT_WINDOW_ID);
  await waitFor(() => expect(win(KIT_WINDOW_ID)?.querySelector('[data-bk-ebene] [data-node]')).toBeTruthy(), T_OUT);
  const level = workflowAtPath(useStore.getState().workflow, useStore.getState().kitPath);
  const lvz = level.blocks.find((b) => b.definition === 'lv')?.id;
  if (!lvz) throw new Error('kein LV im offenen Workflow');
  clickNode(lvz);
  await pause();
  expect(selectionNow()).toMatchObject({ kind: 'block', id: lvz });
  expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-properties-kind="block"]')).toBeTruthy();
  expect(document.querySelector('[data-frame-back-kit]')).toBeNull();
  act(() => void fireEvent.doubleClick(win(KIT_WINDOW_ID)?.querySelector(`[data-node="${lvz}"]`) as HTMLElement));
  await pause();
  // The page in the middle, the Baukasten closed (it opens large again), the way back in the middle's head.
  await waitFor(() => expect(win(KIT_WINDOW_ID)).toBeNull(), T_OUT);
  const back = document.querySelector('[data-dock-middle-head] [data-frame-back-kit]') as HTMLElement;
  expect(back.textContent).toBe(T.kit.back);
  // „ist schon offen“ is not said: the page was under the Baukasten.
  expect(useFrame.getState().said ?? '').not.toContain('schon');
  act(() => void fireEvent.click(back));
  await pause();
  expect(large(KIT_WINDOW_ID)).toBe(true);
  expect(document.querySelector('[data-frame-back-kit]')).toBeNull();
}, 90000);

it('a page reached while the Baukasten is docked, or by another way, has no „zurück zum Baukasten“', async () => {
  await lindenhof();
  run('baukasten-oben');
  await waitFor(() => expect(win(KIT_WINDOW_ID)?.querySelector('[data-bk-ebene] [data-node]')).toBeTruthy(), T_OUT);
  const level = workflowAtPath(useStore.getState().workflow, useStore.getState().kitPath);
  const lvz = level.blocks.find((b) => b.definition === 'lv')?.id as string;
  act(() => void fireEvent.doubleClick(win(KIT_WINDOW_ID)?.querySelector(`[data-node="${lvz}"]`) as HTMLElement));
  await pause();
  // Docked, it stays in sight: no way back is needed.
  expect(zoneOf(KIT_WINDOW_ID)).toBe('top');
  expect(document.querySelector('[data-frame-back-kit]')).toBeNull();
}, 90000);

it('without a project the Baukasten says what it needs and leads to the start page', async () => {
  render(<FrameLayout />);
  toggle(KIT_WINDOW_ID);
  const empty = win(KIT_WINDOW_ID)?.querySelector('[data-frame-kit-empty]') as HTMLElement;
  expect(empty.textContent).toContain(T.kit.noProject);
  act(() => void fireEvent.click(empty.querySelector('button') as HTMLElement));
  expect(win(KIT_WINDOW_ID)).toBeNull();
  expect(document.querySelector('[data-dock-middle] [data-frame-empty]')).toBeTruthy();
}, 30000);

it('„Baustein hinzufügen“ offers „Workflow“ on the level of the Workflows; it becomes a Workflow with its own tab', async () => {
  await lindenhof();
  act(() => useStore.getState().kitJump([]));
  toggle(KIT_WINDOW_ID);
  await waitFor(() => expect(win(KIT_WINDOW_ID)?.querySelector('[data-bk-hinzufuegen]')).toBeTruthy(), T_OUT);
  const add = win(KIT_WINDOW_ID)?.querySelector('[data-bk-hinzufuegen]') as HTMLElement;
  expect(add.textContent).toBe('Baustein hinzufügen');
  act(() => void fireEvent.click(add));
  const entry = win(KIT_WINDOW_ID)?.querySelector(`[data-create-column="struktur"] [data-kandidat="${WORKFLOW_NODE_ID}"]`) as HTMLElement;
  expect(entry.getAttribute('data-passt')).toBe('ja');
  const before = useStore.getState().workflow.blocks.filter((b) => b.definition === WORKFLOW_NODE_ID).length;
  act(() => void fireEvent.click(entry));
  const workflows = () => useStore.getState().workflow.blocks.filter((b) => b.definition === WORKFLOW_NODE_ID);
  await waitFor(() => expect(workflows().length).toBe(before + 1), T_OUT);
  // Put in by a click, the box closes once the run after it is done.
  await waitFor(() => expect(win(KIT_WINDOW_ID)?.querySelector('[data-erstelldialog]')).toBeNull(), T_OUT);
  const nodes = workflows();
  const made = nodes.at(-1);
  expect(made?.label).toBe('Eigener Workflow');
  // Its tab, like any Workflow's (NF1).
  await waitFor(() => expect([...document.querySelectorAll('[data-dock-top] [data-top-tab]')].some((t) => t.textContent?.includes('Eigener Workflow'))).toBe(true), T_OUT);
  // Inside a Workflow there is none: a Workflow contains no Workflows.
  act(() => useStore.getState().kitJump([nodes[0]?.id ?? '']));
  await pause();
  act(() => void fireEvent.click(win(KIT_WINDOW_ID)?.querySelector('[data-bk-hinzufuegen]') as HTMLElement));
  expect(win(KIT_WINDOW_ID)?.querySelector('[data-erstelldialog]')).toBeTruthy();
  expect(win(KIT_WINDOW_ID)?.querySelector(`[data-kandidat="${WORKFLOW_NODE_ID}"]`)).toBeNull();
}, 90000);

/** A stand-in for the browser's DataTransfer (jsdom has none). */
function transfer() {
  const data: Record<string, string> = {};
  return {
    types: [] as string[],
    dropEffect: 'none',
    effectAllowed: 'all',
    setData(kind: string, value: string) {
      data[kind] = value;
      if (!this.types.includes(kind)) this.types.push(kind);
    },
    getData: (kind: string) => data[kind] ?? '',
  };
}

it('a Baustein dragged out of „Baustein hinzufügen“ is set on the plane where it is let go (NF2)', async () => {
  await lindenhof();
  toggle(KIT_WINDOW_ID);
  await waitFor(() => expect(win(KIT_WINDOW_ID)?.querySelector('[data-bk-hinzufuegen]')).toBeTruthy(), T_OUT);
  act(() => void fireEvent.click(win(KIT_WINDOW_ID)?.querySelector('[data-bk-hinzufuegen]') as HTMLElement));
  const entry = win(KIT_WINDOW_ID)?.querySelector('[data-kandidat="mengencheck"]') as HTMLElement;
  expect(entry.getAttribute('draggable')).toBe('true');
  const dt = transfer();
  act(() => void fireEvent.dragStart(entry, { dataTransfer: dt }));
  const plane = win(KIT_WINDOW_ID)?.querySelector('[data-bk-flaeche]') as HTMLElement;
  const over = fireEvent.dragOver(plane, { dataTransfer: dt });
  // The plane takes it (its default refused).
  expect(over).toBe(false);
  const path = useStore.getState().kitPath;
  const before = workflowAtPath(useStore.getState().workflow, path).blocks.length;
  // jsdom's drop event carries no pointer: given here, as the browser gives it.
  const drop = createEvent.drop(plane, { dataTransfer: dt });
  Object.defineProperties(drop, { clientX: { value: 400 }, clientY: { value: 300 } });
  act(() => void fireEvent(plane, drop));
  await waitFor(() => expect(workflowAtPath(useStore.getState().workflow, path).blocks.length).toBe(before + 1), T_OUT);
  const level = workflowAtPath(useStore.getState().workflow, path);
  const set = level.blocks.find((b) => b.definition === 'mengencheck');
  expect(set && level.positions?.[set.id]).toEqual({ x: 376, y: 288 });
  // Not wired to anything: built by hand.
  expect(level.connections.some((c) => c.from === set?.id || c.to === set?.id)).toBe(false);
  // The box stays open for the next.
  expect(win(KIT_WINDOW_ID)?.querySelector('[data-erstelldialog]')).toBeTruthy();
}, 90000);
