import { defineBlock } from '../block-id.js';

export const modellLesenBlock = defineBlock({
  id: 'modell-lesen',
  name: 'Modell lesen',
  description:
    'Ein IFC-Modell lesen und als Modell weitergeben, ohne Räume zuzuordnen — für BIM-Prüfung, „Modell → Liste“, IFC-Ansicht und Gerüst',
  family: 'BIM',
  role: 'uebersetzer',
  code: 'IFC',
  help: {
    short: 'Wird nicht mehr angeboten: IN liest ein IFC-Modell selbst',
    long: 'Wird nicht mehr angeboten: ein IFC-Modell wird an IN geladen und geht als Modell weiter. Ein Projekt, das den Baustein hat, behält ihn; er liest weiter wie bisher.',
  },
  // KA3: IN is the one loader and calls this block's reading function (Section C: it goes).
  status: 'retired', // ausgemustert: nicht angeboten, läuft in alten Projekten
  retiredReason: 'IN liest ein IFC-Modell selbst: die Datei an IN laden, sie geht als Modell weiter.',
  phase: 'grundlagen',
  inputs: [],
  outputs: [],
  files: {
    inputs: [{ label: 'IFC', format: 'ifc' }],
    outputs: [{ label: 'Modell', format: 'ifc', kind: 'model' }],
  },
  contains: [
    'Liest die IFC-Datei im Baustein, sonst das geladene Modell',
    'Schema und Anzahl der Objekte im Bericht',
    'Räume aus dem Modell: der Baustein „Modell → Liste“',
  ],
});
