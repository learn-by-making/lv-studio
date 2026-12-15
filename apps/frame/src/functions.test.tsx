// @vitest-environment jsdom
/**
 * The layout "frame": the shell and the dock against the real engine with the
 * Lindenhof demo — the tabs on top come from the station model, a tab shows its station in the
 * middle, the main LV's station shows the shared LV grid with its row details in „Eigenschaften“,
 * the three windows carry the shared contents, the shared Baukasten graph works inside its
 * window (its own file: kit.test.tsx). What is not built yet is listed below as known gaps — visible, not hidden; when one of
 * them is built, its line goes and this list gets shorter.
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { closeProject, createTrade, PAGES } from '@lv-studio/gemeinsam/app';
import {
  KIT_WINDOW_ID,
  navigate,
  navigationNow,
  PROPERTIES_WINDOW_ID,
  showLvGrid,
  TRANSIT_WINDOW_ID,
} from '@lv-studio/gemeinsam/dock';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { levelView, ROLE_NAME, ROLE_ORDER, setBetaCut } from '@lv-studio/workflow';
import { FRAME_START, rememberedStationsView, SKIN_ATTR, STATIONS_VIEW_KEY, THEME_ATTR, THEME_KEY, useFrame } from './design.js';
import { chooseTrade, DOCK_KEY, FrameLayout, frameLayout, frameNavigator, HISTORY_WINDOW_ID, OUTLINE_WINDOW_ID, paletteCommands, STATIONS_WINDOW_ID, startOptions } from './layout.js';
import { DOCK_WORDS, NOTICES_WORDS, T, TAB_WORDS, TOP_TABS_WORDS } from './strings.js';

// These tests need Vergabe, Abrechnung and the palette in the plus, so the Beta's cut is lifted
// here; `beta.test.tsx` checks it on.
beforeAll(() => setBetaCut(false));
afterAll(() => setBetaCut(true));

const T_OUT = { timeout: 30000 };

/** The pages with `shared: false`: not reachable in the frame. */
const NOT_REACHABLE: Record<string, string> = {
  'eigene-bausteine': 'in Vorbereitung (R5)',
  start: 'R5: Start als gemeinsamer Teil',
  tipps: 'in Vorbereitung (R5)',
  planansicht: 'in Vorbereitung (R5)',
  gliederung: 'R5: Gliederung als gemeinsamer Teil',
  modulseiten: 'in Vorbereitung (R5)',
  m3: 'in Vorbereitung (R5)',
};

/** What is left out on purpose: what the LV grid lacks against Stapel's table, and what comes later. */
const R1_GAPS: Record<string, string> = {
  // The shared LV grid against Stapel's table: what it does not have yet.
  'lv-context-menu': 'LV grid: the right-click menu (insert above/below, title, Hinweistext, Positionsart, OZ fest, lock, reset, new number, Fokus)',
  'lv-fokus': 'LV grid: the Fokus window on the OZ (double-click)',
  'lv-estimate-mark': 'LV grid: the Schätzpreis mark',
  'lv-column-switch': 'LV grid: the column switch of Stapel’s menu',
  'lv-ai-word': 'LV grid: the AI proposal word in the Status column',
  'station-pinning': 'R2: pinning a Baustein (the window „Stationen“ at the left is package A)',
  'refresh-at-mark': 'R2: ↻ beside a mark „nicht aktuell“ in the tabs (the mark itself is shown)',
  'nav-targets': 'R2: the full NavTarget mapping (other Spuren, Gewerk and project switch)',
  menu: 'R2: the tools in the menu and the shared function catalogue; S1 and L2 have Neues Projekt, Projekt öffnen …, Speichern, Rückgängig, Wiederholen, Projektordner …, Gliederung und Nummerierung …, Über LV-Studio',
  'file-question': 'R2: „Was soll daraus werden?“ for a file nobody can place',
  'notices-other-tracks': 'S2: „Hinweise“ collects the run of the open Spur; a Spur not open (Vergabe, Bau) has no run to read until it is opened',
  'manual-checkmark': 'later package: a Prüfmarke „!“ set by hand needs a stored field and a new file format version',
};

/**
 * The buttons the LV grid's toolbar does not have, and where their function is instead — or that
 * it is a named gap. Every entry is checked below: the button is gone, and the place named exists.
 */
const LEFT_THE_TOOLBAR: Record<string, string> = {
  gliederung: 'Gliederung links: the Titelansicht „Nur die Titel“ in the toolbar (a click on a title opens it); no side column (gap: a jump list of the titles)',
  vorschau: 'Vorschau rechts: the window „Eigenschaften“ (section „Text“ with Kurztext and Langtext, then Werte, Rechenweg, Quelle); in Baum a double-click opens the position window (night run N1)',
  zweites: 'zweites LV daneben (Referenz-LVs): gap; not in the frame',
  zettel: 'the Zettel group (anheften, am Rand, schwebend, im Fenster, anordnen, alle lösen): gap; packages/befehle has no Zettel command, so the palette cannot offer one; Zettel pinned in another layout still show with their own buttons',
};

function wide() {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
}

beforeEach(() => {
  localStorage.clear();
  wide();
  useFrame.setState({ ...FRAME_START, legend: false, theme: 'hell', stationsView: 'ablauf' });
});

afterEach(() => {
  cleanup();
  closeProject();
});

async function demo() {
  render(<FrameLayout search="?beispiel=lindenhof" />);
  await waitFor(() => expect(useStack.getState().activeTrack).toContain('lv-erstellung'), T_OUT);
  await waitFor(() => expect(document.querySelector('[data-workflow-tab]')).toBeTruthy(), T_OUT);
  // The example has finished loading only when it stands on the node of the main LV (`toStart`): a
  // jump made before that is undone by it, which makes a test fail now and then under load.
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
}

const toggle = (id: string) => act(() => void fireEvent.click(document.querySelector(`[data-dock-toggle="${id}"]`) as HTMLElement));
const win = (id: string) => document.querySelector(`[data-window="${id}"]`);

it('lists its known gaps: the pages not yet shared, and what is left for later', () => {
  expect(PAGES.filter((p) => !p.shared).map((p) => p.id).sort()).toEqual(Object.keys(NOT_REACHABLE).sort());
  expect(Object.keys(R1_GAPS)).toEqual([
    'lv-context-menu',
    'lv-fokus',
    'lv-estimate-mark',
    'lv-column-switch',
    'lv-ai-word',
    'station-pinning',
    'refresh-at-mark',
    'nav-targets',
    'menu',
    'file-question',
    'notices-other-tracks',
    'manual-checkmark',
  ]);
  expect(Object.keys(LEFT_THE_TOOLBAR)).toEqual(['gliederung', 'vorschau', 'zweites', 'zettel']);
});

it('reads the example from the address', () => {
  expect(startOptions('?demo=1')).toEqual({ demo: true, example: null });
  expect(startOptions('?demo=lindenhof').example).toBe('lindenhof');
  expect(startOptions('?beispiel=lindenhof')).toEqual({ demo: false, example: 'lindenhof' });
  expect(startOptions('')).toEqual({ demo: false, example: null });
});

it('shows the workflows and the stations of the open one as tabs; a tab shows its station in the middle', async () => {
  await demo();
  const nav = navigationNow();
  const workflows = (nav?.workflows ?? []).filter((w) => w.node);
  const open = nav?.active;
  // NF1: the window names the open Workflow only; the tabs above list every Workflow node by its name.
  expect([...document.querySelectorAll('[data-window="stationen"] [data-workflow-tab]')].map((b) => b.getAttribute('data-workflow-tab'))).toEqual([open?.node]);
  expect([...document.querySelectorAll('[data-top-tabs-list] [data-top-tab][data-node]')].map((b) => b.getAttribute('data-node'))).toEqual(workflows.map((w) => w.node));
  // The Bausteine: the station model's (the same ids as the navigation's), in the order of the run („Ablauf“), each with the sign of its Art.
  await waitFor(() => expect(document.querySelectorAll('[data-lv-station]').length).toBeGreaterThan(0), T_OUT);
  const ids = [...document.querySelectorAll('[data-lv-station]:not([data-lv-boundary])')].map((b) => b.getAttribute('data-lv-station'));
  expect(ids).toEqual(open?.stations.map((s) => s.id) ?? []);
  // With IN and OUT where the run has them: the Bausteine the Baukasten and the Fahrplan show (NE3).
  const all = [...document.querySelectorAll('[data-lv-station]')].map((b) => b.getAttribute('data-lv-station'));
  expect(all).toEqual(levelView(useStore.getState().workflow, [open?.node ?? '']).blocks.map((b) => b.id));
  for (const b of document.querySelectorAll('[data-lv-station]')) expect(b.firstElementChild?.hasAttribute('data-art-sign')).toBe(true);
  for (const b of document.querySelectorAll('[data-lv-station]')) {
    // A state is a word too: the accessible name says it.
    expect(b.getAttribute('aria-label')).toMatch(/: \S/);
    expect(b.getAttribute('data-state')).toBeTruthy();
  }
  // Another station: it is the one shown, and the middle shows it.
  const other = [...document.querySelectorAll('[data-lv-station]:not([data-lv-boundary])')].find((b) => b.getAttribute('aria-selected') !== 'true') as HTMLElement;
  const id = other.getAttribute('data-lv-station');
  await act(async () => {
    fireEvent.click(other);
  });
  await waitFor(() => expect(document.querySelector(`[data-lv-station="${id}"]`)?.getAttribute('aria-selected')).toBe('true'), T_OUT);
  expect(document.querySelector('[data-dock-middle]')?.textContent?.length).toBeGreaterThan(10);
  // Another workflow by its tab: its tab is the open one, the window names it, its stations follow.
  const second = [...document.querySelectorAll('[data-top-tabs-list] [data-top-tab][data-node]')].find((b) => b.getAttribute('aria-selected') !== 'true') as HTMLElement | undefined;
  if (second) {
    await act(async () => {
      fireEvent.click(second);
    });
    await waitFor(() => expect(document.querySelector(`[data-workflow-tab="${second.getAttribute('data-node')}"]`)?.getAttribute('aria-current')).toBe('true'), T_OUT);
    expect(useStack.getState().activeNode).toBe(second.getAttribute('data-node'));
    expect(second.getAttribute('aria-selected')).toBe('true');
  }
}, 90000);

it('the station of the main LV shows the LV grid; a missing quantity is the dash named „fehlt“; the toolbar; the cursor row’s details stand in „Eigenschaften“; the status line sums as the grid', async () => {
  await demo();
  // The workflow of the main LV, the way a jump to a position finds it.
  await act(async () => {
    expect(showLvGrid()).toBe(true);
  });
  const node = useStack.getState().activeNode;
  await waitFor(() => expect(document.querySelector(`[data-workflow-tab="${node}"]`)?.getAttribute('aria-current')).toBe('true'), T_OUT);
  const main = document.querySelector('[data-lv-station][aria-selected="true"]') as HTMLElement;
  const lvId = main.getAttribute('data-lv-station');
  expect(navigationNow()?.active?.stations.find((s) => s.id === lvId)?.definition).toBe('lv');
  // Another station first: the grid goes; then the LV station is selected: the grid, not the station view.
  const other = [...document.querySelectorAll('[data-lv-station]:not([data-lv-boundary])')].find((b) => b !== main) as HTMLElement;
  await act(async () => {
    fireEvent.click(other);
  });
  await waitFor(() => expect(document.querySelector('[data-dock-middle] [data-lv-grid]')).toBeNull(), T_OUT);
  await act(async () => {
    fireEvent.click(document.querySelector(`[data-lv-station="${lvId}"]`) as HTMLElement);
  });
  await waitFor(() => expect(document.querySelector('[data-dock-middle] [data-lv-grid]')).toBeTruthy(), T_OUT);
  expect(document.querySelector('[data-dock-middle] [data-station-view]')).toBeNull();
  // The run behind the loaded example may still be going (slow when the whole suite runs): the rows
  // come with the LV, so wait until no run is going and the position with a missing quantity is drawn.
  const missingNow = () => (useStore.getState().project?.positions ?? []).find((p) => !p.flags.isRemoved && p.quantityMissing === true);
  const rowOf = (key: string) => document.querySelector(`[data-dock-middle] tr[data-lv-grid-row="position"][data-key="${key}"]`) as HTMLElement | null;
  await waitFor(
    () => {
      expect(document.querySelector('[data-run-progress]')).toBeNull();
      const p = missingNow();
      expect(p && rowOf(p.key)).toBeTruthy();
    },
    { timeout: 70000 },
  );
  expect(document.querySelectorAll('[data-dock-middle] tr[data-lv-grid-row="position"]').length).toBeGreaterThan(10);
  // The unit column says „ME“ as in the design's table; its tooltip and name say „Mengeneinheit“.
  const unitHead = document.querySelector('[data-dock-middle] thead th[data-lv-grid-col="unit"]') as HTMLElement;
  expect(unitHead.textContent).toBe('ME');
  expect(unitHead.getAttribute('title')).toBe('Mengeneinheit');
  expect(unitHead.getAttribute('aria-label')).toBe('Mengeneinheit');
  // A missing quantity: the en dash in Menge and GP, never 0,00 and never the word; its name is „fehlt“.
  const missing = missingNow();
  if (!missing) throw new Error('Lindenhof ohne fehlende Menge');
  let row = rowOf(missing.key) as HTMLElement;
  for (const col of ['qty', 'gp']) {
    const td = row.querySelector(`td[data-lv-grid-cell="${col}"]`) as HTMLElement;
    expect(td.hasAttribute('data-missing')).toBe(true);
    expect(td.textContent).toBe('–');
    expect(td.querySelector('[data-lv-grid-missing]')?.getAttribute('aria-label')).toBe('fehlt');
    expect(td.querySelector('[data-lv-grid-missing]')?.getAttribute('title')).toBe('fehlt');
  }
  for (const td of document.querySelectorAll('[data-dock-middle] td[data-missing]')) {
    expect(td.textContent).not.toMatch(/0,00|fehlt/);
  }
  // The table's head stands in the head of the middle: „Tabelle | Baum“, „Langtext“, „Langtexte auf“, the
  // fold in steps, filter, „+“, search, the Eingabemodus, „Prüfmarken“ last; what left it is gone, no side region.
  const bar = document.querySelector('[data-dock-middle-head] [data-lv-grid-bar]') as HTMLElement;
  for (const sel of ['[data-lv-grid-fold-step]', '[data-lv-grid-filter-button]', '[data-lv-grid-plus-button]', '[data-lv-grid-search] input[type="search"]']) expect(bar.querySelector(sel)).not.toBeNull();
  for (const sel of ['[data-lv-grid-folds]', '[data-lv-grid-size]', '[data-lv-grid-outline-button]', '[data-lv-grid-gone]']) expect(bar.querySelector(sel)).toBeNull();
  expect([...bar.querySelectorAll('[data-lv-grid-view-button]')].map((b) => b.textContent)).toEqual(['Tabelle', 'Baum']);
  expect(bar.querySelector('[data-lv-grid-long-column]')?.textContent).toBe('Langtext');
  expect(bar.querySelector('[data-lv-grid-all-long]')?.textContent).toBe('Langtexte auf');
  expect(bar.querySelector('[data-lv-grid-typing-button]')?.textContent).toBe('Eingabemodus');
  expect(bar.querySelector('[data-pa-sicht], [data-pa-langtexte]')).toBeNull();
  for (const gone of Object.keys(LEFT_THE_TOOLBAR)) {
    expect(bar.querySelector(`[data-pa-bereich="${gone}"], [data-pa-gruppe="${gone}"]`)).toBeNull();
  }
  // „Prüfmarken“ last of the grid's own; after it the main LV's Stände (NF5f): without a Stand only „Stand sichern“.
  expect([...bar.querySelectorAll('button')].filter((b) => !b.closest('[data-lv-stands-bar]')).at(-1)?.textContent).toBe('Prüfmarken');
  expect([...bar.querySelectorAll('[data-lv-stands-bar] button')].map((b) => b.textContent)).toEqual(['Stand sichern']);
  // The search is the kit's field with the magnifier: typing searches the table, the hits after it; Escape ends it.
  const search = bar.querySelector('[data-lv-grid-search] input') as HTMLInputElement;
  const rowsNow = () => document.querySelectorAll('[data-dock-middle] tr[data-lv-grid-row="position"]').length;
  const all = rowsNow();
  act(() => void fireEvent.change(search, { target: { value: 'Sockel' } }));
  expect(rowsNow()).toBeGreaterThan(0);
  expect(rowsNow()).toBeLessThan(all);
  expect(bar.querySelector('[data-lv-grid-search] [data-kit-search-count]')?.textContent).toMatch(/Treffer$/);
  act(() => void fireEvent.keyDown(search, { key: 'Escape' }));
  expect(search.value).toBe('');
  expect(rowsNow()).toBe(all);
  row = rowOf(missing.key) as HTMLElement;
  expect(document.querySelector('[data-dock-middle] [data-pa-gliederung], [data-dock-middle] [data-pa-vorschau]')).toBeNull();
  // „Prüfmarken“ marks the grid.
  act(() => void fireEvent.click(bar.querySelector('[data-lv-grid-marks-button]') as HTMLElement));
  expect(document.querySelector('[data-dock-middle] [data-lv-grid]')?.getAttribute('data-lv-grid-marks')).toBe('on');
  // The cursor on that position: „Eigenschaften“ shows the grid's row details for it, tab Position first.
  act(() => void fireEvent.mouseDown(row.querySelector('td[data-lv-grid-cell="short"]') as HTMLElement));
  await waitFor(() => expect(win(PROPERTIES_WINDOW_ID)?.querySelector(`[data-lv-row-details="${missing.key}"]`)).toBeTruthy(), T_OUT);
  expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-lv-part]')?.getAttribute('data-lv-part')).toBe('werte');
  expect([...(win(PROPERTIES_WINDOW_ID)?.querySelectorAll('[data-properties-tab]') ?? [])].map((t) => t.textContent)).toEqual(['Position', 'Menge', 'Preis', 'Text']);
  const values = win(PROPERTIES_WINDOW_ID)?.querySelector('[data-lv-part="werte"]');
  expect(values?.querySelector('[data-missing]')?.getAttribute('aria-label')).toBe('fehlt');
  expect(values?.textContent).not.toMatch(/fehlt/);
  expect(win(PROPERTIES_WINDOW_ID)?.textContent).not.toMatch(/0,00\s*St/);
  // The sum stands in the table's sum row with the LV's name; the status line has no sum and no counter.
  expect(document.querySelector('[data-dock-middle] tr[data-lv-grid-row="summe"] td[data-lv-grid-cell="summe"]')?.textContent).toMatch(/^Summe LV /);
  expect(document.querySelector('[data-status-part="summe"], [data-status-part="offen"]')).toBeNull();
  // Prüfmarken by hand: the switch names both; „!“ on the current cell (Kurztext) sets one there,
  // the sign stands in the cell, „Hinweise“ counts it, „Eigenschaften“ lists it.
  expect(bar.querySelector('[data-lv-grid-marks-button]')?.getAttribute('title')).toBe('Fehlende Werte und Prüfmarken hervorheben');
  const table = document.querySelector('[data-dock-middle] [data-lv-grid-table]') as HTMLElement;
  act(() => void fireEvent.keyDown(table, { key: '!' }));
  expect(useStore.getState().project?.positions.find((p) => p.key === missing.key)?.marks).toEqual([expect.objectContaining({ field: 'shortText' })]);
  const markSign = rowOf(missing.key)?.querySelector('td[data-lv-grid-cell="short"] [data-check-mark]');
  expect(markSign?.textContent).toBe('!');
  expect(markSign?.getAttribute('aria-label')).toBe('Prüfmarke');
  expect(rowOf(missing.key)?.querySelector('td[data-lv-grid-cell="short"]')?.hasAttribute('data-check-marked')).toBe(true);
  await waitFor(() => expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-lv-part="pruefmarken"] [data-check-mark-item="m1"]')).toBeTruthy(), T_OUT);
  act(() => void fireEvent.click(document.querySelector('[data-notices-button]') as HTMLElement, { detail: 1 }));
  expect(document.querySelector('[data-notices-list] [data-notice][data-kind="pruefmarken"]')?.textContent).toContain('1 Prüfmarke erledigen');
}, 150000);

it('the top bar: ☰, the name and the Workflow tabs left; Fahrplan, Baukasten | undo, redo, save | light/dark, full screen right; no project name', async () => {
  await demo();
  const top = document.querySelector('[data-dock-top]') as HTMLElement;
  expect(top.textContent).not.toContain(useStack.getState().stack?.name ?? '§');
  expect(top.textContent).not.toMatch(/Fenster/);
  const NAME: Record<string, string> = {
    'data-frame-name': 'name',
    'data-frame-action': '',
    'data-frame-theme-button': 'hell-dunkel',
    'data-dock-fullscreen': 'vollbild',
    'data-top-tab': 'tab',
    'data-frame-add-workflow-button': 'plus',
  };
  const order = [
    ...top.querySelectorAll('[data-frame-menu] > button, [data-frame-name], [data-top-tab], [data-frame-add-workflow-button], [data-dock-toggle], [data-frame-action], [data-frame-theme-button], [data-dock-fullscreen]'),
  ]
    .map((b) => b.getAttribute('data-dock-toggle') ?? b.getAttribute('data-frame-action') ?? Object.entries(NAME).find(([a]) => b.hasAttribute(a))?.[1] ?? 'menue')
    // One tab per Workflow (NF1): the run of tabs counts once.
    .filter((x, i, all) => !(x === 'tab' && all[i - 1] === 'tab'));
  expect(order).toEqual(['menue', 'name', 'tab', 'plus', 'fahrplan', 'baukasten', 'rueckgaengig', 'wiederholen', 'speichern', 'hell-dunkel', 'vollbild']);
  // No path, no search, no notices in the bar: they stand in the rails.
  expect(top.querySelector('[data-notices-button], [data-frame-search], [data-frame-lv-button]')).toBeNull();
  // The program's name; ☰ is a sign with its name.
  expect(top.querySelector('[data-frame-name]')?.textContent).toBe('LV-Studio');
  expect(top.querySelector('[data-frame-menu] > button')?.getAttribute('aria-label')).toBe('Menü');
  for (const id of [TRANSIT_WINDOW_ID, KIT_WINDOW_ID]) {
    const sw = top.querySelector(`[data-dock-toggle="${id}"]`) as HTMLElement;
    expect(sw.hasAttribute('aria-pressed')).toBe(true);
    // Labelled: a sign and the word.
    expect(sw.querySelector('svg')).not.toBeNull();
    expect(sw.textContent).toBe(id === KIT_WINDOW_ID ? 'Baukasten' : 'Fahrplan');
  }
  // The Workflow: the open Workflow node's tab, by its own name, never the kind „LV-Erstellung“ (NF1); the plus has no visible word.
  const nodeName = useStore.getState().workflow.blocks.find((b) => b.id === useStack.getState().activeNode)?.label;
  const workflow = top.querySelector('[data-top-tab][aria-selected="true"]') as HTMLElement;
  expect(workflow.textContent?.replace(TOP_TABS_WORDS.work.sign, '')).toBe(nodeName);
  expect(workflow.textContent).not.toContain('LV-Erstellung');
  expect(workflow.getAttribute('aria-current')).toBe('true');
  expect(top.textContent).not.toMatch(/hinzufügen/);
  // The slim menu: Neues Projekt, Projekt öffnen …, Zuletzt geöffnet | Zur Startseite | Speichern unter …, Ablage verknüpfen … | Einstellungen | Über LV-Studio — no examples.
  act(() => void fireEvent.click(top.querySelector('[data-frame-menu] > button') as HTMLElement));
  const items = [...document.querySelectorAll('[data-frame-menu] [role="menuitem"]:not([data-frame-menu-item="zuletzt"])')].map((b) => b.textContent);
  expect(items).toEqual(['Neues Projekt', 'Projekt öffnen …', 'Zur Startseite', 'Speichern unter …', 'Ablage verknüpfen …', 'Einstellungen', 'Über LV-Studio']);
  act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
  expect(document.querySelector('[data-frame-menu] [role="menu"]')).toBeNull();
}, 90000);

it('the two rails: Projekt-Browser, Workflow, Dateien, Offene Punkte left; Eigenschaften, Gliederung, Hinweise, Verlauf | PDF-Werkzeug, Wandler at the top and Einstellungen, Suche, Info at the foot right; marked only while seen', async () => {
  await demo();
  const items = (side: string) =>
    [...document.querySelectorAll(`[data-rail="${side}"] [data-rail-item], [data-rail="${side}"] [data-rail-slot]`)].map(
      (b) => b.getAttribute('data-rail-item') ?? b.getAttribute('data-rail-slot'),
    );
  // 14 Dec 2026: „Projekte“ went (its list is „Zuletzt geöffnet“ in ☰); the Projekt-Browser's entry says its window's name.
  expect(items('left')).toEqual(['projekt', STATIONS_WINDOW_ID, 'dateien', 'offene-punkte']);
  expect(document.querySelector('[data-rail-item="projekt"]')?.getAttribute('aria-label')).toBe('Projekt-Browser');
  expect(items('right')).toEqual([PROPERTIES_WINDOW_ID, OUTLINE_WINDOW_ID, 'hinweise', HISTORY_WINDOW_ID, 'pdf-werkzeug', 'wandler', 'einstellungen', 'suche', 'info']);
  const item = (id: string) => document.querySelector(`[data-rail-item="${id}"]`) as HTMLElement;
  // A window's item is its switch (data-dock-toggle), named and marked while it is seen.
  expect(item(STATIONS_WINDOW_ID).getAttribute('data-dock-toggle')).toBe(STATIONS_WINDOW_ID);
  expect(item(STATIONS_WINDOW_ID).getAttribute('aria-label')).toBe('Workflow');
  expect(item(STATIONS_WINDOW_ID).getAttribute('aria-pressed')).toBe('true');
  expect(item(HISTORY_WINDOW_ID).getAttribute('aria-pressed')).toBe('false');
  act(() => void fireEvent.click(item(HISTORY_WINDOW_ID)));
  expect(win(HISTORY_WINDOW_ID)?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone')).toBe('right');
  expect(win(HISTORY_WINDOW_ID)?.querySelector('[data-seite="verlauf"]')).not.toBeNull();
  expect(item(HISTORY_WINDOW_ID).getAttribute('aria-pressed')).toBe('true');
  // Opened from the rail it never replaces (14 Dec 2026): it stacks below „Eigenschaften“ and „Gliederung“.
  const column = (side: string) => [...document.querySelectorAll(`[data-dock-zone="${side}"] [data-window]`)].map((w) => w.getAttribute('data-window'));
  expect(column('right')).toEqual([PROPERTIES_WINDOW_ID, OUTLINE_WINDOW_ID, HISTORY_WINDOW_ID]);
  expect(item(PROPERTIES_WINDOW_ID).getAttribute('aria-pressed')).toBe('true');
  act(() => void fireEvent.click(item(HISTORY_WINDOW_ID)));
  expect(win(HISTORY_WINDOW_ID)).toBeNull();
  expect(column('right')).toEqual([PROPERTIES_WINDOW_ID, OUTLINE_WINDOW_ID]);
  // Dateien: a window at the left with the Ablage, one list (KA3: „Im Projekt“ went); it stacks below the Workflow.
  expect(item('dateien').getAttribute('aria-pressed')).toBe('false');
  act(() => void fireEvent.click(item('dateien')));
  expect(win('dateien')?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone')).toBe('left');
  expect(column('left')).toEqual([STATIONS_WINDOW_ID, 'dateien']);
  expect(item('dateien').getAttribute('aria-pressed')).toBe('true');
  expect(item(STATIONS_WINDOW_ID).getAttribute('aria-pressed')).toBe('true');
  expect(win('dateien')?.querySelector('[data-loaded-stands]')).not.toBeNull();
  expect(win('dateien')?.querySelector('[data-frame-files-tab]')).toBeNull();
  expect(document.querySelector('[data-frame-files] [data-loaded-stands]')).not.toBeNull();
  expect(document.querySelector('[data-frame-files] [data-ablage]')).not.toBeNull();
  // The next one stacks below as well; there is no lock (14 Dec 2026).
  expect(document.querySelector('[data-dock-lock]')).toBeNull();
  act(() => void fireEvent.click(item('offene-punkte')));
  expect(column('left')).toEqual([STATIONS_WINDOW_ID, 'dateien', 'offene-punkte']);
  expect(win('offene-punkte')?.querySelector('[data-item-panel]')).not.toBeNull();
  // „als Tabelle“: the Workflow „Offene Punkte“ in the middle.
  await act(async () => void fireEvent.click(win('offene-punkte')?.querySelector('[data-item-panel-table]') as HTMLElement));
  await waitFor(() => expect(useStack.getState().stack?.tracks.find((t) => t.id === useStack.getState().activeTrack)?.phase).toBe('offen'), T_OUT);
  await act(async () => void fireEvent.click(document.querySelector('[data-top-tabs-list] [data-top-tab="lv-erstellung"]') as HTMLElement));
  await waitFor(() => expect(useStack.getState().activeTrack).toContain('lv-erstellung'), T_OUT);
  act(() => void fireEvent.click(item('offene-punkte')));
  act(() => void fireEvent.click(item('dateien')));
  expect(win('dateien')).toBeNull();
  expect(column('left')).toEqual([STATIONS_WINDOW_ID]);
  // Suche: the palette (Strg+K too), marked while it is open.
  act(() => void fireEvent.click(item('suche')));
  expect(document.querySelector('[data-frame-palette] [data-befehlspalette]')).not.toBeNull();
  expect(item('suche').getAttribute('aria-expanded')).toBe('true');
  act(() => void fireEvent.keyDown(document.querySelector('[data-befehlspalette]') as HTMLElement, { key: 'Escape' }));
  expect(document.querySelector('[data-frame-palette]')).toBeNull();
  act(() => void fireEvent.keyDown(document, { key: 'k', ctrlKey: true }));
  expect(document.querySelector('[data-frame-palette]')).not.toBeNull();
  act(() => void fireEvent.keyDown(document.querySelector('[data-befehlspalette]') as HTMLElement, { key: 'Escape' }));
  // „Hinweise“: Lindenhof has notices — the sign, the words and the count; the list opens beside the rail.
  const notices = document.querySelector('[data-rail="right"] [data-notices-button]') as HTMLElement;
  expect(notices.querySelector('svg')).not.toBeNull();
  expect(notices.querySelector('[data-notices-word]')?.textContent).toMatch(/^\d+ Hinweise?$/);
  expect(notices.querySelector('[data-notices-count]')?.textContent).toMatch(/^\d+$/);
  act(() => void fireEvent.click(notices, { detail: 1 }));
  expect(document.querySelectorAll('[data-notices-list] [data-notice]').length).toBeGreaterThan(0);
  act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
  expect(document.querySelector('[data-notices-list]')).toBeNull();
  // Info: the window „Über LV-Studio“.
  act(() => void fireEvent.click(item('info')));
  expect(document.querySelector('[data-frame-menu-window="ueber"]')).not.toBeNull();
  expect(item('info').getAttribute('aria-pressed')).toBe('true');
  act(() => void fireEvent.click(item('info')));
  expect(document.querySelector('[data-frame-menu-window="ueber"]')).toBeNull();
  // The rail opens to show the names and remembers it.
  const expand = document.querySelector('[data-rail="left"] [data-rail-expand]') as HTMLElement;
  expect(expand.getAttribute('aria-expanded')).toBe('false');
  act(() => void fireEvent.click(expand));
  expect(document.querySelector('[data-rail="left"]')?.hasAttribute('data-rail-open')).toBe(true);
  expect(document.querySelector('[data-rail="right"]')?.hasAttribute('data-rail-open')).toBe(false);
  expect(JSON.parse(localStorage.getItem(`${DOCK_KEY}.rails`) ?? '{}')).toEqual({ left: true, right: false });
}, 90000);

it('the windows carry the shared contents and dock at the sides the design allows; every side window has the lock', async () => {
  await demo();
  // Start: Workflow left, Fahrplan at the bottom, Eigenschaften right with Gliederung below it; Verlauf closed.
  const zone = (id: string) => win(id)?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone');
  expect(zone(STATIONS_WINDOW_ID)).toBe('left');
  expect(zone(TRANSIT_WINDOW_ID)).toBe('bottom');
  expect(zone(PROPERTIES_WINDOW_ID)).toBe('right');
  expect(zone(OUTLINE_WINDOW_ID)).toBe('right');
  expect(win(HISTORY_WINDOW_ID)).toBeNull();
  expect(win(KIT_WINDOW_ID)).toBeNull();
  // Each title line offers the sides of the design's table, then schwebend; no lock (14 Dec 2026).
  const offered = (id: string) => [...(win(id)?.querySelectorAll('[data-dock-to]') ?? [])].map((b) => b.getAttribute('data-dock-to'));
  expect(offered(STATIONS_WINDOW_ID)).toEqual(['left', 'float']);
  expect(offered(PROPERTIES_WINDOW_ID)).toEqual(['right', 'bottom', 'float']);
  expect(document.querySelector('[data-dock-lock]')).toBeNull();
  // The Fahrplan's head carries unten, oben, schwebend, Vollbild and × again (14 Dec 2026), no ⧉; its commands
  // (kit-window.test.tsx) and a double-click on its head (fills the middle) stay.
  expect(offered(TRANSIT_WINDOW_ID)).toEqual(['bottom', 'top', 'float']);
  expect(win(TRANSIT_WINDOW_ID)?.querySelector('[data-window-popout]')).toBeNull();
  expect(win(TRANSIT_WINDOW_ID)?.querySelector('[data-window-buttons] [data-dock-large]')).toBeTruthy();
  expect(win(TRANSIT_WINDOW_ID)?.querySelector('[data-window-buttons] [data-window-close]')).toBeTruthy();
  act(() => void fireEvent.doubleClick(win(TRANSIT_WINDOW_ID)?.querySelector('[data-window-bar]') as HTMLElement));
  expect(win(TRANSIT_WINDOW_ID)?.closest('[data-dock-large-slot]')).toBeTruthy();
  act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
  expect(zone(TRANSIT_WINDOW_ID)).toBe('bottom');
  expect(win(TRANSIT_WINDOW_ID)?.querySelector('[data-transit-map]')).toBeTruthy();
  expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-properties]')).toBeTruthy();
  // The Fahrplan's legend: a tool in its title line, left of the group; closed at the start, remembered, Escape closes.
  expect(win(TRANSIT_WINDOW_ID)?.querySelector('[data-transit-legend]')).toBeNull();
  const legend = () => win(TRANSIT_WINDOW_ID)?.querySelector('[data-window-tools] [data-frame-legend-button]') as HTMLElement;
  expect(legend().getAttribute('aria-pressed')).toBe('false');
  act(() => void fireEvent.click(legend()));
  expect(win(TRANSIT_WINDOW_ID)?.querySelector('[data-transit-legend]')).toBeTruthy();
  expect(localStorage.getItem('lvs.frame.legend')).toBe('open');
  act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
  expect(win(TRANSIT_WINDOW_ID)?.querySelector('[data-transit-legend]')).toBeNull();
  expect(localStorage.getItem('lvs.frame.legend')).toBe('closed');
  // „Einpassen“ beside the legend: off at the start, a press fits the whole plan, a second leaves it.
  const fit = () => win(TRANSIT_WINDOW_ID)?.querySelector('[data-window-tools] [data-frame-fit-button]') as HTMLElement;
  expect(fit().textContent).toBe(T.fit.label);
  expect(fit().getAttribute('aria-pressed')).toBe('false');
  expect(fit().getAttribute('title')).toBe(T.fit.on);
  act(() => void fireEvent.click(fit()));
  expect(fit().getAttribute('aria-pressed')).toBe('true');
  expect(useFrame.getState().fahrplanWhole).toBe(true);
  act(() => void fireEvent.click(fit()));
  expect(useFrame.getState().fahrplanWhole).toBe(false);
  // Gliederung stands below Eigenschaften from the start (they share the right column).
  expect([...document.querySelectorAll('[data-dock-zone="right"] [data-window]')].map((w) => w.getAttribute('data-window'))).toEqual([PROPERTIES_WINDOW_ID, OUTLINE_WINDOW_ID]);
  for (const id of [STATIONS_WINDOW_ID, PROPERTIES_WINDOW_ID, OUTLINE_WINDOW_ID]) {
    for (const to of offered(id).filter((x) => x !== 'float')) {
      act(() => void fireEvent.click(win(id)?.querySelector(`[data-dock-to="${to}"]`) as HTMLElement));
      expect(zone(id)).toBe(to);
    }
    act(() => void fireEvent.click(win(id)?.querySelector('[data-dock-to="float"]') as HTMLElement));
    expect(win(id)?.getAttribute('data-window-mode')).toBe('float');
  }
  // The place is remembered under the frame's key, with no lock.
  const kept = JSON.parse(localStorage.getItem(DOCK_KEY) ?? '{}').windows[PROPERTIES_WINDOW_ID];
  expect(kept).toEqual(expect.objectContaining({ place: 'float' }));
  expect(kept).not.toHaveProperty('locked');
}, 90000);

it('the Baukasten is a window (NF2): its sign opens it filling the middle, pressed again it closes; a jump anywhere shows the work again; with the middle in Vollbild it stays', async () => {
  await demo();
  const kitButton = () => document.querySelector(`[data-dock-top] [data-dock-toggle="${KIT_WINDOW_ID}"]`) as HTMLElement;
  expect(kitButton().getAttribute('aria-pressed')).toBe('false');
  toggle(KIT_WINDOW_ID);
  await waitFor(() => expect(document.querySelector('[data-dock-middle] [data-dock-large-slot] [data-window="baukasten"] [data-frame-kit] [data-bk-graph]')).toBeTruthy(), T_OUT);
  expect(kitButton().getAttribute('aria-pressed')).toBe('true');
  // Its head says „Baukasten“.
  expect(win(KIT_WINDOW_ID)?.querySelector('[data-window-title]')?.textContent).toBe(T.windows.baukasten);
  // The middle in Vollbild: the side windows go, the Baukasten filling the middle stays.
  const full = document.querySelector('[data-dock-middle-head] [data-dock-middle-full]') as HTMLElement;
  act(() => void fireEvent.click(full));
  expect(win(STATIONS_WINDOW_ID)).toBeNull();
  expect(win(PROPERTIES_WINDOW_ID)).toBeNull();
  expect(document.querySelector('[data-dock-middle] [data-frame-kit]')).toBeTruthy();
  expect(kitButton().getAttribute('aria-pressed')).toBe('true');
  // Escape: the Baukasten leaves Vollbild first (docked at the top), then the middle gives the side windows back.
  act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
  act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
  expect(win(STATIONS_WINDOW_ID)).toBeTruthy();
  // Pressed again: closed, the work in sight.
  toggle(KIT_WINDOW_ID);
  expect(win(KIT_WINDOW_ID)).toBeNull();
  // A jump anywhere shows the work again: the Baukasten filling the middle closes.
  act(() => void paletteCommands().find((c) => c.id === 'baukasten-vollbild')?.run(''));
  expect(useFrame.getState().kitLarge).toBe(true);
  const key = useStore.getState().project?.positions[0]?.key as string;
  await act(async () => void (await frameNavigator({ kind: 'position', key })));
  expect(win(KIT_WINDOW_ID)).toBeNull();
  expect(useFrame.getState().kitLarge).toBe(false);
}, 90000);

it('„Gliederung“: the LV’s titles while the table is in the middle, a click shows the position; else a sentence', async () => {
  await demo();
  await act(async () => void showLvGrid());
  await waitFor(() => expect(document.querySelector('[data-dock-middle] tr[data-lv-grid-row="position"]')).toBeTruthy(), { timeout: 70000 });
  // „Gliederung“ is open from the start, below „Eigenschaften“.
  const outline = () => win(OUTLINE_WINDOW_ID) as HTMLElement;
  await waitFor(() => expect(outline().querySelector('[data-lv-outline] [data-lv-outline-title]')).toBeTruthy(), T_OUT);
  const titles = [...outline().querySelectorAll('[data-lv-outline-title] [data-lv-outline-name]')].map((t) => t.textContent);
  expect(titles).toEqual(useStore.getState().project?.titles.map((t) => t.name));
  // A title opens to its positions; a click on one shows it in the table.
  const first = outline().querySelector('[data-lv-outline-title] [data-lv-outline-toggle]') as HTMLElement;
  act(() => void fireEvent.click(first));
  const pos = outline().querySelector('[data-lv-outline-position]') as HTMLElement;
  expect(pos).toBeTruthy();
  act(() => void fireEvent.click(pos));
  // The Baukasten in the middle: no structure, said in words.
  toggle(KIT_WINDOW_ID);
  await waitFor(() => expect(outline().querySelector('[data-frame-outline-none]')?.textContent).toBe(T.outline.none), T_OUT);
}, 90000);

it('the Projekt-Browser: by AVA (projektweit, Ausschreibung, Vergabe, Abrechnung) or by VE; a VE opens, a Workflow opens; only Workflows, no way to move one into another phase', async () => {
  await demo();
  act(() => void fireEvent.click(document.querySelector('[data-rail-item="projekt"]') as HTMLElement));
  const browser = () => win('projekt') as HTMLElement;
  const stack = () => useStack.getState().stack;
  // The head says what the window is; the project's name stands above the tree.
  expect(browser().querySelector('[data-window-title]')?.textContent).toBe('Projekt-Browser');
  expect(browser().querySelector('[data-browser-project-name]')?.textContent).toBe(stack()?.name);
  // „nach VE“ stands left, „nach AVA“ right (NF6); at the first start the order is „nach VE“ (NF6b).
  const orders = () => [...browser().querySelectorAll('[data-browser-order-switch] > button')] as HTMLElement[];
  expect(orders().map((b) => b.textContent)).toEqual(['nach VE', 'nach AVA']);
  expect(browser().querySelector('[data-project-browser]')?.getAttribute('data-browser-order')).toBe('ve');
  // By AVA: the phases in their order, projektweit first.
  act(() => void fireEvent.click(orders()[1] as HTMLElement));
  const phases = () => [...browser().querySelectorAll('[data-browser-tree] > [data-browser-node="phase"] > [data-browser-row] [data-browser-name]')].map((n) => n.textContent);
  expect(phases()).toEqual(['projektweit', 'Ausschreibung', 'Vergabe', 'Abrechnung']);
  // The open Workflow is marked.
  expect(browser().querySelector(`[data-browser-workflow="${useStack.getState().activeTrack}"]`)?.getAttribute('aria-current')).toBe('true');
  // By VE: the project-wide ones first, then each VE; remembered.
  act(() => void fireEvent.click(orders()[0] as HTMLElement));
  expect(browser().querySelector('[data-project-browser]')?.getAttribute('data-browser-order')).toBe('ve');
  expect(localStorage.getItem('lvs.frame.browserOrder')).toBe('ve');
  const ves = [...browser().querySelectorAll('[data-browser-ve]')].map((b) => b.getAttribute('data-browser-ve'));
  expect(ves).toEqual(stack()?.trades.map((g) => g.id));
  // „+ VE“ asks for a name and creates the VE; a click on a VE opens it like the LV switch.
  const first = useStack.getState().activeTrade as string;
  act(() => void fireEvent.click(browser().querySelector('[data-browser-add-ve]') as HTMLElement));
  const field = browser().querySelector('[data-frame-new-ve] input') as HTMLInputElement;
  act(() => void fireEvent.change(field, { target: { value: 'Fliesen' } }));
  await act(async () => void fireEvent.keyDown(field, { key: 'Enter' }));
  expect(stack()?.trades.map((g) => g.name)).toContain('Fliesen');
  expect(browser().querySelector('[data-frame-new-ve]')).toBeNull();
  await act(async () => void fireEvent.click(browser().querySelector(`[data-browser-ve="${first}"]`) as HTMLElement));
  await waitFor(() => expect(useStack.getState().activeTrade).toBe(first), T_OUT);
  // A double-click on a VE's name renames it in place (NF6); a taken name is refused there in words, Escape keeps the old one.
  const veField = () => browser().querySelector(`[data-browser-ve-name-field="${first}"]`) as HTMLInputElement | null;
  const old = stack()?.trades.find((g) => g.id === first)?.name;
  act(() => void fireEvent.doubleClick(browser().querySelector(`[data-browser-ve="${first}"]`) as HTMLElement));
  expect(veField()?.value).toBe(old);
  act(() => void fireEvent.change(veField() as HTMLInputElement, { target: { value: 'fliesen' } }));
  act(() => void fireEvent.keyDown(veField() as HTMLInputElement, { key: 'Enter' }));
  expect(browser().querySelector('[data-browser-ve-refusal]')?.textContent).toBe('Die Vergabeeinheit „Fliesen“ gibt es in diesem Projekt schon.');
  expect(veField()).not.toBeNull();
  act(() => void fireEvent.keyDown(veField() as HTMLInputElement, { key: 'Escape' }));
  expect(veField()).toBeNull();
  expect(stack()?.trades.find((g) => g.id === first)?.name).toBe(old);
  act(() => void fireEvent.doubleClick(browser().querySelector(`[data-browser-ve="${first}"]`) as HTMLElement));
  act(() => void fireEvent.change(veField() as HTMLInputElement, { target: { value: 'Bodenbeläge' } }));
  act(() => void fireEvent.keyDown(veField() as HTMLInputElement, { key: 'Enter' }));
  expect(veField()).toBeNull();
  expect(stack()?.trades.find((g) => g.id === first)?.name).toBe('Bodenbeläge');
  expect(browser().querySelector(`[data-browser-ve="${first}"]`)?.textContent).toContain('Bodenbeläge');
  // The tab's context and the status line read the name from the project too.
  await waitFor(() => expect(document.querySelector('[data-status-line] [data-status-place="ve"]')?.textContent ?? '').toContain('Bodenbeläge'), T_OUT);
  // Workflows only: a Workflow's row has no button beside its name, and no block is listed under it (its
  // phase is set in „Eigenschaften“).
  act(() => void fireEvent.click(orders()[1] as HTMLElement));
  expect(browser().querySelector('[data-project-browser]')?.getAttribute('data-browser-order')).toBe('ava');
  const rows = [...browser().querySelectorAll('[data-browser-node="workflow"]')];
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) {
    expect(row.querySelectorAll('button').length, row.textContent ?? '').toBe(1);
    expect(row.querySelector('ul')).toBeNull();
  }
}, 90000);

it('the window „Projekte“ went (14 Dec 2026): the projects this browser knows are „Zuletzt geöffnet“ in ☰, all of them, the open one marked; a stored arrangement that still has the window reads without a word', async () => {
  localStorage.setItem(
    DOCK_KEY,
    JSON.stringify({
      zones: { left: { size: 320, windows: ['projekte', STATIONS_WINDOW_ID] } },
      windows: {
        projekte: { place: 'left', share: 1, rect: { x: 100, y: 100, w: 300, h: 400 }, back: 'left' },
        [STATIONS_WINDOW_ID]: { place: 'left', share: 1, rect: { x: 100, y: 100, w: 300, h: 400 }, back: 'left' },
      },
    }),
  );
  await demo();
  expect(win('projekte')).toBeNull();
  expect(document.querySelector('[data-rail-item="projekte"]')).toBeNull();
  expect([...document.querySelectorAll('[data-dock-zone="left"] [data-window]')].map((w) => w.getAttribute('data-window'))).toEqual([STATIONS_WINDOW_ID]);
  expect(useFrame.getState().said ?? '').not.toContain('Projekte');
  // The menu lists every project this browser knows (no cut at five), the open one with ✓ and `aria-current`.
  act(() => void fireEvent.click(document.querySelector('[data-frame-menu] > button') as HTMLElement));
  await act(async () => void (await useStore.getState().refreshRecent().catch(() => undefined)));
  const open = useStack.getState().stack?.name as string;
  const recent = [open, 'Projekt B', 'Projekt C', 'Projekt D', 'Projekt E', 'Projekt F'].map((name, i) => ({ id: `p${i}`, name, edited: `2026-12-0${i + 1}T10:00:00`, modules: [] }));
  act(() => useStore.setState({ recent }));
  const entries = [...document.querySelectorAll('[data-frame-menu-recent] [data-frame-menu-item="zuletzt"]')];
  expect(entries.map((e) => e.textContent)).toEqual([`✓${open}`, 'Projekt B', 'Projekt C', 'Projekt D', 'Projekt E', 'Projekt F']);
  expect(entries.map((e) => e.getAttribute('aria-current'))).toEqual(['true', null, null, null, null, null]);
  expect(entries[1]?.getAttribute('title')).toBe(T.menu.recentEdited('2026-12-02'));
}, 90000);

it('an arrangement remembered by an older version still loads: a window at a side it may no longer have goes back to its start (said); the Baukasten window, a window again since NF2, keeps its place without a word', async () => {
  localStorage.setItem(
    DOCK_KEY,
    JSON.stringify({
      zones: { left: { size: 320, windows: [TRANSIT_WINDOW_ID] }, right: { size: 380, windows: [PROPERTIES_WINDOW_ID] }, bottom: { size: 300, windows: [KIT_WINDOW_ID] } },
      windows: {
        [TRANSIT_WINDOW_ID]: { place: 'left', share: 1, rect: { x: 100, y: 100, w: 600, h: 400 }, back: 'left' },
        [KIT_WINDOW_ID]: { place: 'bottom', share: 1, rect: { x: 100, y: 100, w: 600, h: 400 }, back: 'bottom' },
        [PROPERTIES_WINDOW_ID]: { place: 'right', share: 1, rect: { x: 100, y: 100, w: 600, h: 400 }, back: 'right' },
      },
    }),
  );
  await demo();
  expect(win(TRANSIT_WINDOW_ID)?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone')).toBe('bottom');
  expect(win(PROPERTIES_WINDOW_ID)?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone')).toBe('right');
  expect(win(KIT_WINDOW_ID)?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone')).toBe('bottom');
  // The window that arrangement did not know: at its start place.
  expect([...document.querySelectorAll('[data-dock-zone="left"] [data-window]')].map((w) => w.getAttribute('data-window'))).toEqual([STATIONS_WINDOW_ID]);
  expect(win(STATIONS_WINDOW_ID)?.querySelector('[data-workflow-tab]')).toBeTruthy();
  // Said once: the Fahrplan's place, never the Baukasten.
  const said = useFrame.getState().said ?? '';
  expect(said).toContain('„Fahrplan“');
  expect(said).not.toContain('Baukasten');
}, 90000);

it('„Stationen“ (A1): at the left a vertical list under the Workflow’s name, the open Station unfolded; a click on a Station shows it in „Eigenschaften“', async () => {
  await demo();
  const stations = () => win(STATIONS_WINDOW_ID) as HTMLElement;
  // The head says, small, the kind of view: „Workflow“, never which one.
  expect(stations().querySelector('[data-window-name]')?.textContent).toBe('Workflow');
  expect(stations().querySelector('[data-window-subject]')).toBeNull();
  expect(stations().querySelector('[data-tab-strip]')?.getAttribute('data-tab-orientation')).toBe('column');
  const open = stations().querySelector('[data-workflow-item][data-open]') as HTMLElement;
  expect(open.querySelector('[data-workflow-tab]')?.getAttribute('aria-current')).toBe('true');
  expect(open.querySelectorAll('[data-lv-station]').length).toBeGreaterThan(0);
  expect(stations().querySelectorAll('[data-workflow-item]:not([data-open]) [data-lv-station]').length).toBe(0);
  // Floating: the list too.
  act(() => void fireEvent.click(stations().querySelector('[data-dock-to="float"]') as HTMLElement));
  expect(stations().querySelector('[data-tab-strip]')?.getAttribute('data-tab-orientation')).toBe('column');
  act(() => void fireEvent.click(stations().querySelector('[data-dock-to="left"]') as HTMLElement));
  await waitFor(() => expect(document.querySelector('[data-run-progress]')).toBeNull(), { timeout: 70000 });
  // The window names the open Workflow only (NF1). Another Workflow by its tab: it opens, and „Eigenschaften“
  // shows the Workflow itself (A4, NE1.3). An example load of an earlier test may still end in the background
  // by showing the main LV (`toStart`) and take the open Station back; then the click is made again.
  expect(stations().querySelectorAll('[data-workflow-item]')).toHaveLength(1);
  const other = document.querySelector('[data-top-tabs-list] [data-top-tab][data-node]:not([aria-selected="true"])') as HTMLElement;
  const node = other.getAttribute('data-node') as string;
  const stationLabel = other.querySelector('[data-top-tab-label]')?.textContent;
  await waitFor(async () => {
    if (useStack.getState().activeNode !== node) {
      await act(async () => {
        fireEvent.click(document.querySelector(`[data-top-tabs-list] [data-top-tab][data-node="${node}"]`) as HTMLElement);
      });
    }
    expect(useStack.getState().activeNode).toBe(node);
  }, T_OUT);
  expect(stations().querySelector('[data-workflow-item][data-open] [data-tab-label]')?.textContent).toBe(stationLabel);
  await waitFor(() => expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-properties-name]')?.textContent).toBe(stationLabel), T_OUT);
  expect(win(PROPERTIES_WINDOW_ID)?.querySelector(`[data-properties-kind="workflow"][data-properties-workflow-node="${node}"]`)).toBeTruthy();
  // A click on a Baustein: it is what „Eigenschaften“ shows.
  const block = stations().querySelector('[data-workflow-item][data-open] [data-lv-station]:not([data-lv-boundary])') as HTMLElement;
  const label = block.querySelector('[data-tab-label]')?.textContent;
  await act(async () => {
    fireEvent.click(block);
  });
  await waitFor(() => expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-properties-name]')?.textContent).toBe(label), T_OUT);
}, 90000);

it('at half width (960 px) „Stationen“ stays a narrow column at the left; the other side window lies over the middle', async () => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 960 });
  await demo();
  expect(win(STATIONS_WINDOW_ID)?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone')).toBe('left');
  expect((document.querySelector('[data-dock-work]') as HTMLElement).style.getPropertyValue('--dock-left')).toBe('180px');
  expect(win(PROPERTIES_WINDOW_ID)).toBeNull();
}, 90000);

it('the words on screen (A5, NB1.8, NE2.3): Baustein (never Station), the Arten (no old group), LV instead of Gewerk', async () => {
  await demo();
  // The signs of the Arten in the window „Workflow“ are named by the Arten's words; no old group word is left.
  const names = [...(win(STATIONS_WINDOW_ID)?.querySelectorAll('[data-lv-station] [data-art-sign]') ?? [])].map((n) => n.getAttribute('aria-label'));
  expect(names.length).toBeGreaterThan(0);
  for (const n of names) expect(Object.values(ROLE_NAME)).toContain(n);
  expect(win(STATIONS_WINDOW_ID)?.textContent).not.toMatch(/\b(input|data|work|output|ohne Gruppe|übersetzt|Arbeitsbaustein)\b/);
  expect(JSON.stringify(T)).not.toMatch(/Arbeitsbaustein|Stationsgruppe|Bausteinart|ohne Gruppe/);
  // The frame's own words: no „Gewerk“, no „Station“ (NB1.8): a Workflow node is a Baustein.
  expect(TAB_WORDS).toEqual({
    workflows: 'Bausteine',
    stations: 'Bausteine darin',
    noWorkflows: 'Kein LV geöffnet',
    // NF8a: states as words, no sentence.
    noStations: 'keine Bausteine',
    workflowWithoutStations: 'keine Bausteine',
    outside: 'Ohne Workflow',
    stateGroups: { fehler: 'Fehler', pruefen: 'zu prüfen', veraltet: 'nicht aktuell', offen: 'offen', fertig: 'fertig', geplant: 'geplant' },
  });
  // The three sortings of „Workflow“ (NE2.2, NE16.8); the rails' words; T3: the status line's word.
  expect(T.stationsView).toEqual({ group: 'Sortierung', ablauf: 'Ablauf', art: 'Art', zustand: 'Zustand' });
  expect([T.rails.workflow, T.rails.files, T.rails.openItems, T.rails.search, T.rails.info, T.rails.collapse]).toEqual(['Workflow', 'Dateien', 'Offene Punkte', 'Suche', 'Info', 'Einklappen']);
  expect(NOTICES_WORDS.short?.(0)).toBe('!');
  expect(NOTICES_WORDS.short?.(3)).toBe('3');
  expect(T.example).toEqual({ long: 'Beispiel-Oberfläche', short: 'Beispiel' });
  expect(NOTICES_WORDS.tip(0)).toBe('Keine Hinweise zum offenen Workflow');
  expect(NOTICES_WORDS.tip(2)).toBe('2 Hinweise zum offenen Workflow zeigen');
  expect(T.back).toBe('← zurück zum Baustein');
  expect(DOCK_WORDS.to.left.label).toBe('andocken links');
  expect(DOCK_WORDS).not.toHaveProperty('lock');
  // The LV with its list, the Workflow tabs, the plus, the line of a Workflow the other LV lacks.
  expect(T.lv.tip('Maler')).toBe('LV „Maler“: anderes LV wählen');
  expect([T.lv.list, T.lv.search, T.lv.none, T.lv.newLv, T.lv.newName]).toEqual(['LVs des Projekts', 'LV suchen', 'Kein LV gefunden', 'Neues LV', 'Name des neuen LV']);
  expect([T.lv.work(1), T.lv.work(2)]).toEqual(['1 Workflow braucht Arbeit', '2 Workflows brauchen Arbeit']);
  expect([T.add.tip, T.add.none, T.add.palette, T.add.file]).toEqual(['Workflow hinzufügen', 'Alle Workflows sind angelegt', 'Aus der Palette', 'Aus Datei laden …']);
  expect(T.add.station('Mengen')).toBe('„Mengen“ ist ein Baustein, kein Workflow.');
  expect(T.add.lvExists('Bodenbelag')).toBe('LV-Erstellung gibt es in Bodenbelag schon.');
  expect(T.missing.line('Abrechnung', 'Maler')).toBe('Abrechnung gibt es in Maler noch nicht.');
  expect(T.missing.create('Abrechnung')).toBe('Abrechnung anlegen');
  expect(TOP_TABS_WORDS.row).toBe('Workflows');
  expect([TOP_TABS_WORDS.more.sign(2), TOP_TABS_WORDS.more.name(1), TOP_TABS_WORDS.more.name(2)]).toEqual(['2 »', '1 weitere Workflow', '2 weitere Workflows']);
  expect(TOP_TABS_WORDS.work).toEqual({ sign: '•', name: 'braucht Arbeit' });
  const shown = [...document.querySelectorAll('[data-dock-top], [data-window="stationen"]')].map((e) => e.textContent ?? '').join(' ');
  expect(shown).not.toMatch(/\bGewerk/);
}, 90000);

it('light and dark: light at the first start; the sign switches, sets the attribute on <html> and is remembered', async () => {
  await demo();
  const html = document.documentElement;
  const sign = document.querySelector('[data-dock-top] [data-frame-theme-button]') as HTMLElement;
  expect(html.getAttribute(THEME_ATTR)).toBe('hell');
  expect(html.getAttribute(SKIN_ATTR)).toBe('standard');
  expect(sign.getAttribute('aria-pressed')).toBe('false');
  expect(sign.getAttribute('aria-label')).toBe('Dunkel');
  expect(sign.getAttribute('title')).toBe('Dunkel');
  act(() => void fireEvent.click(sign));
  expect(html.getAttribute(THEME_ATTR)).toBe('dunkel');
  expect(sign.getAttribute('aria-pressed')).toBe('true');
  expect(sign.getAttribute('title')).toBe('Hell');
  expect(localStorage.getItem(THEME_KEY)).toBe('dunkel');
  act(() => void fireEvent.click(sign));
  expect(html.getAttribute(THEME_ATTR)).toBe('hell');
  expect(localStorage.getItem(THEME_KEY)).toBe('hell');
  // The host's answer goes the same way (the first-start question, a choice made in another layout).
  act(() => frameLayout.lightDark('dark'));
  expect(html.getAttribute(THEME_ATTR)).toBe('dunkel');
  expect(html.getAttribute(SKIN_ATTR)).toBe('standard');
  expect(localStorage.getItem(THEME_KEY)).toBe('dunkel');
  cleanup();
  // Leaving the frame takes the attribute away.
  expect(html.hasAttribute(THEME_ATTR)).toBe(false);
  expect(html.hasAttribute(SKIN_ATTR)).toBe(false);
}, 90000);

it('a review link starts dark without remembering it (?theme=dark)', async () => {
  render(<FrameLayout search="?theme=dark" />);
  await waitFor(() => expect(document.documentElement.getAttribute(THEME_ATTR)).toBe('dunkel'), T_OUT);
  expect(localStorage.getItem(THEME_KEY)).toBeNull();
});

it('the sorting of the window „Workflow“ (NE2.2, NE16.8): Ablauf (the order of the run), Art (under the Arten’s words) and Zustand (what needs the planner first), no Datenart; the choice is remembered', async () => {
  await demo();
  const stations = () => win(STATIONS_WINDOW_ID) as HTMLElement;
  const views = () => [...stations().querySelectorAll('[data-frame-stations-view] > button')] as HTMLElement[];
  expect(views().map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
    ['Ablauf', 'true'],
    ['Art', 'false'],
    ['Zustand', 'false'],
  ]);
  expect(stations().querySelector('[data-frame-stations-view]')?.getAttribute('aria-label')).toBe('Sortierung');
  // Ablauf: the open Workflow's Bausteine in the order of the run, no heading.
  const strip = () => stations().querySelector('[data-tab-strip]') as HTMLElement;
  await waitFor(() => expect(strip().querySelectorAll('[data-station-run] [data-lv-station]').length).toBeGreaterThan(0), T_OUT);
  expect(strip().getAttribute('data-tab-view')).toBe('ablauf');
  const run = [...strip().querySelectorAll('[data-lv-station]')].map((b) => b.getAttribute('data-lv-station'));
  // The Baukasten's level in the order of the run, IN and OUT included (NE3).
  expect(run).toEqual(levelView(useStore.getState().workflow, [navigationNow()?.active?.node ?? '']).blocks.map((b) => b.id));
  expect(strip().querySelector('[data-workflow-item][data-open] [data-station-group-name]')).toBeNull();
  // Art: the same Bausteine under the Arten's words, in the order of the Arten, the run order inside.
  act(() => void fireEvent.click(views()[1] as HTMLElement));
  expect(views().map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
  expect(localStorage.getItem(STATIONS_VIEW_KEY)).toBe('art');
  expect(strip().getAttribute('data-tab-view')).toBe('art');
  expect(strip().getAttribute('data-tab-orientation')).toBe('column');
  const words = [...strip().querySelectorAll('[data-workflow-item][data-open] [data-station-group] > [data-station-group-name]')].map((n) => n.textContent ?? '');
  expect(words.length).toBeGreaterThan(1);
  const order = ROLE_ORDER.map((r) => ROLE_NAME[r]);
  expect(words).toEqual([...words].sort((x, y) => order.indexOf(x) - order.indexOf(y)));
  const byArt = [...strip().querySelectorAll('[data-lv-station]')].map((b) => b.getAttribute('data-lv-station'));
  expect([...byArt].sort()).toEqual([...run].sort());
  expect(strip().querySelectorAll('[data-lv-station][aria-current="true"]').length).toBe(1);
  // A click on a Baustein: the same path as in „Ablauf“ — „Eigenschaften“ shows it.
  await waitFor(() => expect(document.querySelector('[data-run-progress]')).toBeNull(), { timeout: 70000 });
  const other = strip().querySelector('[data-lv-station]:not([aria-current="true"]):not([data-lv-boundary])') as HTMLElement;
  const label = other.querySelector('[data-tab-label]')?.textContent;
  await act(async () => {
    fireEvent.click(other);
  });
  await waitFor(() => expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-properties-name]')?.textContent).toBe(label), T_OUT);
  await waitFor(() => expect(stations().querySelector('[data-lv-station][aria-current="true"] [data-tab-label]')?.textContent).toBe(label), T_OUT);
  // Zustand (NE16.8): the same Bausteine under the words of their states, worst first, the state's word beside each name.
  act(() => void fireEvent.click(views()[2] as HTMLElement));
  expect(views().map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
  expect(localStorage.getItem(STATIONS_VIEW_KEY)).toBe('zustand');
  expect(strip().getAttribute('data-tab-view')).toBe('zustand');
  const states = [...strip().querySelectorAll('[data-workflow-item][data-open] [data-station-group] > [data-station-group-name]')].map((n) => n.textContent ?? '');
  const stateOrder = ['Fehler', 'zu prüfen', 'nicht aktuell', 'offen', 'fertig', 'geplant'];
  expect(states.length).toBeGreaterThan(0);
  expect(states).toEqual([...states].sort((x, y) => stateOrder.indexOf(x) - stateOrder.indexOf(y)));
  const byState = [...strip().querySelectorAll('[data-lv-station]')];
  expect(byState.map((b) => b.getAttribute('data-lv-station')).sort()).toEqual([...run].sort());
  for (const b of byState) expect(b.querySelector('[data-tab-state]')?.textContent).toBeTruthy();
  // Remembered in this browser: a new start shows „Zustand“ again; nothing goes into the project. A sorting
  // remembered before NE2.2 keeps its meaning: Bausteinart is Art, Reihenfolge and Datenart are Ablauf.
  cleanup();
  expect(rememberedStationsView()).toBe('zustand');
  for (const [old, now] of [
    ['art', 'art'],
    ['kategorie', 'art'],
    ['stationen', 'ablauf'],
    ['datenart', 'ablauf'],
    ['quatsch', 'ablauf'],
  ] as const) {
    localStorage.setItem(STATIONS_VIEW_KEY, old);
    expect(rememberedStationsView(), old).toBe(now);
  }
}, 90000);

it('„Beispiel-Oberfläche“ stands at the right end of the status line, with a project and without one', async () => {
  render(<FrameLayout search="" />);
  const end = () => document.querySelector('[data-dock-status] [data-status-line] > [data-status-part="ende"]');
  await waitFor(() => expect(end()).toBeTruthy(), T_OUT);
  expect(end()?.querySelector('[data-frame-word="lang"]')?.textContent).toBe('Beispiel-Oberfläche');
  expect(end()?.querySelector('[data-frame-word="kurz"]')?.getAttribute('aria-hidden')).toBe('true');
  cleanup();
  await demo();
  const line = document.querySelector('[data-dock-status] [data-status-line]') as HTMLElement;
  expect(line.querySelector('[data-status-part="ort"]')).toBeTruthy();
  expect(line.lastElementChild?.getAttribute('data-status-part')).toBe('ende');
  expect(line.lastElementChild?.textContent).toContain('Beispiel-Oberfläche');
}, 90000);

/* ---------- The LV with its list, the Workflow tabs, the plus ---------- */

const tabNames = () => [...document.querySelectorAll('[data-top-tabs-list] [data-top-tab]')].map((b) => b.querySelector('[data-top-tab-label]')?.textContent);
const openTab = () => document.querySelector('[data-top-tabs-list] [data-top-tab][aria-selected="true"]')?.querySelector('[data-top-tab-label]')?.textContent ?? null;
/** The LV the bar's Workflows belong to: the VE in the status line. */
const lvName = () => document.querySelector('[data-status-line] [data-status-place="ve"]')?.textContent?.replace(/^VE /, '') ?? null;

/** The names of the Workflow nodes of a VE's LV-Erstellung, in their order: its tabs (NF1). */
function nodeNames(trade: string): string[] {
  const t = useStack.getState().stack?.tracks.find((x) => x.phase === 'lv-erstellung' && x.trade === trade);
  return (t?.workflow.blocks ?? []).filter((b) => b.definition === 'workflow').map((b) => b.label ?? b.id);
}

/** A further LV in the open project, through the session's one way (the list's „Neues LV“ uses it too). */
function addLv(name: string): string {
  const reason = createTrade(name);
  if (reason) throw new Error(reason);
  const id = useStack.getState().stack?.trades.at(-1)?.id;
  if (!id) throw new Error('kein LV');
  return id;
}

/** The kind of a Workflow node (a Station of the LV-Erstellung), read from its block. */
function kindOf(track: string | null, node: string | null): unknown {
  const t = useStack.getState().stack?.tracks.find((x) => x.id === track);
  return (t?.workflow.blocks.find((b) => b.id === node)?.config as { kind?: unknown } | undefined)?.kind;
}

it('the Workflow tabs: Lindenhof shows each Workflow of its LV-Erstellung by name (NF1; Dateien and Offene Punkte are in the left rail); the Bausteine are no tabs; Vergabe and Abrechnung are in the plus', async () => {
  await demo();
  const names = nodeNames('bodenbelag');
  expect(names.length).toBeGreaterThan(1);
  expect(tabNames()).toEqual(names);
  expect(tabNames()).not.toContain('LV-Erstellung');
  const openNode = useStore.getState().workflow.blocks.find((b) => b.id === useStack.getState().activeNode);
  expect(openTab()).toBe(openNode?.label);
  const tabs = [...document.querySelectorAll('[data-top-tabs-list] [data-top-tab]')];
  expect(tabs.map((t) => t.hasAttribute('data-group-start'))).toEqual(names.map(() => false));
  // The sign of a Workflow that needs work comes from the model, with words in the tab's name.
  const nav = navigationNow();
  for (const t of tabs) {
    const node = t.getAttribute('data-node');
    const work = nav?.workflows.some((w) => w.node === node && w.needsWork) ?? false;
    expect(t.hasAttribute('data-needs-work')).toBe(work);
    expect(t.getAttribute('aria-label')?.endsWith(`: ${TOP_TABS_WORDS.work.name}`)).toBe(work);
  }
  // The plus: no visible word, its name and tooltip; it offers what this LV has not, by name.
  const plus = document.querySelector('[data-frame-add-workflow-button]') as HTMLElement;
  expect(plus.getAttribute('aria-label')).toBe('Workflow hinzufügen');
  expect(plus.textContent).toBe('+');
  act(() => void fireEvent.click(plus));
  const offered = [...document.querySelectorAll('[data-frame-add-workflow-item]')].map((b) => b.textContent);
  expect(offered).toEqual(['Vergabe', 'Abrechnung']);
  // NE6: the fertigen Workflows stand first in the menu; the focus goes to the first of them.
  expect(document.activeElement?.getAttribute('data-frame-add-workflow-default')).toBe('raeume-bodenbelag');
  act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
  expect(document.querySelector('[data-frame-add-workflow] [role="menu"]')).toBeNull();
  expect(document.activeElement).toBe(plus);
  // Grundlagen from the Projekt-Browser opens it through the navigation; back by a Workflow's own tab.
  const lvTrack = useStack.getState().activeTrack;
  const second = navigationNow()?.workflows.filter((w) => w.track === lvTrack)[1];
  if (!second) throw new Error('zweite Station fehlt');
  await act(async () => void navigate(second.target));
  await waitFor(() => expect(useStack.getState().activeNode).toBe(second.node), T_OUT);
  const node = second.node;
  act(() => void fireEvent.click(document.querySelector('[data-rail-item="projekt"]') as HTMLElement));
  await act(async () => void fireEvent.click(document.querySelector('[data-browser-workflow="grundlagen"]') as HTMLElement));
  await waitFor(() => expect(useStack.getState().activeTrack).toBe('grundlagen'), T_OUT);
  expect(openTab()).toBeNull();
  expect(document.querySelector('[data-browser-workflow="grundlagen"]')?.getAttribute('aria-current')).toBe('true');
  await act(async () => void fireEvent.click(document.querySelector(`[data-top-tabs-list] [data-top-tab][data-node="${node}"]`) as HTMLElement));
  await waitFor(() => expect(useStack.getState().activeTrack).toBe(lvTrack), T_OUT);
  await waitFor(() => expect(useStack.getState().activeNode).toBe(node), T_OUT);
  // The plus creates: Vergabe of Bodenbelag becomes a tab, and is open.
  act(() => void fireEvent.click(plus));
  await act(async () => void fireEvent.click(document.querySelector('[data-frame-add-workflow-item="vergabe"]') as HTMLElement));
  await waitFor(() => expect(openTab()).toBe('Vergabe'), T_OUT);
  expect(tabNames()).toEqual([...names, 'Vergabe']);
}, 90000);

it('the LV list from the lens in the head of the Projekt-Browser: the open LV by name, a search field focused, every LV in the order of the project, the open one marked; it filters as typed; arrows, Enter, Escape', async () => {
  await demo();
  const openList = () => {
    if (!document.querySelector('[data-window="projekt"]')) act(() => void fireEvent.click(document.querySelector('[data-rail-item="projekt"]') as HTMLElement));
    act(() => void fireEvent.click(document.querySelector('[data-window="projekt"] [data-frame-lv-search-open]') as HTMLElement));
  };
  expect(lvName()).toBe('Bodenbelag');
  act(() => {
    addLv('Malerarbeiten');
    addLv('Fliesen- und Plattenarbeiten');
    addLv('Trockenbau');
  });
  // The open Workflow has an LV of its own: the button keeps showing it.
  expect(lvName()).toBe('Bodenbelag');
  openList();
  expect(document.querySelector('[data-frame-lv-list]')?.getAttribute('aria-label')).toBe('LV „Bodenbelag“: anderes LV wählen');
  const search = document.querySelector('[data-frame-lv-search]') as HTMLInputElement;
  expect(document.activeElement).toBe(search);
  const options = () => [...document.querySelectorAll('[data-frame-lv-option]')];
  const names = () => options().map((o) => o.querySelector('[data-frame-lv-option-name]')?.textContent);
  expect(names()).toEqual(['Bodenbelag', 'Malerarbeiten', 'Fliesen- und Plattenarbeiten', 'Trockenbau']);
  expect(options().map((o) => o.getAttribute('aria-current'))).toEqual(['true', null, null, null]);
  expect(options()[0]?.querySelector('[data-frame-lv-tick]')?.textContent).toBe('✓');
  // The count of Workflows that need work, from the model, as a number beside the name and in its name.
  const nav = navigationNow();
  for (const o of options()) {
    const g = nav?.trades.find((t) => t.id === o.getAttribute('data-frame-lv-option'));
    expect(o.querySelector('.fr-zahl-marke')?.textContent ?? null).toBe(g && g.open > 0 ? String(g.open) : null);
  }
  expect(document.querySelector('[data-frame-lv-new]')?.textContent).toContain('Neues LV');
  // Case is ignored, umlauts are as typed.
  act(() => void fireEvent.change(search, { target: { value: 'MALER' } }));
  expect(names()).toEqual(['Malerarbeiten']);
  act(() => void fireEvent.change(search, { target: { value: 'ü' } }));
  expect(options()).toHaveLength(0);
  expect(document.querySelector('[data-frame-lv-none]')?.textContent).toBe('Kein LV gefunden');
  act(() => void fireEvent.change(search, { target: { value: 'bau' } }));
  expect(names()).toEqual(['Trockenbau']);
  // Escape closes and gives the focus back to the lens.
  act(() => void fireEvent.keyDown(search, { key: 'Escape' }));
  expect(document.querySelector('[data-frame-lv-list]')).toBeNull();
  expect(document.activeElement).toBe(document.querySelector('[data-frame-lv-search-open]'));
  // Arrows and Enter: the second LV opens, on its LV-Erstellung (the Workflow kept).
  openList();
  const again = document.querySelector('[data-frame-lv-search]') as HTMLInputElement;
  act(() => void fireEvent.keyDown(again, { key: 'ArrowDown' }));
  expect(again.getAttribute('aria-activedescendant')).toBe('fr-lv-1');
  await act(async () => void fireEvent.keyDown(again, { key: 'Enter' }));
  await waitFor(() => expect(lvName()).toBe('Malerarbeiten'), T_OUT);
  expect(useStack.getState().stack?.tracks.find((t) => t.id === useStack.getState().activeTrack)).toMatchObject({ phase: 'lv-erstellung', trade: 'malerarbeiten' });
  expect(document.querySelector('[data-top-tabs-list] [data-top-tab][aria-selected="true"]')?.getAttribute('data-track')).toBe(useStack.getState().activeTrack);
  expect(document.activeElement).toBe(document.querySelector('[data-frame-lv-search-open]'));
}, 90000);

it('changing the LV keeps the Workflow: the same node by kind; without the Workflow one line and a button, nothing created before the click', async () => {
  await demo();
  let paint = '';
  act(() => {
    paint = addLv('Maler');
  });
  // In the LV-Erstellung on the node „Mengen“ (kind quantities): Maler opens on its „Mengen“.
  const sp = useStack.getState();
  const lvTrack = sp.stack?.tracks.find((t) => t.id === sp.activeTrack);
  const quantities = lvTrack?.workflow.blocks.find((b) => (b.config as { kind?: unknown } | undefined)?.kind === 'quantities');
  if (!lvTrack || !quantities) throw new Error('kein Knoten Mengen');
  await act(async () => void navigate({ kind: 'workflow', phase: 'lv-erstellung', track: lvTrack.id, trade: 'bodenbelag', station: null, node: quantities.id }));
  await waitFor(() => expect(useStack.getState().activeNode).toBe(quantities.id), T_OUT);
  await act(async () => chooseTrade(paint));
  await waitFor(() => expect(lvName()).toBe('Maler'), T_OUT);
  expect(useStack.getState().activeTrack).not.toBe(lvTrack.id);
  await waitFor(() => expect(kindOf(useStack.getState().activeTrack, useStack.getState().activeNode)).toBe('quantities'), T_OUT);
  // Open Bodenbelag's Abrechnung, then choose Maler: Maler has none — said, offered, not created.
  await act(async () => void navigate({ kind: 'workflow', phase: 'bau', track: null, trade: 'bodenbelag', station: null, node: null }));
  await waitFor(() => expect(openTab()).toBe('Abrechnung'), T_OUT);
  expect(lvName()).toBe('Bodenbelag');
  const tracksBefore = useStack.getState().stack?.tracks.length ?? 0;
  const openBefore = useStack.getState().activeTrack;
  await act(async () => chooseTrade(paint));
  expect(document.querySelector('[data-frame-missing] p')?.textContent).toBe('Abrechnung gibt es in Maler noch nicht.');
  expect(document.querySelector('[data-frame-missing-create]')?.textContent).toBe('Abrechnung anlegen');
  expect(useStack.getState().stack?.tracks.length).toBe(tracksBefore);
  expect(useStack.getState().activeTrack).toBe(openBefore);
  // The bar shows Maler and its Workflows, none of them open; Abrechnung is in its plus.
  expect(lvName()).toBe('Maler');
  expect(tabNames()).toEqual(nodeNames(paint));
  expect(openTab()).toBeNull();
  act(() => void fireEvent.click(document.querySelector('[data-frame-add-workflow-button]') as HTMLElement));
  expect([...document.querySelectorAll('[data-frame-add-workflow-item]')].map((b) => b.textContent)).toEqual(['Vergabe', 'Abrechnung']);
  act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
  // The button creates it, through the navigation.
  await act(async () => void fireEvent.click(document.querySelector('[data-frame-missing-create]') as HTMLElement));
  await waitFor(() => expect(openTab()).toBe('Abrechnung'), T_OUT);
  expect(document.querySelector('[data-frame-missing]')).toBeNull();
  expect(useStack.getState().stack?.tracks.find((t) => t.id === useStack.getState().activeTrack)).toMatchObject({ phase: 'bau', trade: paint });
  expect(useStack.getState().stack?.tracks.length).toBe(tracksBefore + 1);
}, 90000);
