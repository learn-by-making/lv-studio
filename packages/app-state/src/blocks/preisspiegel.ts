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
import { type Bundle, PLUG_ROLE_WHERE, valuesOf } from '@lv-studio/workflow';
import type { BidComparisonPayload, ModuleContext, ModuleFile } from '../module-results.js';
import { lvsByRole, unusedLvs } from '../offers.js';
import type { PricesReadPayload } from '../runners.js';
import { defineBehaviour } from './behaviour.js';

/** One offer as the Preisspiegel takes it: its file, and the bidder „Preise lesen“ named (null: not named there). */
interface OfferFile {
  file: ModuleFile;
  bidder: string | null;
}

/**
 * NE14: the offers by Rolle — read by „Preise lesen“ (`prices` with their file) or straight from IN (an LV with
 * the Rolle Angebot) — then, for a project saved before, the files the block still holds. Each file once.
 */
function offersOf(context: ModuleContext, instanceId: string, inputs: Bundle, budgetName: string | null): OfferFile[] {
  const out: OfferFile[] = [];
  const add = (file: ModuleFile, bidder: string | null) => {
    if (!out.some((o) => o.file.name === file.name)) out.push({ file, bidder });
  };
  for (const p of valuesOf<PricesReadPayload>(inputs, 'prices')) {
    if (p?.kind === 'preise-gelesen' && p.art === 'angebot' && p.file) add(p.file, p.preise.find((x) => x.bieter)?.bieter ?? null);
  }
  for (const o of lvsByRole(valuesOf(inputs, 'lv')).offers) add(o.file, null);
  for (const d of heldFilesOf(context, instanceId)) if (d.name !== budgetName) add(d, null);
  return out;
}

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
    const sorted = lvsByRole(valuesOf(inputs, 'lv'));
    const unused = unusedLvs(sorted);
    const offers = offersOf(context, instance.id, inputs, budgetName);
    if (offers.length === 0) {
      throw new Error(
        `Kein Angebot angekommen: an IN die Angebote (X84) laden und ihren Steckern die Verwendung Angebot geben.${unused.length > 0 ? ` ${unused.join(' ')}` : ` ${PLUG_ROLE_WHERE}`}`,
      );
    }
    const names = (instance.config.bieter ?? {}) as Record<string, string>;
    // Discounts typed by the planner, per bidder; from the X84 only once checked against the XSD.
    const discounts = (instance.config.nachlaesse ?? {}) as Record<string, Partial<Discount>>;
    const countOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
    const bids = offers.map(({ file: d, bidder: named }, i) => {
      const read = readAvaFile(textOf(d), d.name);
      if (!read.ok) throw new Error(`${d.name}: ${read.fehler}`);
      // The planner's name for the file wins, then the one „Preise lesen“ gave, then the X84's own.
      const bidder = names[d.name] ?? named ?? bidderLabel(d, i, names);
      const n = discounts[bidder];
      const discount: Discount | undefined = n
        ? { prozent: countOrNull(n.prozent), betrag: countOrNull(n.betrag), skontoProzent: countOrNull(n.skontoProzent), skontoTage: countOrNull(n.skontoTage), quelle: 'hand' }
        : undefined;
      const assignments = (context.state?.().assignments ?? []).filter((g) => g.quelle === bidder);
      return { bieter: bidder, datei: read.datei, zuordnungen: assignments, ...(discount ? { nachlass: discount } : {}) };
    });
    // The tendered LV by its Rolle (or the LV a block of this project made); never an offer's.
    const { titles, positions } =
      sorted.tendered.length > 0
        ? { titles: sorted.tendered.flatMap((e) => e.titles), positions: sorted.tendered.flatMap((e) => e.positions) }
        : lvFrom({}, context);
    if (positions.length === 0) {
      throw new Error(`Kein ausgeschriebenes LV zum Vergleich: an IN das LV laden und seinem Stecker die Verwendung Ausschreibungs-LV geben. ${PLUG_ROLE_WHERE}`);
    }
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
    const spiegel = bidComparison(positions, bids, defaultOutlierRule(), {
      budget,
      budgetQuelle: budgetFile?.name ?? null,
      referenz: reference,
      bezugsBand: band && 'value' in band ? band : defaultReferenceBand(),
    });
    const payload: BidComparisonPayload = {
      kind: 'preisspiegel',
      spiegel: {
        ...spiegel,
        // What could not be used is said, never dropped (NE14): a file without a Rolle, another Rolle.
        bericht: [...spiegel.bericht, ...unused.map((text) => ({ art: 'unklar' as const, text }))],
        // Which file each bidder's prices came from, in bidder order (NE14: every price says its offer).
        dateien: offers.map((o) => o.file.name),
      },
    };
    return { prices: [payload] };
  },
});
