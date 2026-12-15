import { describe, expect, it } from 'vitest';
import { longTextOf } from './position.js';
import type { Position } from './schema.js';
import {
  hasTextRefs,
  missingTextRefs,
  resolveTextRefs,
  TEXT_REF_MISSING,
  textForEditing,
  textFromEditing,
  textRefKeys,
  textRefParts,
  textRefToken,
  withResolvedTextRefs,
} from './text-ref.js';

function pos(key: string, oz: string, longText = '', extra: Partial<Position> = {}): Position {
  return {
    key,
    oz,
    title: oz.slice(0, oz.lastIndexOf('.')),
    unit: 'm²',
    source: { shortText: `Kurztext ${key}`, longText, quantity: 10 },
    unitPrice: null,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    ...extra,
  };
}

const ref = (key: string) => `Ausführung wie Pos. ${textRefToken(key)}, jedoch in Eiche (fiktiv).`;

describe('the reference in a position text (NE11.1)', () => {
  it('stores the key, never the OZ, and reads it back whatever characters the key has', () => {
    const key = 'list2lv:wf-1/b3:<Breite=0,885>}{';
    const text = ref(key);
    expect(text).not.toContain('1.01.0010');
    expect(textRefKeys(text)).toEqual([key]);
    expect(hasTextRefs(text)).toBe(true);
    expect(hasTextRefs('Ausführung wie Pos. 1.01.0010')).toBe(false);
  });

  it('resolves to the OZ the target has now, after a move or a renumbering', () => {
    const target = pos('t', '1.01.0010');
    const referring = pos('r', '1.01.0020', ref('t'));
    expect(resolveTextRefs(longTextOf(referring), [target, referring])).toBe('Ausführung wie Pos. 1.01.0010, jedoch in Eiche (fiktiv).');
    const moved = { ...target, oz: '2.03.0040', title: '2.03' };
    expect(resolveTextRefs(longTextOf(referring), [moved, referring])).toBe('Ausführung wie Pos. 2.03.0040, jedoch in Eiche (fiktiv).');
  });

  it('a deleted or vanished target is said in words and listed, never dropped', () => {
    const target = pos('t', '1.01.0010', '', { flags: { isRemoved: true }, deleted: { at: '2026-12-10T10:00:00.000Z' } });
    const referring = pos('r', '1.01.0020', ref('t'));
    const text = resolveTextRefs(longTextOf(referring), [target, referring]);
    expect(text).toBe(`Ausführung wie Pos. [${TEXT_REF_MISSING}], jedoch in Eiche (fiktiv).`);
    expect(missingTextRefs([target, referring])).toEqual([{ position: referring, key: 't', ozBefore: '1.01.0010' }]);
    expect(missingTextRefs([referring])).toEqual([{ position: referring, key: 't', ozBefore: null }]);
    // A removed position's own references are no longer the LV's.
    expect(missingTextRefs([{ ...referring, flags: { isRemoved: true } }])).toEqual([]);
  });

  it('resolves the source, the manual value and a conflict for a writer that reads longTextOf', () => {
    const target = pos('t', '3.0010');
    const date = '2026-12-10T10:00:00.000Z';
    const referring = pos('r', '3.0020', 'Quelle', {
      overrides: { longText: { value: ref('t'), original: 'Quelle', date, reason: 'fiktiv' } },
      conflicts: { longText: { source: 'Neu', manual: ref('t') } },
    });
    const plain = pos('p', '3.0030', 'ohne Verweis');
    const [, r, p] = withResolvedTextRefs([target, referring, plain]);
    expect(longTextOf(r as Position)).toBe('Ausführung wie Pos. 3.0010, jedoch in Eiche (fiktiv).');
    expect(r?.conflicts.longText?.manual).toBe('Ausführung wie Pos. 3.0010, jedoch in Eiche (fiktiv).');
    expect(p).toBe(plain);
  });

  it('gives the parts of a text for a view that shows the reference as what it is', () => {
    const target = pos('t', '1.0010');
    expect(textRefParts(ref('t'), [target])).toEqual([
      { text: 'Ausführung wie Pos. ' },
      { ref: 't', oz: '1.0010' },
      { text: ', jedoch in Eiche (fiktiv).' },
    ]);
    expect(textRefParts(ref('x'), [target])[1]).toEqual({ ref: 'x', oz: null });
  });

  it('a plain editor shows a mark with the OZ and gives the link back; a changed mark is plain text', () => {
    const all = [pos('t', '1.0010'), pos('u', '1.0020')];
    const stored = `${ref('t')} Siehe auch ${textRefToken('u')}.`;
    const shown = textForEditing(stored, all);
    expect(shown).toBe('Ausführung wie Pos. ⟦1.0010⟧, jedoch in Eiche (fiktiv). Siehe auch ⟦1.0020⟧.');
    expect(textFromEditing(shown, stored, all)).toBe(stored);
    const edited = shown.replace('in Eiche', 'in Buche').replace('⟦1.0020⟧', '⟦1.0030⟧');
    expect(textFromEditing(edited, stored, all)).toBe(
      `Ausführung wie Pos. ${textRefToken('t')}, jedoch in Buche (fiktiv). Siehe auch ⟦1.0030⟧.`,
    );
    expect(textFromEditing('ohne Marke', stored, all)).toBe('ohne Marke');
  });
});
