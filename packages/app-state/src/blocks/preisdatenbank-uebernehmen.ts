import type { GenerationResult } from '@lv-studio/core';
import { longTextOf, shortTextOf } from '@lv-studio/lv-model';
import {
  type AwardInfo,
  bidComparisonPreview,
  emptyPriceDatabase,
  fromBidComparison,
  fromLv,
  type Ingest,
} from '@lv-studio/preisdatenbank';
import { valuesOf } from '@lv-studio/workflow';
import { lvFrom, tagged } from '../module-results-run.js';
import type { BidComparisonPayload, PriceAdoptionPayload } from '../module-results.js';
import { lvPriceRows } from '../price-adoption-lv.js';
import { defineBehaviour } from './behaviour.js';

export const preisdatenbankUebernehmenBehaviour = defineBehaviour('preisdatenbank-uebernehmen', {
  kind: 'output',
  /**
   * „In Preisdatenbank übernehmen": reads the prices it gets and says what would go in. **Writes
   * nothing** — the click does (`pricesInDatabaseAdopt`).
   * - an LV (NE8.5): every priced position, with where its EP came from (`priceOrigin`), as one source
   *   per LV; the price level is the planner's (config `preisstand`), never guessed;
   * - a Preisspiegel's prices (PRS): one source per bidder, with its offer date (config `angebotsdatum`).
   */
  runner:
    (context) =>
    ({ instance, inputs }) => {
      const mirror = tagged<BidComparisonPayload>(valuesOf(inputs, 'prices'), 'preisspiegel').map(
        (p) => p.spiegel,
      );
      const lvs = valuesOf<GenerationResult & { datei?: unknown }>(inputs, 'lv');
      if (mirror.length === 0 && lvs.length === 0) {
        throw new Error(
          'Keine Preise angekommen — ein LV oder den Ausgang „Preise“ eines Preisspiegels anschließen.',
        );
      }
      const z = context.state?.();
      const s = context.stack?.() ?? null;
      const trade = context.trade ?? null;
      const lotConfig =
        typeof instance.config.los === 'string' && instance.config.los.trim() !== ''
          ? instance.config.los.trim()
          : null;
      const award: AwardInfo = {
        projekt: s?.name ?? z?.project?.name ?? context.lvName ?? 'ohne Projekt',
        los: lotConfig ?? s?.trades.find((g) => trade !== null && g.name === trade)?.lot ?? null,
        gewerk: trade,
      };
      const now = context.now?.() ?? new Date().toISOString();
      const intakes: Ingest[] = [];
      if (mirror.length > 0) {
        const bidDate = (instance.config.angebotsdatum ?? {}) as Record<string, string | null>;
        const lv = lvFrom(inputs, context).positions.map((p) => ({
          oz: p.oz,
          kurztext: shortTextOf(p),
          langtext: longTextOf(p) || null,
        }));
        intakes.push(
          ...mirror.flatMap((sp) =>
            fromBidComparison(sp, { vergabe: award, angebotsdatum: bidDate, jetzt: now, lv }),
          ),
        );
      } else {
        const level =
          typeof instance.config.preisstand === 'string' ? instance.config.preisstand : null;
        for (const lv of lvs) {
          const file = typeof lv.datei === 'string' ? lv.datei : null;
          const name = file ?? context.lvName ?? 'LV des Projekts';
          intakes.push(
            fromLv(
              { name, bieter: file, zeilen: lvPriceRows(lv.positions, file) },
              { vergabe: award, preisstand: level, jetzt: now },
            ),
          );
        }
      }
      const { aufnahmen: _alle, ...preview } = bidComparisonPreview(
        z?.priceDatabase ?? emptyPriceDatabase(),
        intakes,
      );
      const payload: PriceAdoptionPayload = {
        kind: 'preisuebernahme',
        block: instance.id,
        vergabe: award,
        aufnahmen: intakes,
        vorschau: preview,
      };
      return { list: [payload] };
    },
});
