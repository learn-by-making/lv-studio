import {
  DEFAULT_OZ_MASK,
  normalizeOzMask,
  type OzMask,
  type Position,
  splitOz,
  type Title,
} from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import {
  deleteTitle,
  type EditResult,
  insertPosition,
  insertTitle,
  type Lv,
  movePositions,
  moveTitle,
  renameTitle,
  renumber,
  undo,
  historyStep,
  rememberStep,
} from './lvedit.js';

const AM = '2026-11-12T10:00:00.000Z';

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

function ok(r: EditResult): Extract<EditResult, { ok: true }> {
  if (!r.ok) throw new Error(r.grund);
  return r;
}

const ozOf = (lv: Lv, key: string) => lv.positions.find((p) => p.key === key)?.oz;

/** Under the level-1 Gliederungspunkt 1: one with positions 10, 20, 30 and a second with 10. */
function flat(): Lv {
  return {
    titles: [
      { key: '1', name: 'Ausbau' },
      { key: '1.01', name: 'Boden' },
      { key: '1.02', name: 'Maler' },
    ],
    positions: [
      pos('a', '1.01.0010', '1.01'),
      pos('b', '1.01.0020', '1.01'),
      pos('c', '1.01.0030', '1.01'),
      pos('d', '1.02.0010', '1.02'),
    ],
  };
}

describe('the mask (gbn/23)', () => {
  it('reads a stored mask, the default where it has none, and splits an OZ into its Gliederungspunkt and position', () => {
    expect(normalizeOzMask(undefined)).toEqual(DEFAULT_OZ_MASK);
    expect(normalizeOzMask({ headings: [2, 2], position: 4, step: 1 })).toEqual({ headings: [2, 2], position: 4, step: 1 });
    expect(normalizeOzMask({ headings: [1, 2, 2, 2, 2], position: 4, step: 10 }).headings).toEqual(DEFAULT_OZ_MASK.headings);
    expect(splitOz('1.01.0010')).toEqual({ title: '1.01', position: '0010' });
  });
});

describe('moves with auto-renumbering off and on', () => {
  it('off: the moved position slots into the gap, the others keep their OZ', () => {
    const r = ok(movePositions(flat(), ['c'], { title: '1.01', index: 1 }, { autoNumbering: false }));
    expect(ozOf(r.lv, 'a')).toBe('1.01.0010');
    expect(ozOf(r.lv, 'b')).toBe('1.01.0020');
    expect(ozOf(r.lv, 'c')).toBe('1.01.0015');
  });

  it('on: the target title is numbered again in steps of 10', () => {
    const r = ok(movePositions(flat(), ['c'], { title: '1.01', index: 1 }, { autoNumbering: true }));
    expect([ozOf(r.lv, 'a'), ozOf(r.lv, 'c'), ozOf(r.lv, 'b')]).toEqual(['1.01.0010', '1.01.0020', '1.01.0030']);
  });
});

describe('Neu durchnummerieren, 1er and 10er', () => {
  const gapped = (): Lv => ({
    ...flat(),
    positions: [
      pos('a', '1.01.0013', '1.01'),
      pos('b', '1.01.0055', '1.01'),
      pos('c', '1.01.0090', '1.01'),
      pos('d', '1.02.0007', '1.02'),
    ],
  });

  it('10er: 10, 20, … (there is no fixed OZ any more, gbn/23)', () => {
    const r = ok(renumber(gapped(), { mask: { ...DEFAULT_OZ_MASK, step: 10 } }));
    expect([ozOf(r.lv, 'a'), ozOf(r.lv, 'b'), ozOf(r.lv, 'c'), ozOf(r.lv, 'd')]).toEqual([
      '1.01.0010',
      '1.01.0020',
      '1.01.0030',
      '1.02.0010',
    ]);
  });

  it('1er: 1, 2, …', () => {
    const r = ok(renumber(gapped(), { mask: { ...DEFAULT_OZ_MASK, step: 1 } }));
    expect([ozOf(r.lv, 'a'), ozOf(r.lv, 'b'), ozOf(r.lv, 'd')]).toEqual(['1.01.0001', '1.01.0002', '1.02.0001']);
  });

  it('is one undo step', () => {
    const before = gapped();
    const r = ok(renumber(before, { mask: { ...DEFAULT_OZ_MASK, step: 10 } }));
    const history = rememberStep({ undo: [], redo: [] }, historyStep(before, r.lv, r.text, AM));
    const back = undo(r.lv, history);
    expect(back?.lv.positions.map((p) => p.oz)).toEqual(before.positions.map((p) => p.oz));
  });
});

const TWO: OzMask = { headings: [2], position: 4, step: 10 };
const TITLE_SUB: OzMask = { headings: [2, 2], position: 4, step: 10 };
const FOUR: OzMask = { headings: [1, 2, 2], position: 4, step: 10 };
const FIVE: OzMask = { headings: [1, 2, 2, 2], position: 4, step: 10 };

describe('masks with one to four outline levels', () => {
  it('2 levels: Titel.Position', () => {
    const lv: Lv = { titles: [{ key: '01', name: 'Boden' }], positions: [pos('a', '01.0010', '01'), pos('b', '01.0020', '01')] };
    const r = ok(insertPosition(lv, { title: '01' }, { shortText: 'neu' }, { mask: TWO }));
    const added = r.lv.positions.find((p) => p.manual);
    expect(added?.oz).toBe('01.0030');
    const again = ok(renumber(lv, { mask: { ...TWO, step: 1 } }));
    expect(again.lv.positions.map((p) => p.oz)).toEqual(['01.0001', '01.0002']);
  });

  it('3 levels Titel/Untertitel: create, rename, move, delete', () => {
    let lv: Lv = { titles: [], positions: [] };
    lv = ok(insertTitle(lv, 0, 'Innen', { mask: TITLE_SUB })).lv;
    lv = ok(insertTitle(lv, 1, 'Außen', { mask: TITLE_SUB })).lv;
    expect(lv.titles.map((t) => t.key)).toEqual(['01', '02']);
    lv = ok(insertTitle(lv, 0, 'Wand', { mask: TITLE_SUB }, '01')).lv;
    lv = ok(insertTitle(lv, 1, 'Decke', { mask: TITLE_SUB }, '01')).lv;
    expect(lv.titles.map((t) => t.key)).toEqual(['01', '01.01', '01.02', '02']);
    const withPos = ok(insertPosition(lv, { title: '01.02' }, { shortText: 'Anstrich' }, { mask: TITLE_SUB })).lv;
    expect(withPos.positions[0]?.oz).toBe('01.02.0010');
    // a title with Untertitel takes no positions; a title with positions takes no Untertitel
    expect(insertPosition(withPos, { title: '01' }, { shortText: 'x' }, { mask: TITLE_SUB }).ok).toBe(false);
    expect(insertTitle(withPos, 0, 'x', { mask: TITLE_SUB }, '01.02').ok).toBe(false);
    // move Untertitel „Decke" up: keys and the position's OZ follow
    const moved = ok(moveTitle(withPos, '01.02', 0, { mask: TITLE_SUB })).lv;
    expect(moved.titles.map((t) => `${t.key} ${t.name}`)).toEqual(['01 Innen', '01.01 Decke', '01.02 Wand', '02 Außen']);
    expect(moved.positions[0]?.oz).toBe('01.01.0010');
    // move the Untertitel under the other Titel
    const under = ok(moveTitle(moved, '01.01', 0, { mask: TITLE_SUB }, '02')).lv;
    expect(under.titles.map((t) => t.key)).toEqual(['01', '01.01', '02', '02.01']);
    expect(under.positions[0]?.oz).toBe('02.01.0010');
    // rename; delete is refused while positions are in it
    expect(ok(renameTitle(under, '02', 'Fassade')).lv.titles.find((t) => t.key === '02')?.name).toBe('Fassade');
    expect(deleteTitle(under, '02').ok).toBe(false);
    expect(ok(deleteTitle(under, '01')).lv.titles.map((t) => t.key)).toEqual(['02', '02.01']);
    // renumber with titles: whole LV again
    const all = ok(renumber(under, { mask: { ...TITLE_SUB, step: 1 }, title: true }));
    expect(all.lv.positions[0]?.oz).toBe('02.01.0001');
  });

  it('3 levels, the first what was the Los: it is a Gliederungspunkt like the others', () => {
    const lv: Lv = {
      titles: [
        { key: '1', name: 'Ausbau' },
        { key: '1.01', name: 'Innen' },
        { key: '1.01.01', name: 'Wand' },
      ],
      positions: [pos('a', '1.01.01.0010', '1.01.01'), pos('b', '1.01.01.0020', '1.01.01')],
    };
    expect(splitOz('1.01.01.0010', FOUR)).toEqual({ title: '1.01.01', position: '0010' });
    const r = ok(insertPosition(lv, { title: '1.01.01', index: 0 }, { shortText: 'neu' }, { mask: FOUR, autoNumbering: true }));
    expect(r.lv.positions.map((p) => p.oz)).toEqual(['1.01.01.0010', '1.01.01.0020', '1.01.01.0030']);
    const t = ok(insertTitle(lv, 1, 'Boden', { mask: FOUR }, '1.01')).lv;
    expect(t.titles.map((x: Title) => x.key)).toEqual(['1', '1.01', '1.01.01', '1.01.02']);
  });

  it('4 levels: a position on the fourth, numbered and moved like any other', () => {
    const lv: Lv = {
      titles: [
        { key: '1', name: 'Haus A' },
        { key: '1.01', name: 'Innen' },
        { key: '1.01.01', name: 'EG' },
        { key: '1.01.01.01', name: 'Wand' },
      ],
      positions: [pos('a', '1.01.01.01.0010', '1.01.01.01')],
    };
    expect(splitOz('1.01.01.01.0010', FIVE)).toEqual({ title: '1.01.01.01', position: '0010' });
    expect(splitOz('1.01.01.01.01.0010', FIVE)).toBeNull();
    const r = ok(insertPosition(lv, { title: '1.01.01.01' }, { shortText: 'neu' }, { mask: FIVE }));
    expect(r.lv.positions.map((p) => p.oz)).toEqual(['1.01.01.01.0010', '1.01.01.01.0020']);
    const t = ok(insertTitle(lv, 1, 'Decke', { mask: FIVE }, '1.01.01')).lv;
    expect(t.titles.map((x: Title) => x.key)).toEqual(['1', '1.01', '1.01.01', '1.01.01.01', '1.01.01.02']);
    expect(insertTitle(lv, 0, 'zu tief', { mask: FIVE }, '1.01.01.01').ok).toBe(false);
  });
});

describe('texts beside Gliederungspunkte (gbn/23) through the edits', () => {
  const withTexts = (): Lv => ({
    ...flat(),
    outlineTexts: [
      { id: 't1', slot: 0, text: 'Vorbemerkungen zum LV' },
      { id: 't2', parent: '1', slot: 1, text: 'Zwischen Boden und Maler' },
    ],
  });

  it('a text follows its heading when the headings are renumbered, and every other edit carries it', () => {
    const lv: Lv = { ...withTexts(), titles: [...withTexts().titles, { key: '2', name: 'Außen' }] };
    const moved = ok(moveTitle(lv, '2', 0));
    expect(moved.lv.titles.map((t) => t.key)).toEqual(['1', '2', '2.01', '2.02']);
    expect(moved.lv.outlineTexts).toEqual([
      { id: 't1', slot: 0, text: 'Vorbemerkungen zum LV' },
      { id: 't2', parent: '2', slot: 1, text: 'Zwischen Boden und Maler' },
    ]);
    expect(ok(movePositions(withTexts(), ['c'], { title: '1.02' })).lv.outlineTexts).toEqual(withTexts().outlineTexts);
    expect(ok(renumber(withTexts(), { mask: { ...DEFAULT_OZ_MASK, step: 1 }, title: true })).lv.outlineTexts).toEqual(withTexts().outlineTexts);
  });

  it('one undo step brings the texts back with the headings', () => {
    const lv: Lv = { ...withTexts(), titles: [...withTexts().titles, { key: '2', name: 'Außen' }] };
    const r = ok(moveTitle(lv, '2', 0));
    const back = undo(r.lv, rememberStep({ undo: [], redo: [] }, historyStep(lv, r.lv, r.text, AM)));
    expect(back?.lv.titles).toEqual(lv.titles);
    expect(back?.lv.outlineTexts).toEqual(lv.outlineTexts);
  });

  it('deleting the heading of a text keeps the text, on the top level', () => {
    const lv: Lv = { ...withTexts(), titles: [...withTexts().titles, { key: '2', name: 'Leer' }], outlineTexts: [{ id: 't3', parent: '2', slot: 0, text: 'unter Leer' }] };
    expect(ok(deleteTitle(lv, '2')).lv.outlineTexts).toEqual([{ id: 't3', slot: 1, text: 'unter Leer' }]);
  });
});
