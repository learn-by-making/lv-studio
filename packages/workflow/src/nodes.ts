import type { BlockDefinition, PortKind } from './catalogue.js';

/**
 * The blocks of a nested workflow (0058): the Workflow node and, inside it, its Eingang and
 * Ausgang. They are not in the catalogue the planner picks from — a Workflow node comes from
 * „zusammenklappen“, its Eingang and Ausgang come with it — but `blockById()` finds them, so a
 * nested workflow connects, runs and is explained through the same functions as a flat one.
 *
 * Their ports are not fixed: `definitionOf(instance)` gives each instance the ports of its
 * configuration (`config.kinds` on Eingang and Ausgang; on the Workflow node the ports of its
 * Eingang and Ausgang inside).
 *
 * The Ausgang is also in the catalogue (0058 4c), as the „Out“ of a workflow on
 * any level: placed by hand it has no `kinds` yet and takes every kind, and what is wired into it
 * is what the workflow gives out (`workflowOutputKinds()`) — what a workflow laid into the palette will
 * hand on as a node. The Eingang stays inside a node, and there is no pass-through block.
 */

/** Every kind a wire can carry; an Ausgang without `kinds` takes each. Same list as `PORT_KINDS`. */
const ALL_KINDS: readonly PortKind[] = [
  'rooms',
  'list',
  'positions',
  'lv',
  'text',
  'findings',
  'prices',
  'costs',
  'notes',
  'products',
  'register',
  'model',
  'pdf',
  'gaeb',
  'termine',
];

export const WORKFLOW_NODE_ID = 'workflow';
/**
 * Eingang and Ausgang inside a Workflow node are called IN and OUT on screen; the ids
 * stay `eingang` and `ausgang`, because every project file names its blocks by them.
 */
export const INPUT_NODE_ID = 'eingang';
export const OUTPUT_NODE_ID = 'ausgang';

export const WORKFLOW_NODES: readonly BlockDefinition[] = [
  {
    id: WORKFLOW_NODE_ID,
    name: 'Workflow',
    description: 'Mehrere Bausteine als ein Knoten — hineinsteigen, zusammenklappen, aufklappen',
    maturity: 'experimental',
    available: true,
    icon: 'layers',
    inputs: [],
    outputs: [],
  },
  {
    id: INPUT_NODE_ID,
    name: 'IN',
    description: 'Was von außen in diesen Workflow kommt: je Stecker ein Eingang des Knotens',
    maturity: 'experimental',
    available: true,
    icon: 'arrow-right',
    inputs: [],
    outputs: [],
  },
  {
    id: OUTPUT_NODE_ID,
    name: 'OUT',
    description: 'Was dieser Workflow nach außen weitergibt: je Stecker ein Ausgang des Knotens',
    maturity: 'experimental',
    available: true,
    icon: 'arrow-right',
    inputs: [...ALL_KINDS],
    outputs: [],
  },
];

export function workflowNode(id: string): BlockDefinition | undefined {
  return WORKFLOW_NODES.find((b) => b.id === id);
}
