import { DRAFT_HINT } from '@lv-studio/rueckimport';
import { describe, expect, it } from 'vitest';
import { fromBid } from './ingest.js';
import { add } from './stock.js';
import { asSeries } from './index-chain.js';
import { asPriceApproaches, search } from './search.js';
import { emptyPriceDatabase } from './types.js';
import { fromBidComparison, adoptBidComparison, bidComparisonPreview, type MirrorPrices } from './adoption.js';

const NOW = '2026-11-05T10:00:00.000Z';

/** A Preisspiegel result as the PRS wire carries it (built for the test; fictional bidders). */
const MIRROR: MirrorPrices = {
  bieter: ['Hanseklar', 'Nordbau'],
  zeilen: [
    { oz: '01.0010', kurztext: 'Ständerwand GK 100 mm', einheit: 'm2', menge: 120, eps: [48.5, 51] },
    { oz: '01.0020', kurztext: 'Vorsatzschale GK', einheit: 'm2', menge: 40, eps: [null, 39.9] },
    { oz: '01.0030', kurztext: 'Revisionsklappe', einheit: '', menge: 3, eps: [85, 90] },
  ],
  nachlaesse: [null, { prozent: 3 }],
};

const INPUT = {
  vergabe: { projekt: 'Feuerwache Nordtor', los: '2', gewerk: 'Trockenbau' },
  angebotsdatum: { Hanseklar: '2026-03-12' },
  jetzt: NOW,
  lv: [{ oz: '01.0010', kurztext: 'Ständerwand GK 100 mm', langtext: 'Metallständerwand, beidseitig einlagig beplankt' }],
};

describe('In Preisdatenbank übernehmen', () => {
  it('one source per bidder: bidder, offer date and Vergabe; per price OZ, short text, unit — as offered', () => {
    const [h, n] = fromBidComparison(MIRROR, INPUT);
    expect(h?.quelle).toMatchObject({ art: 'preisspiegel', projekt: 'Feuerwache Nordtor', los: '2', gewerk: 'Trockenbau', preisstand: '2026-03-12', bieter: ['Hanseklar'] });
    expect(h?.eintraege).toEqual([
      expect.objectContaining({ oz: '01.0010', kurztext: 'Ständerwand GK 100 mm', einheit: 'm2', ep: 48.5, menge: 120, bieter: 'Hanseklar', langtext: 'Metallständerwand, beidseitig einlagig beplankt' }),
    ]);
    // A missing price and a price without unit are counted, never stored as 0.
    expect(h?.ausgelassen).toEqual(['Hanseklar 01.0020: kein Einheitspreis', 'Hanseklar 01.0030: keine Einheit — ein Preis ohne Einheit vergleicht mit nichts']);
    // No date given: unknown, said; the discount is not worked into the EP.
    expect(n?.quelle.preisstand).toBeNull();
    expect(n?.quelle.bericht.join(' | ')).toMatch(/Angebotsdatum fehlt — nicht indexierbar.*Nachlass des Angebots nicht eingerechnet/);
    expect(n?.eintraege.map((x) => x.ep)).toEqual([51, 39.9]);
  });

  it('the preview writes nothing; the click takes over, a second click reports instead of doubling', () => {
    const db = emptyPriceDatabase();
    const a = fromBidComparison(MIRROR, INPUT);
    const v = bidComparisonPreview(db, a);
    expect(v).toMatchObject({ preise: 3, doppelt: {}, ohneDatum: ['Nordbau'] });
    expect(db.eintraege).toHaveLength(0);
    const r = adoptBidComparison(db, a);
    expect(r.neu).toBe(3);
    expect(r.zeilen[0]).toBe('Hanseklar: 1 Preis(e) übernommen (Angebot vom 12.03.2026, nicht indexiert, 2 ohne Preis oder Einheit ausgelassen)');
    const secondValue = adoptBidComparison(r.db, fromBidComparison(MIRROR, { ...INPUT, jetzt: '2026-11-06T08:00:00.000Z' }));
    expect(secondValue.neu).toBe(0);
    expect(secondValue.db.eintraege).toHaveLength(3);
    expect(secondValue.zeilen[0]).toBe('Hanseklar: schon in der Preisdatenbank (mit diesem Baustein, aufgenommen am 05.11.2026) — nicht doppelt übernommen');
    expect(Object.keys(bidComparisonPreview(r.db, a).doppelt)).toEqual(['Hanseklar', 'Nordbau']);
  });

  it('the same bidder already read in from his offer file (same project and Gewerk) is the same source', () => {
    const x84 = fromBid(
      { dateiName: 'h.X84', phase: '84', name: 'T', programm: 'T', hinweis: DRAFT_HINT, bericht: [], positionen: [] },
      'Hanseklar',
      { pruefsumme: 'abc', datei: 'h.X84', projekt: 'Feuerwache Nordtor', gewerk: 'Trockenbau', preisstand: null, jetzt: NOW },
    );
    const db = add(emptyPriceDatabase(), x84).db;
    const r = adoptBidComparison(db, fromBidComparison(MIRROR, INPUT));
    expect(r.zeilen[0]).toMatch(/^Hanseklar: schon in der Preisdatenbank \(aus h\.X84/);
    expect(r.zeilen[1]).toMatch(/^Nordbau: 2 Preis\(e\) übernommen/);
  });

  it('Schätzpreise reads them as before; indexed only when read, so a later index makes them right', () => {
    const db = adoptBidComparison(emptyPriceDatabase(), fromBidComparison(MIRROR, INPUT)).db;
    expect(db.eintraege.find((e) => e.bieter === 'Hanseklar')?.ep).toBe(48.5);
    const withoutIndex = asPriceApproaches(db, { zielJahr: 2027 });
    expect(withoutIndex.find((x) => x.epQuelle === 48.5)).toMatchObject({ ep: 48.5, index: null, quelle: 'Preisdatenbank · Feuerwache Nordtor · Trockenbau · Hanseklar' });
    const withPart = { ...db, indizes: { reihen: [asSeries({ name: 'Test', quelle: 'Test', werte: { '2026-Q1': 100, '2027-Q2': 110 } })], standard: 'hand:Test', gewerke: {} } };
    expect(asPriceApproaches(withPart, { zielJahr: 2027 }).find((x) => x.epQuelle === 48.5)?.ep).toBe(53.35);
    expect(search(withPart, { text: 'ständerwand' }, { jetzt: NOW }).anzahl).toBe(2);
  });
});
