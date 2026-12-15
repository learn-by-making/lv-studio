import { DEFAULT_OZ_MASK, type OzMask, type Position } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { historyStep, type Lv, rememberStep, undo } from './lvedit.js';
import { type OutlinePlan, planChangesOz, planHeadingInsert, planOutlineInsert, outlineTitleOz, withOutlineLevel } from './outline-insert.js';

function pos(key: string, oz: string, title: string, extra: Partial<Position> = {}): Position {
  return {
    key,
    oz,
    title,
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
    module: 'flaechen',
    ...extra,
  };
}

/** Under the level-1 Gliederungspunkt 1: 1.01 with 10, 20, 30; 1.02 with 10. */
function flat(): Lv {
  return {
    titles: [
      { key: '1', name: 'Ausbau' },
      { key: '1.01', name: 'Boden' },
      { key: '1.02', name: 'Maler' },
    ],
    positions: [pos('a', '1.01.0010', '1.01'), pos('b', '1.01.0020', '1.01'), pos('c', '1.01.0030', '1.01'), pos('d', '1.02.0010', '1.02')],
  };
}

function ok(p: OutlinePlan): Extract<OutlinePlan, { ok: true }> {
  if (!p.ok) throw new Error(p.grund);
  return p;
}

const ozOf = (lv: Lv, key: string) => lv.positions.find((p) => p.key === key)?.oz;
const SUB: OzMask = withOutlineLevel(DEFAULT_OZ_MASK);

describe('the mask grows a level', () => {
  it('one level more of two digits, up to four; a mask with four stays', () => {
    expect(withOutlineLevel(DEFAULT_OZ_MASK)).toEqual({ ...DEFAULT_OZ_MASK, headings: [1, 2, 2] });
    expect(withOutlineLevel({ headings: [2], position: 4, step: 10 }).headings).toEqual([2, 2]);
    const four: OzMask = { ...DEFAULT_OZ_MASK, headings: [1, 2, 2, 2] };
    expect(withOutlineLevel(four)).toBe(four);
  });
});

describe('a Gliederungspunkt below one that holds positions', () => {
  it('takes every position along; only the heading part of their OZ changes', () => {
    const p = ok(planOutlineInsert(flat(), { kind: 'sub', title: '1.01', name: 'Estrich' }, { mask: SUB }));
    expect(p.titleKey).toBe('1.01.01');
    expect(p.lv.titles.map((t) => t.key)).toEqual(['1', '1.01', '1.01.01', '1.02']);
    expect(['a', 'b', 'c'].map((k) => ozOf(p.lv, k))).toEqual(['1.01.01.0010', '1.01.01.0020', '1.01.01.0030']);
    expect(p.lv.positions.find((x) => x.key === 'a')?.title).toBe('1.01.01');
    expect(p.moved).toEqual(['a', 'b', 'c']);
    // a generated position keeps its new place on regeneration
    expect(p.lv.positions.find((x) => x.key === 'a')?.ozSet).toBe(true);
    expect(ozOf(p.lv, 'd')).toBe('1.02.0010');
    expect(p.text).toBe('Gliederungspunkt 1.01.01 Estrich eingefügt; 3 Position(en) aus 1.01 hineinverschoben');
  });

  it('there is no split at a cursor row: all positions move, removed ones too', () => {
    const lv: Lv = { ...flat(), positions: flat().positions.map((x) => (x.key === 'b' ? { ...x, flags: { isRemoved: true } } : x)) };
    const p = ok(planOutlineInsert(lv, { kind: 'sub', title: '1.01' }, { mask: SUB }));
    expect(p.added).toEqual(['1.01.01']);
    expect(p.lv.titles[2]?.name).toBe('Neuer Gliederungspunkt');
    expect(p.lv.positions.filter((x) => x.title === '1.01')).toEqual([]);
    expect(p.lv.positions.filter((x) => x.title === '1.01.01').map((x) => x.key)).toEqual(['a', 'b', 'c']);
  });

  it('a generated Gliederungspunkt hands its generator key on to the new one', () => {
    const lv: Lv = { ...flat(), titles: [{ key: '1', name: 'Ausbau' }, { key: '1.01', name: 'Boden', origin: '01' }, { key: '1.02', name: 'Maler' }] };
    const p = ok(planOutlineInsert(lv, { kind: 'sub', title: '1.01' }, { mask: SUB }));
    expect(p.lv.titles.slice(1, 3)).toEqual([
      { key: '1.01', name: 'Boden' },
      { key: '1.01.01', name: 'Neuer Gliederungspunkt', manual: true, origin: '01' },
    ]);
    const hand = { ...lv, titles: lv.titles.map((t) => (t.key === '1.01' ? { key: '1.01', name: 'Boden', manual: true } : t)) };
    expect(ok(planOutlineInsert(hand, { kind: 'sub', title: '1.01' }, { mask: SUB })).lv.titles[2]?.origin).toBeUndefined();
  });

  it('a Gliederungspunkt that holds Gliederungspunkte and positions at once is refused with its reason, never with a key twice', () => {
    const lv: Lv = {
      titles: [{ key: '1', name: 'Ausbau' }, { key: '1.01', name: 'Boden' }, { key: '1.01.01', name: 'A' }],
      positions: [pos('a', '1.01.0010', '1.01'), pos('b', '1.01.01.0010', '1.01.01')],
    };
    const plan = planOutlineInsert(lv, { kind: 'sub', title: '1.01', name: 'B' }, { mask: SUB });
    expect(plan.ok ? '' : plan.grund).toContain('Gliederungspunkt 1.01 hält Gliederungspunkte und Positionen');
  });

  it('one without positions gets the new one at the end of its Gliederungspunkte', () => {
    const lv: Lv = { titles: [{ key: '1', name: 'Ausbau' }, { key: '1.01', name: 'Boden' }, { key: '1.01.01', name: 'A' }], positions: [pos('a', '1.01.01.0010', '1.01.01')] };
    const p = ok(planOutlineInsert(lv, { kind: 'sub', title: '1.01', name: 'B' }, { mask: SUB }));
    expect(p.titleKey).toBe('1.01.02');
    expect(p.moved).toEqual([]);
  });

  it('planHeadingInsert: at a place among the siblings, on the top level too', () => {
    const p = ok(planHeadingInsert(flat(), '1', 1, 'Fliesen'));
    expect(p.lv.titles.map((t) => `${t.key} ${t.name}`)).toEqual(['1 Ausbau', '1.01 Boden', '1.02 Fliesen', '1.03 Maler']);
    const top = ok(planHeadingInsert(flat(), null, 0, 'Vorarbeiten'));
    expect(top.lv.titles.map((t) => t.key)).toEqual(['1', '2', '2.01', '2.02']);
    expect(top.lv.titles[0]?.name).toBe('Vorarbeiten');
    expect(ok(planHeadingInsert({ titles: [], positions: [] }, null, 0, 'Erster')).titleKey).toBe('1');
    expect(planHeadingInsert(flat(), '9', 0).ok).toBe(false);
  });
});

describe('planOutlineInsert: what changes, on a copy', () => {
  it('„darunter“ without the level: the plan carries the widened mask and the OZ old → new', () => {
    const lv = flat();
    const p = ok(planOutlineInsert(lv, { kind: 'sub', title: '1.01', name: 'Estrich' }, { mask: DEFAULT_OZ_MASK }));
    expect(p.mask?.headings).toEqual([1, 2, 2]);
    expect(p.positions).toEqual([
      { key: 'a', oz: '1.01.0010', ozNew: '1.01.01.0010' },
      { key: 'b', oz: '1.01.0020', ozNew: '1.01.01.0020' },
      { key: 'c', oz: '1.01.0030', ozNew: '1.01.01.0030' },
    ]);
    expect(p.titles).toEqual([]);
    expect(planChangesOz(p)).toBe(true);
    expect(p.text).toContain('OZ-Maske um Ebene 3 erweitert');
    // the LV itself is untouched (the plan is a copy)
    expect(lv).toEqual(flat());
  });

  it('„danach“ at the end takes a free number: nothing else changes', () => {
    const p = ok(planOutlineInsert(flat(), { kind: 'after', title: '1.02', name: 'Fliesen' }));
    expect(p.titleKey).toBe('1.03');
    expect(planChangesOz(p)).toBe(false);
    expect(p.mask).toBeNull();
  });

  it('„davor“ without a free number renumbers the Gliederungspunkte after it, their positions with them', () => {
    const p = ok(planOutlineInsert(flat(), { kind: 'before', title: '1.01', name: 'Vorab' }));
    expect(p.titleKey).toBe('1.01');
    expect(p.titles).toEqual([
      { key: '1.01', oz: '1.01', ozNew: '1.02', keyNew: '1.02' },
      { key: '1.02', oz: '1.02', ozNew: '1.03', keyNew: '1.03' },
    ]);
    expect(p.positions.map((x) => [x.key, x.ozNew])).toEqual([
      ['a', '1.02.0010'],
      ['b', '1.02.0020'],
      ['c', '1.02.0030'],
      ['d', '1.03.0010'],
    ]);
  });

  it('„danach“ in the middle renumbers only what follows', () => {
    const p = ok(planOutlineInsert(flat(), { kind: 'after', title: '1.01' }));
    expect(p.titleKey).toBe('1.02');
    expect(p.titles).toEqual([{ key: '1.02', oz: '1.02', ozNew: '1.03', keyNew: '1.03' }]);
  });

  it('a sibling stays on its level', () => {
    const lv = ok(planOutlineInsert(flat(), { kind: 'sub', title: '1.01' }, { mask: SUB })).lv;
    const p = ok(planOutlineInsert(lv, { kind: 'after', title: '1.01.01', name: 'Zwei' }, { mask: SUB }));
    expect(p.titleKey).toBe('1.01.02');
    expect(planChangesOz(p)).toBe(false);
  });

  it('four levels, no fifth: refused with the reason', () => {
    const three = ok(planOutlineInsert(flat(), { kind: 'sub', title: '1.01' }, { mask: SUB }));
    const four = ok(planOutlineInsert(three.lv, { kind: 'sub', title: '1.01.01' }, { mask: SUB }));
    expect(four.mask?.headings).toEqual([1, 2, 2, 2]);
    expect(four.lv.positions.find((p) => p.key === 'a')?.oz).toBe('1.01.01.01.0010');
    const fifth = planOutlineInsert(four.lv, { kind: 'sub', title: '1.01.01.01' }, { mask: four.mask ?? SUB });
    expect(fifth.ok ? '' : fifth.grund).toBe('Ein LV hat höchstens 4 Gliederungsebenen; unter 1.01.01.01 entstünde die fünfte.');
  });

  it('one undo step brings Gliederungspunkte and OZ back', () => {
    const before = flat();
    const p = ok(planOutlineInsert(before, { kind: 'sub', title: '1.01' }));
    const step = historyStep(before, p.lv, 'Gliederungspunkt einfügen', '2026-11-28T10:00:00.000Z');
    const back = undo(p.lv, rememberStep({ undo: [], redo: [] }, step));
    expect(back?.lv.titles).toEqual(before.titles);
    expect(back?.lv.positions.map((x) => x.oz)).toEqual(before.positions.map((x) => x.oz));
  });

  it('outlineTitleOz: the key, each part padded to its level', () => {
    expect(outlineTitleOz(flat(), '1.02')).toBe('1.02');
    expect(outlineTitleOz(flat(), '2', { headings: [2], position: 4, step: 10 })).toBe('02');
  });
});
