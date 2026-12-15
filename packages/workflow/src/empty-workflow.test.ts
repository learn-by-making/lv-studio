import { describe, expect, it } from 'vitest';
import { addEmptyWorkflow, addWorkflowKind, EMPTY_WORKFLOW_NAME_MISSING, freeWorkflowName, isKindGraph } from './kit-graph.js';
import { allBlocks } from './nesting.js';
import { INPUT_NODE_ID, OUTPUT_NODE_ID, WORKFLOW_NODE_ID } from './nodes.js';
import { readPlugs } from './plug.js';
import { workflowKindOf } from './workflow-kinds.js';
import { emptyWorkflow, innerWorkflow, type Workflow } from './workflow.js';

/** An empty workflow with a free name, as a Workflow node without a kind. */

/** A small LV graph: two kind nodes, as a new project has them. */
function kindGraph(): Workflow {
  let wf = emptyWorkflow('LV-Erstellung');
  wf = addWorkflowKind(wf, 'positions').workflow;
  wf = addWorkflowKind(wf, 'lv-assembly').workflow;
  return wf;
}

function added(root: Workflow, name: string) {
  const r = addEmptyWorkflow(root, name);
  if (!r.ok) throw new Error(r.reason);
  return r;
}

describe('freeWorkflowName (NF2: „Workflow“ from „Baustein einfügen“)', () => {
  it('takes the word itself, else the next number no Workflow node of the top level has', () => {
    let root = kindGraph();
    expect(freeWorkflowName(root, 'Eigener Workflow')).toBe('Eigener Workflow');
    root = added(root, 'Eigener Workflow').workflow;
    expect(freeWorkflowName(root, ' Eigener Workflow ')).toBe('Eigener Workflow 2');
    root = added(root, 'Eigener Workflow 2').workflow;
    root = added(root, 'Eigener Workflow 4').workflow;
    expect(freeWorkflowName(root, 'Eigener Workflow')).toBe('Eigener Workflow 3');
    // A kind node is named by its kind's label: that name is taken too.
    const kindName = root.blocks.find((b) => workflowKindOf(b) === 'positions')?.label ?? '';
    expect(kindName).not.toBe('');
    expect(freeWorkflowName(root, kindName)).toBe(`${kindName} 2`);
  });
});

describe('addEmptyWorkflow', () => {
  it('adds a Workflow node with the name, no kind, and only Eingang and Ausgang inside', () => {
    const root = kindGraph();
    const r = added(root, '  Eigene Prüfung ');
    const node = r.workflow.blocks.find((b) => b.id === r.id)!;
    expect(node.definition).toBe(WORKFLOW_NODE_ID);
    expect(node.label).toBe('Eigene Prüfung');
    expect(node.config.kind).toBeUndefined();
    expect(workflowKindOf(node)).toBeNull();
    const inside = innerWorkflow(node)!;
    expect(inside.blocks.map((b) => b.definition)).toEqual([INPUT_NODE_ID, OUTPUT_NODE_ID]);
    expect(inside.connections).toEqual([]);
    for (const b of inside.blocks) {
      expect(b.config.kinds).toBeUndefined();
      expect(readPlugs(b.config)).toEqual([{}]);
    }
    // At the end of the top level: the tab order is the node order.
    expect(r.workflow.blocks.at(-1)?.id).toBe(r.id);
    // The graph it came from is unchanged.
    expect(root.blocks.some((b) => b.id === r.id)).toBe(false);
  });

  it('keeps a graph with kind nodes a kind graph', () => {
    expect(isKindGraph(added(kindGraph(), 'Eigene Prüfung').workflow)).toBe(true);
  });

  it('gives ids free on every level, also when added twice', () => {
    const once = added(kindGraph(), 'A');
    const twice = added(once.workflow, 'B');
    expect(twice.id).not.toBe(once.id);
    const ids = allBlocks(twice.workflow).map((f) => f.block.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('refuses an empty name with a German reason', () => {
    const root = kindGraph();
    expect(addEmptyWorkflow(root, '   ')).toEqual({ ok: false, reason: EMPTY_WORKFLOW_NAME_MISSING });
    expect(addEmptyWorkflow(root, '')).toEqual({ ok: false, reason: EMPTY_WORKFLOW_NAME_MISSING });
  });
});
