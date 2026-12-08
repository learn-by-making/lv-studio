import { defineBlock } from '../block-id.js';

export const list2lvBlock = defineBlock({
  id: 'list2lv',
  name: 'Listen → LV',
  description: 'Beliebige Listen in Positionen wandeln',
  family: 'POS',
  role: 'uebersetzer',
  code: 'LTL',
  help: {
    short: 'Beliebige Listen in Positionen wandeln, Gruppierung frei wählbar',
    long: 'Wandelt Fenster-, Tür- oder freie Listen in Positionen; gleiche Merkmale werden eine Position. Der Planer entscheidet, welche Spalten gleich sein müssen und woraus die Menge kommt. Eine Zeile ohne Mengenwert bleibt draußen und wird genannt.',
  },
  workBlock: true,
  status: 'ready',
  inputs: ['list'],
  outputs: ['positions'],
  steps: ['Liste', 'Zuordnung', 'Gruppierung', 'LV'],
  contains: [
    'Listenart aus den Spaltenüberschriften erkannt',
    'Spaltenzuordnung mit Güte, von Hand korrigierbar',
    'Gleiche Merkmale werden eine Position',
    'Du wählst, welche Spalten gleich sein müssen und woraus die Menge kommt',
  ],
});
