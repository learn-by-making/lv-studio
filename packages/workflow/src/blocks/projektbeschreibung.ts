import { defineBlock } from '../block-id.js';

export const projektbeschreibungBlock = defineBlock({
  id: 'projektbeschreibung',
  name: 'Projektbeschreibung',
  description: 'Bauvorhaben, Beteiligte, Rahmendaten',
  family: 'TXT',
  // NE12.5 (09.12.2026): a Hauptbaustein — the planner writes here, a new run never overwrites it.
  role: 'hauptbaustein',
  code: 'PBS',
  help: {
    short: 'Bauvorhaben, Beteiligte und Termine für Deckblatt und LV-Kopf',
    long: 'Erfasst Bauvorhaben, Bauort, Beteiligte, Vergabenummer und Termine. Jedes Feld sagt, wo es erscheint: Deckblatt, LV-Kopf oder GAEB-Datei. Was dem Deckblatt noch fehlt, wird genannt.',
  },
  status: 'ready',
  inputs: [],
  outputs: ['text'],
  // NE7: its page by the rule: the project's data left, the text that goes out right.
  steps: ['Angaben'],
  contains: [
    'Bauvorhaben, Bauort, Leistungsbereich',
    'Auftraggeber, Vergabestelle, Ersteller',
    'Vergabenummer und Termine',
    'Sagt, was auf dem Deckblatt noch fehlt',
  ],
});
