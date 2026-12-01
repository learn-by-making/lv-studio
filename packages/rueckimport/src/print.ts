import { round2 } from '@lv-studio/lv-model';
import type { Column, ConvertedTable, CellValue } from '@lv-studio/wandler';
import type { PriceReference, BidComparison, ComparisonRow } from './bid-comparison.js';
import type { Outlier } from './statistics.js';

/**
 * The Preisspiegel for print (0051, refined 30 Oct 2026): a `Tabelle` laid out for `tabelleZuPdf`,
 * `tabelleZuXlsx` or `tabelleZuCsv`.
 *
 * - `ava` — the arrangement AVA programs print: per bidder EP and GP side by side, the lowest EP
 *   of a row marked „min" and the highest „max" as words in the cell, a sum row and the Rangfolge,
 *   landscape. Which AVA it resembles is not claimed; it is the common arrangement, not a copy.
 * - `eigen` — the planner ticks the columns.
 * Either way the planner chooses the bidders printed (`bieter`) and the marks (`marken`): min/max
 * and outliers — against the bidder field and against Schätzpreis, budget and reference prices.
 * `preisspiegelAusreisserListe` prints only the outliers.
 *
 * The marks are words, not colours (status is never carried by colour alone), and stay readable
 * in Helvetica, which has no triangle glyph. The ranking sentence and the draft note travel as
 * table notes and are printed under the title.
 */

export type PrintLayout = 'ava' | 'eigen';

export interface PrintColumns {
  menge: boolean;
  schaetzpreis: boolean;
  /** Budget EP (only where a budget was given). */
  budget: boolean;
  /** Median of the office's earlier prices (only where the Preisdatenbank had some). */
  referenz: boolean;
  /** GP = own quantity × EP, per bidder. */
  gp: boolean;
  /** Deviation from the Schätzpreis in %, per bidder. */
  abweichung: boolean;
  /** Min, Median, Max per row. */
  statistik: boolean;
  /** Mittelwert per row. */
  mittel: boolean;
  hinweise: boolean;
}

/** What is marked next to an EP. */
export interface PrintMarks {
  /** „min" / „max": lowest and highest EP of the row among the printed bidders. */
  minMax: boolean;
  /** „auff." (outside the band around the median), „Schätz." / „Budget" / „Ref." (around those). */
  ausreisser: boolean;
}

export interface PrintOptions {
  layout: PrintLayout;
  /** Only for `eigen`; `ava` has its own set. */
  spalten?: Partial<PrintColumns>;
  marken?: Partial<PrintMarks>;
  /** Indexes into `spiegel.bieter`; default all, in their order. */
  bieter?: readonly number[];
  /** The Rangfolge row under the sums (default on). */
  wertung?: boolean;
  titel?: string;
  /** Project, Gewerk, Vergabenummer — printed as notes under the title. */
  kopf?: string[];
}

export const PRINT_LAYOUTS: Record<
  PrintLayout,
  { name: string; spalten: PrintColumns; marken: PrintMarks; quer: boolean }
> = {
  ava: {
    name: 'wie aus der AVA gewohnt',
    spalten: {
      menge: true,
      schaetzpreis: true,
      budget: false,
      referenz: false,
      gp: true,
      abweichung: false,
      statistik: false,
      mittel: false,
      hinweise: false,
    },
    marken: { minMax: true, ausreisser: true },
    quer: true,
  },
  eigen: {
    name: 'eigenes Layout',
    spalten: {
      menge: true,
      schaetzpreis: true,
      budget: true,
      referenz: true,
      gp: false,
      abweichung: true,
      statistik: true,
      mittel: true,
      hinweise: true,
    },
    marken: { minMax: true, ausreisser: true },
    quer: true,
  },
};

export interface BidComparisonPrint {
  tabelle: ConvertedTable;
  /** For `tabelleZuPdf`. */
  pdf: { titel: string; quer: boolean };
  spalten: PrintColumns;
}

const REFERENCE_MARKER: Record<PriceReference, string> = { schaetzung: 'Schätz.', budget: 'Budget', referenz: 'Ref.' };
const REFERENCE_COLUMN: Record<PriceReference | 'feld', string> = {
  feld: 'Bieterfeld (Median)',
  schaetzung: 'Schätzpreis',
  budget: 'Budgetpreis',
  referenz: 'Preisdatenbank (Median)',
};

function selection(mirror: BidComparison, bidder?: readonly number[]): number[] {
  const all = mirror.bieter.map((_, i) => i);
  if (!bidder) return all;
  return all.filter((i) => bidder.includes(i));
}

function markerOf(z: ComparisonRow, i: number, printed: readonly number[], marks: PrintMarks): string {
  const ep = z.eps[i] ?? null;
  if (ep === null) return '';
  const parts: string[] = [];
  if (marks.minMax) {
    const values = printed.map((b) => z.eps[b] ?? null).filter((e): e is number => e !== null);
    if (values.length > 1) {
      if (ep === Math.min(...values)) parts.push('min');
      if (ep === Math.max(...values)) parts.push('max');
    }
  }
  if (marks.ausreisser) {
    if (z.auffaellig[i]) parts.push('auff.');
    for (const k of ['schaetzung', 'budget', 'referenz'] as const) {
      if (z.bezug[k][i]) parts.push(REFERENCE_MARKER[k]);
    }
  }
  return parts.join(' ');
}

export function bidComparisonPrint(mirror: BidComparison, options: PrintOptions): BidComparisonPrint {
  const layout = PRINT_LAYOUTS[options.layout];
  const chosen: PrintColumns =
    options.layout === 'eigen' ? { ...layout.spalten, ...options.spalten } : layout.spalten;
  // A budget or reference column without a single value would be an empty claim.
  const s: PrintColumns = {
    ...chosen,
    budget: chosen.budget && mirror.zeilen.some((z) => z.budgetpreis !== null),
    referenz: chosen.referenz && mirror.zeilen.some((z) => z.referenz !== null),
  };
  const marks: PrintMarks = { ...layout.marken, ...options.marken };
  const marked = marks.minMax || marks.ausreisser;
  const bidder = selection(mirror, options.bieter);

  const columns: Column[] = [
    { key: 'oz', label: 'OZ' },
    { key: 'kurztext', label: 'Kurztext' },
    ...(s.menge ? [{ key: 'menge', label: 'Menge' }, { key: 'einheit', label: 'Einheit' }] : []),
    ...(s.schaetzpreis ? [{ key: 'schaetzpreis', label: 'Schätzpreis', einheit: '€' }] : []),
    ...(s.budget ? [{ key: 'budget', label: 'Budgetpreis', einheit: '€' }] : []),
    ...(s.referenz ? [{ key: 'referenz', label: 'Preisdatenbank (Median)', einheit: '€' }] : []),
  ];
  for (const i of bidder) {
    const b = mirror.bieter[i] as string;
    columns.push({ key: `ep_${i}`, label: `EP ${b}`, einheit: '€' });
    if (marked) columns.push({ key: `mk_${i}`, label: '' });
    if (s.gp) columns.push({ key: `gp_${i}`, label: `GP ${b}`, einheit: '€' });
    if (s.abweichung) columns.push({ key: `abw_${i}`, label: `Abw. ${b}`, einheit: '%' });
  }
  if (s.statistik) columns.push({ key: 'min', label: 'Min', einheit: '€' }, { key: 'median', label: 'Median', einheit: '€' });
  if (s.mittel) columns.push({ key: 'mittel', label: 'Mittel', einheit: '€' });
  if (s.statistik) columns.push({ key: 'max', label: 'Max', einheit: '€' });
  if (s.hinweise) columns.push({ key: 'hinweise', label: 'Hinweise' });

  const lines: Record<string, CellValue>[] = mirror.zeilen.map((z) => {
    const row: Record<string, CellValue> = { oz: z.oz, kurztext: z.kurztext };
    if (s.menge) {
      row.menge = z.menge;
      row.einheit = z.einheit || null;
    }
    if (s.schaetzpreis) row.schaetzpreis = z.schaetzpreis;
    if (s.budget) row.budget = z.budgetpreis;
    if (s.referenz) row.referenz = z.referenz?.median ?? null;
    for (const i of bidder) {
      const ep = z.eps[i] ?? null;
      row[`ep_${i}`] = ep;
      if (marked) row[`mk_${i}`] = markerOf(z, i, bidder, marks) || null;
      if (s.gp) row[`gp_${i}`] = ep === null || z.menge === null ? null : round2(ep * z.menge);
      if (s.abweichung) row[`abw_${i}`] = z.abweichungProzent[i] ?? null;
    }
    if (s.statistik) {
      row.min = z.min;
      row.median = z.median;
      row.max = z.max;
    }
    if (s.mittel) row.mittel = z.mittelwert;
    if (s.hinweise) {
      const flagged = bidder.flatMap((i) => {
        const b = mirror.bieter[i];
        return [z.auffaellig[i], z.bezug.schaetzung[i], z.bezug.budget[i], z.bezug.referenz[i]]
          .filter((a) => a)
          .map((a) => `${b}: ${a?.text}`);
      });
      const all = [...z.hinweise, ...flagged];
      row.hinweise = all.length > 0 ? all.join(' · ') : null;
    }
    return row;
  });

  // The sum row: a sum with gaps names them; a bidder without any price has no sum.
  const sum: Record<string, CellValue> = { oz: null, kurztext: 'Summe netto' };
  if (s.schaetzpreis) {
    sum.schaetzpreis =
      mirror.schaetzsumme.ohnePreis === mirror.zeilen.length ? null : mirror.schaetzsumme.summe;
  }
  if (s.budget && mirror.budgetsumme) {
    sum.budget =
      mirror.budgetsumme.ohnePreis === mirror.zeilen.length ? null : mirror.budgetsumme.summe;
  }
  for (const i of bidder) {
    const x = mirror.summen[i];
    if (!x) continue;
    const withoutAny = x.ohnePreis === mirror.zeilen.length;
    sum[s.gp ? `gp_${i}` : `ep_${i}`] = withoutAny ? null : x.summe;
    if (marked) sum[`mk_${i}`] = x.ohnePreis > 0 ? `${x.ohnePreis} o. Preis` : null;
  }
  lines.push(sum);

  // The Rangfolge among all bidders (a rank does not change because a column is not printed).
  if (options.wertung !== false) {
    const rank: Record<string, CellValue> = { oz: null, kurztext: 'Rang (nachgerechnete Summe)' };
    for (const i of bidder) {
      const w = mirror.wertung.zeilen.find((x) => x.index === i);
      rank[s.gp ? `gp_${i}` : `ep_${i}`] = w?.rang != null ? `${w.rang}` : 'nicht gereiht';
      if (marked && w?.abstandProzent) rank[`mk_${i}`] = `+${w.abstandProzent} %`;
    }
    lines.push(rank);
  }

  const title = options.titel ?? 'Preisspiegel';
  const legend = [
    ...(marks.minMax ? ['min / max: niedrigster / höchster EP der Zeile unter den gedruckten Bietern'] : []),
    ...(marks.ausreisser
      ? [
          'auff.: außerhalb des Ausreißerbands um den Median; Schätz. / Budget / Ref.: außerhalb des Bands um Schätzpreis, Budgetpreis, Preisdatenbank',
        ]
      : []),
  ];
  return {
    tabelle: {
      name: title,
      spalten: columns,
      zeilen: lines,
      hinweise: [
        ...(options.kopf ?? []),
        `Layout: ${layout.name}`,
        ...(bidder.length < mirror.bieter.length
          ? [`Gedruckt: ${bidder.length} von ${mirror.bieter.length} Bietern (${bidder.map((i) => mirror.bieter[i]).join(', ')})`]
          : []),
        ...legend,
        ...(mirror.budgetQuelle ? [`Budget: ${mirror.budgetQuelle}`] : []),
        ...(mirror.bandHinweis ? [mirror.bandHinweis] : []),
        mirror.wertung.hinweis,
        mirror.entwurf,
      ],
    },
    pdf: { titel: title, quer: layout.quer },
    spalten: s,
  };
}

/** One outlier: a bidder's EP outside a band, with what it was compared with. */
export interface OutlierEntry {
  oz: string;
  kurztext: string;
  einheit: string;
  bieter: string;
  ep: number;
  bezug: PriceReference | 'feld';
  /** The median of the bidder field, the Schätzpreis, the budget or the reference median. */
  bezugswert: number | null;
  prozent: number;
  text: string;
}

/** Every outlier of the Preisspiegel, row by row, among the chosen bidders. */
export function outlierList(mirror: BidComparison, bidder?: readonly number[]): OutlierEntry[] {
  const chosen = selection(mirror, bidder);
  return mirror.zeilen.flatMap((z) =>
    chosen.flatMap((i) => {
      const ep = z.eps[i] ?? null;
      if (ep === null) return [];
      const name = mirror.bieter[i] as string;
      const per: [PriceReference | 'feld', Outlier | null | undefined, number | null][] = [
        ['feld', z.auffaellig[i], z.median],
        ['schaetzung', z.bezug.schaetzung[i], z.schaetzpreis],
        ['budget', z.bezug.budget[i], z.budgetpreis],
        ['referenz', z.bezug.referenz[i], z.referenz?.median ?? null],
      ];
      return per.flatMap(([reference, a, fileValue]) =>
        a
          ? [{ oz: z.oz, kurztext: z.kurztext, einheit: z.einheit, bieter: name, ep, bezug: reference, bezugswert: fileValue, prozent: a.prozent, text: a.text }]
          : [],
      );
    }),
  );
}

/** Only the outliers, for print or a spreadsheet. */
export function bidComparisonOutlierPrint(
  mirror: BidComparison,
  options: { bieter?: readonly number[]; titel?: string; kopf?: string[] } = {},
): BidComparisonPrint {
  const liste = outlierList(mirror, options.bieter);
  const title = options.titel ?? 'Ausreißer im Preisspiegel';
  return {
    tabelle: {
      name: title,
      spalten: [
        { key: 'oz', label: 'OZ' },
        { key: 'kurztext', label: 'Kurztext' },
        { key: 'einheit', label: 'Einheit' },
        { key: 'bieter', label: 'Bieter' },
        { key: 'ep', label: 'EP', einheit: '€' },
        { key: 'bezug', label: 'Verglichen mit' },
        { key: 'bezugswert', label: 'Bezugswert', einheit: '€' },
        { key: 'prozent', label: 'Abweichung', einheit: '%' },
        { key: 'text', label: 'Befund' },
      ],
      zeilen: liste.map((x) => ({
        oz: x.oz,
        kurztext: x.kurztext,
        einheit: x.einheit || null,
        bieter: x.bieter,
        ep: x.ep,
        bezug: REFERENCE_COLUMN[x.bezug],
        bezugswert: x.bezugswert,
        prozent: x.prozent,
        text: x.text,
      })),
      hinweise: [
        ...(options.kopf ?? []),
        liste.length === 0 ? 'Keine Ausreißer.' : `${liste.length} Ausreißer`,
        ...(mirror.bandHinweis ? [mirror.bandHinweis] : []),
        'Auffällig heißt nicht falsch: ein kleines Los, ein schwerer Zugang, eine andere Lesart des Textes.',
        mirror.entwurf,
      ],
    },
    pdf: { titel: title, quer: true },
    spalten: PRINT_LAYOUTS.eigen.spalten,
  };
}
