import { describe, expect, it } from 'vitest';
import { substituteKey, type ComparisonRow, rating, ratingWithSubstitutes } from './bid-comparison.js';

// Only `oz`, `kurztext`, `menge` and `eps` take part in the Rangfolge.
const line = (oz: string, quantity: number | null, eps: (number | null)[]): ComparisonRow =>
  ({ oz, kurztext: `Pos ${oz}`, menge: quantity, eps }) as unknown as ComparisonRow;

const BIDDER = ['Alpha', 'Beta', 'Gamma'];
// Beta is cheapest but lacks a price for 02; Alpha and Gamma are complete.
const ROWS = [line('01', 100, [10, 8, 11]), line('02', 10, [50, null, 60]), line('03', null, [1, 1, 1])];

describe('Ersatzpreise only to test the order (0063)', () => {
  it('without replacements an incomplete bid stays unranked', () => {
    const w = rating(BIDDER, ROWS);
    expect(w.zeilen.map((z) => [z.bieter, z.rang])).toEqual([
      ['Alpha', 1],
      ['Gamma', 2],
      ['Beta', null],
    ]);
  });

  it('the highest price of the other bidders: Beta would still be first, the order changes', () => {
    const p = ratingWithSubstitutes(BIDDER, ROWS, { art: 'hoechster' });
    expect(p.ersatz).toEqual([{ oz: '02', kurztext: 'Pos 02', bieterIndex: 1, bieter: 'Beta', preis: 60 }]);
    // Beta: 800 + 600 = 1400 < Alpha 1500 < Gamma 1700
    expect(p.reihenfolge).toEqual(['Beta', 'Alpha', 'Gamma']);
    expect(p.reihenfolgeAendert).toBe(true);
    // The bids themselves are untouched.
    expect(ROWS[1]?.eps).toEqual([50, null, 60]);
  });

  it('by hand: a high replacement puts Beta last; the complete bids keep their order', () => {
    const p = ratingWithSubstitutes(BIDDER, ROWS, { art: 'hand', preise: { [substituteKey('02', 1)]: 200 } });
    expect(p.reihenfolge).toEqual(['Alpha', 'Gamma', 'Beta']);
    expect(p.reihenfolgeAendert).toBe(false);
  });

  it('the mean of the others; nothing typed by hand stays missing and unranked', () => {
    expect(ratingWithSubstitutes(BIDDER, ROWS, { art: 'mittel' }).ersatz[0]?.preis).toBe(55);
    const empty = ratingWithSubstitutes(BIDDER, ROWS, { art: 'hand', preise: {} });
    expect(empty.ersatz[0]?.preis).toBeNull();
    expect(empty.wertung.zeilen.find((z) => z.bieter === 'Beta')?.rang).toBeNull();
  });
});

describe('discount and cash discount in the Rangfolge (0063)', () => {
  const FULL = [line('01', 100, [10, 10.5, 11])];

  it('a discount lowers the Wertungssumme and can change the order; the cash discount is only shown', () => {
    const without = rating(BIDDER, FULL);
    expect(without.zeilen.map((z) => z.bieter)).toEqual(['Alpha', 'Beta', 'Gamma']);
    const withPart = rating(BIDDER, FULL, [
      { prozent: null, betrag: null, skontoProzent: 3, skontoTage: 14, quelle: 'hand' },
      { prozent: 10, betrag: null, skontoProzent: null, skontoTage: null, quelle: 'hand' },
      null,
    ]);
    // Beta: 1050 − 10 % = 945 < Alpha 1000 (its 3 % Skonto does not count) < Gamma 1100
    expect(withPart.zeilen.map((z) => [z.bieter, z.summe, z.nachlass, z.wertungssumme, z.rang])).toEqual([
      ['Beta', 1050, 105, 945, 1],
      ['Alpha', 1000, null, 1000, 2],
      ['Gamma', 1100, null, 1100, 3],
    ]);
    expect(withPart.zeilen.find((z) => z.bieter === 'Alpha')?.skonto).toBe('3 % in 14 Tagen');
  });

  it('a percentage first, then an amount', () => {
    const w = rating(['A'], [line('01', 10, [100])], [{ prozent: 10, betrag: 50, skontoProzent: null, skontoTage: null, quelle: 'hand' }]);
    expect(w.zeilen[0]).toMatchObject({ summe: 1000, nachlass: 150, wertungssumme: 850 });
  });
});
