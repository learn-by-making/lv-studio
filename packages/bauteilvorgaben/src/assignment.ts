import { type ProductPolicy, productText } from '@lv-studio/lv-model';
import { type ComponentCatalogue, type ComponentEntry, entryFor, entryText } from './catalogue.js';

/**
 * Matching the catalogue to a list.
 *
 * Through the **designation**, once per distinct designation rather than once
 * per row — the same move as the thickness factors in the Mengenfächer, for the
 * same reason. A list of three hundred walls has four designations: four
 * decisions a person can actually check beat three hundred they have to trust.
 *
 * And a designation the catalogue does not know is **named**, not approximated.
 * A near-match („STB-Wand 24" against an entry for „STB-Wand 25") is the kind
 * of helpfulness that puts a fire rating on the wrong wall.
 */

export interface MatchEntry {
  designation: string;
  /** How many rows carry it. */
  count: number;
  entry: ComponentEntry | null;
}

export function matchDesignations(
  values: readonly string[],
  catalogue: ComponentCatalogue,
): MatchEntry[] {
  const counts = new Map<string, number>();
  for (const value of values) {
    const text = value.trim();
    if (text === '') continue;
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'))
    .map(([designation, count]) => ({
      designation,
      count,
      entry: entryFor(catalogue, designation) ?? null,
    }));
}

export interface MatchReport {
  matched: number;
  /** Designations the catalogue has no entry for, with their row counts. */
  unknown: { designation: string; count: number }[];
  /** Rows the catalogue could describe. */
  rows: number;
  /** Rows it could not. */
  rowsUnknown: number;
}

export function matchReport(matches: readonly MatchEntry[]): MatchReport {
  const unknown = matches.filter((match) => match.entry === null);
  return {
    matched: matches.length - unknown.length,
    unknown: unknown.map((match) => ({ designation: match.designation, count: match.count })),
    rows: matches
      .filter((match) => match.entry !== null)
      .reduce((sum, match) => sum + match.count, 0),
    rowsUnknown: unknown.reduce((sum, match) => sum + match.count, 0),
  };
}

export function matchSummary(report: MatchReport): string {
  if (report.matched === 0 && report.unknown.length === 0) {
    return 'Keine Bezeichnungen in der Liste.';
  }
  return [
    `${report.matched} Bezeichnung(en) im Katalog · ${report.rows} Zeilen`,
    report.unknown.length > 0
      ? `${report.unknown.length} unbekannt (${report.rowsUnknown} Zeilen bleiben ohne Vorgaben)`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The description of one component, for a position's long text.
 *
 * The requirements, and then the product — if there is one and it is wanted.
 * The product goes through the same gate as everywhere: the name stays out
 * unless somebody ticked it, and where it goes in the equivalence phrase goes
 * with it.
 */
export function describeEntry(entry: ComponentEntry, policy: ProductPolicy): string {
  const lines = entryText(entry);

  if (entry.product) {
    const rendered = productText(entry.product, entry.product.criteria, policy);
    // `productText` reads the criteria as the value when the name is not
    // tendered, which is exactly what should reach the text.
    if (entry.product.tender) {
      const named = productText(entry.product, entry.product.name ?? '', policy);
      if (named) lines.push(named.text);
    } else if (rendered) {
      lines.push(rendered.text);
    }
  }

  return lines.join('\n');
}
