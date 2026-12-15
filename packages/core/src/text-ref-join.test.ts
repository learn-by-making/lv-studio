import { longTextOf, type Position, resolveTextRefs, textRefToken } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { carryManual } from './merge.js';
import { joinTeilLvs } from './teil-lv.js';

/**
 * NE11.1: a reference in a position's text („Ausführung wie Pos. …“) survives a Teil-LV joined under a new
 * Gliederungspunkt of the top level and a regeneration that keeps the manual layer. Fictional data only.
 */
function pos(key: string, oz: string, title: string, extra: Partial<Position> = {}): Position {
  return {
    key,
    oz,
    title,
    unit: 'm',
    source: { shortText: `Sockelleiste ${key}`, longText: 'Sockelleiste aus Holz (fiktiv).', quantity: 20 },
    unitPrice: null,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    module: 'flaechen',
    ...extra,
  };
}

const wording = (key: string) => `Ausführung wie Pos. ${textRefToken(key)}, jedoch Eiche statt Buche.`;
const date = '2026-12-10T10:00:00.000Z';

describe('a reference in a text joined as Teil-LV (NE11.1)', () => {
  it('points to the same position with the OZ it has under the new Gliederungspunkt', () => {
    const floors = {
      from: { block: 'wf-a/lv-3', name: 'Teil-LV Böden' },
      titles: [{ key: '1', name: 'Sockel' }],
      positions: [
        pos('base', '1.0010', '1'),
        // Set by hand in the Teil-LV: it arrives as the source value.
        pos('ref', '1.0020', '1', {
          overrides: { longText: { value: wording('base'), original: 'Sockelleiste aus Holz (fiktiv).', date, reason: 'Bezugsposition übernommen' } },
        }),
      ],
    };
    const doors = { from: { block: 'wf-b/lv-4', name: 'Teil-LV Türen' }, titles: [{ key: '1', name: 'Türen' }], positions: [pos('door', '1.0010', '1')] };
    const r = joinTeilLvs([], [floors, doors], 'LV');
    const all = r.nested.flatMap((n) => n.positions);
    const referring = all.find((p) => p.key === 'ref') as Position;
    expect(all.find((p) => p.key === 'base')?.oz).toBe('1.1.0010');
    expect(resolveTextRefs(longTextOf(referring), all)).toBe('Ausführung wie Pos. 1.1.0010, jedoch Eiche statt Buche.');
  });

  it('a regeneration keeps the adopted text with its link (carryManual)', () => {
    const before = [
      pos('base', '1.0010', '1'),
      pos('ref', '1.0020', '1', {
        overrides: { longText: { value: wording('base'), original: 'Sockelleiste aus Holz (fiktiv).', date, reason: 'Bezugsposition übernommen' } },
      }),
    ];
    // The new run numbers differently; the keys stay.
    const fresh = [pos('base', '1.0030', '1'), pos('ref', '1.0040', '1')];
    const all = carryManual({ titles: [{ key: '1', name: 'Sockel' }], positions: fresh }, before).positions;
    const referring = all.find((p) => p.key === 'ref') as Position;
    expect(referring.overrides.longText?.value).toBe(wording('base'));
    expect(resolveTextRefs(longTextOf(referring), all)).toBe('Ausführung wie Pos. 1.0030, jedoch Eiche statt Buche.');
  });
});
