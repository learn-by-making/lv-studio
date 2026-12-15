// @vitest-environment jsdom
/**
 * NE16.4 (found in NE3): a Workflow that holds only IN and OUT said „Dieser Workflow hat noch keine
 * Bausteine“ and „Bausteine 0“ while the Fahrplan and the window „Workflow“ showed IN and OUT. The words
 * now name the two: on its page and in „Eigenschaften“ of the Workflow chosen as such.
 */
import 'fake-indexeddb/auto';
import { useStack, useStore } from '@lv-studio/app-state';
import { closeProject, loadExampleFiles } from '@lv-studio/gemeinsam/app';
import { navigate, PROPERTIES_WINDOW_ID, select } from '@lv-studio/gemeinsam/dock';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FRAME_START, useFrame } from './design.js';
import { FrameLayout } from './layout.js';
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

it('a Workflow with only IN and OUT says so on its page and in „Eigenschaften“', async () => {
  render(<FrameLayout />);
  await act(async () => void (await loadExampleFiles('lerchenbuehl', BEISPIEL_DATEIEN)));
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
  const track = useStack
    .getState()
    .stack?.tracks.find((t) => t.id === useStack.getState().activeTrack);
  if (!track) throw new Error('kein Workflow offen');
  act(() => useStore.getState().kitJump([]));
  let added = '';
  act(() => {
    const r = useStack.getState().workflowAddEmpty('Nur Rand');
    if (!r.ok) throw new Error(r.reason);
    added = r.id;
  });
  act(() =>
    navigate({
      kind: 'workflow',
      phase: track.phase,
      track: track.id,
      trade: track.trade ?? null,
      node: added,
      station: null,
    }),
  );
  const intro = () => document.querySelector(`[data-workflow-intro="${added}"]`);
  await waitFor(() => expect(intro()).toBeTruthy(), T_OUT);
  expect(intro()?.textContent).toContain('außer IN und OUT noch keine Bausteine');
  // Said once, as „außer IN und OUT“, never as the plain „noch keine Bausteine“ too.
  expect(intro()?.textContent?.split('noch keine Bausteine')).toHaveLength(2);

  act(() => select({ kind: 'workflow', track: track.id, node: added }));
  const props = () =>
    document.querySelector(`[data-window="${PROPERTIES_WINDOW_ID}"]`) as HTMLElement;
  const count = () =>
    props()?.querySelector('[data-properties-workflow="stations"]')?.textContent ?? '';
  await waitFor(() => expect(count()).toContain('nur IN und OUT'), T_OUT);
  expect(count()).not.toMatch(/\b0\b/);
}, 90000);
