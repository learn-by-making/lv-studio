import type { Position } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { type AvaFile, type StoredAssignment, readAvaFile, bidComparison, compare, apply } from './index.js';

interface Item {
  nr: string;
  kurz: string;
  up: string;
  qu?: string;
}

function x84(items: Item[]): AvaFile {
  const its = items
    .map((i) => `<Item RNoPart="${i.nr}"><Qty>10</Qty><QU>${i.qu ?? 'm²'}</QU><UP>${i.up}</UP><Description><CompleteText><OutlineText>${i.kurz}</OutlineText><DetailTxt>Lang</DetailTxt></CompleteText></Description></Item>`)
    .join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?><GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA84/3.3"><GAEBInfo><Version>3.3</Version><ProgSystem>Test</ProgSystem></GAEBInfo><Award><DP>84</DP><BoQ><BoQInfo><Name>Test</Name></BoQInfo><BoQBody><BoQCtgy RNoPart="1"><LblTx>Los</LblTx><BoQBody><BoQCtgy RNoPart="01"><LblTx>Titel</LblTx><BoQBody><Itemlist>${its}</Itemlist></BoQBody></BoQCtgy></BoQBody></BoQCtgy></BoQBody></BoQ></Award></GAEB>`;
  const r = readAvaFile(xml, 'angebot.X84');
  if (!r.ok) throw new Error(r.fehler);
  return r.datei;
}

function pos(oz: string, short: string, unit = 'm²'): Position {
  return {
    key: `k:${oz}`,
    oz,
    title: '01',
    unit,
    source: { shortText: short, longText: 'Lang', quantity: 10 },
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
  } as Position;
}

const LV = [pos('1.01.0010', 'Gipskartonwand 100 mm einfach beplankt'), pos('1.01.0020', 'Wandanschluss gleitend', 'm'), pos('1.01.0030', 'Revisionsöffnung 30 x 30 cm', 'St')];
// The bidder inserted a position and renumbered the rest; 0030 got a rewritten text.
const FILE = x84([
  { nr: '0010', kurz: 'Gipskartonwand 100 mm einfach beplankt', up: '48.00' },
  { nr: '0015', kurz: 'Zulage Feuchtraumplatte', up: '6.00' },
  { nr: '0025', kurz: 'Wandanschluss gleitend', up: '9.50', qu: 'm' },
  { nr: '0030', kurz: 'Bodentür', up: '120.00', qu: 'St' },
]);
const NOW = '2026-11-04T09:00:00Z';

describe('matching a returned file beyond the OZ (0064 A)', () => {
  it('same OZ and text is certain; renumbered and rewritten are proposals with their reason', () => {
    const v = compare(LV, FILE);
    const z = (oz: string) => v.zeilen.find((x) => x.oz === oz);
    expect(z('1.01.0010')?.zuordnung).toMatchObject({ wie: 'oz', bestaetigt: true });
    expect(z('1.01.0020')?.zuordnung).toMatchObject({ wie: 'text', bestaetigt: false, dateiOz: '1.01.0025' });
    expect(z('1.01.0020')?.hinweise.join(' ')).toContain('Zuordnung vorgeschlagen (Datei 1.01.0025 → LV 1.01.0020)');
    expect(z('1.01.0030')?.zuordnung).toMatchObject({ wie: 'ozSchwach', bestaetigt: false });
    expect(v.zeilen.filter((x) => x.art === 'nurDatei').map((x) => x.oz)).toEqual(['1.01.0015']);
  });

  it('a proposal is never applied, not even when ticked', () => {
    const v = compare(LV, FILE);
    const id = v.zeilen.find((x) => x.oz === '1.01.0020')?.id as string;
    const a = apply({ lvPositionen: LV, vergleich: v, jetzt: NOW, entscheidungen: { [id]: 'annehmen' } });
    expect(a.operationen.map((o) => o.oz)).toEqual(['1.01.0010']);
    expect(a.nichtAngewendet.find((n) => n.oz === '1.01.0020')?.text).toContain('erst bestätigen');
  });

  it('a stored confirmation counts on the next return, and is asked again when the file changed (0064 B)', () => {
    const g: StoredAssignment = { quelle: 'Bieter A', dateiOz: '1.01.0025', dateiKurztext: 'Wandanschluss gleitend', positionKey: 'k:1.01.0020', wie: 'text', grund: 'Kurztext zu 100 % gleich', am: '2026-11-03T10:00:00Z' };
    const v = compare(LV, FILE, [g]);
    const z = v.zeilen.find((x) => x.oz === '1.01.0020');
    expect(z?.zuordnung).toMatchObject({ wie: 'gespeichert', bestaetigt: true });
    const a = apply({ lvPositionen: LV, vergleich: v, jetzt: NOW });
    expect(a.operationen.find((o) => o.oz === '1.01.0020')).toMatchObject({ art: 'preis', wert: 9.5 });
    const different = compare(LV, FILE, [{ ...g, dateiKurztext: 'Wandanschluss starr' }]);
    expect(different.zeilen.find((x) => x.oz === '1.01.0020')?.zuordnung?.bestaetigt).toBe(false);
  });
});

describe('the Preisspiegel matches the same way (0064 A + B)', () => {
  const g: StoredAssignment = { quelle: 'Bieter A', dateiOz: '1.01.0025', dateiKurztext: 'Wandanschluss gleitend', positionKey: 'k:1.01.0020', wie: 'text', grund: 'Kurztext zu 100 % gleich', am: '2026-11-03T10:00:00Z' };

  it('a proposed pair is listed with its price, which does not count until confirmed', () => {
    const s = bidComparison(LV, [{ bieter: 'Bieter A', datei: FILE }]);
    expect(s.zuordnungsVorschlaege.map((v) => [v.oz, v.zuordnung.dateiOz, v.ep])).toEqual([
      ['1.01.0020', '1.01.0025', 9.5],
      ['1.01.0030', '1.01.0030', 120],
    ]);
    expect(s.zeilen.find((z) => z.oz === '1.01.0020')?.eps).toEqual([null]);
    expect(s.wertung.zeilen[0]?.rang).toBeNull();
    expect(s.bericht.some((m) => m.text.includes('2 Zuordnung(en) nur vorgeschlagen'))).toBe(true);
  });

  it('a confirmation of this bidder counts; another bidder’s does not', () => {
    const s = bidComparison(LV, [{ bieter: 'Bieter A', datei: FILE, zuordnungen: [g] }, { bieter: 'Bieter B', datei: FILE, zuordnungen: [] }]);
    const z = s.zeilen.find((x) => x.oz === '1.01.0020');
    expect(z?.eps).toEqual([9.5, null]);
    expect(z?.hinweise.join(' ')).toContain('Bieter A: Datei 1.01.0025 → 1.01.0020');
  });
});

describe('a turned-down proposal (0064 B)', () => {
  it('is not made again for that position; the file position stays only in the file', () => {
    const no: StoredAssignment = { quelle: 'angebot.X84', dateiOz: '1.01.0025', dateiKurztext: 'Wandanschluss gleitend', positionKey: 'k:1.01.0020', wie: 'text', grund: 'Kurztext zu 100 % gleich', am: '2026-11-03T10:00:00Z', abgelehnt: true };
    const v = compare(LV, FILE, [no]);
    expect(v.zeilen.find((x) => x.oz === '1.01.0020')?.art).toBe('nurLv');
    expect(v.zeilen.filter((x) => x.art === 'nurDatei').map((x) => x.oz)).toContain('1.01.0025');
  });
});
