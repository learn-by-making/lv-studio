// @vitest-environment jsdom
import { EMPTY_MARKINGS, exampleMarkingFile, examplePdf, markupRow, type Point, viewMatrix } from '@lv-studio/plaene';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { planPoint, ROOMS } from '../../../../../packages/plaene/src/example-plan/sheet.js';
import { DesignFrame } from '../../controls/design.js';
import { BARE } from '../../controls/test-design.js';
import { PlanProperties } from './properties.js';
import { PlanDesk, type PlanSession } from './session.js';
import { PlanWorkspace } from './workspace.js';

/*
 * „Raum per Klick“ (PW14) as far as jsdom goes: pdf.js (legacy build) reads the PDF, only drawing a page is a stand-in;
 * the vector model the search works on is the real one, and the click lands on the plan through the page's view.
 */

vi.mock('../../pdf-display.js', async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const bound = <T extends object>(o: T, over: Record<string, unknown>): T =>
    new Proxy(o, {
      get: (t, k) => {
        if (typeof k === 'string' && k in over) return over[k];
        const v = (t as Record<string | symbol, unknown>)[k];
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
      },
    });
  return {
    openPdf: async (bytes: Uint8Array) => {
      const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
      return bound(doc, {
        getPage: async (n: number) => bound(await doc.getPage(n), { render: () => ({ promise: Promise.resolve(), cancel: () => undefined }) }),
      });
    },
  };
});

afterEach(() => cleanup());

const one = (sel: string) => document.querySelector(sel) as HTMLElement;
const all = (sel: string) => Array.from(document.querySelectorAll(sel)) as HTMLElement[];
const T_OUT = { timeout: 30000 };

async function open(markings = exampleMarkingFile().state): Promise<PlanSession> {
  const desk = new PlanDesk();
  const s = desk.open('Grundriss_EG_Messbeispiel.pdf', examplePdf(), markings);
  render(
    <DesignFrame value={BARE}>
      <div style={{ height: 600 }}>
        <PlanWorkspace session={s} keys />
        <PlanProperties session={s} />
      </div>
    </DesignFrame>,
  );
  await waitFor(() => expect(s.get().doc).not.toBeNull(), T_OUT);
  await waitFor(() => expect(s.modelNow()).not.toBeNull(), T_OUT);
  return s;
}

/** A click on the plan at a point of the page (page units): through the page's view, as the canvas maps it back. */
function clickAt(s: PlanSession, p: Point): void {
  const model = s.modelNow();
  if (!model) throw new Error('kein Modell');
  const m = viewMatrix(model).matrix;
  const z = s.get().zoom;
  const x = (m[0] * p.x + m[2] * p.y + m[4]) * z;
  const y = (m[1] * p.x + m[3] * p.y + m[5]) * z;
  fireEvent.click(one('[data-plan-canvas]'), { clientX: x, clientY: y });
}

/** A click into a room of the example: under its stamp's first line. */
const into = (nr: string): Point => {
  const r = ROOMS.find((x) => x.nr === nr);
  if (!r) throw new Error(nr);
  return planPoint(r.stamp[0], r.stamp[1] - 0.3);
};

/** „Fläche“ in the form „Raum per Klick“, chosen in the bar as the planner does. */
function roomForm(s: PlanSession): void {
  act(() => s.setTool('flaeche'));
  const segment = all('[data-plan-shape]').find((b) => b.textContent === 'Raum per Klick');
  if (!segment) throw new Error('keine Form „Raum per Klick“');
  fireEvent.click(segment);
}

const panel = () => one('[data-plan-room-search]');

describe('„Raum per Klick“ im Werkzeug', () => {
  it('Beispielplan, Flur: der Vorschlag mit Fläche, Umfang und fünf geschlossenen Türen; erst „Übernehmen“ macht die Fläche „aus Raumerkennung“, Rückgängig nimmt sie in einem Schritt', async () => {
    const s = await open();
    const before = s.markings.markups.length;
    roomForm(s);
    expect(s.get().shape).toBe('raum');
    expect(panel().getAttribute('data-plan-room-search')).toBe('klick');
    expect(panel().textContent).toContain('In einen Raum klicken');
    expect((one('[data-plan-room-gap]') as HTMLInputElement).value).toBe('1,80');
    expect(panel().textContent).toContain('m');
    expect(panel().getAttribute('data-tip-anchor')).toBe('raum-per-klick');
    clickAt(s, into('0.02'));
    await waitFor(() => expect(panel().getAttribute('data-plan-room-search')).toBe('vorschlag'), T_OUT);
    // a proposal is no area
    expect(s.markings.markups.length).toBe(before);
    expect(one('[data-plan-room-said]').textContent).toBe(
      'Vorschlag: 20,30 m², Umfang 21,79 m, 4 Ecken. 5 Öffnungen überbrückt: 1,01 m, 88,5 cm, 1,01 m, 88,5 cm und 88,5 cm. Ein Vorschlag ist keine Menge.',
    );
    expect(one('[data-plan-room-proposal]').getAttribute('data-plan-room-proposal')).toBe('vorschlag');
    expect(one('[data-plan-room-proposal]').textContent).toContain('Vorschlag · 20,30 m²');
    expect(all('[data-plan-room-bridge]')).toHaveLength(5);
    expect(one('[data-plan-room-click]')).toBeTruthy();
    fireEvent.click(one('[data-plan-room-take]'));
    const made = s.markings.markups.at(-1);
    expect(s.markings.markups.length).toBe(before + 1);
    expect(made?.art).toBe('flaeche');
    expect(made?.ausRaumerkennung).toEqual({ luecke: 1.8, aufPapier: false, ueberbrueckt: made?.ausRaumerkennung?.ueberbrueckt, bogen: false });
    expect(made?.ausRaumerkennung?.ueberbrueckt.map((w) => Math.round(w * 1000))).toEqual([1010, 885, 1010, 885, 885]);
    expect(s.get().selected).toBe(made?.id);
    if (!made) return;
    const row = markupRow(made, s.markings.calibrations.get(1), s.regions);
    expect(row.wert).toBeCloseTo(20.296, 3);
    expect(row.formel).toContain('aus Raumerkennung, 5 Öffnungen überbrückt: 1,01 m, 88,5 cm, 1,01 m, 88,5 cm und 88,5 cm (Lücke bis 1,80 m)');
    expect(one('[data-plan-field="herkunft"]').textContent).toContain('aus Raumerkennung, 5 Öffnungen überbrückt');
    // the panel waits for the next room; the proposal is gone
    expect(panel().getAttribute('data-plan-room-search')).toBe('klick');
    expect(document.querySelector('[data-plan-room-proposal]')).toBeNull();
    act(() => s.undo());
    expect(s.markings.markups.length).toBe(before);
  });

  it('Büro mit der Vorgabe 1,80 m: der Vorschlag beim ersten Klick, das Fenster (1,76 m) geschlossen', async () => {
    const s = await open();
    roomForm(s);
    clickAt(s, into('0.03'));
    await waitFor(() => expect(panel().getAttribute('data-plan-room-search')).toBe('vorschlag'), T_OUT);
    expect(one('[data-plan-room-said]').textContent).toContain('Vorschlag: 15,08 m², Umfang 16,04 m, 4 Ecken. 2 Öffnungen überbrückt: 1,76 m und 88,5 cm.');
  });

  it('Büro mit 1,20 m eingestellt: keine Grenze, der Grund nennt 1,76 m (das Fenster); „Mit 1,76 m erneut suchen“ findet den Raum', async () => {
    const s = await open();
    roomForm(s);
    fireEvent.change(one('[data-plan-room-gap]'), { target: { value: '1,2' } });
    fireEvent.blur(one('[data-plan-room-gap]'));
    expect(s.get().room?.lueckeM).toBe(1.2);
    clickAt(s, into('0.03'));
    await waitFor(() => expect(panel().getAttribute('data-plan-room-search')).toBe('keiner'), T_OUT);
    expect(one('[data-plan-room-refusal]').textContent).toContain('Die kleinste Lücke, die den Raum schließen würde: 1,76 m; eingestellt sind 1,20 m.');
    expect(document.querySelector('[data-plan-room-take]')).toBeNull();
    fireEvent.click(one('[data-plan-room-retry]'));
    await waitFor(() => expect(panel().getAttribute('data-plan-room-search')).toBe('vorschlag'), T_OUT);
    expect((one('[data-plan-room-gap]') as HTMLInputElement).value).toBe('1,76');
    expect(one('[data-plan-room-said]').textContent).toContain('Vorschlag: 15,08 m², Umfang 16,04 m, 4 Ecken. 2 Öffnungen überbrückt: 1,76 m und 88,5 cm.');
  });

  it('Gruppenraum: die Stütze als vorgeschlagener Abzug zum Ankreuzen; nicht angekreuzt kein Abzug, angekreuzt „abziehen“; „Ecken bearbeiten“ wählt die Fläche', async () => {
    const s = await open();
    roomForm(s);
    // a gap other than the default, to see it kept below
    fireEvent.change(one('[data-plan-room-gap]'), { target: { value: '2' } });
    fireEvent.blur(one('[data-plan-room-gap]'));
    expect(s.get().room?.lueckeM).toBe(2);
    clickAt(s, into('0.04'));
    await waitFor(() => expect(panel().getAttribute('data-plan-room-search')).toBe('vorschlag'), T_OUT);
    expect(one('[data-plan-room-said]').textContent).toContain('Vorschlag: 28,06 m², Umfang 22,29 m, 6 Ecken.');
    expect(all('[data-plan-room-hole-item]').map((x) => x.textContent)).toEqual(['Abzug 1: 0,09 m²']);
    expect(one('[data-plan-room-holes-said]').getAttribute('aria-description')).toContain('Ob abgezogen oder übermessen wird, entscheidet die Planerin in „Eigenschaften“; das Werkzeug schlägt dazu nichts vor.');
    expect(one('[data-plan-room-hole]').getAttribute('data-plan-room-hole')).toBe('abziehen');
    // not ticked: no deduction
    fireEvent.click(one('[data-plan-room-hole-choose]'));
    expect(one('[data-plan-room-hole]').getAttribute('data-plan-room-hole')).toBe('nicht');
    expect(one('[data-plan-room-hole]').textContent).toBe('Abzug 1 · 0,09 m² · nicht übernommen');
    fireEvent.click(one('[data-plan-room-take]'));
    const plain = s.markings.markups.at(-1);
    expect(plain?.abzuege).toBeUndefined();
    expect(plain && markupRow(plain, s.markings.calibrations.get(1), s.regions).wert).toBeCloseTo(28.064, 3);
    // again, ticked, and „Ecken bearbeiten“: the area with its deduction „abziehen“, chosen, the tool „Auswählen“
    clickAt(s, into('0.04'));
    await waitFor(() => expect(panel().getAttribute('data-plan-room-search')).toBe('vorschlag'), T_OUT);
    fireEvent.click(one('[data-plan-room-edit]'));
    const edited = s.markings.markups.at(-1);
    expect(edited?.abzuege?.map((d) => d.modus)).toEqual(['abziehen']);
    expect(edited && markupRow(edited, s.markings.calibrations.get(1), s.regions).wert).toBeCloseTo(28.064 - 0.09, 3);
    expect(s.get().tool).toBe('auswahl');
    expect(s.get().selected).toBe(edited?.id);
    expect(document.querySelector('[data-plan-room-search]')).toBeNull();
    // „Fläche“ chosen again comes back as „Raum per Klick“, with the gap set before
    act(() => s.setTool('flaeche'));
    expect(s.get().shape).toBe('raum');
    expect((one('[data-plan-room-gap]') as HTMLInputElement).value).toBe('2,00');
  });

  it('Esc verwirft den Vorschlag; „Schließen“ zeichnet wieder Ecke für Ecke', async () => {
    const s = await open();
    roomForm(s);
    clickAt(s, into('0.06'));
    await waitFor(() => expect(panel().getAttribute('data-plan-room-search')).toBe('vorschlag'), T_OUT);
    fireEvent.keyDown(one('[data-plan-canvas]'), { key: 'Escape' });
    expect(panel().getAttribute('data-plan-room-search')).toBe('klick');
    expect(document.querySelector('[data-plan-room-proposal]')).toBeNull();
    fireEvent.click(one('[data-plan-room-close]'));
    expect(s.get().shape).toBe('polygon');
    expect(document.querySelector('[data-plan-room-search]')).toBeNull();
  });

  it('ohne Maßstab: die Lücke in mm auf dem Papier, und der Vorschlag hat keine Menge', async () => {
    const s = await open(EMPTY_MARKINGS);
    roomForm(s);
    expect((one('[data-plan-room-gap]') as HTMLInputElement).value).toBe('36,0');
    expect(panel().textContent).toContain('mm auf dem Papier');
    expect(one('[data-plan-room-paper]').getAttribute('aria-description')).toContain('Ohne bestätigten Maßstab an der Stelle gilt die Lücke in mm auf dem Papier');
    clickAt(s, into('0.06'));
    await waitFor(() => expect(panel().getAttribute('data-plan-room-search')).toBe('vorschlag'), T_OUT);
    expect(one('[data-plan-room-said]').textContent).toBe('Vorschlag: 4 Ecken; ohne Maßstab keine Menge. 2 Öffnungen überbrückt: 15,2 mm auf dem Papier und 20,2 mm auf dem Papier. Ein Vorschlag ist keine Menge.');
    fireEvent.click(one('[data-plan-room-take]'));
    const made = s.markings.markups.at(-1);
    expect(made?.ausRaumerkennung?.aufPapier).toBe(true);
    expect(made && markupRow(made, s.markings.calibrations.get(1), s.regions).wert).toBeNull();
  });
});
