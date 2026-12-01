import { describe, expect, it } from 'vitest';
import { compareOz, composeOz, nextOzInTitle, parseOz, titleOf } from './oz.js';

describe('OZ', () => {
  it('pads each part to the mask width', () => {
    expect(composeOz({ lot: '1', title: '5', position: '10' })).toBe('1.05.0010');
  });

  it('round-trips through parse', () => {
    expect(parseOz('1.05.0010')).toEqual({ lot: '1', title: '05', position: '0010' });
    expect(titleOf('1.05.0010')).toBe('05');
  });

  it('rejects malformed input instead of guessing', () => {
    expect(parseOz('1.05')).toBeNull();
    expect(parseOz('01.ab.0010')).toBeNull();
    expect(titleOf('nonsense')).toBeNull();
  });

  it('sorts numerically per part', () => {
    const sorted = ['1.05.0100', '1.05.0090', '1.02.0010'].sort(compareOz);
    expect(sorted).toEqual(['1.02.0010', '1.05.0090', '1.05.0100']);
  });

  it('appends the next position at the end of its title, leaving gaps', () => {
    const existing = ['1.05.0010', '1.05.0020', '1.02.0010'];
    expect(nextOzInTitle(existing, { lot: '1', title: '05' })).toBe('1.05.0030');
  });

  it('starts a new title at the first step', () => {
    expect(nextOzInTitle(['1.05.0010'], { lot: '1', title: '07' })).toBe('1.07.0010');
  });

  it('never reuses a number below the highest one in use', () => {
    // A manual insert at 0015 must not push the next generated position onto it.
    const existing = ['1.05.0010', '1.05.0015'];
    expect(nextOzInTitle(existing, { lot: '1', title: '05' })).toBe('1.05.0020');
  });
});
