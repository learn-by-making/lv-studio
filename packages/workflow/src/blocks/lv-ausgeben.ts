import { defineBlock } from '../block-id.js';

export const lvAusgebenBlock = defineBlock({
  // KA2.4: one Ausgabe for the LV, in place of GAEB schreiben, PDF schreiben, Tabelle schreiben and
  // Austausch schreiben. It takes an LV only (Decision 8): a table to GAEB is the Wandler's job.
  id: 'lv-ausgeben',
  name: 'LV ausgeben',
  description:
    'Das LV in den angehakten Formaten ausgeben: GAEB X81, X82, X83, PDF für Bieter oder bepreist, Excel-LV, Mengenermittlung als CSV, Word-LV, lvstudio-lv/1 — je Format eine Ergebnisdatei, mit den Exportern des Exports',
  family: 'LV',
  role: 'ausgabe',
  code: 'LVA',
  help: {
    short: 'Das LV in den angehakten Formaten ausgeben, je Format eine Datei',
    long: 'Die Formate stehen als Häkchen in der Einstellung: GAEB X81, X82, X83; Bieter-PDF ohne Preise oder LV-PDF bepreist; Excel-LV unbepreist oder bepreist, Mengenermittlung als CSV, Word-LV; lvstudio-lv/1 für Bauablauf-Studio. X84, X86 und DA11 sind geplant und werden mit Grund abgelehnt. Je angehaktem Format entsteht eine Ergebnisdatei; ins Projekt geschrieben wird erst mit „Schreiben“. GAEB ist gegen XSD 3.3 und 3.2 geprüft; vor dem Versand in der eigenen AVA kontrollieren. Eine Tabelle wird hier nicht zu GAEB; das macht der Wandler.',
  },
  status: 'ready',
  phase: 'export',
  inputs: ['lv'],
  outputs: [],
  // NE7: the one step of its page by the rule (the formats to tick and write left, its files right).
  steps: ['Formate'],
  files: {
    inputs: [],
    outputs: [
      { label: 'X81/X82/X83', format: 'gaeb' },
      { label: 'PDF', format: 'pdf' },
      { label: 'xlsx/csv', format: 'liste' },
      { label: 'docx', format: 'dokument' },
      { label: 'lvstudio-lv/1', format: 'liste' },
    ],
  },
  contains: [
    'Formate als Häkchen: X81, X82, X83, Bieter-PDF, LV-PDF bepreist, Excel-LV, Excel-LV bepreist, CSV, Word-LV, lvstudio-lv/1',
    'X84, X86 und DA11 geplant, mit Grund abgelehnt',
    'Je angehaktem Format eine Ergebnisdatei, mit demselben Exporter wie der Export',
    'Nimmt nur ein LV; Tabelle → GAEB macht der Wandler',
    'Fehlende Menge bleibt „fehlt“, nie 0',
  ],
});
