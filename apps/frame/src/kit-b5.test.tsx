// @vitest-environment jsdom
/**
 * The Baukasten's handling in the frame — the box „Baustein einfügen“ without head or tabs, sorted by
 * family (07.12.2026): its search, a column per group of families, the explanation (switched in Einstellungen), „+ Baustein“, a click on a port
 * opening the dialog filtered with „nur passende zeigen“, and the docked bar „Eigenschaften im
 * Baukasten“ that keeps a click in the Baukasten away from the window „Eigenschaften“ while it is open.
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { closeProject } from '@lv-studio/gemeinsam/app';
import {
  KIT_WINDOW_ID,
  PROPERTIES_WINDOW_ID,
  select,
  selectionNow,
  showKitSidebar,
} from '@lv-studio/gemeinsam/dock';
import { clickNode } from '@lv-studio/gemeinsam/node-check';
import { blockCategoryOf, CATEGORIES, CATEGORY_GROUPS, categoryGroupOf, classificationOf, instanceLabel, isFamily, workflowAtPath } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { hintsOn, setHintsOn } from '@lv-studio/gemeinsam/controls';
import { FRAME_START, useFrame } from './design.js';
import { FrameLayout } from './layout.js';

const T_OUT = { timeout: 30000 };

beforeEach(() => {
  localStorage.clear();
  showKitSidebar(false);
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  useFrame.setState({ ...FRAME_START });
  setHintsOn(true);
});

afterEach(() => {
  cleanup();
  closeProject();
  showKitSidebar(false);
  select(null);
});

const toggle = (id: string) => act(() => void fireEvent.click(document.querySelector(`[data-dock-toggle="${id}"]`) as HTMLElement));
const win = (id: string) => document.querySelector(`[data-window="${id}"]`) as HTMLElement | null;
const pause = () => act(() => new Promise<void>((r) => setTimeout(r, 60)));
const click = (el: Element | null | undefined) => act(() => void fireEvent.click(el as HTMLElement));
const level = () => workflowAtPath(useStore.getState().workflow, useStore.getState().kitPath);

async function flatDemo() {
  render(<FrameLayout search="?demo=1" />);
  await waitFor(() => expect(useStack.getState().activeTrack).toContain('lv-erstellung'), T_OUT);
  act(() => useStore.getState().kitJump([]));
  toggle(KIT_WINDOW_ID);
  await pause();
  await waitFor(() => expect(document.querySelector<HTMLElement>("[data-frame-kit]")?.querySelector('[data-node]')).toBeTruthy(), T_OUT);
}

it('„+ Baustein“ opens „Baustein einfügen“ unfiltered: no head and no tabs, the search first and focused, every block under its family in the column of its group; no tile for a function that does not exist', async () => {
  await flatDemo();
  const kit = document.querySelector<HTMLElement>("[data-frame-kit]") as HTMLElement;
  click(document.querySelector('[data-bk-hinzufuegen]'));
  const dialog = kit.querySelector('[data-erstelldialog]') as HTMLElement;
  expect(dialog.hasAttribute('data-create-flow')).toBe(true);
  // Named, but no head: no window word, no key hint, no tabs (its ✕ stands since 14 Dec 2026); the search is first and has the focus.
  expect(dialog.getAttribute('aria-label')).toBe('Baustein einfügen');
  expect(dialog.querySelector('[data-window-title], [data-create-head], [role="tablist"], [data-create-tab]')).toBeNull();
  expect(dialog.querySelector('button[data-create-close]')?.getAttribute('aria-label')).toBe('schließen');
  const search = dialog.querySelector('[data-kit-search] input') as HTMLInputElement;
  expect(dialog.firstElementChild?.contains(search)).toBe(true);
  expect(document.activeElement).toBe(search);
  expect(dialog.querySelector('[data-create-filter]')).toBeNull();
  // No switch without a port: nothing is unfit.
  expect(dialog.querySelector('[data-create-only-fitting]')).toBeNull();
  const columns = [...dialog.querySelectorAll('[data-create-column]')].map((c) => c.getAttribute('data-create-column'));
  expect(columns).toEqual(CATEGORY_GROUPS.map((g) => g.key));
  expect(columns.slice(-2)).toEqual(['struktur', 'ki']);
  // The headings stand in the order of CATEGORIES, each family „CODE · Name“ in its colour, the places without a family by their name.
  const heads = [...dialog.querySelectorAll('[data-create-family]')];
  const codes = CATEGORIES.map((f) => f.code);
  const order = heads.map((h) => codes.indexOf(h.getAttribute('data-create-family') as (typeof codes)[number]));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(heads.find((h) => h.getAttribute('data-create-family') === 'LIS')?.textContent).toBe('LIS · Listen');
  expect(heads.find((h) => h.getAttribute('data-create-family') === 'struktur')?.textContent).toBe('Strukturbausteine');
  expect(heads.find((h) => h.getAttribute('data-create-family') === 'ki')?.textContent).toBe('KI (geplant)');
  for (const h of heads) {
    const code = h.getAttribute('data-create-family') as (typeof codes)[number];
    expect(h.getAttribute('data-fam')).toBe(isFamily(code) ? code : null);
  }
  for (const k of dialog.querySelectorAll('[data-kandidat]')) {
    const id = k.getAttribute('data-kandidat') as string;
    const category = blockCategoryOf(id);
    const family = classificationOf(id)?.family ?? null;
    expect(k.closest('[data-create-family-block]')?.getAttribute('data-create-family-block')).toBe(category);
    expect(k.closest('[data-create-column]')?.getAttribute('data-create-column')).toBe(category ? categoryGroupOf(category).key : undefined);
    // Its own Kürzel on a plaque in the family's colour (none without a family).
    expect(k.querySelector('[data-kit-plaque]')?.getAttribute('data-fam') ?? null).toBe(family);
  }
  expect(dialog.querySelector('[data-kandidat="ausgang"]')?.closest('[data-create-family-block]')?.getAttribute('data-create-family-block')).toBe('struktur');
  expect(dialog.querySelector('[data-kandidat="ki-lokal"]')?.closest('[data-create-column]')?.getAttribute('data-create-column')).toBe('ki');
  expect(dialog.querySelector('[data-kandidat="liste"] [data-kit-plaque]')?.textContent).toBe('LST');
  // No sign of its kind (07.12.2026): a block may later work differently with its settings.
  expect(dialog.querySelector('[data-kandidat] svg, [data-art-sign]')).toBeNull();
  expect(dialog.querySelector('[data-eigener-baustein]')).toBeNull();
  // The search says its hits; Enter places the first that fits.
  act(() => void fireEvent.change(search, { target: { value: 'Schätzpreise' } }));
  expect(dialog.querySelector('[data-kit-search-count]')?.textContent).toBe('1 Treffer · Enter = einfügen');
  const before = level().blocks.length;
  act(() => void fireEvent.keyDown(search, { key: 'Enter' }));
  await waitFor(() => expect(level().blocks.length).toBe(before + 1), T_OUT);
}, 90000);

it('„Baustein einfügen“ has no sentence at its foot (NF8b); a click on an unfit block says why at it while the switch „Hinweise“ in Einstellungen → Darstellung is on, remembered in this browser; Esc closes', async () => {
  await flatDemo();
  const kit = document.querySelector<HTMLElement>('[data-frame-kit]') as HTMLElement;
  const room = level().blocks.find((b) => b.definition === 'liste');
  if (!room) throw new Error('keine Liste');
  const open = () => {
    click(kit.querySelector(`[data-port-out="${room.id}"][data-kind="list"]`));
    return kit.querySelector('[data-erstelldialog]') as HTMLElement;
  };
  let dialog = open();
  // No sentence at the foot and no line on Vorbereitung (NF8b); no triangle to fold anything.
  expect(dialog.querySelector('[data-create-sentence], [data-vorbereitung-zeile]')).toBeNull();
  expect(dialog.querySelector('[aria-expanded]')).toBeNull();
  // On: a click on a block that does not fit says why, in a hint at it.
  const unfitOn = dialog.querySelector('[data-kandidat][data-passt="nein"]:not([data-vorbereitung])') as HTMLElement;
  click(unfitOn);
  expect(document.querySelector('[data-hint="baustein-einfuegen.passt-nicht"] [data-hint-text]')?.textContent).toContain('passt hier nicht');
  // The switch in Einstellungen, under Darstellung.
  click(document.querySelector('[data-rail-item="einstellungen"]'));
  await pause();
  const choice = document.querySelector('[data-frame-settings] [data-settings-choice][aria-label="Hinweise"]') as HTMLElement;
  expect(choice).toBeTruthy();
  const segment = (word: string) => [...choice.querySelectorAll('[data-kit-segment]')].find((b) => b.textContent === word) as HTMLElement;
  expect(segment('an').getAttribute('aria-pressed')).toBe('true');
  click(segment('aus'));
  expect(localStorage.getItem('lvs.hinweise')).toBe('aus');
  expect(hintsOn()).toBe(false);
  // Off: an unfit block still says why in its tooltip and its accessible name; a click stays silent.
  const unfit = dialog.querySelector('[data-kandidat][data-passt="nein"]:not([data-vorbereitung])') as HTMLElement;
  expect(unfit.getAttribute('title')).toMatch(/nimmt nichts entgegen|liefert|erwartet|gebaut/);
  expect(unfit.getAttribute('aria-label')).toContain('passt hier nicht');
  click(unfit);
  expect(document.querySelector('[data-hint]')).toBeNull();
  // „nur passende zeigen“ stays beside the search.
  expect(dialog.querySelector('[data-create-search] [data-create-only-fitting]')).toBeTruthy();
  // Esc closes; opened again, hints stay off until switched on.
  act(() => void fireEvent.keyDown(dialog.querySelector('[data-kit-search] input') as HTMLElement, { key: 'Escape' }));
  expect(kit.querySelector('[data-erstelldialog]')).toBeNull();
  dialog = open();
  click(dialog.querySelector('[data-kandidat][data-passt="nein"]:not([data-vorbereitung])'));
  expect(document.querySelector('[data-hint]')).toBeNull();
  click(segment('an'));
  expect(localStorage.getItem('lvs.hinweise')).toBe('an');
  click(dialog.querySelector('[data-kandidat][data-passt="nein"]:not([data-vorbereitung])'));
  expect(document.querySelector('[data-hint="baustein-einfuegen.passt-nicht"]')).toBeTruthy();
}, 90000);

it('a click on an output opens „An ‚X‘ anhängen“, filtered, with „nur passende zeigen“; choosing places and wires the block', async () => {
  await flatDemo();
  const kit = document.querySelector<HTMLElement>("[data-frame-kit]") as HTMLElement;
  const room = level().blocks.find((b) => b.definition === 'liste');
  if (!room) throw new Error('keine Liste');
  click(kit.querySelector(`[data-port-out="${room.id}"][data-kind="list"]`));
  // The click arms nothing for a second click: it opens the Baukasten's dialog at once.
  expect(kit.querySelector('[data-bereit]')).toBeNull();
  const dialog = kit.querySelector('[data-erstelldialog]') as HTMLElement;
  expect(dialog.getAttribute('aria-label')).toBe(`An „${instanceLabel(room)}“ anhängen`);
  expect(dialog.querySelector('[data-create-filter]')?.textContent).toContain('Liste');
  const unfit = () => dialog.querySelectorAll('[data-kandidat][data-passt="nein"]').length;
  expect(unfit()).toBeGreaterThan(0);
  const tick = dialog.querySelector('[data-create-only-fitting] input') as HTMLInputElement;
  click(tick);
  expect(unfit()).toBe(0);
  expect(dialog.querySelectorAll('[data-kandidat][data-passt="ja"]').length).toBeGreaterThan(0);
  click(tick);
  expect(unfit()).toBeGreaterThan(0);
  // Choosing one places it behind the Liste, wired.
  const pick = dialog.querySelector('[data-kandidat][data-passt="ja"]') as HTMLElement;
  const def = pick.getAttribute('data-kandidat');
  const before = new Set(level().blocks.map((b) => b.id));
  click(pick);
  await waitFor(() => expect(level().blocks.some((b) => !before.has(b.id) && b.definition === def)).toBe(true), T_OUT);
  const fresh = level().blocks.find((b) => !before.has(b.id))?.id;
  expect(level().connections.some((c) => c.from === room.id && c.to === fresh)).toBe(true);
}, 90000);

it('a click on an input opens „Vor ‚X‘ setzen“ on blocks that give its kind; Enter on the port does the same', async () => {
  await flatDemo();
  const kit = document.querySelector<HTMLElement>("[data-frame-kit]") as HTMLElement;
  const input = kit.querySelector('[data-port-in]') as HTMLElement;
  const id = input.getAttribute('data-port-in') as string;
  const b = level().blocks.find((x) => x.id === id);
  // A port is a button: Enter on it fires its click.
  input.focus();
  click(input);
  const dialog = kit.querySelector('[data-erstelldialog]') as HTMLElement;
  expect(dialog.getAttribute('aria-label')).toMatch(/^Vor „.+“ setzen$/);
  if (b) expect(dialog.getAttribute('aria-label')).toBe(`Vor „${instanceLabel(b)}“ setzen`);
  expect(dialog.querySelector('[data-create-filter]')?.textContent).toMatch(/^nur Bausteine mit Ausgang /);
  expect(input.tagName).toBe('BUTTON');
}, 90000);

it('no bar „Eigenschaften im Baukasten“ (given up 06.12.2026): a click on a Baustein shows it in „Eigenschaften“, the one place', async () => {
  await flatDemo();
  const kit = document.querySelector<HTMLElement>('[data-frame-kit]') as HTMLElement;
  expect(kit.querySelector('[data-bk-leiste-schalter]')).toBeNull();
  const room = level().blocks.find((b) => b.definition === 'liste')?.id as string;
  clickNode(room);
  await pause();
  expect(kit.querySelector('[data-bk-leiste]')).toBeNull();
  expect(selectionNow()?.kind).toBe('block');
  expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-properties-kind="block"]')).toBeTruthy();
}, 90000);

it('„Baustein hinzufügen“ (NF2) stands at the top right of the Baukasten’s own area, primary, without a plus; the head of the middle has neither it nor a cable switch (square wires dropped 07.12.2026): every wire is round, even with „eckig“ left in this browser by an earlier version', async () => {
  // The key an earlier version remembered the shape under: ignored now.
  localStorage.setItem('lvs.frame.cable', 'eckig');
  await flatDemo();
  const head = document.querySelector('[data-dock-middle-head]') as HTMLElement;
  expect(head.querySelector('[data-bk-hinzufuegen]')).toBeNull();
  expect(head.querySelector('[data-frame-cable], [data-frame-cable-button]')).toBeNull();
  // The last thing of the level's row, the first row of the Baukasten's own area (NE1.2).
  const row = document.querySelector('[data-frame-kit] [data-bk-graph] > [data-workflow-ebene]:first-child > [data-level-head]') as HTMLElement;
  const add = row.lastElementChild as HTMLElement;
  expect(add.matches('[data-bk-hinzufuegen]')).toBe(true);
  expect(add.getAttribute('data-kit-button')).toBe('primary');
  expect(add.textContent).toBe('Baustein hinzufügen');
  expect(add.getAttribute('title')).toBe('Baustein hinzufügen');
  expect(document.querySelectorAll('[data-bk-hinzufuegen]')).toHaveLength(1);
  // jsdom measures no position, but every wire is still drawn: a curve (C), never a square run (H, V).
  const wires = [...document.querySelectorAll('[data-frame-kit] [data-bk-ebene] > svg path[d]')].map((p) => p.getAttribute('d') as string);
  expect(wires.length).toBeGreaterThan(0);
  for (const d of wires) {
    expect(d).toMatch(/ C/);
    expect(d).not.toMatch(/[HV]/);
  }
}, 90000);
