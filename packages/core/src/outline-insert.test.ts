import { DEFAULT_OZ_MASK, type OzMask, type Position } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { historyStep, type Lv, rememberStep, setOzFixed, undo } from './lvedit.js';
import { insertSubtitle, type OutlinePlan, planChangesOz, planOutlineInsert, outlineTitleOz, withSubtitleLevel } from './outline-insert.js';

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

/** Two titles: 01 with 10, 20, 30; 02 with 10. */
function flat(): Lv {
  return {
    titles: [
      { key: '01', name: 'Boden' },
      { key: '02', name: 'Maler' },
    ],
    positions: [pos('a', '1.01.0010', '01'), pos('b', '1.01.0020', '01'), pos('c', '1.01.0030', '01'), pos('d', '1.02.0010', '02')],
  };
}

function ok(p: OutlinePlan): Extract<OutlinePlan, { ok: true }> {
  if (!p.ok) throw new Error(p.grund);
  return p;
}

const ozOf = (lv: Lv, key: string) => lv.positions.find((p) => p.key === key)?.oz;
const SUB: OzMask = withSubtitleLevel(DEFAULT_OZ_MASK);

describe('the mask grows an Untertitel level', () => {
  it('Los.Titel → Los.Titel.Untertitel, Titel → Titel.Untertitel; a mask with one stays', () => {
    expect(withSubtitleLevel(DEFAULT_OZ_MASK)).toEqual({ ...DEFAULT_OZ_MASK, levels: ['lot', 'title', 'subtitle'], subtitle: 2 });
    expect(withSubtitleLevel({ ...DEFAULT_OZ_MASK, levels: ['title'] }).levels).toEqual(['title', 'subtitle']);
    expect(withSubtitleLevel(SUB)).toBe(SUB);
  });
});

describe('an Untertitel in a Titel with positions', () => {
  it('takes every position along; only the title part of their OZ changes', () => {
    const r = insertSubtitle(flat(), '01', 'Estrich', { mask: SUB });
    if (!r.ok) throw new Error(r.grund);
    expect(r.titleKey).toBe('01.01');
    expect(r.lv.titles.map((t) => t.key)).toEqual(['01', '01.01', '02']);
    expect(['a', 'b', 'c'].map((k) => ozOf(r.lv, k))).toEqual(['1.01.01.0010', '1.01.01.0020', '1.01.01.0030']);
    expect(r.lv.positions.find((p) => p.key === 'a')?.title).toBe('01.01');
    // a generated position keeps its new place on regeneration
    expect(r.lv.positions.find((p) => p.key === 'a')?.ozSet).toBe(true);
    expect(ozOf(r.lv, 'd')).toBe('1.02.0010');
  });

  it('from the cursor row: the positions before go under a first Untertitel with the Titel’s name', () => {
    const r = insertSubtitle(flat(), '01', 'Fliesen', { mask: SUB }, 'b');
    if (!r.ok) throw new Error(r.grund);
    expect(r.lv.titles).toEqual([
      { key: '01', name: 'Boden' },
      { key: '01.01', name: 'Boden', manual: true },
      { key: '01.02', name: 'Fliesen', manual: true },
      { key: '02', name: 'Maler' },
    ]);
    expect(['a', 'b', 'c'].map((k) => ozOf(r.lv, k))).toEqual(['1.01.01.0010', '1.01.02.0020', '1.01.02.0030']);
    expect(r.moved).toEqual(['b', 'c']);
    expect(r.titleKey).toBe('01.02');
  });

  it('from the first position: no split', () => {
    const r = insertSubtitle(flat(), '01', '', { mask: SUB }, 'a');
    if (!r.ok) throw new Error(r.grund);
    expect(r.added).toEqual(['01.01']);
    expect(r.lv.titles[1]?.name).toBe('Neuer Untertitel');
  });

  it('refuses a fixed OZ with its number, and a mask without the level', () => {
    const fixed = setOzFixed(flat(), ['b'], true);
    if (!fixed.ok) throw new Error(fixed.grund);
    const r = insertSubtitle(fixed.lv, '01', 'x', { mask: SUB });
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.grund).toContain('1.01.0020');
    const m = insertSubtitle(flat(), '01', 'x', { mask: DEFAULT_OZ_MASK });
    expect(m.ok ? '' : m.grund).toBe('Die OZ-Maske hat keine Untertitel-Ebene.');
  });

  it('a Titel that holds Untertitel and positions at once is refused with its reason, never with a key twice', () => {
    const lv: Lv = {
      titles: [{ key: '01', name: 'Boden' }, { key: '01.01', name: 'A' }],
      positions: [pos('a', '1.01.0010', '01'), pos('b', '1.01.01.0010', '01.01')],
    };
    for (const from of [undefined, 'a']) {
      const r = insertSubtitle(lv, '01', 'B', { mask: SUB }, from);
      expect(r.ok).toBe(false);
      expect(r.ok ? '' : r.grund).toContain('Titel 01 hat schon Untertitel');
    }
    const plan = planOutlineInsert(lv, { kind: 'sub', title: '01', name: 'B' }, { mask: SUB });
    expect(plan.ok).toBe(false);
  });

  it('a Titel without positions gets the Untertitel at the end of its Untertitel', () => {
    const lv: Lv = { titles: [{ key: '01', name: 'Boden' }, { key: '01.01', name: 'A' }], positions: [pos('a', '1.01.01.0010', '01.01')] };
    const r = insertSubtitle(lv, '01', 'B', { mask: SUB });
    if (!r.ok) throw new Error(r.grund);
    expect(r.titleKey).toBe('01.02');
    expect(r.moved).toEqual([]);
  });
});

describe('planOutlineInsert: what changes, on a copy', () => {
  it('„Untertitel“ without the level: the plan carries the widened mask and the OZ old → new', () => {
    const lv = flat();
    const p = ok(planOutlineInsert(lv, { kind: 'sub', title: '01', name: 'Estrich' }, { mask: DEFAULT_OZ_MASK }));
    expect(p.mask?.levels).toEqual(['lot', 'title', 'subtitle']);
    expect(p.positions).toEqual([
      { key: 'a', oz: '1.01.0010', ozNew: '1.01.01.0010' },
      { key: 'b', oz: '1.01.0020', ozNew: '1.01.01.0020' },
      { key: 'c', oz: '1.01.0030', ozNew: '1.01.01.0030' },
    ]);
    expect(p.titles).toEqual([]);
    expect(planChangesOz(p)).toBe(true);
    expect(p.text).toContain('OZ-Maske um die Untertitel-Ebene erweitert');
    // the LV itself is untouched (the plan is a copy)
    expect(lv).toEqual(flat());
  });

  it('„Titel danach“ at the end takes a free number: nothing else changes', () => {
    const p = ok(planOutlineInsert(flat(), { kind: 'after', title: '02', name: 'Fliesen' }));
    expect(p.titleKey).toBe('03');
    expect(planChangesOz(p)).toBe(false);
    expect(p.mask).toBeNull();
  });

  it('„Titel davor“ without a free number renumbers the titles after it, their positions with them', () => {
    const p = ok(planOutlineInsert(flat(), { kind: 'before', title: '01', name: 'Vorab' }));
    expect(p.titleKey).toBe('01');
    expect(p.titles).toEqual([
      { key: '01', oz: '1.01', ozNew: '1.02', keyNew: '02' },
      { key: '02', oz: '1.02', ozNew: '1.03', keyNew: '03' },
    ]);
    expect(p.positions.map((x) => [x.key, x.ozNew])).toEqual([
      ['a', '1.02.0010'],
      ['b', '1.02.0020'],
      ['c', '1.02.0030'],
      ['d', '1.03.0010'],
    ]);
  });

  it('„Titel danach“ in the middle renumbers only what follows; a fixed OZ there refuses with its reason', () => {
    const p = ok(planOutlineInsert(flat(), { kind: 'after', title: '01' }));
    expect(p.titleKey).toBe('02');
    expect(p.titles).toEqual([{ key: '02', oz: '1.02', ozNew: '1.03', keyNew: '03' }]);
    const fixed = setOzFixed(flat(), ['d'], true);
    if (!fixed.ok) throw new Error(fixed.grund);
    const refused = planOutlineInsert(fixed.lv, { kind: 'after', title: '01' });
    expect(refused.ok).toBe(false);
    expect(refused.ok ? '' : refused.grund).toContain('1.02.0010');
  });

  it('a sibling of an Untertitel stays on its level', () => {
    const lv = ok(planOutlineInsert(flat(), { kind: 'sub', title: '01' }, { mask: SUB })).lv;
    const p = ok(planOutlineInsert(lv, { kind: 'after', title: '01.01', name: 'Zwei' }, { mask: SUB }));
    expect(p.titleKey).toBe('01.02');
    expect(planChangesOz(p)).toBe(false);
  });

  it('no third level', () => {
    const lv = ok(planOutlineInsert(flat(), { kind: 'sub', title: '01' }, { mask: SUB })).lv;
    expect(planOutlineInsert(lv, { kind: 'sub', title: '01.01' }, { mask: SUB }).ok).toBe(false);
  });

  it('one undo step brings titles and OZ back', () => {
    const before = flat();
    const p = ok(planOutlineInsert(before, { kind: 'sub', title: '01', from: 'b' }));
    const step = historyStep(before, p.lv, 'Titel einfügen', '2026-11-28T10:00:00.000Z');
    const back = undo(p.lv, rememberStep({ undo: [], redo: [] }, step));
    expect(back?.lv.titles).toEqual(before.titles);
    expect(back?.lv.positions.map((x) => x.oz)).toEqual(before.positions.map((x) => x.oz));
  });

  it('outlineTitleOz: the Los and the title key', () => {
    expect(outlineTitleOz(flat(), '02')).toBe('1.02');
    expect(outlineTitleOz(flat(), '02', { ...DEFAULT_OZ_MASK, levels: ['title'] })).toBe('02');
  });
});
