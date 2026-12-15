// @vitest-environment jsdom
/**
 * The Wandler's shared parts on their own (`PlainFrame` with the plain design, no engine): each target
 * an LV can go to is previewed in the look of its format, the PDF by the host's display where it has one;
 * a list that is no LV is a sheet; a file the Wandler cannot read says why in the report.
 */
import { ConverterDesk, targetsFor } from '@lv-studio/drehscheibe';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { PlainFrame } from '../../controls/design-core.js';
import { plainDesign } from '../../controls/design-plain.js';
import { ConverterProperties, ConverterWorkspace } from './index.js';
import { COLUMN_MIN, moveDivider, zoomStep, zoomWheel } from './workspace.js';

afterEach(cleanup);

const design = plainDesign('test', 't');
const LV = new TextEncoder().encode('OZ;Kurztext;Menge;Einheit;EP\n01.0010;Baustelle einrichten;1;psch;500\n01.0020;Mauerwerk Innenwand;;m²;\n02.0010;Bodenbelag Linoleum;286,4;m²;44,5\n');
const LIST = new TextEncoder().encode('Raum;Name;Fläche [m²]\n0.01;Flur;12,5\n0.02;Gruppenraum;48\n');

function show(desk: ConverterDesk, pdfView?: (b: Uint8Array) => ReactNode) {
  return render(
    <PlainFrame value={design}>
      <ConverterWorkspace desk={desk} {...(pdfView ? { pdfView } : {})} />
      <ConverterProperties desk={desk} />
    </PlainFrame>,
  );
}

const target = () => document.querySelector('[data-converter-preview="ziel"]') as HTMLElement | null;

describe('the Wandler’s parts', () => {
  it('preview every target of an LV in the look of its format', async () => {
    const desk = new ConverterDesk({ now: () => new Date(2026, 11, 8) });
    show(desk);
    await act(async () => desk.add([{ name: 'Fremdes_LV.csv', bytes: LV }]));
    const kinds: Record<string, string> = {};
    for (const t of targetsFor(desk.sourceOf(desk.currentConversion())).filter((x) => x.blocked === null)) {
      await act(async () => desk.target(t.format));
      await waitFor(() => expect(target(), t.format).not.toBeNull());
      kinds[t.format] = target()?.getAttribute('data-converter-preview-kind') ?? '';
      if (t.format === 'xlsx') expect(target()?.querySelector('[data-preview-column]')?.textContent).toBe('A');
      if (t.format === 'gaeb' || t.format === 'txt') expect(target()?.querySelector('[data-preview-line-number]')?.textContent).toBe('1');
      if (t.format === 'docx') expect(target()?.querySelector('[data-converter-word-paragraph], [data-converter-word-table]')).not.toBeNull();
      if (t.format === 'json') {
        // read back from the written project: the writer leaves a row without quantity out, and the report says so
        expect(target()?.querySelectorAll('[data-converter-lv-position]')).toHaveLength(2);
        expect(document.querySelector('[data-converter-report]')?.textContent).toMatch(/verworfen/);
      }
      if (t.format === 'pdf') expect(target()?.querySelector('[data-converter-pdf-note]')).not.toBeNull();
    }
    expect(kinds).toEqual({ xlsx: 'sheets', pdf: 'pdf', gaeb: 'text', docx: 'word', json: 'lv', txt: 'text' });
  });

  it('draw a PDF target with the host’s display where it has one', async () => {
    const desk = new ConverterDesk({ now: () => new Date(2026, 11, 8) });
    show(desk, (b) => <p data-test-pdf={String(b.length)}>PDF</p>);
    await act(async () => desk.add([{ name: 'Fremdes_LV.csv', bytes: LV }]));
    await act(async () => desk.target('pdf'));
    await waitFor(() => expect(document.querySelector('[data-test-pdf]')).not.toBeNull());
    expect(document.querySelector('[data-converter-pdf-note]')).toBeNull();
  });

  it('show a list that is no LV as a sheet, and say in the report why a file is not read', async () => {
    const desk = new ConverterDesk();
    show(desk);
    await act(async () => desk.add([{ name: 'Raumliste.csv', bytes: LIST }]));
    await waitFor(() => expect(document.querySelector('[data-converter-preview="quelle"]')?.getAttribute('data-converter-preview-kind')).toBe('sheets'));
    expect(document.querySelector('[data-converter-field="inhalt"]')?.textContent).toBe('2 Zeilen · 3 Spalten');
    await act(async () => desk.add([{ name: 'Archiv.zip', bytes: new Uint8Array([80, 75]) }]));
    // a second file joins the list; the conversion keeps its source until another is chosen
    expect(desk.sourceOf(desk.currentConversion())?.name).toBe('Raumliste.csv');
    act(() => desk.pick(desk.get().sources[1]?.id as string));
    await waitFor(() => expect(document.querySelector('[data-converter-line="fehler"]')?.textContent).toMatch(/⊗Fehler„\.zip“ liest der Wandler nicht/));
    expect(document.querySelector('[data-converter-source][data-converter-state="failed"] [data-converter-size]')?.textContent).toBe('nicht gelesen');
    // every target is blocked: grey, the reason only in its tooltip, no sentence under the buttons (NF12)
    const formats = [...document.querySelectorAll<HTMLButtonElement>('[data-converter-format]')];
    expect(formats.every((b) => b.disabled)).toBe(true);
    expect(formats[0]?.getAttribute('title')).toContain('Die Quelle ist nicht gelesen.');
    expect(document.querySelector('[data-converter-why]')?.textContent).toBe('');
  });

  it('moves the line between two columns: the neighbours share the move, none gets narrower than the minimum', () => {
    expect(moveDivider([200, 400, 400], 0, 50)).toEqual([250, 350, 400]);
    expect(moveDivider([200, 400, 400], 1, -100)).toEqual([200, 300, 500]);
    expect(moveDivider([200, 400, 400], 1, 900)).toEqual([200, 800 - COLUMN_MIN, COLUMN_MIN]);
    expect(moveDivider([200, 400, 400], 0, -900)).toEqual([COLUMN_MIN, 600 - COLUMN_MIN, 400]);
    // a pair too narrow for two minimum columns stays as it is
    expect(moveDivider([100, 100, 400], 0, 30)).toEqual([100, 100, 400]);
  });

  it('has two lines to drag between the three columns; the keys move them and „Pos1“ resets', () => {
    show(new ConverterDesk({ now: () => new Date(2026, 11, 8) }));
    const columns = document.querySelector('[data-converter-columns]') as HTMLElement;
    const lines = [...columns.querySelectorAll<HTMLElement>('[data-converter-divider]')];
    expect(lines).toHaveLength(2);
    expect(lines.map((l) => l.getAttribute('role'))).toEqual(['separator', 'separator']);
    expect(lines[0]?.getAttribute('aria-label')).toMatch(/Quelle/);
    const start = columns.style.gridTemplateColumns;
    // jsdom draws nothing: give the columns their widths
    const widths = [200, 400, 400];
    columns.querySelectorAll<HTMLElement>('[data-converter-column]').forEach((c, i) => {
      c.getBoundingClientRect = () => ({ width: widths[i] ?? 0 }) as DOMRect;
    });
    fireEvent.keyDown(lines[1] as HTMLElement, { key: 'ArrowRight' });
    expect(columns.style.gridTemplateColumns).toContain('416fr');
    expect(columns.style.gridTemplateColumns).toContain('384fr');
    fireEvent.keyDown(lines[1] as HTMLElement, { key: 'Home' });
    expect(columns.style.gridTemplateColumns).toBe(start);
  });

  it('zooms a preview by its buttons and by Ctrl or Alt with the wheel; a plain wheel scrolls', () => {
    expect(zoomStep(1, 1)).toBe(1.1);
    expect(zoomStep(1, -1)).toBe(0.9);
    expect(zoomStep(0.95, 1)).toBe(1);
    expect(zoomStep(3, 1)).toBe(3);
    expect(zoomStep(0.5, -1)).toBe(0.5);
    expect(zoomWheel(1, -100)).toBe(1.1);
    expect(zoomWheel(1, 100)).toBe(0.91);
    expect(zoomWheel(3, -100)).toBe(3);
    expect(zoomWheel(0.5, 100)).toBe(0.5);

    show(new ConverterDesk({ now: () => new Date(2026, 11, 8) }));
    const column = document.querySelector('[data-converter-column="vorschau-ziel"]') as HTMLElement;
    const value = () => column.querySelector('[data-converter-zoom-value]')?.textContent;
    const body = column.querySelector('[data-converter-body]') as HTMLElement;
    expect(value()).toBe('100 %');
    fireEvent.click(column.querySelector('[data-converter-zoom-in]') as HTMLElement);
    expect(value()).toBe('110 %');
    expect(column.querySelector('[data-converter-zoom]')?.getAttribute('data-converter-zoom')).toBe('110');
    fireEvent.wheel(body, { deltaY: -100 });
    expect(value()).toBe('110 %');
    fireEvent.wheel(body, { deltaY: -100, ctrlKey: true });
    expect(value()).toBe('121 %');
    fireEvent.wheel(body, { deltaY: 100, altKey: true });
    expect(value()).toBe('110 %');
    fireEvent.click(column.querySelector('[data-converter-zoom-value]') as HTMLElement);
    expect(value()).toBe('100 %');
    // the source's preview keeps its own zoom
    expect(document.querySelector('[data-converter-column="vorschau-quelle"] [data-converter-zoom-value]')?.textContent).toBe('100 %');
  });
});

describe('a conversion opened without its source (the standalone Wandler’s conversion file)', () => {
  it('says that the source is not loaded, names it, shows no preview, and takes the file chosen for it', async () => {
    const desk = new ConverterDesk({ now: () => new Date(2026, 11, 14) });
    show(desk);
    await act(async () => {
      await desk.restore([{ name: null, source: 'Fremdes_LV.csv', target: 'xlsx', phase: null }], { replace: true });
    });
    const awaited = document.querySelector('[data-converter-awaited]') as HTMLElement;
    expect(awaited.querySelector('[data-converter-awaited-state]')?.textContent).toBe('Quelldatei nicht geladen');
    expect(awaited.querySelector('[data-converter-awaited-name]')?.textContent).toContain('Fremdes_LV.csv');
    expect(awaited.querySelector('[data-converter-awaited-choose]')?.textContent).toBe('Quelldatei wählen …');
    // nothing pretends to be converted: no preview of either side, the target only as the setting it was
    expect(document.querySelector('[data-converter-preview]')).toBeNull();
    expect(document.querySelector('[data-converter-empty="ziel"]')?.textContent).toBe('Keine Quelle');
    expect(document.querySelector('[data-converter-convert]')?.hasAttribute('disabled')).toBe(true);
    // the file of that name, added in any way, becomes its source and the conversion is written
    await act(async () => desk.add([{ name: 'Fremdes_LV.csv', bytes: LV }]));
    expect(document.querySelector('[data-converter-awaited]')).toBeNull();
    await waitFor(() => expect(target()).not.toBeNull());
  });

  it('IFC as a target says that only writing is in preparation, the same before and after a source is chosen', async () => {
    const desk = new ConverterDesk({ now: () => new Date(2026, 11, 14) });
    show(desk);
    const ifc = () => document.querySelector('[data-converter-format="ifc"]') as HTMLButtonElement;
    const before = ifc().textContent;
    expect(before).toBe('IFCschreiben: in Vorbereitung');
    expect(ifc().getAttribute('aria-label')).toMatch(/schreibt noch kein IFC; lesen kann er IFC/);
    expect(ifc().disabled).toBe(true);
    await act(async () => desk.add([{ name: 'Fremdes_LV.csv', bytes: LV }]));
    expect(ifc().textContent).toBe(before);
  });
});
