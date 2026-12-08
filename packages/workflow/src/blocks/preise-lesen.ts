import { defineBlock } from '../block-id.js';

export const preiseLesenBlock = defineBlock({
  id: 'preise-lesen',
  name: 'Preise lesen',
  description:
    'Preise aus einer Datei lesen: ein Angebot (X84) oder eine eigene Preisdatenbank (lvstudio-preisdatenbank/1 und /2) — je Preis OZ, Kurztext, Einheit, EP und Bieter; ein fehlender Preis bleibt leer',
  family: 'PRS',
  role: 'uebersetzer',
  code: 'PRL',
  help: {
    short: 'Preise aus einem Angebot (X84) oder einer Preisdatenbank lesen',
    long: 'Liest ein Angebot (X84, X82, X86) oder eine eigene Preisdatenbank und gibt die Preise weiter: je Preis OZ, Kurztext, Einheit, EP und Bieter. Ein fehlender Preis bleibt leer. In die Preisdatenbank schreibt der Baustein nichts.',
  },
  // Reads a file, but `isSource` does not count it.
  stationGroup: {
    group: 'eingang',
    reason: 'Reads a price file (X84 or own price database); the LV on its wire only names the positions.',
  },
  status: 'preparation', // läuft, im Rahmen ohne Oberfläche
  phase: 'vergabe',
  // The LV (or LV part) whose prices are read.
  inputs: ['lv'],
  outputs: ['prices', 'lv'],
  outputLabels: { lv: 'LV mit Preisen' },
  files: { inputs: [{ label: 'X84 / Preisdatenbank', format: 'gaeb' }], outputs: [] },
  contains: [
    'X84 über den Leser des AVA-Rückimports (Ergebnis prüfen)',
    'Preisdatenbank über ihren eigenen Leser; Zeilen, die nicht passen, gezählt',
    'Schreibt nichts in die Preisdatenbank — das macht „In Preisdatenbank übernehmen“ auf Klick',
  ],
});
