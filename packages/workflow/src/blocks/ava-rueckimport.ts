import { defineBlock } from '../block-id.js';

export const avaRueckimportBlock = defineBlock({
  id: 'ava-rueckimport',
  name: 'AVA-Rückimport',
  description:
    'X82/X84/X86 lesen und gegen das eigene LV abgleichen — was übernommen wird, wird je Datei gewählt; Konflikte werden nie überschrieben',
  family: 'BEF',
  role: 'uebersetzer',
  code: 'RIM',
  help: {
    short: 'X82, X84 oder X86 einlesen und mit dem eigenen LV abgleichen',
    long: 'Liest Rückläufe aus der AVA und gleicht sie mit dem eigenen LV ab. Was übernommen wird, wird je Datei gewählt. Konflikte mit Werten von Hand werden gemeldet, nie überschrieben.',
  },
  workBlock: true,
  holdsOneFile: true,
  status: 'ready',
  phase: 'export',
  inputs: ['lv'],
  outputs: ['findings'],
  files: { inputs: [{ label: 'X82/X84/X86', format: 'gaeb', kind: 'lv' }], outputs: [] },
  contains: [
    'Voreinstellung: nur Preise',
    'Übernahme als manueller Wert mit Grund „Rückimport …“',
    'eigener GAEB-Leser, an Dateien aus einem AVA-Programm geprüft — Ergebnis prüfen',
  ],
});
