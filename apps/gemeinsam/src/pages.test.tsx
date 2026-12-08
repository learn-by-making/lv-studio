// @vitest-environment jsdom
/**
 * Der Seitenkatalog: wohin eine Station führt, welche Seiten noch je Layout sind,
 * und dass keine Seite gesperrt ist, weil es eine Fassung für alle gibt. Dazu die Teile unter einer
 * Position (`PositionParts`) mit einer Entscheidung über einen Konflikt.
 */
import 'fake-indexeddb/auto';
import { useStore } from '@lv-studio/app-state';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Design, DesignFrame } from './controls/design.js';
import { lvTable, lvTableView } from './lv/lv-table.js';
import { PositionParts } from './lv/lv-table-parts.js';
import type { MotorServices } from './motor.js';
import { SHARED_PAGES, SharedPage, PAGES, pageForStation } from './pages.js';
import { BARE } from './controls/test-design.js';
import { TEXTS } from './texts.js';

const motor: MotorServices = {
  reportMessage: () => {},
  recalculate: async () => {},
  projectEnsure: () => {},
  openProjectFile: async () => {},
  lvChanged: () => {},
  fileQuestions: () => {},
};
const G: Design = { ...BARE, motor };
const renderWith = (part: ReactNode) => render(<DesignFrame value={G}>{part}</DesignFrame>);
const view = lvTableView();
const table = lvTable({
  view,
  set: view.set,
  columns: [{ k: 'oz', w: 80 }, { k: 'short', w: 200, edit: 'shortText' }, { k: 'qty', w: 80, n: true, edit: 'quantity' }],
  texts: { ...TEXTS.lvTable, noCount: 'x', justificationMissing: 'x', quantityReason: 'x', priceReason: 'x', textReason: 'x', newTitle: 'x', copied: () => 'x' },
  hint: () => {},
});

beforeEach(() => useStore.getState().newProject());
afterEach(() => {
  cleanup();
});

describe('the page catalogue', () => {
  it('ids are unique; the shared pages are most of them, the rest is named as per layout', () => {
    const ids = PAGES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(SHARED_PAGES.length).toBeGreaterThan(30);
    expect(PAGES.filter((s) => !s.shared).map((s) => s.id)).toContain('tipps');
    // the Baukasten is a shared page (the Baukasten-Übersicht)
    expect(SHARED_PAGES.map((s) => s.id)).toContain('baukasten');
  });

  it('a station leads to its page, the LV grid, or nowhere yet', () => {
    expect(pageForStation('mengen', 'mengen')).toBeNull();
    expect(pageForStation('mengen', null)).toBeNull();
    expect(pageForStation('vergabe', 'preisspiegel')).toBe('preisspiegel');
    expect(pageForStation('bau', 'aufmass')).toBe('bau-aufmass');
    // Schätzpreise and Abgleich KB lead to the shared tables (Preisauffächerung, Kennwerte).
    expect(pageForStation('mengen', 'schaetzpreise')).toBe('auffaecherung');
    expect(pageForStation('mengen', 'abgleich-kb')).toBe('kennwerte');
    // every page a station names exists and is shared
    for (const [phase, station] of [['vergabe', 'auftrag'], ['offen', 'sammeln'], ['export', 'x83'], ['texte', 'ausfuehrung']] as const) {
      const id = pageForStation(phase, station);
      expect(SHARED_PAGES.some((s) => s.id === id)).toBe(true);
    }
  });

  it('no page is locked any more (one build, 0065); the info view is a shared page', () => {
    renderWith(<SharedPage id="preisdatenbank" title="Preisdatenbank" table={table} toLv={() => {}} />);
    const page = document.querySelector('[data-seite="preisdatenbank"]') as HTMLElement;
    expect(page.textContent).not.toContain('LV-Studio Plus');
    cleanup();
    renderWith(<SharedPage id="ueber" title="Über" table={table} toLv={() => {}} />);
    const about = document.querySelector('[data-seite="ueber"]') as HTMLElement;
    expect(about.textContent).toContain('Beruht auf LV-Studio von learnbymaking (learnbymaking.com)');
    expect(about.textContent).toContain('AGPL-3.0-or-later');
  });

  it('a page that is still per layout renders nothing shared', () => {
    renderWith(<SharedPage id="tipps" title="Tipps" table={table} toLv={() => {}} />);
    expect(document.querySelector('[data-seite]')).toBeNull();
  });
});

describe('PositionsTeile', () => {
  it('a field conflict stands open and is decided through the part', async () => {
    await useStore.getState().startDemo();
    const p = useStore.getState().project?.positions.find((x) => !x.manual && x.contributions.length > 0);
    expect(p).toBeTruthy();
    if (!p) return;
    useStore.getState().requestUnlock({ positionKey: p.key, field: 'shortText' });
    useStore.getState().applyManualValue('Von Hand', 'Test');
    // a source update that moves the same field: the store reports it as a conflict
    const withConflict = { ...useStore.getState().project?.positions.find((x) => x.key === p.key), conflicts: { shortText: { source: 'Neu aus der Quelle', manual: 'Von Hand' } } };
    useStore.setState((s) => ({ project: s.project ? { ...s.project, positions: s.project.positions.map((x) => (x.key === p.key ? (withConflict as typeof x) : x)) } : s.project }));
    renderWith(<PositionParts table={table} p={withConflict as typeof p} />);
    expect(document.querySelector('[data-teil="konflikte"]')?.textContent).toContain('Neu aus der Quelle');
    fireEvent.click(screen.getByRole('button', { name: TEXTS.lvTable.parts.manualKeep }));
    expect(Object.keys(useStore.getState().project?.positions.find((x) => x.key === p.key)?.conflicts ?? {})).toEqual([]);
  });

  it('a quantity the source no longer gives reads „fehlt“ in the conflict, never 0', async () => {
    await useStore.getState().startDemo();
    const p = useStore.getState().project?.positions.find((x) => !x.manual && x.contributions.length > 0);
    if (!p) throw new Error('demo without a calculated position');
    // As `carryManual` leaves it: the source has no quantity (placeholder 0), the hand value stands against it.
    const gone = { ...p, quantityMissing: true, source: { ...p.source, quantity: 0 }, overrides: { quantity: { value: 400, original: 468, date: '2026-11-19T09:00:00.000Z', reason: 'Aufmaß' } }, conflicts: { quantity: { source: 0, manual: 400 } } };
    renderWith(<PositionParts table={table} p={gone as typeof p} only={['konflikte']} />);
    const text = document.querySelector('[data-teil="konflikte"]')?.textContent ?? '';
    expect(text).toContain(TEXTS.lvTable.parts.conflictText('Menge', TEXTS.lvTable.parts.sourceMissing, '400,00'));
    expect(text).not.toContain('jetzt 0');
  });

  it('the breakdown lists the rows a quantity came from', async () => {
    await useStore.getState().startDemo();
    const p = useStore.getState().project?.positions.find((x) => x.contributions.length > 1);
    if (!p) throw new Error('demo without breakdown');
    renderWith(<PositionParts table={table} p={p} only={['aufschluesselung']} />);
    expect(document.querySelectorAll('[data-teil="aufschluesselung"] tr').length).toBe(p.contributions.length + 1);
  });
});
