// @vitest-environment jsdom
/**
 * NE5.4 (NC5 „Checks“), NF4: „Demo starten“ on the start page opens Kita Lerchenbühl without a run, the
 * window „Demo“ floating (no sign in a rail) and the windows of the left side closed; the first steps open
 * them by their signs. The walk does what each step asks, through the store, and sees the
 * window's progress follow — never ahead of the state. NF4b: „weiter“ does an open step through the same actions
 * (both examples walked by „weiter“ alone to the LV), and only moves on from a step done by hand. „Zeig mir, wo“ shows a
 * window or chooses a Baustein; the switch „Hinweise“ does not hide the window; closing it or
 * „Demo beenden“ ends the demo and leaves the project as it is.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import {
  type ExampleId,
  adoptEstimatedPrices,
  confirmBlockCheckpoint,
  confirmEstimatedPrices,
  demoBlocksIn,
  demoSteps,
  estimatedPricesOf,
  refreshMainLv,
  refreshNode,
  setBlockCheckpoint,
  useStack,
  useStore,
} from '@lv-studio/app-state';
import { closeProject } from '@lv-studio/gemeinsam/app';
import { demoNow, PROPERTIES_WINDOW_ID, select, selectionNow } from '@lv-studio/gemeinsam/dock';
import { mainLvBlock, reportId } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEMO_WINDOW_ID } from './demo-window.js';
import { setHintsOn } from '@lv-studio/gemeinsam/controls';
import { FRAME_START, useFrame } from './design.js';
import { BROWSER_WINDOW_ID, FILES_WINDOW_ID, FrameLayout, STATIONS_WINDOW_ID } from './layout.js';

const T_OUT = { timeout: 30000 };
const s = () => useStore.getState();

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  useFrame.setState({ ...FRAME_START, theme: 'hell' });
});

afterEach(() => {
  cleanup();
  closeProject();
  select(null);
});

const win = (id: string) => document.querySelector(`[data-window="${id}"]`) as HTMLElement | null;
const demoWin = () => win(DEMO_WINDOW_ID);
const states = () => [...(demoWin()?.querySelector('[data-demo-steps]')?.querySelectorAll('[data-demo-step]') ?? [])].map((e) => e.getAttribute('data-demo-step-state'));
const click = (el: Element | null | undefined) => act(() => void fireEvent.click(el as HTMLElement));
const rid = (definition: string, listType?: string) => {
  const f = demoBlocksIn(s().workflow, { definition, ...(listType ? { listType } : {}) })[0];
  if (!f) throw new Error(`kein Baustein ${definition}`);
  return reportId(f.path, f.block.id);
};

const ALL = 13;

/** Exactly the first `n` of the thirteen steps say „erledigt“ in the window. */
async function expectDone(n: number, where: string) {
  await waitFor(() => expect(states(), where).toEqual(Array.from({ length: ALL }, (_, i) => (i < n ? 'erledigt' : 'offen'))), T_OUT);
  expect(demoWin()?.querySelector('[data-demo-progress]')?.getAttribute('data-demo-progress')).toBe(`${n}/${ALL}`);
}

/** The first three steps: the left windows opened by their signs in the rail. */
async function openLeftWindows() {
  for (const id of [BROWSER_WINDOW_ID, STATIONS_WINDOW_ID, FILES_WINDOW_ID]) click(document.querySelector(`[data-rail="left"] [data-rail-item="${id}"]`));
  await waitFor(() => expect(win(FILES_WINDOW_ID)).toBeTruthy(), T_OUT);
}

/** The start page: „Beispiel laden“, then „Demo starten“ of an example (Kita Lerchenbühl). */
async function startFromThePage(example: ExampleId = 'lerchenbuehl') {
  render(<FrameLayout search="" />);
  await waitFor(() => expect(document.querySelector('[data-frame-example-load]')).toBeTruthy(), T_OUT);
  click(document.querySelector('[data-frame-example-load]'));
  click(document.querySelector(`[data-frame-example-entry="${example}"] [data-frame-example-demo]`));
  await waitFor(() => expect(demoWin()?.querySelector(`[data-demo-example="${example}"]`)).toBeTruthy(), T_OUT);
}

const read = (folder: string) => {
  const dir = fileURLToPath(new NodeURL(`../../../beispiele/${folder}/`, import.meta.url));
  const out: Record<string, Uint8Array> = {};
  for (const name of readdirSync(dir)) out[`${folder}/${name}`] = new Uint8Array(readFileSync(join(dir, name)));
  return out;
};

describe('the guided demo in the frame (NE5.4)', () => {
  it('„Demo starten“: nothing has run, the window „Demo“ floats, the left windows are closed and opened by the first steps', async () => {
    await startFromThePage();
    expect(useStack.getState().stack?.name).toBe('Kita Lerchenbühl');
    expect(s().runReport).toBeNull();
    expect(s().project?.positions ?? []).toEqual([]);
    expect(demoWin()?.getAttribute('data-window-mode')).toBe('float');
    expect(document.querySelector(`[data-rail-item="${DEMO_WINDOW_ID}"]`)).toBeNull();
    expect(win(BROWSER_WINDOW_ID)).toBeNull();
    expect(win(STATIONS_WINDOW_ID)).toBeNull();
    expect(win(FILES_WINDOW_ID)).toBeNull();
    await expectDone(0, 'Start');
    expect(demoWin()?.querySelector('[data-demo-current]')?.getAttribute('data-demo-current')).toBe('projekt');
    // Nothing on screen to point at in jsdom: the window says the step itself.
    expect(demoWin()?.querySelector('[data-demo-text]')).toBeTruthy();
    expect(demoWin()?.textContent).not.toMatch(/Station/);
    // „Zeig mir, wo“ on a window's sign opens nothing: opening it is the step.
    click(demoWin()?.querySelector('[data-demo-show]'));
    expect(win(BROWSER_WINDOW_ID)).toBeNull();
    await openLeftWindows();
    await expectDone(3, 'linke Fenster');
  }, 60_000);

  it('walks every step by doing what it asks; the progress follows the state; „weiter“ does not do a step done by hand again', async () => {
    await startFromThePage();
    await openLeftWindows();
    await expectDone(3, 'Start');
    // The first three are done by hand: „weiter“ only moves on.
    click(demoWin()?.querySelector('[data-demo-next]'));
    click(demoWin()?.querySelector('[data-demo-next]'));
    click(demoWin()?.querySelector('[data-demo-next]'));
    expect(demoNow().at).toBe(3);
    expect(demoWin()?.querySelector('[data-demo-current]')?.getAttribute('data-demo-current')).toBe('raumliste');
    await expectDone(3, 'weiter');
    await act(async () => void (await refreshNode(rid('liste', 'raeume'))));
    await expectDone(4, 'Raumliste');
    // Done by hand: „weiter“ does not run it again, it moves on (NF4b).
    const report = s().runReport;
    click(demoWin()?.querySelector('[data-demo-next]'));
    expect(demoNow().at).toBe(4);
    expect(s().runReport).toBe(report);
    click(demoWin()?.querySelector('[data-demo-back]'));
    expect(demoNow().at).toBe(3);
    await act(async () => void (await refreshNode(rid('liste', 'tueren'))));
    await expectDone(5, 'Türliste');
    await act(async () => void (await refreshNode(rid('flaechengewerke'))));
    await expectDone(6, 'Flächengewerke');
    await act(async () => void (await refreshNode(rid('list2lv'))));
    await expectDone(7, 'Listen → Positionen');
    await act(async () => void (await refreshMainLv()));
    await expectDone(8, 'LV erzeugen');
    act(() => {
      const p = (s().project?.positions ?? []).find((x) => !x.flags.isRemoved && x.source.quantity > 0);
      if (!p) throw new Error('keine Position mit Menge');
      s().requestUnlock({ positionKey: p.key, field: 'quantity' });
      s().applyManualValue(12.5, 'Aufmaß');
    });
    await expectDone(9, 'von Hand');
    act(() => setBlockCheckpoint(rid('list2lv'), true));
    await expectDone(9, 'Prüfpunkt gesetzt');
    act(() => confirmBlockCheckpoint(rid('list2lv')));
    await expectDone(10, 'Prüfpunkt bestätigt');
    await act(async () => void (await s().priceDatabaseExampleShow(true, read('preisdatenbank'))));
    act(() => s().kitJump(mainLvBlock(s().workflow)?.path ?? []));
    act(() => void s().addBlockToWorkflow('schaetzpreise', { level: true }));
    await expectDone(11, 'Schätzpreise eingefügt');
    await act(async () => void (await refreshNode(rid('schaetzpreise'))));
    await expectDone(11, 'Schätzpreise gelaufen');
    const at = rid('schaetzpreise');
    const proposal = estimatedPricesOf(s(), at)?.vorschlaege.find((v) => v.vorschlag !== null);
    if (!proposal) throw new Error('kein Vorschlag');
    act(() => {
      confirmEstimatedPrices(at, [proposal.positionKey]);
      adoptEstimatedPrices(at);
    });
    await expectDone(12, 'Schätzpreis');
    await act(async () => void (await refreshNode(rid('lv-ausgeben'))));
    await expectDone(13, 'LV ausgeben');
    await waitFor(() => expect(demoWin()?.querySelector('[data-demo-progress]')?.textContent).toMatch(/^Alle Schritte erledigt/), T_OUT);
  }, 180_000);

  for (const example of ['lerchenbuehl', 'kiebitzhang'] as const) {
    it(`${example}: „weiter“ alone walks the demo to its end, every step done and the LV there (NF4b)`, async () => {
      await startFromThePage(example);
      const all = demoSteps(example).length;
      for (let i = 0; i < all; i++) {
        expect(demoNow().at, `Schritt ${i + 1}`).toBe(i);
        const id = demoSteps(example)[i]?.id;
        expect(demoWin()?.querySelector('[data-demo-current]')?.getAttribute('data-demo-current')).toBe(id);
        click(demoWin()?.querySelector('[data-demo-next]'));
        // The step is done, then the next one is shown; the last one stays.
        await waitFor(() => expect(states()[i], id).toBe('erledigt'), T_OUT);
        await waitFor(() => expect(demoNow().busy, id).toBe(false), T_OUT);
        expect(demoNow().refused, id).toBeNull();
        expect(demoNow().at, id).toBe(Math.min(i + 1, all - 1));
      }
      await waitFor(() => expect(states()).toEqual(Array.from({ length: all }, () => 'erledigt')), T_OUT);
      expect(demoWin()?.querySelector('[data-demo-progress]')?.getAttribute('data-demo-progress')).toBe(`${all}/${all}`);
      expect((s().project?.positions ?? []).filter((p) => !p.flags.isRemoved).length).toBeGreaterThan(0);
      expect(mainLvBlock(s().workflow)).toBeTruthy();
      // At the end „weiter“ has nothing more to do.
      expect(demoWin()?.querySelector<HTMLButtonElement>('[data-demo-next]')?.disabled).toBe(true);
    }, 240_000);
  }

  it('„weiter“ on a step that cannot run says why and stays', async () => {
    await startFromThePage('kiebitzhang');
    // „Menge von Hand“ before any run: there is no position yet, so „weiter“ refuses and says so (the
    // Leistungsfächer's ↻ was this case until B5.24 postponed it).
    click(demoWin()?.querySelector('[data-demo-step="von-hand"]'));
    const at = demoNow().at;
    click(demoWin()?.querySelector('[data-demo-next]'));
    await waitFor(() => expect(demoWin()?.querySelector('[data-demo-refused="keinePosition"]')?.textContent).not.toBe(''), T_OUT);
    expect(demoNow().at).toBe(at);
    expect(s().runReport).toBeNull();
    // Another step chosen: the reason goes.
    click(demoWin()?.querySelector('[data-demo-back]'));
    expect(demoWin()?.querySelector('[data-demo-refused]')).toBeNull();
  }, 60_000);

  it('„Zeig mir, wo“ shows the step’s window or chooses its Baustein; the switch „Hinweise“ does not hide the window', async () => {
    await startFromThePage();
    // Step 4: the „Liste“ of the rooms, in „Planung auswerten“, chosen for „Eigenschaften“.
    click(demoWin()?.querySelector('[data-demo-step="raumliste"]'));
    click(demoWin()?.querySelector('[data-demo-show]'));
    await waitFor(() => {
      const sel = selectionNow();
      expect(sel?.kind === 'block' ? sel.reportId : null).toBe(rid('liste', 'raeume'));
    }, T_OUT);
    expect(useStack.getState().activeNode).toBe('wf-planning');
    await waitFor(() => expect(win(PROPERTIES_WINDOW_ID)).toBeTruthy(), T_OUT);
    expect(demoWin()).toBeTruthy();
    // Step 10: the Prüfpunkt is set in „Eigenschaften“, in every view: its Baustein is chosen as any other.
    click(demoWin()?.querySelector('[data-demo-step="pruefpunkt"]'));
    click(demoWin()?.querySelector('[data-demo-show]'));
    await waitFor(() => {
      const sel = selectionNow();
      expect(sel?.kind === 'block' ? [sel.reportId, sel.view ?? 'normal'] : null).toEqual([rid('list2lv'), 'normal']);
    }, T_OUT);
    await waitFor(() => expect(win(PROPERTIES_WINDOW_ID)?.querySelector('[data-node-checkpoint-settings] [role="switch"]:not(:disabled)')).toBeTruthy(), T_OUT);
    // Hints off: the demo stays.
    act(() => setHintsOn(false));
    expect(demoWin()?.querySelector('[data-demo-text]')).toBeTruthy();
    act(() => setHintsOn(true));
  }, 60_000);

  it('„Demo beenden“ and closing the window end the demo; the project stays as it is', async () => {
    await startFromThePage();
    await openLeftWindows();
    await act(async () => void (await refreshNode(rid('liste', 'raeume'))));
    await expectDone(4, 'Raumliste');
    const workflow = s().workflow;
    click(demoWin()?.querySelector('[data-demo-end]'));
    await waitFor(() => expect(demoWin()).toBeNull(), T_OUT);
    expect(demoNow().example).toBeNull();
    expect(useStack.getState().stack?.name).toBe('Kita Lerchenbühl');
    expect(s().workflow).toBe(workflow);
    expect(s().runReport?.ran).toContain(rid('liste', 'raeume'));
    // Again from the start page, then closed by its ×.
    cleanup();
    closeProject();
    await startFromThePage();
    click(demoWin()?.querySelector('[data-window-close]'));
    await waitFor(() => expect(demoNow().example).toBeNull(), T_OUT);
    expect(useStack.getState().stack?.name).toBe('Kita Lerchenbühl');
  }, 90_000);
});
