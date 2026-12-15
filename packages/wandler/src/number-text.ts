/**
 * Numbers as people read them: de-DE, „286,4“ not „286.4“. Display only (the table PDF, the
 * Wandler's preview table, its messages); the files themselves write what their format demands.
 */
import type { CellValue, Column } from './types.js';

const MONEY = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const NUMBER = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 10 });
const PLAIN = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 10, useGrouping: false });

/** A column of money (its unit € or EUR): written and shown with two decimals. */
export function isMoneyColumn(column: Column): boolean {
  return /^(€|eur)$/i.test(column.einheit ?? '');
}

/** A cell as text: a number in German format (money with two decimals), a missing value empty. */
export function cellText(value: CellValue | undefined, column: Column): string {
  if (value == null) return '';
  if (typeof value === 'number') return isMoneyColumn(column) ? MONEY.format(value) : NUMBER.format(value);
  return value.replace(/\t/g, ' ');
}

/**
 * A number in a message, with a decimal comma and without thousands dots: „als 1234 gelesen“
 * shows how „1.234“ was read, where „1.234“ would only repeat it.
 */
export function plainNumber(n: number | null): string {
  return n == null ? '—' : PLAIN.format(n);
}
