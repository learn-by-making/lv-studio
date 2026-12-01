/**
 * de-DE number handling. The whole product speaks German number format
 * (1.234,56) at its edges — files, UI, exports — and plain numbers inside.
 */

const QTY = new Intl.NumberFormat('de-DE', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Format a quantity for display. `null`/NaN renders as an em dash, never "0". */
export function fmt(n: number | null | undefined): string {
  return n == null || Number.isNaN(n) ? '—' : QTY.format(n);
}

/** Format a money amount. A missing price is a statement, not a zero. */
export function eur(n: number | null | undefined): string {
  return n == null || Number.isNaN(n) ? 'ohne Preis' : `${QTY.format(n)} €`;
}

/**
 * The leading number of a cell with the dots as they were written: what
 * `parseDe` reads. `1.234,56 m²` → `1.234,56`.
 */
function numberPart(value: string): string {
  const t = value.trim().replace(/\s/g, '').replace(/€/g, '');
  return /^[+-]?[\d.,]*/.exec(t)?.[0] ?? '';
}

/**
 * Dots that can be German thousands separators: `1.234`, `12.345.678`. Not
 * `0.885` — nobody writes a leading zero group — and not `46.80`.
 */
const THOUSANDS_ONLY = /^[+-]?[1-9]\d{0,2}(?:\.\d{3})+$/;

/**
 * Parse a German-formatted number out of spreadsheet or user input.
 * Tolerates thousands dots, decimal commas, currency signs and stray spaces.
 * Returns `null` for anything that is not a number — callers must handle it.
 *
 * A dot is a thousands separator only where it can be one: with a decimal
 * comma behind it (`1.234,56`) or in front of groups of exactly three digits
 * (`1.234`). Anything else with a single dot (`46.80`, `2.6`, `0.885`) cannot
 * be a German thousands group and is read as a decimal dot, the way an English
 * export writes it. A shape that fits neither (`1.2.3`, `1,234.56`) is not
 * guessed at: it is `null`. `1.234` stays 1234 — German first — but it is
 * ambiguous, and `isAmbiguousDe()` says so for callers that can report it.
 */
export function parseDe(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value == null) return null;
  const head = numberPart(String(value));
  if (!/\d/.test(head)) return null;
  const comma = head.indexOf(',');
  const dots = (head.match(/\./g) ?? []).length;
  let t: string;
  if (dots === 0) {
    t = head.replace(',', '.');
  } else if (comma >= 0) {
    // German: dots before the comma. A dot after the comma is another format.
    if (head.lastIndexOf('.') > comma) return null;
    t = head.replace(/\./g, '').replace(',', '.');
  } else if (THOUSANDS_ONLY.test(head)) {
    t = head.replace(/\./g, '');
  } else if (dots === 1) {
    t = head;
  } else {
    return null;
  }
  const n = Number.parseFloat(t);
  return Number.isNaN(n) ? null : n;
}

/**
 * Whether `parseDe` had to choose between two readings: `1.234` is 1234 in
 * German and 1,234 in English. `parseDe` reads it German; a caller that can
 * warn should, because a list with dot decimals and three places would be off
 * by a factor of a thousand.
 */
export function isAmbiguousDe(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  return THOUSANDS_ONLY.test(numberPart(value));
}

/** Round to two decimals. Quantities are carried at cm²/cm precision. */
export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Fixed three decimals, as GAEB requires for `Qty`. */
export function qty3(n: number): string {
  return n.toFixed(3);
}
