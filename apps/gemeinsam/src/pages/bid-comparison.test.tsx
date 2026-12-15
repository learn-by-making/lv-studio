// @vitest-environment jsdom
import { useStore } from '@lv-studio/app-state';
import { type BidComparison, rating } from '@lv-studio/rueckimport';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BidComparisonOutput, BidComparisonBand, BidComparisonSums, BidComparisonTable, BidComparisonRating } from './bid-comparison.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const MIRROR = {
  bieter: ['Bieter A', 'Bieter B'],
  zeilen: [
    {
      oz: '01.0010',
      kurztext: 'Estrich',
      einheit: 'm²',
      menge: 120,
      schaetzpreis: 30,
      eps: [31, 52],
      min: 31,
      median: 41.5,
      max: 52,
      mittelwert: 41.5,
      auffaellig: [null, { art: 'hoch', text: '25 % über dem Median' }],
      anzahl: 2,
      abweichungProzent: [3.3, 73.3],
      budgetpreis: null,
      referenz: null,
      bezug: { schaetzung: [null, null], budget: [null, null], referenz: [null, null] },
      hinweise: [],
    },
    {
      oz: '01.0020',
      kurztext: 'Sockelleiste',
      einheit: 'm',
      menge: null,
      schaetzpreis: null,
      eps: [8, null],
      min: 8,
      median: 8,
      max: 8,
      mittelwert: 8,
      auffaellig: [null, null],
      anzahl: 1,
      abweichungProzent: [null, null],
      budgetpreis: null,
      referenz: null,
      bezug: { schaetzung: [null, null], budget: [null, null], referenz: [null, null] },
      hinweise: [],
    },
  ],
  summen: [
    { bieter: 'Bieter A', summe: 3720, ohnePreis: 0, withoutQuantity: 0 },
    { bieter: 'Bieter B', summe: 6240, ohnePreis: 1, withoutQuantity: 2 },
  ],
  schaetzsumme: { summe: 3600, ohnePreis: 1, withoutQuantity: 0 },
  bericht: [],
  hinweis: 'Preisspiegel ohne Wertung.',
  entwurf: 'Entwurf',
  ausreisserRegel: {},
  auffaellig: 1,
  ohneBand: 1,
  bandHinweis: null,
  budgetsumme: null,
  budgetQuelle: null,
  bezugsBand: { value: 25, source: 'vorbelegt', confirmed: false },
  bezugAuffaellig: { schaetzung: 0, budget: 0, referenz: 0 },
  wertung: {
    zeilen: [
      { bieter: 'Bieter A', index: 0, summe: 3720, ohnePreis: 0, rang: 1, abstandProzent: 0, grund: null },
      { bieter: 'Bieter B', index: 1, summe: 6240, ohnePreis: 0, rang: 2, abstandProzent: 67.7, grund: null },
    ],
    ohneMenge: 1,
    hinweis: 'Rangfolge nach nachgerechneter Summe.',
  },
} as unknown as BidComparison;

beforeEach(() => {
  useStore.setState((s) => ({ moduleResults: { ...s.moduleResults, preisspiegel: [MIRROR] } }));
});
afterEach(() => {
  cleanup();
  useStore.setState((s) => ({ moduleResults: { ...s.moduleResults, preisspiegel: [] } }));
});

describe('shared building blocks (0055)', () => {
  it('a part outside a layout says what is missing instead of drawing something unstyled', () => {
    expect(() => render(<BidComparisonTable />)).toThrow(/GestaltungsRahmen/);
  });

  it('draws with the layout’s controls and words; missing stays missing, never 0', () => {
    render(
      <DesignFrame value={BARE}>
        <BidComparisonSums />
        <BidComparisonTable />
        <BidComparisonOutput />
      </DesignFrame>,
    );
    const row = document.querySelector('[data-oz="01.0020"]') as HTMLElement;
    expect(row.textContent).toContain('fehlt');
    expect(row.textContent).toContain('—');
    expect(row.textContent).not.toMatch(/\b0,00\b/);
    expect(document.querySelector('[data-ps-summen]')?.textContent).toContain('Bieter B: 6.240,00 € (1 ohne Preis, 2 ohne Menge)');
    // The layout chose a select for the print layout and one button per format.
    expect(screen.getByRole('combobox', { name: TEXTS.bidComparison.printLayout })).toBeTruthy();
    for (const f of ['pdf', 'xlsx', 'csv']) expect(document.querySelector(`[data-ausgabe="${f}"]`)).toBeTruthy();
  });

  it('puts the outlier note in the cell, or lists it under the band — the layout’s choice', () => {
    const { unmount } = render(
      <DesignFrame value={BARE}>
        <BidComparisonTable />
      </DesignFrame>,
    );
    expect(document.querySelectorAll('[data-auffaellig]')).toHaveLength(1);
    unmount();
    render(
      <DesignFrame value={BARE}>
        <BidComparisonTable notableInCell={false} />
        <BidComparisonBand list />
        <BidComparisonRating />
      </DesignFrame>,
    );
    const notes = document.querySelectorAll('[data-auffaellig]');
    expect(notes).toHaveLength(1);
    expect(notes[0]?.textContent).toContain('01.0010 Estrich · Bieter B: 25 % über dem Median');
    // The Rangfolge: the first in bold, the distance to it per bidder.
    const rating = document.querySelector('[data-ps-wertung]') as HTMLElement;
    expect(rating.textContent).toMatch(/\+67,70? %/);
  });

  it('marks the lowest and highest EP of a row with a word, not only by weight', () => {
    render(
      <DesignFrame value={BARE}>
        <BidComparisonTable />
      </DesignFrame>,
    );
    const row = document.querySelector('[data-oz="01.0010"]') as HTMLElement;
    expect(row.querySelector('[data-ep="min"]')?.textContent).toMatch(/31,00 min/);
    expect(row.querySelector('[data-ep="max"]')?.textContent).toMatch(/52,00 max/);
  });
});

describe('a missing price and the test with replacements (0063)', () => {
  // Bieter B lacks the price of a row that has a quantity: red warning, unranked.
  const rows = MIRROR.zeilen.map((z) => (z.oz === '01.0020' ? { ...z, menge: 40 } : z));
  const GAP = { ...MIRROR, zeilen: rows, wertung: rating(MIRROR.bieter, rows) } as BidComparison;

  it('shows the missing price as a warning with words; replacements only after asking, marked, the bid unchanged', () => {
    useStore.setState((s) => ({ moduleResults: { ...s.moduleResults, preisspiegel: [GAP] } }));
    render(
      <DesignFrame value={BARE}>
        <BidComparisonRating />
      </DesignFrame>,
    );
    const t = TEXTS.bidComparison;
    const warning = document.querySelector('[data-ps-fehlt="Bieter B"]') as HTMLElement;
    expect(warning.className).toBe('warnung');
    expect(warning.textContent).toBe(t.missingPrice('Bieter B', 1));
    // Nothing is replaced before the planner says so.
    expect(screen.queryByText(t.substituteTitle)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t.substituteQuestion }));
    // What a replacement does is the tooltip of „Ja, Ersatzpreise einsetzen …“, no sentence on the surface (NF8).
    expect(screen.queryByText(t.substituteTip)).toBeNull();
    expect(document.querySelector(`[title="${t.substituteTip}"]`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t.substituteInsert }));
    expect(screen.getByText(t.substituteTitle)).toBeTruthy();
    const substitute = screen.getByText(/Ersatzpreis 01\.0020/);
    expect(substitute.className).toBe('warnung');
    expect(substitute.textContent).toContain('8,00');
    // B: 120 × 52 + 40 × 8 = 6560 > A: 120 × 31 + 40 × 8 = 4040 — the order of the complete bids stays.
    expect(screen.getByText(t.substituteStays('Bieter A · Bieter B'))).toBeTruthy();
    expect(GAP.zeilen[1]?.eps).toEqual([8, null]);
  });
});
