import { describe, expect, it } from 'vitest';
import { moduleMemoryNamesToEnglish, switchModules } from './modules.js';
import { collapse } from './nesting.js';
import { INPUT_NODE_ID, OUTPUT_NODE_ID } from './nodes.js';
import {
  addBlock,
  type BlockInstance,
  connect,
  defaultWorkflow,
  definitionOf,
  innerWorkflow,
  readConnections,
  readWorkflow,
  setPosition,
  type Workflow,
  workflowNamesToEnglish,
} from './workflow.js';
import { plugKinds, readPlugs } from './plug.js';
import { plugsFromKinds } from './plugs.js';

// The format step: stored field names became English. A file written before keeps the
// German ones (`positionen`, `config.arten` of Eingang and Ausgang, `bruecken`); the readers take
// both and hand on the new ones.

/** A workflow as a file before the format step wrote it: the same content under the old names. */
function asBefore(w: Workflow): Record<string, unknown> {
  const block = (b: BlockInstance): Record<string, unknown> => {
    let config: Record<string, unknown> = { ...b.config };
    // Before the format step the plugs of Eingang and Ausgang were a list of kinds (`arten`).
    if ((b.definition === INPUT_NODE_ID || b.definition === OUTPUT_NODE_ID) && 'plugs' in config) {
      const { plugs: _, ...rest } = config;
      config = { ...rest, arten: plugKinds(readPlugs(b.config)) };
    }
    const inside = innerWorkflow(b);
    if (inside) config = { ...config, workflow: asBefore(inside) };
    return { ...b, config };
  };
  const { positions, ...rest } = w;
  return { ...rest, blocks: w.blocks.map(block), ...(positions ? { positionen: positions } : {}) };
}

function nested(): Workflow {
  let w = setPosition(defaultWorkflow(), 'raumliste', { x: 0, y: 0 });
  w = setPosition(w, 'flaechengewerke', { x: 200, y: 50 });
  w = setPosition(w, 'lv', { x: 400, y: 80 });
  const r = collapse(w, ['flaechengewerke', 'lv']);
  if (!r.ok) throw new Error(r.reason);
  return r.workflow;
}

describe('workflow under its old field names (format step)', () => {
  it('readWorkflow reads positionen and the arten of Eingang and Ausgang, nested too, as the new names', () => {
    const now = nested();
    const before = asBefore(now);
    expect(JSON.stringify(before)).toContain('"arten"');
    expect(JSON.stringify(before)).toContain('"positionen"');
    const read = readWorkflow(before as unknown as Workflow);
    // The kinds become plugs again on reading the file (`plugsFromKinds`, lvstudio/5).
    expect(plugsFromKinds(read)).toEqual(readWorkflow(now));
    expect(JSON.stringify(read)).not.toMatch(/"arten"|"positionen"/);
    const node = read.blocks.find((b) => b.definition === 'workflow');
    expect(node ? definitionOf(node)?.inputs : null).toEqual(['rooms']);
  });

  it('readConnections finds the ports of an Eingang that still says arten', () => {
    const blocks = [
      { id: 'e', definition: INPUT_NODE_ID, config: { arten: ['rooms'] } },
      { id: 'f', definition: 'flaechengewerke', config: {} },
    ];
    expect(readConnections(blocks, [{ from: 'e', to: 'f' }])).toEqual([{ from: 'e', to: 'f', fromPort: 'rooms', toPort: 'rooms' }]);
  });

  it('renames only where the old name is there and the new one is not; other blocks keep their keys', () => {
    const now = nested();
    expect(workflowNamesToEnglish(now)).toEqual(now);
    const once = workflowNamesToEnglish(asBefore(now));
    expect(workflowNamesToEnglish(once)).toEqual(once);
    // Both present: the new one wins, nothing is overwritten.
    const both = { ...now, positionen: { lv: { x: 1, y: 1 } } };
    expect(workflowNamesToEnglish(both).positions).toEqual(now.positions);
    // `arten` of any other block is that block's own setting.
    const other = { id: 'x', name: 'x', blocks: [{ id: 'r', definition: 'raumliste', config: { arten: ['a'] } }], connections: [] };
    expect(workflowNamesToEnglish(other)).toEqual(other);
    expect(workflowNamesToEnglish(null)).toBe(null);
  });

  it('a module memory with bruecken switches back on as one with bridges', () => {
    let wf = addBlock(defaultWorkflow(), 'leistungsfaecher').workflow;
    wf = { ...wf, connections: [] };
    wf = connect(wf, 'raumliste', 'flaechengewerke', 'rooms');
    wf = connect(wf, 'flaechengewerke', 'leistungsfaecher', 'positions');
    wf = connect(wf, 'leistungsfaecher', 'lv', 'positions');
    const off = switchModules(wf, 'leistungsfaecher', false);
    const memory = off.remembered;
    if (!memory?.bridges) throw new Error('no bridges');
    const { bridges, ...rest } = memory;
    const before = { ...rest, bruecken: bridges };
    expect(moduleMemoryNamesToEnglish(before)).toEqual(memory);
    expect(moduleMemoryNamesToEnglish(memory)).toEqual(memory);
    const onOld = switchModules(off.workflow, 'leistungsfaecher', true, before as unknown as typeof memory);
    const onNew = switchModules(off.workflow, 'leistungsfaecher', true, memory);
    expect(onOld.workflow).toEqual(onNew.workflow);
    expect(onOld.workflow.connections).not.toContainEqual({ from: 'flaechengewerke', to: 'lv', fromPort: 'positions', toPort: 'positions' });
  });
});
