// @vitest-environment jsdom
/**
 * „Oberfläche öffnen“ on an LVZ whose LV is already in the middle would change nothing
 * to see, so the status line names it and the middle flashes once. Only while the middle is in sight: from the
 * Baukasten filling it the page comes into sight, and nothing is said (NF2).
 */
import { useStack } from '@lv-studio/app-state';
import { closeProject } from '@lv-studio/gemeinsam/app';
import { KIT_WINDOW_ID, showKitSidebar } from '@lv-studio/gemeinsam/dock';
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
});

const said = () => JSON.stringify(useFrame.getState().said ?? '');

it('„Oberfläche öffnen“ on the LVZ whose LV is shown says it is open and flashes the middle (Lindenhof)', async () => {
  render(<FrameLayout search="?beispiel=lindenhof" />);
  await waitFor(() => expect(useStack.getState().activeTrack).toContain('lv-erstellung'), T_OUT);
  act(() => void fireEvent.click(document.querySelector(`[data-dock-toggle="${KIT_WINDOW_ID}"]`) as HTMLElement));
  // Docked at the top (Escape leaves Vollbild): the LV stays in sight under it.
  act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
  const open = () => document.querySelector('[data-work-open="lv"]') as HTMLElement | null;
  await waitFor(() => expect(open()).toBeTruthy(), T_OUT);
  await act(async () => void fireEvent.click(open() as HTMLElement));
  await waitFor(() => expect(said()).toMatch(/LV Bodenbelag ist schon offen/), T_OUT);
  expect(document.querySelector('[data-dock-middle]')?.hasAttribute('data-shown-again')).toBe(true);
});
