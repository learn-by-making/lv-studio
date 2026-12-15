// @vitest-environment jsdom
/**
 * The shared parts of the one rule for every block's page (NE7): what arrived at each input, what goes
 * out in the next block's form. Missing input is said as missing, never as zero or an empty result, and
 * what goes out follows each new run (a choice on the page writes the config and runs the chain).
 */
import { useStore } from '@lv-studio/app-state';
import type { Bundle, RunReport, Workflow } from '@lv-studio/workflow';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { BlockArrived, BlockOutput, BlockRulePage } from './block-flow.js';
import { resetBlockSteps } from './block-steps.js';

const t = TEXTS.blockFlow;

/** Mengenfächer-like chain: IN with a fictional wall list → Listen → Positionen → Mengencheck; a Qualitätsprüfung unwired. */
const GRAPH: Workflow = {
  id: 'w',
  name: 'w',
  blocks: [
    { id: 'in', definition: 'eingang', config: { plugs: [{ kind: 'list', source: { file: 'Waende.csv' } }] } },
    { id: 'ltl', definition: 'list2lv', config: {} },
    { id: 'mc', definition: 'mengencheck', config: {} },
    { id: 'lq', definition: 'lv-qualitaet', config: {} },
  ],
  connections: [
    { from: 'in', to: 'ltl', fromPort: 'list', toPort: 'list', plug: 0 },
    { from: 'ltl', to: 'mc', fromPort: 'positions', toPort: 'positions' },
  ],
};

const proposal = (key: string, shortText: string, quantity: number, missing = false) => ({
  key,
  titleKey: '01',
  titleName: 'Wände',
  positionNumber: '0010',
  shortText,
  longText: '',
  quantity,
  ...(missing ? { mengeFehlt: true } : {}),
  unit: 'm²',
  unitPrice: null,
  contributions: [{}, {}, {}],
  skipped: [],
  formula: 'Summe der Wandflächen',
});

function run(outputs: Record<string, Bundle>, skipped: RunReport['skipped'] = []): RunReport {
  return { ran: Object.keys(outputs), skipped, outputs: new Map(Object.entries(outputs)), cyclic: false };
}

const draw = (node: React.ReactNode) => render(<DesignFrame value={BARE}>{node}</DesignFrame>);
const port = (p: string) => document.querySelector(`[data-block-out-port="${p}"]`) as HTMLElement;

beforeEach(() => {
  resetBlockSteps();
  useStore.setState({ workflow: GRAPH, runReport: null });
});
afterEach(() => cleanup());

describe('BlockArrived: what arrived at each input, or in words that nothing did', () => {
  it('names the file of the Ablage on the wire before a run, and an unwired input as not connected', () => {
    draw(
      <>
        <BlockArrived block="ltl" />
        <BlockArrived block="lq" />
      </>,
    );
    const ltl = document.querySelector('[data-block-arrived="ltl"] [data-block-arrived-port="list"]') as HTMLElement;
    expect(ltl.getAttribute('data-state')).toBe('kein-lauf');
    expect(ltl.textContent).toContain(t.item.ablage('Waende.csv'));
    const lq = [...document.querySelectorAll('[data-block-arrived="lq"] [data-block-arrived-port]')];
    expect(lq.map((p) => p.getAttribute('data-state'))).toEqual(['kein-kabel', 'kein-kabel']);
    for (const p of lq) expect(p.textContent).toContain(t.inputState['kein-kabel']);
    // Never a zero for what did not arrive.
    for (const p of lq) expect(p.textContent).not.toMatch(/\b0\b/);
  });

  it('counts what arrived after a run', () => {
    useStore.setState({ runReport: run({ ltl: { positions: [{ titles: [], proposals: [proposal('a', 'Putz', 40)], warnings: [] }] } }) });
    draw(<BlockArrived block="mc" />);
    const p = document.querySelector('[data-block-arrived-port="positions"]') as HTMLElement;
    expect(p.getAttribute('data-state')).toBe('angekommen');
    expect(p.textContent).toContain(t.item.positionen(1));
  });
});

describe('BlockOutput: what goes out, in the form the next block gets it', () => {
  it('before a run says so; with nothing at any input says „fehlt“, never an empty result or a zero', () => {
    draw(<BlockOutput block="mc" />);
    expect(port('findings').getAttribute('data-block-out-state')).toBe('kein-lauf');
    expect(port('findings').textContent).toContain(t.outState['kein-lauf']);
    cleanup();
    useStore.setState({ runReport: run({}, [{ id: 'lq', label: 'Qualitätsprüfung (LV)', reason: 'Kein LV angekommen.', upstream: false }]) });
    draw(<BlockOutput block="lq" />);
    expect(port('findings').getAttribute('data-block-out-state')).toBe('eingang-fehlt');
    expect(port('findings').textContent).toContain(t.outState['eingang-fehlt']);
    expect(port('findings').querySelector('table, ul')).toBeNull();
    expect(port('findings').textContent).not.toContain(t.findingCount(0));
  });

  it('Positionen go out as proposals with their source; a missing quantity is the dash with „fehlt“', () => {
    useStore.setState({ runReport: run({ ltl: { positions: [{ titles: [], proposals: [proposal('a', 'Putz', 40), proposal('b', 'Sockel', 0, true)], warnings: [] }] } }) });
    draw(<BlockOutput block="ltl" />);
    const rows = [...port('positions').querySelectorAll('tr')].map((r) => [...r.querySelectorAll('td')].map((c) => c.textContent)).filter((r) => r.length > 0);
    expect(rows).toEqual([
      ['Putz', '40', 'm²', t.source('Summe der Wandflächen', 3)],
      ['Sockel', t.missingSign, 'm²', t.source('Summe der Wandflächen', 3)],
    ]);
    expect(port('positions').querySelector('[data-block-out-missing]')?.getAttribute('title')).toBe(t.missing);
  });

  it('follows each new run: a changed choice gives other proposals, and the part shows them at once', () => {
    useStore.setState({ runReport: run({ ltl: { positions: [{ titles: [], proposals: [proposal('a', 'Putz', 40)], warnings: [] }] } }) });
    draw(<BlockOutput block="ltl" />);
    expect(port('positions').textContent).toContain(t.proposalCount(1));
    // The planner separates by a column: the chain runs again and gives two positions.
    act(() =>
      useStore.setState({
        runReport: run({ ltl: { positions: [{ titles: [], proposals: [proposal('a', 'Putz innen', 25), proposal('b', 'Putz außen', 15)], warnings: [] }] } }),
      }),
    );
    expect(port('positions').textContent).toContain(t.proposalCount(2));
    expect(port('positions').textContent).toContain('Putz außen');
  });

  it('Befunde go out as a list with the severity in a word; a check without findings says so', () => {
    const finding = { id: '1', check: 'x', severity: 'auffaellig', text: 'Menge auffällig groß', hint: 'Fläche prüfen', at: { positionKey: 'a', oz: '01.0010' }, evidence: [] };
    useStore.setState({ runReport: run({ ltl: { positions: [{ titles: [], proposals: [], warnings: [] }] }, mc: { findings: [{ findings: [finding], ran: [], notRun: [] }] } }) });
    draw(<BlockOutput block="mc" />);
    const items = [...port('findings').querySelectorAll('[data-block-out-findings] li')];
    expect(items).toHaveLength(1);
    expect(items[0]?.textContent).toContain(t.severity.auffaellig);
    expect(items[0]?.textContent).toContain(t.at('01.0010'));
    cleanup();
    useStore.setState({ runReport: run({ ltl: { positions: [{ titles: [], proposals: [], warnings: [] }] }, mc: { findings: [{ findings: [], ran: [], notRun: [] }] } }) });
    draw(<BlockOutput block="mc" />);
    expect(port('findings').textContent).toContain(t.findingCount(0));
  });
});

describe('BlockRulePage', () => {
  it('puts the steps on top, what arrived and the choice left, what goes out right', () => {
    draw(<BlockRulePage block="mc" definition="mengencheck" choice={<p data-test-choice="">Grenzwerte</p>} />);
    const left = document.querySelector('[data-block-step-half="1"]') as HTMLElement;
    const right = document.querySelector('[data-block-step-half="2"]') as HTMLElement;
    // One step (Grenzwerte): no bar of tabs, the step itself (NF5a).
    expect(document.querySelector('[data-block-surface="mengencheck"] [data-block-step="Grenzwerte"]')).toBeTruthy();
    expect(document.querySelector('[data-block-steps-bar]')).toBeNull();
    expect(left.querySelector('[data-block-arrived="mc"]')).toBeTruthy();
    expect(left.querySelector('[data-test-choice]')).toBeTruthy();
    expect(right.querySelector('[data-block-out="mc"]')).toBeTruthy();
  });

  it('a page without choices shows one step and says that nothing is decided there', () => {
    draw(<BlockRulePage block="lq" definition="lv-qualitaet" />);
    expect([...document.querySelectorAll('[data-block-step]')]).toHaveLength(1);
    expect(document.querySelector('[data-block-step-half="1"]')?.textContent).toContain(t.nothingToChoose);
  });
});
