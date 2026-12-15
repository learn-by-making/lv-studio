// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXAMPLE_PDF_NAME, EXAMPLE_SET_NAME } from '../../../packages/plaene/src/example-plan/example.js';
import { EXAMPLE_PAGES_PDF_NAME } from '../../../packages/plaene/src/example-plan/pages-example.js';
import { floorPlanPdf } from '../../../packages/plaene/src/test-data/floor-plan.js';
import { memoryTipStorage, replaceSharedTips, TipStore } from '../../gemeinsam/src/controls/tips.js';
import { memoryChestStorage, ToolChestStore } from '../../gemeinsam/src/pages/plan/toolbox-store.js';
import { App } from './App.js';

// pdf.js only draws the picture; the vector model the viewer marks on is the real one.
vi.mock('../../gemeinsam/src/pdf-display.js', () => ({
  openPdf: async () => ({
    numPages: 1,
    getPage: async () => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 1190.55 * scale, height: 841.89 * scale }),
      render: () => ({ promise: Promise.resolve(), cancel: () => undefined }),
    }),
  }),
}));

// every test starts from its own first open of the tips, never from what another test or the browser kept
// The frame keeps its arrangement in this browser: a window one test opened must not stand open in the next.
beforeEach(() => localStorage.clear());
beforeEach(() => replaceSharedTips(new TipStore(memoryTipStorage())));
afterEach(cleanup);
afterEach(() => replaceSharedTips(null));

const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });

/**
 * A wait on real PDF work (the vector model of the test plan read, the example plan written and its markings loaded)
 * gets 30 s: testing-library's default of 1 s holds alone, not under the full parallel run.
 */
const T_OUT = { timeout: 30000 };

/** Drop a PDF on the tool, as a user drags it from the file manager. */
async function dropPdf(name = 'Lindenhof_Grundriss_EG.pdf') {
  const bytes = floorPlanPdf();
  const file = new File([new Uint8Array(bytes)], name, { type: 'application/pdf' });
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
  fireEvent.drop(document.body, { dataTransfer: { files: [file] } });
  await waitFor(() => expect(document.querySelector(`[data-plan-workspace="${name}"]`)).toBeTruthy(), T_OUT);
  await settle();
}

/** A beforeunload as the browser sends it; true when the page asks before closing. */
const asksBeforeClosing = () => {
  const e = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};

describe('eigenständiges PDF-Werkzeug', () => {
  afterEach(() => vi.restoreAllMocks());

  it('startet im Rahmen von LV-Studio und bittet um eine PDF-Datei', () => {
    render(<App />);
    expect(document.querySelector('[data-frame-name]')?.textContent).toBe('PDF-Werkzeug');
    expect(document.querySelector('[data-dock-frame]')).toBeTruthy();
    expect(document.querySelector('[data-dock-middle-head] [data-window-subject]')?.textContent).toBe('PDF-Werkzeug');
    const leer = document.querySelector('[data-pw-leer]') as HTMLElement;
    expect(within(leer).getByRole('button', { name: 'PDF öffnen …' })).toBeTruthy();
    // one line on the surface; how a file comes in is the button's tip (PF)
    expect(leer.querySelector('p')?.textContent).toBe('Noch kein PDF geöffnet.');
    expect(within(leer).getByRole('button', { name: 'PDF öffnen …' }).getAttribute('title')).toMatch(/^Eine PDF-Datei hierher ziehen oder öffnen/);
    expect(leer.textContent).not.toContain('nichts verlässt den Rechner');
    expect(within(leer).getByRole('button', { name: 'Beispiel öffnen' })).toBeTruthy();
    expect(within(leer).getByRole('button', { name: 'Beispiel mit Seiten' })).toBeTruthy();
    // „+“ behind the tabs opens one too
    expect(document.querySelector('[data-tool-tab-add]')?.getAttribute('aria-label')).toBe('PDF öffnen …');
  });

  it('zeigt unter „Info“ Lizenz und den Hinweis nach § 7 AGPL (0065)', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Info' }));
    const ueber = document.querySelector('[data-ueber]') as HTMLElement;
    expect(within(ueber).getByText('Beruht auf LV-Studio von learnbymaking (learnbymaking.com)')).toBeTruthy();
    expect(within(ueber).getByText(/AGPL-3\.0-or-later/)).toBeTruthy();
    expect(within(ueber).getByText('© 2026 die Mitwirkenden von learnbymaking.com')).toBeTruthy();
  });

  it('nimmt keine andere Datei als PDF', async () => {
    render(<App />);
    fireEvent.drop(document.body, { dataTransfer: { files: [new File(['x'], 'Raumliste_Lindenhof.csv')] } });
    expect(await screen.findByText('Raumliste_Lindenhof.csv ist weder eine PDF-Datei noch eine Markierungsdatei.')).toBeTruthy();
    expect(document.querySelector('[data-plan-workspace]')).toBeNull();
  });

  it('öffnet ein PDF als Tab, mit Seiten, Eigenschaften, Gliederung und Markierungen; die Statuszeile sagt Datei und Seite', async () => {
    // a wide screen: the side windows stand beside the middle (below 1100 px they lie over it, one at a time)
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1440);
    render(<App />);
    await dropPdf();
    expect(document.querySelector('[data-plan-workspace="Lindenhof_Grundriss_EG.pdf"]')).toBeTruthy();
    const tab = screen.getByRole('tab', { name: /Lindenhof_Grundriss_EG\.pdf/ });
    expect(tab.getAttribute('aria-selected')).toBe('true');
    const status = document.querySelector('[data-status-line]') as HTMLElement;
    await waitFor(() => expect(status.textContent).toContain('Lindenhof_Grundriss_EG.pdf · Seite 1 / 1'));
    // the head still names the kind of view, never the document
    expect(document.querySelector('[data-dock-middle-head] [data-window-subject]')?.textContent).toBe('PDF-Werkzeug');
    // the windows of the design: Seiten left, Eigenschaften and Gliederung („Ebenen“) right, Markierungen below
    expect(document.querySelector('[data-plan-pages]')).toBeTruthy();
    expect(document.querySelector('[data-plan-properties="dokument"]')).toBeTruthy();
    expect(document.querySelector('[data-plan-layers]')).toBeTruthy();
    expect(document.querySelector('[data-plan-markings]')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Lesezeichen' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ablage' })).toBeTruthy();
    // nothing marked yet: closing the tab loses nothing, so it does not ask
    expect(asksBeforeClosing()).toBe(false);
  });

  it('„Beispiel öffnen“ öffnet den Beispielplan mit seinen Markierungen und legt den Werkzeugsatz einmal in den Werkzeugkasten', async () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1440);
    const chest = new ToolChestStore(memoryChestStorage());
    render(<App chest={chest} />);
    const leer = document.querySelector('[data-pw-leer]') as HTMLElement;
    fireEvent.click(within(leer).getByRole('button', { name: 'Beispiel öffnen' }));
    await waitFor(() => expect(document.querySelector(`[data-plan-workspace="${EXAMPLE_PDF_NAME}"]`)).toBeTruthy(), T_OUT);
    await settle();
    expect(screen.getByRole('tab', { name: new RegExp(EXAMPLE_PDF_NAME.replace('.', '\\.')) }).getAttribute('aria-selected')).toBe('true');
    // the markings are loaded: the list has the example's 13 rows, the 1:20 detail's among them; loaded counts as saved
    await waitFor(() => expect(document.querySelectorAll('[data-plan-markings] [data-plan-row]')).toHaveLength(13), T_OUT);
    expect(document.querySelector('[data-plan-markings]')?.textContent).toContain('Sauberlaufmatte');
    expect(asksBeforeClosing()).toBe(false);
    // the Werkzeugkasten has the set with its two tools
    expect(chest.get().chest.saetze.map((s) => [s.name, s.werkzeuge.map((w) => w.name)])).toEqual([[EXAMPLE_SET_NAME, ['Linoleum', 'Wandanstrich']]]);
    fireEvent.click(within(document.querySelector('[data-rail="right"]') as HTMLElement).getByRole('button', { name: /Werkzeugkasten/ }));
    await settle();
    const select = document.querySelector('[data-plan-tool-set]') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual([EXAMPLE_SET_NAME]);
    expect(document.querySelectorAll('[data-plan-tool-item]')).toHaveLength(2);
    // a second time, from the menu: a second tab, the set not twice
    act(() => void fireEvent.click(document.querySelector('[data-frame-menu] > button') as HTMLElement));
    fireEvent.click(document.querySelector('[data-frame-menu-item="beispiel"]') as HTMLElement);
    await waitFor(() => expect(screen.getAllByRole('tab')).toHaveLength(2), T_OUT);
    expect(chest.get().chest.saetze.filter((s) => s.name === EXAMPLE_SET_NAME)).toHaveLength(1);
    expect(await screen.findByText(/war schon im Werkzeugkasten/, undefined, T_OUT)).toBeTruthy();
  });

  it('„Beispiel mit Seiten“ öffnet einen Plansatz mit sieben Seiten, ohne Markierungen und ohne Werkzeugsatz (PF)', async () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1440);
    const chest = new ToolChestStore(memoryChestStorage());
    render(<App chest={chest} />);
    fireEvent.click(within(document.querySelector('[data-pw-leer]') as HTMLElement).getByRole('button', { name: 'Beispiel mit Seiten' }));
    await waitFor(() => expect(document.querySelector(`[data-plan-workspace="${EXAMPLE_PAGES_PDF_NAME}"]`)).toBeTruthy(), T_OUT);
    await settle();
    expect(screen.getByRole('tab', { name: new RegExp(EXAMPLE_PAGES_PDF_NAME.replace('.', '\\.')) }).getAttribute('aria-selected')).toBe('true');
    expect(document.querySelectorAll('[data-plan-markings] [data-plan-row]')).toHaveLength(0);
    expect(chest.get().chest.saetze).toHaveLength(0);
    // in the menu too: a second tab
    act(() => void fireEvent.click(document.querySelector('[data-frame-menu] > button') as HTMLElement));
    fireEvent.click(document.querySelector('[data-frame-menu-item="beispiel-seiten"]') as HTMLElement);
    await waitFor(() => expect(screen.getAllByRole('tab')).toHaveLength(2), T_OUT);
  });

  it('Ablage ist in Vorbereitung: ein Wort, der Satz als Tipp (PF)', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Ablage' }));
    const ablage = (await screen.findByText(/in Vorbereitung/)).closest('[data-pw-ablage]') as HTMLElement;
    expect(ablage.textContent).toBe('in Vorbereitung');
    expect(ablage.querySelector('[data-plan-explain]')?.getAttribute('aria-description')).toContain('Die Ablage (ein verknüpfter Ordner mit seinen PDFs) ist in Vorbereitung');
  });

  // the release switch of „Schwärzen“ (`release.ts` of plaene) is off in this edition: the maintainer decides
  it('Schwärzen ist in Vorbereitung: im Streifen sichtbar, nicht wählbar, mit Grund; kein Fenster, kein Menüeintrag dafür', async () => {
    render(<App />);
    await dropPdf();
    fireEvent.click(document.querySelector('[data-plan-mode="markieren"]') as HTMLElement);
    const tool = document.querySelector('[data-plan-tool="schwaerzen"]') as HTMLElement;
    expect(tool.getAttribute('aria-disabled')).toBe('true');
    expect(tool.getAttribute('aria-description')).toBe('Schwärzen ist in Vorbereitung.');
    expect(tool.getAttribute('title')).toBe('Schwärzen: Schwärzen ist in Vorbereitung.');
    fireEvent.click(tool);
    await settle();
    expect(tool.getAttribute('aria-pressed')).toBe('false');
    expect(document.querySelector('[data-plan-redact]')).toBeNull();
    // the menu ☰ offers nothing of it
    fireEvent.click(screen.getByRole('button', { name: /Menü/ }));
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent ?? '').filter((t) => /schwärz/i.test(t))).toEqual([]);
  });

  it('fragt nur bei Ungespeichertem; Strg+Z nimmt zurück, Strg+S speichert die Markierungsdatei; jedes PDF behält seine eigenen', async () => {
    const saved: string[] = [];
    const createObjectURL = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL, revokeObjectURL: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    render(<App />);
    await dropPdf();
    fireEvent.click(document.querySelector('[data-plan-mode="markieren"]') as HTMLElement);
    fireEvent.click(document.querySelector('[data-plan-tool="text"]') as HTMLElement);
    // the page's vector model is read asynchronously; a click before it is there sets nothing
    await waitFor(() => {
      fireEvent.click(document.querySelector('[data-plan-canvas]') as HTMLElement, { clientX: 100, clientY: 100 });
      expect(document.querySelectorAll('[data-plan-marking]').length).toBeGreaterThan(0);
    }, T_OUT);
    expect(asksBeforeClosing()).toBe(true);
    const undo = document.querySelector('[data-frame-action="rueckgaengig"]') as HTMLButtonElement;
    expect(undo.disabled).toBe(false);
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(document.querySelectorAll('[data-plan-marking]')).toHaveLength(0);
    fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
    expect(document.querySelectorAll('[data-plan-marking]')).toHaveLength(1);
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    expect(saved).toEqual(['Lindenhof_Grundriss_EG.markierungen.json']);
    expect(asksBeforeClosing()).toBe(false);
    fireEvent.click(document.querySelector('[data-plan-canvas]') as HTMLElement, { clientX: 200, clientY: 200 });
    expect(asksBeforeClosing()).toBe(true);
    // a second PDF is a second tab and begins without marks; the first keeps its own
    await dropPdf('Lindenhof_Grundriss_OG.pdf');
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(document.querySelectorAll('[data-plan-marking]')).toHaveLength(0);
    fireEvent.click(screen.getByRole('tab', { name: /Lindenhof_Grundriss_EG\.pdf/ }));
    await settle();
    expect(document.querySelectorAll('[data-plan-marking]').length).toBe(2);
    // closing the one with unsaved markings asks; no: it stays, yes: it goes
    const ask = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(screen.getByRole('button', { name: 'Lindenhof_Grundriss_EG.pdf schließen' }));
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Lindenhof_Grundriss_EG.pdf schließen' }));
    expect(ask).toHaveBeenCalledTimes(2);
    expect(screen.getAllByRole('tab')).toHaveLength(1);
    expect(asksBeforeClosing()).toBe(false);
  });

  it('Kommentaransicht: „Kommentare“ steht rechts nach „Gliederung“; „Kommentieren“ zeigt das Fenster; eine Notiz ist ein Schritt für Strg+Z', async () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1440);
    localStorage.removeItem('lvs.frame.kuerzel');
    render(<App />);
    const rail = document.querySelector('[data-rail="right"]') as HTMLElement;
    const names = within(rail)
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '');
    const at = (n: string) => names.findIndex((x) => x.startsWith(n));
    expect(at('Kommentare')).toBeGreaterThan(at('Gliederung'));
    expect(at('Kommentare')).toBeLessThan(at('Suche'));
    await dropPdf('Baubeschreibung.pdf');
    expect(document.querySelector('[data-plan-comments]')).toBeNull();
    fireEvent.click(document.querySelector('[data-plan-mode="kommentieren"]') as HTMLElement);
    await settle();
    expect(document.querySelector('[data-window="kommentare"] [data-plan-comments]')).toBeTruthy();
    // no Kürzel set: the window says where it goes, and a note gets none
    expect(document.querySelector('[data-plan-no-initials] [data-plan-explain]')?.getAttribute('aria-description')).toContain('Einstellungen → Benutzerdefiniert');
    fireEvent.click(document.querySelector('[data-plan-tool="notiz"]') as HTMLElement);
    await waitFor(() => {
      fireEvent.click(document.querySelector('[data-plan-canvas]') as HTMLElement, { clientX: 300, clientY: 100 });
      expect(document.querySelectorAll('[data-plan-comment="notiz"]').length).toBeGreaterThan(0);
    }, T_OUT);
    expect(document.querySelector('[data-plan-comment-meta]')?.textContent).toMatch(/^S\. 1 · /);
    expect(document.querySelector('[data-window="kommentare"] [data-plan-comments-count]')?.textContent).toBe('1');
    expect(asksBeforeClosing()).toBe(true);
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(document.querySelectorAll('[data-plan-comment]')).toHaveLength(0);
    // „Kommentieren“ put the list „Markierungen“ away; „Markieren“ brings it and „Eigenschaften“ back
    expect(document.querySelector('[data-plan-markings]')).toBeNull();
    fireEvent.click(document.querySelector('[data-plan-mode="markieren"]') as HTMLElement);
    await settle();
    expect(document.querySelector('[data-plan-markings]')).toBeTruthy();
    expect(document.querySelector('[data-plan-properties]')).toBeTruthy();
    // Einstellungen → Benutzerdefiniert says what carries the Kürzel now
    fireEvent.click(within(rail).getByRole('button', { name: /Einstellungen/ }));
    expect(document.querySelector('[data-frame-settings]')?.textContent).toContain('Stempel, Kommentare und Antworten im PDF-Werkzeug tragen sie');
  });
});

describe('Tipps', () => {
  afterEach(() => vi.restoreAllMocks());

  const box = () => document.querySelector('[data-tip-box]') as HTMLElement | null;
  const tipsSwitch = () => document.querySelector('[data-dock-top] [data-tips-switch]') as HTMLElement;

  /** jsdom lays nothing out: every anchor gets a button's size, the box a box's, so the box can stand beside its anchor. */
  const laidOut = () =>
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const [left, top, width, height] = this.hasAttribute('data-tip-anchor') ? [40, 120, 26, 26] : this.hasAttribute('data-tip-box') ? [0, 0, 240, 90] : [0, 0, 0, 0];
      return { left, top, width, height, x: left, y: top, right: left + width, bottom: top + height, toJSON: () => ({}) } as DOMRect;
    });

  it('erstes Öffnen: Tipps an, die leere Seite zeigt den Starttipp; „Verstanden“ den nächsten; „Keine Tipps mehr zeigen“ schaltet sie aus, auch nach neuem Laden; der Schalter bringt sie zurück', () => {
    const storage = memoryTipStorage();
    replaceSharedTips(new TipStore(storage));
    const first = render(<App />);
    // the switch in the top bar, pressed while tips are on
    expect(tipsSwitch().textContent).toBe('Tipps');
    expect(tipsSwitch().getAttribute('aria-pressed')).toBe('true');
    expect(box()?.getAttribute('data-tip-box')).toBe('pdf.leer');
    expect(within(box() as HTMLElement).getByText('Eine PDF öffnen')).toBeTruthy();
    expect(document.querySelector('[data-pw-leer] [data-tip-anchor="pdf-oeffnen"]')?.textContent).toBe('PDF öffnen …');
    expect(document.querySelector('[data-pw-leer] [data-tip-anchor="beispiel"]')?.textContent).toBe('Beispiel öffnen');
    // „Verstanden“: the next tip of the empty page, then none
    fireEvent.click(box()?.querySelector('[data-tip-understood]') as HTMLElement);
    expect(box()?.getAttribute('data-tip-box')).toBe('pdf.beispiel');
    // „Keine Tipps mehr zeigen“: no box, the switch off
    fireEvent.click(box()?.querySelector('[data-tip-no-more]') as HTMLElement);
    expect(box()).toBeNull();
    expect(tipsSwitch().getAttribute('aria-pressed')).toBe('false');
    // loaded again from the same browser: still off
    first.unmount();
    replaceSharedTips(new TipStore(storage));
    render(<App />);
    expect(box()).toBeNull();
    expect(tipsSwitch().getAttribute('aria-pressed')).toBe('false');
    // the switch turns them on again: every tip again, the first one first
    fireEvent.click(tipsSwitch());
    expect(tipsSwitch().getAttribute('aria-pressed')).toBe('true');
    expect(box()?.getAttribute('data-tip-box')).toBe('pdf.leer');
  });

  it('mit offener PDF: der Modus, die Fenster, ein Werkzeug neben seinem Knopf, ohne bestätigten Maßstab erst der Maßstab', async () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1440);
    render(<App />);
    await dropPdf();
    laidOut();
    const id = () => box()?.getAttribute('data-tip-box');
    expect(id()).toBe('pdf.modus.ansehen');
    // the switch stays in the top bar with a PDF open
    expect(tipsSwitch().getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(box()?.querySelector('[data-tip-understood]') as HTMLElement);
    // the list „Markierungen“ is shown below
    expect(id()).toBe('pdf.ansicht.liste');
    // the Werkzeugkasten opened in the dock: its tip (the part follows the dock)
    fireEvent.click(within(document.querySelector('[data-rail="right"]') as HTMLElement).getByRole('button', { name: /Werkzeugkasten/ }));
    await settle();
    expect(id()).toBe('pdf.werkzeugkasten');
    // a tool: its tip, beside its button in the strip
    fireEvent.click(document.querySelector('[data-plan-mode="markieren"]') as HTMLElement);
    expect(id()).toBe('pdf.modus.markieren');
    fireEvent.click(document.querySelector('[data-plan-tool="legende"]') as HTMLElement);
    await settle();
    expect(id()).toBe('pdf.werkzeug.legende');
    expect(document.querySelector('[data-plan-strip] [data-tip-anchor="werkzeug:legende"]')).toBeTruthy();
    expect(box()?.getAttribute('data-tip-placement')).toBe('rechts');
    // „Messen“ on a page without a confirmed scale: the scale first, pointing at „Maßstab kalibrieren“
    fireEvent.click(document.querySelector('[data-plan-mode="messen"]') as HTMLElement);
    fireEvent.click(document.querySelector('[data-plan-tool="strecke"]') as HTMLElement);
    await settle();
    expect(id()).toBe('pdf.massstab.fehlt');
    expect(document.querySelector('[data-plan-strip] [data-tip-anchor="werkzeug:kalibrieren"]')).toBeTruthy();
    expect(box()?.getAttribute('data-tip-placement')).toBe('rechts');
    fireEvent.click(box()?.querySelector('[data-tip-understood]') as HTMLElement);
    expect(id()).toBe('pdf.werkzeug.strecke');
    // the save action carries the anchor of the marking file's tip
    expect(document.querySelector('[data-frame-action="speichern"]')?.getAttribute('data-tip-anchor')).toBe('markierungen-speichern');
  });
});
