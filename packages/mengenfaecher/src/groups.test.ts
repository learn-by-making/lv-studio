import type { SourceTable } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import {
  addFilter,
  addFilterColumn,
  addPartColumn,
  confirmGroup,
  demoWallList,
  fanOut,
  groupOf,
  groupToConfirm,
  type QuantityGroup,
  quantityFanPositions,
  readGroups,
  removeFilter,
  removeFilterColumn,
  setFactorValue,
  setGroupFactor,
  suggestGroups,
  whereValue,
} from './index.js';

const table = demoWallList;
const suggested = suggestGroups(table);
const byName = (groups: readonly QuantityGroup[], name: string) => groups.find((g) => g.name === name) as QuantityGroup;

describe('the suggestion for the demo wall list', () => {
  it('is what the block offered before: Beton by the designation, and one group per quantity column', () => {
    expect(suggested.map((g) => [g.name, g.quantity, g.unit])).toEqual([
      ['Beton', 'Wandfläche m²', 'm³'],
      ['Wandfläche', 'Wandfläche m²', 'm²'],
      ['Schalung', 'Schalung m²', 'm²'],
      ['Anschluss oben', 'Anschluss oben m', 'm'],
      ['Anschluss unten', 'Anschluss unten m', 'm'],
    ]);
    const beton = byName(suggested, 'Beton');
    // Only the values a thickness was read from; „Attika“ stays without filter.
    expect(beton.by).toEqual([{ columns: ['Bezeichnung'], values: ['STB-Wand 25', 'STB-Wand 30', 'STB-Wand 20'] }]);
    expect(beton.factors?.map((f) => [f.value, f.factor.value, f.factor.source, f.factor.confirmed])).toEqual([
      ['STB-Wand 25', 0.25, 'vorbelegt', false],
      ['STB-Wand 30', 0.3, 'vorbelegt', false],
      ['STB-Wand 20', 0.2, 'vorbelegt', false],
    ]);
  });

  it('a group without a filter column is one position over all rows', () => {
    const fan = fanOut(table, byName(suggested, 'Anschluss oben'));
    expect(fan.positions).toHaveLength(1);
    expect(fan.positions[0]?.quantity).toBe(210.3);
    expect(fan.rest.rows).toEqual([]);
  });
});

describe('filters', () => {
  it('a filter is a value of the group’s column and yields one position; what no filter takes stays as the rest', () => {
    const beton = byName(suggested, 'Beton');
    const fan = fanOut(table, beton);
    expect(fan.positions.map((p) => [p.combo, p.quantity])).toEqual([
      // 42,50 + 38,20 + 36,00 + 29,80 + 33,40 + 31,90 = 211,80 × 0,25
      [['STB-Wand 25'], 52.95],
      // 51,00 + 47,60 + 26,00 = 124,60 × 0,30
      [['STB-Wand 30'], 37.38],
      // 24,30 + 22,10 + 19,70 + 18,40 = 84,50 × 0,20
      [['STB-Wand 20'], 16.9],
    ]);
    expect(fan.rest.rows).toEqual([12, 13]);
    expect(fan.rest.values).toEqual([{ index: 0, value: 'Attika', count: 2 }]);
  });

  it('the program finds the column of a typed value and takes the table’s spelling', () => {
    expect(whereValue(table, 'sb1')).toEqual([{ column: 'Schalqualität außen', count: 7, value: 'SB1' }]);
    expect(whereValue(table, 'Attika')).toEqual([{ column: 'Bezeichnung', count: 2, value: 'Attika' }]);
    const added = addFilter(byName(suggested, 'Beton'), table, 'attika');
    if (!('group' in added)) throw new Error(added.why);
    expect(added.column).toBe('Bezeichnung');
    expect(added.group.by[0]?.values).toContain('Attika');
    // Its factor is proposed: nothing read, so empty, and the position says why it has no quantity.
    expect(added.group.factors?.find((f) => f.value === 'Attika')?.factor.value).toBeNull();
    const attika = fanOut(table, added.group).positions.find((p) => p.combo[0] === 'Attika');
    expect(attika?.quantity).toBeNull();
    expect(attika?.why).toBe('Dicke für „Attika“ fehlt');
  });

  it('a value in no filter column of the group is refused with where it is', () => {
    const r = addFilter(byName(suggested, 'Beton'), table, 'KG');
    expect('why' in r ? r.why : '').toBe('„KG“ steht in „Geschoss“, nicht in einer Filterspalte von „Beton“.');
    const none = addFilter(byName(suggested, 'Beton'), table, 'XYZ');
    expect('why' in none ? none.why : '').toBe('„XYZ“ steht in keiner Spalte.');
  });

  it('a filter is removed with its factor', () => {
    const beton = removeFilter(byName(suggested, 'Beton'), 0, 'STB-Wand 30');
    expect(beton.by[0]?.values).toEqual(['STB-Wand 25', 'STB-Wand 20']);
    expect(beton.factors?.map((f) => f.value)).toEqual(['STB-Wand 25', 'STB-Wand 20']);
    expect(fanOut(table, beton).rest.rows).toEqual([2, 3, 12, 13, 14]);
  });
});

describe('a second filter column combines (13 Dec 2026)', () => {
  it('„Bezeichnung“ and „Geschoss“ give „Beton STB-Wand 25, KG“', () => {
    let beton = addFilterColumn(byName(suggested, 'Beton'), 'Geschoss');
    for (const v of ['KG', 'EG']) {
      const r = addFilter(beton, table, v);
      if (!('group' in r)) throw new Error(r.why);
      beton = r.group;
    }
    const fan = fanOut(table, beton);
    expect(fan.positions.map((p) => [p.combo.join(' · '), p.quantity])).toEqual([
      ['STB-Wand 25 · KG', 20.18],
      ['STB-Wand 25 · EG', 16.45],
      ['STB-Wand 30 · KG', 37.38],
      ['STB-Wand 20 · EG', 9.28],
    ]);
    // 1. OG and the Attika („Dach“) are not lost: they stay without filter.
    expect(fan.rest.values.map((v) => v.value)).toEqual(['1. OG', 'Attika', 'Dach']);
    const result = quantityFanPositions(table, [beton]);
    expect(result.proposals.map((p) => p.shortText)).toEqual([
      'Beton STB-Wand 25, KG',
      'Beton STB-Wand 25, EG',
      'Beton STB-Wand 30, KG',
      'Beton STB-Wand 20, EG',
    ]);
    expect(result.proposals[0]?.longText).toContain('Bezeichnung: STB-Wand 25\nGeschoss: KG');
    expect(result.proposals[0]?.formula).toBe(
      'Beton = Spalte „Wandfläche m²“ × Dicke 0,25 m (aus „STB-Wand 25“)',
    );
  });

  it('taking the first filter column away keeps the second and proposes the factors anew', () => {
    const beton = removeFilterColumn(addFilterColumn(byName(suggested, 'Beton'), 'Geschoss'), 0);
    expect(beton.by).toEqual([{ columns: ['Geschoss'], values: [] }]);
    expect(beton.factors).toEqual([]);
  });
});

describe('dividing between two columns (the inner and outer face, kept from the component mapping)', () => {
  const schalung = () => {
    let g = addPartColumn(addFilterColumn(byName(suggested, 'Schalung'), 'Schalqualität innen'), 0, 'Schalqualität außen');
    for (const v of ['SB1', 'SB2']) {
      const r = addFilter(g, table, v);
      if (!('group' in r)) throw new Error(r.why);
      g = r.group;
    }
    return g;
  };

  it('halves each row between the faces and files each half under its face’s value', () => {
    const fan = fanOut(table, schalung());
    // SB1: the outer faces of W-01, 02, 03, 04, 09, 10 (W-15 has no Schalung): (85 + 76,4 + 102 + 95,2 + 66,8 + 63,8) / 2;
    // SB2 the other faces but the two inner ones in SB3.
    expect(fan.positions.map((p) => [p.combo[0], p.quantity, p.columns[0]])).toEqual([
      ['SB1', 244.6, ['Schalqualität außen']],
      ['SB2', 532.8, ['Schalqualität innen', 'Schalqualität außen']],
    ]);
    // SB3 is no filter: the inner faces of W-05 and W-06 stay without filter, (72 + 59,6) / 2.
    expect(fan.rest.quantity).toBe(65.8);
    expect(fan.rest.values).toEqual([{ index: 0, value: 'SB3', count: 2 }]);
  });

  it('the equal division is a placeholder until confirmed, in the path and as a warning', () => {
    const result = quantityFanPositions(table, [schalung()]);
    expect(result.proposals[0]?.formula).toBe('Schalung = Spalte „Schalung m²“ ÷ 2 (gleichmäßig, vom Planer zu bestätigen)');
    expect(result.warnings.map((w) => w.kind)).toContain('aufteilung');
    const confirmed = confirmGroup(schalung());
    expect(groupToConfirm(confirmed)).toBe(false);
    expect(quantityFanPositions(table, [confirmed]).warnings.map((w) => w.kind)).not.toContain('aufteilung');
  });
});

describe('missing is never zero', () => {
  it('a row without the quantity is left out of the sum and named', () => {
    const result = quantityFanPositions(table, [byName(suggested, 'Schalung')]);
    const p = result.proposals[0];
    expect(p?.skipped).toEqual(['W-15 („Schalung m²“ fehlt)']);
    expect(p?.contributions).toHaveLength(14);
  });

  it('a group whose quantity column the table does not have keeps its quantity „fehlt“', () => {
    const group = groupOf('Eckanschlüsse m', 'Eckanschlüsse', []);
    const result = quantityFanPositions(table, [group]);
    expect(result.proposals[0]).toMatchObject({ shortText: 'Eckanschlüsse', unit: 'm', quantity: 0, mengeFehlt: true });
    expect(result.warnings.map((w) => w.kind)).toContain('spalteFehlt');
  });

  it('a factor nobody set gives no quantity, and the planner’s factor is hers and to be confirmed', () => {
    let wand = setGroupFactor(groupOf('Wandfläche m²', 'Putz', []), { label: 'Dicke', unit: 'm' });
    expect(fanOut(table, wand).positions[0]?.why).toBe('Dicke für „Putz“ fehlt');
    wand = setFactorValue(wand, '', 0.015);
    expect(wand.factors?.[0]?.factor).toMatchObject({ value: 0.015, source: 'planer', confirmed: false });
    // 447,60 m² × 0,015 m
    expect(fanOut(table, wand).positions[0]?.quantity).toBe(6.71);
    // An empty factor stays unconfirmed when the group is confirmed.
    const emptied = confirmGroup(setFactorValue(wand, '', null));
    expect(emptied.factors?.[0]?.factor.confirmed).toBe(false);
  });

  it('a group without a unit makes no position and says so', () => {
    const result = quantityFanPositions(table, [{ ...byName(suggested, 'Schalung'), unit: '' }]);
    expect(result.proposals).toEqual([]);
    expect(result.warnings.map((w) => w.kind)).toEqual(['einheit']);
  });
});

describe('the block’s config', () => {
  it('reads the stored groups, well-formed only; without a list it reads none (the suggestion applies)', () => {
    expect(readGroups(undefined)).toBeUndefined();
    expect(readGroups({ mapping: { quantities: [] } })).toBeUndefined();
    const stored = JSON.parse(JSON.stringify(suggested)) as unknown;
    expect(readGroups(stored)).toEqual(suggested);
    expect(
      readGroups([
        { name: 'Beton' },
        { name: '', quantity: 'x' },
        'Schalung',
        { id: 'a', name: 'Eck', quantity: 'Eck m', unit: 'm', by: [{ columns: [] }, { columns: ['Geschoss'], values: ['KG', 3] }] },
        { id: 'a', name: 'Eck', quantity: 'Eck m' },
      ]),
    ).toEqual([
      { id: 'a', name: 'Eck', quantity: 'Eck m', unit: 'm', by: [{ columns: ['Geschoss'], values: ['KG'] }] },
      { id: 'eck', name: 'Eck', quantity: 'Eck m', unit: '', by: [] },
    ]);
  });

  it('a confirmed factor without a value reads unconfirmed', () => {
    const [g] = readGroups([
      {
        name: 'Beton',
        quantity: 'Wandfläche m²',
        unit: 'm³',
        factor: { label: 'Dicke', unit: 'm' },
        factors: [{ value: 'X', factor: { value: null, confirmed: true, source: 'atv' } }],
      },
    ]) as QuantityGroup[];
    expect(g?.factors?.[0]?.factor).toMatchObject({ value: null, confirmed: false, source: 'vorbelegt' });
  });
});

describe('a table of the planner’s own', () => {
  it('„+ Menge“: a name and the column of the quantity, filtered by a column of her choice', () => {
    const own: SourceTable = {
      header: ['Nr', 'Art', 'Ecken m'],
      rows: [
        ['1', 'Innenecke', '2,50'],
        ['2', 'Außenecke', '3,00'],
        ['3', 'Innenecke', ''],
      ],
    };
    let g = addFilterColumn(groupOf('Ecken m', 'Eckanschlüsse', []), 'Art');
    const r = addFilter(g, own, 'Innenecke');
    if (!('group' in r)) throw new Error(r.why);
    g = r.group;
    const result = quantityFanPositions(own, [g], { keyPrefix: 'mengenfaecher:b1' });
    expect(result.proposals.map((p) => [p.key, p.shortText, p.quantity, p.unit, p.skipped])).toEqual([
      ['mengenfaecher:b1:eckanschluesse:Innenecke', 'Eckanschlüsse Innenecke', 2.5, 'm', ['Zeile 3 („Ecken m“ fehlt)']],
    ]);
    expect(result.warnings.find((w) => w.kind === 'ohneFilter')?.text).toBe('Eckanschlüsse: 1 Zeile(n) ohne Filter');
  });
});
