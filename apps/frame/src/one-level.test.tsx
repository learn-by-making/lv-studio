// @vitest-environment jsdom
/**
 * NE3 (NC3 „Checks“): the Fahrplan, the window „Workflow“ and the Baukasten show one level, on both levels —
 * the open Workflow and, one level up, the Workflows of the Vergabeeinheit. For every example their
 * Bausteine are the same set in the same order, and stay so after a Workflow is added and after a
 * Baustein is put in and taken out. The order is the one derivation's (`levelView`, the order of the run).
 */
import 'fake-indexeddb/auto';
import { EXAMPLE_PROJECTS, exampleExisting, useStack, useStore } from '@lv-studio/app-state';
import { closeProject, loadExampleFiles } from '@lv-studio/gemeinsam/app';
import { KIT_WINDOW_ID, navigate, select, TRANSIT_WINDOW_ID } from '@lv-studio/gemeinsam/dock';
import { levelView, WORKFLOW_NODE_ID } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FRAME_START, useFrame } from './design.js';
import { FrameLayout, STATIONS_WINDOW_ID } from './layout.js';
import { BEISPIEL_DATEIEN } from './lib/beispiele-daten.gen.js';

const T_OUT = { timeout: 30000 };

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  useFrame.setState({ ...FRAME_START, theme: 'hell', stationsView: 'ablauf' });
});

afterEach(() => {
  cleanup();
  closeProject();
  select(null);
});

const win = (id: string) => document.querySelector(`[data-window="${id}"]`) as HTMLElement | null;
const ids = (els: Iterable<Element>, attr: string) => [...els].map((e) => e.getAttribute(attr) ?? '');

/** What each of the three shows now, by block id, in the order drawn. */
function shown() {
  const path = useStore.getState().kitPath;
  const kit = ids(document.querySelectorAll('[data-frame-kit] [data-bk-ebene] > [data-node]'), 'data-node');
  const fahrplan = ids(win(TRANSIT_WINDOW_ID)?.querySelectorAll('[data-stop]') ?? [], 'data-stop');
  const strip = win(STATIONS_WINDOW_ID);
  // One level up the window lists the Workflows (and the blocks „Ohne Workflow“); in a Workflow its Bausteine.
  const window =
    path.length === 0
      ? [...ids(strip?.querySelectorAll('[data-workflow-item] > [data-workflow-tab]') ?? [], 'data-workflow-tab'), ...ids(strip?.querySelectorAll('[data-outside-block]') ?? [], 'data-outside-block')]
      : ids(strip?.querySelectorAll('[data-workflow-item][data-open] [data-lv-station]') ?? [], 'data-lv-station');
  return { kit, fahrplan, window, level: levelView(useStore.getState().workflow, path).blocks.map((b) => b.id) };
}

/** The three agree with the level and with each other (the window one level up: its Workflows first, then „Ohne Workflow“). */
async function expectOne(where: string) {
  await waitFor(() => {
    const s = shown();
    expect(s.kit, `${where}: Baukasten`).toEqual(s.level);
    expect(s.fahrplan, `${where}: Fahrplan`).toEqual(s.level);
    const upper = useStore.getState().kitPath.length === 0;
    const nodes = new Set(useStore.getState().workflow.blocks.filter((b) => b.definition === WORKFLOW_NODE_ID).map((b) => b.id));
    const expected = upper ? [...s.level.filter((id) => nodes.has(id)), ...s.level.filter((id) => !nodes.has(id))] : s.level;
    expect(s.window, `${where}: Fenster „Workflow“`).toEqual(expected);
  }, T_OUT);
}

/** A Workflow opened shows its page in the middle: the Baukasten is put back there to be compared. */
async function kitBack() {
  if (!document.querySelector('[data-frame-kit]')) act(() => void fireEvent.click(document.querySelector(`[data-dock-toggle="${KIT_WINDOW_ID}"]`) as HTMLElement));
  await waitFor(() => expect(document.querySelector('[data-frame-kit]')).toBeTruthy(), T_OUT);
}

async function open(example: string) {
  render(<FrameLayout />);
  await act(async () => void (await loadExampleFiles(example as (typeof EXAMPLE_PROJECTS)[number]['id'], BEISPIEL_DATEIEN)));
  await waitFor(() => expect(useStack.getState().activeTrack).toBeTruthy(), T_OUT);
  const track = useStack.getState().stack?.tracks.find((t) => t.id === useStack.getState().activeTrack);
  if (track?.phase !== 'lv-erstellung') throw new Error('keine LV-Erstellung offen');
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
  if (!win(TRANSIT_WINDOW_ID)) act(() => void fireEvent.click(document.querySelector(`[data-dock-toggle="${TRANSIT_WINDOW_ID}"]`) as HTMLElement));
  act(() => void fireEvent.click(document.querySelector(`[data-dock-toggle="${KIT_WINDOW_ID}"]`) as HTMLElement));
  await waitFor(() => expect(document.querySelector('[data-frame-kit] [data-bk-ebene] > [data-node]')).toBeTruthy(), T_OUT);
  return track;
}

describe('the Fahrplan, the window „Workflow“ and the Baukasten show one level (NE3)', () => {
  for (const example of EXAMPLE_PROJECTS.filter((e) => exampleExisting(e.id, BEISPIEL_DATEIEN)).map((e) => e.id)) {
    it(`${example}: the open Workflow and one level up, the same Bausteine in the same order`, async () => {
      const track = await open(example);
      // The open Workflow (the default).
      expect(useStore.getState().kitPath).toEqual([useStack.getState().activeNode]);
      await expectOne(`${example}, Workflow`);
      // One level up, from the Fahrplan's row: the Baukasten goes with it.
      act(() => void fireEvent.click(win(TRANSIT_WINDOW_ID)?.querySelector('[data-net-level-up]') as HTMLElement));
      expect(useStore.getState().kitPath).toEqual([]);
      await expectOne(`${example}, eine Ebene höher`);
      // Each Workflow, entered from the Fahrplan's stop: all three follow.
      for (const node of useStore.getState().workflow.blocks.filter((b) => b.definition === WORKFLOW_NODE_ID)) {
        act(() => navigate({ kind: 'workflow', phase: track.phase, track: track.id, trade: track.trade ?? null, node: node.id, station: null }));
        await waitFor(() => expect(useStore.getState().kitPath).toEqual([node.id]), T_OUT);
        await kitBack();
        await expectOne(`${example}, ${node.label ?? node.id}`);
      }
    }, 120000);
  }

  it('stays one after a Workflow is added, and after a Baustein is put in and taken out, on both levels', async () => {
    const track = await open('lerchenbuehl');
    // A Workflow added (as „+ Workflow“ adds one) while one level up: it is in all three.
    act(() => useStore.getState().kitJump([]));
    let added = '';
    act(() => {
      const r = useStack.getState().workflowAddEmpty('Neuer Workflow');
      if (!r.ok) throw new Error(r.reason);
      added = r.id;
    });
    await expectOne('nach dem neuen Workflow, eine Ebene höher');
    expect(shown().fahrplan).toContain(added);
    // Opened: its IN and OUT in all three.
    act(() => navigate({ kind: 'workflow', phase: track.phase, track: track.id, trade: track.trade ?? null, node: added, station: null }));
    await waitFor(() => expect(useStore.getState().kitPath).toEqual([added]), T_OUT);
    await kitBack();
    await expectOne('im neuen Workflow');
    // A Baustein put in the open Workflow and taken out again.
    const main = useStore.getState().workflow.blocks.find((b) => b.definition === WORKFLOW_NODE_ID && levelView(useStore.getState().workflow, [b.id]).blocks.some((x) => x.definition === 'lv'));
    if (!main) throw new Error('kein Workflow mit dem LV');
    act(() => navigate({ kind: 'workflow', phase: track.phase, track: track.id, trade: track.trade ?? null, node: main.id, station: null }));
    await waitFor(() => expect(useStore.getState().kitPath).toEqual([main.id]), T_OUT);
    await kitBack();
    const before = shown().level;
    act(() => void fireEvent.click(document.querySelector('[data-bk-hinzufuegen]') as HTMLElement));
    // A Baustein that fits here (a check of the LV).
    const fitting = () => document.querySelector('[data-kandidat="mengencheck"][data-passt="ja"]') as HTMLElement | null;
    await waitFor(() => expect(fitting()).toBeTruthy(), T_OUT);
    await act(async () => void fireEvent.click(fitting() as HTMLElement));
    await waitFor(() => expect(shown().level.length).toBe(before.length + 1), T_OUT);
    await expectOne('nach dem Einfügen');
    const put = shown().level.find((id) => !before.includes(id)) as string;
    expect(shown().fahrplan).toContain(put);
    // Taken out as „Entfernen“ takes it out (the store's one way).
    act(() => useStore.getState().removeBlockFromWorkflow(put));
    await waitFor(() => expect(shown().level).toEqual(before), T_OUT);
    await expectOne('nach dem Entfernen');
    // And one level up once more, the new Workflow still there.
    act(() => useStore.getState().kitJump([]));
    await expectOne('zum Schluss, eine Ebene höher');
    expect(shown().window).toContain(added);
  }, 120000);
});
