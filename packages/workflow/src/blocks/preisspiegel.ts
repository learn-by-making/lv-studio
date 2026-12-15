import { defineBlock } from '../block-id.js';

export const preisspiegelBlock = defineBlock({
  id: 'preisspiegel',
  name: 'Preisspiegel',
  description:
    'Das ausgeschriebene LV und die Angebote (X84) je Position nebeneinander: min, Median, max, Abweichung vom Schätzpreis — ohne Wertung, ohne Rangfolge',
  family: 'PRS',
  role: 'uebersetzer',
  code: 'PSP',
  help: {
    short: 'Angebote je Position nebeneinander: Minimum, Median, Maximum',
    long: 'Stellt die Angebote je Position des ausgeschriebenen LV nebeneinander, mit Minimum, Median, Maximum und Abweichung vom Schätzpreis. Welches LV das ausgeschriebene ist und welche Dateien Angebote sind, sagt die Verwendung ihres Steckers an IN (Ausschreibungs-LV, Angebot); geraten wird nichts. Ein fehlender Preis bleibt leer, eine Position, die ein Angebot nicht enthält, wird genannt. Es gibt keine Wertung und keine Rangfolge. Die Entscheidung bleibt beim Planer und in der AVA.',
  },
  workBlock: true,
  status: 'ready',
  // Phase Vergabe; a block already in an Export Spur stays there and runs.
  phase: 'vergabe',
  // NE14: the tendered LV and the offers come by the Rolle of their plug at IN; the offers' prices may also
  // come read by „Preise lesen“ (`prices`, each with its file and bidder).
  inputs: ['lv', 'prices'],
  inputRoles: { lv: { roles: ['ausschreibung', 'angebot'], required: true } },
  steps: ['Angebote'],
  // Prices (PRS): the Preisspiegel is what hands the offers' prices on.
  outputs: ['prices'],
  files: { inputs: [{ label: 'X84 je Bieter', format: 'gaeb', kind: 'lv' }], outputs: [] },
  contains: ['Summen zu den eigenen Mengen', 'Bietername vom Planer'],
});
