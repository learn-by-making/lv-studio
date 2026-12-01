// @vitest-environment jsdom
/**
 * The status line of the new frame: the path project / Gewerk / group / station with the
 * station's state and Stand at the left; at the right the Summe netto — the very number of the grid's
 * sum row —, what is open and the last message. At half width only project, sum and „mehr“.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { loadExample, type NavTarget, useStack } from '@lv-studio/app-state';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from './design.js';
import { setNavigator } from './frame.js';
import { LvGrid, lvGrid } from './lv-grid.js';
import { openCounts, StatusLine, type StatusLineWords, statusPath } from './status-line.js';
import { BARE } from './test-design.js';
import { LV_GRID_WORDS_DE } from './test-lv-grid-words.js';
import { showLvGrid, standAt, useStationModel } from './workflow-tabs.js';

const ROOT = fileURLToPath(new NodeURL('../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(ROOT)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
}

const WORDS: StatusLineWords = {
  line: 'Statuszeile',
  path: 'Ort',
  separator: '/',
  sum: 'Summe netto',
  noPrices: 'noch keine Preise',
  open: (q, p) => `offen: ${q} Mengen · ${p} Preise`,
  stand: (file) => `Stand: ${file}`,
  more: 'mehr',
  moreTip: 'mehr zeigen',
};

describe('the pure parts', () => {
  it('the path leaves out what the model does not have', () => {
    expect(statusPath({ project: 'Lindenhof', trade: 'Bodenbelag', group: 'Arbeit', station: 'LV' })).toEqual(['Lindenhof', 'Bodenbelag', 'Arbeit', 'LV']);
    expect(statusPath({ project: 'Lindenhof', trade: null, group: ' ', station: 'LV' })).toEqual(['Lindenhof', 'LV']);
  });
  it('what is open: nothing when both are 0', () => {
    expect(openCounts({ noQuantity: 0, noPrice: 0 })).toBeNull();
    expect(openCounts(null)).toBeNull();
    expect(openCounts({ noQuantity: 2, noPrice: 0 })).toEqual({ quantities: 2, prices: 0, marks: 0 });
    // Open Prüfmarken count as open too, also without a gap in the sum row.
    expect(openCounts({ noQuantity: 0, noPrice: 0 }, 2)).toEqual({ quantities: 0, prices: 0, marks: 2 });
    expect(openCounts(null, 0)).toBeNull();
  });
});

let unregister: () => void = () => undefined;
let here: ReturnType<typeof useStationModel> = null;
function Probe() {
  here = useStationModel();
  return null;
}

describe('the status line with Lindenhof', () => {
  beforeEach(async () => {
    localStorage.clear();
    unregister = setNavigator((target: NavTarget) => {
      if (target.kind === 'workflow') standAt(target);
    });
    await loadExample('lindenhof', FILES);
    showLvGrid();
  });
  afterEach(() => {
    unregister();
    cleanup();
  });

  const draw = (narrow = false, message: string | null = null, end: string | null = null) => {
    const grid = lvGrid({ id: 'status-test', words: LV_GRID_WORDS_DE, hint: () => undefined });
    render(
      <DesignFrame value={BARE}>
        <LvGrid grid={grid} />
        <StatusLine table={grid.table} words={WORDS} narrow={narrow} message={message} end={end} />
        <Probe />
      </DesignFrame>,
    );
    return grid;
  };
  const part = (k: string) => document.querySelector(`[data-status-line] [data-status-part="${k}"]`) as HTMLElement | null;

  it('left: project / Gewerk / group / station and the station’s state; right: the grid’s own sum, what is open, the last message', () => {
    draw(false, 'Gespeichert');
    const entry = here?.entry;
    if (!entry) throw new Error('keine Station');
    const stack = useStack.getState().stack;
    const trade = stack?.trades.find((g) => g.id === useStack.getState().activeTrade)?.name;
    const group = here?.model.groups.find((b) => b.stations.includes(entry))?.label;
    const steps = [...(part('ort')?.querySelectorAll('[data-status-path-step], :scope > span') ?? [])];
    expect(steps.length).toBeGreaterThan(0);
    const text = part('ort')?.textContent ?? '';
    for (const p of [stack?.name, trade, group, entry.label]) if (p) expect(text).toContain(p);
    expect(part('zustand')?.textContent).toBeTruthy();
    // The sum is the very text of the grid's sum row (no second calculation).
    const gridSum = document.querySelector('tr[data-lv-grid-row="summe"] td[data-lv-grid-cell="gp"]')?.textContent ?? '';
    const sum = part('summe')?.textContent ?? '';
    expect(sum.startsWith('Summe netto')).toBe(true);
    if (gridSum === 'noch keine Preise') expect(sum).toContain('noch keine Preise');
    else expect(sum).toContain(gridSum);
    // Lindenhof has missing quantities: „offen“ names them.
    expect(part('offen')?.textContent).toMatch(/^offen: \d+ Mengen · \d+ Preise$/);
    expect(part('meldung')?.textContent).toBe('Gespeichert');
    expect(document.querySelector('[data-status-line] [role="status"]')?.textContent).toBe('Gespeichert');
  });

  it('half width: only the project, the sum and „mehr“; „mehr“ opens the rest, Escape closes it', () => {
    draw(true, 'Gespeichert');
    expect(part('ort')?.textContent).toBe(useStack.getState().stack?.name);
    expect(part('summe')).not.toBeNull();
    expect(part('offen')).toBeNull();
    expect(part('zustand')).toBeNull();
    const more = part('mehr') as HTMLElement;
    expect(more.getAttribute('aria-expanded')).toBe('false');
    act(() => void fireEvent.click(more));
    const panel = document.querySelector('[data-status-more]') as HTMLElement;
    expect(panel.querySelector('[data-status-part="offen"]')).not.toBeNull();
    expect(panel.querySelector('[data-status-part="meldung"]')?.textContent).toBe('Gespeichert');
    act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
    expect(document.querySelector('[data-status-more]')).toBeNull();
  });

  it('the layout’s piece at the right end: last in the line, in both widths; nothing without it', () => {
    draw(false, 'Gespeichert', 'Beispiel-Oberfläche');
    const line = document.querySelector('[data-status-line]') as HTMLElement;
    expect(line.lastElementChild?.getAttribute('data-status-part')).toBe('ende');
    expect(part('ende')?.textContent).toBe('Beispiel-Oberfläche');
    cleanup();
    draw(true, null, 'Beispiel-Oberfläche');
    expect((document.querySelector('[data-status-line]') as HTMLElement).lastElementChild?.textContent).toBe('Beispiel-Oberfläche');
    cleanup();
    draw();
    expect(part('ende')).toBeNull();
  });
});

describe('the status line without a project', () => {
  it('only the layout’s piece at the right end stands there; without it no line', () => {
    // No stack: the navigation has nothing (the stores are shared with the tests above).
    useStack.setState({ stack: null });
    const grid = lvGrid({ id: 'status-empty', words: LV_GRID_WORDS_DE, hint: () => undefined });
    const view = render(
      <DesignFrame value={BARE}>
        <StatusLine table={grid.table} words={WORDS} end="Beispiel-Oberfläche" />
      </DesignFrame>,
    );
    expect(document.querySelector('[data-status-line] [data-status-part="ende"]')?.textContent).toBe('Beispiel-Oberfläche');
    expect(document.querySelector('[data-status-line] [data-status-part="ort"]')).toBeNull();
    view.unmount();
    render(
      <DesignFrame value={BARE}>
        <StatusLine table={grid.table} words={WORDS} />
      </DesignFrame>,
    );
    expect(document.querySelector('[data-status-line]')).toBeNull();
    cleanup();
  });
});
