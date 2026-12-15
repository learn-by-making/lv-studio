// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { aiHuman, loadExample, useStack, useStore } from '@lv-studio/app-state';
import { GONE_FORMULA } from '@lv-studio/core';
import { longTextOf, type Position, serializeText, shortTextOf } from '@lv-studio/lv-model';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { LV_GRID_FIXED, LvGrid, type LvGridModel, LvGridProperties, LvRowDetails, LvTableProperties, lvGrid } from './lv-grid.js';
import { GRID_LIMITS, markColumnOf, markFieldOf, markItemSource, markTaken, openMarksAt } from './lv-grid-state.js';
import { CHOICE_START, placePositionView } from './position-view.js';
import { select, selectionNow } from '../dock/selection.js';
import { BARE } from '../controls/test-design.js';
import { readBlocks } from '../controls/text-editor-dom.js';
import { LV_GRID_WORDS_DE } from './test-lv-grid-words.js';
import { headSigns, SIGNS_MARGIN } from './head-signs.js';

/**
 * The shared LV grid with Lindenhof's LV: Stapel's view buttons, the
 * cursor, a quantity typed with its reason, a price, a conflict decided, rows copied and pasted, the
 * three title views, the columns that give way, row height and text size — and „fehlt“, never 0.
 */

const ROOT = fileURLToPath(new NodeURL('../../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(ROOT)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
}

const hints: string[] = [];

function draw(width?: number): LvGridModel {
  const grid = lvGrid({ id: 'frame', words: LV_GRID_WORDS_DE, hint: (t) => hints.push(t) });
  render(
    <DesignFrame value={BARE}>
      <LvGrid grid={grid} width={width} />
    </DesignFrame>,
  );
  return grid;
}

const positions = (): Position[] => (useStore.getState().project?.positions ?? []).filter((p) => !p.flags.isRemoved);
const byKey = (key: string): Position => {
  const p = useStore.getState().project?.positions.find((x) => x.key === key);
  if (!p) throw new Error(`keine Position ${key}`);
  return p;
};
const rowOf = (key: string) => document.querySelector(`tr[data-lv-grid-row="position"][data-key="${key}"]`) as HTMLElement;
const cellOf = (key: string, col: string) => rowOf(key).querySelector(`td[data-lv-grid-cell="${col}"]`) as HTMLElement;
const box = () => document.querySelector('[data-lv-grid-table]') as HTMLElement;

beforeEach(async () => {
  localStorage.clear();
  hints.length = 0;
  placePositionView(CHOICE_START);
  select(null);
  await loadExample('lindenhof', FILES);
});
afterEach(cleanup);

/** Choose a tab of „Eigenschaften“ (Position, Menge, Preis, Text; Gliederung, Spalten). */
const propTab = (name: string) => fireEvent.click(document.querySelector(`[data-properties-tab="${name}"]`) as HTMLElement);
/** Open „+“ in the table's head. */
const plus = () => fireEvent.click(document.querySelector('[data-lv-grid-plus-button]') as HTMLElement);

describe('the LV grid: Lindenhof', () => {
  it('draws head, Titel, every position and the sum; no column of row numbers, the OZ comes first', () => {
    const grid = draw();
    const heads = [...document.querySelectorAll('thead th')].map((th) => th.getAttribute('data-lv-grid-col'));
    expect(heads[0]).toBe('oz');
    for (const k of LV_GRID_FIXED) expect(heads).toContain(k);
    expect(document.querySelectorAll('tr[data-lv-grid-row="position"]').length).toBe(grid.table.rows().length);
    expect(grid.table.rows().length).toBeGreaterThan(10);
    expect(document.querySelectorAll('tr[data-lv-grid-row="titel"]').length).toBe(useStore.getState().project?.titles.length);
    expect(document.querySelectorAll('tr[data-lv-grid-row="summe"]').length).toBe(1);
    // the root carries its surface as attributes and custom properties
    const root = document.querySelector('[data-lv-grid]') as HTMLElement;
    expect(root.getAttribute('data-lv-grid-row-height')).toBe('20');
    expect(root.style.getPropertyValue('--lv-grid-text')).toBe('11.5px');
    // Tabelle starts without the column Langtext
    expect(heads).not.toContain('long');
  });

  it('„Tabelle | Baum“ as two buttons, „Langtext“ (the column) and „Langtexte auf/zu“; no Liste, Inhalt, side regions or Zettel', () => {
    const grid = draw();
    const views = screen.getByRole('group', { name: 'Ansicht' });
    const names = [...views.querySelectorAll('button')].map((b) => b.textContent);
    expect(names).toEqual(['Tabelle', 'Baum']);
    expect(screen.getByRole('button', { name: 'Tabelle' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Baum' }).getAttribute('aria-pressed')).toBe('false');
    expect(document.querySelector('[data-pa-sicht], [data-pa-bereich], [data-pa-gruppe="zettel"], [role="tree"]')).toBeNull();
    // After the views: the title views, row height and text size, the Eingabemodus, and „Prüfmarken“ last.
    const all = [...document.querySelectorAll('[data-lv-grid-bar] button')];
    expect(all.at(-1)?.hasAttribute('data-lv-grid-marks-button')).toBe(true);
    const heads = () => [...document.querySelectorAll('thead th')].map((th) => th.getAttribute('data-lv-grid-col'));
    // „Tabelle mit Langtext“: the column comes and goes, the cursor stays in its column.
    const r = 1;
    act(() => grid.view.set({ cur: { r, c: heads().indexOf('qty') } }));
    fireEvent.click(screen.getByRole('button', { name: 'Langtext' }));
    expect(heads()).toContain('long');
    expect(grid.table.cols()[grid.view.getState().cur.c]?.k).toBe('qty');
    fireEvent.click(screen.getByRole('button', { name: 'Langtexte auf' }));
    expect(document.querySelectorAll('[data-lv-grid-long][data-open]').length).toBeGreaterThan(5);
    fireEvent.click(screen.getByRole('button', { name: 'Langtext' }));
    expect(heads()).not.toContain('long');
    // Without the column an open long text is a row of its own under its position.
    expect(document.querySelectorAll('tr[data-lv-grid-row="langtext"]').length).toBeGreaterThan(5);
    fireEvent.click(screen.getByRole('button', { name: 'Langtexte zu' }));
    expect(document.querySelectorAll('tr[data-lv-grid-row="langtext"]').length).toBe(0);
    // Baum: the classic LV with OZ, Kurztext, Menge, Einheit, EP, GP; remembered.
    fireEvent.click(screen.getByRole('button', { name: 'Baum' }));
    expect(document.querySelector('[data-lv-grid]')?.getAttribute('data-lv-grid-view')).toBe('baum');
    expect(heads()).toEqual(['oz', 'short', 'qty', 'unit', 'ep', 'gp']);
    expect(screen.queryByRole('button', { name: 'Langtext' })).toBeNull();
    expect(JSON.parse(localStorage.getItem('lvs.grid.frame') ?? '{}')).toMatchObject({ view: 'baum' });
  });

  it('the unit column: a short head („ME“) with its full name as tooltip and accessible name, 40 px unless a width was dragged', () => {
    const words = { ...LV_GRID_WORDS_DE, cols: { ...LV_GRID_WORDS_DE.cols, unit: 'ME' }, colNames: { unit: 'Mengeneinheit' } };
    const show = () => {
      const grid = lvGrid({ id: 'frame', words, hint: (t) => hints.push(t) });
      render(
        <DesignFrame value={BARE}>
          <LvGrid grid={grid} width={1400} />
        </DesignFrame>,
      );
      const th = document.querySelector('thead th[data-lv-grid-col="unit"]') as HTMLElement;
      const ths = [...document.querySelectorAll('thead th[data-lv-grid-col]')];
      const col = document.querySelectorAll('colgroup col')[ths.indexOf(th)] as HTMLElement;
      return { th, col };
    };
    const { th, col } = show();
    expect(th.textContent).toBe('ME');
    expect(th.getAttribute('title')).toBe('Mengeneinheit');
    expect(screen.getByRole('columnheader', { name: 'Mengeneinheit' })).toBe(th);
    expect(col.style.width).toBe('40px');
    // A head without a full name has neither tooltip nor a name of its own.
    expect(document.querySelector('thead th[data-lv-grid-col="qty"]')?.hasAttribute('title')).toBe(false);
    cleanup();
    // A width the planner dragged wins.
    localStorage.setItem('lvs.grid.frame', JSON.stringify({ widths: { unit: 70 } }));
    expect(show().col.style.width).toBe('70px');
  });

  it('Baum: a double-click opens the position window; a value changed there goes through the editor path, „Grund / Quelle“ may stay empty', async () => {
    const grid = draw();
    fireEvent.click(screen.getByRole('button', { name: 'Baum' }));
    const p = positions().find((x) => x.quantityMissing === true);
    if (!p) throw new Error('Lindenhof ohne fehlende Menge');
    // the tree keeps Menge, EP and GP, a missing one as the dash
    expect(cellOf(p.key, 'qty').textContent).toBe('fehlt');
    fireEvent.doubleClick(cellOf(p.key, 'short'));
    // no editor in the cell: the window
    expect(cellOf(p.key, 'short').querySelector('[data-lv-grid-editor]')).toBeNull();
    const dialog = screen.getByRole('dialog', { name: `Position ${p.oz}` });
    expect(grid.view.getState().focus).toBe(p.key);
    const qty = dialog.querySelector('[data-lv-grid-window-field="quantity"] input') as HTMLInputElement;
    fireEvent.change(qty, { target: { value: '42' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() => expect(byKey(p.key).overrides.quantity).toMatchObject({ value: 42 }));
    expect(byKey(p.key).overrides.quantity?.reason).toBe('');
    expect(screen.queryByRole('dialog')).toBeNull();
    // Enter on the cursor row opens it too; Escape closes without writing
    fireEvent.keyDown(box(), { key: 'Enter' });
    const again = screen.getByRole('dialog');
    fireEvent.keyDown(again.querySelector('input') as HTMLElement, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a value that is 0 is drawn as the dash, like a missing one', () => {
    draw();
    const p = positions().find((x) => !x.quantityMissing && x.unitPrice !== null && x.kind !== 'ausfuehrungsbeschreibung');
    if (!p) throw new Error('keine Position mit Menge und EP');
    act(() => {
      const s = useStore.getState();
      s.requestUnlock({ positionKey: p.key, field: 'quantity' });
      s.applyManualValue(0, '');
    });
    expect(cellOf(p.key, 'qty').textContent).toBe('fehlt');
    expect(cellOf(p.key, 'qty').hasAttribute('data-missing')).toBe(true);
    expect(cellOf(p.key, 'gp').textContent).toBe('fehlt');
  });

  it('a missing quantity, a missing price and a missing GP read „fehlt“ in the grid and in every row part, never 0', () => {
    const grid = draw();
    const p = positions().find((x) => x.quantityMissing === true);
    if (!p) throw new Error('Lindenhof ohne fehlende Menge');
    const qty = cellOf(p.key, 'qty');
    expect(qty.textContent).toBe('fehlt');
    expect(qty.hasAttribute('data-missing')).toBe(true);
    expect(cellOf(p.key, 'gp').textContent).toBe('fehlt');
    const noPrice = positions().find((x) => x.unitPrice == null && !x.quantityMissing && x.kind !== 'ausfuehrungsbeschreibung');
    if (noPrice && rowOf(noPrice.key)) expect(cellOf(noPrice.key, 'ep').textContent).toBe('fehlt');
    for (const td of document.querySelectorAll('td[data-lv-grid-cell="qty"], td[data-lv-grid-cell="gp"], td[data-lv-grid-cell="ep"]')) {
      expect(td.textContent ?? '').not.toMatch(/^0,00/);
    }
    cleanup();
    render(
      <DesignFrame value={BARE}>
        <LvRowDetails grid={grid} positionKey={p.key} />
      </DesignFrame>,
    );
    const values = document.querySelector('[data-lv-part="werte"]') as HTMLElement;
    expect(values.textContent).toContain('fehlt');
    expect(document.body.textContent).not.toMatch(/0,00\s*St/);
    expect(document.body.textContent).not.toMatch(/Menge\s*0,00/);
  });

  it('a quantity typed by hand for a missing one keeps „fehlt“ as its original, never 0,00', async () => {
    const grid = draw();
    const p = positions().find((x) => x.quantityMissing === true);
    if (!p) throw new Error('Lindenhof ohne fehlende Menge');
    act(() => grid.table.startEdit(byKey(p.key), 'quantity'));
    const ed = cellOf(p.key, 'qty').querySelector('[data-lv-grid-editor]') as HTMLInputElement;
    fireEvent.change(ed, { target: { value: '12' } });
    fireEvent.keyDown(ed, { key: 'Enter' });
    await waitFor(() => expect(byKey(p.key).overrides.quantity?.value).toBe(12));
    cleanup();
    render(
      <DesignFrame value={BARE}>
        <LvRowDetails grid={grid} positionKey={p.key} />
      </DesignFrame>,
    );
    propTab('menge');
    const manual = document.querySelector('[data-lv-part="handwerte"]') as HTMLElement;
    expect(manual.textContent).toContain('Original fehlt');
    expect(manual.textContent).not.toContain('0,00');
  });

  it('the cursor: a click places it, the arrows move it, the cursor row is the selected position', () => {
    const grid = draw();
    const rows = grid.table.rows();
    const second = rows[1] as Position;
    fireEvent.mouseDown(cellOf(second.key, 'short'));
    expect(grid.view.getState().cur.r).toBe(1);
    expect(cellOf(second.key, 'short').hasAttribute('data-cur')).toBe(true);
    expect(rowOf(second.key).hasAttribute('data-cur')).toBe(true);
    expect(selectionNow()).toEqual({ kind: 'position', key: second.key });
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(grid.view.getState().cur.r).toBe(2);
    const third = rows[2] as Position;
    expect(selectionNow()).toEqual({ kind: 'position', key: third.key });
    fireEvent.keyDown(box(), { key: 'ArrowRight' });
    expect(grid.view.getState().cur.c).toBe(cellIndex('short') + 1);
  });

  it('a calculated quantity by hand: „Grund / Quelle“ is offered and may stay empty; original, reason and time stay', async () => {
    draw();
    const all = positions().filter((x) => !x.manual && !x.quantityMissing && x.contributions.length > 0 && !x.overrides.quantity);
    const [q, p] = all;
    if (!p || !q) throw new Error('keine zwei berechneten Mengen');
    // without a reason: written all the same, the value keeps no reason
    fireEvent.doubleClick(cellOf(q.key, 'qty'));
    const first = cellOf(q.key, 'qty').querySelector('[data-lv-grid-editor]') as HTMLInputElement;
    expect(cellOf(q.key, 'qty').querySelector('[data-lv-grid-reason]')?.textContent).toContain('Grund / Quelle');
    fireEvent.change(first, { target: { value: '12' } });
    fireEvent.keyDown(first, { key: 'Enter' });
    await waitFor(() => expect(byKey(q.key).overrides.quantity).toMatchObject({ value: 12, reason: '' }));
    expect(document.querySelector('[data-lv-grid-problem]')).toBeNull();
    // with a reason: it stays with the value
    fireEvent.doubleClick(cellOf(p.key, 'qty'));
    const ed = cellOf(p.key, 'qty').querySelector('[data-lv-grid-editor]') as HTMLInputElement;
    expect(ed).not.toBeNull();
    fireEvent.change(ed, { target: { value: '123,5' } });
    const reason = cellOf(p.key, 'qty').querySelector('[data-lv-grid-reason] input[data-reason]') as HTMLInputElement;
    fireEvent.change(reason, { target: { value: 'Aufmaß vor Ort' } });
    fireEvent.keyDown(reason, { key: 'Enter' });
    await waitFor(() => expect(byKey(p.key).overrides.quantity).toMatchObject({ value: 123.5, reason: 'Aufmaß vor Ort' }));
    expect(byKey(p.key).overrides.quantity?.date).toBeTruthy();
    expect(cellOf(p.key, 'qty').querySelector('[data-lv-grid-edited]')).not.toBeNull();
    expect(cellOf(p.key, 'qty').textContent).toContain('123,50');
  });

  it('Enter on a calculated quantity first says what it is, the second Enter opens the editor', () => {
    const grid = draw();
    const p = positions().find((x) => !x.manual && !x.quantityMissing && x.contributions.length > 0 && !x.overrides.quantity);
    if (!p) throw new Error('keine berechnete Menge');
    const r = grid.table.rows().findIndex((x) => x.key === p.key);
    act(() => grid.view.set({ cur: { r, c: cellIndex('qty') } }));
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(cellOf(p.key, 'qty').querySelector('[data-lv-grid-unlock]')).not.toBeNull();
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(cellOf(p.key, 'qty').querySelector('[data-lv-grid-editor]')).not.toBeNull();
    fireEvent.keyDown(cellOf(p.key, 'qty').querySelector('[data-lv-grid-editor]') as HTMLElement, { key: 'Escape' });
    expect(grid.view.getState().editing).toBeNull();
  });

  it('a price typed in the EP cell goes through the price layer; the row parts show it with its reason', async () => {
    const grid = draw();
    const p = positions().find((x) => !x.manual && x.kind !== 'ausfuehrungsbeschreibung' && !x.manualPrice && x.kind !== 'text');
    if (!p) throw new Error('keine Position');
    fireEvent.doubleClick(cellOf(p.key, 'ep'));
    const ed = cellOf(p.key, 'ep').querySelector('[data-lv-grid-editor]') as HTMLInputElement;
    fireEvent.change(ed, { target: { value: '12,40' } });
    fireEvent.keyDown(ed, { key: 'Enter' });
    await waitFor(() => expect(byKey(p.key).unitPrice).toBe(12.4));
    expect(byKey(p.key).manualPrice).toMatchObject({ value: 12.4, reason: LV_GRID_WORDS_DE.commands.priceReason });
    expect(cellOf(p.key, 'ep').textContent).toContain('12,40');
    cleanup();
    render(
      <DesignFrame value={BARE}>
        <LvRowDetails grid={grid} positionKey={p.key} />
      </DesignFrame>,
    );
    propTab('preis');
    const price = document.querySelector('[data-lv-part="preis"]') as HTMLElement;
    expect(price.textContent).toContain('12,40');
    expect(price.textContent).toContain(LV_GRID_WORDS_DE.commands.priceReason);
  });

  it('a conflict stands in the row parts, a source without a value reads „fehlt“, and it is decided there', () => {
    const grid = draw();
    const [p, q] = positions().filter((x) => !x.manual && x.contributions.length > 0) as [Position, Position];
    // Two conflicts as the engine leaves them: one with a new source value, one whose source no longer gives a quantity.
    const conflicted = (x: Position, missing: boolean): Position => ({
      ...x,
      ...(missing ? { quantityMissing: true } : {}),
      overrides: { quantity: { value: 7, original: x.source.quantity, date: '2026-11-20T10:00:00.000Z', reason: 'Aufmaß' } },
      conflicts: { quantity: { source: missing ? 0 : x.source.quantity + 3, manual: 7 } },
    });
    act(() =>
      useStore.setState((s) => ({
        project: s.project && {
          ...s.project,
          positions: s.project.positions.map((x) => (x.key === p.key ? conflicted(x, false) : x.key === q.key ? conflicted(x, true) : x)),
        },
      })),
    );
    expect(rowOf(p.key).hasAttribute('data-conflict')).toBe(true);
    cleanup();
    render(
      <DesignFrame value={BARE}>
        <LvRowDetails grid={grid} positionKey={q.key} />
      </DesignFrame>,
    );
    propTab('preis');
    expect(document.querySelector('[data-lv-part="konflikte"] [data-conflict-source]')?.textContent).toBe('fehlt');
    cleanup();
    render(
      <DesignFrame value={BARE}>
        <LvRowDetails grid={grid} positionKey={p.key} />
      </DesignFrame>,
    );
    propTab('preis');
    const part = document.querySelector('[data-lv-part="konflikte"]') as HTMLElement;
    expect(part).not.toBeNull();
    fireEvent.click(within(part).getByRole('button', { name: 'Menge: von Hand behalten' }));
    expect(byKey(p.key).conflicts.quantity).toBeUndefined();
    expect(byKey(p.key).overrides.quantity?.value).toBe(7);
    expect(document.querySelector('[data-lv-part="konflikte"]')).toBeNull();
  });

  it('copy and paste of rows: Strg+C on the grid, then paste, puts a copy below the cursor row', async () => {
    const grid = draw();
    const before = positions().length;
    const p = grid.table.rows()[0] as Position;
    fireEvent.mouseDown(cellOf(p.key, 'short'));
    fireEvent.keyDown(box(), { key: 'c', ctrlKey: true });
    await waitFor(() => expect(useStore.getState().clipboard).not.toBeNull());
    fireEvent.paste(box(), { clipboardData: { getData: () => '' } });
    await waitFor(() => expect(positions().length).toBe(before + 1));
    // the copy stands right below the row it was copied from, in its title
    const rows = grid.table.rows();
    const at = rows.findIndex((x) => x.key === p.key);
    expect(rows[at + 1]?.title).toBe(p.title);
    expect(rows[at + 1]?.key).not.toBe(p.key);
  });

  it('a row that can be moved carries the grip; Alt + arrow moves it inside its title, the cursor goes with it', () => {
    const grid = draw();
    expect(document.querySelectorAll('tr[data-lv-grid-row="position"] [data-lv-grid-grip]').length).toBe(
      document.querySelectorAll('tr[data-lv-grid-row="position"]').length,
    );
    expect(document.querySelector('tr[data-lv-grid-row="titel"] [data-lv-grid-grip]')).toBeNull();
    const rows = grid.table.rows();
    const r = rows.findIndex((x, i) => rows[i + 1]?.title === x.title);
    const p = rows[r] as Position;
    const next = rows[r + 1] as Position;
    act(() => grid.view.set({ cur: { r, c: 1 } }));
    fireEvent.keyDown(box(), { key: 'ArrowDown', altKey: true });
    const after = grid.table.rows();
    expect(after[r]?.key).toBe(next.key);
    expect(after[r + 1]?.key).toBe(p.key);
    expect(grid.view.getState().cur.r).toBe(r + 1);
  });

  it('one fold button in steps: only the titles → level 1 → … → everything open → the titles again; a title still opens alone', () => {
    const grid = draw();
    const all = grid.table.rows().length;
    const fold = () => document.querySelector('[data-lv-grid-fold-step]') as HTMLElement;
    const keys = useStore.getState().project?.titles.map((t) => t.key) ?? [];
    const depth = Math.max(...keys.map((k) => k.split('.').length));
    // Lindenhof starts open: the button leads to the titles only.
    expect(fold().getAttribute('aria-label')).toBe('Nur Ebene 1 zeigen');
    fireEvent.click(fold());
    expect(document.querySelectorAll('tr[data-lv-grid-row="position"]').length).toBe(0);
    expect(fold().getAttribute('data-lv-grid-fold-step')).toBe('0');
    for (let step = 1; step <= depth; step += 1) {
      fireEvent.click(fold());
      expect(fold().getAttribute('data-lv-grid-fold-step')).toBe(String(step));
    }
    expect(grid.table.rows().length).toBe(all);
    // A title opens and closes alone.
    fireEvent.click(fold());
    fireEvent.click(document.querySelector('[data-lv-grid-toggle]') as HTMLElement);
    expect(document.querySelectorAll('tr[data-lv-grid-row="titel"]:not([data-closed])').length).toBe(1);
  });

  it('narrow: columns give way in the fixed order, „+ n Spalten“ names them and shows one on purpose', () => {
    const grid = draw(560);
    const heads = () => [...document.querySelectorAll('thead th')].map((th) => th.getAttribute('data-lv-grid-col'));
    for (const k of LV_GRID_FIXED) expect(heads()).toContain(k);
    const k = grid.hidden()[0]?.k as string;
    expect(k).toBeDefined();
    expect(heads()).not.toContain(k);
    const more = document.querySelector('[data-lv-grid-more]') as HTMLElement;
    const hidden = grid.hidden().map((c) => LV_GRID_WORDS_DE.cols[c.k]);
    expect(more.textContent).toBe(LV_GRID_WORDS_DE.moreColumns(hidden.length));
    expect(more.getAttribute('title')).toBe(`Ausgeblendet: ${hidden.join(', ')}`);
    // the cursor walks the columns that are drawn
    expect(grid.table.cols().map((c) => c.k)).toEqual(heads());
    fireEvent.click(more);
    fireEvent.click(document.querySelector(`[data-lv-grid-show="${k}"]`) as HTMLElement);
    expect(heads()).toContain(k);
    expect(grid.table.cols().map((c) => c.k)).toEqual(heads());
    fireEvent.click(screen.getByRole('button', { name: `Spalte ${LV_GRID_WORDS_DE.cols[k]} wieder ausblenden` }));
    expect(heads()).not.toContain(k);
  });

  it('„Herkunft“ is not a column of the frame grid', () => {
    draw(4000);
    expect([...document.querySelectorAll('thead th')].map((th) => th.getAttribute('data-lv-grid-col'))).not.toContain('src');
  });

  it('row height and text size are the table’s, in named steps (its properties, „Darstellung“), remembered under lvs.grid.frame', () => {
    const grid = draw();
    render(
      <DesignFrame value={BARE}>
        <LvTableProperties grid={grid} start="darstellung" />
      </DesignFrame>,
    );
    const steps = (what: string) => [...document.querySelectorAll(`[data-properties-size="${what}"] [data-properties-size-step]`)];
    expect(steps('row').map((b) => b.textContent)).toEqual(['kompakt', 'normal', 'weit']);
    expect(steps('text').map((b) => b.textContent)).toEqual(['klein', 'normal', 'groß']);
    // No plus and minus, no pixels: the start is normal · normal.
    expect(document.querySelector('[data-properties-display]')?.textContent).not.toMatch(/px|[−+]/);
    const pressed = (what: string) => steps(what).find((b) => b.getAttribute('aria-pressed') === 'true')?.textContent;
    expect([pressed('row'), pressed('text')]).toEqual(['normal', 'normal']);
    fireEvent.click(screen.getByRole('button', { name: 'weit' }));
    fireEvent.click(screen.getByRole('button', { name: 'groß' }));
    expect([pressed('row'), pressed('text')]).toEqual(['weit', 'groß']);
    const root = document.querySelector('[data-lv-grid]') as HTMLElement;
    expect(root.getAttribute('data-lv-grid-row-height')).toBe('26');
    expect(root.getAttribute('data-lv-grid-text-size')).toBe('13');
    expect(root.style.getPropertyValue('--lv-grid-row')).toBe('26px');
    expect(JSON.parse(localStorage.getItem('lvs.grid.frame') ?? '{}')).toMatchObject({ rowHeight: 26, textSize: 13 });
    cleanup();
    draw();
    expect(document.querySelector('[data-lv-grid]')?.getAttribute('data-lv-grid-row-height')).toBe('26');
  });

  it('the window „Eigenschaften“: the cursor row’s parts, a Baustein or nothing through the shared Properties', () => {
    const grid = draw();
    const p = grid.table.rows()[0] as Position;
    fireEvent.mouseDown(cellOf(p.key, 'short'));
    cleanup();
    render(
      <DesignFrame value={BARE}>
        <LvGridProperties grid={grid} />
      </DesignFrame>,
    );
    expect(document.querySelector(`[data-lv-row-details="${p.key}"]`)).not.toBeNull();
    for (const part of ['werte', 'verlauf']) expect(document.querySelector(`[data-lv-part="${part}"]`)).not.toBeNull();
    propTab('menge');
    for (const part of ['rechenweg', 'quelle']) expect(document.querySelector(`[data-lv-part="${part}"]`)).not.toBeNull();
    propTab('position');
    // „Verlauf“ — a value set by hand shows as a change of this position.
    act(() => {
      useStore.getState().requestUnlock({ positionKey: p.key, field: 'quantity' });
      useStore.getState().applyManualValue(12.5, 'Aufmaß vor Ort');
    });
    const history = document.querySelector('[data-lv-part="verlauf"]') as HTMLElement;
    expect(history.querySelector('[data-lv-part-change]')?.textContent).toContain('Aufmaß vor Ort');
    act(() => select(null));
    expect(document.querySelector('[data-properties-kind="none"]')).not.toBeNull();
  });
});

describe('the LV grid: the dash, „Prüfmarken“, no side regions, the text in „Eigenschaften“', () => {
  /** The frame's words: a missing value is the en dash, its name „fehlt“. */
  const DASH = { ...LV_GRID_WORDS_DE, missing: '–', missingName: 'fehlt' };
  const drawDash = (): LvGridModel => {
    const grid = lvGrid({ id: 'frame', words: DASH, hint: (t) => hints.push(t) });
    render(
      <DesignFrame value={BARE}>
        <LvGrid grid={grid} />
      </DesignFrame>,
    );
    return grid;
  };

  it('a missing value shows the dash, never „0,00“ nor the word; its accessible name and tooltip are „fehlt“', () => {
    drawDash();
    const cells = [...document.querySelectorAll('tr[data-lv-grid-row="position"] td[data-missing]')];
    expect(cells.length).toBeGreaterThan(0);
    for (const td of cells) {
      expect(td.textContent).toBe('–');
      const sign = td.querySelector('[data-lv-grid-missing]') as HTMLElement;
      expect(sign.getAttribute('role')).toBe('img');
      expect(sign.getAttribute('aria-label')).toBe('fehlt');
      expect(sign.getAttribute('title')).toBe('fehlt');
    }
    for (const td of document.querySelectorAll('tr[data-lv-grid-row="position"] td')) {
      expect(td.textContent ?? '').not.toMatch(/fehlt/);
    }
    // In the row parts the same: the dash, named „fehlt“.
    const p = positions().find((x) => x.quantityMissing === true) as Position;
    cleanup();
    const grid = lvGrid({ id: 'frame', words: DASH, hint: () => undefined });
    render(
      <DesignFrame value={BARE}>
        <LvRowDetails grid={grid} positionKey={p.key} />
      </DesignFrame>,
    );
    const values = document.querySelector('[data-lv-part="werte"]') as HTMLElement;
    expect(values.textContent).not.toMatch(/fehlt|0,00/);
    expect(values.querySelector('[data-missing]')?.getAttribute('aria-label')).toBe('fehlt');
  });

  it('„Prüfmarken“ at the end of the bar: off at the start, on marks the grid, remembered with the surface', () => {
    drawDash();
    const root = () => document.querySelector('[data-lv-grid]') as HTMLElement;
    const button = screen.getByRole('button', { name: 'Prüfmarken' });
    expect(button.getAttribute('title')).toBe('Fehlende Mengen und Preise hervorheben');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(root().getAttribute('data-lv-grid-marks')).toBe('off');
    // Off, the title and sum rows carry no counts „n ohne Menge · n ohne Preis“.
    expect(document.querySelector('[data-lv-grid-gaps]')).toBeNull();
    expect(root().textContent).not.toMatch(/ohne (Menge|Preis)/);
    fireEvent.click(button);
    expect(root().getAttribute('data-lv-grid-marks')).toBe('on');
    expect(screen.getByRole('button', { name: 'Prüfmarken' }).getAttribute('aria-pressed')).toBe('true');
    expect(JSON.parse(localStorage.getItem('lvs.grid.frame') ?? '{}').marks).toBe(true);
    // The notes „n ohne Menge“ of a Gliederungspunkt carry their mark, so the skin can draw them red as well;
    // they stand in its sum row (NE1.5), and on its own row only while it is closed.
    expect(document.querySelector('tr[data-lv-grid-row="titelsumme"] [data-lv-grid-gaps]')?.textContent).toMatch(/ohne (Menge|Preis)/);
    cleanup();
    drawDash();
    expect(root().getAttribute('data-lv-grid-marks')).toBe('on');
  });

  it('mounts no Gliederung, Vorschau or second LV, even when another layout left them chosen', () => {
    placePositionView({ gliederung: true, vorschau: true, zweites: true });
    drawDash();
    expect(document.querySelector('[data-pa-gliederung]')).toBeNull();
    expect(document.querySelector('[data-pa-vorschau]')).toBeNull();
    expect(document.querySelector('[data-pa-bereiche] > [data-pa-haupt] ~ *:not([data-pa-zettel-anker])')).toBeNull();
    expect(document.querySelector('[data-lv-grid-table]')).not.toBeNull();
  });

  it('„Eigenschaften“, tab Text: the row’s Kurztext and Langtext, read only', () => {
    const p = positions().find((x) => longTextOf(x).length > 0) ?? (positions()[0] as Position);
    const grid = lvGrid({ id: 'frame', words: DASH, hint: () => undefined });
    render(
      <DesignFrame value={BARE}>
        <LvRowDetails grid={grid} positionKey={p.key} />
      </DesignFrame>,
    );
    const tabs = [...document.querySelectorAll('[data-properties-tab]')].map((t) => t.textContent);
    expect(tabs).toEqual(['Position', 'Menge', 'Preis', 'Text']);
    propTab('text');
    const parts = [...document.querySelectorAll('[data-lv-part]')].map((s) => s.getAttribute('data-lv-part'));
    expect(parts).toEqual(['text']);
    const text = document.querySelector('[data-lv-part="text"]') as HTMLElement;
    expect(text.querySelector('[data-lv-part-text="short"]')?.textContent).toBe(shortTextOf(p));
    expect(text.querySelector('[data-lv-part-text="long"]')?.textContent).toBe(longTextOf(p) || '—');
    expect(text.querySelector('input, textarea')).toBeNull();
  });
});

describe('NF5i: the four toggles of the head stand as words or, in a narrow middle, as signs, all together', () => {
  it('each holds its sign and its word, is named by the word and keeps aria-pressed; away from the middle\'s head they stay words', () => {
    draw();
    const bar = document.querySelector('[data-lv-grid-bar]') as HTMLElement;
    expect(bar.hasAttribute('data-lv-grid-signs')).toBe(false);
    const four = [...bar.querySelectorAll<HTMLElement>('[data-lv-grid-long-column], [data-lv-grid-all-long], [data-lv-grid-typing-button], [data-lv-grid-marks-button]')];
    expect(four.map((b) => b.getAttribute('aria-label'))).toEqual(['Langtext', 'Langtexte auf', 'Eingabemodus', 'Prüfmarken']);
    for (const b of four) {
      // a drawn sign, never a letter: the only text in the button is its word
      expect(b.querySelector(':scope > svg[data-lv-grid-sign] path')?.getAttribute('d')).toBeTruthy();
      expect(b.querySelector(':scope > span')?.textContent).toBe(b.getAttribute('aria-label'));
      expect(b.textContent).toBe(b.getAttribute('aria-label'));
      expect(b.getAttribute('aria-pressed')).toBe('false');
    }
    // as words the tooltip is what the toggle does
    expect(four[3]?.getAttribute('title')).toBe('Fehlende Mengen und Preise hervorheben');
    fireEvent.click(screen.getByRole('button', { name: 'Langtexte auf' }));
    expect(screen.getByRole('button', { name: 'Langtexte zu' }).getAttribute('aria-pressed')).toBe('true');
    // the four signs differ from each other and from the views' signs
    const signs = [...bar.querySelectorAll('svg[data-lv-grid-sign] path')].map((x) => x.getAttribute('d'));
    expect(new Set(signs).size).toBe(signs.length);
  });

  it('the switch: words become signs when the head stands out; signs become words only with room for the words and a margin', () => {
    const room = { overflow: 0, slack: 0, wordsExtra: 200 };
    expect(headSigns(false, room)).toBe(false);
    expect(headSigns(false, { ...room, overflow: 0.4 })).toBe(false);
    expect(headSigns(false, { ...room, overflow: 1 })).toBe(true);
    expect(headSigns(true, { ...room, slack: 200 })).toBe(true);
    expect(headSigns(true, { ...room, slack: 200 + SIGNS_MARGIN - 1 })).toBe(true);
    expect(headSigns(true, { ...room, slack: 200 + SIGNS_MARGIN })).toBe(false);
    // between the two thresholds whatever stands stays: no flicker
    const between = { overflow: 0, slack: 200 + SIGNS_MARGIN / 2, wordsExtra: 200 };
    expect([headSigns(false, between), headSigns(true, between)]).toEqual([false, true]);
  });
});

describe('Prüfmarken set by hand: the sign, the key „!“, the switch, „Eigenschaften“, the palette', () => {
  const DASH = { ...LV_GRID_WORDS_DE, missing: '–', missingName: 'fehlt' };
  const drawFrame = (): LvGridModel => {
    const grid = lvGrid({ id: 'frame', words: DASH, hint: (t) => hints.push(t) });
    render(
      <DesignFrame value={BARE}>
        <LvGrid grid={grid} />
        <LvGridProperties grid={grid} />
      </DesignFrame>,
    );
    return grid;
  };
  /** Put the cursor on a row's cell, as a click does. */
  const cursorTo = (key: string, col: string) => fireEvent.mouseDown(cellOf(key, col));
  const bang = () => fireEvent.keyDown(box(), { key: '!' });
  const marksOf = (key: string) => byKey(key).marks ?? [];

  it('pure: which column carries which value, the open marks of a place, an item taken only once', () => {
    expect(markFieldOf('qty')).toBe('quantity');
    expect(markFieldOf('ep')).toBe('unitPrice');
    expect(markFieldOf('short')).toBe('shortText');
    expect(markFieldOf('long')).toBe('longText');
    expect(markFieldOf('unit')).toBe('unit');
    for (const k of ['oz', 'gp', 'art', 'src', undefined]) expect(markFieldOf(k)).toBeUndefined();
    expect(markColumnOf(undefined)).toBe('oz');
    expect(markColumnOf('unitPrice')).toBe('ep');
    const marks = [
      { id: 'm1', field: 'quantity' as const, at: 'a' },
      { id: 'm2', at: 'b' },
      { id: 'm3', field: 'quantity' as const, at: 'c', done: { at: 'd' } },
    ];
    expect(openMarksAt({ marks }, 'quantity').map((m) => m.id)).toEqual(['m1']);
    expect(openMarksAt({ marks }, undefined).map((m) => m.id)).toEqual(['m2']);
    const source = markItemSource('k', { id: 'm1', at: 'a' });
    expect(markTaken([{ source }], source)).toBe(true);
    expect(markTaken([{ source: markItemSource('k', { id: 'm1', at: 'later' }) }], source)).toBe(false);
    expect(markTaken(null, source)).toBe(false);
  });

  it('„!“ on a quantity marks that value; on the OZ the whole position; nothing else of the position changes; a second „!“ adds none', () => {
    const grid = drawFrame();
    const p = grid.table.rows()[2] as Position;
    const before = byKey(p.key);
    cursorTo(p.key, 'qty');
    bang();
    expect(marksOf(p.key)).toEqual([expect.objectContaining({ id: 'm1', field: 'quantity' })]);
    // The sign beside the value: „!“, named „Prüfmarke“, in the quantity cell only.
    const sign = cellOf(p.key, 'qty').querySelector('[data-check-mark]') as HTMLElement;
    expect(sign.textContent).toBe('!');
    expect(sign.getAttribute('role')).toBe('img');
    expect(sign.getAttribute('aria-label')).toBe('Prüfmarke');
    expect(cellOf(p.key, 'qty').hasAttribute('data-check-marked')).toBe(true);
    expect(cellOf(p.key, 'oz').querySelector('[data-check-mark]')).toBeNull();
    // A mark changes no value.
    const after = byKey(p.key);
    expect({ ...after, marks: undefined }).toEqual({ ...before, marks: undefined });
    // Again on the same place: refused with a reason, no second mark.
    bang();
    expect(marksOf(p.key)).toHaveLength(1);
    expect(hints.at(-1)).toMatch(/schon eine offene Prüfmarke/);
    // On the OZ: the whole position, the sign in the OZ cell, the row carries the mark.
    cursorTo(p.key, 'oz');
    bang();
    expect(marksOf(p.key).map((m) => m.field)).toEqual(['quantity', undefined]);
    expect(cellOf(p.key, 'oz').querySelector('[data-check-mark]')).not.toBeNull();
    expect(rowOf(p.key).hasAttribute('data-check-marked')).toBe(true);
    // One log line each.
    expect((useStore.getState().project?.log ?? []).filter((l) => l.text.startsWith(`Prüfmarke gesetzt: ${p.oz} `))).toHaveLength(2);
  });

  it('a missing value with a mark shows both signs „– !“, also at the smallest row height and text size', () => {
    const grid = drawFrame();
    const p = grid.table.rows().find((x) => x.quantityMissing === true) as Position;
    expect(p).toBeDefined();
    act(() => grid.setSurface({ rowHeight: GRID_LIMITS.rowHeight[0], textSize: GRID_LIMITS.textSize[0] }));
    cursorTo(p.key, 'qty');
    bang();
    const cell = cellOf(p.key, 'qty');
    expect(cell.textContent).toBe('– !');
    expect(cell.hasAttribute('data-missing')).toBe(true);
    expect(cell.hasAttribute('data-check-marked')).toBe(true);
    expect(cell.querySelector('[data-lv-grid-missing]')?.getAttribute('aria-label')).toBe('fehlt');
    expect(cell.querySelector('[data-check-mark]')?.getAttribute('aria-label')).toBe('Prüfmarke');
    const root = document.querySelector('[data-lv-grid]') as HTMLElement;
    expect(root.getAttribute('data-lv-grid-row-height')).toBe(String(GRID_LIMITS.rowHeight[0]));
    expect(root.getAttribute('data-lv-grid-text-size')).toBe(String(GRID_LIMITS.textSize[0]));
  });

  it('„Eigenschaften“: set with a note, edit the note, erledigt (no sign in the table), wieder offen, entfernen', () => {
    const grid = drawFrame();
    const p = grid.table.rows()[1] as Position;
    cursorTo(p.key, 'ep');
    const section = () => document.querySelector('[data-lv-part="pruefmarken"]') as HTMLElement;
    expect(within(section()).getByText('Keine Prüfmarke an dieser Position.')).toBeTruthy();
    // The new mark's note, then the value of the current cell (EP).
    fireEvent.change(within(section()).getByLabelText('Notiz zur neuen Prüfmarke (nach Wunsch)'), { target: { value: 'EP mit Angebot vergleichen' } });
    fireEvent.click(within(section()).getByRole('button', { name: 'Prüfmarke setzen: EP' }));
    expect(marksOf(p.key)).toEqual([expect.objectContaining({ field: 'unitPrice', note: 'EP mit Angebot vergleichen' })]);
    const sign = cellOf(p.key, 'ep').querySelector('[data-check-mark]') as HTMLElement;
    expect(sign.getAttribute('aria-label')).toBe('Prüfmarke: EP mit Angebot vergleichen');
    expect(sign.getAttribute('title')).toBe('Prüfmarke: EP mit Angebot vergleichen');
    // Edit the note in place: taken on Enter.
    const item = () => section().querySelector('[data-check-mark-item="m1"]') as HTMLElement;
    const note = within(item()).getByLabelText('Notiz');
    fireEvent.change(note, { target: { value: 'Angebot Firma B abwarten' } });
    fireEvent.keyDown(note, { key: 'Enter' });
    expect(marksOf(p.key)[0]?.note).toBe('Angebot Firma B abwarten');
    // „erledigt“: no sign in the table, the mark stays readable with its moment.
    fireEvent.click(within(item()).getByRole('button', { name: 'EP: erledigt' }));
    expect(marksOf(p.key)[0]?.done).toBeDefined();
    expect(cellOf(p.key, 'ep').querySelector('[data-check-mark]')).toBeNull();
    expect(cellOf(p.key, 'ep').hasAttribute('data-check-marked')).toBe(false);
    expect(item().hasAttribute('data-done')).toBe(true);
    expect(item().textContent).toMatch(/erledigt \d\d\.\d\d\.\d{4}/);
    fireEvent.click(within(item()).getByRole('button', { name: 'EP: wieder offen' }));
    expect(marksOf(p.key)[0]?.done).toBeUndefined();
    // One control: it names the place of the current cell; on the OZ it is the whole position.
    expect(within(section()).queryByRole('button', { name: 'Prüfmarke setzen: Position' })).toBeNull();
    cursorTo(p.key, 'oz');
    fireEvent.click(within(section()).getByRole('button', { name: 'Prüfmarke setzen: Position' }));
    expect(within(section()).getAllByRole('button', { name: /^Prüfmarke setzen/ })).toHaveLength(1);
    expect(marksOf(p.key)).toHaveLength(2);
    fireEvent.click(within(item()).getByRole('button', { name: 'EP: entfernen' }));
    expect(marksOf(p.key).map((m) => m.field)).toEqual([undefined]);
  });

  it('„als offenen Punkt aufnehmen“: one open item with the OZ and the note; the mark stays; a second press is not possible', () => {
    const grid = drawFrame();
    const p = grid.table.rows()[0] as Position;
    act(() => void useStore.getState().markSet(p.key, { field: 'quantity', note: 'Aufmaß vor Ort prüfen' }));
    cursorTo(p.key, 'qty');
    const before = useStack.getState().stack?.openItems.length ?? -1;
    expect(before).toBeGreaterThanOrEqual(0);
    const item = () => document.querySelector('[data-lv-part="pruefmarken"] [data-check-mark-item="m1"]') as HTMLElement;
    fireEvent.click(within(item()).getByRole('button', { name: 'Menge: als offenen Punkt aufnehmen' }));
    const items = useStack.getState().stack?.openItems ?? [];
    expect(items).toHaveLength(before + 1);
    expect(items.at(-1)).toMatchObject({ oz: p.oz, topic: 'Aufmaß vor Ort prüfen', done: false });
    expect(marksOf(p.key)).toHaveLength(1);
    const again = within(item()).getByRole('button', { name: 'Menge: als offener Punkt aufgenommen' }) as HTMLButtonElement;
    expect(again.disabled).toBe(true);
    fireEvent.click(again);
    expect(useStack.getState().stack?.openItems).toHaveLength(before + 1);
  });

  it('„Prüfmarken“ on highlights a marked cell and a marked row like a missing value', () => {
    const grid = drawFrame();
    const p = grid.table.rows()[3] as Position;
    act(() => void useStore.getState().markSet(p.key, {}));
    fireEvent.click(screen.getByRole('button', { name: 'Prüfmarken' }));
    expect(document.querySelector('[data-lv-grid]')?.getAttribute('data-lv-grid-marks')).toBe('on');
    expect(rowOf(p.key).hasAttribute('data-check-marked')).toBe(true);
    expect(cellOf(p.key, 'oz').hasAttribute('data-check-marked')).toBe(true);
  });

  it('the palette’s „Prüfmarke setzen“ without OZ acts on the grid’s cursor row (the store’s selection follows the cursor)', async () => {
    const grid = drawFrame();
    const p = grid.table.rows()[4] as Position;
    cursorTo(p.key, 'short');
    expect(useStore.getState().selected).toBe(p.key);
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    const next = grid.table.rows()[5] as Position;
    expect(useStore.getState().selected).toBe(next.key);
    const r = await act(() => aiHuman('pruefmarke_setzen', { notiz: 'aus der Palette' }));
    expect(r.ok).toBe(true);
    expect(marksOf(next.key)).toEqual([expect.objectContaining({ note: 'aus der Palette' })]);
    expect(marksOf(p.key)).toEqual([]);
    const done = await act(() => aiHuman('pruefmarke_erledigen', {}));
    expect(done.ok).toBe(true);
    expect(marksOf(next.key)[0]?.done).toBeDefined();
  });
});

describe('one-line Titel, the Eingabemodus, „n entfallene entfernen“', () => {
  it('a Titel row is one row high: name, sums and gaps in one line, the count only as its tooltip', () => {
    const grid = draw();
    act(() => grid.setSurface({ marks: true }));
    const title = document.querySelector('tr[data-lv-grid-row="titel"]') as HTMLElement;
    expect(title.querySelector('div')).toBeNull();
    expect(title.querySelector('td[data-lv-grid-cell="titel"]')?.getAttribute('title')).toMatch(/Position/);
  });

  it('Eingabemodus Menge, only the missing ones: value, Enter, next row; a typed 0 is no value; Escape ends it with one log line', async () => {
    const grid = draw();
    const missing = () => positions().filter((x) => x.quantityMissing === true && x.kind !== 'ausfuehrungsbeschreibung');
    const before = missing();
    if (before.length < 3) throw new Error('Lindenhof mit weniger als drei fehlenden Mengen');
    fireEvent.click(screen.getByRole('button', { name: 'Eingabemodus' }));
    const start = document.querySelector('[data-lv-grid-typing="start"]') as HTMLElement;
    expect(within(start).getByRole('button', { name: 'Menge' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(start).getByRole('button', { name: 'nur fehlende' }).getAttribute('aria-pressed')).toBe('true');
    // „Grund / Quelle“ may stay empty
    fireEvent.click(within(start).getByRole('button', { name: 'Beginnen' }));
    expect(useStore.getState().typing).toMatchObject({ column: 'menge', scope: 'fehlt', reason: '' });
    expect(document.querySelector('[data-lv-grid-typing="running"]')?.textContent).toMatch(/Eingabemodus Menge · noch \d+ · Grund \/ Quelle: ohne Angabe/);
    const input = () => document.querySelector('input[data-lv-grid-typing-input]') as HTMLInputElement;
    const first = grid.table.rows()[grid.view.getState().cur.r] as Position;
    expect(input().closest('td')?.getAttribute('data-lv-grid-cell')).toBe('qty');
    fireEvent.change(input(), { target: { value: '12,5' } });
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(byKey(first.key).overrides.quantity).toMatchObject({ value: 12.5, reason: '' });
    // the next row of the mode; a typed 0 leaves it as it was
    const second = grid.table.rows()[grid.view.getState().cur.r] as Position;
    expect(second.key).not.toBe(first.key);
    fireEvent.change(input(), { target: { value: '0' } });
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(byKey(second.key).overrides.quantity).toBeUndefined();
    expect(byKey(second.key).quantityMissing).toBe(true);
    fireEvent.keyDown(input(), { key: 'Escape' });
    expect(useStore.getState().typing).toBeNull();
    expect(input()).toBeNull();
    expect(useStore.getState().project?.log[0]?.text).toMatch(/Eingabemodus Menge beendet/);
  });

  it('„n entfallene entfernen“: shown only when there are any; one question; removed in one undo step', () => {
    draw();
    expect(document.querySelector('[data-lv-grid-gone]')).toBeNull();
    const [a, b] = positions().filter((x) => x.kind !== 'ausfuehrungsbeschreibung');
    if (!a || !b) throw new Error('zu wenige Positionen');
    act(() => {
      const st = useStore.getState();
      const project = st.project;
      if (!project) throw new Error('kein Projekt');
      useStore.setState({
        project: {
          ...project,
          positions: project.positions.map((x) => (x.key === a.key || x.key === b.key ? { ...x, flags: { ...x.flags, isRemoved: true }, formula: GONE_FORMULA } : x)),
        },
      });
    });
    // In the context menu of a row (right click).
    const menu = () => fireEvent.contextMenu(document.querySelector('tr[data-lv-grid-row="titel"]') as HTMLElement, { clientX: 10, clientY: 10 });
    menu();
    fireEvent.click(screen.getByRole('button', { name: '2 entfallene entfernen' }));
    const question = document.querySelector('[data-lv-grid-gone-question]') as HTMLElement;
    expect(question.textContent).toContain('2 entfallene Positionen entfernen?');
    fireEvent.click(within(question).getByRole('button', { name: 'Abbrechen' }));
    expect(useStore.getState().project?.positions.some((x) => x.key === a.key)).toBe(true);
    menu();
    fireEvent.click(screen.getByRole('button', { name: '2 entfallene entfernen' }));
    fireEvent.click(within(document.querySelector('[data-lv-grid-gone-question]') as HTMLElement).getByRole('button', { name: 'Entfernen' }));
    expect(useStore.getState().project?.positions.some((x) => x.key === a.key || x.key === b.key)).toBe(false);
    expect(hints.at(-1)).toBe('2 entfallene Positionen entfernt');
    expect(document.querySelector('[data-lv-grid-gone]')).toBeNull();
    act(() => void useStore.getState().undoLv());
    expect(useStore.getState().project?.positions.filter((x) => x.key === a.key || x.key === b.key)).toHaveLength(2);
  });
});

describe('the OZ set, Titel and Untertitel with the preview „OZ neu“, Baum as in AVA programs, „Gliederung“', () => {
  const titleRow = (key: string) => document.querySelector(`tr[data-lv-grid-row="titel"][data-title="${key}"]`) as HTMLElement | null;
  const firstTitleWithPositions = (): string => {
    const p = useStore.getState().project;
    const t = p?.titles.find((x) => p.positions.some((q) => q.title === x.key && !q.flags.isRemoved));
    if (!t) throw new Error('Lindenhof ohne Titel mit Positionen');
    return t.key;
  };

  it('the indentation of an OZ comes from its row’s level (data-lv-grid-depth), never from spaces; Tabelle and Baum alike', () => {
    draw();
    for (const view of ['Tabelle', 'Baum']) {
      fireEvent.click(screen.getByRole('button', { name: view }));
      const title = document.querySelector('tr[data-lv-grid-row="titel"]') as HTMLElement;
      expect(title.getAttribute('data-lv-grid-depth')).toBe('1');
      // Lindenhof's positions stand on level 3: under the level-1 Gliederungspunkt of their Teil-LV (NE10).
      const row = document.querySelector('tr[data-lv-grid-row="position"]') as HTMLElement;
      expect(row.getAttribute('data-lv-grid-depth')).toBe('4');
      const oz = row.querySelector('td[data-lv-grid-cell="oz"] [data-lv-grid-kind-sign] + span, td[data-lv-grid-cell="oz"] > span:last-child') as HTMLElement;
      expect(oz.textContent).toMatch(/^[0-9.]+$/);
      // the title's OZ is not set right like a figure
      expect(title.querySelector('td[data-lv-grid-cell="oz"]')?.hasAttribute('data-n')).toBe(false);
    }
  });

  it('„Gliederungspunkt darunter“ in one with positions: preview first; „verwerfen“ leaves LV and mask; „übernehmen“ writes once; one undo step', () => {
    const grid = draw();
    const title = firstTitleWithPositions();
    const before = useStore.getState().project;
    const mask = useStore.getState().lvOptions.mask;
    const first = positions().find((p) => p.title === title) as Position;
    fireEvent.mouseDown(cellOf(first.key, 'short'));
    plus();
    fireEvent.click(screen.getByRole('button', { name: 'Gliederungspunkt darunter' }));
    const preview = document.querySelector('[data-lv-grid-preview]') as HTMLElement;
    expect(preview).not.toBeNull();
    expect(within(preview).getByRole('columnheader', { name: 'OZ neu' })).toBeTruthy();
    expect(preview.querySelectorAll('tr[data-changed]').length).toBeGreaterThan(1);
    expect(preview.textContent).toContain('die OZ-Maske bekommt Ebene 4');
    // nothing written yet
    expect(useStore.getState().project).toBe(before);
    fireEvent.click(within(preview).getByRole('button', { name: 'verwerfen' }));
    expect(document.querySelector('[data-lv-grid-preview]')).toBeNull();
    expect(useStore.getState().project).toBe(before);
    expect(useStore.getState().lvOptions.mask).toEqual(mask);
    // again, through the context menu of a title row, and taken
    fireEvent.contextMenu(titleRow(title) as HTMLElement, { clientX: 40, clientY: 40 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Gliederungspunkt darunter' }));
    fireEvent.click(screen.getByRole('button', { name: 'übernehmen' }));
    expect(titleRow(`${title}.01`)?.getAttribute('data-lv-grid-depth')).toBe('4');
    expect(rowOf(first.key).getAttribute('data-lv-grid-depth')).toBe('5');
    expect(byKey(first.key).oz).toContain(`${title}.01.`);
    expect(useStore.getState().project?.history.undo.length).toBe((before?.history.undo.length ?? 0) + 1);
    expect(hints.at(-1)).toContain(`Gliederungspunkt ${title}.01`);
    // one undo step brings titles, OZ and the mask back
    act(() => {
      useStore.getState().undoLv();
    });
    expect(useStore.getState().project?.titles).toEqual(before?.titles);
    expect(byKey(first.key).oz).toBe(first.oz);
    expect(useStore.getState().lvOptions.mask).toEqual(mask);
    expect(grid.outline().pending).toBeNull();
  });

  it('after „übernehmen“, „verwerfen“ or an insert written at once the table has the keys again: ArrowDown moves the cursor', () => {
    const grid = draw();
    const title = firstTitleWithPositions();
    const first = positions().find((p) => p.title === title) as Position;
    const arrowMoves = () => {
      expect(document.activeElement).toBe(box());
      const r = grid.view.getState().cur.r;
      fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' });
      expect(grid.view.getState().cur.r).toBe(r + 1);
    };
    // verwerfen
    fireEvent.mouseDown(cellOf(first.key, 'short'));
    fireEvent.contextMenu(titleRow(title) as HTMLElement, { clientX: 40, clientY: 40 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Gliederungspunkt darunter' }));
    const drop = within(document.querySelector('[data-lv-grid-preview]') as HTMLElement).getByRole('button', { name: 'verwerfen' });
    drop.focus();
    fireEvent.click(drop);
    arrowMoves();
    // übernehmen
    fireEvent.mouseDown(cellOf(first.key, 'short'));
    fireEvent.contextMenu(titleRow(title) as HTMLElement, { clientX: 40, clientY: 40 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Gliederungspunkt darunter' }));
    const take = within(document.querySelector('[data-lv-grid-preview]') as HTMLElement).getByRole('button', { name: 'übernehmen' });
    take.focus();
    fireEvent.click(take);
    expect(document.querySelector('[data-lv-grid-preview]')).toBeNull();
    arrowMoves();
    // written at once: „Gliederungspunkt danach“ at the last one, from the context menu
    const titles = useStore.getState().project?.titles ?? [];
    const last = titles.filter((t) => t.key.split('.').length === 3 && positions().some((p) => p.title === t.key)).at(-1)?.key as string;
    fireEvent.mouseDown(cellOf((positions().find((p) => p.title === last) as Position).key, 'short'));
    fireEvent.contextMenu(titleRow(last) as HTMLElement, { clientX: 40, clientY: 40 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Gliederungspunkt danach' }));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(box());
  });

  it('„Gliederungspunkt danach“ at the last one changes no OZ: written at once, the new title stands empty in the grid', () => {
    draw();
    const titles = useStore.getState().project?.titles ?? [];
    const last = titles.filter((t) => t.key.split('.').length === 3 && positions().some((p) => p.title === t.key)).at(-1)?.key as string;
    const lastOfAll = titles.filter((t) => t.key.split('.').length === 3).at(-1)?.key;
    expect(last).toBe(lastOfAll);
    const inLast = positions().find((p) => p.title === last) as Position;
    fireEvent.mouseDown(cellOf(inLast.key, 'short'));
    plus();
    fireEvent.click(screen.getByRole('button', { name: 'Gliederungspunkt danach' }));
    expect(document.querySelector('[data-lv-grid-preview]')).toBeNull();
    const added = (useStore.getState().project?.titles ?? []).find((t) => !titles.some((x) => x.key === t.key));
    expect(added?.name).toBe('Neuer Gliederungspunkt');
    expect(titleRow(added?.key as string)).not.toBeNull();
  });

  it('Baum: the LV row on top with Netto, MwSt and Brutto, a sign per Positionsart, no sum row at the end', () => {
    draw();
    fireEvent.click(screen.getByRole('button', { name: 'Baum' }));
    const lv = document.querySelector('tbody tr') as HTMLElement;
    expect(lv.getAttribute('data-lv-grid-row')).toBe('lv');
    expect(lv.textContent).toContain('Netto');
    expect(lv.textContent).toContain('MwSt 19 %');
    expect(lv.textContent).toContain('Brutto');
    expect(document.querySelector('tr[data-lv-grid-row="summe"]')).toBeNull();
    // A normal position carries no sign, in Baum as in Tabelle; only a kind that differs does (Bedarf, Wahl, Zulage …).
    const rows = [...document.querySelectorAll('tr[data-lv-grid-row="position"]')];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const sign = row.querySelector('[data-lv-grid-kind-sign]');
      if (row.getAttribute('data-kind') === 'normal') expect(sign).toBeNull();
      else expect(sign?.getAttribute('aria-label')).toBeTruthy();
    }
    expect(document.querySelector('tr[data-lv-grid-row="position"] [data-lv-grid-kind-sign]')?.textContent ?? '').not.toBe('N');
    // Tabelle keeps its sum row; a normal position has no sign there either
    fireEvent.click(screen.getByRole('button', { name: 'Tabelle' }));
    expect(document.querySelector('tr[data-lv-grid-row="summe"]')).not.toBeNull();
    expect(document.querySelector('[data-lv-grid-kind-sign]')).toBeNull();
  });

  it('a click in the head row shows the whole table in „Eigenschaften“: Gliederung (the shared structure editor) and Spalten; without the words no „+“ inserts', () => {
    const grid = draw();
    fireEvent.click(document.querySelector('thead th[data-lv-grid-col="short"]') as HTMLElement);
    expect(selectionNow()).toEqual({ kind: 'table' });
    cleanup();
    render(
      <DesignFrame value={BARE}>
        <LvGridProperties grid={grid} />
      </DesignFrame>,
    );
    expect(document.querySelector('[data-properties-kind="table"]')).not.toBeNull();
    expect(document.querySelector('[data-gliederung]')).not.toBeNull();
    propTab('spalten');
    const col = document.querySelector('[data-properties-column]') as HTMLElement;
    const k = col.getAttribute('data-properties-column') as string;
    expect(col.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(col);
    expect(grid.view.getState().colOn[k]).toBe(false);
    act(() => select(null));
    cleanup();
    const { outline: _o, tree: _t, ...plain } = LV_GRID_WORDS_DE;
    const other = lvGrid({ id: 'plain', words: plain, hint: () => undefined });
    render(
      <DesignFrame value={BARE}>
        <LvGrid grid={other} />
      </DesignFrame>,
    );
    plus();
    expect(document.querySelector('[data-lv-grid-insert]')).toBeNull();
  });
});

describe('GL.4: Gliederungspunkte in the LV view — menu, rename, delete, drag, keys, four levels', () => {
  const titleRow = (key: string) => document.querySelector(`tr[data-lv-grid-row="titel"][data-title="${key}"]`) as HTMLElement;
  const titles = () => useStore.getState().project?.titles ?? [];
  const undoSteps = () => useStore.getState().project?.history.undo.length ?? 0;
  /** Lindenhof's Gliederungspunkte that hold positions, in order. */
  const leaves = () => titles().filter((t) => positions().some((p) => p.title === t.key)).map((t) => t.key);
  const menuOn = (row: HTMLElement) => fireEvent.contextMenu(row, { clientX: 40, clientY: 40 });

  it('the row menu: its Gliederungspunkt at the head, davor / danach / darunter, Umbenennen, Löschen, the four moves; no word „Titel“', () => {
    draw();
    const [leaf] = leaves();
    menuOn(titleRow(leaf as string));
    const menu = screen.getByRole('menu');
    expect(menu.querySelector('[data-lv-grid-menu-head]')?.textContent).toContain(`Gliederungspunkt ${leaf}`);
    const items = within(menu)
      .getAllByRole('menuitem')
      .map((b) => b.textContent);
    // GL.5: a Gliederungspunkt's row offers texts beside it („Text davor“ / „Text danach“).
    expect(items).toEqual([
      'Gliederungspunkt davor',
      'Gliederungspunkt danach',
      'Gliederungspunkt darunter',
      'Text davor',
      'Text danach',
      'Umbenennen',
      'Löschen',
      'Nach oben',
      'Nach unten',
      'Eine Ebene höher',
      'Eine Ebene tiefer',
    ]);
    expect(menu.textContent).not.toMatch(/Untertitel|\bTitel\b|\bLos\b/);
    // The first one on its level cannot go up: marked with the reason, said on a click, nothing written.
    const up = within(menu).getByRole('menuitem', { name: 'Nach oben' });
    expect(up.hasAttribute('data-refused')).toBe(true);
    expect(up.getAttribute('title')).toContain('steht schon als erster');
    const before = useStore.getState().project;
    fireEvent.click(up);
    expect(useStore.getState().project).toBe(before);
    expect(hints.at(-1)).toContain('steht schon als erster');
    // A position row's menu acts on its Gliederungspunkt and offers „Text davor“ and „Text danach“ in the same
    // place and words as a Gliederungspunkt's row (NE1.5): a text between positions, before or after this one.
    const p = positions().find((x) => x.title === leaf) as Position;
    menuOn(rowOf(p.key));
    const onPosition = within(screen.getByRole('menu'))
      .getAllByRole('menuitem')
      .map((b) => b.textContent);
    expect(onPosition.slice(0, 5)).toEqual(['Gliederungspunkt davor', 'Gliederungspunkt danach', 'Gliederungspunkt darunter', 'Text davor', 'Text danach']);
    const keyBefore = new Set(positions().map((x) => x.key));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Text davor' }));
    const fresh = positions().find((x) => !keyBefore.has(x.key)) as Position;
    expect(fresh.kind).toBe('text');
    const inTitle = positions().filter((x) => x.title === leaf && !x.flags.isRemoved);
    expect(inTitle.findIndex((x) => x.key === fresh.key)).toBe(inTitle.findIndex((x) => x.key === p.key) - 1);
  });

  it('rename in the row: the menu opens the field, Enter writes once and says it, Escape keeps the name', () => {
    const grid = draw();
    const [leaf] = leaves() as [string];
    const old = titles().find((t) => t.key === leaf)?.name;
    const steps = undoSteps();
    menuOn(titleRow(leaf));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Umbenennen' }));
    const field = screen.getByRole('textbox', { name: `Name des Gliederungspunkts ${leaf}` }) as HTMLInputElement;
    expect(field.value).toBe(old);
    fireEvent.change(field, { target: { value: 'Bodenbeläge Erdgeschoss' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(titles().find((t) => t.key === leaf)?.name).toBe('Bodenbeläge Erdgeschoss');
    expect(undoSteps()).toBe(steps + 1);
    expect(hints.at(-1)).toContain('umbenannt');
    expect(grid.outline().renaming).toBeNull();
    // Escape: nothing written (a double-click on the name opens the field too)
    fireEvent.doubleClick(titleRow(leaf).querySelector('td[data-lv-grid-cell="titel"]') as HTMLElement);
    const again = screen.getByRole('textbox', { name: `Name des Gliederungspunkts ${leaf}` });
    fireEvent.change(again, { target: { value: 'anders' } });
    fireEvent.keyDown(again, { key: 'Escape' });
    expect(titles().find((t) => t.key === leaf)?.name).toBe('Bodenbeläge Erdgeschoss');
    expect(undoSteps()).toBe(steps + 1);
  });

  it('delete: refused with the engine’s reason while it holds positions; an empty one goes in one undo step', () => {
    draw();
    const [leaf] = leaves() as [string];
    const before = useStore.getState().project;
    menuOn(titleRow(leaf));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Löschen' }));
    expect(useStore.getState().project).toBe(before);
    expect(hints.at(-1)).toMatch(/enthält \d+ Position/);
    // an empty one, inserted after the last, goes
    const last = leaves().at(-1) as string;
    menuOn(titleRow(last));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Gliederungspunkt danach' }));
    const added = titles().find((t) => !(before?.titles ?? []).some((x) => x.key === t.key))?.key as string;
    // empty: no sum, never 0
    expect(titleRow(added).querySelector('td[data-lv-grid-cell="gp"]')?.textContent).toBe('');
    const steps = undoSteps();
    menuOn(titleRow(added));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Löschen' }));
    expect(titles().some((t) => t.key === added)).toBe(false);
    expect(undoSteps()).toBe(steps + 1);
    act(() => void useStore.getState().undoLv());
    expect(titles().some((t) => t.key === added)).toBe(true);
  });

  it('drag positions into another Gliederungspunkt: the row marked „into“ before the drop, written once; undo brings them back', () => {
    const grid = draw();
    const [a, b] = leaves() as [string, string];
    const p = positions().find((x) => x.title === a) as Position;
    act(() => grid.view.set({ cur: { r: grid.table.rows().findIndex((x) => x.key === p.key), c: 1 } }));
    const steps = undoSteps();
    fireEvent.dragStart(rowOf(p.key).querySelector('[data-lv-grid-grip]') as HTMLElement);
    // the middle of a Gliederungspunkt's row is „into“ (jsdom's rows have no height: clientY 0 is the middle)
    fireEvent.dragOver(titleRow(b), { clientY: 0 });
    expect(titleRow(b).getAttribute('data-drop')).toBe('into');
    expect(titleRow(b).hasAttribute('data-drop-refused')).toBe(false);
    expect(document.querySelector('[data-lv-grid-drop-note="ok"]')?.textContent).toContain('Ablegen:');
    fireEvent.drop(titleRow(b), { clientY: 0 });
    expect(byKey(p.key).title).toBe(b);
    expect(undoSteps()).toBe(steps + 1);
    expect(document.querySelector('[data-lv-grid-drop-note]')).toBeNull();
    act(() => void useStore.getState().undoLv());
    expect(byKey(p.key).title).toBe(a);
  });

  it('a refused drop: a Gliederungspunkt over a position row is marked refused with the reason and never takes the drop', () => {
    draw();
    const [a, b] = leaves() as [string, string];
    const p = positions().find((x) => x.title === b) as Position;
    const before = useStore.getState().project;
    fireEvent.dragStart(titleRow(a));
    fireEvent.dragOver(rowOf(p.key), { clientY: 0 });
    expect(rowOf(p.key).hasAttribute('data-drop-refused')).toBe(true);
    const note = document.querySelector('[data-lv-grid-drop-note="refused"]') as HTMLElement;
    expect(note.textContent).toContain('⊘ Nicht möglich:');
    expect(note.getAttribute('role')).toBe('status');
    fireEvent.drop(rowOf(p.key), { clientY: 0 });
    expect(useStore.getState().project).toBe(before);
    fireEvent.dragEnd(titleRow(a));
  });

  it('drag a Gliederungspunkt with its positions under another one: one level deeper, one undo step', () => {
    draw();
    act(() => void useStore.getState().insertTitle(1, 'Haus B', null));
    const [a] = leaves() as [string];
    const held = positions().filter((p) => p.title === a).map((p) => p.key);
    const top = titles().find((t) => t.name === 'Haus B')?.key as string;
    const steps = undoSteps();
    fireEvent.dragStart(titleRow(a));
    fireEvent.dragOver(titleRow(top), { clientY: 0 });
    expect(titleRow(top).getAttribute('data-drop')).toBe('into');
    fireEvent.drop(titleRow(top), { clientY: 0 });
    const moved = titles().find((t) => t.key.startsWith(`${top}.`));
    expect(moved).toBeTruthy();
    expect(held.every((k) => byKey(k).title === moved?.key)).toBe(true);
    expect(undoSteps()).toBe(steps + 1);
  });

  it('keys: Alt+↓ at the end of a Gliederungspunkt moves the position into the next; Alt+Umschalt+← moves its Gliederungspunkt a level higher; each one undo step, said', () => {
    const grid = draw();
    const [a, b] = leaves() as [string, string];
    const last = positions().filter((x) => x.title === a).at(-1) as Position;
    act(() => grid.view.set({ cur: { r: grid.table.rows().findIndex((x) => x.key === last.key), c: 1 } }));
    const steps = undoSteps();
    fireEvent.keyDown(box(), { key: 'ArrowDown', altKey: true });
    expect(byKey(last.key).title).toBe(b);
    expect(positions().filter((x) => x.title === b)[0]?.key).toBe(last.key);
    expect(grid.table.rows()[grid.view.getState().cur.r]?.key).toBe(last.key);
    expect(undoSteps()).toBe(steps + 1);
    expect(hints.at(-1)).toBeTruthy();
    fireEvent.keyDown(box(), { key: 'ArrowLeft', altKey: true, shiftKey: true });
    expect(byKey(last.key).title.split('.')).toHaveLength(b.split('.').length - 1);
    expect(undoSteps()).toBe(steps + 2);
    act(() => void useStore.getState().undoLv());
    act(() => void useStore.getState().undoLv());
    expect(byKey(last.key).title).toBe(a);
    // the menu key opens the cursor row's menu
    fireEvent.keyDown(box(), { key: 'F10', shiftKey: true });
    expect(screen.getByRole('menu').querySelector('[data-lv-grid-menu-head]')?.textContent).toContain('Gliederungspunkt');
  });

  it('four levels: the indent goes to the fifth row level, the OZ column widens so a four-level OZ is read whole, the full OZ is the tooltip', () => {
    draw(1400);
    const ozWidth = () => {
      const ths = [...document.querySelectorAll('thead th[data-lv-grid-col]')];
      const at = ths.findIndex((th) => th.getAttribute('data-lv-grid-col') === 'oz');
      return Number.parseInt((document.querySelectorAll('colgroup col')[at] as HTMLElement).style.width, 10);
    };
    const narrow = ozWidth();
    const [leaf] = leaves() as [string];
    act(() => void useStore.getState().insertOutline({ kind: 'sub', title: leaf }));
    act(() => void useStore.getState().insertOutline({ kind: 'sub', title: `${leaf}.01` }));
    const p = positions().find((x) => x.title.split('.').length === 4) as Position;
    expect(p).toBeTruthy();
    expect(rowOf(p.key).getAttribute('data-lv-grid-depth')).toBe('5');
    expect(ozWidth()).toBeGreaterThan(narrow);
    const oz = cellOf(p.key, 'oz').querySelector(`[title="${p.oz}"]`) as HTMLElement;
    expect(oz.getAttribute('title')).toBe(p.oz);
    expect(oz.textContent).toBe(p.oz);
  });
});

describe('GL.5: texts in the LV view — insert, open as a page, edit, move, delete', () => {
  const texts = () => useStore.getState().project?.outlineTexts ?? [];
  const undoSteps = () => useStore.getState().project?.history.undo.length ?? 0;
  const textRow = (id: string) => document.querySelector(`tr[data-lv-grid-row="text"][data-text="${id}"]`) as HTMLElement;
  const textCell = (id: string) => textRow(id).querySelector('td[data-lv-grid-cell="text"]') as HTMLElement;
  const page = () => document.querySelector('[data-lv-text-document]') as HTMLElement | null;
  // The page's text editor (NE12.3): what it shows, and typing as the browser writes it (one block per line).
  const field = () => document.querySelector('[data-lv-text-document] [data-rt-editor]') as HTMLElement;
  const shownText = () => serializeText(readBlocks(field()));
  const type = (text: string) => {
    field().replaceChildren(
      ...text.split('\n').map((line) => {
        const block = document.createElement('div');
        block.setAttribute('data-rt-block', 'p');
        if (line === '') block.append(document.createElement('br'));
        else block.append(line);
        return block;
      }),
    );
    fireEvent.input(field());
  };
  const menuOn = (row: HTMLElement) => fireEvent.contextMenu(row, { clientX: 40, clientY: 40 });

  it('„Text am Anfang des LV“ in „+“ opens the new text as a page; „Zur Tabelle“ writes it once; the row says „Text“ and its first line', () => {
    draw();
    plus();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Text am Anfang des LV' }));
    expect(texts()).toEqual([{ id: 't1', slot: 0, text: '' }]);
    expect(page()?.getAttribute('data-lv-text-document')).toBe('text');
    expect(page()?.textContent).toContain('am Anfang des LV');
    expect(field().getAttribute('data-rt-placeholder')).toBe('ohne Text');
    expect(document.querySelector('[data-lv-grid-table]')).toBeNull();
    const steps = undoSteps();
    type('Vorbemerkungen\n\nDie Arbeiten sind fiktiv.');
    fireEvent.click(screen.getByRole('button', { name: 'Zur Tabelle' }));
    expect(page()).toBeNull();
    expect(texts()[0]?.text).toBe('Vorbemerkungen\n\nDie Arbeiten sind fiktiv.');
    expect(undoSteps()).toBe(steps + 1);
    const first = document.querySelector('tbody tr') as HTMLElement;
    expect(first.getAttribute('data-lv-grid-row')).toBe('text');
    expect(first.querySelector('[data-lv-grid-text-word]')?.textContent).toBe('Text');
    expect(first.querySelector('td[data-lv-grid-cell="text"]')?.textContent).toBe('Vorbemerkungen');
    act(() => void useStore.getState().undoLv());
    expect(textCell('t1').querySelector('[data-lv-grid-text-empty]')?.textContent).toBe('ohne Text');
  });

  it('NF5h: a text opened from the LV has „als Datei ausgeben“ and „als Vorlage sichern“, named by where it stands', () => {
    draw();
    plus();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Text am Anfang des LV' }));
    type('Die Arbeiten sind fiktiv.');
    expect(document.querySelector('[data-lv-text-document] [data-rt-tool="file"]')).not.toBeNull();
    // the outline depth has no place in an LV text yet: not offered there
    expect(document.querySelector('[data-lv-text-document] [data-rt-depth]')).toBeNull();
    fireEvent.click(document.querySelector('[data-lv-text-document] [data-rt-tool="template"]') as HTMLElement);
    const name = document.querySelector('[data-rt-template-name]') as HTMLInputElement;
    expect(name.value).toBe('Text am Anfang des LV');
    fireEvent.submit(name.closest('form') as HTMLFormElement);
    const saved = useStore.getState().library.eintraege.at(-1);
    expect(saved?.titel).toBe('Text am Anfang des LV');
    expect(saved?.inhalt.art === 'textbaustein' ? saved.inhalt.text : '').toBe('Die Arbeiten sind fiktiv.');
  });

  it('NF5i: the file of a text opened from the LV is named by its OZ or its place alone; the pattern adds „Text“', async () => {
    const names: string[] = [];
    // Kept after the test: the download revokes its URL half a second later, and jsdom has neither function.
    Object.assign(URL, { createObjectURL: () => 'blob:fiktiv', revokeObjectURL: () => undefined });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    const fileOut = async (n: number) => {
      fireEvent.click(document.querySelector('[data-lv-text-document] [data-rt-tool="file"]') as HTMLElement);
      fireEvent.click(document.querySelector('[data-lv-text-document] [data-rt-file="txt"]') as HTMLElement);
      await waitFor(() => expect(names).toHaveLength(n));
      return names[n - 1] ?? '';
    };
    try {
      draw();
      plus();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Text am Anfang des LV' }));
      type('Die Arbeiten sind fiktiv.');
      const start = await fileOut(1);
      expect(start).toMatch(/(^|_)am_Anfang_des_LV_Text\.txt$/);
      expect(start).not.toContain('Text_am_Anfang');
      // the Vorlage keeps the readable name
      fireEvent.click(document.querySelector('[data-lv-text-document] [data-rt-tool="template"]') as HTMLElement);
      expect((document.querySelector('[data-rt-template-name]') as HTMLInputElement).value).toBe('Text am Anfang des LV');
      fireEvent.click(screen.getByRole('button', { name: 'Zur Tabelle' }));
      // a text between positions: its OZ as the pattern writes an OZ, nothing before it
      const p = positions()[1] as Position;
      const keys = new Set(positions().map((x) => x.key));
      menuOn(rowOf(p.key));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Text danach' }));
      const fresh = positions().find((x) => !keys.has(x.key)) as Position;
      type('Hinweis zur Ausführung (fiktiv).');
      const between = await fileOut(2);
      expect(between.endsWith(`_${fresh.oz}_Text.txt`) || between === `${fresh.oz}_Text.txt`).toBe(true);
      expect(between).not.toContain(`Text_${fresh.oz}`);
    } finally {
      click.mockRestore();
    }
  });

  it('a Gliederungspunkt’s menu puts a text before or after it; Enter and a double-click open it; Escape leaves the page', () => {
    draw();
    // The first Gliederungspunkt that has one after it on its level.
    const all = useStore.getState().project?.titles ?? [];
    const parentOf = (k: string) => (k.includes('.') ? k.slice(0, k.lastIndexOf('.')) : null);
    const first = all.find((t, i) => all.slice(i + 1).some((x) => parentOf(x.key) === parentOf(t.key)))?.key as string;
    const second = all.find((x, i) => i > all.findIndex((t) => t.key === first) && parentOf(x.key) === parentOf(first))?.key as string;
    menuOn(document.querySelector(`tr[data-lv-grid-row="titel"][data-title="${first}"]`) as HTMLElement);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Text danach' }));
    expect(texts()[0]).toMatchObject({ text: '' });
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(page()).toBeNull();
    // it stands between the two Gliederungspunkte of level 1, after all below the first
    const rows = [...document.querySelectorAll('tbody tr')];
    const at = rows.indexOf(textRow('t1'));
    expect(rows[at + 1]?.getAttribute('data-title')).toBe(second);
    fireEvent.keyDown(textCell('t1'), { key: 'Enter' });
    expect(page()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Zur Tabelle' }));
    fireEvent.doubleClick(textRow('t1'));
    expect(page()).not.toBeNull();
  });

  it('a text’s row: Alt with the arrows moves it (one undo step, said), Entf deletes it, its menu says where it stands', () => {
    draw();
    act(() => void useStore.getState().insertOutlineText({ kind: 'start' }, 'Vorbemerkung'));
    const steps = undoSteps();
    fireEvent.keyDown(textCell('t1'), { key: 'ArrowDown', altKey: true });
    expect(texts()[0]?.slot).toBe(1);
    expect(undoSteps()).toBe(steps + 1);
    expect(hints.at(-1)).toContain('Text „Vorbemerkung“ verschoben');
    fireEvent.keyDown(textCell('t1'), { key: 'ArrowUp', altKey: true });
    expect(texts()[0]?.slot).toBe(0);
    menuOn(textRow('t1'));
    const menu = screen.getByRole('menu');
    expect(menu.querySelector('[data-lv-grid-menu-head]')?.textContent).toBe('Text am Anfang des LV');
    expect(within(menu).getByRole('menuitem', { name: 'Nach oben' }).hasAttribute('data-refused')).toBe(true);
    fireEvent.keyDown(menu, { key: 'Escape' });
    fireEvent.keyDown(textCell('t1'), { key: 'Delete' });
    expect(texts()).toEqual([]);
    act(() => void useStore.getState().undoLv());
    expect(texts().map((t) => t.text)).toEqual(['Vorbemerkung']);
  });

  it('a text dragged between positions becomes a text position there; it opens as its page and is written as one step', () => {
    const grid = draw();
    act(() => void useStore.getState().insertOutlineText({ kind: 'start' }, 'Hinweis zur Ausführung\nzweite Zeile'));
    const p = positions()[1] as Position;
    fireEvent.dragStart(textRow('t1'));
    fireEvent.dragOver(rowOf(p.key), { clientY: 0 });
    expect(rowOf(p.key).hasAttribute('data-drop-refused')).toBe(false);
    expect(document.querySelector('[data-lv-grid-drop-note="ok"]')?.textContent).toContain('jetzt Text');
    fireEvent.drop(rowOf(p.key), { clientY: 0 });
    expect(texts()).toEqual([]);
    const h = positions().find((x) => x.kind === 'text' && shortTextOf(x) === 'Hinweis zur Ausführung') as Position;
    expect(h.title).toBe(p.title);
    expect(longTextOf(h)).toBe('zweite Zeile');
    // Enter on its row opens the whole text; written once, as the planner's value
    act(() => grid.view.set({ cur: { r: grid.table.rows().findIndex((x) => x.key === h.key), c: 1 } }));
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(page()?.getAttribute('data-lv-text-document')).toBe('between');
    expect(shownText()).toBe('Hinweis zur Ausführung\nzweite Zeile');
    const steps = undoSteps();
    type('Hinweis geändert\nzweite Zeile');
    fireEvent.blur(field());
    expect(shortTextOf(byKey(h.key))).toBe('Hinweis geändert');
    expect(undoSteps()).toBe(steps + 1);
    fireEvent.click(screen.getByRole('button', { name: 'Zur Tabelle' }));
    expect(undoSteps()).toBe(steps + 1);
    // „Text danach“ on a position: a text between positions, opened as its page at once
    menuOn(rowOf(p.key));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Text danach' }));
    expect(page()?.getAttribute('data-lv-text-document')).toBe('between');
  });
});

describe('NE1b.3: positions on different levels — a hint above the rows, nothing changed', () => {
  it('an even LV shows no hint; a level under one Gliederungspunkt shows the lead and the sentence naming the others; undo takes it away', () => {
    draw();
    const hint = () => document.querySelector('[data-lv-grid-uneven]');
    expect(hint()).toBeNull();
    const st = useStore.getState;
    const project = st().project;
    const holding = project?.titles.find((t) => project.positions.some((p) => p.title === t.key && !p.flags.isRemoved));
    if (!holding || !project) throw new Error('kein Gliederungspunkt mit Positionen');
    const before = project.positions.map((p) => p.title).join(' ');
    act(() => {
      expect(st().insertTitle(0, 'EG', holding.key).ok).toBe(true);
    });
    const shown = hint();
    expect(shown?.getAttribute('role')).toBe('note');
    expect(shown?.textContent).toContain('Hinweis zur Gliederung:');
    expect(shown?.textContent).toContain('Die Gliederung ist nicht überall gleich tief');
    expect(shown?.textContent).toContain('Die Gliederungstiefe sollte überall gleich sein.');
    // Nothing else moved: only the positions of that Gliederungspunkt went into the new one.
    const after = st().project?.positions ?? [];
    expect(after.filter((p) => !p.title.startsWith(`${holding.key}.`)).map((p) => p.title).join(' ')).toBe(
      before.split(' ').filter((t) => t !== holding.key).join(' '),
    );
    act(() => {
      expect(st().undoLv().ok).toBe(true);
    });
    expect(hint()).toBeNull();
  });
});

describe('the CSS of the Excel look (apps/frame/src/lv-grid.css)', () => {
  const css = readFileSync(fileURLToPath(new NodeURL('../../../frame/src/lv-grid.css', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  it('selects only by the grid’s data-* attributes, never by a class', () => {
    const selectors = [...css.matchAll(/([^{}]+)\{/g)].map((m) => (m[1] ?? '').trim()).filter((s) => !s.startsWith('@'));
    expect(selectors.length).toBeGreaterThan(20);
    for (const list of selectors) {
      for (const s of list.split(',').map((x) => x.trim())) {
        expect(s, s).toMatch(/^\[data-lv-/);
        expect(s, s).not.toMatch(/(^|[\s>+~])\.[A-Za-z]/);
      }
    }
  });
  it('takes its colours from the tokens every skin sets, with no fixed colour of its own', () => {
    expect([...css.matchAll(/#[0-9a-fA-F]{3,8}\b|\brgba?\(/g)].map((m) => m[0])).toEqual([]);
    for (const name of ['--ink', '--line', '--head', '--mark', '--title-row', '--fr-gedrueckt', '--fr-feld-linie']) expect(css).toContain(`var(${name})`);
  });
});

function cellIndex(k: string): number {
  return [...document.querySelectorAll('thead th')].findIndex((th) => th.getAttribute('data-lv-grid-col') === k);
}
