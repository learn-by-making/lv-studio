import { describe, expect, it } from 'vitest';
import { pairPositions } from './pairing.js';

const p = (oz: string, shortText: string, unit = 'm2', key?: string) => ({ oz, kurztext: shortText, einheit: unit, ...(key ? { key } : {}) });

describe('pairing two lists of positions (0048, shared since 0064)', () => {
  it('same OZ and text: paired by OZ; renumbered: paired by text and unit; rewritten: only a proposal', () => {
    const lv = [p('1.01.0010', 'Gipskartonwand 100 mm einfach beplankt'), p('1.01.0020', 'Wandanschluss gleitend'), p('1.01.0030', 'Revisionsöffnung 30 x 30 cm', 'St')];
    const file = [p('1.01.0010', 'Gipskartonwand 100 mm einfach beplankt'), p('1.01.0040', 'Wandanschluss gleitend'), p('1.01.0030', 'Bodentür', 'St')];
    const r = pairPositions(lv, file, false);
    expect(r.paare.map((x) => [x.a, x.b, x.how])).toEqual([
      [0, 0, 'oz'],
      [1, 1, 'text'],
      [2, 2, 'ozSchwach'],
    ]);
    expect(r.paare[2]?.reason).toContain('bitte prüfen');
  });

  it('a different unit is no text match, and two equally good candidates are reported, not chosen', () => {
    const r = pairPositions([p('1.1.10', 'Wandanschluss gleitend', 'm')], [p('1.1.90', 'Wandanschluss gleitend', 'm2')], false);
    expect(r.paare).toEqual([]);
    const two = pairPositions([p('1.1.10', 'Wandanschluss gleitend')], [p('1.1.80', 'Wandanschluss gleitend'), p('1.1.90', 'Wandanschluss gleitend')], false);
    expect(two.paare).toEqual([]);
    expect(two.mehrdeutig[0]).toContain('nicht zugeordnet');
  });

  it('the key wins when both sides carry one', () => {
    const r = pairPositions([p('1.1.10', 'A', 'm2', 'k1')], [p('1.9.90', 'ganz anders', 'St', 'k1')], true);
    expect(r.paare[0]?.how).toBe('key');
  });
});

describe('a side without a short text (0064)', () => {
  it('same OZ pairs by OZ; without the OZ two empty texts are never „alike“', () => {
    const r = pairPositions([p('1.1.10', 'Wandanschluss gleitend'), p('1.1.20', '')], [p('1.1.10', ''), p('1.1.90', '')], false);
    expect(r.paare).toEqual([{ a: 0, b: 0, how: 'oz', reason: 'gleiche OZ (eine Seite ohne Kurztext)' }]);
  });
});
