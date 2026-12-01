import { describe, expect, it } from 'vitest';
import { ownInsteadOfOffice, provenanceLabel, currentProvenance } from './own.js';

describe('alte Namen der eigenen Einstellungen (vor 05.11.2026)', () => {
  it('liest „buero“ in Herkunftsfeldern als „eigene“, tief', () => {
    const old = {
      notes: [{ id: 'buero:0', origin: 'buero', title: 'Zufahrt' }],
      regeln: { a: { source: 'buero', value: 1 }, b: { source: 'planer', value: 2 } },
      hinweise: [{ herkunft: 'buero', von: 'büro' }],
      post: { quelle: 'buero' },
    };
    const updated = ownInsteadOfOffice(old);
    expect(updated.notes[0]).toEqual({ id: 'buero:0', origin: 'eigene', title: 'Zufahrt' });
    expect(updated.regeln.a.source).toBe('eigene');
    expect(updated.regeln.b.source).toBe('planer');
    expect(updated.hinweise[0]).toEqual({ herkunft: 'eigene', von: 'büro' });
    expect(updated.post.quelle).toBe('eigene');
  });

  it('benennt vorlaufBuero und bueroVergleichsregeln um; der neue Name gewinnt', () => {
    const updated = ownInsteadOfOffice({
      bauablauf: { vorlaufBuero: { l1: { tage: 3 } } },
      config: { bueroVergleichsregeln: [1], eigeneVergleichsregeln: [2] },
    }) as Record<string, Record<string, unknown>>;
    expect(updated.bauablauf).toEqual({ vorlaufEigene: { l1: { tage: 3 } } });
    expect(updated.config).toEqual({ eigeneVergleichsregeln: [2] });
  });

  it('lässt den Büronamen eines Bausteins und andere Felder stehen und gibt ohne alte Namen dasselbe Objekt zurück', () => {
    const b = { autor: 'A', buero: 'Planungsbüro Muster', stufe: 'team' };
    expect(ownInsteadOfOffice(b)).toBe(b);
    expect(currentProvenance('buero')).toBe('eigene');
    expect(currentProvenance('planer')).toBe('planer');
  });
});

describe('Etikett der Herkunft', () => {
  it('zeigt die Ebenen default · eigene · projekt, nie „vorbelegt“ oder „Büro“', () => {
    expect(['vorbelegt', 'eigene', 'planer'].map(provenanceLabel)).toEqual(['default', 'eigene', 'projekt']);
    expect(provenanceLabel('buero')).toBe('eigene');
    expect(provenanceLabel('atv')).toBe('ATV');
    expect(provenanceLabel('ki')).toBe('KI');
    expect(provenanceLabel('anders')).toBe('anders');
  });
});
