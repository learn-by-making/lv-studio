import { defineBlock } from '../block-id.js';

export const schaetzpreiseBlock = defineBlock({
  id: 'schaetzpreise',
  name: 'Schätzpreise',
  description:
    'Preisvorschläge aus eigenen Vergaben und Preislisten — ein Vorschlag, kein gesetzter Preis: übernommen wird erst nach Bestätigung, als manueller EP mit Grund',
  family: 'PRS',
  role: 'uebersetzer',
  code: 'SCH',
  help: {
    short: 'Preisvorschläge aus eigenen Vergaben; gesetzt erst nach Bestätigung',
    long: 'Schlägt Einheitspreise aus eigenen Vergaben und Preislisten vor. Ein Vorschlag ist kein Preis: er wird erst nach Bestätigung als Wert von Hand mit Grund übernommen. Ohne Vorschlag bleibt der Preis leer.',
  },
  status: 'ready',
  phase: 'mengen',
  inputs: ['lv'],
  // The LV (part) on the way, with only its empty prices filled.
  outputs: ['prices', 'lv'],
  // NE7: the one step of its page by the rule (Preisbasis and the proposals to confirm left, the prices and the LV right).
  steps: ['Preise'],
  outputLabels: { lv: 'LV mit Preisen' },
  files: { inputs: [{ label: 'Preisbasis xlsx/GAEB', format: 'liste' }], outputs: [] },
  contains: [
    'Andere Einheit passt nie',
    'Mehrere Ansätze: Median, Grund nennt alle Quellen',
    'Indexfaktor nur vom Planer',
  ],
});
