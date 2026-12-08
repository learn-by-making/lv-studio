import { defineBlock } from '../block-id.js';

export const projektbeschreibungBlock = defineBlock({
  id: 'projektbeschreibung',
  name: 'Projektbeschreibung',
  description: 'Bauvorhaben, Beteiligte, Rahmendaten',
  family: 'TXT',
  role: 'uebersetzer',
  code: 'PBS',
  help: {
    short: 'Bauvorhaben, Beteiligte und Termine für Deckblatt und LV-Kopf',
    long: 'Erfasst Bauvorhaben, Bauort, Beteiligte, Vergabenummer und Termine. Jedes Feld sagt, wo es erscheint: Deckblatt, LV-Kopf oder GAEB-Datei. Was dem Deckblatt noch fehlt, wird genannt.',
  },
  // A person works here, though the block is not an Arbeitsbaustein.
  stationGroup: {
    group: 'arbeit',
    reason: 'The planner enters the project data by hand.',
  },
  status: 'ready',
  inputs: [],
  outputs: ['text'],
  steps: ['Angaben', 'Deckblatt'],
  contains: [
    'Bauvorhaben, Bauort, Leistungsbereich',
    'Auftraggeber, Vergabestelle, aufstellendes Büro',
    'Vergabenummer und Termine',
    'Sagt, was auf dem Deckblatt noch fehlt',
  ],
});
