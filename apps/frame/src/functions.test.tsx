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
import { closeProject, createTrade, KIT_WINDOW_ID, navigate, navigationNow, PAGES, PROPERTIES_WINDOW_ID, showLvGrid, TRANSIT_WINDOW_ID } from '@lv-studio/gemeinsam';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { setBetaCut } from '@lv-studio/workflow';
import { FRAME_START, rememberedStationsView, STATIONS_VIEW_KEY, THEME_ATTR, THEME_KEY, useFrame } from './design.js';
import { chooseTrade, DOCK_KEY, FrameLayout, frameLayout, STATIONS_WINDOW_ID, startOptions } from './layout.js';
import { DOCK_WORDS, NOTICES_WORDS, STATION_GROUP_WORDS, T, TAB_WORDS, TOP_TABS_WORDS } from './strings.js';

// Written before the Beta's cut: Vergabe, Abrechnung and the palette in the plus. The cut is lifted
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
 * The buttons that left the LV grid's toolbar, and where their function is now — or that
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
  useFrame.setState({ ...FRAME_START, legend: false, theme: 'hell', stationsView: 'stationen' });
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
  // jump made before that is undone by it (the cause of the earlier flaky failures under load).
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
  expect([...document.querySelectorAll('[data-workflow-tab]')].map((b) => b.getAttribute('data-workflow-tab'))).toEqual(workflows.map((w) => w.node));
  const open = nav?.active;
  // The stations: the station model's (the same ids as the navigation's), in their groups, each group named first.
  await waitFor(() => expect(document.querySelectorAll('[data-lv-station]').length).toBeGreaterThan(0), T_OUT);
  const ids = [...document.querySelectorAll('[data-lv-station]')].map((b) => b.getAttribute('data-lv-station'));
  expect([...ids].sort()).toEqual((open?.stations.map((s) => s.id) ?? []).sort());
  for (const g of document.querySelectorAll('[data-tab-row="stations"] > [data-station-group]')) {
    expect(g.firstElementChild?.hasAttribute('data-station-group-name')).toBe(true);
  }
  for (const b of document.querySelectorAll('[data-lv-station]')) {
    // A state is a word too: the accessible name says it.
    expect(b.getAttribute('aria-label')).toMatch(/: \S/);
    expect(b.getAttribute('data-state')).toBeTruthy();
  }
  // Another station: it is the one shown, and the middle shows it.
  const other = [...document.querySelectorAll('[data-lv-station]')].find((b) => b.getAttribute('aria-selected') !== 'true') as HTMLElement;
  const id = other.getAttribute('data-lv-station');
  await act(async () => {
    fireEvent.click(other);
  });
  await waitFor(() => expect(document.querySelector(`[data-lv-station="${id}"]`)?.getAttribute('aria-selected')).toBe('true'), T_OUT);
  expect(document.querySelector('[data-dock-middle]')?.textContent?.length).toBeGreaterThan(10);
  // Another workflow: its tab is the open one, its stations follow.
  const second = document.querySelectorAll('[data-workflow-tab]')[1] as HTMLElement | undefined;
  if (second) {
    await act(async () => {
      fireEvent.click(second);
    });
    await waitFor(() => expect(document.querySelector(`[data-workflow-tab="${second.getAttribute('data-workflow-tab')}"]`)?.getAttribute('aria-current')).toBe('true'), T_OUT);
    expect(useStack.getState().activeNode).toBe(second.getAttribute('data-workflow-tab'));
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
  const other = [...document.querySelectorAll('[data-lv-station]')].find((b) => b !== main) as HTMLElement;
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
  // A missing quantity: the en dash in Menge and GP, never 0,00 and never the word; its name is „fehlt“.
  const missing = missingNow();
  if (!missing) throw new Error('Lindenhof ohne fehlende Menge');
  const row = rowOf(missing.key) as HTMLElement;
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
  // The toolbar: „Tabelle | Baum“, „Langtext“, „Langtexte auf“, the title views, size, the
  // Eingabemodus, „Prüfmarken“ last; what left it (LEFT_THE_TOOLBAR) is gone, and no side region is open.
  const bar = document.querySelector('[data-dock-middle] [data-lv-grid-bar]') as HTMLElement;
  expect([...bar.querySelectorAll('[data-lv-grid-view-button]')].map((b) => b.textContent)).toEqual(['Tabelle', 'Baum']);
  expect(bar.querySelector('[data-lv-grid-long-column]')?.textContent).toBe('Langtext');
  expect(bar.querySelector('[data-lv-grid-all-long]')?.textContent).toBe('Langtexte auf');
  expect(bar.querySelector('[data-lv-grid-typing-button]')?.textContent).toBe('Eingabemodus');
  expect(bar.querySelector('[data-pa-sicht], [data-pa-langtexte]')).toBeNull();
  for (const gone of Object.keys(LEFT_THE_TOOLBAR)) {
    expect(bar.querySelector(`[data-pa-bereich="${gone}"], [data-pa-gruppe="${gone}"]`)).toBeNull();
  }
  expect([...bar.querySelectorAll('button')].at(-1)?.textContent).toBe('Prüfmarken');
  expect(document.querySelector('[data-dock-middle] [data-pa-gliederung], [data-dock-middle] [data-pa-vorschau]')).toBeNull();
  // „Prüfmarken“ marks the grid.
  act(() => void fireEvent.click(bar.querySelector('[data-lv-grid-marks-button]') as HTMLElement));
  expect(document.querySelector('[data-dock-middle] [data-lv-grid]')?.getAttribute('data-lv-grid-marks')).toBe('on');
  // The cursor on that position: „Eigenschaften“ shows the grid's row details for it, the text first.
  act(() => void fireEvent.mouseDown(row.querySelector('td[data-lv-grid-cell="short"]') as HTMLElement));
  await waitFor(() => expect(win(PROPERTIES_WINDOW_ID)?.querySelector(`[data-lv-row-details="${missing.key}"]`)).toBeTruthy(), T_OUT);
  expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-lv-part]')?.getAttribute('data-lv-part')).toBe('text');
  const values = win(PROPERTIES_WINDOW_ID)?.querySelector('[data-lv-part="werte"]');
  expect(values?.querySelector('[data-missing]')?.getAttribute('aria-label')).toBe('fehlt');
  expect(values?.textContent).not.toMatch(/fehlt/);
  expect(win(PROPERTIES_WINDOW_ID)?.textContent).not.toMatch(/0,00\s*St/);
  // The status line: the sum of the grid's sum row, what is open.
  const gridSum = document.querySelector('[data-dock-middle] tr[data-lv-grid-row="summe"] td[data-lv-grid-cell="gp"]')?.textContent ?? '';
  const sum = document.querySelector('[data-status-part="summe"]')?.textContent ?? '';
  expect(sum).toContain(gridSum === 'noch keine Preise' ? 'noch keine Preise' : gridSum);
  expect(document.querySelector('[data-status-part="offen"]')?.textContent).toMatch(/^offen: /);
  // Prüfmarken by hand: the switch names both; „!“ on the current cell (Kurztext) sets one there,
  // the sign stands in the cell, the status line and „Hinweise“ count it, „Eigenschaften“ lists it.
  expect(bar.querySelector('[data-lv-grid-marks-button]')?.getAttribute('title')).toBe('Fehlende Werte und Prüfmarken hervorheben');
  const table = document.querySelector('[data-dock-middle] [data-lv-grid-table]') as HTMLElement;
  act(() => void fireEvent.keyDown(table, { key: '!' }));
  expect(useStore.getState().project?.positions.find((p) => p.key === missing.key)?.marks).toEqual([expect.objectContaining({ field: 'shortText' })]);
  const markSign = rowOf(missing.key)?.querySelector('td[data-lv-grid-cell="short"] [data-check-mark]');
  expect(markSign?.textContent).toBe('!');
  expect(markSign?.getAttribute('aria-label')).toBe('Prüfmarke');
  expect(rowOf(missing.key)?.querySelector('td[data-lv-grid-cell="short"]')?.hasAttribute('data-check-marked')).toBe(true);
  expect(document.querySelector('[data-status-part="offen"]')?.textContent).toMatch(/· 1 Prüfmarke$/);
  await waitFor(() => expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-lv-part="pruefmarken"] [data-check-mark-item="m1"]')).toBeTruthy(), T_OUT);
  act(() => void fireEvent.click(document.querySelector('[data-notices-button]') as HTMLElement, { detail: 1 }));
  expect(document.querySelector('[data-notices-list] [data-notice][data-kind="pruefmarken"]')?.textContent).toContain('1 Prüfmarke erledigen');
}, 150000);

it('the top bar (A): „LV-Studio ▾“, the LV and the Workflow tabs left; Hinweise, the search, the four switches, light/dark and full screen right; no project name', async () => {
  await demo();
  const top = document.querySelector('[data-dock-top]') as HTMLElement;
  expect(top.textContent).not.toContain(useStack.getState().stack?.name ?? '§');
  expect(top.textContent).not.toMatch(/Fenster/);
  const NAME: Record<string, string> = {
    'data-notices-button': 'hinweise',
    'data-frame-search': 'suche',
    'data-frame-theme-button': 'hell-dunkel',
    'data-dock-fullscreen': 'vollbild',
    'data-frame-lv-button': 'lv',
    'data-top-tab': 'tab',
    'data-frame-add-workflow-button': 'plus',
  };
  const order = [
    ...top.querySelectorAll('[data-frame-menu] > button, [data-frame-lv-button], [data-top-tab], [data-frame-add-workflow-button], [data-notices-button], [data-frame-search], [data-dock-toggle], [data-frame-theme-button], [data-dock-fullscreen]'),
  ].map((b) => b.getAttribute('data-dock-toggle') ?? Object.entries(NAME).find(([a]) => b.hasAttribute(a))?.[1] ?? 'menue');
  expect(order).toEqual(['menue', 'lv', 'tab', 'tab', 'tab', 'plus', 'hinweise', 'suche', 'stationen', 'fahrplan', 'baukasten', 'eigenschaften', 'hell-dunkel', 'vollbild']);
  for (const id of [STATIONS_WINDOW_ID, TRANSIT_WINDOW_ID, KIT_WINDOW_ID, PROPERTIES_WINDOW_ID]) expect(top.querySelector(`[data-dock-toggle="${id}"]`)?.hasAttribute('aria-pressed')).toBe(true);
  // The Workflow: the open track's tab, by its name from the model; the plus has no visible word.
  const trackName = useStack.getState().stack?.tracks.find((t) => t.id === useStack.getState().activeTrack)?.name;
  expect(trackName).toBe('LV-Erstellung');
  const workflow = top.querySelector('[data-top-tab][aria-selected="true"]') as HTMLElement;
  expect(workflow.textContent?.replace(TOP_TABS_WORDS.work.sign, '')).toBe(trackName);
  expect(workflow.getAttribute('aria-current')).toBe('true');
  expect(top.textContent).not.toMatch(/hinzufügen/);
  // A switch says its word; its short form (the narrow bar) is hidden from a screen reader.
  const stationsSwitch = top.querySelector('[data-dock-toggle="stationen"]') as HTMLElement;
  expect(stationsSwitch.querySelector('[data-dock-toggle-word]')?.textContent).toBe('Stationen');
  expect(stationsSwitch.querySelector('[data-dock-toggle-short]')?.getAttribute('aria-hidden')).toBe('true');
  // „Hinweise“: Lindenhof has notices — the sign and the count; the list opens under the button.
  const notices = top.querySelector('[data-notices-button]') as HTMLElement;
  expect(notices.querySelector('[data-notices-word]')?.textContent).toMatch(/^\d+ Hinweise?$/);
  expect(notices.querySelector('[data-notices-sign]')?.textContent).toBe('!');
  act(() => void fireEvent.click(notices, { detail: 1 }));
  expect(document.querySelectorAll('[data-notices-list] [data-notice]').length).toBeGreaterThan(0);
  act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
  expect(document.querySelector('[data-notices-list]')).toBeNull();
  // The menu: Neues Projekt, Projekt öffnen …, Speichern | Rückgängig, Wiederholen | Projektordner …, Gliederung und Nummerierung … | Über LV-Studio — no examples.
  act(() => void fireEvent.click(top.querySelector('[data-frame-menu] > button') as HTMLElement));
  const items = [...document.querySelectorAll('[data-frame-menu] [role="menuitem"]')].map((b) => b.textContent);
  expect(items).toEqual(['Neues Projekt', 'Projekt öffnen …', 'Speichern', 'Rückgängig', 'Wiederholen', 'Projektordner …', 'Gliederung und Nummerierung …', 'Über LV-Studio']);
  act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
  expect(document.querySelector('[data-frame-menu] [role="menu"]')).toBeNull();
  // „Offene Punkte“ is a tab, not a button at the right.
  expect(top.querySelector('[data-frame-open-items]')).toBeNull();
  // Strg+K opens the shared command palette, Escape inside closes it.
  act(() => void fireEvent.keyDown(document, { key: 'k', ctrlKey: true }));
  expect(document.querySelector('[data-frame-palette] [data-befehlspalette]')).not.toBeNull();
  act(() => void fireEvent.keyDown(document.querySelector('[data-befehlspalette]') as HTMLElement, { key: 'Escape' }));
  expect(document.querySelector('[data-frame-palette]')).toBeNull();
  act(() => void fireEvent.click(top.querySelector('[data-frame-search]') as HTMLElement));
  expect(document.querySelector('[data-frame-palette]')).not.toBeNull();
}, 90000);

it('the four windows carry the shared contents and dock where each may', async () => {
  await demo();
  // Start (A): Stationen left, Fahrplan at the bottom, Eigenschaften right, the Baukasten closed.
  expect(win(STATIONS_WINDOW_ID)?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone')).toBe('left');
  expect(win(TRANSIT_WINDOW_ID)?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone')).toBe('bottom');
  expect(win(PROPERTIES_WINDOW_ID)?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone')).toBe('right');
  expect(win(KIT_WINDOW_ID)).toBeNull();
  // Each window's title line offers the places it may have (A2).
  const offered = (id: string) => [...(win(id)?.querySelectorAll('[data-dock-to]') ?? [])].map((b) => b.getAttribute('data-dock-to'));
  expect(offered(STATIONS_WINDOW_ID)).toEqual(['top', 'left', 'bottom', 'right', 'float']);
  expect(offered(PROPERTIES_WINDOW_ID)).toEqual(['left', 'bottom', 'right', 'float']);
  expect(offered(TRANSIT_WINDOW_ID)).toEqual(['left', 'bottom', 'right', 'float']);
  expect(win(TRANSIT_WINDOW_ID)?.querySelector('[data-transit-map]')).toBeTruthy();
  expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-properties]')).toBeTruthy();
  // The Fahrplan's legend: closed at the start, opened by „Legende“ in its title line, remembered, Escape closes.
  expect(win(TRANSIT_WINDOW_ID)?.querySelector('[data-transit-legend]')).toBeNull();
  const legend = () => win(TRANSIT_WINDOW_ID)?.querySelector('[data-window-buttons] [data-frame-legend-button]') as HTMLElement;
  expect(legend().getAttribute('aria-pressed')).toBe('false');
  act(() => void fireEvent.click(legend()));
  expect(win(TRANSIT_WINDOW_ID)?.querySelector('[data-transit-legend]')).toBeTruthy();
  expect(localStorage.getItem('lvs.frame.legend')).toBe('open');
  act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
  expect(win(TRANSIT_WINDOW_ID)?.querySelector('[data-transit-legend]')).toBeNull();
  expect(localStorage.getItem('lvs.frame.legend')).toBe('closed');
  toggle(KIT_WINDOW_ID);
  // The Baukasten opens at the bottom, beside the Fahrplan.
  expect(win(KIT_WINDOW_ID)?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone')).toBe('bottom');
  expect([...document.querySelectorAll('[data-dock-zone="bottom"] [data-window]')].map((w) => w.getAttribute('data-window'))).toEqual([TRANSIT_WINDOW_ID, KIT_WINDOW_ID]);
  await waitFor(() => expect(win(KIT_WINDOW_ID)?.querySelector('[data-bk-graph]')).toBeTruthy(), T_OUT);
  for (const id of [STATIONS_WINDOW_ID, TRANSIT_WINDOW_ID, KIT_WINDOW_ID, PROPERTIES_WINDOW_ID]) {
    for (const to of id === STATIONS_WINDOW_ID ? (['top', 'left', 'bottom', 'right'] as const) : (['left', 'bottom', 'right'] as const)) {
      act(() => void fireEvent.click(win(id)?.querySelector(`[data-dock-to="${to}"]`) as HTMLElement));
      expect(win(id)?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone')).toBe(to);
    }
    act(() => void fireEvent.click(win(id)?.querySelector('[data-dock-to="float"]') as HTMLElement));
    expect(win(id)?.getAttribute('data-window-mode')).toBe('float');
  }
  // Remembered under the frame's key.
  expect(JSON.parse(localStorage.getItem(DOCK_KEY) ?? '{}').windows[KIT_WINDOW_ID].place).toBe('float');
}, 90000);

it('an arrangement remembered by an older version still loads as it was (the Fahrplan stays left), nothing is reset; „Stationen“ gets its start place', async () => {
  localStorage.setItem(
    DOCK_KEY,
    JSON.stringify({
      zones: { left: { size: 320, windows: [TRANSIT_WINDOW_ID] }, right: { size: 380, windows: [PROPERTIES_WINDOW_ID] }, bottom: { size: 300, windows: [] } },
      windows: {
        [TRANSIT_WINDOW_ID]: { place: 'left', share: 1, rect: { x: 100, y: 100, w: 600, h: 400 }, back: 'left' },
        [KIT_WINDOW_ID]: { place: 'closed', share: 1, rect: { x: 100, y: 100, w: 600, h: 400 }, back: 'bottom' },
        [PROPERTIES_WINDOW_ID]: { place: 'right', share: 1, rect: { x: 100, y: 100, w: 600, h: 400 }, back: 'right' },
      },
    }),
  );
  await demo();
  expect(win(TRANSIT_WINDOW_ID)?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone')).toBe('left');
  expect(win(PROPERTIES_WINDOW_ID)?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone')).toBe('right');
  // The window that arrangement did not know: at its start place, sharing the left zone (A2).
  expect([...document.querySelectorAll('[data-dock-zone="left"] [data-window]')].map((w) => w.getAttribute('data-window'))).toEqual([TRANSIT_WINDOW_ID, STATIONS_WINDOW_ID]);
  expect(win(STATIONS_WINDOW_ID)?.querySelector('[data-workflow-tab]')).toBeTruthy();
}, 90000);

it('„Stationen“ (A1): at the left a vertical list under the Workflow’s name, the open Station unfolded; at the top two rows; a click on a Station shows it in „Eigenschaften“', async () => {
  await demo();
  const stations = () => win(STATIONS_WINDOW_ID) as HTMLElement;
  expect(stations().querySelector('[data-window-title]')?.textContent).toBe('LV-Erstellung');
  expect(stations().querySelector('[data-tab-strip]')?.getAttribute('data-tab-orientation')).toBe('column');
  const open = stations().querySelector('[data-workflow-item][data-open]') as HTMLElement;
  expect(open.querySelector('[data-workflow-tab]')?.getAttribute('aria-current')).toBe('true');
  expect(open.querySelectorAll('[data-lv-station]').length).toBeGreaterThan(0);
  expect(stations().querySelectorAll('[data-workflow-item]:not([data-open]) [data-lv-station]').length).toBe(0);
  // Docked at the top: the two rows, Stationen as tabs.
  act(() => void fireEvent.click(stations().querySelector('[data-dock-to="top"]') as HTMLElement));
  expect(stations().closest('[data-dock-zone]')?.getAttribute('data-dock-zone')).toBe('top');
  expect(stations().querySelector('[data-tab-strip]')?.getAttribute('data-tab-orientation')).toBe('row');
  expect(stations().querySelector('[data-tab-row="workflows"] [data-workflow-tab][aria-selected="true"]')).toBeTruthy();
  // Floating: the list again.
  act(() => void fireEvent.click(stations().querySelector('[data-dock-to="float"]') as HTMLElement));
  expect(stations().querySelector('[data-tab-strip]')?.getAttribute('data-tab-orientation')).toBe('column');
  act(() => void fireEvent.click(stations().querySelector('[data-dock-to="left"]') as HTMLElement));
  await waitFor(() => expect(document.querySelector('[data-run-progress]')).toBeNull(), { timeout: 70000 });
  // A click on another Station: it opens, and „Eigenschaften“ shows the Station itself (A4). An example
  // load of an earlier test may still end in the background by showing the main LV (`toStart`) and
  // take the open Station back; then the click is made again.
  const other = stations().querySelector('[data-workflow-item]:not([data-open]) [data-workflow-tab]') as HTMLElement;
  const node = other.getAttribute('data-workflow-tab') as string;
  const stationLabel = other.querySelector('[data-tab-label]')?.textContent;
  await waitFor(async () => {
    if (useStack.getState().activeNode !== node) {
      await act(async () => {
        fireEvent.click(stations().querySelector(`[data-workflow-tab="${node}"]`) as HTMLElement);
      });
    }
    expect(useStack.getState().activeNode).toBe(node);
  }, T_OUT);
  await waitFor(() => expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-properties-name]')?.textContent).toBe(stationLabel), T_OUT);
  expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-properties-kind="block"]')).toBeTruthy();
  // A click on a Baustein: it is what „Eigenschaften“ shows.
  const block = stations().querySelector('[data-workflow-item][data-open] [data-lv-station]') as HTMLElement;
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

it('the words on screen (A5): Station, Baustein, input/data/work/output, LV instead of Gewerk', async () => {
  await demo();
  // The group words in the window „Stationen“ and in „Eigenschaften“.
  const names = [...(win(STATIONS_WINDOW_ID)?.querySelectorAll('[data-station-group-name]') ?? [])].map((n) => n.textContent);
  expect(names.length).toBeGreaterThan(0);
  for (const n of names) expect(['input', 'data', 'work', 'output', 'ohne Gruppe']).toContain(n);
  expect(STATION_GROUP_WORDS).toEqual({ eingang: 'input', uebersetzt: 'data', arbeit: 'work', ausgabe: 'output', ohne: 'ohne Gruppe' });
  // The frame's own words: no „Gewerk“, no „Workflow“ for a Station.
  expect(TAB_WORDS).toEqual({
    workflows: 'Stationen',
    stations: 'Bausteine der Station',
    noWorkflows: 'Kein LV geöffnet',
    noStations: 'Diese Station hat noch keine Bausteine.',
    workflowWithoutStations: 'Dieser Workflow hat keine Stationen.',
    categories: 'Bausteine nach Kategorie',
    noneInGroup: { sign: '–', name: 'kein Baustein' },
  });
  // The two views of „Stationen“; T1: the short forms of the narrow top bar; T3: the status line's word.
  expect(T.stationsView).toEqual({ group: 'Ansicht', stationen: 'Stationen', kategorie: 'Kategorie' });
  expect(T.windowsShort).toEqual({ stationen: 'S', fahrplan: 'F', baukasten: 'B', eigenschaften: 'E' });
  expect(NOTICES_WORDS.short?.(0)).toBe('!');
  expect(NOTICES_WORDS.short?.(3)).toBe('3');
  expect(T.example).toEqual({ long: 'Beispiel-Oberfläche', short: 'Beispiel' });
  expect(NOTICES_WORDS.tip(0)).toBe('Keine Hinweise zum offenen Workflow');
  expect(NOTICES_WORDS.tip(2)).toBe('2 Hinweise zum offenen Workflow zeigen');
  expect(T.back).toBe('← zurück zum Baustein');
  expect(T.windows.stationen).toBe('Stationen');
  expect(DOCK_WORDS.to.top.label).toBe('oben andocken');
  // Step 2: the LV with its list, the Workflow tabs, the plus, the line of a Workflow the other LV lacks.
  expect(T.lv.tip('Maler')).toBe('LV „Maler“: anderes LV wählen');
  expect([T.lv.list, T.lv.search, T.lv.none, T.lv.newLv, T.lv.newName]).toEqual(['LVs des Projekts', 'LV suchen', 'Kein LV gefunden', 'Neues LV', 'Name des neuen LV']);
  expect([T.lv.work(1), T.lv.work(2)]).toEqual(['1 Workflow braucht Arbeit', '2 Workflows brauchen Arbeit']);
  expect([T.add.tip, T.add.none, T.add.palette, T.add.file]).toEqual(['Workflow hinzufügen', 'Alle Workflows sind angelegt', 'Aus der Palette', 'Aus Datei laden …']);
  expect(T.add.station('Mengen')).toBe('„Mengen“ ist eine Station: im Baukasten einsetzen.');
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
  expect(localStorage.getItem(THEME_KEY)).toBe('dunkel');
  cleanup();
  // Leaving the frame takes the attribute away.
  expect(html.hasAttribute(THEME_ATTR)).toBe(false);
}, 90000);

it('a review link starts dark without remembering it (?theme=dark)', async () => {
  render(<FrameLayout search="?theme=dark" />);
  await waitFor(() => expect(document.documentElement.getAttribute(THEME_ATTR)).toBe('dunkel'), T_OUT);
  expect(localStorage.getItem(THEME_KEY)).toBeNull();
});

it('„Stationen | Kategorie“: two buttons in the title line of „Stationen“; „Kategorie“ lists every Baustein under input, data, work, output; the choice is remembered', async () => {
  await demo();
  const stations = () => win(STATIONS_WINDOW_ID) as HTMLElement;
  const views = () => [...stations().querySelectorAll('[data-window-buttons] [data-frame-stations-view] > button')] as HTMLElement[];
  expect(views().map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
    ['Stationen', 'true'],
    ['Kategorie', 'false'],
  ]);
  expect(stations().querySelector('[data-frame-stations-view]')?.getAttribute('aria-label')).toBe('Ansicht');
  act(() => void fireEvent.click(views()[1] as HTMLElement));
  expect(views().map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
  expect(localStorage.getItem(STATIONS_VIEW_KEY)).toBe('kategorie');
  const strip = stations().querySelector('[data-tab-strip]') as HTMLElement;
  expect(strip.getAttribute('data-tab-view')).toBe('kategorie');
  expect(strip.getAttribute('data-tab-orientation')).toBe('column');
  const words = [...strip.querySelectorAll('[data-category-group] > [data-station-group-name]')].map((n) => n.textContent);
  expect(words.slice(0, 4)).toEqual(['input', 'data', 'work', 'output']);
  // Every Baustein of every Station, each with its Station's name behind it; the open one is current.
  const count = (navigationNow()?.workflows ?? []).filter((w) => w.node).length;
  expect(count).toBeGreaterThan(1);
  const blocks = [...strip.querySelectorAll('[data-lv-station]')];
  expect(new Set(blocks.map((b) => b.querySelector('[data-tab-where]')?.textContent)).size).toBe(count);
  expect(strip.querySelectorAll('[data-lv-station][aria-current="true"]').length).toBe(1);
  // A click on a Baustein of another Station: the same path as in the view „Stationen“ — it opens, and „Eigenschaften“ shows it.
  await waitFor(() => expect(document.querySelector('[data-run-progress]')).toBeNull(), { timeout: 70000 });
  const activeNode = useStack.getState().activeNode;
  const openLabel = (navigationNow()?.workflows ?? []).find((w) => w.node === activeNode)?.label;
  const other = blocks.find((b) => b.querySelector('[data-tab-where]')?.textContent !== openLabel) as HTMLElement;
  const label = other.querySelector('[data-tab-label]')?.textContent;
  await act(async () => {
    fireEvent.click(other);
  });
  await waitFor(() => expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-properties-name]')?.textContent).toBe(label), T_OUT);
  expect(useStack.getState().activeNode).not.toBe(activeNode);
  await waitFor(() => expect(stations().querySelector('[data-lv-station][aria-current="true"] [data-tab-label]')?.textContent).toBe(label), T_OUT);
  // Docked at the top: the four words as the first row, the chosen word's Bausteine as the second.
  act(() => void fireEvent.click(stations().querySelector('[data-dock-to="top"]') as HTMLElement));
  const row = stations().querySelector('[data-tab-strip]') as HTMLElement;
  expect(row.getAttribute('data-tab-orientation')).toBe('row');
  expect([...row.querySelectorAll('[data-tab-row="categories"] > [data-category-tab]')].map((b) => b.textContent).slice(0, 4)).toEqual(['input', 'data', 'work', 'output']);
  const chosen = row.querySelector('[data-category-tab][aria-selected="true"]')?.getAttribute('data-category-tab');
  expect(row.querySelector('[data-tab-row="stations"]')?.getAttribute('data-category-group')).toBe(chosen);
  expect(row.querySelector('[data-tab-row="stations"] [data-lv-station][aria-current="true"] [data-tab-label]')?.textContent).toBe(label);
  // Remembered in this browser: a new start shows „Kategorie“ again; nothing goes into the project.
  cleanup();
  expect(rememberedStationsView()).toBe('kategorie');
  localStorage.setItem(STATIONS_VIEW_KEY, 'stationen');
  expect(rememberedStationsView()).toBe('stationen');
  localStorage.setItem(STATIONS_VIEW_KEY, 'quatsch');
  expect(rememberedStationsView()).toBe('stationen');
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
const lvName = () => document.querySelector('[data-frame-lv-name]')?.textContent ?? null;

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

it('the Workflow tabs: Lindenhof shows Unterlagen, Offene Punkte, then the LV-Erstellung; the Stationen are no tabs; Vergabe and Abrechnung are in the plus', async () => {
  await demo();
  expect(tabNames()).toEqual(['Unterlagen', 'Offene Punkte', 'LV-Erstellung']);
  expect(openTab()).toBe('LV-Erstellung');
  const tabs = [...document.querySelectorAll('[data-top-tabs-list] [data-top-tab]')];
  // The project's tabs first, then a gap, then the Workflows (drawn as index cards).
  expect(tabs.map((t) => t.hasAttribute('data-group-start'))).toEqual([false, false, true]);
  // The sign of a Workflow that needs work comes from the model, with words in the tab's name.
  const nav = navigationNow();
  for (const t of tabs) {
    const track = t.getAttribute('data-track');
    const work = nav?.workflows.some((w) => w.track === track && w.needsWork) ?? false;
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
  expect(document.activeElement?.textContent).toBe('Vergabe');
  act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
  expect(document.querySelector('[data-frame-add-workflow] [role="menu"]')).toBeNull();
  expect(document.activeElement).toBe(plus);
  // A click on Unterlagen (the Grundlagen) opens it through the navigation; back on LV-Erstellung, the node open last.
  const lvTrack = useStack.getState().activeTrack;
  const second = navigationNow()?.workflows.filter((w) => w.track === lvTrack)[1];
  if (!second) throw new Error('zweite Station fehlt');
  await act(async () => void navigate(second.target));
  await waitFor(() => expect(useStack.getState().activeNode).toBe(second.node), T_OUT);
  const node = second.node;
  await act(async () => void fireEvent.click(tabs[0] as HTMLElement));
  await waitFor(() => expect(useStack.getState().activeTrack).toBe('grundlagen'), T_OUT);
  expect(openTab()).toBe('Unterlagen');
  await act(async () => void fireEvent.click(document.querySelectorAll('[data-top-tabs-list] [data-top-tab]')[2] as HTMLElement));
  await waitFor(() => expect(useStack.getState().activeTrack).toBe(lvTrack), T_OUT);
  await waitFor(() => expect(useStack.getState().activeNode).toBe(node), T_OUT);
  // The plus creates: Vergabe of Bodenbelag becomes a tab, and is open.
  act(() => void fireEvent.click(plus));
  await act(async () => void fireEvent.click(document.querySelector('[data-frame-add-workflow-item="vergabe"]') as HTMLElement));
  await waitFor(() => expect(openTab()).toBe('Vergabe'), T_OUT);
  expect(tabNames()).toEqual(['Unterlagen', 'Offene Punkte', 'LV-Erstellung', 'Vergabe']);
}, 90000);

it('the LV list: the open LV by name, a search field focused, every LV in the order of the project, the open one marked; it filters as typed; arrows, Enter, Escape', async () => {
  await demo();
  const button = document.querySelector('[data-frame-lv-button]') as HTMLElement;
  expect(lvName()).toBe('Bodenbelag');
  expect(button.getAttribute('aria-haspopup')).toBe('listbox');
  expect(button.getAttribute('aria-expanded')).toBe('false');
  act(() => {
    addLv('Malerarbeiten');
    addLv('Fliesen- und Plattenarbeiten');
    addLv('Trockenbau');
  });
  // The open Workflow has an LV of its own: the button keeps showing it.
  expect(lvName()).toBe('Bodenbelag');
  act(() => void fireEvent.click(button));
  expect(button.getAttribute('aria-expanded')).toBe('true');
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
  // Escape closes and gives the focus back.
  act(() => void fireEvent.keyDown(search, { key: 'Escape' }));
  expect(document.querySelector('[data-frame-lv-list]')).toBeNull();
  expect(document.activeElement).toBe(button);
  // Arrows and Enter: the second LV opens, on its LV-Erstellung (the Workflow kept).
  act(() => void fireEvent.click(button));
  const again = document.querySelector('[data-frame-lv-search]') as HTMLInputElement;
  act(() => void fireEvent.keyDown(again, { key: 'ArrowDown' }));
  expect(again.getAttribute('aria-activedescendant')).toBe('fr-lv-1');
  await act(async () => void fireEvent.keyDown(again, { key: 'Enter' }));
  await waitFor(() => expect(lvName()).toBe('Malerarbeiten'), T_OUT);
  expect(useStack.getState().stack?.tracks.find((t) => t.id === useStack.getState().activeTrack)).toMatchObject({ phase: 'lv-erstellung', trade: 'malerarbeiten' });
  expect(openTab()).toBe('LV-Erstellung');
  expect(document.activeElement).toBe(document.querySelector('[data-frame-lv-button]'));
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
  expect(tabNames()).toEqual(['Unterlagen', 'Offene Punkte', 'LV-Erstellung']);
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
