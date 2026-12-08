import { carryManual, type GenerationResult } from '@lv-studio/core';
import type { ProposalResult } from '@lv-studio/module-api';
import { valuesOf } from '@lv-studio/workflow';
import { mergeResults } from '../merge-results.js';
import { fillNullPrices, fillsStillIn, type LvWithFills, mergeLvParts, offersFrom } from '../price-fill.js';
import { defineBehaviour } from './behaviour.js';

export const lvBehaviour = defineBehaviour('lv', {
  step: 'mengen',
  /**
   * The LV block (LVZ): positions and LV parts („LV-Teile“, the `lv` input) into one
   * LV, titles by key, a position key that arrives twice keeps the first and is said. Only the main
   * LV (`context.mainLv`, `mainLvBlock()`) carries the planner's manual layer; a part LV starts
   * empty of it. Prices on the `prices` input fill only empty prices (`fillNullPrices`).
   */
  runner: (context) => ({ instance, inputs }) => {
    const results = valuesOf<ProposalResult>(inputs, 'positions');
    const parts = valuesOf<GenerationResult>(inputs, 'lv');
    const main = context.mainLv === undefined || context.mainLv === instance.id;
    if (results.length === 0 && parts.length === 0) {
      // An LV of hand positions (a GAEB file read as the LV) is still the LV
      // the planner has: blocks behind it — Rückimport, Kostenabgleich —
      // read it. Nothing is generated; `carryManual` keeps what is there.
      if (main && context.existing.some((p) => p.manual === true && !p.flags.isRemoved)) {
        return {
          lv: [
            carryManual({ titles: [], positions: [] }, context.existing, context.existingTitles),
          ],
        };
      }
      throw new Error('Keine Positionen angekommen.');
    }
    const generated = results.length > 0 ? [mergeResults(results, context.moduleKey)] : [];
    const merged = parts.length > 0 ? mergeLvParts([...generated, ...parts]) : { lv: generated[0] as GenerationResult, warnings: [], fills: [] };
    const withManual = main ? carryManual(merged.lv, context.existing, context.existingTitles) : merged.lv;
    const offers = offersFrom(valuesOf<unknown>(inputs, 'prices'));
    const priced = offers.length > 0 ? fillNullPrices(withManual, offers) : { lv: withManual, fills: [], warnings: [] };
    const warnings = [...merged.warnings, ...priced.warnings];
    // What the parts were filled with comes along while it still holds (a Schätzpreis stays one).
    const fills = [...fillsStillIn(merged.fills, priced.lv), ...priced.fills];
    const lv: LvWithFills = {
      ...priced.lv,
      // Positions whose source row is gone are named in the log; the price fill does not carry them.
      ...(withManual.gone ? { gone: withManual.gone } : {}),
      ...(fills.length > 0 ? { priceFills: fills } : {}),
      ...(warnings.length > 0 ? { warnings } : {}),
    };
    return { lv: [lv] };
  },
});
