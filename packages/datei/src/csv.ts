/**
 * Writing CSV the way a German Excel opens it.
 *
 * Defaults: semicolon, decimal comma, UTF-8 byte-order mark, CRLF. Each is an
 * option, because an English tool wants comma and dot.
 *
 * A field is quoted when it holds the separator, a quote, a line break, or
 * leading/trailing blanks (which a reader would otherwise trim away). Numbers
 * are written without thousands separators and without exponent, so they read
 * back as the same number. An empty cell is an empty field — never 0.
 */

export type CsvCell = string | number | boolean | null | undefined;

export interface CsvWriteOptions {
  /** Default `;`. */
  trennzeichen?: ';' | ',' | '\t' | '|';
  /** Decimal comma (`48,6`). Default `true`. */
  dezimalkomma?: boolean;
  /** UTF-8 byte-order mark at the start. Default `true`. */
  bom?: boolean;
  /** Default `\r\n`. */
  zeilenende?: '\r\n' | '\n';
  /** Words for booleans. Default `['WAHR', 'FALSCH']`. */
  wahrheitswerte?: readonly [string, string];
}

const BOM = '﻿';

/** A number as plain digits: no grouping, no exponent, up to 15 decimals. */
export function numberAsText(value: number, decimalComma: boolean): string {
  if (!Number.isFinite(value)) throw new RangeError(`„${value}“ ist keine endliche Zahl.`);
  let text = String(value);
  if (/e/i.test(text)) {
    text = value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 15 });
  }
  return decimalComma ? text.replace('.', ',') : text;
}

function field(value: CsvCell, options: Required<CsvWriteOptions>): string {
  let text: string;
  if (value == null) text = '';
  else if (typeof value === 'number') text = numberAsText(value, options.dezimalkomma);
  else if (typeof value === 'boolean')
    text = value ? options.wahrheitswerte[0] : options.wahrheitswerte[1];
  else text = value;
  const quote =
    text.includes(options.trennzeichen) ||
    /["\r\n]/.test(text) ||
    (text !== '' && text.trim() !== text);
  return quote ? `"${text.replace(/"/g, '""')}"` : text;
}

function withDefaults(options: CsvWriteOptions): Required<CsvWriteOptions> {
  return {
    trennzeichen: options.trennzeichen ?? ';',
    dezimalkomma: options.dezimalkomma ?? true,
    bom: options.bom ?? true,
    zeilenende: options.zeilenende ?? '\r\n',
    wahrheitswerte: options.wahrheitswerte ?? ['WAHR', 'FALSCH'],
  };
}

/** Rows to CSV text (with the BOM character when `bom` is on). */
export function writeCsv(
  dataRows: readonly (readonly CsvCell[])[],
  options: CsvWriteOptions = {},
): string {
  const o = withDefaults(options);
  const body = dataRows.map((row) => row.map((value) => field(value, o)).join(o.trennzeichen));
  const text = body.length === 0 ? '' : `${body.join(o.zeilenende)}${o.zeilenende}`;
  return o.bom ? `${BOM}${text}` : text;
}

/** The same as UTF-8 bytes, ready for a download. */
export function csvBytes(
  dataRows: readonly (readonly CsvCell[])[],
  options: CsvWriteOptions = {},
): Uint8Array {
  return new TextEncoder().encode(writeCsv(dataRows, options));
}
