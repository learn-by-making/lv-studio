import { defineBlock } from '../block-id.js';

export const einarbeitenBlock = defineBlock({
  id: 'einarbeiten',
  name: 'Einarbeiten',
  description:
    'Vom Hinweis zur Position: je offenem Hinweis das Ziel im LV; als erledigt markieren schreibt ins Protokoll',
  family: 'BEF',
  role: 'uebersetzer',
  code: 'EAB',
  help: {
    short: 'Vom Hinweis zur Position: Ziel im LV zeigen, erledigt markieren',
    long: 'Zeigt je offenem Hinweis die Zielposition im LV. Die Änderung macht der Planer; als erledigt markieren schreibt ins Protokoll. Nichts wird von selbst eingearbeitet.',
  },
  status: 'ready',
  phase: 'leselv',
  inputs: ['notes', 'lv'],
  outputs: ['findings'],
  contains: ['Ziel ohne Position wird genannt', 'Erledigt nur durch den Planer'],
});
