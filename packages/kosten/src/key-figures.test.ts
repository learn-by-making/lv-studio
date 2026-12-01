import { sheetToTable, tableToCsv } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import {
  type CostCalculation,
  keyFigureComparison,
  keyFigureTable,
  readCostCalculation,
  type Lv,
  type CostLvPosition,
  assign,
} from './index.js';

/** Kostenberechnung ↔ LV in quantities and prices: which part of a difference is quantity, which is price. */

function kb(lines: string[][]): CostCalculation {
  const r = sheetToTable(
    [['KG', 'Bezeichnung', 'Menge', 'Einheit', 'EP', 'Betrag netto [€]'], ...lines],
    'KB',
    {
      kopfzeile: 0,
    },
  );
  if (!r.ok) throw new Error(r.fehler);
  return readCostCalculation(r.ergebnis);
}

function pos(key: string, part: Partial<CostLvPosition>): CostLvPosition {
  return {
    key,
    oz: key,
    kurztext: key,
    einheit: 'm²',
    menge: 100,
    ep: 10,
    titel: '01',
    titelName: 'Boden',
    kg: '352',
    ...part,
  };
}

const lv = (...positionList: CostLvPosition[]): Lv => ({
  name: 'LV Boden',
  gewerk: 'Bodenbelag',
  positionen: positionList,
});

// 352 Bodenbeläge: 100 m² × 80 €/m² = 8 000 €
const KB = () => kb([['352', 'Beläge', '100', 'm²', '80', '8000']]);

describe('kennwertAbgleich', () => {
  it('splits the difference into quantity and Kennwert, and the two add up', () => {
    const l = lv(
      pos('belag', { menge: 120, ep: 60 }), // 7 200
      pos('grund', { menge: 110, ep: 5 }), //    550 — same surface, not a second floor
      pos('sockel', { menge: 50, ep: 12, einheit: 'm' }), // 600
    );
    const a = keyFigureComparison(KB(), assign([l], []));
    const z = a.zeilen[0];
    expect(z?.kg).toBe('352');
    // lead quantity: the largest in m² — not 230 m² (belag + grund)
    expect(z?.lv.leitmenge).toBe(120);
    expect(z?.lv.leitKey).toBe('belag');
    expect(z?.lv.leitWeg).toContain('default');
    expect(z?.lv.betrag).toBe(8350);
    expect(z?.lv.kennwert).toBe(69.58);
    expect(z?.differenz).toBe(350);
    // quantity: +20 m² × 80 € = +1 600; Kennwert: the rest
    expect(z?.mengenEffekt).toBe(1600);
    expect(z?.preisEffekt).toBe(-1250);
    expect((z?.mengenEffekt ?? 0) + (z?.preisEffekt ?? 0)).toBe(z?.differenz);
    expect(z?.mengenProzent).toBe(20);
    // the breakdown read out of the LV: 0,417 m skirting per m², 5 € of the Kennwert
    const skirting = z?.bestandteile.find((b) => b.key === 'sockel');
    expect(skirting?.verhaeltnis).toBe(0.417);
    expect(skirting?.anteil).toBe(5);
  });

  it('takes the planner’s lead position and says so', () => {
    const l = lv(pos('belag', { menge: 120, ep: 60 }), pos('grund', { menge: 100, ep: 5 }));
    const z = keyFigureComparison(KB(), assign([l], []), { leitpositionen: { '352': 'grund' } })
      .zeilen[0];
    expect(z?.lv.leitmenge).toBe(100);
    expect(z?.lv.leitWeg).toContain('vom Planer');
    expect(z?.mengenEffekt).toBe(0);
  });

  it('a missing price leaves money and Kennwert empty, but still compares the quantity', () => {
    const l = lv(pos('belag', { menge: 120, ep: null }));
    const z = keyFigureComparison(KB(), assign([l], [])).zeilen[0];
    expect(z?.lv.leitmenge).toBe(120);
    expect(z?.mengenProzent).toBe(20);
    expect(z?.lv.kennwert).toBeNull();
    expect(z?.differenz).toBeNull();
    expect(z?.mengenEffekt).toBeNull();
    expect(z?.status).toBe('nicht-geprueft');
    expect(z?.grund).toContain('ohne Preis');
  });

  it('no position in the KB unit: no lead quantity, said in words', () => {
    const l = lv(pos('sockel', { einheit: 'm' }));
    const z = keyFigureComparison(KB(), assign([l], [])).zeilen[0];
    expect(z?.lv.leitmenge).toBeNull();
    expect(z?.grund).toContain('keine zugeordnete Position mit Menge in m²');
  });

  it('a cost group without quantity is compared in money only and listed', () => {
    const k = kb([['345', 'Innenwandbekleidungen', '', '', '', '500']]);
    const a = keyFigureComparison(k, assign([lv(pos('w', { kg: '345' }))], []));
    expect(a.zeilen).toEqual([]);
    expect(a.nurBetrag[0]?.was).toBe('KG 345');
  });

  it('reports a difference outside the band with both effects as evidence', () => {
    const l = lv(pos('belag', { menge: 150, ep: 80 }));
    const a = keyFigureComparison(KB(), assign([l], []));
    expect(a.zeilen[0]?.status).toBe('auffaellig');
    expect(a.zeilen[0]?.ursache).toBe('menge');
    const evidenceList = a.befunde[0]?.belege.map((b) => b.label);
    expect(evidenceList).toContain('davon Menge');
    expect(evidenceList).toContain('davon Kennwert');
  });

  it('writes a table with one row per cost group and one per position', () => {
    const l = lv(
      pos('belag', { menge: 120, ep: 60 }),
      pos('sockel', { menge: 50, ep: 12, einheit: 'm' }),
    );
    const t = keyFigureTable(keyFigureComparison(KB(), assign([l], [])));
    expect(t.zeilen.length).toBe(3);
    const csv = tableToCsv(t);
    if (!csv.ok) throw new Error(csv.fehler);
    expect(csv.ergebnis.text).toContain('davon Menge');
  });
});
