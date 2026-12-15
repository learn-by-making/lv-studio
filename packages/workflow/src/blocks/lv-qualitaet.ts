import { defineBlock } from '../block-id.js';

export const lvQualitaetBlock = defineBlock({
  id: 'lv-qualitaet',
  name: 'Qualitätsprüfung (LV)',
  description:
    'Struktur, Produkte, Texte, Nebenleistungen und Normverweise in einem Bericht — berichtet, ändert nie; was nicht geprüft wurde, steht dabei',
  family: 'BEF',
  role: 'uebersetzer',
  code: 'LVQ',
  help: {
    short: 'Struktur, Produkte, Texte und Normen in einem Bericht prüfen',
    long: 'Prüft Struktur, Produktangaben, Texte, Nebenleistungen und Normverweise und fasst alles in einem Bericht zusammen. Was nicht geprüft wurde, steht dabei. Ein Check meldet nur, er ändert nichts.',
  },
  status: 'ready',
  phase: 'texte',
  // The Leitfabrikat list is optional, as for the Produktcheck.
  inputs: ['lv', 'list'],
  outputs: ['findings'],
  // NE7: the one step of its page by the rule.
  steps: ['Prüfen'],
  contains: [
    'Kurz- gegen Langtext (Maße, Material)',
    'Platzhalter, Zulage ohne Grundposition',
    'Nebenleistungen nur mit eigener Liste',
    '„Nicht geprüft“ ist kein „nichts gefunden“',
  ],
});
