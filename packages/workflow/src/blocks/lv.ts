import { defineBlock } from '../block-id.js';

export const lvBlock = defineBlock({
  id: 'lv',
  name: 'Leistungsverzeichnis',
  description: 'Positionen sammeln, bearbeiten, übergeben',
  family: 'LV',
  role: 'hauptbaustein',
  code: 'LVZ',
  help: {
    short: 'Positionen sammeln, bearbeiten und als LV übergeben',
    long: 'Sammelt die Positionen aller Generatoren zu einem LV mit Gliederungspunkten. Sperren und Werte von Hand bleiben bei jedem neuen Lauf erhalten; eine abweichende Quelle wird ein Konflikt. Jedes LV hat seine eigene Bearbeitung, auch ein Teil-LV. Kommen die LVs von zwei oder mehr anderen LV-Bausteinen an, steht jedes Teil-LV unter einem eigenen Gliederungspunkt der obersten Ebene. Von hier gehen GAEB, PDF und CSV hinaus.',
  },
  workBlock: true,
  status: 'ready',
  // Teil-LVs and prices: the LV block may stand several times, once per Teil-LV and once for the
  // whole (NE10: each with its own manual layer); prices fill only empty prices.
  inputs: ['positions', 'text', 'lv', 'prices'],
  inputLabels: { lv: 'Teil-LVs' },
  outputs: ['lv'],
  steps: ['Baum', 'Tabelle', 'Export'],
  contains: [
    'Sperren und manuelle Werte',
    'Quellaktualisierung mit Konflikten',
    'GAEB X83 / X82',
    'Mengenermittlung als CSV',
  ],
});
