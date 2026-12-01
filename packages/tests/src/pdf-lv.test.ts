import type { Position } from '@lv-studio/lv-model';
import { buildLvPdf, type PdfTitle } from '@lv-studio/pdf';
import { describe, expect, it } from 'vitest';

/**
 * The layout of a printed bill of quantities.
 *
 * What a printed LV is read for and a screen does not need: a carry-over at
 * the foot of every page, a sum per title, a summary sheet. A quantity without
 * a carry-over cannot be checked by hand, and checking by hand is why this
 * exists at all.
 */

const DATE = new Date('2026-10-06T12:00:00.000Z');

function position(oz: string, short: string, quantity: number, price: number | null): Position {
  return {
    key: `k${oz}`,
    oz,
    title: oz.split('.')[0] as string,
    unit: 'm²',
    source: {
      shortText: short,
      longText:
        'Kalkgipsputz als Innenwandputz, einlagig, d = 15 mm, Oberfläche Q2 geglättet, auf Mauerwerk. Öffnungen über 2,50 m² werden abgezogen.',
      quantity,
    },
    unitPrice: price,
    contributions: [],
    skipped: [],
    formula: 'Wandfläche = Umfang × Höhe',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
  } as Position;
}

const TITLES: PdfTitle[] = [
  { oz: '01', name: 'Putzarbeiten' },
  { oz: '02', name: 'Malerarbeiten' },
];

function many(count: number): Position[] {
  return Array.from({ length: count }, (_, index) =>
    position(
      `01.${String((index + 1) * 10).padStart(4, '0')}`,
      `Position ${index + 1}`,
      10 + index,
      25,
    ),
  );
}

function textOf(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes);
}

const OPTIONS = {
  projectName: 'Bürohaus Lindenhof',
  vat: 19,
  date: DATE,
  producer: 'LV-Studio test',
};

describe('a short LV', () => {
  const result = buildLvPdf(
    TITLES,
    [
      position('01.0010', 'Kalkgipsputz Wand', 120.5, 24),
      position('02.0010', 'Anstrich Wand', 98, 9.8),
    ],
    { ...OPTIONS, withPrices: true },
  );
  const text = textOf(result.bytes);

  it('puts each title on its own sheet, plus a summary', () => {
    expect(result.pages).toBe(3);
  });

  it('adds up what it printed', () => {
    expect(result.net).toBeCloseTo(120.5 * 24 + 98 * 9.8, 2);
  });

  it('prints a sum per title and the totals', () => {
    expect(text).toContain('Summe 01 Putzarbeiten, netto');
    expect(text).toContain('Gesamtsumme, netto');
    expect(text).toContain('zzgl. MwSt. 19,00 %');
    expect(text).toContain('Gesamtsumme, brutto');
  });

  it('prints no carry-over, because no title spans a page', () => {
    expect(text).not.toContain('Übertrag');
  });

  it('dates and numbers every sheet', () => {
    expect(text).toContain('06.10.2026 · Seite 1');
    expect(text).toContain('06.10.2026 · Seite 3');
  });
});

describe('a title that does not fit on one page', () => {
  const result = buildLvPdf(TITLES.slice(0, 1), many(40), { ...OPTIONS, withPrices: true });
  const text = textOf(result.bytes);

  it('breaks onto further pages', () => {
    expect(result.pages).toBeGreaterThan(2);
  });

  it('carries the running total over, at the foot and at the head', () => {
    // Without it the figures on page two stand on nothing.
    const carries = text.split('Übertrag').length - 1;
    expect(carries).toBeGreaterThanOrEqual(2);
  });

  it('still adds up to the same total', () => {
    const expected = many(40).reduce((sum, entry) => sum + entry.source.quantity * 25, 0);
    expect(result.net).toBeCloseTo(expected, 2);
  });
});

describe('a blank LV', () => {
  const result = buildLvPdf(TITLES, [position('01.0010', 'Kalkgipsputz Wand', 120.5, 24)], {
    ...OPTIONS,
    withPrices: false,
  });
  const text = textOf(result.bytes);

  it('says so at the top of every sheet', () => {
    expect(text).toContain('Leistungsverzeichnis ohne Preise');
    expect(text).not.toContain('Leistungsverzeichnis mit Preisen');
  });

  it('prints no amount: a missing price is never a zero', () => {
    expect(text).not.toContain('24,00');
    expect(text).not.toContain('2.892');
    expect(text).not.toContain('0,00');
    expect(result.net).toBe(0);
  });

  it('keeps the lines a bidder fills in: EP and GP, the sum per title, the totals', () => {
    expect(text).toContain('(EP)');
    expect(text).toContain('(GP)');
    expect(text).toContain('Summe 01 Putzarbeiten, netto');
    expect(text).toContain('Gesamtsumme, netto');
    expect(text).toContain('zzgl. MwSt. 19,00 %');
    expect(text).toContain('Gesamtsumme, brutto');
  });

  it('prints an empty carry-over at the foot and at the head when a title spans pages', () => {
    const long = buildLvPdf(TITLES.slice(0, 1), many(40), { ...OPTIONS, withPrices: false });
    const carries = textOf(long.bytes).split('Übertrag').length - 1;
    expect(carries).toBeGreaterThanOrEqual(2);
    expect(textOf(long.bytes)).not.toContain('250,00');
  });

  it('still prints the quantity, which is what is being tendered', () => {
    expect(text).toContain('120,50 m²');
  });
});

describe('a position without a price', () => {
  const result = buildLvPdf(
    TITLES.slice(0, 1),
    [position('01.0010', 'Anarbeiten an Zarge', 3.56, null), position('01.0020', 'Putz', 10, 24)],
    { ...OPTIONS, withPrices: true },
  );
  const text = textOf(result.bytes);

  it('says „ohne Preis" rather than printing a zero', () => {
    // A zero would be a price. „ohne Preis" is a statement.
    expect(text).toContain('ohne Preis');
    // No amount of exactly 0,00 (240,00 of the priced position is fine). Not „0,00 €“ with the euro sign: how the
    // byte 0x80 decodes depends on the Node version (24.13 gives U+0080, the standard says U+20AC).
    expect(text).not.toMatch(/(?<![\d.])0,00/);
  });

  it('names it in the result, so the export can report it', () => {
    expect(result.unpriced).toEqual(['01.0010']);
  });

  it('leaves it out of the total instead of counting it as nothing', () => {
    expect(result.net).toBeCloseTo(10 * 24, 2);
  });
});

describe('what is deliberately left out', () => {
  it('prints a removed position only when asked', () => {
    const removed = position('01.0010', 'Entfallene Leistung', 5, 10);
    removed.flags = { isRemoved: true };
    const without = buildLvPdf(TITLES.slice(0, 1), [removed], { ...OPTIONS, withPrices: true });
    const withIt = buildLvPdf(TITLES.slice(0, 1), [removed], {
      ...OPTIONS,
      withPrices: true,
      includeRemoved: true,
    });
    expect(textOf(without.bytes)).not.toContain('Entfallene Leistung');
    // The parentheses are escaped in the file, because an unescaped one would
    // end the PDF string early.
    expect(textOf(withIt.bytes)).toContain('Entfallene Leistung');
    expect(textOf(withIt.bytes)).toContain('entfallen');
  });

  it('does not count a removed position towards the total', () => {
    const removed = position('01.0010', 'Entfallene Leistung', 5, 10);
    removed.flags = { isRemoved: true };
    const result = buildLvPdf(TITLES.slice(0, 1), [removed], {
      ...OPTIONS,
      withPrices: true,
      includeRemoved: true,
    });
    expect(result.net).toBe(0);
  });
});

describe('Positionsart (gbn/7)', () => {
  const bedarf = { ...position('01.0020', 'Zulage Fehlstellen', 5, 12), kind: 'bedarf' } as Position;
  const wahl = {
    ...position('01.0030', 'Alternative Glättung', 10, 3),
    kind: 'wahl',
    alternativeGroup: 'A',
  } as Position;
  const hinweis = {
    ...position('01.0040', 'Hinweis zur Ausführung', 0, null),
    kind: 'text',
    unit: '',
  } as Position;
  const result = buildLvPdf(
    TITLES.slice(0, 1),
    [position('01.0010', 'Kalkgipsputz Wand', 10, 24), bedarf, wahl, hinweis],
    { ...OPTIONS, withPrices: true },
  );
  const text = textOf(result.bytes);

  it('prints the kind as a word, and nothing for a Grundposition', () => {
    expect(text).toContain('Bedarfsposition');
    expect(text).toContain('Wahlposition, Gruppe A');
    expect(text).not.toContain('Grundposition');
  });

  it('prints a Hinweistext with no quantity or price and does not call it unpriced', () => {
    expect(text).toContain('Hinweistext');
    expect(result.unpriced).not.toContain('01.0040');
  });

  it('reads a Bedarf without „ohne GP“ as mit GP — out of the total by default — and counts a Wahl without role (0047)', () => {
    expect(result.net).toBeCloseTo(10 * 24 + 10 * 3, 2);
  });
});

describe('Positionsarten as an AVA knows them (0047)', () => {
  const ab = {
    ...position('01.0005', 'Ausfuehrungsbeschreibung Trockenbauwaende', 0, null),
    key: 'ab',
    kind: 'ausfuehrungsbeschreibung',
    unit: '',
  } as Position;
  const wand = { ...position('01.0010', 'Wand 100 mm', 10, 40), executionAs: 'ab' } as Position;
  const zulage = {
    ...position('01.0020', 'Zulage Feuchtraumplatte', 10, 6),
    kind: 'zulage',
    addOnTo: wand.key,
  } as Position;
  const bedarf = {
    ...position('01.0030', 'Revisionsoeffnung', 2, 85),
    kind: 'bedarf',
    withTotal: false,
  } as Position;
  const alternativ = {
    ...position('01.0040', 'Unterdecke Metallkassetten', 10, 50),
    kind: 'wahl',
    alternativeGroup: 'A',
    alternativeRole: 'alternativ',
  } as Position;
  const doku = {
    ...position('01.0001', 'Vortext Wachbetrieb', 0, null),
    kind: 'dokument',
    unit: '',
  } as Position;
  const alle = [doku, ab, wand, zulage, bedarf, alternativ];
  const result = buildLvPdf(TITLES.slice(0, 1), alle, { ...OPTIONS, withPrices: true });
  const text = textOf(result.bytes);

  it('keeps Bedarf ohne GP and the alternative out of the title sum and the net total', () => {
    expect(result.net).toBe(10 * 40 + 10 * 6);
  });

  it('prints the references with current OZ, „ohne GP" and the sum shares in words', () => {
    expect(text).toContain('Zulage zu 01.0010');
    expect(text).toContain('Bedarfsposition ohne GP');
    expect(text).toContain('Alternativposition, Gruppe A');
    expect(text).toContain('GP nicht in der Summe');
    expect(text).toContain('nicht in der Summe: Bedarf ohne GP');
    expect(text).toContain('davon Zulagen 60,00');
  });

  it('prints no OZ for a Dokument and does not call an AB or a Dokument unpriced', () => {
    expect(text).not.toContain('01.0001');
    expect(text).toContain('Vortext Wachbetrieb');
    expect(result.unpriced).toEqual([]);
  });

  it('follows the project’s sum rule', () => {
    const ohneZulage = buildLvPdf(TITLES.slice(0, 1), alle, {
      ...OPTIONS,
      withPrices: true,
      sumRule: { bedarfMitGp: true, zulage: false },
    });
    expect(ohneZulage.net).toBe(400);
  });
});
