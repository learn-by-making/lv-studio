import { diffRows } from '@lv-studio/core';
import { describe, expect, it } from 'vitest';
import { keyColumnChoices, rowLabel, STAND_ROWS_SHOWN, standComparisonView } from './stand-view.js';

const table = (header: string[], rows: string[][]) => ({ header, rows });

describe('standComparisonView', () => {
  const before = table(['Nr.', 'Raum', 'Fläche'], [
    ['0.01', 'Flur', '32,40'],
    ['0.02', 'Büro', '18,00'],
    ['0.03', 'WC', '4,00'],
  ]);
  const after = table(['Nr.', 'Raum', 'Fläche', 'Belag'], [
    ['0.01', 'Flur', '35,40', 'Linoleum'],
    ['0.02', 'Büro', '18,00', ''],
    ['0.04', 'Lager', '9,00', ''],
  ]);

  it('counts, labels by key, the changed cells and the added column', () => {
    const v = standComparisonView(diffRows(before, after, ['Nr.']));
    expect(v.keyed).toBe(true);
    expect(v.counts).toEqual({ added: 1, removed: 1, changed: 1, unchanged: 1, unkeyed: 0 });
    expect(v.columns).toEqual({ added: ['Belag'], removed: [] });
    expect(v.added.shown).toEqual([{ label: '0.04', byKey: true }]);
    expect(v.removed.shown).toEqual([{ label: '0.03', byKey: true }]);
    expect(v.changed.shown[0]).toMatchObject({ label: '0.01', cells: [{ column: 'Fläche', before: '32,40', after: '35,40' }] });
    expect(v.same).toBe(false);
  });

  it('without a key: only added and removed, labelled by their first filled cells', () => {
    const v = standComparisonView(diffRows(before, after, []));
    expect(v.keyed).toBe(false);
    expect(v.counts.changed).toBe(0);
    expect(v.changed.shown).toEqual([]);
    expect(v.added.shown.map((r) => r.label)).toContain('0.01 · Flur · 35,40');
    expect(v.added.shown.every((r) => !r.byKey)).toBe(true);
  });

  it('identical tables are the same', () => {
    const v = standComparisonView(diffRows(before, before, ['Nr.']));
    expect(v.same).toBe(true);
    expect(v.counts.unchanged).toBe(3);
  });

  it('a long list shows the first 50 and says how many more', () => {
    const many = table(['Nr.'], Array.from({ length: 120 }, (_, i) => [`R${i}`]));
    const v = standComparisonView(diffRows(table(['Nr.'], []), many, ['Nr.']));
    expect(v.added.shown).toHaveLength(STAND_ROWS_SHOWN);
    expect(v.added.more).toBe(70);
    expect(v.counts.added).toBe(120);
  });

  it('rows that could not be matched by key keep the reason and the side', () => {
    const a = table(['Nr.', 'Raum'], [['0.01', 'Flur'], ['', 'ohne Nummer']]);
    const b = table(['Nr.', 'Raum'], [['0.01', 'Flur'], ['0.01', 'doppelt']]);
    const v = standComparisonView(diffRows(a, b, ['Nr.']));
    expect(v.unkeyed.shown).toEqual(
      expect.arrayContaining([
        { label: 'ohne Nummer', byKey: false, side: 'before', reason: 'missing-key' },
        { label: '0.01 · doppelt', byKey: false, side: 'after', reason: 'duplicate-key' },
      ]),
    );
  });

  it('an empty row has an empty label', () => {
    expect(rowLabel({ index: 0, cells: { a: '', b: '' } }, [])).toEqual({ label: '', byKey: false });
  });
});

describe('keyColumnChoices', () => {
  it('the headings both tables have, each once, in the later table’s order', () => {
    expect(keyColumnChoices(table([' Nr.', 'Raum', 'Alt'], []), table(['Raum', 'Nr.', 'Raum', 'Neu'], []))).toEqual(['Raum', 'Nr.']);
  });
  it('nothing without both tables', () => {
    expect(keyColumnChoices(undefined, table(['Nr.'], []))).toEqual([]);
  });
});
