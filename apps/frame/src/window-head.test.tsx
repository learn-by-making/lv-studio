// @vitest-environment jsdom
/**
 * Every window says top left, small, what it shows: a fixed word for the kind of view, the same for
 * every VE and Workflow, never the name of a project, VE, Workflow, LV or folder. The middle has no
 * name and says only that word („LV-Ansicht“, „Baukasten“). „Eigenschaften“ too says only its word: a
 * position's kind and OZ stand in the window's first line, above its tabs (07.12.2026; the design's
 * screen AnsichtEigenschaftenUnten has „Eigenschaften · Position <OZ>“ in the head).
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { closeProject } from '@lv-studio/gemeinsam/app';
import { PROPERTIES_WINDOW_ID, select } from '@lv-studio/gemeinsam/dock';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FRAME_START, useFrame } from './design.js';
import { FrameLayout } from './layout.js';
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
  select(null);
});

const head = (id: string) => {
  const title = document.querySelector(`[data-window="${id}"] [data-window-title]`);
  return { name: title?.querySelector('[data-window-name]')?.textContent ?? null, subject: title?.querySelector('[data-window-subject]')?.textContent ?? null };
};

it('the heads say the kind of view, never a name: Workflow, Eigenschaften (the OZ in its first line), LV-Ansicht and Baukasten in the middle (Lindenhof)', async () => {
  render(<FrameLayout search="?beispiel=lindenhof" />);
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
  expect(head('stationen')).toEqual({ name: 'Workflow', subject: null });
  expect(head('fahrplan')).toEqual({ name: 'Fahrplan', subject: null });
  // Nothing selected: „Eigenschaften“ shows the open Workflow, and its head says only its word.
  await waitFor(() => expect(document.querySelector(`[data-window="${PROPERTIES_WINDOW_ID}"] [data-properties-kind="workflow"]`)).not.toBeNull(), T_OUT);
  expect(head(PROPERTIES_WINDOW_ID)).toEqual({ name: 'Eigenschaften', subject: null });
  const p = useStore.getState().project?.positions.find((x) => x.oz) as { key: string; oz: string };
  act(() => select({ kind: 'position', key: p.key }));
  expect(head(PROPERTIES_WINDOW_ID)).toEqual({ name: 'Eigenschaften', subject: null });
  // The first line, above the tabs: the kind and the OZ, no plaque.
  const first = document.querySelector(`[data-window="${PROPERTIES_WINDOW_ID}"] [data-lv-row-head]`);
  expect(first?.querySelector('[data-kit-type-kind]')?.textContent).toBe('Position');
  expect(first?.querySelector('[data-kit-type-number]')?.textContent).toBe(p.oz);
  expect(first?.querySelector('[data-kit-plaque]')).toBeNull();
  expect(first?.nextElementSibling?.matches('[data-properties-tabs]')).toBe(true);
  act(() => select({ kind: 'table' }));
  expect(head(PROPERTIES_WINDOW_ID).subject).toBeNull();
  // The middle has no name: only the kind of view, never the LV's name.
  const middle = document.querySelector('[data-dock-middle-head] [data-window-title]');
  expect(middle?.querySelector('[data-window-name]')).toBeNull();
  expect(middle?.querySelector('[data-window-subject]')?.textContent).toBe('LV-Ansicht');
  // The word stands first and alone; the view's tools stand after it in the slot, which gives way to it
  // (middle-head.test.ts reads those rules).
  const slot = '[data-dock-middle-tools] > [data-window-title]:first-child + [data-frame-middle-slot]';
  await waitFor(() => expect(document.querySelector(`${slot} > [data-lv-grid-head]`)).not.toBeNull(), T_OUT);
  act(() => useFrame.getState().set({ middle: 'baukasten' }));
  expect(document.querySelector('[data-dock-middle-head] [data-window-subject]')?.textContent).toBe('Baukasten');
  await waitFor(() => expect(document.querySelector(`${slot} > [data-bk-werkzeuge]`)).not.toBeNull(), T_OUT);
  // No head names the project, the VE, the Workflow or the LV.
  const names = [useStack.getState().stack?.name, ...(useStack.getState().stack?.trades.map((g) => g.name) ?? []), 'LV-Erstellung', 'Bodenbelag'];
  for (const title of document.querySelectorAll('[data-window-title]')) for (const n of names) if (n) expect(title.textContent).not.toContain(n);
}, 90000);

it('the Projekt-Browser and Dateien say their word; the project’s name stands above the tree', async () => {
  render(<FrameLayout search="?beispiel=lindenhof" />);
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
  act(() => void document.querySelector<HTMLElement>('[data-rail-item="projekt"]')?.click());
  expect(head('projekt')).toEqual({ name: 'Projekt-Browser', subject: null });
  expect(document.querySelector('[data-window="projekt"] [data-browser-project-name]')?.textContent).toBe(useStack.getState().stack?.name);
  act(() => void document.querySelector<HTMLElement>('[data-rail-item="dateien"]')?.click());
  expect(head('dateien')).toEqual({ name: 'Dateien', subject: null });
}, 90000);

it('without a project the middle has its head too: the word „Startseite“, the slot and Vollbild, nothing else; „Baukasten“ is in the top bar and says that a project must be open first', () => {
  render(<FrameLayout />);
  const middleHead = () => document.querySelector('[data-dock-middle-head]') as HTMLElement;
  expect(middleHead()).not.toBeNull();
  expect(middleHead().querySelector('[data-window-subject]')?.textContent).toBe(T.head.start);
  expect(middleHead().querySelector('[data-window-name]')).toBeNull();
  expect(middleHead().querySelector('[data-frame-middle-slot]')).not.toBeNull();
  // The middle head's buttons: only Vollbild; no lock, no docking, no floating, no closing.
  const buttons = [...middleHead().querySelectorAll('[data-dock-middle-buttons] button')];
  expect(buttons.map((b) => b.hasAttribute('data-dock-middle-full'))).toEqual([true]);
  for (const sel of ['[data-dock-lock]', '[data-dock-to]', '[data-window-close]', '[data-window-popout]']) expect(middleHead().querySelector(sel)).toBeNull();
  expect(document.querySelector('[data-dock-middle-body] [data-frame-empty]')).not.toBeNull();
  // „Baukasten“ beside „Fahrplan“: an honest empty state in the middle, and the way back.
  const kit = document.querySelector('[data-dock-top] [data-dock-toggle="baukasten"]') as HTMLElement;
  expect(kit).not.toBeNull();
  expect(kit.getAttribute('aria-pressed')).toBe('false');
  act(() => void fireEvent.click(kit));
  expect(kit.getAttribute('aria-pressed')).toBe('true');
  expect(middleHead().querySelector('[data-window-subject]')?.textContent).toBe('Baukasten');
  const empty = document.querySelector('[data-dock-middle-body] [data-frame-kit-empty]') as HTMLElement;
  expect(empty.textContent).toContain(T.kit.noProject);
  act(() => void fireEvent.click(empty.querySelector('button') as HTMLElement));
  expect(document.querySelector('[data-dock-middle-body] [data-frame-empty]')).not.toBeNull();
  expect(middleHead().querySelector('[data-window-subject]')?.textContent).toBe(T.head.start);
});

it('with a project the middle head has the same buttons: only Vollbild (Lindenhof)', async () => {
  render(<FrameLayout search="?beispiel=lindenhof" />);
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
  const buttons = [...document.querySelectorAll('[data-dock-middle-head] [data-dock-middle-buttons] button')];
  expect(buttons.map((b) => b.hasAttribute('data-dock-middle-full'))).toEqual([true]);
  expect(document.querySelector('[data-dock-middle-head] [data-dock-lock], [data-dock-middle-head] [data-dock-to], [data-dock-middle-head] [data-window-close]')).toBeNull();
}, 90000);
