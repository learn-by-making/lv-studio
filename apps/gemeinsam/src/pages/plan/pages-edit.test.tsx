// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { planPdf, sheetsPdf } from '@lv-studio/pdf-aendern/test-support';
import { DesignFrame } from '../../controls/design.js';
import { BARE } from '../../controls/test-design.js';
import { PlanPages, PlanPagesNotice } from './pages.js';
import { PlanDesk, type PlanSession } from './session.js';

/*
 * The window „Seiten“ (PW10) as far as jsdom goes: choosing pages with the mouse and the keys, an action, dragging,
 * deleting with the question, and „Speichern als …“ (the new PDF is written for real by pdf-aendern; pdf.js only
 * stands in for the pictures).
 */

const pdf = vi.hoisted(() => ({
  doc: {
    numPages: 3,
    getPage: async () => ({
      rotate: 0,
      getViewport: ({ scale }: { scale: number }) => ({ width: 1190 * scale, height: 842 * scale }),
      render: () => ({ promise: Promise.resolve(), cancel: () => undefined }),
    }),
    getOutline: async () => [],
  },
}));
vi.mock('../../pdf-display.js', () => ({ openPdf: async () => pdf.doc }));
const handed = vi.hoisted(() => [] as { name: string; content: Uint8Array | string }[]);
vi.mock('../../controls/download.js', () => ({ download: (name: string, content: Uint8Array | string) => handed.push({ name, content }) }));

afterEach(() => {
  cleanup();
  handed.length = 0;
  vi.restoreAllMocks();
});

const one = (sel: string) => document.querySelector(sel) as HTMLElement;
const all = (sel: string) => Array.from(document.querySelectorAll(sel)) as HTMLElement[];
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
const page = (n: number) => one(`[data-plan-page="${n}"]`);
const chosen = () => all('[role="option"][aria-selected="true"]').map((o) => Number(o.getAttribute('data-plan-page')));
const action = (a: string) => fireEvent.click(one(`[data-plan-pages-action="${a}"]`));
const line = () => one('[data-plan-pages-changes]').textContent;
/*
 * „Speichern als …“ writes the new PDF for real (the first import of pdf-aendern and @cantoo/pdf-lib, then the pages and
 * the marking file): testing-library's default 1 s holds alone, not under the full parallel run, so that wait gets 30 s.
 */
const T_OUT = { timeout: 30000 };

/** Three fictional sheets (the bytes of a real PDF of three pages, so writing works), in the window „Seiten“. */
async function open(): Promise<{ desk: PlanDesk; s: PlanSession }> {
  const desk = new PlanDesk();
  const s = desk.open('Plansatz.pdf', sheetsPdf('Plansatz', 3));
  render(
    <DesignFrame value={BARE}>
      <PlanPagesNotice session={s} />
      <PlanPages session={s} />
    </DesignFrame>,
  );
  s.open();
  await waitFor(() => expect(s.get().doc).not.toBeNull(), T_OUT);
  await settle();
  return { desk, s };
}

describe('Seiten bearbeiten im Fenster „Seiten“', () => {
  it('wählen mit Klick, Umschalt- und Strg-Klick, mit Pfeilen, Umschalt+Pfeil und Leertaste; gewählt heißt ✓ und aria-selected', async () => {
    const { s } = await open();
    expect(all('[role="option"]')).toHaveLength(3);
    // the tip „Seiten bearbeiten“ points here, in both hosts (the same part)
    expect(one('[data-tip-anchor="seiten-bearbeiten"] [role="listbox"]')).not.toBeNull();
    fireEvent.click(page(1));
    expect(chosen()).toEqual([1]);
    expect(s.get().page).toBe(1);
    fireEvent.click(page(3), { shiftKey: true });
    expect(chosen()).toEqual([1, 2, 3]);
    fireEvent.click(page(2), { ctrlKey: true });
    expect(chosen()).toEqual([1, 3]);
    expect(page(1).querySelector('[data-plan-page-number]')?.textContent).toBe('✓ 1');
    const list = one('[role="listbox"]');
    // the keys go on from the page clicked last (2)
    fireEvent.keyDown(list, { key: 'ArrowUp' });
    expect(chosen()).toEqual([1]);
    expect(s.get().page).toBe(1);
    fireEvent.keyDown(list, { key: 'ArrowDown', shiftKey: true });
    fireEvent.keyDown(list, { key: 'ArrowDown', shiftKey: true });
    expect(chosen()).toEqual([1, 2, 3]);
    fireEvent.keyDown(list, { key: ' ' });
    expect(chosen()).toEqual([1, 2]);
    expect(list.getAttribute('aria-activedescendant')).toBe(page(3).id);
    expect(one('[data-plan-pages-changes]').textContent).toContain('2 Seiten gewählt');
  });

  it('drehen und verschieben (Alt+Pfeil, Ziehen): die Zeile sagt es in Worten, über dem Plan steht der Hinweis; Rückgängig gilt', async () => {
    const { s } = await open();
    expect(line()).toBe('Seiten wie in der Datei.');
    expect(document.querySelector('[data-plan-pages-notice]')).toBeNull();
    fireEvent.click(page(1));
    action('rechts');
    expect(page(1).querySelector('[data-plan-page-source]')?.textContent).toBe('↻ 90°');
    expect(line()).toContain('1 Seite gedreht; noch nicht gespeichert.');
    // the state in words over the plan, the explanation as its tip (PF)
    expect(one('[data-plan-pages-notice]').textContent).toBe('Arbeitskopie der Seiten: 1 Seite gedreht; noch nicht gespeichert.');
    expect(one('[data-plan-pages-notice] [data-plan-explain]').getAttribute('aria-description')).toContain('die neue Seitenfolge entsteht mit „Speichern als …“');
    fireEvent.keyDown(one('[role="listbox"]'), { key: 'ArrowDown', altKey: true });
    expect(s.pagePlan.map((p) => p.page)).toEqual([2, 1, 3]);
    expect(chosen()).toEqual([2]);
    // a page of its own file moved names no former place („war S. …“ went, 14 Dec 2026): only its turn
    expect(page(1).querySelector('[data-plan-page-source]')).toBeNull();
    expect(page(2).querySelector('[data-plan-page-source]')?.textContent).toBe('↻ 90°');
    expect(one('[data-plan-pages]').textContent).not.toContain('war S.');
    expect(line()).toContain('Reihenfolge geändert');
    // drag page 3 before page 1: the drop line shows where it goes
    fireEvent.dragStart(page(3));
    fireEvent.dragOver(page(1));
    expect(page(1).getAttribute('data-plan-drop')).toBe('vor');
    fireEvent.drop(page(1));
    expect(s.pagePlan.map((p) => p.page)).toEqual([3, 2, 1]);
    expect(page(1).hasAttribute('data-plan-drop')).toBe(false);
    s.undo();
    s.undo();
    await settle();
    expect(s.pagePlan.map((p) => [p.page, p.turn])).toEqual([
      [1, 90],
      [2, 0],
      [3, 0],
    ]);
    action('verwerfen');
    expect(line()).toBe('Seiten wie in der Datei.');
  });

  it('löschen fragt vorher, wenn Markierungen auf der Seite stehen; ohne Ja bleibt alles', async () => {
    const { s } = await open();
    s.add({ id: 'm1', seite: 2, art: 'strecke', punkte: [{ x: 1, y: 1 }, { x: 2, y: 2 }], fang: [null, null], bezeichnung: 'Wand', notiz: '' });
    fireEvent.click(page(2));
    const ask = vi.spyOn(globalThis, 'confirm').mockReturnValue(false);
    action('loeschen');
    expect(ask.mock.calls[0]?.[0]).toContain('Auf der gewählten Seite stehen 1 Markierung.');
    expect(s.pagePlan).toHaveLength(3);
    ask.mockReturnValue(true);
    fireEvent.keyDown(one('[role="listbox"]'), { key: 'Delete' });
    expect(s.pagePlan.map((p) => p.page)).toEqual([1, 3]);
    expect(line()).toContain('1 gelöscht');
    // the next page is chosen
    expect(chosen()).toEqual([2]);
  });

  it('„Speichern als …“ schreibt die neue PDF mit Markierungsdatei; danach „gespeichert als“ und „Ergebnis öffnen“', async () => {
    const { desk, s } = await open();
    s.add({ id: 'm1', seite: 3, art: 'strecke', punkte: [{ x: 1, y: 1 }, { x: 2, y: 2 }], fang: [null, null], bezeichnung: 'Wand', notiz: '' });
    fireEvent.click(page(3));
    fireEvent.keyDown(one('[role="listbox"]'), { key: 'Home', altKey: false, shiftKey: true });
    expect(chosen()).toEqual([1, 2, 3]);
    fireEvent.click(page(3));
    action('links');
    action('speichern-als');
    await waitFor(() => expect(one('[data-plan-pages-said]')).not.toBeNull(), T_OUT);
    expect(handed.map((h) => h.name)).toEqual(['Plansatz_bearbeitet.pdf', 'Plansatz_bearbeitet.markierungen.json']);
    expect(one('[data-plan-pages-said]').textContent).toContain('Plansatz_bearbeitet.pdf gespeichert: 3 Seiten, mit Markierungsdatei. Die geöffnete PDF bleibt unverändert.');
    expect(line()).toBe('1 Seite gedreht; gespeichert als Plansatz_bearbeitet.pdf. 1 Seite gewählt.');
    fireEvent.click(one('[data-plan-pages-open-result]'));
    expect(desk.currentSession()?.name).toBe('Plansatz_bearbeitet.pdf');
    expect(desk.get().sessions).toHaveLength(2);
  });

  it('„PDF einfügen …“ bietet die anderen offenen PDFs an und fügt nach der gewählten Seite ein', async () => {
    const { desk, s } = await open();
    const other = desk.openBeside('Ansichten.pdf', planPdf());
    other.open();
    await waitFor(() => expect(other.get().doc).not.toBeNull(), T_OUT);
    await settle();
    fireEvent.click(page(1));
    action('einfuegen');
    expect(one('[data-plan-pages-panel="einfuegen"]').textContent).toContain('Einfügen nach Seite 1');
    fireEvent.click(one('[data-plan-pages-insert="Ansichten.pdf"]'));
    expect(s.pagePlan.map((p) => (p.doc === s.id ? `P${p.page}` : `A${p.page}`))).toEqual(['P1', 'A1', 'A2', 'A3', 'P2', 'P3']);
    expect(page(2).querySelector('[data-plan-page-source]')?.textContent).toBe('aus „Ansichten.pdf“, S. 1');
    expect(line()).toContain('3 eingefügt');
  });
});
