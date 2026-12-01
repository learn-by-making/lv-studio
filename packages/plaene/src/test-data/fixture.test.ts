import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { floorPlanPdf } from './floor-plan.js';

const FILE = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  '..',
  'beispiele',
  'kulturspeicher-kranhafen',
  '07_Grundriss_EG_Vektor.pdf',
);

describe('Beispieldatei 07_Grundriss_EG_Vektor.pdf', () => {
  it('ist genau das, was der Generator schreibt', () => {
    const isNew = floorPlanPdf();
    // PLAENE_FIXTURE_SCHREIBEN=1 npx vitest run packages/plaene/src/test-data
    if (process.env.PLAENE_FIXTURE_SCHREIBEN === '1') writeFileSync(FILE, isNew);
    expect(Buffer.from(readFileSync(FILE)).equals(Buffer.from(isNew))).toBe(true);
  });
});
