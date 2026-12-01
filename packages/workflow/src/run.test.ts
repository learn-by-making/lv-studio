import { describe, expect, it } from 'vitest';
import {
  type Bundle,
  collect,
  inputsFor,
  type Runners,
  runSummary,
  runWorkflow,
  valuesOf,
} from './run.js';
import { addBlock, connect, defaultWorkflow, emptyWorkflow, type Workflow } from './workflow.js';

/**
 * The runner knows nothing about rooms or positions, so these tests do not
 * either. What they hold is the behaviour that matters when a planner builds an
 * unusual chain: values reach the right block, two feeders both arrive, and a
 * block that cannot run says so instead of producing nothing quietly.
 */

/** A runner that announces itself on every output port of its definition. */
function echo(value: unknown): Runners[string] {
  return ({ instance }) => ({ rooms: [`${instance.id}:${value}`] });
}

const RUNNERS: Runners = {
  raumliste: echo('rooms'),
  bim: echo('model'),
  flaechengewerke: ({ inputs }) => ({
    positions: [`from(${valuesOf<string>(inputs, 'rooms').join('+')})`],
  }),
  lv: ({ inputs }) => ({ lv: [`lv(${valuesOf<string>(inputs, 'positions').join('+')})`] }),
};

function build(blocks: string[], wires: [string, string][]): Workflow {
  let workflow = emptyWorkflow('Test');
  for (const block of blocks) workflow = addBlock(workflow, block).workflow;
  for (const [from, to] of wires) workflow = connect(workflow, from, to);
  return workflow;
}

describe('the default chain', () => {
  it('runs every block, in order', async () => {
    const report = await runWorkflow(defaultWorkflow(), RUNNERS);
    expect(report.ran).toEqual(['raumliste', 'flaechengewerke', 'lv']);
    expect(report.skipped).toEqual([]);
  });

  it('carries the values along the wires', async () => {
    const report = await runWorkflow(defaultWorkflow(), RUNNERS);
    expect(collect<string>(report, 'lv')).toEqual(['lv(from(raumliste:rooms))']);
  });
});

describe('two sources into one generator', () => {
  /**
   * The case the hardcoded pipeline could not express at all. A room list and
   * a model both produce rooms; the generator has to see both, not whichever
   * one happened to be looked at last.
   */
  const workflow = build(
    ['raumliste', 'bim', 'flaechengewerke', 'lv'],
    [
      ['raumliste', 'flaechengewerke'],
      ['bim', 'flaechengewerke'],
      ['flaechengewerke', 'lv'],
    ],
  );

  it('gives the generator both inputs', async () => {
    const report = await runWorkflow(workflow, RUNNERS);
    expect(valuesOf<string>(report.outputs.get('flaechengewerke'), 'positions')).toEqual([
      'from(raumliste:rooms+bim:model)',
    ]);
  });

  it('runs both sources before the generator', async () => {
    const report = await runWorkflow(workflow, RUNNERS);
    expect(report.ran.indexOf('flaechengewerke')).toBeGreaterThan(report.ran.indexOf('bim'));
  });
});

describe('two generators into one LV', () => {
  it('collects both sets of positions', async () => {
    let workflow = build(
      ['raumliste', 'flaechengewerke', 'lv'],
      [['raumliste', 'flaechengewerke']],
    );
    workflow = addBlock(workflow, 'flaechengewerke').workflow;
    workflow = connect(workflow, 'raumliste', 'flaechengewerke-2');
    workflow = connect(workflow, 'flaechengewerke', 'lv');
    workflow = connect(workflow, 'flaechengewerke-2', 'lv');

    const report = await runWorkflow(workflow, RUNNERS);
    expect(collect<string>(report, 'lv')).toEqual([
      'lv(from(raumliste:rooms)+from(raumliste:rooms))',
    ]);
  });
});

describe('what does not run, and why', () => {
  it('skips a block that is not available yet, and names it', async () => {
    const workflow = build(['raumliste', 'qualitaetspruefung'], []);
    const report = await runWorkflow(workflow, RUNNERS);
    expect(report.skipped.map((entry) => entry.id)).toEqual(['qualitaetspruefung']);
    expect(report.skipped[0]?.reason).toContain('noch nicht verfügbar');
    expect(report.skipped[0]?.upstream).toBe(false);
  });

  it('distinguishes "no runner wired up" from "not available"', async () => {
    // The catalogue says the block works; this build has nothing for it. That
    // is a different sentence, and the planner can act on exactly one of them.
    const report = await runWorkflow(defaultWorkflow(), { raumliste: echo('rooms') });
    const generator = report.skipped.find((entry) => entry.id === 'flaechengewerke');
    expect(generator?.reason).toContain('keine Ausführung hinterlegt');
  });

  it('lets a block with no input try anyway, and reports its own reason', async () => {
    // Nothing arrived and nothing upstream failed. That is not „cannot run":
    // a tool block may hold what it needs — a spreadsheet loaded in „Listen →
    // LV" is its list, with no wire involved. So the block answers for itself
    // instead of the graph answering on its behalf.
    const workflow = build(['flaechengewerke'], []);
    const report = await runWorkflow(workflow, {
      ...RUNNERS,
      flaechengewerke: ({ inputs }) => {
        if (valuesOf<string>(inputs, 'rooms').length === 0) {
          throw new Error('Keine Räume angekommen.');
        }
        return { positions: ['x'] };
      },
    });
    expect(report.skipped[0]?.reason).toBe('Keine Räume angekommen.');
  });

  it('runs a block that holds its own input without a wire', async () => {
    const workflow = build(['flaechengewerke'], []);
    const report = await runWorkflow(workflow, {
      ...RUNNERS,
      flaechengewerke: () => ({ positions: ['aus eigenem Bestand'] }),
    });
    expect(report.ran).toEqual(['flaechengewerke']);
    expect(report.skipped).toEqual([]);
  });

  it('blames the upstream block when nothing reached this one', async () => {
    // The generator fails, so the LV gets no positions. The LV has a runner of
    // its own — a block that cannot run at all gets told so instead, because a
    // planner fixing the upstream would not help with that.
    const report = await runWorkflow(defaultWorkflow(), {
      ...RUNNERS,
      flaechengewerke: () => {
        throw new Error('Regelwert fehlt');
      },
    });
    const lv = report.skipped.find((entry) => entry.id === 'lv');
    expect(lv?.upstream).toBe(true);
    expect(lv?.reason).toContain('Wartet auf');
    expect(lv?.reason).toContain('Flächengewerke');
  });

  it('prefers "cannot run at all" over "nothing arrived"', async () => {
    const report = await runWorkflow(defaultWorkflow(), { raumliste: echo('rooms') });
    const lv = report.skipped.find((entry) => entry.id === 'lv');
    expect(lv?.reason).toContain('keine Ausführung hinterlegt');
    expect(lv?.upstream).toBe(false);
  });

  it('keeps running a block that lost one of two feeders', async () => {
    // The case the first version got wrong: an empty model block must not stop
    // a generator that has a perfectly good room list.
    const workflow = build(
      ['raumliste', 'bim', 'flaechengewerke', 'lv'],
      [
        ['raumliste', 'flaechengewerke'],
        ['bim', 'flaechengewerke'],
        ['flaechengewerke', 'lv'],
      ],
    );
    const report = await runWorkflow(workflow, {
      ...RUNNERS,
      bim: () => {
        throw new Error('Kein Modell geladen.');
      },
    });

    expect(report.ran).toEqual(['raumliste', 'flaechengewerke', 'lv']);
    expect(report.skipped.map((entry) => entry.id)).toEqual(['bim']);
    // And the generator saw only what really arrived.
    expect(collect<string>(report, 'lv')).toEqual(['lv(from(raumliste:rooms))']);
  });

  it('does not let one failing block take the whole run down', async () => {
    const report = await runWorkflow(defaultWorkflow(), {
      ...RUNNERS,
      flaechengewerke: () => {
        throw new Error('Regelwert fehlt');
      },
    });
    expect(report.ran).toEqual(['raumliste']);
    expect(report.skipped.find((entry) => entry.id === 'flaechengewerke')?.reason).toBe(
      'Regelwert fehlt',
    );
  });

  it('refuses a cyclic graph rather than looping', async () => {
    // `connect` prevents this, so it is built by hand — a hand-edited project
    // file is the way it could really arrive.
    const workflow: Workflow = {
      id: 'w',
      name: 'Kreis',
      blocks: [
        { id: 'a', definition: 'flaechengewerke', config: {} },
        { id: 'b', definition: 'lv', config: {} },
      ],
      connections: [
        { from: 'a', to: 'b', fromPort: 'positions', toPort: 'positions' },
        { from: 'b', to: 'a', fromPort: 'lv', toPort: 'lv' },
      ],
    };
    const report = await runWorkflow(workflow, RUNNERS);
    expect(report.cyclic).toBe(true);
    expect(report.ran).toEqual([]);
    expect(report.skipped).toHaveLength(2);
  });

  it('names a block the catalogue does not know', async () => {
    const workflow: Workflow = {
      id: 'w',
      name: 'Fremd',
      blocks: [{ id: 'x', definition: 'erfunden', config: {} }],
      connections: [],
    };
    const report = await runWorkflow(workflow, RUNNERS);
    expect(report.skipped[0]?.reason).toContain('steht nicht im Baukasten');
  });
});

describe('inputsFor', () => {
  it('only passes on what the target has a port for', async () => {
    // The generator emits `positions`; a block that takes only `rooms` must
    // not see them appear from nowhere.
    const workflow = build(['raumliste', 'flaechengewerke'], [['raumliste', 'flaechengewerke']]);
    const outputs = new Map<string, Bundle>([
      ['raumliste', { rooms: ['a'], lv: ['should not travel'] }],
    ]);
    const block = workflow.blocks.find((entry) => entry.id === 'flaechengewerke');
    const inputs = inputsFor(workflow, block as never, outputs);
    expect(inputs).toEqual({ rooms: ['a'] });
  });

  it('is empty for a block with nothing feeding it', () => {
    const workflow = build(['flaechengewerke'], []);
    const block = workflow.blocks[0];
    expect(inputsFor(workflow, block as never, new Map())).toEqual({});
  });
});

describe('runSummary', () => {
  it('counts what ran and what did not', async () => {
    const report = await runWorkflow(defaultWorkflow(), {
      ...RUNNERS,
      flaechengewerke: () => {
        throw new Error('Regelwert fehlt');
      },
    });
    expect(runSummary(report)).toBe('1 Baustein ausgeführt · 1 übersprungen · 1 ohne Vorgänger');
  });

  it('says plainly that a cycle ran nothing', async () => {
    const report = await runWorkflow(
      {
        id: 'w',
        name: 'Kreis',
        blocks: [
          { id: 'a', definition: 'flaechengewerke', config: {} },
          { id: 'b', definition: 'lv', config: {} },
        ],
        connections: [
          { from: 'a', to: 'b', fromPort: 'positions', toPort: 'positions' },
          { from: 'b', to: 'a', fromPort: 'lv', toPort: 'lv' },
        ],
      },
      RUNNERS,
    );
    expect(runSummary(report)).toContain('Kreis');
  });
});

describe('a block that holds its own files', () => {
  it('is asked even when its feeder failed (decision 0029)', async () => {
    const workflow = build(['lv', 'lv-vergleich'], [['lv', 'lv-vergleich']]);
    const report = await runWorkflow(workflow, {
      lv: () => {
        throw new Error('Keine Positionen angekommen.');
      },
      'lv-vergleich': () => ({ findings: [{ kind: 'lv-vergleich', findings: [] }] }),
    });
    expect(report.ran).toEqual(['lv-vergleich']);
    // A block without files still waits for its feeder.
    const without = await runWorkflow(build(['lv', 'mengencheck'], [['lv', 'mengencheck']]), {
      lv: () => {
        throw new Error('x');
      },
      mengencheck: () => ({ findings: [] }),
    });
    expect(without.skipped.find((x) => x.id === 'mengencheck')?.upstream).toBe(true);
  });
});
