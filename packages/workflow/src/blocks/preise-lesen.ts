import { defineBlock } from '../block-id.js';

export const preiseLesenBlock = defineBlock({
  id: 'preise-lesen',
  name: 'Preise lesen',
  description:
    'Preise lesen: die Angebote (X84) am Eingang, nach der Verwendung ihres Steckers, oder eine Preisliste oder Preisdatenbank im Baustein — je Preis OZ, Kurztext, Einheit, EP und Bieter; ein fehlender Preis bleibt leer',
  family: 'PRS',
  role: 'uebersetzer',
  code: 'PRL',
  help: {
    short: 'Preise aus Angeboten (X84) am Eingang oder aus einer Preisliste lesen',
    long: 'Liest die Angebote, die am Eingang mit der Verwendung Angebot ankommen, und gibt ihre Preise weiter: je Preis OZ, Kurztext, Einheit, EP, Bieter und Datei. Das LV mit der Verwendung Ausschreibungs-LV geht unverändert weiter. Eine Datei mit der Verwendung Standard wird nicht gelesen, sondern genannt; die Verwendung setzt man an IN. Ohne Angebote am Eingang liest der Baustein eine Preisliste oder Preisdatenbank, die er selbst hält, und füllt nur leere Preise. Ein fehlender Preis bleibt leer. In die Preisdatenbank schreibt der Baustein nichts.',
  },
  status: 'ready', // NE14.3: Angebote nach ihrer Rolle an IN; Seite nach der Regel für Bausteinseiten
  phase: 'vergabe',
  // The LV (or LV part) whose prices are read; NE14: the tendered LV and the offers by the Rolle of their plug at
  // IN. A plug without a Rolle still brings the LV part whose empty prices the block fills (the Workflow „Preise“).
  inputs: ['lv'],
  inputRoles: { lv: { roles: ['ausschreibung', 'angebot'], required: false } },
  steps: ['Preise'],
  outputs: ['prices', 'lv'],
  outputLabels: { lv: 'LV mit Preisen' },
  files: { inputs: [{ label: 'X84 / Preisdatenbank', format: 'gaeb' }], outputs: [] },
  contains: [
    'X84 über den Leser des AVA-Rückimports (Ergebnis prüfen)',
    'Preisdatenbank über ihren eigenen Leser; Zeilen, die nicht passen, gezählt',
    'Schreibt nichts in die Preisdatenbank — das macht „In Preisdatenbank übernehmen“ auf Klick',
  ],
});
