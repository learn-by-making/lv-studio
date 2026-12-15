import type { LvStand, Position, Title } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import {
  changesSinceStand,
  compareLv,
  compareStands,
  differenceWords,
  lastStandOf,
  positionOfStand,
  standContentOf,
  standPositionOf,
  standsOfBlock,
  takeStand,
} from './index.js';

/** A fictional position of the data model. */
function pos(
  key: string,
  oz: string,
  shortText: string,
  quantity: number,
  more: Partial<Position> = {},
): Position {
  return {
    key,
    oz,
    title: '1.01',
    unit: 'm²',
    source: { shortText, longText: `${shortText}, Langtext`, quantity },
    unitPrice: null,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    ...more,
  };
}

const titles: Title[] = [
  { key: '1', name: 'Bodenbelagsarbeiten' },
  { key: '1.01', name: 'Untergrund' },
];

const lvNow = () => ({
  titles,
  positions: [
    pos('m:a', '1.01.0010', 'Untergrund prüfen', 120),
    pos('m:b', '1.01.0020', 'Spachtelung 2 mm', 80, { unitPrice: 12.5 }),
    pos('m:c', '1.01.0030', 'Grundierung', 0, { quantityMissing: true }),
  ],
});

const A = 'wf-lv/lv';

describe('a Stand of an LV', () => {
  it('keeps the values that leave the house, a manual value as the value, missing as null, never 0', () => {
    const p = pos('m:a', '1.01.0010', 'Untergrund prüfen', 120, {
      overrides: {
        quantity: { value: 130, original: 120, date: '2026-12-10T08:00:00.000Z', reason: 'Aufmaß' },
      },
    });
    expect(standPositionOf(p)).toMatchObject({
      key: 'm:a',
      quantity: 130,
      shortText: 'Untergrund prüfen',
      unitPrice: null,
    });
    expect(standPositionOf(lvNow().positions[2] as Position).quantity).toBeNull();
    expect(
      standPositionOf(pos('t:1', '1.01.0040', 'Hinweis', 0, { kind: 'text' })).quantity,
    ).toBeNull();
  });

  it('leaves out removed positions and copies what it keeps', () => {
    const lv = lvNow();
    lv.positions.push(pos('m:x', '1.01.0050', 'Entfernt', 1, { flags: { isRemoved: true } }));
    const c = standContentOf(lv);
    expect(c.positions.map((p) => p.key)).toEqual(['m:a', 'm:b', 'm:c']);
    expect(c.titles).not.toBe(titles);
    expect(c.titles).toEqual(titles);
  });

  it('is taken with a name, numbered, keyed by its LV block; the Stände before are untouched', () => {
    const one = takeStand(undefined, {
      block: A,
      name: ' Versand 1 ',
      origin: 'lv-ausgeben',
      at: '2026-12-10T08:00:00.000Z',
      lv: lvNow(),
    });
    if (!one.ok || !one.stand) throw new Error('kein Stand');
    expect(one.stand).toMatchObject({
      id: 's1',
      block: A,
      name: 'Versand 1',
      origin: 'lv-ausgeben',
    });
    const before = structuredClone(one.stands);
    const two = takeStand(one.stands, {
      block: 'wf-other/lv',
      name: 'Teil',
      origin: 'von-hand',
      at: '2026-12-10T09:00:00.000Z',
      lv: lvNow(),
    });
    if (!two.ok || !two.stand) throw new Error('kein Stand');
    expect(two.stand.id).toBe('s2');
    expect(one.stands).toEqual(before);
    expect(two.stands[0]).toBe(one.stands[0]);
    expect(standsOfBlock(two.stands, A).map((s) => s.id)).toEqual(['s1']);
    expect(lastStandOf(two.stands, 'wf-other/lv')?.name).toBe('Teil');
    expect(lastStandOf(two.stands, 'wf-none/lv')).toBeUndefined();
  });

  it('is refused without a name, without a block or without positions', () => {
    expect(
      takeStand([], { block: A, name: '  ', origin: 'von-hand', at: 'x', lv: lvNow() }),
    ).toEqual({ ok: false, reason: 'Ein Stand braucht einen Namen.' });
    expect(
      takeStand([], { block: '', name: 'n', origin: 'von-hand', at: 'x', lv: lvNow() }).ok,
    ).toBe(false);
    expect(
      takeStand([], {
        block: A,
        name: 'n',
        origin: 'von-hand',
        at: 'x',
        lv: { titles, positions: [] },
      }).ok,
    ).toBe(false);
  });

  it('at „LV ausgeben“ the same LV again is no new Stand; by hand it always is', () => {
    const one = takeStand([], {
      block: A,
      name: 'X83',
      origin: 'lv-ausgeben',
      at: 'a',
      lv: lvNow(),
    });
    if (!one.ok) throw new Error(one.reason);
    const again = takeStand(one.stands, {
      block: A,
      name: 'PDF',
      origin: 'lv-ausgeben',
      at: 'b',
      lv: lvNow(),
      skipWhenSame: true,
    });
    expect(again).toMatchObject({ ok: true, stand: null });
    const hand = takeStand(one.stands, {
      block: A,
      name: 'Von Hand',
      origin: 'von-hand',
      at: 'c',
      lv: lvNow(),
    });
    expect(hand.ok && hand.stands.length).toBe(2);
  });

  it('reads back as positions with a missing quantity missing, not 0', () => {
    const p = positionOfStand(standPositionOf(lvNow().positions[2] as Position));
    expect(p.quantityMissing).toBe(true);
  });
});

describe('against the last Stand', () => {
  const taken = () => {
    const r = takeStand([], {
      block: A,
      name: 'Versand 1',
      origin: 'lv-ausgeben',
      at: '2026-12-10T08:00:00.000Z',
      lv: lvNow(),
    });
    if (!r.ok) throw new Error(r.reason);
    return r.stands;
  };

  it('no Stand: nothing to show', () => {
    expect(changesSinceStand([], A, lvNow())).toBeNull();
  });

  it('marks exactly what changed: new, changed with which values, gone; a renumbered position is the same by its key', () => {
    const stands = taken();
    const now = lvNow();
    now.positions = [
      // moved and renumbered: same key, only the OZ differs
      pos('m:a', '1.01.0020', 'Untergrund prüfen', 120),
      // a new price and a new quantity
      pos('m:b', '1.01.0010', 'Spachtelung 2 mm', 85, { unitPrice: 13 }),
      // new; m:c is gone
      pos('m:d', '1.01.0030', 'Grundierung', 40),
    ];
    const c = changesSinceStand(stands, A, now);
    if (!c) throw new Error('kein Stand');
    expect(c.counts).toEqual({ neu: 1, geaendert: 2, weg: 1, gleich: 0 });
    expect(c.byKey.get('m:a')).toMatchObject({ status: 'geaendert', differences: ['oz'] });
    expect(c.byKey.get('m:b')?.differences.sort()).toEqual(['ep', 'menge', 'oz']);
    expect(c.byKey.get('m:d')).toEqual({ status: 'neu', differences: [], before: null });
    expect(c.gone.map((p) => p.key)).toEqual(['m:c']);
    expect(differenceWords(['ep', 'menge', 'oz'])).toBe('OZ, Menge, EP');
  });

  it('the same LV: nothing changed', () => {
    const c = changesSinceStand(taken(), A, lvNow());
    expect(c?.byKey.size).toBe(0);
    expect(c?.counts).toEqual({ neu: 0, geaendert: 0, weg: 0, gleich: 3 });
  });

  it('a missing quantity stays missing on both sides: not a change to 0', () => {
    const c = changesSinceStand(taken(), A, lvNow());
    expect(c?.byKey.has('m:c')).toBe(false);
  });

  it('two Stände compare by key; the comparison of two foreign LVs is as before', () => {
    const one = taken();
    const now = lvNow();
    (now.positions[0] as Position).source.shortText = 'Untergrund prüfen und reinigen';
    const two = takeStand(one, {
      block: A,
      name: 'Versand 2',
      origin: 'lv-ausgeben',
      at: '2026-12-11T08:00:00.000Z',
      lv: now,
    });
    if (!two.ok || !two.stand) throw new Error('kein Stand');
    const cmp = compareStands(one[0] as LvStand, two.stand);
    expect(cmp.counts.geaendert).toBe(1);
    expect(cmp.pairs.every((p) => p.assignment === 'key')).toBe(true);
    // Without options nothing pairs by key and no price is read.
    const plain = compareLv(
      { name: 'a', titles, positions: lvNow().positions },
      { name: 'b', titles, positions: lvNow().positions },
    );
    expect(plain.pairs.every((p) => p.assignment === 'oz')).toBe(true);
    expect(plain.pairs[0]?.left).not.toHaveProperty('unitPrice');
  });
});

describe('a formatted text in a Stand (NE12)', () => {
  it('is held in plain words, a field with the value it had at that moment', () => {
    const text = { kind: 'text' as const };
    const lv = {
      titles: [{ key: '1.01', name: 'Boden' }] as Title[],
      positions: [pos('h', '1.01.0005', 'Hinweis', 0, { ...text, source: { shortText: 'Hinweis', longText: '{{ul}}{{b}}Zufahrt{{/b}} für {{Feld:bauvorhaben}}', quantity: 0 } })],
      outlineTexts: [{ id: 't1', slot: 0, text: '{{b}}Vorab{{/b}}: {{Feld:auftraggeber}}' }],
      fields: { bauvorhaben: { label: 'Bauvorhaben', value: 'Kita (fiktiv)' }, auftraggeber: { label: 'Auftraggeber', value: '' } },
    };
    const held = standContentOf(lv);
    expect(held.positions[0]?.longText).toBe('• Zufahrt für Kita (fiktiv)');
    expect(held.outlineTexts?.[0]?.text).toBe('Vorab: [Auftraggeber fehlt]');
  });
});
