// @vitest-environment jsdom
import { useStore } from '@lv-studio/app-state';
import { zipDirectory } from '@lv-studio/datei';
import type { RunReport, Workflow } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { closeHint, FloatingHint, setHintsOn } from '../controls/hint.js';
import { DownloadAllButton, NodeDownload, ResultsBar } from './results.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const handed: { name: string; content: Uint8Array | string; type: string }[] = [];
vi.mock('../controls/download.js', () => ({
  download: (name: string, content: Uint8Array | string, type: string) => handed.push({ name, content, type }),
}));

const t = TEXTS.results;

const workflow: Workflow = {
  id: 'w',
  name: 'Bodenbelag',
  blocks: [
    { id: 'raum', definition: 'liste', config: { listType: 'raeume' } },
    {
      id: 'wf-mengen',
      definition: 'workflow',
      label: 'Mengen',
      config: {
        workflow: {
          id: 'i',
          name: 'Mengen',
          blocks: [
            { id: 'flg', definition: 'flaechengewerke', config: {} },
            { id: 'txt', definition: 'projektbeschreibung', label: 'Text', config: {} },
          ],
          connections: [],
        },
      },
    },
  ],
  connections: [],
};

const report: RunReport = {
  ran: ['raum', 'wf-mengen/flg', 'wf-mengen/txt'],
  skipped: [],
  cyclic: false,
  outputs: new Map<string, Record<string, unknown[]>>([
    ['raum', { list: [{ id: 'R1', name: 'Büro' }] }],
    ['wf-mengen/flg', { list: [{ id: 'R2', name: 'Flur' }] }],
    ['wf-mengen/txt', { text: ['Bauvorhaben Lindenhof'] }],
  ]),
};

const draw = (part: React.ReactNode) => render(<DesignFrame value={BARE}>{part}</DesignFrame>);

beforeEach(() => {
  handed.length = 0;
  useStore.setState({ workflow, kitPath: [], runReport: null });
});
afterEach(() => cleanup());

describe('result downloads', () => {
  it('shows ⤓ only after a run', () => {
    draw(<NodeDownload id="raum" />);
    expect(document.querySelector('[data-result-download]')).toBeNull();
    cleanup();
    useStore.setState({ runReport: report });
    draw(<NodeDownload id="raum" />);
    expect(document.querySelector('[data-result-download="raum"]')?.textContent).toBe(t.downloadSign);
  });

  it('⤓ on a block hands out its one file; on a Workflow node a ZIP of everything inside', () => {
    useStore.setState({ runReport: report });
    draw(
      <>
        <NodeDownload id="raum" />
        <NodeDownload id="wf-mengen" />
      </>,
    );
    fireEvent.click(document.querySelector('[data-result-download="raum"]') as HTMLElement);
    expect(handed[0]?.name).toMatch(/_Liste_Liste\.xlsx$/);
    fireEvent.click(screen.getByRole('button', { name: t.downloadNode('Mengen') }));
    expect(handed[1]?.name).toMatch(/Mengen\.zip$/);
    const names = zipDirectory(handed[1]?.content as Uint8Array).map((e) => e.name);
    expect(names).toHaveLength(2);
    expect(names.some((n) => n.endsWith('.txt'))).toBe(true);
  });

  it('„alles herunterladen“: one ZIP with a folder per Workflow node; disabled before a run', () => {
    draw(<DownloadAllButton />);
    expect((document.querySelector('[data-result-download-all]') as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    useStore.setState({ runReport: report });
    draw(<DownloadAllButton />);
    fireEvent.click(document.querySelector('[data-result-download-all]') as HTMLElement);
    const names = zipDirectory(handed[0]?.content as Uint8Array).map((e) => e.name);
    expect(names).toHaveLength(3);
    expect(names.filter((n) => n.startsWith('Mengen/'))).toHaveLength(2);
    expect(names.filter((n) => !n.includes('/'))).toHaveLength(1);
  });

  it('the file names open beside it, with the level in force and an example; the placeholders come as a hint on the field (NF8b)', () => {
    act(() => setHintsOn(true));
    draw(
      <>
        <ResultsBar />
        <FloatingHint words={{ label: 'Hinweis', hide: 'ausblenden', hideTip: '', hideAll: 'alle ausblenden', hideAllTip: '' }} />
      </>,
    );
    fireEvent.click(document.querySelector('[data-result-file-names-open]') as HTMLElement);
    expect(document.querySelector('[data-result-level="default"]')?.textContent).toContain(t.example(''));
    // No sentence on the surface; the format comes when the field is entered, and is the field's tooltip.
    expect(document.body.textContent).not.toContain(t.placeholders);
    const field = document.querySelector('[data-result-pattern]') as HTMLElement;
    expect(field.querySelector('input')?.getAttribute('title')).toBe(t.placeholders);
    act(() => void fireEvent.focusIn(field.querySelector('input') as HTMLElement));
    expect(document.querySelector('[data-hint="dateinamen.platzhalter"] [data-hint-text]')?.textContent).toBe(t.placeholders);
    act(() => {
      closeHint();
      setHintsOn(false);
    });
    act(() => void fireEvent.focusIn(field.querySelector('input') as HTMLElement));
    expect(document.querySelector('[data-hint]')).toBeNull();
    act(() => setHintsOn(true));
  });
});

describe('LV format at ⤓ and the warning before GAEB without quantities', () => {
  const position = (oz: string, quantity: number | null, unitPrice: number | null) => ({
    key: oz,
    oz,
    title: '01',
    unit: 'm2',
    source: { shortText: `Belag ${oz}`, longText: '', quantity: quantity ?? 0 },
    ...(quantity === null ? { quantityMissing: true } : {}),
    unitPrice,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
  });
  const lv = (missing: boolean) => ({
    titles: [{ key: '01', name: 'Böden' }],
    positions: [position('1.01.0010', 12, 30), position('1.01.0020', missing ? null : 4, null)],
  });
  const lvWorkflow: Workflow = { id: 'w', name: 'Bodenbelag', blocks: [{ id: 'haupt', definition: 'lv', label: 'LV', config: {} }], connections: [] };
  const lvReport = (missing: boolean): RunReport => ({ ran: ['haupt'], skipped: [], cyclic: false, outputs: new Map([['haupt', { lv: [lv(missing)] }]]) });
  const pop = () => document.querySelector('[data-result-pop]');
  const format = (f: string) => document.querySelector(`[data-result-download-format="${f}"]`) as HTMLElement;
  const xml = (i: number) => new TextDecoder().decode(handed[i]?.content as Uint8Array);

  it('offers X81, X82, X83, PDF, xlsx with the default preselected; the one chosen is written', () => {
    useStore.setState({ workflow: lvWorkflow, runReport: lvReport(false) });
    draw(<NodeDownload id="haupt" />);
    fireEvent.click(document.querySelector('[data-result-download="haupt"]') as HTMLElement);
    expect(pop()?.getAttribute('data-result-pop')).toBe('format');
    const offered = [...document.querySelectorAll('[data-result-download-format]')].map((b) => b.getAttribute('data-result-download-format'));
    expect(offered).toEqual(['x81', 'x82', 'x83', 'pdf', 'xlsx']);
    // With prices the default is X82, marked in its word.
    expect(format('x82').textContent).toBe(t.preset('GAEB X82'));
    fireEvent.click(format('x83'));
    expect(handed).toHaveLength(1);
    expect(handed[0]?.name).toMatch(/\.x83$/);
    expect(xml(0)).toContain('<DP>83</DP>');
    expect(pop()).toBeNull();
    // The choice at ⤓ is for this download only.
    expect(useStore.getState().workflow.blocks[0]?.resultFormats).toBeUndefined();
  });

  it('warns before a GAEB file without quantities: Abbrechen hands out nothing, „Trotzdem herunterladen“ the real file', () => {
    useStore.setState({ workflow: lvWorkflow, runReport: lvReport(true) });
    draw(<NodeDownload id="haupt" />);
    fireEvent.click(document.querySelector('[data-result-download="haupt"]') as HTMLElement);
    fireEvent.click(format('x81'));
    expect(pop()?.getAttribute('data-result-pop')).toBe('warning');
    expect(document.querySelector('[data-result-warning]')?.textContent).toContain('1 Position ohne Menge: 1.01.0020 Belag 1.01.0020');
    expect(screen.getByRole('button', { name: t.downloadAnyway })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t.cancel }));
    expect(handed).toHaveLength(0);
    expect(pop()).toBeNull();
    fireEvent.click(document.querySelector('[data-result-download="haupt"]') as HTMLElement);
    fireEvent.click(format('x82'));
    fireEvent.click(screen.getByRole('button', { name: t.downloadAnyway }));
    expect(handed).toHaveLength(1);
    expect(handed[0]?.name).toMatch(/\.x82$/);
    expect(xml(0)).toContain('<GAEB');
    expect(xml(0).match(/<Qty>/g)).toHaveLength(1);
    // A PDF is no GAEB: no warning.
    fireEvent.click(document.querySelector('[data-result-download="haupt"]') as HTMLElement);
    fireEvent.click(format('pdf'));
    expect(handed).toHaveLength(2);
    expect(handed[1]?.name).toMatch(/\.pdf$/);
  });

  it('„alles herunterladen“ warns once; the ZIP holds the GAEB file and its _Hinweis.txt', () => {
    useStore.setState({ workflow: lvWorkflow, runReport: lvReport(true) });
    draw(<DownloadAllButton />);
    fireEvent.click(document.querySelector('[data-result-download-all]') as HTMLElement);
    const warning = document.querySelector('[data-result-warning]')?.textContent ?? '';
    // What happens to the file is the heading's tooltip (NF8b).
    expect(warning).not.toContain(t.missingZip);
    expect(document.querySelector('[data-result-warning-head]')?.getAttribute('title')).toContain(t.missingZip);
    expect(warning).toContain(t.missingCount(1));
    fireEvent.click(screen.getByRole('button', { name: t.cancel }));
    expect(handed).toHaveLength(0);
    fireEvent.click(document.querySelector('[data-result-download-all]') as HTMLElement);
    fireEvent.click(screen.getByRole('button', { name: t.downloadAnyway }));
    const names = zipDirectory(handed[0]?.content as Uint8Array).map((e) => e.name);
    expect(names).toHaveLength(2);
    expect(names.some((n) => n.endsWith('_LV.x82'))).toBe(true);
    expect(names.some((n) => n.endsWith('_LV_Hinweis.txt'))).toBe(true);
  });
});
