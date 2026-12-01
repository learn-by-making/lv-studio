import { describe, expect, it } from 'vitest';
import {
  defaultProductPolicy,
  looksLikeProduct,
  productColumns,
  productField,
  productSummary,
  productText,
} from './product.js';

const policy = defaultProductPolicy();

describe('spotting a product column', () => {
  it('recognises the usual headings', () => {
    expect(productColumns(['Tür-Nr.', 'Fabrikat', 'Hersteller', 'Leitprodukt'])).toEqual([
      'Fabrikat',
      'Hersteller',
      'Leitprodukt',
    ]);
  });

  it('leaves „Typ" alone, because a type is usually not a brand', () => {
    // A door type is T30-1 and a window type is a construction. Treating a
    // word that is usually a property as a brand drops the column out of the
    // description — the expensive direction to be wrong in.
    expect(looksLikeProduct('Typ')).toBe(false);
    expect(looksLikeProduct('Bauart')).toBe(false);
    expect(looksLikeProduct('Werkstoff')).toBe(false);
  });
});

describe('what reaches the position', () => {
  it('keeps the name out by default and puts the criteria in', () => {
    const field = {
      ...productField('Fabrikat'),
      criteria: 'Aluminium, pulverbeschichtet RAL 7016',
    };
    expect(productText(field, 'Schüco AWS 75', policy)).toEqual({
      text: 'Aluminium, pulverbeschichtet RAL 7016',
      suppressed: true,
    });
  });

  it('contributes nothing when nothing replaces the name — and says so', () => {
    // Safe and incomplete at the same time: the position does not specify a
    // manufacturer, and it does not specify the property either.
    expect(productText(productField('Fabrikat'), 'Schüco AWS 75', policy)).toBe(null);
  });

  it('tenders the name only when somebody ticked it, with the addition', () => {
    const field = { ...productField('Fabrikat'), tender: true };
    expect(productText(field, 'Schüco AWS 75', policy)).toEqual({
      text: 'Schüco AWS 75, oder gleichwertig',
      suppressed: false,
    });
  });

  it('does not append the phrase twice', () => {
    const field = { ...productField('Fabrikat'), tender: true };
    expect(productText(field, 'Schüco AWS 75 oder gleichwertig', policy)?.text).toBe(
      'Schüco AWS 75 oder gleichwertig',
    );
  });

  it('leaves the name standing alone when the addition is switched off', () => {
    const field = { ...productField('Fabrikat'), tender: true };
    const off = { ...policy, addEquivalence: false };
    expect(productText(field, 'Schüco AWS 75', off)?.text).toBe('Schüco AWS 75');
  });

  it('uses the office wording rather than one of its own', () => {
    const field = { ...productField('Fabrikat'), tender: true };
    const own = { addEquivalence: true, equivalenceText: 'oder gleichwertiger Art und Güte' };
    expect(productText(field, 'Schüco AWS 75', own)?.text).toBe(
      'Schüco AWS 75, oder gleichwertiger Art und Güte',
    );
  });

  it('says nothing about an empty cell either way', () => {
    expect(productText({ ...productField('Fabrikat'), tender: true }, '  ', policy)).toBe(null);
  });
});

describe('the summary', () => {
  it('counts what was held back and what has nothing in its place', () => {
    expect(
      productSummary(
        { suppressed: [{ key: 'Fabrikat', rows: 12 }], silent: ['Fabrikat'], tendered: [] },
        policy,
      ),
    ).toBe('12 Produktangabe(n) nicht übernommen · 1 ohne Kriterien — insoweit unbeschrieben');
  });

  it('says when a name is tendered, and with what', () => {
    expect(productSummary({ suppressed: [], silent: [], tendered: ['Fabrikat'] }, policy)).toBe(
      '1 Fabrikat(e) ausgeschrieben mit „oder gleichwertig“',
    );
  });

  it('is plain when the list names no product at all', () => {
    expect(productSummary({ suppressed: [], silent: [], tendered: [] }, policy)).toBe(
      'Keine Produktangaben in der Liste.',
    );
  });
});
