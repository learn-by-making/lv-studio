import { describe, expect, it } from 'vitest';
import { defaultSettings } from './plan';
import { confirmRule, rule, setRuleValue } from './rule.js';
import { exampleDateRails, bindingPeriods, minimumPeriods } from './procedure.js';

const ALLOWED = new Set(['label', 'value', 'unit', 'source', 'citation', 'confirmed']);

describe('Regelwerte: Zahlen und Fundstellen, kein Wortlaut', () => {
  const all = [
    ...Object.values(minimumPeriods()),
    ...Object.values(minimumPeriods({ elektronisch: false })),
    ...Object.values(bindingPeriods()),
    ...Object.values(defaultSettings()).filter(
      (v): v is ReturnType<typeof rule> => typeof v === 'object' && v !== null && 'value' in v,
    ),
  ];

  it('hat kein Feld für den Wortlaut', () => {
    for (const r of all) {
      for (const k of Object.keys(r)) expect(ALLOWED.has(k)).toBe(true);
      if (r.citation)
        expect(Object.keys(r.citation).sort()).toEqual(['clause', 'edition', 'reference']);
    }
  });

  it('liefert alles vorbelegt und unbestätigt aus, mit Paragraf und Ausgabe', () => {
    for (const r of all) {
      expect(r.source).toBe('vorbelegt');
      expect(r.confirmed).toBe(false);
      if (r.value !== null) {
        expect(r.citation?.clause).toBeTruthy();
        expect(r.citation?.edition).toBeTruthy();
      }
    }
    for (const s of exampleDateRails()) {
      for (const x of s.schritte) {
        expect(x.dauer.quelle).toBe('vorbelegt');
        expect(x.dauer.bestaetigt).toBe(false);
        if (x.mindestfrist) expect(x.mindestfrist.confirmed).toBe(false);
      }
    }
  });

  it('enthält die recherchierten Zahlen', () => {
    const e = defaultSettings();
    expect(e.schwellenwertBau.value).toBe(5_404_000);
    expect(e.kontingentAnteil.value).toBe(20);
    expect(e.losgrenze.value).toBe(1_000_000);
    expect(e.landesWertgrenzen).toBeNull();
    expect(e.maxSubmissionenProWoche.value).toBeNull();
    expect(minimumPeriods().euOffenAngebot.value).toBe(30);
    expect(minimumPeriods({ elektronisch: false }).euOffenAngebot.value).toBe(35);
    expect(minimumPeriods().wartefrist134.value).toBe(10);
  });

  it('bestätigt keinen leeren Wert, und Bearbeiten hebt die Bestätigung auf', () => {
    const empty = rule('x', null, 'KT');
    expect(confirmRule(empty).confirmed).toBe(false);
    const b = confirmRule(rule('y', 10, 'KT'));
    expect(b.confirmed).toBe(true);
    const isNew = setRuleValue(b, 12);
    expect(isNew).toMatchObject({ value: 12, source: 'planer', confirmed: false });
  });
});
