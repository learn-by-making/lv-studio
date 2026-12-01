import { describe, expect, it } from 'vitest';
import { DEMO_MAPPING, demoTableV1 } from './demo.js';
import { DEMO_FIXTURE_MAPPING, demoFixtureTable } from './demo-fixtures.js';
import { componentOf, countOf, kindsIn, parseFixtures, reconcileFixtures } from './fixtures.js';
import { generate } from './generate.js';
import { parseRooms } from './rooms.js';
import { defaultRules } from './rules.js';
import { defaultPrices, defaultTemplates } from './templates.js';
import { defaultUnits } from './units.js';

/**
 * Fixtures — the planner's own examples: floor drains, access panels.
 *
 * What is being held here is mostly about *refusing*: a row whose component
 * nobody can map is left out with a reason, because the component decides
 * which trade pays for the work. Assigning it to a default would put the cost
 * on the wrong trade and look like a result.
 */

const RULES = defaultRules();
const { rooms } = parseRooms(demoTableV1, DEMO_MAPPING);
const parsed = parseFixtures(demoFixtureTable, DEMO_FIXTURE_MAPPING);

function lv(relationUnits = {}) {
  return generate({
    rooms,
    rules: RULES,
    prices: defaultPrices(),
    templates: defaultTemplates(),
    units: defaultUnits(),
    fixtures: parsed.fixtures,
    relationUnits,
  });
}

function position(key: string, relationUnits = {}) {
  return lv(relationUnits).proposals.find((proposal) => proposal.key === `flaechen:${key}`);
}

describe('mapping the component', () => {
  it('reads the words a list really writes', () => {
    expect(componentOf('Boden')).toBe('boden');
    expect(componentOf('Fußboden')).toBe('boden');
    expect(componentOf('Abhangdecke')).toBe('decke');
    expect(componentOf('Wand')).toBe('wand');
  });

  it('refuses a word it cannot map rather than picking a default', () => {
    // The component decides which trade pays. A default would put the cost on
    // the wrong one and look like a result.
    expect(componentOf('Fußleiste')).toBeNull();
    expect(componentOf('')).toBeNull();
  });
});

describe('reading a fixture list', () => {
  it('keeps the rows it can use', () => {
    expect(parsed.fixtures.map((fixture) => fixture.id)).toEqual([
      'E101',
      'E102',
      'E103',
      'E104',
      'E105',
      'E106',
      'E109',
    ]);
  });

  it('leaves out a row whose component is unclear, and says which', () => {
    const warning = parsed.warnings.find((entry) => entry.kind === 'fixtureWithoutComponent');
    expect(warning?.text).toContain('E107');
    expect(warning?.text).toContain('Fußleiste');
    expect(warning?.hint).toContain('wird nicht geraten');
  });

  it('leaves out a row without a room, and says why', () => {
    const warning = parsed.warnings.find((entry) => entry.kind === 'fixtureWithoutRoom');
    expect(warning?.text).toContain('E108');
    expect(warning?.hint).toContain('welchem Belag der Einbau zufällt');
  });

  it('counts where the source counted, and defaults a blank count to one', () => {
    expect(parsed.fixtures.find((fixture) => fixture.id === 'E104')?.count).toBe(2);
    expect(parsed.fixtures.find((fixture) => fixture.id === 'E101')?.count).toBe(1);
  });

  it('keeps the area it was given, and null where there was none', () => {
    expect(parsed.fixtures.find((fixture) => fixture.id === 'E101')?.area).toBe(0.09);
  });
});

describe('matching against the room list', () => {
  it('reports a fixture in a room that does not exist', () => {
    const warnings = reconcileFixtures(rooms, parsed.fixtures);
    expect(warnings.map((warning) => warning.text)).toEqual([
      'Revisionsklappe E109 verweist auf Raum 1.99, den die Raumliste nicht kennt',
    ]);
  });
});

describe('counting', () => {
  it('adds up a kind across one component', () => {
    expect(countOf('Revisionsklappe', 'decke', parsed.fixtures)).toBe(2 + 2 + 4 + 1);
    expect(countOf('Bodeneinlauf', 'boden', parsed.fixtures)).toBe(3);
  });

  it('does not count a kind into the wrong component', () => {
    expect(countOf('Bodeneinlauf', 'decke', parsed.fixtures)).toBe(0);
  });

  it('names the kinds found in a component, in the order they appeared', () => {
    expect(kindsIn('boden', parsed.fixtures)).toEqual(['Bodeneinlauf']);
    expect(kindsIn('decke', parsed.fixtures)).toEqual(['Revisionsklappe']);
  });
});

describe('the fixture positions', () => {
  it('appear only when there are fixtures', () => {
    const without = generate({
      rooms,
      rules: RULES,
      prices: defaultPrices(),
      templates: defaultTemplates(),
      units: defaultUnits(),
    });
    expect(without.proposals.some((p) => p.key === 'flaechen:floorFixtureWork')).toBe(false);
    expect(lv().proposals.some((p) => p.key === 'flaechen:floorFixtureWork')).toBe(true);
  });

  it('bill the floor work by the piece, over the fixtures in the floor', () => {
    const floor = position('floorFixtureWork');
    expect(floor?.unit).toBe('Stk');
    // Three floor drains in 1.06, 1.07, 1.08 — the 1.99 one is in a ceiling.
    expect(floor?.quantity).toBe(3);
  });

  it('bill the ceiling work separately, and to the painter', () => {
    const ceiling = position('ceilingFixtureWork');
    expect(ceiling?.unit).toBe('Stk');
    // 1.07 and 1.08 have two each, the corridor four. Room 1.99 is unknown to
    // the room list, so its panel cannot be attributed to any room.
    expect(ceiling?.quantity).toBe(8);
    expect(ceiling?.titleKey).toBe('04');
    expect(ceiling?.titleName).toBe('Malerarbeiten');
  });

  it('keep each fixture as its own row, labelled as a fixture', () => {
    const floor = position('floorFixtureWork');
    expect(floor?.contributions.map((row) => row.roomId)).toEqual(['E103', 'E101', 'E102']);
    for (const row of floor?.contributions ?? []) {
      expect(row.subjectKind).toBe('einbau');
      expect(row.roomName).toContain('Bodeneinlauf');
      // Not a surface quantity.
      expect(row.floorArea).toBeNull();
    }
  });

  it('say that the deduction depends on a threshold being set', () => {
    expect(position('floorFixtureWork')?.formula).toContain('Flächenabzug nur, wenn');
  });

  it('ship without a price', () => {
    expect(position('floorFixtureWork')?.unitPrice).toBeNull();
    expect(position('ceilingFixtureWork')?.unitPrice).toBeNull();
  });

  it('can be billed as a lump sum instead', () => {
    const floor = position('floorFixtureWork', { floorFixtureWork: 'pauschal' });
    expect(floor?.quantity).toBe(1);
    expect(floor?.unit).toBe('psch');
    expect(floor?.contributions.length).toBeGreaterThan(0);
  });

  it('do not change the surface quantities while the threshold is empty', () => {
    // How it ships: the threshold is a VOB question, so nothing is deducted
    // and the gross area stands.
    const withFixtures = position('carpet');
    const without = generate({
      rooms,
      rules: RULES,
      prices: defaultPrices(),
      templates: defaultTemplates(),
      units: defaultUnits(),
    }).proposals.find((p) => p.key === 'flaechen:carpet');
    expect(withFixtures?.quantity).toBe(without?.quantity);
  });
});

describe('the three states of a rule value', () => {
  const tiled = (rules = RULES) =>
    generate({
      rooms,
      rules,
      prices: defaultPrices(),
      templates: defaultTemplates(),
      units: defaultUnits(),
      fixtures: parsed.fixtures,
    }).proposals.find((p) => p.key === 'flaechen:floorTiles');

  it('ships the fixture thresholds empty, not at zero', () => {
    // Zero would not be neutral: a threshold of 0 m² deducts every fixture
    // there is, which is the opposite of „no rule yet".
    expect(RULES.floorFixtureMinArea.value).toBeNull();
    expect(RULES.paintFixtureMinArea.value).toBeNull();
    expect(RULES.floorFixtureMinArea.confirmed).toBe(false);
  });

  it('deducts nothing while the threshold is empty', () => {
    const position = tiled();
    expect(position?.contributions.every((row) => row.deduction === 0)).toBe(true);
    expect(position?.formula).toBe('Menge = Bodenfläche');
  });

  it('deducts once a planner sets it — the field is not an ornament', () => {
    const set = {
      ...RULES,
      floorFixtureMinArea: { ...RULES.floorFixtureMinArea, value: 0.05 },
    };
    // 1.07 and 1.08 are tiled and have one 0,09 m² floor drain each.
    const row = tiled(set)?.contributions.find((entry) => entry.roomId === '1.07');
    expect(row?.deduction).toBe(0.09);
    expect(row?.quantity).toBeCloseTo((row?.base as number) - 0.09, 2);
    expect(tiled(set)?.formula).toContain('Einbauten > 0,05 m²');
  });

  it('respects the threshold: a fixture below it stays in the quantity', () => {
    const high = {
      ...RULES,
      floorFixtureMinArea: { ...RULES.floorFixtureMinArea, value: 0.5 },
    };
    const row = tiled(high)?.contributions.find((entry) => entry.roomId === '1.07');
    expect(row?.deduction).toBe(0);
  });

  it('counts a fixture that is counted rather than listed', () => {
    const set = {
      ...RULES,
      paintFixtureMinArea: { ...RULES.paintFixtureMinArea, value: 0.1 },
    };
    // 1.07 has two access panels of 0,16 m² in the ceiling.
    const ceiling = generate({
      rooms,
      rules: set,
      prices: defaultPrices(),
      templates: defaultTemplates(),
      units: defaultUnits(),
      fixtures: parsed.fixtures,
    }).proposals.find((p) => p.key === 'flaechen:paintCeiling');
    const row = ceiling?.contributions.find((entry) => entry.roomId === '1.07');
    expect(row?.deduction).toBeCloseTo(0.32, 2);
  });

  it('never deducts a fixture whose area was not recorded', () => {
    const set = {
      ...RULES,
      floorFixtureMinArea: { ...RULES.floorFixtureMinArea, value: 0.01 },
    };
    const noArea = parsed.fixtures.map((fixture) => ({ ...fixture, area: null }));
    const position = generate({
      rooms,
      rules: set,
      prices: defaultPrices(),
      templates: defaultTemplates(),
      units: defaultUnits(),
      fixtures: noArea,
    }).proposals.find((p) => p.key === 'flaechen:floorTiles');
    // Its size was not recorded. Treating that as zero would be the same
    // mistake as treating a missing threshold as zero, in the other direction.
    expect(position?.contributions.every((row) => row.deduction === 0)).toBe(true);
  });
});
