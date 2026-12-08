import { defineBlock } from '../block-id.js';

export const flaechengewerkeBlock = defineBlock({
  id: 'flaechengewerke',
  name: 'Flächengewerke',
  description: 'Boden, Wand und Decke aus Raumlisten',
  family: 'POS',
  role: 'uebersetzer',
  code: 'FLG',
  help: {
    short: 'Boden, Wand und Decke aus der Raumliste, mit Abzugsregeln',
    long: 'Rechnet je Raum Boden-, Wand- und Deckenflächen nach den Abzugsregeln des Gewerks. Jede Menge behält ihre Räume und einen Rechenweg in Worten. Ein Regelwert ohne Eintrag wird nicht angewandt, und der Rechenweg sagt das.',
  },
  status: 'ready',
  // `list` is reference data, not a second source of rooms: a door list
  // gives frame widths and which two rooms a door connects, which is what
  // the relation quantities need. The door positions a door list could also
  // produce belong to another trade — see „Listen → LV".
  inputs: ['list'],
  outputs: ['positions'],
  steps: ['Raumliste', 'Zuordnung', 'Regeln', 'LV'],
  contains: [
    'Abzugsregeln je Gewerk (VOB/C)',
    'Textvorlagen mit Platzhaltern',
    'Mengenermittlung je Raum',
    'Mengen aus Beziehungen (Zargen, Übergangsprofile)',
    'Einheitspreise je Belag',
  ],
});
