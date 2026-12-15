// @vitest-environment jsdom
/**
 * The page of the Mengenfächer (B5.24) on Kita Lerchenbühl with the fictional demo wall list at IN:
 * three windows (Eingang · Filter · Ausgang, no Kürzel, no wires), a filter that marks its cells, a
 * value of „ohne Filter“ made a filter with one click, a value typed and its column found, a group of
 * the planner's own, and a second filter column that combines.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { demoWallListFile, loadExample, useStack, useStore, wallListToFan } from '@lv-studio/app-state';
import { readGroups } from '@lv-studio/mengenfaecher';
import { allBlocks, blockAt } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Design, DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { resetBlockSteps } from '../dock/block-steps.js';
import { TEXTS } from '../texts.js';
import { QuantityFanPage } from './mengenfaecher.js';

const FOLDER = fileURLToPath(new NodeURL('../../../../beispiele/kita-lerchenbuehl/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(FOLDER)) FILES[`kita-lerchenbuehl/${name}`] = new Uint8Array(readFileSync(join(FOLDER, name)));

const T_OUT = { timeout: 30000 };
const t = TEXTS.quantityFan;
const st = () => useStore.getState();
const RUNNING: Design = { ...BARE, services: { ...BARE.services, recalculate: () => st().generateLv() } };
let MF = '';
const config = () => blockAt(st().workflow, MF)?.config ?? {};
const groups = () => readGroups(config().groups);
const draw = () =>
  render(
    <DesignFrame value={RUNNING}>
      <QuantityFanPage block={MF} />
    </DesignFrame>,
  );
const click = (el: Element | null | undefined) => act(() => void fireEvent.click(el as HTMLElement));
const group = (id: string) => document.querySelector(`[data-mf-group="${id}"]`) as HTMLElement;
const positionNames = () => [...document.querySelectorAll('[data-mf-position] [data-mf-choose]')].map((b) => b.textContent);

beforeAll(async () => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  await loadExample('lerchenbuehl', FILES);
  await wallListToFan(demoWallListFile());
  const f = allBlocks(st().workflow).find((x) => x.block.definition === 'mengenfaecher');
  MF = f ? [...f.path, f.block.id].join('/') : '';
  await st().generateLv();
}, 60000);
beforeEach(() => resetBlockSteps());
afterEach(() => cleanup());

describe('the Mengenfächer’s page', () => {
  it('three windows side by side, Eingang · Filter · Ausgang, without Kürzel; the suggestion until a change', () => {
    draw();
    expect([...document.querySelectorAll('[data-block-window]')].map((w) => w.getAttribute('data-block-window'))).toEqual([
      t.windows.in,
      t.windows.filter,
      t.windows.out,
    ]);
    expect(document.querySelectorAll('[data-block-window-divider]')).toHaveLength(2);
    expect(document.querySelector('[data-kit-plaque]')).toBeNull();
    expect(document.querySelectorAll('[data-mf-in] [data-mf-row]')).toHaveLength(15);
    // A missing value is a word, never 0: W-15 has no Schalung.
    expect(document.querySelector('[data-mf-row="14"] [data-mf-missing]')?.textContent).toBe(t.missing);
    expect([...document.querySelectorAll('[data-mf-group]')].map((g) => g.getAttribute('data-mf-group'))).toEqual([
      'beton',
      'wandflaeche',
      'schalung',
      'anschluss-oben',
      'anschluss-unten',
    ]);
    expect(positionNames()).toEqual([
      'Beton STB-Wand 25',
      'Beton STB-Wand 30',
      'Beton STB-Wand 20',
      'Wandfläche',
      'Schalung',
      'Anschluss oben',
      'Anschluss unten',
    ]);
    expect(groups()).toBeUndefined();
  });

  it('a filter chosen marks its cells and pales the rows it does not take', () => {
    draw();
    const filter = [...group('beton').querySelectorAll('[data-mf-filter] [data-mf-choose]')].find((b) => b.textContent === 'STB-Wand 25');
    click(filter);
    expect(document.querySelectorAll('[data-mf-in] td[data-mf-hit]')).toHaveLength(6);
    expect(document.querySelectorAll('[data-mf-in] [data-mf-row]:not([data-mf-off])')).toHaveLength(6);
    expect(document.querySelectorAll('[data-mf-in] td[data-mf-qty]')).toHaveLength(6);
    expect(document.querySelector('[data-mf-in] th[data-mf-col="menge"]')?.textContent).toMatch(/^Wandfläche/);
    // The position of the filter is chosen in the Ausgang.
    expect(document.querySelector('[data-mf-position][aria-selected="true"]')?.textContent).toContain('Beton STB-Wand 25');
  });

  it('what no filter takes stays as „ohne Filter“; one click makes its value a filter, written into the config', async () => {
    draw();
    const rest = document.querySelector('[data-mf-rest] [data-mf-quick]');
    expect(rest?.textContent).toBe(t.quick('Attika'));
    click(rest);
    await waitFor(() => expect(groups()?.[0]?.by[0]?.values).toContain('Attika'), T_OUT);
    // No thickness can be read from „Attika“: its position has no quantity, said in a word.
    await waitFor(() => expect(positionNames()).toContain('Beton Attika'), T_OUT);
    const attika = [...document.querySelectorAll('[data-mf-position]')].find((r) => r.textContent?.includes('Beton Attika'));
    expect(attika?.querySelector('[data-mf-missing]')?.textContent).toBe(t.quantityMissing);
  });

  it('a typed value: the program says in which column it is; „+ Menge“ adds a group of her own', async () => {
    draw();
    // A second filter column combines: Geschoss, then the value „KG“ typed.
    const add = group('beton').querySelector('select') as HTMLSelectElement;
    act(() => void fireEvent.change(add, { target: { value: '+Geschoss' } }));
    await waitFor(() => expect(groups()?.[0]?.by.map((f) => f.columns)).toEqual([['Bezeichnung'], ['Geschoss']]), T_OUT);
    const field = group('beton').querySelector(`[data-mf-add] input`) as HTMLInputElement;
    act(() => void fireEvent.change(field, { target: { value: 'kg' } }));
    expect(group('beton').querySelector('[data-mf-found]')?.textContent).toBe(t.found(5, 'Geschoss'));
    act(() => void fireEvent.keyDown(field, { key: 'Enter' }));
    await waitFor(() => expect(groups()?.[0]?.by[1]?.values).toEqual(['KG']), T_OUT);
    await waitFor(() => expect(positionNames()).toContain('Beton STB-Wand 25, KG'), T_OUT);

    const name = document.querySelector(`[data-mf-new] input`) as HTMLInputElement;
    act(() => void fireEvent.change(name, { target: { value: 'Eckanschlüsse' } }));
    const column = document.querySelector(`[data-mf-new] select`) as HTMLSelectElement;
    const anschluss = [...column.options].find((o) => o.value.startsWith('Anschluss oben'))?.value ?? '';
    act(() => void fireEvent.change(column, { target: { value: anschluss } }));
    click(document.querySelector('[data-mf-new-add]'));
    await waitFor(() => expect(groups()?.map((g) => g.name)).toContain('Eckanschlüsse'), T_OUT);
    await waitFor(() => expect(positionNames()).toContain('Eckanschlüsse'), T_OUT);
  });
});
