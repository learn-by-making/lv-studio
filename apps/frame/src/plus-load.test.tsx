// @vitest-environment jsdom
/**
 * The plus of the top bar loads whole Workflows: from the palette (entries of kind `phase`) and
 * from a palette file. An entry of kind `workflow` (one Station) is not inserted by the plus. A file
 * with an LV-Erstellung into an LV that already has one is refused whole.
 */
import { usePalette, useStack } from '@lv-studio/app-state';
import { closeProject, createTrade } from '@lv-studio/gemeinsam/app';
import { navigate } from '@lv-studio/gemeinsam/dock';
import type { PaletteEntry } from '@lv-studio/palette';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { setBetaCut } from '@lv-studio/workflow';
import { FRAME_START, useFrame } from './design.js';
import { chooseTrade, FrameLayout } from './layout.js';
import { T } from './strings.js';

// These tests need Vergabe, Abrechnung and the palette in the plus, so the Beta's cut is lifted
// here; `beta.test.tsx` checks it on.
beforeAll(() => setBetaCut(false));
afterAll(() => setBetaCut(true));

const T_OUT = { timeout: 30000 };

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  useFrame.setState({ ...FRAME_START, legend: false, theme: 'hell', stationsView: 'ablauf' });
  usePalette.setState({ palette: { format: 'lvstudio-palette/1', eintraege: [] }, message: null });
});

afterEach(() => {
  cleanup();
  closeProject();
  vi.restoreAllMocks();
});

async function demo() {
  render(<FrameLayout search="?beispiel=lindenhof" />);
  await waitFor(() => expect(useStack.getState().activeTrack).toContain('lv-erstellung'), T_OUT);
  await waitFor(() => expect(document.querySelector('[data-workflow-tab]')).toBeTruthy(), T_OUT);
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
}

const tabNames = () => [...document.querySelectorAll('[data-top-tabs-list] [data-top-tab]')].map((b) => b.querySelector('[data-top-tab-label]')?.textContent);
const openTab = () => document.querySelector('[data-top-tabs-list] [data-top-tab][aria-selected="true"]')?.querySelector('[data-top-tab-label]')?.textContent ?? null;
/** The LV the bar's Workflows belong to: the VE in the status line. */
const lvName = () => document.querySelector('[data-status-line] [data-status-place="ve"]')?.textContent?.replace(/^VE /, '') ?? null;
const tracks = () => useStack.getState().stack?.tracks ?? [];
const plus = () => document.querySelector('[data-frame-add-workflow-button]') as HTMLElement;
const notes = () => useFrame.getState().messages.map((m) => m.text).join(' ');

function addLv(name: string): string {
  const reason = createTrade(name);
  if (reason) throw new Error(reason);
  const id = useStack.getState().stack?.trades.at(-1)?.id;
  if (!id) throw new Error('kein LV');
  return id;
}

/** Bodenbelag gets its Vergabe (through the plus's first part), and the phase „Vergabe“ goes into the palette. */
async function vergabeInPalette(): Promise<PaletteEntry> {
  await act(async () => void navigate({ kind: 'workflow', phase: 'vergabe', track: null, trade: 'bodenbelag', station: null }));
  await waitFor(() => expect(openTab()).toBe('Vergabe'), T_OUT);
  const r = usePalette.getState().phaseHineinlegen('vergabe', { name: 'Vergabe aus der Palette' });
  expect(r.ok).toBe(true);
  const e = usePalette.getState().palette.eintraege.at(-1);
  if (e?.art !== 'phase') throw new Error('keine Phase in der Palette');
  return e;
}

/** A palette file as „Als Datei speichern“ writes it, with these entries. */
function paletteFile(entries: readonly PaletteEntry[]): string {
  return JSON.stringify({ format: 'lvstudio-palette/1', eintraege: entries }, null, 2);
}

/** Press „Aus Datei laden …“ and answer the file dialog with this text. */
async function loadFromFile(text: string, name = 'workflows.lvpalette.json'): Promise<string> {
  let accept = '';
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
    accept = this.accept;
    const file = new File([text], name, { type: 'application/json' });
    Object.defineProperty(this, 'files', { configurable: true, value: [file] });
    this.onchange?.(new Event('change'));
  });
  act(() => void fireEvent.click(plus()));
  const item = document.querySelector('[data-frame-add-workflow-file]') as HTMLElement;
  expect(item.textContent).toBe(T.add.file);
  await act(async () => void fireEvent.click(item));
  return accept;
}

it('the plus lists the palette entries of kind phase under „Aus der Palette“, never those of kind workflow; „Aus Datei laden …“ last', async () => {
  await demo();
  // Without a phase in the palette: the Workflows not yet made, then the file.
  act(() => void fireEvent.click(plus()));
  expect(document.querySelector('[data-frame-add-workflow-palette-group]')).toBeNull();
  expect(document.querySelector('[data-frame-add-workflow-line]')).not.toBeNull();
  expect(document.querySelector('[data-frame-add-workflow-file]')?.textContent).toBe('Aus Datei laden …');
  act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
  const phase = await vergabeInPalette();
  // A Station of the examples is in the palette too (kind workflow): not offered.
  expect(usePalette.getState().examples().some((e) => e.art === 'workflow')).toBe(true);
  act(() => void fireEvent.click(plus()));
  const group = document.querySelector('[data-frame-add-workflow-palette-group]') as HTMLElement;
  expect(group.textContent).toContain('Aus der Palette');
  const offered = [...group.querySelectorAll('[data-frame-add-workflow-palette]')].map((b) => b.getAttribute('data-frame-add-workflow-palette'));
  expect(offered).toEqual([phase.id]);
  expect(group.querySelector('[data-frame-add-workflow-palette]')?.textContent).toBe('Vergabe aus der Palette');
  // Order: the missing Workflows, the line, the palette, the file.
  const order = [...document.querySelectorAll('[data-frame-add-workflow] [role="menuitem"], [data-frame-add-workflow-line]')].map((el) =>
    el.hasAttribute('data-frame-add-workflow-line') ? 'line' : el.hasAttribute('data-frame-add-workflow-palette') ? 'palette' : el.hasAttribute('data-frame-add-workflow-file') ? 'file' : el.hasAttribute('data-frame-add-workflow-default') || el.hasAttribute('data-frame-add-workflow-empty') ? 'own' : 'missing',
  );
  // NE6: the fertigen Workflows and „Leerer Workflow …“ first, at any time.
  expect([...new Set(order)]).toEqual(['own', 'missing', 'line', 'palette', 'file']);
}, 90000);

it('a palette entry goes into the LV shown in the top bar, and its new tab opens', async () => {
  await demo();
  const phase = await vergabeInPalette();
  const paint = addLv('Maler');
  // Maler is shown but not opened (it has no Vergabe): the entry goes into Maler, not Bodenbelag.
  await act(async () => chooseTrade(paint));
  expect(lvName()).toBe('Maler');
  const before = tracks().length;
  act(() => void fireEvent.click(plus()));
  await act(async () => void fireEvent.click(document.querySelector(`[data-frame-add-workflow-palette="${phase.id}"]`) as HTMLElement));
  await waitFor(() => expect(tracks().length).toBe(before + 1), T_OUT);
  const made = tracks().at(-1);
  expect(made).toMatchObject({ phase: 'vergabe', trade: paint });
  await waitFor(() => expect(useStack.getState().activeTrack).toBe(made?.id), T_OUT);
  expect(lvName()).toBe('Maler');
  expect(openTab()).toBe('Vergabe');
  expect(useFrame.getState().said).toMatch(/eingesetzt/);
}, 90000);

it('a file: its entries go into the palette; a phase is inserted and its tab opens; a Station is not inserted and named', async () => {
  await demo();
  const phase = await vergabeInPalette();
  const station = usePalette.getState().examples()[0] as PaletteEntry;
  const text = paletteFile([
    { ...phase, id: 'vergabe-datei' },
    { ...station, id: 'mengen-datei', name: 'Mengen' },
  ]);
  usePalette.getState().remove(phase.id);
  const paint = addLv('Maler');
  await act(async () => chooseTrade(paint));
  const before = tracks().length;
  const accept = await loadFromFile(text);
  expect(accept).toContain('.lvpalette.json');
  await waitFor(() => expect(tracks().length).toBe(before + 1), T_OUT);
  expect(tracks().at(-1)).toMatchObject({ phase: 'vergabe', trade: paint });
  await waitFor(() => expect(openTab()).toBe('Vergabe'), T_OUT);
  expect(lvName()).toBe('Maler');
  // Both entries are in the palette now; the Station only there.
  expect(usePalette.getState().palette.eintraege.map((e) => e.name).sort()).toEqual(['Mengen', 'Vergabe aus der Palette']);
  expect(notes()).toContain('„Mengen“ ist ein Baustein, kein Workflow.');
}, 90000);

it('a file that cannot be read: its reason in one line, nothing changed', async () => {
  await demo();
  const stack = useStack.getState().stack;
  const open = useStack.getState().activeTrack;
  await loadFromFile('{"format":"etwas-anderes/1","eintraege":[]}', 'kaputt.lvpalette.json');
  await waitFor(() => expect(useFrame.getState().messages.length).toBe(1), T_OUT);
  expect(useFrame.getState().messages[0]?.text).toMatch(/etwas-anderes|Palette/);
  expect(useStack.getState().stack).toBe(stack);
  expect(useStack.getState().activeTrack).toBe(open);
  expect(usePalette.getState().palette.eintraege).toHaveLength(0);
}, 90000);

it('Q1 (a): an LV-Erstellung into an LV that has one is refused whole — said, nothing loaded', async () => {
  await demo();
  const r = usePalette.getState().phaseHineinlegen('lv-erstellung', { name: 'Meine LV-Erstellung' });
  expect(r.ok).toBe(true);
  const e = usePalette.getState().palette.eintraege.at(-1) as PaletteEntry;
  const stack = useStack.getState().stack;
  act(() => void fireEvent.click(plus()));
  await act(async () => void fireEvent.click(document.querySelector(`[data-frame-add-workflow-palette="${e.id}"]`) as HTMLElement));
  await waitFor(() => expect(notes()).toContain('LV-Erstellung gibt es in Bodenbelag schon.'), T_OUT);
  expect(useStack.getState().stack).toBe(stack);
  // The same from a file.
  usePalette.getState().remove(e.id);
  await loadFromFile(paletteFile([e]));
  await waitFor(() => expect(useFrame.getState().messages.some((m) => m.text.includes('LV-Erstellung gibt es in Bodenbelag schon.'))).toBe(true), T_OUT);
  expect(useStack.getState().stack?.tracks).toBe(stack?.tracks);
}, 90000);

it('Q2: the button „Offene Punkte“ at the right is gone; „Offene Punkte“ stands in the left rail', async () => {
  await demo();
  expect(document.querySelector('[data-frame-open-items]')).toBeNull();
  expect(tabNames()).not.toContain('Offene Punkte');
  expect(document.querySelector('[data-rail="left"] [data-rail-item="offene-punkte"]')?.getAttribute('aria-label')).toBe('Offene Punkte');
  expect('openItems' in T.top).toBe(false);
}, 90000);

it('a second Workflow of the same kind gets its own tab and opens there; the first stays a tab', async () => {
  await demo();
  const phase = await vergabeInPalette();
  const first = useStack.getState().activeTrack;
  const before = tracks().length;
  act(() => void fireEvent.click(plus()));
  await act(async () => void fireEvent.click(document.querySelector(`[data-frame-add-workflow-palette="${phase.id}"]`) as HTMLElement));
  await waitFor(() => expect(tracks().length).toBe(before + 1), T_OUT);
  const second = tracks().at(-1);
  expect(second).toMatchObject({ phase: 'vergabe', trade: 'bodenbelag' });
  await waitFor(() => expect(useStack.getState().activeTrack).toBe(second?.id), T_OUT);
  const vergaben = () => [...document.querySelectorAll('[data-top-tabs-list] [data-top-tab="vergabe"]')];
  await waitFor(() => expect(vergaben()).toHaveLength(2), T_OUT);
  expect(vergaben().map((b) => b.getAttribute('data-track'))).toEqual([first, second?.id]);
  // The open tab is the new one, by its own track.
  const open = document.querySelector('[data-top-tabs-list] [data-top-tab][aria-selected="true"]');
  expect(open?.getAttribute('data-track')).toBe(second?.id);
  // A click on the first one opens the first Vergabe.
  await act(async () => void fireEvent.click(vergaben()[0] as HTMLElement));
  await waitFor(() => expect(useStack.getState().activeTrack).toBe(first), T_OUT);
}, 90000);

it('„Stationen“ shows only the open Workflow’s Stationen: Vergabe’s own steps under „Vergabe“, the LV-Erstellung’s again under its tab', async () => {
  await demo();
  const strip = () => document.querySelector('[data-tab-strip]') as HTMLElement;
  // NF1: the window names the open Workflow only (the tabs switch).
  const lvStations = strip().querySelectorAll('[data-workflow-tab]').length;
  expect(lvStations).toBe(1);
  const lvNodes = [...strip().querySelectorAll('[data-workflow-tab]')].map((b) => b.getAttribute('data-workflow-tab'));
  await act(async () => void navigate({ kind: 'workflow', phase: 'vergabe', track: null, trade: 'bodenbelag', station: null }));
  await waitFor(() => expect(openTab()).toBe('Vergabe'), T_OUT);
  // No Station of the LV-Erstellung under „Vergabe“: its own steps, and only those.
  await waitFor(() => expect(strip().querySelectorAll('[data-workflow-step]').length).toBeGreaterThan(0), T_OUT);
  const shown = () => [...strip().querySelectorAll('[data-workflow-tab]')].map((b) => b.getAttribute('data-workflow-tab'));
  expect(shown().every((id) => !lvNodes.includes(id))).toBe(true);
  expect(strip().querySelectorAll('[data-workflow-tab]:not([data-workflow-step])')).toHaveLength(0);
  expect(strip().querySelector('[data-tab-empty]')).toBeNull();
  // The sorting „Art“ the same: no Baustein of the LV-Erstellung under „Vergabe“.
  await act(async () => void useFrame.setState({ stationsView: 'art' }));
  await waitFor(() => expect(strip().getAttribute('data-tab-view')).toBe('art'), T_OUT);
  expect(strip().querySelectorAll('[data-lv-station]')).toHaveLength(0);
  expect(shown().every((id) => !lvNodes.includes(id))).toBe(true);
  await act(async () => void useFrame.setState({ stationsView: 'ablauf' }));
  // Back on the LV-Erstellung: its Bausteine again.
  const lvTab = [...document.querySelectorAll('[data-top-tabs-list] [data-top-tab="lv-erstellung"]')][0] as HTMLElement;
  await act(async () => void fireEvent.click(lvTab));
  await waitFor(() => expect(strip().querySelectorAll('[data-workflow-tab]')).toHaveLength(lvStations), T_OUT);
}, 90000);
