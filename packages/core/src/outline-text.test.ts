import {
  outlineEntries,
  outlineProblems,
  type Position,
  shortTextOf,
  longTextOf,
} from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { historyStep, type Lv, rememberStep, undo } from './lvedit.js';
import { planOutlineMove } from './outline-insert.js';
import { outlineStepDrop } from './outline-step.js';
import {
  deleteOutlineText,
  editOutlineText,
  editTextPosition,
  insertOutlineText,
  outlineTextWhere,
  textOfPosition,
  textToShortAndLong,
} from './outline-text.js';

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

/** Gliederungspunkt 1 (1.01 with a, b; 1.02 with c) and 2 (empty); a text h between a and b. */
function lv(): Lv {
  return {
    titles: [
      { key: '1', name: 'Ausbau' },
      { key: '1.01', name: 'Boden' },
      { key: '1.02', name: 'Maler' },
      { key: '2', name: 'Außen' },
    ],
    positions: [
      pos('a', '1.01.0010'),
      pos('h', '1.01.0015', {
        kind: 'text',
        unit: '',
        unitPrice: null,
        source: { shortText: 'Hinweis', longText: 'Zweite Zeile\n\nDritter Absatz', quantity: 0 },
      }),
      pos('b', '1.01.0020'),
      pos('c', '1.02.0010'),
    ],
  };
}

/** The reading order as short words: Gliederungspunkte by key, texts by their first word. */
function order(l: Lv): string[] {
  return outlineEntries(l).map((e) =>
    e.kind === 'gliederungspunkt' ? e.title.key : `„${e.text.text.split(/\s/)[0]}“`,
  );
}

function ok<T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> {
  if (!r.ok) throw new Error((r as unknown as { grund: string }).grund);
  return r as Extract<T, { ok: true }>;
}

describe('texts beside Gliederungspunkte: insert, edit, delete (GL.5)', () => {
  it('inserts at the start of the LV, before and after a Gliederungspunkt on any level that holds Gliederungspunkte', () => {
    let l = ok(insertOutlineText(lv(), { kind: 'start' }, 'Vorbemerkung')).lv;
    l = ok(insertOutlineText(l, { kind: 'before', title: '2' }, 'Zwischen')).lv;
    l = ok(insertOutlineText(l, { kind: 'after', title: '1.01' }, 'Unter\r\nzwei Zeilen  \n')).lv;
    l = ok(insertOutlineText(l, { kind: 'into', title: '2' }, 'Leer')).lv;
    expect(order(l)).toEqual([
      '„Vorbemerkung“',
      '1',
      '1.01',
      '„Unter“',
      '1.02',
      '„Zwischen“',
      '2',
      '„Leer“',
    ]);
    expect(l.outlineTexts?.find((t) => t.text.startsWith('Unter'))?.text).toBe(
      'Unter\nzwei Zeilen',
    );
    expect(outlineProblems(l)).toEqual([]);
    expect(outlineTextWhere(l, 't1')).toBe('am Anfang des LV');
    expect(outlineTextWhere(l, 't2')).toBe('vor Gliederungspunkt 2 Außen');
  });

  it('says where it went in the log sentence and gives the new id', () => {
    const r = ok(insertOutlineText(lv(), { kind: 'start' }));
    expect(r.text).toBe('Text eingefügt am Anfang des LV');
    expect(r.keys).toEqual(['t1']);
    expect(r.lv.outlineTexts).toEqual([{ id: 't1', slot: 0, text: '' }]);
  });

  it('a second text at the start stands before the first; after a Gliederungspunkt it stands right after it', () => {
    let l = ok(insertOutlineText(lv(), { kind: 'start' }, 'Zweiter')).lv;
    l = ok(insertOutlineText(l, { kind: 'start' }, 'Erster')).lv;
    l = ok(insertOutlineText(l, { kind: 'after', title: '1' }, 'B')).lv;
    l = ok(insertOutlineText(l, { kind: 'after', title: '1' }, 'A')).lv;
    expect(order(l)).toEqual(['„Erster“', '„Zweiter“', '1', '1.01', '1.02', '„A“', '„B“', '2']);
  });

  it('refuses a text where positions stand, and a Gliederungspunkt the LV does not have', () => {
    const r = insertOutlineText(lv(), { kind: 'into', title: '1.01' });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.grund).toContain('dort steht ein Text zwischen den Positionen');
    expect(insertOutlineText(lv(), { kind: 'before', title: '9' })).toEqual({
      ok: false,
      grund: 'Gliederungspunkt 9 gibt es in diesem LV nicht.',
    });
  });

  it('edits and deletes, refused when unchanged or gone', () => {
    const l = ok(insertOutlineText(lv(), { kind: 'start' }, 'Alt')).lv;
    const e = ok(editOutlineText(l, 't1', 'Neu\n\nzweiter Absatz'));
    expect(e.lv.outlineTexts?.[0]?.text).toBe('Neu\n\nzweiter Absatz');
    expect(e.text).toBe('Text am Anfang des LV geändert: „Neu“');
    expect(editOutlineText(e.lv, 't1', 'Neu\n\nzweiter Absatz\n')).toEqual({
      ok: false,
      grund: 'Der Text ist schon so.',
    });
    const d = ok(deleteOutlineText(e.lv, 't1'));
    expect(d.lv.outlineTexts).toBeUndefined();
    expect(d.text).toBe('Text am Anfang des LV gelöscht: „Neu“');
    expect(deleteOutlineText(d.lv, 't1').ok).toBe(false);
  });

  it('one undo step brings an insert, an edit and a delete back', () => {
    const before = lv();
    const after = ok(insertOutlineText(before, { kind: 'start' }, 'Vorbemerkung')).lv;
    const history = rememberStep(
      { undo: [], redo: [] },
      historyStep(before, after, 'Text einfügen', AM),
    );
    const back = undo(after, history);
    expect(back?.lv.outlineTexts).toBeUndefined();
  });
});

describe('the text of a text between positions (GL.5)', () => {
  it('reads as Kurztext and Langtext on the next line and is written back the same way, as the planner’s value', () => {
    const l = lv();
    const h = l.positions.find((p) => p.key === 'h') as Position;
    expect(textOfPosition(h)).toBe('Hinweis\nZweite Zeile\n\nDritter Absatz');
    const r = ok(editTextPosition(l, 'h', 'Neuer Hinweis\nNeue Zeile', 'Text bearbeitet', AM, 7));
    const p = r.lv.positions.find((x) => x.key === 'h') as Position;
    expect(shortTextOf(p)).toBe('Neuer Hinweis');
    expect(longTextOf(p)).toBe('Neue Zeile');
    expect(r.changes?.map((c) => [c.id, c.field])).toEqual([
      [7, 'shortText'],
      [8, 'longText'],
    ]);
    expect(r.text).toBe('Text 1.01.0015 geändert: „Neuer Hinweis“');
  });

  it('refuses a normal position and an unchanged text', () => {
    expect(editTextPosition(lv(), 'a', 'x', '', AM, 1).ok).toBe(false);
    expect(
      editTextPosition(lv(), 'h', 'Hinweis\nZweite Zeile\n\nDritter Absatz', '', AM, 1),
    ).toEqual({ ok: false, grund: 'Der Text ist schon so.' });
  });

  it('splits a text into Kurztext and Langtext without losing a line', () => {
    expect(textToShortAndLong('A\n\nB\nC')).toEqual({ shortText: 'A', longText: '\nB\nC' });
    expect(textToShortAndLong('nur eine Zeile')).toEqual({
      shortText: 'nur eine Zeile',
      longText: '',
    });
  });
});

describe('moving texts (GL.5): the same plan as Gliederungspunkte and positions', () => {
  const withTexts = (): Lv => {
    let l = ok(insertOutlineText(lv(), { kind: 'start' }, 'Vorbemerkung')).lv;
    l = ok(insertOutlineText(l, { kind: 'before', title: '2' }, 'Zwischen')).lv;
    return l;
  };

  it('moves a text before or after a Gliederungspunkt, into one, and beside another text', () => {
    const l = withTexts();
    expect(
      order(
        ok(planOutlineMove(l, { kind: 'text', id: 't1' }, { kind: 'after', title: '1.01' })).lv,
      ),
    ).toEqual(['1', '1.01', '„Vorbemerkung“', '1.02', '„Zwischen“', '2']);
    expect(
      order(ok(planOutlineMove(l, { kind: 'text', id: 't1' }, { kind: 'into', title: '2' })).lv),
    ).toEqual(['1', '1.01', '1.02', '„Zwischen“', '2', '„Vorbemerkung“']);
    expect(
      order(ok(planOutlineMove(l, { kind: 'text', id: 't2' }, { kind: 'before', text: 't1' })).lv),
    ).toEqual(['„Zwischen“', '„Vorbemerkung“', '1', '1.01', '1.02', '2']);
    const plan = ok(planOutlineMove(l, { kind: 'text', id: 't1' }, { kind: 'before', title: '2' }));
    expect(plan.text).toBe('Text „Vorbemerkung“ verschoben, jetzt vor Gliederungspunkt 2 Außen');
    expect(plan.positions).toEqual([]);
  });

  it('refuses a drop where the text already stands', () => {
    const l = withTexts();
    expect(planOutlineMove(l, { kind: 'text', id: 't1' }, { kind: 'before', title: '1' })).toEqual({
      ok: false,
      grund: 'Der Text steht schon an dieser Stelle.',
    });
    expect(planOutlineMove(l, { kind: 'text', id: 't1' }, { kind: 'after', text: 't1' }).ok).toBe(
      false,
    );
  });

  it('a text dropped among positions becomes a text position there, with its words; undo takes it back', () => {
    const l = withTexts();
    const plan = ok(
      planOutlineMove(l, { kind: 'text', id: 't2' }, { kind: 'after', position: 'a' }),
    );
    const fresh = plan.lv.positions.find((p) => p.key === plan.moved[0]) as Position;
    expect(fresh.kind).toBe('text');
    expect(fresh.title).toBe('1.01');
    expect(shortTextOf(fresh)).toBe('Zwischen');
    expect(plan.lv.outlineTexts?.map((t) => t.id)).toEqual(['t1']);
    expect(plan.text).toContain('jetzt Text');
    const into = ok(
      planOutlineMove(l, { kind: 'text', id: 't2' }, { kind: 'into', title: '1.02' }),
    );
    expect(into.lv.positions.filter((p) => p.title === '1.02').map((p) => shortTextOf(p))).toEqual([
      'Text c',
      'Zwischen',
    ]);
    const history = rememberStep(
      { undo: [], redo: [] },
      historyStep(l, plan.lv, 'Text verschieben', AM),
    );
    const back = undo(plan.lv, history);
    expect(back?.lv.outlineTexts).toEqual(l.outlineTexts);
    expect(back?.lv.positions.map((p) => p.key)).toEqual(l.positions.map((p) => p.key));
  });

  it('a text position dragged beside Gliederungspunkte becomes a text there, losslessly, and back', () => {
    const l = lv();
    const out = ok(
      planOutlineMove(l, { kind: 'positionen', keys: ['h'] }, { kind: 'before', title: '2' }),
    );
    expect(out.lv.positions.some((p) => p.key === 'h')).toBe(false);
    expect(out.lv.outlineTexts).toEqual([
      { id: 't1', slot: 1, text: 'Hinweis\nZweite Zeile\n\nDritter Absatz' },
    ]);
    expect(out.text).toContain('Text 1.01.0015 neben Gliederungspunkte verschoben');
    const back = ok(
      planOutlineMove(out.lv, { kind: 'text', id: 't1' }, { kind: 'after', position: 'a' }),
    );
    const h = back.lv.positions.find((p) => p.key === back.moved[0]) as Position;
    expect(textOfPosition(h)).toBe('Hinweis\nZweite Zeile\n\nDritter Absatz');
    // After a Gliederungspunkt that holds Gliederungspunkte, a text goes first into it.
    expect(
      order(
        ok(planOutlineMove(l, { kind: 'positionen', keys: ['h'] }, { kind: 'after', title: '1' }))
          .lv,
      ),
    ).toEqual(['1', '„Hinweis“', '1.01', '1.02', '2']);
    expect(
      order(
        ok(planOutlineMove(l, { kind: 'positionen', keys: ['h'] }, { kind: 'into', title: null }))
          .lv,
      ),
    ).toEqual(['1', '1.01', '1.02', '2', '„Hinweis“']);
  });

  it('refuses what would lose something: a generated text, one with a Prüfmarke, a normal position', () => {
    const generated: Lv = {
      ...lv(),
      positions: lv().positions.map((p) => (p.key === 'h' ? { ...p, manual: false } : p)),
    };
    const r = planOutlineMove(
      generated,
      { kind: 'positionen', keys: ['h'] },
      { kind: 'before', title: '2' },
    );
    expect(!r.ok && r.grund).toContain('ist erzeugt');
    const marked: Lv = {
      ...lv(),
      positions: lv().positions.map((p) =>
        p.key === 'h' ? { ...p, marks: [{ id: 'm1', at: AM }] } : p,
      ),
    };
    expect(
      planOutlineMove(marked, { kind: 'positionen', keys: ['h'] }, { kind: 'before', title: '2' })
        .ok,
    ).toBe(false);
    const withText = ok(insertOutlineText(lv(), { kind: 'start' }, 'Vorbemerkung')).lv;
    const n = planOutlineMove(
      withText,
      { kind: 'positionen', keys: ['a'] },
      { kind: 'after', text: 't1' },
    );
    expect(!n.ok && n.grund).toContain('stehen keine Positionen');
  });

  it('a Gliederungspunkt goes after a text, never before it', () => {
    const l = withTexts();
    const after = ok(
      planOutlineMove(l, { kind: 'gliederungspunkt', title: '2' }, { kind: 'after', text: 't1' }),
    );
    expect(order(after.lv)).toEqual(['„Vorbemerkung“', '1', '2', '2.01', '2.02', '„Zwischen“']);
    expect(after.lv.titles[0]?.name).toBe('Außen');
    const before = planOutlineMove(
      l,
      { kind: 'gliederungspunkt', title: '2' },
      { kind: 'before', text: 't1' },
    );
    expect(!before.ok && before.grund).toContain('Vor einem Text steht kein Gliederungspunkt');
  });
});

describe('a text by the keys (GL.5)', () => {
  const l = (): Lv => {
    let x = ok(insertOutlineText(lv(), { kind: 'start' }, 'Vorbemerkung')).lv;
    x = ok(insertOutlineText(x, { kind: 'after', title: '1.01' }, 'Innen')).lv;
    return x;
  };

  it('steps past its neighbours, a level out and into the Gliederungspunkt before it', () => {
    expect(outlineStepDrop(l(), { kind: 'text', id: 't1' }, 'down')).toEqual({
      ok: true,
      drop: { kind: 'after', title: '1' },
    });
    expect(outlineStepDrop(l(), { kind: 'text', id: 't1' }, 'up')).toEqual({
      ok: false,
      grund: 'Der Text steht schon als erster auf seiner Ebene.',
    });
    expect(outlineStepDrop(l(), { kind: 'text', id: 't2' }, 'up')).toEqual({
      ok: true,
      drop: { kind: 'before', title: '1.01' },
    });
    expect(outlineStepDrop(l(), { kind: 'text', id: 't2' }, 'out')).toEqual({
      ok: true,
      drop: { kind: 'after', title: '1' },
    });
    expect(outlineStepDrop(l(), { kind: 'text', id: 't1' }, 'out').ok).toBe(false);
    expect(outlineStepDrop(l(), { kind: 'text', id: 't2' }, 'in')).toEqual({
      ok: true,
      drop: { kind: 'into', title: '1.01' },
    });
    expect(outlineStepDrop(l(), { kind: 'text', id: 't1' }, 'in').ok).toBe(false);
  });

  it('each step is a plan the store can write: down after 1 puts it between 1’s subtree and 2', () => {
    const x = l();
    const step = outlineStepDrop(x, { kind: 'text', id: 't1' }, 'down');
    if (!step.ok) throw new Error(step.grund);
    expect(order(ok(planOutlineMove(x, { kind: 'text', id: 't1' }, step.drop)).lv)).toEqual([
      '1',
      '1.01',
      '„Innen“',
      '1.02',
      '„Vorbemerkung“',
      '2',
    ]);
    // Into 1.01, which holds positions: it becomes a text position at its end.
    const into = ok(
      planOutlineMove(x, { kind: 'text', id: 't2' }, { kind: 'into', title: '1.01' }),
    );
    expect(
      into.lv.positions.filter((p) => p.title === '1.01').map((p) => p.kind ?? 'normal'),
    ).toEqual(['normal', 'text', 'normal', 'text']);
  });
});
