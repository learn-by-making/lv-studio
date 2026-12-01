import { describe, expect, it } from 'vitest';
import {
  chooseOption,
  citationOf,
  countServices,
  demoServices,
  serviceFanResult,
  generateServices,
  notesOf,
  type Service,
  serviceOf,
  servicesSummary,
  writeText,
} from './index.js';

const services = demoServices();

describe('a Nebenleistung never becomes a position', () => {
  it('is left out of the positions, whatever else is set', () => {
    // The expensive error this module exists to prevent: a Nebenleistung is
    // already inside every unit price, so tendering it separately means it is
    // paid twice.
    const result = generateServices(services);
    expect(result.proposals.map((proposal) => proposal.shortText)).not.toContain(
      'Schützen angrenzender Bauteile',
    );
    expect(result.proposals.map((proposal) => proposal.shortText)).not.toContain(
      'Beseitigen des eigenen Abfalls',
    );
  });

  it('stays out even when it is given a unit and a quantity', () => {
    // Not a convention enforced by data hygiene: there is no branch that makes
    // a position from a `neben` service, so filling in the fields cannot do it.
    const armed: Service[] = services.map((service) =>
      service.kind === 'neben' ? { ...service, unit: 'psch', quantity: 1 } : service,
    );
    const result = generateServices(armed);
    expect(result.proposals.every((proposal) => !proposal.key.includes('schutzmassnahmen'))).toBe(
      true,
    );
    expect(result.warnings.filter((warning) => warning.text.includes('Schützen'))).toEqual([]);
  });

  it('appears in the notes instead, where it belongs', () => {
    const notes = notesOf(services);
    expect(notes).toContain('in die Einheitspreise einzurechnen');
    expect(notes).toContain('Schützen angrenzender Bauteile');
    expect(notes).toContain('Beseitigen des eigenen Abfalls');
  });

  it('leaves the notes empty when there is none', () => {
    expect(notesOf(services.filter((service) => service.kind !== 'neben'))).toBe('');
  });
});

describe('the positions', () => {
  const result = generateServices(services);

  it('carries the standard and the besondere ones, in order', () => {
    expect(result.proposals.map((proposal) => proposal.shortText)).toEqual([
      'Baustelleneinrichtung',
      'Werk- und Montageplanung',
    ]);
    expect(result.proposals.map((proposal) => proposal.positionNumber)).toEqual(['0010', '0020']);
  });

  it('does not tender a service with no quantity, and says why', () => {
    // „Stundenlohnarbeiten" needs an estimate. 0 is a position nobody can bid
    // on; 1 would be a number this code invented.
    expect(result.proposals.map((proposal) => proposal.shortText)).not.toContain(
      'Stundenlohnarbeiten, Facharbeiter',
    );
    const warning = result.warnings.find((entry) => entry.kind === 'menge');
    expect(warning?.text).toContain('Stundenlohnarbeiten');
    expect(warning?.hint).toContain('geraten wird sie nicht');
  });

  it('tenders it once the planner gives the estimate', () => {
    const withHours = services.map((service) =>
      service.id === 'stundenlohn' ? { ...service, quantity: 50 } : service,
    );
    const out = generateServices(withHours);
    const daywork = out.proposals.find((proposal) => proposal.unit === 'h');
    expect(daywork?.quantity).toBe(50);
    expect(out.warnings.find((entry) => entry.kind === 'menge')).toBeUndefined();
  });

  it('leaves a switched-off service in the library and out of the LV', () => {
    expect(result.proposals.map((proposal) => proposal.shortText)).not.toContain(
      'Winterbaumaßnahmen',
    );
    expect(serviceOf(services, 'winterbau')).toBeDefined();
  });

  it('prices nothing and pretends to no breakdown', () => {
    // These follow from the project, not from a measurement. An empty
    // contribution list with a formula that says so beats a fabricated row.
    for (const proposal of result.proposals) {
      expect(proposal.unitPrice).toBe(null);
      expect(proposal.contributions).toEqual([]);
      expect(proposal.formula).toContain('nach Angabe des Planers');
    }
  });

  it('refuses a position with no unit', () => {
    const noUnit = services.map((service) =>
      service.id === 'werkplanung' ? { ...service, unit: '' } : service,
    );
    const out = generateServices(noUnit);
    expect(out.proposals.map((proposal) => proposal.shortText)).not.toContain(
      'Werk- und Montageplanung',
    );
    expect(out.warnings.find((entry) => entry.kind === 'einheit')?.text).toContain('Werk');
  });

  it('starts where the measured positions left off', () => {
    const out = generateServices(services, { startAt: 500, titleKey: '09' });
    expect(out.proposals[0]?.positionNumber).toBe('0500');
    expect(out.titles[0]?.key).toBe('09');
  });
});

describe('options', () => {
  it('replaces the text and may change the unit', () => {
    const service = serviceOf(services, 'baustelleneinrichtung') as Service;
    const split = chooseOption(service, 'getrennt');
    expect(split.chosen).toBe('getrennt');
    expect(split.text).toContain('gesondert ausgeschrieben');
  });

  it('clears the option when the planner writes their own text', () => {
    // Otherwise the screen would label a text „Pauschal" that is no longer the
    // pauschal one, and the planner would be reading a label that lies.
    const service = serviceOf(services, 'baustelleneinrichtung') as Service;
    const own = writeText(service, 'Eigener Text.');
    expect(own.chosen).toBe('');
    expect(own.text).toBe('Eigener Text.');
  });

  it('clears the option for an unknown key rather than silently keeping one', () => {
    const service = serviceOf(services, 'baustelleneinrichtung') as Service;
    expect(chooseOption(service, 'gibtesnicht').chosen).toBe('');
  });
});

describe('citations', () => {
  it('ships every entry without one', () => {
    // Which services an ATV lists under 4.1 and which under 4.2 differs per
    // trade. A list that looks complete and is not gets trusted.
    expect(services.every((service) => service.reference === '')).toBe(true);
    expect(services.every((service) => citationOf(service) === '')).toBe(true);
  });

  it('shows one once somebody enters it, and puts it in the notes', () => {
    const cited = services.map((service) =>
      service.id === 'entsorgung'
        ? { ...service, reference: 'DIN 18299', clause: 'Abschnitt 4.1.11', edition: '2019-09' }
        : service,
    );
    expect(citationOf(cited[4] as Service)).toBe('DIN 18299, Abschnitt 4.1.11, 2019-09');
    expect(notesOf(cited)).toContain('(DIN 18299, Abschnitt 4.1.11, 2019-09)');
  });
});

describe('counting', () => {
  it('separates what becomes a position from what does not', () => {
    expect(countServices(services)).toEqual({
      neben: 2,
      besonders: 1,
      standard: 2,
      withoutQuantity: 1,
    });
  });

  it('says it in one sentence', () => {
    expect(servicesSummary(services)).toBe(
      '3 Position(en) · 2 Nebenleistung(en) in den Vorbemerkungen · 1 ohne Menge',
    );
    expect(servicesSummary([])).toBe('Noch keine Leistungen im Katalog.');
  });
});

describe('positions and notes together', () => {
  it('cannot be taken apart', () => {
    // Generating the positions and forgetting the notes would leave the
    // Nebenleistungen nowhere, and a bidder who never reads what the unit
    // prices are meant to cover prices a risk premium instead.
    const both = serviceFanResult(services);
    expect(both.positions.proposals).toHaveLength(2);
    expect(both.notes).toContain('Nebenleistungen');
  });
});
