import { defineBlock } from '../block-id.js';

export const mengenfaecherBlock = defineBlock({
  id: 'mengenfaecher',
  name: 'Mengenfächer',
  description: 'Ein Aufmaß, mehrere Positionen',
  family: 'POS',
  role: 'uebersetzer',
  code: 'MFA',
  help: {
    short: 'Ein Aufmaß, mehrere Positionen: m³, m² und m aus einer Zeile',
    long: 'Macht aus einem gemessenen Bauteil mehrere Positionen, etwa Beton, Schalung und Fugen. Ein Faktor wie die Wanddicke wird vorgeschlagen und vom Planer bestätigt. Ohne Faktor keine Menge; die Zeilen werden genannt.',
  },
  workBlock: true,
  status: 'ready',
  inputs: ['list'],
  outputs: ['positions'],
  steps: ['Liste', 'Spalten', 'Faktoren', 'Positionen'],
  contains: [
    'Je Mengenspalte eine Position, in ihrer Einheit',
    'Aufteilen, wo eine Eigenschaft im Bauteil abweicht',
    'Faktor je Bezeichnung, vom Planer bestätigt',
    'Demo-Wandliste Rohbau',
  ],
});
