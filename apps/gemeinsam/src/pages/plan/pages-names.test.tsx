// @vitest-environment jsdom
import { apply, type Point, viewMatrix } from '@lv-studio/plaene';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { floorPlanPdf } from '../../../../../packages/plaene/src/test-data/floor-plan.js';
import { DesignFrame } from '../../controls/design.js';
import { BARE } from '../../controls/test-design.js';
import { PlanPages } from './pages.js';
import { PlanDesk, type PlanSession } from './session.js';
import { PlanWorkspace } from './workspace.js';

/*
 * „Seiten benennen“ (PW11) on screen as far as jsdom goes: the action in „Seiten“, the steps in words, the fields
 * drawn by two clicks on the plan and shown there with their names, the list with its misses, a cell changed,
 * „Übernehmen“ and the names beside the pages' numbers, the Planliste, undo, Esc. pdf.js stands in for the picture
 * and the text (two invented sheets); the vector model the plan is drawn over is the real one.
 */

const pdf = vi.hoisted(() => ({
  doc: {
    numPages: 2,
    getPage: async (n: number) => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 1190.55 * scale, height: 841.89 * scale, convertToViewportPoint: (x: number, y: number) => [x, 841.89 - y] }),
      render: () => ({ promise: Promise.resolve(), cancel: () => undefined }),
      getTextContent: async () => ({
        items:
          n === 1
            ? [
                { str: 'A-1', transform: [10, 0, 0, 10, 100, 700], width: 18, height: 10 },
                { str: 'Lageplan', transform: [10, 0, 0, 10, 100, 650], width: 44, height: 10 },
              ]
            : [{ str: 'Ansicht', transform: [10, 0, 0, 10, 100, 650], width: 38, height: 10 }],
      }),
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
});

const one = (sel: string) => document.querySelector(sel) as HTMLElement;
const all = (sel: string) => Array.from(document.querySelectorAll(sel)) as HTMLElement[];
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });

async function open(): Promise<PlanSession> {
  const desk = new PlanDesk();
  const s = desk.open('plan.pdf', floorPlanPdf());
  render(
    <DesignFrame value={BARE}>
      <div style={{ height: 600 }}>
        <PlanWorkspace session={s} keys />
      </div>
      <PlanPages session={s} />
    </DesignFrame>,
  );
  await settle();
  await waitFor(() => expect(s.modelNow()).not.toBeNull());
  return s;
}

/** A click on the plan at a point of the page (page units): where the sheet shows it at the zoom now. */
async function clickPage(s: PlanSession, p: Point) {
  const model = s.modelNow();
  if (!model) throw new Error('kein Modell');
  const q = apply(viewMatrix(model).matrix, p.x, p.y);
  const z = s.get().zoom;
  fireEvent.click(one('[data-plan-canvas]'), { clientX: q.x * z, clientY: q.y * z });
  await settle();
}

/** A field around a rectangle of the page, by two opposite corners. */
async function field(s: PlanSession, x0: number, y0: number, x1: number, y1: number) {
  await clickPage(s, { x: x0, y: y0 });
  await clickPage(s, { x: x1, y: y1 });
}

describe('Seiten benennen im Fenster „Seiten“', () => {
  it('führt durch die Felder, zeigt sie auf dem Plan in Worten, schlägt Namen vor, nennt die Lücken; geändert, übernommen, neben den Seiten, als Planliste; Rückgängig', async () => {
    const s = await open();
    fireEvent.click(one('[data-plan-pages-action="benennen"]'));
    expect(one('[data-plan-pages-action="benennen"]').getAttribute('aria-pressed')).toBe('true');
    const panel = () => one('[data-plan-pages-panel="benennen"]');
    expect(panel().getAttribute('data-tip-anchor')).toBe('seiten-benennen');
    expect(one('[data-plan-name-ask]').textContent).toContain('Feld für die Plannummer aufziehen');
    expect(all('[data-plan-name-step]').map((x) => x.textContent)).toEqual(['Plannummer: noch kein Feld · jetzt', 'Titel: noch kein Feld', 'Index: kein Feld (kann leer bleiben)']);
    expect(one('[data-plan-canvas]').hasAttribute('data-plan-drawing')).toBe(true);

    await clickPage(s, { x: 90, y: 690 });
    expect(one('[data-plan-name-ask]').textContent).toContain('Jetzt die gegenüberliegende Ecke anklicken.');
    await clickPage(s, { x: 300, y: 720 });
    await waitFor(() => expect(one('[data-plan-name-field="plannummer"]')).not.toBeNull());
    expect(one('[data-plan-name-field="plannummer"]').textContent).toBe('Feld Plannummer');
    expect(one('[data-plan-name-ask]').textContent).toContain('Feld für den Titel aufziehen');
    await field(s, 90, 640, 300, 668);
    await waitFor(() => expect(one('[data-plan-name-ask]').textContent).toContain('Feld für den Index aufziehen (kann leer bleiben)'));
    expect(all('[data-plan-name-step]')[1]?.textContent).toBe('Titel: aufgezogen (Seite 1)');
    fireEvent.click(one('[data-plan-names-action="ohne-index"]'));
    await waitFor(() => expect(one('[data-plan-names-table]')).not.toBeNull());

    const cell = (page: number, c: string) => one(`[data-plan-name-row="${page}"] [data-plan-name-cell="${c}"]`) as HTMLInputElement;
    expect(cell(1, 'name').value).toBe('A-1 Lageplan');
    expect(cell(2, 'name').value).toBe('');
    expect(cell(2, 'name').placeholder).toBe('ohne Namen');
    expect(one('[data-plan-name-row="2"]').hasAttribute('data-plan-name-missing')).toBe(true);
    expect(one('[data-plan-name-misses]').textContent).toBe('Seite 2: kein Text im Feld „Plannummer“.');
    expect(one('[data-plan-names-summary]').textContent).toBe('1 von 2 Seiten mit Namen, 1 ohne.');
    // nothing applied yet: no names beside the pages, no Planliste
    expect(all('[data-plan-page-name]')).toEqual([]);
    expect((one('[data-plan-names-action="planliste"]') as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(cell(2, 'plannummer'), { target: { value: 'A-2' } });
    expect(cell(2, 'name').value).toBe('A-2 Ansicht');
    fireEvent.click(one('[data-plan-names-action="uebernehmen"]'));
    expect(panel().querySelector('[data-plan-pages-said]')?.textContent).toContain('Seitennamen übernommen: 2 von 2 Seiten.');
    expect(all('[data-plan-page-name]').map((x) => x.textContent)).toEqual(['A-1 Lageplan', 'A-2 Ansicht']);
    expect(one('[data-plan-page="2"]').getAttribute('aria-label')).toBe('Seite 2 „A-2 Ansicht“');

    fireEvent.click(one('[data-plan-names-action="planliste"]'));
    expect(handed.map((h) => h.name)).toEqual(['plan_Planliste.xlsx']);

    // undo takes the names back (the list stays as it was changed)
    act(() => s.undo());
    expect(all('[data-plan-page-name]')).toEqual([]);
    act(() => s.redo());
    expect(all('[data-plan-page-name]')).toHaveLength(2);
    fireEvent.click(one('[data-plan-names-action="entfernen"]'));
    expect(all('[data-plan-page-name]')).toEqual([]);

    // „Felder neu aufziehen“, a first corner, Esc takes it back, a second Esc closes „Seiten benennen“
    fireEvent.click(one('[data-plan-names-action="felder"]'));
    await clickPage(s, { x: 90, y: 690 });
    expect(s.get().naming?.corner).not.toBeNull();
    fireEvent.keyDown(one('[data-plan-canvas]'), { key: 'Escape' });
    expect(s.get().naming).toMatchObject({ step: 'plannummer', corner: null });
    fireEvent.keyDown(one('[data-plan-canvas]'), { key: 'Escape' });
    expect(s.get().naming).toBeNull();
    expect(document.querySelector('[data-plan-pages-panel="benennen"]')).toBeNull();
    // closed: the fields are no longer drawn, but they stay for the next time
    expect(document.querySelector('[data-plan-name-field]')).toBeNull();
    expect(s.markings.nameFields?.plannummer).toBeDefined();
  });
});
