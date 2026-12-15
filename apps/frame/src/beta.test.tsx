// @vitest-environment jsdom
/**
 * The Beta's cut in the frame: the plus offers no Vergabe and no Abrechnung and
 * nothing from the palette; a project that has them still opens them; the pages not in the Beta
 * are not opened and the status line says so; „Beta“ with the version stands at the right of the status line.
 */
import { useStack } from '@lv-studio/app-state';
import { closeProject, createTrade } from '@lv-studio/gemeinsam/app';
import { LV_STUDIO_VERSION } from '@lv-studio/gemeinsam/controls';
import { navigate } from '@lv-studio/gemeinsam/dock';
import { betaCutOn, setBetaCut } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FRAME_START, useFrame } from './design.js';
import { chooseTrade, FrameLayout } from './layout.js';
import { T } from './strings.js';

const T_OUT = { timeout: 30000 };

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  useFrame.setState({ ...FRAME_START, legend: false, theme: 'hell', stationsView: 'ablauf' });
  setBetaCut(true);
});

afterEach(() => {
  cleanup();
  closeProject();
  setBetaCut(true);
});

async function demo() {
  render(<FrameLayout search="?beispiel=lindenhof" />);
  await waitFor(() => expect(useStack.getState().activeTrack).toContain('lv-erstellung'), T_OUT);
  await waitFor(() => expect(document.querySelector('[data-workflow-tab]')).toBeTruthy(), T_OUT);
  await waitFor(() => expect(useStack.getState().activeNode).not.toBeNull(), T_OUT);
}

const openTab = () => document.querySelector('[data-top-tabs-list] [data-top-tab][aria-selected="true"]')?.querySelector('[data-top-tab-label]')?.textContent ?? null;
const plus = () => document.querySelector('[data-frame-add-workflow-button]') as HTMLElement;

it('is on by default', () => {
  expect(betaCutOn()).toBe(true);
});

it('the plus offers no Vergabe, no Abrechnung and nothing from the palette, and says why it is empty', async () => {
  await demo();
  act(() => void fireEvent.click(plus()));
  expect(document.querySelectorAll('[data-frame-add-workflow-item]')).toHaveLength(0);
  expect(document.querySelector('[data-frame-add-workflow-none]')?.textContent).toBe('Vergabe und Abrechnung: in Vorbereitung');
  // A fact, not a button that waits.
  expect(document.querySelector('[data-frame-add-workflow-none]')?.tagName).toBe('P');
  expect(document.querySelector('[data-frame-add-workflow-palette-group]')).toBeNull();
  expect(document.querySelector('[data-frame-add-workflow-file]')).toBeNull();
  expect(document.querySelector('[data-frame-add-workflow-line]')).toBeNull();
});

it('a project that has a Vergabe opens it as before', async () => {
  await demo();
  // Made before the cut (as an older project brings it), then the cut is on again.
  setBetaCut(false);
  await act(async () => void navigate({ kind: 'workflow', phase: 'vergabe', track: null, trade: 'bodenbelag', station: null }));
  setBetaCut(true);
  await waitFor(() => expect(openTab()).toBe('Vergabe'), T_OUT);
  const lv = useStack.getState().stack?.tracks.find((t) => t.phase === 'lv-erstellung');
  if (!lv) throw new Error('keine LV-Erstellung');
  await act(async () => void navigate({ kind: 'workflow', phase: 'lv-erstellung', track: lv.id, trade: 'bodenbelag', station: null }));
  // NF1: the open tab is a Workflow of the LV-Erstellung, by its own name.
  await waitFor(() => expect(document.querySelector('[data-top-tabs-list] [data-top-tab][aria-selected="true"]')?.getAttribute('data-track')).toBe(lv.id), T_OUT);
  const vergabe = useStack.getState().stack?.tracks.find((t) => t.phase === 'vergabe');
  if (!vergabe) throw new Error('keine Vergabe');
  await act(async () => void navigate({ kind: 'workflow', phase: 'vergabe', track: vergabe.id, trade: 'bodenbelag', station: null }));
  await waitFor(() => expect(openTab()).toBe('Vergabe'), T_OUT);
});

it('another LV without the open Abrechnung: one line that says it is not in the Beta, no button', async () => {
  await demo();
  setBetaCut(false);
  await act(async () => void navigate({ kind: 'workflow', phase: 'bau', track: null, trade: 'bodenbelag', station: null, node: null }));
  setBetaCut(true);
  await waitFor(() => expect(openTab()).toBe('Abrechnung'), T_OUT);
  let paint = '';
  act(() => {
    const reason = createTrade('Maler');
    if (reason) throw new Error(reason);
    paint = useStack.getState().stack?.trades.at(-1)?.id ?? '';
  });
  const before = useStack.getState().stack?.tracks.length ?? 0;
  await act(async () => chooseTrade(paint));
  expect(document.querySelector('[data-frame-missing-beta]')?.textContent).toBe(T.beta.workflowOut('Abrechnung'));
  expect(document.querySelector('[data-frame-missing-create]')).toBeNull();
  expect(useStack.getState().stack?.tracks.length).toBe(before);
});

it('a page not in the Beta is not opened, the status line says so; a page in it opens', async () => {
  await demo();
  for (const id of ['palette', 'ava', 'ki', 'bim', 'abrechnung', 'eigene-bausteine', 'formblaetter', 'termine', 'post']) {
    await act(async () => void navigate({ kind: 'werkzeug', id }));
    expect(useFrame.getState().page).toBeNull();
    expect(useFrame.getState().said).toMatch(/ist in der Beta nicht dabei \(in Vorbereitung\)\.$/);
  }
  await act(async () => void navigate({ kind: 'werkzeug', id: 'ueber' }));
  expect(useFrame.getState().page).toBe('ueber');
  // NB4.4: the Preisdatenbank is in the Beta.
  await act(async () => void navigate({ kind: 'werkzeug', id: 'preisdatenbank' }));
  expect(useFrame.getState().page).toBe('preisdatenbank');
});

it('the start page offers two examples, Kita Lerchenbühl (KA3) and Realschule Am Kiebitzhang (NE4), behind „Beispiel laden“ beside new and open, and no „Beispiel Lindenhof“ button', async () => {
  render(<FrameLayout search="" />);
  await waitFor(() => expect(document.querySelector('[data-frame-empty]')).toBeTruthy(), T_OUT);
  const buttons = [...document.querySelectorAll('[data-frame-empty] > .fr-reihe button')].map((b) => b.textContent);
  expect(buttons).not.toContain('Beispiel Lindenhof');
  expect(buttons).toEqual(['Neues Projekt', 'Projekt öffnen …', 'Beispiel laden']);
  // Two examples: the button opens their list, each with what it shows.
  const load = document.querySelector('[data-frame-empty] [data-frame-example-load]') as HTMLElement;
  expect(load.getAttribute('aria-expanded')).toBe('false');
  expect(document.querySelector('[data-frame-empty] .fr-beispiele')).toBeNull();
  act(() => void fireEvent.click(load));
  const names = [...document.querySelectorAll('[data-frame-empty] .fr-beispiele li strong')].map((b) => b.textContent);
  expect(names).toEqual(['Kita Lerchenbühl', 'Realschule Am Kiebitzhang']);
  // NE5.1: each in two ways, as a demo and finished.
  for (const li of document.querySelectorAll('[data-frame-empty] .fr-beispiele li')) {
    expect([...li.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Demo starten', 'Fertiges Beispiel ansehen']);
  }
});

it('„Fertiges Beispiel ansehen“ loads Kita Lerchenbühl through the example path', async () => {
  render(<FrameLayout search="" />);
  await waitFor(() => expect(document.querySelector('[data-frame-example-load]')).toBeTruthy(), T_OUT);
  act(() => void fireEvent.click(document.querySelector('[data-frame-example-load]') as HTMLElement));
  const lerchenbuehl = document.querySelector('[data-frame-example-entry="lerchenbuehl"] [data-frame-example-finished]') as HTMLElement;
  act(() => void fireEvent.click(lerchenbuehl));
  await waitFor(() => expect(useStack.getState().activeTrack).toContain('lv-erstellung'), T_OUT);
  expect(useStack.getState().stack?.name).toBe('Kita Lerchenbühl');
  await waitFor(() => expect(document.querySelector('[data-frame-empty]')).toBeNull(), T_OUT);
});

it('with the cut off and several examples bundled, „Beispiel laden“ opens their list', async () => {
  setBetaCut(false);
  render(<FrameLayout search="" />);
  await waitFor(() => expect(document.querySelector('[data-frame-example-load]')).toBeTruthy(), T_OUT);
  const load = document.querySelector('[data-frame-example-load]') as HTMLElement;
  if (!document.querySelector('[data-frame-example-load]')) return; // this checkout bundles no example
  expect(load.getAttribute('aria-expanded')).toBe('false');
  expect(document.querySelector('[data-frame-empty] .fr-beispiele')).toBeNull();
  act(() => void fireEvent.click(load));
  expect(load.getAttribute('aria-expanded')).toBe('true');
  const names = [...document.querySelectorAll('[data-frame-empty] .fr-beispiele li strong')].map((b) => b.textContent);
  expect(names).toContain('Kita Lerchenbühl');
  expect(names).toContain('Bürohaus Lindenhof');
  expect(names.length).toBeGreaterThan(1);
});

it('„Beta“ with the version stands at the right of the status line, as a word', async () => {
  await demo();
  const mark = document.querySelector('[data-status-line] [data-status-part="ende"] [data-frame-beta]');
  expect(mark?.textContent).toBe(`Beta ${LV_STUDIO_VERSION}`);
  expect(mark?.getAttribute('title')).toBe(T.beta.markTip);
});
