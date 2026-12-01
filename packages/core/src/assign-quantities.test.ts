import type { Contribution } from '@lv-studio/lv-model';
import type { PositionProposal } from '@lv-studio/module-api';
import { describe, expect, it } from 'vitest';
import { assignQuantities } from './assign-quantities.js';
import { positionFromProposal } from './merge.js';

const row = { subjectKind: 'raum', roomId: '1.01', roomName: 'Büro', storey: 'EG', floorArea: 20 } as unknown as Contribution;

function proposal(key: string, over: Partial<PositionProposal> = {}): PositionProposal {
  return {
    key,
    titleKey: '01',
    titleName: 'Bodenbelag',
    positionNumber: '0010',
    unit: 'm2',
    shortText: `Text ${key}`,
    longText: '',
    quantity: 0,
    unitPrice: null,
    contributions: [],
    skipped: [],
    formula: '',
    ...over,
  };
}

/** A Positionsliste: positions without quantities, as the Positionen workflow hands them on. */
function list(...keys: string[]) {
  return {
    titles: [{ key: '01', name: 'Bodenbelag' }],
    positions: keys.map((k, i) => positionFromProposal(proposal(k, { positionNumber: String(10 * (i + 1)).padStart(4, '0'), mengeFehlt: true }), { moduleKey: 'liste' })),
  };
}

describe('assignQuantities (MZU)', () => {
  it('lays a quantity on the position with the same key, with rooms and calculation path', () => {
    const r = assignQuantities(list('belag'), [proposal('belag', { quantity: 42.5, contributions: [row], formula: 'Bodenfläche' })]);
    const p = r.positions[0];
    expect(p?.source.quantity).toBe(42.5);
    expect(p?.quantityMissing).toBeUndefined();
    expect(p?.contributions).toEqual([row]);
    expect(p?.formula).toBe('Bodenfläche');
    expect(r.assigned).toBe(1);
    expect(r.findings).toEqual([]);
  });

  it('follows an explicit assignment, never a similar text', () => {
    const r = assignQuantities(list('belag', 'sockel'), [proposal('flaechen:boden', { quantity: 10, shortText: 'Text belag' })], { belag: 'flaechen:boden' });
    expect(r.positions[0]?.source.quantity).toBe(10);
    // „sockel“ has no partner; the similar text of the other one does not count.
    expect(r.positions[1]?.quantityMissing).toBe(true);
    expect(r.findings.map((f) => f.kind)).toEqual(['menge-fehlt']);
  });

  it('keeps a list position without quantity as „Menge fehlt“ and reports it', () => {
    const r = assignQuantities(list('belag'), []);
    expect(r.positions[0]?.quantityMissing).toBe(true);
    expect(r.positions[0]?.source.quantity).toBe(0);
    expect(r.findings[0]).toMatchObject({ kind: 'menge-fehlt', at: { positionKey: 'belag' } });
    expect(r.findings[0]?.evidence.length).toBeGreaterThan(0);
  });

  it('reports a quantity without position as a finding with its numbers, never appended', () => {
    const r = assignQuantities(list('belag'), [proposal('belag', { quantity: 1 }), proposal('extra', { quantity: 7.25, unit: 'm', formula: 'Umfang' })]);
    expect(r.positions).toHaveLength(1);
    const f = r.findings.find((x) => x.kind === 'menge-ohne-position');
    expect(f?.evidence).toEqual([
      { label: 'Schlüssel', value: 'extra' },
      { label: 'Menge', value: '7,25' },
      { label: 'Einheit', value: 'm' },
      { label: 'Rechenweg', value: 'Umfang' },
    ]);
  });

  it('does not take a quantity in another unit', () => {
    const r = assignQuantities(list('belag'), [proposal('belag', { quantity: 12, unit: 'm' })]);
    expect(r.positions[0]?.quantityMissing).toBe(true);
    expect(r.findings.map((f) => f.kind)).toEqual(['einheit-passt-nicht']);
    expect(r.assigned).toBe(0);
  });

  it('says when one quantity is assigned twice', () => {
    const r = assignQuantities(list('a', 'b'), [proposal('x', { quantity: 3 })], { a: 'x', b: 'x' });
    expect(r.assigned).toBe(2);
    expect(r.findings.map((f) => f.kind)).toEqual(['doppelt-zugeordnet']);
  });

  it('takes the sum of several calculated quantities, with every part’s rooms and path', () => {
    const lino = proposal('flaechen:linoleum', { quantity: 468, shortText: 'Linoleum', contributions: [row], formula: 'Bodenfläche' });
    const carpet = proposal('flaechen:carpet', { quantity: 657.5, shortText: 'Teppich', contributions: [row, row], formula: 'Bodenfläche' });
    const r = assignQuantities(list('grund', 'spachtel', 'lino'), [lino, carpet], {
      grund: ['flaechen:linoleum', 'flaechen:carpet'],
      spachtel: ['flaechen:linoleum', 'flaechen:carpet'],
      lino: 'flaechen:linoleum',
    });
    expect(r.positions.map((p) => p.source.quantity)).toEqual([1125.5, 1125.5, 468]);
    expect(r.positions[0]?.contributions).toHaveLength(3);
    expect(r.positions[0]?.formula).toBe('Summe aus 2 gerechneten Mengen: Linoleum 468 m2 (Bodenfläche) + Teppich 657,5 m2 (Bodenfläche) = 1125,5 m2');
    expect(r.assigned).toBe(3);
    // A sum is composed on purpose: no „doppelt“, and its parts are no quantity without position.
    expect(r.findings).toEqual([]);
  });

  it('adds nothing when a part of a sum is missing or in another unit', () => {
    const r = assignQuantities(list('grund', 'sockel'), [proposal('a', { quantity: 2 }), proposal('b', { quantity: 3, unit: 'm' })], { grund: ['a', 'x'], sockel: ['a', 'b'] });
    expect(r.positions.map((p) => p.quantityMissing)).toEqual([true, true]);
    expect(r.findings.map((f) => f.text)).toEqual([
      expect.stringContaining('x nicht angekommen'),
      expect.stringContaining('b in m, nicht in m2'),
    ]);
  });

  it('keeps an open position open, with the planner’s reason in the path and the finding', () => {
    const r = assignQuantities(list('stunden'), [], {}, { stunden: 'Stunden setzt der Planer.' });
    expect(r.positions[0]?.quantityMissing).toBe(true);
    expect(r.positions[0]?.formula).toBe('Menge offen: Stunden setzt der Planer.');
    expect(r.findings[0]).toMatchObject({ kind: 'menge-fehlt', role: 'fehlt', missing: 'menge', text: expect.stringContaining('Menge offen — Stunden setzt der Planer.') });
    expect(r.findings[0]?.evidence).toContainEqual({ label: 'Grund', value: 'Stunden setzt der Planer.' });
  });

  it('leaves a manual quantity of the planner as it is', () => {
    const l = list('belag');
    const manual = { ...l, positions: l.positions.map((p) => ({ ...p, overrides: { quantity: { value: 5, original: 0, reason: 'Aufmaß', date: '2026-11-08T08:00:00.000Z' } } })) } as typeof l;
    const r = assignQuantities(manual, [proposal('belag', { quantity: 9 })]);
    expect(r.positions[0]?.overrides.quantity).toMatchObject({ value: 5 });
    expect(r.positions[0]?.source.quantity).toBe(9);
  });
});
