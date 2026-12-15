// @vitest-environment jsdom
/**
 * The commands in the frame (NE17): Strg+K lists every command in its order with its key and, where it cannot
 * run now, its reason in a word; chosen, such a command says the reason and runs nothing; the others run what
 * their button, menu item or key runs. Every key shown beside a command runs the same function as the command:
 * pressed in its place, then run from the palette's data, against one spy (the commands `'lv-suchen'`,
 * `'lv-alles-markieren'`, `'position-neu'`, `'position-kopieren'`, `'position-ausschneiden'`,
 * `'position-duplizieren'`, `'position-loeschen'`, `'zelle-bearbeiten'`, `'pruefmarke-setzen'`,
 * `'lv-rueckgaengig'`, `'lv-wiederholen'`). `'lv-ausgeben'` asks for its format.
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { closeProject } from '@lv-studio/gemeinsam/app';
import { PROPERTIES_WINDOW_ID, select, showLvGrid } from '@lv-studio/gemeinsam/dock';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, type MockInstance, vi } from 'vitest';
import { type CommandId, commandName, FRAME_COMMANDS } from './commands.js';
import { FRAME_START, useFrame } from './design.js';
import { keyLabel } from './keys.js';
import {
  FRAME_ACTIONS,
  FrameLayout,
  frameGrid,
  HISTORY_WINDOW_ID,
  paletteCommands,
} from './layout.js';
import { COMMAND_WORDS } from './strings.js';

const T_OUT = { timeout: 30000 };
const q = (selector: string) => document.querySelector(selector);
const TABLE = '[data-dock-middle] [data-lv-grid] [data-lv-grid-table]';

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  useFrame.setState({ ...FRAME_START, legend: false, theme: 'hell', stationsView: 'ablauf' });
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
  closeProject();
  select(null);
});

const command = (id: CommandId) =>
  FRAME_COMMANDS.find((c) => c.id === id) as (typeof FRAME_COMMANDS)[number];

/** Lindenhof open, the LV grid in the middle, the cursor on its first position. */
async function lindenhofWithRow(): Promise<void> {
  render(<FrameLayout search="?beispiel=lindenhof" />);
  await waitFor(() => expect(useStack.getState().activeTrack).toContain('lv-erstellung'), T_OUT);
  await waitFor(() => expect(q('[data-run-progress]')).toBeNull(), { timeout: 70000 });
  await act(async () => void showLvGrid());
  await waitFor(
    () =>
      expect(
        document.querySelectorAll('[data-dock-middle] tr[data-lv-grid-row="position"]').length,
      ).toBeGreaterThan(0),
    { timeout: 70000 },
  );
  act(
    () =>
      void fireEvent.mouseDown(
        q(
          '[data-dock-middle] tr[data-lv-grid-row="position"] td[data-lv-grid-cell="short"]',
        ) as HTMLElement,
      ),
  );
  await waitFor(
    () => expect(q(`[data-window="${PROPERTIES_WINDOW_ID}"] [data-lv-row-details]`)).toBeTruthy(),
    T_OUT,
  );
}

const openPalette = () => act(() => void fireEvent.keyDown(document, { key: 'k', ctrlKey: true }));
const entry = (id: CommandId) =>
  q(`[data-frame-palette] [data-befehl="${id}"]`) as HTMLElement | null;

it('without a project the palette lists every command; those that need one say so in a word and run nothing', async () => {
  render(<FrameLayout search="" />);
  await waitFor(() => expect(q('[data-frame-empty]')).toBeTruthy(), T_OUT);
  openPalette();
  expect(document.querySelectorAll('[data-frame-palette] [data-befehl]')).toHaveLength(
    FRAME_COMMANDS.length,
  );
  const save = entry('projekt-speichern') as HTMLElement;
  expect(save.getAttribute('data-befehl-kann')).toBe('nein');
  expect(save.querySelector('[data-befehl-grund]')?.textContent).toBe(COMMAND_WORDS.why.noProject);
  expect(entry('projekt-neu')?.getAttribute('data-befehl-kann')).toBe('ja');
  // The keys stand beside their commands, from the chords that bind them.
  expect(entry('lv-rueckgaengig')?.querySelector('[data-befehl-taste]')?.textContent).toBe(
    'Strg+Z',
  );
  expect(entry('position-loeschen')?.querySelector('[data-befehl-taste]')?.textContent).toBe(
    'Entf',
  );
  act(() => void fireEvent.click(save));
  expect(q('[data-frame-palette]')).not.toBeNull();
  expect(useFrame.getState().said).toContain(COMMAND_WORDS.why.noProject);
  // Search by Gegenstand, then by Tätigkeit.
  const field = q('[data-frame-palette] input') as HTMLInputElement;
  act(() => void fireEvent.change(field, { target: { value: 'Fenster' } }));
  const windows = [...document.querySelectorAll('[data-frame-palette] [data-befehl]')].map((b) =>
    b.getAttribute('data-befehl'),
  );
  expect(windows.length).toBeGreaterThan(10);
  expect(
    windows.every((id) =>
      commandName(id as CommandId)
        .toLowerCase()
        .includes('fenster'),
    ),
  ).toBe(true);
  expect(windows).toContain('position-fenster');
  act(() => void fireEvent.change(field, { target: { value: 'sichern' } }));
  expect(
    [...document.querySelectorAll('[data-frame-palette] [data-befehl]')].map((b) =>
      b.getAttribute('data-befehl'),
    ),
  ).toEqual(['stand-sichern']);
  // „Projekt: neu anlegen“ runs, and the palette closes.
  act(() => void fireEvent.change(field, { target: { value: 'Projekt neu' } }));
  act(() => void fireEvent.click(entry('projekt-neu') as HTMLElement));
  expect(q('[data-frame-palette]')).toBeNull();
  await waitFor(() => expect(useStore.getState().project).not.toBeNull(), T_OUT);
});

it('commands of different Gegenstände run in Lindenhof: a window, the LV view, the Gliederung, a position by its OZ, the light', async () => {
  await lindenhofWithRow();
  const run = async (id: CommandId) => {
    openPalette();
    await act(async () => void fireEvent.click(entry(id) as HTMLElement));
    expect(q('[data-frame-palette]')).toBeNull();
  };
  await run('fenster-verlauf');
  await waitFor(() => expect(q(`[data-window="${HISTORY_WINDOW_ID}"]`)).not.toBeNull(), T_OUT);
  await run('lv-baum');
  expect(frameGrid.surface().view).toBe('baum');
  openPalette();
  // Now in Baum: „LV: als Baum zeigen“ cannot run, and says why.
  expect(entry('lv-baum')?.querySelector('[data-befehl-grund]')?.textContent).toBe(
    COMMAND_WORDS.why.already,
  );
  act(() => void fireEvent.keyDown(q('[data-befehlspalette]') as HTMLElement, { key: 'Escape' }));
  await run('lv-tabelle');
  expect(frameGrid.surface().view).toBe('tabelle');
  await run('gliederung-nummerierung');
  await waitFor(
    () =>
      expect(
        q(`[data-window="${PROPERTIES_WINDOW_ID}"] [data-properties-kind="table"]`),
      ).not.toBeNull(),
    T_OUT,
  );
  const theme = useFrame.getState().theme;
  await run('darstellung-hell-dunkel');
  expect(useFrame.getState().theme).not.toBe(theme);
  // A position by its OZ: the input first.
  const last = useStore
    .getState()
    .project?.positions.filter((p) => p.oz !== '')
    .at(-1);
  openPalette();
  act(() => void fireEvent.click(entry('position-zeigen') as HTMLElement));
  const oz = q('[data-befehlspalette-form] input') as HTMLInputElement;
  act(() => void fireEvent.change(oz, { target: { value: last?.oz ?? '' } }));
  await act(async () => void fireEvent.keyDown(oz, { key: 'Enter' }));
  await waitFor(
    () => expect(frameGrid.table.rows()[frameGrid.view.getState().cur.r]?.key).toBe(last?.key),
    T_OUT,
  );
  // „Stand: sichern …“ with a name: a Stand of the LV.
  const before = useStore.getState().project?.lvStands?.length ?? 0;
  openPalette();
  act(() => void fireEvent.click(entry('stand-sichern') as HTMLElement));
  const name = q('[data-befehlspalette-form] input') as HTMLInputElement;
  act(() => void fireEvent.change(name, { target: { value: 'Vor dem Versand' } }));
  await act(async () => void fireEvent.keyDown(name, { key: 'Enter' }));
  await waitFor(
    () => expect(useStore.getState().project?.lvStands?.length ?? 0).toBe(before + 1),
    T_OUT,
  );
  // „LV: ausgeben …“ asks for its format.
  openPalette();
  act(() => void fireEvent.click(entry('lv-ausgeben') as HTMLElement));
  expect(q('[data-befehlspalette-form]')?.textContent).toContain(COMMAND_WORDS.ask.format);
  act(() => void fireEvent.keyDown(q('[data-befehlspalette]') as HTMLElement, { key: 'Escape' }));
});

it('every key shown beside a command runs the command’s function: pressed in its place and run from the palette, one spy', async () => {
  await lindenhofWithRow();
  const table = q(TABLE) as HTMLElement;
  const st = useStore.getState();
  const fake = (o: object, m: string, value?: unknown) =>
    vi.spyOn(o as Record<string, () => unknown>, m).mockImplementation(() => value);
  const cases: Record<string, { spy: () => MockInstance; press: () => void }> = {
    'lv-suchen': {
      spy: () => fake(frameGrid.table, 'openSearch'),
      press: () => fireEvent.keyDown(table, { key: 'f', ctrlKey: true }),
    },
    'lv-alles-markieren': {
      spy: () => fake(frameGrid.table, 'markAll'),
      press: () => fireEvent.keyDown(table, { key: 'a', ctrlKey: true }),
    },
    'position-neu': {
      spy: () => fake(frameGrid.table, 'newPositionHere'),
      press: () => fireEvent.keyDown(table, { key: '+' }),
    },
    'position-kopieren': {
      spy: () => fake(frameGrid.table, 'copy', Promise.resolve()),
      press: () => fireEvent.keyDown(table, { key: 'c', ctrlKey: true }),
    },
    'position-ausschneiden': {
      spy: () => fake(frameGrid.table, 'copy', Promise.resolve()),
      press: () => fireEvent.keyDown(table, { key: 'x', ctrlKey: true }),
    },
    'position-duplizieren': {
      spy: () => fake(frameGrid.table, 'duplicate'),
      press: () => fireEvent.keyDown(table, { key: 'd', ctrlKey: true }),
    },
    'position-loeschen': {
      spy: () => fake(frameGrid.table, 'remove'),
      press: () => fireEvent.keyDown(table, { key: 'Delete' }),
    },
    'zelle-bearbeiten': {
      spy: () => fake(frameGrid.table, 'enterCell'),
      press: () => fireEvent.keyDown(table, { key: 'Enter' }),
    },
    'pruefmarke-setzen': {
      spy: () => fake(st, 'markSet', { ok: false, grund: 'Probe' }),
      press: () => fireEvent.keyDown(table, { key: '!' }),
    },
    'lv-rueckgaengig': {
      spy: () => fake(st, 'undoLv', { ok: true, text: 'Probe' }),
      press: () => fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true }),
    },
    'lv-wiederholen': {
      spy: () => fake(st, 'redoLv', { ok: true, text: 'Probe' }),
      press: () => fireEvent.keyDown(document.body, { key: 'y', ctrlKey: true }),
    },
  };
  fake(st, 'canUndoLv', true);
  fake(st, 'canRedoLv', true);
  const keyed = FRAME_COMMANDS.filter((c) => c.key);
  expect(keyed.map((c) => c.id).sort()).toEqual(Object.keys(cases).sort());
  for (const c of keyed) {
    const probe = cases[c.id] as (typeof cases)[string];
    const spy = probe.spy();
    act(() => probe.press());
    expect(
      spy,
      `${c.id}: the key ${keyLabel(c.key as NonNullable<typeof c.key>)}`,
    ).toHaveBeenCalledTimes(1);
    act(() => command(c.id).run(FRAME_ACTIONS, ''));
    expect(spy, `${c.id}: the command`).toHaveBeenCalledTimes(2);
    // Strg+C and Strg+X are one function with its one argument: the key's and the command's are the same.
    expect(spy.mock.calls[1]).toEqual(spy.mock.calls[0]);
    spy.mockRestore();
  }
  // What the palette shows beside each is that key.
  const shown = paletteCommands();
  for (const c of keyed)
    expect(shown.find((p) => p.id === c.id)?.key).toBe(
      keyLabel(c.key as NonNullable<typeof c.key>),
    );
});
