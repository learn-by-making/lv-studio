import { longTextOf, type Position, textRefToken } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { differenceText, findReferences, referenceDefaults, referenceFindings, referenceSettingsOf, referenceWords } from './references.js';
import { wordDiff } from './text.js';

/** NE11.3 · Bezugspositionen finden: deterministic, proposes only, by the rules of FD 4.4.4. Fictional data. */
function pos(key: string, oz: string, longText: string, extra: Partial<Position> = {}): Position {
  return {
    key,
    oz,
    title: oz.slice(0, oz.lastIndexOf('.')),
    unit: 'm',
    source: { shortText: `Sockelleiste ${key}`, longText, quantity: 10 },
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

const BUCHE = 'Sockelleiste aus Buche massiv, 60 x 16 mm, geschliffen, mit Montagekleber auf die Wand geklebt, Stöße auf Gehrung.';
const EICHE = 'Sockelleiste aus Eiche massiv, 60 x 16 mm, geschliffen, mit Montagekleber auf die Wand geklebt, Stöße auf Gehrung.';
const FLIESE = 'Bodenfliese Feinsteinzeug 30 x 60 cm im Dünnbett verlegt, Fugen grau, Rutschhemmung R10 (fiktiv).';

describe('findReferences (NE11.3)', () => {
  it('proposes the later position to refer to the earlier one, naming both and what differs', () => {
    const lv = { lvBlock: 'wf-1/lv', positions: [pos('b', '1.01.0010', BUCHE), pos('e', '1.01.0020', EICHE), pos('f', '1.01.0030', FLIESE)] };
    const [r, ...rest] = findReferences(lv);
    expect(rest).toEqual([]);
    expect(r).toMatchObject({ key: 'e', oz: '1.01.0020', targetKey: 'b', targetOz: '1.01.0010', lvBlock: 'wf-1/lv', difference: 'Eiche statt Buche' });
    expect(r?.similarity).toBeGreaterThanOrEqual(90);
    const [f] = referenceFindings(findReferences(lv));
    expect(f?.severity).toBe('hinweis');
    expect(f?.text).toBe('1.01.0020 Sockelleiste e: könnte auf 1.01.0010 Sockelleiste b verweisen, jedoch Eiche statt Buche');
    expect(f?.evidence.map((e) => e.label)).toEqual(['Bezugsposition', 'Gemeinsam', 'Jedoch']);
  });

  it('is deterministic and never changes a position', () => {
    const positions = [pos('b', '1.01.0010', BUCHE), pos('e', '1.01.0020', EICHE)];
    const copy = structuredClone(positions);
    expect(findReferences({ lvBlock: null, positions })).toEqual(findReferences({ lvBlock: null, positions }));
    expect(positions).toEqual(copy);
  });

  it('follows FD 4.4.4: same unit, the target before, no reference to a reference', () => {
    // Another unit: no proposal.
    expect(findReferences({ lvBlock: null, positions: [pos('b', '1.01.0010', BUCHE), pos('e', '1.01.0020', EICHE, { unit: 'St' })] })).toEqual([]);
    // Three alike: the second and the third both refer to the first, never to the second.
    const ahorn = EICHE.replace('Eiche', 'Ahorn');
    const three = findReferences({ lvBlock: null, positions: [pos('b', '1.01.0010', BUCHE), pos('e', '1.01.0020', EICHE), pos('a', '1.01.0030', ahorn)] });
    expect(three.map((r) => `${r.key}→${r.targetKey}`)).toEqual(['e→b', 'a→b']);
    // A position whose text already refers is neither proposed nor referred to.
    const done = pos('e', '1.01.0020', `Ausführung wie Pos. ${textRefToken('b')}, jedoch Eiche.`);
    expect(findReferences({ lvBlock: null, positions: [pos('b', '1.01.0010', BUCHE), done] })).toEqual([]);
  });

  it('the settings: scope, how alike, how long; out-of-range values take the default', () => {
    const apart = [pos('b', '1.01.0010', BUCHE), pos('e', '1.02.0010', EICHE)];
    expect(findReferences({ lvBlock: null, positions: apart })).toEqual([]);
    expect(findReferences({ lvBlock: null, positions: apart }, { ...referenceDefaults(), scope: 'lv' })).toHaveLength(1);
    const alike = [pos('b', '1.01.0010', BUCHE), pos('e', '1.01.0020', EICHE)];
    expect(findReferences({ lvBlock: null, positions: alike }, { ...referenceDefaults(), minSimilarity: 99 })).toEqual([]);
    expect(findReferences({ lvBlock: null, positions: alike }, { ...referenceDefaults(), minLength: 500 })).toEqual([]);
    expect(referenceSettingsOf({ scope: 'x', minSimilarity: 0, minLength: -1 })).toEqual(referenceDefaults());
    expect(referenceSettingsOf({ scope: 'lv', minSimilarity: '80', minLength: 20 })).toEqual({ scope: 'lv', minSimilarity: 80, minLength: 20 });
  });

  it('leaves out removed positions, texts and equal long texts', () => {
    const positions = [
      pos('b', '1.01.0010', BUCHE),
      pos('e', '1.01.0020', EICHE, { flags: { isRemoved: true } }),
      pos('t', '1.01.0030', EICHE, { kind: 'text' }),
      pos('s', '1.01.0040', BUCHE),
    ];
    expect(findReferences({ lvBlock: null, positions })).toEqual([]);
    expect(longTextOf(positions[0] as Position)).toBe(BUCHE);
  });

  it('says the difference in words', () => {
    const words = (a: string, b: string) => differenceText(wordDiff(referenceWords(a), referenceWords(b)));
    expect(words('Leiste Buche, geschliffen.', 'Leiste Eiche, geschliffen, geölt.')).toBe('Eiche statt Buche, geölt');
    expect(words('Tür Holz, Breite 1,01 m (fiktiv).', 'Tür Holz, Breite 1,51 m (fiktiv).')).toBe('1,51 statt 1,01');
    expect(differenceText(wordDiff('Leiste aus Buche geschliffen', 'Leiste aus Buche'))).toBe('ohne geschliffen');
  });
});
