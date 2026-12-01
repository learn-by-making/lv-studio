import { provenanceLabel, round2 } from '@lv-studio/lv-model';

/**
 * Price statistics shared by the Preisspiegel and the Preisdatenbank (0051).
 *
 * An outlier here is a **plausibility band**, not a verdict: no rule says a
 * price 35 % above the median is wrong — a small lot, a hard access, a bidder
 * who read the text differently. So the band ships `vorbelegt` and
 * unconfirmed, a finding says „auffällig" and never „überhöht", and with
 * `value: null` the band is **not applied** and says so. Fewer prices than
 * `mindestAnzahl` give no outlier at all: with two prices, either one is
 * „far from the median".
 */

export interface PriceStatistics {
  anzahl: number;
  min: number;
  max: number;
  median: number;
  mittelwert: number;
  /** Lower and upper quartile (linear interpolation); equal to min/max for one price. */
  q1: number;
  q3: number;
}

/** A value the planner can stand behind, as in the check rules. */
export interface BandValue {
  value: number | null;
  source: 'vorbelegt' | 'eigene' | 'planer';
  confirmed: boolean;
}

export interface OutlierRule {
  /** Deviation from the median, in %, above which a price is „auffällig". */
  abweichungProzent: BandValue;
  /** Fewest prices for the band to be applied. */
  mindestAnzahl: number;
}

export function defaultOutlierRule(): OutlierRule {
  return {
    abweichungProzent: { value: 35, source: 'vorbelegt', confirmed: false },
    mindestAnzahl: 3,
  };
}

export interface Outlier {
  richtung: 'hoch' | 'niedrig';
  /** (Wert − Median) / Median in %, one decimal. */
  prozent: number;
  /** „42,0 % über dem Median 18,50 € (Band ±35 %, default)". */
  text: string;
}

function quantile(sorted: readonly number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const bottom = Math.floor(pos);
  const top = Math.ceil(pos);
  const a = sorted[bottom] as number;
  const b = sorted[top] as number;
  return a + (b - a) * (pos - bottom);
}

/** `null` for no values — a statistic over nothing is not a statistic of zeros. */
export function priceStatistics(values: readonly number[]): PriceStatistics | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const sum = s.reduce((n, x) => n + x, 0);
  return {
    anzahl: s.length,
    min: s[0] as number,
    max: s[s.length - 1] as number,
    median: round2(quantile(s, 0.5)),
    mittelwert: round2(sum / s.length),
    q1: round2(quantile(s, 0.25)),
    q3: round2(quantile(s, 0.75)),
  };
}

const MONEY = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const PERCENT = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Whether a band can be applied at all, and why not. `null` = it can. */
export function bandNotApplied(stat: PriceStatistics | null, rule: OutlierRule): string | null {
  if (rule.abweichungProzent.value === null) return 'Ausreißerband leer — nicht angewendet';
  if (!stat || stat.anzahl < rule.mindestAnzahl)
    return `weniger als ${rule.mindestAnzahl} Preise — kein Ausreißerband`;
  if (stat.median === 0) return 'Median 0 — kein Ausreißerband';
  return null;
}

export function outliers(
  fileValue: number | null,
  stat: PriceStatistics | null,
  rule: OutlierRule,
): Outlier | null {
  if (fileValue === null || !stat || bandNotApplied(stat, rule) !== null) return null;
  const band = rule.abweichungProzent.value as number;
  const percent = Math.round(((fileValue - stat.median) / stat.median) * 1000) / 10;
  if (Math.abs(percent) <= band) return null;
  const direction = percent > 0 ? 'hoch' : 'niedrig';
  const provenance = rule.abweichungProzent.confirmed
    ? 'bestätigt'
    : `${rule.abweichungProzent.source}, vom Planer zu bestätigen`;
  return {
    richtung: direction,
    prozent: percent,
    text: `${PERCENT.format(Math.abs(percent))} % ${direction === 'hoch' ? 'über' : 'unter'} dem Median ${MONEY.format(stat.median)} € (Band ±${PERCENT.format(band)} %, ${provenance})`,
  };
}

/**
 * The band for a price against a reference of its own (0055 Vergabe): the Schätzpreis of the LV, a
 * budget price, the median of the office's earlier prices. Like the band around the median it is
 * a plausibility band: it ships `vorbelegt` and unconfirmed, and `value: null` means not applied.
 */
export function defaultReferenceBand(): BandValue {
  return { value: 25, source: 'vorbelegt', confirmed: false };
}

/**
 * A price outside the band around a reference („über dem Schätzpreis"). `null` when either is
 * missing, the reference is 0, the band is empty — or the price is inside it.
 */
export function deviationFrom(
  fileValue: number | null,
  reference: number | null,
  band: BandValue,
  referenceName: string,
): Outlier | null {
  if (fileValue === null || reference === null || reference === 0 || band.value === null) return null;
  const percent = Math.round(((fileValue - reference) / reference) * 1000) / 10;
  if (Math.abs(percent) <= band.value) return null;
  const direction = percent > 0 ? 'hoch' : 'niedrig';
  const provenance = band.confirmed ? 'bestätigt' : `${provenanceLabel(band.source)}, vom Planer zu bestätigen`;
  return {
    richtung: direction,
    prozent: percent,
    text: `${PERCENT.format(Math.abs(percent))} % ${direction === 'hoch' ? 'über' : 'unter'} ${referenceName} ${MONEY.format(reference)} € (Band ±${PERCENT.format(band.value)} %, ${provenance})`,
  };
}
