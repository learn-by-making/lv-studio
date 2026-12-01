/**
 * A rule value: a number with its provenance, never the wording of a clause.
 *
 * Mirrors the shape of `ConfirmableValue` / `RuleSetEntry` elsewhere in the
 * engine without depending on them. Three states:
 * value set + confirmed, value set + unconfirmed (`vorbelegt`, „vom Planer zu
 * bestätigen"), and `value: null` = not applied.
 */

export type ScheduleSource = 'vorbelegt' | 'eigene' | 'planer';

export interface ScheduleQuote {
  /** The legal act or standard, e.g. `VOB/A Abschnitt 2 (VOB/A EU)`. */
  reference: string;
  /** The clause, e.g. `§ 10a EU Abs. 1`. A reference, never the wording. */
  clause: string;
  /** The edition, e.g. `Ausgabe 2026 (BAnz AT 24.08.2026 B6)`. */
  edition: string;
}

export interface RuleValue {
  label: string;
  /** `null` = nobody has said anything; the rule is not applied. */
  value: number | null;
  unit: string;
  source: ScheduleSource;
  citation?: ScheduleQuote;
  confirmed: boolean;
}

export function rule(
  label: string,
  value: number | null,
  unit: string,
  citation?: ScheduleQuote,
): RuleValue {
  const r: RuleValue = { label, value, unit, source: 'vorbelegt', confirmed: false };
  if (citation) r.citation = { ...citation };
  return r;
}

/** Editing un-confirms and makes the value the planner's. */
export function setRuleValue(r: RuleValue, value: number | null): RuleValue {
  return { ...r, value, source: 'planer', confirmed: false };
}

/** Confirming an empty value is refused: a confirmed blank claims a decision nobody made. */
export function confirmRule(r: RuleValue): RuleValue {
  if (r.value === null) return r;
  return { ...r, confirmed: true };
}

export function quoteText(z: ScheduleQuote | undefined): string {
  if (!z) return 'ohne Fundstelle';
  return `${z.reference}, ${z.clause}, ${z.edition}`;
}

/** Shared citations. */
export const QUOTES = {
  voba_eu_2026: (clause: string): ScheduleQuote => ({
    reference: 'VOB/A Abschnitt 2 (VOB/A EU)',
    clause,
    edition: 'Ausgabe 2026, BAnz AT 24.08.2026 B6, anwendbar seit 08.09.2026',
  }),
  voba_1: (clause: string): ScheduleQuote => ({
    reference: 'VOB/A Abschnitt 1',
    clause,
    edition: 'Fassung vom 31.01.2019, § 3a i. d. F. BAnz AT 16.12.2025 B7',
  }),
  gwb_134: (): ScheduleQuote => ({
    reference: 'GWB',
    clause: '§ 134 Abs. 2',
    edition: 'Stand 21.10.2026 (gesetze-im-internet.de)',
  }),
  vgv_3_9: (): ScheduleQuote => ({
    reference: 'VgV',
    clause: '§ 3 Abs. 9',
    edition: 'Stand 21.10.2026 (gesetze-im-internet.de)',
  }),
  schwelle_bau: (): ScheduleQuote => ({
    reference: 'GWB § 106 Abs. 2 Nr. 1 i. V. m. Richtlinie 2014/24/EU',
    clause: 'Art. 4 Buchst. a RL 2014/24/EU',
    edition: 'Delegierte Verordnung (EU) 2025/2152, gültig 01.01.2026–31.12.2027',
  }),
};
