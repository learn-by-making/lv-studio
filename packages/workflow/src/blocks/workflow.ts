import type { ShippedBlockDefinition } from '../catalogue.js';
import { WORKFLOW_NODE_ID } from '../nodes.js';

export const workflowBlock: ShippedBlockDefinition<typeof WORKFLOW_NODE_ID> = {
  id: WORKFLOW_NODE_ID,
  name: 'Workflow',
  description: 'Ein eigener Workflow mit IN und OUT und eigenem Tab',
  family: null,
  role: 'struktur',
  code: 'WFL',
  status: 'ready',
  inputs: [],
  outputs: [],
};
