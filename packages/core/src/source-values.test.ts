import type { Position } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import {
  confirmSourceValues,
  sourceValueChanges,
  sourceValueSnapshot,
  mergeSourceValues,
} from './source-values.js';

function pos(key: string, oz: string, quantity: number, extra: Partial<Position> = {}): Position {
  return {
    key,
    oz,
    title: oz.split('.')[1] as string,
    unit: 'm²',
    source: { shortText: `Text ${key}`, longText: '', quantity },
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

const before = [pos('a', '1.01.0010', 100), pos('b', '1.01.0020', 50), pos('c', '1.02.0010', 7)];

describe('neue Quellwerte', () => {
  it('a first load has nothing to acknowledge', () => {
    expect(sourceValueChanges({}, before)).toEqual([]);
  });

  it('lists changed, new and dropped values with the difference', () => {
    const snapshot = sourceValueSnapshot(before);
    const after = [pos('a', '1.01.0010', 120), pos('c', '1.02.0010', 7), pos('d', '1.02.0020', 3)];
    const diff = sourceValueChanges(snapshot, after);
    expect(diff).toContainEqual(
      expect.objectContaining({
        key: 'a',
        field: 'quantity',
        before: 100,
        next: 120,
        difference: 20,
        kind: 'geaendert',
      }),
    );
    expect(diff).toContainEqual(expect.objectContaining({ key: 'd', kind: 'neu', before: null }));
    expect(diff).toContainEqual(expect.objectContaining({ key: 'b', kind: 'entfallen', next: null }));
    expect(diff.some((x) => x.key === 'c')).toBe(false);
  });

  it('ignores hand positions and does not call a planner deletion „entfallen"', () => {
    const snapshot = sourceValueSnapshot(before);
    const after = [
      pos('a', '1.01.0010', 100),
      pos('b', '1.01.0020', 50, { flags: { isRemoved: true }, deleted: { at: 'x' } }),
      pos('c', '1.02.0010', 7),
      pos('manual:1', '1.02.0030', 1, { manual: true }),
    ];
    expect(sourceValueChanges(snapshot, after)).toEqual([]);
  });

  it('keeps the oldest „vorher" and drops a value that moved back', () => {
    const first = sourceValueChanges(sourceValueSnapshot(before), [
      pos('a', '1.01.0010', 120),
      before[1] as Position,
      before[2] as Position,
    ]);
    const second = sourceValueChanges(
      sourceValueSnapshot([pos('a', '1.01.0010', 120), before[1] as Position, before[2] as Position]),
      [pos('a', '1.01.0010', 130), before[1] as Position, before[2] as Position],
    );
    const merged = mergeSourceValues(first, second);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ before: 100, next: 130, difference: 30 });
    const back = sourceValueChanges(
      sourceValueSnapshot([pos('a', '1.01.0010', 130), before[1] as Position, before[2] as Position]),
      before,
    );
    expect(mergeSourceValues(merged, back)).toEqual([]);
  });

  it('acknowledges all, per title or per row, with log rows', () => {
    const diff = sourceValueChanges(sourceValueSnapshot(before), [
      pos('a', '1.01.0010', 120),
      pos('b', '1.01.0020', 55),
      pos('c', '1.02.0010', 8),
    ]);
    const perRow = confirmSourceValues(diff, { key: 'a' });
    expect(perRow.offen).toHaveLength(2);
    expect(perRow.rows[0]).toMatchObject({ kind: 'Menge', before: '100,00', after: '120,00' });
    const perTitle = confirmSourceValues(perRow.offen, { title: '02' });
    expect(perTitle.offen.map((x) => x.key)).toEqual(['b']);
    expect(perTitle.text).toContain('Gliederungspunkt 02');
    expect(confirmSourceValues(diff, { alle: true }).offen).toEqual([]);
  });
});
