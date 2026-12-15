// @vitest-environment jsdom
/**
 * The menu ☰: its order with lines between the groups, the keyboard (arrows, Home, End, Escape),
 * „Über LV-Studio“ with the fixed notice in a window, „Projektordner …“ opening the page „Ablage“ and
 * „Gliederung und Nummerierung …“ its page. Rückgängig and Wiederholen in the top bar, through the
 * store's `undoLv`/`redoLv` (the buttons and Strg+Z / Strg+Y, never inside a field or a cell being
 * edited).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { useProjectFolder, useStack, useStore } from '@lv-studio/app-state';
import { closeProject, emptyProject } from '@lv-studio/gemeinsam/app';
import { ABOUT, setHintsOn, SOURCE_CODE_PLACE } from '@lv-studio/gemeinsam/controls';
import { select } from '@lv-studio/gemeinsam/dock';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FRAME_START, useFrame } from './design.js';
import { FrameLayout, frameGrid, frameNavigator, MENU_WINDOW_IDS, useMenuWindows } from './layout.js';
import { T } from './strings.js';

const T_OUT = { timeout: 30000 };

/** The frame's rules (jsdom draws no layout): what makes the space of a window's head grow. */
const frameCss = readFileSync(fileURLToPath(new NodeURL('./frame.css', import.meta.url)), 'utf8').replace(/\r\n/g, '\n');

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  useFrame.setState({ ...FRAME_START, legend: false, theme: 'hell', stationsView: 'ablauf', density: 'kompakt', browserOrder: 'ava' });
  useMenuWindows.setState({ open: [] });
  setHintsOn(true);
});

afterEach(() => {
  cleanup();
  frameGrid.view.set({ editing: null, unlockAsk: null });
  frameGrid.setSurface({ rowHeight: 20 });
  useMenuWindows.setState({ open: [] });
  closeProject();
  select(null);
});

const menuButton = () => document.querySelector('[data-frame-menu] > button') as HTMLElement;
const item = (name: string) => document.querySelector(`[data-frame-menu-item="${name}"]`) as HTMLButtonElement | null;
const openMenu = () => act(() => void fireEvent.click(menuButton()));
const action = (name: string) => document.querySelector(`[data-dock-top] [data-frame-action="${name}"]`) as HTMLButtonElement;
const choose = (name: string) => {
  if (!item(name)) openMenu();
  act(() => void fireEvent.click(item(name) as HTMLElement));
};

async function demo() {
  render(<FrameLayout search="?beispiel=lindenhof" />);
  await waitFor(() => expect(useStack.getState().activeTrack).toContain('lv-erstellung'), T_OUT);
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
}

it('the order, the lines between the groups, and the keyboard', () => {
  render(<FrameLayout />);
  openMenu();
  const list = document.querySelector('[data-frame-menu] [role="menu"]') as HTMLElement;
  // Entries and lines in their order: no headings, no sentences.
  const shape = [...list.children].map((c) => (c.tagName === 'HR' ? '|' : c.hasAttribute('data-frame-menu-recent') ? 'zuletzt' : c.textContent));
  // The slim menu of the design: the LV moved to the Projekt-Browser, the folder to „Dateien“, the Gliederung to the table.
  expect(shape).toEqual(['Neues Projekt', 'Projekt öffnen …', 'zuletzt', '|', T.kit.toStart, '|', 'Speichern unter …', 'Ablage verknüpfen …', '|', 'Einstellungen', '✓Hinweise zeigen', '|', 'Über LV-Studio']);
  // Without a project: what needs one waits, and says why where there is a reason.
  expect(action('speichern').disabled).toBe(true);
  expect(action('speichern').title).toBe(T.menu.noProject);
  expect(action('rueckgaengig').disabled).toBe(true);
  expect(action('wiederholen').disabled).toBe(true);
  expect(item('speichern-unter')?.disabled).toBe(true);
  expect(item('speichern-unter')?.title).toBe(T.menu.noProject);
  expect(item('ablage')?.disabled).toBe(true);
  // „Zur Startseite“ (14 Dec 2026): without a project the start page is there already.
  expect(item('startseite')?.disabled).toBe(true);
  expect(item('startseite')?.title).toBe(T.menu.noProject);
  expect(item('einstellungen')?.disabled).toBe(false);
  expect(item('ueber')?.disabled).toBe(false);
  // The keyboard: the first entry has the focus; the arrows skip what waits and go round; Home, End.
  expect(document.activeElement).toBe(item('neu'));
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' }));
  expect(document.activeElement).toBe(item('oeffnen'));
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' }));
  expect(document.activeElement).toBe(item('einstellungen'));
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' }));
  // The switch „Hinweise zeigen“ is an entry too (NF8a).
  expect(document.activeElement).toBe(item('hinweise'));
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' }));
  expect(document.activeElement).toBe(item('ueber'));
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' }));
  expect(document.activeElement).toBe(item('neu'));
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowUp' }));
  expect(document.activeElement).toBe(item('ueber'));
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Home' }));
  expect(document.activeElement).toBe(item('neu'));
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'End' }));
  expect(document.activeElement).toBe(item('ueber'));
  // Escape closes and gives the focus back to the button.
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' }));
  expect(document.querySelector('[data-frame-menu] [role="menu"]')).toBeNull();
  expect(document.activeElement).toBe(menuButton());
});

it('a linked folder is said in the menu as a quiet line, not as a button that waits', () => {
  useProjectFolder.setState({ status: 'verbunden', name: 'Projektordner Muster' });
  try {
    render(<FrameLayout />);
    openMenu();
    expect(item('ablage')).toBeNull();
    const note = document.querySelector('[data-frame-menu] [data-frame-menu-linked]') as HTMLElement;
    expect(note.tagName).toBe('P');
    expect(note.textContent).toBe(T.menu.linked('Projektordner Muster'));
  } finally {
    useProjectFolder.setState({ status: 'kein', name: null });
  }
});

it('„Über LV-Studio“ shows the fixed notice in a window; Escape closes it', () => {
  render(<FrameLayout />);
  choose('ueber');
  const win = document.querySelector('[data-frame-menu-window="ueber"]') as HTMLElement;
  expect(win).not.toBeNull();
  expect(win.querySelector(`[data-window="${MENU_WINDOW_IDS.ueber}"] [data-window-title]`)?.textContent).toBe('Über LV-Studio');
  // Every sentence of the notice, word for word (docs/invariants.md: „The info view keeps its notice“).
  const text = win.querySelector('[data-ueber]')?.textContent ?? '';
  for (const sentence of [ABOUT.copyright, ABOUT.beruhtAuf, ABOUT.lizenz, ABOUT.gewaehr('LV-Studio'), ABOUT.quelle(SOURCE_CODE_PLACE)]) expect(text).toContain(sentence);
  expect(text).toContain('LV-Studio · Version');
  // The Übertext first, under the name and version, the website as text right under it; no GAEB sentence (KB8).
  const lines = [...(win.querySelector('[data-ueber]')?.children ?? [])];
  expect(lines[1]?.textContent).toBe('LV-Studio ist ein Baukasten für die AVA.');
  expect(lines[2]?.textContent).toBe('lv-studio.de');
  expect(win.querySelector('[data-ueber-gaeb]')).toBeNull();
  // ✕ top right, as in every other window: the shared head (name, the space that grows, the buttons with ✕ last).
  const bar = win.querySelector('[data-window-bar]') as HTMLElement;
  expect(bar.querySelector(':scope > [data-window-title] + [data-window-space] + [data-window-buttons]')).not.toBeNull();
  expect(bar.querySelector('[data-window-buttons]')?.lastElementChild?.hasAttribute('data-window-close')).toBe(true);
  expect(frameCss).toMatch(/\[data-window-space\] \{\s*flex: 1 1 auto;\s*\}/);
  // The focus went into the window; Escape closes it and gives the focus back to the menu's button.
  expect(win.contains(document.activeElement)).toBe(true);
  act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' }));
  expect(document.querySelector('[data-frame-menu-window="ueber"]')).toBeNull();
  expect(document.activeElement).toBe(menuButton());
  // Opened twice, it is one window; ✕ closes it as well.
  choose('ueber');
  choose('ueber');
  expect(document.querySelectorAll('[data-frame-menu-window="ueber"]').length).toBe(1);
  act(() => void fireEvent.click(document.querySelector('[data-frame-menu-window="ueber"] [data-window-close]') as HTMLElement));
  expect(document.querySelector('[data-frame-menu-window="ueber"]')).toBeNull();
});

it('„Einstellungen“ opens the window at the right, as the gear in the rail does: only the program’s settings (density, the left windows, reset), no tabs', async () => {
  await demo();
  choose('einstellungen');
  const win = () => document.querySelector('[data-window="einstellungen"]') as HTMLElement;
  expect(win().closest('[data-dock-zone]')?.getAttribute('data-dock-zone')).toBe('right');
  // The gear in the right rail is the same window's switch.
  expect(document.querySelector('[data-rail="right"] [data-rail-item="einstellungen"]')?.getAttribute('aria-pressed')).toBe('true');
  // One kind of settings: no row of tabs; the project, a VE and a Workflow are set in „Eigenschaften“.
  expect(win().querySelector('[role="tablist"]')).toBeNull();
  expect(win().querySelector('[data-settings-table-link]')).toBeNull();
  expect(win().textContent).not.toContain('Phasen');
  // Komfort: remembered, on <html>, the grid's rows 26 px; the status line says it.
  act(() => void fireEvent.click([...win().querySelectorAll('[data-settings-choice] button')].find((b) => b.textContent === 'Komfort') as HTMLElement));
  expect(document.documentElement.getAttribute('data-density')).toBe('komfort');
  expect(localStorage.getItem('lvs.frame.density')).toBe('komfort');
  expect(frameGrid.surface().rowHeight).toBe(26);
  expect(document.querySelector('[data-frame-density]')?.textContent).toBe('Dichte: Komfort');
  // „Fenster links: neben | über der Mitte“ went (14 Dec 2026): the windows at the left always stand beside the middle.
  expect([...win().querySelectorAll('[data-settings-choice] button')].some((b) => b.textContent === 'über der Mitte')).toBe(false);
  expect(document.querySelector('[data-dock-work]')?.hasAttribute('data-dock-left-overlay')).toBe(false);
  // Layout zurücksetzen: the windows at their start places (Einstellungen closes too), said.
  act(() => void fireEvent.click(win().querySelector('[data-settings-reset]') as HTMLElement));
  expect(useFrame.getState().said).toBe(T.settings.resetDone);
  expect(document.querySelector('[data-window="stationen"]')?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone')).toBe('left');
}, 60000);

it('„Einstellungen“ opens the page „Eigene Einstellungen“ in the middle: Vorlagenbibliothek, Bauteilvorgaben, the Preisdatenbank (in the Beta since NB4.4), the own rule set (KA2.7)', async () => {
  await demo();
  choose('einstellungen');
  const win = () => document.querySelector('[data-window="einstellungen"]') as HTMLElement;
  act(() => void fireEvent.click(win().querySelector('[data-settings-own]') as HTMLElement));
  expect(useFrame.getState().page).toBe('eigene-einstellungen');
  await waitFor(() => expect(document.querySelector('[data-frame-page="eigene-einstellungen"] [data-eigene-einstellungen]')).not.toBeNull(), T_OUT);
  const entries = [...document.querySelectorAll('[data-eigene-einstellung]')].map((e) => e.getAttribute('data-eigene-einstellung'));
  // NE11.4: the wording of a Bezugsposition stands in place.
  expect(entries).toEqual(['bibliothek', 'bauteile', 'preisdatenbank', 'bezugswortlaut']);
  expect(document.querySelector('[data-eigene-einstellungen] [data-regelsatz]')).not.toBeNull();
  // An entry opens its page through the one navigation.
  // Opened from the window „Einstellungen“: its way back is to the table, not to a Baustein.
  expect(document.querySelector('[data-frame-page="eigene-einstellungen"] [data-frame-page-back]')?.textContent).toBe(T.backToTable);
  act(() => void fireEvent.click(document.querySelector('[data-eigene-einstellung-oeffnen="bibliothek"]') as HTMLElement));
  expect(useFrame.getState().page).toBe('bibliothek');
  // NB4.2: a page opened here goes back to „Eigene Einstellungen“, where the planner came from.
  const back = () => document.querySelector('[data-frame-page="bibliothek"] [data-frame-page-back]') as HTMLElement | null;
  await waitFor(() => expect(back()?.textContent).toBe(T.backToOwnSettings), T_OUT);
  act(() => void fireEvent.click(back() as HTMLElement));
  await waitFor(() => expect(useFrame.getState().page).toBe('eigene-einstellungen'), T_OUT);
  // The same page reached another way keeps its old way back.
  await act(async () => void (await frameNavigator({ kind: 'werkzeug', id: 'ablage' })));
  await act(async () => void (await frameNavigator({ kind: 'werkzeug', id: 'bibliothek' })));
  await waitFor(() => expect(back()?.textContent).toBe(T.back), T_OUT);
  // NB4.4: the Preisdatenbank opens from here in the Beta, and goes back here.
  await act(async () => void (await frameNavigator({ kind: 'werkzeug', id: 'eigene-einstellungen' })));
  await waitFor(() => expect(document.querySelector('[data-eigene-einstellung-oeffnen="preisdatenbank"]')).not.toBeNull(), T_OUT);
  act(() => void fireEvent.click(document.querySelector('[data-eigene-einstellung-oeffnen="preisdatenbank"]') as HTMLElement));
  await waitFor(() => expect(document.querySelector('[data-frame-page="preisdatenbank"] [data-preisdatenbank]')).not.toBeNull(), T_OUT);
  expect(document.querySelector('[data-frame-page="preisdatenbank"] [data-frame-page-back]')?.textContent).toBe(T.backToOwnSettings);
}, 60000);

it('„Eigenschaften“ shows the settings of what is selected: the Workflow (with the way to the table’s Gliederung), the project, a VE', async () => {
  await demo();
  const props = () => document.querySelector('[data-window="eigenschaften"]') as HTMLElement;
  // Nothing selected: the open Workflow (in the LV-Erstellung its open tab, 15 Dec 2026), its name, and the way to the table's Gliederung.
  await waitFor(() => expect(props().querySelector('[data-properties-kind="workflow"] [data-settings-table-link]')).not.toBeNull(), T_OUT);
  const openNode = useStore.getState().workflow.blocks.find((b) => b.id === useStack.getState().activeNode);
  expect(props().querySelector('[data-properties-name]')?.textContent).toBe(openNode?.label ?? openNode?.id);
  // The project: its name above the tree of the Projekt-Browser; its phases.
  act(() => void fireEvent.click(document.querySelector('[data-rail-item="projekt"]') as HTMLElement));
  const browser = () => document.querySelector('[data-window="projekt"]') as HTMLElement;
  const projectLine = browser().querySelector('[data-browser-project-name]') as HTMLElement;
  expect(projectLine.textContent).toBe(useStack.getState().stack?.name);
  act(() => void fireEvent.click(projectLine));
  expect(props().querySelector('[data-properties-kind="project"] [data-properties-page]')?.textContent).toContain('Ausschreibung');
  expect(projectLine.getAttribute('aria-current')).toBe('true');
  // Its facts stand only here (14 Dec 2026, from the window „Projekte“ that went): its VEs and its linked folder, set;
  // the name is the type row's, the phases are the page's, neither repeated.
  const facts = () => props().querySelector('[data-properties-kind="project"] [data-project-facts]') as HTMLElement;
  expect(facts().querySelector('[data-project-fact="ves"]')?.textContent).toBe(useStack.getState().stack?.trades.map((g) => g.name).join(', '));
  expect(facts().querySelector('[data-project-fact="folder"]')?.textContent).toBe(T.properties.noFolder);
  expect(facts().querySelector('[data-project-fact="name"]')).toBeNull();
  expect(facts().querySelector('[data-project-fact="phases"]')).toBeNull();
  // A VE: it opens as before, its name stands in „Eigenschaften“ to edit (white), its Kostengruppe set.
  const stack = useStack.getState().stack;
  const ve = stack?.trades[0];
  act(() => void fireEvent.click(browser().querySelector(`[data-browser-ve="${ve?.id}"]`) as HTMLElement));
  const veName = () => props().querySelector('[data-properties-kind="ve"] [data-properties-ve="name"] input') as HTMLInputElement | null;
  await waitFor(() => expect(veName()?.value).toBe(ve?.name), T_OUT);
  expect(props().querySelector('[data-properties-ve="name"]')?.getAttribute('data-kit-field-value')).toBe('edit');
  expect(props().querySelector('[data-properties-ve="cost-group"]')?.getAttribute('data-kit-field-value')).toBe('set');
  // Renamed there (NF6): everywhere the name is read from the project, here and in the Projekt-Browser.
  act(() => void fireEvent.change(veName() as HTMLInputElement, { target: { value: 'Bodenbeläge Nord' } }));
  act(() => void fireEvent.keyDown(veName() as HTMLInputElement, { key: 'Enter' }));
  expect(useStack.getState().stack?.trades.find((g) => g.id === ve?.id)?.name).toBe('Bodenbeläge Nord');
  expect(props().querySelector('[data-properties-kind="ve"] [data-properties-name]')?.textContent).toBe('Bodenbeläge Nord');
  expect(browser().querySelector(`[data-browser-ve="${ve?.id}"]`)?.textContent).toContain('Bodenbeläge Nord');
  // An empty name is refused in place, in words; the name stays as it was.
  act(() => void fireEvent.change(veName() as HTMLInputElement, { target: { value: '  ' } }));
  act(() => void fireEvent.blur(veName() as HTMLInputElement));
  expect(props().querySelector('[data-properties-ve-refusal]')?.textContent).toBe('Eine Vergabeeinheit braucht einen Namen.');
  expect(useStack.getState().stack?.trades.find((g) => g.id === ve?.id)?.name).toBe('Bodenbeläge Nord');
  // A Workflow's line: the Workflow again.
  const track = stack?.tracks.find((t) => t.trade === ve?.id);
  act(() => void fireEvent.click(browser().querySelector(`[data-browser-workflow="${track?.id}"]`) as HTMLElement));
  await waitFor(() => expect(props().querySelector('[data-properties-kind="workflow"]')).not.toBeNull(), T_OUT);
  // The way to the table's Gliederung shows the whole table.
  act(() => void fireEvent.click(props().querySelector('[data-settings-table-link]') as HTMLElement));
  await waitFor(() => expect(props().querySelector('[data-properties-kind="table"]')).not.toBeNull(), T_OUT);
}, 90000);

it('the Gliederung of the table: from the head of „Gliederung“ to the whole table in „Eigenschaften“, tab Gliederung', async () => {
  await demo();
  // „Gliederung“ is open from the start, below „Eigenschaften“.
  act(() => void fireEvent.click(document.querySelector('[data-window="gliederung"] [data-frame-table-link]') as HTMLElement));
  const props = document.querySelector('[data-window="eigenschaften"]') as HTMLElement;
  await waitFor(() => expect(props.querySelector('[data-properties-kind="table"] [data-gliederung]')).not.toBeNull(), T_OUT);
}, 60000);

it('a page opened from the top (e.g. „Gliederung und Nummerierung“ by a jump) has its way back to the table', async () => {
  await demo();
  await act(async () => void (await frameNavigator({ kind: 'werkzeug', id: 'oz-gliederung' })));
  const page = () => document.querySelector('[data-frame-page="oz-gliederung"]') as HTMLElement | null;
  await waitFor(() => expect(page()).not.toBeNull(), T_OUT);
  expect(page()?.querySelector('[data-frame-page-back]')?.textContent).toBe(T.backToTable);
}, 60000);

it('Rückgängig and Wiederholen go through undoLv/redoLv, from the top bar and from Strg+Z / Strg+Y, never inside a field', async () => {
  await demo();
  const live = () => (useStore.getState().project?.positions ?? []).filter((p) => !p.flags.isRemoved);
  const removed = (key: string) => useStore.getState().project?.positions.find((p) => p.key === key)?.flags.isRemoved === true;
  // A clean history first: the example's own steps are not this test's.
  const undoBefore = useStore.getState().canUndoLv();
  expect(action('rueckgaengig').disabled).toBe(!undoBefore);
  expect(action('speichern').disabled).toBe(false);
  const key = live()[1]?.key as string;
  act(() => void useStore.getState().deletePositions([key]));
  expect(removed(key)).toBe(true);
  // The bar: Rückgängig is ready, Wiederholen waits; a click undoes one step and says what it did.
  expect(action('rueckgaengig').disabled).toBe(false);
  expect(action('wiederholen').disabled).toBe(true);
  act(() => void fireEvent.click(action('rueckgaengig')));
  expect(removed(key)).toBe(false);
  expect(useFrame.getState().said).toMatch(/Löschen/);
  // Wiederholen from the bar.
  expect(action('wiederholen').disabled).toBe(false);
  act(() => void fireEvent.click(action('wiederholen')));
  expect(removed(key)).toBe(true);
  // The keys: Strg+Z back, Strg+Y and Strg+Umschalt+Z forward.
  act(() => void fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true }));
  expect(removed(key)).toBe(false);
  act(() => void fireEvent.keyDown(document.body, { key: 'y', ctrlKey: true }));
  expect(removed(key)).toBe(true);
  act(() => void fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true }));
  expect(removed(key)).toBe(false);
  act(() => void fireEvent.keyDown(document.body, { key: 'Z', ctrlKey: true, shiftKey: true }));
  expect(removed(key)).toBe(true);
  // Inside a field the browser has Strg+Z: nothing happens to the LV.
  const field = document.createElement('input');
  document.body.append(field);
  field.focus();
  act(() => void fireEvent.keyDown(field, { key: 'z', ctrlKey: true }));
  expect(removed(key)).toBe(true);
  field.remove();
  // A cell being edited: the keys are its field's, and the bar's two buttons wait with the reason.
  act(() => frameGrid.view.set({ editing: { key, field: 'qty', value: '' } as never }));
  act(() => void fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true }));
  expect(removed(key)).toBe(true);
  expect(action('rueckgaengig').disabled).toBe(true);
  expect(action('rueckgaengig').title).toBe(T.menu.cellOpen);
  act(() => frameGrid.view.set({ editing: null }));
  // Nothing left to repeat: Strg+Y says so in the status line, no note at the foot.
  act(() => void fireEvent.keyDown(document.body, { key: 'y', ctrlKey: true }));
  expect(useFrame.getState().said).toBe(T.menu.nothingToRedo);
  expect(useFrame.getState().messages).toEqual([]);
}, 150000);
