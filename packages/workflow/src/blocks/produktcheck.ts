import { defineBlock } from '../block-id.js';

export const produktcheckBlock = defineBlock({
  id: 'produktcheck',
  name: 'Produktcheck',
  description:
    'Produktangaben auf Neutralität prüfen — berichtet, ändert nie; mit Leitfabrikat-Liste auch gegen die Liste',
  family: 'BEF',
  role: 'uebersetzer',
  code: 'PCH',
  help: {
    short: 'Produktangaben auf Neutralität prüfen: meldet, ändert nichts',
    long: 'Sucht Herstellernamen im Text, ein fehlendes „oder gleichwertig“ und Leitfabrikate ohne Kriterien. Ohne Leitfabrikat-Liste sind die Listenprüfungen „nicht geprüft“. Ein Check meldet nur, er ändert nichts.',
  },
  status: 'ready',
  // Positions or the finished LV; the Leitfabrikat list on `products` is optional.
  inputs: ['positions', 'lv', 'list'],
  outputs: ['findings'],
  // NE7: the one step of its page by the rule.
  steps: ['Prüfen'],
  contains: [
    'Herstellernamen im Text',
    'Fehlendes „oder gleichwertig“',
    'Leitfabrikate ohne Kriterien',
    'Ohne Liste: die zwei Listen-Prüfungen „nicht geprüft“',
  ],
});
