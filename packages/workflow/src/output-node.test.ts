import { describe, expect, it } from 'vitest';
import { BLOCKS, PORT_KINDS } from './catalogue.js';
import { classificationOf } from './families.js';
import { OUTPUT_NODE_ID, INPUT_NODE_ID, WORKFLOW_NODE_ID } from './nodes.js';
import { runWorkflow } from './run.js';
import {
  addBlock,
  connect,
  connectionProblem,
  definitionOf,
  type Workflow,
  workflowOutputKinds,
  workflowIssues,
} from './workflow.js';

const empty = (): Workflow => ({ id: 'w', name: 'w', blocks: [], connections: [] });

describe('the Ausgang as the „Out“ of a workflow, also on the top level (0058 4c)', () => {
  it('is in the catalogue to pick from; the Eingang and the Workflow node are not, and no pass-through block', () => {
    const ids = BLOCKS.map((b) => b.id);
    expect(ids).toContain(OUTPUT_NODE_ID);
    expect(ids).not.toContain(INPUT_NODE_ID);
    expect(ids).not.toContain(WORKFLOW_NODE_ID);
    expect(ids.filter((id) => /durchreiche|null/i.test(id))).toEqual([]);
    expect(classificationOf(OUTPUT_NODE_ID)).toEqual({ family: 'WFL', role: 'ausgabe' });
  });

  it('placed by hand it takes every kind; what is wired in is what the workflow gives out', () => {
    let wf = addBlock(addBlock(addBlock(empty(), 'raumliste').workflow, 'flaechengewerke').workflow, OUTPUT_NODE_ID).workflow;
    const out = wf.blocks.find((b) => b.definition === OUTPUT_NODE_ID);
    expect(definitionOf(out!)?.inputs).toEqual([...PORT_KINDS]);
    expect(workflowOutputKinds(wf)).toEqual([]);
    expect(workflowIssues(wf).find((i) => i.blockId === OUTPUT_NODE_ID)?.hint).toContain('gibt der Workflow nach außen weiter');
    expect(connectionProblem(wf, 'flaechengewerke', OUTPUT_NODE_ID)).toBeNull();
    wf = connect(connect(wf, 'raumliste', 'flaechengewerke'), 'flaechengewerke', OUTPUT_NODE_ID);
    expect(wf.connections.at(-1)).toEqual({ from: 'flaechengewerke', to: OUTPUT_NODE_ID, fromPort: 'positions', toPort: 'positions' });
    expect(workflowOutputKinds(wf)).toEqual(['positions']);
    // It gives nothing on a wire itself.
    expect(connectionProblem(wf, OUTPUT_NODE_ID, 'flaechengewerke')).toContain('gibt nichts weiter');
  });

  it('a run collects what reaches it, and it is not counted as a block that ran', async () => {
    let wf = addBlock(addBlock(empty(), 'raumliste').workflow, OUTPUT_NODE_ID).workflow;
    wf = connect(wf, 'raumliste', OUTPUT_NODE_ID);
    const report = await runWorkflow(wf, { raumliste: () => ({ rooms: ['R1'] }) });
    expect(report.ran).toEqual(['raumliste']);
    expect(report.workflowOutput).toEqual({ rooms: ['R1'] });
  });

  it('inside a Workflow node an Ausgang placed by hand gives the node the kinds wired into it', () => {
    let inside = addBlock(addBlock(empty(), 'raumliste').workflow, OUTPUT_NODE_ID).workflow;
    inside = connect(inside, 'raumliste', OUTPUT_NODE_ID);
    const node = { id: 'k', definition: WORKFLOW_NODE_ID, config: { workflow: inside } };
    expect(definitionOf(node)?.outputs).toEqual(['rooms']);
    // An Ausgang with `kinds` (from „zusammenklappen“) keeps them.
    const fixed = { id: 'a', definition: OUTPUT_NODE_ID, config: { kinds: ['lv'] } };
    expect(definitionOf(fixed)?.inputs).toEqual(['lv']);
  });
});
