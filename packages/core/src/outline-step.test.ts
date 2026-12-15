import { DEFAULT_OZ_MASK, type OzMask, outlineProblems, type Position } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import type { Lv } from './lvedit.js';
import { planOutlineMove } from './outline-insert.js';
import { outlineStepDrop } from './outline-step.js';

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

/** 1 › 1.01 (a, b), 1.02 (c); 2 › 2.01 (d). */
function lv(): Lv {
  return {
    titles: [
      { key: '1', name: 'Haus A' },
      { key: '1.01', name: 'Boden' },
      { key: '1.02', name: 'Wand' },
      { key: '2', name: 'Haus B' },
      { key: '2.01', name: 'Boden' },
    ],
    positions: [pos('a', '1.01.0010'), pos('b', '1.01.0020'), pos('c', '1.02.0010'), pos('d', '2.01.0010')],
  };
}

const MASK: OzMask = DEFAULT_OZ_MASK;
const g = (title: string) => ({ kind: 'gliederungspunkt', title }) as const;
const p = (...keys: string[]) => ({ kind: 'positionen', keys }) as const;
const why = (r: ReturnType<typeof outlineStepDrop>) => (r.ok ? '' : r.grund);

describe('one step through the outline (the keyboard)', () => {
  it('a Gliederungspunkt: up and down among its siblings, out after its parent, in as the last of the one above', () => {
    expect(outlineStepDrop(lv(), g('1.02'), 'up')).toEqual({ ok: true, drop: { kind: 'before', title: '1.01' } });
    expect(outlineStepDrop(lv(), g('1.01'), 'down')).toEqual({ ok: true, drop: { kind: 'after', title: '1.02' } });
    expect(outlineStepDrop(lv(), g('1.02'), 'out')).toEqual({ ok: true, drop: { kind: 'after', title: '1' } });
    expect(outlineStepDrop(lv(), g('2'), 'in')).toEqual({ ok: true, drop: { kind: 'into', title: '1' } });
  });

  it('a Gliederungspunkt at an edge: refused with the reason, never moved elsewhere', () => {
    expect(why(outlineStepDrop(lv(), g('1.01'), 'up'))).toBe('Gliederungspunkt 1.01 Boden steht schon als erster auf seiner Ebene.');
    expect(why(outlineStepDrop(lv(), g('2'), 'down'))).toBe('Gliederungspunkt 2 Haus B steht schon als letzter auf seiner Ebene.');
    expect(why(outlineStepDrop(lv(), g('1'), 'out'))).toBe('Gliederungspunkt 1 Haus A steht schon auf Ebene 1.');
    expect(why(outlineStepDrop(lv(), g('1.01'), 'in'))).toContain('Vor Gliederungspunkt 1.01 Boden steht kein Gliederungspunkt');
  });

  it('the step is planned like a drop: one deeper into a Gliederungspunkt that holds positions is refused by the plan', () => {
    const step = outlineStepDrop(lv(), g('1.02'), 'in');
    if (!step.ok) throw new Error(step.grund);
    const plan = planOutlineMove(lv(), g('1.02'), step.drop, { mask: MASK });
    expect(plan.ok).toBe(false);
    const out = outlineStepDrop(lv(), g('1.02'), 'out');
    if (!out.ok) throw new Error(out.grund);
    const moved = planOutlineMove(lv(), g('1.02'), out.drop, { mask: MASK });
    if (!moved.ok) throw new Error(moved.grund);
    expect(moved.lv.titles.map((t) => t.key)).toEqual(['1', '1.01', '2', '3', '3.01']);
    // Positions now stand on two levels: said, never repaired (NE1b.3).
    expect(outlineProblems(moved.lv)).toEqual([expect.stringMatching(/^Die Gliederung ist nicht überall gleich tief/)]);
  });

  it('positions: one place in their Gliederungspunkt, at its edge into the one before or after that holds positions', () => {
    expect(outlineStepDrop(lv(), p('b'), 'up')).toEqual({ ok: true, drop: { kind: 'before', position: 'a' } });
    expect(outlineStepDrop(lv(), p('a'), 'down')).toEqual({ ok: true, drop: { kind: 'after', position: 'b' } });
    expect(outlineStepDrop(lv(), p('c'), 'up')).toEqual({ ok: true, drop: { kind: 'into', title: '1.01' } });
    expect(outlineStepDrop(lv(), p('c'), 'down')).toEqual({ ok: true, drop: { kind: 'into', title: '2.01', index: 0 } });
    // several marked move together: the neighbour is the first one not marked
    expect(outlineStepDrop(lv(), p('a', 'b'), 'down')).toEqual({ ok: true, drop: { kind: 'into', title: '1.02', index: 0 } });
    const plan = planOutlineMove(lv(), p('a', 'b'), { kind: 'into', title: '1.02', index: 0 }, { mask: MASK });
    if (!plan.ok) throw new Error(plan.grund);
    expect(plan.lv.positions.filter((x) => x.title === '1.02').map((x) => x.key)).toEqual(['a', 'b', 'c']);
  });

  it('positions at the ends of the LV, and out or in: refused with the reason', () => {
    expect(why(outlineStepDrop(lv(), p('a'), 'up'))).toBe('Die Position steht schon ganz oben im LV.');
    expect(why(outlineStepDrop(lv(), p('d'), 'down'))).toBe('Die Position steht schon ganz unten im LV.');
    expect(why(outlineStepDrop(lv(), p('a'), 'in'))).toContain('Positionen haben keine eigene Ebene');
    expect(why(outlineStepDrop(lv(), p(), 'up'))).toBe('Keine Position zum Verschieben markiert.');
  });
});
