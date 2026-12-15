import { describe, expect, it } from 'vitest';
import {
  type ColumnLegend,
  legendAnswer,
  legendFrom,
  legendText,
  legendView,
  legendWord,
  withLegendEntry,
} from './legend.js';

const coverings: ColumnLegend = [
  { short: 'LIN', word: 'Linoleum' },
  { short: 'KAU', word: 'Kautschuk' },
  { short: 'TEP', word: 'Teppich' },
];

describe('a legend of a column (NE13)', () => {
  it('gives the full word of a known abbreviation and leaves the value as it was', () => {
    const cell = 'LIN';
    expect(legendAnswer(coverings, cell)).toEqual({
      kind: 'bekannt',
      value: 'LIN',
      word: 'Linoleum',
    });
    expect(cell).toBe('LIN');
    expect(legendWord(coverings, 'KAU')).toBe('Kautschuk');
  });

  it('matches exactly after trimming, upper and lower case as one value', () => {
    expect(legendWord(coverings, '  lin ')).toBe('Linoleum');
    expect(legendWord(coverings, 'Kau')).toBe('Kautschuk');
    // No prefix, no similar spelling: „LINO“ and „LI N“ are not „LIN“.
    expect(legendAnswer(coverings, 'LINO')).toEqual({ kind: 'unbekannt', value: 'LINO' });
    expect(legendAnswer(coverings, 'LI N')).toEqual({ kind: 'unbekannt', value: 'LI N' });
  });

  it('says an unknown value is unknown and writes it as it stands', () => {
    expect(legendAnswer(coverings, 'PVC')).toEqual({ kind: 'unbekannt', value: 'PVC' });
    expect(legendWord(coverings, ' PVC ')).toBe('PVC');
    expect(legendWord(undefined, 'LIN')).toBe('LIN');
  });

  it('treats an empty cell as missing, never as an unknown abbreviation', () => {
    expect(legendAnswer(coverings, '')).toEqual({ kind: 'leer' });
    expect(legendAnswer(coverings, '   ')).toEqual({ kind: 'leer' });
    expect(legendAnswer(coverings, null)).toEqual({ kind: 'leer' });
    expect(legendWord(coverings, null)).toBe('');
  });

  it('knows no value whose line has no word', () => {
    expect(legendAnswer([{ short: 'LIN', word: ' ' }], 'LIN').kind).toBe('unbekannt');
  });

  it('sets, replaces (case ignored, in its place) and removes a line', () => {
    let legend = withLegendEntry([], 'LIN', 'Linoleum');
    legend = withLegendEntry(legend, 'KAU', 'Kautschuk');
    legend = withLegendEntry(legend, 'lin', ' Linoleum, ');
    expect(legend).toEqual([
      { short: 'lin', word: 'Linoleum,' },
      { short: 'KAU', word: 'Kautschuk' },
    ]);
    expect(withLegendEntry(legend, 'KAU', '')).toEqual([{ short: 'lin', word: 'Linoleum,' }]);
    expect(withLegendEntry(legend, '  ', 'Teppich')).toEqual(legend);
  });

  it('shows a column beside its legend: words, values without an entry, lines not in the column', () => {
    const view = legendView(coverings.slice(0, 2), {
      distinct: [
        { value: 'LIN', count: 27 },
        { value: 'KAU', count: 15 },
        { value: 'Lin', count: 1 },
        { value: 'PVC', count: 2 },
      ],
      empty: 3,
    });
    expect(view.rows).toEqual([
      { value: 'LIN', count: 27, word: 'Linoleum' },
      { value: 'KAU', count: 15, word: 'Kautschuk' },
      { value: 'Lin', count: 1, word: 'Linoleum' },
      { value: 'PVC', count: 2, word: null },
    ]);
    expect(view.unknown).toEqual([{ value: 'PVC', count: 2, word: null }]);
    expect(view.empty).toBe(3);
    expect(
      legendView(coverings, { distinct: [{ value: 'LIN', count: 1 }], empty: 0 }).unused.map(
        (e) => e.short,
      ),
    ).toEqual(['KAU', 'TEP']);
  });

  it('says itself in words and reads only well-formed stored lines', () => {
    expect(legendText(coverings)).toBe('LIN = Linoleum, KAU = Kautschuk, TEP = Teppich');
    expect(legendText(undefined)).toBe('');
    expect(
      legendFrom([
        { short: 'LIN', word: 'Linoleum' },
        { short: 'lin', word: 'zweimal' },
        { short: 3, word: 'x' },
        'LIN',
        null,
        { short: 'TEP', word: '' },
      ]),
    ).toEqual([{ short: 'LIN', word: 'Linoleum' }]);
    expect(legendFrom('LIN=Linoleum')).toEqual([]);
  });
});
