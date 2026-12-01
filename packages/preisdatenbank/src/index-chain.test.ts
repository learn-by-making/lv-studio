import { describe, expect, it } from 'vitest';
import {
  asSeries,
  assignTrade,
  readIndexSettings,
  indexState,
  indexGone,
  emptyProjectIndexChoice,
  type ProjectIndexChoice,
  readProjectIndexChoice,
  removeSeries,
  chooseSeries,
  setSeries,
} from './index-chain.js';
import { readPriceDatabase, priceDatabaseText } from './stock.js';
import { type IndexSettings, emptyIndexSettings, PRICE_DATABASE_FORMAT } from './types.js';

// Invented values: no index number from memory ships, not even in a test.
const TOTAL = asSeries({ name: 'Gesamt Büro', quelle: 'Test', werte: { '2021-Q2': 100, '2026-Q3': 104.17 } });
const PAINTER = asSeries({ name: 'Ausbau – Malerarbeiten', quelle: 'Test', werte: { '2021-Q2': 118.2, '2026-Q3': 131.5 } });
const SCHULE = asSeries({ name: 'Schule gesamt', quelle: 'Test', werte: { '2021-Q2': 100, '2026-Q3': 110 } });
const PROJECT_PAINTER = asSeries({ name: 'Projekt Maler', quelle: 'Test', werte: { '2021-Q2': 100, '2026-Q3': 125 } });

function settings(over: Partial<IndexSettings> = {}): IndexSettings {
  return { reihen: [TOTAL, PAINTER, SCHULE, PROJECT_PAINTER], standard: TOTAL.schluessel, gewerke: {}, ...over };
}

const db = (indices: IndexSettings) => ({ indizes: indices });
const MAI_2021 = '2021-05-10';

describe('the index chain: the first stage that is set wins', () => {
  it('Default: nothing set — prices as offered, no text per price', () => {
    const r = indexGone(db(emptyIndexSettings()), 12, MAI_2021, 2026, { gewerk: 'Malerarbeiten' });
    expect(r).toEqual({ preis: 12, text: null, indexiert: false, reihe: null, abstand: null });
    expect(indexState(emptyIndexSettings())).toMatch(/Kein Preisindex .* wie angeboten/);
    // Series read in, but none chosen: still as offered, and said.
    expect(indexState(settings({ standard: null }))).toMatch(/keine gewählt .* wie angeboten/);
  });

  it('4 · eigener Standard: only the overall index — named, without a distance note', () => {
    const r = indexGone(db(settings()), 12, MAI_2021, 2026, { gewerk: 'Malerarbeiten' });
    expect(r.reihe?.stufe).toBe('eigene-standard');
    expect(r.abstand).toBeNull();
    expect(r.text).toBe('12,00 € × 104,17 / 100 = +4,2 % (Reihe ‚Gesamt Büro‘ (eigene Einstellung · Standard), 2021/Q2 → 2026/Q3)');
    expect(r.preis).toBe(12.5);
  });

  it('3 · Projekt (Bauwerksart) beats the own Standard', () => {
    const project: ProjectIndexChoice = { bauwerksart: SCHULE.schluessel, gewerke: {} };
    const r = indexGone(db(settings()), 12, MAI_2021, 2026, { gewerk: 'Malerarbeiten', projekt: project });
    expect(r.reihe?.stufe).toBe('projekt-bauwerksart');
    expect(r.text).toContain('Reihe ‚Schule gesamt‘ (Projekteinstellung · Bauwerksart)');
    expect(r.abstand).toBeNull();
  });

  it('2 · eigene Einstellung · Gewerk: the Gewerk series, with its distance to the overall index beside it', () => {
    const on = settings({ gewerke: assignTrade({}, 'Malerarbeiten', PAINTER.schluessel) });
    const r = indexGone(db(on), 12, MAI_2021, 2026, { gewerk: ' malerarbeiten ' });
    expect(r.reihe?.stufe).toBe('eigene-gewerk');
    expect(r.preis).toBe(13.35);
    // 131,5 / 118,2 against 104,17 / 100: the trade rose 6,8 % more than the whole.
    expect(r.text).toBe(
      '12,00 € × 131,5 / 118,2 = +11,3 % (Reihe ‚Ausbau – Malerarbeiten‘ (eigene Einstellung · Gewerk), 2021/Q2 → 2026/Q3) · Gewerk +6,8 % gegenüber gesamt (Gesamt Büro)',
    );
    // Another Gewerk has no assignment: the Standard applies.
    expect(indexGone(db(on), 12, MAI_2021, 2026, { gewerk: 'Trockenbau' }).reihe?.stufe).toBe('eigene-standard');
  });

  it('1 · Projekt · Gewerk beats the own Gewerk series; the distance is to the project overall series', () => {
    const on = settings({ gewerke: { Malerarbeiten: PAINTER.schluessel } });
    const project: ProjectIndexChoice = { bauwerksart: SCHULE.schluessel, gewerke: { Malerarbeiten: PROJECT_PAINTER.schluessel } };
    const r = indexGone(db(on), 12, MAI_2021, 2026, { gewerk: 'Malerarbeiten', projekt: project });
    expect(r.reihe?.stufe).toBe('projekt-gewerk');
    expect(r.text).toContain('Reihe ‚Projekt Maler‘ (Projekteinstellung · Gewerk)');
    // 125 / 100 against 110 / 100 = +13,6 %.
    expect(r.abstand).toBe('Gewerk +13,6 % gegenüber gesamt (Schule gesamt)');
    // Without a project, the own Gewerk series applies.
    expect(chooseSeries(on, { gewerk: 'Malerarbeiten' }).gilt?.stufe).toBe('eigene-gewerk');
  });

  it('a Gewerk series without an overall index says there is nothing to compare with', () => {
    const on = settings({ standard: null, gewerke: { Malerarbeiten: PAINTER.schluessel } });
    expect(indexGone(db(on), 12, MAI_2021, 2026, { gewerk: 'Malerarbeiten' }).abstand).toBe('kein Gesamtindex gesetzt — kein Vergleich mit gesamt');
    const gap = asSeries({ name: 'Gesamt lückenhaft', quelle: 'Test', werte: { '2026-Q3': 104 } });
    const withGap = { ...on, reihen: [...on.reihen, gap], standard: gap.schluessel };
    expect(indexGone(db(withGap), 12, MAI_2021, 2026, { gewerk: 'Malerarbeiten' }).abstand).toBe(
      'Gesamtindex ‚Gesamt lückenhaft‘ ohne Wert für 2021/Q2 — kein Vergleich mit gesamt',
    );
  });

  it('a stage naming a series that is gone is passed over, and the Rechenweg says so', () => {
    const project: ProjectIndexChoice = { bauwerksart: null, gewerke: { Malerarbeiten: 'hand:weg' } };
    const r = indexGone(db(settings()), 12, MAI_2021, 2026, { gewerk: 'Malerarbeiten', projekt: project });
    expect(r.reihe?.stufe).toBe('eigene-standard');
    expect(r.text).toMatch(/^Projekteinstellung · Gewerk: Reihe „weg“ fehlt in den eigenen Einstellungen — übergangen\. 12,00 €/);
  });

  it('no price level or no value: not indexed, the series named', () => {
    expect(indexGone(db(settings()), 12, null, 2026).text).toBe('Preisstand unbekannt — nicht indexiert (Reihe ‚Gesamt Büro‘ (eigene Einstellung · Standard))');
    expect(indexGone(db(settings()), 12, '2019', 2026).text).toBe('Reihe ‚Gesamt Büro‘ (eigene Einstellung · Standard): Wert für 2019 fehlt — nicht indexiert');
  });
});

describe('keeping the series', () => {
  it('the first single series becomes the Standard; removing one clears what named it', () => {
    const one = setSeries(emptyIndexSettings(), [TOTAL]);
    expect(one.standard).toBe(TOTAL.schluessel);
    const two = { ...setSeries(one, [PAINTER]), gewerke: { Malerarbeiten: PAINTER.schluessel } };
    expect(two.standard).toBe(TOTAL.schluessel);
    const gone = removeSeries(two, PAINTER.schluessel);
    expect(gone.geloest).toEqual(['Malerarbeiten']);
    expect(gone.ein.gewerke).toEqual({});
    expect(removeSeries(two, TOTAL.schluessel).ein.standard).toBeNull();
    // Typing the same name again replaces the series rather than adding a second.
    expect(setSeries(two, [{ ...TOTAL, werte: { 2026: 1 } }]).reihen).toHaveLength(2);
  });

  it('one entry per Gewerk, whatever its spelling; null takes it back', () => {
    const z = assignTrade({ Malerarbeiten: 'a' }, ' malerarbeiten', 'b');
    expect(z).toEqual({ malerarbeiten: 'b' });
    expect(assignTrade(z, 'MALERARBEITEN', null)).toEqual({});
  });

  it('a project choice is read defensively', () => {
    expect(readProjectIndexChoice(undefined)).toEqual(emptyProjectIndexChoice());
    expect(readProjectIndexChoice({ bauwerksart: 3, gewerke: { Maler: 'hand:x', Fliesen: 5 } })).toEqual({ bauwerksart: null, gewerke: { Maler: 'hand:x' } });
  });
});

describe('the file: format /2, and a /1 file is still read', () => {
  it('an old file with one index becomes one series and the Standard, and indexes as before', () => {
    const old = JSON.stringify({
      format: 'lvstudio-preisdatenbank/1',
      quellen: [],
      eintraege: [],
      zuschlaege: [],
      synonyme: [],
      index: { name: 'Baupreisindex', quelle: 'eigene Eingabe', werte: { 2023: 100, 2026: 115, 2024: 'x' } },
    });
    const r = readPriceDatabase(old);
    if (!r.ok) throw new Error(r.fehler);
    expect(r.db.format).toBe(PRICE_DATABASE_FORMAT);
    expect(r.db.indizes).toEqual({
      reihen: [{ schluessel: 'hand:Baupreisindex', name: 'Baupreisindex', quelle: 'eigene Eingabe', werte: { 2023: 100, 2026: 115 } }],
      standard: 'hand:Baupreisindex',
      gewerke: {},
    });
    expect(indexGone(r.db, 1180, '2023-05-02', 2026).preis).toBe(1357);
    // Without an index the old file has no series.
    expect(readIndexSettings({ index: null })).toEqual(emptyIndexSettings());
  });

  it('round-trips the series, the Standard and the Gewerk assignment', () => {
    const r = readPriceDatabase(priceDatabaseText({ format: PRICE_DATABASE_FORMAT, quellen: [], eintraege: [], zuschlaege: [], synonyme: [], indizes: settings({ gewerke: { Maler: PAINTER.schluessel } }) }));
    expect(r.ok && r.db.indizes).toEqual(settings({ gewerke: { Maler: PAINTER.schluessel } }));
    expect(priceDatabaseText({ format: PRICE_DATABASE_FORMAT, quellen: [], eintraege: [], zuschlaege: [], synonyme: [], indizes: settings() })).not.toContain('"index"');
  });
});
