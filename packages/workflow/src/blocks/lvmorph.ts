import { defineBlock } from '../block-id.js';

export const lvmorphBlock = defineBlock({
  id: 'lvmorph',
  name: 'LV umformatieren',
  description:
    'Früherer Platzhalter — Formate wandeln (GAEB, PDF, Excel, Word …) macht jetzt das Werkzeug „Wandler“ in der rechten Leiste; dieser Eintrag bleibt für gespeicherte Workflows und läuft nicht',
  family: 'LV',
  role: 'uebersetzer',
  code: 'LVU',
  help: {
    short: 'Alter Eintrag, läuft nicht: Formate wandelt jetzt der „Wandler“',
    long: 'Dieser Eintrag stammt aus einer früheren Fassung und bleibt nur für gespeicherte Workflows; er läuft nicht. Formate wandeln macht jetzt das Werkzeug „Wandler“ in der rechten Leiste. Titel umbauen und neu nummerieren macht der Baustein „LV-Morph“.',
  },
  status: 'planned', // noch nicht gebaut
  // A GAEB conversion on its own is not needed: the
  // conversion hub replaces it. Umstrukturieren/Umnummerieren stays „LV-Morph".
  replacedBy: 'wandler',
  inputs: ['lv'],
  outputs: ['lv'],
  contains: [
    'Ersetzt durch das Werkzeug „Wandler“ in der rechten Leiste, keinen Baustein: von/nach zwischen Excel, CSV, PDF, GAEB, Word, IFC, JSON, Text',
    'OZ-Maske und Titel: „LV-Morph“ (lv-morph)',
  ],
});
