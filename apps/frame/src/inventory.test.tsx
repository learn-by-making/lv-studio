// @vitest-environment jsdom
/**
 * The function inventory (`inventory.ts`) against the rendered frame: every entry with a place
 * today is found there — an element after its stage and openers, a key on the element that takes
 * it (and the test that presses it), or a function another test file checks; an entry the frame
 * cannot show here says why. The ids are unique and every step is a known one.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeUrl } from 'node:url';
import { useStack, useStore } from '@lv-studio/app-state';
import { closeProject } from '@lv-studio/gemeinsam/app';
import { KIT_WINDOW_ID, PROPERTIES_WINDOW_ID, select, showLvGrid } from '@lv-studio/gemeinsam/dock';
import { clickNode } from '@lv-studio/gemeinsam/node-check';
import { setBetaCut } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { FRAME_START, useFrame } from './design.js';
import {
  type ElementFinder,
  type ElsewhereFinder,
  FRAME_INVENTORY,
  type Finder,
  type KeyFinder,
  type Opener,
  type Stage,
  type Step,
} from './inventory.js';
import { FrameLayout } from './layout.js';

// As in functions.test.tsx: the plus offers the palette only with the Beta's cut lifted.
beforeAll(() => setBetaCut(false));
afterAll(() => setBetaCut(true));

const T_OUT = { timeout: 30000 };
const ROOT = fileURLToPath(new NodeUrl('../../../', import.meta.url));
const STEPS: readonly Step[] = ['look', 'frame', 'windows', 'left', 'table', 'kit', 'skins'];
const STAGES: readonly Stage[] = ['empty', 'start', 'lv', 'row', 'baum', 'kit', 'node'];

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  useFrame.setState({ ...FRAME_START, legend: false, theme: 'hell', stationsView: 'stationen' });
});

afterEach(() => {
  cleanup();
  closeProject();
  select(null);
});

const isKey = (f: Finder): f is KeyFinder => 'keys' in f;
const isElement = (f: Finder): f is ElementFinder => 'selector' in f;
const isElsewhere = (f: Finder): f is ElsewhereFinder => !isKey(f) && !isElement(f);
const placed = FRAME_INVENTORY.flatMap((e) =>
  'region' in e.today ? [{ id: e.id, find: e.today.find }] : [],
);
const stageOf = (f: Finder): Stage | null => (isElement(f) || isKey(f) ? f.stage : null);
const q = (selector: string) => document.querySelector(selector);
const pause = () => act(() => new Promise<void>((r) => setTimeout(r, 60)));

it('the ids are unique kebab-case, every step is known, every gap says why', () => {
  const ids = FRAME_INVENTORY.map((e) => e.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const e of FRAME_INVENTORY) {
    expect(e.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(e.name.trim()).not.toBe('');
    if (e.step !== null) expect(STEPS).toContain(e.step);
    if ('gap' in e.today) expect(e.today.gap.trim().length).toBeGreaterThan(10);
  }
});

it('a function checked by another test, or a key: that test exists and presses or finds it', () => {
  for (const { id, find } of placed) {
    if (isElement(find)) continue;
    const text = readFileSync(`${ROOT}${find.checkedIn}`, 'utf8');
    expect(text.includes(find.probe), `${id}: ${find.checkedIn} has no „${find.probe}“`).toBe(true);
  }
  expect(placed.filter((p) => isElsewhere(p.find)).length).toBeGreaterThan(0);
});

/** Click (or double-click) the openers in order. */
async function open(openers: readonly Opener[]): Promise<void> {
  for (const o of openers) {
    const sel = typeof o === 'string' ? o : o.dblclick;
    const el = q(sel) as HTMLElement | null;
    expect(el, `opener ${sel}`).toBeTruthy();
    await act(async () => {
      if (typeof o === 'string') fireEvent.click(el as HTMLElement, { detail: 1 });
      else fireEvent.doubleClick(el as HTMLElement);
    });
  }
}

/** Close what an opener opened: Escape first, then the first opener once more if it still says it is open. */
async function close(f: ElementFinder): Promise<void> {
  if (!f.open) return;
  act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
  const first = f.open[0];
  const opener = typeof first === 'string' ? (q(first) as HTMLElement | null) : null;
  if (
    opener &&
    (opener.getAttribute('aria-expanded') === 'true' ||
      (opener.getAttribute('aria-pressed') === 'true' &&
        opener.hasAttribute('data-lv-grid-typing-button')))
  ) {
    act(() => void fireEvent.click(opener, { detail: 1 }));
  }
}

/** Bring the frame to a stage (the stages come in the order of `STAGES`). */
async function reach(stage: Stage): Promise<void> {
  if (stage === 'empty') {
    render(<FrameLayout search="" />);
    await waitFor(() => expect(q('[data-frame-empty]')).toBeTruthy(), T_OUT);
    return;
  }
  if (stage === 'start') {
    cleanup();
    closeProject();
    render(<FrameLayout search="?beispiel=lindenhof" />);
    await waitFor(() => expect(useStack.getState().activeTrack).toContain('lv-erstellung'), T_OUT);
    await waitFor(() => expect(q('[data-workflow-tab]')).toBeTruthy(), T_OUT);
    await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
    await waitFor(() => expect(q('[data-run-progress]')).toBeNull(), { timeout: 70000 });
    return;
  }
  if (stage === 'lv') {
    await act(async () => void showLvGrid());
    await waitFor(
      () => {
        expect(q('[data-run-progress]')).toBeNull();
        expect(
          document.querySelectorAll('[data-dock-middle] tr[data-lv-grid-row="position"]').length,
        ).toBeGreaterThan(0);
      },
      { timeout: 70000 },
    );
    return;
  }
  if (stage === 'row') {
    const cell = q(
      '[data-dock-middle] tr[data-lv-grid-row="position"] td[data-lv-grid-cell="short"]',
    ) as HTMLElement;
    act(() => void fireEvent.mouseDown(cell));
    await waitFor(
      () => expect(q(`[data-window="${PROPERTIES_WINDOW_ID}"] [data-lv-row-details]`)).toBeTruthy(),
      T_OUT,
    );
    return;
  }
  if (stage === 'baum') {
    act(
      () =>
        void fireEvent.click(
          q('[data-dock-middle] [data-lv-grid-view-button="baum"]') as HTMLElement,
        ),
    );
    await waitFor(
      () =>
        expect(q('[data-dock-middle] [data-lv-grid]')?.getAttribute('data-lv-grid-view')).toBe(
          'baum',
        ),
      T_OUT,
    );
    return;
  }
  if (stage === 'kit') {
    act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
    act(() => void fireEvent.click(q(`[data-dock-toggle="${KIT_WINDOW_ID}"]`) as HTMLElement));
    await pause();
    await waitFor(
      () => expect(q("[data-frame-kit] [data-node]")).toBeTruthy(),
      T_OUT,
    );
    return;
  }
  // node: the first Baustein of the level the Baukasten shows.
  const id = q("[data-frame-kit] [data-node]")?.getAttribute('data-node') as string;
  clickNode(id);
  await pause();
  await waitFor(
    () =>
      expect(
        q(`[data-window="${PROPERTIES_WINDOW_ID}"] [data-properties-kind="block"]`),
      ).toBeTruthy(),
    T_OUT,
  );
}

it('every function with a place today is found there in the frame with the Lindenhof example', async () => {
  const missing: string[] = [];
  for (const stage of STAGES) {
    await reach(stage);
    for (const { id, find } of placed) {
      if (stageOf(find) !== stage) continue;
      if (isKey(find)) {
        if (!q(find.scope)) missing.push(`${id}: no ${find.scope} for ${find.keys}`);
        continue;
      }
      if (!isElement(find)) continue;
      if (find.open) await open(find.open);
      if (!q(find.selector)) missing.push(`${id}: ${find.selector}`);
      await close(find);
    }
  }
  expect(missing).toEqual([]);
  // Nothing in the store was changed by looking.
  expect(useStore.getState().project).not.toBeNull();
}, 240000);
