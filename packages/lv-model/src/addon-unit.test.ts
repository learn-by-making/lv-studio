import { describe, expect, it } from 'vitest';
import {
  unitsEqual,
  normalisedUnit,
  addOnUnitProblem,
  addOnUnitWarning,
} from './position-kind.js';
import type { Position } from './schema.js';

/** A Zulage is priced per unit of its base: same unit, and never on a lump sum. */

function pos(key: string, oz: string, extra: Partial<Position> = {}): Position {
  return {
    key,
    oz,
    title: '01',
    unit: 'm²',
    source: { shortText: `Text ${key}`, longText: '', quantity: 10 },
    unitPrice: 5,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    manual: true,
    ...extra,
  };
}

describe('einheitGleich: spellings of one unit', () => {
  it('reads m2 and m², St and Stück, psch and pauschal as one unit', () => {
    expect(unitsEqual('m2', 'm²')).toBe(true);
    expect(unitsEqual('qm', 'M²')).toBe(true);
    expect(unitsEqual('St', 'Stück')).toBe(true);
    expect(unitsEqual('Stk.', 'st')).toBe(true);
    expect(normalisedUnit('pauschal')).toBe('psch');
  });

  it('keeps different units apart and guesses nothing else', () => {
    expect(unitsEqual('m²', 'm')).toBe(false);
    expect(unitsEqual('m', 'lfm')).toBe(false);
    expect(unitsEqual('h', 'Std')).toBe(false);
  });

  it('never calls an empty unit equal', () => {
    expect(unitsEqual('', '')).toBe(false);
  });
});

describe('zulageEinheitProblem', () => {
  const wall = pos('w', '01.0010', { unit: 'm²' });

  it('is silent when the units agree, also in another spelling', () => {
    expect(
      addOnUnitProblem(pos('z', '01.0020', { kind: 'zulage', unit: 'm2' }), wall),
    ).toBeNull();
  });

  it('names both units and both OZ when they differ', () => {
    const z = pos('z', '01.0020', { kind: 'zulage', unit: 'm' });
    const text = addOnUnitProblem(z, wall);
    expect(text).toContain('01.0020');
    expect(text).toContain('01.0010');
    expect(text).toContain(' m,');
    expect(text).toContain('m²');
  });

  it('warns on a lump-sum base, whatever the Zulage says', () => {
    const psch = pos('p', '01.0030', { unit: 'psch' });
    expect(
      addOnUnitProblem(pos('z', '01.0020', { kind: 'zulage', unit: 'psch' }), psch),
    ).toContain('pauschal');
  });

  it('says nothing while the Zulage has no unit yet — missing is not different', () => {
    expect(addOnUnitProblem(pos('z', '01.0020', { kind: 'zulage', unit: '' }), wall)).toBeNull();
  });
});

describe('zulageEinheitWarnung: through the key of the base', () => {
  it('reads the current base and stays silent without one', () => {
    const wall = pos('w', '01.0010', { unit: 'm²' });
    const z = pos('z', '01.0020', { kind: 'zulage', unit: 'm', addOnTo: 'w' });
    expect(addOnUnitWarning(z, [wall, z])).toContain('Einheit');
    expect(addOnUnitWarning({ ...z, addOnTo: undefined }, [wall, z])).toBeNull();
    expect(addOnUnitWarning(pos('n', '01.0040'), [wall])).toBeNull();
  });
});
