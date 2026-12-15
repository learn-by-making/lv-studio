import { runChecks } from '@lv-studio/check';
import type { GenerationResult } from '@lv-studio/core';
import type { ProposalResult } from '@lv-studio/module-api';
import { valuesOf } from '@lv-studio/workflow';
import { mergeResults } from '../merge-results.js';
import { defineBehaviour } from './behaviour.js';

export const mengencheckBehaviour = defineBehaviour('mengencheck', {
  kind: 'quantities',
  /**
   * The Mengencheck.
   *
   * It reads positions and returns findings, and that is all it can do — it
   * has no way of writing a position back, because the registry decides what
   * a block may produce and this one produces `findings`. „Der Check ist
   * gelaufen und die Menge ist anders" is a sentence that cannot occur.
   *
   * An empty result is a result: a run that found nothing is reported with
   * which checks were applied, so „keine Auffälligkeiten" can be told from
   * „nicht geprüft".
   */
  runner: (context) => ({ inputs }) => {
    const results = valuesOf<ProposalResult>(inputs, 'positions');
    const lv = valuesOf<GenerationResult>(inputs, 'lv');
    const positions = lv.length > 0 ? lv.flatMap((entry) => entry.positions) : null;
    if (positions === null && results.length === 0) {
      throw new Error('Keine Positionen zum Prüfen angekommen.');
    }

    // Prefer the finished LV: its OZ numbers are the ones the planner sees,
    // and a finding that points at an OZ nobody can find is not a finding.
    const merged = positions === null ? mergeResults(results, context.moduleKey, context.trade) : null;
    const checked = positions ?? merged?.positions ?? [];
    // The titles let the „Titel ohne Positionen" check run; without them it
    // is reported as not run, never as passed.
    const titles = lv.length > 0 ? lv.flatMap((entry) => entry.titles) : (merged?.titles ?? []);
    return {
      findings: [runChecks({ positions: checked, rules: context.checkRules, titles })],
    };
  },
});
