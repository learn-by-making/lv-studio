import type { Room } from '@lv-studio/lv-model';
import type { MeasureKey } from './measures.js';
import type { TradeKey } from './rules.js';

/**
 * The finish vocabulary of the room list. These strings come from the source
 * file, so they are German and they are data, not identifiers — the column
 * mapping and the synonym table are what tolerate spelling variants.
 */
export const FINISH = {
  screed: 'Estrich',
  tiles: 'Fliesen',
  carpet: 'Teppich',
  linoleum: 'Linoleum',
  rubber: 'Kautschuk',
  paint: 'Anstrich',
  wallTiles: 'Wandfliesen',
  plaster: 'Putz',
  suspendedCeiling: 'Abhangdecke',
  tileSkirting: 'Fliesensockel',
  woodSkirting: 'Holz',
} as const;

/** Titles of the LV this module produces, in LV order. */
export const TITLES: readonly { key: string; name: string }[] = [
  { key: '01', name: 'Estricharbeiten' },
  { key: '02', name: 'Putzarbeiten' },
  { key: '03', name: 'Fliesenarbeiten' },
  { key: '04', name: 'Malerarbeiten' },
  { key: '05', name: 'Bodenbelagsarbeiten' },
];

/** Which geometric quantity a position is measured in. */
export type CalcKind =
  | 'floor'
  | 'ceiling'
  | 'wallPlaster'
  | 'wallPaint'
  | 'wallTile'
  | 'skirtingTile'
  | 'skirtingWood';

export type DefinitionKey =
  | 'screed'
  | 'screedSealed'
  | 'plasterWall'
  | 'plasterCeiling'
  | 'floorTiles'
  | 'wallTiles'
  | 'tileSkirting'
  | 'paintWall'
  | 'paintCeiling'
  | 'carpet'
  | 'linoleum'
  | 'rubber'
  | 'woodSkirting';

/**
 * Keys of the relation positions — quantities that come out of a relation
 * between rooms rather than out of one room. Defined here with the other keys
 * so the text and price sets can be typed over both without a cycle.
 */
export const RELATION_KEYS = [
  'frameWork',
  'transitionProfile',
  'floorFixtureWork',
  'ceilingFixtureWork',
] as const;
export type RelationKey = (typeof RELATION_KEYS)[number];

export interface PositionDefinition {
  key: DefinitionKey;
  /** Title the position lands in. */
  title: string;
  /** Position part of the OZ. Gaps of 10 leave room for manual insertions. */
  positionNumber: string;
  /**
   * Which surface is measured. Not the planner's choice: a wall position
   * measures the wall.
   */
  calc: CalcKind;
  /**
   * In which dimensions this position may be billed — **first entry is the
   * default**, and it is the unit the position had before the unit became
   * the planner's choice.
   *
   * Only what the source data can actually support is listed. There is no
   * number for „m³ Sockelleiste", and an invented one would be worse than a
   * missing option. The two ways out are a manual position (everything free,
   * because nothing is calculated) and the own rules of the Eigene Einstellungen (was the block „Eigene Regeln“).
   */
  measures: readonly MeasureKey[];
  trade: TradeKey;
  /**
   * Which room field and value select this position, or undefined for every
   * room.
   *
   * Declarative rather than a predicate on purpose: a closure can be run but
   * not read, and this has to be *read* — to work out which columns a room
   * list must contain before anyone has measured anything. See
   * `requirements.ts`.
   */
  selector?: { field: SelectorField; value: string };
}

/** Room fields a definition may select on. */
export type SelectorField = 'finishFloor' | 'finishWall' | 'finishCeiling' | 'finishSkirting';

/** Does this definition apply to this room? */
export function matches(definition: PositionDefinition, room: Room): boolean {
  if (!definition.selector) return true;
  return room[definition.selector.field] === definition.selector.value;
}

/**
 * One definition per finish, which is what makes the result readable: a planner
 * expects one position per trade and finish, with the rooms behind it.
 */
export const DEFINITIONS: readonly PositionDefinition[] = [
  {
    key: 'screed',
    title: '01',
    positionNumber: '0010',
    measures: ['flaeche', 'volumen', 'pauschal'],
    calc: 'floor',
    trade: 'screed',
  },
  {
    key: 'screedSealed',
    title: '01',
    positionNumber: '0020',
    measures: ['flaeche', 'pauschal'],
    calc: 'floor',
    trade: 'screed',
    selector: { field: 'finishFloor', value: FINISH.screed },
  },
  {
    key: 'plasterWall',
    title: '02',
    positionNumber: '0010',
    measures: ['flaeche', 'pauschal'],
    calc: 'wallPlaster',
    trade: 'plaster',
    selector: { field: 'finishWall', value: FINISH.paint },
  },
  {
    key: 'plasterCeiling',
    title: '02',
    positionNumber: '0020',
    measures: ['flaeche', 'pauschal'],
    calc: 'ceiling',
    trade: 'plaster',
    selector: { field: 'finishCeiling', value: FINISH.plaster },
  },
  {
    key: 'floorTiles',
    title: '03',
    positionNumber: '0010',
    measures: ['flaeche', 'pauschal'],
    calc: 'floor',
    trade: 'tile',
    selector: { field: 'finishFloor', value: FINISH.tiles },
  },
  {
    key: 'wallTiles',
    title: '03',
    positionNumber: '0020',
    measures: ['flaeche', 'pauschal'],
    calc: 'wallTile',
    trade: 'tile',
    selector: { field: 'finishWall', value: FINISH.wallTiles },
  },
  {
    key: 'tileSkirting',
    title: '03',
    positionNumber: '0030',
    measures: ['laenge', 'pauschal'],
    calc: 'skirtingTile',
    trade: 'tile',
    selector: { field: 'finishSkirting', value: FINISH.tileSkirting },
  },
  {
    key: 'paintWall',
    title: '04',
    positionNumber: '0010',
    measures: ['flaeche', 'pauschal'],
    calc: 'wallPaint',
    trade: 'paint',
    selector: { field: 'finishWall', value: FINISH.paint },
  },
  {
    key: 'paintCeiling',
    title: '04',
    positionNumber: '0020',
    measures: ['flaeche', 'pauschal'],
    calc: 'ceiling',
    trade: 'paint',
    selector: { field: 'finishCeiling', value: FINISH.plaster },
  },
  {
    key: 'carpet',
    title: '05',
    positionNumber: '0010',
    measures: ['flaeche', 'pauschal'],
    calc: 'floor',
    trade: 'floorCovering',
    selector: { field: 'finishFloor', value: FINISH.carpet },
  },
  {
    key: 'linoleum',
    title: '05',
    positionNumber: '0020',
    measures: ['flaeche', 'pauschal'],
    calc: 'floor',
    trade: 'floorCovering',
    selector: { field: 'finishFloor', value: FINISH.linoleum },
  },
  {
    key: 'rubber',
    title: '05',
    positionNumber: '0030',
    measures: ['flaeche', 'pauschal'],
    calc: 'floor',
    trade: 'floorCovering',
    selector: { field: 'finishFloor', value: FINISH.rubber },
  },
  {
    key: 'woodSkirting',
    title: '05',
    positionNumber: '0040',
    measures: ['laenge', 'pauschal'],
    calc: 'skirtingWood',
    trade: 'floorCovering',
    selector: { field: 'finishSkirting', value: FINISH.woodSkirting },
  },
];

export function definitionByKey(key: string): PositionDefinition | undefined {
  return DEFINITIONS.find((d) => d.key === key);
}
