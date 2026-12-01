import {
  type ComponentCatalogue,
  catalogueGaps,
  matchDesignations,
  matchReport,
  readDocument,
  requirementText,
  toRequirement,
} from '@lv-studio/bauteilvorgaben';
import { extractRoomData, mapSpacesToRooms } from '@lv-studio/bim';
import { runChecks } from '@lv-studio/check';
import {
  applyRuleSet,
  parseRuleSet,
  quantityBreakdownCsv,
  RULESET_MARKER,
  ruleSetSummary,
} from '@lv-studio/core';
import {
  defaultRules,
  parseDoors,
  parseFixtures,
  reconcileDoors,
  reconcileFixtures,
} from '@lv-studio/flaechen';
import { exportGaeb, importGaeb } from '@lv-studio/gaeb';
import { demoDoorList, detectList, generateFromList } from '@lv-studio/list-lv';
import { quantityOf, round2, subjectOf } from '@lv-studio/lv-model';
import {
  confirmFactors,
  type DerivedColumn,
  factorsSummary,
  generateQuantityFan,
  guessColumns,
  mappingFrom,
  proposeFactors,
  setFactor,
} from '@lv-studio/mengenfaecher';
import { describe, expect, it } from 'vitest';
import {
  DOOR_MAPPING,
  DOOR_MAPPING_MM,
  FIXTURE_MAPPING,
  importRooms,
  lvFrom,
  position,
  row,
  tableOf,
  textOf,
} from './demo-helpers.js';

/**
 * The Kita Sonnenhof lists beside the room book: door list, fixture list,
 * office rule set, wall list for the Mengenfächer, requirements document for
 * the Bauteilvorgaben, and the small IFC excerpt.
 *
 * Hand calculations are written next to each assertion. Door widths of
 * 0,885 m and 1,135 m are rounded per door to 0,89 m and 1,14 m in a relation
 * row (quantities are carried at cm precision), which the sums below include.
 */

const rooms = importRooms('Raumliste_Sonnenhof.csv').rooms;
const doors = parseDoors(tableOf('Tuerliste_Sonnenhof_EG.csv'), DOOR_MAPPING);
const fixtures = parseFixtures(tableOf('Einbauten_Sonnenhof_EG.csv'), FIXTURE_MAPPING);

describe('Tuerliste_Sonnenhof_EG.csv — doors between two rooms, some with one side unknown', () => {
  it('reads all 52 doors and keeps the duplicate number with a suffix', () => {
    expect(doors.openings).toHaveLength(52);
    expect(doors.warnings.map((warning) => warning.text)).toEqual([
      'Türnummer T0.18 kommt mehrfach vor',
    ]);
    expect(doors.openings.find((door) => door.id === 'T0.18-19')?.rooms).toEqual(['0.10', '0.T1']);
  });

  it('keeps a missing other side as one room — never invents an outside wall', () => {
    const garden = doors.openings.find((door) => door.id === 'T0.27');
    expect(garden?.rooms).toEqual(['0.21']);
    expect(doors.openings.filter((door) => door.rooms.length === 1)).toHaveLength(7);
  });

  it('keeps a missing width missing, and the area with it', () => {
    const noWidth = doors.openings.find((door) => door.id === 'T0.54');
    expect(noWidth).toMatchObject({ width: null, area: null, rooms: ['0.51', '0.53'] });
  });

  it('reports the contradictions with the room book, and resolves none', () => {
    expect(reconcileDoors(rooms, doors.openings).map((warning) => warning.text)).toEqual([
      'Tür T0.92 verweist auf Raum 0.99, den die Raumliste nicht kennt',
      'Raum 0.10: Raumbuch nennt 7 Tür(en), Türliste 8',
      // One coverage line for the storeys the list does not reach — not 73 warnings.
      '73 Raum/Räume mit Türen im Raumbuch kommen in der Türliste nicht vor',
    ]);
  });
});

describe('door effects on the LV', () => {
  const { lv: plain } = lvFrom(rooms);
  const { lv: withDoors } = lvFrom(rooms, { openings: doors.openings });

  it('measured beats flat: Mehrzweckraum 0.15 skirting with the real widths', () => {
    // U = 2 × (12,00 + 8,50) = 41,00 m. Flat: 4 doors × 1,01 = 36,96 m.
    expect(row(position(plain.positions, 'woodSkirting'), '0.15').quantity).toBe(36.96);
    // Door list: 1,135 + 1,26 + 1,26 + 0,885 = 4,54 m → 36,46 m.
    expect(row(position(withDoors.positions, 'woodSkirting'), '0.15')).toMatchObject({
      deduction: 4.54,
      quantity: 36.46,
    });
  });

  it('a listed door without a width falls back to the flat value, and says so in the formula', () => {
    // Ruheraum 0.53: U 18,00 m, its only door T0.54 has no width → 1,01 m flat.
    expect(row(position(withDoors.positions, 'woodSkirting'), '0.53').quantity).toBe(16.99);
    expect(position(withDoors.positions, 'woodSkirting').formula).toBe(
      'Sockellänge = Umfang − lichte Türbreite je Tür (ohne Breite: 1,01 m je Tür)',
    );
  });

  it('derives 22 transition profiles where the floor finish changes, 20,67 m', () => {
    // 11 doorways off the hall and corridor + 3 per group × 4 groups − T0.54 (no width).
    const profile = position(withDoors.positions, 'transitionProfile');
    expect(profile.contributions).toHaveLength(22);
    expect(quantityOf(profile)).toBe(20.67);
    expect(profile.skipped).toEqual(['T0.54 (0.51 → 0.53): Breite fehlt']);
    // A row is about a door, and says so.
    expect(subjectOf(profile)).toBe('tuer');
    // One-sided doors and the door into the unknown room 0.99 yield nothing.
    const ids = profile.contributions.map((entry) => entry.roomId);
    expect(ids).not.toContain('T0.27');
    expect(ids).not.toContain('T0.92');
  });

  it('works to the frames of the carpet rooms only: 5 doors, 4,45 m', () => {
    // Büros 0.04, 0.05 and Ruheräume 0.23, 0.33, 0.43: 5 × 0,885 → 5 × 0,89 m.
    const frames = position(withDoors.positions, 'frameWork');
    expect(frames.contributions.map((entry) => entry.roomId)).toEqual([
      'T0.04',
      'T0.05',
      'T0.24',
      'T0.34',
      'T0.44',
    ]);
    expect(quantityOf(frames)).toBe(4.45);
    expect(frames.skipped).toEqual(['T0.54 (0.51 → 0.53) in 0.53: Breite fehlt']);
  });

  it('leaves the area positions of the room book alone', () => {
    for (const key of ['screed', 'paintWall', 'plasterWall', 'linoleum', 'wallTiles']) {
      expect(quantityOf(position(withDoors.positions, key))).toBe(
        quantityOf(position(plain.positions, key)),
      );
    }
  });

  it('labels door rows as doors in the breakdown CSV', () => {
    const csv = quantityBreakdownCsv(withDoors.positions);
    const profileRows = csv
      .split('\r\n')
      .filter((line) => line.startsWith('1.05.0060;') && !line.includes('Summe'));
    expect(profileRows).toHaveLength(22);
    expect(profileRows.every((line) => line.split(';')[3] === 'Tür')).toBe(true);
  });

  it('survives GAEB X83 and back with the relation positions', () => {
    const exported = exportGaeb(withDoors.positions, withDoors.titles, {
      projectName: 'Kita Sonnenhof',
      phase: '83',
      version: '3.3',
    });
    const back = importGaeb(exported.xml, 'Kita.X83');
    expect(back.positions.map((entry) => entry.oz)).toEqual(
      withDoors.positions.map((entry) => entry.oz),
    );
    expect(back.positions.find((entry) => entry.oz === '1.05.0060')?.source.quantity).toBe(20.67);
  });
});

describe('Tuerliste_Sonnenhof_EG_mm.csv — the same doors in millimetres', () => {
  const mm = parseDoors(tableOf('Tuerliste_Sonnenhof_EG_mm.csv'), DOOR_MAPPING_MM);
  const { lv: wrong } = lvFrom(rooms, { openings: mm.openings });

  it('reads the unit from the heading: „Breite [mm]" 885 is 0,885 m, and says so', () => {
    expect(mm.openings.find((door) => door.id === 'T0.03')?.width).toBe(0.885);
    expect(mm.warnings.filter((warning) => warning.kind === 'doorUnit').map((w) => w.text)).toEqual(
      [
        'Breite in mm laut Spaltenkopf „Breite [mm]“ — in m umgerechnet',
        'Höhe in mm laut Spaltenkopf „Höhe [mm]“ — in m umgerechnet',
      ],
    );
  });

  // Fixed (was a bug): `parseDoors()` ignored the unit in the heading, so
  // Mehrzweckraum 0.15 got a skirting of 41,00 − 4.540 = −4.499 m.
  it('never produces a negative skirting length from a door list in mm', () => {
    expect(row(position(wrong.positions, 'woodSkirting'), '0.15').quantity).toBeGreaterThan(0);
  });

  it('gives the same skirting as the list in metres: 0.15 is 41,00 − 4,54 = 36,46 m', () => {
    const skirting = position(wrong.positions, 'woodSkirting');
    expect(row(skirting, '0.15').quantity).toBe(36.46);
    const metres = position(
      lvFrom(rooms, { openings: doors.openings }).lv.positions,
      'woodSkirting',
    );
    expect(quantityOf(skirting)).toBe(quantityOf(metres));
    expect(
      runChecks({ positions: wrong.positions }).findings.some(
        (finding) => finding.at.roomId === '0.15' && finding.at.oz === '1.05.0040',
      ),
    ).toBe(false);
  });
});

describe('Einbauten_Sonnenhof_EG.csv — fixtures per room and component', () => {
  it('keeps 11 fixtures and leaves out two rows, each with its reason', () => {
    expect(fixtures.fixtures).toHaveLength(11);
    expect(fixtures.warnings.map((warning) => warning.text)).toEqual([
      'Heizkörpernische E10 in Raum 0.21: Bauteil „Brüstung" nicht erkannt',
      'Bodeneinlauf E11 ohne Raum',
    ]);
    expect(reconcileFixtures(rooms, fixtures.fixtures).map((warning) => warning.text)).toEqual([
      'Revisionsklappe E12 verweist auf Raum 0.99, den die Raumliste nicht kennt',
    ]);
  });

  it('reads „Unterdecke" as ceiling and „Fußboden" as floor; an empty count is one', () => {
    expect(fixtures.fixtures.find((entry) => entry.id === 'E08')?.component).toBe('decke');
    expect(fixtures.fixtures.find((entry) => entry.id === 'E13')).toMatchObject({
      component: 'boden',
      count: 1,
    });
  });

  it('counts 8 floor fixtures and 4 ceiling fixtures in known rooms', () => {
    // Floor: E01–E04 (4) + E05 (1) + E06 (2) + E13 (1) = 8. Ceiling: E07 (3) + E08 (1) = 4.
    // E09 sits in a wall (no relation position for walls), E12 in a room nobody knows.
    const { lv: withFixtures } = lvFrom(rooms, { fixtures: fixtures.fixtures });
    expect(quantityOf(position(withFixtures.positions, 'floorFixtureWork'))).toBe(8);
    expect(position(withFixtures.positions, 'floorFixtureWork').contributions).toHaveLength(7);
    expect(quantityOf(position(withFixtures.positions, 'ceilingFixtureWork'))).toBe(4);
    expect(subjectOf(position(withFixtures.positions, 'floorFixtureWork'))).toBe('einbau');
  });

  it('deducts nothing from the floor while the threshold is empty, as shipped', () => {
    const { lv: withFixtures } = lvFrom(rooms, { fixtures: fixtures.fixtures });
    // Küche 0.11: 6,20 × 4,80 = 29,76 m², the 0,36 m² drain channel stays in.
    expect(row(position(withFixtures.positions, 'floorTiles'), '0.11').quantity).toBe(29.76);
    expect(position(withFixtures.positions, 'floorTiles').formula).toBe('Menge = Bodenfläche');
  });
});

describe('Regelsatz_Sonnenhof_Buero.json — an office rule set', () => {
  const file = parseRuleSet(textOf('Regelsatz_Sonnenhof_Buero.json'));
  const { rules, report } = applyRuleSet(defaultRules(), file);

  it('is recognised by its marker and carries numbers and citations only', () => {
    expect(file.meta.marker).toBe(RULESET_MARKER);
    const allowed = [
      'key',
      'value',
      'unit',
      'source',
      'reference',
      'clause',
      'edition',
      'confirmed',
    ];
    const raw = JSON.parse(textOf('Regelsatz_Sonnenhof_Buero.json')) as {
      entries: Record<string, unknown>[];
    };
    for (const entry of raw.entries) {
      for (const key of Object.keys(entry)) expect(allowed).toContain(key);
    }
  });

  it('applies four values, refuses the one with another unit, names the unknown', () => {
    expect(report.applied.map((entry) => entry.key)).toEqual([
      'plasterMinOpening',
      'tileHeight',
      'floorFixtureMinArea',
      'skirtingFrameAllowance',
    ]);
    expect(report.unitMismatch).toEqual([
      { key: 'paintMinOpening', ours: 'm² je Öffnung', theirs: 'm' },
    ]);
    expect(report.unknown).toEqual(['wallpaperMinOpening']);
    expect(report.missing).toHaveLength(9);
    expect(ruleSetSummary(report)).toBe(
      '4 Werte übernommen · 1 wegen anderer Einheit nicht übernommen · 1 unbekannt · 9 nicht enthalten',
    );
  });

  it('confirmation does not travel, an empty value stays empty, a refused one keeps ours', () => {
    expect(rules.tileHeight).toMatchObject({ value: 2.2, source: 'eigene', confirmed: false });
    expect(rules.plasterMinOpening.confirmed).toBe(false);
    expect(rules.skirtingFrameAllowance.value).toBeNull();
    expect(rules.paintMinOpening).toMatchObject({ value: 2.5, source: 'vorbelegt' });
  });

  it('changes the quantities it should: tiles to 2,20 m in Waschraum 0.25', () => {
    // 15,60 × 2,20 = 34,32 − 4,51 = 29,81 m² (was 26,69 at 2,00 m).
    const { lv: office } = lvFrom(rooms, { rules });
    expect(row(position(office.positions, 'wallTiles'), '0.25').quantity).toBe(29.81);
    expect(position(office.positions, 'wallTiles').formula).toBe(
      'Fliesenfläche = Umfang × 2,20 m − Öffnungen > 0,10 m²',
    );
  });

  it('with a floor-fixture threshold of 0,10 m² the 0,36 m² channel in the kitchen is deducted', () => {
    // 29,76 − 0,36 = 29,40 m²; the 0,04 m² drains and the 0,09 m² floor box stay in.
    const { lv: office } = lvFrom(rooms, { rules, fixtures: fixtures.fixtures });
    expect(row(position(office.positions, 'floorTiles'), '0.11')).toMatchObject({
      deduction: 0.36,
      quantity: 29.4,
    });
    expect(row(position(office.positions, 'floorTiles'), '0.12').deduction).toBe(0);
    expect(row(position(office.positions, 'rubber'), '0.15').deduction).toBe(0);
    expect(position(office.positions, 'floorTiles').formula).toBe(
      'Menge = Bodenfläche − Einbauten > 0,10 m²',
    );
  });
});

/* ------------------------------------------------------------------------ *
 * Mengenfächer: one wall row, several billable quantities.
 * ------------------------------------------------------------------------ */

describe('Wandliste_Sonnenhof_Rohbau.csv — Mengenfächer', () => {
  const walls = tableOf('Wandliste_Sonnenhof_Rohbau.csv');
  const guesses = guessColumns(walls);
  const mapping = mappingFrom(guesses);
  const factors = proposeFactors(walls.rows.map((cells) => cells[1] ?? ''));
  const withFaces = {
    ...mapping,
    quantities: mapping.quantities.map((quantity) =>
      quantity.column === 'Schalung m²'
        ? { ...quantity, parts: ['Schalqualität innen', 'Schalqualität außen'] }
        : quantity,
    ),
  };
  const volume = (table: typeof factors): DerivedColumn => ({
    label: 'Wandvolumen',
    unit: 'm³',
    from: 'Wandfläche m²',
    by: 'Bezeichnung',
    factors: table,
    factorLabel: 'Dicke',
    factorUnit: 'm',
  });
  const result = generateQuantityFan(walls, { mapping: withFaces, derived: [volume(factors)] });
  const byShort = (text: string) => {
    const found = result.proposals.find((proposal) => proposal.shortText === text);
    if (!found) throw new Error(`fehlt: ${text}`);
    return found;
  };

  it('reads the units out of the headings and takes „Bauteil" as the identity', () => {
    expect(mapping.id).toBe('Bauteil');
    expect(mapping.quantities.map((quantity) => [quantity.column, quantity.unit])).toEqual([
      ['Wandfläche m²', 'm²'],
      ['Schalung m²', 'm²'],
      ['Anschluss oben m', 'm'],
    ]);
    // „Schalqualität" ends in a t and is not a unit.
    expect(guesses.find((guess) => guess.column === 'Schalqualität innen')?.unit).toBeNull();
  });

  it('proposes seven factors for 22 walls — one per designation, with what was read', () => {
    expect(factors.map((entry) => [entry.value, entry.count, entry.factor.value])).toEqual([
      ['KS-Wand 17,5', 6, 0.175],
      ['STB-Wand 25', 4, 0.25],
      ['STB-Wand 30', 4, 0.3],
      ['Attika', 2, null],
      ['KS-Wand 24', 2, 0.24],
      ['Leichtbauwand Typ 3', 2, 0.03],
      ['STB-Wand d=20 cm', 2, 0.2],
    ]);
    expect(factors.find((entry) => entry.value === 'KS-Wand 17,5')?.reading).toBe(
      '„17,5“ ohne Einheit, als 17,5 cm gelesen',
    );
    expect(factors.find((entry) => entry.value === 'STB-Wand d=20 cm')?.reading).toBe('d = 20 cm');
    expect(
      factors.every((entry) => entry.factor.source === 'vorbelegt' && !entry.factor.confirmed),
    ).toBe(true);
    expect(factorsSummary(factors)).toBe(
      '7 Bezeichnung(en) · 6 zu bestätigen · 1 ohne Wert (2 Zeilen bleiben offen)',
    );
  });

  it('derives the volume per designation: STB-Wand 30 = 176,80 m² × 0,30 = 53,04 m³', () => {
    expect(byShort('Wandvolumen, STB-Wand 30').quantity).toBe(53.04);
    // 28,60 + 23,40 + 15,60 + 12,48 = 80,08 m² × 0,25 = 20,02 m³.
    expect(byShort('Wandvolumen, STB-Wand 25').quantity).toBe(20.02);
    // 16,80 + 8,40 = 25,20 m² × 0,20 = 5,04 m³.
    expect(byShort('Wandvolumen, STB-Wand d=20 cm').quantity).toBe(5.04);
    // 2 × 25,20 × 0,24 = 2 × 6,048 → per row 6,05 → 12,10 m³ (cm precision per row).
    expect(byShort('Wandvolumen, KS-Wand 24').quantity).toBe(12.1);
  });

  it('no factor, no quantity: the Attika rows stay open and are named', () => {
    expect(result.proposals.some((proposal) => proposal.shortText.includes('Attika'))).toBe(false);
    expect(byShort('Wandvolumen, STB-Wand 30').skipped).toEqual([
      'W-O04 (Wandfläche fehlt)',
      'W-D01 (Dicke für „Attika“ fehlt)',
      'W-D02 (Dicke für „Attika“ fehlt)',
    ]);
    expect(result.warnings.map((warning) => warning.text)).toContain(
      'Wandvolumen: 1 Bezeichnung(en) ohne Dicke',
    );
  });

  it('Grenze: „Leichtbauwand Typ 3" is read as 3 cm — shown, unconfirmed, for the planner to correct', () => {
    expect(factors.find((entry) => entry.value === 'Leichtbauwand Typ 3')?.reading).toBe(
      '„3“ ohne Einheit, als 3 cm gelesen',
    );
    expect(byShort('Wandvolumen, Leichtbauwand Typ 3').quantity).toBe(0.3);
    // The planner enters 12,5 cm: 10,08 × 0,125 = 1,26 m³, and the value is now theirs.
    const corrected = confirmFactors(setFactor(factors, 'Leichtbauwand Typ 3', 0.125));
    expect(corrected.find((entry) => entry.value === 'Leichtbauwand Typ 3')?.factor).toMatchObject({
      value: 0.125,
      source: 'planer',
      confirmed: true,
    });
    expect(corrected.find((entry) => entry.value === 'Attika')?.factor.confirmed).toBe(false);
    const again = generateQuantityFan(walls, { mapping: withFaces, derived: [volume(corrected)] });
    expect(
      again.proposals.find((proposal) => proposal.shortText === 'Wandvolumen, Leichtbauwand Typ 3')
        ?.quantity,
    ).toBe(1.26);
  });

  it('splits the formwork over two faces, equally and marked as a placeholder', () => {
    // 584,80 m² formwork in total: SB1 176,80 + SB2 382,80 + SB3 25,20.
    expect(byShort('Schalung, SB1').quantity).toBe(176.8);
    expect(byShort('Schalung, SB2').quantity).toBe(382.8);
    expect(byShort('Schalung, SB3').quantity).toBe(25.2);
    expect(byShort('Schalung, SB1').formula).toBe(
      'Schalung = Spalte „Schalung m²“ ÷ 2 (gleichmäßig, vom Planer zu bestätigen)',
    );
    expect(result.warnings.map((warning) => warning.text)).toContain(
      '„Schalung“ wird auf 2 Teile verteilt — vom Planer zu bestätigen',
    );
  });

  it('a missing formwork figure is missing, not zero — masonry walls stay out of the formwork', () => {
    const skipped = byShort('Schalung, SB2').skipped;
    expect(skipped).toContain('W-U08 (Schalung fehlt)');
    expect(skipped).toContain('W-E01 (Schalung fehlt)');
    expect(byShort('Schalung, SB2').contributions.every((entry) => entry.quantity > 0)).toBe(true);
  });

  it('one wall row reaches positions in three units', () => {
    const units = new Set(
      result.proposals
        .filter((proposal) => proposal.contributions.some((entry) => entry.roomId === 'W-U01'))
        .map((proposal) => proposal.unit),
    );
    expect([...units].sort()).toEqual(['m', 'm²', 'm³']);
    // Wall area 574,36 m² (W-O04 has none), top joint 240,90 m.
    expect(byShort('Wandfläche').quantity).toBe(574.36);
    expect(byShort('Anschluss oben').quantity).toBe(240.9);
  });

  // Fixed (was a bug): the calculation path printed the factor with two
  // decimals — „× Dicke 0,18 m" while every row was multiplied by 0,175.
  it('names the factor it actually used (0,175 m) in the formula', () => {
    expect(byShort('Wandvolumen, KS-Wand 17,5').formula).toContain('0,175 m');
  });

  // Fixed (was a bug): the formwork position groups by the *value* of the
  // part column, so inner and outer SB2 faces share one position — fine — but
  // its long text named only the first part column, „Schalqualität innen: SB2".
  // It now names every part column its rows came from, and each breakdown row
  // says which face it is.
  it('does not call a position that holds outer faces „innen"', () => {
    expect(byShort('Schalung, SB2').longText).toBe(
      'Schalqualität innen / Schalqualität außen: SB2',
    );
    const faces = new Set(byShort('Schalung, SB2').contributions.map((entry) => entry.roomName));
    expect([...faces].sort()).toEqual([
      'Schalung · Schalqualität außen: SB2',
      'Schalung · Schalqualität innen: SB2',
    ]);
  });
});

/* ------------------------------------------------------------------------ *
 * Bauteilvorgaben: requirements read from a document, matched by designation.
 * ------------------------------------------------------------------------ */

describe('Bauteilvorgaben_Sonnenhof_Tragwerk.txt — requirements per designation', () => {
  const name = 'Bauteilvorgaben_Sonnenhof_Tragwerk.txt';
  const read = readDocument(textOf(name), name);

  it('finds the ten structured lines and says how many lines it made nothing of', () => {
    expect(read.found).toHaveLength(10);
    expect(read.skipped).toBe(6);
    expect(read.found.map((entry) => `${entry.origin.at} · ${entry.label}`)).toContain(
      '2 STB-Wand 30 · Expositionsklasse',
    );
  });

  it('keeps comparators and units: „R\'w ≥ 55 dB" is a minimum, „U-Wert ≤ 1,1" a maximum', () => {
    const texts = read.found.map((entry) => requirementText(toRequirement(entry, entry.label)));
    expect(texts).toContain("Schallschutz R'w: mindestens 55 dB");
    expect(texts).toContain('U-Wert: höchstens 1,1 W/(m²K)');
    expect(texts).toContain('Feuerwiderstand: REI 90');
  });

  it('Grenze: a class written „2,0" is read as the number 2', () => {
    const density = read.found.find((entry) => entry.label === 'Rohdichteklasse');
    expect(requirementText(toRequirement(density!, 'rdk'))).toBe('Rohdichteklasse: 2');
  });

  it('matches by designation only — no near match for „KS-Wand 24" or „STB-Wand d=20 cm"', () => {
    // The planner builds the catalogue from the document's sections.
    const sections = [...new Set(read.found.map((entry) => entry.origin.at))];
    const catalogue: ComponentCatalogue = sections.map((section) => ({
      designation: section.replace(/^\d+\s+/, ''),
      note: '',
      requirements: read.found
        .filter((entry) => entry.origin.at === section)
        .map((entry, index) => toRequirement(entry, `${section}-${index}`)),
      product: null,
    }));
    const walls = tableOf('Wandliste_Sonnenhof_Rohbau.csv');
    const report = matchReport(
      matchDesignations(
        walls.rows.map((cells) => cells[1] ?? ''),
        catalogue,
      ),
    );
    expect(report.matched).toBe(3);
    expect(report.rows).toBe(14);
    expect(report.unknown).toEqual([
      { designation: 'Attika', count: 2 },
      { designation: 'KS-Wand 24', count: 2 },
      { designation: 'Leichtbauwand Typ 3', count: 2 },
      { designation: 'STB-Wand d=20 cm', count: 2 },
    ]);
    // Everything read is a reading: unconfirmed, with its sentence.
    expect(catalogueGaps(catalogue).unconfirmed).toHaveLength(10);
  });
});

/* ------------------------------------------------------------------------ *
 * Listen → LV on the same door list, and the product-neutral rule.
 * ------------------------------------------------------------------------ */

describe('Listen → LV on the door list — „Fabrikat" stays out of the text', () => {
  // The door list carries a „Fabrikat" column with the fictional maker
  // „Musterwerk". It is there only to demonstrate the product-neutral rule.
  const table = tableOf('Tuerliste_Sonnenhof_EG.csv');
  const detection = detectList(table);
  const generated = generateFromList(table, detection.mapping, detection.kind);

  it('recognises the door list', () => {
    expect(detection.kind.id).toBe('tueren');
    expect(detection.unmapped).toContain('Fabrikat');
  });

  it('writes no product name into any position, and reports the column without criteria', () => {
    for (const proposal of generated.proposals) {
      expect(proposal.shortText).not.toContain('Musterwerk');
      expect(proposal.longText).not.toContain('Musterwerk');
    }
    expect(generated.warnings.map((warning) => warning.text)).toContain(
      '1 Produktspalte(n) ohne Beschreibung: Fabrikat',
    );
  });

  it('Grenze: the door kind writes „mm" behind the size — a list in metres reads wrongly', () => {
    // The surface module needs metres for the skirting, this kind assumes mm;
    // one door list cannot serve both without one of the texts being wrong.
    expect(generated.proposals[0]?.shortText).toBe('Außentür Aluminium, 2,20 × 2,10 mm');
  });

  // Fixed (was a bug): the placeholder patterns in `renderLine()` used `\w`,
  // which does not match „ü", so „Drückergarnitur: {drücker}." reached every
  // door position unfilled.
  it('never leaves a raw placeholder in a position text', () => {
    const own = generateFromList(
      demoDoorList,
      detectList(demoDoorList).mapping,
      detectList(demoDoorList).kind,
    );
    for (const proposal of [...generated.proposals, ...own.proposals]) {
      expect(proposal.longText).not.toMatch(/\{[^}]+\}/);
    }
  });
});

/* ------------------------------------------------------------------------ *
 * The IFC excerpt, modelled in metres.
 * ------------------------------------------------------------------------ */

describe('Modell_Sonnenhof_Ausschnitt.ifc — the same rooms from a model', () => {
  const data = extractRoomData(
    textOf('Modell_Sonnenhof_Ausschnitt.ifc'),
    'Modell_Sonnenhof_Ausschnitt.ifc',
  );
  const mapped = mapSpacesToRooms(data);
  const { lv: fromModel } = lvFrom(mapped.rooms, { openings: mapped.openings });
  const { lv: fromSheet } = lvFrom(rooms);

  it('reads metres as metres and five spaces on two storeys', () => {
    expect(data.source.lengthScale).toBe(1);
    expect(mapped.rooms.map((room) => `${room.id} ${room.storey}`)).toEqual([
      '0.21 EG',
      '0.23 EG',
      '0.24 EG',
      '0.25 EG',
      '1.21 1. OG',
    ]);
  });

  it('says which room was measured from geometry instead of declared quantities', () => {
    expect(data.warnings.map((warning) => warning.text)).toContain(
      '1 von 5 Räumen ohne Basismengen',
    );
    expect(mapped.provenance['0.23']?.slice(0, 3)).toEqual([
      { field: 'floorArea', from: 'Geometrie.Fläche' },
      { field: 'perimeter', from: 'Geometrie.Umfang' },
      { field: 'height', from: 'Geometrie.Höhe' },
    ]);
    expect(mapped.rooms.find((room) => room.id === '0.23')).toMatchObject({
      floorArea: 20,
      perimeter: 18,
    });
  });

  it('knows both rooms of an internal door, and reports the one-sided one', () => {
    expect(mapped.openings.find((opening) => opening.id === 'T0.22')?.rooms).toEqual([
      '0.24',
      '0.21',
    ]);
    expect(mapped.openings.find((opening) => opening.id === 'T0.21')?.rooms).toEqual(['0.24']);
    expect(data.warnings.map((warning) => warning.text)).toContain(
      '1 von 7 Öffnungen mit nur einer Raumbegrenzung',
    );
  });

  it('gives the Gruppenraum 0.21 the same wall area as the room book: 70,71 m²', () => {
    expect(row(position(fromModel.positions, 'paintWall'), '0.21').quantity).toBe(
      row(position(fromSheet.positions, 'paintWall'), '0.21').quantity,
    );
    expect(row(position(fromModel.positions, 'paintWall'), '0.21').quantity).toBe(70.71);
  });

  it('derives three transition profiles from the boundaries: 1,01 + 0,89 + 0,89 = 2,79 m', () => {
    const profile = position(fromModel.positions, 'transitionProfile');
    expect(profile.contributions.map((entry) => entry.roomId)).toEqual(['T0.22', 'T0.24', 'T0.25']);
    expect(quantityOf(profile)).toBe(2.79);
  });

  it("measures the skirting at the model's door widths: 27,40 − 4,04 = 23,36 m", () => {
    // T0.22 1,01 + T0.24 0,885 + T0.25 0,885 + T0.27 1,26 = 4,04 m.
    expect(row(position(fromModel.positions, 'woodSkirting'), '0.21').quantity).toBe(23.36);
  });

  it('Waschraum 0.25 from the model: tiles 15,60 × 2,00 − 1,78 = 29,42 m²', () => {
    expect(row(position(fromModel.positions, 'wallTiles'), '0.25').quantity).toBe(29.42);
    expect(round2(quantityOf(position(fromModel.positions, 'linoleum')))).toBe(93.6);
  });
});
