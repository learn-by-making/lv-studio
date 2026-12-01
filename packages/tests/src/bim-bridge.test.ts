import { DEMO_IFC, DEMO_IFC_FILE, extractRoomData, mapSpacesToRooms } from '@lv-studio/bim';
import { generateInto } from '@lv-studio/core';
import {
  DEMO_MAPPING,
  defaultPrices,
  defaultRules,
  defaultTemplates,
  demoTableV1,
  generate,
  generateRelations,
  parseRooms,
  relationKey,
} from '@lv-studio/flaechen';
import { exportGaeb } from '@lv-studio/gaeb';
import { quantityOf, round2 } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';

/**
 * The BIM bridge: a model goes through the same generator, rules and export as
 * a spreadsheet does.
 *
 * This is the test that keeps the two sources from drifting apart. If someone
 * ever adds a special case for IFC rooms in the generator, the shape assertions
 * below are what should fail.
 */

const settings = {
  rules: defaultRules(),
  prices: defaultPrices(),
  templates: defaultTemplates(),
};

const fromModel = mapSpacesToRooms(extractRoomData(DEMO_IFC, DEMO_IFC_FILE));
const fromSheet = parseRooms(demoTableV1, DEMO_MAPPING);

describe('IFC rooms and spreadsheet rooms are the same thing', () => {
  it('have identical field sets', () => {
    const modelKeys = Object.keys(fromModel.rooms[0] ?? {}).sort();
    const sheetKeys = Object.keys(fromSheet.rooms[0] ?? {}).sort();
    expect(modelKeys).toEqual(sheetKeys);
  });

  it('go through the generator without a BIM-specific branch', () => {
    const result = generate({ rooms: fromModel.rooms, ...settings });
    expect(result.proposals.length).toBeGreaterThan(0);
    // Same module key, so core merges them exactly as it merges Excel-sourced ones.
    expect(result.proposals.every((p) => p.key.startsWith('flaechen:'))).toBe(true);
  });
});

describe('IFC → LV → GAEB', () => {
  const result = generate({ rooms: fromModel.rooms, ...settings });
  const lv = generateInto(result, { moduleKey: 'flaechen' });

  it('measures the rooms the model could describe', () => {
    // Foyer 48,60 m² declared + Büro 18,40 m² declared + Lager 12,00 m² from
    // its own outline. Technik has neither and is skipped.
    const screed = lv.positions.find((p) => p.key === 'flaechen:screed');
    expect(screed?.contributions.map((c) => c.roomId)).toEqual(['0.01', '0.02', '0.03']);
    expect(quantityOf(screed!)).toBe(79);
  });

  it('does not let a footprint quietly pass for a declared quantity', () => {
    // The number is real and the LV uses it. What it must not do is look like
    // something the author declared, so the provenance names its source.
    expect(fromModel.provenance['0.03']?.[0]).toEqual({
      field: 'floorArea',
      from: 'Geometrie.Fläche',
    });
    expect(fromModel.provenance['0.01']?.[0]).toEqual({
      field: 'floorArea',
      from: 'Qto_SpaceBaseQuantities.NetFloorArea',
    });
  });

  it('derives relation positions from the rooms a boundary connects', () => {
    // Two boundaries per internal door are what makes this possible: the model
    // says T-01 is between 0.01 and 0.02, so the transition profile between
    // two different floor finishes has a length and a place.
    const between = fromModel.openings.find((opening) => opening.id === 'T-01');
    expect(between?.rooms).toEqual(['0.01', '0.02']);

    const proposals = generateRelations({
      rooms: fromModel.rooms,
      openings: fromModel.openings,
      rules: settings.rules,
      prices: settings.prices,
      templates: settings.templates,
      units: {},
    });

    const profile = proposals.find((proposal) => proposal.key === relationKey('transitionProfile'));
    // Foyer is tiled, Büro is carpeted: one door, one profile, 1,10 m wide.
    expect(profile?.contributions.map((entry) => entry.roomId)).toEqual(['T-01']);
    expect(profile?.quantity).toBe(1.1);
    // The breakdown names both rooms, so the door can be found in the model.
    expect(profile?.contributions[0]?.roomName).toBe('Foyer · 0.01 → 0.02');
  });

  it('does not invent a relation for an opening with one room', () => {
    const outside = fromModel.openings.find((opening) => opening.id === 'F-01');
    expect(outside?.rooms).toEqual(['0.01']);

    const proposals = generateRelations({
      rooms: fromModel.rooms,
      openings: fromModel.openings.filter((opening) => opening.kind === 'window'),
      rules: settings.rules,
      prices: settings.prices,
      templates: settings.templates,
      units: {},
    });
    expect(
      proposals.find((proposal) => proposal.key === relationKey('transitionProfile')),
    ).toBeUndefined();
  });

  it('deducts the openings it read from the space boundaries', () => {
    // Foyer: perimeter 29,80 × height 3,00 = 89,40 m²; two windows of 3,40 m²
    // are above the 2,50 m² threshold, the 2,31 m² door is not.
    const paint = lv.positions.find((p) => p.key === 'flaechen:paintWall');
    const foyer = paint?.contributions.find((c) => c.roomId === '0.01');
    expect(foyer).toMatchObject({ base: 89.4, deduction: 6.8, quantity: 82.6 });
  });

  it('plasters to the raw ceiling where the model says suspended ceiling', () => {
    const plaster = lv.positions.find((p) => p.key === 'flaechen:plasterWall');
    const foyer = plaster?.contributions.find((c) => c.roomId === '0.01');
    expect(foyer?.effectiveHeight).toBe(3.3);
  });

  it('skips the room the model could not describe, and says which', () => {
    const paint = lv.positions.find((p) => p.key === 'flaechen:paintWall');
    expect(paint?.skipped).toEqual([]);
    // Technik has nothing at all: no quantities, no outline, no finishes.
    const screed = lv.positions.find((p) => p.key === 'flaechen:screed');
    expect(screed?.skipped).toEqual(['0.04 Technik (Bodenfläche fehlt)']);
  });

  it('keeps every quantity traceable to a room and a calculation path', () => {
    for (const position of lv.positions) {
      expect(position.formula).not.toBe('');
      expect(round2(position.contributions.reduce((s, c) => s + c.quantity, 0))).toBe(
        quantityOf(position),
      );
    }
  });

  it('exports as GAEB like any other LV', () => {
    const out = exportGaeb(lv.positions, lv.titles, {
      projectName: 'Beispielgebäude',
      phase: '83',
      version: '3.3',
    });
    expect(out.positionCount).toBe(lv.positions.length);
    expect(out.xml).toContain('<DP>83</DP>');
  });

  it('carries the model warnings forward for the planner', () => {
    expect(fromModel.warnings.map((w) => w.kind)).toContain('quantities');
    expect(fromModel.warnings.map((w) => w.kind)).toContain('footprint');
    expect(fromModel.warnings.some((w) => w.text.includes('0.04 Technik'))).toBe(true);
  });
});
