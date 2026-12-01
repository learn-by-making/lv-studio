import { describe, expect, it } from 'vitest';
import { constructionPlanTargetActual, earliestStartFile, calendarDeviations, readConstructionPlanPlan, sameLot, lotKey } from './construction-plan.js';
import { buildLots, readConstructionSchedule } from './construction-schedule.js';
import { defaultCalendar } from './calendar.js';

const PLAN = JSON.stringify({
  format: 'bauablauf-plan/1',
  start: '2027-03-01',
  ende: '2027-09-30',
  statusdatum: null,
  vorgaenge: [
    { gewerk: 'Trockenbau', name: 'Trockenbau EG BA1', abschnitt: 'BA1', start: '2027-05-03', ende: '2027-05-21' },
    { gewerk: 'Trockenbau', name: 'Trockenbau OG BA1', abschnitt: 'BA1', start: '2027-05-24', ende: '2027-06-11' },
    { gewerk: 'Maler', name: 'Maler EG', start: '2027-06-14', ende: 'bald' },
    { name: 'ohne Gewerk', start: '2027-06-14', ende: '2027-06-20' },
  ],
});

describe('bauablauf-plan/1 as Bauzeitenplan (0057)', () => {
  it('reads the documented fields, leaves out what cannot be read, and feeds leseBauzeitenplan', () => {
    const r = readConstructionPlanPlan(PLAN);
    if (!r.ok) throw new Error(r.grund);
    expect(r.vorgaenge.map((v) => [v.gewerk, v.beginn, v.ende])).toEqual([
      ['Trockenbau', '2027-05-03', '2027-05-21'],
      ['Trockenbau', '2027-05-24', '2027-06-11'],
    ]);
    expect(r.meldungen).toHaveLength(2);
    const b = readConstructionSchedule(r.tabelle);
    expect(b.vorgaenge).toHaveLength(2);
    expect(b.vorgaenge[0]).toMatchObject({ gewerk: expect.any(String), beginn: '2027-05-03' });
  });

  it('refuses another format instead of guessing', () => {
    expect(readConstructionPlanPlan('{"format":"bauablauf-projekt/2"}')).toMatchObject({ ok: false });
    expect(readConstructionPlanPlan('kein json')).toMatchObject({ ok: false });
  });

  it('writes the earliest start per Los from the award date and the lead time; no award, no entry', () => {
    const d = JSON.parse(earliestStartFile([{ gewerk: 'Trockenbau', los: '3', zuschlag: '2027-03-15', vorlaufTage: 21 }, { gewerk: 'Maler', zuschlag: null, vorlaufTage: 21 }, { gewerk: 'Estrich', los: '04', zuschlag: '2027-03-15', vorlaufTage: null }], '2026-10-30'));
    expect(d.format).toBe('lvstudio-fruehester-beginn/1');
    expect(d.lose).toEqual([{ gewerk: 'Trockenbau', los: '3', zuschlag: '2027-03-15', vorlaufTage: 21, nichtVor: '2027-04-05' }]);
  });
});

const WITH_LOTS = JSON.stringify({
  format: 'bauablauf-plan/1',
  start: '2027-03-01',
  ende: '2027-10-11',
  statusdatum: '2027-05-19',
  basisplan: 'Vertrag',
  basisEnde: '2027-09-30',
  kalender: { bundesland: 'BY', schliesszeiten: [{ von: '2027-12-23', bis: '2028-01-02', grund: 'Weihnachten' }] },
  vorgaenge: [
    { id: 'v1', gewerk: 'Estrich', name: 'Estrich EG', start: '2027-08-03', ende: '2027-08-20', lose: ['08'], basisStart: '2027-07-20', basisEnde: '2027-08-06', istAnfang: null, istEnde: null, fortschritt: 0 },
    { id: 'v2', gewerk: 'Fliesen', name: 'Fliesen EG', start: '2027-08-06', ende: '2027-09-21', lose: ['8'], basisStart: '2027-08-01', basisEnde: '2027-09-21', istAnfang: null, istEnde: null, fortschritt: null },
    { id: 'v3', gewerk: 'Haustechnik Endmontage', name: 'HT Endmontage', start: '2027-08-23', ende: '2027-10-07', lose: ['4', '5', '6'], basisStart: '2027-08-23', basisEnde: '2027-10-07', istAnfang: '2027-08-24', istEnde: null, fortschritt: 140 },
    { id: 'v4', gewerk: 'Dach', name: 'Dach', start: '2027-06-18', ende: '2027-06-24', lose: [], nichtVor: '2027-06-18', nichtVorLv: { gewerk: 'Dach', los: '3', zuschlag: '2027-05-01', vorlaufTage: 48, nichtVor: '2027-06-18' } },
  ],
});

describe('bauablauf-plan/1 with Lose, baseline and calendar (0061)', () => {
  it('a Los is the first OZ part without leading zeros; „01" and „1" are the same, „1a" is not', () => {
    expect(lotKey('01')).toBe('1');
    expect(lotKey('3.01.0010')).toBe('3');
    expect(lotKey('')).toBeNull();
    expect(sameLot('01', 1)).toBe(true);
    expect(sameLot('1', '1a')).toBe(false);
    expect(sameLot(null, null)).toBe(false);
  });

  it('a Vorgang counts for every Los it names; without a Los it goes the Gewerk way and is named', () => {
    const r = readConstructionPlanPlan(WITH_LOTS);
    if (!r.ok) throw new Error(r.grund);
    expect(r.mitLosen).toBe(true);
    expect(r.tabelle.zeilen.map((z) => [z[0], z[1]])).toEqual([
      ['Estrich', '8'],
      ['Fliesen', '8'],
      ['Haustechnik Endmontage', '4'],
      ['Haustechnik Endmontage', '5'],
      ['Haustechnik Endmontage', '6'],
      ['Dach', null],
    ]);
    expect(r.meldungen.some((m) => m.includes('ohne Los'))).toBe(true);
    expect(r.meldungen.some((m) => m.includes('Fortschritt 140'))).toBe(true);
    const lots = buildLots(readConstructionSchedule(r.tabelle).vorgaenge.map((v) => ({ ...v, gewerk: v.losNr ? `los-${v.losNr}` : v.gewerk })));
    const eight = lots.find((l) => l.losNr === '8');
    // Beginn = earliest start, Ende = latest end of the Vorgänge with this Los
    expect([eight?.ausfuehrungsbeginn, eight?.ausfuehrungsende]).toEqual(['2027-08-03', '2027-09-21']);
  });

  it('Soll, aktuell and Ist as of the status date; without a baseline there is no Soll', () => {
    const r = readConstructionPlanPlan(WITH_LOTS);
    if (!r.ok) throw new Error(r.grund);
    const si = constructionPlanTargetActual(r);
    expect(si[0]).toMatchObject({ soll: { beginn: '2027-07-20', ende: '2027-08-06' }, aktuell: { ende: '2027-08-20' }, verzugTage: 14 });
    expect(si[2]?.ist).toEqual({ beginn: '2027-08-24', ende: null, fortschritt: null });
    expect(r.vorgaenge[3]?.nichtVorLv).toBe('2027-06-18'); // bauablauf-4d writes the whole entry
    const without = readConstructionPlanPlan(WITH_LOTS.replace('"basisplan":"Vertrag"', '"basisplan":null'));
    if (!without.ok) throw new Error(without.grund);
    expect(constructionPlanTargetActual(without).every((x) => x.soll === null && x.verzugTage === null)).toBe(true);
  });

  it("the plan's calendar is compared and reported, never taken over", () => {
    const r = readConstructionPlanPlan(WITH_LOTS);
    if (!r.ok) throw new Error(r.grund);
    const m = calendarDeviations(r.kalender, defaultCalendar());
    expect(m).toHaveLength(2);
    expect(m[0]).toContain('BY');
    expect(m[1]).toContain('2027-12-23');
    expect(calendarDeviations({ bundesland: 'BE', schliesszeiten: [] }, defaultCalendar())).toEqual([]);
  });

  it("the earliest start needs the planner's lead time: none set, no entry; the Los is written as first OZ part", () => {
    const d = JSON.parse(earliestStartFile([{ gewerk: 'Estrich', los: '08.01', zuschlag: '2027-03-15', vorlaufTage: 10 }, { gewerk: 'Maler', los: '9', zuschlag: '2027-03-15', vorlaufTage: null }], '2026-10-31'));
    // „08" stays „08": bauablauf-4d compares `los` as text with the first OZ part of its positions.
    expect(d.lose).toEqual([{ gewerk: 'Estrich', los: '08', zuschlag: '2027-03-15', vorlaufTage: 10, nichtVor: '2027-03-25' }]);
  });
});
