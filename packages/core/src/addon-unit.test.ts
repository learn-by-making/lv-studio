import type { Position } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { type Lv, setPositionKind, setAddOnTarget } from './lvedit.js';

/**
 * A Zulage in another unit than its base, or on a lump-sum base: the edit goes
 * through (the planner decides) and the log sentence says what is wrong.
 */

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

const lv = (...positions: Position[]): Lv => ({ titles: [], positions });

describe('Zulage: unit against its base', () => {
  const wall = pos('w', '01.0010', { unit: 'm²' });
  const edge = pos('k', '01.0020', { unit: 'm' });
  const psch = pos('p', '01.0030', { unit: 'psch' });

  it('sets the base and warns when the units differ', () => {
    const r = setPositionKind(lv(wall, edge), ['k'], 'zulage', { zulageZu: 'w' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lv.positions.find((p) => p.key === 'k')?.addOnTo).toBe('w');
    expect(r.text).toContain('Achtung');
    expect(r.text).toContain('m²');
  });

  it('warns on a lump-sum base through setzeZulageZu', () => {
    const z = pos('z', '01.0040', { kind: 'zulage', unit: 'psch' });
    const r = setAddOnTarget(lv(psch, z), ['z'], 'p');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.text).toContain('pauschal');
  });

  it('keeps the plain sentence when the units agree', () => {
    const z = pos('z', '01.0040', { kind: 'zulage', unit: 'm2' });
    const r = setAddOnTarget(lv(wall, z), ['z'], 'w');
    expect(r.ok && r.text).toBe('Zulage zu 01.0010: 01.0040');
  });
});
