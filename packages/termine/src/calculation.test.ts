import { describe, expect, it } from 'vitest';
import type { ScheduleProcess } from './construction-schedule.js';
import { DEMO_TODAY, demoSchedule } from './demo';
import {
  workingDaysBetween,
  isWorkingDay,
  calendarDaysBetween,
  defaultCalendar,
} from './calendar.js';
import { backwards, forwards } from './chain.js';
import { lvDates } from './lv-dates.js';
import {
  addDateRail,
  newSchedule,
  setDuration,
  setSettings,
  setActual,
  setDateRail,
} from './plan';
import { calculateSchedule } from './calculation.js';
import { setRuleValue } from './rule.js';
import type { ScheduleStep } from './procedure.js';

const BE = defaultCalendar();
const at = (id: string, n: number | null): ScheduleStep => ({
  id,
  art: 'sonstig',
  label: id,
  dauer: { wert: n, einheit: 'AT', quelle: 'vorbelegt', bestaetigt: false },
  verantwortlich: 'Planer',
});
const kt = (id: string, n: number): ScheduleStep => ({
  ...at(id, n),
  dauer: { wert: n, einheit: 'KT', quelle: 'vorbelegt', bestaetigt: false },
});

describe('Kette', () => {
  it('rechnet rückwärts über Ostern 2027', () => {
    const r = backwards([at('a', 3)], '2027-03-30', BE);
    expect(r.ok && r.lagen[0]).toEqual({ beginn: '2027-03-24', ende: '2027-03-30' });
  });

  it('legt ein Fristende rückwärts auf den Arbeitstag davor', () => {
    // 2027-03-28 is Easter Sunday; the KT step's predecessor would end on it.
    const r = backwards([at('a', 1), kt('frist', 10)], '2027-04-07', BE);
    if (!r.ok) throw new Error('nicht berechnet');
    expect(r.lagen[0]!.ende).toBe('2027-03-25');
    expect(calendarDaysBetween(r.lagen[0]!.ende, r.lagen[1]!.ende)).toBeGreaterThanOrEqual(10);
  });

  it('rechnet vorwärts ab heute und nie vor morgen', () => {
    const f = forwards([at('a', 1), at('b', 0)], '2026-10-23', BE);
    if (!f.ok) throw new Error('nicht berechnet');
    expect(f.lagen[0]).toEqual({ beginn: '2026-10-26', ende: '2026-10-26' });
    expect(f.lagen[1]).toEqual({ beginn: '2026-10-26', ende: '2026-10-26' });
  });

  it('erfindet keine Dauer: ein leerer Wert hält die Rechnung an', () => {
    const r = backwards([at('a', 3), at('b', null)], '2027-03-30', BE);
    expect(r).toMatchObject({ ok: false, schrittId: 'b' });
  });
});

describe('Vergabeterminplan', () => {
  const b = calculateSchedule(demoSchedule(), DEMO_TODAY);

  it('berechnet alle Lose der Demo mit späten und frühen Terminen', () => {
    expect(b.lose).toHaveLength(15);
    for (const l of b.lose) {
      expect(l.berechnet).toBe(true);
      const lastOne = l.schritte[l.schritte.length - 1]!;
      expect(lastOne.spaetestEnde! < l.ausfuehrungsbeginn).toBe(true);
      for (let i = 1; i < l.schritte.length; i++) {
        expect(l.schritte[i]!.spaetestEnde! >= l.schritte[i - 1]!.spaetestEnde!).toBe(true);
      }
      for (const s of l.schritte)
        expect(isWorkingDay(s.spaetestEnde!, demoSchedule().kalender)).toBe(true);
    }
    const shell = b.lose.find((l) => l.losId === 'rohbau#01')!;
    expect(shell.pufferAT).toBe(
      workingDaysBetween(
        shell.schritte.at(-1)!.fruehestEnde!,
        shell.schritte.at(-1)!.spaetestEnde!,
        demoSchedule().kalender,
      ),
    );
  });

  it('hält in der Demo alle Mindestfristen ein und hält 10 KT Wartefrist', () => {
    expect(b.befunde.some((x) => x.code === 'mindestfrist-unterschritten')).toBe(false);
    const info = b.lose[0]!.schritte.find((s) => s.art === 'information-134')!;
    expect(info.dauer).toBe(10);
    expect(info.einheit).toBe('KT');
  });

  it('meldet eine zu kurze Angebotsfrist und behält den Wert des Planers', () => {
    const p = setDuration(demoSchedule(), 'projekt-offenes-verfahren', 'angebotsfrist', 20);
    const c = calculateSchedule(p, DEMO_TODAY);
    const f = c.befunde.filter((x) => x.code === 'mindestfrist-unterschritten');
    expect(f).toHaveLength(15);
    expect(f[0]!.evidence).toMatchObject({ geplantKT: 20, mindestfristKT: 30 });
    expect(f[0]!.evidence.fundstelle).toContain('§ 10a EU');
    expect(c.lose[0]!.schritte.find((s) => s.schrittId === 'angebotsfrist')!.dauer).toBe(20);
  });

  it('meldet einen nicht haltbaren Ausführungsbeginn mit fehlenden AT', () => {
    const vs: ScheduleProcess[] = [
      {
        id: 'x',
        gewerk: 'rohbau',
        gewerkName: 'Rohbau',
        beginn: '2027-01-11',
        ende: null,
        kostenschaetzung: 6_000_000,
      },
    ];
    const c = calculateSchedule(newSchedule({ projektName: 't', vorgaenge: vs }), DEMO_TODAY);
    const f = c.befunde.find((x) => x.code === 'ausfuehrungsbeginn-nicht-haltbar')!;
    expect(f.schwere).toBe('fehler');
    expect(f.evidence.fehlendeAT).toBe(-c.lose[0]!.pufferAT!);
    expect(f.text).toMatch(/es fehlen \d+ AT/);
  });

  it('rechnet ein Los ohne Dauer nicht und erfindet keine Termine', () => {
    const p = setDuration(demoSchedule(), 'projekt-offenes-verfahren', 'wertung', null);
    const c = calculateSchedule(p, DEMO_TODAY);
    expect(c.lose.every((l) => !l.berechnet && l.schritte.length === 0)).toBe(true);
    expect(c.befunde.filter((x) => x.code === 'nicht-berechenbar')).toHaveLength(15);
  });

  it('prüft Submissionen je Woche nur mit gesetzter Höchstzahl', () => {
    const p = demoSchedule();
    const without = setSettings(p, {
      maxSubmissionenProWoche: setRuleValue(p.einstellungen.maxSubmissionenProWoche, null),
    });
    expect(
      calculateSchedule(without, DEMO_TODAY).nichtGeprueft.some(
        (n) => n.pruefung === 'Submissionen je Woche',
      ),
    ).toBe(true);
    const null0 = setSettings(p, {
      maxSubmissionenProWoche: setRuleValue(p.einstellungen.maxSubmissionenProWoche, 0),
    });
    const k = calculateSchedule(null0, DEMO_TODAY).befunde.filter(
      (x) => x.code === 'submissionen-kollision',
    );
    expect(k.length).toBeGreaterThan(0);
    expect(k[0]!.evidence.hoechstens).toBe(0);
  });

  it('meldet ein EU-Verfahren ohne Schritt nach § 134 GWB', () => {
    const p0 = demoSchedule();
    const base = p0.terminschienen.find((s) => s.id === 'projekt-offenes-verfahren')!;
    const without = {
      ...base,
      id: 'ohne-134',
      schritte: base.schritte.filter((s) => s.art !== 'information-134'),
    };
    const p = setDateRail(addDateRail(p0, without), 'dach#02', 'ohne-134');
    const c = calculateSchedule(p, DEMO_TODAY);
    expect(c.befunde.some((x) => x.code === 'information-134-fehlt' && x.losId === 'dach#02')).toBe(
      true,
    );
  });

  it('rechnet mit Ist-Terminen weiter und meldet Verzug', () => {
    let p = setActual(demoSchedule(), {
      losId: 'rohbau#01',
      schrittId: 'lv',
      status: 'erledigt',
      ende: '2026-11-20',
    });
    const c = calculateSchedule(p, '2026-11-23');
    const r = c.lose.find((l) => l.losId === 'rohbau#01')!;
    expect(r.schritte[0]).toMatchObject({ status: 'erledigt', fruehestEnde: '2026-11-20' });
    expect(r.schritte[1]!.fruehestBeginn).toBe('2026-11-24');
    p = demoSchedule();
    const late = calculateSchedule(p, DEMO_TODAY).lose[0]!.schritte[0]!.spaetestEnde!;
    const d = calculateSchedule(p, '2026-12-10');
    const v = d.befunde.find(
      (x) => x.code === 'verzug' && x.losId === 'rohbau#01' && x.schrittId === 'lv',
    )!;
    expect(v.evidence.spaetestEnde).toBe(late);
    expect(v.evidence.verzugAT).toBeGreaterThan(0);
  });

  it('ändert den Plan nicht', () => {
    const p = demoSchedule();
    const previousValue = JSON.stringify(p);
    calculateSchedule(p, DEMO_TODAY);
    expect(JSON.stringify(p)).toBe(previousValue);
  });
});

describe('LV-Terminplan', () => {
  it('liefert je Gewerk-ID die Termine der LV-Spur', () => {
    const b = calculateSchedule(demoSchedule(), DEMO_TODAY);
    const t = lvDates(b);
    expect(Object.keys(t)).toHaveLength(15);
    const r = t.rohbau!;
    const lotValue = b.lose.find((l) => l.gewerk === 'rohbau')!;
    expect(r.lvBearbeitungVon).toBe(
      lotValue.schritte.find((s) => s.art === 'lv-bearbeitung')!.spaetestBeginn,
    );
    expect(r.lvAnAg).toBe(r.lvBearbeitungBis);
    expect(r.versand).toBe(lotValue.schritte.find((s) => s.art === 'versand')!.spaetestEnde);
    expect(r.lvAnAg! < r.versand!).toBe(true);
  });

  it('nimmt bei mehreren Losen eines Gewerks die früheren Termine', () => {
    const vs: ScheduleProcess[] = [
      {
        id: '1',
        gewerk: 'maler',
        losNr: 'A',
        beginn: '2028-05-02',
        ende: null,
        kostenschaetzung: 6_000_000,
      },
      {
        id: '2',
        gewerk: 'maler',
        losNr: 'B',
        beginn: '2028-03-01',
        ende: null,
        kostenschaetzung: 100_000,
      },
    ];
    const b = calculateSchedule(newSchedule({ projektName: 't', vorgaenge: vs }), DEMO_TODAY);
    const t = lvDates(b).maler!;
    expect(t.lose).toEqual(['maler#A', 'maler#B']);
    expect(t.versand).toBe(b.lose[1]!.schritte.find((s) => s.art === 'versand')!.spaetestEnde);
  });
});
