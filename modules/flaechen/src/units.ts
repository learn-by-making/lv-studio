import { DEFINITIONS, type DefinitionKey } from './definitions.js';
import { MEASURES, type MeasureKey } from './measures.js';

/**
 * Which measure each position is billed in — the planner's choice, stored
 * alongside the rules, the texts and the prices.
 *
 * Settings and not code, for the same reason a deduction threshold is: it is a
 * project decision. And because `settingsFrom()` fills missing keys from the
 * defaults, an older project simply gets today's units and nothing migrates.
 */
export type UnitSet = Record<DefinitionKey, MeasureKey>;

/** The unit each position had before the choice existed: the first measure. */
export function defaultUnits(): UnitSet {
  return Object.fromEntries(
    DEFINITIONS.map((definition) => [definition.key, definition.measures[0] as MeasureKey]),
  ) as UnitSet;
}

/**
 * The measure in force for one position.
 *
 * Falls back to the default when the stored value is one the definition does
 * not offer — a hand-edited project file should not be able to ask for a
 * number that cannot be calculated.
 */
export function measureFor(key: DefinitionKey, units: UnitSet): MeasureKey {
  const definition = DEFINITIONS.find((entry) => entry.key === key);
  if (!definition) return 'pauschal';
  const stored = units[key];
  return stored && definition.measures.includes(stored)
    ? stored
    : (definition.measures[0] as MeasureKey);
}

/** The unit string that goes into the LV and into GAEB. */
export function unitFor(key: DefinitionKey, units: UnitSet): string {
  return MEASURES[measureFor(key, units)].unit;
}

/** Which measures a position offers, for the dropdown. */
export function choicesFor(key: DefinitionKey): readonly MeasureKey[] {
  return DEFINITIONS.find((entry) => entry.key === key)?.measures ?? ['pauschal'];
}

/**
 * Positions whose unit differs from the default, for the log and the template.
 *
 * Worth naming explicitly: a changed unit changes the quantity, so it belongs
 * in the record of what was decided — not only in a dropdown someone has to
 * notice.
 */
export function changedUnits(units: UnitSet): { key: DefinitionKey; measure: MeasureKey }[] {
  const defaults = defaultUnits();
  return DEFINITIONS.filter((definition) => units[definition.key] !== defaults[definition.key]).map(
    (definition) => ({
      key: definition.key,
      measure: measureFor(definition.key, units),
    }),
  );
}
