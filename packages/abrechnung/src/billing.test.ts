import { describe, expect, it } from 'vitest';
import {
  type Measurement,
  calculate,
  costTracking,
  costTrackingTable,
  readDa11,
  type ChangeOrder,
  changeOrderStatus,
  newMeasurement,
  ozFromMask,
  checkMeasurement,
  checkChangeOrder,
  checkInvoice,
  type CalculationApproach,
  type Invoice,
  compute,
  writeDa11,
  defaultInvoiceValues,
  type Agreement,
} from './index.js';

const rate = (id: string, oz: string, expression: string, over: Partial<CalculationApproach> = {}): CalculationApproach => ({
  id,
  oz,
  v: '',
  kz: '',
  erlaeuterung: '',
  abzug: false,
  faktor: null,
  fn: '91',
  ausdruck: expression,
  adresse: null,
  ...over,
});

const AGREEMENT: Agreement = {
  quelle: 'Musterbau (aus dem Preisspiegel)',
  auftragnehmer: 'Musterbau',
  datum: '2026-11-02',
  positionen: [
    { oz: '1.01.0010', kurztext: 'Metallständerwand', einheit: 'm²', menge: 100, ep: 50 },
    { oz: '1.01.0020', kurztext: 'Sockelleiste', einheit: 'm', menge: 40, ep: 10 },
    { oz: '1.01.0030', kurztext: 'Revisionsklappe', einheit: 'Stk', menge: 5, ep: null },
  ],
};

describe('FN 91, the free notation (REB-VB 23.003 Ausgabe 2009, 2.1.4)', () => {
  it('computes with comma or point, brackets, powers and gon', () => {
    expect(compute('4 + 12,65 + 3 =')).toMatchObject({ ok: true, wert: 19.65 });
    expect(compute('(4 + 6) / 2 * 3 =')).toMatchObject({ ok: true, wert: 15 });
    expect(compute('125 ** (1/3) =').ok && Math.round((compute('125 ** (1/3) =') as { wert: number }).wert * 1e9) / 1e9).toBe(5);
    expect((compute('sin(100) =') as { wert: number }).wert).toBeCloseTo(1, 12);
    expect(compute('3 * (- 4) =')).toMatchObject({ ok: true, wert: -12 });
    expect(compute('321E0 * 2 =')).toMatchObject({ ok: true, wert: 642 });
  });

  it('refuses what the section forbids, with the reason — no result, never 0', () => {
    expect(compute('3 * - 4 =')).toMatchObject({ ok: false, grund: expect.stringMatching(/zwei Rechenzeichen/) });
    expect(compute('125 ** 1/3 =')).toMatchObject({ ok: false, grund: expect.stringMatching(/Potenzieren mit 1/) });
    expect(compute('(-8) ** (1/3) =')).toMatchObject({ ok: false, grund: expect.stringMatching(/negativen/) });
    expect(compute('(4 + 6 =')).toMatchObject({ ok: false });
    expect(compute('4 / 0 =')).toMatchObject({ ok: false, grund: 'Division durch 0' });
  });
});

describe('an Aufmaß: references, Hilfswerte, deductions, Schätzmengen', () => {
  const a: Measurement = {
    ...newMeasurement('A1', 'Aufmaß 1', '2026-11-20'),
    ansaetze: [
      rate('1', '1.01.0010', '12,5 * 2,75 =', { adresse: '0001A0', erlaeuterung: 'R 0.10' }),
      rate('2', '1.01.0010', '0,885 * 2,01 =', { adresse: '0001B0', abzug: true, faktor: 2, erlaeuterung: 'Türen' }),
      rate('3', '1.01.0010', '2,75 =', { adresse: '0001C0', kz: 'H' }),
      rate('4', '1.01.0010', '20 * 0001C0 =', { adresse: '0001D0' }),
      rate('5', '1.01.0020', '40,5 =', { adresse: '0001E0', kz: 'S' }),
      rate('6', '1.01.0020', '4 * 0009Z9 =', { adresse: '0001F0' }),
      rate('7', '1.01.0030', '5', { fn: '00' }),
    ],
  };
  const r = calculate(a);

  it('a deduction with its factor, a Hilfswert outside the sum but referable', () => {
    const s = r.summen.find((x) => x.oz === '1.01.0010');
    // 34,375 − 2 × 1,77885 + 55 (20 × Hilfswert 2,75)
    expect(s?.summe).toBe(85.817);
    expect(s?.offen).toBe(0);
  });

  it('a reference to nothing and an FN 00 line leave the sum incomplete, with reasons', () => {
    const skirting = r.summen.find((x) => x.oz === '1.01.0020');
    expect(skirting).toMatchObject({ summe: 40.5, offen: 1, schaetz: true });
    expect(skirting?.gruende[0]).toMatch(/0009Z9 hat kein Ergebnis/);
    const fold = r.summen.find((x) => x.oz === '1.01.0030');
    expect(fold).toMatchObject({ summe: null, offen: 1 });
    expect(fold?.gruende[0]).toMatch(/REB-Allgemein/);
  });

  it('a circular reference has no result', () => {
    const z = calculate({
      ...a,
      ansaetze: [rate('x', '1.01.0010', '0001B0 + 1 =', { adresse: '0001A0' }), rate('y', '1.01.0010', '0001A0 + 1 =', { adresse: '0001B0' })],
    });
    expect(z.summen[0]?.summe).toBeNull();
  });

  it('writes DA11 in FN 91 and reads it back to the same sums, references renumbered', () => {
    const { text } = writeDa11({ ...a, ansaetze: a.ansaetze.slice(0, 5) }, { lot: 1, title: 2, position: 4 });
    const lines = text.split('\r\n').filter(Boolean);
    expect(lines[0]).toMatch(/^00 {8}23\.0032009Aufmaß 1/);
    expect(lines[0]?.slice(71, 80)).toBe('122PPPP00');
    expect(lines.slice(1).every((z) => z.startsWith('11') && z.length <= 80)).toBe(true);
    const reading = readDa11(text, 'aufmass.d11');
    expect(reading.meldungen).toEqual([]);
    const back = calculate(reading.aufmasse[0] as Measurement);
    expect(back.summen.map((s) => [s.oz, s.summe])).toEqual([
      ['1.1.0010', 85.817],
      ['1.1.0020', 40.5],
    ]);
  });

  it('reads the OZ by the DA00 mask', () => {
    expect(ozFromMask('0102001 A', '1122PPPPI')).toBe('1.2.001A');
    expect(ozFromMask(' 1 20010 ', null)).toBe('1.2.0010');
  });
});

describe('Aufmaßprüfung, Nachtrag, Rechnung, Kostenverfolgung', () => {
  const measurement: Measurement = {
    ...newMeasurement('A1', 'Aufmaß 1', '2026-11-20'),
    ansaetze: [
      rate('1', '1.1.10', '125 =', { adresse: '0001A0' }),
      rate('2', '1.1.20', '39 =', { adresse: '0001B0' }),
      rate('3', '1.1.90', '3 =', { adresse: '0001C0' }),
    ],
  };

  it('ships the band empty: without the planner’s value nothing is judged a Mehrmenge (0063)', () => {
    const p = checkMeasurement(AGREEMENT, [measurement]);
    expect(p.zeilen[0]?.befund).toBe('ok');
    expect(p.zeilen[0]?.text).toContain('Mengenband leer — nicht geprüft');
  });

  it('reports Mehrmengen outside the band, unmeasured and foreign positions — and changes nothing', () => {
    // The planner's value (empty in the default settings, 0063).
    const p = checkMeasurement(AGREEMENT, [measurement], { value: 10, source: 'planer', confirmed: false });
    expect(p.zeilen.map((z) => [z.oz, z.befund])).toEqual([
      ['1.01.0010', 'mehrmenge'],
      ['1.01.0020', 'ok'],
      ['1.01.0030', 'ohneAufmass'],
      ['1.1.90', 'nichtImVertrag'],
    ]);
    expect(p.zeilen[0]?.text).toMatch(/Mehrmenge 25,0 %: 125,000 statt 100,000 m² \(Band ±10 %/);
    expect(AGREEMENT.positionen[0]?.menge).toBe(100);
  });

  const nt: ChangeOrder = {
    id: 'n1',
    nr: 'NT 01',
    titel: 'Zusätzliche Vorsatzschale',
    ursache: 'Planänderung',
    status: 'angeboten',
    datum: '2026-11-25',
    angebotssumme: 1300,
    historie: [],
    positionen: [
      { oz: 'N.01.0010', kurztext: 'Vorsatzschale', einheit: 'm²', menge: 20, ep: 65, bezugOz: '1.01.0010', epGeprueft: null, grund: null },
    ],
  };

  it('a Nachtrag price is held against the contract position it is based on', () => {
    const p = checkChangeOrder(nt, AGREEMENT);
    expect(p.zeilen[0]?.vertragsEp).toBe(50);
    expect(p.zeilen[0]?.befunde.join()).toMatch(/30,0 % über dem Vertrags-EP der 1\.01\.0010/);
    expect(p).toMatchObject({ summeAngeboten: 1300, summeGeprueft: 1300, ungeprueft: 1, summenBefund: null });
    const checked = checkChangeOrder({ ...nt, positionen: [{ ...(nt.positionen[0] as ChangeOrder['positionen'][0]), epGeprueft: 55, grund: 'wie 1.01.0010 + Zulage' }] }, AGREEMENT);
    expect(checked).toMatchObject({ summeGeprueft: 1100, ungeprueft: 0 });
  });

  it('an invoice: Aufmaß × contract EP, approved Nachträge in, earlier invoices out; empty values not applied', () => {
    const commissioned = changeOrderStatus(nt, 'beauftragt', 'AG-Schreiben vom 28.11.', '2026-11-28');
    expect(commissioned.historie).toHaveLength(1);
    const ar1: Invoice = { id: 'r1', nr: '1. AR', art: 'abschlag', datum: '2026-11-30', angefordertNetto: 7000, aufmassIds: ['A1'], abgehakt: { '1.01.0010': true }, korrekturen: {}, geprueftNetto: null, status: 'offen' };
    const p = checkInvoice(ar1, AGREEMENT, [measurement], [commissioned], []);
    // 125 × 50 + 39 × 10 + NT 1300 = 7940
    expect(p.leistungNetto).toBe(7940);
    expect(p.zuwachsNetto).toBe(7940);
    expect(p.einbehalt).toBeNull();
    expect(p.umsatzsteuer).toBe(1508.6);
    expect(p.differenzZurForderung).toBe(-940);
    expect(p.hinweise.join(' ')).toMatch(/1\.1\.90.*nicht vergütet/);
    expect(p.hinweise.join(' ')).toMatch(/Einbehalt nicht gesetzt/);
    // The second invoice pays only what is new.
    const ar2: Invoice = { ...ar1, id: 'r2', nr: '2. AR', angefordertNetto: null, korrekturen: { '1.01.0010': { menge: 130, grund: 'Nachaufmaß Achse 4' } } };
    const values = { ...defaultInvoiceValues(), einbehaltProzent: { value: 5, source: 'planer' as const, confirmed: true } };
    const p2 = checkInvoice(ar2, AGREEMENT, [measurement], [commissioned], [{ ...ar1, geprueftNetto: 7940, status: 'geprüft' }], values);
    expect(p2.zuwachsNetto).toBe(250);
    expect(p2.einbehalt).toBe(12.5);
    expect(p2.zeilen[0]).toMatchObject({ menge: 130, korrigiert: true });
  });

  it('the cost tracking: budget → Auftrag → Nachträge → Prognose; no budget, no deviation', () => {
    const k = costTracking([
      { name: 'Trockenbau', kg: '342', budget: 6000, vertrag: AGREEMENT, nachtraege: [nt], rechnungen: [] },
      { name: 'Maler', kg: '345', budget: null, vertrag: null, nachtraege: [], rechnungen: [] },
    ]);
    expect(k.zeilen[0]).toMatchObject({ auftrag: 5400, ntOffen: 1300, prognose: 6700, abweichungBudget: 700, abweichungProzent: 11.7 });
    expect(k.zeilen[1]).toMatchObject({ auftrag: null, prognose: null, abweichungBudget: null });
    expect(k.summe.budget).toBeNull();
    const t = costTrackingTable(k);
    expect(t.zeilen.at(-1)?.name).toBe('Summe');
    expect(t.zeilen[1]?.hinweis).toBe('kein Budget');
  });

  it('a withdrawn Auftrag is still counted, and said in the row and the table', () => {
    const k = costTracking([{ name: 'Trockenbau', kg: null, budget: 6000, vertrag: AGREEMENT, nachtraege: [], rechnungen: [], auftragZurueckgenommen: true }]);
    expect(k.zeilen[0]).toMatchObject({ auftrag: 5400, auftragZurueckgenommen: true });
    expect(k.summe.auftragZurueckgenommen).toBe(true);
    expect(costTrackingTable(k).zeilen[0]?.hinweis).toBe('Auftrag in der Vergabe zurückgenommen');
    expect(costTracking([{ name: 'X', kg: null, budget: null, vertrag: null, nachtraege: [], rechnungen: [] }]).zeilen[0]?.auftragZurueckgenommen).toBe(false);
  });
});

describe('an Aufmaß from a table', () => {
  it('proposes the columns, reads expression before result, names rows it cannot read', async () => {
    const { measurementFromTable, measurementColumnsProposal } = await import('./table');
    const t = {
      name: 'Aufmaß.xlsx',
      spalten: [
        { key: 'a', label: 'Pos.-Nr.' },
        { key: 'b', label: 'Raum' },
        { key: 'c', label: 'Rechenansatz' },
        { key: 'd', label: 'Menge' },
      ],
      zeilen: [
        { a: '1.01.0010', b: '0.10', c: '12,5 * 2,75', d: 34.375 },
        { a: '1.01.0020', b: '0.10', c: null, d: '39,5' },
        { a: '1.01.0030', b: 'Flur', c: null, d: null },
      ],
      hinweise: [],
    };
    const z = measurementColumnsProposal(t);
    expect(z).toMatchObject({ oz: 'a', erlaeuterung: 'b', ausdruck: 'c', menge: 'd' });
    const a = measurementFromTable(t, z, { id: 'T1', name: 'Aufmaß', quelle: 'Aufmaß.xlsx', datum: null });
    expect(calculate(a).summen.map((s) => [s.oz, s.summe])).toEqual([
      ['1.01.0010', 34.375],
      ['1.01.0020', 39.5],
    ]);
    expect(a.meldungen.join()).toMatch(/1\.01\.0030.*keine Menge und kein Ansatz/);
  });
});
