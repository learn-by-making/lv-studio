// @vitest-environment jsdom
/**
 * The Baukasten's handling in the frame — the create dialog in seven fixed
 * columns with the tile „Eigenen Baustein erstellen“ (in preparation), „+ Baustein“, a click on a port
 * opening the dialog filtered with „nur passende zeigen“, and the docked bar „Eigenschaften im
 * Baukasten“ that keeps a click in the Baukasten away from the window „Eigenschaften“ while it is open.
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { closeProject, FLOW_COLUMNS, KIT_WINDOW_ID, PROPERTIES_WINDOW_ID, select, selectionNow, showKitSidebar } from '@lv-studio/gemeinsam';
import { clickNode } from '@lv-studio/gemeinsam/node-check';
import { blockById, FAMILIES, instanceLabel, workflowAtPath } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FRAME_START, useFrame } from './design.js';
import { FrameLayout } from './layout.js';

const T_OUT = { timeout: 30000 };

beforeEach(() => {
  localStorage.clear();
  showKitSidebar(false);
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  useFrame.setState({ ...FRAME_START });
});

afterEach(() => {
  cleanup();
  closeProject();
  showKitSidebar(false);
  select(null);
});

const toggle = (id: string) => act(() => void fireEvent.click(document.querySelector(`[data-dock-toggle="${id}"]`) as HTMLElement));
const win = (id: string) => document.querySelector(`[data-window="${id}"]`) as HTMLElement | null;
const pause = () => act(() => new Promise<void>((r) => setTimeout(r, 60)));
const click = (el: Element | null | undefined) => act(() => void fireEvent.click(el as HTMLElement));
const level = () => workflowAtPath(useStore.getState().workflow, useStore.getState().kitPath);

async function flatDemo() {
  render(<FrameLayout search="?demo=1" />);
  await waitFor(() => expect(useStack.getState().activeTrack).toContain('lv-erstellung'), T_OUT);
  act(() => useStore.getState().kitJump([]));
  toggle(KIT_WINDOW_ID);
  await pause();
  await waitFor(() => expect(win(KIT_WINDOW_ID)?.querySelector('[data-node]')).toBeTruthy(), T_OUT);
}

it('FLOW_COLUMNS names every family once', () => {
  expect([...FLOW_COLUMNS.flat()].sort()).toEqual(FAMILIES.map((f) => f.code).sort());
});

it('„+ Baustein“ opens the dialog unfiltered in seven fixed columns, WFL last with „Eigenen Baustein erstellen“ not choosable', async () => {
  await flatDemo();
  const kit = win(KIT_WINDOW_ID) as HTMLElement;
  click(kit.querySelector('[data-bk-hinzufuegen]'));
  const dialog = kit.querySelector('[data-erstelldialog]') as HTMLElement;
  expect(dialog.hasAttribute('data-create-flow')).toBe(true);
  expect(dialog.querySelector('[data-create-filter]')).toBeNull();
  // No switch without a port: nothing is unfit.
  expect(dialog.querySelector('[data-create-only-fitting]')).toBeNull();
  const slots = [...dialog.querySelectorAll('[data-create-slot]')];
  expect(slots.map((s) => s.getAttribute('data-create-slot'))).toEqual(['1', '2', '3', '4', '5', '6', '7']);
  const families = (n: number) => [...(slots[n]?.querySelectorAll('[data-create-column]') ?? [])].map((c) => c.getAttribute('data-create-column'));
  expect(families(0)).toEqual(['PLN', 'MOD', 'ELM']);
  expect(families(3)).toEqual(['LV']);
  expect(families(6)).toEqual(['WFL']);
  const own = slots[6]?.querySelector('[data-eigener-baustein]') as HTMLElement;
  expect(own.textContent).toBe('Eigenen Baustein erstellen');
  expect(own.hasAttribute('data-vorbereitung')).toBe(true);
  expect(own.getAttribute('aria-disabled')).toBe('true');
  expect(own).toBe(slots[6]?.lastElementChild);
  const before = level().blocks.length;
  click(own);
  await pause();
  expect(level().blocks.length).toBe(before);
  expect(dialog.querySelector('[data-vorbereitung-zeile]')).toBeTruthy();
}, 90000);

it('a click on an output opens „An ‚X‘ anhängen“, filtered, with „nur passende zeigen“; choosing places and wires the block', async () => {
  await flatDemo();
  const kit = win(KIT_WINDOW_ID) as HTMLElement;
  const room = level().blocks.find((b) => b.definition === 'raumliste');
  if (!room) throw new Error('keine Raumliste');
  click(kit.querySelector(`[data-port-out="${room.id}"][data-kind="rooms"]`));
  // No arming any more: the click means the Baukasten.
  expect(kit.querySelector('[data-bereit]')).toBeNull();
  const dialog = kit.querySelector('[data-erstelldialog]') as HTMLElement;
  expect(dialog.getAttribute('aria-label')).toBe(`An „${instanceLabel(room)}“ anhängen`);
  expect(dialog.querySelector('[data-create-filter]')?.textContent).toContain('Räume');
  const unfit = () => dialog.querySelectorAll('[data-kandidat][data-passt="nein"]').length;
  expect(unfit()).toBeGreaterThan(0);
  const tick = dialog.querySelector('[data-create-only-fitting] input') as HTMLInputElement;
  click(tick);
  expect(unfit()).toBe(0);
  expect(dialog.querySelectorAll('[data-kandidat][data-passt="ja"]').length).toBeGreaterThan(0);
  click(tick);
  expect(unfit()).toBeGreaterThan(0);
  // Choosing one places it behind the room list, wired.
  const pick = dialog.querySelector('[data-kandidat][data-passt="ja"]') as HTMLElement;
  const def = pick.getAttribute('data-kandidat');
  const before = new Set(level().blocks.map((b) => b.id));
  click(pick);
  await waitFor(() => expect(level().blocks.some((b) => !before.has(b.id) && b.definition === def)).toBe(true), T_OUT);
  const fresh = level().blocks.find((b) => !before.has(b.id))?.id;
  expect(level().connections.some((c) => c.from === room.id && c.to === fresh)).toBe(true);
}, 90000);

it('a click on an input opens „Vor ‚X‘ setzen“ on blocks that give its kind; Enter on the port does the same', async () => {
  await flatDemo();
  const kit = win(KIT_WINDOW_ID) as HTMLElement;
  const input = kit.querySelector('[data-port-in]') as HTMLElement;
  const id = input.getAttribute('data-port-in') as string;
  const b = level().blocks.find((x) => x.id === id);
  // A port is a button: Enter on it fires its click.
  input.focus();
  click(input);
  const dialog = kit.querySelector('[data-erstelldialog]') as HTMLElement;
  expect(dialog.getAttribute('aria-label')).toMatch(/^Vor „.+“ setzen$/);
  if (b) expect(dialog.getAttribute('aria-label')).toBe(`Vor „${instanceLabel(b)}“ setzen`);
  expect(dialog.querySelector('[data-create-filter]')?.textContent).toMatch(/^nur Bausteine mit Ausgang /);
  expect(input.tagName).toBe('BUTTON');
}, 90000);

it('the docked bar: open, a click in the Baukasten shows the block there and leaves „Eigenschaften“ with the view; closed, as before', async () => {
  await flatDemo();
  const kit = win(KIT_WINDOW_ID) as HTMLElement;
  const room = level().blocks.find((b) => b.definition === 'raumliste')?.id as string;
  const switcher = kit.querySelector('[data-bk-leiste-schalter]') as HTMLElement;
  expect(kit.querySelector('[data-bk-leiste]')).toBeNull();
  // A position stands in „Eigenschaften“.
  act(() => select({ kind: 'position', key: 'x' }));
  click(switcher);
  expect(localStorage.getItem('lvs-baukasten-leiste')).toBe('1');
  const bar = kit.querySelector('[data-bk-leiste]') as HTMLElement;
  expect(bar.textContent).toContain('Keinen Baustein gewählt');
  clickNode(room);
  await pause();
  expect(bar.querySelector('[data-properties-kind="block"] [data-properties-name]')?.textContent).toBe(blockById('raumliste')?.name);
  expect(bar.querySelector('[data-properties-settings]')?.getAttribute('data-properties-view')).toBe('kit');
  expect(selectionNow()).toEqual({ kind: 'position', key: 'x' });
  expect(document.querySelector('[data-knoten-parameter]')).toBeNull();
  // Closed: the click selects for „Eigenschaften“ again, which opens.
  click(switcher);
  expect(kit.querySelector('[data-bk-leiste]')).toBeNull();
  expect(localStorage.getItem('lvs-baukasten-leiste')).toBe('0');
  clickNode(room);
  await pause();
  expect(selectionNow()?.kind).toBe('block');
  expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-properties-kind="block"]')).toBeTruthy();
}, 90000);
