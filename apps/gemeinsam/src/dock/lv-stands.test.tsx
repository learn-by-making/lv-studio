// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { standBlockOf, useStore } from '@lv-studio/app-state';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Design, DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { type MotorServices, setMotor } from '../motor.js';
import { useGridBarItems } from '../controls/grid-bar.js';
import { TEXTS } from '../texts.js';
import { LvStandsArea } from './lv-stands.js';

const t = TEXTS.lvStands;
const said: string[] = [];
const motor: MotorServices = {
  reportMessage: (text: string) => said.push(text),
  recalculate: async () => {},
  projectEnsure: () => {},
  openProjectFile: async () => {},
  lvChanged: () => {},
  fileQuestions: () => {},
};
const G: Design = {
  ...BARE,
  motor,
  services: { ...BARE.services, reportMessage: (text: string) => said.push(text) },
};
const draw = (part: ReactNode) => render(<DesignFrame value={G}>{part}</DesignFrame>);
const st = () => useStore.getState();
/** A grid as the layout's: its bar draws what the page around it gives (`useGridBarItems`), then the table. */
function Grid() {
  const items = useGridBarItems();
  return (
    <div data-testid="lv-grid">
      <div data-test-bar="">
        <button type="button">Tabelle</button>
        {items}
      </div>
      <table data-test-table="" />
    </div>
  );
}
const GRID = <Grid />;
const bar = () => document.querySelector('[data-test-bar]') as HTMLElement;

beforeEach(async () => {
  said.length = 0;
  setMotor(motor);
  await st().startDemo();
  await st().generateLv();
}, 60_000);
afterEach(() => cleanup());

function saveStand(name: string) {
  fireEvent.click(screen.getByRole('button', { name: t.saveTitle }));
  fireEvent.change(screen.getByLabelText(t.nameLabel), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: t.saveNow }));
}

describe('the Stände of an LV on screen (NE9)', () => {
  it('the LV begins with its table: without a Stand only „Stand sichern“, in the grid’s bar (NF5f)', () => {
    const block = standBlockOf(st().workflow) as string;
    draw(<LvStandsArea block={block} lv={GRID} />);
    // Nothing above the table: no heading, no sentence, no block of the Stände.
    expect(screen.getByTestId('lv-grid').previousElementSibling).toBeNull();
    expect(document.querySelector('[data-lv-stands]')).toBeNull();
    expect(screen.queryByText(/Noch kein Stand/)).toBeNull();
    // In the bar, on one line with the grid's own buttons: „Stand sichern“, nothing else.
    const items = bar().querySelector('[data-lv-stands-bar]') as HTMLElement;
    expect(items).toBeTruthy();
    expect([...items.querySelectorAll('button')].map((b) => b.textContent)).toEqual([t.save]);
    expect(items.textContent).toBe(t.save);
    expect(screen.queryByRole('button', { name: t.listTitle })).toBeNull();
  });

  it('„Stand sichern“ opens the name above the table only while asked; a Stand brings „Stände (n)“ and the words since it', () => {
    const block = standBlockOf(st().workflow) as string;
    draw(<LvStandsArea block={block} lv={GRID} />);
    fireEvent.click(screen.getByRole('button', { name: t.saveTitle }));
    expect(document.querySelector('[data-lv-stands] [data-lv-stands-save]')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t.saveTitle }));
    expect(document.querySelector('[data-lv-stands]')).toBeNull();
    saveStand('Vor der Besprechung');
    expect(said.at(-1)).toContain('Stand „Vor der Besprechung“ gesichert');
    // The field went away with the Stand; the bar holds the state in words and the list's button.
    expect(document.querySelector('[data-lv-stands]')).toBeNull();
    const items = bar().querySelector('[data-lv-stands-bar]') as HTMLElement;
    expect(within(items).getByText(t.unchanged)).toBeTruthy();
    expect(items.querySelector('[data-lv-stands-against]')?.textContent).toBe(`${t.since} ${t.unchanged}`);
    expect(items.querySelector('[data-lv-stands-against]')?.getAttribute('title')).toContain('Gegen Stand „Vor der Besprechung“');
    expect(within(items).getByRole('button', { name: t.listTitle }).textContent).toBe(t.list(1));

    // A quantity by hand: the line names one change; the column's mark comes from the same answer.
    const key = st().project?.positions.find((p) => p.contributions.length > 0)?.key as string;
    act(() => {
      st().requestUnlock({ positionKey: key, field: 'quantity' });
      st().applyManualValue(77, 'fiktiv');
    });
    expect(document.querySelector('[data-lv-stands-counts]')?.textContent).toBe(t.counts(0, 1, 0));
  });

  it('lists the Stände, shows one read only in place of the LV, and compares two', () => {
    const block = standBlockOf(st().workflow) as string;
    draw(<LvStandsArea block={block} lv={GRID} />);
    saveStand('Versand 1');
    const key = st().project?.positions.find((p) => p.contributions.length > 0)?.key as string;
    act(() => {
      st().requestUnlock({ positionKey: key, field: 'quantity' });
      st().applyManualValue(77, 'fiktiv');
    });
    saveStand('Versand 2');

    fireEvent.click(screen.getByRole('button', { name: t.listTitle }));
    const list = document.querySelector('[data-lv-stands-list]') as HTMLElement;
    expect(list.getAttribute('data-lv-stands-list')).toBe('2');
    expect(within(list).getAllByText(t.origin['von-hand'] as string)).toHaveLength(2);
    // No heading and no lead while opened (NF8b): the pressed „Stände (n)“ names it.
    expect(list.getAttribute('aria-label')).toBe(t.listHead);
    expect(list.querySelector('h2, h3')).toBeNull();

    // Looking at one: the grid gives way, a word says it is read only; what a Stand is stands in its tooltip.
    fireEvent.click(screen.getByRole('button', { name: t.lookLabel('Versand 1') }));
    expect(screen.queryByTestId('lv-grid')).toBeNull();
    expect(document.querySelector('[data-lv-stand-view="s1"]')).toBeTruthy();
    expect(screen.getByText(t.viewNote).getAttribute('title')).toBe(t.viewNoteTip);
    fireEvent.click(screen.getByRole('button', { name: t.back }));
    expect(screen.getByTestId('lv-grid')).toBeTruthy();
    // The list folded away while the Stand was shown: open it again to compare.
    expect(document.querySelector('[data-lv-stands-list]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t.listTitle }));

    // Comparing two: one position changed, its quantity named; nothing else.
    fireEvent.click(screen.getByRole('checkbox', { name: t.pick('Versand 1') }));
    fireEvent.click(screen.getByRole('checkbox', { name: t.pick('Versand 2') }));
    fireEvent.click(screen.getByRole('button', { name: t.compare }));
    const compare = document.querySelector('[data-lv-stand-compare="s1:s2"]') as HTMLElement;
    expect(compare).toBeTruthy();
    expect(compare.querySelectorAll('[data-lv-stand-diff]')).toHaveLength(1);
    expect(compare.querySelector('[data-lv-stand-diff]')?.getAttribute('data-lv-stand-diff')).toBe(
      'geaendert',
    );
    expect(within(compare).getByText('Menge')).toBeTruthy();
  });
});
