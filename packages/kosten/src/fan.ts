import {
  fmtNumber,
  type CostRules,
  median,
  type RuleValue,
  round2,
  defaultRules,
} from './base.js';
import type { Lv } from './lv.js';
import { type PriceCandidate, type PriceApproach, estimatedPrices } from './estimated-prices.js';

/**
 * Preisauffächerung: the Schätz-LV against every reference the office loaded,
 * one column per source — like a Preisspiegel, but with references instead of
 * bidders, while the LV is still being estimated.
 *
 * The matching is the Schätzpreise block's (one way to match, not a second):
 * an OZ match first, otherwise the same unit, the same numbers in the short
 * text (100 mm is not 120 mm) and a short-text similarity at or above the
 * rule `mindestAehnlichkeit`. Every hit shows its similarity, so the planner
 * sees why it is there. Per source the best hit counts.
 *
 * Indexing happens before this (`Preisansatz.ep` is already indexed where an
 * index applied, `epQuelle` keeps the price as written).
 *
 * A reference far from the median of the others is marked „auffällig", and so
 * is the planner's own EP when it is far from the median. The band ships
 * `vorbelegt` like the Preisdatenbank's; `null` switches the marking off and
 * says so. Nothing here writes a price.
 */

export interface FanCell {
  quelle: string;
  oz: string | null;
  kurztext: string;
  art: 'oz' | 'text';
  aehnlichkeit: number;
  /** The price as the source wrote it. */
  epQuelle: number | null;
  /** The price compared: indexed where an index applied. */
  ep: number;
  datum: string | null;
  index: string | null;
  /** Outside the band around the median of the references (from three on). */
  ausreisser: boolean;
}

export type OwnLayer = 'unter' | 'in' | 'ueber' | 'ohne-preis' | 'keine-referenz';

export interface FanRow {
  positionKey: string;
  oz: string;
  kurztext: string;
  einheit: string | null;
  eigenerEp: number | null;
  /** Best hit per source, keyed by source. */
  zellen: Record<string, FanCell>;
  anzahl: number;
  min: number | null;
  median: number | null;
  max: number | null;
  /** Own EP against the range of the references. */
  lage: OwnLayer;
  /** Own EP against the median, in %. */
  abweichungProzent: number | null;
  /** Own EP outside the band around the median. */
  eigenerAuffaellig: boolean;
  hinweise: string[];
}

export interface PriceFan {
  /** Sources in the order they first matched. */
  quellen: string[];
  zeilen: FanRow[];
  band: RuleValue;
  mindestAehnlichkeit: RuleValue;
  zahlen: {
    positionen: number;
    mitReferenz: number;
    ohneReferenz: number;
    eigeneAuffaellig: number;
    ausreisser: number;
  };
}

/** The band for „auffällig": a plausibility band, not a norm (same value as the Preisdatenbank's). */
export function defaultFanBand(): RuleValue {
  return {
    label: 'Band um den Median der Referenzpreise',
    value: 35,
    unit: '%',
    source: 'vorbelegt',
    confirmed: false,
  };
}

const sourceOf = (a: PriceApproach) => a.gruppe ?? a.quelle;

function cellFrom(k: PriceCandidate): FanCell {
  return {
    quelle: sourceOf(k.ansatz),
    oz: k.ansatz.oz ?? null,
    kurztext: k.ansatz.kurztext,
    art: k.art,
    aehnlichkeit: k.aehnlichkeit,
    epQuelle: k.ansatz.epQuelle ?? k.ansatz.ep,
    ep: k.ep,
    datum: k.ansatz.datum,
    index: k.ansatz.index ?? null,
    ausreisser: false,
  };
}

export function priceFan(
  lvs: readonly Lv[],
  approaches: readonly PriceApproach[],
  options: { indexFaktor?: number | null; regeln?: CostRules; band?: RuleValue } = {},
): PriceFan {
  const rules = options.regeln ?? defaultRules();
  const bandValue = options.band ?? defaultFanBand();
  const proposals = estimatedPrices(
    lvs,
    approaches,
    { indexFaktor: options.indexFaktor ?? null, auchMitPreis: true },
    rules,
  );
  const own = new Map(lvs.flatMap((lv) => lv.positionen.map((p) => [p.key, p.ep] as const)));
  const sources: string[] = [];
  const lines: FanRow[] = [];
  let outlierCount = 0;
  for (const v of proposals) {
    const cells: Record<string, FanCell> = {};
    // The candidates come best first (OZ, then similarity): the first per source counts.
    for (const k of v.kandidaten) {
      const q = sourceOf(k.ansatz);
      if (cells[q]) continue;
      cells[q] = cellFrom(k);
      if (!sources.includes(q)) sources.push(q);
    }
    const list = Object.values(cells);
    const eps = list.map((z) => z.ep);
    const medianValue = median(eps);
    const middle = medianValue === null ? null : round2(medianValue);
    const hints = [...v.hinweise];
    if (bandValue.value !== null && middle !== null && middle > 0 && list.length >= 3) {
      for (const z of list) {
        if ((Math.abs(z.ep - middle) / middle) * 100 > bandValue.value) {
          z.ausreisser = true;
          outlierCount += 1;
        }
      }
    }
    const ownUnitPrice = own.get(v.positionKey) ?? null;
    const min = eps.length > 0 ? Math.min(...eps) : null;
    const max = eps.length > 0 ? Math.max(...eps) : null;
    let layer: OwnLayer;
    if (list.length === 0) layer = 'keine-referenz';
    else if (ownUnitPrice === null) layer = 'ohne-preis';
    else if (min !== null && ownUnitPrice < min) layer = 'unter';
    else if (max !== null && ownUnitPrice > max) layer = 'ueber';
    else layer = 'in';
    const deviationPercent =
      ownUnitPrice === null || middle === null || middle === 0
        ? null
        : round2(((ownUnitPrice - middle) / middle) * 100);
    const ownNotable =
      bandValue.value !== null && deviationPercent !== null && Math.abs(deviationPercent) > bandValue.value;
    if (list.length === 1 && ownUnitPrice !== null)
      hints.push('Nur eine Referenz: die Abweichung ist ein Hinweis, keine Spanne.');
    lines.push({
      positionKey: v.positionKey,
      oz: v.oz,
      kurztext: v.kurztext,
      einheit: v.einheit,
      eigenerEp: ownUnitPrice,
      zellen: cells,
      anzahl: list.length,
      min,
      median: middle,
      max,
      lage: layer,
      abweichungProzent: deviationPercent,
      eigenerAuffaellig: ownNotable,
      hinweise: hints,
    });
  }
  return {
    quellen: sources,
    zeilen: lines,
    band: bandValue,
    mindestAehnlichkeit: rules.mindestAehnlichkeit,
    zahlen: {
      positionen: lines.length,
      mitReferenz: lines.filter((z) => z.anzahl > 0).length,
      ohneReferenz: lines.filter((z) => z.anzahl === 0).length,
      eigeneAuffaellig: lines.filter((z) => z.eigenerAuffaellig).length,
      ausreisser: outlierCount,
    },
  };
}

export const LAYER_TEXT: Record<OwnLayer, string> = {
  unter: 'unter der Spanne',
  in: 'in der Spanne',
  ueber: 'über der Spanne',
  'ohne-preis': 'kein eigener Preis',
  'keine-referenz': 'keine Referenz',
};

/** „0,82" — the similarity as the table shows it. */
export function similarityText(z: FanCell): string {
  return z.art === 'oz' ? `OZ (${fmtNumber(z.aehnlichkeit)})` : fmtNumber(z.aehnlichkeit);
}
