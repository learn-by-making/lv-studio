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
});
