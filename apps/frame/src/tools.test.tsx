// @vitest-environment jsdom
/**
 * The two tools of the right rail: PDF-Werkzeug and Wandler, each with its own sign after Info, its
 * name beside it in the open rail. A press shows the tool in the middle (the same shared parts the
 * tools on their own show), the middle's head says the tool's word; a second press closes it. A tool
 * needs no project: without one the middle shows it instead of the start page.
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { closeProject } from '@lv-studio/gemeinsam/app';
import { select } from '@lv-studio/gemeinsam/dock';
import { studioConverterDesk, studioPlanDesk } from '@lv-studio/gemeinsam/pages';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { floorPlanPdf } from '../../../packages/plaene/src/test-data/floor-plan.js';

// pdf.js only draws the picture; the vector model the tool marks on is the real one.
vi.mock('../../gemeinsam/src/pdf-display.js', () => ({
  openPdf: async () => ({
    numPages: 1,
    getPage: async () => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 1190.55 * scale, height: 841.89 * scale }),
      render: () => ({ promise: Promise.resolve(), cancel: () => undefined }),
    }),
  }),
}));
import { FRAME_START, useFrame } from './design.js';
import { FrameLayout, TOOL_PAGES } from './layout.js';
import { T } from './strings.js';

const T_OUT = { timeout: 30000 };

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  useFrame.setState({ ...FRAME_START });
});

afterEach(() => {
  cleanup();
  closeProject();
  select(null);
});

const item = (id: string) => document.querySelector(`[data-rail="right"] [data-rail-item="${id}"]`) as HTMLElement;
const middle = () => document.querySelector('[data-dock-middle]');
const subject = () => document.querySelector('[data-dock-middle-head] [data-window-subject]')?.textContent ?? null;

it('without a project: each tool opens in the middle with its word in the head, and closes again to the start page', async () => {
  render(<FrameLayout />);
  expect(middle()?.querySelector('[data-frame-empty]')).not.toBeNull();
  // Two signs in their own section after the project's windows; the program's three stand at the foot.
  const right = [...document.querySelectorAll('[data-rail="right"] [data-rail-item]')].map((b) => b.getAttribute('data-rail-item'));
  expect(right.slice(-5)).toEqual(['pdf-werkzeug', 'wandler', 'einstellungen', 'suche', 'info']);
  expect(item('pdf-werkzeug').getAttribute('aria-label')).toBe(T.rails.pdfTool);
  expect(item('wandler').getAttribute('aria-label')).toBe(T.rails.converter);
  expect(item('pdf-werkzeug').querySelector('svg')).not.toBeNull();
  expect(item('wandler').querySelector('svg')).not.toBeNull();
  expect(item('pdf-werkzeug').getAttribute('aria-pressed')).toBe('false');

  // The PDF-Werkzeug: the shared plan page, the head says „PDF-Werkzeug“.
  await act(async () => void fireEvent.click(item('pdf-werkzeug')));
  await waitFor(() => expect(middle()?.querySelector(`[data-seite="${TOOL_PAGES.pdfTool}"] [data-plan-page]`)).not.toBeNull(), T_OUT);
  expect(middle()?.querySelector('[data-frame-empty]')).toBeNull();
  expect(subject()).toBe('PDF-Werkzeug');
  expect(item('pdf-werkzeug').getAttribute('aria-pressed')).toBe('true');
  // No „zurück zum Baustein“: the tool's sign in the rail closes it.
  expect(middle()?.querySelector('[data-frame-page-back]')).toBeNull();

  // The Wandler takes its place: the shared converter parts (Quelle → Ziel), the head says „Wandler“.
  await act(async () => void fireEvent.click(item('wandler')));
  await waitFor(() => expect(middle()?.querySelector(`[data-seite="${TOOL_PAGES.converter}"] [data-converter-columns]`)).not.toBeNull(), T_OUT);
  expect(subject()).toBe('Wandler');
  expect(item('wandler').getAttribute('aria-pressed')).toBe('true');
  expect(item('pdf-werkzeug').getAttribute('aria-pressed')).toBe('false');
  // KA2.8: the Wandler is no block any more, so a table becomes GAEB here (Decision 8): Excel and CSV → GAEB go.
  await act(async () => void fireEvent.click(middle()?.querySelector('[data-converter-view="uebersicht"]') as HTMLElement));
  const cell = (from: string) => [...(middle()?.querySelectorAll('[data-converter-grid] td') ?? [])].find((td) => td.querySelector('button')?.getAttribute('aria-label')?.startsWith(`${from} → GAEB (X8x):`));
  expect(cell('Excel (.xlsx)')?.getAttribute('data-converter-goes')).toBe('ja');
  expect(cell('CSV')?.getAttribute('data-converter-goes')).toBe('ja');
  await act(async () => void fireEvent.click(middle()?.querySelector('[data-converter-view="umwandeln"]') as HTMLElement));

  // A second press closes it: the start page again.
  act(() => void fireEvent.click(item('wandler')));
  expect(middle()?.querySelector('[data-frame-empty]')).not.toBeNull();
  expect(item('wandler').getAttribute('aria-pressed')).toBe('false');
}, 90000);

it('with a project: a tool takes the middle, its press again gives the LV back (Lindenhof)', async () => {
  render(<FrameLayout search="?beispiel=lindenhof" />);
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
  await waitFor(() => expect(subject()).toBe('LV-Ansicht'), T_OUT);
  await act(async () => void fireEvent.click(item('wandler')));
  await waitFor(() => expect(middle()?.querySelector(`[data-seite="${TOOL_PAGES.converter}"]`)).not.toBeNull(), T_OUT);
  expect(subject()).toBe('Wandler');
  // The Baukasten filling the middle: the tool is not shown, its sign not pressed.
  act(() => void fireEvent.click(document.querySelector('[data-dock-top] [data-dock-toggle="baukasten"]') as HTMLElement));
  await waitFor(() => expect(useFrame.getState().kitLarge).toBe(true), T_OUT);
  expect(item('wandler').getAttribute('aria-pressed')).toBe('false');
  await act(async () => void fireEvent.click(item('wandler')));
  await waitFor(() => expect(subject()).toBe('Wandler'), T_OUT);
  act(() => void fireEvent.click(item('wandler')));
  await waitFor(() => expect(subject()).toBe('LV-Ansicht'), T_OUT);
  expect(middle()?.querySelector(`[data-seite="${TOOL_PAGES.converter}"]`)).toBeNull();
}, 90000);

it('the PDF-Werkzeug in LV-Studio: „Eigenschaften“ and „Gliederung“ show its marking and its layers, no LV tab (PF); the markings stay while the page is left', async () => {
  render(<FrameLayout search="?beispiel=lindenhof" />);
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
  await waitFor(() => expect(subject()).toBe('LV-Ansicht'), T_OUT);
  await act(async () => void fireEvent.click(item('pdf-werkzeug')));
  await waitFor(() => expect(middle()?.querySelector('[data-plan-page="leer"]')).not.toBeNull(), T_OUT);
  const session = studioPlanDesk.open('Grundriss_EG.pdf', floorPlanPdf());
  await waitFor(() => expect(middle()?.querySelector('[data-plan-workspace="Grundriss_EG.pdf"]')).not.toBeNull(), T_OUT);
  await waitFor(() => expect(session.modelNow()).not.toBeNull(), T_OUT);
  // the head still says the kind of view; undo, redo and save of the markings stand in the tool's bar
  expect(subject()).toBe('PDF-Werkzeug');
  expect(middle()?.querySelector('[data-plan-bar] [data-plan-action="rueckgaengig"]')).not.toBeNull();
  expect(middle()?.querySelector('[data-plan-lower] [data-plan-markings]')).not.toBeNull();
  // „Eigenschaften“ shows the document, „Gliederung“ its layers under the subject „Ebenen“
  const properties = () => document.querySelector('[data-window="eigenschaften"]') as HTMLElement;
  const outline = () => document.querySelector('[data-window="gliederung"]') as HTMLElement;
  await waitFor(() => expect(properties().querySelector('[data-plan-properties="dokument"]')).not.toBeNull(), T_OUT);
  await waitFor(() => expect(outline().querySelector('[data-plan-layers]')).not.toBeNull(), T_OUT);
  expect(outline().querySelector('[data-window-subject]')?.textContent).toBe('Ebenen');
  // a marking: its properties without a Status and without an LV tab (PF: no link to an OZ for now)
  act(() => {
    session.setTool('text');
    session.addPoint({ x: 200, y: 200 }, null);
  });
  const id = session.markings.markups[0]?.id ?? '';
  await waitFor(() => expect(properties().querySelector('[data-plan-properties="markierung"]')).not.toBeNull(), T_OUT);
  expect([...properties().querySelectorAll('[data-plan-properties-tab]')].map((x) => x.textContent)).toEqual(['Markierung', 'Messung', 'Maßstab']);
  expect(properties().querySelector('[data-plan-field="oz"]')).toBeNull();
  act(() => session.change(id, (m) => ({ ...m, bezeichnung: 'Hinweis Flur' })));
  // the tool's undo answers Ctrl+Z inside the tool (the event does not reach LV-Studio's own undo)
  const key = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true });
  const reached = vi.fn();
  document.addEventListener('keydown', reached);
  act(() => void middle()?.querySelector('[data-plan-canvas]')?.dispatchEvent(key));
  document.removeEventListener('keydown', reached);
  expect(session.markings.markups[0]?.bezeichnung).not.toBe('Hinweis Flur');
  expect(reached).not.toHaveBeenCalled();
  // closing the tool gives the windows back; opening it again finds the PDF and its marking
  act(() => void fireEvent.click(item('pdf-werkzeug')));
  await waitFor(() => expect(subject()).toBe('LV-Ansicht'), T_OUT);
  await waitFor(() => expect(properties().querySelector('[data-plan-properties]')).toBeNull(), T_OUT);
  expect(outline().querySelector('[data-plan-layers]')).toBeNull();
  await act(async () => void fireEvent.click(item('pdf-werkzeug')));
  await waitFor(() => expect(middle()?.querySelectorAll('[data-plan-row]').length).toBe(1), T_OUT);
  studioPlanDesk.close(session.id);
}, 90000);

it('the Wandler in LV-Studio: „Eigenschaften“ shows the conversion, the project’s files are offered, nothing reaches the project, and the conversion stays while the page is left', async () => {
  render(<FrameLayout search="?beispiel=lindenhof" />);
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
  await waitFor(() => expect(subject()).toBe('LV-Ansicht'), T_OUT);
  await act(async () => void fireEvent.click(item('wandler')));
  await waitFor(() => expect(middle()?.querySelector('[data-converter-columns]')).not.toBeNull(), T_OUT);
  // „Eigenschaften“ follows the tool: no conversion chosen yet
  await waitFor(() => expect(document.querySelector('[data-converter-properties="leer"]')).not.toBeNull(), T_OUT);
  // the main LV's result files of the last run are offered as sources (read only)
  await waitFor(() => expect(middle()?.querySelector('[data-converter-offered] [data-converter-size]')?.textContent).toBe('LV des Projekts, letzter Lauf'), T_OUT);
  // a fictional LV dropped on the page goes to the Wandler, not into the project
  const csv = new File(['OZ;Kurztext;Menge;Einheit;EP\n01.0010;Baustelle einrichten;1;psch;500\n01.0020;Sockelleiste;;m;\n02.0010;Bodenbelag Linoleum;286,4;m²;44,5\n'], 'Fremdes_LV.csv', { type: 'text/csv' });
  const page = middle()?.querySelector('[data-converter]') as HTMLElement;
  await act(async () => {
    page.dispatchEvent(Object.assign(new Event('drop', { bubbles: true }), { dataTransfer: { files: [csv], types: ['Files'] } }));
  });
  await waitFor(() => expect(middle()?.querySelector('[data-converter-lv-position="01.0020"]')?.textContent).toContain('fehlt'), T_OUT);
  await act(async () => void fireEvent.click(middle()?.querySelector('[data-converter-format="xlsx"]') as HTMLElement));
  await waitFor(() => expect(document.querySelector('[data-converter-type]')?.textContent).toBe('UmwandlungCSV → XLSX'), T_OUT);
  // nothing of it reached the project: no source, no position, no log line names the file
  expect(JSON.stringify(useStore.getState().project)).not.toContain('Fremdes_LV');
  expect(JSON.stringify(useStack.getState().stack)).not.toContain('Fremdes_LV');
  // leave the page and come back: the conversion is still there
  act(() => void fireEvent.click(item('wandler')));
  await waitFor(() => expect(subject()).toBe('LV-Ansicht'), T_OUT);
  expect(document.querySelector('[data-converter-type]')).toBeNull();
  await act(async () => void fireEvent.click(item('wandler')));
  await waitFor(() => expect(middle()?.querySelector('[data-converter-format="xlsx"]')?.getAttribute('aria-pressed')).toBe('true'), T_OUT);
  expect(studioConverterDesk.get().sources.map((s) => s.name)).toContain('Fremdes_LV.csv');
  act(() => void fireEvent.click(item('wandler')));
}, 90000);
