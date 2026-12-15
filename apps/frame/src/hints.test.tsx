// @vitest-environment jsdom
/**
 * NF8a, finding 34: one switch „Hinweise“ for every explaining text and the floating hints — ☰ → „Hinweise zeigen“
 * with its check mark, the same as a command behind Strg+K, and the setting in Einstellungen. The project folder
 * as the example: the menu looks the same in every browser; a browser without a folder dialog says so in a hint at
 * ☰ only when „Ablage verknüpfen …“ is chosen, and says nothing while hints are off.
 */
import { closeProject, emptyProject } from '@lv-studio/gemeinsam/app';
import { closeHint, hintsOn, setHintsOn } from '@lv-studio/gemeinsam/controls';
import { select } from '@lv-studio/gemeinsam/dock';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FRAME_COMMANDS } from './commands.js';
import { FRAME_START, useFrame } from './design.js';
import { FRAME_ACTIONS, FrameLayout } from './layout.js';
import { COMMAND_WORDS, T } from './strings.js';

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  useFrame.setState({ ...FRAME_START });
  setHintsOn(true);
});

afterEach(() => {
  act(() => closeHint());
  cleanup();
  closeProject();
  select(null);
});

const menuButton = () => document.querySelector('[data-frame-menu] > button') as HTMLElement;
const item = (name: string) => document.querySelector(`[data-frame-menu-item="${name}"]`) as HTMLButtonElement | null;
const choose = (name: string) => {
  if (!item(name)) act(() => void fireEvent.click(menuButton()));
  act(() => void fireEvent.click(item(name) as HTMLElement));
};
const hint = () => document.querySelector<HTMLElement>('[data-hint]');

it('☰ → „Hinweise zeigen“ carries a check mark while hints are on, and switches them; the setting and the command are the same switch', async () => {
  render(<FrameLayout />);
  act(() => void fireEvent.click(menuButton()));
  const entry = item('hinweise') as HTMLButtonElement;
  expect(entry.getAttribute('role')).toBe('menuitemcheckbox');
  expect(entry.getAttribute('aria-checked')).toBe('true');
  expect(entry.textContent).toBe(`✓${T.menu.hints}`);
  choose('hinweise');
  expect(hintsOn()).toBe(false);
  expect(localStorage.getItem('lvs.hinweise')).toBe('aus');
  act(() => void fireEvent.click(menuButton()));
  expect(item('hinweise')?.getAttribute('aria-checked')).toBe('false');
  expect(item('hinweise')?.textContent).toBe(T.menu.hints);
  act(() => void fireEvent.click(menuButton()));
  // Einstellungen → Darstellung: the row „Hinweise“ says „aus“ now; „an“ switches back.
  act(() => void fireEvent.click(document.querySelector('[data-rail-item="einstellungen"]') as HTMLElement));
  const choice = document.querySelector('[data-frame-settings] [data-settings-choice][aria-label="Hinweise"]') as HTMLElement;
  const segment = (word: string) => [...choice.querySelectorAll('[data-kit-segment]')].find((b) => b.textContent === word) as HTMLElement;
  expect(segment('aus').getAttribute('aria-pressed')).toBe('true');
  act(() => void fireEvent.click(segment('an')));
  expect(hintsOn()).toBe(true);
  // The command behind Strg+K: „Hinweise: an der Stelle zeigen oder nicht“, always possible.
  const command = FRAME_COMMANDS.find((c) => c.id === 'hinweise-an-aus');
  expect(command?.inventory).toBe('einfuegen-erklaerung');
  expect(COMMAND_WORDS.names['hinweise-an-aus']).toEqual(['Hinweise', 'an der Stelle zeigen oder nicht']);
  act(() => command?.run(FRAME_ACTIONS, ''));
  expect(hintsOn()).toBe(false);
  act(() => command?.run(FRAME_ACTIONS, ''));
  expect(hintsOn()).toBe(true);
});

it('„Ablage verknüpfen …“ waits only for a project; a browser without a folder dialog says so in a hint at ☰ when it is chosen', async () => {
  render(<FrameLayout />);
  await act(async () => emptyProject(T.empty.newName, T.empty.newTrade));
  act(() => void fireEvent.click(menuButton()));
  // The same in every browser: no grey entry, no tooltip saying what the browser cannot do.
  expect(item('ablage')?.disabled).toBe(false);
  expect(item('ablage')?.title).toBe('');
  expect(hint()).toBeNull();
  // jsdom has no folder dialog: choosing the entry brings the hint, at ☰, which keeps the focus.
  menuButton().getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 44, bottom: 26, width: 44, height: 26, toJSON: () => ({}) });
  choose('ablage');
  expect(hint()?.getAttribute('data-hint')).toBe('ablage.ordner-browser');
  expect(hint()?.querySelector('[data-hint-text]')?.textContent).toBe(T.menu.noFolder);
  expect(document.activeElement).toBe(menuButton());
  expect(useFrame.getState().messages).toEqual([]);
  // Escape closes it.
  act(() => void fireEvent.keyDown(menuButton(), { key: 'Escape' }));
  expect(hint()).toBeNull();
  // Hints off: the same place stays silent.
  act(() => setHintsOn(false));
  choose('ablage');
  expect(hint()).toBeNull();
  // On again, and „alle ausblenden“ from the box: off.
  act(() => setHintsOn(true));
  choose('ablage');
  act(() => void fireEvent.click(hint()?.querySelector('[data-hint-hide-all]') as HTMLElement));
  expect(hint()).toBeNull();
  expect(hintsOn()).toBe(false);
});
