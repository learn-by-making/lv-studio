import { defineBlock } from '../block-id.js';

export const lvMorphBlock = defineBlock({
  id: 'lv-morph',
  name: 'LV-Morph',
  description:
    'Ein LV umbauen: Titel zusammenlegen, teilen, umbenennen, OZ-Maske und Nummerierung — erst Vorschau, dann Übernehmen als ein Rückgängig-Schritt',
  family: 'LV',
  role: 'uebersetzer',
  code: 'LVM',
  help: {
    short: 'LV umbauen: Titel, OZ-Maske, Nummerierung; erst als Vorschau',
    long: 'Legt Titel zusammen, teilt oder benennt sie um und ändert OZ-Maske und Nummerierung. Jede Änderung erscheint zuerst als Vorschau. Übernehmen ist ein einziger Rückgängig-Schritt; feste OZ bleiben stehen.',
  },
  status: 'preparation', // läuft, im Rahmen ohne Oberfläche
  phase: 'vorlagen',
  // A filter on the LV: the wire carries the previewed LV; the project's LV changes
  // only with „Übernehmen“.
  inputs: ['lv'],
  outputs: ['lv'],
  steps: ['Plan', 'Vorschau', 'Übernehmen'],
  contains: [
    'Nichts wird automatisch aufgelöst',
    'Vorschau als LV-Vergleich alt ↔ neu',
    'Zuordnung alte OZ → neue OZ als CSV/XLSX',
  ],
});
