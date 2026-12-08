import { shortTextOf, longTextOf } from '@lv-studio/lv-model';
import {
  type AwardInfo,
  fromBidComparison,
  bidComparisonPreview,
  emptyPriceDatabase,
} from '@lv-studio/preisdatenbank';
import { valuesOf } from '@lv-studio/workflow';
import { tagged, lvFrom } from '../module-results-run.js';
import type { BidComparisonPayload, PriceAdoptionPayload } from '../module-results.js';
import { defineBehaviour } from './behaviour.js';

export const preisdatenbankUebernehmenBehaviour = defineBehaviour('preisdatenbank-uebernehmen', {
  kind: 'output',
  /**
   * „In Preisdatenbank übernehmen": reads the prices a Preisspiegel hands on (PRS) and says
   * what would go in, per bidder. **Writes nothing** — the click does (`preiseInDatenbankUebernehmen`).
   */
  runner: (context) => ({ instance, inputs }) => {
    const mirror = tagged<BidComparisonPayload>(valuesOf(inputs, 'prices'), 'preisspiegel').map((p) => p.spiegel);
    if (mirror.length === 0) {
      throw new Error('Kein Preisspiegel angekommen — den Ausgang „Preise“ eines Preisspiegels anschließen.');
    }
    const z = context.state?.();
    const s = context.stack?.() ?? null;
    const trade = context.trade ?? null;
    const lotConfig = typeof instance.config.los === 'string' && instance.config.los.trim() !== '' ? instance.config.los.trim() : null;
    const award: AwardInfo = {
      projekt: s?.name ?? z?.project?.name ?? context.lvName ?? 'ohne Projekt',
      los: lotConfig ?? s?.trades.find((g) => trade !== null && g.name === trade)?.lot ?? null,
      gewerk: trade,
    };
    const bidDate = (instance.config.angebotsdatum ?? {}) as Record<string, string | null>;
    const lv = lvFrom(inputs, context).positions.map((p) => ({ oz: p.oz, kurztext: shortTextOf(p), langtext: longTextOf(p) || null }));
    const intakes = mirror.flatMap((sp) =>
      fromBidComparison(sp, { vergabe: award, angebotsdatum: bidDate, jetzt: context.now?.() ?? new Date().toISOString(), lv }),
    );
    const { aufnahmen: _alle, ...preview } = bidComparisonPreview(z?.priceDatabase ?? emptyPriceDatabase(), intakes);
    const payload: PriceAdoptionPayload = { kind: 'preisuebernahme', block: instance.id, vergabe: award, aufnahmen: intakes, vorschau: preview };
    return { list: [payload] };
  },
});
