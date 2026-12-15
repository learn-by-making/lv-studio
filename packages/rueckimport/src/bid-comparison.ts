import { compareOz, type Position, round2, shortTextOf } from '@lv-studio/lv-model';
import type { ConvertedTable } from '@lv-studio/wandler';
import { ozKey } from './oz.js';
import {
  type Outlier,
  type OutlierRule,
  deviationFrom,
  outliers,
  type BandValue,
  bandNotApplied,
  priceStatistics,
  defaultOutlierRule,
  defaultReferenceBand,
} from './statistics.js';
import { type AvaFile, DRAFT_HINT, type StoredAssignment, type Meldung, type RowAssignment } from './types.js';
import { quantityFrom, assign } from './comparison.js';

/**
 * Preisspiegel: several offers (X84) side by side, per OZ.
 *
 * The bidders keep the order the caller gives them; the **Rangfolge** is a separate result
 * (`wertung`, „Preisspiegel darf geprüfte Summe zeigen, die Rangfolge der Bieter"):
 * the sum recalculated with the LV's own quantities (Σ Menge × EP), ranked only where it is
 * complete. That is arithmetic, not a verdict: Nachlässe, Nebenangebote, Eignung and the award
 * stay the client's. Missing prices are missing, never 0; a sum names how many positions it lacks.
 *
 * Besides the bidder field a price can be held against references of its own: the Schätzpreis of
 * the LV, a budget price, the office's earlier prices (`VergleichsPreise`) — each with the same kind
 * of plausibility band, `vorbelegt` until the planner confirms it.
 */

export const NO_RATING =
  'Rangfolge nach Wertungssumme: Mengen des LV × EP, abzüglich eingetragener Nachlässe; Skonto und Nebenangebote nicht eingerechnet. Keine Vergabeempfehlung: Wertung und Zuschlag sind Sache des Auftraggebers.';

/** The median of the office's earlier prices for a position (Preisdatenbank). */
export interface ReferencePrice {
  median: number;
  min: number;
  max: number;
  anzahl: number;
  /** „Schätzpreis Median aus 4 Ansätzen …" — the Schätzpreise reason. */
  quelle: string;
}

/** Prices a bid is compared with besides the other bids. All optional. */
export interface ComparisonPrices {
  /** Budget EP per OZ (the planner's budget LV); a missing OZ has no budget. */
  budget?: ReadonlyMap<string, number | null> | null;
  /** Where the budget came from (file name), for the print. */
  budgetQuelle?: string | null;
  referenz?: ReadonlyMap<string, ReferencePrice> | null;
  /** The band for Schätzpreis, budget and reference; default `standardBezugsBand()`. */
  bezugsBand?: BandValue;
}

export type PriceReference = 'schaetzung' | 'budget' | 'referenz';

export const REFERENCE_NAME: Record<PriceReference, string> = {
  schaetzung: 'dem Schätzpreis',
  budget: 'dem Budgetpreis',
  referenz: 'dem Referenzpreis',
};

/** One bidder in the Rangfolge. */
/**
 * A bidder's discount and cash discount: typed by the planner per offer, or — once the GAEB
 * elements are checked against the XSD — read from the offer file. `null` = not stated, never 0.
 */
export interface Discount {
  /** Discount in percent of the recalculated sum. */
  prozent: number | null;
  /** Discount as an amount in €, after a percentage where both are given. */
  betrag: number | null;
  /** Cash discount: shown beside the sum, **not** part of the Rangfolge (open question). */
  skontoProzent: number | null;
  skontoTage: number | null;
  quelle: 'hand' | 'datei';
}

export interface RatingRow {
  bieter: string;
  /** Position of the bidder in `bieter`. */
  index: number;
  /** Σ LV-Menge × EP over the positions with a price; `null` when the bidder has none. */
  summe: number | null;
  /** Positions with a quantity but without this bidder's price. */
  ohnePreis: number;
  /** 1, 2, 2, 4 … for complete bids; `null` for an incomplete one (with `grund`). */
  rang: number | null;
  /** The discount in € on the recalculated sum; `null` = none stated. */
  nachlass: number | null;
  /** Recalculated sum less the discount — what the Rangfolge compares. */
  wertungssumme: number | null;
  /** „2 % in 14 Tagen“, shown only; `null` = none stated. */
  skonto: string | null;
  /** (Summe − Summe des Ersten) / Summe des Ersten in %, one decimal; `null` without a rank. */
  abstandProzent: number | null;
  grund: string | null;
}

export interface Rating {
  /** Ranked bids first (by rank, then the given order), then the incomplete ones. */
  zeilen: RatingRow[];
  /** Positions without an LV quantity: outside every sum alike. */
  ohneMenge: number;
  hinweis: string;
}

export interface Bid {
  /** Name of the bidder, as the planner enters it. No GAEB element for it is read. */
  bieter: string;
  datei: AvaFile;
  /** Discount and cash discount of this offer, where stated. */
  nachlass?: Discount;
  /** Pairs the planner confirmed for this bidder earlier. */
  zuordnungen?: readonly StoredAssignment[];
}

/**
 * A file position matched only over its short text, or under the same OZ with a rewritten
 * text: its price is shown here and counts only once the planner confirmed the pair.
 */
export interface AssignmentProposal {
  bieter: string;
  /** OZ and key of the LV position it was matched to. */
  oz: string;
  positionKey: string;
  kurztext: string;
  ep: number | null;
  zuordnung: RowAssignment;
}

export interface ComparisonRow {
  oz: string;
  kurztext: string;
  einheit: string;
  /** The own LV's quantity. */
  menge: number | null;
  /** The own LV's unit price (the planner's estimate), or `null`. */
  schaetzpreis: number | null;
  /** Per bidder, in the given order; `null` = no price or not comparable. */
  eps: (number | null)[];
  min: number | null;
  median: number | null;
  max: number | null;
  mittelwert: number | null;
  /** Per bidder: outside the plausibility band around the median, or `null`. */
  auffaellig: (Outlier | null)[];
  /** Number of comparable prices. */
  anzahl: number;
  /** Per bidder: (EP − Schätzpreis) / Schätzpreis in %, one decimal; `null` when either is missing. */
  abweichungProzent: (number | null)[];
  /** The budget EP for this OZ, or `null`. */
  budgetpreis: number | null;
  /** Earlier prices of the office for this position, or `null`. */
  referenz: ReferencePrice | null;
  /** Per reference, per bidder: outside the band around it, or `null`. */
  bezug: Record<PriceReference, (Outlier | null)[]>;
  hinweise: string[];
}

/** A sum of the Preisspiegel and what is not in it: positions without price, and with a price but without quantity. */
export interface ComparisonSum {
  summe: number;
  ohnePreis: number;
  withoutQuantity: number;
}

export interface BidComparison {
  bieter: string[];
  /** The file each bidder's prices came from, in bidder order (NE14), where the block knows it. */
  dateien?: string[];
  zeilen: ComparisonRow[];
  /**
   * Per bidder: Σ (own quantity × EP) over positions with a price and a quantity; how many lack a
   * price, and how many have a price but no quantity in the own LV (they count in no sum either).
   */
  summen: (ComparisonSum & { bieter: string })[];
  /** The own LV at its estimates, same rule. */
  schaetzsumme: ComparisonSum;
  bericht: Meldung[];
  hinweis: string;
  entwurf: typeof DRAFT_HINT;
  /** The band the outliers were judged by, and how many prices fell outside it. */
  ausreisserRegel: OutlierRule;
  auffaellig: number;
  /** Rows the band could not be applied to, with the reason (fewer than n prices, empty band). */
  ohneBand: number;
  bandHinweis: string | null;
  /** Σ LV-Menge × Budget-EP, when a budget was given. */
  budgetsumme: ComparisonSum | null;
  budgetQuelle: string | null;
  /** The band around Schätzpreis, budget and reference prices. */
  bezugsBand: BandValue;
  /** Prices outside the band around a reference, per kind. */
  bezugAuffaellig: Record<PriceReference, number>;
  wertung: Rating;
  /** Discount per bidder as stated, in bidder order; `null` = none. */
  nachlaesse: (Discount | null)[];
  /** Pairs waiting for the planner's confirmation; their prices do not count yet. */
  zuordnungsVorschlaege: AssignmentProposal[];
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const middle = Math.floor(s.length / 2);
  return s.length % 2 === 1
    ? (s[middle] as number)
    : round2(((s[middle - 1] as number) + (s[middle] as number)) / 2);
}

/** Σ quantity × price over the rows that have both; how many lack the price, how many only the quantity. */
function sumOf(lines: readonly ComparisonRow[], price: (z: ComparisonRow) => number | null): ComparisonSum {
  let sum = 0;
  let noPrice = 0;
  let withoutQuantity = 0;
  for (const z of lines) {
    const ep = price(z);
    if (ep === null) noPrice += 1;
    else if (z.menge === null) withoutQuantity += 1;
    else sum += z.menge * ep;
  }
  return { summe: round2(sum), ohnePreis: noPrice, withoutQuantity };
}

export function bidComparison(
  lvPositions: readonly Position[],
  bids: readonly Bid[],
  rule: OutlierRule = defaultOutlierRule(),
  comparison: ComparisonPrices = {},
): BidComparison {
  const referenceBand = comparison.bezugsBand ?? defaultReferenceBand();
  const positionEntries = lvPositions.filter((p) => !p.flags.isRemoved);
  const report: Meldung[] = [];
  const sorted = positionEntries.slice().sort((a, b) => compareOz(a.oz, b.oz));
  const lines: ComparisonRow[] = sorted.map((p) => ({
      oz: p.oz,
      kurztext: shortTextOf(p),
      einheit: p.unit,
      menge: quantityFrom(p),
      schaetzpreis: p.unitPrice,
      eps: [],
      min: null,
      median: null,
      max: null,
      mittelwert: null,
      auffaellig: [],
      anzahl: 0,
      abweichungProzent: [],
      budgetpreis: comparison.budget?.get(p.oz) ?? null,
      referenz: comparison.referenz?.get(p.oz) ?? null,
      bezug: { schaetzung: [], budget: [], referenz: [] },
      hinweise: [],
    }));
  const rowOf = new Map(sorted.map((p, i) => [p.key, lines[i] as ComparisonRow]));
  const sums: BidComparison['summen'] = [];
  const assignmentProposals: AssignmentProposal[] = [];

  bids.forEach((bid, b) => {
    if (bid.datei.phase !== '84') {
      report.push({
        art: 'unklar',
        text: `${bid.bieter}: Datei ist ${bid.datei.phase === '86' ? 'X86 (Auftrag)' : `X${bid.datei.phase}`}, kein Angebot (X84) — trotzdem aufgenommen.`,
      });
    }
    for (const z of lines) z.eps[b] = null;
    let unassigned = 0;
    const simple = bid.datei.positionen.filter((dp) => !dp.doppelt);
    const to = assign(sorted, simple, bid.zuordnungen ?? []);
    for (const m of to.mehrdeutig) report.push({ art: 'unklar', text: `${bid.bieter}: ${m}` });
    let proposed = 0;
    // The rows of the own LV this offer names at all (NE14): a position it does not hold is said, never skipped.
    const named = new Set<ComparisonRow>();
    simple.forEach((dp, i) => {
      const found = to.paare.get(i);
      const hits = found ? (rowOf.get(found.position.key) ?? null) : null;
      if (!found || !hits) {
        unassigned += 1;
        return;
      }
      named.add(hits);
      if (!found.zuordnung.bestaetigt) {
        // Shown, not counted: a price on a position nobody confirmed is not compared.
        proposed += 1;
        assignmentProposals.push({ bieter: bid.bieter, oz: hits.oz, positionKey: found.position.key, kurztext: hits.kurztext, ep: dp.ep, zuordnung: found.zuordnung });
        hits.hinweise.push(`${bid.bieter}: Datei ${dp.oz} vorgeschlagen (${found.zuordnung.grund}) — EP ${dp.ep ?? 'fehlt'} zählt erst nach Bestätigung.`);
        return;
      }
      if (ozKey(dp.oz) !== ozKey(hits.oz) && found.zuordnung.wie !== 'titelPosition') {
        hits.hinweise.push(`${bid.bieter}: Datei ${dp.oz} → ${hits.oz} (${found.zuordnung.grund}).`);
      }
      // An X84 states no unit (FD33 S. 78; no `QU` in its XSD): empty means the LV's unit.
      const withoutUnit = bid.datei.phase === '84' && dp.einheit.trim() === '';
      if (!withoutUnit && dp.einheit.trim() !== hits.einheit.trim()) {
        hits.hinweise.push(
          `${bid.bieter}: Einheit „${dp.einheit}“ statt „${hits.einheit}“ — EP nicht verglichen.`,
        );
        return;
      }
      if (
        dp.menge !== null &&
        hits.menge !== null &&
        Math.abs(dp.menge - hits.menge) > 0.0005
      ) {
        hits.hinweise.push(
          `${bid.bieter}: Menge im Angebot ${dp.menge} statt ${hits.menge}.`,
        );
      }
      if (dp.bieterkommentar) hits.hinweise.push(`${bid.bieter}: ${dp.bieterkommentar}`);
      hits.eps[b] = dp.ep;
    });
    if (proposed > 0) {
      report.push({
        art: 'unklar',
        text: `${bid.bieter}: ${proposed} Zuordnung(en) nur vorgeschlagen (umnummeriert oder Text umgeschrieben) — erst bestätigen; bis dahin ohne Preis.`,
      });
    }
    if (unassigned > 0) {
      report.push({
        art: 'unklar',
        text: `${bid.bieter}: ${unassigned} Position(en) des Angebots nicht im eigenen LV — nicht im Spiegel.`,
      });
    }
    const absent = lines.filter((z) => !named.has(z));
    for (const z of absent) z.hinweise.push(`${bid.bieter}: Position nicht im Angebot — ohne Preis, nicht als 0.`);
    if (absent.length > 0) {
      report.push({
        art: 'unklar',
        text: `${bid.bieter}: ${absent.length} Position(en) des eigenen LV nicht im Angebot (${absent.map((z) => z.oz).join(', ')}) — ohne Preis, nicht als 0.`,
      });
    }
    sums.push({ bieter: bid.bieter, ...sumOf(lines, (z) => z.eps[b] ?? null) });
  });

  let notable = 0;
  let withoutBand = 0;
  const referenceNotable: Record<PriceReference, number> = { schaetzung: 0, budget: 0, referenz: 0 };
  for (const z of lines) {
    const values = z.eps.filter((e): e is number => e !== null);
    const stat = priceStatistics(values);
    z.anzahl = values.length;
    z.min = values.length > 0 ? Math.min(...values) : null;
    z.max = values.length > 0 ? Math.max(...values) : null;
    z.median = median(values);
    z.mittelwert = stat?.mittelwert ?? null;
    if (values.length > 0 && bandNotApplied(stat, rule) !== null) withoutBand += 1;
    z.auffaellig = z.eps.map((ep) => outliers(ep, stat, rule));
    notable += z.auffaellig.filter(Boolean).length;
    z.abweichungProzent = z.eps.map((ep) =>
      ep === null || z.schaetzpreis === null || z.schaetzpreis === 0
        ? null
        : Math.round(((ep - z.schaetzpreis) / z.schaetzpreis) * 1000) / 10,
    );
    const valuesPer: Record<PriceReference, number | null> = {
      schaetzung: z.schaetzpreis,
      budget: z.budgetpreis,
      referenz: z.referenz?.median ?? null,
    };
    for (const k of ['schaetzung', 'budget', 'referenz'] as const) {
      z.bezug[k] = z.eps.map((ep) => deviationFrom(ep, valuesPer[k], referenceBand, REFERENCE_NAME[k]));
      referenceNotable[k] += z.bezug[k].filter(Boolean).length;
    }
  }

  const budgetSum: BidComparison['budgetsumme'] = comparison.budget ? sumOf(lines, (z) => z.budgetpreis) : null;

  return {
    bieter: bids.map((a) => a.bieter),
    zeilen: lines,
    summen: sums,
    schaetzsumme: sumOf(lines, (z) => z.schaetzpreis),
    bericht: report,
    hinweis: NO_RATING,
    entwurf: DRAFT_HINT,
    ausreisserRegel: rule,
    auffaellig: notable,
    ohneBand: withoutBand,
    bandHinweis:
      rule.abweichungProzent.value === null
        ? 'Ausreißerband leer — nicht angewendet.'
        : withoutBand > 0
          ? `${withoutBand} Position(en) mit weniger als ${rule.mindestAnzahl} Preisen — dort kein Ausreißerband.`
          : null,
    budgetsumme: budgetSum,
    budgetQuelle: comparison.budget ? (comparison.budgetQuelle ?? null) : null,
    bezugsBand: referenceBand,
    bezugAuffaellig: referenceNotable,
    wertung: rating(
      bids.map((a) => a.bieter),
      lines,
      bids.map((a) => a.nachlass ?? null),
    ),
    nachlaesse: bids.map((a) => a.nachlass ?? null),
    zuordnungsVorschlaege: assignmentProposals,
  };
}

/**
 * The Rangfolge: Σ LV-Menge × EP per bidder, ranked where complete. A bid that lacks a price is
 * named and left unranked — its sum is smaller because something is missing, not because it is
 * cheaper. Equal sums share a rank (1, 1, 3).
 */
export function rating(
  bidder: readonly string[],
  lines: readonly ComparisonRow[],
  discounts: readonly (Discount | null)[] = [],
): Rating {
  const withQuantity = lines.filter((z) => z.menge !== null);
  const rawValue: RatingRow[] = bidder.map((name, i) => {
    let sum = 0;
    let withPrice = 0;
    let noPrice = 0;
    for (const z of withQuantity) {
      const ep = z.eps[i] ?? null;
      if (ep === null) noPrice += 1;
      else {
        sum += (z.menge as number) * ep;
        withPrice += 1;
      }
    }
    const n = discounts[i] ?? null;
    const gross = withPrice === 0 ? null : round2(sum);
    // A percentage first, then an amount, where both are given.
    const byPercent = gross === null || n?.prozent == null ? gross : gross * (1 - n.prozent / 100);
    const net = byPercent === null || n?.betrag == null ? byPercent : byPercent - n.betrag;
    const discount = gross !== null && net !== null && net !== gross ? round2(gross - net) : null;
    return {
      bieter: name,
      index: i,
      summe: gross,
      nachlass: discount,
      wertungssumme: net === null ? null : round2(net),
      skonto:
        n?.skontoProzent == null ? null : `${String(n.skontoProzent).replace('.', ',')} %${n.skontoTage == null ? '' : ` in ${n.skontoTage} Tagen`}`,
      ohnePreis: noPrice,
      rang: null,
      abstandProzent: null,
      grund:
        withPrice === 0
          ? 'kein Preis — nicht gereiht'
          : noPrice > 0
            ? `${noPrice} Position(en) ohne Preis — nicht gereiht`
            : null,
    };
  });
  // The Rangfolge compares the sum after discount; without one it is the recalculated sum.
  const full = rawValue
    .filter((w) => w.grund === null)
    .sort((a, b) => (a.wertungssumme as number) - (b.wertungssumme as number) || a.index - b.index);
  const first = full[0]?.wertungssumme ?? null;
  full.forEach((w, i) => {
    const before = full[i - 1];
    w.rang = before && before.wertungssumme === w.wertungssumme ? (before.rang as number) : i + 1;
    w.abstandProzent =
      first === null || first === 0
        ? null
        : Math.round((((w.wertungssumme as number) - first) / first) * 1000) / 10;
  });
  const rest = rawValue.filter((w) => w.grund !== null);
  const noQuantity = lines.length - withQuantity.length;
  return {
    zeilen: [...full, ...rest],
    ohneMenge: noQuantity,
    hinweis:
      noQuantity > 0
        ? `${NO_RATING} ${noQuantity} Position(en) ohne Menge im LV sind in keiner Summe.`
        : NO_RATING,
  };
}

/** The Preisspiegel as a `Tabelle` (for `tabelleZuXlsx` / `tabelleZuCsv`). */
export function bidComparisonAsTable(mirror: BidComparison, name = 'Preisspiegel'): ConvertedTable {
  const columns: ConvertedTable['spalten'] = [
    { key: 'oz', label: 'OZ' },
    { key: 'kurztext', label: 'Kurztext' },
    { key: 'menge', label: 'Menge' },
    { key: 'einheit', label: 'Einheit' },
    { key: 'schaetzpreis', label: 'Schätzpreis', einheit: '€' },
    ...mirror.bieter.flatMap((b, i) => [
      { key: `ep_${i + 1}`, label: `EP ${b}`, einheit: '€' },
      { key: `abw_${i + 1}`, label: `Abw. ${b}`, einheit: '%' },
    ]),
    { key: 'min', label: 'Min', einheit: '€' },
    { key: 'median', label: 'Median', einheit: '€' },
    { key: 'max', label: 'Max', einheit: '€' },
    { key: 'hinweise', label: 'Hinweise' },
  ];
  const lines = mirror.zeilen.map((z) => {
    const row: ConvertedTable['zeilen'][number] = {
      oz: z.oz,
      kurztext: z.kurztext,
      menge: z.menge,
      einheit: z.einheit || null,
      schaetzpreis: z.schaetzpreis,
      min: z.min,
      median: z.median,
      max: z.max,
      hinweise: z.hinweise.length > 0 ? z.hinweise.join(' · ') : null,
    };
    mirror.bieter.forEach((_, i) => {
      row[`ep_${i + 1}`] = z.eps[i] ?? null;
      row[`abw_${i + 1}`] = z.abweichungProzent[i] ?? null;
    });
    return row;
  });
  return { name, spalten: columns, zeilen: lines, hinweise: [mirror.hinweis, mirror.entwurf] };
}

/* ---------------- Ersatzpreise: only to test the order ---------------- */

/**
 * How a missing price is replaced for the test, chosen by the planner when asked:
 * the highest price of the other bidders for that position (proposed), their mean, or by hand
 * (`preise` by `ersatzSchluessel(oz, bieterIndex)`).
 */
export type SubstituteRule = { art: 'hoechster' } | { art: 'mittel' } | { art: 'hand'; preise: Readonly<Record<string, number>> };

export interface SubstitutePrice {
  oz: string;
  kurztext: string;
  bieterIndex: number;
  bieter: string;
  /** `null` when no replacement could be found (no other bidder priced it, nothing typed). */
  preis: number | null;
}

export interface SubstituteCheck {
  /** The order with the replacements — a test, never the Wertung of the bids. */
  wertung: Rating;
  ersatz: SubstitutePrice[];
  /** Whether the order of the complete bids changes once the incomplete ones are ranked too. */
  reihenfolgeAendert: boolean;
  /** Bidders in their test order, for the sentence „B vor A“. */
  reihenfolge: string[];
}

export const substituteKey = (oz: string, bidderIndex: number): string => `${oz}|${bidderIndex}`;

/**
 * The Rangfolge again, with every missing price replaced by the rule the planner chose. The bids
 * are not changed: the result exists only to see whether the order of the bidders would change.
 * A missing price nobody can replace stays missing, and that bid stays unranked.
 */
export function ratingWithSubstitutes(
  bidder: readonly string[],
  lines: readonly ComparisonRow[],
  rule: SubstituteRule,
  discounts: readonly (Discount | null)[] = [],
): SubstituteCheck {
  const substitute: SubstitutePrice[] = [];
  const fresh = lines.map((z) => {
    if (z.menge === null) return z;
    const eps = z.eps.map((ep, i) => {
      if (ep !== null) return ep;
      const others = z.eps.filter((x, j): x is number => j !== i && x !== null);
      const priceValue =
        rule.art === 'hand'
          ? (rule.preise[substituteKey(z.oz, i)] ?? null)
          : others.length === 0
            ? null
            : rule.art === 'hoechster'
              ? Math.max(...others)
              : round2(others.reduce((a, b) => a + b, 0) / others.length);
      substitute.push({ oz: z.oz, kurztext: z.kurztext, bieterIndex: i, bieter: bidder[i] ?? `Bieter ${i + 1}`, preis: priceValue });
      return priceValue;
    });
    return { ...z, eps };
  });
  const real = rating(bidder, lines, discounts);
  const test = rating(bidder, fresh, discounts);
  const before = real.zeilen.filter((w) => w.rang !== null).map((w) => w.index);
  const afterwards = test.zeilen.filter((w) => w.rang !== null).map((w) => w.index);
  // The complete bids keep their order unless an incomplete one now lies before one of them.
  const orderChanges =
    afterwards.filter((i) => before.includes(i)).join(',') !== before.join(',') ||
    afterwards.some((i, pos) => !before.includes(i) && afterwards.slice(pos + 1).some((j) => before.includes(j)));
  return {
    wertung: test,
    ersatz: substitute,
    reihenfolgeAendert: orderChanges,
    reihenfolge: afterwards.map((i) => bidder[i] ?? `Bieter ${i + 1}`),
  };
}
