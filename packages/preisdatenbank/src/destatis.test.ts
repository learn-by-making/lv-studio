import { describe, expect, it } from 'vitest';
import { destatisSource, indexFromSeries, readDestatisConstructionPriceIndex, seriesFromDestatis } from './destatis.js';
import { asSeries, indexGone, priceLevelParts, setSeries } from './index-chain.js';
import { emptyPriceDatabase } from './types.js';

// The shape of a GENESIS „Flatfile CSV“ export of table 61261-0002; the values are invented.
const HEADER =
  'statistics_code;statistics_label;time_code;time_label;time;1_variable_code;1_variable_label;1_variable_attribute_code;1_variable_attribute_label;2_variable_code;2_variable_label;2_variable_attribute_code;2_variable_attribute_label;3_variable_code;3_variable_label;3_variable_attribute_code;3_variable_attribute_label;4_variable_code;4_variable_label;4_variable_attribute_code;4_variable_attribute_label;5_variable_code;5_variable_label;5_variable_attribute_code;5_variable_attribute_label;value;value_unit;value_variable_code;value_variable_label';
const line = (year: string, month: string, trade: string, label: string, value: string) =>
  `61261;Preisindizes für die Bauwirtschaft;JAHR;Jahr;${year};QUARM1;Berichtsmonat im Quartal;${month};Monat;DINSG;Deutschland insgesamt;DG;Deutschland;STEMW1;Messzahlen mit/ohne Umsatzsteuer;STEMW1;Indizes einschließlich Umsatzsteuer;BAUAR1;Gebäudearten;BPNG1;Bürogebäude;BAUAR4;Bauarbeiten (Hochbau);${trade};${label};${value};2021=100;PRE002;Baupreisindizes`;
const FILE = [
  `﻿${HEADER}`,
  line('2023', 'MONAT05', 'BPNB443', 'Trockenbauarbeiten', '120,0'),
  line('2025', 'MONAT11', 'BPNB443', 'Trockenbauarbeiten', '132,0'),
  line('2025', 'MONAT08', 'BPNB443', 'Trockenbauarbeiten', '131,0'),
  line('2025', 'MONAT11', 'BPNB495', 'Maler- und Lackierarbeiten, Beschichtungen', '128,5'),
  line('2026', 'MONAT02', 'BPNB495', 'Maler- und Lackierarbeiten, Beschichtungen', '...'),
  'kaputt;zu;kurz',
].join('\r\n');

describe('Destatis construction price index, read from the planner’s own download (0063)', () => {
  it('one series per characteristic combination, quarters from the report month, missing values left out', () => {
    const r = readDestatisConstructionPriceIndex(FILE);
    if (!r.ok) throw new Error(r.grund);
    expect(r.tabelle).toBe('61261');
    expect(r.reihen.map((x) => x.name)).toEqual([
      'Indizes einschließlich Umsatzsteuer · Bürogebäude · Maler- und Lackierarbeiten, Beschichtungen',
      'Indizes einschließlich Umsatzsteuer · Bürogebäude · Trockenbauarbeiten',
    ]);
    expect(r.reihen[1]?.werte).toEqual({ '2023-Q2': 120, '2025-Q4': 132, '2025-Q3': 131 });
    expect(r.reihen[1]?.einheit).toBe('2021=100');
    expect(r.meldungen.join(' | ')).toContain('1 Angabe(n) ohne Wert');
    expect(r.meldungen.join(' | ')).toContain('1 Zeile(n) nicht lesbar');
  });

  it('refuses the classic table CSV and anything else with a reason', () => {
    expect(readDestatisConstructionPriceIndex('GENESIS-Tabelle: 61261-0002\nPreisindizes;...')).toMatchObject({ ok: false, grund: expect.stringContaining('Flatfile CSV') });
    expect(readDestatisConstructionPriceIndex('a;b\n1;2')).toMatchObject({ ok: false });
  });

  it('a chosen series indexes a price by quarter, with the deviation in percent and the source', () => {
    const r = readDestatisConstructionPriceIndex(FILE);
    if (!r.ok) throw new Error(r.grund);
    const index = indexFromSeries(r.reihen[1] as (typeof r.reihen)[number], r.tabelle, '31.10.2026');
    expect(index.quelle).toContain(destatisSource('61261', '31.10.2026'));
    const db = { ...emptyPriceDatabase(), indizes: setSeries(emptyPriceDatabase().indizes, [asSeries(index, 'destatis:x')]) };
    // A price of May 2023 (Q2) to the latest quarter of 2025 (Q4): 132 / 120 = +10 %.
    expect(indexGone(db, 50, '2023-05-13', 2025)).toMatchObject({
      preis: 55,
      text: '50,00 € × 132 / 120 = +10 % (Reihe ‚Indizes einschließlich Umsatzsteuer · Bürogebäude · Trockenbauarbeiten‘ (eigene Einstellung · Standard), 2023/Q2 → 2025/Q4)',
      indexiert: true,
      abstand: null,
    });
    // The quarter of the price level is unknown and the year has no four quarters: not indexed, said.
    expect(indexGone(db, 50, '2023', 2025).indexiert).toBe(false);
    expect(priceLevelParts('2024-Q3')).toEqual({ jahr: 2024, quartal: 3 });
    expect(priceLevelParts('März 2024')).toBeNull();
  });

  it('keeps every series of the file, keyed by table and codes, so a newer download replaces them', () => {
    const r = readDestatisConstructionPriceIndex(FILE);
    if (!r.ok) throw new Error(r.grund);
    const seriesList = seriesFromDestatis(r, '31.10.2026');
    expect(seriesList).toHaveLength(r.reihen.length);
    expect(seriesList[0]?.schluessel).toBe(`destatis:61261:${r.reihen[0]?.schluessel}`);
    expect(seriesList[0]?.quelle).toContain('Datenlizenz by-2-0');
    const on = setSeries(setSeries(emptyPriceDatabase().indizes, seriesList), seriesList);
    expect(on.reihen).toHaveLength(r.reihen.length);
    // Several series at once: none becomes the Standard by itself — the planner chooses.
    expect(on.standard).toBeNull();
  });
});
