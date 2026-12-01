// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { aiHuman, loadExample, useStack, useStore } from '@lv-studio/app-state';
import { GONE_FORMULA } from '@lv-studio/core';
import { longTextOf, type Position, shortTextOf } from '@lv-studio/lv-model';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from './design.js';
import { LV_GRID_FIXED, LvGrid, type LvGridModel, LvGridProperties, LvRowDetails, lvGrid } from './lv-grid.js';
import { GRID_LIMITS, markColumnOf, markFieldOf, markItemSource, markTaken, openMarksAt } from './lv-grid-state.js';
import { CHOICE_START, placePositionView } from './position-view.js';
import { select, selectionNow } from './selection.js';
import { BARE } from './test-design.js';
import { LV_GRID_WORDS_DE } from './test-lv-grid-words.js';

/**
 * The shared LV grid with Lindenhof's LV: Stapel's view buttons, the
 * cursor, a quantity typed with its reason, a price, a conflict decided, rows copied and pasted, the
 * three title views, the columns that give way, row height and text size — and „fehlt“, never 0.
 */

const ROOT = fileURLToPath(new NodeURL('../../../beispiele/lindenhof/', import.meta.url));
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

describe('the LV grid: Lindenhof', () => {
  it('draws head, Titel, every position and the sum; no column of row numbers, the OZ comes first', () => {
    const grid = draw();
    const heads = [...document.querySelectorAll('thead th')].map((th) => th.getAttribute('data-lv-grid-col'));
    expect(heads[0]).toBe('oz');
    for (const k of LV_GRID_FIXED) expect(heads).toContain(k);
    expect(document.querySelectorAll('tr[data-lv-grid-row="position"], tr[data-lv-grid-row="dokument"]').length).toBe(grid.table.rows().length);
    expect(grid.table.rows().length).toBeGreaterThan(10);
    expect(document.querySelectorAll('tr[data-lv-grid-row="titel"]').length).toBe(useStore.getState().project?.titles.length);
    expect(document.querySelectorAll('tr[data-lv-grid-row="summe"]').length).toBe(1);
    // the root carries its surface as attributes and custom properties
    const root = document.querySelector('[data-lv-grid]') as HTMLElement;
    expect(root.getAttribute('data-lv-grid-row-height')).toBe('20');
    expect(root.style.getPropertyValue('--lv-grid-text')).toBe('13px');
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
    const p = positions().find((x) => !x.manual && x.kind !== 'ausfuehrungsbeschreibung' && !x.manualPrice && x.kind !== 'dokument');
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
    expect(document.querySelector('[data-lv-part="konflikte"] [data-conflict-source]')?.textContent).toBe('fehlt');
    cleanup();
    render(
      <DesignFrame value={BARE}>
        <LvRowDetails grid={grid} positionKey={p.key} />
      </DesignFrame>,
    );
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

  it('the three title views: only the Titel, one by one, the whole LV — remembered', () => {
    const grid = draw();
    const all = grid.table.rows().length;
    fireEvent.click(screen.getByRole('button', { name: 'Nur die Titel' }));
    expect(document.querySelectorAll('tr[data-lv-grid-row="position"]').length).toBe(0);
    expect(document.querySelectorAll('tr[data-lv-grid-row="titel"][data-closed]').length).toBe(useStore.getState().project?.titles.length);
    expect(screen.getByRole('button', { name: 'Nur die Titel' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Titel einzeln öffnen' }));
    const toggles = [...document.querySelectorAll('[data-lv-grid-toggle]')] as HTMLElement[];
    expect(toggles.length).toBeGreaterThan(1);
    fireEvent.click(toggles[0] as HTMLElement);
    const firstOpen = document.querySelectorAll('tr[data-lv-grid-row="titel"]:not([data-closed])');
    expect(firstOpen.length).toBe(1);
    const firstTitle = firstOpen[0]?.getAttribute('data-title');
    fireEvent.click([...document.querySelectorAll('[data-lv-grid-toggle]')][1] as HTMLElement);
    const open = document.querySelectorAll('tr[data-lv-grid-row="titel"]:not([data-closed])');
    expect(open.length).toBe(1);
    expect(open[0]?.getAttribute('data-title')).not.toBe(firstTitle);
    fireEvent.click(screen.getByRole('button', { name: 'Ganzes LV offen' }));
    expect(grid.table.rows().length).toBe(all);
    expect(JSON.parse(localStorage.getItem('lvs.grid.frame') ?? '{}').fold).toBe('offen');
    fireEvent.click(screen.getByRole('button', { name: 'Nur die Titel' }));
    cleanup();
    draw();
    expect(document.querySelector('[data-lv-grid]')?.getAttribute('data-lv-grid-fold')).toBe('titel');
    expect(document.querySelectorAll('tr[data-lv-grid-row="position"]').length).toBe(0);
  });

  it('narrow: columns give way in the fixed order, „+ n Spalten“ names them and shows one on purpose', () => {
    const grid = draw(760);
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

  it('row height and text size step and are remembered under lvs.grid.frame', () => {
    draw();
    fireEvent.click(screen.getByRole('button', { name: 'Zeilenhöhe größer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Schrift größer' }));
    const root = document.querySelector('[data-lv-grid]') as HTMLElement;
    expect(root.getAttribute('data-lv-grid-row-height')).toBe('22');
    expect(root.getAttribute('data-lv-grid-text-size')).toBe('14');
    expect(root.style.getPropertyValue('--lv-grid-row')).toBe('22px');
    expect(JSON.parse(localStorage.getItem('lvs.grid.frame') ?? '{}')).toMatchObject({ rowHeight: 22, textSize: 14 });
    cleanup();
    draw();
    expect(document.querySelector('[data-lv-grid]')?.getAttribute('data-lv-grid-row-height')).toBe('22');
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
    for (const part of ['werte', 'rechenweg', 'quelle', 'verlauf']) expect(document.querySelector(`[data-lv-part="${part}"]`)).not.toBeNull();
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
    // The title rows' notes „n ohne Menge“ carry their mark, so the skin can draw them red as well.
    expect(document.querySelector('tr[data-lv-grid-row="titel"] [data-lv-grid-gaps]')?.textContent).toMatch(/ohne (Menge|Preis)/);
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

  it('„Eigenschaften“ shows the row’s Kurztext and Langtext first, read only', () => {
    const p = positions().find((x) => longTextOf(x).length > 0) ?? (positions()[0] as Position);
    const grid = lvGrid({ id: 'frame', words: DASH, hint: () => undefined });
    render(
      <DesignFrame value={BARE}>
        <LvRowDetails grid={grid} positionKey={p.key} />
      </DesignFrame>,
    );
    const parts = [...document.querySelectorAll('[data-lv-part]')].map((s) => s.getAttribute('data-lv-part'));
    expect(parts[0]).toBe('text');
    const text = document.querySelector('[data-lv-part="text"]') as HTMLElement;
    expect(text.querySelector('[data-lv-part-text="short"]')?.textContent).toBe(shortTextOf(p));
    expect(text.querySelector('[data-lv-part-text="long"]')?.textContent).toBe(longTextOf(p) || '—');
    expect(text.querySelector('input, textarea')).toBeNull();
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
    fireEvent.click(screen.getByRole('button', { name: '2 entfallene entfernen' }));
    const question = document.querySelector('[data-lv-grid-gone-question]') as HTMLElement;
    expect(question.textContent).toContain('2 entfallene Positionen entfernen?');
    fireEvent.click(within(question).getByRole('button', { name: 'Abbrechen' }));
    expect(useStore.getState().project?.positions.some((x) => x.key === a.key)).toBe(true);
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
      const row = document.querySelector('tr[data-lv-grid-row="position"]') as HTMLElement;
      expect(row.getAttribute('data-lv-grid-depth')).toBe('2');
      const oz = row.querySelector('td[data-lv-grid-cell="oz"] [data-lv-grid-kind-sign] + span, td[data-lv-grid-cell="oz"] > span:last-child') as HTMLElement;
      expect(oz.textContent).toMatch(/^[0-9.]+$/);
      // the title's OZ is not set right like a figure
      expect(title.querySelector('td[data-lv-grid-cell="oz"]')?.hasAttribute('data-n')).toBe(false);
    }
  });

  it('„Untertitel“ in a Titel with positions: preview first; „verwerfen“ leaves LV and mask; „übernehmen“ writes once; one undo step', () => {
    const grid = draw();
    const title = firstTitleWithPositions();
    const before = useStore.getState().project;
    const mask = useStore.getState().lvOptions.mask;
    const first = positions().find((p) => p.title === title) as Position;
    fireEvent.mouseDown(cellOf(first.key, 'short'));
    fireEvent.click(screen.getByRole('button', { name: 'Untertitel' }));
    const preview = document.querySelector('[data-lv-grid-preview]') as HTMLElement;
    expect(preview).not.toBeNull();
    expect(within(preview).getByRole('columnheader', { name: 'OZ neu' })).toBeTruthy();
    expect(preview.querySelectorAll('tr[data-changed]').length).toBeGreaterThan(1);
    expect(preview.textContent).toContain('Untertitel-Ebene');
    // nothing written yet
    expect(useStore.getState().project).toBe(before);
    fireEvent.click(within(preview).getByRole('button', { name: 'verwerfen' }));
    expect(document.querySelector('[data-lv-grid-preview]')).toBeNull();
    expect(useStore.getState().project).toBe(before);
    expect(useStore.getState().lvOptions.mask).toEqual(mask);
    // again, through the context menu of a title row, and taken
    fireEvent.contextMenu(titleRow(title) as HTMLElement, { clientX: 40, clientY: 40 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Untertitel' }));
    fireEvent.click(screen.getByRole('button', { name: 'übernehmen' }));
    expect(titleRow(`${title}.01`)?.getAttribute('data-lv-grid-depth')).toBe('2');
    expect(rowOf(first.key).getAttribute('data-lv-grid-depth')).toBe('3');
    expect(byKey(first.key).oz).toContain(`.${title}.01.`);
    expect(useStore.getState().project?.history.undo.length).toBe((before?.history.undo.length ?? 0) + 1);
    expect(hints.at(-1)).toContain('Untertitel');
    // one undo step brings titles, OZ and the mask back
    act(() => {
      useStore.getState().undoLv();
    });
    expect(useStore.getState().project?.titles).toEqual(before?.titles);
    expect(byKey(first.key).oz).toBe(first.oz);
    expect(useStore.getState().lvOptions.mask).toEqual(mask);
    expect(grid.outline().pending).toBeNull();
  });

  it('„Titel danach“ at the last Titel changes no OZ: written at once, the new title stands empty in the grid', () => {
    draw();
    const titles = useStore.getState().project?.titles ?? [];
    const last = titles.filter((t) => !t.key.includes('.') && positions().some((p) => p.title === t.key)).at(-1)?.key as string;
    const lastOfAll = titles.filter((t) => !t.key.includes('.')).at(-1)?.key;
    expect(last).toBe(lastOfAll);
    const inLast = positions().find((p) => p.title === last) as Position;
    fireEvent.mouseDown(cellOf(inLast.key, 'short'));
    fireEvent.click(screen.getByRole('button', { name: 'Titel danach' }));
    expect(document.querySelector('[data-lv-grid-preview]')).toBeNull();
    const added = (useStore.getState().project?.titles ?? []).find((t) => !titles.some((x) => x.key === t.key));
    expect(added?.name).toBe('Neuer Titel');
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
    const sign = document.querySelector('tr[data-lv-grid-row="position"] [data-lv-grid-kind-sign]') as HTMLElement;
    expect(sign.getAttribute('aria-label')).toBeTruthy();
    // Tabelle keeps its sum row; a normal position has no sign there (only Bedarf, Alternative, Zulage … do)
    fireEvent.click(screen.getByRole('button', { name: 'Tabelle' }));
    expect(document.querySelector('tr[data-lv-grid-row="summe"]')).not.toBeNull();
    expect(document.querySelector('[data-lv-grid-kind-sign]')).toBeNull();
  });

  it('the icon „Gliederung“ in the bar opens „Gliederung und Nummerierung“ at the icon; without the words there is none', () => {
    draw();
    const bar = document.querySelector('[data-lv-grid-bar]') as HTMLElement;
    const icon = within(bar).getByRole('button', { name: 'Gliederung' });
    expect(icon.getAttribute('title')).toContain('Gliederung');
    fireEvent.click(icon);
    const panel = screen.getByRole('dialog', { name: 'Gliederung und Nummerierung' });
    expect(panel.querySelector('[data-gliederung]')).not.toBeNull();
    fireEvent.click(within(panel).getByRole('button', { name: 'Schließen' }));
    expect(screen.queryByRole('dialog', { name: 'Gliederung und Nummerierung' })).toBeNull();
    cleanup();
    const { outline: _o, tree: _t, ...plain } = LV_GRID_WORDS_DE;
    const grid = lvGrid({ id: 'plain', words: plain, hint: () => undefined });
    render(
      <DesignFrame value={BARE}>
        <LvGrid grid={grid} />
      </DesignFrame>,
    );
    expect(document.querySelector('[data-lv-grid-outline-button]')).toBeNull();
    expect(document.querySelector('[data-lv-grid-insert]')).toBeNull();
  });
});

describe('the CSS of the Excel look (apps/frame/src/lv-grid.css)', () => {
  const css = readFileSync(fileURLToPath(new NodeURL('../../frame/src/lv-grid.css', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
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
  it('takes its colours from custom properties the skin sets; a fixed colour is only a fallback', () => {
    for (const m of css.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
      const before = css.slice(Math.max(0, (m.index ?? 0) - 40), m.index);
      expect(before, m[0]).toMatch(/var\(--[a-z-]+, $/);
    }
    for (const name of ['--ink', '--line', '--head', '--mark']) expect(css).toContain(`var(${name},`);
  });
});

function cellIndex(k: string): number {
  return [...document.querySelectorAll('thead th')].findIndex((th) => th.getAttribute('data-lv-grid-col') === k);
}
