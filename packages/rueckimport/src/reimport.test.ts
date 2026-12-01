import { QUANTITY_MISSING_NOTE } from '@lv-studio/gaeb';
import type { Position } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import {
  type AvaFile,
  readAvaFile,
  ozIndex,
  ozKey,
  outliers,
  priceStatistics,
  bidComparison,
  bidComparisonAsTable,
  outlierList,
  bidComparisonOutlierPrint,
  bidComparisonPrint,
  defaultOutlierRule,
  reimportReason,
  DEFAULT_OPTIONS,
  comparisonAsTable,
  compare,
  apply,
} from './index.js';

interface Item {
  nr: string;
  qty?: string;
  qu?: string;
  up?: string;
  it?: string;
  kurz?: string;
  lang?: string;
}

function gaeb(dp: string, title: Record<string, Item[]>, ns = dp): string {
  const items = (list: Item[]) =>
    list
      .map(
        (i) =>
          `<Item RNoPart="${i.nr}">${i.qty !== undefined ? `<Qty>${i.qty}</Qty>` : ''}${i.qu !== undefined ? `<QU>${i.qu}</QU>` : ''}${i.up ? `<UP>${i.up}</UP>` : ''}${i.it ? `<IT>${i.it}</IT>` : ''}<Description><CompleteText><OutlineText>${i.kurz ?? `Kurz ${i.nr}`}</OutlineText><DetailTxt>${i.lang ?? `Lang ${i.nr}`}</DetailTxt></CompleteText></Description></Item>`,
      )
      .join('');
  const ctgy = Object.entries(title)
    .map(
      ([k, list]) =>
        `<BoQCtgy RNoPart="${k}"><LblTx>Titel ${k}</LblTx><BoQBody><Itemlist>${items(list)}</Itemlist></BoQBody></BoQCtgy>`,
    )
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA${ns}/3.3"><GAEBInfo><Version>3.3</Version><ProgSystem>Test</ProgSystem></GAEBInfo><Award><DP>${dp}</DP><BoQ><BoQInfo><Name>Test</Name></BoQInfo><BoQBody><BoQCtgy RNoPart="1"><LblTx>Los</LblTx><BoQBody>${ctgy}</BoQBody></BoQCtgy></BoQBody></BoQ></Award></GAEB>`;
}

function pos(
  oz: string,
  over: Partial<Position> = {},
  src: Partial<Position['source']> = {},
): Position {
  const [, t = '01', n = '0010'] = oz.split('.');
  return {
    key: `import:${oz}`,
    oz,
    title: t,
    unit: 'm²',
    source: { shortText: `Kurz ${n}`, longText: `Lang ${n}`, quantity: 10, ...src },
    unitPrice: null,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    manual: true,
    ...over,
  };
}

function readOne(xml: string, name = 'angebot.X84'): AvaFile {
  const r = readAvaFile(xml, name);
  if (!r.ok) throw new Error(r.fehler);
  return r.datei;
}

const NOW = '2026-11-04T09:00:00Z';

describe('leseAvaDatei', () => {
  it('reads X82 without changing the phase', () => {
    const d = readOne(
      gaeb('82', { '01': [{ nr: '0010', qty: '10', qu: 'm²', up: '5.00' }] }),
      'x.X82',
    );
    expect(d.phase).toBe('82');
    expect(d.positionen[0]!.ep).toBe(5);
    expect(d.bericht.some((m) => m.text.includes('auf 82 gesetzt'))).toBe(false);
  });

  it('reads the phase from the namespace when <DP> is missing', () => {
    const xml = gaeb('86', { '01': [{ nr: '0010', qty: '1', qu: 'St', up: '2' }] }).replace(
      '<DP>86</DP>',
      '',
    );
    expect(readOne(xml, 'ohne-endung.xml').phase).toBe('86');
  });

  it('reads the phase from the extension as last resort', () => {
    const xml = gaeb('84', { '01': [{ nr: '0010', qty: '1', qu: 'St', up: '2' }] })
      .replace('<DP>84</DP>', '')
      .replace('/DA84/', '/');
    expect(readOne(xml, 'angebot.x84').phase).toBe('84');
  });

  it('reports DP and namespace disagreeing, reads DP', () => {
    const xml = gaeb('84', { '01': [{ nr: '0010', qty: '1', qu: 'St', up: '2' }] }, '86');
    const r = readAvaFile(xml, 'a.X84');
    expect(r.ok && r.datei.phase).toBe('84');
    expect(r.bericht.some((m) => m.art === 'unklar' && m.text.includes('widersprechen sich'))).toBe(
      true,
    );
  });

  it('refuses an unknown phase and a file without phase', () => {
    const r1 = readAvaFile(gaeb('81', { '01': [{ nr: '0010', qty: '1', qu: 'St' }] }), 'a.X81');
    expect(r1.ok).toBe(false);
    const r2 = readAvaFile('<GAEB><Award><BoQ/></Award></GAEB>', 'a.xml');
    expect(r2.ok).toBe(false);
  });

  it('returns the reader error as fehler, never throws', () => {
    const r = readAvaFile('<GAEB><Award><DP>84</DP><BoQ></BoQ></Award></GAEB>', 'a.X84');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fehler).toMatch(/keine Positionen/);
  });

  it('keeps a missing price and a missing quantity missing', () => {
    const d = readOne(gaeb('84', { '01': [{ nr: '0010', qu: 'm²' }] }));
    expect(d.positionen[0]!.ep).toBeNull();
    expect(d.positionen[0]!.menge).toBeNull();
    expect(d.bericht.some((m) => m.text.includes('ohne <UP>'))).toBe(true);
  });

  it('marks a duplicate OZ', () => {
    const d = readOne(
      gaeb('84', {
        '01': [
          { nr: '0010', qty: '1', qu: 'St', up: '1' },
          { nr: '0010', qty: '2', qu: 'St', up: '1' },
        ],
      }),
    );
    expect(d.positionen.map((p) => p.doppelt)).toEqual([false, true]);
  });

  it('computes nothing into <IT>: GP stays as written', () => {
    const d = readOne(gaeb('84', { '01': [{ nr: '0010', qty: '2', qu: 'St', up: '3', it: '7' }] }));
    expect(d.positionen[0]!.gp).toBe(7);
  });

  it('reads <IT> past an empty item written as <Item … /> (as an AVA program writes it, no quantity and no price)', () => {
    const xml = gaeb('84', {
      '01': [
        { nr: '0010', qty: '2', qu: 'St', up: '3', it: '7' },
        { nr: '0020', qty: '4', qu: 'St', up: '5', it: '21' },
      ],
    }).replace('<Itemlist>', '<Itemlist><Item ID="A1" RNoPart="0005"/>');
    const d = readOne(xml);
    expect(d.positionen.map((p) => p.gp)).toEqual([null, 7, 21]);
    expect(d.bericht.some((m) => m.text.includes('nicht eindeutig zuordnen'))).toBe(false);
  });
});

describe('OZ matching', () => {
  it('compares numerically per part', () => {
    expect(ozKey('1.01.0010')).toBe(ozKey('01.1.10'));
  });

  it('falls back to title.position only when unique', () => {
    const idx = ozIndex(
      [{ oz: '2.01.0010' }, { oz: '2.01.0020' }, { oz: '3.01.0020' }],
      (e) => e.oz,
    );
    expect(idx.finde('1.01.0010').wie).toBe('titelPosition');
    const two = idx.finde('1.01.0020');
    expect(two.treffer).toBeNull();
    expect(two.mehrdeutig).toHaveLength(2);
  });
});

describe('vergleiche', () => {
  const file = readOne(
    gaeb('84', {
      '01': [
        { nr: '0010', qty: '10', qu: 'm²', up: '5', kurz: 'Kurz 0010 geändert' },
        { nr: '0020', qty: '10', qu: 'm', up: '7' },
        { nr: '0030', qty: '4', qu: 'St', up: '9' },
      ],
    }),
  );
  const lv = [pos('1.01.0010'), pos('1.01.0020'), pos('1.01.0040')];
  const v = compare(lv, file);

  it('reports rows only in the file and only in the LV', () => {
    expect(v.zahlen.nurDatei).toBe(1);
    expect(v.zahlen.nurLv).toBe(1);
    expect(v.zeilen.map((z) => `${z.oz}:${z.art}`)).toEqual([
      '1.01.0010:beide',
      '1.01.0020:beide',
      '1.01.0030:nurDatei',
      '1.01.0040:nurLv',
    ]);
  });

  it('detects a changed short text', () => {
    expect(v.zeilen[0]!.kurztext.geaendert).toBe(true);
    expect(v.zahlen.kurztextGeaendert).toBe(1);
  });

  it('flags a differing unit', () => {
    expect(v.zeilen[1]!.einheit.geaendert).toBe(true);
    expect(v.zahlen.einheitAbweichend).toBe(1);
  });

  it('computes GP when the file has no <IT>, and says so', () => {
    expect(v.zeilen[0]!.gpQuelle).toBe('berechnet');
    expect(v.zeilen[0]!.gp.nachher).toBe(50);
  });

  it('compares against the effective (manual) value', () => {
    const withManual = [
      pos('1.01.0010', {
        overrides: { quantity: { value: 12, original: 10, date: NOW, reason: 'x' } },
      }),
    ];
    const z = compare(withManual, file).zeilen[0]!;
    expect(z.menge.vorher).toBe(12);
    expect(z.menge.geaendert).toBe(true);
  });

  it('reports a GP that does not match quantity × EP', () => {
    const d = readOne(gaeb('84', { '01': [{ nr: '0010', qty: '2', qu: 'm²', up: '3', it: '7' }] }));
    expect(compare([pos('1.01.0010')], d).zeilen[0]!.hinweise.join()).toMatch(
      /weicht von Menge × EP/,
    );
  });

  it('exports as Tabelle with the draft note', () => {
    const t = comparisonAsTable(v);
    expect(t.zeilen).toHaveLength(4);
    expect(t.zeilen[0]).toMatchObject({
      oz: '1.01.0010',
      art: 'in beiden',
      kurztext_geaendert: 'geändert',
      ep_nachher: 5,
    });
    expect(t.zeilen[1]!.einheit).toBe('m² / m');
    expect(t.hinweise[0]).toMatch(/eigenen GAEB-Leser; an Dateien aus einem AVA-Programm geprüft/);
  });

  it('ignores removed positions', () => {
    const r = compare([pos('1.01.0010', { flags: { isRemoved: true } })], file);
    expect(r.zahlen.beide).toBe(0);
  });
});

describe('wendeAn', () => {
  const file = readOne(
    gaeb('84', {
      '01': [
        { nr: '0010', qty: '12', qu: 'm²', up: '5', kurz: 'Neu kurz', lang: 'Neu lang' },
        { nr: '0020', qty: '10', qu: 'm', up: '7' },
        { nr: '0030', qty: '4', qu: 'St', up: '9' },
      ],
    }),
  );

  it('defaults to prices only', () => {
    expect(DEFAULT_OPTIONS).toEqual({ preise: true, mengen: false, texte: false });
    const lv = [pos('1.01.0010')];
    const a = apply({ lvPositionen: lv, vergleich: compare(lv, file), jetzt: NOW });
    expect(a.operationen).toEqual([
      expect.objectContaining({
        art: 'preis',
        wert: 5,
        vorher: null,
        am: NOW,
        grund: 'Rückimport angebot.X84 (X84 Angebot)',
      }),
    ]);
  });

  it('takes quantities and texts when ticked', () => {
    const lv = [pos('1.01.0010')];
    const a = apply({
      lvPositionen: lv,
      vergleich: compare(lv, file),
      optionen: { preise: false, mengen: true, texte: true },
      jetzt: NOW,
    });
    expect(a.operationen.map((o) => (o.art === 'manuellerWert' ? o.feld : o.art))).toEqual([
      'quantity',
      'shortText',
      'longText',
    ]);
  });

  it('a rejected row changes nothing and is listed', () => {
    const lv = [pos('1.01.0010')];
    const a = apply({
      lvPositionen: lv,
      vergleich: compare(lv, file),
      entscheidungen: { 'oz:1.01.0010': 'ablehnen' },
      jetzt: NOW,
    });
    expect(a.operationen).toHaveLength(0);
    expect(a.nichtAngewendet[0]!.text).toBe('Zeile abgelehnt.');
  });

  it('a price over a locked price is a conflict', () => {
    const lv = [pos('1.01.0010', { unitPrice: 4 })];
    const a = apply({
      lvPositionen: lv,
      vergleich: compare(lv, file),
      preisSperren: { 'import:1.01.0010': { grund: 'Preis aus Verhandlung', am: '2026-10-01' } },
      jetzt: NOW,
    });
    expect(a.operationen).toHaveLength(0);
    expect(a.konflikte[0]).toMatchObject({ feld: 'unitPrice', dateiWert: 5, lvWert: 4 });
  });

  it('a quantity over a manual value is a conflict, not an overwrite', () => {
    const lv = [
      pos('1.01.0010', {
        overrides: { quantity: { value: 11, original: 10, date: '2026-10-01', reason: 'Aufmaß' } },
      }),
    ];
    const a = apply({
      lvPositionen: lv,
      vergleich: compare(lv, file),
      optionen: { mengen: true },
      jetzt: NOW,
    });
    expect(a.operationen.filter((o) => o.art === 'manuellerWert')).toHaveLength(0);
    expect(a.konflikte[0]).toMatchObject({
      feld: 'quantity',
      dateiWert: 12,
      lvWert: 11,
      manuell: { grund: 'Aufmaß' },
    });
  });

  it('a quantity over a locked generated value is a conflict', () => {
    const lv = [pos('1.01.0010', { manual: false, module: 'flaechen', key: 'flaechen:x' })];
    const a = apply({
      lvPositionen: lv,
      vergleich: compare(lv, file),
      optionen: { mengen: true },
      jetzt: NOW,
    });
    expect(a.konflikte[0]!.grund).toMatch(/gesperrt/);
  });

  it('an unlocked generated value takes the operation', () => {
    const lv = [pos('1.01.0010', { manual: false, unlocked: { quantity: true } })];
    const a = apply({
      lvPositionen: lv,
      vergleich: compare(lv, file),
      optionen: { mengen: true },
      jetzt: NOW,
    });
    expect(a.operationen.some((o) => o.art === 'manuellerWert' && o.feld === 'quantity')).toBe(
      true,
    );
  });

  it('a differing unit blocks price and quantity', () => {
    const lv = [pos('1.01.0020', { unit: 'm²' })];
    const a = apply({
      lvPositionen: lv,
      vergleich: compare(lv, file),
      optionen: { mengen: true },
      jetzt: NOW,
    });
    expect(a.operationen).toHaveLength(0);
    expect(a.nichtAngewendet.map((n) => n.text).join()).toMatch(/Einheit abweichend/);
  });

  it('a row only in the file is not proposed by default', () => {
    const lv = [pos('1.01.0010')];
    const a = apply({ lvPositionen: lv, vergleich: compare(lv, file), jetzt: NOW });
    expect(a.neuePositionen).toHaveLength(0);
  });

  it('accepted with texts and quantities it becomes a proposal', () => {
    const lv = [pos('1.01.0010')];
    const a = apply({
      lvPositionen: lv,
      vergleich: compare(lv, file),
      optionen: { mengen: true, texte: true },
      entscheidungen: { 'datei:1.01.0030': 'annehmen' },
      jetzt: NOW,
    });
    expect(a.neuePositionen).toHaveLength(1);
    expect(a.neuePositionen[0]).toMatchObject({
      key: 'rueckimport:1.01.0030',
      quantity: 4,
      unit: 'St',
      unitPrice: 9,
    });
  });

  it('accepted without texts it is refused with a reason', () => {
    const lv = [pos('1.01.0010')];
    const a = apply({
      lvPositionen: lv,
      vergleich: compare(lv, file),
      entscheidungen: { 'datei:1.01.0030': 'annehmen' },
      jetzt: NOW,
    });
    expect(a.neuePositionen).toHaveLength(0);
    expect(a.nichtAngewendet.some((n) => n.text.includes('braucht „Texte“ und „Mengen“'))).toBe(
      true,
    );
  });

  it('a file without a price leaves the own price', () => {
    const d = readOne(gaeb('84', { '01': [{ nr: '0010', qty: '10', qu: 'm²' }] }));
    const lv = [pos('1.01.0010', { unitPrice: 3 })];
    const a = apply({ lvPositionen: lv, vergleich: compare(lv, d), jetzt: NOW });
    expect(a.operationen).toHaveLength(0);
    expect(a.nichtAngewendet[0]!.text).toMatch(/Datei ohne Preis/);
  });

  it('builds the reason from file and phase', () => {
    expect(reimportReason({ dateiName: 'a.X86', phase: '86' })).toBe(
      'Rückimport a.X86 (X86 Auftrag)',
    );
  });
});

describe('preisspiegel', () => {
  const lv = [pos('1.01.0010', { unitPrice: 10 }), pos('1.01.0020', { unitPrice: null })];
  const a = readOne(
    gaeb('84', {
      '01': [
        { nr: '0010', qty: '10', qu: 'm²', up: '8' },
        { nr: '0020', qty: '10', qu: 'm²', up: '5' },
      ],
    }),
    'a.X84',
  );
  const b = readOne(gaeb('84', { '01': [{ nr: '0010', qty: '10', qu: 'm²', up: '12' }] }), 'b.X84');
  const c = readOne(gaeb('84', { '01': [{ nr: '0010', qty: '10', qu: 'm', up: '1' }] }), 'c.X84');
  const s = bidComparison(lv, [
    { bieter: 'A', datei: a },
    { bieter: 'B', datei: b },
    { bieter: 'C', datei: c },
  ]);

  it('lists EPs per bidder with min, median, max', () => {
    const z = s.zeilen[0]!;
    expect(z.eps).toEqual([8, 12, null]);
    expect([z.min, z.median, z.max]).toEqual([8, 10, 12]);
    expect(z.abweichungProzent).toEqual([-20, 20, null]);
  });

  it('a different unit is not compared and is said', () => {
    expect(s.zeilen[0]!.hinweise.join()).toMatch(/C: Einheit „m“/);
  });

  it('a missing price is missing in the sum, not 0', () => {
    expect(s.summen).toEqual([
      { bieter: 'A', summe: 130, ohnePreis: 0, withoutQuantity: 0 },
      { bieter: 'B', summe: 120, ohnePreis: 1, withoutQuantity: 0 },
      { bieter: 'C', summe: 0, ohnePreis: 2, withoutQuantity: 0 },
    ]);
    expect(s.zeilen[1]!.abweichungProzent[0]).toBeNull();
  });

  it('keeps the bidder order given; the ranking is a separate result', () => {
    expect(s.bieter).toEqual(['A', 'B', 'C']);
  });

  it('a priced position without quantity in the own LV counts as „ohne Menge“, not as missing price', () => {
    const open = [pos('1.01.0010'), pos('1.01.0020', { skipped: [QUANTITY_MISSING_NOTE] }, { quantity: undefined })];
    const t = bidComparison(open, [{ bieter: 'A', datei: a }]);
    expect(t.summen).toEqual([{ bieter: 'A', summe: 80, ohnePreis: 0, withoutQuantity: 1 }]);
  });

  it('exports as Tabelle with the no-ranking note', () => {
    const t = bidComparisonAsTable(s);
    expect(t.spalten.map((x) => x.key)).toContain('ep_3');
    expect(t.hinweise[0]).toMatch(/Keine Vergabeempfehlung/);
    expect(t.zeilen[0]!.ep_2).toBe(12);
  });
});

describe('statistics and the outlier band (0051)', () => {
  it('a statistic over nothing is null, not zeros', () => {
    expect(priceStatistics([])).toBeNull();
    expect(priceStatistics([10, 20, 30, 40])).toEqual({
      anzahl: 4,
      min: 10,
      max: 40,
      median: 25,
      mittelwert: 25,
      q1: 17.5,
      q3: 32.5,
    });
  });

  it('flags a price outside the band as „auffällig", with its numbers and the band\'s origin', () => {
    const rule = defaultOutlierRule();
    const stat = priceStatistics([10, 10, 10, 20]);
    const a = outliers(20, stat, rule);
    expect(a?.richtung).toBe('hoch');
    expect(a?.prozent).toBe(100);
    expect(a?.text).toMatch(/über dem Median 10,00 € \(Band ±35,0 %, vorbelegt, vom Planer zu bestätigen\)/);
    expect(outliers(12, stat, rule)).toBeNull();
  });

  it('applies no band below the minimum count, and none when the band is empty', () => {
    const rule = defaultOutlierRule();
    expect(outliers(100, priceStatistics([10, 100]), rule)).toBeNull();
    const empty = { ...rule, abweichungProzent: { ...rule.abweichungProzent, value: null } };
    expect(outliers(100, priceStatistics([10, 10, 100]), empty)).toBeNull();
  });
});

describe('Preisspiegel with outliers and print (0051)', () => {
  const lv = [pos('1.01.0010', { unitPrice: 10 }), pos('1.01.0020', { unitPrice: null })];
  const file = (ep10: string, ep20?: string) =>
    readOne(
      gaeb('84', {
        '01': [
          { nr: '0010', qty: '10', qu: 'm²', up: ep10 },
          ...(ep20 ? [{ nr: '0020', qty: '10', qu: 'm²', up: ep20 }] : []),
        ],
      }),
    );
  const s = bidComparison(lv, [
    { bieter: 'A', datei: file('10', '5') },
    { bieter: 'B', datei: file('11') },
    { bieter: 'C', datei: file('20') },
  ]);

  it('marks the outlier per bidder and counts the rows without a band', () => {
    const z = s.zeilen[0]!;
    expect(z.mittelwert).toBe(13.67);
    expect(z.auffaellig.map((a) => a?.richtung ?? null)).toEqual([null, null, 'hoch']);
    expect(s.auffaellig).toBe(1);
    // Row 0020 has one price only: no band, said once.
    expect(s.ohneBand).toBe(1);
    expect(s.bandHinweis).toMatch(/weniger als 3 Preisen/);
  });

  it('the AVA layout: EP and GP per bidder, min/max as words, a sum row that names its gaps', () => {
    const d = bidComparisonPrint(s, { layout: 'ava', kopf: ['Feuerwache Nordtor · Trockenbau'] });
    const keys = d.tabelle.spalten.map((x) => x.key);
    expect(keys).toEqual(['oz', 'kurztext', 'menge', 'einheit', 'schaetzpreis', 'ep_0', 'mk_0', 'gp_0', 'ep_1', 'mk_1', 'gp_1', 'ep_2', 'mk_2', 'gp_2']);
    const z = d.tabelle.zeilen[0]!;
    // C is also 100 % above the Schätzpreis 10,00 € (band ±25 %, vorbelegt).
    expect([z.mk_0, z.mk_2]).toEqual(['min', 'max auff. Schätz.']);
    expect(z.gp_2).toBe(200);
    const sum = d.tabelle.zeilen.at(-2)!;
    expect(sum.kurztext).toBe('Summe netto');
    expect([sum.gp_0, sum.gp_1, sum.mk_1]).toEqual([150, 110, '1 o. Preis']);
    expect(d.tabelle.hinweise).toContain('Feuerwache Nordtor · Trockenbau');
    expect(d.tabelle.hinweise.join()).toMatch(/Keine Vergabeempfehlung/);
    expect(d.pdf.quer).toBe(true);
  });

  it('an own layout prints only the ticked columns', () => {
    const d = bidComparisonPrint(s, {
      layout: 'eigen',
      spalten: { menge: false, schaetzpreis: false, abweichung: false, statistik: true, hinweise: true },
      marken: { minMax: false, ausreisser: false },
    });
    expect(d.tabelle.spalten.map((x) => x.key)).toEqual(['oz', 'kurztext', 'ep_0', 'ep_1', 'ep_2', 'min', 'median', 'mittel', 'max', 'hinweise']);
    expect(String(d.tabelle.zeilen[0]!.hinweise)).toMatch(/C: .*über dem Median/);
  });

  it('a bidder without a single price has no sum, not 0,00', () => {
    const t = bidComparison(lv, [{ bieter: 'A', datei: readOne(gaeb('84', { '01': [{ nr: '0010', qty: '10', qu: 'm²' }] })) }]);
    const sum = bidComparisonPrint(t, { layout: 'ava' }).tabelle.zeilen.find((z) => z.kurztext === 'Summe netto')!;
    expect(sum.gp_0).toBeNull();
  });
});
describe('Vergabe: Rangfolge, Budget, Referenz, print choices (30 Oct 2026)', () => {
  const lv = [pos('1.01.0010', { unitPrice: 10 }), pos('1.01.0020', { unitPrice: 4 })];
  const file = (ep10: string, ep20?: string) =>
    readOne(
      gaeb('84', {
        '01': [
          { nr: '0010', qty: '10', qu: 'm²', up: ep10 },
          ...(ep20 ? [{ nr: '0020', qty: '10', qu: 'm²', up: ep20 }] : []),
        ],
      }),
    );
  const bids = [
    { bieter: 'A', datei: file('12', '4') },
    { bieter: 'B', datei: file('10', '6') },
    { bieter: 'C', datei: file('9') },
    { bieter: 'D', datei: file('11', '5') },
  ];
  const s = bidComparison(lv, bids, defaultOutlierRule(), {
    budget: new Map([['1.01.0010', 8]]),
    budgetQuelle: 'Budget-LV.x83',
    referenz: new Map([['1.01.0020', { median: 4.5, min: 4, max: 5, anzahl: 3, quelle: 'Median aus 3 Ansätzen' }]]),
  });

  it('ranks complete bids by the recalculated sum; equal sums share a rank; an incomplete one is named, not ranked', () => {
    // A: 120 + 40 = 160 · B: 100 + 60 = 160 · D: 110 + 50 = 160 — all equal; C lacks 0020.
    const w = s.wertung.zeilen.map((x) => [x.bieter, x.summe, x.rang, x.grund]);
    expect(w).toEqual([
      ['A', 160, 1, null],
      ['B', 160, 1, null],
      ['D', 160, 1, null],
      ['C', 90, null, '1 Position(en) ohne Preis — nicht gereiht'],
    ]);
    expect(s.wertung.hinweis).toMatch(/Keine Vergabeempfehlung/);
  });

  it('a rank and the distance to the first follow the sum', () => {
    const t = bidComparison(lv, [bids[1]!, bids[0]!, { bieter: 'E', datei: file('20', '10') }]);
    expect(t.wertung.zeilen.map((x) => [x.bieter, x.rang, x.abstandProzent])).toEqual([
      ['B', 1, 0],
      ['A', 1, 0],
      ['E', 3, 87.5],
    ]);
  });

  it('holds each price against the budget and the office’s reference, with the band named', () => {
    const z = s.zeilen[0]!;
    expect(z.budgetpreis).toBe(8);
    // A 12 is 50 % above the budget 8; B 10 is 25 % — inside ±25 %.
    expect(z.bezug.budget.map((a) => a?.prozent ?? null)).toEqual([50, null, null, 37.5]);
    expect(z.bezug.budget[0]?.text).toMatch(/über dem Budgetpreis 8,00 € \(Band ±25,0 %, default, vom Planer zu bestätigen\)/);
    expect(s.zeilen[1]!.bezug.referenz.map((a) => a?.richtung ?? null)).toEqual([null, 'hoch', null, null]);
    expect(s.budgetsumme).toEqual({ summe: 80, ohnePreis: 1, withoutQuantity: 0 });
    expect(s.bezugAuffaellig.budget).toBe(2);
  });

  it('an empty reference band is not applied — silence is not „in order“', () => {
    const t = bidComparison(lv, bids, defaultOutlierRule(), {
      budget: new Map([['1.01.0010', 8]]),
      bezugsBand: { value: null, source: 'vorbelegt', confirmed: false },
    });
    expect(t.zeilen[0]!.bezug.budget.every((a) => a === null)).toBe(true);
  });

  it('prints the chosen bidders only, min/max among them, budget and reference columns, Mittel on its own', () => {
    const d = bidComparisonPrint(s, {
      layout: 'eigen',
      bieter: [0, 1],
      spalten: { abweichung: false, statistik: false, mittel: true, hinweise: false },
      marken: { minMax: true, ausreisser: false },
    });
    expect(d.tabelle.spalten.map((x) => x.key)).toEqual([
      'oz', 'kurztext', 'menge', 'einheit', 'schaetzpreis', 'budget', 'referenz', 'ep_0', 'mk_0', 'ep_1', 'mk_1', 'mittel',
    ]);
    const z = d.tabelle.zeilen[0]!;
    // Among A and B, B (10) is min and A (12) max — C's 9 is not printed.
    expect([z.mk_0, z.mk_1]).toEqual(['max', 'min']);
    expect(d.tabelle.hinweise.join(' ')).toMatch(/Gedruckt: 2 von 4 Bietern \(A, B\)/);
    const rank = d.tabelle.zeilen.at(-1)!;
    expect([rank.kurztext, rank.ep_0, rank.ep_1]).toEqual(['Rang (nachgerechnete Summe)', '1', '1']);
  });

  it('without a budget the budget column is not printed — an empty column would be an empty claim', () => {
    const t = bidComparison(lv, bids);
    const keys = bidComparisonPrint(t, { layout: 'eigen' }).tabelle.spalten.map((x) => x.key);
    expect(keys).not.toContain('budget');
    expect(keys).not.toContain('referenz');
  });

  it('lists every outlier with what it was compared with, and prints only them', () => {
    const liste = outlierList(s);
    expect(liste.map((x) => [x.oz, x.bieter, x.bezug])).toContainEqual(['1.01.0010', 'A', 'budget']);
    expect(liste.every((x) => x.text.length > 0)).toBe(true);
    const d = bidComparisonOutlierPrint(s, { bieter: [0] });
    expect(d.tabelle.zeilen.every((z) => z.bieter === 'A')).toBe(true);
    expect(d.tabelle.spalten.map((x) => x.key)).toContain('bezugswert');
  });
});
