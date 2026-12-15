import { round2 } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { DEMO_MAPPING, demoTableV1 } from './demo.js';
import { generate } from './generate.js';
import { parseRooms } from './rooms.js';
import { defaultRules } from './rules.js';
import { defaultPrices, defaultTemplates } from './templates.js';

/**
 * Golden tests for the demo room list. These pin the numbers a planner would
 * check by hand — if a rule or a formula changes, the diff here has to be
 * explained, not accepted.
 */

const { rooms } = parseRooms(demoTableV1, DEMO_MAPPING);
const result = generate({
  rooms,
  rules: defaultRules(),
  prices: defaultPrices(),
  templates: defaultTemplates(),
});

function proposal(key: string) {
  const found = result.proposals.find((p) => p.key === `flaechen:${key}`);
  if (!found) throw new Error(`no proposal ${key}`);
  return found;
}

describe('generate', () => {
  it('produces one position per finish, in LV order', () => {
    expect(result.proposals.map((p) => `${p.titleKey}.${p.positionNumber} ${p.key}`)).toEqual([
      '01.0010 flaechen:screed',
      '01.0020 flaechen:screedSealed',
      '02.0010 flaechen:plasterWall',
      '02.0020 flaechen:plasterCeiling',
      '03.0010 flaechen:floorTiles',
      '03.0020 flaechen:wallTiles',
      '03.0030 flaechen:tileSkirting',
      '04.0010 flaechen:paintWall',
      '04.0020 flaechen:paintCeiling',
      '05.0010 flaechen:carpet',
      '05.0020 flaechen:linoleum',
      '05.0040 flaechen:woodSkirting',
    ]);
  });

  it('leaves out a finish no room uses', () => {
    // No room in v1 has Kautschuk, so position 05.0030 must not exist.
    expect(result.proposals.some((p) => p.key === 'flaechen:rubber')).toBe(false);
  });

  it('only lists the titles it actually filled', () => {
    expect(result.titles.map((t) => t.key)).toEqual(['01', '02', '03', '04', '05']);
  });

  it('deducts only openings above the threshold (wall paint)', () => {
    // Room 0.03: perimeter 18,80 × height 2,75 = 51,70 m².
    // Openings: one door 2,15 (below 2,50 → stays) and two windows 3,41 (deducted).
    const room = proposal('paintWall').contributions.find((c) => c.roomId === '0.03');
    expect(room).toMatchObject({ base: 51.7, deduction: 6.82, quantity: 44.88 });
  });

  it('plasters up to the raw ceiling behind a suspended ceiling', () => {
    // Same room, but plaster adds the 0,30 m allowance: 18,80 × 3,05 = 57,34 m².
    const room = proposal('plasterWall').contributions.find((c) => c.roomId === '0.03');
    expect(room).toMatchObject({ effectiveHeight: 3.05, base: 57.34, quantity: 50.52 });
  });

  it('measures wall tiles to the rule height, not the room height', () => {
    // Room 0.07, perimeter 11,00 × 2,00 m = 22,00 m²; the 0,48 window is above
    // the 0,10 threshold and is deducted, the 2,15 door as well.
    const room = proposal('wallTiles').contributions.find((c) => c.roomId === '0.07');
    expect(room).toMatchObject({ effectiveHeight: 2, base: 22, deduction: 2.63, quantity: 19.37 });
  });

  it('deducts one door width per door from skirtings', () => {
    // Room 0.10 Flur: perimeter 42,80 m, eight doors × 1,01 m.
    const room = proposal('woodSkirting').contributions.find((c) => c.roomId === '0.10');
    expect(room).toMatchObject({ base: 42.8, deduction: 8.08, quantity: 34.72 });
  });

  it('skips rooms without a clear height and says which', () => {
    const skipped = proposal('paintWall').skipped;
    expect(skipped).toEqual(['0.T1 Treppenhaus (Lichte Höhe fehlt)']);
  });

  it('keeps the position quantity equal to the sum of its rooms', () => {
    for (const p of result.proposals) {
      const sum = round2(p.contributions.reduce((s, c) => s + c.quantity, 0));
      expect(sum).toBe(p.quantity);
    }
  });

  it('measures screed over every room with a floor area', () => {
    const screed = proposal('screed');
    expect(screed.contributions).toHaveLength(rooms.length);
    const allFloors = round2(rooms.reduce((s, r) => s + (r.floorArea ?? 0), 0));
    expect(screed.quantity).toBe(allFloors);
  });

  it('fills the placeholders with rooms, storeys and the threshold used', () => {
    const text = proposal('plasterWall').longText;
    expect(text).toContain('Öffnungen über 2,50 m² werden abgezogen');
    expect(text).toContain('Räume: 0.01');
    expect(text).not.toContain('{');

    expect(proposal('screed').longText).toContain('Geschosse: EG, 1. OG, 2. OG');
  });

  it('carries a calculation path on every position', () => {
    for (const p of result.proposals) {
      expect(p.formula).not.toBe('');
    }
  });

  it('leaves an unknown price as null instead of zero', () => {
    // Kautschuk has no price; it appears only in the v2 list, so check the set.
    expect(defaultPrices().rubber).toBeNull();
  });

  it('warns about positions without a unit price', () => {
    const withoutPrices = generate({
      rooms,
      rules: defaultRules(),
      prices: { ...defaultPrices(), carpet: null },
      templates: defaultTemplates(),
    });
    expect(withoutPrices.warnings.some((w) => w.kind === 'price')).toBe(true);
  });

  it('is deterministic', () => {
    const again = generate({
      rooms,
      rules: defaultRules(),
      prices: defaultPrices(),
      templates: defaultTemplates(),
    });
    expect(again).toEqual(result);
  });

  it('matches the stored golden LV', () => {
    expect(
      result.proposals.map((p) => ({
        oz: `1.${p.titleKey}.${p.positionNumber}`,
        shortText: p.shortText,
        quantity: p.quantity,
        unit: p.unit,
        unitPrice: p.unitPrice,
        rooms: p.contributions.length,
      })),
    ).toMatchSnapshot();
  });

  it('with the Gewerk as a property proposes only its positions, its titles numbered from 01 (NE4)', () => {
    const floors = generate({
      rooms,
      rules: defaultRules(),
      prices: defaultPrices(),
      templates: defaultTemplates(),
      trades: ['floorCovering'],
    });
    expect(floors.proposals.map((p) => `${p.titleKey}.${p.positionNumber} ${p.key}`)).toEqual([
      '01.0010 flaechen:carpet',
      '01.0020 flaechen:linoleum',
      '01.0040 flaechen:woodSkirting',
    ]);
    expect(floors.titles).toEqual([{ key: '01', name: 'Bodenbelagsarbeiten' }]);
    // The same quantities as without the property: it chooses, it never calculates otherwise.
    for (const p of floors.proposals) expect(p.quantity).toBe(proposal(p.key.slice('flaechen:'.length)).quantity);
    // A Gewerk the rooms give nothing for gives nothing.
    expect(generate({ rooms, rules: defaultRules(), prices: defaultPrices(), templates: defaultTemplates(), trades: [] }).proposals).toEqual([]);
  });
});
