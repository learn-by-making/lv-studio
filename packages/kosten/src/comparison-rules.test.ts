import { sheetToTable } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import {
  keyFigureComparison,
  readCostCalculation,
  type CostLvPosition,
  namesWord,
  readComparisonRules,
  writeComparisonRules,
  assign,
} from './index.js';

/** Item 5 of the night run (03.11.2026): the Leitmenge as an own setting per KG. */

function kb() {
  const r = sheetToTable([['KG', 'Bezeichnung', 'Menge', 'Einheit', 'EP', 'Betrag netto [€]'], ['352', 'Beläge', '100', 'm²', '80', '8000']], 'KB', { kopfzeile: 0 });
  if (!r.ok) throw new Error(r.fehler);
  return readCostCalculation(r.ergebnis);
}
const pos = (key: string, shortText: string, quantity: number): CostLvPosition => ({ key, oz: key, kurztext: shortText, einheit: 'm²', menge: quantity, ep: 10, titel: '01', titelName: 'Boden', kg: '352' });
const lv = { name: 'LV', gewerk: 'Boden', positionen: [pos('belag', 'Linoleum 2,5 mm', 120), pos('estrich', 'Zementestrich CT-C25-F4', 110)] };

describe('Vergleichsregel als eigene Einstellung je KG', () => {
  it('liest und schreibt die Datei der eigenen Einstellungen; unvollständige Zeilen werden gemeldet, nicht ergänzt', () => {
    const text = writeComparisonRules([{ kg: '352', leitWort: 'Estrich', notiz: 'immer auf die Estrichfläche' }], 'Büro Muster');
    const r = readComparisonRules(text.replace('"regeln": [', '"regeln": [ { "kg": "353" },'));
    if (!r.ok) throw new Error(r.fehler);
    expect(r.regeln).toEqual([{ kg: '352', leitWort: 'Estrich', notiz: 'immer auf die Estrichfläche' }]);
    expect(r.bericht).toEqual(['Regel 1 ohne KG oder ohne Stichwort — nicht übernommen.']);
    expect(readComparisonRules('{"format":"anders"}').ok).toBe(false);
  });

  it('findet das Stichwort als Wortanfang, auch in zusammengesetzten Wörtern nicht mitten im Wort', () => {
    expect(namesWord('Zementestrich CT-C25-F4', 'Zementestrich')).toBe(true);
    expect(namesWord('Zementestrich CT-C25-F4', 'estrich')).toBe(false);
    expect(namesWord('Estrich, schwimmend', 'estrich')).toBe(true);
  });

  it('Rangfolge: Wahl des Planers, dann eigene Vergleichsregel, dann größte Menge; der Rechenweg sagt, welche galt', () => {
    const z = assign([lv], []);
    const without = keyFigureComparison(kb(), z).zeilen[0];
    expect(without?.lv.leitKey).toBe('belag');
    const office = keyFigureComparison(kb(), z, { eigeneRegeln: [{ kg: '352', leitWort: 'Zementestrich' }] }).zeilen[0];
    expect(office?.lv.leitKey).toBe('estrich');
    expect(office?.lv.leitWeg).toBe('Menge von estrich nach eigener Vergleichsregel „Zementestrich“ für KG 352');
    const planner = keyFigureComparison(kb(), z, { eigeneRegeln: [{ kg: '352', leitWort: 'Zementestrich' }], leitpositionen: { '352': 'belag' } }).zeilen[0];
    expect(planner?.lv.leitKey).toBe('belag');
    const nothing = keyFigureComparison(kb(), z, { eigeneRegeln: [{ kg: '352', leitWort: 'Parkett' }] }).zeilen[0];
    expect(nothing?.lv.leitmenge).toBeNull();
    expect(nothing?.lv.leitWeg).toContain('passt auf keine Position');
  });
});
