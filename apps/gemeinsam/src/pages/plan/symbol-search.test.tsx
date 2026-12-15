// @vitest-environment jsdom
import { exampleMarkingFile, examplePdf, foundMarks, type Markup, markupRow, type Point, viewMatrix } from '@lv-studio/plaene';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DOORS, planPoint } from '../../../../../packages/plaene/src/example-plan/sheet.js';
import { buildPdf } from '../../../../../packages/plaene/src/test-data/pdf-build.js';
import { DesignFrame } from '../../controls/design.js';
import { BARE } from '../../controls/test-design.js';
import { PlanProperties } from './properties.js';
import { PlanDesk, type PlanSession } from './session.js';
import { PlanWorkspace } from './workspace.js';

/*
 * „Gleiche finden“ (PW13) as far as jsdom goes: pdf.js (legacy build) reads the PDF, only drawing a page is a stand-in;
 * the vector model the search works on is the real one, and the frame is clicked on the plan through the page's view.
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

/** The notices that popped up (the layout's window for warnings, PF), newest last. */
const warned: string[] = [];
afterEach(() => {
  cleanup();
  warned.length = 0;
});

const one = (sel: string) => document.querySelector(sel) as HTMLElement;
const all = (sel: string) => Array.from(document.querySelectorAll(sel)) as HTMLElement[];
const T_OUT = { timeout: 30000 };

async function open(name: string, bytes: Uint8Array, markings = exampleMarkingFile().state): Promise<PlanSession> {
  const desk = new PlanDesk();
  const s = desk.open(name, bytes, markings);
  render(
    <DesignFrame value={{ ...BARE, services: { ...BARE.services, reportWarning: (text: string) => warned.push(text) } }}>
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

describe('„Gleiche finden“ im Werkzeug', () => {
  it('Beispielplan: eine Innentür einrahmen; sechs Vorschläge, zwei gespiegelt, alle schon in „Innentür“ gezählt; als neue Zählung nur die ungespiegelten übernommen, „aus Symbolsuche“; Rückgängig nimmt alles in einem Schritt zurück', async () => {
    const s = await open('Grundriss_EG_Messbeispiel.pdf', examplePdf());
    const before = s.markings.markups.length;
    act(() => {
      s.setTool('zaehlen');
      s.select('m8');
    });
    fireEvent.click(one('[data-plan-symbol-start]'));
    expect(one('[data-plan-symbol-search]').getAttribute('data-plan-symbol-search')).toBe('rahmen');
    expect((one('[data-plan-symbol-target]') as HTMLSelectElement).value).toBe('m8');
    expect(one('[data-plan-symbol-search]').textContent).toContain('Zwei gegenüberliegende Ecken um ein Symbol anklicken');
    // the frame round T 0.07's leaf and swing: two clicks; no count mark is set by them
    clickAt(s, planPoint(6.22, 1.845));
    expect(one('[data-plan-symbol-search]').textContent).toContain('Jetzt die gegenüberliegende Ecke anklicken');
    clickAt(s, planPoint(7.145, 2.77));
    await waitFor(() => expect(one('[data-plan-symbol-search]').getAttribute('data-plan-symbol-search')).toBe('vorschlaege'), T_OUT);
    expect(s.markings.markups.length).toBe(before);
    expect(s.get().draft.points).toHaveLength(0);
    const said = one('[data-plan-symbol-said]').textContent;
    expect(said).toContain('Vorlage aus 5 Linien; 6 Linien ragen über den Rahmen und gehören nicht dazu.');
    expect(said).toContain('6 Vorschläge, davon 2 gespiegelt; 6 schon gezählt. Vorschläge sind keine Zählung.');
    const items = all('[data-plan-symbol-item]');
    expect(items).toHaveLength(6);
    expect(items.every((li) => li.getAttribute('data-plan-symbol-item') === 'gezaehlt')).toBe(true);
    expect(items.map((li) => li.querySelector('[data-plan-symbol-words]')?.textContent)).toContain('Vorlage · schon gezählt');
    // nothing to take while everything is counted
    expect(document.querySelector('[data-plan-symbol-actions]')).toBeNull();
    // the frames on the plan, with their numbers and words
    expect(all('[data-plan-symbol-proposal="gezaehlt"]')).toHaveLength(6);

    // into a new count: six open, four unmirrored
    fireEvent.change(one('[data-plan-symbol-target]'), { target: { value: '' } });
    expect(one('[data-plan-symbol-take="alle"]').textContent).toBe('Alle übernehmen (6)');
    expect(one('[data-plan-symbol-take="ungespiegelt"]').textContent).toBe('Nur ungespiegelte übernehmen (4)');
    expect(one('[data-plan-symbol-take="gewaehlt"]').hasAttribute('disabled')).toBe(true);
    // a click on a frame ticks it (no mark); the tick shows in the list and on the plan
    const mirrored = s.get().symbolSearch?.proposals.find((p) => p.fund.gespiegelt);
    if (!mirrored) throw new Error('kein gespiegelter Vorschlag');
    clickAt(s, mirrored.fund.mitte);
    expect(s.get().symbolSearch?.chosen[mirrored.id]).toBe(true);
    expect(one(`[data-plan-symbol-choose="${mirrored.id}"]`).getAttribute('aria-label')).toBe(`Vorschlag ${mirrored.nr} übernehmen`);
    expect((one(`[data-plan-symbol-choose="${mirrored.id}"]`) as HTMLInputElement).checked).toBe(true);
    expect(all('[data-plan-symbol-proposal][data-plan-symbol-chosen]')).toHaveLength(1);
    expect(one('[data-plan-symbol-take="gewaehlt"]').textContent).toBe('Gewählte übernehmen (1)');
    expect(s.markings.markups.length).toBe(before);

    fireEvent.click(one('[data-plan-symbol-take="ungespiegelt"]'));
    expect(document.querySelector('[data-plan-symbol-search]')).toBeNull();
    expect(s.markings.markups.length).toBe(before + 1);
    const made = s.selectedMarking() as Markup;
    expect(made).toMatchObject({ art: 'zaehlen', seite: 1, bezeichnung: 'Zählen 2', ebene: 'Türen' });
    expect(made.punkte).toHaveLength(4);
    expect(foundMarks(made)).toBe(4);
    expect(markupRow(made, undefined).formel).toBe('4 Zählmarken auf Seite 1, davon 4 aus Symbolsuche (bestätigt)');
    expect(warned.at(-1) ?? '').toContain('4 Zählmarken aus der Symbolsuche übernommen in „Zählen 2“.');
    expect(one('[data-plan-field="herkunft"]').textContent).toContain('4 Zählmarken, davon 4 aus Symbolsuche');
    // the four are the doors not mirrored: T 0.03, 0.05, 0.06, 0.07 (each mark in its door's swing)
    const swing = (tag: string) => {
      const d = DOORS.find((x) => x.tag === tag);
      if (!d) throw new Error(tag);
      const face = d.opens > 0 ? d.faces[1] : d.faces[0];
      const along = (d.from + d.to) / 2;
      const across = face + (d.opens * (d.to - d.from)) / 2;
      return d.wall === 'h' ? planPoint(along, across) : planPoint(across, along);
    };
    for (const tag of ['T 0.03', 'T 0.05', 'T 0.06', 'T 0.07']) expect(made.punkte.some((p) => Math.hypot(p.x - swing(tag).x, p.y - swing(tag).y) < 3), tag).toBe(true);

    act(() => s.undo());
    expect(s.markings.markups.length).toBe(before);
  }, 60000);

  it('in allen Seiten: eine gescannte Seite wird genannt, eine Tür im Maßstab 1:50 gefunden; „Verwerfen“ zählt nichts', async () => {
    // an invented three-page PDF: page 1 two doors (leaf line and arc) at 1:100, page 2 a scan (a picture only), page 3 a door at 1:50
    const k = 0.5522847;
    const door = (x: number, y: number) => `${x} ${y} m ${x} ${y + 1} l S ${x + 1} ${y} m ${x + 1} ${y + k} ${x + k} ${y + 1} ${x} ${y + 1} c S`;
    const M = 28.3464567;
    const page1 = `q ${M} 0 0 ${M} 80 120 cm 0 G 0.015 w ${door(5, 12)} ${door(11, 12)} 0 0 m 16 0 l S Q`;
    const page3 = `q ${M * 2} 0 0 ${M * 2} 120 160 cm 0 G 0.015 w ${door(2, 1)} Q`;
    const pdf = buildPdf([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R 5 0 R 8 0 R] /Count 3 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1190.55 841.89] /Resources << >> /Contents 4 0 R >>',
      { dict: '<< >>', daten: page1 },
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1190.55 841.89] /Resources << /XObject << /Im1 6 0 R >> >> /Contents 7 0 R >>',
      { dict: '<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 >>', daten: '\x80' },
      { dict: '<< >>', daten: 'q 1190 0 0 841 0 0 cm /Im1 Do Q' },
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1190.55 841.89] /Resources << >> /Contents 9 0 R >>',
      { dict: '<< >>', daten: page3 },
    ]);
    const s = await open('Drei Seiten.pdf', pdf, { markups: [], calibrations: new Map(), comments: [] });
    act(() => s.setTool('zaehlen'));
    fireEvent.click(one('[data-plan-symbol-start]'));
    fireEvent.click(one('[data-plan-symbol-scope="alle"]'));
    const at = (x: number, y: number): Point => ({ x: 80 + x * M, y: 120 + y * M });
    clickAt(s, at(4.95, 11.95));
    clickAt(s, at(6.05, 13.05));
    await waitFor(() => expect(one('[data-plan-symbol-search]').getAttribute('data-plan-symbol-search')).toBe('vorschlaege'), T_OUT);
    expect(all('[data-plan-symbol-item]').map((li) => li.textContent)).toEqual([
      expect.stringMatching(/^1 · S\. 1Vorlage100 % der Linien getroffen/),
      expect.stringMatching(/^2 · S\. 1gleich100 % der Linien getroffen/),
      expect.stringMatching(/^3 · S\. 3Maßstab 2,00100 % der Linien getroffen/),
    ]);
    expect(one('[data-plan-symbol-skipped]').textContent).toBe('Seite 2 hat keine Vektorgeometrie (Scan?): Dort wurde nicht gesucht.');
    // the scan itself as the page of the frame: said, not an empty result
    fireEvent.click(one('[data-plan-symbol-discard]'));
    expect(document.querySelector('[data-plan-symbol-search]')).toBeNull();
    expect(s.markings.markups).toHaveLength(0);
    act(() => s.goPage(2));
    await waitFor(() => expect(s.modelNow()).not.toBeNull(), T_OUT);
    fireEvent.click(one('[data-plan-symbol-start]'));
    clickAt(s, { x: 100, y: 100 });
    clickAt(s, { x: 300, y: 300 });
    await waitFor(() => expect(document.querySelector('[data-plan-symbol-refusal]')).not.toBeNull(), T_OUT);
    expect(one('[data-plan-symbol-refusal]').textContent).toBe('Die Seite hat keine Vektorgeometrie; auf einem Scan findet die Symbolsuche nichts.');
    expect(s.markings.markups).toHaveLength(0);
  }, 60000);
});
