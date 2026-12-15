// @vitest-environment jsdom
/**
 * The skins: Einstellungen → Darstellung → Skin lists the four by their working names, a choice is worn
 * on `<html>` and remembered in this browser (no project format), and a skin changes only the look:
 * the DOM of a fixed place (the example's table, and Einstellungen opened) is the same in every skin.
 */
import { useStack } from '@lv-studio/app-state';
import { closeProject } from '@lv-studio/gemeinsam/app';
import { select } from '@lv-studio/gemeinsam/dock';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FRAME_SKINS, FRAME_START, type FrameSkin, rememberedSkin, SKIN_ATTR, SKIN_KEY, useFrame } from './design.js';
import { FrameLayout, frameGrid } from './layout.js';
import { T } from './strings.js';

const T_OUT = { timeout: 30000 };

const startState = (skin: FrameSkin) =>
  useFrame.setState({ ...FRAME_START, legend: false, theme: 'hell', skin, stationsView: 'ablauf', density: 'kompakt', browserOrder: 'ava' });

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  startState('standard');
});

afterEach(() => {
  cleanup();
  frameGrid.view.set({ editing: null, unlockAsk: null });
  closeProject();
  select(null);
});

async function demo() {
  render(<FrameLayout search="?beispiel=lindenhof" />);
  await waitFor(() => expect(useStack.getState().activeTrack).toContain('lv-erstellung'), T_OUT);
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
  await waitFor(() => expect(document.querySelector('[data-dock-middle] [data-lv-grid] tr[data-lv-grid-row="position"]')).not.toBeNull(), T_OUT);
}

const settings = () => document.querySelector('[data-window="einstellungen"]') as HTMLElement;
const openSettings = () => act(() => void fireEvent.click(document.querySelector('[data-rail-item="einstellungen"]') as HTMLElement));

it('Einstellungen → Darstellung → Skin: the four by their working names; a choice is worn on <html>, remembered, and comes back', async () => {
  await demo();
  const html = document.documentElement;
  expect(html.getAttribute(SKIN_ATTR)).toBe('standard');
  openSettings();
  const choice = settings().querySelector('[data-settings-skin] select') as HTMLSelectElement;
  expect([...choice.options].map((o) => o.textContent)).toEqual(['Standard', 'System OS', 'System MS', 'Architekt']);
  expect(choice.value).toBe('standard');
  // The gap of the evening is the tooltip of the skin's choice (NF8a), the same words for every skin; no sentence under it.
  expect(choice.getAttribute('title')).toBe(T.settings.skinTip);
  expect(settings().textContent).not.toContain(T.settings.skinTip);
  act(() => void fireEvent.change(choice, { target: { value: 'architekt' } }));
  expect(html.getAttribute(SKIN_ATTR)).toBe('architekt');
  expect(useFrame.getState().skin).toBe('architekt');
  expect(localStorage.getItem(SKIN_KEY)).toBe('architekt');
  expect(rememberedSkin()).toBe('architekt');
  // Back to Standard, the default.
  act(() => void fireEvent.change(choice, { target: { value: 'standard' } }));
  expect(html.getAttribute(SKIN_ATTR)).toBe('standard');
  expect(localStorage.getItem(SKIN_KEY)).toBe('standard');
}, 90000);

it('Standard at the first start, and for a remembered name no skin has', () => {
  expect(rememberedSkin()).toBe('standard');
  localStorage.setItem(SKIN_KEY, 'macos');
  expect(rememberedSkin()).toBe('standard');
  for (const skin of FRAME_SKINS) {
    localStorage.setItem(SKIN_KEY, skin);
    expect(rememberedSkin()).toBe(skin);
  }
});

/** The page as the planner's parts wrote it: the frame's DOM, without what is on `<html>`. */
const dom = () => document.body.innerHTML;

it('a skin changes only the look: the DOM of the table and of Einstellungen is the same in all four skins', async () => {
  const seen: Record<string, { table: string; settings: string }> = {};
  for (const skin of FRAME_SKINS) {
    localStorage.clear();
    localStorage.setItem(SKIN_KEY, skin);
    startState(skin);
    await demo();
    expect(document.documentElement.getAttribute(SKIN_ATTR)).toBe(skin);
    const table = dom();
    openSettings();
    await waitFor(() => expect(settings().querySelector('[data-settings-skin] select')).not.toBeNull(), T_OUT);
    expect((settings().querySelector('[data-settings-skin] select') as HTMLSelectElement).value).toBe(skin);
    seen[skin] = { table, settings: dom() };
    cleanup();
    frameGrid.view.set({ editing: null, unlockAsk: null });
    closeProject();
    select(null);
  }
  const standard = seen.standard;
  expect(standard?.table.length).toBeGreaterThan(10000);
  for (const skin of FRAME_SKINS) {
    expect(seen[skin]?.table, `${skin}: the table`).toBe(standard?.table);
    expect(seen[skin]?.settings, `${skin}: Einstellungen`).toBe(standard?.settings);
  }
}, 180000);
