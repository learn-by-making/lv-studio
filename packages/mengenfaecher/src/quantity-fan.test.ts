import { describe, expect, it } from 'vitest';
import {
  type ComponentMapping,
  confirmFactors,
  demoWallList,
  factorsSummary,
  generateQuantityFan,
  guessColumns,
  labelOf,
  mappingFrom,
  proposeFactors,
  setFactor,
  thicknessFrom,
  unitOf,
} from './index.js';

const guesses = guessColumns(demoWallList);
const baseMapping = mappingFrom(guesses);
const designations = demoWallList.rows.map(
  (row) => row[demoWallList.header.indexOf('Bezeichnung')] ?? '',
);

function mapping(over: Partial<ComponentMapping> = {}): ComponentMapping {
  return {
    ...baseMapping,
    quantities: baseMapping.quantities.map((entry) => ({ ...entry })),
    ...over,
  };
}

describe('reading the headings', () => {
  it('takes the unit from the heading, never from the values', () => {
    expect(unitOf('Schalung m²')).toBe('m²');
    expect(unitOf('Beton [m³]')).toBe('m³');
    expect(unitOf('Anschluss oben m')).toBe('m');
    expect(unitOf('Stück')).toBe('Stk');
    // A number says nothing about whether it is square or running metres.
    expect(unitOf('Wandfläche')).toBe(null);
  });

  it('does not find a unit inside a German word', () => {
    // „Schalqualität" ends in t, and a word boundary in JavaScript falls either
    // side of an umlaut — so an unanchored one-letter unit matched here and
    // labelled the column as tonnes.
    expect(unitOf('Schalqualität innen')).toBe(null);
    expect(unitOf('Höhe über Gelände')).toBe(null);
    expect(unitOf('Bemerkung')).toBe(null);
  });

  it('strips the unit off the heading for the position label', () => {
    expect(labelOf('Schalung m²')).toBe('Schalung');
    expect(labelOf('Anschluss oben m')).toBe('Anschluss oben');
    expect(labelOf('Beton [m³]')).toBe('Beton');
    expect(labelOf('Wandfläche')).toBe('Wandfläche');
  });
});

describe('classifying the columns', () => {
  const role = (column: string) => guesses.find((entry) => entry.column === column)?.role;

  it('separates quantities from properties by what is in the cells', () => {
    expect(role('Wandfläche m²')).toBe('menge');
    expect(role('Schalung m²')).toBe('menge');
    expect(role('Schalqualität innen')).toBe('eigenschaft');
  });

  it('allows exactly one identity column', () => {
    // „Bauteil" and „Bezeichnung" both read like an id. The second one is the
    // designation the thickness hides in, and as an id it would fall out of
    // the properties entirely — and with it the whole factor table.
    expect(guesses.filter((entry) => entry.role === 'kennzeichen')).toHaveLength(1);
    expect(role('Bauteil')).toBe('kennzeichen');
    expect(role('Bezeichnung')).toBe('eigenschaft');
  });
});

describe('reading a thickness out of a designation', () => {
  it('reads the conventional spellings', () => {
    expect(thicknessFrom('STB-Wand 25')?.value).toBe(0.25);
    expect(thicknessFrom('Wand d=24 cm')?.value).toBe(0.24);
    expect(thicknessFrom('Stb-W. d=0,30 m')?.value).toBe(0.3);
    expect(thicknessFrom('Mauerwerk 11,5')?.value).toBe(0.115);
    expect(thicknessFrom('25er Wand')?.value).toBe(0.25);
    expect(thicknessFrom('Wand 240 mm')?.value).toBe(0.24);
  });

  it('says what it understood, so the reading can be judged', () => {
    // The number alone is worth little: the planner has to see that „25" was
    // taken to be centimetres before confirming it.
    expect(thicknessFrom('STB-Wand 25')?.reading).toContain('als 25 cm gelesen');
    expect(thicknessFrom('Wand d=24 cm')?.reading).toBe('d = 24 cm');
  });

  it('answers nothing rather than something plausible', () => {
    expect(thicknessFrom('Attika')).toBe(null);
    expect(thicknessFrom('Innenwand')).toBe(null);
    expect(thicknessFrom('')).toBe(null);
    // Outside what a component can be: 900 cm is not a wall thickness, and
    // reading it as one would put the error three orders of magnitude into
    // the cubic metres.
    expect(thicknessFrom('Wand 900')).toBe(null);
  });
});

describe('the factor table', () => {
  const table = proposeFactors(designations, { label: 'Dicke', unit: 'm' });

  it('has one entry per distinct designation, most frequent first', () => {
    // Fifteen walls, four designations. That is the whole argument: four
    // decisions a person can check, not fifteen they have to trust.
    expect(table.map((entry) => `${entry.value}×${entry.count}`)).toEqual([
      'STB-Wand 25×6',
      'STB-Wand 20×4',
      'STB-Wand 30×3',
      'Attika×2',
    ]);
  });

  it('ships every value unconfirmed, whatever it read', () => {
    expect(table.every((entry) => entry.factor.confirmed)).toBe(false);
    expect(table.every((entry) => entry.factor.source === 'vorbelegt')).toBe(true);
  });

  it('says how many rows stay open', () => {
    expect(factorsSummary(table)).toBe(
      '4 Bezeichnung(en) · 3 zu bestätigen · 1 ohne Wert (2 Zeilen bleiben offen)',
    );
  });

  it('leaves an empty value empty when everything is confirmed', () => {
    // A confirmed blank would claim a decision nobody made.
    const confirmed = confirmFactors(table);
    const parapet = confirmed.find((entry) => entry.value === 'Attika');
    expect(parapet?.factor.value).toBe(null);
    expect(parapet?.factor.confirmed).toBe(false);
    expect(confirmed.filter((entry) => entry.factor.confirmed)).toHaveLength(3);
  });

  it('un-confirms a value the planner edits — it is theirs now', () => {
    const edited = setFactor(confirmFactors(table), 'STB-Wand 25', 0.24);
    const entry = edited.find((item) => item.value === 'STB-Wand 25');
    expect(entry?.factor).toMatchObject({ value: 0.24, confirmed: false, source: 'planer' });
  });
});

describe('one takeoff, several services', () => {
  const result = generateQuantityFan(demoWallList, { mapping: mapping(), derived: [] });

  it('gives every quantity column its own position in its own unit', () => {
    expect(result.proposals.map((proposal) => `${proposal.shortText} [${proposal.unit}]`)).toEqual([
      'Wandfläche [m²]',
      'Schalung [m²]',
      'Anschluss oben [m]',
      'Anschluss unten [m]',
    ]);
  });

  it('skips a column with no unit instead of billing it namelessly', () => {
    const noUnit = mapping();
    (noUnit.quantities[0] as { unit: string }).unit = '';
    const out = generateQuantityFan(demoWallList, { mapping: noUnit, derived: [] });
    expect(out.proposals.map((proposal) => proposal.shortText)).not.toContain('Wandfläche');
    expect(out.warnings.find((warning) => warning.kind === 'einheit')?.text).toContain(
      'Wandfläche m²',
    );
  });

  it('leaves a missing quantity out and names the component', () => {
    // W-15 has no formwork figure. Not 0,00 — missing.
    const formwork = result.proposals.find((proposal) => proposal.shortText === 'Schalung');
    expect(formwork?.skipped).toContain('W-15 (Schalung fehlt)');
    expect(formwork?.quantity).toBe(843.2);
  });

  it('does not separate positions by a property nobody grouped by', () => {
    // Every wall has its own remark and storey. Grouping by all of them would
    // produce fifteen positions out of fifteen rows, which is a list and not
    // an LV.
    expect(result.proposals).toHaveLength(4);
  });

  it('separates them where the planner asks for it', () => {
    const byStorey = generateQuantityFan(demoWallList, {
      mapping: mapping({ groupBy: ['Geschoss'] }),
      derived: [],
    });
    const walls = byStorey.proposals.filter((proposal) =>
      proposal.shortText.startsWith('Wandfläche'),
    );
    expect(walls.map((proposal) => proposal.shortText).sort()).toEqual([
      'Wandfläche, 1. OG',
      'Wandfläche, Dach',
      'Wandfläche, EG',
      'Wandfläche, KG',
    ]);
  });

  it('only claims in the long text what the whole position shares', () => {
    // A position over four storeys must not say „Geschoss: KG" because the
    // first row happened to be in the basement.
    const walls = result.proposals.find((proposal) => proposal.shortText === 'Wandfläche');
    expect(walls?.longText).not.toContain('Geschoss');
    const byStorey = generateQuantityFan(demoWallList, {
      mapping: mapping({ groupBy: ['Geschoss'] }),
      derived: [],
    });
    expect(
      byStorey.proposals.find((proposal) => proposal.shortText === 'Wandfläche, EG')?.longText,
    ).toContain('Geschoss: EG');
  });
});

describe('dividing a quantity between the parts it covers', () => {
  const split = mapping();
  const formwork = split.quantities.find((entry) => entry.label === 'Schalung') as {
    parts: string[];
  };
  formwork.parts = ['Schalqualität innen', 'Schalqualität außen'];
  const result = generateQuantityFan(demoWallList, { mapping: split, derived: [] });

  it('makes one position per distinct part value', () => {
    expect(
      result.proposals
        .filter((proposal) => proposal.shortText.startsWith('Schalung'))
        .map((proposal) => `${proposal.shortText} ${proposal.quantity}`),
    ).toEqual(['Schalung, SB1 244.6', 'Schalung, SB2 532.8', 'Schalung, SB3 65.8']);
  });

  it('names every part column a position holds, and each face in the breakdown', () => {
    const byShort = (text: string) =>
      result.proposals.find((proposal) => proposal.shortText === text);
    // SB2 is the inner face of some walls and the outer face of others.
    expect(byShort('Schalung, SB2')?.longText).toBe(
      'Schalqualität innen / Schalqualität außen: SB2',
    );
    expect(byShort('Schalung, SB1')?.longText).toBe('Schalqualität außen: SB1');
    expect(new Set(byShort('Schalung, SB2')?.contributions.map((entry) => entry.roomName))).toEqual(
      new Set(['Schalung · Schalqualität innen: SB2', 'Schalung · Schalqualität außen: SB2']),
    );
  });

  it('keeps the total', () => {
    const total = result.proposals
      .filter((proposal) => proposal.shortText.startsWith('Schalung'))
      .reduce((sum, proposal) => sum + (proposal.quantity ?? 0), 0);
    // Summing three rounded parts, so the comparison is rounded too — the
    // parts are what gets billed, and each of them is a clean two decimals.
    expect(Math.round(total * 100) / 100).toBe(843.2);
  });

  it('says in the calculation path that equal parts is a placeholder', () => {
    const first = result.proposals.find((proposal) => proposal.shortText === 'Schalung, SB1');
    expect(first?.formula).toBe(
      'Schalung = Spalte „Schalung m²“ ÷ 2 (gleichmäßig, vom Planer zu bestätigen)',
    );
    expect(result.warnings.find((warning) => warning.kind === 'aufteilung')?.hint).toContain(
      'Gleichmäßig geteilt, weil niemand etwas anderes gesagt hat',
    );
  });

  it('uses the shares the planner entered, and writes them down', () => {
    const uneven = mapping();
    const column = uneven.quantities.find((entry) => entry.label === 'Schalung') as {
      parts: string[];
      shares: number[] | null;
      confirmed: boolean;
    };
    column.parts = ['Schalqualität innen', 'Schalqualität außen'];
    column.shares = [0.6, 0.4];
    column.confirmed = true;
    const out = generateQuantityFan(demoWallList, { mapping: uneven, derived: [] });
    const inner = out.proposals.find((proposal) => proposal.shortText === 'Schalung, SB3');
    expect(inner?.formula).toContain('Anteil 60,00 / 40,00 %');
    // Confirmed, so no warning about it any more.
    expect(out.warnings.find((warning) => warning.kind === 'aufteilung')).toBeUndefined();
  });
});

describe('a quantity derived through a factor', () => {
  const factors = proposeFactors(designations, { label: 'Dicke', unit: 'm' });
  const derived = [
    {
      label: 'Beton',
      unit: 'm³',
      from: 'Wandfläche m²',
      by: 'Bezeichnung',
      factors,
      factorLabel: 'Dicke',
      factorUnit: 'm',
    },
  ];
  const result = generateQuantityFan(demoWallList, { mapping: mapping(), derived });
  const concrete = result.proposals.filter((proposal) => proposal.shortText.startsWith('Beton'));

  it('makes one position per designation, because the factor differs', () => {
    expect(concrete.map((proposal) => `${proposal.shortText} ${proposal.quantity}`)).toEqual([
      'Beton, STB-Wand 20 16.9',
      'Beton, STB-Wand 25 52.96',
      'Beton, STB-Wand 30 37.38',
    ]);
  });

  it('writes the factor with every decimal it was used with', () => {
    const exact = proposeFactors(['KS-Wand 17,5'], { label: 'Dicke', unit: 'm' });
    const out = generateQuantityFan(
      {
        header: ['Bauteil', 'Bezeichnung', 'Wandfläche m²'],
        rows: [['W1', 'KS-Wand 17,5', '72,00']],
      },
      {
        mapping: mappingFrom(
          guessColumns({
            header: ['Bauteil', 'Bezeichnung', 'Wandfläche m²'],
            rows: [['W1', 'KS-Wand 17,5', '72,00']],
          }),
        ),
        derived: [{ ...derived[0], factors: exact } as (typeof derived)[number]],
      },
    );
    const volume = out.proposals.find((proposal) => proposal.shortText.startsWith('Beton'));
    expect(volume?.quantity).toBe(12.6);
    expect(volume?.formula).toContain('× Dicke 0,175 m');
  });

  it('writes the factor and its origin into the calculation path', () => {
    expect(concrete[1]?.formula).toBe(
      'Beton = Spalte „Wandfläche m²“ × Dicke 0,25 m (aus „STB-Wand 25“)',
    );
  });

  it('leaves the rows without a factor open, and names them', () => {
    // „Attika" has no readable thickness. Multiplying it by something
    // plausible is how a cubic metre comes out wrong and nobody notices.
    expect(concrete.some((proposal) => proposal.shortText.includes('Attika'))).toBe(false);
    expect(concrete[0]?.skipped).toContain('W-13 (Dicke für „Attika“ fehlt)');
    expect(result.warnings.find((warning) => warning.kind === 'faktor')?.hint).toContain(
      'Attika (2 Zeilen)',
    );
  });

  it('says that a read factor is read, not known', () => {
    const warning = result.warnings.find((entry) => entry.kind === 'faktorUnbestaetigt');
    expect(warning?.text).toContain('3 Dicke-Wert(e) noch nicht bestätigt');
    expect(warning?.hint).toContain('Aus der Bezeichnung gelesen, nicht aus dem Modell');
  });

  it('stops warning once the planner has confirmed', () => {
    const confirmed = generateQuantityFan(demoWallList, {
      mapping: mapping(),
      derived: [{ ...(derived[0] as (typeof derived)[0]), factors: confirmFactors(factors) }],
    });
    expect(confirmed.warnings.find((entry) => entry.kind === 'faktorUnbestaetigt')).toBeUndefined();
    // The one with no value is still open, and still said so.
    expect(confirmed.warnings.find((entry) => entry.kind === 'faktor')).toBeDefined();
  });

  it('prices nothing', () => {
    // A component list carries no unit prices, and a derived quantity carries
    // none either. `null`, never 0,00.
    expect(result.proposals.every((proposal) => proposal.unitPrice === null)).toBe(true);
  });
});

describe('what reaches the LV', () => {
  it('keeps every quantity traceable to the components it came from', () => {
    const result = generateQuantityFan(demoWallList, { mapping: mapping(), derived: [] });
    for (const proposal of result.proposals) {
      expect(proposal.formula).not.toBe('');
      const sum = proposal.contributions.reduce((total, row) => total + row.quantity, 0);
      expect(Math.round(sum * 100) / 100).toBe(proposal.quantity);
      expect(proposal.contributions.every((row) => row.roomId !== '')).toBe(true);
    }
  });

  it('says plainly when the list is empty', () => {
    const out = generateQuantityFan(
      { header: ['Bauteil'], rows: [] },
      {
        mapping: mapping(),
        derived: [],
      },
    );
    expect(out.proposals).toEqual([]);
    expect(out.warnings[0]?.kind).toBe('leer');
  });
});
