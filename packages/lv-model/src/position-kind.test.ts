import { describe, expect, it } from 'vitest';
import {
  kindOf,
  hasQuantityAndPrice,
  isTextElement,
  DEFAULT_SUM_RULE,
  sumShareOf,
  sumRuleFrom,
  countsInSum,
} from './kind-basis.js';
import {
  quantityMissing,
  quantityOrNull,
  quantityText,
  netTotal,
  arithmeticAmount,
  sumWithGaps,
  totalOf,
} from './position.js';
import {
  kindSetByPlanner,
  executionLikeText,
  POSITION_KIND_LABEL,
  POSITION_KIND_WORD,
  positionKindWord,
  specialKindsByKind,
  specialKindsText,
  sumBreakdown,
  referencesTo,
  referenceLines,
  addOnTargetText,
} from './position-kind.js';
import { type Position, positionKinds } from './schema.js';

/** Positionsarten as an AVA knows them (decision 0047, gbn/11). */

function pos(key: string, oz: string, extra: Partial<Position> = {}): Position {
  return {
    key,
    oz,
    title: oz.split('.')[0] as string,
    unit: 'm²',
    source: { shortText: `Text ${key}`, longText: '', quantity: 10 },
    unitPrice: 5,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    manual: true,
    ...extra,
  };
}

const noQuantity = (key: string, oz: string, kind: Position['kind']): Position =>
  pos(key, oz, {
    kind,
    unit: '',
    unitPrice: null,
    source: { shortText: key, longText: '', quantity: 0 },
  });

describe('Positionsart: which kinds have quantity and price', () => {
  it('reads an absent kind as Grundposition', () => {
    expect(kindOf(pos('a', '01.0010'))).toBe('normal');
  });

  it('splits the kinds into positions with quantity and price, the AB, and text elements', () => {
    const withQuantity = positionKinds.filter((kind) => hasQuantityAndPrice({ kind }));
    expect(withQuantity).toEqual(['normal', 'bedarf', 'wahl', 'zulage']);
    expect(positionKinds.filter((kind) => isTextElement({ kind }))).toEqual(['text', 'dokument']);
    expect(hasQuantityAndPrice({ kind: 'ausfuehrungsbeschreibung' })).toBe(false);
    expect(isTextElement({ kind: 'ausfuehrungsbeschreibung' })).toBe(false);
  });

  it('shows „—" for an Ausführungsbeschreibung or a text element, never 0 and never „fehlt"', () => {
    for (const kind of ['ausfuehrungsbeschreibung', 'text', 'dokument'] as const) {
      const p = { ...noQuantity('x', '01.0005', kind), quantityMissing: true };
      expect(quantityText(p)).toBe('—');
      expect(quantityOrNull(p)).toBeNull();
      expect(quantityMissing(p)).toBe(false);
      expect(totalOf(p)).toBeNull();
    }
  });

  it('has a word and a short name for every kind', () => {
    for (const kind of positionKinds) {
      expect(POSITION_KIND_LABEL[kind]).not.toBe('');
      if (kind !== 'normal') expect(POSITION_KIND_WORD[kind]).not.toBe('');
    }
  });
});

describe('Positionsart: the word a printed LV uses', () => {
  it('says mit / ohne GP for a Bedarfsposition, and only „Bedarfsposition" when unsaid', () => {
    expect(positionKindWord(pos('a', '01.0010', { kind: 'bedarf', withTotal: false }))).toBe(
      'Bedarfsposition ohne GP',
    );
    expect(positionKindWord(pos('a', '01.0010', { kind: 'bedarf', withTotal: true }))).toBe(
      'Bedarfsposition mit GP',
    );
    expect(positionKindWord(pos('a', '01.0010', { kind: 'bedarf' }))).toBe('Bedarfsposition');
  });

  it('names the role of a Wahlposition with its group', () => {
    const w = (alternativeRole?: 'grund' | 'alternativ') =>
      positionKindWord(pos('a', '01.0010', { kind: 'wahl', alternativeGroup: 'A', alternativeRole }));
    expect(w('grund')).toBe('Wahl-Grundposition, Gruppe A');
    expect(w('alternativ')).toBe('Alternativposition, Gruppe A');
    expect(w()).toBe('Wahlposition, Gruppe A');
  });

  it('words the new kinds', () => {
    expect(positionKindWord(noQuantity('b', '01.0005', 'ausfuehrungsbeschreibung'))).toBe(
      'Ausführungsbeschreibung',
    );
    expect(positionKindWord(noQuantity('c', '01.0001', 'dokument'))).toBe('Dokument (Vortext)');
  });
});

describe('Positionsart: references by key', () => {
  const executionDescription = noQuantity('ab', '01.0005', 'ausfuehrungsbeschreibung');
  const wall = pos('wand', '01.0010', { executionAs: 'ab' });
  const addOn = pos('z', '01.0020', { kind: 'zulage', addOnTo: 'wand' });

  it('shows the current OZ of the AB and of the Zulage base', () => {
    const lv = [executionDescription, wall, addOn];
    expect(executionLikeText(wall, lv)).toBe('Ausführung wie AB 01.0005');
    expect(addOnTargetText(addOn, lv)).toBe('Zulage zu 01.0010');
    expect(referenceLines(addOn, lv)).toEqual(['Zulage zu 01.0010']);
    expect(referencesTo(executionDescription, lv).map((p) => p.key)).toEqual(['wand']);
  });

  it('survives renumbering, because the key is stored, not the OZ', () => {
    const lv = [
      { ...executionDescription, oz: '02.0010', title: '02' },
      { ...wall, oz: '02.0020', title: '02' },
      { ...addOn, oz: '02.0030', title: '02' },
    ];
    expect(executionLikeText(lv[1] as Position, lv)).toBe('Ausführung wie AB 02.0010');
    expect(addOnTargetText(lv[2] as Position, lv)).toBe('Zulage zu 02.0020');
  });

  it('says so when the AB or the base is gone, instead of printing an OZ', () => {
    const deleted = { ...executionDescription, flags: { isRemoved: true } };
    expect(executionLikeText(wall, [deleted, wall])).toMatch(/nicht mehr im LV/);
    expect(addOnTargetText(addOn, [executionDescription, addOn])).toMatch(/nicht mehr im LV/);
    expect(addOnTargetText(pos('z2', '01.0030', { kind: 'zulage' }), [])).toMatch(/nicht angegeben/);
  });
});

describe('Positionsart: sums (0047)', () => {
  const lv = [
    pos('n', '01.0010'), // 50
    pos('bm', '01.0020', { kind: 'bedarf', withTotal: true }), // 50
    pos('bo', '01.0030', { kind: 'bedarf', withTotal: false }), // 50, not in
    pos('wg', '01.0040', { kind: 'wahl', alternativeGroup: 'A', alternativeRole: 'grund' }), // 50
    pos('wa', '01.0050', { kind: 'wahl', alternativeGroup: 'A', alternativeRole: 'alternativ', unitPrice: 7 }), // 70, not in
    pos('z', '01.0060', { kind: 'zulage', addOnTo: 'n', unitPrice: 1 }), // 10
    noQuantity('ab', '01.0005', 'ausfuehrungsbeschreibung'),
    noQuantity('d', '01.0001', 'dokument'),
  ];

  it('keeps Bedarf (mit and ohne GP) and Wahl alternativ out of the net total by default', () => {
    expect(netTotal(lv)).toBe(50 + 50 + 10);
    expect(countsInSum(lv[1] as Position)).toBe(false);
    expect(countsInSum(lv[2] as Position)).toBe(false);
    expect(countsInSum(lv[4] as Position)).toBe(false);
  });

  it('forms no GP for a Bedarfsposition ohne GP, but knows the arithmetic amount', () => {
    expect(totalOf(lv[2] as Position)).toBeNull();
    expect(arithmeticAmount(lv[2] as Position)).toBe(50);
  });

  it('follows the per-project rule for Bedarf mit GP and Zulage', () => {
    expect(netTotal(lv, sumRuleFrom({ bedarfMitGp: true }))).toBe(110 + 50);
    expect(netTotal(lv, sumRuleFrom({ zulage: false }))).toBe(100);
    expect(sumRuleFrom(undefined)).toEqual(DEFAULT_SUM_RULE);
    expect(DEFAULT_SUM_RULE).toEqual({ bedarfMitGp: false, zulage: true });
  });

  it('drops a stored „stundenlohn" key of a rule from before gbn/12', () => {
    const old = { zulage: false, stundenlohn: false } as Parameters<typeof sumRuleFrom>[0];
    expect(sumRuleFrom(old)).toEqual({ bedarfMitGp: false, zulage: false });
  });

  it('counts a Wahlposition without role, and reads a Bedarf without „mitGp" as mit GP', () => {
    const old = [
      pos('w', '01.0010', { kind: 'wahl', alternativeGroup: 'A' }),
      pos('b', '01.0020', { kind: 'bedarf' }),
    ];
    expect(sumShareOf(old[0] as Position)).toBe('wahlOffen');
    expect(sumShareOf(old[1] as Position)).toBe('bedarfMitGp');
    expect(netTotal(old)).toBe(50);
    expect(netTotal(old, sumRuleFrom({ bedarfMitGp: true }))).toBe(100);
  });

  it('shows each share in the footer: inside the sum and kept out of it', () => {
    const breakdown = sumBreakdown(lv);
    expect(breakdown.net).toBe(110);
    expect(breakdown.ofWhich).toBe('davon Wahl Grund 50,00 €, Zulagen 10,00 €');
    expect(breakdown.notInSum).toBe(
      'nicht in der Summe: Bedarf mit GP 50,00 €, Bedarf ohne GP (rechnerisch) 50,00 €, Wahl alternativ 70,00 €',
    );
    expect(breakdown.rows.find((z) => z.share === 'grund')?.inSum).toBe(true);
  });

  it('counts a missing price in its share instead of pricing it as 0', () => {
    const breakdown = sumBreakdown([
      pos('wa', '01.0010', { kind: 'wahl', alternativeRole: 'alternativ', unitPrice: null }),
    ]);
    expect(breakdown.notInSum).toBe('nicht in der Summe: Wahl alternativ (1 ohne Preis oder Menge)');
  });

  it('does not count an AB or a Dokument as „ohne Preis"', () => {
    const s = sumWithGaps(lv);
    expect(s.noPrice).toBe(0);
    expect(s.sum).toBe(110);
  });
});

describe('Positionsart: who set it, and what an export does not write', () => {
  it('reads a changed role or GP choice as the planner’s', () => {
    const source = { kind: 'wahl' as const, alternativeGroup: 'A' };
    expect(
      kindSetByPlanner(pos('a', '01.0010', { kind: 'wahl', alternativeGroup: 'A', kindSource: source })),
    ).toBe(false);
    expect(
      kindSetByPlanner(
        pos('a', '01.0010', {
          kind: 'wahl',
          alternativeGroup: 'A',
          alternativeRole: 'grund',
          kindSource: source,
        }),
      ),
    ).toBe(true);
    expect(
      kindSetByPlanner(
        pos('b', '01.0020', {
          kind: 'bedarf',
          withTotal: false,
          kindSource: { kind: 'bedarf', withTotal: true },
        }),
      ),
    ).toBe(true);
  });

  it('lists every position whose kind GAEB does not get, grouped by kind', () => {
    const lv = [
      pos('n', '01.0010'),
      pos('b', '01.0020', { kind: 'bedarf' }),
      pos('s', '01.0030', { kind: 'zulage' }),
      pos('s2', '01.0040', { kind: 'zulage' }),
      noQuantity('ab', '01.0005', 'ausfuehrungsbeschreibung'),
      { ...pos('x', '01.0050', { kind: 'bedarf' }), flags: { isRemoved: true } },
    ];
    expect(specialKindsByKind(lv).map((g) => [g.kind, g.oz])).toEqual([
      ['bedarf', ['01.0020']],
      ['zulage', ['01.0030', '01.0040']],
      ['ausfuehrungsbeschreibung', ['01.0005']],
    ]);
    expect(specialKindsText(lv)).toBe(
      'Bedarfsposition: 01.0020 · Zulageposition: 01.0030, 01.0040 · Ausführungsbeschreibung: 01.0005',
    );
  });
});
