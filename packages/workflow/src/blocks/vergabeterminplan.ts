import { defineBlock } from '../block-id.js';

export const vergabeterminplanBlock = defineBlock({
  id: 'vergabeterminplan',
  name: 'Vergabeterminplan',
  description:
    'Aus dem Bauzeitenplan die Vergabe- und LV-Termine je Los rückwärts rechnen — der Plan ist ein Ergebnis des Bausteins; ins Projekt (Werkzeug Terminplan) kommt er erst, wenn der Planer ihn übernimmt',
  family: 'TRM',
  role: 'uebersetzer',
  code: 'VTP',
  help: {
    short: 'Vergabe- und LV-Termine je Los rückwärts aus dem Bauzeitenplan',
    long: 'Nimmt Termine (einen Plan aus Bauablauf-Studio) oder eine Liste mit den Vorgängen je Gewerk (die Listenart Termine ist nur eine Vorgabe), ohne beides den Terminplan des Projekts, und meldet fehlende Spalten. Rechnet aus dem Bauzeitenplan rückwärts, wann Vergabe und LV je Los fertig sein müssen. Ein Los ohne Kostenschätzung wird vorläufig mit den längeren Fristen gerechnet und so markiert. Ins Projekt kommt der Plan erst, wenn der Planer ihn übernimmt.',
  },
  status: 'ready', // NE8.6: eigene Seite mit den Terminen je Los
  phase: 'grundlagen',
  inputs: [],
  outputs: [],
  // KA3: a Bauablaufplan loaded at IN comes as Termine, a Bauzeitenplan table as a Liste of the
  // Listenart Termine; either on a wire comes before the file the block holds.
  files: {
    inputs: [
      { label: 'Bauzeitenplan', format: 'liste', kind: 'termine' },
      { label: 'Liste (Termine)', format: 'liste', kind: 'list' },
    ],
    outputs: [{ label: 'Terminplan', format: 'dokument' }],
  },
  steps: ['Termine'],
  contains: [
    'Lose aus den Gewerken des Projekts',
    '80/20-Regel und Verfahrensarten, Werte vom Planer zu bestätigen',
    'LV-Terminplan je Los, ICS-Export',
    'Spalte „Gewerk“ vor Synonymen wie „Vorgang“ — die Wahl wird gemeldet',
  ],
});
