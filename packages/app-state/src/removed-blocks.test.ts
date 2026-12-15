// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { allBlocks, blockById, changeWorkflowAtPath, innerWorkflow, shippedBlock, WORKFLOW_NODE_ID, workflowAtPath, workflowIssues } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { behaviourOf } from './blocks/index.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

const st = () => useStore.getState();
const sp = () => useStack.getState();
const TRACK = 'bodenbelag/lv-erstellung';

/**
 * A project saved while the planned block „Langdock (remote)“ (`langdock`) was still in the catalogue,
 * one of it in the first Workflow node, returned as the saved file's text. The block is gone since NF2a
 * (13 Dec 2026); a stored `definition` is any string, so the file still opens.
 */
function fileWithLangdock(): { text: string; node: string } {
  sp().newProject('2d', 'Probehaus am Weiher', [{ name: 'Bodenbelag', lotNr: '01' }]);
  sp().openTrack(TRACK);
  const node = st().workflow.blocks.find((b) => b.definition === WORKFLOW_NODE_ID);
  if (!node) throw new Error('kein Workflow-Knoten');
  const inside = workflowAtPath(st().workflow, [node.id]);
  useStore.setState({
    workflow: changeWorkflowAtPath(st().workflow, [node.id], () => ({ ...inside, blocks: [...inside.blocks, { id: 'langdock', definition: 'langdock', config: {} }] })),
  });
  return { text: sp().saveStack(), node: node.id };
}

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  st().newProject();
});

describe('a stored project that still names the removed block „Langdock“ (NF2a)', () => {
  it('opens with the block kept as it was, unknown to the catalogue, and the LV still runs', async () => {
    const { text, node } = fileWithLangdock();
    useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
    st().newProject();
    expect(sp().loadStack(text, 'probehaus.lvstudio').ok).toBe(true);
    sp().openTrack(TRACK);
    // Kept, never dropped or renamed: the file stays as it came.
    const kept = allBlocks(st().workflow).find((f) => f.block.definition === 'langdock');
    expect(kept?.path).toEqual([node]);
    // No authority knows it any more: catalogue, behaviour, definition.
    expect(shippedBlock('langdock')).toBeUndefined();
    expect(blockById('langdock')).toBeUndefined();
    expect(behaviourOf('langdock')).toBeUndefined();
    // What the planner is told: an unknown block, named by its stored definition.
    const inside = innerWorkflow(st().workflow.blocks.find((b) => b.id === node) ?? { id: '', definition: '', config: {} });
    expect(inside && workflowIssues(inside).find((i) => i.blockId === 'langdock')?.text).toBe('Unbekannter Baustein „langdock“');
    // A run does not stop at it, and saving writes it back unchanged.
    await st().generateLv();
    expect(st().runReport?.cyclic).toBe(false);
    // As before, when it was planned („noch nicht verfügbar“), the run passes it by and names it.
    expect(st().runReport?.skipped.find((x) => x.id.endsWith('langdock'))?.reason).toBe('„langdock“ steht nicht im Baukasten.');
    expect(sp().saveStack()).toContain('"definition": "langdock"');
  }, 60_000);
});
