import { defineBlock } from '../block-id.js';
import { INPUT_NODE_ID } from '../nodes.js';

/**
 * The IN, also in the catalogue (`BLOCKS`, KB1): a Strukturbaustein beside OUT, placeable on every
 * level. Placed by hand it has no plug yet; a file loaded at it or a plug set in its window gives it
 * one. The Workflow node itself is not in the catalogue.
 */
export const eingangBlock = defineBlock({
  id: INPUT_NODE_ID,
  name: 'IN',
  description: 'Was von außen in diesen Workflow kommt: je Stecker ein Eingang des Knotens',
  family: null,
  role: 'struktur',
  code: 'IN',
  help: {
    short: 'Was von außen in diesen Workflow kommt: je Stecker ein Eingang des Knotens',
    long: 'IN ist der Ort, an dem Dateien geladen werden. Je Stecker eine Quelle: eine Datei der Ablage oder, außen am Workflow-Knoten, ein Kabel. Die Datei bestimmt die Datenart. Er selbst ändert nichts.',
  },
  status: 'ready',
  inputs: [],
  outputs: [],
});
