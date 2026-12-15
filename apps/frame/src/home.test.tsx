// @vitest-environment jsdom
/**
 * Back to the start page (finding of 14 Dec 2026): the name „LV-Studio“ in the top bar is a button that leads home, as
 * on a website, and ☰ has „Zur Startseite“. Both close the open project. Without unsaved work they go at once; with it
 * a small sheet under the name asks „Speichern · Nicht speichern · Abbrechen“. Afterwards the start page works as on a
 * fresh load: another example's „Demo starten“ runs its demo, and no backup is offered for a project closed on purpose.
 * No command of the palette (the maintainer, 14 Dec 2026). Fictional data only.
 */
import 'fake-indexeddb/auto';
import { checkBackup, demoSteps, useRecovery, useStack, useStore, writeBackup } from '@lv-studio/app-state';
import { closeProject } from '@lv-studio/gemeinsam/app';
import { closeHint, setHintsOn } from '@lv-studio/gemeinsam/controls';
import { demoNow, select, selectionNow } from '@lv-studio/gemeinsam/dock';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEMO_WINDOW_ID } from './demo-window.js';
import { FRAME_START, useFrame } from './design.js';
import { FrameLayout, paletteCommands, resetWorkflowTabsHint, useLeave } from './layout.js';
import { T } from './strings.js';

const T_OUT = { timeout: 30000 };
const s = () => useStore.getState();

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  useFrame.setState({ ...FRAME_START, theme: 'hell', stationsView: 'ablauf' });
  useLeave.setState({ asking: false });
  setHintsOn(true);
  resetWorkflowTabsHint();
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
});

afterEach(() => {
  act(() => closeHint());
  cleanup();
  closeProject();
  select(null);
});

const click = (el: Element | null | undefined) => act(() => void fireEvent.click(el as HTMLElement));
const home = () => document.querySelector<HTMLButtonElement>('[data-dock-top] button[data-frame-home]');
const sheet = () => document.querySelector<HTMLElement>('[data-frame-leave]');
const startPage = () => document.querySelector('[data-frame-empty]');
const demoWin = () => document.querySelector(`[data-window="${DEMO_WINDOW_ID}"]`);

/** The start page: „Beispiel laden“, then „Demo starten“ of an example. */
async function startDemo(example: 'lerchenbuehl' | 'kiebitzhang') {
  await waitFor(() => expect(document.querySelector('[data-frame-example-load]')).toBeTruthy(), T_OUT);
  if (!document.querySelector('[data-frame-example-entry]')) click(document.querySelector('[data-frame-example-load]'));
  click(document.querySelector(`[data-frame-example-entry="${example}"] [data-frame-example-demo]`));
  await waitFor(() => expect(demoWin()?.querySelector(`[data-demo-example="${example}"]`)).toBeTruthy(), T_OUT);
}

/** Unsaved work in the open project, as any change marks it. */
const change = () => act(() => void s().renameProject(`${s().project?.name ?? ''} geändert`));

it('the name is a button „Zur Startseite“ that looks as the name did; without a project it only shows the start page', async () => {
  render(<FrameLayout search="" />);
  const name = home() as HTMLButtonElement;
  expect(name.tagName).toBe('BUTTON');
  expect(name.textContent).toBe(T.top.name);
  expect(name.getAttribute('title')).toBe(T.kit.toStart);
  expect(name.hasAttribute('data-frame-name')).toBe(true);
  // Reachable by the keyboard: a button, no tabindex taking it out.
  expect(name.tabIndex).toBe(0);
  // A tool in the middle gives way to the start page; nothing else happens.
  act(() => useFrame.getState().set({ page: 'wandler' }));
  expect(startPage()).toBeNull();
  click(home());
  await waitFor(() => expect(startPage()).not.toBeNull(), T_OUT);
  expect(sheet()).toBeNull();
  expect(useStack.getState().stack).toBeNull();
});

it('without unsaved work a click on the name closes the example at once: the start page, nothing of it left', async () => {
  render(<FrameLayout search="?beispiel=lerchenbuehl" />);
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
  // An example only looked at is not unsaved work.
  expect(s().dirty).toBe(false);
  click(home());
  await waitFor(() => expect(startPage()).not.toBeNull(), T_OUT);
  expect(sheet()).toBeNull();
  expect(useStack.getState().stack).toBeNull();
  expect(s().project).toBeNull();
  expect(s().dirty).toBe(false);
  expect(selectionNow()).toBeNull();
  expect(useFrame.getState().said).toBe(T.leave.closed('Kita Lerchenbühl'));
  // No Workflow tabs are left in the bar.
  expect(document.querySelector('[data-top-tabs-list] [data-top-tab]')).toBeNull();
});

it('with unsaved work the name asks first: „Abbrechen“ keeps the project, „Nicht speichern“ closes it and forgets the backup', async () => {
  render(<FrameLayout search="?beispiel=lerchenbuehl" />);
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
  change();
  expect(s().dirty).toBe(true);
  await act(async () => void (await writeBackup('2026-12-14T10:00:00.000Z')));
  click(home());
  await waitFor(() => expect(sheet()).not.toBeNull(), T_OUT);
  expect(sheet()?.getAttribute('role')).toBe('alertdialog');
  expect(sheet()?.textContent).toContain(T.leave.ask(useStack.getState().stack?.name ?? ''));
  const words = [...(sheet()?.querySelectorAll('button') ?? [])].map((b) => b.textContent);
  expect(words).toEqual([T.leave.save, T.leave.discard, T.leave.cancel]);
  // The focus is in the question.
  expect(sheet()?.contains(document.activeElement)).toBe(true);
  // „Abbrechen“: the project stays, unsaved.
  click(sheet()?.querySelector('[data-frame-leave-cancel]'));
  expect(sheet()).toBeNull();
  expect(useStack.getState().stack).not.toBeNull();
  expect(s().dirty).toBe(true);
  // Escape keeps it too.
  click(home());
  await waitFor(() => expect(sheet()).not.toBeNull(), T_OUT);
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' }));
  expect(sheet()).toBeNull();
  expect(useStack.getState().stack).not.toBeNull();
  // „Nicht speichern“: closed, the work given up, its backup forgotten.
  click(home());
  await waitFor(() => expect(sheet()).not.toBeNull(), T_OUT);
  click(sheet()?.querySelector('[data-frame-leave-discard]'));
  await waitFor(() => expect(startPage()).not.toBeNull(), T_OUT);
  expect(useStack.getState().stack).toBeNull();
  expect(s().dirty).toBe(false);
  // Closed on purpose: no backup is left, so the start after a reload offers none (`checkBackup` is that start).
  await act(async () => void (await checkBackup()));
  expect(useRecovery.getState().offer).toBeNull();
  expect(document.querySelector('[data-recovery]')).toBeNull();
});

it('„Speichern“ in the question saves the project, then closes it', async () => {
  render(<FrameLayout search="?beispiel=lerchenbuehl" />);
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
  change();
  click(home());
  await waitFor(() => expect(sheet()).not.toBeNull(), T_OUT);
  click(sheet()?.querySelector('[data-frame-leave-save]'));
  // Without a linked folder the save is a download (URL.createObjectURL), then the project closes.
  await waitFor(() => expect(startPage()).not.toBeNull(), T_OUT);
  expect(URL.createObjectURL).toHaveBeenCalled();
  expect(useStack.getState().stack).toBeNull();
  expect(s().dirty).toBe(false);
});

it('☰ „Zur Startseite“ closes the project as the name does, and asks the same with unsaved work', async () => {
  render(<FrameLayout search="?beispiel=lerchenbuehl" />);
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
  change();
  click(document.querySelector('[data-frame-menu] > button'));
  const entry = document.querySelector<HTMLButtonElement>('[data-frame-menu-item="startseite"]');
  expect(entry?.textContent).toBe(T.kit.toStart);
  expect(entry?.disabled).toBe(false);
  click(entry);
  await waitFor(() => expect(sheet()).not.toBeNull(), T_OUT);
  click(sheet()?.querySelector('[data-frame-leave-discard]'));
  await waitFor(() => expect(startPage()).not.toBeNull(), T_OUT);
  expect(useStack.getState().stack).toBeNull();
  // With no project the entry waits.
  click(document.querySelector('[data-frame-menu] > button'));
  expect(document.querySelector<HTMLButtonElement>('[data-frame-menu-item="startseite"]')?.disabled).toBe(true);
});

it('no command of the palette leads to the start page (the maintainer, 14 Dec 2026)', () => {
  const names = paletteCommands().map((c) => c.name);
  expect(names.some((n) => n.includes('Startseite'))).toBe(false);
});

it('one demo, back to the start page, the other demo: it runs as on a fresh load', async () => {
  render(<FrameLayout search="" />);
  await startDemo('lerchenbuehl');
  expect(useStack.getState().stack?.name).toBe('Kita Lerchenbühl');
  // Clicked through a little: unsaved work.
  change();
  click(home());
  await waitFor(() => expect(sheet()).not.toBeNull(), T_OUT);
  click(sheet()?.querySelector('[data-frame-leave-discard]'));
  await waitFor(() => expect(startPage()).not.toBeNull(), T_OUT);
  // The demo ended with the project; its window went.
  expect(demoNow().example).toBeNull();
  await waitFor(() => expect(demoWin()).toBeNull(), T_OUT);
  // The other example's demo, from the start page.
  await startDemo('kiebitzhang');
  expect(useStack.getState().stack?.name).toBe('Realschule Am Kiebitzhang');
  expect(demoNow()).toMatchObject({ example: 'kiebitzhang', at: 0, busy: false, refused: null });
  // None of the windows a step asks for is seen yet („Eigenschaften“ at the right stays open; no step waits for it).
  expect(demoNow().seen.filter((w) => w !== 'eigenschaften')).toEqual([]);
  // Nothing has run, nothing of Lerchenbühl is left, nothing unsaved.
  expect(s().runReport).toBeNull();
  expect(s().dirty).toBe(false);
  expect(s().project?.name).not.toContain('Lerchenbühl');
  // The demo's steps are Kiebitzhang's, at the first.
  expect(demoWin()?.querySelectorAll('[data-demo-step]').length).toBe(demoSteps('kiebitzhang').length);
  // The hint at the Workflow tabs gives way to the demo.
  expect(document.querySelector('[data-hint="leiste.workflows"]')).toBeNull();
}, 120_000);
