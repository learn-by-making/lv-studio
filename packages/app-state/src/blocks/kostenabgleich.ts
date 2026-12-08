import {
  proposeAssignment,
  assign,
  type CostRules,
  defaultRules,
  costCheck,
  keyFigureComparison,
} from '@lv-studio/kosten';
import {
  lvFrom,
  costsLv,
  configNumberOrNull,
  ownComparisonRules,
} from '../module-results-run.js';
import { costCalculationsAt, costPayloadOf } from '../liste-read.js';
import type { CostCalculationPayload, CostCheckPayload } from '../module-results.js';
import { defineBehaviour } from './behaviour.js';

export const kostenabgleichBehaviour = defineBehaviour('kostenabgleich', {
  wireFrom: ['lv', 'liste'],
  step: 'abgleich-kb',
  /**
   * LV against the Kostenberechnung that arrives as a Liste of Kosten. The planner's
   * assignments win; proposals by Gewerk name are used and counted.
   */
  runner: (context) => ({ instance, inputs }) => {
    // The Kostengruppen Liste of „Kostengruppen DIN 276“ is no Kostenberechnung: not read as one.
    const costCalculations = costCalculationsAt(inputs).map(costPayloadOf);
    if (costCalculations.length === 0) {
      throw new Error(
        'Keine Kostenberechnung angekommen — eine „Liste“ der Art Kosten davor schalten.',
      );
    }
    if (costCalculations.length > 1)
      throw new Error(`${costCalculations.length} Kostenberechnungen angekommen — eine wählen.`);
    const costCalculation = (costCalculations[0] as CostCalculationPayload).kb;
    const { titles, positions } = lvFrom(inputs, context);
    if (positions.length === 0) throw new Error('Kein LV angekommen.');
    const lv = costsLv(positions, titles, context);
    const proposals = proposeAssignment([lv], costCalculation);
    const assignment = assign(
      [lv],
      [...(context.costsAssignment ?? []), ...proposals.eintraege],
      costCalculation,
    );
    const rules: CostRules = defaultRules();
    const toleranz = configNumberOrNull(instance.config, 'toleranzProzent');
    if (toleranz !== undefined) {
      rules.toleranzProzent = { ...rules.toleranzProzent, value: toleranz, source: 'planer' };
    }
    const comparison = costCheck(costCalculation, assignment, rules);
    const lead = instance.config.leitpositionen;
    const leadPositions =
      lead && typeof lead === 'object'
        ? Object.fromEntries(Object.entries(lead as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string'))
        : {};
    const payload: CostCheckPayload = {
      kind: 'kostenabgleich',
      abgleich: comparison,
      kennwerte: keyFigureComparison(costCalculation, assignment, { leitpositionen: leadPositions, regeln: rules, eigeneRegeln: ownComparisonRules(instance.config.eigeneVergleichsregeln) }),
      vorschlaege: proposals,
      findings: comparison.befunde,
    };
    return { findings: [payload] };
  },
});
