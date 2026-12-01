import type { SourceTable } from '@lv-studio/lv-model';

/**
 * A fictional wall list, in the shape an engineer's takeoff actually has.
 *
 * Every awkward thing in it is there on purpose:
 *
 * - **The thickness is only in the designation.** „STB-Wand 25" carries no
 *   thickness column, and the m³ cannot be had without reading it out — which
 *   is a reading, not a fact, and therefore a value the planner confirms.
 * - **Four designations over fifteen walls.** That is the whole argument for
 *   doing this by a factor table: four decisions, not fifteen.
 * - **One designation has no readable thickness** („Attika"), so those rows
 *   stay open in m³ and are reported rather than estimated.
 * - **Formwork covers two faces** that are specified separately, so the one m²
 *   figure has to be divided.
 * - **One wall has no formwork figure at all** — a missing quantity, never 0.
 *
 * Entirely fictional and derived from no real project.
 */
export const DEMO_WALL_FILE = 'Wandliste_Rohbau.csv';

export const demoWallList: SourceTable = {
  header: [
    'Bauteil',
    'Bezeichnung',
    'Geschoss',
    'Wandfläche m²',
    'Schalung m²',
    'Anschluss oben m',
    'Anschluss unten m',
    'Schalqualität innen',
    'Schalqualität außen',
    'Bemerkung',
  ],
  rows: [
    ['W-01', 'STB-Wand 25', 'KG', '42,50', '85,00', '17,00', '17,00', 'SB2', 'SB1', ''],
    ['W-02', 'STB-Wand 25', 'KG', '38,20', '76,40', '15,30', '15,30', 'SB2', 'SB1', ''],
    [
      'W-03',
      'STB-Wand 30',
      'KG',
      '51,00',
      '102,00',
      '20,40',
      '20,40',
      'SB2',
      'SB1',
      'Aufzugsschacht',
    ],
    ['W-04', 'STB-Wand 30', 'KG', '47,60', '95,20', '19,00', '19,00', 'SB2', 'SB1', ''],
    [
      'W-05',
      'STB-Wand 25',
      'EG',
      '36,00',
      '72,00',
      '14,40',
      '14,40',
      'SB3',
      'SB2',
      'Sichtbeton Foyer',
    ],
    ['W-06', 'STB-Wand 25', 'EG', '29,80', '59,60', '11,90', '11,90', 'SB3', 'SB2', ''],
    ['W-07', 'STB-Wand 20', 'EG', '24,30', '48,60', '12,20', '12,20', 'SB2', 'SB2', ''],
    ['W-08', 'STB-Wand 20', 'EG', '22,10', '44,20', '11,10', '11,10', 'SB2', 'SB2', ''],
    ['W-09', 'STB-Wand 25', '1. OG', '33,40', '66,80', '13,40', '13,40', 'SB2', 'SB1', ''],
    ['W-10', 'STB-Wand 25', '1. OG', '31,90', '63,80', '12,80', '12,80', 'SB2', 'SB1', ''],
    ['W-11', 'STB-Wand 20', '1. OG', '19,70', '39,40', '9,90', '9,90', 'SB2', 'SB2', ''],
    ['W-12', 'STB-Wand 20', '1. OG', '18,40', '36,80', '9,20', '9,20', 'SB2', 'SB2', ''],
    [
      'W-13',
      'Attika',
      'Dach',
      '14,60',
      '29,20',
      '18,20',
      '18,20',
      'SB2',
      'SB2',
      'Dicke siehe Detail',
    ],
    ['W-14', 'Attika', 'Dach', '12,10', '24,20', '15,10', '15,10', 'SB2', 'SB2', ''],
    [
      'W-15',
      'STB-Wand 30',
      'KG',
      '26,00',
      '',
      '10,40',
      '10,40',
      'SB2',
      'SB1',
      'Schalung fehlt noch',
    ],
  ],
};
