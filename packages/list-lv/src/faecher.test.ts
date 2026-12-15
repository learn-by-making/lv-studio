import { describe, expect, it } from 'vitest';
import {
  type FanChoice,
  type FanList,
  fanCount,
  fanGroups,
  fanPositions,
  type PositionTemplate,
  renderTemplate,
  sharedValue,
  templateColumns,
  templateText,
  writtenOutColumns,
} from './faecher.js';

// A fictional door list as the Liste block hands it on: named columns, kinds, units.
const row = (nr: string, raum: string, typ: string, breite: string, oberflaeche: string, schliesser: string, wand: string) => ({
  nr,
  raum,
  typ,
  breite,
  hoehe: '2,135',
  oberflaeche,
  schliesser,
  wand,
});
const DOORS: FanList = {
  name: 'Tuerliste_erfunden.csv',
  subject: 'Türen',
  idColumn: 'Tür-Nr.',
  columns: [
    { name: 'Tür-Nr.', key: 'nr', type: 'text' },
    { name: 'Raum', key: 'raum', type: 'text' },
    { name: 'Türtyp', key: 'typ', type: 'text' },
    { name: 'Breite', key: 'breite', type: 'zahl', unit: 'm' },
    { name: 'Höhe', key: 'hoehe', type: 'zahl', unit: 'm' },
    { name: 'Oberfläche', key: 'oberflaeche', type: 'text' },
    { name: 'Türschließer', key: 'schliesser', type: 'janein' },
    { name: 'Wandart', key: 'wand', type: 'text' },
  ],
  rows: [
    row('T0.01', 'Flur', 'T30-RS', '1,01', 'HPL', 'ja', 'MW'),
    row('T0.02', 'Büro 0.02', 'Standard', '0,885', 'HPL', 'nein', 'GK'),
    row('T0.03', 'Büro 0.03', 'Standard', '0,885', 'HPL', 'nein', 'GK'),
    row('T0.04', 'Besprechung', 'Standard', '1,01', 'Furnier Eiche', 'nein', 'GK'),
    row('T0.05', 'Teeküche', 'Standard', '0,885', 'HPL', 'nein', 'MW'),
    row('T0.06', 'Technik', 'T30-RS', '0,885', 'HPL', 'ja', 'MW'),
  ],
};

const choice = (uses: FanChoice['uses'], more: Partial<FanChoice> = {}): FanChoice => ({ uses, ...more });

describe('Positionsfächer: grouping (KA6.1)', () => {
  it('makes one position per combination of the separating columns, counting rows', () => {
    const r = fanPositions(DOORS, choice({ Türtyp: 'trennt', Breite: 'trennt' }));
    expect(r.proposals.map((p) => [p.shortText, p.quantity, p.unit])).toEqual([
      ['Standard, Breite 0,885 m', 3, 'St'],
      ['Standard, Breite 1,01 m', 1, 'St'],
      ['T30-RS, Breite 0,885 m', 1, 'St'],
      ['T30-RS, Breite 1,01 m', 1, 'St'],
    ]);
    // The source rows stay with their position, by their door number.
    expect(r.proposals[0]?.contributions.map((c) => c.roomId)).toEqual(['T0.02', 'T0.03', 'T0.05']);
    expect(r.proposals[0]?.formula).toBe('Stückzahl = Anzahl der Türen mit gleichem Türtyp, Breite');
    expect(r.titles).toEqual([{ key: '01', name: 'Türen' }]);
  });

  it('puts every row into one position when nothing separates', () => {
    const r = fanPositions(DOORS, choice({}));
    expect(r.proposals).toHaveLength(1);
    expect(r.proposals[0]).toMatchObject({ shortText: 'Türen', quantity: 6 });
  });

  it('gives an own position per value of an own-position column, besides the groups', () => {
    const groups = fanGroups(DOORS, choice({ Türtyp: 'trennt', Türschließer: 'eigene' })).groups;
    expect(groups.map((g) => [g.kind, g.quantity])).toEqual([
      ['gruppe', 4],
      ['gruppe', 2],
      ['eigene', 2],
    ]);
    const r = fanPositions(DOORS, choice({ Türtyp: 'trennt', Türschließer: 'eigene' }));
    expect(r.proposals[2]).toMatchObject({ shortText: 'Türschließer', quantity: 2 });
    expect(r.proposals[2]?.contributions.map((c) => c.roomId)).toEqual(['T0.01', 'T0.06']);
  });

  it('sums a number column instead of counting, with the unit of its heading', () => {
    const r = fanPositions(DOORS, choice({ Türtyp: 'trennt' }, { quantityBy: 'Breite' }));
    expect(r.proposals.map((p) => [p.quantity, p.unit])).toEqual([
      [3.665, 'm'],
      [1.895, 'm'],
    ]);
    expect(r.proposals[1]?.formula).toBe('Menge = Summe „Breite“ der Türen mit gleichem Türtyp');
  });

  it('leaves a row without quantity out and names it, never as zero', () => {
    const gap: FanList = { ...DOORS, rows: DOORS.rows.map((r, i) => (i === 1 ? { ...r, breite: '' } : r)) };
    const r = fanGroups(gap, choice({}, { quantityBy: 'Breite' }));
    expect(r.leftOut).toEqual(['T0.02']);
    expect(r.groups[0]?.rows).not.toContain(1);
    expect(r.warnings.find((w) => w.kind === 'mengeFehlt')?.text).toContain('T0.02');
  });

  it('names a chosen column the Liste does not have', () => {
    const r = fanGroups(DOORS, choice({ Türtyp: 'trennt', Zarge: 'trennt' }));
    expect(r.groups).toHaveLength(2);
    expect(r.warnings.find((w) => w.kind === 'spalteFehlt')?.text).toBe('Gewählt, aber nicht in der Liste „Tuerliste_erfunden.csv“: „Zarge“');
  });

  it('counts without building texts, and the count follows every choice', () => {
    expect(fanCount(DOORS, choice({}))).toEqual({ positions: 1, addOns: 0, rows: 6, leftOut: 0 });
    expect(fanCount(DOORS, choice({ Türtyp: 'trennt' }))).toEqual({ positions: 2, addOns: 0, rows: 6, leftOut: 0 });
    expect(fanCount(DOORS, choice({ Türtyp: 'trennt', Breite: 'trennt' })).positions).toBe(4);
    expect(fanCount(DOORS, choice({ Türtyp: 'trennt', Türschließer: 'eigene' })).positions).toBe(3);
  });

  it('writes the separating and text columns into the long text, a differing one left out and reported', () => {
    const r = fanPositions(DOORS, choice({ Türtyp: 'trennt', Breite: 'text', Höhe: 'text' }));
    const standard = r.proposals[0];
    // The four Standard doors share the height, not the width; nor do the two T30-RS doors.
    expect(standard?.longText).toBe('Türtyp: Standard.\nHöhe: 2,135 m.');
    expect(r.warnings.find((w) => w.kind === 'textUneinheitlich')?.text).toBe(
      '„Breite“ ist in 2 Position(en) nicht einheitlich und steht dort nicht im Text',
    );
  });

  it('names an unused column whose values differ inside a position, but not an identifier', () => {
    const r = fanGroups(DOORS, choice({ Türtyp: 'trennt' }));
    const line = r.warnings.find((w) => w.kind === 'spalteNichtVerwendet')?.text ?? '';
    expect(line).toContain('„Breite“ (2 Positionen)');
    expect(line).toContain('„Oberfläche“ (1 Position)');
    // Every door number and every room is different: merging over them is the point.
    expect(line).not.toContain('Tür-Nr.');
    expect(line).not.toContain('„Raum“');
  });

  it('keeps a product name out of the text unless it is tendered', () => {
    const products: FanList = {
      ...DOORS,
      columns: [...DOORS.columns, { name: 'Fabrikat', key: 'fabrikat', type: 'text' }],
      rows: DOORS.rows.map((r) => ({ ...r, fabrikat: 'Erfundenwerk' })),
    };
    const r = fanPositions(products, choice({ Türtyp: 'trennt', Fabrikat: 'text' }));
    expect(r.proposals.every((p) => !p.longText.includes('Erfundenwerk'))).toBe(true);
  });

  it('says the value a set of rows shares, or the values they have', () => {
    expect(sharedValue(DOORS, [1, 2, 4], 'Breite')).toEqual({ value: '0,885' });
    expect(sharedValue(DOORS, [0, 1], 'Breite')).toEqual({
      value: null,
      values: [
        { value: '1,01', count: 1 },
        { value: '0,885', count: 1 },
      ],
    });
  });

  it('keeps keys apart for two blocks and stable for the same rows', () => {
    const a = fanPositions(DOORS, choice({ Türtyp: 'trennt' }), { keyPrefix: 'list2lv:a' });
    const b = fanPositions(DOORS, choice({ Türtyp: 'trennt' }), { keyPrefix: 'list2lv:b' });
    expect(a.proposals.map((p) => p.key)).toEqual(['list2lv:a:01:Türtyp=standard', 'list2lv:a:01:Türtyp=t30-rs']);
    expect(b.proposals.some((p) => a.proposals.some((q) => q.key === p.key))).toBe(false);
  });
});

describe('Positionsfächer: Zulage (KA6.2)', () => {
  const addOn = choice({ Türtyp: 'trennt', Oberfläche: 'zulage' }, { base: { Oberfläche: 'HPL' } });

  it('gives each group a Zulage per other value, with its own count, under its base position', () => {
    const r = fanPositions(DOORS, addOn, { keyPrefix: 'list2lv:b' });
    expect(r.proposals.map((p) => [p.shortText, p.quantity, p.unit, p.positionsart ?? 'normal'])).toEqual([
      ['Standard', 4, 'St', 'normal'],
      ['Zulage Oberfläche Furnier Eiche statt HPL', 1, 'St', 'zulage'],
      ['T30-RS', 2, 'St', 'normal'],
    ]);
    // The reference is the base proposal's key: never itself, always its own group's position.
    expect(r.proposals[1]?.addOnTo).toBe(r.proposals[0]?.key);
    expect(r.proposals[1]?.key).not.toBe(r.proposals[1]?.addOnTo);
    expect(r.proposals[1]?.contributions.map((c) => c.roomId)).toEqual(['T0.04']);
    expect(r.proposals[1]?.longText).toBe('Oberfläche: Furnier Eiche statt HPL.');
    expect(r.proposals[1]?.formula).toBe(
      'Stückzahl = Anzahl der Türen mit gleichem Türtyp und „Oberfläche“ = Furnier Eiche (Grundausführung: HPL)',
    );
    expect(fanCount(DOORS, addOn)).toEqual({ positions: 2, addOns: 1, rows: 6, leftOut: 0 });
  });

  it('a ja/nein column: the Zulage is named by the column, the base execution chosen like any value', () => {
    const r = fanPositions(DOORS, choice({ Türtyp: 'trennt', Türschließer: 'zulage' }, { base: { Türschließer: 'nein' } }));
    expect(r.proposals.map((p) => [p.shortText, p.quantity])).toEqual([
      ['Standard', 4],
      ['T30-RS', 2],
      ['Zulage Türschließer', 2],
    ]);
  });

  it('forms no Zulage without a base execution and says what is missing; the program proposes none', () => {
    const r = fanPositions(DOORS, choice({ Türtyp: 'trennt', Oberfläche: 'zulage' }));
    expect(r.proposals.some((p) => p.positionsart === 'zulage')).toBe(false);
    expect(r.warnings.find((w) => w.kind === 'zulageOhneGrundausfuehrung')?.text).toBe(
      'Keine Grundausführung gewählt für „Oberfläche“: keine Zulage gebildet',
    );
  });

  it('a row without a value in the Zulage column is neither base nor Zulage, and named', () => {
    const gap: FanList = { ...DOORS, rows: DOORS.rows.map((r, i) => (i === 2 ? { ...r, oberflaeche: '' } : r)) };
    const r = fanPositions(gap, addOn);
    expect(r.proposals[0]?.quantity).toBe(4);
    expect(r.proposals.filter((p) => p.positionsart === 'zulage').map((p) => p.quantity)).toEqual([1]);
    expect(r.warnings.find((w) => w.kind === 'zulageWertFehlt')?.text).toContain('T0.03');
  });

  it('names a base execution that the column does not have', () => {
    const r = fanGroups(DOORS, choice({ Oberfläche: 'zulage' }, { base: { Oberfläche: 'Lack' } }));
    expect(r.warnings.find((w) => w.kind === 'grundausfuehrungFehlt')?.text).toBe('Die Grundausführung „Lack“ kommt in „Oberfläche“ nicht vor');
    expect(r.groups.filter((g) => g.kind === 'zulage').map((g) => g.quantity)).toEqual([1, 5]);
  });
});

describe('Positionsfächer: text from a Positionsvorlage (KA6.3)', () => {
  const VORLAGE: PositionTemplate = [
    'Innentür ',
    { field: 'Türtyp' },
    ', liefern und einbauen.\nRohbaumaß ',
    { field: 'Breite' },
    ' × ',
    { field: 'Höhe' },
    ' ',
    { unit: 'Höhe' },
    '.\nWand: ',
    { field: 'Wandart' },
    '.',
  ];

  it('fills the fields whose value every row of the position shares, with the unit the heading names', () => {
    // T0.02 and T0.03: Standard, 0,885 m, both in GK.
    const r = renderTemplate(DOORS, [1, 2], VORLAGE);
    expect(r.text).toBe('Innentür Standard, liefern und einbauen.\nRohbaumaß 0,885 × 2,135 m.\nWand: GK.');
    expect(r.gaps).toEqual([]);
    expect(r.dropped).toEqual([]);
  });

  it('leaves out the line of a field that is not the same in every row, and says which values', () => {
    const r = renderTemplate(DOORS, [1, 2, 4], VORLAGE);
    expect(r.text).toBe('Innentür Standard, liefern und einbauen.\nRohbaumaß 0,885 × 2,135 m.');
    expect(r.gaps).toEqual([
      {
        field: 'Wandart',
        why: 'uneinheitlich',
        values: [
          { value: 'GK', count: 2 },
          { value: 'MW', count: 1 },
        ],
      },
    ]);
    expect(r.dropped).toEqual([{ line: 'Wand: [Wandart].', fields: ['Wandart'] }]);
    // A preview can mark the field in the text: it is there, without value.
    expect(r.parts.find((part) => 'field' in part && part.field === 'Wandart')).toEqual({ field: 'Wandart', value: null });
  });

  it('names a field whose column the Liste does not have, and an empty one', () => {
    const r = renderTemplate(DOORS, [0], ['Zarge: ', { field: 'Zarge' }, '.\nTyp ', { field: 'Türtyp' }]);
    expect(r.text).toBe('Typ T30-RS');
    expect(r.gaps).toEqual([{ field: 'Zarge', why: 'spalteFehlt' }]);
    const empty: FanList = { ...DOORS, rows: DOORS.rows.map((row) => ({ ...row, wand: '' })) };
    expect(renderTemplate(empty, [0, 1], ['Wand ', { field: 'Wandart' }]).gaps).toEqual([{ field: 'Wandart', why: 'leer' }]);
  });

  it('is the long text of every position of a group; Zulagen and own positions keep their own', () => {
    const r = fanPositions(
      DOORS,
      choice({ Türtyp: 'trennt', Breite: 'trennt', Oberfläche: 'zulage' }, { base: { Oberfläche: 'HPL' }, template: VORLAGE }),
    );
    expect(r.proposals.map((p) => [p.shortText, p.longText])).toEqual([
      ['Standard, Breite 0,885 m', 'Innentür Standard, liefern und einbauen.\nRohbaumaß 0,885 × 2,135 m.'],
      ['Standard, Breite 1,01 m', 'Innentür Standard, liefern und einbauen.\nRohbaumaß 1,01 × 2,135 m.\nWand: GK.'],
      ['Zulage Oberfläche Furnier Eiche statt HPL', 'Oberfläche: Furnier Eiche statt HPL.'],
      ['T30-RS, Breite 0,885 m', 'Innentür T30-RS, liefern und einbauen.\nRohbaumaß 0,885 × 2,135 m.\nWand: MW.'],
      ['T30-RS, Breite 1,01 m', 'Innentür T30-RS, liefern und einbauen.\nRohbaumaß 1,01 × 2,135 m.\nWand: MW.'],
    ]);
    expect(r.warnings.find((w) => w.kind === 'textUneinheitlich')?.text).toBe(
      'Positionsvorlage: „Wandart“ nicht einheitlich (GK 2×, MW 1×) in 1 Position(en); dort nicht im Text: „Wand: [Wandart].“',
    );
  });

  it('keeps a product name out of the text and says that no criteria stand in its place', () => {
    const products: FanList = {
      ...DOORS,
      columns: [...DOORS.columns, { name: 'Fabrikat', key: 'fabrikat', type: 'text' }],
      rows: DOORS.rows.map((row) => ({ ...row, fabrikat: 'Erfundenwerk' })),
    };
    const r = fanPositions(products, choice({ Türtyp: 'trennt' }, { template: ['Fabrikat ', { field: 'Fabrikat' }, '\nTyp ', { field: 'Türtyp' }] }));
    expect(r.proposals.map((p) => p.longText)).toEqual(['Typ Standard', 'Typ T30-RS']);
    expect(r.warnings.find((w) => w.kind === 'feldOhneWert')?.text).toContain('„Fabrikat“ ist ein Produktname ohne Beschreibung');
  });

  it('names the columns a Vorlage uses, once each', () => {
    expect(templateColumns(VORLAGE)).toEqual(['Türtyp', 'Breite', 'Höhe', 'Wandart']);
  });
});

describe('Positionsfächer: a summed quantity carries no noise of binary fractions (NE4)', () => {
  it('sums areas to 0,3 m², not 0,30000000000000004, in the position and in its Zulage', () => {
    const rooms: FanList = {
      name: 'Raumliste_erfunden.csv',
      subject: 'Räume',
      idColumn: 'Raum-Nr.',
      columns: [
        { name: 'Raum-Nr.', key: 'nr', type: 'text' },
        { name: 'NRF', key: 'nrf', type: 'zahl', unit: 'm²' },
        { name: 'Spachteln', key: 'sp', type: 'janein' },
        { name: 'Dicke', key: 'd', type: 'zahl', unit: 'mm' },
      ],
      rows: [
        { nr: '0.01', nrf: '0,1', sp: 'ja', d: '7' },
        { nr: '0.02', nrf: '0,2', sp: 'ja', d: '7' },
      ],
    };
    const r = fanPositions(rooms, choice({ Spachteln: 'trennt', Dicke: 'zulage' }, { quantityBy: 'NRF', base: { Dicke: '2' } }));
    expect(r.proposals.map((p) => [p.shortText, p.quantity, p.unit])).toEqual([
      ['Spachteln', 0.3, 'm²'],
      ['Zulage Dicke 7 mm statt 2 mm', 0.3, 'm²'],
    ]);
  });
});

describe('Positionsfächer: the field „Wert, ausgeschrieben“ (NE13.4)', () => {
  // A fictional list of stair flights: the covering as an abbreviation, its Legende from the block „Liste“.
  const flight = (lauf: string, belag: string, stufen: string) => ({ lauf, belag, stufen });
  const STAIRS: FanList = {
    name: 'Treppen_erfunden.csv',
    subject: 'Positionen',
    idColumn: 'Lauf',
    columns: [
      { name: 'Lauf', key: 'lauf', type: 'text' },
      {
        name: 'Belag',
        key: 'belag',
        type: 'text',
        legend: [
          { short: 'KAU', word: 'Kautschuk' },
          { short: 'LIN', word: 'Linoleum' },
        ],
      },
      { name: 'Stufen', key: 'stufen', type: 'zahl', unit: 'St' },
    ],
    rows: [
      flight('Lauf 1', 'KAU', '10'),
      flight('Lauf 2', 'kau', '10'),
      flight('Lauf 3', 'LIN', '12'),
      flight('Lauf 4', 'XPS', '8'),
      flight('Lauf 5', 'XPS', '8'),
    ],
  };
  const written: PositionTemplate = ['Belag aus ', { field: 'Belag', writtenOut: true }, ', je Stufe.'];
  const plain: PositionTemplate = ['Belag aus ', { field: 'Belag' }, ', je Stufe.'];

  it('writes the full word where the Vorlage writes the value out; the plain field keeps the value', () => {
    const r = fanPositions(STAIRS, choice({ Belag: 'trennt' }, { quantityBy: 'Stufen', template: written }));
    expect(r.proposals.map((p) => [p.shortText, p.longText, p.quantity])).toEqual([
      ['Kautschuk', 'Belag aus Kautschuk, je Stufe.', 20],
      ['Linoleum', 'Belag aus Linoleum, je Stufe.', 12],
      ['XPS', 'Belag aus XPS, je Stufe.', 16],
    ]);
    // Without the written-out field the short text stays the value, as before.
    const p = fanPositions(STAIRS, choice({ Belag: 'trennt' }, { quantityBy: 'Stufen', template: plain }));
    expect(p.proposals.map((x) => [x.shortText, x.longText])).toEqual([
      ['KAU', 'Belag aus KAU, je Stufe.'],
      ['LIN', 'Belag aus LIN, je Stufe.'],
      ['XPS', 'Belag aus XPS, je Stufe.'],
    ]);
    expect(p.warnings.filter((w) => w.kind === 'legendeUnbekannt')).toEqual([]);
  });

  it('writes an unknown value as the abbreviation it is and reports it once per value: column, value, rows', () => {
    const r = fanPositions(STAIRS, choice({ Belag: 'trennt' }, { quantityBy: 'Stufen', template: written }));
    expect(r.warnings.filter((w) => w.kind === 'legendeUnbekannt').map((w) => w.text)).toEqual([
      '„Belag“: „XPS“ steht nicht in der Legende (2 Zeilen); im Text steht „XPS“',
    ]);
    // The cells of the Liste are untouched.
    expect(STAIRS.rows.map((x) => x.belag)).toEqual(['KAU', 'kau', 'LIN', 'XPS', 'XPS']);
  });

  it('marks the unknown value in what a preview shows, and names the field written out in words', () => {
    const rendered = renderTemplate(STAIRS, [3, 4], written);
    expect(rendered.text).toBe('Belag aus XPS, je Stufe.');
    expect(rendered.parts[1]).toEqual({ field: 'Belag', value: 'XPS', unknown: true });
    expect(rendered.unknown).toEqual([{ field: 'Belag', value: 'XPS' }]);
    expect(renderTemplate(STAIRS, [0, 1], written).parts[1]).toEqual({ field: 'Belag', value: 'Kautschuk' });
    expect(templateText(written)).toBe('Belag aus [Belag, ausgeschrieben], je Stufe.');
    expect(writtenOutColumns(written)).toEqual(['Belag']);
  });

  it('a column without a legend: every value written as it stands and reported; an empty cell is missing, not unknown', () => {
    const bare: FanList = { ...STAIRS, columns: STAIRS.columns.map((c) => (c.key === 'belag' ? { name: c.name, key: c.key, type: c.type } : c)) };
    const r = fanPositions(bare, choice({ Belag: 'trennt' }, { quantityBy: 'Stufen', template: written }));
    expect(r.warnings.filter((w) => w.kind === 'legendeUnbekannt')).toHaveLength(3);
    const withEmpty: FanList = { ...STAIRS, rows: [...STAIRS.rows, flight('Lauf 6', '', '4')] };
    const e = fanPositions(withEmpty, choice({}, { quantityBy: 'Stufen', template: written }));
    // One position over every row: the field has no shared value, its line is left out (as before), nothing called unknown.
    expect(e.warnings.filter((w) => w.kind === 'legendeUnbekannt')).toEqual([]);
    expect(e.warnings.some((w) => w.kind === 'textUneinheitlich')).toBe(true);
  });
});
