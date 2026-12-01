import type { BuildingOpening, Component, Contribution, Fixture, Room } from '@lv-studio/lv-model';
import { round2 } from '@lv-studio/lv-model';
import type { PositionProposal } from '@lv-studio/module-api';
import { FINISH, RELATION_KEYS, type RelationKey, TITLES } from './definitions.js';
import { doorsOf, finishChanges } from './doors.js';
import { fixturesIn } from './fixtures.js';
import { MODULE_KEY } from './manifest.js';
import { MEASURES, type MeasureKey } from './measures.js';
import type { RuleSet, TradeKey } from './rules.js';
import type { PriceSet, TemplateSet } from './templates.js';

/**
 * Quantities that come out of a *relation*, not out of one room.
 *
 * The case the planner raised: working to a door frame, a transition profile
 * where the floor finish changes. Neither is in a room book — the first needs
 * the door width, the second needs *both* rooms and their finishes. They are
 * the reason openings became objects of the building model.
 *
 * These live next to the surface definitions rather than in a module of their
 * own, by decision: a
 * linkage inside one trade module has to be rebuilt by the next one, and a
 * linkage as its own module would have to produce positions that belong to
 * other trades. The relation sits in the shared model; the rules that read it
 * sit with the trade that bills them.
 */

export interface RelationDefinition {
  key: RelationKey;
  title: string;
  positionNumber: string;
  trade: TradeKey;
  /**
   * Which relation this reads.
   *
   * `doorsOfRoom` bills per room, from the doors that touch it.
   * `finishChange` bills per doorway where the two rooms differ.
   * `fixtures` bills per fixture in one component of a room.
   */
  relation: 'doorsOfRoom' | 'finishChange' | 'fixtures';
  measures: readonly MeasureKey[];
  /** For `doorsOfRoom`: only rooms with this floor finish. */
  selector?: { finishFloor: string };
  /** For `fixtures`: which component of the room they sit in. */
  component?: Component;
}

/**
 * The two cases that prove the pattern.
 *
 * Working to a frame is billed per running metre of frame width, per piece, or
 * as a lump sum — and §6.8's own example says why that cannot be hardcoded:
 * twelve doors of 0,89 m are 10,68 m or 12 Stk, same data, different numbers.
 */
export const RELATIONS: readonly RelationDefinition[] = [
  {
    key: 'frameWork',
    title: '05',
    positionNumber: '0050',
    trade: 'floorCovering',
    relation: 'doorsOfRoom',
    measures: ['laenge', 'stueck', 'pauschal'],
    selector: { finishFloor: FINISH.carpet },
  },
  {
    key: 'transitionProfile',
    title: '05',
    positionNumber: '0060',
    trade: 'floorCovering',
    relation: 'finishChange',
    // No area: a profile has a length and a count, nothing else.
    measures: ['laenge', 'stueck', 'pauschal'],
  },
  {
    key: 'floorFixtureWork',
    title: '05',
    positionNumber: '0070',
    trade: 'floorCovering',
    relation: 'fixtures',
    component: 'boden',
    // Counted, or a lump sum. Not by length: cutting a covering around a
    // drain has no length anyone wrote down.
    measures: ['stueck', 'pauschal'],
  },
  {
    key: 'ceilingFixtureWork',
    title: '04',
    positionNumber: '0030',
    trade: 'paint',
    relation: 'fixtures',
    component: 'decke',
    measures: ['stueck', 'pauschal'],
  },
];

export const RELATION_LABEL: Record<RelationKey, string> = {
  frameWork: 'Anarbeiten an Zarge',
  transitionProfile: 'Übergangsprofil',
  floorFixtureWork: 'Anarbeiten an Einbauten im Boden',
  ceilingFixtureWork: 'Anarbeiten an Einbauten in der Decke',
};

export function relationKey(key: RelationKey): string {
  return `${MODULE_KEY}:${key}`;
}

/** The measure in force for a relation position. */
export type RelationUnits = Partial<Record<RelationKey, MeasureKey>>;

export function relationMeasure(definition: RelationDefinition, units: RelationUnits): MeasureKey {
  const stored = units[definition.key];
  return stored && definition.measures.includes(stored)
    ? stored
    : (definition.measures[0] as MeasureKey);
}

/** How one door counts towards a measure, or `null` when the data is short. */
function doorAmount(opening: BuildingOpening, measure: MeasureKey): number | null {
  if (measure === 'stueck') return 1;
  if (measure === 'laenge') return opening.width;
  return null;
}

/**
 * One row of the breakdown: one opening.
 *
 * Per door, not per room — a door is the subject of the quantity, and a row
 * that sums several doors hides the one whose width is wrong.
 */
interface RelationRow {
  /** What the row is about: an opening, or a fixture. */
  subject: { kind: 'tuer'; opening: BuildingOpening } | { kind: 'einbau'; fixture: Fixture };
  /** The room the row is attributed to, for grouping and the storey. */
  room: Room;
  amount: number;
}

function describe(opening: BuildingOpening): string {
  const where = opening.rooms.join(' → ');
  return `${opening.id}${where ? ` (${where})` : ''}`;
}

interface RelationResult {
  rows: RelationRow[];
  /** Openings that had to be left out, with the reason. */
  skipped: string[];
}

/** Rows for „working to a frame": one per door of a qualifying room. */
function doorsOfRoomRows(
  definition: RelationDefinition,
  rooms: readonly Room[],
  openings: readonly BuildingOpening[],
  measure: MeasureKey,
): RelationResult {
  const rows: RelationRow[] = [];
  const skipped: string[] = [];

  for (const room of rooms) {
    if (definition.selector && room.finishFloor !== definition.selector.finishFloor) continue;

    for (const door of doorsOf(room.id, openings)) {
      const value = doorAmount(door, measure === 'pauschal' ? 'laenge' : measure);
      if (value == null) {
        // A door without a width cannot contribute a metre. Not counted as
        // zero — the planner has to go and get the width.
        skipped.push(`${describe(door)} in ${room.id}: Breite fehlt`);
        continue;
      }
      rows.push({ subject: { kind: 'tuer', opening: door }, room, amount: value });
    }
  }

  return { rows, skipped };
}

/**
 * Rows for a transition profile: one per doorway where the finish changes.
 *
 * Attributed to the first of the two rooms, which is a convention and is said
 * so in the formula — a profile belongs to the doorway, and a doorway is not a
 * room. Naming both rooms in the row keeps it checkable either way.
 */
function finishChangeRows(
  rooms: readonly Room[],
  openings: readonly BuildingOpening[],
  measure: MeasureKey,
): RelationResult {
  const byId = new Map(rooms.map((room) => [room.id, room]));
  const rows: RelationRow[] = [];
  const skipped: string[] = [];

  for (const change of finishChanges(rooms, openings)) {
    const room = byId.get(change.roomA);
    if (!room) continue;
    const value = doorAmount(change.opening, measure === 'pauschal' ? 'laenge' : measure);
    if (value == null) {
      skipped.push(`${describe(change.opening)}: Breite fehlt`);
      continue;
    }
    rows.push({ subject: { kind: 'tuer', opening: change.opening }, room, amount: value });
  }

  return { rows, skipped };
}

/**
 * Rows for fixtures: one per fixture in the given component.
 *
 * A fixture with a count of three is one row of three, not three rows — the
 * source counted rather than listed, and inventing ids for the other two would
 * put identifiers in the breakdown that exist nowhere else.
 */
function fixtureRows(
  definition: RelationDefinition,
  rooms: readonly Room[],
  fixtures: readonly Fixture[],
  measure: MeasureKey,
): RelationResult {
  const rows: RelationRow[] = [];
  const skipped: string[] = [];
  if (!definition.component) return { rows, skipped };

  for (const room of rooms) {
    if (definition.selector && room.finishFloor !== definition.selector.finishFloor) continue;
    for (const fixture of fixturesIn(room.id, definition.component, fixtures)) {
      // Only counted, so the count is always available — a fixture row exists
      // because the source wrote it.
      const amount = measure === 'stueck' || measure === 'pauschal' ? fixture.count : null;
      if (amount == null) {
        skipped.push(`${fixture.kind} ${fixture.id} in ${room.id}: ${measure} nicht bestimmbar`);
        continue;
      }
      rows.push({ subject: { kind: 'einbau', fixture }, room, amount });
    }
  }

  return { rows, skipped };
}

export interface RelationInput {
  rooms: readonly Room[];
  openings: readonly BuildingOpening[];
  /** The building model's fixtures. Empty means no fixture positions at all. */
  fixtures?: readonly Fixture[];
  rules: RuleSet;
  prices: PriceSet;
  templates: TemplateSet;
  units: RelationUnits;
}

function formulaFor(definition: RelationDefinition, measure: MeasureKey): string {
  const basis =
    definition.relation === 'fixtures'
      ? `Stückzahl = Anzahl der Einbauten im Bauteil ${definition.component ?? ''}`
      : definition.relation === 'doorsOfRoom'
        ? measure === 'stueck'
          ? 'Stückzahl = Anzahl der Türen des Raums'
          : 'Länge = Summe der Zargenbreiten der Türen des Raums'
        : measure === 'stueck'
          ? 'Stückzahl = Anzahl der Türen mit Belagswechsel'
          : 'Länge = lichte Breite je Tür mit Belagswechsel';

  const note =
    definition.relation === 'finishChange'
      ? ' · je Durchgang, dem erstgenannten Raum zugeordnet'
      : definition.relation === 'fixtures'
        ? ' · Flächenabzug nur, wenn die Schwelle in den Regeln gesetzt ist'
        : '';

  if (measure !== 'pauschal') return `${basis}${note}`;
  return `Pauschal = 1 psch · Grundlage: ${basis}${note}`;
}

/**
 * Relation positions from the building model.
 *
 * Produces nothing at all when there are no openings with the data they need —
 * an empty position with quantity 0 would appear in the LV as if it had been
 * measured.
 */
export function generateRelations(input: RelationInput): PositionProposal[] {
  const { rooms, openings, prices, templates, units } = input;
  const proposals: PositionProposal[] = [];

  for (const definition of RELATIONS) {
    const measure = relationMeasure(definition, units);
    const { rows, skipped } =
      definition.relation === 'doorsOfRoom'
        ? doorsOfRoomRows(definition, rooms, openings, measure)
        : definition.relation === 'fixtures'
          ? fixtureRows(definition, rooms, input.fixtures ?? [], measure)
          : finishChangeRows(rooms, openings, measure);

    if (rows.length === 0) continue;

    const contributions: Contribution[] = rows.map((row) => ({
      // The row says what it is about, so the breakdown can label its columns.
      subjectKind: row.subject.kind,
      roomId: row.subject.kind === 'tuer' ? row.subject.opening.id : row.subject.fixture.id,
      roomName:
        row.subject.kind === 'tuer'
          ? `${row.room.name} · ${row.subject.opening.rooms.join(' → ')}`
          : `${row.room.name} · ${row.subject.fixture.kind}`,
      storey: row.room.storey,
      // Not a surface quantity: these stay null rather than carrying a number
      // that has nothing to do with the result.
      floorArea: null,
      perimeter: null,
      height: null,
      effectiveHeight: null,
      base: round2(row.amount),
      deduction: 0,
      quantity: round2(row.amount),
    }));

    const total = MEASURES[measure].additive
      ? round2(contributions.reduce((sum, row) => sum + row.quantity, 0))
      : 1;

    const template = templates[definition.key];
    const rooms_ = [...new Set(rows.map((row) => row.room.id))].join(', ');
    const fill = (text: string) =>
      text.replace(/\{Räume\}/g, rooms_).replace(/\{Türen\}/g, String(rows.length));

    proposals.push({
      key: relationKey(definition.key),
      titleKey: definition.title,
      titleName: TITLES.find((title) => title.key === definition.title)?.name ?? definition.title,
      positionNumber: definition.positionNumber,
      unit: MEASURES[measure].unit,
      shortText: template ? fill(template.shortText) : RELATION_LABEL[definition.key],
      longText: template ? fill(template.longText) : '',
      quantity: total,
      unitPrice: prices[definition.key] ?? null,
      contributions,
      skipped,
      formula: formulaFor(definition, measure),
    });
  }

  return proposals;
}

/** What a relation position needs that a room list alone cannot give. */
export function relationRequirements(): string[] {
  return [
    'Türliste mit „von Raum" und „nach Raum" — ohne beide Räume entsteht kein Übergangsprofil.',
    'Lichte Türbreite — ohne sie bleibt die Länge offen; sie wird nicht geschätzt.',
  ];
}

/** Every relation position offers at least a length, a count and a lump sum. */
export function relationChoices(key: RelationKey): readonly MeasureKey[] {
  return RELATIONS.find((definition) => definition.key === key)?.measures ?? ['pauschal'];
}

export type { RelationKey };
export { RELATION_KEYS };
