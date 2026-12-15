import { describe, expect, it } from 'vitest';
import { unitFromHeading } from './generate.js';

/**
 * What is left of the first list engine (before KA6): the unit of a heading. Positions come from the
 * Positionsfächer (`faecher.test.ts`). Recognising the kind of a table (`detect.ts`, `kinds.ts`,
 * `demo.ts`) went in NE1.4: nothing read it but tests.
 */

describe('the unit of a heading', () => {
  it('is what stands in brackets at its end, never read from the values', () => {
    expect(unitFromHeading('Länge [m]')).toBe('m');
    expect(unitFromHeading('Breite (mm)')).toBe('mm');
    expect(unitFromHeading('Bemerkung')).toBeNull();
  });
});
