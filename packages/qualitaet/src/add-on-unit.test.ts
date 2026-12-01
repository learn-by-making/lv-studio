import { describe, expect, it } from 'vitest';
import { checkAddOnUnit, textCheck } from './index.js';
import { pos } from './test-helpers.js';

/** A Zulage is priced per unit of its base: another unit, or a lump-sum base, is reported. */

const wall = pos('01.0010', 'GK-Wand', 'Ständerwand.', { unit: 'm²' });
const addOn = (unit: string, to = 't:01.0010') =>
  pos('01.0020', 'Zulage Kantenschutz', 'Zulage.', { kind: 'zulage', unit, addOnTo: to });

describe('zulageEinheit', () => {
  it('is quiet when the units agree, in any spelling', () => {
    expect(checkAddOnUnit([wall, addOn('m2')])).toEqual([]);
  });

  it('reports another unit with both units as evidence', () => {
    const [b, ...rest] = checkAddOnUnit([wall, addOn('m')]);
    expect(rest).toEqual([]);
    expect(b?.severity).toBe('auffaellig');
    expect(b?.text).toBe('01.0020: Zulage zu 01.0010 — andere Einheit');
    expect(b?.evidence).toEqual([
      { label: 'Einheit der Zulage', value: 'm' },
      { label: 'Einheit der Grundposition 01.0010', value: 'm²' },
    ]);
  });

  it('reports a lump-sum base', () => {
    const psch = pos('01.0030', 'Baustelleneinrichtung', '', { unit: 'psch' });
    const [b] = checkAddOnUnit([psch, addOn('psch', 't:01.0030')]);
    expect(b?.text).toContain('Grundposition pauschal');
  });

  it('leaves a Zulage without base to zulageOhneGrund', () => {
    expect(checkAddOnUnit([wall, addOn('m', 'weg')])).toEqual([]);
  });

  it('runs in the text check and can be switched off', () => {
    const onTo = textCheck([wall, addOn('m')]);
    expect(onTo.ran).toContain('zulageEinheit');
    expect(onTo.befunde.some((b) => b.check === 'zulageEinheit')).toBe(true);
    const outOf = textCheck([wall, addOn('m')], {
      regeln: {
        zulageEinheit: { label: '', value: null, unit: '', source: 'vorbelegt', confirmed: false },
      },
    });
    expect(outOf.notRun.map((n) => n.check)).toContain('zulageEinheit');
  });
});
