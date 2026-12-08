import { defineBlock } from '../block-id.js';

export const preisdatenbankUebernehmenBlock = defineBlock({
  id: 'preisdatenbank-uebernehmen',
  name: 'In Preisdatenbank übernehmen',
  description:
    'Die Preise eines Preisspiegels in die eigene Preisdatenbank: je Preis Bieter, Angebotsdatum und Vergabe, wie angeboten (nicht indexiert) — nur auf Klick „Übernehmen“',
  family: 'PRS',
  role: 'ausgabe',
  code: 'PDU',
  help: {
    short: 'Preise eines Preisspiegels in die eigene Preisdatenbank, nur auf Klick',
    long: 'Legt jeden Preis des Preisspiegels mit Bieter, Angebotsdatum und Vergabe in der Preisdatenbank ab, wie angeboten und nicht indexiert. Geschrieben wird nur auf Klick „Übernehmen“. Ein Bieter, der schon drin ist, wird gemeldet; ein fehlendes Angebotsdatum nicht geraten.',
  },
  status: 'preparation', // schreibt nur auf Klick auf der Seite Preisdatenbank, die nicht in der Beta ist
  phase: 'vergabe',
  inputs: ['prices'],
  outputs: [],
  files: { inputs: [], outputs: [] },
  contains: [
    'Schreibt nur auf Klick, nie im Hintergrund',
    'Gleiche Vergabe und gleicher Bieter: gemeldet, nicht doppelt',
    'Fehlendes Angebotsdatum: gemeldet, nicht geraten',
    'Indexiert wird beim Lesen, über die Indexkette',
  ],
});
