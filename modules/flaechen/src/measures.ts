/**
 * Billing measures — the unit a position is settled in.
 *
 * The unit is not a label on a number. Twelve doors with a 0,89 m frame are
 * 10,68 m, or 12 Stk, or 22,43 m², or 1 psch: same source data, four different
 * numbers. **The unit is the calculation rule**, so it cannot be a free text
 * field and it cannot be changed without recalculating.
 *
 * A definition therefore offers the measures its subject can actually yield,
 * and the planner picks one. `psch` is always among them — a lump sum needs no
 * dimension — and anything the source data cannot support is simply not
 * offered: for „m³ Sockelleiste" there is no number, and inventing one would be
 * the worst possible outcome.
 */

/**
 * `stueck` arrived with the relation positions, and only then.
 *
 * Nothing in the plain surface trades is counted — „Teppich, 12 Stk" is not a
 * thing anyone bills, and the measure would have been an empty option in a
 * dropdown. Working to a door frame is counted, so now it has a subject.
 */
export const MEASURE_KEYS = ['flaeche', 'laenge', 'volumen', 'stueck', 'pauschal'] as const;
export type MeasureKey = (typeof MEASURE_KEYS)[number];

export interface Measure {
  key: MeasureKey;
  /** The unit as it appears in the LV and in GAEB. */
  unit: string;
  /** The planner's word for it, in the dropdown. */
  label: string;
  /**
   * False when the position quantity is *not* the sum of its rooms.
   *
   * Only `pauschal` is like that: the rooms still appear in the breakdown with
   * their measured amounts — that is what the lump sum covers — but the
   * quantity is 1. The breakdown says „Grundlage" there instead of „Summe",
   * because calling 1 the sum of eight areas would be a lie.
   */
  additive: boolean;
}

export const MEASURES: Record<MeasureKey, Measure> = {
  flaeche: { key: 'flaeche', unit: 'm²', label: 'Fläche', additive: true },
  laenge: { key: 'laenge', unit: 'm', label: 'Länge', additive: true },
  volumen: { key: 'volumen', unit: 'm³', label: 'Volumen', additive: true },
  stueck: { key: 'stueck', unit: 'Stk', label: 'Stückzahl', additive: true },
  pauschal: { key: 'pauschal', unit: 'psch', label: 'pauschal', additive: false },
};

/**
 * The measure a lump sum is based on: the first one that has a dimension.
 *
 * A `psch` position still shows what it covers, and that needs a real
 * calculation behind it. `null` when the definition offers nothing but `psch`.
 */
export function basisMeasure(measures: readonly MeasureKey[]): MeasureKey | null {
  return measures.find((measure) => measure !== 'pauschal') ?? null;
}
