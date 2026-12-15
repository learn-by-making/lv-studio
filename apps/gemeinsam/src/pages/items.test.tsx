// @vitest-environment jsdom
import { useStack, useStore } from '@lv-studio/app-state';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { IncorporateItem, ItemFixed, ItemList, ItemSnapshots } from './items.js';
import { itemView } from './items-table.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const t = TEXTS.items;
const renderWith = (kind: React.ReactNode) => render(<DesignFrame value={BARE}>{kind}</DesignFrame>);
const items = () => useStack.getState().stack?.openItems ?? [];

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null });
  useStore.getState().closeProject();
  useStack.getState().newProject('2d', 'Testprojekt', ['Maler']);
  itemView.set({ cols: null, colsName: '', pinned: false, pinOpen: true });
});
afterEach(() => cleanup());

function newItem(topic: string) {
  fireEvent.change(screen.getByLabelText(t.fresh), { target: { value: topic } });
  fireEvent.click(screen.getByRole('button', { name: t.create }));
}

describe('Offene Punkte as shared parts (0055)', () => {
  it('a point by hand appears in the table; ticking and answering go into the stack', () => {
    renderWith(<ItemList toItem={() => undefined} />);
    expect(screen.getByText(t.empty)).toBeTruthy();
    newItem('Sockelhöhe im Flur klären');
    expect(items()).toHaveLength(1);
    const row = document.querySelector('[data-xl-tabelle] tbody tr') as HTMLElement;
    expect(row.textContent).toContain('Sockelhöhe im Flur klären');
    fireEvent.click(within(row).getByRole('button', { name: t.toggleResolved }));
    expect(items()[0]?.done).toBe(true);
    const answer = within(row).getByLabelText(t.answerTo(1));
    fireEvent.change(answer, { target: { value: '10 cm' } });
    fireEvent.blur(answer);
    expect(items()[0]?.answer).toBe('10 cm');
  });

  it('the plain list leads to the point; a Zwischenstand freezes the list; Einarbeiten lists points with an OZ', () => {
    const whereTo: string[] = [];
    renderWith(
      <>
        <ItemList toItem={(p) => whereTo.push(p.topic)} />
        <ItemSnapshots />
        <IncorporateItem toPosition={(p) => whereTo.push(`OZ ${p.oz}`)} />
      </>,
    );
    newItem('Fensterbänke innen?');
    fireEvent.change(screen.getByLabelText(t.view), { target: { value: 'liste' } });
    fireEvent.click(screen.getByRole('button', { name: t.hinTo('Projekt') }));
    expect(whereTo).toEqual(['Fensterbänke innen?']);
    expect(screen.getByText(t.incorporateEmpty)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(t.subheadingName), { target: { value: 'Besprechung Bauherr' } });
    fireEvent.click(screen.getByRole('button', { name: t.createSubheading }));
    const zs = useStack.getState().stack?.snapshots ?? [];
    expect(zs.map((z) => z.name)).toEqual(['Besprechung Bauherr']);
    expect(zs[0]?.items.length).toBeGreaterThan(0);
  });

  it('a table like the LV: the field for a new point above the head row, no sort buttons, a head sorts up and down (NF10)', () => {
    renderWith(<ItemList toItem={() => undefined} />);
    newItem('Beta: Sockel im Flur');
    newItem('Alpha: Schwelle Raum 1.04');
    const table = document.querySelector('[data-xl-tabelle]') as HTMLElement;
    // The input stands before the table, right above its head row.
    const input = screen.getByLabelText(t.fresh);
    expect(input.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(input.closest('[data-items-new]')).toBeTruthy();
    // No buttons „Sortieren: Bereich, Art …“ above the table, no Excel letters or row numbers.
    expect(document.querySelector('[data-xl-schnell]')).toBeNull();
    expect(document.querySelector('[data-xl-buchstabe], [data-xl-rh], [data-xl-fx]')).toBeNull();
    const heads = [...table.querySelectorAll('thead th')];
    expect(heads.map((h) => h.getAttribute('aria-sort'))).toEqual(['ascending', 'none', 'none', 'none', 'none', 'none', 'none', 'none']);
    const topics = () => [...table.querySelectorAll('tbody tr')].map((r) => r.querySelector('[data-xl-zelle="thema"]')?.textContent);
    expect(topics()).toEqual(['Beta: Sockel im Flur', 'Alpha: Schwelle Raum 1.04']);
    const head = table.querySelector('th[data-xl-kopf="thema"]') as HTMLElement;
    const sortButton = within(head).getByRole('button', { name: t.sortTo('Punkt / Frage') });
    fireEvent.click(sortButton);
    expect(head.getAttribute('aria-sort')).toBe('ascending');
    expect(head.querySelector('[data-xl-sym]')?.textContent).toBe(t.sortSign.ascending);
    expect(sortButton.getAttribute('title')).toBe(t.sortWord.ascending);
    expect(topics()).toEqual(['Alpha: Schwelle Raum 1.04', 'Beta: Sockel im Flur']);
    expect(table.querySelector('th[data-xl-kopf="nr"]')?.getAttribute('aria-sort')).toBe('none');
    fireEvent.click(sortButton);
    expect(head.getAttribute('aria-sort')).toBe('descending');
    expect(head.querySelector('[data-xl-sym]')?.textContent).toBe(t.sortSign.descending);
    expect(topics()).toEqual(['Beta: Sockel im Flur', 'Alpha: Schwelle Raum 1.04']);
    // Sorted otherwise than by Nr.: one link puts sorting and filters back.
    fireEvent.click(screen.getByRole('button', { name: t.reset }));
    expect(table.querySelector('th[data-xl-kopf="nr"]')?.getAttribute('aria-sort')).toBe('ascending');
    // The answer field wraps with its text: a text area, not a one-line input.
    expect(table.querySelector('textarea[data-xl-eingabe]')).toBeTruthy();
    // Every head but the last has its edge to drag the width.
    expect(table.querySelectorAll('[data-xl-grip]')).toHaveLength(heads.length - 1);
  });

  it('pinned, the list shows above the pages until it is released', () => {
    renderWith(
      <>
        <ItemFixed toList={() => undefined} />
        <ItemList toItem={() => undefined} />
      </>,
    );
    newItem('Türzarge Raum 1.09');
    expect(document.querySelector('[data-punktefixiert]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t.fix }));
    expect(document.querySelector('[data-punktefixiert]')?.textContent).toContain('Türzarge Raum 1.09');
    act(() => itemView.set({ pinned: false }));
    expect(document.querySelector('[data-punktefixiert]')).toBeNull();
  });

  // Last in the file: a width set by an edge is kept for the session (`dragged`).
  it('says when the table is only as wide as its dragged columns, so the layout does not run it to the edge (14 Dec 2026)', () => {
    renderWith(<ItemList toItem={() => undefined} />);
    newItem('Sockel im Flur');
    const table = document.querySelector('[data-xl-tabelle]') as HTMLElement;
    // „Punkt / Frage“ and „Antwort“ take what is left: the table fills its box.
    expect(table.hasAttribute('data-xl-fest')).toBe(false);
    // An edge right of both moved: every column has its width, the table is as wide as they are (NF5e).
    fireEvent.keyDown(table.querySelector('[data-xl-grip="antwort"]') as HTMLElement, { key: 'ArrowRight' });
    expect(table.getAttribute('data-xl-fest')).toBe('');
    expect(table.style.width).not.toBe('');
  });
});
