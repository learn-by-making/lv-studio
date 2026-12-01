import { type BuildingOpening, type Fixture, fmt, type Room } from '@lv-studio/lv-model';
import { type CalcKind, FINISH } from './definitions.js';
import { basisMeasure, MEASURES, type MeasureKey } from './measures.js';
import type { RuleSet } from './rules.js';

export interface CalcResult {
  /** Quantity before deductions. */
  base: number;
  /** Height actually used, where the calculation uses one. */
  effectiveHeight: number | null;
  deduction: number;
  quantity: number;
}

/** Why a room that matched a definition could not be measured. */
export interface CalcSkip {
  reason: string;
}

/**
 * Sum of openings big enough to be deducted. Small ones stay in the quantity.
 *
 * A `null` threshold means no rule has been set, so nothing is deducted — not
 * zero-as-a-threshold, which would deduct every opening there is.
 */
function openingArea(room: Room, threshold: number | null): number {
  if (threshold == null) return 0;
  return room.openings
    .filter((o) => o.area != null && o.area > threshold)
    .reduce((sum, o) => sum + (o.area as number), 0);
}

/** The door list's doors of a room (its own measured doors), if the list covers the room. */
export function doorListDoors(room: Room, openings: readonly BuildingOpening[]): BuildingOpening[] {
  return openings.filter((o) => o.kind === 'door' && o.source === 'tuerliste' && o.rooms.includes(room.id));
}

/**
 * Openings deducted from a painted wall. **Measured beats flat** (as for the skirting): where the
 * door list covers the room, its doors replace the room book's „T" entries — clear width × clear
 * height, on both sides of the wall, since the door is in both rooms' walls — and the windows still
 * come from the room book, which is the only list that has them. A listed door without both
 * dimensions is not deducted and is counted, never sized by guess. Which dimension a deduction
 * should be measured by is an ATV question (docs/open-questions-gaeb.md); the formula says which
 * one was used.
 */
export function paintOpenings(
  room: Room,
  threshold: number | null,
  openings: readonly BuildingOpening[],
): { deduction: number; path: 'tuerliste' | 'raumbuch'; withoutDimension: number } {
  const listDoors = doorListDoors(room, openings);
  if (listDoors.length === 0) return { deduction: openingArea(room, threshold), path: 'raumbuch', withoutDimension: 0 };
  let withoutDimension = 0;
  let deduction = 0;
  for (const t of listDoors) {
    const doorArea = t.area ?? (t.width != null && t.height != null ? t.width * t.height : null);
    if (doorArea == null) {
      withoutDimension += 1;
      continue;
    }
    if (threshold != null && doorArea > threshold) deduction += doorArea;
  }
  if (threshold != null)
    deduction += room.openings.filter((o) => o.kind === 'window' && o.area != null && o.area > threshold).reduce((s, o) => s + (o.area as number), 0);
  return { deduction, path: 'tuerliste', withoutDimension };
}

/**
 * Area of the fixtures in one component that the threshold says to deduct.
 *
 * Empty threshold → nothing, which is how it ships. A fixture without an area
 * is never deducted either: its size was not recorded, and treating that as
 * zero would be the same mistake in the other direction.
 */
export function fixtureArea(
  roomId: string,
  component: Fixture['component'],
  fixtures: readonly Fixture[],
  threshold: number | null,
): number {
  if (threshold == null) return 0;
  return fixtures
    .filter(
      (fixture) =>
        fixture.room === roomId &&
        fixture.component === component &&
        fixture.area != null &&
        fixture.area > threshold,
    )
    .reduce((sum, fixture) => sum + (fixture.area as number) * fixture.count, 0);
}

/** How a threshold reads in a formula, including when nobody has set one. */
function thresholdText(value: number | null, unit: string): string {
  return value == null ? 'ohne Abzug (Schwelle nicht gesetzt)' : `${fmt(value)} ${unit}`;
}

function doorCount(room: Room): number {
  return room.openings.filter((o) => o.kind === 'door').length;
}

/** The area of a surface, which is what most of the trades are billed by. */
function areaOf(
  calc: CalcKind,
  room: Room,
  rules: RuleSet,
  fixtures: readonly Fixture[],
  openings: readonly BuildingOpening[] = [],
): CalcResult | CalcSkip {
  switch (calc) {
    case 'floor':
    case 'ceiling': {
      if (room.floorArea == null) return { reason: 'Bodenfläche fehlt' };
      // A floor drain in the floor, an access panel in the ceiling — deducted
      // only once a planner has set the threshold. Empty means nothing is
      // deducted, which is the gross area and the state this ships in.
      const deduction = fixtureArea(
        room.id,
        calc === 'floor' ? 'boden' : 'decke',
        fixtures,
        calc === 'floor' ? rules.floorFixtureMinArea.value : rules.paintFixtureMinArea.value,
      );
      return {
        base: room.floorArea,
        effectiveHeight: null,
        deduction,
        quantity: room.floorArea - deduction,
      };
    }
    case 'wallPlaster': {
      if (room.perimeter == null) return { reason: 'Umfang fehlt' };
      if (room.height == null) return { reason: 'Lichte Höhe fehlt' };
      // Behind a suspended ceiling the wall is plastered up to the raw ceiling.
      // No allowance set means none is added — the wall simply ends at the
      // clear height, which is what the room list says.
      const allowance =
        room.finishCeiling === FINISH.suspendedCeiling
          ? (rules.plasterCeilingAllowance.value ?? 0)
          : 0;
      const height = room.height + allowance;
      const base = room.perimeter * height;
      const deduction = openingArea(room, rules.plasterMinOpening.value);
      return { base, effectiveHeight: height, deduction, quantity: base - deduction };
    }
    case 'wallPaint': {
      if (room.perimeter == null) return { reason: 'Umfang fehlt' };
      if (room.height == null) return { reason: 'Lichte Höhe fehlt' };
      const base = room.perimeter * room.height;
      const { deduction } = paintOpenings(room, rules.paintMinOpening.value, openings);
      return { base, effectiveHeight: room.height, deduction, quantity: base - deduction };
    }
    case 'wallTile': {
      if (room.perimeter == null) return { reason: 'Umfang fehlt' };
      // Tiling runs to a fixed height from the rules, not to the room height.
      // Without it there is no area — a dimension cannot be guessed, so the
      // room is skipped with a reason, like a missing clear height.
      const height = rules.tileHeight.value;
      if (height == null) return { reason: 'Fliesenhöhe Wand nicht gesetzt' };
      const base = room.perimeter * height;
      const deduction = openingArea(room, rules.tileMinOpening.value);
      return { base, effectiveHeight: height, deduction, quantity: base - deduction };
    }
    case 'skirtingTile':
    case 'skirtingWood':
      // A skirting has no area anyone bills by: the height is in its text, not
      // in the quantity. So `flaeche` is not offered for it, and this is only
      // reachable through a hand-edited project file.
      return { reason: 'Fläche für Sockel nicht bestimmbar' };
  }
}

/**
 * How much a room's doors interrupt its skirting.
 *
 * Per door, from the door list where it gives a width — a 0,76 m WC door and a
 * 1,01 m double door do not interrupt a skirting by the same amount, and a
 * flat figure per door was simply wrong. The flat value stays as the fallback
 * for rooms no door list covers, which is all a room book can support.
 */
export interface SkirtingDeduction {
  total: number;
  /** Doors deducted at their own width. */
  measured: number;
  /** Doors deducted at the flat fallback, because no width was known. */
  flat: number;
}

export function skirtingDeduction(
  calc: 'skirtingTile' | 'skirtingWood',
  room: Room,
  rules: RuleSet,
  openings: readonly BuildingOpening[],
): SkirtingDeduction {
  const fallback =
    calc === 'skirtingTile' ? rules.tileSkirtingPerDoor.value : rules.floorSkirtingPerDoor.value;
  // Empty means no allowance: the clear width, nothing added. Whether the
  // frame reveal belongs on top is an ATV question, not ours to settle.
  const allowance = rules.skirtingFrameAllowance.value ?? 0;

  const listed = openings.filter(
    (opening) => opening.kind === 'door' && opening.rooms.includes(room.id),
  );

  let total = 0;
  let measured = 0;
  let flat = 0;

  if (listed.length > 0) {
    for (const door of listed) {
      if (door.width != null) {
        total += door.width + allowance;
        measured += 1;
      } else if (fallback != null) {
        total += fallback;
        flat += 1;
      }
      // Neither a width nor a fallback: nothing is deducted, which is the
      // gross length rather than a made-up one.
    }
    return { total, measured, flat };
  }

  // No door list for this room: fall back to what the room book counted.
  const counted = doorCount(room);
  if (fallback == null) return { total: 0, measured: 0, flat: 0 };
  return { total: counted * fallback, measured: 0, flat: counted };
}

/** The running length of a surface. Only the skirtings have one. */
function lengthOf(
  calc: CalcKind,
  room: Room,
  rules: RuleSet,
  openings: readonly BuildingOpening[],
): CalcResult | CalcSkip {
  if (calc !== 'skirtingTile' && calc !== 'skirtingWood') {
    return { reason: 'Länge für dieses Bauteil nicht bestimmbar' };
  }
  if (room.perimeter == null) return { reason: 'Umfang fehlt' };
  const { total } = skirtingDeduction(calc, room, rules, openings);
  return {
    base: room.perimeter,
    effectiveHeight: null,
    deduction: total,
    quantity: room.perimeter - total,
  };
}

/**
 * The volume of a floor build-up: area × nominal thickness.
 *
 * The thickness is a rule value, not a room field — one screed build-up per
 * project is the normal case, and it carries „vom Planer zu bestätigen" like
 * every other rule. Per-room thicknesses would be a source-data question, and
 * the room list has no column for it.
 */
function volumeOf(calc: CalcKind, room: Room, rules: RuleSet): CalcResult | CalcSkip {
  if (calc !== 'floor') return { reason: 'Volumen für dieses Bauteil nicht bestimmbar' };
  if (room.floorArea == null) return { reason: 'Bodenfläche fehlt' };
  const nominal = rules.screedThickness.value;
  if (nominal == null || nominal <= 0) return { reason: 'Estrichdicke fehlt' };
  const thickness = nominal / 1000;
  const volume = room.floorArea * thickness;
  return { base: volume, effectiveHeight: null, deduction: 0, quantity: volume };
}

/**
 * The quantity one room contributes to one position, or a skip with a reason.
 *
 * Missing input is never treated as zero: a room without a clear height cannot
 * have a wall area, so it is skipped and reported, which is what lets the
 * planner go fix the source list.
 *
 * `pauschal` never reaches here. A lump sum is 1 for the whole position, but
 * the rooms behind it still have to be measured so the breakdown can say what
 * the lump sum covers — the caller resolves it to the basis measure.
 */
export function calcRoom(
  calc: CalcKind,
  measure: Exclude<MeasureKey, 'pauschal'>,
  room: Room,
  rules: RuleSet,
  /** The building model's fixtures, where there are any to deduct. */
  fixtures: readonly Fixture[] = [],
  /** The building model's openings, for the per-door skirting deduction. */
  openings: readonly BuildingOpening[] = [],
): CalcResult | CalcSkip {
  switch (measure) {
    case 'flaeche':
      return areaOf(calc, room, rules, fixtures, openings);
    case 'laenge':
      return lengthOf(calc, room, rules, openings);
    case 'volumen':
      return volumeOf(calc, room, rules);
    case 'stueck':
      // Counting belongs to the relation positions, where the subject is a
      // door. No surface position offers it, so this is only reachable through
      // a hand-edited project file.
      return { reason: 'Stückzahl für Flächenpositionen nicht bestimmbar' };
  }
}

export function isSkip(result: CalcResult | CalcSkip): result is CalcSkip {
  return 'reason' in result;
}

/**
 * Which measure the per-room numbers are calculated in.
 *
 * For an additive measure that is the chosen one. For `pauschal` it is the
 * definition's basis measure, because the breakdown still shows the rooms —
 * `null` when the definition offers nothing but a lump sum.
 */
export function contributionMeasure(
  measures: readonly MeasureKey[],
  chosen: MeasureKey,
): Exclude<MeasureKey, 'pauschal'> | null {
  const effective = chosen === 'pauschal' ? basisMeasure(measures) : chosen;
  return effective === null || effective === 'pauschal'
    ? null
    : (effective as Exclude<MeasureKey, 'pauschal'>);
}

/** The position quantity from its rooms: a sum, or 1 for a lump sum. */
export function totalOf(chosen: MeasureKey, roomQuantities: readonly number[]): number {
  if (!MEASURES[chosen].additive) return 1;
  return roomQuantities.reduce((sum, quantity) => sum + quantity, 0);
}

/**
 * The calculation path in words, shown above the quantity breakdown. It names
 * the rule values actually used, so the planner can check the number against
 * the rule without opening the settings.
 */
export function formulaOf(
  calc: CalcKind,
  measure: Exclude<MeasureKey, 'pauschal'>,
  rules: RuleSet,
): string {
  if (measure === 'volumen') {
    return rules.screedThickness.value == null
      ? 'Volumen = Bodenfläche × Nenndicke — Dicke nicht gesetzt'
      : `Volumen = Bodenfläche × ${fmt(rules.screedThickness.value)} mm Nenndicke`;
  }
  if (measure === 'laenge') {
    const perDoor =
      calc === 'skirtingTile' ? rules.tileSkirtingPerDoor.value : rules.floorSkirtingPerDoor.value;
    const allowance = rules.skirtingFrameAllowance.value;
    const plus = allowance == null ? '' : ` + ${fmt(allowance)} m Zargenzuschlag`;
    const fallback =
      perDoor == null ? 'ohne Breite: kein Abzug' : `ohne Breite: ${fmt(perDoor)} m je Tür`;
    return `Sockellänge = Umfang − lichte Türbreite${plus} je Tür (${fallback})`;
  }
  switch (calc) {
    case 'floor':
      return rules.floorFixtureMinArea.value == null
        ? 'Menge = Bodenfläche'
        : `Menge = Bodenfläche − Einbauten > ${fmt(rules.floorFixtureMinArea.value)} m²`;
    case 'ceiling':
      return rules.paintFixtureMinArea.value == null
        ? 'Deckenfläche = Bodenfläche'
        : `Deckenfläche = Bodenfläche − Einbauten > ${fmt(rules.paintFixtureMinArea.value)} m²`;
    case 'wallPlaster': {
      const allowance = rules.plasterCeilingAllowance.value;
      const above = allowance == null ? 'Höhe' : `(Höhe + ${fmt(allowance)} m über Abhangdecke)`;
      return `Wandfläche = Umfang × ${above} − Öffnungen > ${thresholdText(rules.plasterMinOpening.value, 'm²')}`;
    }
    case 'wallPaint':
      return `Wandfläche = Umfang × Höhe − Öffnungen > ${thresholdText(rules.paintMinOpening.value, 'm²')}`;
    case 'wallTile':
      return `Fliesenfläche = Umfang × ${fmt(rules.tileHeight.value)} m − Öffnungen > ${thresholdText(rules.tileMinOpening.value, 'm²')}`;
    case 'skirtingTile':
    case 'skirtingWood':
      return 'Fläche für Sockel nicht bestimmbar';
  }
}

/**
 * The formula for the measure the planner chose, lump sum included.
 *
 * A lump sum says what it is based on rather than hiding it: a „1 psch" with no
 * explanation is exactly the kind of number nobody can check later.
 */
export function formulaFor(
  calc: CalcKind,
  measures: readonly MeasureKey[],
  chosen: MeasureKey,
  rules: RuleSet,
): string {
  const basis = contributionMeasure(measures, chosen);
  if (chosen !== 'pauschal') {
    return basis === null ? '' : formulaOf(calc, basis, rules);
  }
  if (basis === null) return 'Pauschal = 1 psch';
  return `Pauschal = 1 psch · Grundlage: ${formulaOf(calc, basis, rules)}`;
}

/** The deduction threshold a position's long text should mention, with its unit. */
export function deductionLabel(calc: CalcKind, rules: RuleSet): string {
  switch (calc) {
    case 'wallPlaster':
      return thresholdText(rules.plasterMinOpening.value, 'm²');
    case 'wallPaint':
      return thresholdText(rules.paintMinOpening.value, 'm²');
    case 'wallTile':
      return thresholdText(rules.tileMinOpening.value, 'm²');
    case 'skirtingTile':
      return thresholdText(rules.tileSkirtingPerDoor.value, 'm');
    case 'skirtingWood':
      return thresholdText(rules.floorSkirtingPerDoor.value, 'm');
    default:
      return '';
  }
}
