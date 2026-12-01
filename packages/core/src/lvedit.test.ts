import type { Position, Title } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import {
  duplicatePositions,
  type EditResult,
  insert,
  insertHintText,
  insertPosition,
  insertTitle,
  type Lv,
  readClipboard,
  deletePositions,
  rememberStep,
  renumber,
  undo,
  setOzFixed,
  setPositionKind,
  restorePositions,
  historyStep,
  movePositions,
  moveTitle,
  redo,
  clipboardFrom,
} from './lvedit.js';
import { carryManual, type GenerationResult } from './merge.js';

const AM = '2026-10-21T10:00:00.000Z';

function pos(key: string, oz: string, extra: Partial<Position> = {}): Position {
  const title = oz.split('.')[1] as string;
  return {
    key,
    oz,
    title,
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

const TITLES: Title[] = [
  { key: '01', name: 'Bodenbelag' },
  { key: '02', name: 'Maler' },
];

function lv(): Lv {
  return {
    titles: TITLES.map((t) => ({ ...t })),
    positions: [
      pos('flaechen:a', '1.01.0010'),
      pos('flaechen:b', '1.01.0020'),
      pos('flaechen:c', '1.01.0030'),
      pos('flaechen:d', '1.02.0010'),
      pos('flaechen:e', '1.02.0020'),
    ],
  };
}

function ok(r: EditResult): Extract<EditResult, { ok: true }> {
  if (!r.ok) throw new Error(r.grund);
  return r;
}

const oz = (l: Lv, key: string) => l.positions.find((p) => p.key === key)?.oz;

/** A regeneration that produces the same five positions from the generator again. */
function regenerate(previous: Lv): Lv {
  const fresh: GenerationResult = { titles: TITLES, positions: lv().positions };
  return carryManual(fresh, previous.positions, previous.titles);
}

describe('delete', () => {
  it('keeps a deleted generated position „entfernt" through a regeneration', () => {
    const r = ok(deletePositions(lv(), ['flaechen:b'], AM));
    expect(r.text).toContain('1.01.0020');
    const again = regenerate(r.lv);
    const b = again.positions.find((p) => p.key === 'flaechen:b');
    expect(b?.flags.isRemoved).toBe(true);
    expect(b?.deleted?.at).toBe(AM);
  });

  it('remembers the deletion even when the generator stops producing it for a while', () => {
    const deleted = ok(deletePositions(lv(), ['flaechen:b'], AM)).lv;
    const without = carryManual(
      { titles: TITLES, positions: lv().positions.filter((p) => p.key !== 'flaechen:b') },
      deleted.positions,
      deleted.titles,
    );
    expect(without.positions.find((p) => p.key === 'flaechen:b')?.flags.isRemoved).toBe(true);
    expect(regenerate(without).positions.find((p) => p.key === 'flaechen:b')?.flags.isRemoved).toBe(
      true,
    );
  });

  it('restores only what the planner deleted', () => {
    const deleted = ok(deletePositions(lv(), ['flaechen:b'], AM)).lv;
    const back = ok(restorePositions(deleted, ['flaechen:b'])).lv;
    const b = back.positions.find((p) => p.key === 'flaechen:b');
    expect(b?.flags.isRemoved).toBeUndefined();
    expect(b?.deleted).toBeUndefined();
    const byUpdate: Lv = {
      ...lv(),
      positions: lv().positions.map((p) =>
        p.key === 'flaechen:c' ? { ...p, flags: { isRemoved: true } } : p,
      ),
    };
    expect(restorePositions(byUpdate, ['flaechen:c']).ok).toBe(false);
  });
});

describe('move', () => {
  it('slots a moved position into the gap and keeps its source link through a regeneration', () => {
    const r = ok(movePositions(lv(), ['flaechen:d'], { title: '01', index: 1 }));
    expect(oz(r.lv, 'flaechen:d')).toBe('1.01.0015');
    const d = r.lv.positions.find((p) => p.key === 'flaechen:d');
    expect(d?.ozSet).toBe(true);
    expect(d?.formula).toBe('Bodenfläche');
    const again = regenerate(r.lv);
    expect(oz(again, 'flaechen:d')).toBe('1.01.0015');
    expect(again.positions.find((p) => p.key === 'flaechen:d')?.title).toBe('01');
  });

  it('renumbers the title when there is no gap, and when asked', () => {
    const tight: Lv = {
      ...lv(),
      positions: [
        pos('flaechen:a', '1.01.0010'),
        pos('flaechen:b', '1.01.0011'),
        pos('flaechen:d', '1.02.0010'),
      ],
    };
    const r = ok(movePositions(tight, ['flaechen:d'], { title: '01', index: 1 }));
    expect(r.text).toContain('neu nummeriert');
    expect([oz(r.lv, 'flaechen:a'), oz(r.lv, 'flaechen:d'), oz(r.lv, 'flaechen:b')]).toEqual([
      '1.01.0010',
      '1.01.0020',
      '1.01.0030',
    ]);
    const auto = ok(
      movePositions(lv(), ['flaechen:c'], { title: '01', index: 0 }, { autoNumbering: true }),
    );
    expect(oz(auto.lv, 'flaechen:c')).toBe('1.01.0010');
    expect(oz(auto.lv, 'flaechen:a')).toBe('1.01.0020');
  });

  it('refuses to move a fixed OZ and respects fixed OZ when renumbering', () => {
    const fixed = ok(setOzFixed(lv(), ['flaechen:b'], true)).lv;
    expect(movePositions(fixed, ['flaechen:b'], { title: '02' }).ok).toBe(false);
    const moved = ok(
      movePositions(fixed, ['flaechen:c'], { title: '01', index: 0 }, { autoNumbering: true }),
    );
    expect(oz(moved.lv, 'flaechen:b')).toBe('1.01.0020');
    expect(oz(moved.lv, 'flaechen:c')).toBe('1.01.0010');
    expect(oz(moved.lv, 'flaechen:a')).toBe('1.01.0011');
  });

  it('moves a title: titles renumbered, positions follow, new generated positions still land there', () => {
    const r = ok(moveTitle(lv(), '02', 0));
    expect(r.lv.titles.map((t) => [t.key, t.name])).toEqual([
      ['01', 'Maler'],
      ['02', 'Bodenbelag'],
    ]);
    expect(oz(r.lv, 'flaechen:d')).toBe('1.01.0010');
    expect(oz(r.lv, 'flaechen:a')).toBe('1.02.0010');
    // The generator brings a new Maler position in its own title „02".
    const fresh: GenerationResult = {
      titles: TITLES,
      positions: [...lv().positions, pos('flaechen:f', '1.02.0030')],
    };
    const again = carryManual(fresh, r.lv.positions, r.lv.titles);
    expect(again.titles.map((t) => t.name)).toEqual(['Maler', 'Bodenbelag']);
    expect(again.positions.find((p) => p.key === 'flaechen:f')?.title).toBe('01');
    expect(oz(again, 'flaechen:f')).toBe('1.01.0030');
  });
});

describe('insert, duplicate, Positionsart', () => {
  it('inserts a position above and below, and a title between two', () => {
    const above = ok(
      insertPosition(lv(), { title: '01', before: 'flaechen:b' }, { shortText: 'Neu' }),
    );
    const key = above.keys[0] as string;
    expect(oz(above.lv, key)).toBe('1.01.0015');
    expect(above.lv.positions.find((p) => p.key === key)?.manual).toBe(true);
    const below = ok(
      insertPosition(lv(), { title: '01', after: 'flaechen:c' }, { shortText: 'Ende' }),
    );
    expect(oz(below.lv, below.keys[0] as string)).toBe('1.01.0040');

    const spread: Lv = {
      ...lv(),
      titles: [
        { key: '01', name: 'A' },
        { key: '03', name: 'C' },
      ],
    };
    const t = ok(insertTitle(spread, 1, 'B'));
    expect(t.lv.titles.map((x) => x.key)).toEqual(['01', '02', '03']);
    const tight = ok(insertTitle(lv(), 1, 'Zwischen'));
    expect(tight.lv.titles.map((x) => `${x.key} ${x.name}`)).toEqual([
      '01 Bodenbelag',
      '02 Zwischen',
      '03 Maler',
    ]);
    expect(oz(tight.lv, 'flaechen:d')).toBe('1.03.0010');
    // The hand title survives a regeneration while empty.
    expect(regenerate(tight.lv).titles.some((x) => x.name === 'Zwischen')).toBe(true);
  });

  it('a Hinweistext has words only', () => {
    const r = ok(
      insertHintText(
        lv(),
        { title: '02', index: 0 },
        'Hinweis zur Ausführung\nAlle Flächen staubfrei.',
      ),
    );
    const p = r.lv.positions.find((x) => x.key === r.keys[0]);
    expect(p?.kind).toBe('text');
    expect(p?.source.shortText).toBe('Hinweis zur Ausführung');
    expect(p?.source.longText).toBe('Alle Flächen staubfrei.');
    expect(p?.unitPrice).toBeNull();
    expect(p?.unit).toBe('');
  });

  it('duplicates below the original as a hand position that does not follow the source', () => {
    const r = ok(duplicatePositions(lv(), ['flaechen:a']));
    const copy = r.lv.positions.find((p) => p.key === r.keys[0]);
    expect(copy?.oz).toBe('1.01.0015');
    expect(copy?.manual).toBe(true);
    expect(copy?.formula).toContain('Kopie von 1.01.0010');
    expect(copy?.source.quantity).toBe(10);
  });

  it('sets the Positionsart, keeps it through a regeneration, refuses text on a calculated quantity', () => {
    const r = ok(setPositionKind(lv(), ['flaechen:c'], 'wahl', 'A'));
    expect(r.text).toContain('Gruppe A');
    const again = regenerate(r.lv);
    const c = again.positions.find((p) => p.key === 'flaechen:c');
    expect(c?.kind).toBe('wahl');
    expect(c?.alternativeGroup).toBe('A');
    expect(setPositionKind(lv(), ['flaechen:c'], 'text').ok).toBe(false);
  });
});

describe('renumber', () => {
  it('renumbers by mask and step, leaving fixed OZ', () => {
    const messy: Lv = {
      ...lv(),
      positions: [
        pos('flaechen:a', '1.01.0003'),
        pos('flaechen:b', '1.01.0050', { ozFixed: true }),
        pos('flaechen:c', '1.01.0077'),
      ],
    };
    const r = ok(renumber(messy));
    expect(r.lv.positions.map((p) => p.oz)).toEqual(['1.01.0010', '1.01.0050', '1.01.0060']);
    const coarse = ok(renumber(lv(), { mask: { lot: 1, title: 2, position: 4, step: 100 } }));
    expect(oz(coarse.lv, 'flaechen:c')).toBe('1.01.0300');
  });

  it('refuses when a fixed OZ leaves no room', () => {
    const full: Lv = {
      ...lv(),
      positions: [
        pos('flaechen:a', '1.01.0001'),
        pos('flaechen:x', '1.01.0002'),
        pos('flaechen:b', '1.01.0003', { ozFixed: true }),
        pos('flaechen:d', '1.02.0010'),
      ],
    };
    const moved = movePositions(full, ['flaechen:d'], { title: '01', index: 0 });
    expect(moved.ok).toBe(false);
    if (!moved.ok) expect(moved.grund).toContain('1.01.0003');
  });
});

describe('clipboard', () => {
  it('copies as TSV with a header and as the internal format, and pastes both', () => {
    const c = clipboardFrom(lv(), ['flaechen:a', 'flaechen:d'], 'kopieren', 'Workflow A');
    expect(c.tsv.split('\n')[0]).toBe('OZ\tKurztext\tLangtext\tMenge\tEinheit\tEP\tPositionsart');
    expect(c.tsv).toContain('1.01.0010\tText flaechen:a');
    const internal = readClipboard(c.json);
    expect(internal.ok && internal.aus).toBe('intern');
    if (!internal.ok) return;
    const pasted = ok(insert(lv(), internal, { title: '02' }, { quelle: 'Workflow B' }));
    expect(pasted.keys).toHaveLength(2);
    expect(pasted.lv.positions.filter((p) => p.title === '02')).toHaveLength(4);

    const table = readClipboard(c.tsv);
    expect(table.ok && table.aus).toBe('tabelle');
    if (!table.ok) return;
    const fromTable = ok(insert(lv(), table, { title: '01' }));
    const first = fromTable.lv.positions.find((p) => p.key === fromTable.keys[0]);
    expect(first?.source.quantity).toBe(10);
    expect(first?.unitPrice).toBe(5);
  });

  it('refuses a table without a header rather than guessing columns', () => {
    const r = readClipboard('1.01.0010\tEstrich\t12,5\tm²');
    expect(r.ok).toBe(false);
  });

  it('cut and paste in the same LV moves the same position back to life', () => {
    const c = clipboardFrom(lv(), ['flaechen:a'], 'ausschneiden', 'Workflow A');
    const cut = ok(deletePositions(lv(), ['flaechen:a'], AM)).lv;
    const parsed = readClipboard(c.json);
    if (!parsed.ok) throw new Error(parsed.grund);
    const r = ok(insert(cut, parsed, { title: '02' }, { quelle: 'Workflow A' }));
    const a = r.lv.positions.find((p) => p.key === 'flaechen:a');
    expect(a?.title).toBe('02');
    expect(a?.flags.isRemoved).toBeUndefined();
    expect(a?.module).toBe('flaechen');
  });
});

describe('undo / redo', () => {
  it('undoes and redoes, storing only what changed', () => {
    const before = lv();
    const after = ok(deletePositions(before, ['flaechen:b'], AM)).lv;
    const step = historyStep(before, after, 'Löschen', AM);
    expect(step.before.positions).toHaveLength(1);
    let history = rememberStep({ undo: [], redo: [] }, step);
    const undone = undo(after, history);
    expect(
      undone?.lv.positions.find((p) => p.key === 'flaechen:b')?.flags.isRemoved,
    ).toBeUndefined();
    history = undone?.verlauf ?? history;
    const redone = redo(undone?.lv ?? after, history);
    expect(redone?.lv.positions.find((p) => p.key === 'flaechen:b')?.flags.isRemoved).toBe(true);
  });

  it('undo after a regeneration keeps the generator values and restores the manual layer', () => {
    const before = lv();
    const moved = ok(movePositions(before, ['flaechen:d'], { title: '01', index: 0 })).lv;
    const step = historyStep(before, moved, 'Verschieben', AM);
    const regenerated: Lv = {
      ...moved,
      positions: moved.positions.map((p) =>
        p.key === 'flaechen:d' ? { ...p, source: { ...p.source, quantity: 99 } } : p,
      ),
    };
    const undone = undo(regenerated, { undo: [step], redo: [] });
    const d = undone?.lv.positions.find((p) => p.key === 'flaechen:d');
    expect(d?.oz).toBe('1.02.0010');
    expect(d?.source.quantity).toBe(99);
  });

  it('is bounded', () => {
    let history = { undo: [], redo: [] } as Parameters<typeof rememberStep>[0];
    for (let i = 0; i < 40; i += 1)
      history = rememberStep(history, historyStep(lv(), lv(), `${i}`, AM), 30);
    expect(history.undo).toHaveLength(30);
    expect(history.undo[0]?.label).toBe('10');
  });
});
