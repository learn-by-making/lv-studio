import { fmt } from '@lv-studio/lv-model';
import type { FieldRequirement } from '@lv-studio/module-api';
import { contributionMeasure } from './calc.js';
import {
  type CalcKind,
  DEFINITIONS,
  type DefinitionKey,
  type PositionDefinition,
  type SelectorField,
} from './definitions.js';
import { READ_WITHOUT_POSITION } from './finishes.js';
import { MEASURES, type MeasureKey } from './measures.js';
import { ROOM_FIELD_LABEL, type RoomField } from './rooms.js';
import type { RuleSet, TradeKey } from './rules.js';
import { TRADES } from './rules.js';
import { FINISH_LABEL } from './templates.js';
import { defaultUnits, measureFor, type UnitSet } from './units.js';

/**
 * What has to be measured, derived from what will be calculated.
 *
 * This is the module's own knowledge turned inside out. `calcRoom` consumes a
 * perimeter and a clear height to produce a wall area; read the other way
 * round, that says: *if you want plaster positions, measure the perimeter and
 * the clear height per room.*
 *
 * Until now that knowledge only existed inside the generator, where it is
 * useful exactly once — after someone has already measured the wrong things.
 */

/**
 * Which room fields a calculation consumes, per surface and per measure.
 *
 * Two axes, because both decide: the surface says *what* is measured, the
 * measure says *in which dimension*. A screed billed by area needs the floor
 * area; billed by volume it needs the same area plus a thickness — and that one
 * is a rule value, so it adds no column. Billed as a lump sum it needs nothing
 * measured at all.
 */
const FIELDS_PER_CALC: Record<Exclude<MeasureKey, 'pauschal'>, Record<CalcKind, RoomField[]>> = {
  flaeche: {
    floor: ['floorArea'],
    ceiling: ['floorArea'],
    wallPlaster: ['perimeter', 'height', 'openings', 'finishCeiling'],
    wallPaint: ['perimeter', 'height', 'openings'],
    // The tiling height comes from the rule set, not from the room.
    wallTile: ['perimeter', 'openings'],
    // A skirting has no billable area; `flaeche` is not offered for it.
    skirtingTile: [],
    skirtingWood: [],
  },
  laenge: {
    floor: [],
    ceiling: [],
    wallPlaster: [],
    wallPaint: [],
    wallTile: [],
    skirtingTile: ['perimeter', 'openings'],
    skirtingWood: ['perimeter', 'openings'],
  },
  volumen: {
    // The thickness is a rule, not a column: one build-up per project.
    floor: ['floorArea'],
    ceiling: [],
    wallPlaster: [],
    wallPaint: [],
    wallTile: [],
    skirtingTile: [],
    skirtingWood: [],
  },
  stueck: {
    // Nothing on a surface is counted. The relation positions are, and what
    // they need comes from the door list, not from the room list — so no
    // surface column follows from this choice.
    floor: [],
    ceiling: [],
    wallPlaster: [],
    wallPaint: [],
    wallTile: [],
    skirtingTile: [],
    skirtingWood: [],
  },
};

/** Fields every room list needs, whatever is measured in it. */
const IDENTITY_FIELDS: RoomField[] = ['number', 'name', 'storey'];

const UNITS: Partial<Record<RoomField, string>> = {
  floorArea: 'm²',
  perimeter: 'm',
  height: 'm',
};

const EXAMPLES: Record<RoomField, string> = {
  number: '1.02',
  name: 'Büro',
  storey: '1. OG',
  floorArea: '19,85',
  perimeter: '18,20',
  height: '2,75',
  finishFloor: 'Teppich',
  finishWall: 'Anstrich',
  finishCeiling: 'Abhangdecke',
  finishSkirting: 'Holz',
  openings: 'T 2,15; F 3,41 ×2',
  bauabschnitt: 'BA1',
};

/** What a field is for, where that is not obvious from its name. */
const NOTES: Partial<Record<RoomField, string>> = {
  openings:
    'Je Öffnung Art und Fläche: T für Tür, F für Fenster. Mehrfach gleiche mit ×n. Türen zählen auch für die Sockelabzüge.',
  height: 'Ohne lichte Höhe entfallen die Wandpositionen des Raums — sie werden nicht geschätzt.',
  finishCeiling:
    'Steuert zusätzlich, ob die Wandhöhe bis zur Rohdecke gerechnet wird (bei Abhangdecke).',
};

export function definitionsOf(keys: readonly DefinitionKey[]): PositionDefinition[] {
  return DEFINITIONS.filter((definition) => keys.includes(definition.key));
}

export function definitionsOfTrades(trades: readonly TradeKey[]): PositionDefinition[] {
  return DEFINITIONS.filter((definition) => trades.includes(definition.trade));
}

/**
 * The fields a room list needs so that the chosen positions can be produced.
 *
 * Every entry carries **who needs it**, because that is what makes the answer
 * checkable: a planner who sees "Umfang — für Putz Wand, Anstrich Wand,
 * Fliesensockel" can decide whether those positions are in scope at all.
 */
export function requiredFields(
  definitions: readonly PositionDefinition[],
  units: UnitSet = defaultUnits(),
): FieldRequirement[] {
  const needed = new Map<RoomField, Set<string>>();

  const add = (field: RoomField, by: string) => {
    const entry = needed.get(field) ?? new Set<string>();
    entry.add(by);
    needed.set(field, entry);
  };

  for (const field of IDENTITY_FIELDS) add(field, 'Zuordnung und Gruppierung');

  for (const definition of definitions) {
    const label = FINISH_LABEL[definition.key];
    const measure = measureFor(definition.key, units);
    // A lump sum measures nothing, but its rooms still have to be *found* —
    // the selector column stays, the measurements go.
    const basis = contributionMeasure(definition.measures, measure);
    if (basis !== null && measure !== 'pauschal') {
      for (const field of FIELDS_PER_CALC[basis][definition.calc]) add(field, label);
    }
    if (definition.selector) add(definition.selector.field, label);
  }

  // Keep the order a room book is usually written in, not insertion order.
  const order: RoomField[] = [
    'number',
    'name',
    'storey',
    'floorArea',
    'perimeter',
    'height',
    'finishFloor',
    'finishWall',
    'finishCeiling',
    'finishSkirting',
    'openings',
  ];

  return order
    .filter((field) => needed.has(field))
    .map((field) => {
      const usedBy = [...(needed.get(field) as Set<string>)];
      const unit = UNITS[field];
      const note = NOTES[field];
      return {
        field,
        label: ROOM_FIELD_LABEL[field],
        ...(unit ? { unit } : {}),
        // Identity fields and anything a calculation consumes are required;
        // nothing here is decorative.
        required: true,
        usedBy,
        ...(note ? { note } : {}),
        example: EXAMPLES[field],
      };
    });
}

export interface TakeoffBrief {
  /**
   * The positions this template would make possible, with the unit each will
   * be billed in — a filled-in list measured for m² does not fit a position
   * settled by volume, so the template has to say which it is.
   */
  positions: {
    key: string;
    label: string;
    title: string;
    unit: string;
    /** The planner's word for the measure, e.g. „Fläche" or „pauschal". */
    measure: string;
  }[];
  fields: FieldRequirement[];
  /**
   * The rule values that will be applied, with their confirmation state.
   *
   * `trade` is part of it because two trades can carry rules with the same
   * label — plaster and paint both deduct openings in wall areas, at different
   * thresholds. Without the trade the list reads as a duplicate.
   */
  rules: {
    key: string;
    trade: string;
    label: string;
    value: string;
    unit: string;
    confirmed: boolean;
  }[];
  /** Which finish names the generator recognises, per surface. */
  vocabulary: { field: string; label: string; values: string[] }[];
}

/**
 * Everything a takeoff template needs to say, for one selection of trades.
 *
 * The vocabulary matters as much as the fields: a room list that says
 * "Teppichboden" where the rules say "Teppich" produces no carpet position at
 * all, silently. Handing the accepted words over in advance is cheaper than
 * detecting the mismatch afterwards.
 */
export function takeoffBrief(
  trades: readonly TradeKey[],
  rules: RuleSet,
  units: UnitSet = defaultUnits(),
): TakeoffBrief {
  const definitions = definitionsOfTrades(trades);
  // Only the rules the chosen measures actually consume. The screed thickness
  // is irrelevant until someone bills by volume, and listing it anyway would
  // ask the planner to confirm a number that changes nothing.
  const usesVolume = definitions.some(
    (definition) => measureFor(definition.key, units) === 'volumen',
  );
  const ruleEntries = TRADES.filter((trade) => trades.includes(trade.key))
    .flatMap((trade) => trade.rules.map((key) => ({ key, trade: trade.label })))
    .filter((entry) => entry.key !== 'screedThickness' || usesVolume);

  /**
   * Which words the generator recognises for one field.
   *
   * Two sources, and both belong on the sheet: the values a definition
   * *selects* on, and values the calculation *reads* without producing a
   * position of their own — `Abhangdecke` is the case that matters, because it
   * decides whether the wall height runs up to the slab.
   */
  const vocabularyFor = (field: SelectorField) => [
    ...new Set([
      ...definitions
        .filter((definition) => definition.selector?.field === field)
        .map((definition) => definition.selector?.value as string),
      ...(READ_WITHOUT_POSITION[field] ?? []),
    ]),
  ];

  return {
    positions: definitions.map((definition) => {
      const measure = measureFor(definition.key, units);
      return {
        key: definition.key,
        label: FINISH_LABEL[definition.key],
        title: definition.title,
        unit: MEASURES[measure].unit,
        measure: MEASURES[measure].label,
      };
    }),
    fields: requiredFields(definitions, units),
    rules: ruleEntries.map((entry) => ({
      key: entry.key,
      trade: entry.trade,
      label: rules[entry.key].label,
      value: fmt(rules[entry.key].value),
      unit: rules[entry.key].unit,
      confirmed: rules[entry.key].confirmed,
    })),
    vocabulary: (['finishFloor', 'finishWall', 'finishCeiling', 'finishSkirting'] as const)
      .map((field) => ({
        field,
        label: ROOM_FIELD_LABEL[field],
        values: vocabularyFor(field),
      }))
      .filter((entry) => entry.values.length > 0),
  };
}
