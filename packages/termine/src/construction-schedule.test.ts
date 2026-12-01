import { describe, expect, it } from 'vitest';
import {
  buildLots,
  readConstructionSchedule,
  readAmount,
  readDate,
  normaliseHeading,
} from './construction-schedule.js';

describe('Bauzeitenplan lesen', () => {
  it('liest Datumsformate und lehnt Unlesbares ab', () => {
    expect(readDate('03.05.2027')).toBe('2027-05-03');
    expect(readDate('3.5.27')).toBe('2027-05-03');
    expect(readDate('2027-05-03')).toBe('2027-05-03');
    expect(readDate(45658)).toBe('2025-01-01');
    expect(readDate('31.02.2027')).toBeNull();
    expect(readDate('KW 18')).toBeNull();
    expect(readDate('')).toBeNull();
  });

  it('liest deutsche Beträge, Fehlendes bleibt null', () => {
    expect(readAmount('1.234.567,89 €')).toBe(1234567.89);
    expect(readAmount('250.000')).toBe(250000);
    expect(readAmount('620000')).toBe(620000);
    expect(readAmount('')).toBeNull();
    expect(readAmount('k. A.')).toBeNull();
    expect(readAmount(null)).toBeNull();
  });

  it('erkennt Überschriften über Synonyme', () => {
    expect(normaliseHeading('Kostenberechnung (netto)')).toBe('kostenberechnung');
    const r = readConstructionSchedule({
      spalten: [
        'Vorgangs-Nr.',
        'Gewerk',
        'Los-Nr.',
        'Start',
        'Fertigstellung',
        'Kostenberechnung (netto)',
      ],
      zeilen: [['A1', 'Rohbau', '01', '03.05.2027', '26.11.2027', '3.200.000,00']],
    });
    expect(r.zuordnung).toMatchObject({
      id: 'Vorgangs-Nr.',
      gewerk: 'Gewerk',
      losNr: 'Los-Nr.',
      beginn: 'Start',
      ende: 'Fertigstellung',
      kosten: 'Kostenberechnung (netto)',
    });
    expect(r.vorgaenge[0]).toMatchObject({
      id: 'A1',
      gewerk: 'rohbau',
      gewerkName: 'Rohbau',
      losNr: '01',
      beginn: '2027-05-03',
      ende: '2027-11-26',
      kostenschaetzung: 3_200_000,
    });
  });

  it('nimmt die Spalte „Gewerk“ vor dem Synonym „Vorgang“ und meldet die Wahl (Kranhafen)', () => {
    // Heading row of beispiele/kulturspeicher-kranhafen/06_Bauzeitenplan_Kranhafen.xlsx.
    const r = readConstructionSchedule({
      spalten: [
        'Nr.',
        'Vorgang',
        'Gewerk',
        'Beginn',
        'Ende',
        'Dauer [AT]',
        'Vorgänger (Ende-Anfang)',
      ],
      zeilen: [
        [
          '1',
          'Baustelleneinrichtung',
          'Baustelleneinrichtung',
          '01.03.2027',
          '19.03.2027',
          '15',
          '',
        ],
        ['7', 'Trockenbau Wände EG', 'Trockenbau', '04.10.2027', '29.10.2027', '20', '6'],
      ],
    });
    expect(r.zuordnung.gewerk).toBe('Gewerk');
    expect(r.vorgaenge.map((v) => v.gewerkName)).toEqual(['Baustelleneinrichtung', 'Trockenbau']);
    expect(r.spaltenWahl).toContain('Gewerk ← Spalte „Gewerk“ (genaue Überschrift)');
    expect(r.spaltenWahl).toContain('Vorgangs-Nr. ← Spalte „Nr.“ (Synonym „nr“)');
    expect(r.spaltenWahl).toContain('Kosten: keine Spalte gefunden');
  });

  it('liest „Los“ und „Gewerk“ als eigene Überschriften (Weidengrund)', () => {
    // Heading row of beispiele/grundschule-weidengrund/03_Bauzeitenplan_…xlsx.
    const r = readConstructionSchedule({
      spalten: [
        'Los',
        'Gewerk',
        'Beginn',
        'Ende',
        'Dauer [AT]',
        'Vorgänger (Los, Ende-Anfang)',
        'Bemerkung',
      ],
      zeilen: [['01', 'Rohbau', '01.03.2027', '24.09.2027', '150', '', '']],
    });
    expect(r.zuordnung).toMatchObject({ losNr: 'Los', gewerk: 'Gewerk', beginn: 'Beginn' });
    expect(r.vorgaenge[0]).toMatchObject({ gewerkName: 'Rohbau', losNr: '01' });
    expect(r.spaltenWahl).toContain('Los ← Spalte „Los“ (genaue Überschrift)');
  });

  it('nimmt ein Synonym nur, wenn keine Spalte die eigene Überschrift trägt', () => {
    const r = readConstructionSchedule({
      spalten: ['Vorgang', 'Beginn'],
      zeilen: [['Rohbau', '01.03.2027']],
    });
    expect(r.zuordnung.gewerk).toBe('Vorgang');
    expect(r.spaltenWahl).toContain('Gewerk ← Spalte „Vorgang“ (Synonym „vorgang“)');
  });

  it('meldet Zeilen ohne Beginn und erfindet keinen Termin', () => {
    const r = readConstructionSchedule({
      spalten: ['Gewerk', 'Beginn', 'Ende', 'Kosten'],
      zeilen: [
        ['Dach', '', '19.11.2027', '620000'],
        ['Fenster', 'nach Rohbau', '', '850000'],
        ['Maler', '02.05.2028', '', ''],
        [null, null, null, null],
      ],
    });
    expect(r.vorgaenge.map((v) => v.gewerk)).toEqual(['maler']);
    expect(r.ausgelassen).toHaveLength(2);
    expect(r.ausgelassen[0]).toMatchObject({ zeile: 1, feld: 'beginn' });
    expect(r.ausgelassen[1]!.grund).toContain('nach Rohbau');
    const painter = r.vorgaenge[0]!;
    expect(painter.ende).toBeNull();
    expect(painter.kostenschaetzung).toBeNull();
    expect(r.hinweise.map((h) => h.feld).sort()).toEqual(['ende', 'kosten']);
  });

  it('fasst Vorgänge zu Losen zusammen; fehlende Kosten zählen nicht als 0', () => {
    const lots = buildLots([
      {
        id: 'a',
        gewerk: 'rohbau',
        beginn: '2027-08-02',
        ende: '2027-11-26',
        kostenschaetzung: 1_850_000,
      },
      {
        id: 'b',
        gewerk: 'rohbau',
        beginn: '2027-05-03',
        ende: '2027-07-30',
        kostenschaetzung: 1_350_000,
      },
      { id: 'c', gewerk: 'maler', beginn: '2028-05-02', ende: null, kostenschaetzung: null },
    ]);
    expect(lots[0]).toMatchObject({
      id: 'rohbau',
      ausfuehrungsbeginn: '2027-05-03',
      ausfuehrungsende: '2027-11-26',
      kostenschaetzung: 3_200_000,
    });
    expect(lots[1]!.kostenschaetzung).toBeNull();
    expect(lots[1]!.ohneKosten).toEqual(['c']);
  });
});
