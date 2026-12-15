/**
 * NF8a: the switch „Hinweise“ and the hints hidden one by one, as this browser keeps them. The old switch
 * „Erklärungen zu den Bausteinen“ is read while the new one was never set, so nobody's choice is lost.
 */
import { describe, expect, it } from 'vitest';
import {
  HINTS_HIDDEN_KEY,
  HINTS_KEY,
  type HintStorage,
  hintShows,
  isHintId,
  OLD_EXPLANATIONS_KEY,
  readHiddenHints,
  readHintsOn,
  withHidden,
  writeHiddenHints,
  writeHintsOn,
} from './hints-model.js';

function memory(start: Record<string, string> = {}): HintStorage & { all: Record<string, string> } {
  const all = { ...start };
  return {
    all,
    getItem: (k) => all[k] ?? null,
    setItem: (k, v) => {
      all[k] = v;
    },
  };
}

const blocked: HintStorage = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
};

describe('the switch „Hinweise“', () => {
  it('is on at the first start and where storage is blocked or missing', () => {
    expect(readHintsOn(memory())).toBe(true);
    expect(readHintsOn(blocked)).toBe(true);
    expect(readHintsOn(null)).toBe(true);
  });

  it('keeps the old choice of „Erklärungen zu den Bausteinen“ until the new switch is set', () => {
    expect(readHintsOn(memory({ [OLD_EXPLANATIONS_KEY]: 'folded' }))).toBe(false);
    expect(readHintsOn(memory({ [OLD_EXPLANATIONS_KEY]: 'open' }))).toBe(true);
    // Once set, the new switch wins over the old one.
    expect(readHintsOn(memory({ [OLD_EXPLANATIONS_KEY]: 'folded', [HINTS_KEY]: 'an' }))).toBe(true);
    expect(readHintsOn(memory({ [OLD_EXPLANATIONS_KEY]: 'open', [HINTS_KEY]: 'aus' }))).toBe(false);
  });

  it('is remembered as „an“ or „aus“; blocked storage is no failure', () => {
    const m = memory();
    writeHintsOn(m, false);
    expect(m.all[HINTS_KEY]).toBe('aus');
    expect(readHintsOn(m)).toBe(false);
    writeHintsOn(m, true);
    expect(m.all[HINTS_KEY]).toBe('an');
    expect(() => writeHintsOn(blocked, false)).not.toThrow();
  });
});

describe('hints hidden one by one', () => {
  it('a hint has a stable id, never a text', () => {
    expect(isHintId('ablage.ordner-browser')).toBe(true);
    expect(isHintId('liste-format')).toBe(true);
    expect(isHintId('Dieser Browser kann …')).toBe(false);
    expect(isHintId('')).toBe(false);
    expect(isHintId('a..b')).toBe(false);
  });

  it('are kept as a list of ids; anything unreadable is no id', () => {
    const m = memory();
    expect(readHiddenHints(m)).toEqual([]);
    writeHiddenHints(m, withHidden(withHidden([], 'a.b'), 'a.b'));
    expect(m.all[HINTS_HIDDEN_KEY]).toBe('["a.b"]');
    expect(readHiddenHints(m)).toEqual(['a.b']);
    expect(readHiddenHints(memory({ [HINTS_HIDDEN_KEY]: 'kein JSON' }))).toEqual([]);
    expect(readHiddenHints(memory({ [HINTS_HIDDEN_KEY]: '{"a":1}' }))).toEqual([]);
    expect(readHiddenHints(memory({ [HINTS_HIDDEN_KEY]: '["ok", 3, "Ein Satz", "ok"]' }))).toEqual(['ok']);
    expect(readHiddenHints(blocked)).toEqual([]);
  });

  it('a hint shows only while hints are on and it is not hidden', () => {
    expect(hintShows(true, [], 'x')).toBe(true);
    expect(hintShows(false, [], 'x')).toBe(false);
    expect(hintShows(true, ['x'], 'x')).toBe(false);
    expect(hintShows(true, ['x'], 'y')).toBe(true);
    expect(hintShows(true, [], 'Kein Id')).toBe(false);
  });
});
