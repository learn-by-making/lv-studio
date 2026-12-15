import { defineBlock } from '../block-id.js';

export const mengenfaecherBlock = defineBlock({
  id: 'mengenfaecher',
  name: 'Mengenfächer',
  description: 'Ein Aufmaß, mehrere Positionen',
  family: 'POS',
  role: 'uebersetzer',
  code: 'MFA',
  help: {
    short: 'Ein Aufmaß, mehrere Positionen: je Menge eine Gruppe, je Filter eine Position',
    long: 'Liest die Liste am Eingang. Je Menge eine Gruppe aus einer Mengenspalte; ein Filter ist ein Wert einer Spalte und ergibt eine Position, zwei Filterspalten kombinieren. Ein Faktor wie die Wanddicke wird vorgeschlagen und vom Planer bestätigt; ohne Faktor keine Menge. Was kein Filter nimmt, steht als „ohne Filter“ und wird genannt.',
  },
  workBlock: true,
  status: 'ready',
  inputs: ['list'],
  outputs: ['positions'],
  // B5.24: the one step of its page, in three windows (Eingang · Filter · Ausgang).
  steps: ['Bauteile'],
  contains: [
    'Je Menge eine Gruppe, je Filter eine Position',
    'Zwei Filterspalten kombinieren',
    'Menge zwischen zwei Spalten teilen (Innen- und Außenseite)',
    'Faktor je Wert, vom Planer bestätigt',
    'Demo-Wandliste Rohbau',
  ],
});
