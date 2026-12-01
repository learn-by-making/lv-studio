import { describe, expect, it } from 'vitest';
import { calcRoom, contributionMeasure, formulaFor, isSkip, totalOf } from './calc.js';
import { DEFINITIONS } from './definitions.js';
import { DEMO_MAPPING, demoTableV1 } from './demo.js';
import { generate } from './generate.js';
import { MEASURE_KEYS, MEASURES } from './measures.js';
import { parseRooms } from './rooms.js';
import { defaultRules } from './rules.js';
import { defaultPrices, defaultTemplates } from './templates.js';
import { changedUnits, choicesFor, defaultUnits, measureFor, unitFor } from './units.js';

/**
 * The unit is the calculation rule, not a label. These tests hold that line:
 * the same rooms billed in a different unit must give a different number, a
 * different formula, and nothing a planner has to notice on their own.
 */

const RULES = defaultRules();
const { rooms } = parseRooms(demoTableV1, DEMO_MAPPING);

function lv(units = defaultUnits()) {
  return generate({
    rooms,
    rules: RULES,
    prices: defaultPrices(),
    templates: defaultTemplates(),
    units,
  });
}

function position(key: string, units = defaultUnits()) {
  return lv(units).proposals.find((proposal) => proposal.key === `flaechen:${key}`);
}

describe('the catalogue of measures', () => {
  it('offers every definition at least one measure', () => {
    for (const definition of DEFINITIONS) {
      expect(definition.measures.length, definition.key).toBeGreaterThan(0);
    }
  });

  it('never leads with a lump sum: a measurable basis comes first', () => {
    for (const definition of DEFINITIONS) {
      expect(definition.measures[0], definition.key).not.toBe('pauschal');
    }
  });

  it('offers a lump sum everywhere, because that always works', () => {
    for (const definition of DEFINITIONS) {
      expect(definition.measures, definition.key).toContain('pauschal');
    }
  });

  it('only offers measures that are actually defined', () => {
    for (const definition of DEFINITIONS) {
      for (const measure of definition.measures) {
        expect(MEASURE_KEYS).toContain(measure);
      }
    }
  });

  it('offers no measure whose number cannot be produced', () => {
    // The point of a fixed list rather than a free text field: for
    // „m³ Sockelleiste" there is no number, and an invented one would be the
    // worst outcome. So every offered measure must really calculate.
    for (const definition of DEFINITIONS) {
      for (const measure of definition.measures) {
        const basis = contributionMeasure(definition.measures, measure);
        if (basis === null) continue;
        const results = rooms.map((room) => calcRoom(definition.calc, basis, room, RULES));
        expect(
          results.some((result) => !isSkip(result)),
          `${definition.key} offers ${measure} but nothing can be calculated`,
        ).toBe(true);
      }
    }
  });
});

describe('where a rule value says it came from', () => {
  /**
   * The guard against the most tempting shortcut in this project: filling the
   * deduction table from memory and labelling it „DIN 18350". The values here
   * are plausible placeholders, every one of them says so, and a test fails if
   * one ever claims otherwise without a clause to point at.
   */
  it('marks every shipped value as a placeholder', () => {
    for (const [key, rule] of Object.entries(RULES)) {
      expect(rule.source, key).toBe('vorbelegt');
    }
  });

  it('never claims an ATV clause without naming it', () => {
    for (const [key, rule] of Object.entries(RULES)) {
      if (rule.source !== 'atv') continue;
      expect(rule.clause, `${key} claims the ATV without a clause`).toBeTruthy();
    }
  });

  it('keeps the standard as an orientation, not as the source of the number', () => {
    // Every rule names a standard it orients on — and none of them is the
    // provenance of the figure. Those are two different statements.
    expect(RULES.plasterMinOpening.reference).toBe('DIN 18350');
    expect(RULES.plasterMinOpening.source).not.toBe('atv');
  });
});

describe('the default is what the LV had before', () => {
  it('gives every position its first measure', () => {
    const units = defaultUnits();
    for (const definition of DEFINITIONS) {
      expect(units[definition.key]).toBe(definition.measures[0]);
    }
  });

  it('reports nothing as changed', () => {
    expect(changedUnits(defaultUnits())).toEqual([]);
  });

  it('produces the units the positions have always carried', () => {
    expect(unitFor('screed', defaultUnits())).toBe('m²');
    expect(unitFor('woodSkirting', defaultUnits())).toBe('m');
  });
});

describe('a hand-edited project cannot ask for an impossible unit', () => {
  it('falls back to the default when the stored measure is not offered', () => {
    // `woodSkirting` has no area: a file claiming m² for it must not produce a
    // number, and must not crash either.
    const units = { ...defaultUnits(), woodSkirting: 'flaeche' as const };
    expect(measureFor('woodSkirting', units)).toBe('laenge');
    expect(unitFor('woodSkirting', units)).toBe('m');
  });

  it('only offers what the definition lists', () => {
    expect(choicesFor('woodSkirting')).not.toContain('flaeche');
    expect(choicesFor('screed')).toContain('volumen');
    expect(choicesFor('carpet')).not.toContain('volumen');
  });
});

describe('changing the unit changes the number', () => {
  it('bills the screed by volume with the nominal thickness', () => {
    const area = position('screed');
    const volume = position('screed', { ...defaultUnits(), screed: 'volumen' });

    expect(area?.unit).toBe('m²');
    expect(volume?.unit).toBe('m³');

    // 65 mm nominal thickness: the volume is the area times 0,065.
    const expected = Math.round((area as { quantity: number }).quantity * 0.065 * 100) / 100;
    expect(volume?.quantity).toBeCloseTo(expected, 1);
  });

  it('says so in the formula, not only in the number', () => {
    expect(position('screed')?.formula).toBe('Menge = Bodenfläche');
    // The house number format, two decimals like every other rule value in a
    // formula — one formatter, no special cases.
    expect(position('screed', { ...defaultUnits(), screed: 'volumen' })?.formula).toBe(
      'Volumen = Bodenfläche × 65,00 mm Nenndicke',
    );
  });

  it('follows the rule value: a thicker screed is more volume', () => {
    const thicker = { ...RULES, screedThickness: { ...RULES.screedThickness, value: 80 } };
    const at65 = generate({
      rooms,
      rules: RULES,
      prices: defaultPrices(),
      templates: defaultTemplates(),
      units: { ...defaultUnits(), screed: 'volumen' },
    }).proposals.find((p) => p.key === 'flaechen:screed');
    const at80 = generate({
      rooms,
      rules: thicker,
      prices: defaultPrices(),
      templates: defaultTemplates(),
      units: { ...defaultUnits(), screed: 'volumen' },
    }).proposals.find((p) => p.key === 'flaechen:screed');

    expect(at80?.quantity).toBeGreaterThan(at65?.quantity as number);
  });
});

describe('a lump sum', () => {
  const lumpSum = position('carpet', { ...defaultUnits(), carpet: 'pauschal' });

  it('is one, in psch', () => {
    expect(lumpSum?.quantity).toBe(1);
    expect(lumpSum?.unit).toBe('psch');
  });

  it('still shows the rooms it covers', () => {
    // Otherwise the number is uncheckable, which is the one thing a quantity
    // in this app may never be.
    expect(lumpSum?.contributions.length).toBeGreaterThan(0);
  });

  it('keeps the rooms in their measured unit, not in psch', () => {
    const area = position('carpet');
    const measured = (lumpSum?.contributions ?? []).reduce((sum, c) => sum + c.quantity, 0);
    expect(measured).toBeCloseTo(area?.quantity as number, 2);
  });

  it('says what it is based on', () => {
    expect(lumpSum?.formula).toContain('Pauschal = 1 psch');
    expect(lumpSum?.formula).toContain('Grundlage');
  });

  it('is still 1 when a room could not be measured — but says the basis is short', () => {
    const rough = parseRooms({ header: ['Nr', 'Belag Boden'], rows: [['9.01', 'Teppich']] }, [
      { column: 'Nr', field: 'number', confidence: 'manual' },
      { column: 'Belag Boden', field: 'finishFloor', confidence: 'manual' },
    ]);
    const asArea = generate({
      rooms: rough.rooms,
      rules: RULES,
      prices: defaultPrices(),
      templates: defaultTemplates(),
    }).proposals.find((p) => p.key === 'flaechen:carpet');
    const asLumpSum = generate({
      rooms: rough.rooms,
      rules: RULES,
      prices: defaultPrices(),
      templates: defaultTemplates(),
      units: { ...defaultUnits(), carpet: 'pauschal' },
    }).proposals.find((p) => p.key === 'flaechen:carpet');

    // Without a floor area there is no m² position at all…
    expect(asArea).toBeUndefined();
    // …but a lump sum is still 1: that is what pauschal means.
    expect(asLumpSum?.quantity).toBe(1);
    // The gap is reported anyway. It does not change the 1, but it shortens
    // the basis shown in the breakdown, and a basis nobody can check is the
    // thing a lump sum is already suspected of being.
    expect(asLumpSum?.skipped).toEqual(['9.01  (Bodenfläche fehlt)']);
    expect(asLumpSum?.contributions).toEqual([]);
  });
});

describe('totalOf', () => {
  it('sums an additive measure', () => {
    expect(totalOf('flaeche', [1.5, 2.5])).toBe(4);
  });

  it('is one for a lump sum, whatever the rooms add up to', () => {
    expect(totalOf('pauschal', [1.5, 2.5])).toBe(1);
    expect(totalOf('pauschal', [])).toBe(1);
  });
});

describe('contributionMeasure', () => {
  it('is the chosen measure when it has a dimension', () => {
    expect(contributionMeasure(['flaeche', 'pauschal'], 'flaeche')).toBe('flaeche');
  });

  it('falls back to the basis for a lump sum', () => {
    expect(contributionMeasure(['laenge', 'pauschal'], 'pauschal')).toBe('laenge');
  });

  it('is null when there is nothing but a lump sum', () => {
    expect(contributionMeasure(['pauschal'], 'pauschal')).toBeNull();
  });
});

describe('formulaFor', () => {
  it('returns the plain formula for a measurable unit', () => {
    expect(formulaFor('floor', ['flaeche', 'pauschal'], 'flaeche', RULES)).toBe(
      'Menge = Bodenfläche',
    );
  });

  it('never leaves a lump sum unexplained', () => {
    // „1 psch" with no explanation is exactly the number nobody can check.
    expect(formulaFor('pauschal' as never, ['pauschal'], 'pauschal', RULES)).toContain('Pauschal');
  });
});

describe('every offered unit reaches the LV', () => {
  it('produces a position with the right unit for each choice', () => {
    for (const definition of DEFINITIONS) {
      for (const measure of definition.measures) {
        const units = { ...defaultUnits(), [definition.key]: measure };
        const found = lv(units).proposals.find(
          (proposal) => proposal.key === `flaechen:${definition.key}`,
        );
        // Not every definition matches the demo rooms; where it does, the unit
        // has to be the chosen one and the formula must not be empty.
        if (!found) continue;
        expect(found.unit, `${definition.key} as ${measure}`).toBe(MEASURES[measure].unit);
        expect(found.formula, `${definition.key} as ${measure}`).not.toBe('');
      }
    }
  });
});
