import { describe, expect, it } from 'vitest';
import { DEFAULT_BACKUP_RULE, backupPlan } from './backup.js';

// Wednesday, 21 Oct 2026, 12:00 local time.
const NOW = new Date(2026, 9, 21, 12, 0);
const beforeValue = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);

describe('sicherungsplan', () => {
  it('ist ohne Sicherungen leer und verlangt immer Bestätigung', () => {
    const p = backupPlan([], NOW);
    expect(p.behalten).toHaveLength(0);
    expect(p.entfernbar).toHaveLength(0);
    expect(p.bestaetigungNoetig).toBe(true);
    expect(p.regel.quelle).toBe('vorbelegt');
  });

  it('behält jede Speicherung der letzten 24 Stunden, höchstens 20', () => {
    const data = Array.from({ length: 30 }, (_, i) => beforeValue(i * 0.5));
    const p = backupPlan(data, NOW);
    const hours = p.behalten.filter(
      (b) => b.grund.includes('Stunden') || b.grund.includes('Neueste'),
    );
    expect(hours).toHaveLength(20);
    // Beyond the 20: today is covered; of yesterday's the newest stays as the day's last.
    expect(p.entfernbar).toHaveLength(9);
    expect(p.behalten.filter((b) => b.grund.includes('Tages'))).toHaveLength(1);
  });

  it('behält eine Sicherung je Tag für 14 Tage und eine je Woche für 12 Wochen', () => {
    const data: Date[] = [];
    for (let day = 2; day < 120; day++) {
      data.push(new Date(2026, 9, 21 - day, 9, 0), new Date(2026, 9, 21 - day, 17, 0));
    }
    const p = backupPlan(data, NOW);
    const days = p.behalten.filter((b) => b.grund.includes('Tages'));
    const weeks = p.behalten.filter((b) => b.grund.includes('Woche'));
    // Days 2..13 back are in the window; day 2 is already kept as the newest.
    expect(days).toHaveLength(11);
    expect(days.every((b) => b.am.getHours() === 17)).toBe(true);
    expect(weeks.length).toBeLessThanOrEqual(12);
    expect(weeks.length).toBeGreaterThanOrEqual(9);
    const keepOldest = Math.min(...p.behalten.map((b) => b.am.getTime()));
    expect(keepOldest).toBeGreaterThan(new Date(2026, 9, 21 - 12 * 7, 0, 0).getTime());
    expect(p.entfernbar.length + p.behalten.length).toBe(data.length);
  });

  it('behält die neueste Sicherung, auch wenn sie sehr alt ist', () => {
    const p = backupPlan([new Date(2024, 0, 1), new Date(2023, 0, 1)], NOW);
    expect(p.behalten.map((b) => b.am.getFullYear())).toEqual([2024]);
    expect(p.entfernbar.map((b) => b.am.getFullYear())).toEqual([2023]);
  });

  it('behält Sicherungen aus der Zukunft und solche ohne lesbares Datum', () => {
    const p = backupPlan([new Date(2026, 9, 22), new Date('kaputt'), beforeValue(1)], NOW);
    expect(p.entfernbar).toHaveLength(0);
    expect(p.behalten.map((b) => b.index).sort()).toEqual([0, 1, 2]);
  });

  it('lässt sich einstellen, auch auf null', () => {
    const data = [beforeValue(1), beforeValue(2), beforeValue(3)];
    const p = backupPlan(data, NOW, {
      ...DEFAULT_BACKUP_RULE,
      stunden: 0,
      tage: 0,
      wochen: 0,
      quelle: 'eigene',
    });
    expect(p.behalten).toHaveLength(1);
    expect(p.entfernbar).toHaveLength(2);
  });

  it('zählt den Tag über die Mitternacht hinweg richtig', () => {
    const p = backupPlan(
      [new Date(2026, 9, 21, 0, 5), new Date(2026, 9, 20, 23, 55), new Date(2026, 9, 20, 8, 0)],
      new Date(2026, 9, 23, 12, 0),
    );
    expect(p.behalten).toHaveLength(2);
    expect(p.entfernbar[0]?.am.getHours()).toBe(8);
  });
});
