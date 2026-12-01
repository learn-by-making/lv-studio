import { describe, expect, it } from 'vitest';
import { billingInsteadOfBau } from './billing-field.js';

describe('the Abrechnung field is called `abrechnung` (gbn/17, 0058 Nr. 4)', () => {
  it('renames `arbeitsstand.bau`, nothing else', () => {
    const old = { name: 'P', arbeitsstand: { workflow: { blocks: [] }, bau: { aufmasse: [1] }, auftrag: { a: 1 } } };
    expect(billingInsteadOfBau(old)).toEqual({
      name: 'P',
      arbeitsstand: { workflow: { blocks: [] }, abrechnung: { aufmasse: [1] }, auftrag: { a: 1 } },
    });
  });

  it('leaves a project without the old field as it is, the same object', () => {
    const updated = { arbeitsstand: { abrechnung: { aufmasse: [] } } };
    expect(billingInsteadOfBau(updated)).toBe(updated);
    expect(billingInsteadOfBau(undefined)).toBeUndefined();
    const without = { arbeitsstand: {} };
    expect(billingInsteadOfBau(without)).toBe(without);
  });

  it('a file with both names keeps the new one', () => {
    expect(billingInsteadOfBau({ arbeitsstand: { bau: { x: 'alt' }, abrechnung: { x: 'neu' } } })).toEqual({
      arbeitsstand: { abrechnung: { x: 'neu' } },
    });
  });
});
