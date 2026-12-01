import { describe, expect, it } from 'vitest';
import {
  fill,
  dataList,
  dataValues,
  ownField,
  type FormSheet,
  evaluateFormula,
  formulaPlaceholder,
  emptyCollection,
  readCollection,
  collectionText,
} from './index.js';

const own = ownField('Zuschlagsfrist Tage', 'zahl', dataList());
const list = dataList([own]);
const values = dataValues(list, {
  info: {
    bauvorhaben: 'Feuerwache Nordtor (fiktiv)',
    bauort: 'Beispielstadt',
    gewerk: 'Trockenbau',
    vergabenummer: 'VG-2026-017',
    angebotsfrist: '2026-11-20',
    ausfuehrungBeginn: '2027-03-01',
    ausfuehrungEnde: '2027-05-31',
  },
  abgeleitet: { lvNetto: { wert: '48210.5', wie: 'Netto des LV' } },
  eigene: { [own.key]: '30' },
});
const f = (formula: string, format?: Parameters<typeof evaluateFormula>[3]) =>
  evaluateFormula(formula, list, values, format);

describe('Formeln in der Maske', () => {
  it('fills text placeholders by key or label, with the kind’s format', () => {
    expect(f('{Bauvorhaben}, {bauort}')).toEqual({
      ok: true,
      wert: 'Feuerwache Nordtor (fiktiv), Beispielstadt',
    });
    expect(f('Frist: {Angebotsfrist}')).toEqual({ ok: true, wert: 'Frist: 20.11.2026' });
    expect(formulaPlaceholder('{a} und { b }')).toEqual(['a', 'b']);
  });

  it('calculates sums, dates plus days and days between dates', () => {
    expect(f('= {lvNetto} * 1,19')).toEqual({ ok: true, wert: '57.370,50 €' });
    expect(f('= ({lvNetto} + 1000) / 2')).toEqual({ ok: true, wert: '24.605,25 €' });
    expect(f('= {Angebotsfrist} + {Zuschlagsfrist Tage}')).toEqual({
      ok: true,
      wert: '20.12.2026',
    });
    expect(f('= {ausfuehrungEnde} - {ausfuehrungBeginn}')).toEqual({ ok: true, wert: '91' });
    expect(f('= {lvPositionen} * 2')).toMatchObject({ ok: false, fehlt: ['Anzahl Positionen'] });
  });

  it('drops the whole field when one value is missing, and names it', () => {
    expect(f('{Bauvorhaben}, {Auftraggeber}')).toEqual({
      ok: false,
      fehlt: ['Auftraggeber'],
      fehler: null,
    });
  });

  it('says what it did not understand — never evaluates code', () => {
    expect(f('= {lvNetto} * ')).toMatchObject({ ok: false, fehler: 'Ausdruck endet zu früh' });
    expect(f('= {gibtsnicht} + 1')).toMatchObject({ ok: false, fehler: 'unbekannt: {gibtsnicht}' });
    expect(f('= {Angebotsfrist} * 2')).toMatchObject({
      ok: false,
      fehler: expect.stringMatching(/Datum/),
    });
    expect(f('= 1 / 0')).toMatchObject({ ok: false, fehler: 'Teilung durch 0' });
    expect(f('= alert(1)')).toMatchObject({
      ok: false,
      fehler: expect.stringMatching(/nicht verstanden/),
    });
  });

  it('works as a field source in a mask, and survives the collection file', () => {
    const fb: FormSheet = {
      id: 'm',
      name: 'Maske',
      kennung: '',
      beschreibung: '',
      herkunft: 'eigene',
      felder: [
        {
          name: 'Brutto',
          quelle: { art: 'formel', formel: '= {lvNetto} * 1,19' },
          pflicht: true,
          zuordnung: 'bestaetigt',
        },
        {
          name: 'Kopf',
          quelle: { art: 'formel', formel: '{Vergabenummer} – {Auftraggeber}' },
          pflicht: true,
          zuordnung: 'bestaetigt',
        },
      ],
    };
    const a = fill(fb, list, values);
    expect(a.zeilen[0]).toMatchObject({ stand: 'gefuellt', anzeige: '57.370,50 €' });
    expect(a.zeilen[1]).toMatchObject({ stand: 'fehlt', anzeige: '— fehlt: Auftraggeber' });
    expect(a.vollstaendig).toBe(false);
    const r = readCollection(collectionText({ ...emptyCollection(), formblaetter: [fb] }));
    expect(r.ok && r.sammlung.formblaetter[0]?.felder).toHaveLength(2);
  });
});
