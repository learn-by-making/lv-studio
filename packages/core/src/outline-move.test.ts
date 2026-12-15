import { DEFAULT_OZ_MASK, type OzMask, outlineEntries, outlineProblems, type Position, type Title } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { historyStep, type Lv, rememberStep, undo } from './lvedit.js';
import { carryManual, type GenerationResult } from './merge.js';
import { type OutlinePlan, planChangesOz, planOutlineInsert, planOutlineMove } from './outline-insert.js';

const AM = '2026-12-09T10:00:00.000Z';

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

/** What a generator delivers: Gliederungspunkt 1 with 1.01 (a, b, c) and 1.02 (d, e). */
const GENERATED: Title[] = [
  { key: '1', name: 'Ausbau' },
  { key: '1.01', name: 'Boden' },
  { key: '1.02', name: 'Maler' },
];

function lv(): Lv {
  return {
    titles: GENERATED.map((t) => ({ ...t })),
    positions: [pos('a', '1.01.0010'), pos('b', '1.01.0020'), pos('c', '1.01.0030'), pos('d', '1.02.0010'), pos('e', '1.02.0020')],
  };
}

/** Three levels: 1 › 1.01 › 1.01.01 (a, b); 1.02 (d); 2 › 2.01 (e). */
function deep(): Lv {
  return {
    titles: [
      { key: '1', name: 'Haus A' },
      { key: '1.01', name: 'Innen' },
      { key: '1.01.01', name: 'Wand' },
      { key: '1.02', name: 'Außen' },
      { key: '2', name: 'Haus B' },
      { key: '2.01', name: 'Innen' },
    ],
    positions: [pos('a', '1.01.01.0010'), pos('b', '1.01.01.0020'), pos('d', '1.02.0010'), pos('e', '2.01.0010')],
  };
}

const THREE: OzMask = { headings: [1, 2, 2], position: 4, step: 10 };

function ok(p: OutlinePlan): Extract<OutlinePlan, { ok: true }> {
  if (!p.ok) throw new Error(p.grund);
  return p;
}

const why = (p: OutlinePlan) => (p.ok ? '' : p.grund);
const oz = (l: Lv, key: string) => l.positions.find((p) => p.key === key)?.oz;
const keys = (l: Lv) => l.titles.map((t) => `${t.key} ${t.name}`);

describe('moving a Gliederungspunkt', () => {
  it('among its siblings: Gliederungspunkte renumbered, positions follow, nothing written to the LV given', () => {
    const before = lv();
    const p = ok(planOutlineMove(before, { kind: 'gliederungspunkt', title: '1.02' }, { kind: 'before', title: '1.01' }));
    expect(keys(p.lv)).toEqual(['1 Ausbau', '1.01 Maler', '1.02 Boden']);
    expect(p.titleKey).toBe('1.01');
    expect(p.titles).toEqual([
      { key: '1.01', oz: '1.01', ozNew: '1.02', keyNew: '1.02' },
      { key: '1.02', oz: '1.02', ozNew: '1.01', keyNew: '1.01' },
    ]);
    expect(oz(p.lv, 'd')).toBe('1.01.0010');
    expect(oz(p.lv, 'a')).toBe('1.02.0010');
    expect(p.moved).toEqual(['d', 'e']);
    expect(planChangesOz(p)).toBe(true);
    expect(before).toEqual(lv());
  });

  it('up a level: to the top level, its positions with it; the OZ follow the mask', () => {
    const p = ok(planOutlineMove(lv(), { kind: 'gliederungspunkt', title: '1.02' }, { kind: 'after', title: '1' }));
    expect(keys(p.lv)).toEqual(['1 Ausbau', '1.01 Boden', '2 Maler']);
    expect(oz(p.lv, 'd')).toBe('2.0010');
    expect(p.mask).toBeNull();
    expect(p.text).toBe('Gliederungspunkt 1.02 Maler verschoben, jetzt 2 auf Ebene 1; Gliederungspunkte neu nummeriert');
    // Positions now stand on two levels: said, never repaired (NE1b.3).
    expect(outlineProblems(p.lv)).toEqual([expect.stringMatching(/^Die Gliederung ist nicht überall gleich tief/)]);
  });

  it('down a level, with what is under it: the mask grows the level it needs', () => {
    const p = ok(planOutlineMove(deep(), { kind: 'gliederungspunkt', title: '2' }, { kind: 'into', title: '1' }, { mask: THREE }));
    expect(keys(p.lv)).toEqual(['1 Haus A', '1.01 Innen', '1.01.01 Wand', '1.02 Außen', '1.03 Haus B', '1.03.01 Innen']);
    expect(p.mask).toBeNull();
    const two = ok(planOutlineMove(deep(), { kind: 'gliederungspunkt', title: '2' }, { kind: 'into', title: '1' }, { mask: { ...THREE, headings: [1, 2] } }));
    expect(two.mask?.headings).toEqual([1, 2, 2]);
    expect(two.text).toContain('OZ-Maske um Ebene 3 erweitert');
    expect(oz(p.lv, 'e')).toBe('1.03.01.0010');
    expect(p.titleKey).toBe('1.03');
    // Positions now stand on two levels: said, never repaired (NE1b.3).
    expect(outlineProblems(p.lv)).toEqual([expect.stringMatching(/^Die Gliederung ist nicht überall gleich tief/)]);
  });

  it('a fifth level is refused with the reason', () => {
    const four: Lv = {
      titles: [...deep().titles, { key: '2.01.01', name: 'EG' }, { key: '2.01.01.01', name: 'Wand' }],
      positions: [pos('a', '1.01.01.0010'), pos('d', '1.02.0010'), pos('f', '2.01.01.01.0010')],
    };
    const r = planOutlineMove(four, { kind: 'gliederungspunkt', title: '2.01' }, { kind: 'into', title: '1.02' });
    // 1.02 holds positions: that is said first
    expect(why(r)).toContain('Gliederungspunkt 1.02 hält Positionen');
    const empty: Lv = { ...four, positions: four.positions.filter((p) => p.key !== 'd') };
    expect(why(planOutlineMove(empty, { kind: 'gliederungspunkt', title: '2.01' }, { kind: 'into', title: '1.02' }))).toBe(
      'Ein LV hat höchstens 4 Gliederungsebenen; mit 2.01 unter 1.02 entstünde die fünfte.',
    );
  });

  it('refused: into itself, onto one that holds positions, beside a position, where it already stands', () => {
    expect(why(planOutlineMove(deep(), { kind: 'gliederungspunkt', title: '1' }, { kind: 'into', title: '1.01' }))).toBe(
      'Gliederungspunkt 1 Haus A kann nicht in sich selbst verschoben werden.',
    );
    expect(why(planOutlineMove(deep(), { kind: 'gliederungspunkt', title: '1' }, { kind: 'after', title: '1.01.01' }))).toContain('in sich selbst');
    expect(why(planOutlineMove(deep(), { kind: 'gliederungspunkt', title: '1.02' }, { kind: 'into', title: '1.01.01' }))).toBe(
      'Gliederungspunkt 1.01.01 hält Positionen; ein Gliederungspunkt hält entweder Gliederungspunkte oder Positionen. Erst die Positionen verschieben.',
    );
    expect(why(planOutlineMove(deep(), { kind: 'gliederungspunkt', title: '2.01' }, { kind: 'after', position: 'a' }))).toContain('1.01.01 hält Positionen');
    expect(why(planOutlineMove(deep(), { kind: 'gliederungspunkt', title: '1.02' }, { kind: 'after', title: '1.01' }))).toBe(
      'Gliederungspunkt 1.02 Außen steht schon an dieser Stelle.',
    );
    expect(why(planOutlineMove(deep(), { kind: 'gliederungspunkt', title: '9' }, { kind: 'into', title: null }))).toBe('Gliederungspunkt 9 gibt es in diesem LV nicht.');
  });
});

describe('moving positions', () => {
  it('into another Gliederungspunkt, beside a position, after a Gliederungspunkt (first in it)', () => {
    const into = ok(planOutlineMove(lv(), { kind: 'positionen', keys: ['a'] }, { kind: 'into', title: '1.02' }));
    expect(oz(into.lv, 'a')).toBe('1.02.0030');
    expect(into.titleKey).toBe('1.02');
    expect(into.positions).toEqual([{ key: 'a', oz: '1.01.0010', ozNew: '1.02.0030' }]);
    const beside = ok(planOutlineMove(lv(), { kind: 'positionen', keys: ['a', 'b'] }, { kind: 'after', position: 'd' }));
    expect(['d', 'a', 'b', 'e'].map((k) => oz(beside.lv, k))).toEqual(['1.02.0010', '1.02.0013', '1.02.0016', '1.02.0020']);
    const first = ok(planOutlineMove(lv(), { kind: 'positionen', keys: ['e'] }, { kind: 'after', title: '1.01' }));
    expect(oz(first.lv, 'e')).toBe('1.01.0005');
  });

  it('across levels, into an empty Gliederungspunkt of another depth', () => {
    const empty: Lv = { ...deep(), titles: [...deep().titles, { key: '3', name: 'Leer' }] };
    const p = ok(planOutlineMove(empty, { kind: 'positionen', keys: ['a'] }, { kind: 'into', title: '3' }, { mask: THREE }));
    expect(oz(p.lv, 'a')).toBe('3.0010');
    expect(p.lv.positions.find((x) => x.key === 'a')?.title).toBe('3');
  });

  it('refused: onto one that holds Gliederungspunkte, onto the top level, before a Gliederungspunkt, where they stand', () => {
    expect(why(planOutlineMove(deep(), { kind: 'positionen', keys: ['d'] }, { kind: 'into', title: '1' }))).toBe(
      'Gliederungspunkt 1 hält Gliederungspunkte und nimmt keine Positionen auf; ein Gliederungspunkt hält entweder Gliederungspunkte oder Positionen.',
    );
    expect(why(planOutlineMove(deep(), { kind: 'positionen', keys: ['d'] }, { kind: 'into', title: null }))).toContain('immer in einem Gliederungspunkt');
    expect(why(planOutlineMove(deep(), { kind: 'positionen', keys: ['d'] }, { kind: 'before', title: '2' }))).toContain('Vor einem Gliederungspunkt');
    expect(why(planOutlineMove(lv(), { kind: 'positionen', keys: ['a'] }, { kind: 'before', position: 'a' }))).toBe('Die Positionen stehen schon an dieser Stelle.');
    expect(why(planOutlineMove(lv(), { kind: 'positionen', keys: ['b'] }, { kind: 'after', position: 'a' }))).toBe('Die Positionen stehen schon an dieser Stelle.');
    expect(why(planOutlineMove(lv(), { kind: 'positionen', keys: [] }, { kind: 'into', title: '1.01' }))).toBe('Keine Position zum Verschieben markiert.');
  });

  it('refused into a Gliederungspunkt that has a text for Gliederungspunkte', () => {
    const l: Lv = { ...lv(), titles: [...lv().titles, { key: '2', name: 'Leer' }], outlineTexts: [{ id: 't1', parent: '2', slot: 0, text: 'Vorbemerkung' }] };
    expect(why(planOutlineMove(l, { kind: 'positionen', keys: ['a'] }, { kind: 'into', title: '2' }))).toContain('In Gliederungspunkt 2 steht ein Text');
  });
});

describe('texts beside Gliederungspunkte follow through inserts and moves', () => {
  /** t0 at the start of the LV; t1 after 1.01, t2 after 1.02 (both in 1); t3 in 2, after 2.01. */
  const withTexts = (): Lv => ({
    ...deep(),
    outlineTexts: [
      { id: 't0', slot: 0, text: 'Vorbemerkungen' },
      { id: 't1', parent: '1', slot: 1, text: 'nach Innen' },
      { id: 't2', parent: '1', slot: 2, text: 'nach Außen' },
      { id: 't3', parent: '2', slot: 1, text: 'in Haus B' },
    ],
  });
  const textAt = (l: Lv) =>
    outlineEntries(l).map((e) => (e.kind === 'text' ? `[${e.text.id}]` : e.title.key));

  it('an insert before keeps each text after the Gliederungspunkt it followed', () => {
    const p = ok(planOutlineInsert(withTexts(), { kind: 'before', title: '1.01', name: 'Vorab' }, { mask: THREE }));
    expect(textAt(p.lv)).toEqual(['[t0]', '1', '1.01', '1.02', '1.02.01', '[t1]', '1.03', '[t2]', '2', '2.01', '[t3]']);
    const top = ok(planOutlineInsert(withTexts(), { kind: 'before', title: '1' }, { mask: THREE }));
    expect(textAt(top.lv).slice(0, 2)).toEqual(['[t0]', '1']);
  });

  it('a moved Gliederungspunkt takes the texts in it; the texts it leaves stay where they were', () => {
    const p = ok(planOutlineMove(withTexts(), { kind: 'gliederungspunkt', title: '2' }, { kind: 'into', title: '1' }, { mask: THREE }));
    expect(textAt(p.lv)).toEqual(['[t0]', '1', '1.01', '1.01.01', '[t1]', '1.02', '[t2]', '1.03', '1.03.01', '[t3]']);
    expect(p.lv.outlineTexts?.find((t) => t.id === 't3')?.parent).toBe('1.03');
    const out = ok(planOutlineMove(withTexts(), { kind: 'gliederungspunkt', title: '1.01' }, { kind: 'into', title: '2' }, { mask: THREE }));
    // t1 followed 1.01, which left: it stays first in 1, before Außen
    expect(textAt(out.lv)).toEqual(['[t0]', '1', '[t1]', '1.01', '[t2]', '2', '2.01', '[t3]', '2.02', '2.02.01']);
    // Positions now stand on two levels: said, never repaired (NE1b.3).
    expect(outlineProblems(out.lv)).toEqual([expect.stringMatching(/^Die Gliederung ist nicht überall gleich tief/)]);
  });

  it('one undo step brings Gliederungspunkte, OZ and texts back', () => {
    const before = withTexts();
    const p = ok(planOutlineMove(before, { kind: 'gliederungspunkt', title: '2' }, { kind: 'into', title: '1' }, { mask: THREE }));
    const back = undo(p.lv, rememberStep({ undo: [], redo: [] }, historyStep(before, p.lv, 'Gliederungspunkt verschieben', AM)));
    expect(back?.lv.titles).toEqual(before.titles);
    expect(back?.lv.positions.map((x) => [x.key, x.oz, x.title])).toEqual(before.positions.map((x) => [x.key, x.oz, x.title]));
    expect(back?.lv.outlineTexts).toEqual(before.outlineTexts);
  });
});

describe('the manual layer through a regeneration (carryManual)', () => {
  const regenerate = (previous: Lv, extra: Position[] = []): Lv => {
    const fresh: GenerationResult = { titles: GENERATED, positions: [...lv().positions, ...extra] };
    return carryManual(fresh, previous.positions, previous.titles);
  };

  it('a Gliederungspunkt moved to another level keeps its place, its positions their OZ and values by hand; new ones land there', () => {
    const start = lv();
    const typed: Lv = { ...start, positions: start.positions.map((p) => (p.key === 'd' ? { ...p, overrides: { quantity: { value: 12, original: 10, date: AM, reason: 'Aufmaß' } } } : p)) };
    const moved = ok(planOutlineMove(typed, { kind: 'gliederungspunkt', title: '1.02' }, { kind: 'after', title: '1' })).lv;
    const again = regenerate(moved, [pos('f', '1.02.0030')]);
    expect(again.titles.map((t) => t.key)).toEqual(['1', '1.01', '2']);
    expect(oz(again, 'd')).toBe('2.0010');
    expect(again.positions.find((p) => p.key === 'd')?.overrides.quantity?.value).toBe(12);
    expect(again.positions.find((p) => p.key === 'f')?.title).toBe('2');
    expect(oz(again, 'f')).toBe('2.0030');
  });

  it('positions moved into a Gliederungspunkt below their own stay there; new ones of that generator title follow them', () => {
    const p = ok(planOutlineInsert(lv(), { kind: 'sub', title: '1.02', name: 'Innen' }, { mask: DEFAULT_OZ_MASK }));
    const again = carryManual({ titles: GENERATED, positions: [...lv().positions, pos('f', '1.02.0030')] }, p.lv.positions, p.lv.titles, { mask: p.mask ?? DEFAULT_OZ_MASK });
    expect(oz(again, 'd')).toBe('1.02.01.0010');
    expect(again.positions.find((x) => x.key === 'f')?.title).toBe('1.02.01');
    // Positions now stand on two levels: said, never repaired (NE1b.3).
    expect(outlineProblems(again)).toEqual([expect.stringMatching(/^Die Gliederung ist nicht überall gleich tief/)]);
  });

  it('a position keeps its key through every move', () => {
    let l = lv();
    l = ok(planOutlineInsert(l, { kind: 'sub', title: '1.01' }, { mask: DEFAULT_OZ_MASK })).lv;
    l = ok(planOutlineMove(l, { kind: 'positionen', keys: ['a'] }, { kind: 'into', title: '1.02' }, { mask: THREE })).lv;
    l = ok(planOutlineMove(l, { kind: 'gliederungspunkt', title: '1.02' }, { kind: 'into', title: null }, { mask: THREE })).lv;
    expect(l.positions.map((p) => p.key).sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(l.positions.find((p) => p.key === 'a')?.title).toBe('2');
    expect(l.positions.find((p) => p.key === 'a')?.source.shortText).toBe('Text a');
  });
});
