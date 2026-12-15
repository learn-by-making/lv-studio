import { DEFAULT_OZ_MASK, normalizeOzMask, type OzMask, outlineProblems, type Position, type Title } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { insertTitle, type Lv, renumber } from './lvedit.js';
import { maskRefusal, planOutlineMask } from './outline-mask.js';

function pos(key: string, oz: string, extra: Partial<Position> = {}): Position {
  return {
    key,
    oz,
    title: oz.split('.').slice(0, -1).join('.'),
    unit: 'm²',
    source: { shortText: `Text ${key}`, longText: '', quantity: 10 },
    unitPrice: 5,
    contributions: [],
    skipped: [],
    formula: 'Bodenfläche',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    module: 'flaechen',
    ...extra,
  };
}

/** Three levels: 1 › 1.01 › 1.01.01 (a, b) and 1.01.02 (c); 1.02 (none); 2 › 2.01 (d, e entfernt). */
function deep(): Lv {
  const titles: Title[] = [
    { key: '1', name: 'Haus A' },
    { key: '1.01', name: 'Innen' },
    { key: '1.01.01', name: 'Wand' },
    { key: '1.01.02', name: 'Decke', manual: true },
    { key: '1.02', name: 'Außen' },
    { key: '2', name: 'Haus B' },
    { key: '2.01', name: 'Boden' },
  ];
  return {
    titles,
    positions: [
      pos('a', '1.01.01.0010'),
      pos('b', '1.01.01.0020'),
      pos('c', '1.01.02.0010', { manual: true }),
      pos('d', '2.01.0010'),
      pos('e', '2.01.0020', { flags: { isRemoved: true } }),
    ],
    outlineTexts: [{ id: 't1', parent: '1.01', slot: 1, text: 'Hinweis' }],
  };
}

const MASK: OzMask = { headings: [1, 2, 2], position: 4, step: 10 };

describe('the settings „Gliederung“: digits and steps per level, planned on a copy', () => {
  it('more digits pad every number anew and keep it; Gliederungspunkte, positions and texts follow', () => {
    const plan = planOutlineMask(deep(), MASK, { ...MASK, headings: [2, 3, 2] });
    if (!plan.ok) throw new Error(plan.grund);
    expect(plan.lv.titles.map((t) => t.key)).toEqual(['01', '01.001', '01.001.01', '01.001.02', '01.002', '02', '02.001']);
    expect(plan.lv.positions.map((p) => p.oz)).toEqual(['01.001.01.0010', '01.001.01.0020', '01.001.02.0010', '02.001.0010', '02.001.0020']);
    expect(plan.lv.positions.find((p) => p.key === 'a')?.title).toBe('01.001.01');
    expect(plan.lv.outlineTexts?.[0]?.parent).toBe('01.001');
    // Positions now stand on two levels: said, never repaired (NE1b.3).
    expect(outlineProblems(plan.lv)).toEqual([expect.stringMatching(/^Die Gliederung ist nicht überall gleich tief/)]);
    // A generated Gliederungspunkt keeps its generator key, a generated position says its OZ was set.
    expect(plan.lv.titles.find((t) => t.name === 'Wand')?.origin).toBe('1.01.01');
    expect(plan.lv.titles.find((t) => t.name === 'Decke')?.origin).toBeUndefined();
    expect(plan.lv.positions.find((p) => p.key === 'a')?.ozSet).toBe(true);
    expect(plan.lv.positions.find((p) => p.key === 'c')?.ozSet).toBeUndefined();
    expect(plan.keys).toHaveLength(5);
    expect(plan.text).toContain('Ebene 1: 2 Stellen; Ebene 2: 3 Stellen');
  });

  it('a step of 10 on a level counts its Gliederungspunkte anew under each parent; the other levels keep theirs', () => {
    const plan = planOutlineMask(deep(), MASK, { ...MASK, headingSteps: [1, 10, 1] });
    if (!plan.ok) throw new Error(plan.grund);
    expect(plan.lv.titles.map((t) => t.key)).toEqual(['1', '1.10', '1.10.01', '1.10.02', '1.20', '2', '2.10']);
    expect(plan.lv.positions.find((p) => p.key === 'd')?.oz).toBe('2.10.0010');
  });

  it('a step of the positions renumbers each Gliederungspunkt, live positions first', () => {
    const plan = planOutlineMask(deep(), MASK, { ...MASK, step: 1 });
    if (!plan.ok) throw new Error(plan.grund);
    expect(plan.lv.positions.map((p) => `${p.key} ${p.oz}`)).toEqual([
      'a 1.01.01.0001',
      'b 1.01.01.0002',
      'c 1.01.02.0001',
      'd 2.01.0001',
      'e 2.01.0002',
    ]);
  });

  it('refuses digits an existing number does not fit, naming the Gliederungspunkt', () => {
    const lv = deep();
    lv.titles.push({ key: '2.12', name: 'Dach' });
    const plan = planOutlineMask(lv, MASK, { ...MASK, headings: [1, 1, 2] });
    expect(plan).toEqual({ ok: false, grund: 'Gliederungspunkt 2.12 „Dach“ hat die Nummer 12; Ebene 2 hätte nur 1 Stelle.' });
    const many = deep();
    many.positions.push(pos('f', '2.01.0120'));
    expect(planOutlineMask(many, MASK, { ...MASK, position: 2 })).toEqual({
      ok: false,
      grund: 'Gliederungspunkt 2.01: die Position 2.01.0120 hat die Nummer 120; eine Position hätte nur 2 Stellen.',
    });
    expect(planOutlineMask(deep(), MASK, { ...MASK, position: 2 }).ok).toBe(true);
  });

  it('refuses an OZ longer than 14 places, more than 4 digits on a level and a step of 10 in one digit', () => {
    expect(maskRefusal({ headings: [4, 4, 4], position: 3, step: 10 })).toBe('Die OZ hätte 15 Stellen; GAEB erlaubt höchstens 14.');
    expect(maskRefusal({ headings: [4, 4, 4], position: 2, step: 10 })).toBeNull();
    expect(maskRefusal({ headings: [5], position: 4, step: 10 })).toBe('Ebene 1: eine Ebene hat 1 bis 4 Stellen.');
    expect(maskRefusal({ headings: [1, 2], headingSteps: [10, 1], position: 4, step: 10 })).toBe('Ebene 1 hat 1 Stelle; in Zehnerschritten zu zählen braucht sie 2.');
    expect(planOutlineMask(deep(), MASK, { ...MASK, headings: [4, 4, 4], position: 3 }).ok).toBe(false);
  });

  it('never creates or removes a level, and says when nothing changes', () => {
    expect(planOutlineMask(deep(), MASK, { ...MASK, headings: [1, 2] })).toMatchObject({ ok: false });
    expect(planOutlineMask(deep(), MASK, { ...MASK, headings: [1, 2, 2, 2] })).toMatchObject({ ok: false });
    expect(planOutlineMask(deep(), MASK, { ...MASK })).toEqual({ ok: false, grund: 'Die Gliederung ist schon so eingestellt.' });
  });

  it('the stored mask keeps a step per level only when one counts in tens', () => {
    expect(normalizeOzMask({ headings: [1, 2], headingSteps: [1, 10], position: 4, step: 10 }).headingSteps).toEqual([1, 10]);
    expect('headingSteps' in normalizeOzMask({ headings: [1, 2], headingSteps: [1, 1], position: 4, step: 10 })).toBe(false);
    expect(normalizeOzMask({ headings: [2, 2], headingSteps: [10, 7, 10], position: 4, step: 10 }).headingSteps).toEqual([10, 1]);
    expect(normalizeOzMask(DEFAULT_OZ_MASK)).toEqual(DEFAULT_OZ_MASK);
  });
});

describe('numbering by the mask follows the step of each level', () => {
  it('„Neu durchnummerieren“ counts each level in its step', () => {
    const r = renumber(deep(), { mask: { ...MASK, headingSteps: [1, 10, 1] }, title: true });
    if (!r.ok) throw new Error(r.grund);
    expect(r.lv.titles.map((t) => t.key)).toEqual(['1', '1.10', '1.10.01', '1.10.02', '1.20', '2', '2.10']);
  });

  it('a Gliederungspunkt inserted on a level in tens takes the next ten', () => {
    const lv: Lv = { titles: [{ key: '10', name: 'A' }], positions: [] };
    const r = insertTitle(lv, 1, 'B', { mask: { headings: [2], headingSteps: [10], position: 4, step: 10 } });
    expect(r.ok && r.titleKey).toBe('20');
  });

  it('renumbering refuses a number the level has no digits for', () => {
    const titles: Title[] = Array.from({ length: 10 }, (_x, i) => ({ key: String(i + 1), name: `T${i + 1}` }));
    const r = renumber({ titles, positions: [] }, { mask: { headings: [1], position: 4, step: 10 }, title: true });
    expect(r).toEqual({ ok: false, grund: 'Gliederungspunkt „T10“ bräuchte auf Ebene 1 die Nummer 10; die Ebene hat 1 Stelle.' });
  });
});
