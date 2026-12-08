// @vitest-environment jsdom
/**
 * The two tools of the right rail: PDF-Werkzeug and Wandler, each with its own sign after Info, its
 * name beside it in the open rail. A press shows the tool in the middle (the same shared parts the
 * tools on their own show), the middle's head says the tool's word; a second press closes it. A tool
 * needs no project: without one the middle shows it instead of the start page.
 */
import { useStack } from '@lv-studio/app-state';
import { closeProject } from '@lv-studio/gemeinsam/app';
import { select } from '@lv-studio/gemeinsam/dock';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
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
  await waitFor(() => expect(middle()?.querySelector(`[data-seite="${TOOL_PAGES.pdfTool}"] [data-plan-seite]`)).not.toBeNull(), T_OUT);
  expect(middle()?.querySelector('[data-frame-empty]')).toBeNull();
  expect(subject()).toBe('PDF-Werkzeug');
  expect(item('pdf-werkzeug').getAttribute('aria-pressed')).toBe('true');
  // No „zurück zum Baustein“: the tool's sign in the rail closes it.
  expect(middle()?.querySelector('[data-frame-page-back]')).toBeNull();

  // The Wandler takes its place: the shared Drehscheibe and the single Wandler, the head says „Wandler“.
  await act(async () => void fireEvent.click(item('wandler')));
  await waitFor(() => expect(middle()?.querySelector(`[data-seite="${TOOL_PAGES.converter}"] [data-wandlergrid-rahmen]`)).not.toBeNull(), T_OUT);
  expect(subject()).toBe('Wandler');
  expect(item('wandler').getAttribute('aria-pressed')).toBe('true');
  expect(item('pdf-werkzeug').getAttribute('aria-pressed')).toBe('false');
  // KA2.8: the Wandler is no block any more, so a table becomes GAEB here (Decision 8): Excel and CSV → GAEB go.
  const cell = (from: string) => [...(middle()?.querySelectorAll('[data-wandlergrid-rahmen] td') ?? [])].find((td) => td.querySelector('button')?.getAttribute('aria-label')?.startsWith(`${from} → GAEB (X8x):`));
  expect(cell('Excel (.xlsx)')?.getAttribute('data-geht')).toBe('ja');
  expect(cell('CSV')?.getAttribute('data-geht')).toBe('ja');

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
  // The Baukasten in the middle: the tool is not shown, its sign not pressed.
  act(() => useFrame.getState().set({ middle: 'baukasten' }));
  expect(item('wandler').getAttribute('aria-pressed')).toBe('false');
  await act(async () => void fireEvent.click(item('wandler')));
  await waitFor(() => expect(subject()).toBe('Wandler'), T_OUT);
  act(() => void fireEvent.click(item('wandler')));
  await waitFor(() => expect(subject()).toBe('LV-Ansicht'), T_OUT);
  expect(middle()?.querySelector(`[data-seite="${TOOL_PAGES.converter}"]`)).toBeNull();
}, 90000);
