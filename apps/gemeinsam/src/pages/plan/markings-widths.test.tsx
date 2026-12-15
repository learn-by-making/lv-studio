// @vitest-environment jsdom
/**
 * The list „Markierungen“ (the maintainer, 14 Dec 2026): thin lines between the columns that move by the mouse, as in
 * the Offene Punkte (`column-drag.ts`, the grip `data-xl-grip`): the arrows move a line by 10 px, a double-click gives
 * the column its start width again; the widths are kept for the session, never in the marking file. The drag itself
 * is `startColumnDrag`/`columnDrag`, unit-tested in `controls/column-drag.test.ts`.
 */
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sheetsPdf } from '@lv-studio/pdf-aendern/test-support';
import { DesignFrame } from '../../controls/design.js';
import { BARE } from '../../controls/test-design.js';
import { TEXTS_PLANVIEWER } from '../texts-planviewer.js';
import { MARKING_COL_WIDTH, PlanMarkings, resetMarkingWidths } from './markings.js';
import { PlanDesk, type PlanSession } from './session.js';

const pdf = vi.hoisted(() => ({
  doc: {
    numPages: 1,
    getPage: async () => ({
      rotate: 0,
      getViewport: ({ scale }: { scale: number }) => ({ width: 1190 * scale, height: 842 * scale }),
      render: () => ({ promise: Promise.resolve(), cancel: () => undefined }),
    }),
    getOutline: async () => [],
  },
}));
vi.mock('../../pdf-display.js', () => ({ openPdf: async () => pdf.doc }));

beforeEach(() => resetMarkingWidths());
afterEach(() => cleanup());

const one = (sel: string) => document.querySelector(sel) as HTMLElement;
const all = (sel: string) => Array.from(document.querySelectorAll(sel)) as HTMLElement[];
const cols = () => all('[data-plan-list] col');
const grip = (key: string) => one(`[data-xl-grip="${key}"]`);
const T_OUT = { timeout: 30000 };

function show(s: PlanSession) {
  return render(
    <DesignFrame value={BARE}>
      <PlanMarkings session={s} />
    </DesignFrame>,
  );
}

async function session(): Promise<PlanSession> {
  const s = new PlanDesk().open('Grundriss.pdf', sheetsPdf('Grundriss', 1));
  s.open();
  await waitFor(() => expect(s.get().doc).not.toBeNull(), T_OUT);
  act(() => {
    s.add({ id: 'm1', seite: 1, art: 'strecke', punkte: [{ x: 1, y: 1 }, { x: 2, y: 2 }], fang: [null, null], bezeichnung: 'Wand Flur', notiz: '' });
  });
  return s;
}

describe('Markierungen: Spaltenbreiten wie in den anderen Tabellen', () => {
  it('zwischen je zwei Spalten eine Linie zum Ziehen, mit Namen; die Startbreiten stehen an den Spalten, Betreff teilt den Rest', async () => {
    const s = await session();
    show(s);
    const heads = all('[data-plan-list] thead th');
    // Typ, Betreff, Ebene, Messung, Höhe, Ergebnis, Farbe
    expect(heads).toHaveLength(7);
    expect(all('[data-plan-list] [data-xl-grip]')).toHaveLength(heads.length - 1);
    expect(heads[6]?.querySelector('[data-xl-grip]')).toBeNull();
    expect(grip('typ').getAttribute('role')).toBe('separator');
    expect(grip('typ').getAttribute('aria-label')).toBe(TEXTS_PLANVIEWER.columnWidthOf('Typ'));
    expect(grip('typ').tabIndex).toBe(0);
    expect(cols()[0]?.style.width).toBe(`${MARKING_COL_WIDTH.typ}px`);
    expect(cols()[1]?.style.width).toBe('');
    expect(one('[data-plan-list]').style.width).toBe('');
  });

  it('die Pfeiltasten bewegen eine Linie um 10 px; ein Doppelklick setzt die Spalte zurück; ohne Rest wird die Liste so breit wie ihre Spalten', async () => {
    const s = await session();
    show(s);
    fireEvent.keyDown(grip('typ'), { key: 'ArrowRight' });
    expect(cols()[0]?.style.width).toBe(`${(MARKING_COL_WIDTH.typ ?? 0) + 10}px`);
    expect(grip('typ').getAttribute('aria-valuenow')).toBe(String((MARKING_COL_WIDTH.typ ?? 0) + 10));
    // Betreff shares the rest until its line moves; then every column has a width and the list is as wide as they are
    fireEvent.keyDown(grip('betreff'), { key: 'ArrowLeft' });
    expect(cols()[1]?.style.width).not.toBe('');
    expect(one('[data-plan-list]').style.width).not.toBe('');
    // a row's click is not the line's: the selection stays as it was
    const before = s.get().selected ?? null;
    fireEvent.click(grip('ebene'));
    expect(s.get().selected ?? null).toBe(before);
    fireEvent.doubleClick(grip('betreff'));
    expect(cols()[1]?.style.width).toBe('');
    expect(one('[data-plan-list]').style.width).toBe('');
    fireEvent.doubleClick(grip('typ'));
    expect(cols()[0]?.style.width).toBe(`${MARKING_COL_WIDTH.typ}px`);
  });

  it('das ⓘ bei „Höhe“ und „Ergebnis“ zeigt seinen Satz sofort beim Zeigen (14.12.2026), der Kopf bleibt sein Wort', async () => {
    const s = await session();
    show(s);
    const height = one('[data-plan-height-column] [data-plan-explain]');
    const result = one('[data-plan-result-column] [data-plan-explain]');
    expect(one('[data-plan-height-column]').textContent).toBe(TEXTS_PLANVIEWER.columns.height);
    fireEvent.mouseEnter(height);
    expect(one('[data-plan-explain-box]').textContent).toBe(TEXTS_PLANVIEWER.heightHint);
    fireEvent.mouseLeave(height);
    act(() => result.focus());
    expect(document.getElementById(result.getAttribute('aria-describedby') ?? '')?.textContent).toBe(TEXTS_PLANVIEWER.resultTip);
  });

  it('die Breiten bleiben für die Sitzung (auch für eine andere PDF) und stehen nicht im Zustand der Markierungen', async () => {
    const s = await session();
    const first = show(s);
    fireEvent.keyDown(grip('ebene'), { key: 'ArrowRight' });
    first.unmount();
    show(s);
    expect(cols()[2]?.style.width).toBe(`${(MARKING_COL_WIDTH.ebene ?? 0) + 10}px`);
    expect(JSON.stringify(s.get().history.present)).not.toContain(String((MARKING_COL_WIDTH.ebene ?? 0) + 10));
  });
});
