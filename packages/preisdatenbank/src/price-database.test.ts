import { type AvaFile, type FilePosition, DRAFT_HINT } from '@lv-studio/rueckimport';
import type { ConvertedTable } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import {
  asPriceApproaches,
  asSeries,
  fromBid,
  fromBidComparisonTable,
  stockNumbers,
  bidderFromHeading,
  normalUnit,
  add,
  isCommissioned,
  type PriceContext,
  emptyPriceDatabase,
  type PriceDatabaseData,
  readPriceDatabase,
  priceDatabaseText,
  priceLevelFromName,
  removeSource,
  search,
  searchResultTable,
  searchWords,
  merge,
  setSurcharge,
} from './index.js';

const NOW = '2026-10-27T09:00:00.000Z';

/** The database with one series typed by hand, as the Standard (what a `/1` index becomes). */
function withIndex(db: PriceDatabaseData, values: Record<string, number>): PriceDatabaseData {
  return { ...db, indizes: { reihen: [asSeries({ name: 'Baupreisindex', quelle: 'eigene Eingabe', werte: values })], standard: 'hand:Baupreisindex', gewerke: {} } };
}

function dp(oz: string, shortText: string, unit: string, unitPriceValue: number | null, over: Partial<FilePosition> = {}): FilePosition {
  return {
    oz,
    titel: oz.split('.')[1] ?? '01',
    kurztext: shortText,
    langtext: '',
    langtextRoh: '',
    menge: 10,
    einheit: unit,
    ep: unitPriceValue,
    gp: null,
    bieterkommentar: null,
    doppelt: false,
    ...over,
  };
}

function file(name: string, phase: '84' | '86', positions: FilePosition[]): AvaFile {
  return { dateiName: name, phase, name: 'Test', programm: 'Test', positionen: positions, bericht: [], hinweis: DRAFT_HINT };
}

function context(checksum: string, over: Partial<PriceContext> = {}): PriceContext {
  return {
    pruefsumme: checksum,
    datei: `${checksum}.X84`,
    projekt: 'Feuerwache Nordtor',
    gewerk: 'Türen',
    preisstand: '2025-03-12',
    jetzt: NOW,
    ...over,
  };
}

/** Three offers for doors, one order. */
function stock(): PriceDatabaseData {
  let db = emptyPriceDatabase();
  const doors = (t30: number, t90: number | null, glass: number) => [
    dp('1.01.0010', 'Innentür T30 RS, 1-flügelig, 1010 x 2135', 'Stk', t30),
    dp('1.01.0020', 'Innentür T90, 1-flügelig, 1010 x 2135', 'Stk', t90),
    dp('1.01.0030', 'Ganzglastür ESG 10 mm', 'St.', glass),
  ];
  db = add(db, fromBid(file('a.X84', '84', doors(1200, 2100, 900)), 'Hanseklar', context('a'))).db;
  db = add(db, fromBid(file('b.X84', '84', doors(1350, null, 950)), 'Nordbau', context('b'))).db;
  db = add(db, fromBid(file('c.X84', '84', doors(2400, 2300, 1000)), 'Türwerk', context('c'))).db;
  db = add(
    db,
    fromBid(
      file('d.X86', '86', [dp('1.01.0010', 'Innentür T30 RS, einflügelig', 'Stk', 1180)]),
      'Hanseklar',
      context('d', { projekt: 'Grundschule Am Weidengrund', preisstand: '2023-05-02' }),
    ),
  ).db;
  return db;
}

describe('search words', () => {
  it('keeps codes and decimals as one word and folds umlauts', () => {
    expect(searchWords('Innentür T30-RS, 2,5 mm für Flur')).toEqual(['innentuer', 't30', 'rs', '2,5', 'mm', 'flur']);
  });

  it('folds unit spelling, never units into each other', () => {
    expect(normalUnit('m²')).toBe(normalUnit('m2'));
    expect(normalUnit('qm')).toBe('m2');
    expect(normalUnit('St.')).toBe(normalUnit('Stk'));
    expect(normalUnit('m')).not.toBe(normalUnit('m2'));
  });
});

describe('intake', () => {
  it('takes priced rows, leaves out the rest with a reason, and never stores a missing price', () => {
    const a = fromBid(
      file('x.X84', '84', [
        dp('1.01.0010', 'Tür', 'Stk', 100),
        dp('1.01.0020', 'Tür', 'Stk', null),
        dp('1.01.0030', 'Tür', '', 50),
        dp('1.01.0010', 'Tür', 'Stk', 99, { doppelt: true }),
      ]),
      'A',
      context('x'),
    );
    expect(a.eintraege.map((e) => e.ep)).toEqual([100]);
    expect(a.ausgelassen).toHaveLength(3);
    expect(a.ausgelassen.join()).toMatch(/kein Einheitspreis/);
    expect(a.ausgelassen.join()).toMatch(/keine Einheit/);
  });

  it('the same file twice is one source', () => {
    const a = fromBid(file('x.X84', '84', [dp('1.01.0010', 'Tür', 'Stk', 100)]), 'A', context('x'));
    const one = add(emptyPriceDatabase(), a);
    const two = add(one.db, a);
    expect(two.neu).toBe(0);
    expect(two.db.eintraege).toHaveLength(1);
    expect(two.text).toMatch(/schon in der Preisdatenbank \(aufgenommen am 27\.10\.2026/);
  });

  it('an X86 is the award of its Vergabe', () => {
    const db = stock();
    expect(db.zuschlaege).toEqual([
      { projekt: 'Grundschule Am Weidengrund', gewerk: 'Türen', bieter: 'Hanseklar', datum: '2023-05-02', herkunft: 'x86' },
    ]);
  });

  it('reads the price date from a file name', () => {
    expect(priceLevelFromName('Angebot_Hanseklar_2024-03-12.X84')).toBe('2024-03-12');
    expect(priceLevelFromName('Angebot 12.03.2024.xlsx')).toBe('2024-03-12');
    expect(priceLevelFromName('Angebot.X84')).toBeNull();
  });
});

describe('a Preisspiegel table from another AVA, with an LV beside it', () => {
  const table: ConvertedTable = {
    name: 'Preisspiegel Trockenbau',
    spalten: [
      { key: 'oz', label: 'OZ' },
      { key: 'menge', label: 'Menge' },
      { key: 'ep_a', label: 'EP Hanseklar' },
      { key: 'gp_a', label: 'GP Hanseklar' },
      { key: 'ep_b', label: 'Nordbau EP' },
      { key: 'min', label: 'Min' },
      { key: 'x', label: 'Spalte 7' },
    ],
    zeilen: [
      { oz: '1.01.0010', menge: 412.5, ep_a: 38.5, gp_a: 15881.25, ep_b: 41, min: 38.5, x: 'a' },
      { oz: '1.01.0020', menge: 10, ep_a: 12, gp_a: 120, ep_b: null, min: 12, x: null },
      { oz: '9.99.9999', menge: 1, ep_a: 5, gp_a: 5, ep_b: 5, min: 5, x: null },
      { oz: null, kurztext: null, menge: null, ep_a: null, gp_a: 16006.25, ep_b: null, min: null, x: null },
    ],
    hinweise: [],
  };
  const lv = [
    { oz: '1.01.0010', kurztext: 'GK-Ständerwand 100 mm, 2-lagig', langtext: 'Metallständerwand …', einheit: 'm²' },
    { oz: '1.01.0020', kurztext: 'Revisionsklappe 30 x 30', einheit: 'Stk' },
  ];

  it('finds bidders by heading, ignores GP and statistic columns, and takes texts from the LV by OZ', () => {
    const r = fromBidComparisonTable(table, context('t', { datei: 'spiegel.xlsx' }), lv);
    if ('fehler' in r) throw new Error(r.fehler);
    expect(r.quelle.bieter).toEqual(['Hanseklar', 'Nordbau']);
    expect(r.eintraege.map((e) => [e.oz, e.bieter, e.ep, e.einheit])).toEqual([
      ['1.01.0010', 'Hanseklar', 38.5, 'm²'],
      ['1.01.0010', 'Nordbau', 41, 'm²'],
      ['1.01.0020', 'Hanseklar', 12, 'Stk'],
    ]);
    expect(r.eintraege[0]?.langtext).toBe('Metallständerwand …');
    // 9.99.9999 is in no LV: no text, left out and named.
    expect(r.ausgelassen.join()).toMatch(/9\.99\.9999: kein Text/);
    expect(r.quelle.bericht.join()).toMatch(/nicht verwendet: GP Hanseklar, Min, Spalte 7/);
  });

  it('without a bidder heading it asks, and the planner can name the columns', () => {
    const without: ConvertedTable = { ...table, spalten: table.spalten.map((s) => (s.key === 'ep_a' ? { ...s, label: 'Preis 1' } : s.key === 'ep_b' ? { ...s, label: 'Preis 2' } : s)) };
    expect(fromBidComparisonTable(without, context('t'), lv)).toMatchObject({ fehler: expect.stringMatching(/keine Bieterspalte/) });
    const r = fromBidComparisonTable(without, context('t'), lv, { bieterSpalten: { ep_a: 'Hanseklar' } });
    expect('fehler' in r ? [] : r.eintraege.map((e) => e.bieter)).toEqual(['Hanseklar', 'Hanseklar']);
  });

  it('reads the headings of its own Preisspiegel export', () => {
    expect(bidderFromHeading('EP Hanseklar Trockenbau')).toBe('Hanseklar Trockenbau');
    expect(bidderFromHeading('Hanseklar EP')).toBe('Hanseklar');
    expect(bidderFromHeading('Abw. Hanseklar')).toBeNull();
  });
});

describe('search', () => {
  it('every word must be found; a code matches exactly (T30 never finds T90)', () => {
    const r = search(stock(), { text: 'Tür T30' }, { jetzt: NOW });
    expect(r.anzahl).toBe(4);
    expect(r.gruppen.flatMap((g) => g.treffer.map((t) => t.eintrag.kurztext)).every((k) => k.includes('T30'))).toBe(true);
    expect(search(stock(), { text: 'Tür T3' }, { jetzt: NOW }).anzahl).toBe(0);
  });

  it('gives a statistic per unit with the outlier band, and the awarded prices apart', () => {
    const r = search(stock(), { text: 'innentür t30' }, { jetzt: NOW });
    expect(r.gruppen).toHaveLength(1);
    const g = r.gruppen[0]!;
    expect(g.statistik).toMatchObject({ anzahl: 4, min: 1180, max: 2400, median: 1275 });
    expect(g.beauftragt).toMatchObject({ anzahl: 1, median: 1180 });
    const flagged = g.treffer.filter((t) => t.ausreisser);
    expect(flagged.map((t) => t.eintrag.bieter)).toEqual(['Türwerk']);
    expect(flagged[0]?.ausreisser?.text).toMatch(/über dem Median/);
    // The award sorts before an offer at equal fit.
    expect(g.treffer[0]?.beauftragt).toBe(true);
  });

  it('never makes one statistic over two units', () => {
    let db = stock();
    db = add(db, fromBid(file('e.X84', '84', [dp('1.01.0010', 'Innentür T30 Zarge', 'm', 80)]), 'X', context('e'))).db;
    const r = search(db, { text: 'innentür t30' }, { jetzt: NOW });
    expect(r.gruppen.map((g) => g.einheit)).toEqual(['Stk', 'm']);
    expect(r.hinweise.join()).toMatch(/je Einheit eine Statistik/);
    expect(search(db, { text: 'innentür t30', einheit: 'm' }, { jetzt: NOW }).anzahl).toBe(1);
  });

  it('filters: from a year on — and says why nothing was found', () => {
    expect(search(stock(), { text: 'tür', seitJahr: 2024 }, { jetzt: NOW }).anzahl).toBe(8);
    const nothing = search(stock(), { text: 'tür', einheit: 'm', seitJahr: 2024 }, { jetzt: NOW });
    expect(nothing.anzahl).toBe(0);
    expect(nothing.hinweise.join()).toMatch(/Nichts gefunden mit Einheit m, ab 2024/);
  });

  it('an empty database says that it is empty, not that the search failed (NB4.1)', () => {
    const r = search(emptyPriceDatabase(), { text: 'Innentür' }, { jetzt: NOW });
    expect(r.anzahl).toBe(0);
    expect(r.hinweise.join()).toMatch(/enthält noch keine Preise/);
    expect(r.hinweise.join()).not.toMatch(/Nichts gefunden/);
    expect(search(stock(), { text: 'Innentür' }, { jetzt: NOW }).hinweise.join()).not.toMatch(/enthält noch keine Preise/);
  });

  it('uses the office\'s synonyms, and ships none', () => {
    const db = stock();
    expect(db.synonyme).toEqual([]);
    expect(search(db, { text: 'Drehflügeltür T30' }, { jetzt: NOW }).anzahl).toBe(0);
    const withPart = { ...db, synonyme: [['Innentür', 'Drehflügeltür']] };
    expect(search(withPart, { text: 'Drehflügeltür T30' }, { jetzt: NOW }).anzahl).toBe(4);
  });

  it('indexes only when the index covers every hit, with the calculation path', () => {
    const db = withIndex(stock(), { '2023': 100, '2025': 110, '2026': 115 });
    const r = search(db, { text: 'innentür t30' }, { jetzt: NOW });
    const g = r.gruppen[0]!;
    expect(g.indexiert).toBe(true);
    const x86 = g.treffer.find((t) => t.beauftragt)!;
    expect(x86.preis).toBe(1357);
    // Only the overall index: it names its series, without a distance to itself.
    expect(x86.indexWeg).toBe('1.180,00 € × 115 / 100 = +15 % (Reihe ‚Baupreisindex‘ (eigene Einstellung · Standard), 2023 → 2026)');
    const ohne2023 = withIndex(stock(), { '2025': 110, '2026': 115 });
    const r2 = search(ohne2023, { text: 'innentür t30' }, { jetzt: NOW });
    expect(r2.gruppen[0]!.indexiert).toBe(false);
    expect(r2.hinweise.join()).toMatch(/nicht für alle Treffer Werte/);
    expect(search(stock(), { text: 'tür' }, { jetzt: NOW }).hinweise.join()).toMatch(/Kein Preisindex eingetragen/);
  });

  it('exports a search as a table with each hit\'s origin', () => {
    const t = searchResultTable(search(stock(), { text: 'innentür t30' }, { jetzt: NOW }));
    expect(t.zeilen[0]).toMatchObject({ bieter: 'Hanseklar', beauftragt: 'beauftragt', projekt: 'Grundschule Am Weidengrund' });
    expect(String(t.zeilen.at(-1)?.kurztext)).toMatch(/^Statistik Stk: 4 Preise · Min 1\.180,00/);
  });
});

describe('keeping the database', () => {
  it('a source comes out whole', () => {
    const r = removeSource(stock(), 'c');
    expect(r.db.eintraege.some((e) => e.quelle === 'c')).toBe(false);
    expect(r.text).toBe('c.X84 entfernt (3 Preis(e)).');
  });

  it('the planner sets an award; the awarded prices then count as such', () => {
    const r = setSurcharge(stock(), { projekt: 'Feuerwache Nordtor', gewerk: 'Türen' }, 'Nordbau', NOW);
    const nordbau = r.db.eintraege.filter((e) => e.bieter === 'Nordbau');
    expect(nordbau.every((e) => isCommissioned(r.db, e))).toBe(true);
    expect(stockNumbers(r.db)).toEqual({ quellen: 4, preise: 9, projekte: 2, beauftragt: 3 });
    expect(setSurcharge(r.db, { projekt: 'Feuerwache Nordtor', gewerk: 'Türen' }, null, NOW).db.zuschlaege).toHaveLength(1);
  });

  it('the team file merges by checksum; a differing award is reported, the own one stays', () => {
    const own = stock();
    let foreign = add(emptyPriceDatabase(), fromBid(file('f.X84', '84', [dp('1.01.0010', 'Tür', 'Stk', 10)]), 'F', context('f'))).db;
    foreign = { ...foreign, quellen: [...foreign.quellen, ...own.quellen.slice(0, 1)], zuschlaege: [{ projekt: 'Grundschule Am Weidengrund', gewerk: 'Türen', bieter: 'Türwerk', datum: '2023-05-01', herkunft: 'planer' }], synonyme: [['a', 'b']] };
    const r = merge(own, foreign);
    expect(r.neu).toBe(1);
    expect(r.konflikte[0]).toMatch(/hier Hanseklar, in der Datei Türwerk/);
    expect(r.db.synonyme).toEqual([]);
  });

  it('round-trips its file and refuses another format', () => {
    const db = stock();
    const r = readPriceDatabase(priceDatabaseText(db));
    expect(r.ok && r.db).toEqual(db);
    expect(readPriceDatabase('{"format":"etwas/1"}')).toMatchObject({ ok: false });
    expect(readPriceDatabase('kein json')).toMatchObject({ ok: false });
  });

  it('becomes price candidates for the Schätzpreise block, without OZ', () => {
    const all = asPriceApproaches(stock());
    expect(all).toHaveLength(stock().eintraege.length);
    // Offered and awarded prices alike; the source says which was awarded.
    const a = all.filter((x) => x.quelle.endsWith('(beauftragt)'));
    expect(a).toEqual([
      {
        oz: null,
        kurztext: 'Innentür T30 RS, einflügelig',
        einheit: 'Stk',
        ep: 1180,
        quelle: 'Preisdatenbank · Grundschule Am Weidengrund · Türen · Hanseklar (beauftragt)',
        datum: '2023-05-02',
        // one column per project and bidder in the Preisauffächerung, the price as written beside it
        gruppe: 'Preisdatenbank · Grundschule Am Weidengrund · Türen · Hanseklar (beauftragt)',
        epQuelle: 1180,
        index: null,
      },
    ]);
  });
  it('ages: only prices from a year on, and every price indexed to the target year where the index covers it', () => {
    const db = withIndex(stock(), { '2023': 100, '2026': 115 });
    const awarded = (xs: ReturnType<typeof asPriceApproaches>) => xs.filter((x) => x.quelle.includes('(beauftragt)'));
    const all = awarded(asPriceApproaches(db, { zielJahr: 2026 }));
    expect(all).toHaveLength(1);
    expect(all[0]?.ep).toBe(1357);
    expect(all[0]?.quelle).toMatch(/1\.180,00 € × 115 \/ 100 = \+15 % \(Reihe ‚Baupreisindex‘ \(eigene Einstellung · Standard\), 2023 → 2026\)/);
    // the column stays the source, the index path and the written price travel beside it
    expect(all[0]?.gruppe).not.toMatch(/Baupreisindex/);
    expect(all[0]?.epQuelle).toBe(1180);
    expect(all[0]?.index).toMatch(/Baupreisindex‘ \(eigene Einstellung · Standard\), 2023 → 2026/);
    // A year filter after the price's year leaves it out; an undated price is left out too.
    expect(awarded(asPriceApproaches(db, { seitJahr: 2024 }))).toEqual([]);
    // Without the target year in the index nothing is indexed, and the source says why.
    const without = awarded(asPriceApproaches(withIndex(stock(), { '2023': 100 }), { zielJahr: 2026 }));
    expect(without[0]?.ep).toBe(1180);
    expect(without[0]?.quelle).toMatch(/Wert für 2026 fehlt — nicht indexiert/);
  });
});
