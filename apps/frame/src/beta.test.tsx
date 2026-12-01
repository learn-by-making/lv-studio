// @vitest-environment jsdom
/**
 * The Beta's cut in the frame: the plus offers no Vergabe and no Abrechnung and
 * nothing from the palette; a project that has them opens them as before; the pages not in the Beta
 * are not opened and the status line says so; „Beta“ with the version stands in the top bar.
 */
import { useStack } from '@lv-studio/app-state';
import { closeProject, createTrade, LV_STUDIO_VERSION, navigate } from '@lv-studio/gemeinsam';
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
  useFrame.setState({ ...FRAME_START, legend: false, theme: 'hell', stationsView: 'stationen' });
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
  expect(document.querySelector('[data-frame-add-workflow-none]')?.textContent).toBe('Eigene Workflows und weitere Workflow-Vorlagen kommen nach der Beta.');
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
  await waitFor(() => expect(openTab()).toBe('LV-Erstellung'), T_OUT);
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
  for (const id of ['palette', 'ava', 'ki', 'bim', 'abrechnung', 'eigene-bausteine', 'preisdatenbank', 'formblaetter', 'termine', 'post']) {
    await act(async () => void navigate({ kind: 'werkzeug', id }));
    expect(useFrame.getState().page).toBeNull();
    expect(useFrame.getState().said).toMatch(/ist in der Beta nicht dabei \(in Vorbereitung\)\.$/);
  }
  await act(async () => void navigate({ kind: 'werkzeug', id: 'ueber' }));
  expect(useFrame.getState().page).toBe('ueber');
});

it('the start page offers exactly one example, Bürohaus Lindenhof, and no „Beispiel Lindenhof“ button', async () => {
  render(<FrameLayout search="" />);
  await waitFor(() => expect(document.querySelector('[data-frame-empty]')).toBeTruthy(), T_OUT);
  const examples = [...document.querySelectorAll('[data-frame-empty] .fr-beispiele li button')].map((b) => b.textContent);
  expect(examples).toEqual(['Bürohaus Lindenhof']);
  const buttons = [...document.querySelectorAll('[data-frame-empty] button')].map((b) => b.textContent);
  expect(buttons).not.toContain('Beispiel Lindenhof');
  expect(buttons).toEqual(['Neues Projekt', 'Projekt öffnen …', 'Bürohaus Lindenhof']);
});

it('„Beta“ with the version stands in the top bar, as a word', async () => {
  await demo();
  const mark = document.querySelector('[data-frame-beta]');
  expect(mark?.textContent).toBe(`Beta ${LV_STUDIO_VERSION}`);
  expect(mark?.getAttribute('title')).toBe(T.beta.markTip);
});
