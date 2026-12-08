import { checkValue, RULE_SET_FORMAT, type RuleSet } from '@lv-studio/bim-pruefung';
import { checkModel, configList, configText, modelFor } from '../runner-helpers.js';
import type { BimFindings } from '../runners.js';
import { defineBehaviour } from './behaviour.js';

export const modellvergleichBehaviour = defineBehaviour('modellvergleich', {
  kind: 'planning',
  /**
   * Two states of one model. Which one is older is the planner's to say: a
   * file name with a date in it is not evidence, so the block asks.
   */
  runner: (context) => ({ instance, inputs }) => {
    const beforeName = configText(instance.config, 'vorher');
    const afterName = configText(instance.config, 'nachher');
    if (beforeName === undefined || afterName === undefined) {
      throw new Error('Im Baustein wählen, welcher Stand der frühere und welcher der neue ist.');
    }
    if (beforeName === afterName) throw new Error('Beide Stände sind dieselbe Datei.');
    // Two model inputs: models wired in come first, found by the names chosen above.
    const before = checkModel(modelFor(context, beforeName, inputs));
    const after = checkModel(modelFor(context, afterName, inputs));
    const classes = configList(instance.config, 'klassen');
    const fields = configList(instance.config, 'felder');
    const ruleSet: RuleSet = {
      format: RULE_SET_FORMAT,
      name: 'Modellvergleich',
      spur: '',
      beschreibung: `${beforeName} → ${afterName}`,
      herkunft: 'planer',
      regeln: [
        {
          id: 'vergleich',
          titel: 'Modellvergleich',
          schwere: 'mittel',
          aktiv: true,
          parameter: {
            vorlage: 'vergleich',
            ...(classes ? { klassen: classes } : {}),
            ...(fields ? { felder: fields } : {}),
          },
        },
      ],
    };
    const payload: BimFindings = {
      kind: 'bim-pruefung',
      block: 'modellvergleich',
      bericht: checkValue(ruleSet, after, { vorher: before }),
      probleme: [],
    };
    return { findings: [payload] };
  },
});
