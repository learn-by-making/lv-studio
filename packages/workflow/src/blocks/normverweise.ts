import { defineBlock } from '../block-id.js';

export const normverweiseBlock = defineBlock({
  id: 'normverweise',
  name: 'Normverweise',
  description:
    'Verweise auf DIN, DIN EN, VDI und VOB im LV prüfen — Bezeichnung und Ausgabe gegen die eigene Normenliste, nie Normtext',
  family: 'BEF',
  role: 'uebersetzer',
  code: 'NRV',
  help: {
    short: 'Normverweise im LV gegen die eigene Normenliste prüfen',
    long: 'Prüft Verweise auf DIN, DIN EN, VDI und VOB auf Bezeichnung und Ausgabe. Maßstab ist die eigene Normenliste. Normtext wird weder geliefert noch geprüft.',
  },
  status: 'preparation', // läuft, im Rahmen ohne Oberfläche
  phase: 'texte',
  inputs: ['lv'],
  outputs: ['findings'],
  contains: [
    'Ohne Ausgabe: Hinweis',
    'Älter oder ersetzt laut eigener Normenliste: auffällig',
    'Ohne eigene Normenliste: „nicht geprüft“',
  ],
});
