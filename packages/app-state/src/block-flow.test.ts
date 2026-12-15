import type { Bundle, RunReport, Workflow } from '@lv-studio/workflow';
import { listeFromRows } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import { blockFlowOf, FLOW_FORM } from './block-flow.js';

/** A Liste as IN hands it on: two rows of a fictional room list. */
const LISTE = listeFromRows(
  [
    ['Nr', 'Fläche m²'],
    ['1.01', '12'],
    ['1.02', '8'],
  ],
  { name: 'Raumliste.csv', listType: 'raeume' },
).liste;

const PROPOSALS = {
  titles: [{ key: '01', name: 'Boden' }],
  proposals: [
    {
      key: 'a',
      titleKey: '01',
      titleName: 'Boden',
      positionNumber: '0010',
      shortText: 'Linoleum',
      longText: '',
      quantity: 20,
      unit: 'm²',
      unitPrice: null,
      contributions: [{}, {}],
      skipped: [],
      formula: 'Summe der Flächen',
    },
    {
      key: 'b',
      titleKey: '01',
      titleName: 'Boden',
      positionNumber: '0020',
      shortText: 'Sockel',
      longText: '',
      quantity: 0,
      mengeFehlt: true,
      unit: 'm',
      unitPrice: null,
      contributions: [],
      skipped: ['kein Umfang'],
      formula: '',
    },
  ],
  warnings: [],
};

/** IN with the room list of the Ablage on plug 0 → Listen → Positionen → Mengencheck. */
function graph(): Workflow {
  return {
    id: 'w',
    name: 'w',
    blocks: [
      {
        id: 'in',
        definition: 'eingang',
        config: { plugs: [{ kind: 'list', source: { file: 'Raumliste.csv' } }] },
      },
      { id: 'ltl', definition: 'list2lv', config: {} },
      { id: 'mc', definition: 'mengencheck', config: {} },
      { id: 'lq', definition: 'lv-qualitaet', config: {} },
    ],
    connections: [
      { from: 'in', to: 'ltl', fromPort: 'list', toPort: 'list', plug: 0 },
      { from: 'ltl', to: 'mc', fromPort: 'positions', toPort: 'positions' },
    ],
  };
}

function report(outputs: Record<string, Bundle>, skipped: RunReport['skipped'] = []): RunReport {
  return {
    ran: Object.keys(outputs),
    skipped,
    outputs: new Map(Object.entries(outputs)),
    cyclic: false,
  };
}

describe('blockFlowOf: what arrived at a block and what goes out, by Datenart', () => {
  it('names the form of every Datenart: Liste a table, Positionen proposals, LV the grid, Befunde a list', () => {
    expect(FLOW_FORM).toMatchObject({
      list: 'liste',
      positions: 'positionen',
      lv: 'lv',
      findings: 'befunde',
      text: 'text',
      pdf: 'datei',
    });
  });

  it('before any run: an input on a wire says „kein Lauf“, names the file of the Ablage, and the output is „kein-lauf“, never empty', () => {
    const flow = blockFlowOf(graph(), null, 'ltl');
    expect(flow.inputs).toEqual([
      {
        port: 'list',
        name: 'Liste',
        state: 'kein-lauf',
        items: [{ form: 'ablage', name: 'Raumliste.csv', count: null }],
      },
    ]);
    expect(flow.outputs.map((o) => [o.port, o.state])).toEqual([['positions', 'kein-lauf']]);
  });

  it('an input without a wire is „kein-kabel“; with every input missing the output is „eingang-fehlt“, not „leer“', () => {
    const flow = blockFlowOf(
      graph(),
      report({ ltl: { positions: [] } }, [
        { id: 'lq', label: 'LV-Qualität', reason: 'Kein LV angekommen.', upstream: false },
      ]),
      'lq',
    );
    expect(flow.inputs.map((i) => [i.port, i.state])).toEqual([
      ['lv', 'kein-kabel'],
      ['list', 'kein-kabel'],
    ]);
    expect(flow.nothingArrived).toBe(true);
    expect(flow.outputs).toEqual([
      expect.objectContaining({
        port: 'findings',
        state: 'eingang-fehlt',
        reason: 'Kein LV angekommen.',
        findings: [],
      }),
    ]);
  });

  it('what arrived is counted, and positions go out with their source; a missing quantity stays null', () => {
    const r = report({
      ltl: { positions: [PROPOSALS] },
      mc: {
        findings: [
          {
            findings: [
              {
                id: '1',
                check: 'x',
                severity: 'warnung',
                text: 'Menge fehlt',
                hint: 'Umfang prüfen',
                at: { positionKey: 'b', oz: '01.0020' },
                evidence: [],
              },
            ],
            ran: [],
            notRun: [],
          },
        ],
      },
    });
    const ltl = blockFlowOf(graph(), r, 'ltl');
    expect(ltl.inputs[0]?.items).toEqual([{ form: 'ablage', name: 'Raumliste.csv', count: null }]);
    expect(ltl.outputs[0]?.state).toBe('werte');
    expect(
      ltl.outputs[0]?.proposals.map((p) => [p.shortText, p.quantity, p.unit, p.formula, p.rows]),
    ).toEqual([
      ['Linoleum', 20, 'm²', 'Summe der Flächen', 2],
      ['Sockel', null, 'm', '', 0],
    ]);
    const mc = blockFlowOf(graph(), r, 'mc');
    expect(mc.inputs.find((i) => i.port === 'positions')).toEqual({
      port: 'positions',
      name: 'Positionen',
      state: 'angekommen',
      items: [{ form: 'positionen', name: null, count: 2 }],
    });
    expect(mc.inputs.find((i) => i.port === 'lv')?.state).toBe('kein-kabel');
    expect(mc.outputs[0]?.findings).toEqual([
      { severity: 'warnung', text: 'Menge fehlt', hint: 'Umfang prüfen', oz: '01.0020' },
    ]);
  });

  it('a Liste that arrived over a wire is a table with its rows; a block that got something and gave nothing is „leer“', () => {
    const w = graph();
    w.blocks.push({ id: 'lst', definition: 'liste', config: {} });
    w.connections.push({ from: 'lst', to: 'ltl', fromPort: 'list', toPort: 'list' });
    const r = report({ lst: { list: [LISTE] }, ltl: { positions: [] } });
    const ltl = blockFlowOf(w, r, 'ltl');
    expect(ltl.inputs[0]?.items).toEqual([{ form: 'liste', name: 'Raumliste.csv', count: 2 }]);
    expect(ltl.outputs[0]?.state).toBe('leer');
    const lst = blockFlowOf(w, r, 'lst');
    expect(lst.outputs[0]?.tables[0]?.rows).toHaveLength(2);
  });

  it('a block the last run did not reach, with something wired, says „nicht-gelaufen“ with the run’s reason', () => {
    const r = report({ ltl: { positions: [PROPOSALS] } }, [
      { id: 'mc', label: 'Mengencheck', reason: 'Wartet auf: X.', upstream: true },
    ]);
    const w = graph();
    w.connections.push({ from: 'ltl', to: 'lq', fromPort: 'positions', toPort: 'lv' });
    // A wire of a kind that carries nothing here: lq still got nothing; mc got positions but did not run.
    const mc = blockFlowOf(
      w,
      { ...r, outputs: new Map([['ltl', { positions: [PROPOSALS] }]]) },
      'mc',
    );
    expect(mc.outputs[0]).toMatchObject({ state: 'nicht-gelaufen', reason: 'Wartet auf: X.' });
  });

  it('an unknown report id has no flow', () => {
    expect(blockFlowOf(graph(), null, 'nichts')).toEqual({
      definition: null,
      inputs: [],
      outputs: [],
      nothingArrived: false,
    });
  });
});
