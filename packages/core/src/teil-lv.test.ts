import {
  DEFAULT_OZ_MASK,
  emptyProject,
  maskForOutline,
  type Position,
  type Project,
} from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { holdLvLayer, lvBlockOnTop, lvLayerOf, releaseLvLayer, storeLvLayer } from './lv-layers.js';
import { carryManual } from './merge.js';
import {
  joinTeilLvs,
  nestTeilLv,
  teilLvAsSource,
  teilLvOfPosition,
  teilLvRefusal,
} from './teil-lv.js';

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

const manual = (value: number, original: number) => ({
  quantity: { value, original, date: '2026-12-10T10:00:00.000Z', reason: 'fiktiv' },
});

const floors = {
  from: { block: 'wf-a/lv-3', name: 'Teil-LV Böden' },
  titles: [
    { key: '1', name: 'Bodenbelag' },
    { key: '1.01', name: 'Beläge' },
  ],
  positions: [
    pos('a', '1.01.0010', '1.01', { overrides: manual(12, 10) }),
    pos('gone', '1.01.0020', '1.01', { flags: { isRemoved: true } }),
  ],
};
const doors = {
  from: { block: 'wf-b/lv-4', name: 'Teil-LV Türen' },
  titles: [{ key: '1', name: 'Türen' }],
  positions: [pos('b', '1.0010', '1')],
};

describe('teilLvAsSource', () => {
  it('takes what was set by hand as the source value and leaves the manual layer in the Teil-LV', () => {
    const p = teilLvAsSource(
      pos('a', '1.0010', '1', {
        overrides: manual(12, 10),
        manual: true,
        manualPrice: { value: 7, original: 5, date: 'x', reason: 'fiktiv' },
        unitPrice: 7,
        marks: [{ id: 'm1', text: 'prüfen', at: 'x' } as never],
        kind: 'bedarf',
        withTotal: false,
      }),
    );
    expect(p.source.quantity).toBe(12);
    expect(p.overrides).toEqual({});
    expect(p.unitPrice).toBe(7);
    expect(p.manualPrice).toBeUndefined();
    expect(p.manual).toBeUndefined();
    expect(p.marks).toBeUndefined();
    expect(p.kindSource).toEqual({ kind: 'bedarf', withTotal: false });
  });

  it('keeps a missing quantity missing, never 0', () => {
    expect(teilLvAsSource(pos('m', '1.0010', '1', { quantityMissing: true })).quantityMissing).toBe(
      true,
    );
    expect(
      teilLvAsSource(pos('m', '1.0010', '1', { quantityMissing: true, overrides: manual(3, 0) }))
        .quantityMissing,
    ).toBeUndefined();
  });
});

describe('joinTeilLvs', () => {
  it('puts each Teil-LV under a Gliederungspunkt of its own on the top level, named after it, keys kept', () => {
    const r = joinTeilLvs([], [floors, doors], 'LV Bodenbelag');
    expect(r.refused).toEqual([]);
    expect(r.nested[0]?.titles).toEqual([
      { key: '1', name: 'Teil-LV Böden' },
      { key: '1.1', name: 'Bodenbelag' },
      { key: '1.1.01', name: 'Beläge' },
    ]);
    expect(r.nested[0]?.positions.map((p) => [p.key, p.oz, p.title, p.source.quantity])).toEqual([
      ['a', '1.1.01.0010', '1.1.01', 12],
    ]);
    expect(r.nested[1]?.positions.map((p) => [p.key, p.oz])).toEqual([['b', '2.1.0010']]);
    expect(r.joined.map((j) => [j.key, j.name])).toEqual([
      ['1', 'Teil-LV Böden'],
      ['2', 'Teil-LV Türen'],
    ]);
    expect(teilLvOfPosition(r.joined, 'b')?.name).toBe('Teil-LV Türen');
    expect(teilLvOfPosition(r.joined, 'x')).toBeNull();
  });

  it('comes after the Gliederungspunkte the LV already has', () => {
    const r = joinTeilLvs([{ key: '1' }, { key: '1.01' }], [doors], 'LV');
    expect(r.joined[0]?.key).toBe('2');
  });

  it('reports a Teil-LV with four levels and does not join it, never cut', () => {
    const deep = {
      from: { block: 'wf-c/lv-5', name: 'Teil-LV Tief' },
      titles: [
        { key: '1', name: 'a' },
        { key: '1.1', name: 'b' },
        { key: '1.1.1', name: 'c' },
        { key: '1.1.1.1', name: 'd' },
      ],
      positions: [pos('d', '1.1.1.1.0010', '1.1.1.1')],
    };
    expect(teilLvRefusal(deep, 'LV Bodenbelag')).toMatch(
      /^„Teil-LV Tief“ ist nicht in „LV Bodenbelag“ übernommen: es hat 4 Gliederungsebenen/,
    );
    const r = joinTeilLvs([], [deep, doors], 'LV Bodenbelag');
    expect(r.refused.map((x) => x.block)).toEqual(['wf-c/lv-5']);
    expect(r.joined.map((j) => [j.key, j.name])).toEqual([['1', 'Teil-LV Türen']]);
    expect(
      teilLvRefusal(
        { ...deep, titles: deep.titles.slice(0, 3), positions: [pos('d', '1.1.1.0010', '1.1.1')] },
        'LV',
      ),
    ).toBeNull();
  });

  it('says when texts beside the Gliederungspunkte of a Teil-LV stay there', () => {
    const r = joinTeilLvs(
      [],
      [{ ...doors, outlineTexts: [{ id: 't1', slot: 0, text: 'x' }] }],
      'LV',
    );
    expect(r.textsLeftOut).toEqual(['Teil-LV Türen']);
  });

  it('turns a value changed in both into exactly one Conflict in the joined LV (carryManual)', () => {
    const joined = nestTeilLv(floors, '1');
    // The joined LV had the Teil-LV's source 10 under its own manual value 15.
    const existing = [
      {
        ...joined.positions[0],
        source: { ...joined.positions[0]!.source, quantity: 10 },
        overrides: manual(15, 10),
      } as Position,
    ];
    const next = carryManual(joined, existing, joined.titles);
    const a = next.positions.find((p) => p.key === 'a');
    expect(a?.conflicts).toEqual({ quantity: { source: 12, manual: 15 } });
    expect(next.positions.filter((p) => Object.keys(p.conflicts).length > 0)).toHaveLength(1);
  });
});

describe('maskForOutline', () => {
  it('adds the new levels on top and keeps the old ones below', () => {
    expect(
      maskForOutline(DEFAULT_OZ_MASK, [{ key: '1' }, { key: '1.1' }, { key: '1.1.01' }]),
    ).toEqual({ ...DEFAULT_OZ_MASK, headings: [1, 1, 2] });
    expect(
      maskForOutline({ ...DEFAULT_OZ_MASK, headingSteps: [1, 10] }, [{ key: '1.1.01' }])
        ?.headingSteps,
    ).toEqual([1, 1, 10]);
    expect(maskForOutline(DEFAULT_OZ_MASK, [{ key: '1.01' }])).toBeNull();
  });
});

describe('the manual layer per LV block', () => {
  const project = (): Project => ({
    ...emptyProject('Lindenhof (fiktiv)'),
    titles: [{ key: '1', name: 'Haupt' }],
    positions: [pos('main', '1.0010', '1')],
    lvLayers: [
      {
        block: 'wf-a/lv-3',
        titles: [{ key: '1', name: 'Teil' }],
        positions: [pos('a', '1.0010', '1')],
      },
    ],
  });

  it('holds a Teil-LV in the LV fields and releases it as it was written', () => {
    const held = holdLvLayer(project(), 'wf-a/lv-3', 'wf-m/lv');
    expect(held.lvHeld).toEqual({ block: 'wf-a/lv-3', main: 'wf-m/lv' });
    expect(held.positions.map((p) => p.key)).toEqual(['a']);
    expect(lvBlockOnTop(held, 'wf-m/lv')).toBe('wf-a/lv-3');
    expect(lvLayerOf(held, 'wf-m/lv', 'wf-m/lv')?.positions.map((p) => p.key)).toEqual(['main']);
    const edited = { ...held, positions: [pos('a', '1.0010', '1', { overrides: manual(12, 10) })] };
    const back = releaseLvLayer(edited);
    expect(back.lvHeld).toBeUndefined();
    expect(back.positions.map((p) => p.key)).toEqual(['main']);
    expect(back.lvLayers?.map((l) => l.block)).toEqual(['wf-a/lv-3']);
    expect(back.lvLayers?.[0]?.positions[0]?.overrides.quantity?.value).toBe(12);
    expect(releaseLvLayer(back)).toBe(back);
  });

  it('holding the main LV or another Teil-LV moves only what has to move', () => {
    const held = holdLvLayer(project(), 'wf-a/lv-3', 'wf-m/lv');
    expect(holdLvLayer(held, 'wf-m/lv', 'wf-m/lv').positions.map((p) => p.key)).toEqual(['main']);
    const other = holdLvLayer(held, 'wf-b/lv-4', 'wf-m/lv');
    expect(other.positions).toEqual([]);
    expect(other.lvHeld?.block).toBe('wf-b/lv-4');
    expect(
      releaseLvLayer(other)
        .lvLayers?.map((l) => l.block)
        .sort(),
    ).toEqual(['wf-a/lv-3', 'wf-b/lv-4']);
  });

  it('keeps a run of a Teil-LV as its layer, in place when it is held, never the main LV', () => {
    const lv = {
      block: 'wf-a/lv-3',
      titles: [{ key: '1', name: 'Teil' }],
      positions: [pos('a2', '1.0010', '1')],
    };
    expect(storeLvLayer(project(), lv, 'wf-m/lv').lvLayers?.[0]?.positions[0]?.key).toBe('a2');
    expect(storeLvLayer(project(), { ...lv, block: 'wf-m/lv' }, 'wf-m/lv')).toEqual(project());
    const held = storeLvLayer(holdLvLayer(project(), 'wf-a/lv-3', 'wf-m/lv'), lv, 'wf-m/lv');
    expect(held.positions[0]?.key).toBe('a2');
  });
});
