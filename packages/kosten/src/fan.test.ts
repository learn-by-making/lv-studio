import { tableToCsv } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import {
  fanTable,
  type Lv,
  type CostLvPosition,
  type PriceApproach,
  priceFan,
} from './index.js';

/** The Schätz-LV against every loaded reference, one column per source. */

function pos(key: string, shortText: string, part: Partial<CostLvPosition> = {}): CostLvPosition {
  return {
    key,
    oz: key,
    kurztext: shortText,
    einheit: 'm²',
    menge: 100,
    ep: null,
    titel: '01',
    titelName: 'Boden',
    ...part,
  };
}

const lv = (...positionList: CostLvPosition[]): Lv => ({
  name: 'Schätz-LV',
  gewerk: 'Bodenbelag',
  positionen: positionList,
});

const approach = (
  source: string,
  shortText: string,
  ep: number | null,
  part: Partial<PriceApproach> = {},
): PriceApproach => ({
  oz: null,
  kurztext: shortText,
  einheit: 'm²',
  ep,
  quelle: source,
  datum: '2025',
  ...part,
});

const FLOORING = 'Linoleum 2,5 mm verlegen, verkleben';

describe('preisauffaecherung', () => {
  it('puts the best hit of each source in its own column, with range and median', () => {
    const a = priceFan(
      [lv(pos('p1', FLOORING, { ep: 40 }))],
      [
        approach('Projekt A', FLOORING, 36),
        approach('Projekt A', 'Linoleum 2,5 mm verlegen', 30), // weaker hit of the same source
        approach('Projekt B', 'Linoleum 2,5 mm verlegen, verkleben, inkl. Grundierung', 44),
        approach('Projekt C', FLOORING, 41),
      ],
    );
    expect(a.quellen).toEqual(['Projekt A', 'Projekt C', 'Projekt B']);
    const z = a.zeilen[0];
    expect(z?.anzahl).toBe(3);
    expect(z?.zellen['Projekt A']?.ep).toBe(36);
    expect(z?.zellen['Projekt A']?.aehnlichkeit).toBe(1);
    expect(z?.min).toBe(36);
    expect(z?.max).toBe(44);
    expect(z?.median).toBe(41);
    expect(z?.lage).toBe('in');
    expect(z?.abweichungProzent).toBe(-2.44);
    expect(z?.eigenerAuffaellig).toBe(false);
  });

  it('never matches another unit or other numbers in the short text', () => {
    const a = priceFan(
      [lv(pos('p1', FLOORING))],
      [
        approach('A', FLOORING, 36, { einheit: 'm' }),
        approach('B', 'Linoleum 3,2 mm verlegen, verkleben', 50),
      ],
    );
    expect(a.zeilen[0]?.anzahl).toBe(0);
    expect(a.zeilen[0]?.lage).toBe('keine-referenz');
  });

  it('marks a reference far from the median, and an own EP far from it', () => {
    const a = priceFan(
      [lv(pos('p1', FLOORING, { ep: 70 }))],
      [
        approach('A', FLOORING, 40),
        approach('B', FLOORING, 42),
        approach('C', FLOORING, 41),
        approach('D', FLOORING, 90),
      ],
    );
    const z = a.zeilen[0];
    expect(z?.zellen.D?.ausreisser).toBe(true);
    expect(z?.zellen.A?.ausreisser).toBe(false);
    expect(z?.eigenerAuffaellig).toBe(true);
    expect(a.zahlen.ausreisser).toBe(1);
    expect(a.zahlen.eigeneAuffaellig).toBe(1);
  });

  it('keeps the source price beside the indexed one, and an empty own price stays empty', () => {
    const a = priceFan(
      [lv(pos('p1', FLOORING))],
      [approach('A', FLOORING, 44, { epQuelle: 40, index: 'Baupreisindex 2023 → 2025', gruppe: 'A' })],
    );
    const c = a.zeilen[0]?.zellen.A;
    expect(c?.ep).toBe(44);
    expect(c?.epQuelle).toBe(40);
    expect(a.zeilen[0]?.lage).toBe('ohne-preis');
    expect(a.zeilen[0]?.abweichungProzent).toBeNull();
  });

  it('switches the marking off with an empty band, and exports one column pair per source', () => {
    const a = priceFan(
      [lv(pos('p1', FLOORING, { ep: 70 }))],
      [approach('A', FLOORING, 40), approach('B', FLOORING, 42), approach('C', FLOORING, 90)],
      { band: { label: 'Band', value: null, unit: '%', source: 'vorbelegt', confirmed: false } },
    );
    expect(a.zeilen[0]?.eigenerAuffaellig).toBe(false);
    expect(Object.values(a.zeilen[0]?.zellen ?? {}).some((c) => c.ausreisser)).toBe(false);
    const csv = tableToCsv(fanTable(a));
    if (!csv.ok) throw new Error(csv.fehler);
    expect(csv.ergebnis.text).toContain('A EP');
    expect(csv.ergebnis.text).toContain('C Treffer');
  });
});
