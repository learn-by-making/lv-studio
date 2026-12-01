import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importGaeb } from '@lv-studio/gaeb';
import type { Position } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import {
  type AvaFile,
  DRAFT_HINT,
  NO_RATING,
  readAvaFile,
  bidComparison,
  compare,
  apply,
} from './index.js';

const FOLDER = join(import.meta.dirname, '..', '..', '..', 'beispiele', 'feuerwache-nordtor');
const X83 = '01_LV_Trockenbau_Nordtor.X83';
const X84 = '02_Angebot_Hanseklar_Trockenbau_Nordtor.X84';
const X86 = '03_Auftrag_Trockenbau_Nordtor.X86';
const text = (name: string) => readFileSync(join(FOLDER, name), 'utf8');

function readOne(name: string): AvaFile {
  const r = readAvaFile(text(name), name);
  if (!r.ok) throw new Error(r.fehler);
  return r.datei;
}

const ownLv: Position[] = importGaeb(text(X83), X83).positions;

describe('Feuerwache Nordtor — X84 Angebot', () => {
  const file = readOne(X84);

  it('reads all 15 positions as X84 with prices, marked as draft', () => {
    expect(file.phase).toBe('84');
    expect(file.positionen).toHaveLength(15);
    expect(file.positionen.every((p) => p.ep !== null)).toBe(true);
    expect(file.hinweis).toBe(DRAFT_HINT);
    expect(
      file.bericht.some((m) => m.text.includes('Phasenkennzeichen für den Leser auf 82')),
    ).toBe(true);
  });

  it('pairs <IT> with the items', () => {
    const p = file.positionen.find((x) => x.oz === '1.01.0030')!;
    expect(p.gp).toBe(38526.4);
    expect(p.menge).toBe(398);
  });

  it('finds the bidder comment of 02.0020 in the long text and takes it out', () => {
    const p = file.positionen.find((x) => x.oz === '1.02.0020')!;
    expect(p.bieterkommentar).toBe(
      'Bieterhinweis: Preis gilt nur zusammen mit Position 02.0010 (gleiche Kolonne).',
    );
    expect(p.langtext).toBe(
      'Gelochte Gipsplattendecke mit Vlieskaschierung, Lochanteil nach Raumakustik.',
    );
  });

  it('compares against the own X83: 15 prices new, 1 quantity, 0 texts, 1 comment', () => {
    const v = compare(ownLv, file);
    expect(v.zahlen).toMatchObject({
      beide: 15,
      nurDatei: 0,
      nurLv: 0,
      epGeaendert: 15,
      mengeGeaendert: 1,
      kurztextGeaendert: 0,
      langtextGeaendert: 0,
      einheitAbweichend: 0,
      bieterkommentare: 1,
    });
    const z = v.zeilen.find((x) => x.oz === '1.01.0030')!;
    expect(z.menge).toEqual({ vorher: 412.5, nachher: 398, geaendert: true });
    expect(z.ep).toEqual({ vorher: null, nachher: 96.8, geaendert: true });
    expect(z.gp.vorher).toBeNull();
    expect(z.gp.nachher).toBe(38526.4);
  });

  it('default (prices only): 15 price operations, the quantity stays', () => {
    const a = apply({
      lvPositionen: ownLv,
      vergleich: compare(ownLv, file),
      jetzt: '2026-11-04T09:00:00Z',
    });
    expect(a.operationen).toHaveLength(15);
    expect(a.operationen.every((o) => o.art === 'preis')).toBe(true);
    expect(a.konflikte).toHaveLength(0);
    expect(a.grund).toBe(`Rückimport ${X84} (X84 Angebot)`);
    expect(a.bieterkommentare).toHaveLength(1);
  });

  it('with quantities ticked the changed quantity becomes a manual value', () => {
    const a = apply({
      lvPositionen: ownLv,
      vergleich: compare(ownLv, file),
      optionen: { mengen: true },
      jetzt: '2026-11-04T09:00:00Z',
    });
    const m = a.operationen.filter((o) => o.art === 'manuellerWert');
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ oz: '1.01.0030', feld: 'quantity', wert: 398, vorher: 412.5 });
  });

  it('net offer total at the bidder quantities', () => {
    const sum = file.positionen.reduce((s, p) => s + (p.gp ?? 0), 0);
    expect(Math.round(sum * 100) / 100).toBe(172704.91);
  });
});

describe('Feuerwache Nordtor — X86 Auftrag', () => {
  const file = readOne(X86);

  it('reads as X86 with 15 prices', () => {
    expect(file.phase).toBe('86');
    expect(file.positionen.filter((p) => p.ep !== null)).toHaveLength(15);
  });

  it('against the X83: prices only, quantities as tendered, no comment', () => {
    const v = compare(ownLv, file);
    expect(v.zahlen.epGeaendert).toBe(15);
    expect(v.zahlen.mengeGeaendert).toBe(0);
    expect(v.zahlen.bieterkommentare).toBe(0);
  });

  it('against the offer: 03.0020 renegotiated, 01.0030 quantity back', () => {
    const bid = importGaeb(text(X84).replace('<DP>84</DP>', '<DP>82</DP>'), 'a.X82').positions;
    const v = compare(bid, file);
    const changed = v.zeilen.filter((z) => z.ep.geaendert);
    expect(changed.map((z) => z.oz)).toEqual(['1.03.0020']);
    expect(changed[0]!.ep).toEqual({ vorher: 79, nachher: 74.5, geaendert: true });
    expect(v.zeilen.filter((z) => z.menge.geaendert).map((z) => z.oz)).toEqual(['1.01.0030']);
    // The comment existed in the offer's long text and is gone in the order.
    expect(v.zahlen.langtextGeaendert).toBe(1);
  });

  it('order total: LIESMICH sum minus the renegotiation of 03.0020 (42,8 × 4,50)', () => {
    const sum = file.positionen.reduce((s, p) => s + (p.gp ?? 0), 0);
    expect(Math.round(sum * 100) / 100).toBe(173915.91);
    expect(Math.round((174108.51 - 42.8 * 4.5) * 100) / 100).toBe(173915.91);
  });
});

describe('Feuerwache Nordtor — X83 is not a return file', () => {
  it('is refused with a reason', () => {
    const r = readAvaFile(text(X83), X83);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fehler).toMatch(/X83 enthält keine Preise/);
  });
});

describe('Feuerwache Nordtor — Preisspiegel', () => {
  it('two bidders side by side, no ranking', () => {
    const a = readOne(X84);
    const b = readOne(X86);
    const lv = ownLv.map((p) => (p.oz === '1.01.0010' ? { ...p, unitPrice: 50 } : p));
    const s = bidComparison(lv, [
      { bieter: 'Hanseklar', datei: a },
      { bieter: 'Zweiter', datei: b },
    ]);
    expect(s.zeilen).toHaveLength(15);
    expect(s.hinweis).toBe(NO_RATING);
    const z = s.zeilen.find((x) => x.oz === '1.01.0010')!;
    expect(z.eps).toEqual([58.5, 58.5]);
    expect(z.abweichungProzent).toEqual([17, 17]);
    const v = s.zeilen.find((x) => x.oz === '1.03.0020')!;
    expect(v.min).toBe(74.5);
    expect(v.max).toBe(79);
    expect(v.median).toBe(76.75);
    expect(s.zeilen.find((x) => x.oz === '1.01.0030')!.hinweise.join()).toMatch(
      /Menge im Angebot 398/,
    );
    expect(s.summen.map((x) => x.bieter)).toEqual(['Hanseklar', 'Zweiter']);
    // LIESMICH „LV-Summe 174.108,51" = tendered quantities × offer prices.
    expect(s.summen[0]!.summe).toBe(174108.51);
    expect(s.summen[1]!.summe).toBe(173915.91);
    expect(s.bericht.some((m) => m.text.includes('kein Angebot (X84)'))).toBe(true);
    expect(s.schaetzsumme.ohnePreis).toBe(14);
  });
});

describe('Feuerwache Nordtor — Angebot mit umnummerierten Positionen (0064)', () => {
  const file = readOne('13_Angebot_Innenausbau-Wedel_umnummeriert_Nordtor.X84');

  it('finds the renumbered positions of title 02 by their text, and the rewritten one under its OZ — all as proposals', () => {
    const v = compare(ownLv, file);
    const proposals = v.zeilen
      .filter((z) => z.zuordnung && !z.zuordnung.bestaetigt)
      .map((z) => [z.zuordnung?.dateiOz.slice(-7), z.oz.slice(-7), z.zuordnung?.wie]);
    expect(proposals).toEqual([
      ['02.0030', '02.0020', 'text'],
      ['02.0040', '02.0030', 'text'],
      ['02.0050', '02.0040', 'text'],
      ['03.0020', '03.0020', 'ozSchwach'],
    ]);
    expect(v.zahlen.nurDatei).toBe(0);
    expect(v.zahlen.nurLv).toBe(0);
  });

  it('in the Preisspiegel the bidder is not ranked until the four pairs are confirmed', () => {
    const s = bidComparison(ownLv, [
      { bieter: 'Hanseklar', datei: readOne(X84) },
      { bieter: 'Innenausbau Wedel', datei: file },
    ]);
    expect(s.zuordnungsVorschlaege).toHaveLength(4);
    expect(s.wertung.zeilen.find((w) => w.bieter === 'Innenausbau Wedel')?.rang).toBeNull();
    const confirmed = s.zuordnungsVorschlaege.map((x) => ({
      quelle: x.bieter,
      dateiOz: x.zuordnung.dateiOz,
      dateiKurztext: x.zuordnung.dateiKurztext,
      positionKey: x.positionKey,
      wie: x.zuordnung.wie === 'text' ? ('text' as const) : ('ozSchwach' as const),
      grund: x.zuordnung.grund,
      am: '2026-11-04T09:00:00Z',
    }));
    const after = bidComparison(ownLv, [
      { bieter: 'Hanseklar', datei: readOne(X84) },
      { bieter: 'Innenausbau Wedel', datei: file, zuordnungen: confirmed },
    ]);
    expect(after.zuordnungsVorschlaege).toEqual([]);
    expect(after.wertung.zeilen.every((w) => w.rang !== null)).toBe(true);
  });
});
