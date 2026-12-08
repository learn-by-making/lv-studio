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
    long: 'Sammelt die Positionen aller Generatoren zu einem LV mit Titeln. Sperren und Werte von Hand bleiben bei jedem neuen Lauf erhalten; eine abweichende Quelle wird ein Konflikt. Von hier gehen GAEB, PDF und CSV hinaus.',
  },
  workBlock: true,
  status: 'ready',
  // LV parts and prices: the LV block may stand several times,
  // once per part and once for the whole; prices fill only empty prices.
  inputs: ['positions', 'text', 'lv', 'prices'],
  inputLabels: { lv: 'LV-Teile' },
  outputs: ['lv'],
  steps: ['Baum', 'Tabelle', 'Export'],
  contains: [
    'Sperren und manuelle Werte',
    'Quellaktualisierung mit Konflikten',
    'GAEB X83 / X82',
    'Mengenermittlung als CSV',
  ],
});
