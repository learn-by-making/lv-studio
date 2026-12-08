// @vitest-environment jsdom
/**
 * A click on a file under a Baustein opens the file preview in the frame,
 * as its title says — one floating window per file, closed again by its ✕.
 */
import { useStack, useStore } from '@lv-studio/app-state';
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

it('a file under a Baustein opens its preview window, and ✕ closes it', async () => {
  render(<FrameLayout search="?demo=1" />);
  await waitFor(() => expect(useStack.getState().activeTrack).toContain('lv-erstellung'), T_OUT);
  act(() => useStore.getState().kitJump([]));
  act(() => void fireEvent.click(document.querySelector(`[data-dock-toggle="${KIT_WINDOW_ID}"]`) as HTMLElement));
  const kit = () => document.querySelector("[data-frame-kit]") as HTMLElement | null;
  await waitFor(() => expect(kit()?.querySelector('[data-kn-datei]')).toBeTruthy(), T_OUT);
  const line = kit()?.querySelector('[data-kn-datei]') as HTMLElement;
  const name = line.getAttribute('data-kn-datei') as string;
  expect(document.querySelector('[data-preview]')).toBeNull();
  act(() => void fireEvent.click(line));
  const preview = await waitFor(() => {
    const p = [...document.querySelectorAll('[data-preview]')].find((e) => e.getAttribute('data-preview') === name);
    expect(p).toBeTruthy();
    return p as HTMLElement;
  });
  const frame = preview.closest('[data-window]') as HTMLElement;
  expect(frame.textContent).toContain(name);
  act(() => void fireEvent.click(frame.querySelector('[data-window-close]') as HTMLElement));
  expect([...document.querySelectorAll('[data-preview]')].some((e) => e.getAttribute('data-preview') === name)).toBe(false);
});
