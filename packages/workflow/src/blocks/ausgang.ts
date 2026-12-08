import { defineBlock } from '../block-id.js';
import type { PortKind } from '../catalogue.js';
import { OUTPUT_NODE_ID } from '../nodes.js';

/** Every kind a wire can carry; an Ausgang without `kinds` takes each. Same list as `PORT_KINDS`. */
const ALL_KINDS: readonly PortKind[] = [
  'list',
  'positions',
  'lv',
  'text',
  'findings',
  'prices',
  'notes',
  'model',
  'pdf',
  'termine',
];

/**
 * The OUT, also in the catalogue (`BLOCKS`) and so a catalogue block with a help text, like the IN;
 * the Workflow node is not in the catalogue and has none.
 */
export const ausgangBlock = defineBlock({
  id: OUTPUT_NODE_ID,
  name: 'OUT',
  description: 'Was dieser Workflow nach außen weitergibt: je Stecker ein Ausgang des Knotens',
  family: null,
  role: 'struktur',
  code: 'OUT',
  help: {
    short: 'Was dieser Workflow nach außen weitergibt: je Stecker ein Ausgang des Knotens',
    long: 'OUT bestimmt, was ein Workflow nach außen gibt. Ein freier Stecker übernimmt die Datenart vom ersten Kabel und heißt wie sie; der Name lässt sich ändern. Außen am Workflow-Knoten stehen dieselben Stecker als Ausgänge. Er selbst ändert nichts.',
  },
  status: 'ready',
  inputs: [...ALL_KINDS],
  outputs: [],
});
