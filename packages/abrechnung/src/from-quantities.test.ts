import { describe, expect, it } from 'vitest';
import { calculate } from './measurement.js';
import { measurementFromQuantities, sharedWidths, ozWidths } from './from-quantities.js';
import { readDa11, writeDa11 } from './da11.js';

describe('Aufmaß aus Mengen des PDF-Werkzeugs (DA11)', () => {
  const entries = [
    { id: 'm1', oz: '1.05.0020', wert: 46.8, raum: '0.21', text: 'Fläche aus 4 Eckpunkten, Maßstab 1:50' },
    { id: 'm2', oz: '1.05.0020', wert: 49.4, raum: '0.41', text: 'Fläche aus 4 Eckpunkten, Maßstab 1:50' },
    { id: 'm3', oz: '', wert: 12, raum: '0.22', text: '' },
    { id: 'm4', oz: '1.05.0020', wert: null, raum: '0.31', text: '' },
  ];

  it('nimmt nur Mengen mit OZ und Wert, nennt die übrigen, und rechnet die Positionssumme', () => {
    const { aufmass: measurement, ausgelassen: omitted } = measurementFromQuantities('Markups Grundriss EG', 'Grundriss.pdf', entries);
    expect(measurement.ansaetze.map((a) => [a.oz, a.erlaeuterung, a.ausdruck])).toEqual([
      ['1.05.0020', '0.21', '46,8'],
      ['1.05.0020', '0.41', '49,4'],
    ]);
    expect(omitted).toEqual(['m3: keine OZ zugeordnet', 'm4: ohne Menge (nicht kalibriert)']);
    expect(calculate(measurement).summen.find((s) => s.oz === '1.05.0020')?.summe).toBeCloseTo(96.2, 6);
  });

  it('schreibt DA11 über den vorhandenen Schreiber und liest es wieder: dieselben Ansätze, derselbe Wert', () => {
    const { aufmass: measurement } = measurementFromQuantities('Markups Grundriss EG', 'Grundriss.pdf', entries);
    const widths = ozWidths('1.05.0020');
    if (!widths) throw new Error('OZ');
    const { text } = writeDa11(measurement, widths);
    const back = readDa11(text, 'markups.d11');
    const readResult = back.aufmasse[0];
    if (!readResult) throw new Error(back.meldungen?.join(' ') ?? 'kein Aufmaß gelesen');
    // the existing DA11 reader gives the OZ without leading zeros of the levels (1.5.0020)
    const sumValue = calculate(readResult).summen.find((s) => s.oz === '1.5.0020')?.summe;
    expect(sumValue).toBeCloseTo(96.2, 6);
  });

  it('eine OZ in anderer Form wird nicht in die Maske gezwungen', () => {
    expect(ozWidths('01.0010')).toBeNull();
    expect(ozWidths('1.05.0020')).toEqual({ lot: 1, title: 2, position: 4 });
  });
});

describe('gemeinsameBreiten', () => {
  it('nimmt je Ebene die größte Breite; kürzere OZ werden mit Nullen aufgefüllt', () => {
    expect(sharedWidths(['1.05.0020', '1.5.20'])).toEqual({ ok: true, breiten: { lot: 1, title: 2, position: 4 } });
  });
  it('nennt die erste OZ, die nicht passt: andere Form oder mehr als neun Stellen', () => {
    expect(sharedWidths(['1.05.0020', '01.0010'])).toEqual({ ok: false, oz: '01.0010' });
    expect(sharedWidths(['1.05.0020', '12.345.67890'])).toEqual({ ok: false, oz: '12.345.67890' });
    expect(sharedWidths([])).toEqual({ ok: false, oz: '' });
  });
});
