/**
 * Naming a product in a position.
 *
 * A specification describes **what is wanted**, not **whose**. A column headed
 * „Fabrikat" in an imported list is a note the office made for itself; copying
 * it into the position text turns an internal note into a specification of a
 * manufacturer, and nobody decided that — the column was simply there.
 *
 * So the default here is inverted from what a naive mapping would do:
 *
 * - **A product name does not reach the position.** What reaches it are the
 *   neutral criteria the product stands for.
 * - **Tendering the name is a deliberate tick**, per field, never a default.
 * - **Where the name is tendered, the equivalence phrase goes with it**,
 *   automatically, in the office's own wording.
 *
 * What this file does **not** do is tell anyone what procurement law requires.
 * It makes the safe thing the default and the deviation a visible decision, and
 * it reports what it suppressed — all three are statements about the document,
 * which is as far as this code can honestly go. Judging a text is the
 * Produktcheck's job, and a check reports.
 */

export interface ProductPolicy {
  /**
   * Append the equivalence phrase wherever a product name is tendered.
   *
   * On by default. Switching it off leaves a product name standing alone in the
   * position, which is what the setting says it does.
   */
  addEquivalence: boolean;
  /** The phrase itself. The office's wording, not this package's. */
  equivalenceText: string;
}

export function defaultProductPolicy(): ProductPolicy {
  return { addEquivalence: true, equivalenceText: 'oder gleichwertig' };
}

/**
 * A field whose values name a product rather than describe a property.
 *
 * `criteria` is what the position says **instead** of the name: the properties
 * the product was chosen for. Empty criteria with `tender: false` means the
 * field contributes nothing at all — which is safe and incomplete at the same
 * time, and is reported rather than left to be noticed.
 */
export interface ProductField {
  /** Column or field name, as the source spells it. */
  key: string;
  /** Tender the name itself. Off by default. */
  tender: boolean;
  /** The neutral description that replaces the name. */
  criteria: string;
}

export function productField(key: string): ProductField {
  return { key, tender: false, criteria: '' };
}

/**
 * Headings that name a product.
 *
 * Deliberately short and deliberately **not** including „Typ": a door type is
 * `T30-1`, a window type is a construction, and only sometimes is it a brand.
 * A word that is usually a property must not be treated as a brand, because the
 * consequence — silently dropping the column out of the description — is the
 * expensive direction to be wrong in.
 *
 * This is a proposal. The planner confirms it, like every other mapping.
 */
const PRODUCT_WORDS =
  /\b(fabrikat|leitfabrikat|leitprodukt|hersteller|herstellerin|produkt|marke|erzeugnis)\b/i;

export function looksLikeProduct(heading: string): boolean {
  return PRODUCT_WORDS.test(heading);
}

/** Every heading of a table that looks like it names a product. */
export function productColumns(headings: readonly string[]): string[] {
  return headings.filter((heading) => looksLikeProduct(heading));
}

export function fieldFor(fields: readonly ProductField[], key: string): ProductField | undefined {
  return fields.find((field) => field.key === key);
}

/**
 * What a product field contributes to a position text.
 *
 * `null` means: nothing, and that is a gap worth reporting. The three cases are
 * genuinely different and the caller needs to tell them apart.
 */
export function productText(
  field: ProductField,
  value: string,
  policy: ProductPolicy,
): { text: string; suppressed: boolean } | null {
  const named = value.trim();

  if (!field.tender) {
    // The name stays out. What goes in is what it stood for.
    const criteria = field.criteria.trim();
    if (criteria === '') return null;
    return { text: criteria, suppressed: named !== '' };
  }

  if (named === '') return null;
  const addition =
    policy.addEquivalence && policy.equivalenceText.trim() !== ''
      ? `, ${policy.equivalenceText.trim()}`
      : '';
  // Never twice: a list that already wrote „oder gleichwertig" into the cell
  // would otherwise get it again.
  const already =
    policy.equivalenceText.trim() !== '' &&
    named.toLowerCase().includes(policy.equivalenceText.trim().toLowerCase());
  return { text: already ? named : `${named}${addition}`, suppressed: false };
}

export interface ProductReport {
  /** Fields whose name was kept out of the text, with how many rows had one. */
  suppressed: { key: string; rows: number }[];
  /** Fields that are neither tendered nor replaced by criteria. */
  silent: string[];
  /** Fields whose name is tendered. */
  tendered: string[];
}

export function emptyProductReport(): ProductReport {
  return { suppressed: [], silent: [], tendered: [] };
}

/** One sentence about what happened to the product names. */
export function productSummary(report: ProductReport, policy: ProductPolicy): string {
  const parts: string[] = [];
  if (report.tendered.length > 0) {
    parts.push(
      `${report.tendered.length} Fabrikat(e) ausgeschrieben${
        policy.addEquivalence ? ` mit „${policy.equivalenceText}“` : ' ohne Zusatz'
      }`,
    );
  }
  const kept = report.suppressed.reduce((sum, entry) => sum + entry.rows, 0);
  if (kept > 0) parts.push(`${kept} Produktangabe(n) nicht übernommen`);
  if (report.silent.length > 0) {
    parts.push(`${report.silent.length} ohne Kriterien — insoweit unbeschrieben`);
  }
  return parts.length === 0 ? 'Keine Produktangaben in der Liste.' : parts.join(' · ');
}
