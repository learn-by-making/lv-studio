import { parseDe, type SourceTable } from '@lv-studio/lv-model';

/**
 * Reading a component list: which column is an identity, which is a quantity,
 * which is a property.
 *
 * The difference from „Listen → LV" is one thing and it is the whole point:
 * there, a row produces **one** quantity. Here a row is a *component* and
 * carries **several** quantities in **different units** — a wall measured once
 * gives its concrete in m³, its formwork in m², its top and bottom joints in m.
 * Each of those is a different service at a different price, so each becomes
 * its own position.
 *
 * Nothing here converts anything. There is no factor from m² to m³ and this
 * module will not invent one: the numbers are already in the list, and the job
 * is to say which becomes which position, in which unit, and where one has to
 * be divided.
 */

/** What a column is for. */
export const columnRoles = ['kennzeichen', 'menge', 'eigenschaft', 'bemerkung'] as const;
export type ColumnRole = (typeof columnRoles)[number];

export const ROLE_LABEL: Record<ColumnRole, string> = {
  kennzeichen: 'Kennzeichen',
  menge: 'Menge',
  eigenschaft: 'Eigenschaft',
  bemerkung: 'Bemerkung',
};

/**
 * Units recognised in a column heading.
 *
 * Read **out of the heading**, never guessed from the values: „24,00" is a
 * number and says nothing about whether it is square metres or running metres,
 * and a position in the wrong unit is priced wrongly.
 *
 * Anchored to the end of the heading or to a bracket, because that is where a
 * unit is written — „Schalung m²", „Beton [m³]", „Menge (Stk)". An unanchored
 * pattern matched the final t of „Schalqualität", since a word boundary in
 * JavaScript falls either side of an umlaut: a one-letter unit searched for
 * anywhere in German text finds itself everywhere.
 */
const UNIT_PATTERNS: { unit: string; pattern: RegExp }[] = [
  { unit: 'm³', pattern: /(?:^|[\s[(/])(?:m3|m³|cbm)\s*[\])]?\s*$/i },
  { unit: 'm²', pattern: /(?:^|[\s[(/])(?:m2|m²|qm)\s*[\])]?\s*$/i },
  { unit: 'm', pattern: /(?:^|[\s[(/])(?:m|lfm|lfdm|lfd\.?\s*m)\s*[\])]?\s*$/i },
  { unit: 'Stk', pattern: /(?:^|[\s[(/])(?:stk|st|stück|anzahl)\s*[\])]?\s*$/i },
  { unit: 'kg', pattern: /(?:^|[\s[(/])kg\s*[\])]?\s*$/i },
  { unit: 't', pattern: /(?:^|[\s[(/])t\s*[\])]?\s*$/i },
  { unit: 'h', pattern: /(?:^|[\s[(/])(?:h|std)\s*[\])]?\s*$/i },
];

/** The unit a heading names, or `null` when it names none. */
export function unitOf(heading: string): string | null {
  for (const entry of UNIT_PATTERNS) {
    if (entry.pattern.test(heading)) return entry.unit;
  }
  return null;
}

/** The heading without its unit, as the position label: `Schalung m²` → `Schalung`. */
export function labelOf(heading: string): string {
  const stripped = heading
    .replace(
      /(?:^|[\s[(/])(?:m3|m³|cbm|m2|m²|qm|lfm|lfdm|lfd\.?\s*m|m|stk|st|stück|anzahl|kg|t|h|std)\s*[\])]?\s*$/i,
      '',
    )
    .replace(/[\s:_\-/[(]+$/, '')
    .trim();
  return stripped === '' ? heading.trim() : stripped;
}

export interface QuantityColumn {
  /** Heading in the table. */
  column: string;
  /** What the position is called: the heading without its unit. */
  label: string;
  /** Billing unit. Empty means the planner has not said yet. */
  unit: string;
  /**
   * Property columns that each describe one part of this quantity.
   *
   * Empty or one entry means the quantity is billed as a whole. Two entries
   * mean it covers two parts — the two faces of a wall — and is divided.
   */
  parts: string[];
  /**
   * How the quantity divides between the parts, as shares summing to 1.
   *
   * `null` means equal parts: the only defensible placeholder, and a
   * **placeholder**, which is why it is unconfirmed and why the calculation
   * path says so in words. Where the true division is not equal — a shaft, an
   * L-shaped component — nobody but the planner knows it.
   */
  shares: number[] | null;
  /** False until the planner stands behind the division. */
  confirmed: boolean;
}

export interface ComponentMapping {
  /** Column identifying the component. Empty means the row number is used. */
  id: string;
  quantities: QuantityColumn[];
  /** Columns describing the component: they texture the position and may split it. */
  properties: string[];
  /**
   * Properties that make two components **different positions**.
   *
   * Empty by default, and that is a decision, not an omission. Grouping by a
   * property splits one position into several, which changes what the bidder
   * prices and therefore what the work costs — the same reason no column
   * defaults to being a ZULAGE. Grouping by every property is worse still: a
   * differing remark in one row would quietly produce a position of its own.
   *
   * Two groupings are **intrinsic** and not listed here, because they follow
   * from the data rather than from taste: the part a quantity was divided into,
   * and the designation a derived factor came from. Merging those would put a
   * wrong text on a right number.
   */
  groupBy: string[];
  /** Everything else. Carried into the long text, never dropped. */
  notes: string[];
}

/** How a column was classified, and how sure that is, for the mapping table. */
export interface ColumnGuess {
  column: string;
  role: ColumnRole;
  unit: string | null;
  /** Share of non-empty cells that parse as a number. */
  numeric: number;
}

const ID_WORDS = /\b(nr|nummer|kennzeichen|bauteil|pos|position|bezeichnung|id)\b/i;

/**
 * Classify every column of a table.
 *
 * A quantity column is one whose values are numbers. That is a fact about the
 * data, not a guess about words — and it is deliberately the *only* thing
 * decided from the values. What a number **means** comes from the heading.
 */
export function guessColumns(table: SourceTable): ColumnGuess[] {
  const guesses = table.header.map((heading, index) => {
    let filled = 0;
    let numeric = 0;
    for (const row of table.rows) {
      const cell = (row[index] ?? '').trim();
      if (cell === '') continue;
      filled += 1;
      if (parseDe(cell) != null) numeric += 1;
    }
    const share = filled === 0 ? 0 : numeric / filled;
    const unit = unitOf(heading);

    // An id column is often numeric too, so the heading breaks the tie — and
    // a column with a unit in its heading is a quantity whatever it looks like.
    const role: ColumnRole =
      unit !== null && share >= 0.5
        ? 'menge'
        : ID_WORDS.test(heading) && share < 0.95
          ? 'kennzeichen'
          : share >= 0.8 && filled > 0
            ? 'menge'
            : heading.trim() === ''
              ? 'bemerkung'
              : 'eigenschaft';

    return { column: heading, role, unit, numeric: share };
  });

  // Exactly one identity column. A wall list has „Bauteil" **and**
  // „Bezeichnung", and both read like an id — but the second one is the
  // designation the thickness is hidden in, and treating it as an id would
  // drop it out of the properties altogether.
  let seen = false;
  return guesses.map((guess) => {
    if (guess.role !== 'kennzeichen') return guess;
    if (seen) return { ...guess, role: 'eigenschaft' as ColumnRole };
    seen = true;
    return guess;
  });
}

/** A first mapping from the guesses, for the planner to correct. */
export function mappingFrom(guesses: readonly ColumnGuess[]): ComponentMapping {
  const id = guesses.find((guess) => guess.role === 'kennzeichen')?.column ?? '';
  return {
    id,
    quantities: guesses
      .filter((guess) => guess.role === 'menge')
      .map((guess) => ({
        column: guess.column,
        label: labelOf(guess.column),
        unit: guess.unit ?? '',
        parts: [],
        shares: null,
        confirmed: false,
      })),
    properties: guesses
      .filter((guess) => guess.role === 'eigenschaft' && guess.column !== id)
      .map((guess) => guess.column),
    groupBy: [],
    notes: guesses.filter((guess) => guess.role === 'bemerkung').map((guess) => guess.column),
  };
}

/** The whole proposal in one sentence, for the screen and the log. */
export function mappingSentence(mapping: ComponentMapping): string {
  const withoutUnit = mapping.quantities.filter((entry) => entry.unit === '').length;
  return [
    `${mapping.quantities.length} Mengenspalte(n)`,
    `${mapping.properties.length} Eigenschaft(en)`,
    mapping.groupBy.length === 0 ? 'keine Trennung' : `getrennt nach ${mapping.groupBy.join(', ')}`,
    withoutUnit > 0 ? `${withoutUnit} ohne Einheit — bitte ergänzen` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}
