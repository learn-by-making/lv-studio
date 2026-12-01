import { describe, expect, it } from 'vitest';
import { findConstructionPlanCosts, serviceProgress } from './service-progress.js';
import type { Agreement } from './agreement.js';

const AGREEMENT: Agreement = {
  quelle: 'Musterbau GmbH (aus dem Preisspiegel)',
  auftragnehmer: 'Musterbau GmbH',
  datum: '2027-03-15',
  positionen: [
    { oz: '1.01.0010', kurztext: 'Bodenplatte', einheit: 'm³', menge: 250, ep: 262.5 },
    { oz: '1.02.0010', kurztext: 'Stütze', einheit: 'm³', menge: 27, ep: null },
    { oz: '1.03.0010', kurztext: 'Wand', einheit: 'm²', menge: 400, ep: 80 },
  ],
};

const COSTS = {
  format: 'bauablauf-kosten/1',
  waehrung: 'EUR',
  stichtag: '2027-05-19',
  statusdatum: '2027-05-19',
  basisplan: 'Vertrag',
  leistungsmeldung: [
    { los: '1', oz: '1.01.0010', einheit: 'm³', menge: 259.2, sollMenge: 259.2, istMenge: 259.2, prozent: 100, ep: 255, betrag: 66096, quelle: 'ifc' },
    { los: '01', oz: '1.2.10', einheit: 'm3', menge: 27.456, sollMenge: 20.592, istMenge: 20.592, prozent: 75, ep: 720, betrag: 14826.24, quelle: 'ifc' },
    { los: '1', oz: '1.03.0010', einheit: 'm', menge: 120, sollMenge: 60, istMenge: 60, prozent: 50, ep: 80, betrag: 4800, quelle: 'ifc' },
    { los: '1', oz: '1.09.0010', einheit: 'm²', menge: 10, sollMenge: 5, istMenge: 5, prozent: 50, ep: 10, betrag: 50, quelle: 'ifc' },
    { los: '2', oz: '2.01.0010', einheit: 'm²', menge: 10, sollMenge: 5, istMenge: 5, prozent: 50, ep: 10, betrag: 50, quelle: 'ifc' },
  ],
  wochen: [{ kw: '2027-W09', von: '2027-03-01', bis: '2027-03-07', sollBasisKum: 47211.43, sollAktuellKum: 47211.43, evKum: 47211.43, acKum: 0 }],
};

describe('Leistungsstand aus Bauablauf-Studio (bauablauf-kosten/1, 0061)', () => {
  it('is found at the top, under kosten (plan) or auswertung (project file)', () => {
    expect(findConstructionPlanCosts(COSTS)).toBe(COSTS);
    expect(findConstructionPlanCosts({ format: 'bauablauf-plan/1', kosten: COSTS })).toBe(COSTS);
    expect(findConstructionPlanCosts({ auswertung: COSTS })).toBe(COSTS);
    expect(findConstructionPlanCosts({ format: 'bauablauf-plan/1' })).toBeNull();
  });

  it('matches by Los and OZ, keeps the LV quantity apart, and reports what does not fit', () => {
    const r = serviceProgress({ kosten: COSTS }, AGREEMENT);
    if (!r.ok) throw new Error(r.grund);
    expect(r.zeilen.map((z) => [z.oz, z.lvMenge, z.istMenge, z.leistungswert, z.preisAus])).toEqual([
      ['1.01.0010', 250, 259.2, 68040, 'vertrag'],
      ['1.02.0010', 27, 20.592, 14826.24, 'datei'],
    ]);
    expect(r.leistungswert).toBe(82866.24);
    const m = r.meldungen.join(' | ');
    expect(m).toContain('1.01.0010: gebaut 259.2'); // more than the LV: reported, the Aufmaßprüfung decides
    expect(m).toContain('1.03.0010: Einheit im Modell m, im LV m²');
    expect(m).toContain('OZ, die das Auftrags-LV nicht hat: 1.09.0010');
    expect(m).toContain('Los 2: 1 Zeile(n)');
    expect(r.wochen).toHaveLength(1);
    // the contract is untouched: nothing is written into the LV
    expect(AGREEMENT.positionen[0]?.menge).toBe(250);
  });

  it('untrusted input: the same OZ twice counts once, a week without dates is named', () => {
    const duplicate = {
      ...COSTS,
      leistungsmeldung: [COSTS.leistungsmeldung[0], { ...COSTS.leistungsmeldung[0], istMenge: 1 }],
      wochen: [...COSTS.wochen, { kw: '2027-W10', von: 'irgendwann', bis: null }],
    };
    const r = serviceProgress(duplicate, AGREEMENT);
    if (!r.ok) throw new Error(r.grund);
    expect(r.zeilen.map((z) => z.istMenge)).toEqual([259.2]);
    expect(r.meldungen.join(' | ')).toContain('1.01.0010: zweimal gemeldet');
    expect(r.wochen).toHaveLength(1);
    expect(r.meldungen.join(' | ')).toContain('1 Woche(n) ohne lesbares Datum');
  });

  it('refuses a file without the format instead of guessing', () => {
    expect(serviceProgress({ format: 'bauablauf-plan/1' }, AGREEMENT)).toMatchObject({ ok: false });
  });
});
