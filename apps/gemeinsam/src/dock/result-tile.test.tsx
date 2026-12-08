// @vitest-environment jsdom
import { useStore } from '@lv-studio/app-state';
import type { RunReport, Workflow } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { closeFilePreview, FilePreviewWindows } from './file-preview.js';
import { NodeResults, ResultFormatChoice, showResultTiles } from './result-tile.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const t = TEXTS.results;

const inner: Workflow = {
  id: 'i',
  name: 'Mengen',
  blocks: [
    { id: 'eingang-1', definition: 'eingang', config: { kinds: ['list'] } },
    { id: 'flg', definition: 'flaechengewerke', config: {} },
    { id: 'ausgang-1', definition: 'ausgang', config: { kinds: ['positions'] } },
  ],
  connections: [
    { from: 'eingang-1', to: 'flg', fromPort: 'list', toPort: 'list' },
    { from: 'flg', to: 'ausgang-1', fromPort: 'positions', toPort: 'positions' },
  ],
};
const workflow: Workflow = {
  id: 'w',
  name: 'Bodenbelag',
  blocks: [
    { id: 'raum', definition: 'liste', label: 'Raumliste', config: { listType: 'raeume' } },
    { id: 'wf-mengen', definition: 'workflow', label: 'Mengen', config: { workflow: inner, kinds: { in: ['list'], out: ['positions'] } } },
  ],
  connections: [{ from: 'raum', to: 'wf-mengen', fromPort: 'list', toPort: 'list' }],
};
const report: RunReport = {
  ran: ['raum', 'wf-mengen/flg'],
  skipped: [],
  cyclic: false,
  outputs: new Map<string, Record<string, unknown[]>>([
    ['raum', { list: [{ id: 'R1', name: 'Büro' }] }],
    ['wf-mengen/flg', { positions: [{ titles: [], proposals: [{ positionNumber: '01.0010', shortText: 'Linoleum', quantity: 12, unit: 'm²', unitPrice: null }], warnings: [] }] }],
  ]),
};

const draw = (id: string) =>
  render(
    <DesignFrame value={BARE}>
      <NodeResults id={id} />
      <FilePreviewWindows />
    </DesignFrame>,
  );

beforeEach(() => {
  showResultTiles(true);
  useStore.setState({ workflow, kitPath: [], runReport: null });
});
afterEach(() => cleanup());

describe('result tiles under a node', () => {
  it('a block: nothing before a run, then a tile with miniature and name; one click opens the preview', async () => {
    draw('raum');
    expect(document.querySelector('[data-result-tiles]')).toBeNull();
    act(() => useStore.setState({ runReport: report }));
    const tile = document.querySelector('[data-result-tiles="raum"] [data-result-tile]') as HTMLElement;
    expect(tile.getAttribute('data-result-tile')).toMatch(/_Raumliste_Liste\.xlsx$/);
    expect(tile.querySelector('[data-result-thumb="table"]')?.textContent).toContain('Büro');
    expect(tile.querySelector('[data-result-name]')?.textContent).toBe('Raumliste_Liste.xlsx');
    fireEvent.click(tile);
    await act(async () => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    });
    const name = tile.getAttribute('data-result-tile') as string;
    expect(screen.getByRole('dialog', { name: t.previewTitle(name) })).toBeTruthy();
    closeFilePreview(name);
  });

  it('a Workflow node lists in and out: words before the first run, file names after it', () => {
    draw('wf-mengen');
    const list = () => document.querySelector('[data-result-node-files="wf-mengen"]') as HTMLElement;
    expect(list().querySelectorAll('[data-result-placeholder]').length).toBeGreaterThan(0);
    expect(list().querySelector('[data-result-file]')).toBeNull();
    act(() => useStore.setState({ runReport: report }));
    const names = [...list().querySelectorAll('[data-result-file]')].map((x) => x.textContent);
    expect(names).toEqual(['Raumliste_Liste.xlsx', 'Flaechengewerke_Positionen.xlsx']);
  });

  it('the switch hides every tile', () => {
    useStore.setState({ runReport: report });
    draw('raum');
    expect(document.querySelector('[data-result-tiles]')).toBeTruthy();
    act(() => showResultTiles(false));
    expect(document.querySelector('[data-result-tiles]')).toBeNull();
    act(() => showResultTiles(true));
  });

  it('„Ergebnis … als“ chooses the format of an output; the tile follows', () => {
    useStore.setState({ runReport: report });
    render(
      <DesignFrame value={BARE}>
        <ResultFormatChoice id="raum" />
        <NodeResults id="raum" />
      </DesignFrame>,
    );
    const select = screen.getByRole('combobox', { name: t.formatFor('Liste') }) as HTMLSelectElement;
    expect(select.value).toBe('xlsx');
    fireEvent.change(select, { target: { value: 'csv' } });
    expect(useStore.getState().workflow.blocks.find((b) => b.id === 'raum')?.resultFormats).toEqual({ list: 'csv' });
    expect(document.querySelector('[data-result-tile]')?.getAttribute('data-result-tile')).toMatch(/.csv$/);
  });
});
