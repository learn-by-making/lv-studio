import { describe, expect, it } from 'vitest';
import { constructionTimePerTrade, readDate, proratedMonths } from './index.js';
import { demoProcesses, KRANHAFEN_BZP, WEIDENGRUND_BZP_1, WEIDENGRUND_BZP_2 } from './test-helpers.js';

const T = (s: string) => readDate(s) as number;

describe('Bauzeit: calendar facts, no factor', () => {
  it('reads ISO and German dates and refuses impossible ones', () => {
    expect(readDate('2027-03-01')).toBe(Date.UTC(2027, 2, 1));
    expect(readDate('01.03.2027')).toBe(Date.UTC(2027, 2, 1));
    expect(readDate('1.3.27')).toBe(Date.UTC(2027, 2, 1));
    expect(readDate('31.02.2027')).toBeNull();
    expect(readDate('KW 18')).toBeNull();
    expect(readDate(null)).toBeNull();
  });

  it('counts months in proportion per calendar month, not as 30 days', () => {
    expect(proratedMonths(T('2027-03-01'), T('2027-03-31'))).toBeCloseTo(1, 10);
    expect(proratedMonths(T('2027-03-01'), T('2027-03-19'))).toBeCloseTo(19 / 31, 10);
    expect(proratedMonths(T('2028-02-15'), T('2028-03-14'))).toBeCloseTo(15 / 29 + 14 / 31, 10);
  });

  it('Kranhafen: Bauzeit per Gewerk from the demo Bauzeitenplan, names matched exactly', () => {
    const r = constructionTimePerTrade(demoProcesses(KRANHAFEN_BZP), ['Rohbau', 'Fassade', 'Bodenbeläge']);
    const shellConstruction = r.bauzeiten.find((b) => b.gewerk === 'Rohbau');
    expect(shellConstruction).toMatchObject({ beginn: '2027-06-07', ende: '2027-11-12', kalendertage: 159 });
    expect(shellConstruction?.wochen).toBe(22.71);
    expect(shellConstruction?.formel).toContain('07.06.2027–12.11.2027');
    expect(shellConstruction?.formel).toContain('anteilig je Kalendermonat');
    // „Bodenbeläge" is the activity, „Bodenbelag" the Gewerk: no similarity guess.
    expect(r.ohneVorgang).toEqual(['Bodenbeläge']);
    expect(r.nichtZugeordnet.map((v) => v.gewerk)).toContain('alle');
    expect(r.ausgelassen).toHaveLength(0);
  });

  it('Weidengrund: the later Stand moves the Rohbau end by three weeks', () => {
    const a = constructionTimePerTrade(demoProcesses(WEIDENGRUND_BZP_1), ['Rohbau']).bauzeiten[0];
    const b = constructionTimePerTrade(demoProcesses(WEIDENGRUND_BZP_2), ['Rohbau']).bauzeiten[0];
    expect(a?.ende).toBe('2027-09-24');
    expect(b?.ende).toBe('2027-10-15');
    expect((b?.kalendertage ?? 0) - (a?.kalendertage ?? 0)).toBe(21);
  });

  it('spans several activities of one Gewerk and says so', () => {
    const r = constructionTimePerTrade(
      [
        { gewerk: 'Maler', beginn: '2028-01-03', ende: '2028-01-28' },
        { gewerk: 'maler ', beginn: '2028-03-01', ende: '2028-03-31' },
      ],
      ['Maler'],
    );
    expect(r.bauzeiten[0]).toMatchObject({
      beginn: '2028-01-03',
      ende: '2028-03-31',
      vorgaenge: 2,
    });
    expect(r.bauzeiten[0]?.formel).toContain('Spanne über 2 Vorgänge');
  });

  it('leaves out activities without end or with end before start, with the reason', () => {
    const r = constructionTimePerTrade(
      [
        { gewerk: 'Estrich', beginn: '2028-04-03', ende: null },
        { gewerk: 'Fliesen', beginn: '2028-05-22', ende: '2028-05-01' },
      ],
      ['Estrich', 'Fliesen'],
    );
    expect(r.bauzeiten).toHaveLength(0);
    expect(r.ausgelassen.map((a) => a.grund)).toEqual(['Ende fehlt', 'Ende vor Beginn']);
    expect(r.ohneVorgang).toEqual(['Estrich', 'Fliesen']);
  });
});
