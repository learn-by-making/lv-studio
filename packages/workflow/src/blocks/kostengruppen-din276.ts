import { defineBlock } from '../block-id.js';

export const kostengruppenDin276Block = defineBlock({
  id: 'kostengruppen-din276',
  name: 'Kostengruppen DIN 276',
  description:
    'Jeder Position eine Kostengruppe — aus der Kostenberechnung, der IFC-Klasse oder Stichwörtern des Planers; Widersprüche werden gemeldet, nie entschieden',
  family: 'LIS',
  role: 'uebersetzer',
  code: 'KGR',
  help: {
    short: 'Jeder Position eine Kostengruppe; Widersprüche werden gemeldet',
    long: 'Ordnet jeder Position eine Kostengruppe zu, aus Kostenberechnung, IFC-Klasse oder Stichwörtern des Planers. Widersprechen sich zwei Wege, wird das gemeldet und nicht entschieden. Aus DIN 276 stammen nur die Nummern. Weiter geht eine Liste der Art Kosten: je Position OZ, Kurztext, GP und Kostengruppe.',
  },
  status: 'preparation', // läuft, im Rahmen ohne Oberfläche
  phase: 'mengen',
  inputs: ['lv', 'list'],
  outputs: ['list'],
  files: { inputs: [{ label: 'IFC', format: 'ifc' }], outputs: [] },
  contains: [
    'Zuordnung des Planers vor Vorschlag',
    'Regeln je Bauteil: Klasse, Bauteiltyp, außen/innen, tragend — fehlende Angabe ist „unklar“, nie „nein“',
    'KG-Namen nur aus der Kostenberechnung',
    'Summen je KG, Lücken gezählt, nie mit 0 gerechnet',
  ],
});
