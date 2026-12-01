import { describe, expect, it } from 'vitest';
import { collapse } from './nesting.js';
import { readPlugs } from './plug.js';
import { adoptPlug, editPlugs, plugConnection, plugInUse, plugsFromKinds, portSlots, settlePlugs } from './plugs.js';
import { type Runners, runWorkflow, valuesOf } from './run.js';
import { workflowKindNode } from './workflow-kinds.js';
import { type BlockInstance, connect, definitionOf, disconnect, innerWorkflow, type Workflow } from './workflow.js';

/**
 * The neutral Eingang and Ausgang of a Workflow node: plugs that take the
 * kind from their first cable and show its name, renamed by hand, free again without cable; the node outside shows
 * the same plugs; a file before `lvstudio/5` gets plugs for the kinds that carry a cable.
 */

const blk = (id: string, definition: string, config: Record<string, unknown> = {}): BlockInstance => ({ id, definition, config });

/** Top level: Raumliste → node „N“ (inside: Eingang → Flächengewerke → Ausgang) → LV. */
function graph(): Workflow {
  const inside: Workflow = {
    id: 'innen',
    name: 'N',
    blocks: [blk('eingang', 'eingang', { plugs: [{ kind: 'rooms' }, {}] }), blk('fg', 'flaechengewerke'), blk('ausgang', 'ausgang', { plugs: [{}] })],
    connections: [{ from: 'eingang', to: 'fg', fromPort: 'rooms', toPort: 'rooms' }],
  };
  return {
    id: 'w',
    name: 'w',
    blocks: [blk('raumliste', 'raumliste'), { id: 'n', definition: 'workflow', label: 'N', config: { workflow: inside } }, blk('lv', 'lv')],
    connections: [{ from: 'raumliste', to: 'n', fromPort: 'rooms', toPort: 'rooms' }],
  };
}
const insideOf = (w: Workflow, id = 'n') => innerWorkflow(w.blocks.find((b) => b.id === id) as BlockInstance) as Workflow;
const plugsAt = (w: Workflow, id: string) => readPlugs((w.blocks.find((b) => b.id === id) as BlockInstance).config);

describe('plugs of Eingang and Ausgang', () => {
  it('a free plug takes the kind from the first cable and its name; outside the node shows the same plugs', () => {
    const inside = insideOf(graph());
    const r = plugConnection(inside, 'fg', 'ausgang', 'positions', { block: 'ausgang', side: 'in', plug: 0 });
    if (!r.ok) throw new Error(r.reason);
    const wired = connect(r.workflow, 'fg', 'ausgang', 'positions');
    expect(plugsAt(wired, 'ausgang')).toEqual([{ kind: 'positions' }]);
    // A port with a name of its own does not give it: the Preise block's „LV mit Preisen“ is „LV“.
    const priced: Workflow = { ...wired, blocks: [...wired.blocks, blk('sp', 'schaetzpreise')], connections: wired.connections };
    expect(editPlugs(graph(), [], 'raumliste', { op: 'add' })).toMatchObject({ ok: false });
    const withFree = { ...priced, blocks: priced.blocks.map((b) => (b.id === 'ausgang' ? { ...b, config: { plugs: [{ kind: 'positions' }, {}] } } : b)) };
    const named = plugConnection(withFree, 'sp', 'ausgang', 'lv', { block: 'ausgang', side: 'in', plug: 1 });
    if (!named.ok) throw new Error(named.reason);
    expect(plugsAt(named.workflow, 'ausgang')[1]).toEqual({ kind: 'lv' });
    expect(portSlots(named.workflow.blocks.find((b) => b.id === 'ausgang') as BlockInstance, 'in')[1]?.label).toBe('LV');

    // Outside: the node's ports are the plugs, in order, free ones too.
    const root = graph();
    const node = root.blocks.find((b) => b.id === 'n') as BlockInstance;
    expect(portSlots(node, 'in')).toEqual([
      { kind: 'rooms', label: 'Räume', plug: 0 },
      { kind: null, label: null, plug: 1 },
    ]);
    // A Raumliste has no Liste: refused with the reason. A Türliste plugs in.
    expect(plugConnection(root, 'raumliste', 'n', 'list', { block: 'n', side: 'in', plug: 1 })).toMatchObject({ ok: false, reason: expect.stringMatching(/keinen Ausgang Liste/) });
    const withDoors = { ...root, blocks: [...root.blocks, blk('tl', 'tuerliste')] };
    const outer = plugConnection(withDoors, 'tl', 'n', 'list', { block: 'n', side: 'in', plug: 1 });
    if (!outer.ok) throw new Error(outer.reason);
    expect(plugsAt(insideOf(outer.workflow), 'eingang')[1]).toEqual({ kind: 'list' });
    expect(definitionOf(outer.workflow.blocks.find((b) => b.id === 'n') as BlockInstance)?.inputs).toEqual(['rooms', 'list']);
  });

  it('refuses a second plug of a kind, and a plug that carries another kind', () => {
    const inside = insideOf(graph());
    const r = adoptPlug(inside, 'eingang', 'out', 1, 'rooms');
    expect(r).toMatchObject({ ok: false, reason: expect.stringMatching(/schon einen Stecker für Räume/) });
    expect(adoptPlug(inside, 'eingang', 'out', 0, 'list')).toMatchObject({ ok: false, reason: expect.stringMatching(/trägt schon Räume/) });
  });

  it('renames a plug; the name outside follows; an empty name gives the kind name back', () => {
    const r = editPlugs(graph(), ['n'], 'eingang', { op: 'rename', index: 0, name: 'Raumbuch' });
    if (!r.ok) throw new Error(r.reason);
    expect(plugsAt(insideOf(r.workflow), 'eingang')[0]).toEqual({ kind: 'rooms', name: 'Raumbuch', renamed: true });
    expect(portSlots(r.workflow.blocks.find((b) => b.id === 'n') as BlockInstance, 'in')[0]?.label).toBe('Raumbuch');
    const back = editPlugs(r.workflow, ['n'], 'eingang', { op: 'rename', index: 0, name: ' ' });
    if (!back.ok) throw new Error(back.reason);
    expect(plugsAt(insideOf(back.workflow), 'eingang')[0]).toEqual({ kind: 'rooms' });
  });

  it('without its last cable a plug is free again: a given name stays', () => {
    let w = graph();
    const named = editPlugs(w, ['n'], 'eingang', { op: 'rename', index: 0, name: 'Raumbuch' });
    if (!named.ok) throw new Error(named.reason);
    w = named.workflow;
    // Cable outside gone, inside still there: the plug keeps its kind.
    const outsideGone = settlePlugs(disconnect(w, 'raumliste', 'n', 'rooms'));
    expect(plugsAt(insideOf(outsideGone), 'eingang')[0]?.kind).toBe('rooms');
    // And the inside one too: free, the given name stays.
    const inner = insideOf(outsideGone);
    const both = settlePlugs({ ...outsideGone, blocks: outsideGone.blocks.map((b) => (b.id === 'n' ? { ...b, config: { ...b.config, workflow: disconnect(inner, 'eingang', 'fg', 'rooms') } } : b)) });
    expect(plugsAt(insideOf(both), 'eingang')[0]).toEqual({ name: 'Raumbuch', renamed: true });
    // Nothing to settle: the same object.
    const untouched = graph();
    expect(settlePlugs(untouched)).toBe(untouched);
  });

  it('the node window adds, counts and removes plugs; a cabled plug stays', () => {
    const w = graph();
    expect(plugInUse(w, ['n'], 'eingang', 0)).toBe(true);
    expect(plugInUse(w, ['n'], 'eingang', 1)).toBe(false);
    const added = editPlugs(w, ['n'], 'ausgang', { op: 'add' });
    if (!added.ok) throw new Error(added.reason);
    expect(plugsAt(insideOf(added.workflow), 'ausgang')).toEqual([{}, {}]);
    const counted = editPlugs(w, ['n'], 'eingang', { op: 'count', count: 3 });
    if (!counted.ok) throw new Error(counted.reason);
    expect(plugsAt(insideOf(counted.workflow), 'eingang')).toHaveLength(3);
    expect(editPlugs(w, ['n'], 'eingang', { op: 'count', count: 0 })).toMatchObject({ ok: false });
    expect(editPlugs(w, ['n'], 'eingang', { op: 'remove', index: 0 })).toMatchObject({ ok: false, reason: expect.stringMatching(/Kabel/) });
    const removed = editPlugs(w, ['n'], 'eingang', { op: 'remove', index: 1 });
    if (!removed.ok) throw new Error(removed.reason);
    expect(plugsAt(insideOf(removed.workflow), 'eingang')).toEqual([{ kind: 'rooms' }]);
  });

  it('a run passes the data through the plugs', async () => {
    const inside: Workflow = {
      id: 'i',
      name: 'i',
      blocks: [blk('eingang', 'eingang', { plugs: [{ kind: 'rooms', name: 'Raumbuch', renamed: true }] }), blk('ausgang', 'ausgang', { plugs: [{ kind: 'rooms' }] })],
      connections: [{ from: 'eingang', to: 'ausgang', fromPort: 'rooms', toPort: 'rooms' }],
    };
    const w: Workflow = {
      id: 'w',
      name: 'w',
      blocks: [blk('raumliste', 'raumliste'), { id: 'n', definition: 'workflow', config: { workflow: inside } }, blk('fg', 'flaechengewerke')],
      connections: [
        { from: 'raumliste', to: 'n', fromPort: 'rooms', toPort: 'rooms' },
        { from: 'n', to: 'fg', fromPort: 'rooms', toPort: 'rooms' },
      ],
    };
    const got: unknown[] = [];
    const runners: Runners = {
      raumliste: () => ({ rooms: ['R1'] }),
      flaechengewerke: ({ inputs }) => {
        got.push(...valuesOf<string>(inputs, 'rooms'));
        return { positions: [] };
      },
    };
    const report = await runWorkflow(w, runners);
    expect(report.ran).toContain('fg');
    expect(got).toEqual(['R1']);
  });
});

describe('plug names before 768', () => {
  it('a name taken from the other end reads as the kind name; a name given by hand stays', () => {
    const config = { plugs: [{ kind: 'lv', name: 'LV mit Preisen' }, { kind: 'rooms', name: 'Raumbuch', renamed: true }, { name: 'alt' }] };
    expect(readPlugs(config)).toEqual([{ kind: 'lv' }, { kind: 'rooms', name: 'Raumbuch', renamed: true }, {}]);
    const holder = blk('ausgang', 'ausgang', config);
    expect(portSlots(holder, 'in').map((s) => s.label)).toEqual(['LV', 'Raumbuch', null]);
  });
});

describe('plugs from the kinds of a file before lvstudio/5', () => {
  it('keeps the kinds with a cable inside or outside, by the kind name, drops the rest', () => {
    // The Mengen node as a file of lvprojekt/4 had it, its Eingang with every kind.
    const node = workflowKindNode('quantities', 'wf-q');
    const inside = innerWorkflow(node) as Workflow;
    const all = ['rooms', 'list', 'positions', 'lv', 'text', 'findings', 'prices'];
    const old: Workflow = {
      id: 'w',
      name: 'w',
      blocks: [
        blk('sp', 'schaetzpreise'),
        {
          ...node,
          config: {
            ...node.config,
            workflow: {
              ...inside,
              blocks: inside.blocks.map((b) => (b.definition === 'eingang' ? { ...b, config: { kinds: [...all] } } : b.definition === 'ausgang' ? { ...b, config: { kinds: [...all] } } : b)),
            },
          },
        },
      ],
      connections: [{ from: 'sp', to: 'wf-q', fromPort: 'lv', toPort: 'lv' }],
    };
    const read = plugsFromKinds(old);
    const now = insideOf(read, 'wf-q');
    // rooms and list are wired inside; lv only outside, from „LV mit Preisen“ and still „LV“.
    expect(plugsAt(now, 'eingang')).toEqual([{ kind: 'rooms' }, { kind: 'list' }, { kind: 'lv' }]);
    expect(plugsAt(now, 'ausgang')).toEqual([{ kind: 'positions' }]);
    // Idempotent.
    expect(plugsFromKinds(read)).toBe(read);
  });

  it('collapse gives the new node plugs for the kinds crossing its edge', () => {
    const w: Workflow = {
      id: 'w',
      name: 'w',
      blocks: [blk('raumliste', 'raumliste'), blk('fg', 'flaechengewerke'), blk('lv', 'lv')],
      connections: [
        { from: 'raumliste', to: 'fg', fromPort: 'rooms', toPort: 'rooms' },
        { from: 'fg', to: 'lv', fromPort: 'positions', toPort: 'positions' },
      ],
    };
    const r = collapse(w, ['fg']);
    if (!r.ok) throw new Error(r.reason);
    const inside = insideOf(r.workflow, r.id);
    expect(plugsAt(inside, 'eingang')).toEqual([{ kind: 'rooms' }]);
    expect(plugsAt(inside, 'ausgang')).toEqual([{ kind: 'positions' }]);
  });
});
