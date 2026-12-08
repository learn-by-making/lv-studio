import { describe, expect, it } from 'vitest';
import { DEMO_MAPPING, demoTableV1 } from './demo.js';
import { DEMO_DOOR_MAPPING, demoDoorTable } from './demo-doors.js';
import { finishChanges, lengthDivisorOf, parseDoors, reconcileDoors } from './doors.js';
import { generate } from './generate.js';
import { generateRelations, RELATIONS, relationMeasure } from './relations.js';
import { parseRooms } from './rooms.js';
import { defaultRules } from './rules.js';
import { defaultPrices, defaultTemplates } from './templates.js';
import { defaultUnits } from './units.js';

/**
 * Quantities out of relations between two lists.
 *
 * The case the planner raised: a room book says how much opening a room has, a
 * door list says which door goes where, and only the second makes „working to
 * a frame" or „transition profile" possible. The bar: the breakdown
 * „per door" has to stand as cleanly as „per room" does.
 */

const RULES = defaultRules();
const { rooms } = parseRooms(demoTableV1, DEMO_MAPPING);
const doors = parseDoors(demoDoorTable, DEMO_DOOR_MAPPING);

function lv(relationUnits = {}) {
  return generate({
    rooms,
    rules: RULES,
    prices: defaultPrices(),
    templates: defaultTemplates(),
    units: defaultUnits(),
    openings: doors.openings,
    relationUnits,
  });
}

function position(key: string, relationUnits = {}) {
  return lv(relationUnits).proposals.find((proposal) => proposal.key === `flaechen:${key}`);
}

describe('reading a door list', () => {
  it('gives every door an id, even where the source left one out', () => {
    for (const opening of doors.openings) expect(opening.id).not.toBe('');
  });

  it('keeps both rooms, which is the whole point', () => {
    const door = doors.openings.find((opening) => opening.id === 'T101');
    expect(door?.rooms).toEqual(['1.09', '1.01']);
    expect(door?.width).toBe(0.89);
    expect(door?.source).toBe('tuerliste');
  });

  it('computes an area only when both dimensions were given', () => {
    const door = doors.openings.find((opening) => opening.id === 'T101');
    expect(door?.area).toBe(1.87);
  });

  it('reports a door whose other side was not recorded', () => {
    // One known room is a missing value, not an outside wall. Nothing infers
    // the second room.
    const door = doors.openings.find((opening) => opening.id === 'T113');
    expect(door?.rooms).toEqual(['1.T1']);
  });
});

describe('matching the two documents', () => {
  const warnings = reconcileDoors(rooms, doors.openings);

  it('names the contradiction instead of resolving it', () => {
    // The demo corridor has twelve doors in the list and „T 2,15 ×9" in the
    // room book. Which document is right is a question about the project.
    const mismatch = warnings.filter((warning) => warning.kind === 'doorCountMismatch');
    expect(mismatch.map((warning) => warning.text)).toContain(
      'Raum 1.09: Raumbuch nennt 9 Tür(en), Türliste 12',
    );
  });

  it('says what happens to each number in the meantime', () => {
    const mismatch = warnings.find((warning) => warning.kind === 'doorCountMismatch');
    expect(mismatch?.hint).toContain('Flächenabzüge für Putz und Fliesen folgen dem Raumbuch');
    expect(mismatch?.hint).toContain('Türpositionen der Türliste');
  });

  it('does not complain where the two agree', () => {
    const texts = warnings.map((warning) => warning.text).join('\n');
    expect(texts).not.toContain('Raum 1.01:');
    expect(texts).not.toContain('Raum 1.05:');
  });

  it('reports exactly one contradiction, not one per uncovered room', () => {
    // The demo list covers the 1st floor. Treating every room on the other
    // storeys as a contradiction would bury the one finding that is real.
    const mismatch = warnings.filter((warning) => warning.kind === 'doorCountMismatch');
    expect(mismatch).toHaveLength(1);
  });

  it('says in one line what the list does not cover', () => {
    const coverage = warnings.filter((warning) => warning.kind === 'doorListCoverage');
    expect(coverage).toHaveLength(1);
    expect(coverage[0]?.text).toContain('kommen in der Türliste nicht vor');
    // And which storeys, so the planner knows what to go and get.
    expect(coverage[0]?.hint).toContain('EG');
    expect(coverage[0]?.hint).toContain('2. OG');
    // The surface positions are untouched by it.
    expect(coverage[0]?.hint).toContain('Flächenpositionen bleiben unberührt');
  });

  it('is silent when the room book names no door at all', () => {
    // Many room lists have no door column: their silence is not „0 Türen".
    const withoutDoors = rooms.map((room) => ({ ...room, openings: room.openings.filter((opening) => opening.kind !== 'door') }));
    const quiet = reconcileDoors(withoutDoors, doors.openings);
    expect(quiet.filter((warning) => warning.kind === 'doorCountMismatch')).toEqual([]);
    expect(quiet.filter((warning) => warning.kind === 'doorListCoverage')).toEqual([]);
  });

  it('flags a door pointing at a room the room list does not have', () => {
    const stray = reconcileDoors(rooms, [
      {
        id: 'T999',
        kind: 'door',
        width: 0.89,
        height: 2.1,
        area: 1.87,
        rooms: ['1.09', '9.99'],
        source: 'tuerliste',
        type: '',
      },
    ]);
    expect(stray.some((warning) => warning.kind === 'doorUnknownRoom')).toBe(true);
  });
});

describe('derived: where the floor finish changes', () => {
  const changes = finishChanges(rooms, doors.openings);

  it('finds the doorways where it really changes', () => {
    // Corridor 1.09 is Linoleum; the offices are Teppich, the WCs Fliesen.
    const pairs = changes.map((change) => `${change.finishA}→${change.finishB}`);
    expect(pairs).toContain('Linoleum→Teppich');
    expect(pairs).toContain('Linoleum→Fliesen');
  });

  it('finds none where both sides match', () => {
    // 1.05 Besprechung and 1.10 Kopierraum are Linoleum, like the corridor.
    const ids = changes.map((change) => change.opening.id);
    expect(ids).not.toContain('T105');
    expect(ids).not.toContain('T110');
  });

  it('yields nothing for a door with only one known room', () => {
    const ids = changes.map((change) => change.opening.id);
    expect(ids).not.toContain('T113');
  });
});

describe('the relation positions', () => {
  it('appear only when the building model has openings', () => {
    const without = generate({
      rooms,
      rules: RULES,
      prices: defaultPrices(),
      templates: defaultTemplates(),
      units: defaultUnits(),
    });
    expect(without.proposals.some((p) => p.key === 'flaechen:frameWork')).toBe(false);
    expect(lv().proposals.some((p) => p.key === 'flaechen:frameWork')).toBe(true);
  });

  it('bill working to a frame by the sum of the frame widths', () => {
    const frames = position('frameWork');
    expect(frames?.unit).toBe('m');
    // Carpeted rooms on the 1st floor with doors: 1.01–1.04, 0,89 m each.
    expect(frames?.quantity).toBeCloseTo(4 * 0.89, 2);
    expect(frames?.formula).toContain('Summe der Zargenbreiten');
  });

  it('bill the same doors by the piece when the planner says so', () => {
    const frames = position('frameWork', { frameWork: 'stueck' });
    expect(frames?.unit).toBe('Stk');
    expect(frames?.quantity).toBe(4);
    expect(frames?.formula).toContain('Anzahl der Türen');
  });

  it('keep every quantity traceable to the doors behind it', () => {
    for (const proposal of lv().proposals) {
      expect(proposal.contributions.length).toBeGreaterThan(0);
      expect(proposal.formula).not.toBe('');
    }

    // One row per door, not one per room: a row that sums several doors hides
    // the one whose width is wrong.
    const frames = position('frameWork');
    expect(frames?.contributions.map((row) => row.roomId)).toEqual([
      'T101',
      'T102',
      'T103',
      'T104',
    ]);
    for (const row of frames?.contributions ?? []) {
      expect(row.subjectKind).toBe('tuer');
      // Each row carries one door's width, so the sum is checkable by hand.
      expect(row.quantity).toBeCloseTo(0.89, 2);
    }
    // And the row says which rooms the door connects.
    expect(frames?.contributions[0]?.roomName).toContain('1.09 → 1.01');
  });

  it('say that a surface row is about a room, so the two cannot be confused', () => {
    const carpet = position('carpet');
    for (const row of carpet?.contributions ?? []) expect(row.subjectKind).toBe('raum');
  });

  it('leave the surface columns empty rather than carrying a number that is not the subject', () => {
    const frames = position('frameWork');
    for (const row of frames?.contributions ?? []) {
      expect(row.floorArea).toBeNull();
      expect(row.perimeter).toBeNull();
      expect(row.height).toBeNull();
    }
  });

  it('bill a transition profile per doorway, and say whose row it is', () => {
    const profile = position('transitionProfile');
    expect(profile?.unit).toBe('m');
    expect(profile?.formula).toContain('je Durchgang');
    expect(profile?.formula).toContain('erstgenannten Raum');
    // Every row is a doorway, so there are as many as there are changes.
    expect(profile?.contributions).toHaveLength(finishChanges(rooms, doors.openings).length);
  });

  it('skip a door without a width instead of counting it as zero', () => {
    const noWidth = generateRelations({
      rooms,
      openings: [
        {
          id: 'T200',
          kind: 'door',
          width: null,
          height: null,
          area: null,
          rooms: ['1.09', '1.01'],
          source: 'tuerliste',
          type: '',
        },
      ],
      rules: RULES,
      prices: defaultPrices(),
      templates: defaultTemplates(),
      units: {},
    });
    // No position at all — and the reason travels with whatever remains.
    expect(noWidth.some((proposal) => proposal.quantity === 0)).toBe(false);
  });

  it('ship without a price, because there is no honest placeholder', () => {
    expect(position('frameWork')?.unitPrice).toBeNull();
    expect(position('transitionProfile')?.unitPrice).toBeNull();
  });

  it('land in an existing title with a real name', () => {
    expect(position('frameWork')?.titleKey).toBe('05');
    expect(position('frameWork')?.titleName).toBe('Bodenbelagsarbeiten');
  });
});

describe('the skirting deduction follows the door width', () => {
  /**
   * A flat „1,01 m je Tür" was wrong, and the door list has had the widths all
   * along. A 0,76 m WC door and a 1,01 m double door do not interrupt a
   * skirting by the same amount.
   */
  const skirting = (relationUnits = {}) =>
    lv(relationUnits).proposals.find((p) => p.key === 'flaechen:woodSkirting');

  it('deducts each door at its own width where the list gives one', () => {
    // 1.01–1.04 are carpeted with wood skirting and have one 0,89 m door each.
    const row = skirting()?.contributions.find((entry) => entry.roomId === '1.01');
    expect(row?.deduction).toBe(0.89);
  });

  it('gives a different number than the flat value did', () => {
    // The whole point: 0,89 is not 1,01, and the quantity moves accordingly.
    const withList = skirting()?.quantity as number;
    const withoutList = generate({
      rooms,
      rules: RULES,
      prices: defaultPrices(),
      templates: defaultTemplates(),
      units: defaultUnits(),
    }).proposals.find((p) => p.key === 'flaechen:woodSkirting')?.quantity as number;
    expect(withList).not.toBe(withoutList);

    // Which way it moves is not a property of the change: two things pull
    // against each other. The offices deduct 0,89 instead of 1,01 — less. The
    // corridor deducts twelve doors where the room book counted nine — more,
    // and that difference is the contradiction the reconciliation already
    // reports. Measured beats flat either way; the direction is a fact about
    // this demo, not about the rule.
    const office = skirting()?.contributions.find((entry) => entry.roomId === '1.01');
    const corridor = skirting()?.contributions.find((entry) => entry.roomId === '1.09');
    expect(office?.deduction).toBe(0.89);
    expect(corridor?.deduction).toBeCloseTo(10.78, 2);
  });

  it('falls back to the flat value for a room no door list covers', () => {
    // The demo list covers the 1st floor only. Ground-floor rooms keep the
    // flat figure, which is all a room book supports.
    const row = skirting()?.contributions.find((entry) => entry.roomId === '0.03');
    expect(row?.deduction).toBe(1.01);
  });

  it('adds the frame allowance once a planner sets it', () => {
    const withAllowance = {
      ...RULES,
      skirtingFrameAllowance: { ...RULES.skirtingFrameAllowance, value: 0.12 },
    };
    const row = generate({
      rooms,
      rules: withAllowance,
      prices: defaultPrices(),
      templates: defaultTemplates(),
      units: defaultUnits(),
      openings: doors.openings,
    })
      .proposals.find((p) => p.key === 'flaechen:woodSkirting')
      ?.contributions.find((entry) => entry.roomId === '1.01');
    // 0,89 clear width + 0,12 reveal — which happens to equal the flat 1,01 of
    // a room without a door list, and that is exactly why deriving the allowance
    // from the flat value would be circular rather than a finding.
    expect(row?.deduction).toBeCloseTo(1.01, 2);
  });

  it('ships the allowance empty, so nothing is added until someone says so', () => {
    expect(RULES.skirtingFrameAllowance.value).toBeNull();
  });

  it('says in the formula that the width is the basis, and what happens without one', () => {
    const formula = skirting()?.formula ?? '';
    expect(formula).toContain('lichte Türbreite');
    expect(formula).toContain('ohne Breite: 1,01 m je Tür');
  });

  it('deducts nothing for a door with neither a width nor a fallback', () => {
    const noFallback = {
      ...RULES,
      floorSkirtingPerDoor: { ...RULES.floorSkirtingPerDoor, value: null },
    };
    const row = generate({
      rooms,
      rules: noFallback,
      prices: defaultPrices(),
      templates: defaultTemplates(),
      units: defaultUnits(),
      openings: doors.openings.map((opening) => ({ ...opening, width: null })),
    })
      .proposals.find((p) => p.key === 'flaechen:woodSkirting')
      ?.contributions.find((entry) => entry.roomId === '1.01');
    // The gross length, not a made-up deduction.
    expect(row?.deduction).toBe(0);
    expect(row?.quantity).toBe(row?.base);
  });
});

describe('the measures a relation offers', () => {
  it('never offers an area: a profile has a length and a count, nothing else', () => {
    const profile = RELATIONS.find((relation) => relation.key === 'transitionProfile');
    expect(profile?.measures).not.toContain('flaeche');
    expect(profile?.measures).not.toContain('volumen');
  });

  it('defaults to the first measure and ignores one it does not offer', () => {
    const frames = RELATIONS.find((relation) => relation.key === 'frameWork');
    expect(relationMeasure(frames as never, {})).toBe('laenge');
    expect(relationMeasure(frames as never, { frameWork: 'flaeche' })).toBe('laenge');
  });

  it('counts a lump sum as one, with the length as its basis', () => {
    const frames = position('frameWork', { frameWork: 'pauschal' });
    expect(frames?.quantity).toBe(1);
    expect(frames?.unit).toBe('psch');
    expect(frames?.formula).toContain('Grundlage');
  });
});

describe('door sizes in the unit their heading names', () => {
  it('reads the unit from the end of the heading only', () => {
    expect(lengthDivisorOf('Breite [mm]')).toBe(1000);
    expect(lengthDivisorOf('Höhe (cm)')).toBe(100);
    expect(lengthDivisorOf('Breite in mm')).toBe(1000);
    expect(lengthDivisorOf('Breite [m]')).toBe(1);
    expect(lengthDivisorOf('Breite')).toBe(1);
    expect(lengthDivisorOf('Lichtmaß Raum')).toBe(1);
  });

  it('converts a list in mm to metres and says so', () => {
    const table = { header: ['Nr', 'Breite [mm]', 'Raum'], rows: [['T1', '885', '0.01']] };
    const parsed = parseDoors(table, [
      { column: 'Nr', field: 'id', confidence: 'manual' },
      { column: 'Breite [mm]', field: 'width', confidence: 'manual' },
      { column: 'Raum', field: 'roomFrom', confidence: 'manual' },
    ]);
    expect(parsed.openings[0]?.width).toBe(0.885);
    expect(parsed.warnings.map((warning) => warning.kind)).toEqual(['doorUnit']);
  });
});
