import { checkStandardReferences, standardSources } from '@lv-studio/qualitaet';
import type { StandardReferencesPayload } from '../areas/quality.js';
import { lvFrom, ownListsOf } from '../areas/quality-run.js';
import { defineBehaviour } from './behaviour.js';

export const normverweiseBehaviour = defineBehaviour('normverweise', {
  wireFrom: ['lv'],
  runner: (context) => ({ inputs }) => {
    const { positions } = lvFrom(inputs, context);
    if (positions.length === 0) throw new Error('Kein LV angekommen.');
    const { normen: standards } = ownListsOf(context);
    const check = checkStandardReferences(standardSources(positions), { liste: standards });
    const payload: StandardReferencesPayload = {
      kind: 'normverweise',
      pruefung: check,
      mitListe: standards.length > 0,
      findings: check.befunde,
    };
    return { findings: [payload] };
  },
});
