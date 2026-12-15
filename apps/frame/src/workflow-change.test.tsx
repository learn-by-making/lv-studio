// @vitest-environment jsdom
/**
 * Everything follows the open Workflow. „Eigenschaften“ drops a
 * selection left over from another Workflow and shows the open Workflow itself; „Hinweise“ lists
 * the open Workflow's notices and the other Workflows as one line each; the window „Workflow“ lists the
 * open Workflow's Bausteine or steps for every kind, selectable; „Grundlagen“ shows what is loaded.
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { closeProject, emptyProject, loadExampleFiles } from '@lv-studio/gemeinsam/app';
import { navigate, select, selectionNow } from '@lv-studio/gemeinsam/dock';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FRAME_START, useFrame } from './design.js';
import { FrameLayout } from './layout.js';
import { BEISPIEL_DATEIEN } from './lib/beispiele-daten.gen.js';
import { LOADED_STANDS_WORDS, T, TAB_WORDS } from './strings.js';

const T_OUT = { timeout: 30000 };

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  useFrame.setState({ ...FRAME_START, legend: false, theme: 'hell', stationsView: 'ablauf' });
});

afterEach(() => {
  cleanup();
  closeProject();
});

/** Lindenhof, loaded to its end before the test jumps anywhere (a jump made while it loads is undone by its start step). */
async function demo() {
  render(<FrameLayout />);
  await act(async () => void (await loadExampleFiles('lindenhof', BEISPIEL_DATEIEN)));
  await waitFor(() => expect(useStack.getState().activeTrack).toContain('lv-erstellung'), T_OUT);
  await waitFor(() => expect(document.querySelector('[data-workflow-tab]')).toBeTruthy(), T_OUT);
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
}

/** „Dateien“ in the left rail: the Grundlagen. */
const openTab = () => document.querySelector('[data-top-tabs-list] [data-top-tab][aria-selected="true"]')?.querySelector('[data-top-tab-label]')?.textContent ?? null;
const tab = (phase: string) => document.querySelector(`[data-top-tabs-list] [data-top-tab="${phase}"]`) as HTMLElement;
const properties = () => document.querySelector('[data-properties]') as HTMLElement | null;
const strip = () => document.querySelector('[data-tab-strip]') as HTMLElement;
const lvTrack = () => useStack.getState().stack?.tracks.find((t) => t.phase === 'lv-erstellung')?.id;

it('„Eigenschaften“: a Station chosen in the LV-Erstellung is dropped on going to Vergabe; the window shows the open Workflow', async () => {
  await demo();
  // Another Workflow of the LV-Erstellung by its tab (NF1: one tab per Workflow): „Eigenschaften“ shows it, chosen as such (NE1.3).
  const second = [...document.querySelectorAll('[data-top-tabs-list] [data-top-tab="lv-erstellung"]')][1] as HTMLElement;
  await act(async () => void fireEvent.click(second));
  await waitFor(() => expect(useStack.getState().activeNode).toBe(second.getAttribute('data-node')), T_OUT);
  await waitFor(() => expect(selectionNow()?.kind).toBe('workflow'), T_OUT);
  await waitFor(() => expect(properties()?.getAttribute('data-properties-kind')).toBe('workflow'), T_OUT);
  expect(properties()?.getAttribute('data-properties-workflow-node')).toBe(second.getAttribute('data-node'));
  // The window „Workflow“ names that one only.
  expect([...strip().querySelectorAll('[data-workflow-tab]')].map((b) => b.getAttribute('data-workflow-tab'))).toEqual([second.getAttribute('data-node')]);
  // To Vergabe (created by the jump): nothing of the LV-Erstellung stays selected.
  await act(async () => void navigate({ kind: 'workflow', phase: 'vergabe', track: null, trade: 'bodenbelag', station: null }));
  await waitFor(() => expect(openTab()).toBe('Vergabe'), T_OUT);
  await waitFor(() => expect(properties()?.getAttribute('data-properties-kind')).toBe('workflow'), T_OUT);
  expect(selectionNow()).toBeNull();
  expect(properties()?.textContent).not.toContain('nicht zu finden');
  expect(properties()?.querySelector('[data-properties-name]')?.textContent).toBe('Vergabe');
  expect(properties()?.querySelector('[data-properties-workflow="kind"]')?.textContent).toBe('Vergabe');
  expect(properties()?.querySelector('[data-properties-workflow="lv"]')?.textContent).toBe('Bodenbelag');
  // Back on the LV-Erstellung by its tab: what is selected there is the LV-Erstellung's, never Vergabe's.
  await act(async () => void fireEvent.click(tab('lv-erstellung')));
  await waitFor(() => expect(useStack.getState().activeTrack).toBe(lvTrack()), T_OUT);
  const sel = selectionNow();
  if (sel?.kind === 'block' || sel?.kind === 'workflow') expect(sel.track).toBe(lvTrack());
}, 90000);

it('„Eigenschaften“: the phase of the open Workflow with the lock; locked it is grey and cannot change; the LV-Erstellung stays in the Ausschreibung', async () => {
  await demo();
  await act(async () => void navigate({ kind: 'workflow', phase: 'vergabe', track: null, trade: 'bodenbelag', station: null }));
  await waitFor(() => expect(openTab()).toBe('Vergabe'), T_OUT);
  await waitFor(() => expect(properties()?.getAttribute('data-properties-kind')).toBe('workflow'), T_OUT);
  const track = () => useStack.getState().stack?.tracks.find((t) => t.id === useStack.getState().activeTrack);
  const choice = () => properties()?.querySelector('[data-properties-workflow="phase"] select') as HTMLSelectElement;
  const lock = () => properties()?.querySelector('[data-properties-phase-lock]') as HTMLButtonElement;
  // The Vergabe in its phase, open: the list to choose, the lock not pressed, said in words.
  expect(choice().value).toBe('vergabe');
  expect([...choice().options].map((o) => o.textContent)).toEqual(['Ausschreibung', 'Vergabe', 'Abrechnung', 'projektweit']);
  expect(choice().disabled).toBe(false);
  expect(lock().getAttribute('data-properties-phase-lock')).toBe('open');
  expect(lock().getAttribute('aria-pressed')).toBe('false');
  expect(lock().getAttribute('aria-label')).toBe('Phase nicht gesperrt: sperren');
  // the lock is one of the frame's signs (the windows have none since 14 Dec 2026)
  expect(lock().querySelector('svg[data-frame-sign]')).not.toBeNull();
  // Into Abrechnung, then locked: the list is set and cannot change.
  act(() => void fireEvent.change(choice(), { target: { value: 'bau' } }));
  expect(track()?.phaseId).toBe('bau');
  act(() => void fireEvent.click(lock()));
  expect(track()?.phaseLocked).toBe(true);
  expect(choice().disabled).toBe(true);
  expect(choice().value).toBe('bau');
  expect(lock().getAttribute('aria-pressed')).toBe('true');
  expect(lock().getAttribute('aria-label')).toBe('Phase gesperrt: entsperren');
  // Unlocked, it can move again.
  act(() => void fireEvent.click(lock()));
  expect(track()).not.toHaveProperty('phaseLocked');
  expect(choice().disabled).toBe(false);
  // The LV-Erstellung: Ausschreibung, locked by its kind, the lock cannot be pressed; the reason is its name.
  await act(async () => void fireEvent.click(tab('lv-erstellung')));
  await waitFor(() => expect(useStack.getState().activeTrack).toBe(lvTrack()), T_OUT);
  // The LV-Erstellung itself, chosen as such (its line in the Projekt-Browser; nothing chosen shows the open tab, 15 Dec 2026).
  act(() => select({ kind: 'workflow', track: lvTrack() as string, node: null }));
  await waitFor(() => expect(properties()?.hasAttribute('data-properties-lv-track')).toBe(true), T_OUT);
  expect(choice().value).toBe('lv-erstellung');
  expect(choice().disabled).toBe(true);
  expect(lock().getAttribute('data-properties-phase-lock')).toBe('kind');
  expect(lock().disabled).toBe(true);
  expect(lock().getAttribute('aria-pressed')).toBe('true');
  expect(lock().getAttribute('aria-label')).toBe('„Bodenbelag · LV-Erstellung“ ist eine LV-Erstellung und gehört immer zur Phase „Ausschreibung“.');
}, 90000);

it('„Hinweise“: the open Workflow’s notices only; the LV-Erstellung’s work stands as one line that opens it', async () => {
  await demo();
  const button = () => document.querySelector('[data-notices-button]') as HTMLElement;
  // On the LV-Erstellung: its tasks, no line for itself.
  act(() => void fireEvent.click(button()));
  expect(document.querySelectorAll('[data-notices-list] [data-notice]').length).toBeGreaterThan(0);
  expect(document.querySelector(`[data-notices-other="${lvTrack()}"]`)).toBeNull();
  act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
  // On Grundlagen: none of the LV-Erstellung's tasks; one line for it.
  // Grundlagen through the Projekt-Browser (the window „Projekt“ in the left rail).
  act(() => void fireEvent.click(document.querySelector('[data-rail-item="projekt"]') as HTMLElement));
  await act(async () => void fireEvent.click(document.querySelector('[data-browser-workflow="grundlagen"]') as HTMLElement));
  await waitFor(() => expect(useStack.getState().activeTrack).toBe('grundlagen'), T_OUT);
  await waitFor(() => expect(document.querySelector('[data-notices-empty]')).not.toBeNull(), T_OUT);
  act(() => void fireEvent.click(button()));
  expect(document.querySelectorAll('[data-notices-list] [data-notice]')).toHaveLength(0);
  const line = document.querySelector(`[data-notices-other="${lvTrack()}"] button`) as HTMLElement;
  expect(line).not.toBeNull();
  expect(line.textContent).toMatch(/^\d+ in LV-Erstellung$/);
  await act(async () => void fireEvent.click(line));
  await waitFor(() => expect(useStack.getState().activeTrack).toBe(lvTrack()), T_OUT);
  expect(document.querySelector('[data-notices-list]')).toBeNull();
}, 90000);

it('„Stationen“: Vergabe lists its steps as Stationen, a click opens the page through the navigation', async () => {
  await demo();
  await act(async () => void navigate({ kind: 'workflow', phase: 'vergabe', track: null, trade: 'bodenbelag', station: null }));
  await waitFor(() => expect(openTab()).toBe('Vergabe'), T_OUT);
  const vergabe = () => useStack.getState().stack?.tracks.find((t) => t.id === useStack.getState().activeTrack);
  const steps = () => [...strip().querySelectorAll('[data-workflow-step]')] as HTMLElement[];
  await waitFor(() => expect(steps().length).toBeGreaterThan(1), T_OUT);
  await waitFor(() => expect(steps().map((b) => b.getAttribute('data-workflow-tab'))).toEqual(vergabe()?.steps.map((s) => s.id)), T_OUT);
  expect(steps().length).toBeGreaterThan(1);
  expect(strip().querySelector('[data-tab-empty]')).toBeNull();
  expect(strip().textContent).not.toContain(TAB_WORDS.workflowWithoutStations);
  // The open one is the Workflow's start page.
  expect(strip().querySelector('[data-workflow-step][aria-current="true"]')?.getAttribute('data-workflow-tab')).toBe(useFrame.getState().station);
  const second = steps()[1] as HTMLElement;
  const id = second.getAttribute('data-workflow-tab');
  await act(async () => void fireEvent.click(second));
  await waitFor(() => expect(useFrame.getState().station).toBe(id), T_OUT);
  expect(vergabe()?.phase).toBe('vergabe');
  expect(strip().querySelector('[data-workflow-step][aria-current="true"]')?.getAttribute('data-workflow-tab')).toBe(id);
  // The sorting „Art“ lists the same steps (no Bausteine to sort).
  await act(async () => void useFrame.setState({ stationsView: 'art' }));
  await waitFor(() => expect(strip().getAttribute('data-tab-view')).toBe('art'), T_OUT);
  expect(steps()).toHaveLength(vergabe()?.steps.length ?? -1);
}, 90000);

it('„Grundlagen“: with Lindenhof it shows what is loaded per LV, never „Noch nichts geladen.“', async () => {
  await demo();
  const live = useStore.getState().project?.stands.filter((s) => s.active).length ?? 0;
  expect(live).toBeGreaterThan(0);
  // Grundlagen through the Projekt-Browser (the window „Projekt“ in the left rail).
  act(() => void fireEvent.click(document.querySelector('[data-rail-item="projekt"]') as HTMLElement));
  await act(async () => void fireEvent.click(document.querySelector('[data-browser-workflow="grundlagen"]') as HTMLElement));
  await waitFor(() => expect(useStack.getState().activeTrack).toBe('grundlagen'), T_OUT);
  const loaded = () => document.querySelector('[data-loaded-stands]') as HTMLElement | null;
  await waitFor(() => expect(loaded()).not.toBeNull(), T_OUT);
  expect(loaded()?.hasAttribute('data-loaded-none')).toBe(false);
  // One VE with files: the heading is „Dateien“, not the VE's name; a row is the file's name alone, the
  // Baustein that holds it only in its tooltip (NF6).
  expect(loaded()?.querySelector(`[data-loaded-lv="${lvTrack()}"] [data-loaded-lv-name]`)?.textContent).toBe('Dateien');
  expect(loaded()?.querySelectorAll('[data-loaded-stand]')).toHaveLength(live);
  for (const row of loaded()?.querySelectorAll('[data-loaded-stand]') ?? []) {
    expect(row.querySelector('[data-kit-tree-label]')?.textContent ?? '').not.toContain('im Baustein');
  }
  expect([...(loaded()?.querySelectorAll('[data-loaded-stand]') ?? [])].some((r) => (r.getAttribute('title') ?? '').includes('im Baustein'))).toBe(true);
  // The same page „Dateien“ carries the Ablage below what is loaded.
  expect(loaded()?.closest('[data-frame-documents]')?.querySelector('[data-ablage]')).not.toBeNull();
  // Nothing in the middle says nothing is loaded, or offers to make an LV.
  expect(document.body.textContent).not.toContain('Noch nichts geladen');
  expect(document.querySelector('[data-lv-create]')).toBeNull();
}, 90000);

it('„Grundlagen“: a new project with nothing loaded shows the folder sign and „…“, named „Noch nichts geladen“ (KB5)', async () => {
  render(<FrameLayout />);
  await act(async () => emptyProject(T.empty.newName, T.empty.newTrade));
  const grundlagen = useStack.getState().stack?.tracks.find((t) => t.phase === 'grundlagen');
  expect(grundlagen).toBeDefined();
  await act(async () => void navigate({ kind: 'workflow', phase: 'grundlagen', track: grundlagen?.id ?? null, trade: null, station: null }));
  const loaded = () => document.querySelector('[data-loaded-stands]') as HTMLElement | null;
  await waitFor(() => expect(loaded()).not.toBeNull(), T_OUT);
  expect(loaded()?.hasAttribute('data-loaded-none')).toBe(true);
  const empty = loaded()?.querySelector('[data-empty]');
  expect(empty?.getAttribute('aria-label')).toBe(LOADED_STANDS_WORDS.none);
  expect(empty?.textContent).toBe('…');
}, 90000);
