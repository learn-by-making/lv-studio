import { checkValue } from '@lv-studio/bim-pruefung';
import { checkModel, configText, modelFor, ruleSetFromConfig } from '../runner-helpers.js';
import type { BimFindings } from '../runners.js';
import { defineBehaviour } from './behaviour.js';

export const bimPruefungBehaviour = defineBehaviour('bim-pruefung', {
  kind: 'planning',
  /**
   * BIM-Prüfung — and IDS-Prüfung, which is the same block with an IDS file
   * in its config. It reads a model and returns a report; it has no way to
   * write the model back, the registry only lets it produce `findings`.
   */
  runner: (context) => ({ instance, inputs }) => {
    const { regelsatz: ruleSet, probleme: problems } = ruleSetFromConfig(instance.config);
    const model = checkModel(modelFor(context, configText(instance.config, 'modell'), inputs));
    const payload: BimFindings = {
      kind: 'bim-pruefung',
      block: 'bim-pruefung',
      bericht: checkValue(ruleSet, model),
      probleme: problems,
    };
    return { findings: [payload] };
  },
});
