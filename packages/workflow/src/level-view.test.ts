import { describe, expect, it } from 'vitest';
import { levelLine, levelView } from './level-view.js';
import { changeWorkflowAtPath } from './nesting.js';
import { addWorkflowKind } from './kit-graph.js';
import { executionOrder, type Workflow } from './workflow.js';

/** A small graph: two lists into one generator, the LV behind it. Blocks stored out of run order. */
const FLAT: Workflow = {
  id: 'flat',
  name: 'Flach',
  blocks: [
    { id: 'lv', definition: 'lv', config: {} },
    { id: 'tueren', definition: 'liste', config: {} },
    { id: 'faecher', definition: 'list2lv', config: {} },
    { id: 'raeume', definition: 'liste', config: {} },
  ],
  connections: [
    { from: 'raeume', to: 'faecher', fromPort: 'list', toPort: 'list' },
    { from: 'tueren', to: 'faecher', fromPort: 'list', toPort: 'list' },
    { from: 'faecher', to: 'lv', fromPort: 'positions', toPort: 'positions' },
    // A second cable between the same two blocks is one wire of the level.
    { from: 'faecher', to: 'lv', fromPort: 'text', toPort: 'text' },
  ],
};

describe('levelView: one level as Baukasten, Fahrplan and the window „Workflow“ show it', () => {
  it('every block of the level in the order of the run, the wires once per pair', () => {
    const v = levelView(FLAT, []);
    expect(v.blocks.map((b) => b.id)).toEqual((executionOrder(FLAT) ?? []).map((b) => b.id));
    expect(v.blocks.map((b) => b.id)).toEqual(['tueren', 'raeume', 'faecher', 'lv']);
    expect(v.wires.map((w) => `${w.from}>${w.to}`)).toEqual(['raeume>faecher', 'tueren>faecher', 'faecher>lv']);
  });

  it('a loop keeps the order of the blocks', () => {
    const loop = { ...FLAT, connections: [...FLAT.connections, { from: 'lv', to: 'raeume', fromPort: 'lv', toPort: 'lv' }] } as Workflow;
    expect(levelView(loop, []).blocks.map((b) => b.id)).toEqual(['lv', 'tueren', 'faecher', 'raeume']);
  });

  it('inside a Workflow node: its blocks with IN and OUT; on the top level: the Workflow nodes', () => {
    const a = addWorkflowKind(FLAT, 'positions');
    const b = addWorkflowKind(a.workflow, 'output');
    const inside = levelView(b.workflow, [a.id]);
    expect(inside.blocks.some((x) => x.definition === 'eingang')).toBe(true);
    expect(inside.blocks.some((x) => x.definition === 'ausgang')).toBe(true);
    const top = levelView(b.workflow, []);
    expect(top.blocks.filter((x) => x.definition === 'workflow').map((x) => x.id)).toEqual([a.id, b.id]);
  });

  it('follows the graph it is given: a block put in shows at once', () => {
    const a = addWorkflowKind(FLAT, 'positions');
    const before = levelView(a.workflow, [a.id]).blocks.length;
    const after = changeWorkflowAtPath(a.workflow, [a.id], (w) => ({ ...w, blocks: [...w.blocks, { id: 'neu', definition: 'normverweise', config: {} }] }));
    expect(levelView(after, [a.id]).blocks.map((x) => x.id)).toContain('neu');
    expect(levelView(after, [a.id]).blocks).toHaveLength(before + 1);
  });
});

describe('levelLine: where the stops of a level stand on the Fahrplan', () => {
  it('one stop per block in the same order; every line runs to the right; one segment per wire', () => {
    const v = levelView(FLAT, []);
    const line = levelLine(v);
    expect(line.stops.map((s) => s.id)).toEqual(v.blocks.map((b) => b.id));
    const at = new Map(line.stops.map((s) => [s.id, s]));
    for (const w of v.wires) expect((at.get(w.to)?.column ?? 0) > (at.get(w.from)?.column ?? 0)).toBe(true);
    expect(line.segments.map((g) => `${g.from}>${g.to}`)).toEqual(v.wires.map((w) => `${w.from}>${w.to}`));
    expect(at.get('lv')).toMatchObject({ column: 2, row: 0 });
    // No two stops on one place.
    expect(new Set(line.stops.map((s) => `${s.column}:${s.row}`)).size).toBe(line.stops.length);
    expect(line).toMatchObject({ columns: 3, rows: 2 });
  });

  it('each segment carries the Datenart of its wire (the first cable between the two)', () => {
    const line = levelLine(levelView(FLAT, []));
    expect(line.segments.map((g) => `${g.from}>${g.to}:${g.kind}`)).toEqual(['raeume>faecher:list', 'tueren>faecher:list', 'faecher>lv:positions']);
  });

  it('a wire between two rows bends once before the stop it runs into; a wire back goes round below', () => {
    const line = levelLine(levelView(FLAT, []));
    const bent = line.segments.find((g) => g.from === 'raeume');
    expect(bent?.points).toHaveLength(4);
    const loop = { ...FLAT, connections: [...FLAT.connections, { from: 'lv', to: 'raeume', fromPort: 'lv', toPort: 'lv' }] } as Workflow;
    // In a loop the order of the blocks holds (lv first): the wire from Fächer back into the LV goes round.
    const back = levelLine(levelView(loop, [])).segments.find((g) => g.from === 'faecher' && g.to === 'lv');
    expect(back?.points).toHaveLength(6);
  });

  it('an empty level has no stop', () => {
    expect(levelLine(levelView({ id: 'leer', name: 'Leer', blocks: [], connections: [] }, []))).toEqual({ stops: [], segments: [], columns: 0, rows: 0 });
  });
});
