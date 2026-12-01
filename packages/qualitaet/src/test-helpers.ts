/** Test helpers: positions from inline texts, the demo LVs. Not exported from the package. */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importGaeb } from '@lv-studio/gaeb';
import type { Contribution, Position } from '@lv-studio/lv-model';

export const EXAMPLES = join(import.meta.dirname, '..', '..', '..', 'beispiele');

export function demoLv(file: string) {
  return importGaeb(readFileSync(join(EXAMPLES, file), 'utf8'), file);
}

export const GLASHUETTE = 'atelierhaus-glashuette/03_Fremd-LV_Bodenbelag_Glashuette.X81';
export const NORDTOR = 'feuerwache-nordtor/01_LV_Trockenbau_Nordtor.X83';

export function pos(
  oz: string,
  short: string,
  long: string,
  extra: Partial<Position> = {},
): Position {
  const title = oz.split('.').slice(0, -1).join('.') || '01';
  return {
    key: `t:${oz}`,
    oz,
    title,
    unit: 'm²',
    source: { shortText: short, longText: long, quantity: 10 },
    unitPrice: null,
    contributions: [],
    skipped: [],
    formula: 'von Hand',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    manual: true,
    ...extra,
  };
}

export function line(
  roomId: string,
  quantity: number,
  geometry: boolean,
  kind: Contribution['subjectKind'] = 'raum',
): Contribution {
  return {
    subjectKind: kind,
    roomId,
    roomName: roomId,
    storey: 'EG',
    floorArea: geometry ? 20 : null,
    perimeter: geometry ? 18 : null,
    height: geometry ? 2.75 : null,
    effectiveHeight: geometry ? 2.75 : null,
    base: quantity,
    deduction: 0,
    quantity,
  };
}
