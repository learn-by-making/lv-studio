import { describe, expect, it } from 'vitest';
import { classificationOf } from './families.js';
import { collect, type Runners, runSummary, runWorkflow, valuesOf } from './run.js';
import {
  allBlocks,
  addPorts,
  expand,
  changeBlock,
  blockWithId,
  blockOf,
  reportId,
  validPath,
  hasBlock,
  pathNames,
  workflowAtPath,
  changeWorkflowAtPath,
  collapse,
} from './nesting.js';
import {
  addBlock,
  connect,
  connectionProblem,
  defaultWorkflow,
  definitionOf,
  emptyWorkflow,
  innerWorkflow,
  setPosition,
  removeBlock,
  type Workflow,
  workflowIssues,
  readWorkflow,
} from './workflow.js';

/** Nesting (0058): a Workflow node with an Eingang and an Ausgang inside. */

const RUNNERS: Runners = {
  raumliste: ({ instance }) => ({ rooms: [`${instance.id}`] }),
  flaechengewerke: ({ inputs }) => ({ positions: [`aus(${valuesOf<string>(inputs, 'rooms').join('+')})`] }),
  lv: ({ inputs }) => ({ lv: [`lv(${valuesOf<string>(inputs, 'positions').join('+')})`] }),
};

function build(blocks: string[], wires: [string, string][]): Workflow {
  let w = emptyWorkflow('Test');
  for (const b of blocks) w = addBlock(w, b).workflow;
  for (const [from, to] of wires) w = connect(w, from, to);
  return w;
}

function sorted(w: Workflow) {
  return {
    blocks: w.blocks.map((b) => b.id).sort(),
    connections: w.connections.map((c) => `${c.from}>${c.to}:${c.fromPort}`).sort(),
  };
}

function collapsed(w: Workflow, ids: string[], name?: string) {
  const r = collapse(w, ids, name);
  if (!r.ok) throw new Error(r.reason);
  return r;
}

describe('zusammenklappen', () => {
  it('puts the selection into one node; wires crossing the edge go through Eingang and Ausgang', () => {
    const { workflow, id } = collapsed(defaultWorkflow(), ['flaechengewerke'], 'Flächen');
    expect(id).toBe('workflow');
    expect(workflow.blocks.map((b) => b.id)).toEqual(['raumliste', 'workflow', 'lv']);
    expect(sorted(workflow).connections).toEqual(['raumliste>workflow:rooms', 'workflow>lv:positions']);
    const node = workflow.blocks[1];
    expect(node?.label).toBe('Flächen');
    const inside = node ? innerWorkflow(node) : null;
    expect(sorted(inside as Workflow)).toEqual({
      blocks: ['ausgang', 'eingang', 'flaechengewerke'],
      connections: ['eingang>flaechengewerke:rooms', 'flaechengewerke>ausgang:positions'],
    });
  });

  it('the node has the ports of its inside, so connecting asks the same rule as for any block', () => {
    const { workflow } = collapsed(defaultWorkflow(), ['flaechengewerke']);
    const node = workflow.blocks.find((b) => b.id === 'workflow');
    const def = node ? definitionOf(node) : undefined;
    expect(def?.inputs).toEqual(['rooms']);
    expect(def?.outputs).toEqual(['positions']);
    expect(connectionProblem(workflow, 'raumliste', 'workflow')).toBe('Diese Verbindung besteht bereits.');
    expect(connectionProblem(workflow, 'lv', 'workflow')).toBe('„Leistungsverzeichnis“ liefert LV, „Workflow“ erwartet Räume.');
  });

  it('is refused with a reason: empty, unknown block, a loop through a block left outside', () => {
    const w = defaultWorkflow();
    expect(collapse(w, [])).toEqual({ ok: false, reason: 'Keine Bausteine ausgewählt.' });
    expect(collapse(w, ['gibtsnicht'])).toMatchObject({ ok: false });
    const cycle = collapse(w, ['raumliste', 'lv']);
    expect(cycle.ok).toBe(false);
    if (!cycle.ok) expect(cycle.reason).toMatch(/Kreis/);
  });

  it('refuses where one port would merge what two blocks received apart', () => {
    // Two room lists feed two generators, each its own: as one node both would get both lists.
    const w = build(['raumliste', 'raumliste', 'flaechengewerke', 'flaechengewerke'], [
      ['raumliste', 'flaechengewerke'],
      ['raumliste-2', 'flaechengewerke-2'],
    ]);
    const r = collapse(w, ['flaechengewerke', 'flaechengewerke-2']);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/Räume aus verschiedenen Bausteinen/);
    // The same two lists into both: nothing would change, so it is allowed.
    const both = connect(connect(w, 'raumliste', 'flaechengewerke-2'), 'raumliste-2', 'flaechengewerke');
    expect(collapse(both, ['flaechengewerke', 'flaechengewerke-2']).ok).toBe(true);
  });
});

describe('aufklappen', () => {
  it('undoes zusammenklappen', () => {
    const before = build(['raumliste', 'raumliste', 'flaechengewerke', 'lv'], [
      ['raumliste', 'flaechengewerke'],
      ['raumliste-2', 'flaechengewerke'],
      ['flaechengewerke', 'lv'],
    ]);
    for (const selection of [['flaechengewerke'], ['raumliste', 'raumliste-2'], ['flaechengewerke', 'lv'], ['raumliste', 'flaechengewerke', 'lv']]) {
      const { workflow, id } = collapsed(before, selection);
      const r = expand(workflow, id);
      expect(r.ok).toBe(true);
      if (r.ok) expect(sorted(r.workflow)).toEqual(sorted(before));
    }
  });

  it('gives a block whose id is taken outside the next free one', () => {
    const { workflow } = collapsed(defaultWorkflow(), ['flaechengewerke']);
    const withSecond = addBlock(workflow, 'flaechengewerke').workflow;
    const r = expand(withSecond, 'workflow');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.workflow.blocks.map((b) => b.id).sort()).toEqual(['flaechengewerke', 'flaechengewerke-2', 'lv', 'raumliste']);
      expect(r.workflow.connections.map((c) => `${c.from}>${c.to}`).sort()).toEqual(['flaechengewerke-2>lv', 'raumliste>flaechengewerke-2']);
    }
  });

  it('refuses a block that is not a Workflow node', () => {
    expect(expand(defaultWorkflow(), 'lv')).toMatchObject({ ok: false });
  });
});

describe('running a nested workflow', () => {
  it('gives the same result as the flat chain; inner blocks are reported under their path', async () => {
    const flat = await runWorkflow(defaultWorkflow(), RUNNERS);
    const { workflow } = collapsed(defaultWorkflow(), ['flaechengewerke'], 'Flächen');
    const report = await runWorkflow(workflow, RUNNERS);
    expect(collect(report, 'lv')).toEqual(collect(flat, 'lv'));
    expect(report.ran).toEqual(['raumliste', 'workflow/flaechengewerke', 'lv']);
    expect(runSummary(report)).toBe('3 Bausteine ausgeführt');
  });

  it('runs two levels deep', async () => {
    const one = collapsed(defaultWorkflow(), ['flaechengewerke', 'lv'], 'Innen');
    const two = collapsed(one.workflow, ['raumliste', 'workflow'], 'Außen');
    const report = await runWorkflow(two.workflow, RUNNERS);
    // A runner inside sees the block under its own id, so what it holds stays with it.
    expect(collect(report, 'lv')).toEqual(['lv(aus(raumliste))']);
    expect(report.ran).toEqual(['workflow/raumliste', 'workflow/workflow/flaechengewerke', 'workflow/workflow/lv']);
  });

  it('a block inside that fails is named with the path, and what waits on the node is blocked by it', async () => {
    const { workflow } = collapsed(defaultWorkflow(), ['flaechengewerke'], 'Flächen');
    const report = await runWorkflow(workflow, {
      ...RUNNERS,
      flaechengewerke: () => {
        throw new Error('Keine Höhe.');
      },
    });
    expect(report.skipped).toEqual([
      { id: 'workflow/flaechengewerke', label: 'Flächen › Flächengewerke', reason: 'Keine Höhe.', upstream: false },
      { id: 'lv', label: 'Leistungsverzeichnis', reason: 'Wartet auf: Flächen.', upstream: true },
    ]);
  });

  it('a block before the node that fails blocks the blocks inside', async () => {
    const { workflow } = collapsed(defaultWorkflow(), ['flaechengewerke'], 'Flächen');
    const report = await runWorkflow(workflow, {
      ...RUNNERS,
      raumliste: () => {
        throw new Error('Datei fehlt.');
      },
    });
    expect(report.skipped.map((s) => [s.id, s.upstream])).toEqual([
      ['raumliste', false],
      ['workflow/flaechengewerke', true],
      ['lv', true],
    ]);
  });
});

describe('levels', () => {
  it('follows a path into nodes, cuts a stale one, and changes one level without touching the others', () => {
    const one = collapsed(defaultWorkflow(), ['flaechengewerke', 'lv'], 'Innen');
    const two = collapsed(one.workflow, ['raumliste', 'workflow'], 'Außen');
    const w = two.workflow;
    expect(validPath(w, ['workflow', 'workflow', 'lv'])).toEqual(['workflow', 'workflow']);
    expect(validPath(w, ['weg'])).toEqual([]);
    expect(workflowAtPath(w, ['workflow', 'workflow']).blocks.map((b) => b.id)).toEqual(['eingang', 'flaechengewerke', 'lv', 'ausgang']);
    expect(pathNames(w, ['workflow', 'workflow'])).toEqual([{ id: 'workflow', name: 'Außen' }, { id: 'workflow', name: 'Innen' }]);
    const fresh = changeWorkflowAtPath(w, ['workflow', 'workflow'], (x) => setPosition(x, 'lv', { x: 9, y: 9 }));
    expect(workflowAtPath(fresh, ['workflow', 'workflow']).positions).toEqual({ lv: { x: 9, y: 9 } });
    expect(fresh.connections).toBe(w.connections);
    expect(changeWorkflowAtPath(w, ['workflow'], (x) => x)).toBe(w);
    expect(reportId(['workflow', 'workflow'], 'lv')).toBe('workflow/workflow/lv');
  });
});

describe('positions', () => {
  it('a node keeps where it was put; removing it drops its position; a file keeps only sound ones', () => {
    let w = setPosition(defaultWorkflow(), 'lv', { x: 400.4, y: -20 });
    expect(w.positions).toEqual({ lv: { x: 400, y: 0 } });
    expect(setPosition(w, 'gibtsnicht', { x: 1, y: 1 })).toBe(w);
    w = setPosition(w, 'raumliste', { x: 10, y: 20 });
    expect(removeBlock(w, 'lv').positions).toEqual({ raumliste: { x: 10, y: 20 } });
    const parsed = readWorkflow({ ...w, positions: { lv: { x: 1, y: 2 }, weg: { x: 1, y: 1 }, raumliste: { x: 'a', y: 1 } } });
    expect(parsed.positions).toEqual({ lv: { x: 1, y: 2 } });
    expect('positions' in readWorkflow({ ...w, positions: 'kaputt' })).toBe(false);
  });

  it('collapsing keeps the arrangement inside; expanding puts it back where the node sits', () => {
    let w = setPosition(defaultWorkflow(), 'raumliste', { x: 0, y: 0 });
    w = setPosition(w, 'flaechengewerke', { x: 200, y: 50 });
    w = setPosition(w, 'lv', { x: 400, y: 80 });
    const { workflow, id } = collapsed(w, ['flaechengewerke', 'lv']);
    expect(workflow.positions).toEqual({ raumliste: { x: 0, y: 0 }, workflow: { x: 200, y: 50 } });
    const node = workflow.blocks.find((b) => b.id === id);
    expect(node ? innerWorkflow(node)?.positions : null).toEqual({ flaechengewerke: { x: 200, y: 50 }, lv: { x: 400, y: 80 } });
    const shifted = setPosition(workflow, id, { x: 300, y: 300 });
    const r = expand(shifted, id);
    expect(r.ok && r.workflow.positions).toEqual({ raumliste: { x: 0, y: 0 }, flaechengewerke: { x: 300, y: 300 }, lv: { x: 500, y: 330 } });
  });
});

describe('reading, issues and families', () => {
  it('a file reads the wires inside a node too (ports added to old wires)', () => {
    const { workflow } = collapsed(defaultWorkflow(), ['flaechengewerke']);
    const node = workflow.blocks[1];
    const inside = node ? (innerWorkflow(node) as Workflow) : null;
    const old = {
      ...workflow,
      blocks: workflow.blocks.map((b) =>
        b.id === 'workflow' && inside ? { ...b, config: { workflow: { ...inside, connections: inside.connections.map(({ from, to }) => ({ from, to })) } } } : b,
      ),
    };
    const parsed = readWorkflow(old);
    const k = parsed.blocks[1];
    expect(k ? innerWorkflow(k)?.connections : null).toEqual(inside?.connections);
  });

  it('issues inside a node carry the path', () => {
    const { workflow } = collapsed(build(['raumliste', 'mengencheck', 'lv'], [['raumliste', 'lv']]), ['mengencheck']);
    const inside = workflowIssues(workflow).filter((i) => i.blockId?.startsWith('workflow/'));
    expect(inside.map((i) => i.blockId)).toContain('workflow/mengencheck');
    expect(inside[0]?.text).toMatch(/^In „Workflow“: /);
  });

  it('the node and its Eingang and Ausgang are in family WFL, outside the catalogue to pick from', () => {
    expect(classificationOf('workflow')).toEqual({ family: 'WFL', role: 'behaelter' });
    expect(classificationOf('eingang')?.family).toBe('WFL');
    expect(classificationOf('ausgang')?.family).toBe('WFL');
  });
});

describe('Anschlüsse von innen ergänzen (D3 Rest)', () => {
  it('a kind added to the Eingang inside appears outside, and the wire there goes through connectionProblem()', () => {
    const start = addBlock(collapsed(defaultWorkflow(), ['flaechengewerke']).workflow, 'vorbemerkungen').workflow;
    expect(connectionProblem(start, 'vorbemerkungen', 'workflow', 'text')).toMatch(/nimmt Text nicht entgegen/);
    const inside = workflowAtPath(start, ['workflow']);
    const r = addPorts(inside, 'eingang', 'text');
    if (!r.ok) throw new Error(r.reason);
    expect(r.id).toBe('eingang');
    const w = changeWorkflowAtPath(start, ['workflow'], () => r.workflow);
    const node = w.blocks.find((b) => b.id === 'workflow');
    expect(node && definitionOf(node)?.inputs).toEqual(['rooms', 'text']);
    expect(connectionProblem(w, 'vorbemerkungen', 'workflow', 'text')).toBeNull();
    // An Ausgang kind, too; the same kind twice is refused with the reason.
    const r2 = addPorts(r.workflow, 'ausgang', 'findings');
    if (!r2.ok) throw new Error(r2.reason);
    const w2 = changeWorkflowAtPath(w, ['workflow'], () => r2.workflow);
    const k2 = w2.blocks.find((b) => b.id === 'workflow');
    expect(k2 && definitionOf(k2)?.outputs).toEqual(['positions', 'findings']);
    expect(addPorts(r2.workflow, 'eingang', 'text')).toEqual({ ok: false, reason: 'IN hat schon Text.' });
  });

  it('adds an Eingang where there is none; an Ausgang placed by hand takes every kind and is left alone', () => {
    const empty = emptyWorkflow('innen');
    const r = addPorts(empty, 'eingang', 'rooms');
    expect(r.ok && r.workflow.blocks).toEqual([{ id: 'eingang', definition: 'eingang', config: { plugs: [{ kind: 'rooms' }] } }]);
    const byHand = addBlock(empty, 'ausgang').workflow;
    expect(addPorts(byHand, 'ausgang', 'lv')).toMatchObject({ ok: false, reason: expect.stringMatching(/nimmt jede Art/) });
  });
});

describe('Bausteine auf jeder Ebene finden (D3 Rest)', () => {
  it('finds a block inside a node, the top level first, and changes it where it sits', () => {
    const w = collapsed(defaultWorkflow(), ['flaechengewerke', 'lv'], 'Gruppe').workflow;
    expect(w.blocks.some((b) => b.definition === 'lv')).toBe(false);
    expect(hasBlock(w, 'lv')).toBe(true);
    expect(blockOf(w, 'lv')?.id).toBe('lv');
    expect(blockWithId(w, 'lv')?.path).toEqual(['workflow']);
    expect(allBlocks(w).map((f) => [...f.path, f.block.id].join('/'))).toEqual([
      'raumliste',
      'workflow',
      'workflow/eingang',
      'workflow/flaechengewerke',
      'workflow/lv',
      'workflow/ausgang',
    ]);
    const fresh = changeBlock(w, 'lv', (b) => ({ ...b, config: { ...b.config, x: 1 } }));
    expect(workflowAtPath(fresh, ['workflow']).blocks.find((b) => b.id === 'lv')?.config).toEqual({ x: 1 });
    expect(changeBlock(w, 'gibtsnicht', (b) => b)).toBe(w);
    // The same id on the top level wins.
    const duplicate = addBlock(w, 'lv').workflow;
    expect(blockWithId(duplicate, 'lv')?.path).toEqual([]);
  });
});
