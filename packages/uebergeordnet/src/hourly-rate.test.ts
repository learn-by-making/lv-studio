import { describe, expect, it } from 'vitest';
import {
  proposeSiteSetup,
  constructionTimePerTrade,
  facadesFromList,
  proposeScaffolding,
  defaultWageRows,
  defaultPlanning,
  proposeHourlyRate,
  merge,
} from './index.js';
import { demoProcesses, KRANHAFEN_BZP } from './test-helpers.js';

describe('Planungs- und Stundenlohnleistungen', () => {
  it('the standard Qualifikationen come with empty hours: Menge fehlt, no price', () => {
    const r = proposeHourlyRate({ gewerk: 'Trockenbau', lohn: defaultWageRows() });
    expect(r.proposals.map((p) => p.shortText)).toEqual([
      'Stundenlohnarbeiten Facharbeiter',
      'Stundenlohnarbeiten Helfer',
      'Stundenlohnarbeiten Polier',
    ]);
    expect(r.proposals.every((p) => p.mengeFehlt && p.unit === 'h' && p.unitPrice === null)).toBe(
      true,
    );
    expect(r.fehlend).toHaveLength(3);
  });

  it('hours, Zulagen, material at cost and Werk-/Montageplanung as proposals', () => {
    const r = proposeHourlyRate({
      gewerk: 'Trockenbau',
      lohn: [
        { qualifikation: 'Facharbeiter', stunden: 40 },
        { qualifikation: 'Helfer', stunden: 20, preis: 48.5 },
        { qualifikation: 'Polier', stunden: 5 },
      ],
      zulagen: [{ bezeichnung: 'Nachtarbeit', einheit: 'h', menge: 8 }],
      material: {
        zuschlag: { label: 'Zuschlag', value: 10, unit: '%', source: 'planer', confirmed: false },
      },
      planung: defaultPlanning(),
    });
    expect(r.proposals.map((p) => [p.shortText, p.unit, p.quantity, p.unitPrice])).toEqual([
      ['Stundenlohnarbeiten Facharbeiter', 'h', 40, null],
      ['Stundenlohnarbeiten Helfer', 'h', 20, 48.5],
      ['Stundenlohnarbeiten Polier', 'h', 5, null],
      ['Zulage Nachtarbeit', 'h', 8, null],
      ['Material nach Nachweis zum Einstandspreis', 'psch', 1, null],
      ['Werkplanung', 'psch', 1, null],
      ['Montageplanung', 'psch', 1, null],
    ]);
    expect(r.proposals[4]?.longText).toContain(
      'Zuschlag auf den Einstandspreis: 10 % (vom Planer zu bestätigen)',
    );
    expect(r.fehlend).toEqual([]);
    expect(r.proposals.every((p) => p.titleKey === '00')).toBe(true);
  });

  it('material without a Zuschlag drops the line and says so', () => {
    const r = proposeHourlyRate({ gewerk: 'Maler', material: {} });
    expect(r.proposals[0]?.longText).toBe('[Text vom Büro]');
    expect(r.warnings[0]?.kind).toBe('stundenlohn-zeile-weggelassen');
  });

  it('the same Qualifikation twice is refused, not merged', () => {
    expect(() =>
      proposeHourlyRate({
        gewerk: 'Maler',
        lohn: [
          { qualifikation: 'Helfer', stunden: 1 },
          { qualifikation: 'Helfer', stunden: 2 },
        ],
      }),
    ).toThrow(/Doppelte Angabe/);
  });
});

describe('One title per Gewerk', () => {
  it('Kranhafen Fassade: BE + Gerüst + Stundenlohn merged into title 00, renumbered', () => {
    const facade = constructionTimePerTrade(demoProcesses(KRANHAFEN_BZP), ['Fassade']).bauzeiten[0] ?? null;
    const siteSetup = proposeSiteSetup({ gewerk: 'Fassade', bauzeit: facade });
    const scaffolding = proposeScaffolding({
      gewerk: 'Fassade',
      fassaden: facadesFromList([{ fassade: 'Nord', laenge: 48, hoehe: 18.5 }]),
      bauzeit: facade,
    });
    const sl = proposeHourlyRate({ gewerk: 'Fassade', lohn: defaultWageRows() });
    const r = merge('Fassade', [siteSetup, scaffolding, sl]);
    expect(r.titles).toEqual([{ key: '00', name: 'Übergeordnete Positionen' }]);
    expect(r.proposals).toHaveLength(siteSetup.proposals.length + scaffolding.proposals.length + 3);
    expect(r.proposals.map((p) => p.positionNumber).slice(0, 3)).toEqual(['0010', '0020', '0030']);
    expect(new Set(r.proposals.map((p) => p.positionNumber)).size).toBe(r.proposals.length);
    expect(r.fehlend.length).toBe(siteSetup.fehlend.length + scaffolding.fehlend.length + sl.fehlend.length);
  });

  it('refuses to mix another Gewerk into the title', () => {
    const a = proposeSiteSetup({ gewerk: 'Fassade' });
    const b = proposeSiteSetup({ gewerk: 'Fenster' });
    expect(() => merge('Fassade', [a, b])).toThrow(/anderer Gewerke/);
  });
});
