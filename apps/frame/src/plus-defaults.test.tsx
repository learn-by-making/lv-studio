// @vitest-environment jsdom
/**
 * NE6 in the frame: the plus adds a Workflow at any time, also in the Beta — the fertigen Workflows in a
 * group of their own and „Leerer Workflow …“ with a name — into the LV-Erstellung of the LV shown; the new
 * Workflow opens. Chosen as such, its row in „Eigenschaften“ chooses another Workflow's output as its input
 * (`[data-workflow-input]`), and the Baukasten shows that wire one level up.
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { closeProject, loadExampleFiles } from '@lv-studio/gemeinsam/app';
import { PROPERTIES_WINDOW_ID, select } from '@lv-studio/gemeinsam/dock';
import { TEXTS } from '@lv-studio/gemeinsam/texts';
import { betaCutOn, levelView, offeredDefaultWorkflows, workflowKindOf } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FRAME_START, useFrame } from './design.js';
import { FrameLayout } from './layout.js';
import { BEISPIEL_DATEIEN } from './lib/beispiele-daten.gen.js';
import { T } from './strings.js';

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

const plus = () => document.querySelector('[data-frame-add-workflow-button]') as HTMLElement;
const click = (el: Element | null) => act(() => void fireEvent.click(el as HTMLElement));
const nodes = () => useStore.getState().workflow.blocks.filter((b) => b.definition === 'workflow').map((b) => b.id);

async function open() {
  render(<FrameLayout />);
  await act(async () => void (await loadExampleFiles('lerchenbuehl', BEISPIEL_DATEIEN)));
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
}

it('in the Beta the plus offers the fertigen Workflows and an empty one; each goes in and opens', async () => {
  expect(betaCutOn()).toBe(true);
  await open();
  click(plus());
  const group = document.querySelector('[data-frame-add-workflow-default-group]') as HTMLElement;
  expect(group.getAttribute('aria-label')).toBe(T.add.defaults);
  expect([...group.querySelectorAll('[data-frame-add-workflow-default]')].map((b) => b.textContent)).toEqual(offeredDefaultWorkflows().map((d) => d.label));
  const before = nodes();
  click(document.querySelector('[data-frame-add-workflow-default="raeume-bodenbelag"]'));
  const added = nodes().filter((id) => !before.includes(id));
  expect(added).toEqual(['wf-raeume-bodenbelag']);
  await waitFor(() => expect(useStack.getState().activeNode).toBe('wf-raeume-bodenbelag'), T_OUT);
  // Nothing was wired outside by itself.
  expect(useStore.getState().workflow.connections.some((c) => c.from === 'wf-raeume-bodenbelag' || c.to === 'wf-raeume-bodenbelag')).toBe(false);

  // „Leerer Workflow …“ asks for its name in the menu.
  click(plus());
  click(document.querySelector('[data-frame-add-workflow-empty]'));
  const field = document.querySelector('[data-frame-add-workflow-name] input') as HTMLInputElement;
  act(() => void fireEvent.change(field, { target: { value: 'Eigene Prüfung' } }));
  act(() => void fireEvent.submit(document.querySelector('[data-frame-add-workflow-name]') as HTMLElement));
  const empty = useStore.getState().workflow.blocks.find((b) => b.label === 'Eigene Prüfung');
  expect(empty).toBeDefined();
  await waitFor(() => expect(useStack.getState().activeNode).toBe(empty?.id), T_OUT);
}, 90000);

it('a Workflow chosen as such takes another Workflow’s output in „Eigenschaften“; the Baukasten shows the wire one level up', async () => {
  await open();
  click(plus());
  click(document.querySelector('[data-frame-add-workflow-default="preise-schaetzen"]'));
  await waitFor(() => expect(useStack.getState().activeNode).toBe('wf-preise-schaetzen'), T_OUT);
  const track = useStack.getState().activeTrack as string;
  act(() => select({ kind: 'workflow', track, node: 'wf-preise-schaetzen' }));
  const props = () => document.querySelector(`[data-window="${PROPERTIES_WINDOW_ID}"]`) as HTMLElement;
  await waitFor(() => expect(props().querySelector('[data-workflow-inputs="wf-preise-schaetzen"]')).toBeTruthy(), T_OUT);
  const choice = props().querySelector('[data-workflow-input="0"] select') as HTMLSelectElement;
  const assembly = useStore.getState().workflow.blocks.find((b) => workflowKindOf(b) === 'lv-assembly');
  const word = TEXTS.workflowTabs.inputFromWorkflow(assembly?.label ?? '', 'LV');
  const option = [...choice.options].find((o) => o.textContent === word);
  expect(option).toBeDefined();
  act(() => void fireEvent.change(choice, { target: { value: option?.value } }));
  const top = levelView(useStore.getState().workflow, []);
  expect(top.wires.some((w) => w.from === assembly?.id && w.to === 'wf-preise-schaetzen')).toBe(true);
  // The stack holds the same graph (tabs, Fahrplan and the Projekt-Browser read it there).
  const stacked = useStack.getState().stack?.tracks.find((t) => t.id === track)?.workflow;
  expect(stacked?.connections.some((c) => c.from === assembly?.id && c.to === 'wf-preise-schaetzen')).toBe(true);
}, 90000);
