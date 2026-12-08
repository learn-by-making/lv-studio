import type { GenerationResult } from '@lv-studio/core';
import type { Position } from '@lv-studio/lv-model';
import type { ProposalResult } from '@lv-studio/module-api';
import { productCheck } from '@lv-studio/produkte';
import { valuesOf } from '@lv-studio/workflow';
import { productPayloadsAt } from '../liste-read.js';
import { equivalencePhrase } from '../module-results-run.js';
import type { ProductCheckPayload } from '../module-results.js';
import { defineBehaviour } from './behaviour.js';

export const produktcheckBehaviour = defineBehaviour('produktcheck', {
  kind: 'lv-assembly',
  wireFrom: ['lv', 'liste'],
  /** Reports, never changes: the registry lets it produce `findings` only. */
  runner: (context) => ({ instance, inputs }) => {
    const lv = valuesOf<GenerationResult>(inputs, 'lv');
    const results = valuesOf<ProposalResult>(inputs, 'positions');
    const positions =
      lv.length > 0
        ? lv.flatMap((entry) => entry.positions)
        : results.length > 0
          ? results.flatMap((r) =>
              r.proposals.map(
                (p) =>
                  ({
                    key: p.key,
                    oz: `${p.titleKey}.${p.positionNumber}`,
                    title: p.titleKey,
                    unit: p.unit,
                    source: {
                      shortText: p.shortText,
                      longText: p.longText,
                      quantity: p.quantity,
                    },
                    unitPrice: p.unitPrice,
                    contributions: p.contributions,
                    skipped: p.skipped,
                    formula: p.formula,
                    overrides: {},
                    unlocked: {},
                    conflicts: {},
                    changes: {},
                    flags: {},
                  }) as Position,
              ),
            )
          : [...context.existing];
    if (positions.length === 0) throw new Error('Keine Positionen zum Prüfen angekommen.');
    const list = productPayloadsAt(inputs).flatMap((p) => p.liste);
    const result = productCheck(positions, {
      ...(list.length > 0 ? { leitfabrikate: list } : {}),
      gleichwertig: equivalencePhrase(context, instance.config),
    });
    const payload: ProductCheckPayload = {
      kind: 'produktcheck',
      ergebnis: result,
      findings: result.befunde,
    };
    return { findings: [payload] };
  },
});
