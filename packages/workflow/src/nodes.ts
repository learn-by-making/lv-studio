/**
 * The blocks of a nested workflow: the Workflow node and, inside it, its Eingang and
 * Ausgang. They are not in the catalogue the planner picks from — a Workflow node comes from
 * „zusammenklappen“, its Eingang and Ausgang come with it — but `blockById()` finds them, so a
 * nested workflow connects, runs and is explained through the same functions as a flat one.
 *
 * Their ports are not fixed: `definitionOf(instance)` gives each instance the ports of its
 * configuration (`config.kinds` on Eingang and Ausgang; on the Workflow node the ports of its
 * Eingang and Ausgang inside).
 *
 * The Ausgang is also in the catalogue, as the „Out“ of a workflow on
 * any level: placed by hand it has no `kinds` yet and takes every kind, and what is wired into it
 * is what the workflow gives out (`workflowOutputKinds()`) — what a workflow laid into the palette will
 * hand on as a node. The Eingang is in the catalogue too (KB1): placed by hand it has no plug yet,
 * and a file loaded at it gives it one. There is no pass-through block.
 */

export const WORKFLOW_NODE_ID = 'workflow';
/**
 * Eingang and Ausgang inside a Workflow node are called IN and OUT on screen; the ids
 * stay `eingang` and `ausgang`, because every project file names its blocks by them.
 */
export const INPUT_NODE_ID = 'eingang';
export const OUTPUT_NODE_ID = 'ausgang';

/** The Workflow node, its IN and its OUT. IN and OUT are also in `BLOCKS` (and so `BlockId`s). */
export type WorkflowNodeId = typeof WORKFLOW_NODE_ID | typeof INPUT_NODE_ID | typeof OUTPUT_NODE_ID;

export function isWorkflowNodeId(id: string): id is WorkflowNodeId {
  return id === WORKFLOW_NODE_ID || id === INPUT_NODE_ID || id === OUTPUT_NODE_ID;
}

