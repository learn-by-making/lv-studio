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
    long: 'Führt alle Pläne und Dokumente mit Plannummer, Index, Stand und Prüfvermerk. Ein höherer Index macht den alten überholt. Die Workflows, die den Plan lesen, werden zum Nachziehen gemeldet. Am Kabel nimmt er auch Listen und Modelle und meldet, welche ihrer Dateien noch nicht im Register stehen.',
  },
  status: 'ready',
  phase: 'grundlagen',
  inputs: [],
  // KA3: the register and the PDFs travel as one Datenart, the Dokument.
  outputs: ['pdf'],
  // Hands its PDFs on, like the BIM block its model.
  files: {
    // KA3: the PDFs come over the wire from IN as well; Listen and Modelle too (KA3.3, NB5.4): a room
    // book or a model is a Grundlage of the project like a plan.
    inputs: [
      { label: 'Pläne, Dokumente', format: 'pdf', kind: 'pdf' },
      { label: 'Listen (xlsx/csv)', format: 'liste', kind: 'list' },
      { label: 'Modelle (IFC)', format: 'ifc', kind: 'model' },
    ],
    outputs: [{ label: 'PDF', format: 'pdf', kind: 'pdf' }],
  },
  // NE7: the one step of its page by the rule (the register to keep left, the Dokument that goes out right).
  steps: ['Register'],
  contains: [
    'Plannummer und Index nur über Regeln, sonst leer',
    'Gleiche Datei-ID = dieselbe Datei',
    'Nichts wird gelöscht: „überholt“ ist ein Zustand',
    'Ergänzungen (z. B. aus der Post) werden angehängt, nie überschrieben',
  ],
});
