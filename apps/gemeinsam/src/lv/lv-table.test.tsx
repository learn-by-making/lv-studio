// @vitest-environment jsdom
import { livePositions, useStore } from '@lv-studio/app-state';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { lvTable, lvTableView, useLvTable } from './lv-table.js';
import { LvFilter, LvSearch } from './lv-table-parts.js';
import { BARE } from '../controls/test-design.js';

const COLUMNS = [
  { k: 'oz', w: 90 },
  { k: 'short', w: 200, edit: 'shortText' as const },
  { k: 'qty', w: 90, n: true, edit: 'quantity' as const },
  { k: 'unit', w: 50 },
  { k: 'ep', w: 80, n: true, edit: 'unitPrice' as const },
  { k: 'gp', w: 100, n: true },
];

const TEXTS = {
  noCount: 'keine Zahl',
  justificationMissing: 'Grund fehlt',
  quantityReason: 'Menge eingetragen',
  priceReason: 'EP von Hand',
  textReason: 'Text bearbeitet',
  newTitle: 'Neuer Gliederungspunkt',
  copied: (n: number) => `${n} kopiert`,
};

function fresh() {
  const view = lvTableView();
  const messages: string[] = [];
  const t = lvTable({ view, set: view.set, columns: COLUMNS, texts: TEXTS, hint: (m) => messages.push(m) });
  return { t, ansicht: view, meldungen: messages };
}

const key = (key: string, more: Partial<KeyboardEventInit> = {}) => new KeyboardEvent('keydown', { key, cancelable: true, ...more });

beforeEach(async () => {
  useStore.getState().newProject();
  await useStore.getState().startDemo();
});
afterEach(cleanup);

describe('lvTabelle: the commands every layout uses', () => {
  it('Enter on a calculated quantity says what it is first; the editor writes only with a reason', async () => {
    const { t, ansicht: view } = fresh();
    const r = t.rows().findIndex((p) => !p.manual && p.contributions.length > 0);
    view.set({ cur: { r, c: 2 } });
    const p = t.rows()[r];
    if (!p) throw new Error('keine berechnete Position');
    t.enterCell();
    expect(view.getState().unlockAsk).toEqual({ key: p.key });
    expect(view.getState().editing).toBe(null);
    t.enterCell();
    expect(view.getState().editing?.field).toBe('quantity');
    view.set((a) => ({ editing: a.editing ? { ...a.editing, value: '3' } : null }));
    expect(await t.commitEdit()).toBe(false);
    expect(view.getState().editing?.problem).toBe('Grund fehlt');
    view.set((a) => ({ editing: a.editing ? { ...a.editing, reason: 'Aufmaß' } : null }));
    expect(await t.commitEdit()).toBe(true);
    const q = useStore.getState().project?.positions.find((x) => x.key === p.key);
    expect(q?.overrides.quantity?.reason).toBe('Aufmaß');
    expect(q?.overrides.quantity?.value).toBe(3);
  });

  it('arrows move the cursor, Strg+A marks the title then all, Strg+F opens the search', () => {
    const { t, ansicht: view } = fresh();
    expect(t.keyCell(key('ArrowDown'))).toBe(true);
    expect(view.getState().cur.r).toBe(1);
    expect(t.keyCell(key('ArrowRight'))).toBe(true);
    expect(view.getState().cur.c).toBe(2);
    expect(t.keyCtrl(key('a', { ctrlKey: true }))).toBe(true);
    const title = t.rows()[1]?.title;
    expect(view.getState().sel.length).toBe(t.rows().filter((p) => p.title === title).length);
    t.keyCtrl(key('a', { ctrlKey: true }));
    expect(view.getState().sel.length).toBe(t.rows().length);
    expect(t.keyCtrl(key('f', { ctrlKey: true }))).toBe(true);
    expect(view.getState().search).toBe('');
  });

  it('Entf removes the marked rows with undo; + makes a hand position and opens its short text', () => {
    const { t, ansicht: view, meldungen: messages } = fresh();
    const before = livePositions(useStore.getState()).length;
    t.keyCell(key('Delete'));
    expect(livePositions(useStore.getState()).length).toBe(before - 1);
    expect(messages.length).toBeGreaterThan(0);
    t.keyCell(key('+'));
    expect(livePositions(useStore.getState()).length).toBe(before);
    expect(view.getState().editing?.field).toBe('shortText');
  });

  it('a jump lifts a filter that hides the row and opens it', () => {
    const { t, ansicht: view } = fresh();
    const p = t.rows()[3];
    if (!p) throw new Error('zu wenige Zeilen');
    view.set({ filter: 'konflikt', search: 'nichts passt hierauf' });
    expect(t.rows().length).toBe(0);
    t.jumpTo(p.key);
    expect(view.getState().filter).toBe('alle');
    expect(view.getState().search).toBe(null);
    expect(view.getState().open[p.key]).toEqual({ st: true, bd: true });
    expect(t.rows()[view.getState().cur.r]?.key).toBe(p.key);
  });
});

/** A layout that is nothing but a grid: it shows that `useLvTable` alone gives a layout its rows, columns and cursor. */
function Grid({ t }: { t: ReturnType<typeof lvTable> }) {
  const { rows, columns, view } = useLvTable(t);
  return (
    <table>
      <tbody>
        {rows.map((z) =>
          z.type === 'titel' ? (
            <tr key={z.key} data-titel>
              <td>{z.oz}</td>
              <td>{z.text}</td>
            </tr>
          ) : z.type === 'summe' ? (
            <tr key={z.key} data-summe>
              <td>{z.net ?? 'fehlt'}</td>
            </tr>
          ) : z.type === 'text' || z.type === 'titelsumme' ? null : (
            <tr key={z.key} data-pos={z.oz} aria-selected={view.cur.r === z.r}>
              {columns.map((c) => (
                <td key={c.k}>{c.k === 'oz' ? z.oz : c.k === 'short' ? z.shortText : c.k === 'qty' ? (z.quantityMissing ? 'fehlt' : z.quantity) : ''}</td>
              ))}
            </tr>
          ),
        )}
      </tbody>
    </table>
  );
}

describe('useLvTabelle and the shared search and filter', () => {
  it('a bare grid draws titles, positions and the sum, and follows the cursor', () => {
    const { t, ansicht: view } = fresh();
    const { container } = render(<Grid t={t} />);
    expect(container.querySelectorAll('tr[data-titel]').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('tr[data-pos]').length).toBe(t.rows().length);
    expect(container.querySelectorAll('tr[data-summe]').length).toBe(1);
    view.set({ cur: { r: 2, c: 0 } });
    expect(container.querySelectorAll('tr[aria-selected="true"]').length).toBe(1);
  });

  it('typing into the search hides what does not match; the filter says how many it shows', () => {
    const { t, ansicht: view } = fresh();
    const p = t.rows()[0];
    if (!p) throw new Error('keine Zeile');
    view.set({ search: '' });
    render(
      <DesignFrame value={BARE}>
        <LvSearch table={t} />
        <LvFilter table={t} />
        <Grid t={t} />
      </DesignFrame>,
    );
    fireEvent.change(screen.getByLabelText(BARE.texts.lvTable.search), { target: { value: p.oz } });
    expect(view.getState().search).toBe(p.oz);
    expect(document.querySelectorAll('tr[data-pos]').length).toBeLessThan(livePositions(useStore.getState()).length);
    expect(screen.getByText(/Treffer/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(BARE.texts.lvTable.filter), { target: { value: 'manuell' } });
    expect(view.getState().filter).toBe('manuell');
    expect(screen.getByText(/von \d+ Positionen gezeigt/)).toBeTruthy();
  });
});
