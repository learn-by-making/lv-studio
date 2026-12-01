// @vitest-environment jsdom
/**
 * The menu „LV-Studio ▾“: its order with lines between the groups, the keyboard (arrows, Home,
 * End, Escape), „Über LV-Studio“ with the fixed notice in a window, Rückgängig and Wiederholen through
 * the store's `undoLv`/`redoLv` (menu and Strg+Z / Strg+Y, never inside a field or a cell being edited),
 * „Projektordner …“ opening the page „Ablage“ and „Gliederung und Nummerierung …“ its page.
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { ABOUT, closeProject, emptyProject, SOURCE_CODE_PLACE } from '@lv-studio/gemeinsam';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FRAME_START, useFrame } from './design.js';
import { FrameLayout, frameGrid, MENU_WINDOW_IDS, useMenuWindows } from './layout.js';
import { T } from './strings.js';

const T_OUT = { timeout: 30000 };

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  useFrame.setState({ ...FRAME_START, legend: false, theme: 'hell', stationsView: 'stationen' });
  useMenuWindows.setState({ open: [] });
});

afterEach(() => {
  cleanup();
  frameGrid.view.set({ editing: null, unlockAsk: null });
  useMenuWindows.setState({ open: [] });
  closeProject();
});

const menuButton = () => document.querySelector('[data-frame-menu] > button') as HTMLElement;
const item = (name: string) => document.querySelector(`[data-frame-menu-item="${name}"]`) as HTMLButtonElement | null;
const openMenu = () => act(() => void fireEvent.click(menuButton()));
const choose = (name: string) => {
  if (!item(name)) openMenu();
  act(() => void fireEvent.click(item(name) as HTMLElement));
};

async function demo() {
  render(<FrameLayout search="?beispiel=lindenhof" />);
  await waitFor(() => expect(useStack.getState().activeTrack).toContain('lv-erstellung'), T_OUT);
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
}

it('the order, the lines between the groups, and the keyboard', () => {
  render(<FrameLayout />);
  openMenu();
  const list = document.querySelector('[data-frame-menu] [role="menu"]') as HTMLElement;
  // Entries and lines in their order: no headings, no sentences.
  const shape = [...list.children].map((c) => (c.tagName === 'HR' ? '|' : c.textContent));
  expect(shape).toEqual(['Neues Projekt', 'Projekt öffnen …', 'Speichern', '|', 'Rückgängig', 'Wiederholen', '|', 'Projektordner …', 'Gliederung und Nummerierung …', '|', 'Über LV-Studio']);
  // Without a project: what needs one waits, and says why where there is a reason.
  expect(item('speichern')?.disabled).toBe(true);
  expect(item('rueckgaengig')?.disabled).toBe(true);
  expect(item('wiederholen')?.disabled).toBe(true);
  expect(item('projektordner')?.disabled).toBe(true);
  expect(item('projektordner')?.title).toBe(T.menu.noProject);
  expect(item('gliederung')?.disabled).toBe(true);
  expect(item('gliederung')?.title).toBe(T.menu.noProject);
  expect(item('ueber')?.disabled).toBe(false);
  // The keyboard: the first entry has the focus; the arrows skip what waits and go round; Home, End.
  expect(document.activeElement).toBe(item('neu'));
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' }));
  expect(document.activeElement).toBe(item('oeffnen'));
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' }));
  expect(document.activeElement).toBe(item('ueber'));
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' }));
  expect(document.activeElement).toBe(item('neu'));
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowUp' }));
  expect(document.activeElement).toBe(item('ueber'));
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Home' }));
  expect(document.activeElement).toBe(item('neu'));
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'End' }));
  expect(document.activeElement).toBe(item('ueber'));
  // Escape closes and gives the focus back to the button.
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' }));
  expect(document.querySelector('[data-frame-menu] [role="menu"]')).toBeNull();
  expect(document.activeElement).toBe(menuButton());
});

it('„Über LV-Studio“ shows the fixed notice in a window; Escape closes it', () => {
  render(<FrameLayout />);
  choose('ueber');
  const win = document.querySelector('[data-frame-menu-window="ueber"]') as HTMLElement;
  expect(win).not.toBeNull();
  expect(win.querySelector(`[data-window="${MENU_WINDOW_IDS.ueber}"] [data-window-title]`)?.textContent).toBe('Über LV-Studio');
  // Every sentence of the notice, word for word (docs/invariants.md: „The info view keeps its notice“).
  const text = win.querySelector('[data-ueber]')?.textContent ?? '';
  for (const sentence of [ABOUT.copyright, ABOUT.beruhtAuf, ABOUT.lizenz, ABOUT.gewaehr, ABOUT.quelle(SOURCE_CODE_PLACE), ABOUT.freizeit]) expect(text).toContain(sentence);
  expect(text).toContain('LV-Studio · Version');
  // The focus went into the window; Escape closes it and gives the focus back to the menu's button.
  expect(win.contains(document.activeElement)).toBe(true);
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' }));
  expect(document.querySelector('[data-frame-menu-window="ueber"]')).toBeNull();
  expect(document.activeElement).toBe(menuButton());
  // Opened twice, it is one window; ✕ closes it as well.
  choose('ueber');
  choose('ueber');
  expect(document.querySelectorAll('[data-frame-menu-window="ueber"]').length).toBe(1);
  act(() => void fireEvent.click(document.querySelector('[data-frame-menu-window="ueber"] [data-window-close]') as HTMLElement));
  expect(document.querySelector('[data-frame-menu-window="ueber"]')).toBeNull();
});

it('„Projektordner …“ opens the page „Unterlagen“ with the shared folder parts; only the tab „Unterlagen“ is marked', async () => {
  render(<FrameLayout />);
  openMenu();
  expect(item('projektordner')?.disabled).toBe(true);
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' }));
  await demo();
  choose('projektordner');
  const page = () => document.querySelector('[data-frame-page="ablage"]') as HTMLElement | null;
  await waitFor(() => expect(page()).not.toBeNull(), T_OUT);
  // The shared `FilingTool`: connect, the folder's files, the folder plan — nothing of the frame's own.
  expect(page()?.querySelector('[data-ablage]')).not.toBeNull();
  expect(page()?.querySelector('[data-project-folder]')?.getAttribute('data-project-folder')).toBe('kein');
  expect(page()?.querySelector('[data-folder-status]')).not.toBeNull();
  // What is loaded stands above it; no tab „Ablage“ any more.
  expect(page()?.querySelector('[data-loaded-stands]')).not.toBeNull();
  expect(document.querySelector('[data-frame-filing-tab]')).toBeNull();
  // Only „Unterlagen“ is marked while the page is open; a click on the LV-Erstellung shows the LV again.
  const marked = () => [...(document.querySelector('[data-top-tabs-list]')?.querySelectorAll('[data-top-tab][aria-selected="true"]') ?? [])].map((t) => t.querySelector('[data-top-tab-label]')?.textContent);
  expect(marked()).toEqual([T.documents.tab]);
  await act(async () => void fireEvent.click(document.querySelector('[data-top-tabs-list] [data-top-tab="lv-erstellung"]') as HTMLElement));
  await waitFor(() => expect(page()).toBeNull(), T_OUT);
  expect(useFrame.getState().page).toBeNull();
  expect(marked()).toEqual(['LV-Erstellung']);
}, 60000);

it('„Gliederung und Nummerierung …“ opens the page of the open LV', async () => {
  await demo();
  choose('gliederung');
  const page = () => document.querySelector('[data-frame-page="oz-gliederung"]') as HTMLElement | null;
  await waitFor(() => expect(page()).not.toBeNull(), T_OUT);
  expect(page()?.textContent).toContain('Gliederung und Nummerierung');
  expect(page()?.querySelector('[data-frame-page-back]')?.textContent).toBe(T.backToTable);
}, 60000);

it('Rückgängig and Wiederholen go through undoLv/redoLv, from the menu and from Strg+Z / Strg+Y, never inside a field', async () => {
  await demo();
  const live = () => (useStore.getState().project?.positions ?? []).filter((p) => !p.flags.isRemoved);
  const removed = (key: string) => useStore.getState().project?.positions.find((p) => p.key === key)?.flags.isRemoved === true;
  // A clean history first: the example's own steps are not this test's.
  openMenu();
  const undoBefore = useStore.getState().canUndoLv();
  expect(item('rueckgaengig')?.disabled).toBe(!undoBefore);
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' }));
  const key = live()[1]?.key as string;
  act(() => void useStore.getState().deletePositions([key]));
  expect(removed(key)).toBe(true);
  // The menu: Rückgängig is ready, Wiederholen waits; a click undoes one step and says what it did.
  openMenu();
  expect(item('rueckgaengig')?.disabled).toBe(false);
  expect(item('wiederholen')?.disabled).toBe(true);
  act(() => void fireEvent.click(item('rueckgaengig') as HTMLElement));
  expect(removed(key)).toBe(false);
  expect(useFrame.getState().said).toMatch(/Löschen/);
  // Wiederholen from the menu.
  openMenu();
  expect(item('wiederholen')?.disabled).toBe(false);
  act(() => void fireEvent.click(item('wiederholen') as HTMLElement));
  expect(removed(key)).toBe(true);
  // The keys: Strg+Z back, Strg+Y and Strg+Umschalt+Z forward.
  act(() => void fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true }));
  expect(removed(key)).toBe(false);
  act(() => void fireEvent.keyDown(document.body, { key: 'y', ctrlKey: true }));
  expect(removed(key)).toBe(true);
  act(() => void fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true }));
  expect(removed(key)).toBe(false);
  act(() => void fireEvent.keyDown(document.body, { key: 'Z', ctrlKey: true, shiftKey: true }));
  expect(removed(key)).toBe(true);
  // Inside a field the browser has Strg+Z: nothing happens to the LV.
  const field = document.createElement('input');
  document.body.append(field);
  field.focus();
  act(() => void fireEvent.keyDown(field, { key: 'z', ctrlKey: true }));
  expect(removed(key)).toBe(true);
  field.remove();
  // A cell being edited: the keys are its field's, and the menu's two entries wait with the reason.
  act(() => frameGrid.view.set({ editing: { key, field: 'qty', value: '' } as never }));
  act(() => void fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true }));
  expect(removed(key)).toBe(true);
  openMenu();
  expect(item('rueckgaengig')?.disabled).toBe(true);
  expect(item('rueckgaengig')?.title).toBe(T.menu.cellOpen);
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' }));
  act(() => frameGrid.view.set({ editing: null }));
  // Nothing left to repeat: Strg+Y says so in the status line, no note at the foot.
  act(() => void fireEvent.keyDown(document.body, { key: 'y', ctrlKey: true }));
  expect(useFrame.getState().said).toBe(T.menu.nothingToRedo);
  expect(useFrame.getState().messages).toEqual([]);
}, 150000);
