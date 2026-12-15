import { describe, expect, it } from 'vitest';
import { addDefaultWorkflow } from './default-workflows.js';
import { addEmptyWorkflow, addWorkflowKind } from './kit-graph.js';
import { INPUT_NODE_ID } from './nodes.js';
import { readPlugs } from './plug.js';
import { plugFileSet } from './plugs.js';
import { connect, emptyWorkflow, innerWorkflow, type Workflow } from './workflow.js';
import { workflowInputDrop, workflowInputsFrom, workflowInputTake, workflowOutputOffers } from './workflow-input.js';

/** A Vergabeeinheit's graph: Planung auswerten, Mengen, LV zusammenstellen, wired as a new one is. */
function ve(): { root: Workflow; planning: string; quantities: string; assembly: string } {
  let root = emptyWorkflow('LV-Erstellung');
  const p = addWorkflowKind(root, 'planning');
  const q = addWorkflowKind(p.workflow, 'quantities');
  const a = addWorkflowKind(q.workflow, 'lv-assembly');
  root = connect(connect(a.workflow, p.id, q.id, 'list'), q.id, a.id, 'positions');
  return { root, planning: p.id, quantities: q.id, assembly: a.id };
}

function inputOf(root: Workflow, node: string) {
  const inside = innerWorkflow(root.blocks.find((b) => b.id === node) ?? { id: '', definition: '', config: {} });
  return { inside, input: inside?.blocks.find((b) => b.definition === INPUT_NODE_ID) };
}

describe('another Workflow’s output as a Workflow’s input (NE6.0)', () => {
  it('a free plug of an added Workflow is offered the outputs of the others, each judged by connectionProblem()', () => {
    const { root, assembly } = ve();
    const added = addEmptyWorkflow(root, 'Eigene Prüfung');
    if (!added.ok) throw new Error(added.reason);
    const offers = workflowOutputOffers(added.workflow, added.id, 0);
    expect(offers.map((o) => [o.workflow, o.kind, o.problem])).toEqual([
      ['Planung auswerten', 'list', null],
      ['Mengen', 'positions', null],
      ['LV zusammenstellen', 'lv', null],
    ]);
    expect(offers.find((o) => o.from === assembly)?.output).toBe('LV');
  });

  it('taking one wires the top level and IN inside, the plug takes the kind; the same wire the Baukasten shows', () => {
    const { root, assembly } = ve();
    const d = addDefaultWorkflow(root, 'preise-schaetzen');
    if (!d.ok) throw new Error(d.reason);
    const r = workflowInputTake(d.workflow, d.id, 0, assembly, 'lv');
    if (!r.ok) throw new Error(r.reason);
    expect(r.workflow.connections).toContainEqual({ from: assembly, to: d.id, fromPort: 'lv', toPort: 'lv' });
    expect(workflowInputsFrom(r.workflow, d.id, 0)).toEqual([assembly]);
    // Taken again: connectionProblem() says why not.
    const again = workflowInputTake(r.workflow, d.id, 0, assembly, 'lv');
    expect(again).toEqual({ ok: false, reason: 'Diese Verbindung besteht bereits.' });
    // Given up: the wire goes; the plug keeps its kind, a wire inside still leaves it.
    const dropped = workflowInputDrop(r.workflow, d.id, 0, assembly);
    expect(dropped.connections.some((c) => c.to === d.id)).toBe(false);
    expect(workflowInputsFrom(dropped, d.id, 0)).toEqual([]);
  });

  it('a free plug takes its kind from the chosen output, and IN is wired into the first block that takes it', () => {
    const { root, quantities } = ve();
    const d = addDefaultWorkflow(root, 'raeume-bodenbelag');
    if (!d.ok) throw new Error(d.reason);
    // Its free plug waits for a file; another Workflow's positions do not fit a Liste, but are offered as the node takes them.
    const r = workflowInputTake(d.workflow, d.id, 0, quantities, 'positions');
    if (!r.ok) throw new Error(r.reason);
    const { inside, input } = inputOf(r.workflow, d.id);
    expect(readPlugs(input?.config ?? {})[0]?.kind).toBe('positions');
    const lv = inside?.blocks.find((b) => b.definition === 'lv')?.id;
    // The LV already gets positions from „Flächengewerke“: nothing inside is rewired.
    expect(inside?.connections.filter((c) => c.from === input?.id)).toEqual([]);
    expect(lv).toBeDefined();
  });

  it('a plug with a file gives the file up for the Workflow chosen; a plug of another kind is not offered it', () => {
    const { root, planning } = ve();
    const d = addDefaultWorkflow(root, 'raeume-bodenbelag');
    if (!d.ok) throw new Error(d.reason);
    const { input } = inputOf(d.workflow, d.id);
    const filed = plugFileSet(d.workflow, [d.id], input?.id ?? '', 'Raumliste.csv', 'list', 0);
    if (!filed.ok) throw new Error(filed.reason);
    expect(workflowOutputOffers(filed.workflow, d.id, 0).map((o) => o.kind)).toEqual(['list']);
    const r = workflowInputTake(filed.workflow, d.id, 0, planning, 'list');
    if (!r.ok) throw new Error(r.reason);
    const after = inputOf(r.workflow, d.id).input;
    expect(readPlugs(after?.config ?? {})[0]).toEqual({ kind: 'list' });
    // The Liste behind gets the list from IN again.
    expect(inputOf(r.workflow, d.id).inside?.connections).toContainEqual({ from: after?.id, to: 'liste', fromPort: 'list', toPort: 'list' });
  });

  it('a loop is refused with connectionProblem()’s reason', () => {
    const { root, assembly, quantities } = ve();
    // „Mengen“ feeds „LV zusammenstellen“: giving its LV back into „Mengen“ would close a loop.
    const r = workflowInputTake(root, quantities, 0, assembly, 'list');
    expect(r.ok).toBe(false);
    const offers = workflowOutputOffers(root, quantities, 0);
    expect(offers.find((o) => o.from === assembly)).toBeUndefined();
    const take = workflowInputTake(root, assembly, 0, quantities, 'positions');
    expect(take).toEqual({ ok: false, reason: 'Diese Verbindung besteht bereits.' });
  });

  it('only Workflow nodes of the same graph are sources: a block beside them or an unknown id is refused', () => {
    const { root, assembly } = ve();
    const withBlock = { ...root, blocks: [...root.blocks, { id: 'liste-x', definition: 'liste', config: {} }] };
    expect(workflowInputTake(withBlock, assembly, 0, 'liste-x', 'positions')).toEqual({ ok: false, reason: '„Liste“ ist kein Workflow.' });
    expect(workflowInputTake(root, assembly, 0, 'wf-anderswo', 'positions')).toEqual({ ok: false, reason: 'Diesen Workflow gibt es in dieser Vergabeeinheit nicht.' });
    expect(workflowOutputOffers(withBlock, assembly, 0).some((o) => o.from === 'liste-x')).toBe(false);
  });
});
