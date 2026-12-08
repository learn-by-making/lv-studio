import { defineBlock } from '../block-id.js';

export const qualitaetspruefungBlock = defineBlock({
  id: 'qualitaetspruefung',
  name: 'Qualitätsprüfung',
  description:
    'Früherer Platzhalter — die Prüfung läuft jetzt als Baustein „Qualitätsprüfung (LV)“; dieser Eintrag bleibt für gespeicherte Workflows und läuft nicht',
  family: 'BEF',
  role: 'uebersetzer',
  code: 'QPR',
  help: {
    short: 'Alter Eintrag, läuft nicht: ersetzt durch „Qualitätsprüfung (LV)“',
    long: 'Dieser Eintrag stammt aus einer früheren Fassung und bleibt nur, damit gespeicherte Workflows sich öffnen lassen. Er läuft nicht und liefert kein Ergebnis. Die Prüfung macht jetzt der Baustein „Qualitätsprüfung (LV)“.',
  },
  status: 'planned', // noch nicht gebaut
  replacedBy: 'lv-qualitaet',
  inputs: ['lv'],
  outputs: ['findings'],
  contains: ['Ersetzt durch „Qualitätsprüfung (LV)“ (lv-qualitaet)'],
});
