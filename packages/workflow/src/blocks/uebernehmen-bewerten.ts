import { defineBlock } from '../block-id.js';

export const uebernehmenBewertenBlock = defineBlock({
  id: 'uebernehmen-bewerten',
  name: 'Übernehmen',
  description:
    'Positionen aus Vorlagen markieren (übernehmen, prüfen, verwerfen) und als Gliederung vorschlagen, Vorlagen aus der Vorlagenbibliothek wählen — Mengen bleiben offen',
  family: 'POS',
  role: 'uebersetzer',
  code: 'UEB',
  help: {
    short: 'Positionen aus Vorlagen markieren: übernehmen, prüfen, verwerfen',
    long: 'Jede Position einer Vorlage wird als übernehmen, prüfen oder verwerfen markiert. Dazu kommen die Vorlagen, die aus der Vorlagenbibliothek der Eigenen Einstellungen gewählt sind; ihre Textbausteine gehen als Text weiter. Das Ergebnis ist ein Gliederungsvorschlag. Mengen bleiben offen, weil sie zum neuen Projekt gehören.',
  },
  status: 'ready', // NE8.3: eigene Seite (Markieren)
  phase: 'vorlagen',
  // An LV read elsewhere („GAEB → LV“) can be wired in; from IN a plug with the Rolle Vorlage, or none (NE14).
  inputs: ['lv'],
  inputRoles: { lv: { roles: ['vorlage'], required: false } },
  // `text`: the text blocks of the templates chosen from the Vorlagenbibliothek (KA2.7, was VLB's).
  outputs: ['positions', 'text'],
  files: { inputs: [{ label: 'GAEB', format: 'gaeb' }], outputs: [] },
  steps: ['Markieren'],
  contains: [
    'Markieren auf der Seite des Bausteins: jede Position einer Vorlage',
    'Vorlagen aus der Vorlagenbibliothek (Eigene Einstellungen) wählen',
    'Produktnamen werden neutralisiert oder zurückgehalten',
    'Mögliche Doppelungen gemeldet, nicht zusammengeführt',
  ],
});
