import { describe, expect, it } from 'vitest';
import { priceLevelFromTable, priceLevelFromText } from './ingest.js';
import { changeSource } from './stock.js';
import { emptyPriceDatabase, type PriceSource } from './types.js';

const table = (name: string, hints: string[], columns: string[], lines: Record<string, string>[] = []) => ({
  name,
  hinweise: hints,
  spalten: columns.map((label, i) => ({ key: `c${i}`, label })),
  zeilen: lines,
});

describe('the price level of an imported price table (0063)', () => {
  it('reads dates, months and quarters from a text', () => {
    expect(priceLevelFromText('Stand 12.03.2024')).toBe('2024-03-12');
    expect(priceLevelFromText('Preise 05/2024')).toBe('2024-Q2');
    expect(priceLevelFromText('Q3/2023')).toBe('2023-Q3');
    expect(priceLevelFromText('2. Quartal 2025')).toBe('2025-Q2');
    expect(priceLevelFromText('Preisspiegel Trockenbau')).toBeNull();
  });

  it('takes it from a note, a heading, the sheet name or a column all of whose cells agree', () => {
    expect(priceLevelFromTable(table('PS', ['Preisstand: Q4/2024'], ['OZ', 'EP Muster']))).toEqual({ preisstand: '2024-Q4', woher: 'Hinweis „Preisstand: Q4/2024“' });
    expect(priceLevelFromTable(table('PS', [], ['OZ', 'EP Muster 03/2025']))?.preisstand).toBe('2025-Q1');
    expect(priceLevelFromTable(table('Angebote 2. Quartal 2023', [], ['OZ']))?.preisstand).toBe('2023-Q2');
    const column = table('PS', [], ['OZ', 'Stand'], [{ c0: '1', c1: '15.06.2024' }, { c0: '2', c1: '15.06.2024' }]);
    expect(priceLevelFromTable(column)?.preisstand).toBe('2024-06-15');
  });

  it('several levels in one column, or none at all: nothing is guessed, the planner is asked', () => {
    const two = table('PS', [], ['OZ', 'Stand'], [{ c0: '1', c1: '15.06.2024' }, { c0: '2', c1: '01.02.2023' }]);
    expect(priceLevelFromTable(two)).toBeNull();
    expect(priceLevelFromTable(table('PS', [], ['OZ', 'EP Muster']))).toBeNull();
  });

  it('the planner may give a date, a quarter or a year — nothing else', () => {
    const q: PriceSource = { id: 'q', art: 'preisspiegel-tabelle', datei: 'ps.csv', projekt: 'P', gewerk: null, preisstand: null, aufgenommen: '2026-10-31T00:00:00Z', bieter: [], bericht: [] };
    const db = { ...emptyPriceDatabase(), quellen: [q] };
    expect(changeSource(db, 'q', { preisstand: '2024-Q2' }).db.quellen[0]?.preisstand).toBe('2024-Q2');
    expect(changeSource(db, 'q', { preisstand: '2024' }).db.quellen[0]?.preisstand).toBe('2024');
    expect(changeSource(db, 'q', { preisstand: 'Frühjahr 2024' }).text).toContain('kein Datum');
  });
});
