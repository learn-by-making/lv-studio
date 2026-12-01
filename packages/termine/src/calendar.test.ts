import { describe, expect, it } from 'vitest';
import {
  workingDaysBetween,
  onWorkingDay,
  holidays,
  freeReason,
  isoWeek,
  isWorkingDay,
  type ScheduleCalendar,
  easterSunday,
  plusAT,
  defaultCalendar,
  weekdayName,
} from './calendar.js';

const BE: ScheduleCalendar = defaultCalendar();

describe('Ostern und Feiertage', () => {
  it('berechnet Ostersonntag für mehrere Jahre', () => {
    expect(easterSunday(2019)).toBe('2019-04-21');
    expect(easterSunday(2024)).toBe('2024-03-31');
    expect(easterSunday(2025)).toBe('2025-04-20');
    expect(easterSunday(2026)).toBe('2026-04-05');
    expect(easterSunday(2027)).toBe('2027-03-28');
  });

  it('leitet die beweglichen bundesweiten Feiertage 2027 von Ostern ab', () => {
    const f = holidays(2027).map((x) => `${x.datum} ${x.name}`);
    expect(f).toContain('2027-03-26 Karfreitag');
    expect(f).toContain('2027-03-29 Ostermontag');
    expect(f).toContain('2027-05-06 Christi Himmelfahrt');
    expect(f).toContain('2027-05-17 Pfingstmontag');
    expect(f).toHaveLength(9);
  });

  it('nimmt den Frauentag in Berlin ab 2019 und in MV ab 2023 auf', () => {
    expect(holidays(2027, 'BE').some((f) => f.datum === '2027-03-08')).toBe(true);
    expect(holidays(2018, 'BE').some((f) => f.datum === '2018-03-08')).toBe(false);
    expect(holidays(2022, 'MV').some((f) => f.datum === '2022-03-08')).toBe(false);
    expect(holidays(2023, 'MV').some((f) => f.datum === '2023-03-08')).toBe(true);
  });

  it('kennt Fronleichnam in Bayern, nicht in Berlin', () => {
    expect(
      holidays(2027, 'BY').some((f) => f.datum === '2027-05-27' && f.name === 'Fronleichnam'),
    ).toBe(true);
    expect(holidays(2027, 'BE').some((f) => f.name === 'Fronleichnam')).toBe(false);
  });

  it('legt den Buß- und Bettag in Sachsen auf den Mittwoch vor dem 23. November', () => {
    const b26 = holidays(2026, 'SN').find((f) => f.name === 'Buß- und Bettag')!;
    const b27 = holidays(2027, 'SN').find((f) => f.name === 'Buß- und Bettag')!;
    expect(b26.datum).toBe('2026-11-18');
    expect(b27.datum).toBe('2027-11-17');
    expect(weekdayName(b27.datum)).toBe(3);
  });

  it('kennt den Reformationstag im Norden erst ab 2018', () => {
    expect(holidays(2017, 'HH').some((f) => f.name === 'Reformationstag')).toBe(false);
    expect(holidays(2018, 'HH').some((f) => f.name === 'Reformationstag')).toBe(true);
  });
});

describe('Arbeitstage', () => {
  it('nennt den Grund, warum ein Tag frei ist', () => {
    expect(freeReason('2027-03-26', BE)).toBe('Karfreitag');
    expect(freeReason('2027-03-27', BE)).toBe('Samstag');
    expect(freeReason('2027-03-08', BE)).toBe('Internationaler Frauentag');
    expect(freeReason('2027-03-25', BE)).toBeNull();
  });

  it('zählt Arbeitstage über Ostern 2027', () => {
    expect(plusAT('2027-03-25', 1, BE)).toBe('2027-03-30');
    expect(workingDaysBetween('2027-03-24', '2027-04-02', BE)).toBe(5);
    expect(workingDaysBetween('2027-04-02', '2027-03-24', BE)).toBe(-5);
  });

  it('ist umkehrbar: arbeitstageZwischen(d, plusAT(d, n)) = n', () => {
    for (const n of [1, 5, 17, 40, -3, -22]) {
      expect(workingDaysBetween('2026-12-15', plusAT('2026-12-15', n, BE), BE)).toBe(n);
    }
  });

  it('berücksichtigt projektbezogene Schließtage', () => {
    const cal: ScheduleCalendar = {
      land: 'BE',
      schliesszeiten: [{ von: '2026-12-21', bis: '2027-01-01', grund: 'Weihnachtspause' }],
    };
    expect(isWorkingDay('2026-12-22', cal)).toBe(false);
    expect(freeReason('2026-12-22', cal)).toBe('Weihnachtspause');
    expect(plusAT('2026-12-18', 1, cal)).toBe('2027-01-04');
  });

  it('schiebt auf einen Arbeitstag in die gewünschte Richtung', () => {
    expect(onWorkingDay('2027-03-28', BE, 1)).toBe('2027-03-30');
    expect(onWorkingDay('2027-03-28', BE, -1)).toBe('2027-03-25');
    expect(onWorkingDay('2027-03-25', BE, -1)).toBe('2027-03-25');
  });

  it('bildet ISO-Wochen auch über den Jahreswechsel', () => {
    expect(isoWeek('2027-01-01')).toBe('2026-W53');
    expect(isoWeek('2027-01-04')).toBe('2027-W01');
    expect(isoWeek('2026-10-21')).toBe('2026-W43');
  });

  it('weist gebrochene Arbeitstage ab', () => {
    expect(() => plusAT('2027-01-04', 1.5, BE)).toThrow();
  });
});
