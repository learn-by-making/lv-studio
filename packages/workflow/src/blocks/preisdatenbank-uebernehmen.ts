import { defineBlock } from '../block-id.js';

export const preisdatenbankUebernehmenBlock = defineBlock({
  id: 'preisdatenbank-uebernehmen',
  name: 'In Preisdatenbank übernehmen',
  description:
    'Die Preise eines LV oder eines Preisspiegels in die eigene Preisdatenbank: je Preis seine Herkunft, Preisstand oder Angebotsdatum und Vergabe, nicht indexiert — nur auf Klick „Übernehmen“',
  family: 'PRS',
  role: 'ausgabe',
  code: 'PDU',
  help: {
    short: 'Preise eines LV oder eines Preisspiegels in die eigene Preisdatenbank, nur auf Klick',
    long: 'Legt jeden Preis eines LV mit seiner Herkunft (von Hand mit Grund, aus einer Datei, vorbelegt), dem Preisstand und der Vergabe in der Preisdatenbank ab; die Preise eines Preisspiegels je Bieter mit Angebotsdatum. Nicht indexiert; indexiert wird beim Lesen. Geschrieben wird nur auf Klick „Übernehmen“. Was schon drin ist, wird gemeldet; ein fehlender Preisstand oder ein fehlendes Angebotsdatum nicht geraten.',
  },
  status: 'ready', // NE8.5: eigene Seite, die Preise eines LV mit Herkunft
  phase: 'vergabe',
  // NE8.5: an LV (its EPs with where each came from) or a Preisspiegel's prices.
  inputs: ['lv', 'prices'],
  outputs: [],
  files: { inputs: [], outputs: [] },
  steps: ['Übernehmen'],
  contains: [
    'Schreibt nur auf Klick, nie im Hintergrund',
    'Je Preis eines LV seine Herkunft: von Hand mit Grund, aus einer Datei, vorbelegt',
    'Gleiche Vergabe und gleicher Bieter: gemeldet, nicht doppelt',
    'Fehlendes Angebotsdatum: gemeldet, nicht geraten',
    'Indexiert wird beim Lesen, über die Indexkette',
  ],
});
