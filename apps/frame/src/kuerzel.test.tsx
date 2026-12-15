// @vitest-environment jsdom
/**
 * A Kürzel stands only in the Baukasten (the maintainer, 07.12.2026). The short codes of the blocks
 * (LVZ, LST, IFC …) and of the families (POS, LIS …), as a plaque or as text, appear only in the
 * Baukasten view in the middle and in its catalogue „Baustein einfügen“; never in the working surface:
 * not in a window's head, not in „Eigenschaften“ (its tabs included), not in the windows of the rails,
 * not in the status line. The signs of the Arten (◇ □ ■ △ ○) are no Kürzel and stay; the names of the
 * blocks stay.
 *
 * Since NE3 the Fahrplan draws no plaques either (one line, the signs of the Arten, the names): no
 * exception is left.
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { closeProject } from '@lv-studio/gemeinsam/app';
import { select } from '@lv-studio/gemeinsam/dock';
import { BLOCKS, FAMILIES } from '@lv-studio/workflow';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FRAME_START, useFrame } from './design.js';
import { FrameLayout } from './layout.js';

const T_OUT = { timeout: 30000 };

/**
 * Every Kürzel, but those that are also a word of the interface: „LV“ (the Leistungsverzeichnis), „AVA“,
 * the file formats „PDF“ and „IFC“, and „IN“ and „OUT“, which are the names of two blocks. Their plaques
 * are still found by their attribute.
 */
const WORDS = new Set(['LV', 'AVA', 'PDF', 'IFC', 'IN', 'OUT']);
const CODES = new Set([...BLOCKS.map((b) => b.code), ...FAMILIES.map((f) => f.code)].filter((c): c is string => !!c && !WORDS.has(c)));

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

/** Where a Kürzel is drawn outside the Baukasten, as „what: text @ where“. */
function kuerzelShown(): string[] {
  const found: string[] = [];
  const where = (e: Element) => e.closest('[data-window]')?.getAttribute('data-window') ?? e.closest('[data-dock-status], [data-dock-top], [data-dock-middle]')?.tagName ?? 'body';
  for (const e of document.querySelectorAll('[data-kit-plaque], [data-node-code], [data-code], [data-plaque], [data-plaque-key]')) {
    found.push(`plaque: ${e.textContent} @ ${where(e)}`);
  }
  for (const e of document.querySelectorAll('body *')) {
    const own = [...e.childNodes]
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent ?? '')
      .join('')
      .trim();
    const first = own.split(/[\s·:]/)[0] ?? '';
    if (CODES.has(own) || (CODES.has(first) && /^[A-Z]{2,3} ·/.test(own))) found.push(`text: ${own} @ ${where(e)}`);
    for (const a of ['title', 'aria-label']) {
      const v = e.getAttribute(a)?.trim() ?? '';
      if (CODES.has(v) || [...v.matchAll(/(?:^|[„(\s])([A-Z]{2,3}) ·/g)].some((m) => CODES.has(m[1] ?? ''))) found.push(`${a}: ${v} @ ${where(e)}`);
    }
  }
  return found;
}

const click = (selector: string) => act(() => void document.querySelector<HTMLElement>(selector)?.click());
const pause = () => act(() => new Promise((r) => setTimeout(r, 30)));

it('no Kürzel outside the Baukasten: rails, their windows, „Eigenschaften“ of a position, the table and a Baustein (every tab), the status line (Lindenhof)', async () => {
  render(<FrameLayout search="?beispiel=lindenhof" />);
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
  expect(useFrame.getState().kitLarge).toBe(false);
  const seen: string[] = [];
  const look = (step: string) => seen.push(...kuerzelShown().map((x) => `${step}: ${x}`));
  look('start');
  // Every window of both rails, one after the other (a second click closes it again).
  const rails = [...document.querySelectorAll('[data-rail-item]')].map((e) => e.getAttribute('data-rail-item'));
  expect(rails.length).toBeGreaterThan(8);
  for (const r of rails) {
    click(`[data-rail-item="${r}"]`);
    await pause();
    look(`rail ${r}`);
  }
  // The last tool shown (the Wandler) takes „Eigenschaften“ while it is shown: close it, the LV comes back.
  if (document.querySelector('[data-rail-item="wandler"][aria-pressed="true"]')) click('[data-rail-item="wandler"]');
  if (!document.querySelector('[data-window="eigenschaften"]')) click('[data-rail-item="eigenschaften"]');
  // The window „Workflow“ sorted by „Ablauf“ and by „Art“ (NE2.2): the sign of the Art, never a Kürzel.
  if (!document.querySelector('[data-window="stationen"]')) click('[data-rail-item="stationen"]');
  click('[data-frame-stations-view-button="art"]');
  await pause();
  expect(document.querySelector('[data-tab-view="art"] [data-station-group]')).not.toBeNull();
  look('Workflow nach Art');
  click('[data-frame-stations-view-button="ablauf"]');
  await pause();
  expect(document.querySelector('[data-tab-view="ablauf"] [data-station-run]')).not.toBeNull();
  look('Workflow nach Ablauf');
  // „Eigenschaften“ of a position (every tab), of the table (every tab) and of a Baustein (every tab).
  const p = useStore.getState().project?.positions.find((x) => x.oz && !x.flags.isRemoved) as { key: string };
  act(() => select({ kind: 'position', key: p.key }));
  const tabs = async (what: string) => {
    const all = [...document.querySelectorAll<HTMLElement>('[data-window="eigenschaften"] [data-properties-tab]')];
    expect(all.length).toBeGreaterThan(1);
    for (const t of all) {
      act(() => t.click());
      await pause();
      look(`${what}, tab ${t.getAttribute('data-properties-tab')}`);
    }
  };
  await tabs('position');
  act(() => select({ kind: 'table' }));
  await tabs('table');
  const track = useStack.getState().activeTrack as string;
  act(() => select({ kind: 'block', track, node: 'wf-planning', id: 'liste-raeume', reportId: 'wf-planning/liste-raeume' }));
  await waitFor(() => expect(document.querySelector('[data-window="eigenschaften"] [data-properties-kind="block"]')).not.toBeNull(), T_OUT);
  await tabs('block');
  expect(seen).toEqual([]);
  // The Baukasten keeps them: its blocks carry their Kürzel.
  click('[data-dock-top] [data-dock-toggle="baukasten"]');
  await waitFor(() => expect(document.querySelector('[data-window="baukasten"] [data-node-code]')).not.toBeNull(), T_OUT);
}, 120000);
