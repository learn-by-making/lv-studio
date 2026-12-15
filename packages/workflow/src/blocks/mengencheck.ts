import { defineBlock } from '../block-id.js';

export const mengencheckBlock = defineBlock({
  id: 'mengencheck',
  name: 'Mengencheck',
  description: 'Mengen plausibilisieren — berichtet, ändert nie',
  family: 'BEF',
  role: 'uebersetzer',
  code: 'MCH',
  help: {
    short: 'Mengen plausibilisieren: meldet Auffälliges, ändert nichts',
    long: 'Der Mengencheck vergleicht Wand zu Boden, sucht Ausreißer, Nullmengen und Mengen ohne Quelle. Ein Check meldet nur, er ändert keine Zahl. Jeder Befund nennt seine Zahlen; Grenzwerte sind Plausibilitätsbänder, keine Norm.',
  },
  status: 'ready',
  // Either behind a generator or behind the finished LV. Behind the LV is
  // the better place: those are the OZ numbers the planner sees, and the
  // manual values are already on them.
  inputs: ['positions', 'lv'],
  outputs: ['findings'],
  // NE7: its page by the rule: the thresholds left, the Befunde they give right, in one step.
  steps: ['Grenzwerte'],
  contains: [
    'Verhältnis Wand zu Boden je Raum',
    'Ausreißer gegenüber Vergleichsräumen',
    'Abzüge über Grenzwert',
    'Mengen ohne Quelle und Nullmengen',
    'Manuelle Werte gegen den Rechenweg',
  ],
});
