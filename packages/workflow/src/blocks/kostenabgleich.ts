import { defineBlock } from '../block-id.js';

export const kostenabgleichBlock = defineBlock({
  id: 'kostenabgleich',
  name: 'Kostenabgleich',
  description:
    'LV-Summen gegen die Kostenberechnung je Kostengruppe und Gewerk — berichtet; Positionen ohne Preis werden gezählt, nie mit 0 gerechnet',
  family: 'BEF',
  role: 'uebersetzer',
  code: 'KAB',
  help: {
    short: 'LV-Summen gegen die Kostenberechnung: meldet, ändert nichts',
    long: 'Vergleicht LV-Summen mit der Kostenberechnung je Kostengruppe und Gewerk. Positionen ohne Preis werden gezählt. Der Abgleich meldet nur, er ändert keinen Preis.',
  },
  status: 'ready',
  phase: 'mengen',
  inputs: ['lv', 'list'],
  outputs: ['findings'],
  // NE7: the one step of its page by the rule (the comparison and the own rules left, the Befunde right).
  steps: ['Abgleich'],
  contains: [
    'Toleranz ±10 % vorbelegt',
    'Zuordnung Gewerk/KG als Vorschlag, gezählt',
  ],
});
