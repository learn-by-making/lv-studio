import { defineBlock } from '../block-id.js';

export const bimPruefungBlock = defineBlock({
  id: 'bim-pruefung',
  name: 'BIM-Prüfung',
  description:
    'Das IFC-Modell gegen einen Regelsatz oder eine IDS-Datei prüfen — berichtet, ändert nie',
  family: 'BEF',
  role: 'uebersetzer',
  code: 'BPR',
  help: {
    short: 'IFC-Modell gegen Regelsatz oder IDS prüfen: meldet, ändert nichts',
    long: 'Prüft das Modell gegen einen Regelsatz des Workflows oder eine IDS-Datei: Eigenschaften, Werte, Räume, Maße. Befunde tragen genaue Zahlen mit Messart und lassen sich als BCF ausgeben. Das Modell bleibt unverändert.',
  },
  status: 'preparation', // IFC kommt nach der Beta
  phase: 'grundlagen',
  // One block for both: an IDS file is read into a Regelsatz (`idsLesen`)
  // and checked by the same `pruefen()`. Two blocks would be two places
  // that can disagree about what a check is.
  inputs: [],
  outputs: ['findings'],
  files: { inputs: [{ label: 'IFC', format: 'ifc', kind: 'model' }], outputs: [] },
  steps: ['Modell', 'Regelsatz', 'Prüfung', 'Befunde'],
  contains: [
    'Regelvorlagen: Eigenschaft, Werte, Räume, Konsistenz, Klassifikation, Maße',
    'Regelsatz je Workflow als Datei, oder IDS 1.0 (Teilmenge)',
    'Genaue Zahlen mit Messart, nie gerundete',
    'Status je Befund, BCF-Export',
  ],
});
