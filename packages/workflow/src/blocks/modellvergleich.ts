import { defineBlock } from '../block-id.js';

export const modellvergleichBlock = defineBlock({
  id: 'modellvergleich',
  name: 'Modellvergleich',
  description: 'Zwei Stände eines IFC-Modells nach GlobalId vergleichen: neu, entfernt, geändert',
  family: 'BEF',
  role: 'uebersetzer',
  code: 'MVG',
  help: {
    short: 'Zwei Stände eines IFC-Modells vergleichen: neu, entfernt, geändert',
    long: 'Vergleicht zwei Modellstände über die GlobalId der Elemente. Jedes Element ist neu, entfernt oder geändert, mit den betroffenen Werten. Der Vergleich meldet nur und ändert keines der Modelle.',
  },
  status: 'preparation', // läuft, im Rahmen ohne Oberfläche
  phase: 'grundlagen',
  inputs: [],
  outputs: ['findings'],
  files: {
    // Two model inputs: two BIM blocks wired in, each with its state. Which one is
    // the earlier is still the planner's to say in the block (config `vorher` / `nachher`).
    inputs: [
      { label: 'IFC vorher', format: 'ifc', kind: 'model' },
      { label: 'IFC neu', format: 'ifc', kind: 'model' },
    ],
    outputs: [],
  },
  steps: ['Stände', 'Vergleich', 'Befunde'],
  contains: [
    'Abgleich über die GlobalId',
    'Geänderte Werte mit vorher und nachher',
    'Ungültige GlobalIds werden genannt',
  ],
});
