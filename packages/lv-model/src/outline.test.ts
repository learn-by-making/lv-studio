import { describe, expect, it } from 'vitest';
import {
  childHeadings,
  headingContent,
  outlineDepth,
  outlineEntries,
  outlineProblems,
  outlineTextsAfterRekey,
  outlineTextsIn,
  unevenOutline,
  unevenOutlineSentence,
} from './outline.js';
import { DEFAULT_OZ_MASK, headingKeyOf, joinOz, MAX_OUTLINE_DEPTH, normalizeOzMask, splitOz } from './oz.js';
import { OutlineText, type Position, Project, SCHEMA_VERSION, type Title, emptyProject } from './schema.js';

/** The Gliederung of gbn/23: up to four levels, a heading holds headings or positions, texts beside headings. */

function pos(key: string, oz: string): Position {
  return {
    key,
    oz,
    title: oz.split('.').slice(0, -1).join('.'),
    unit: 'm²',
    source: { shortText: key, longText: '', quantity: 1 },
    unitPrice: null,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    manual: true,
  };
}

const TITLES: Title[] = [
  { key: '1', name: 'Haus A' },
  { key: '1.01', name: 'Innen' },
  { key: '1.01.01', name: 'EG' },
  { key: '1.01.01.01', name: 'Wände' },
  { key: '1.02', name: 'Außen' },
  { key: '2', name: 'Haus B' },
];
const LV = {
  titles: TITLES,
  positions: [pos('a', '1.01.01.01.0010'), pos('b', '1.02.0010')],
  outlineTexts: [
    { id: 't1', slot: 0, text: 'Vorbemerkungen' },
    { id: 't2', parent: '1', slot: 1, text: 'Zwischen Innen und Außen' },
    { id: 't3', parent: '1', slot: 2, text: 'Nach Außen' },
  ],
};

describe('the outline', () => {
  it('a heading holds Gliederungspunkte, positions or nothing yet; the depth is the number of parts of its key', () => {
    expect(headingContent(LV, '1')).toBe('gliederungspunkte');
    expect(headingContent(LV, '1.01.01.01')).toBe('positionen');
    expect(headingContent(LV, '2')).toBe('leer');
    expect(childHeadings(LV, '1').map((t) => t.key)).toEqual(['1.01', '1.02']);
    expect(outlineDepth(LV)).toBe(4);
    expect(MAX_OUTLINE_DEPTH).toBe(4);
  });

  it('lists headings and the texts beside them in reading order, a text at the start of the LV first', () => {
    expect(outlineEntries(LV).map((e) => (e.kind === 'text' ? `text ${e.text.id} @${e.depth}` : `${e.title.key} @${e.depth}`))).toEqual([
      'text t1 @1',
      '1 @1',
      '1.01 @2',
      '1.01.01 @3',
      '1.01.01.01 @4',
      'text t2 @2',
      '1.02 @2',
      'text t3 @2',
      '2 @1',
    ]);
    expect(outlineTextsIn(LV, '1').map((t) => t.id)).toEqual(['t2', 't3']);
  });

  it('names what is wrong, never repairs it: a fifth level, a missing parent, headings and positions in one, a text beside positions', () => {
    // The positions of LV stand on levels 4 and 2: the only thing said (NE1b.3), nothing is changed.
    expect(outlineProblems(LV)).toEqual([
      'Die Gliederung ist nicht überall gleich tief: Positionen stehen in Gliederungspunkten der Ebene 4, in Gliederungspunkt 1.02 Außen aber schon auf Ebene 2. Die Gliederungstiefe sollte überall gleich sein.',
    ]);
    expect(LV.positions.map((p) => p.title)).toEqual(['1.01.01.01', '1.02']);
    const wrong = {
      titles: [...TITLES, { key: '1.01.01.01.01', name: 'zu tief' }, { key: '3.01', name: 'ohne Eltern' }],
      positions: [...LV.positions, pos('c', '1.01.0010'), pos('d', '9.0010')],
      outlineTexts: [{ id: 'x', parent: '1.02', slot: 0, text: 'neben Positionen' }],
    };
    expect(outlineProblems(wrong)).toEqual([
      'Gliederungspunkt 1.01.01.01.01 stünde auf Ebene 5; ein LV hat höchstens 4 Ebenen.',
      'Gliederungspunkt 1.01 hält Gliederungspunkte und Positionen; er hält entweder das eine oder das andere.',
      'Gliederungspunkt 1.01.01.01 hält Gliederungspunkte und Positionen; er hält entweder das eine oder das andere.',
      'Gliederungspunkt 3.01 hat keinen Gliederungspunkt 3 über sich.',
      'Positionen stehen in Gliederungspunkt 9, den das LV nicht hat.',
      'Ein Text steht neben den Positionen von 1.02; dort steht ein Text zwischen den Positionen.',
      'Die Gliederung ist nicht überall gleich tief: Positionen stehen in Gliederungspunkten der Ebene 4, in 1.01 Innen (Ebene 2), 1.02 Außen (Ebene 2) aber höher. Die Gliederungstiefe sollte überall gleich sein.',
    ]);
  });

  it('positions on one level are even; on different levels the Gliederungspunkte that stand higher are named (NE1b.3)', () => {
    const even = { titles: TITLES, positions: [pos('a', '1.01.01.01.0010')] };
    expect(unevenOutline(even)).toBeNull();
    expect(unevenOutline({ titles: TITLES, positions: [] })).toBeNull();
    // Two levels, positions only on level 2: even.
    const two: Title[] = [{ key: '1', name: 'A' }, { key: '1.01', name: 'Boden' }, { key: '1.02', name: 'Wand' }];
    expect(unevenOutline({ titles: two, positions: [pos('a', '1.01.0010'), pos('b', '1.02.0010')] })).toBeNull();
    // A level inserted under 1.01 only: its positions go one deeper, 1.02 stays; reported, not repaired.
    const three: Title[] = [...two.slice(0, 2), { key: '1.01.01', name: 'EG' }, two[2] as Title];
    const lv = { titles: three, positions: [pos('a', '1.01.01.0010'), pos('b', '1.02.0010')] };
    const u = unevenOutline(lv);
    expect(u).toEqual({ depth: 3, shallow: [{ key: '1.02', name: 'Wand', depth: 2 }] });
    expect(unevenOutlineSentence(u as NonNullable<typeof u>)).toBe(
      'Die Gliederung ist nicht überall gleich tief: Positionen stehen in Gliederungspunkten der Ebene 3, in Gliederungspunkt 1.02 Wand aber schon auf Ebene 2. Die Gliederungstiefe sollte überall gleich sein.',
    );
    // A removed position does not count: what is left stands on one level.
    const gone = { ...pos('b', '1.02.0010'), flags: { isRemoved: true } };
    expect(unevenOutline({ titles: three, positions: [pos('a', '1.01.01.0010'), gone] })).toBeNull();
  });

  it('a text follows its heading when keys change; one whose heading is gone goes to the end of the top level', () => {
    const titles: Title[] = [{ key: '2', name: 'Haus A' }, { key: '2.01', name: 'Innen' }];
    const moved = outlineTextsAfterRekey(LV.outlineTexts, new Map([['1', '2']]), titles);
    expect(moved?.map((t) => [t.id, t.parent ?? null, t.slot])).toEqual([
      ['t1', null, 0],
      ['t2', '2', 1],
      ['t3', '2', 2],
    ]);
    const gone = outlineTextsAfterRekey(LV.outlineTexts, new Map(), [{ key: '2', name: 'Haus B' }]);
    expect(gone?.map((t) => [t.id, t.parent ?? null, t.slot])).toEqual([
      ['t1', null, 0],
      ['t2', null, 1],
      ['t3', null, 1],
    ]);
    expect(outlineTextsAfterRekey(undefined, new Map(), titles)).toBeUndefined();
  });

  it('a text beside headings is stored with the project (gbn/23), and a text without a slot is refused', () => {
    const project = { ...emptyProject('Text'), titles: TITLES, outlineTexts: LV.outlineTexts };
    expect(Project.parse(JSON.parse(JSON.stringify(project))).outlineTexts).toEqual(LV.outlineTexts);
    expect(Project.parse(emptyProject('Leer')).outlineTexts).toBeUndefined();
    expect(OutlineText.safeParse({ id: 'x', text: 'ohne Platz' }).success).toBe(false);
    expect(SCHEMA_VERSION).toBe('gbn/24');
  });
});

describe('the OZ of an outline', () => {
  it('an OZ is the key of its heading and the position; up to four levels, a position on any of them', () => {
    const four = { headings: [1, 2, 2, 2], position: 4, step: 10 };
    expect(splitOz('1.01.01.01.0010', four)).toEqual({ title: '1.01.01.01', position: '0010' });
    expect(splitOz('1.0010', four)).toEqual({ title: '1', position: '0010' });
    expect(splitOz('1.01.01.01.01.0010', four)).toBeNull();
    expect(joinOz({ title: '1.1.1', position: 10 }, four)).toBe('1.01.01.0010');
  });

  it('a generator’s lot and title go under the level-1 heading of the lot where the mask has a level more than the title key (GL.6)', () => {
    expect(headingKeyOf('1', '01', DEFAULT_OZ_MASK)).toBe('1.01');
    expect(headingKeyOf('6', '01', DEFAULT_OZ_MASK)).toBe('6.01');
    expect(headingKeyOf('1', '01', { headings: [2], position: 4, step: 10 })).toBe('01');
    // No lot level of its own since GL.6: level 1 is numbered by the lot in its own digits.
    expect(headingKeyOf('1', '01', { headings: [2, 2], position: 4, step: 10 })).toBe('01.01');
    expect(headingKeyOf('1', '1.01', DEFAULT_OZ_MASK)).toBe('1.01');
  });

  it('reads a stored mask; one without levels is the default', () => {
    expect(normalizeOzMask({ headings: [2, 2, 2, 2], position: 5, step: 1 })).toEqual({ headings: [2, 2, 2, 2], position: 5, step: 1 });
    expect(normalizeOzMask({ headings: [1, 2, 2, 2, 2], position: 4, step: 10 })).toEqual(DEFAULT_OZ_MASK);
    expect(normalizeOzMask(null)).toEqual(DEFAULT_OZ_MASK);
  });
});
