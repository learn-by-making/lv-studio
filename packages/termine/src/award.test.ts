import { describe, expect, it } from 'vitest';
import type { ScheduleProcess } from './construction-schedule.js';
import { DEMO_TODAY, demoSchedule } from './demo';
import {
  emptyStateValueLimits,
  newSchedule,
  setSettings,
  setQuota,
  setProcedure,
  defaultSettings,
} from './plan';
import { setRuleValue } from './rule.js';
import { decideAward, quotaProposal, checkQuota } from './award.js';

const vg = (trade: string, costs: number | null, startDate = '2027-09-01'): ScheduleProcess => ({
  id: trade,
  gewerk: trade,
  gewerkName: trade,
  beginn: startDate,
  ende: null,
  kostenschaetzung: costs,
});

describe('EU oder national', () => {
  it('entscheidet die Demo EU-weit (Gesamtwert über der Schwelle)', () => {
    const v = decideAward(demoSchedule());
    expect(v.gesamtwert).toMatchObject({ summe: 11_690_000, vollstaendig: true });
    expect(v.euWeit).toBe(true);
    expect(v.lose.every((l) => l.bereich === 'eu' && l.verfahren === 'offenes-verfahren')).toBe(
      true,
    );
    expect(v.lose.every((l) => l.verfahrenQuelle === 'vorschlag')).toBe(true);
  });

  it('wertet „erreicht" als EU-weit: Gesamtwert gleich Schwelle', () => {
    const p = newSchedule({
      projektName: 't',
      vorgaenge: [vg('a', 5_000_000), vg('b', 404_000)],
    });
    expect(decideAward(p).euWeit).toBe(true);
    const q = newSchedule({
      projektName: 't',
      vorgaenge: [vg('a', 5_000_000), vg('b', 403_999)],
    });
    expect(decideAward(q).euWeit).toBe(false);
    expect(decideAward(q).lose[0]!.bereich).toBe('national');
  });

  it('entscheidet bei unvollständigem Gesamtwert nicht und rechnet vorläufig mit EU-Fristen', () => {
    const p = newSchedule({ projektName: 't', vorgaenge: [vg('a', 6_000_000), vg('b', null)] });
    const v = decideAward(p);
    expect(v.euWeit).toBeNull();
    expect(v.gesamtwert).toMatchObject({ summe: 6_000_000, vollstaendig: false, ohneWert: ['b'] });
    expect(v.lose.every((l) => l.bereich === null && l.verfahrenQuelle === 'vorlaeufig')).toBe(
      true,
    );
    const b = v.befunde.find((x) => x.code === 'gesamtwert-unvollstaendig')!;
    expect(b.text).toContain('Gesamtwert unvollständig');
    expect(b.evidence.loseOhneWert).toBe('b');
  });

  it('wendet einen leeren Schwellenwert nicht an und sagt es', () => {
    const p = newSchedule({ projektName: 't', vorgaenge: [vg('a', 6_000_000)] });
    const q = setSettings(p, {
      schwellenwertBau: setRuleValue(p.einstellungen.schwellenwertBau, null),
    });
    const v = decideAward(q);
    expect(v.euWeit).toBeNull();
    expect(v.nichtGeprueft.some((n) => n.pruefung === 'EU-Schwellenwert')).toBe(true);
  });

  it('kennt beim privaten Auftraggeber kein Vergaberecht', () => {
    const p = newSchedule({
      projektName: 't',
      vorgaenge: [vg('a', 9_000_000)],
      einstellungen: defaultSettings('privat'),
    });
    const v = decideAward(p);
    expect(v.lose[0]).toMatchObject({ bereich: 'privat', verfahren: 'preisanfrage' });
    const q = decideAward(setProcedure(p, 'a', 'offenes-verfahren'));
    expect(q.befunde.some((b) => b.code === 'verfahren-passt-nicht')).toBe(true);
  });

  it('meldet ein nationales Verfahren für ein EU-Los außerhalb des Kontingents und behält die Wahl', () => {
    const p = setProcedure(demoSchedule(), 'maler#13', 'oeffentliche-ausschreibung');
    const v = decideAward(p);
    const b = v.befunde.find((x) => x.code === 'verfahren-passt-nicht' && x.losId === 'maler#13')!;
    expect(b.schwere).toBe('warnung');
    expect(b.evidence.gesamtwert).toBe(11_690_000);
    expect(v.lose.find((l) => l.losId === 'maler#13')!.verfahren).toBe(
      'oeffentliche-ausschreibung',
    );
  });

  it('behandelt Kontingentlose national', () => {
    const p = setQuota(demoSchedule(), ['dach#02']);
    const v = decideAward(p);
    expect(v.lose.find((l) => l.losId === 'dach#02')).toMatchObject({
      bereich: 'national',
      verfahren: 'oeffentliche-ausschreibung',
    });
  });

  it('prüft Landeswertgrenzen nur, wenn sie gesetzt sind', () => {
    let p = setQuota(demoSchedule(), ['aufzug#10']);
    p = setProcedure(p, 'aufzug#10', 'freihaendige-vergabe');
    expect(
      decideAward(p).nichtGeprueft.some((n) =>
        n.pruefung.startsWith('Wertgrenze Freihändige'),
      ),
    ).toBe(true);
    const lw = emptyStateValueLimits();
    lw.freihaendig = setRuleValue(lw.freihaendig, 100_000);
    p = setSettings(p, { landesWertgrenzen: lw });
    const b = decideAward(p).befunde.find((x) => x.code === 'wertgrenze-ueberschritten')!;
    expect(b.evidence).toMatchObject({ loswert: 120_000, wertgrenze: 100_000 });
  });
});

describe('80/20-Kontingent', () => {
  it('lässt Lose bis 20 % des Gesamtwerts zu', () => {
    const k = checkQuota(demoSchedule(), ['dach#02', 'fenster#03']);
    expect(k.summe).toBe(1_470_000);
    expect(k.budget).toBe(2_338_000);
    expect(k.anteil).toBeCloseTo(12.57, 1);
    expect(k.befunde).toEqual([]);
  });

  it('meldet ein überschrittenes Kontingent mit Zahlen', () => {
    const k = checkQuota(demoSchedule(), ['dach#02', 'fenster#03', 'fassade#04']);
    const b = k.befunde.find((x) => x.code === 'kontingent-ueberschritten')!;
    expect(b.evidence).toMatchObject({
      summe: 2_450_000,
      gesamtwert: 11_690_000,
      budget: 2_338_000,
    });
    expect(b.evidence.fundstelle).toContain('§ 3 Abs. 9');
  });

  it('akzeptiert genau 20 %', () => {
    const p = newSchedule({
      projektName: 't',
      vorgaenge: [vg('a', 800_000), vg('b', 200_000)],
    });
    expect(checkQuota(p, ['b']).befunde).toEqual([]);
  });

  it('lässt ein Los ab 1 Mio. € nicht ins Kontingent (Grenze: unter)', () => {
    const p = newSchedule({
      projektName: 't',
      vorgaenge: [vg('a', 9_000_000), vg('b', 1_000_000)],
    });
    const b = checkQuota(p, ['b']).befunde.find((x) => x.code === 'kontingent-losgrenze')!;
    expect(b.evidence).toMatchObject({ loswert: 1_000_000, losgrenze: 1_000_000 });
    expect(checkQuota(demoSchedule(), ['rohbau#01']).befunde[0]!.code).toBe(
      'kontingent-losgrenze',
    );
  });

  it('prüft den Anteil nicht gegen einen unvollständigen Gesamtwert', () => {
    const p = newSchedule({
      projektName: 't',
      vorgaenge: [vg('a', 9_000_000), vg('b', 300_000), vg('c', null)],
    });
    const k = checkQuota(p, ['b', 'c']);
    expect(k.budget).toBeNull();
    expect(k.nichtGeprueft[0]!.grund).toContain('Gesamtwert unvollständig');
    expect(k.befunde.some((b) => b.code === 'kontingent-los-ohne-wert')).toBe(true);
  });

  it('schlägt ein Kontingent vor, setzt es aber nicht', () => {
    const p = demoSchedule();
    const v = quotaProposal(p, DEMO_TODAY);
    expect(v.losIds.length).toBeGreaterThan(0);
    expect(v.summe).toBeLessThanOrEqual(v.budget!);
    expect(v.kandidaten.every((k) => k.loswert < 1_000_000)).toBe(true);
    expect(checkQuota(p, v.losIds).befunde).toEqual([]);
    expect(p.lose.every((l) => !l.imKontingent)).toBe(true);
    const reserves = v.kandidaten.map((k) => k.reserveEuAT ?? Number.POSITIVE_INFINITY);
    expect([...reserves].sort((a, b) => a - b)).toEqual(reserves);
    expect(v.heuristik).toContain('Zeitreserve');
  });

  it('macht ohne vollständigen Gesamtwert keinen Vorschlag', () => {
    const p = newSchedule({ projektName: 't', vorgaenge: [vg('a', 9_000_000), vg('b', null)] });
    const v = quotaProposal(p, DEMO_TODAY);
    expect(v.losIds).toEqual([]);
    expect(v.befunde[0]!.code).toBe('kontingent-kein-vorschlag');
  });
});
