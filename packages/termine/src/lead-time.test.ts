import { describe, expect, it } from 'vitest';
import {
  barText,
  findLeadTime,
  daysFromInput,
  daysText,
  type LeadTimeTrade,
  leadTimeData,
  readLeadTime,
  writeLeadTime,
  leadTimeOf,
} from './lead-time.js';

const TIME_WINDOW: LeadTimeTrade = {
  id: 'g1',
  gewerk: 'Fenster',
  tage: null,
  schritte: [
    { id: 'k', vorgang: 'Kickoff', nach: null, beginn: 7, dauer: 1 },
    { id: 'w', vorgang: 'Werkplanung', nach: 'k', beginn: null, dauer: 28 },
    { id: 'f', vorgang: 'Freigabeläufe', nach: 'w', beginn: null, dauer: 14 },
    // overlaps the Werkplanung: ordered while the drawings are still being approved
    { id: 'b', vorgang: 'Bemusterung', nach: null, beginn: 14, dauer: 21 },
    { id: 'm', vorgang: 'Materialbestellung, Fertigung', nach: 'f', beginn: null, dauer: 35 },
  ],
};

describe('Vorlauf je Gewerk (0062)', () => {
  it('reads days and weeks; empty is unknown, never 0', () => {
    expect(daysFromInput('42')).toBe(42);
    expect(daysFromInput('6 W')).toBe(42);
    expect(daysFromInput('6 Wochen')).toBe(42);
    expect(daysFromInput('1,5 w')).toBe(11);
    expect(daysFromInput('10 Tage')).toBe(10);
    expect(daysFromInput('')).toBeNull();
    expect(daysFromInput('bald')).toBeNull();
    expect(daysText(42)).toBe('42 Tage (6 W)');
    expect(daysText(null)).toBe('—');
  });

  it('a breakdown gives the latest end; overlapping steps are not counted twice', () => {
    const e = leadTimeOf(TIME_WINDOW);
    expect(e.quelle).toBe('aufschluesselung');
    expect(e.lagen.map((l) => [l.vorgang, l.beginn, l.ende])).toEqual([
      ['Kickoff', 7, 8],
      ['Werkplanung', 8, 36],
      ['Freigabeläufe', 36, 50],
      ['Bemusterung', 14, 35],
      ['Materialbestellung, Fertigung', 50, 85],
    ]);
    // A sum of all durations would be 99 days; the overlap makes it 85.
    expect(e.tage).toBe(85);
    expect(e.meldungen).toEqual([]);
  });

  it('a total that differs from the breakdown is reported; the breakdown counts', () => {
    const e = leadTimeOf({ ...TIME_WINDOW, tage: 84 });
    expect(e.tage).toBe(85);
    expect(e.meldungen.join(' ')).toContain('Gesamt 84 Tage (12 W) weicht von der Aufschlüsselung (85 Tage) ab');
  });

  it('without a breakdown the total counts; with neither nothing is said', () => {
    expect(leadTimeOf({ id: 'g', gewerk: 'Maler', tage: 14, schritte: [] })).toMatchObject({ tage: 14, quelle: 'gesamt' });
    expect(leadTimeOf({ id: 'g', gewerk: 'Maler', tage: null, schritte: [] })).toMatchObject({ tage: null, quelle: null });
  });

  it('a step without duration or start, after a missing row or in a circle is named, not guessed', () => {
    const e = leadTimeOf({
      id: 'g',
      gewerk: 'Türen',
      tage: null,
      schritte: [
        { id: 'a', vorgang: 'Aufmaß', nach: null, beginn: 0, dauer: 5 },
        { id: 'b', vorgang: 'Werkplanung', nach: null, beginn: null, dauer: 10 },
        { id: 'c', vorgang: 'Bestellung', nach: 'a', beginn: 2, dauer: null },
        { id: 'd', vorgang: 'Fertigung', nach: 'c', beginn: null, dauer: 20 },
        { id: 'x', vorgang: 'Hin', nach: 'y', beginn: null, dauer: 1 },
        { id: 'y', vorgang: 'Her', nach: 'x', beginn: null, dauer: 1 },
      ],
    });
    expect(e.tage).toBe(5);
    const m = e.meldungen.join(' | ');
    expect(m).toContain('„Werkplanung“ ohne Beginn');
    expect(m).toContain('„Bestellung“ ohne Dauer');
    expect(m).toContain('„Fertigung“ hängt an einer Zeile, die nicht gerechnet wurde');
    expect(m).toContain('im Kreis');
  });

  it('dates for one Los from its award, a bar per step, the own-settings row by name', () => {
    const e = leadTimeOf(TIME_WINDOW);
    const d = leadTimeData('2027-03-15', e);
    expect(d.montage).toBe('2027-06-08');
    expect(d.schritte[0]).toEqual({ vorgang: 'Kickoff', beginn: '2027-03-22', ende: '2027-03-23' });
    expect(barText(e.lagen[0]!, 85, 17)).toBe('·█···············');
    const table = { gewerke: [TIME_WINDOW], geaendert: null };
    expect(findLeadTime(table, '  fenster ')).toBe(TIME_WINDOW);
    expect(findLeadTime(table, 'Maler')).toBeNull();
  });

  it('the own-settings file goes out and back; a file is untrusted input', () => {
    const t = { gewerke: [TIME_WINDOW], geaendert: '2026-10-31T12:00:00.000Z' };
    const r = readLeadTime(writeLeadTime(t));
    expect(r).toEqual({ ok: true, tabelle: t, meldungen: [] });
    const foreign = readLeadTime(
      JSON.stringify({ format: 'lvstudio-vorlauf/1', gewerke: [{ gewerk: '' }, { gewerk: 'Maler', tage: -3 }, { gewerk: 'maler', tage: 7 }] }),
    );
    if (!foreign.ok) throw new Error(foreign.grund);
    expect(foreign.tabelle.gewerke).toEqual([{ id: 'g2', gewerk: 'Maler', tage: null, schritte: [] }]);
    expect(foreign.meldungen.join(' | ')).toContain('Zeile 1: ohne Gewerk');
    expect(foreign.meldungen.join(' | ')).toContain('maler: zweimal');
    expect(readLeadTime('{"format":"etwas"}')).toMatchObject({ ok: false });
  });
});
