import { describe, expect, it } from 'vitest';
import {
  ganttModel,
  icsEscape,
  foldIcs,
  lvScheduleTable,
  scheduleIcs,
  awardScheduleTable,
} from './output.js';
import { DEMO_TODAY, demoSchedule } from './demo';
import { calendarDaysBetween } from './calendar.js';
import { setDuration } from './plan';
import { calculateSchedule } from './calculation.js';

const b = calculateSchedule(demoSchedule(), DEMO_TODAY);
const bytes = (s: string) => new TextEncoder().encode(s).length;

describe('iCalendar', () => {
  it('maskiert Backslash, Semikolon, Komma und Zeilenumbruch', () => {
    expect(icsEscape('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
  });

  it('faltet nach 75 Oktetten und trennt keine Umlaute', () => {
    const long = `SUMMARY:${'Außenanlagen, Fußwege und Grünflächen; '.repeat(6)}`;
    const folded = foldIcs(long);
    const lines = folded.split('\r\n');
    expect(lines.length).toBeGreaterThan(1);
    for (const z of lines) expect(bytes(z)).toBeLessThanOrEqual(75);
    for (const z of lines.slice(1)) expect(z.startsWith(' ')).toBe(true);
    expect(folded.replace(/\r\n /g, '')).toBe(long);
    expect(folded).not.toContain('�');
  });

  it('schreibt ganztägige Meilensteine mit CRLF und festem Zeitstempel', () => {
    const ics = scheduleIcs(b, { dtstamp: '20261021T080000Z' });
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.split('\n').every((z) => z === '' || z.endsWith('\r'))).toBe(true);
    const count = (ics.match(/BEGIN:VEVENT/g) ?? []).length;
    expect(count).toBe((ics.match(/END:VEVENT/g) ?? []).length);
    expect(count).toBe(15 * 5);
    expect(ics).toContain('DTSTART;VALUE=DATE:20270503');
    expect(ics).toContain('UID:rohbau_01-ausfuehrungsbeginn@termine.lv-studio.invalid');
    expect(ics).not.toMatch(/https?:\/\//);
    for (const z of ics.split('\r\n')) expect(bytes(z)).toBeLessThanOrEqual(75);
  });

  it('weist einen ungültigen Zeitstempel ab', () => {
    expect(() => scheduleIcs(b, { dtstamp: '2026-10-21' })).toThrow();
  });
});

describe('Tabellen', () => {
  it('liefert eine Zeile je Los und Schritt', () => {
    const t = awardScheduleTable(b);
    expect(t.kopf).toContain('Spätestens Ende');
    expect(t.zeilen).toHaveLength(b.lose.reduce((n, l) => n + l.schritte.length, 0));
    expect(t.zeilen.every((z) => z.length === t.kopf.length)).toBe(true);
  });

  it('lässt nicht Berechnetes leer statt 0', () => {
    const c = calculateSchedule(
      setDuration(demoSchedule(), 'projekt-offenes-verfahren', 'lv', null),
      DEMO_TODAY,
    );
    const t = awardScheduleTable(c);
    expect(t.zeilen).toHaveLength(15);
    expect(String(t.zeilen[0]![5])).toContain('nicht berechnet');
    expect(t.zeilen[0]!.slice(6).every((z) => z === null)).toBe(true);
  });

  it('liefert den LV-Terminplan je Gewerk', () => {
    const t = lvScheduleTable(b);
    expect(t.zeilen).toHaveLength(15);
    expect(t.zeilen[0]![0]).toBe('rohbau');
  });
});

describe('Gantt', () => {
  it('legt Balken in Tagen ab dem Start an, mit Heute-Linie und Meilensteinen', () => {
    const g = ganttModel(b);
    expect(g.start).toBe('2026-10-01');
    expect(g.heuteX).toBe(20);
    expect(g.zeilen).toHaveLength(15);
    const z = g.zeilen[0]!;
    const s = b.lose[0]!.schritte[0]!;
    expect(z.balken[0]!.x).toBe(calendarDaysBetween(g.start, s.spaetestBeginn!));
    expect(z.balken[0]!.breite).toBe(calendarDaysBetween(s.spaetestBeginn!, s.spaetestEnde!) + 1);
    expect(z.meilensteine.some((m) => m.art === 'ausfuehrungsbeginn')).toBe(true);
    expect(g.monate[0]).toEqual({ x: 0, label: 'Okt 2026' });
  });

  it('lässt die Heute-Linie weg, wenn heute außerhalb liegt', () => {
    expect(ganttModel(b, { von: '2027-01-01', bis: '2027-12-31' }).heuteX).toBeNull();
  });
});
