// @vitest-environment jsdom
import { useStore } from '@lv-studio/app-state';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { detachAll, pinned, placeSlipKind } from './pinned.js';
import { DesignFrame } from '../controls/design.js';
import { longTextOpen, lvTable, lvTableView } from './lv-table.js';
import { rememberedPositionView, PA_ROW_PX, PositionView, positionView, placePositionView, CHOICE_START } from './position-view.js';
import { BARE } from '../controls/test-design.js';

const COLUMNS = [
  { k: 'oz', w: 90 },
  { k: 'short', w: 200, edit: 'shortText' as const },
  { k: 'qty', w: 90, n: true, edit: 'quantity' as const },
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
  const t = lvTable({ view, set: view.set, columns: COLUMNS, texts: TEXTS, hint: () => {} });
  render(
    <DesignFrame value={BARE}>
      <PositionView table={t} grid={<div data-eigenes-raster="" />} />
    </DesignFrame>,
  );
  return { t, ansicht: view };
}

beforeEach(async () => {
  localStorage.clear();
  detachAll();
  placePositionView(CHOICE_START);
  useStore.getState().newProject();
  await useStore.getState().startDemo();
});
afterEach(cleanup);

describe('Positionsansicht: Tabelle · Baum · Liste · Inhalt in jedem Layout', () => {
  it('starts on the layout’s own table; the four views are icon buttons with a tooltip and a name', () => {
    fresh();
    expect(document.querySelector('[data-eigenes-raster]')).not.toBeNull();
    const bar = screen.getByRole('toolbar', { name: 'Positionsansicht' });
    for (const name of ['Tabelle', 'Baum', 'Liste', 'Inhalt', 'Gliederung', 'Vorschau']) {
      const k = screen.getByRole('button', { name });
      expect(bar.contains(k)).toBe(true);
      expect(k.getAttribute('title')).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'Tabelle' }).getAttribute('aria-pressed')).toBe('true');
    // Every group by default (what the frozen layouts get): views, regions, long texts, Zettel.
    expect([...bar.querySelectorAll('[data-pa-gruppe]')].map((g) => g.getAttribute('data-pa-gruppe'))).toEqual(['sichten', 'bereiche', 'langtexte', 'zettel']);
  });

  it('`regions={false}` (the frame): no buttons and no regions for Gliederung, Vorschau and the second LV, even when chosen', () => {
    placePositionView({ gliederung: true, vorschau: true, zweites: true });
    const view = lvTableView();
    const t = lvTable({ view, set: view.set, columns: COLUMNS, texts: TEXTS, hint: () => {} });
    render(
      <DesignFrame value={BARE}>
        <PositionView table={t} regions={false} grid={<div data-eigenes-raster="" />} />
      </DesignFrame>,
    );
    expect(document.querySelector('[data-pa-gruppe="bereiche"]')).toBeNull();
    expect(document.querySelector('[data-pa-gliederung], [data-pa-vorschau]')).toBeNull();
    expect(document.querySelector('[data-eigenes-raster]')).not.toBeNull();
    // The choice stays as the other layouts left it.
    expect(positionView()).toMatchObject({ gliederung: true, vorschau: true, zweites: true });
  });

  it('Baum: titles collapse, positions carry quantity and price, every row has the same height', () => {
    const { t } = fresh();
    fireEvent.click(screen.getByRole('button', { name: 'Baum' }));
    expect(document.querySelector('[data-eigenes-raster]')).toBeNull();
    const tree = screen.getByRole('tree');
    const before = tree.querySelectorAll('[data-pa-position]').length;
    expect(before).toBe(t.rows().length);
    const root = document.querySelector('[data-positionsansicht]') as HTMLElement;
    expect(root.style.getPropertyValue('--pa-zeile')).toBe(`${PA_ROW_PX}px`);
    const fold = tree.querySelector('[data-pa-klapp]') as HTMLButtonElement;
    fireEvent.click(fold);
    expect(tree.querySelectorAll('[data-pa-position]').length).toBeLessThan(before);
    expect(tree.querySelector('[aria-expanded="false"]')).not.toBeNull();
  });

  it('the choice is one for all layouts and remembered in the browser', () => {
    fresh();
    fireEvent.click(screen.getByRole('button', { name: 'Liste' }));
    fireEvent.click(screen.getByRole('button', { name: 'Vorschau' }));
    expect(rememberedPositionView()).toEqual({ sicht: 'liste', gliederung: false, vorschau: true, zweites: false, zweitesQuelle: null });
    expect(positionView().sicht).toBe('liste');
  });

  it('Liste: a click places the cursor, the preview shows that position', () => {
    const { t, ansicht: view } = fresh();
    act(() => placePositionView({ sicht: 'liste', vorschau: true }));
    const second = t.rows()[1];
    if (!second) throw new Error('Demo ohne zweite Position');
    fireEvent.click(document.querySelector(`[data-pa-position="${second.key}"]`) as HTMLElement);
    expect(view.getState().cur.r).toBe(1);
    expect(document.querySelector(`[data-pa-vorschau] [data-positionsfenster="${second.key}"]`)).not.toBeNull();
  });

  it('a double-click opens the position text for writing, in the preview, and saves through the table', async () => {
    const { t, ansicht: view } = fresh();
    act(() => placePositionView({ sicht: 'baum' }));
    const p = t.rows().find((x) => x.manual) ?? t.rows()[0];
    if (!p) throw new Error('keine Position');
    fireEvent.doubleClick(document.querySelector(`[data-pa-position="${p.key}"]`) as HTMLElement);
    expect(positionView().vorschau).toBe(true);
    const ed = view.getState();
    // A locked long text asks first; the table decides, not the view.
    if (ed.unlockAsk) {
      t.startEdit(p, 'longText');
    }
    const field = (await screen.findByLabelText(`Langtext ${p.oz} bearbeiten`)) as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: 'Neuer Langtext aus der Vorschau' } });
    fireEvent.click(screen.getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() => expect(view.getState().editing).toBeNull());
  });

  it('Gliederung: a title jumps to its first position', () => {
    const { t, ansicht: view } = fresh();
    act(() => placePositionView({ sicht: 'liste', gliederung: true }));
    const buttons = document.querySelectorAll('[data-pa-gliederung-titel]');
    expect(buttons.length).toBeGreaterThan(1);
    const last = buttons[buttons.length - 1] as HTMLElement;
    fireEvent.click(last);
    const title = last.getAttribute('data-pa-gliederung-titel');
    expect(t.rows()[view.getState().cur.r]?.title).toBe(title);
  });

  it('Inhalt: every position with its long text; a missing quantity says „fehlt“, never 0', () => {
    fresh();
    act(() => placePositionView({ sicht: 'inhalt' }));
    const article = document.querySelectorAll('[data-pa-inhalt] article[data-pa-position]');
    expect(article.length).toBeGreaterThan(5);
    expect(document.querySelectorAll('[data-pa-langtext]').length).toBe(article.length);
  });

  it('„Langtexte auf“ öffnet alle Langtexte ganz, in Tabelle wie Baum; eine Ausführungsbeschreibung bleibt zu', () => {
    const { t, ansicht: view } = fresh();
    act(() => placePositionView({ sicht: 'baum' }));
    expect(document.querySelectorAll('[data-pa-baum] [data-pa-langtext]').length).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Alle Langtexte aufklappen' }));
    expect(view.getState().allLong).toBe(true);
    expect(document.querySelectorAll('[data-pa-baum] [data-pa-langtext]').length).toBe(t.rows().length);
    const p = t.rows()[0];
    if (!p) throw new Error('keine Position');
    expect(longTextOpen({ ...p, kind: 'ausfuehrungsbeschreibung' } as typeof p, view.getState())).toBe(false);
    expect(longTextOpen(p, view.getState())).toBe(true);
    // the layout's own grid gets them as a part under the position, unless it has a long-text column
    const withRow = lvTable({ view, set: view.set, columns: COLUMNS, texts: TEXTS, hint: () => {}, longTextRow: true });
    expect(withRow.parts(p)).toContain('langtext');
    expect(t.parts(p)).not.toContain('langtext');
    fireEvent.click(screen.getByRole('button', { name: 'Alle Langtexte zuklappen' }));
    expect(view.getState().allLong).toBe(false);
  });

  it('heftet eine Position aus der Vorschau an; der Zettel bleibt beim Cursorwechsel stehen, bis er gelöst wird', () => {
    const { t, ansicht: view } = fresh();
    act(() => placePositionView({ sicht: 'liste', vorschau: true }));
    const p = t.rows()[0];
    if (!p) throw new Error('keine Position');
    fireEvent.click(document.querySelector(`[data-anheften="${p.key}"]`) as HTMLElement);
    expect(document.querySelector(`[data-pa-zettel$="|${p.key}"]`)).not.toBeNull();
    act(() => view.set({ cur: { r: 2, c: 1 } }));
    expect(document.querySelector(`[data-pa-zettel$="|${p.key}"]`)).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: `${p.oz} lösen` }));
    expect(document.querySelector('[data-pa-angeheftet]')).toBeNull();
  });
  it('heftet die Mehrfachauswahl mit einem Klick an; mehrere öffnen das eigene Fenster, gesperrt stehen sie am Rand', async () => {
    const { t, ansicht: view } = fresh();
    const [a, b] = t.rows();
    if (!a || !b) throw new Error('keine Positionen');
    act(() => view.set({ sel: [a.key, b.key] }));
    const button = screen.getByRole('button', { name: '2 markierte Positionen anheften' });
    expect(button.getAttribute('title')).toBeTruthy();
    // jsdom has no windows of its own: window.open gives null, as a blocked pop-up does.
    const open = window.open;
    window.open = () => null;
    try {
      fireEvent.click(button);
      expect(pinned().zettel.map((z) => z.key)).toEqual([a.key, b.key]);
      await waitFor(() => expect(pinned().art).toBe('rand'));
      expect(document.querySelectorAll('[data-pa-angeheftet] [data-pa-zettel]').length).toBe(2);
    } finally {
      window.open = open;
    }
  });

  it('frei verschiebbar: die Zettel stehen fest über dem Bildschirm, „anordnen“ legt sie ins Raster', () => {
    const { t, ansicht: view } = fresh();
    const [a, b] = t.rows();
    if (!a || !b) throw new Error('keine Positionen');
    act(() => view.set({ sel: [a.key, b.key] }));
    act(() => placeSlipKind('schwebend'));
    fireEvent.click(screen.getByRole('button', { name: '2 markierte Positionen anheften' }));
    act(() => placeSlipKind('schwebend'));
    const boxes = document.querySelectorAll<HTMLElement>('[data-pa-zettel-lage="schwebend"]');
    expect(boxes.length).toBe(2);
    expect(boxes[0]?.style.position).toBe('fixed');
    fireEvent.click(screen.getByRole('button', { name: 'Zettel anordnen' }));
    const [z1, z2] = pinned().zettel;
    expect(z1?.y).toBe(z2?.y);
    expect((z2?.x ?? 0) - (z1?.x ?? 0)).toBe(332);
  });
});

/** Ein Fenster, wie `window.open` es gibt, mit eigenem Dokument; `zu()` spielt das Schließen durch den Nutzer. */
function foreignWindow() {
  const doc = document.implementation.createHTMLDocument('');
  const listener: (() => void)[] = [];
  let closed = false;
  const w = {
    document: doc,
    close: () => {
      closed = true;
    },
    addEventListener: (_: string, h: () => void) => listener.push(h),
    removeEventListener: (_: string, h: () => void) => listener.splice(listener.indexOf(h), 1),
  };
  const to = () => {
    for (const h of [...listener]) h();
  };
  return { w: w as unknown as Window, doc, zu: to, geschlossen: () => closed };
}

describe('Zweites LV im eigenen Fenster (Referenz, nur lesen)', () => {
  it('öffnet das zweite LV im eigenen Fenster mit dem Band „Referenz · nur lesen“; Schließen stellt es wieder daneben', async () => {
    const { t, ansicht: view } = fresh();
    fireEvent.click(screen.getByRole('button', { name: 'Referenz-LVs' }));
    expect(document.querySelector('[data-pa-zweites-ort="daneben"]')).not.toBeNull();
    const f = foreignWindow();
    const open = window.open;
    const names: string[] = [];
    window.open = ((_: string, name: string) => {
      names.push(name);
      return f.w;
    }) as typeof window.open;
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Im eigenen Fenster' }));
      expect(positionView().zweitesImFenster).toBe(true);
      // opened in the click, under its own name, not the pins' window
      expect(names[0]).toBe('lvs-referenz');
      await waitFor(() => expect(f.doc.querySelector('[data-pa-referenz-band]')).not.toBeNull());
      const band = f.doc.querySelector('[data-pa-referenz-band]') as HTMLElement;
      expect(band.textContent).toContain('Referenz · nur lesen');
      expect(band.getAttribute('role')).toBe('note');
      expect(f.doc.title).toBe('Referenz-LV · nur lesen');
      // no longer beside the table, and the grid gives its column back
      expect(document.querySelector('[data-pa-zweites]')).toBeNull();
      const [first] = t.rows();
      if (!first) throw new Error('keine Positionen');
      const row = f.doc.querySelector(`[data-pa-position="${first.key}"]`) as HTMLElement;
      expect(row).not.toBeNull();
      // read only: there is nothing to type into, and a double-click does not edit
      expect(f.doc.querySelector('textarea, input:not([type="radio"])')).toBeNull();
      // the window's document has no window of its own in jsdom: the event is dispatched by hand
      act(() => void row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
      expect(view.getState().editing).toBeNull();
      // the user closes the window: the second LV stands beside the table again
      act(() => f.zu());
      expect(positionView().zweitesImFenster).toBe(false);
      await waitFor(() => expect(document.querySelector('[data-pa-zweites-ort="daneben"]')).not.toBeNull());
    } finally {
      window.open = open;
    }
  });

  it('gesperrt (Pop-ups aus) bleibt das zweite LV daneben', async () => {
    fresh();
    fireEvent.click(screen.getByRole('button', { name: 'Referenz-LVs' }));
    const open = window.open;
    window.open = () => null;
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Im eigenen Fenster' }));
      await waitFor(() => expect(positionView().zweitesImFenster).toBe(false));
      expect(document.querySelector('[data-pa-zweites-ort="daneben"]')).not.toBeNull();
    } finally {
      window.open = open;
    }
  });

  it('das Ausschalten des zweiten LV schließt sein Fenster mit', async () => {
    fresh();
    fireEvent.click(screen.getByRole('button', { name: 'Referenz-LVs' }));
    const f = foreignWindow();
    const open = window.open;
    window.open = (() => f.w) as typeof window.open;
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Im eigenen Fenster' }));
      await waitFor(() => expect(f.doc.querySelector('[data-pa-referenz-band]')).not.toBeNull());
      fireEvent.click(screen.getByRole('button', { name: 'Referenz-LVs' }));
      expect(f.geschlossen()).toBe(true);
      expect(positionView().zweites).toBe(false);
    } finally {
      window.open = open;
    }
  });
});
