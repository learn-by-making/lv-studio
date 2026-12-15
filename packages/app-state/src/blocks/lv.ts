import { carryManual, type GenerationResult, joinTeilLvs } from '@lv-studio/core';
import type { ProposalResult } from '@lv-studio/module-api';
import { instanceLabel, valuesOf } from '@lv-studio/workflow';
import { mergeResults } from '../merge-results.js';
import { fillNullPrices, fillsStillIn, type LvWarning, type LvWithFills, mergeLvParts, offersFrom, type PriceFill } from '../price-fill.js';
import { defineBehaviour } from './behaviour.js';

export const lvBehaviour = defineBehaviour('lv', {
  step: 'mengen',
  /**
   * The LV block (LVZ): positions and LV parts („LV-Teile“, the `lv` input) into one LV, titles by
   * key, a position key that arrives twice keeps the first and is said. Every LV block carries its own
   * manual layer (NE10): the main LV (`context.mainLv`, `mainLvBlock()`) the project's, every other one
   * its layer by report id (`context.lvLayerOf`). The LVs of two or more other LV blocks (Teil-LVs) are
   * joined, each under a Gliederungspunkt of its own on the top level (`joinTeilLvs`); what was set by
   * hand in a Teil-LV arrives as its source value. Prices on the `prices` input fill only empty prices
   * (`fillNullPrices`). The LV that goes out names its block (`teilLv`).
   */
  runner: (context) => ({ instance, inputs }) => {
    const results = valuesOf<ProposalResult>(inputs, 'positions');
    const arrived = valuesOf<LvWithFills>(inputs, 'lv');
    const main = context.mainLv === undefined || context.mainLv === instance.id;
    const layer = main ? undefined : context.lvLayerOf?.(instance.id);
    const existing = main ? context.existing : (layer?.positions ?? []);
    const existingTitles = main ? context.existingTitles : layer?.titles;
    const ownTexts = main ? context.existingOutlineTexts : layer?.outlineTexts;
    const name = instanceLabel(instance);
    const stamp = { block: context.reportIdOf?.(instance.id) ?? instance.id, name };
    // Teil-LVs: the LVs of two or more other LV blocks are joined; one alone is taken as an LV part.
    const fromBlocks = new Set(arrived.flatMap((lv) => (lv.teilLv ? [lv.teilLv.block] : [])));
    const joining = fromBlocks.size >= 2;
    const parts = joining ? arrived.filter((lv) => !lv.teilLv) : arrived;
    const teile = joining ? arrived.filter((lv) => lv.teilLv) : [];
    const out = (lv: GenerationResult, extra: Partial<LvWithFills> = {}): { lv: LvWithFills[] } => ({
      lv: [
        {
          ...lv,
          ...(ownTexts && ownTexts.length > 0 ? { outlineTexts: [...ownTexts] } : {}),
          ...extra,
          teilLv: stamp,
        },
      ],
    });
    if (results.length === 0 && parts.length === 0 && teile.length === 0) {
      // An LV of hand positions (a GAEB file read as the LV) is still the LV
      // the planner has: blocks behind it — Rückimport, Kostenabgleich —
      // read it. Nothing is generated; `carryManual` keeps what is there.
      if ((main || layer) && existing.some((p) => p.manual === true && !p.flags.isRemoved)) {
        return out(carryManual({ titles: [], positions: [] }, existing, existingTitles));
      }
      throw new Error('Keine Positionen angekommen.');
    }
    // The level-1 Gliederungspunkt is named after the LV's Gewerk (its Vergabeeinheit), NE1.4.
    const generated = results.length > 0 ? [mergeResults(results, context.moduleKey, context.trade)] : [];
    const own =
      parts.length > 0 || generated.length !== 1
        ? mergeLvParts([...generated, ...parts])
        : { lv: generated[0] as GenerationResult, warnings: [] as LvWarning[], fills: [] as PriceFill[] };
    // Each Teil-LV under a Gliederungspunkt of its own, after the LV's own ones (NE10).
    const join = joinTeilLvs(
      own.lv.titles,
      teile.map((t) => ({
        from: t.teilLv as NonNullable<LvWithFills['teilLv']>,
        titles: t.titles,
        positions: t.positions,
        ...(t.outlineTexts ? { outlineTexts: t.outlineTexts } : {}),
      })),
      name,
    );
    if (join.nested.length === 0 && results.length === 0 && parts.length === 0) {
      throw new Error(join.refused.map((r) => r.reason).join(' '));
    }
    const nestedFills: PriceFill[] = [];
    join.nested.forEach((lv, i) => {
      const ozOf = new Map(lv.positions.map((p) => [p.key, p.oz]));
      for (const fill of teile.filter((t) => t.teilLv?.block === join.joined[i]?.block)[0]?.priceFills ?? []) {
        const oz = ozOf.get(fill.positionKey);
        if (oz) nestedFills.push({ ...fill, oz });
      }
    });
    const merged =
      join.nested.length > 0
        ? (() => {
            const all = mergeLvParts([own.lv, ...join.nested]);
            return { lv: all.lv, warnings: [...own.warnings, ...all.warnings], fills: [...own.fills, ...nestedFills] };
          })()
        : own;
    const joinWarnings: LvWarning[] = [
      ...join.refused.map((r) => ({
        kind: 'teil-lv-vier-ebenen',
        text: r.reason,
        hint: 'Im Teil-LV eine Gliederungsebene zusammenlegen, dann aktualisieren.',
      })),
      ...join.textsLeftOut.map((teil) => ({
        kind: 'teil-lv-texte',
        text: `Die Texte neben den Gliederungspunkten von „${teil}“ stehen nur im Teil-LV, nicht in „${name}“.`,
        hint: 'Einen Text, der hier gelten soll, in diesem LV einfügen.',
      })),
    ];
    const withManual = main || layer ? carryManual(merged.lv, existing, existingTitles) : merged.lv;
    const offers = offersFrom(valuesOf<unknown>(inputs, 'prices'));
    const priced = offers.length > 0 ? fillNullPrices(withManual, offers) : { lv: withManual, fills: [], warnings: [] };
    const warnings = [...merged.warnings, ...joinWarnings, ...priced.warnings];
    // What the parts were filled with comes along while it still holds (a Schätzpreis stays one).
    const fills = [...fillsStillIn(merged.fills, priced.lv), ...priced.fills];
    return out(priced.lv, {
      // Positions whose source row is gone are named in the log; the price fill does not carry them.
      ...(withManual.gone ? { gone: withManual.gone } : {}),
      ...(fills.length > 0 ? { priceFills: fills } : {}),
      ...(warnings.length > 0 ? { warnings } : {}),
      ...(join.joined.length > 0 ? { teilLvs: join.joined } : {}),
    });
  },
});
