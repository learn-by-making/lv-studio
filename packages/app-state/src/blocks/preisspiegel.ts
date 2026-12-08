import { estimatedPrices } from '@lv-studio/kosten';
import { asPriceApproaches } from '@lv-studio/preisdatenbank';
import {
  type Discount,
  readAvaFile,
  type BandValue,
  bidComparison,
  defaultOutlierRule,
  defaultReferenceBand,
} from '@lv-studio/rueckimport';
import {
  heldFilesOf,
  textOf,
  bidderLabel,
  lvFrom,
  budgetPrices,
  referencePrices,
  costsLv,
  priceFilter,
  projectIndex,
} from '../module-results-run.js';
import type { BidComparisonPayload } from '../module-results.js';
import { defineBehaviour } from './behaviour.js';

export const preisspiegelBehaviour = defineBehaviour('preisspiegel', {
  kind: 'output',
  wireFrom: ['lv'],
  /**
   * Several offers side by side; the bidder's name is the planner's (`rolle` or config `bieter`).
   * Beside the offers: the budget file the planner marked (`config.budget`), the office's earlier
   * prices (Preisdatenbank, unless `config.referenz === false`) and the band around both.
   */
  runner: (context) => async ({ instance, inputs }) => {
    const budgetName = typeof instance.config.budget === 'string' ? instance.config.budget : null;
    const files = heldFilesOf(context, instance.id).filter((d) => d.name !== budgetName);
    if (files.length === 0) throw new Error('Keine Angebote (X84) im Baustein geladen.');
    const names = (instance.config.bieter ?? {}) as Record<string, string>;
    // Discounts typed by the planner, per bidder; from the X84 only once checked against the XSD.
    const discounts = (instance.config.nachlaesse ?? {}) as Record<string, Partial<Discount>>;
    const countOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
    const bids = files.map((d, i) => {
      const read = readAvaFile(textOf(d), d.name);
      if (!read.ok) throw new Error(`${d.name}: ${read.fehler}`);
      const bidder = bidderLabel(d, i, names);
      const n = discounts[bidder];
      const discount: Discount | undefined = n
        ? { prozent: countOrNull(n.prozent), betrag: countOrNull(n.betrag), skontoProzent: countOrNull(n.skontoProzent), skontoTage: countOrNull(n.skontoTage), quelle: 'hand' }
        : undefined;
      const assignments = (context.state?.().assignments ?? []).filter((g) => g.quelle === bidder);
      return { bieter: bidder, datei: read.datei, zuordnungen: assignments, ...(discount ? { nachlass: discount } : {}) };
    });
    const { titles, positions } = lvFrom(inputs, context);
    if (positions.length === 0) throw new Error('Kein LV zum Vergleich vorhanden.');
    const budgetFile = budgetName ? heldFilesOf(context, instance.id).find((d) => d.name === budgetName) : undefined;
    const budget = budgetFile ? await budgetPrices(budgetFile) : null;
    const db = instance.config.referenz === false ? null : context.state?.().priceDatabase;
    const reference =
      db && db.eintraege.length > 0
        ? referencePrices(
            estimatedPrices([costsLv(positions, titles, context)], asPriceApproaches(db, { ...priceFilter(instance.config), projektIndex: projectIndex(context) }), {
              auchMitPreis: true,
            }),
          )
        : null;
    const band = instance.config.bezugsBand as BandValue | undefined;
    const payload: BidComparisonPayload = {
      kind: 'preisspiegel',
      spiegel: bidComparison(positions, bids, defaultOutlierRule(), {
        budget,
        budgetQuelle: budgetFile?.name ?? null,
        referenz: reference,
        bezugsBand: band && 'value' in band ? band : defaultReferenceBand(),
      }),
    };
    return { prices: [payload] };
  },
});
