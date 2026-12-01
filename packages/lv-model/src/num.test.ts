import { describe, expect, it } from 'vitest';
import { eur, fmt, isAmbiguousDe, parseDe, round2 } from './num.js';

describe('German number handling', () => {
  it('parses the formats that actually turn up in room lists', () => {
    expect(parseDe('1.234,56')).toBe(1234.56);
    expect(parseDe('18,40')).toBe(18.4);
    expect(parseDe(' 28,50 € ')).toBe(28.5);
    expect(parseDe('42')).toBe(42);
    expect(parseDe(12.5)).toBe(12.5);
  });

  it('reads a dot as a decimal dot where it cannot be a thousands separator', () => {
    // A German thousands group has three digits; „46.80" and „2.6" have not.
    expect(parseDe('46.80')).toBe(46.8);
    expect(parseDe('2.60')).toBe(2.6);
    expect(parseDe('0.885')).toBe(0.885);
    expect(parseDe('46.80 m²')).toBe(46.8);
    // German still wins where the dot can be a thousands separator.
    expect(parseDe('1.234')).toBe(1234);
    expect(parseDe('12.345.678')).toBe(12345678);
    expect(parseDe('46,80 m²')).toBe(46.8);
  });

  it('does not guess at a shape that fits neither format', () => {
    expect(parseDe('1.2.3')).toBeNull();
    expect(parseDe('1,234.56')).toBeNull();
    expect(parseDe('ca. 13,02')).toBeNull();
  });

  it('says when a reading was a choice', () => {
    expect(isAmbiguousDe('1.234')).toBe(true);
    expect(isAmbiguousDe('0.885')).toBe(false);
    expect(isAmbiguousDe('1.234,50')).toBe(false);
    expect(isAmbiguousDe('46.80')).toBe(false);
    expect(isAmbiguousDe('1234')).toBe(false);
    expect(isAmbiguousDe(1234)).toBe(false);
  });

  it('returns null for empty and unreadable input rather than 0', () => {
    // A missing clear height must stay missing: 0 would silently produce a
    // wall area of zero instead of a warning.
    expect(parseDe('')).toBeNull();
    expect(parseDe('   ')).toBeNull();
    expect(parseDe(null)).toBeNull();
    expect(parseDe('k. A.')).toBeNull();
    expect(parseDe(Number.NaN)).toBeNull();
  });

  it('formats quantities and prices in de-DE', () => {
    expect(fmt(1234.5)).toBe('1.234,50');
    expect(eur(28.5)).toBe('28,50 €');
  });

  it('says so when there is no value', () => {
    expect(fmt(null)).toBe('—');
    expect(eur(null)).toBe('ohne Preis');
  });

  it('rounds to two decimals', () => {
    expect(round2(51.699999999999996)).toBe(51.7);
  });
});
