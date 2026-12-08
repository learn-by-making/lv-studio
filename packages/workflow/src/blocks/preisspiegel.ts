import { defineBlock } from '../block-id.js';

export const preisspiegelBlock = defineBlock({
  id: 'preisspiegel',
  name: 'Preisspiegel',
  description:
    'Mehrere Angebote (X84) je Position nebeneinander: min, Median, max, Abweichung vom Schätzpreis — ohne Wertung, ohne Rangfolge',
  family: 'PRS',
  role: 'uebersetzer',
  code: 'PSP',
  help: {
    short: 'Angebote je Position nebeneinander: Minimum, Median, Maximum',
    long: 'Stellt mehrere Angebote aus X84-Dateien je Position nebeneinander, mit Minimum, Median, Maximum und Abweichung vom Schätzpreis. Es gibt keine Wertung und keine Rangfolge. Die Vergabeentscheidung bleibt beim Planer und in der AVA.',
  },
  workBlock: true,
  status: 'ready',
  // Phase Vergabe; a block already in an Export Spur stays there and runs.
  phase: 'vergabe',
  inputs: ['lv'],
  // Prices (PRS): the Preisspiegel is what hands the offers' prices on.
  outputs: ['prices'],
  files: { inputs: [{ label: 'X84 je Bieter', format: 'gaeb', kind: 'lv' }], outputs: [] },
  contains: ['Summen zu den eigenen Mengen', 'Bietername vom Planer'],
});
