import { describe, expect, it } from 'vitest';
import { DEMO_TODAY, demoSchedule, demoProcesses } from './demo';
import { plusKT } from './calendar.js';
import { setDuration, setActual } from './plan';
import {
  updateConstructionSchedule,
  newVersion,
  targetActual,
  ScheduleError,
  adoptUpdate,
  compareVersions,
  delayFindings,
} from './tracking.js';

const movedProcesses = (days: number) =>
  demoProcesses().map((v) => (v.gewerk === 'dach' ? { ...v, beginn: plusKT(v.beginn, days) } : v));

describe('Fassungen', () => {
  it('friert jede Fassung ein und lässt den alten Plan unverändert', () => {
    const p0 = demoSchedule();
    const p1 = newVersion(p0, { datum: DEMO_TODAY, grund: 'Erste Fassung' });
    expect(p0.fassungen).toHaveLength(0);
    expect(p1.fassungen).toHaveLength(1);
    const f = p1.fassungen[0]!;
    expect(Object.isFrozen(f)).toBe(true);
    expect(Object.isFrozen(f.termine[0])).toBe(true);
    expect(Object.isFrozen(p1.fassungen)).toBe(true);
    expect(() => {
      (f as { grund: string }).grund = 'überschrieben';
    }).toThrow(TypeError);
    expect(() => {
      (p1.fassungen as unknown as unknown[]).push(f);
    }).toThrow(TypeError);
  });

  it('nummeriert fortlaufend und hängt nur an', () => {
    let p = demoSchedule();
    p = newVersion(p, { datum: '2026-10-21', grund: 'Erste Fassung' });
    const first = p.fassungen[0];
    p = newVersion(setDuration(p, 'projekt-offenes-verfahren', 'beschluss', 20), {
      datum: '2026-11-02',
      grund: 'Gremium tagt nur monatlich',
    });
    expect(p.fassungen.map((f) => f.nr)).toEqual([1, 2]);
    expect(p.fassungen[0]).toBe(first);
  });

  it('hält die Eingaben der Fassung fest, auch wenn der Plan sich später ändert', () => {
    const p1 = newVersion(demoSchedule(), { datum: DEMO_TODAY, grund: 'Erste Fassung' });
    const durationBefore = p1.fassungen[0]!.eingaben.terminschienen[0]!.schritte[0]!.dauer.wert;
    setDuration(p1, p1.terminschienen[0]!.id, p1.terminschienen[0]!.schritte[0]!.id, 99);
    expect(p1.fassungen[0]!.eingaben.terminschienen[0]!.schritte[0]!.dauer.wert).toBe(durationBefore);
  });

  it('verlangt einen Grund und ein gültiges Datum', () => {
    expect(() => newVersion(demoSchedule(), { datum: DEMO_TODAY, grund: '  ' })).toThrow(
      ScheduleError,
    );
    expect(() => newVersion(demoSchedule(), { datum: '21.10.2026', grund: 'x' })).toThrow(
      ScheduleError,
    );
  });

  it('vergleicht zwei Fassungen: was hat sich um wie viel verschoben', () => {
    const p1 = newVersion(demoSchedule(), { datum: DEMO_TODAY, grund: 'Erste Fassung' });
    const a = updateConstructionSchedule(p1, movedProcesses(14), DEMO_TODAY);
    const p2 = adoptUpdate(a, {
      datum: '2026-10-28',
      grund: 'Bauzeitenplan Stand 27.10.',
    });
    const v = compareVersions(p2.fassungen[0]!, p2.fassungen[1]!);
    expect(v.von).toBe(1);
    expect(v.nach).toBe(2);
    const late = v.verschoben.filter((x) => x.feld === 'spaetestEnde');
    expect(late.length).toBeGreaterThan(0);
    expect(late.every((x) => x.losId === 'dach#02')).toBe(true);
    const leadTime = late.find((x) => x.schrittId === 'vorlauf')!;
    expect(leadTime.tageKT).toBe(14);
    expect(leadTime.tageAT).toBe(10);
  });
});

describe('Bauzeitenplan aktualisieren', () => {
  it('meldet, was sich bewegt, und übernimmt nichts von selbst', () => {
    const p = demoSchedule();
    const previousValue = JSON.stringify(p);
    const isNew = movedProcesses(-7).filter((v) => v.gewerk !== 'aufzug');
    isNew.push({
      id: 'BZ-160',
      gewerk: 'gruendach',
      gewerkName: 'Gründach',
      beginn: '2028-04-03',
      ende: null,
      kostenschaetzung: 90_000,
    });
    const a = updateConstructionSchedule(p, isNew, DEMO_TODAY);
    expect(JSON.stringify(p)).toBe(previousValue);
    expect(a.beginnGeaendert).toEqual([
      expect.objectContaining({
        losId: 'dach#02',
        von: '2027-10-04',
        nach: '2027-09-27',
        tageKT: -7,
      }),
    ]);
    expect(a.neueLose).toEqual(['gruendach']);
    expect(a.entfalleneLose).toEqual(['aufzug#10']);
    expect(a.termine.entfallen.every((t) => t.losId === 'aufzug#10')).toBe(true);
    expect(a.vorschlag.lose.find((l) => l.losId === 'gruendach')!.verfahren).toBeNull();
  });

  it('behält die Entscheidungen des Planers je Los', () => {
    const p = { ...demoSchedule() };
    p.lose = p.lose.map((l) => (l.losId === 'dach#02' ? { ...l, imKontingent: true } : l));
    const a = updateConstructionSchedule(p, movedProcesses(7), DEMO_TODAY);
    expect(a.vorschlag.lose.find((l) => l.losId === 'dach#02')!.imKontingent).toBe(true);
  });
});

describe('Soll/Ist und Verzug', () => {
  it('misst gegen die erste Fassung als Basis', () => {
    let p = newVersion(demoSchedule(), { datum: DEMO_TODAY, grund: 'Basis' });
    p = setActual(p, {
      losId: 'rohbau#01',
      schrittId: 'lv',
      status: 'erledigt',
      ende: '2026-12-09',
    });
    const z = targetActual(p, '2026-12-10').find(
      (x) => x.losId === 'rohbau#01' && x.schrittId === 'lv',
    )!;
    expect(z.basis).toBe(`Fassung 1 vom ${DEMO_TODAY}`);
    expect(z.sollEnde).toBe('2026-12-04');
    expect(z.istEnde).toBe('2026-12-09');
    expect(z.abweichungAT).toBe(3);
  });

  it('liefert Verzugsbefunde mit Belegen', () => {
    const v = delayFindings(demoSchedule(), '2026-12-10');
    expect(v.length).toBeGreaterThan(0);
    expect(v.every((b) => Object.keys(b.evidence).length > 0)).toBe(true);
  });
});
