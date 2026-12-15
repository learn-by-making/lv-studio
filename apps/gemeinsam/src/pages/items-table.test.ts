/**
 * The table of Offene Punkte (NF10): a click on a head sorts ascending, a second descending, another head
 * starts ascending again; `aria-sort` says it; a dragged width never goes below the least.
 */
import { describe, expect, it } from 'vitest';
import { ariaSortOf, draggedWidth, ITEM_WIDTH_LEAST, sortByHead } from './items-table.js';

describe('sorting by a column head', () => {
  it('turns the sorted column round and starts another one ascending', () => {
    expect(sortByHead({ key: 'nr', dir: 1 }, 'nr')).toEqual({ key: 'nr', dir: -1 });
    expect(sortByHead({ key: 'nr', dir: -1 }, 'nr')).toEqual({ key: 'nr', dir: 1 });
    expect(sortByHead({ key: 'nr', dir: -1 }, 'thema')).toEqual({ key: 'thema', dir: 1 });
  });

  it('says the direction of the sorted column only', () => {
    expect(ariaSortOf({ key: 'oz', dir: 1 }, 'oz')).toBe('ascending');
    expect(ariaSortOf({ key: 'oz', dir: -1 }, 'oz')).toBe('descending');
    expect(ariaSortOf({ key: 'oz', dir: 1 }, 'antwort')).toBe('none');
  });
});

describe('a column width dragged at its edge', () => {
  it('follows the pointer from the width it had and keeps the least', () => {
    expect(draggedWidth(120, 35.4)).toBe(155);
    expect(draggedWidth(120, -500)).toBe(ITEM_WIDTH_LEAST);
  });
});
