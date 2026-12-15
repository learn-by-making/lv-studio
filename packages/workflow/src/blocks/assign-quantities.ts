import { defineBlock } from '../block-id.js';

export const assignQuantitiesBlock = defineBlock({
  // Kern als Baukasten: the calculated quantities onto the Positionsliste.
  id: 'assign-quantities',
  name: 'Mengen zuordnen',
  description:
    'Gerechnete Mengen auf die Positionsliste legen — nur über die Zuordnung oder denselben Schlüssel, nie geraten; Position ohne Menge bleibt leer, Menge ohne Position wird Befund',
  family: 'LV',
  role: 'uebersetzer',
  code: 'MZU',
  help: {
    short: 'Gerechnete Mengen auf die Positionsliste legen, nie geraten',
    long: 'Nimmt die Positionsliste und die gerechneten Positionen. Eine Menge kommt nur auf die Position mit demselben Schlüssel; ähnliche Texte zählen nicht. Eine Position ohne Menge bleibt leer und wird gemeldet, eine Menge ohne Position wird Befund, eine andere Einheit wird nicht übernommen.',
  },
  status: 'ready',
  phase: 'mengen',
  inputs: ['lv', 'positions'],
  inputLabels: { lv: 'Positionsliste' },
  outputs: ['lv', 'findings'],
  // NE7: the one step of its page by the rule.
  steps: ['Zuordnen'],
  contains: [
    'Positionsliste am Eingang LV, gerechnete Positionen am Eingang Positionen',
    'Zuordnung je Position in der Baustein-Einstellung, sonst gleicher Schlüssel',
    'Räume und Rechenweg werden mitgenommen',
    'Andere Einheit wird nicht übernommen und gemeldet',
  ],
});
