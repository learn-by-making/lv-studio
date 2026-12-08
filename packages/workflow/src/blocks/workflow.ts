import type { ShippedBlockDefinition } from '../catalogue.js';
import { WORKFLOW_NODE_ID } from '../nodes.js';

export const workflowBlock: ShippedBlockDefinition<typeof WORKFLOW_NODE_ID> = {
  id: WORKFLOW_NODE_ID,
  name: 'Workflow',
  description: 'Mehrere Bausteine als ein Knoten — hineinsteigen, zusammenklappen, aufklappen',
  family: null,
  role: 'struktur',
  code: 'WFL',
  status: 'ready',
  inputs: [],
  outputs: [],
};
