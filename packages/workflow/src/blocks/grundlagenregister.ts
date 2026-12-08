import { defineBlock } from '../block-id.js';

export const grundlagenregisterBlock = defineBlock({
  id: 'grundlagenregister',
  name: 'Grundlagenregister',
  description:
    'Liste aller Pläne und Dokumente mit Plannummer, Index, Stand und Prüfvermerk — ein höherer Index macht den alten überholt und meldet, wer nachziehen muss',
  family: 'PLN',
  role: 'uebersetzer',
  code: 'GRR',
  help: {
    short: 'Pläne und Dokumente mit Nummer, Index, Stand und Prüfvermerk',
    long: 'Führt alle Pläne und Dokumente mit Plannummer, Index, Stand und Prüfvermerk. Ein höherer Index macht den alten überholt. Die Workflows, die den Plan lesen, werden zum Nachziehen gemeldet.',
  },
  status: 'ready',
  phase: 'grundlagen',
  inputs: [],
  // KA3: the register and the PDFs travel as one Datenart, the Dokument.
  outputs: ['pdf'],
  // Hands its PDFs on, like the BIM block its model.
  files: {
    // KA3: the PDFs come over the wire from IN as well.
    inputs: [{ label: 'Pläne, Dokumente', format: 'pdf', kind: 'pdf' }],
    outputs: [{ label: 'PDF', format: 'pdf', kind: 'pdf' }],
  },
  steps: ['Dateien', 'Register', 'Planliste', 'Export'],
  contains: [
    'Plannummer und Index nur über Regeln, sonst leer',
    'Gleiche Datei-ID = dieselbe Datei',
    'Nichts wird gelöscht: „überholt“ ist ein Zustand',
    'Ergänzungen (z. B. aus der Post) werden angehängt, nie überschrieben',
  ],
});
