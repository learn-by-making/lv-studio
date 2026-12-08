import { defineBlock } from '../block-id.js';

export const mengenAusPdfBlock = defineBlock({
  id: 'mengen-aus-pdf',
  name: 'Mengen aus PDF-Plan',
  description:
    'Flächen, Längen und Stückzahlen aus einem Vektor-PDF — ohne Kalibrierung keine Menge; die Aufmaßtabellen gehen über „Listen → LV“',
  family: 'LIS',
  role: 'uebersetzer',
  code: 'PDM',
  help: {
    short: 'Flächen, Längen und Stück aus einem Vektor-PDF, nur kalibriert',
    long: 'Misst Flächen, Längen und Stückzahlen in einem Vektor-PDF-Plan. Ohne Kalibrierung entsteht keine Menge. Die Aufmaßtabellen gehen über „Listen → LV“ ins LV.',
  },
  // A person works here, though the block is not an Arbeitsbaustein.
  stationGroup: {
    group: 'arbeit',
    reason: 'A person calibrates and measures in the plan; without that there is no quantity.',
  },
  status: 'ready',
  phase: 'mengen',
  inputs: [],
  outputs: ['list'],
  files: { inputs: [{ label: 'PDF', format: 'pdf', kind: 'pdf' }], outputs: [] },
  steps: ['Kalibrieren', 'Messen', 'Beschriftung', 'Symbole', 'Aufmaß'],
  contains: [
    'Maßstab aus dem Plankopf nur als Vorschlag',
    'Fläche nur aus exakten Eckpunkten, Kurven werden genannt',
    'Symbole nach Form gruppiert, benannt vom Planer',
    'Abgleich Stempel ↔ Polygon ↔ Raumbuch als Befund',
  ],
});
