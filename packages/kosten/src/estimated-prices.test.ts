import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importGaeb } from '@lv-studio/gaeb';
import { tableToXlsx } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import {
  asManualValue,
  normalUnit,
  type Lv,
  type CostLvPosition,
  lvFromImport,
  type PriceApproach,
  priceBasisFromFile,
  priceBasisFromLv,
  estimatedPrices,
  estimatedPriceTable,
  defaultRules,
  textSimilarity,
} from './index.js';

const EXAMPLES = join(import.meta.dirname, '..', '..', '..', 'beispiele');
const text = (name: string) => readFileSync(join(EXAMPLES, name), 'utf8');

const pos = (part: Partial<CostLvPosition>): CostLvPosition => ({
  key: 'k',
  oz: '1.01.0010',
  kurztext: 'Linoleum 2,5 mm',
  einheit: 'm²',
  menge: 100,
  ep: null,
  titel: '01',
  titelName: 'Bodenbelag',
  ...part,
});
const lv = (...positionList: CostLvPosition[]): Lv[] => [{ name: 'LV', gewerk: null, positionen: positionList }];
const approach = (part: Partial<PriceApproach>): PriceApproach => ({
  kurztext: 'Linoleum 2,5 mm',
  einheit: 'm²',
  ep: 46,
  quelle: 'Preisansätze Büro',
  datum: '01.10.2026',
  ...part,
});

describe('matching helpers', () => {
  it('normalises spelling of units but keeps different units apart', () => {
    expect(normalUnit('Stk')).toBe('St');
    expect(normalUnit('Stück')).toBe('St');
    expect(normalUnit('m2')).toBe('m²');
    expect(normalUnit('lfm')).toBe('m');
    expect(normalUnit('m')).not.toBe(normalUnit('m²'));
    expect(normalUnit('')).toBeNull();
  });

  it('scores short-text similarity by shared words', () => {
    expect(textSimilarity('Linoleum 2,5 mm', 'Linoleum 2,5 mm')).toBe(1);
    expect(textSimilarity('Linoleum 2,5 mm', 'Teppichboden, Nadelvlies')).toBe(0);
    expect(textSimilarity('Metallständerwand 100 mm', 'Metallständerwand 125 mm')).toBeCloseTo(
      2 / 3,
    );
  });
});

describe('Schätzpreise', () => {
  it('proposes with source and date, and never writes the LV', () => {
    const p = pos({});
    const [s] = estimatedPrices(lv(p), [approach({})]);
    expect(s?.vorschlag).toBe(46);
    expect(s?.grund).toBe('Schätzpreis aus Preisansätze Büro, 01.10.2026');
    expect(p.ep).toBeNull();
  });

  it('never matches across units', () => {
    const [s] = estimatedPrices(lv(pos({ einheit: 'm' })), [approach({ einheit: 'm²' })]);
    expect(s?.kandidaten).toEqual([]);
    expect(s?.vorschlag).toBeNull();
  });

  it('matches nothing for a position without unit, and says so', () => {
    const [s] = estimatedPrices(lv(pos({ einheit: null })), [approach({})]);
    expect(s?.vorschlag).toBeNull();
    expect(s?.hinweise[0]).toContain('ohne Einheit');
  });

  it('reports an equal OZ with a different unit and takes no candidate from it', () => {
    const [s] = estimatedPrices(lv(pos({})), [approach({ oz: '1.01.0010', einheit: 'm' })]);
    expect(s?.kandidaten).toEqual([]);
    expect(s?.hinweise[0]).toContain('mit Einheit m statt m²');
  });

  it('prefers OZ matches over text matches and flags a diverging text', () => {
    const [s] = estimatedPrices(lv(pos({})), [
      approach({ ep: 50, quelle: 'A' }),
      approach({ oz: '1.01.0010', kurztext: 'Kautschuk 3 mm', ep: 70, quelle: 'B' }),
    ]);
    expect(s?.kandidaten.map((k) => k.art)).toEqual(['oz']);
    expect(s?.vorschlag).toBe(70);
    expect(s?.hinweise.join(' ')).toContain('Kurztext weicht ab');
  });

  it('shows several candidates as min / median / max and proposes the median', () => {
    const [s] = estimatedPrices(lv(pos({})), [
      approach({ ep: 40, quelle: 'LV Sonnenhof', datum: '2025-03-01' }),
      approach({ ep: 46 }),
      approach({ ep: 60, quelle: 'LV Lindenhof', datum: null }),
    ]);
    expect([s?.min, s?.median, s?.max]).toEqual([40, 46, 60]);
    expect(s?.vorschlag).toBe(46);
    expect(s?.grund).toContain('Median aus 3 Ansätzen (min 40,00 €, max 60,00 €)');
    expect(s?.grund).toContain('LV Lindenhof, ohne Datum');
  });

  it('applies the index factor only when the planner set one, and says so', () => {
    const without = estimatedPrices(lv(pos({})), [approach({})])[0];
    const withPart = estimatedPrices(lv(pos({})), [approach({})], { indexFaktor: 1.08 })[0];
    expect(without?.vorschlag).toBe(46);
    expect(withPart?.vorschlag).toBe(49.68);
    expect(withPart?.grund).toContain('Indexfaktor 1,08 (Planer) angewendet');
  });

  it('skips a source row without price (never a 0 candidate) and positions that have an EP', () => {
    const r = estimatedPrices(lv(pos({ key: 'a' }), pos({ key: 'b', ep: 44 })), [
      approach({ ep: null }),
    ]);
    expect(r).toHaveLength(1);
    expect(r[0]?.kandidaten).toEqual([]);
    expect(
      estimatedPrices(lv(pos({ ep: 44 })), [approach({})], { auchMitPreis: true })[0]?.vorschlag,
    ).toBe(46);
  });

  it('does not match texts whose numbers differ (100 mm is not 125 mm)', () => {
    const [s] = estimatedPrices(lv(pos({ kurztext: 'Metallständerwand 100 mm' })), [
      approach({ kurztext: 'Metallständerwand 125 mm', ep: 84 }),
      approach({ kurztext: 'Metallständerwand 100 mm einfach', ep: 58 }),
    ]);
    expect(s?.kandidaten.map((k) => k.ep)).toEqual([58]);
  });

  it('only OZ matches when the similarity threshold is cleared', () => {
    const rules = defaultRules();
    rules.mindestAehnlichkeit.value = null;
    const [s] = estimatedPrices(lv(pos({})), [approach({})], {}, rules);
    expect(s?.vorschlag).toBeNull();
    expect(s?.hinweise.join(' ')).toContain('nur OZ-Treffer');
  });

  it('turns an accepted proposal into a manual value with reason', () => {
    const [s] = estimatedPrices(lv(pos({ key: 'x' })), [approach({})]);
    expect(asManualValue(s!)).toEqual({
      positionKey: 'x',
      ep: 46,
      original: null,
      grund: 'Schätzpreis aus Preisansätze Büro, 01.10.2026',
    });
    const [empty] = estimatedPrices(lv(pos({ kurztext: 'Gerüst' })), [approach({})]);
    expect(asManualValue(empty!)).toBeNull();
  });
});

describe('price bases from demo files', () => {
  it('reads both sheets of the Lindenhof Preisansätze, with the stand only where the sheet states it', async () => {
    const bytes = new Uint8Array(
      readFileSync(join(EXAMPLES, 'lindenhof/06_Preisansaetze_Lindenhof.xlsx')),
    );
    const r = await priceBasisFromFile(bytes, '06_Preisansaetze_Lindenhof.xlsx');
    if (!r.ok) throw new Error(r.fehler);
    const a = r.ergebnis.ansaetze;
    expect(a).toHaveLength(25);
    const skirting = a.find((x) => x.kurztext === 'Betonwerksteinsockel');
    expect(skirting?.ep).toBeNull();
    expect(a.find((x) => x.kurztext === 'Linoleum 2,5 mm')).toMatchObject({
      ep: 46,
      einheit: 'm²',
      datum: '01.10.2026',
      quelle: '06_Preisansaetze_Lindenhof / Belaege',
    });
    expect(a.find((x) => x.kurztext.startsWith('Holz-Alu, Kipp'))?.datum).toBeNull();
    expect(r.bericht.some((m) => m.text.includes('Betonwerksteinsockel'))).toBe(true);
  });

  it('Nordtor: X83 blank LV priced from the offer (read as X82) by OZ, all 15 positions', () => {
    const blank = lvFromImport(
      importGaeb(text('feuerwache-nordtor/01_LV_Trockenbau_Nordtor.X83'), 'LV.X83'),
    );
    const bid = importGaeb(
      text('feuerwache-nordtor/02_Angebot_Hanseklar_Trockenbau_Nordtor.X84')
        .replace('DA84', 'DA82')
        .replace('<DP>84</DP>', '<DP>82</DP>'),
      'Angebot.X82',
    );
    const base = priceBasisFromLv(bid, 'Angebot Hanseklar', '03.11.2026');
    const r = estimatedPrices([blank], base.ansaetze);
    expect(r).toHaveLength(15);
    expect(r.every((s) => s.kandidaten[0]?.art === 'oz')).toBe(true);
    expect(r[0]).toMatchObject({ oz: '1.01.0010', vorschlag: 58.5 });
    const t = estimatedPriceTable(r);
    expect(t.zeilen[0]?.grund).toBe('Schätzpreis aus Angebot Hanseklar, 03.11.2026');
    expect(tableToXlsx(t).ok).toBe(true);
  });
});
