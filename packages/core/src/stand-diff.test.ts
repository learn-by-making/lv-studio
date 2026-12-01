import type { SourceTable } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { diffRows } from './stand-diff.js';

/** Step 2a: comparing two Stände of a read table. */

const t = (header: string[], ...rows: string[][]): SourceTable => ({ header, rows });

const before = t(
  ['Nr', 'Raum', 'Fläche'],
  ['1.01', 'Büro', '20,5'],
  ['1.02', 'Flur', '12'],
  ['1.03', 'WC', '4'],
);

describe('diffRows with a key column', () => {
  it('finds added, removed and changed rows, with each changed cell', () => {
    const after = t(['Nr', 'Raum', 'Fläche'], ['1.01', 'Büro', '21'], ['1.03', 'WC', '4'], ['1.04', 'Lager', '8']);
    const d = diffRows(before, after, ['Nr']);
    expect(d.keyed).toBe(true);
    expect(d.added.map((r) => r.cells.Nr)).toEqual(['1.04']);
    expect(d.removed.map((r) => r.cells.Nr)).toEqual(['1.02']);
    expect(d.changed).toHaveLength(1);
    expect(d.changed[0]?.key).toEqual(['1.01']);
    expect(d.changed[0]?.cells).toEqual([{ column: 'Fläche', before: '20,5', after: '21' }]);
    expect(d.unchanged).toBe(1);
    expect(d.unkeyed).toEqual([]);
  });

  it('reordered rows and reordered columns are no difference', () => {
    const after = t(['Fläche', 'Nr', 'Raum'], ['4', '1.03', 'WC'], ['20,5', '1.01', 'Büro'], ['12', '1.02', 'Flur']);
    const d = diffRows(before, after, ['Nr']);
    expect(d.added).toEqual([]);
    expect(d.removed).toEqual([]);
    expect(d.changed).toEqual([]);
    expect(d.columns).toEqual({ added: [], removed: [] });
    expect(d.unchanged).toBe(3);
  });

  it('compares trimmed text and parses no number: „1,50" and „1,5" differ, „ 12 " and „12" do not', () => {
    const b = t(['Nr', 'Höhe'], ['1', '1,50'], ['2', '12']);
    const a = t(['Nr', 'Höhe'], ['1', '1,5'], ['2', ' 12 ']);
    const d = diffRows(b, a, ['Nr']);
    expect(d.changed.map((c) => c.cells)).toEqual([[{ column: 'Höhe', before: '1,50', after: '1,5' }]]);
    expect(d.unchanged).toBe(1);
  });

  it('a duplicate key is not matched by guessing: its rows are named and compared by content only', () => {
    const b = t(['Nr', 'Raum'], ['1', 'Büro'], ['2', 'Flur'], ['2', 'Lager'], ['3', 'WC']);
    const a = t(['Nr', 'Raum'], ['1', 'Büro'], ['2', 'Flur'], ['2', 'Archiv'], ['3', 'Bad']);
    const d = diffRows(b, a, ['Nr']);
    expect(d.unkeyed.map((u) => [u.side, u.row.cells.Raum, u.reason])).toEqual([
      ['before', 'Flur', 'duplicate-key'],
      ['before', 'Lager', 'duplicate-key'],
      ['after', 'Flur', 'duplicate-key'],
      ['after', 'Archiv', 'duplicate-key'],
    ]);
    // „2 Flur" is in both by content; „2 Lager" → „2 Archiv" is never „changed".
    expect(d.removed.map((r) => r.cells.Raum)).toEqual(['Lager']);
    expect(d.added.map((r) => r.cells.Raum)).toEqual(['Archiv']);
    expect(d.changed.map((c) => c.key)).toEqual([['3']]);
    expect(d.unchanged).toBe(2);
  });

  it('a key duplicated in one version makes the unique row with it in the other version unkeyed too', () => {
    const b = t(['Nr', 'Raum'], ['2', 'Flur']);
    const a = t(['Nr', 'Raum'], ['2', 'Flur neu'], ['2', 'Lager']);
    const d = diffRows(b, a, ['Nr']);
    expect(d.changed).toEqual([]);
    expect(d.unkeyed.map((u) => [u.side, u.reason])).toEqual([
      ['before', 'duplicate-key'],
      ['after', 'duplicate-key'],
      ['after', 'duplicate-key'],
    ]);
    expect(d.removed).toHaveLength(1);
    expect(d.added).toHaveLength(2);
  });

  it('an empty key is a missing key: never matched by position, compared by content only', () => {
    const b = t(['Nr', 'Raum'], ['', 'Technik'], ['', 'Flur'], ['1', 'Büro']);
    const a = t(['Nr', 'Raum'], ['  ', 'Flur'], ['', 'Technik 2'], ['1', 'Büro']);
    const d = diffRows(b, a, ['Nr']);
    expect(d.unkeyed.every((u) => u.reason === 'missing-key')).toBe(true);
    expect(d.unkeyed).toHaveLength(4);
    expect(d.removed.map((r) => r.cells.Raum)).toEqual(['Technik']);
    expect(d.added.map((r) => r.cells.Raum)).toEqual(['Technik 2']);
    expect(d.changed).toEqual([]);
    expect(d.unchanged).toBe(2);
  });

  it('a composite key: two columns together make the row', () => {
    const b = t(['Geschoss', 'Nr', 'Fläche'], ['EG', '01', '10'], ['OG', '01', '11']);
    const a = t(['Geschoss', 'Nr', 'Fläche'], ['OG', '01', '12'], ['EG', '01', '10'], ['DG', '01', '9']);
    const d = diffRows(b, a, ['Geschoss', 'Nr']);
    expect(d.changed).toEqual([
      expect.objectContaining({ key: ['OG', '01'], cells: [{ column: 'Fläche', before: '11', after: '12' }] }),
    ]);
    expect(d.added.map((r) => r.cells.Geschoss)).toEqual(['DG']);
    expect(d.removed).toEqual([]);
    expect(d.unchanged).toBe(1);
  });

  it('a composite key with one part empty is a missing key', () => {
    const b = t(['Geschoss', 'Nr'], ['', '01']);
    const a = t(['Geschoss', 'Nr'], ['', '01']);
    const d = diffRows(b, a, ['Geschoss', 'Nr']);
    expect(d.unkeyed.map((u) => u.reason)).toEqual(['missing-key', 'missing-key']);
    expect(d.unchanged).toBe(1);
  });

  it('a key column missing from a version: no throw, the result says so and compares by content', () => {
    const a = t(['Raum', 'Fläche'], ['Büro', '20,5'], ['Flur', '13']);
    const d = diffRows(before, a, ['Nr']);
    expect(d.keyed).toBe(false);
    expect(d.missingKeyColumns).toEqual({ before: [], after: ['Nr'] });
    expect(d.changed).toEqual([]);
    expect(d.columns.removed).toEqual(['Nr']);
    // Over the columns both have: Büro is the same, Flur differs, WC is gone.
    expect(d.unchanged).toBe(1);
    expect(d.removed.map((r) => r.cells.Raum)).toEqual(['Flur', 'WC']);
    expect(d.added.map((r) => r.cells.Raum)).toEqual(['Flur']);
  });

  it('identical tables: nothing added, removed or changed', () => {
    const d = diffRows(before, structuredClone(before), ['Nr']);
    expect(d).toMatchObject({ keyed: true, added: [], removed: [], changed: [], unkeyed: [], unchanged: 3 });
    expect(d.columns).toEqual({ added: [], removed: [] });
  });
});

describe('diffRows without key columns', () => {
  it('matches whole rows as a multiset: only added and removed, never changed', () => {
    const b = t(['Typ', 'Breite'], ['T1', '0,885'], ['T1', '0,885'], ['T2', '1,01']);
    const a = t(['Typ', 'Breite'], ['T1', '0,885'], ['T2', '1,135'], ['T1', '0,885'], ['T1', '0,885']);
    const d = diffRows(b, a, []);
    expect(d.keyed).toBe(false);
    expect(d.changed).toEqual([]);
    expect(d.removed.map((r) => r.cells.Breite)).toEqual(['1,01']);
    expect(d.added.map((r) => r.cells.Breite)).toEqual(['1,135', '0,885']);
    expect(d.unchanged).toBe(2);
    expect(d.unkeyed).toEqual([]);
  });

  it('reordered rows and columns are no difference', () => {
    const a = t(['Raum', 'Fläche', 'Nr'], ['WC', '4', '1.03'], ['Flur', '12', '1.02'], ['Büro', '20,5', '1.01']);
    const d = diffRows(before, a, []);
    expect(d).toMatchObject({ added: [], removed: [], changed: [], unchanged: 3 });
  });
});

describe('diffRows: columns', () => {
  it('reports an added and a removed column, and compares rows over the columns both have', () => {
    const a = t(['Nr', 'Fläche', 'Boden'], ['1.01', '20,5', 'Parkett'], ['1.02', '12', 'Fliese'], ['1.03', '5', 'Fliese']);
    const d = diffRows(before, a, ['Nr']);
    expect(d.columns).toEqual({ added: ['Boden'], removed: ['Raum'] });
    expect(d.changed.map((c) => c.cells)).toEqual([[{ column: 'Fläche', before: '4', after: '5' }]]);
    expect(d.unchanged).toBe(2);
    // The row still carries every cell of its own version.
    expect(d.changed[0]?.after.cells).toEqual({ Nr: '1.03', Fläche: '5', Boden: 'Fliese' });
  });

  it('a heading twice: the n-th occurrence matches the n-th, and short rows read as empty cells', () => {
    const b = t(['Nr', 'Bem.', 'Bem.'], ['1', 'a', 'b'], ['2', 'c']);
    const a = t(['Bem.', 'Nr', 'Bem.'], ['a', '1', 'x'], ['c', '2', '']);
    const d = diffRows(b, a, ['Nr']);
    expect(d.columns).toEqual({ added: [], removed: [] });
    expect(d.changed.map((c) => c.cells)).toEqual([[{ column: 'Bem. (2)', before: 'b', after: 'x' }]]);
    expect(d.unchanged).toBe(1);
  });
});
