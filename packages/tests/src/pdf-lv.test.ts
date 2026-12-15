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

  it('prints a text with the word „Text“, no quantity or price, and does not call it unpriced', () => {
    expect(text).toContain('Text');
    expect(text).not.toContain('Hinweistext');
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
    ...position('01.0001', 'Text Wachbetrieb', 0, null),
    kind: 'text',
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

  it('prints a text between positions as „Text“ and does not call an AB or a text unpriced', () => {
    expect(text).toContain('Text Wachbetrieb');
    expect(text).not.toContain('Vortext');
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

describe('texts beside Gliederungspunkte (GL.5)', () => {
  const positions = [position('01.0010', 'Kalkgipsputz Wand', 120.5, 24), position('02.0010', 'Anstrich Wand', 98, 9.8)];
  const result = buildLvPdf(TITLES, positions, {
    ...OPTIONS,
    withPrices: false,
    outlineTexts: [
      { id: 't1', slot: 0, text: 'Vorbemerkung zum LV\n\nZweiter Absatz der Vorbemerkung' },
      { id: 't2', slot: 1, text: 'Hinweis vor den Malerarbeiten' },
      { id: 't3', slot: 2, text: 'Schlusswort nach allem' },
      { id: 't4', slot: 1, text: '' },
    ],
  });
  const text = textOf(result.bytes);
  const at = (words: string) => text.indexOf(`(${words})`);

  it('prints each text where it stands in the reading order: before its Gliederungspunkt, the last after all', () => {
    expect(at('Vorbemerkung zum LV')).toBeGreaterThan(0);
    expect(at('Vorbemerkung zum LV')).toBeLessThan(at('01   Putzarbeiten'));
    expect(at('Zweiter Absatz der Vorbemerkung')).toBeLessThan(at('01   Putzarbeiten'));
    expect(at('Hinweis vor den Malerarbeiten')).toBeGreaterThan(at('Kalkgipsputz Wand'));
    expect(at('Hinweis vor den Malerarbeiten')).toBeLessThan(at('02   Malerarbeiten'));
    expect(at('Schlusswort nach allem')).toBeGreaterThan(at('Anstrich Wand'));
    expect(at('Schlusswort nach allem')).toBeLessThan(at('Zusammenstellung'));
  });

  it('prints the texts after the last Gliederungspunkt behind its sum on the same sheet (10.12.2026) and no empty text', () => {
    // Two sheets of positions and the Zusammenstellung: no sheet of their own for the last text.
    expect(result.pages).toBe(3);
    expect(at('Schlusswort nach allem')).toBeGreaterThan(at('Summe 02 Malerarbeiten, netto'));
    const sheets = text.split('Leistungsverzeichnis ohne Preise');
    expect(sheets.findIndex((s) => s.includes('(Schlusswort nach allem)'))).toBe(sheets.findIndex((s) => s.includes('(Summe 02 Malerarbeiten, netto)')));
    expect(text).not.toContain('ohne Inhalt');
  });

  it('is the same file without texts', () => {
    const plain = buildLvPdf(TITLES, positions, { ...OPTIONS, withPrices: false });
    expect(buildLvPdf(TITLES, positions, { ...OPTIONS, withPrices: false, outlineTexts: [] }).bytes).toEqual(plain.bytes);
  });
});

describe('a sum after each Gliederungspunkt of every level (NE1.5)', () => {
  const at = (oz: string, short: string, quantity: number, price: number) => ({ ...position(oz, short, quantity, price), title: oz.split('.').slice(0, -1).join('.') });
  const titles: PdfTitle[] = [
    { oz: '1', name: 'Ausbau' },
    { oz: '1.01', name: 'Putzarbeiten' },
    { oz: '1.02', name: 'Malerarbeiten' },
    { oz: '2', name: 'Türen' },
    { oz: '2.01', name: 'Innentüren' },
  ];
  const positions = [at('1.01.0010', 'Kalkgipsputz Wand', 10, 20), at('1.02.0010', 'Anstrich Wand', 10, 5), at('2.01.0010', 'Innentür', 2, 500)];
  const text = textOf(buildLvPdf(titles, positions, { ...OPTIONS, withPrices: true }).bytes);
  const where = (words: string) => text.indexOf(`(${words})`);

  it('prints the sum of a Gliederungspunkt above after the last one in it, with what all below it cost', () => {
    expect(where('Summe 1.01 Putzarbeiten, netto')).toBeGreaterThan(0);
    expect(where('Summe 1.02 Malerarbeiten, netto')).toBeGreaterThan(where('Summe 1.01 Putzarbeiten, netto'));
    expect(where('Summe 1 Ausbau, netto')).toBeGreaterThan(where('Summe 1.02 Malerarbeiten, netto'));
    expect(where('Summe 1 Ausbau, netto')).toBeLessThan(where('Innentür'));
    expect(where('Summe 2 Türen, netto')).toBeGreaterThan(where('Summe 2.01 Innentüren, netto'));
    // 10 × 20 + 10 × 5 = 250,00 for Ausbau, 2 × 500 = 1.000,00 for Türen.
    expect(text.slice(where('Summe 1 Ausbau, netto'), where('Summe 1 Ausbau, netto') + 200)).toContain('250,00');
    expect(text.slice(where('Summe 2 Türen, netto'), where('Summe 2 Türen, netto') + 200)).toContain('1.000,00');
  });
});
