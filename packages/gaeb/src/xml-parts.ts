/**
 * Small pieces every GAEB writer of this package shares (`export.ts` for X81–X83, `priced.ts` for
 * X84 and X86): escaping, the `<p><span>` text form, the limits the XSD 3.3 sets on the values we
 * write. Internal to `packages/gaeb`; not part of its public API.
 */

export type GaebVersion = '3.2' | '3.3';

/**
 * `GAEBInfo/VersDate`: the schema release. 3.3 allows only `2021-05` (its
 * `tgGAEBVersDate`); 3.2 is the release its Lib names (`…_Lib_3.2_2013-10`).
 */
export const VERS_DATE: Readonly<Record<GaebVersion, string>> = { '3.3': '2021-05', '3.2': '2013-10' };

/** XML text escape. Attribute values additionally need the quote escaped. */
export function esc(value: string): string {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function escAttr(value: string): string {
  return esc(value).replace(/"/g, '&quot;');
}

/** `tgNormalizedString`: no tab, CR or LF inside an element. */
export function normal(value: string): string {
  return value.replace(/[\t\r\n]+/g, ' ');
}

/** One `<p><span>` per line — `tgMLText` and `tgFTextTC` carry no bare text. */
export function paragraphs(text: string): string {
  return text
    .split(/\r?\n/)
    .map((row) => (row.trim() === '' ? '<p/>' : `<p><span>${esc(normal(row))}</span></p>`))
    .join('');
}

/** `tgRNoPart`: 1–14 of `[0-9A-Za-z_]`. */
export const RNO_PART = /^[0-9A-Za-z_]{1,14}$/;

/** `tgQU` is `tgNormalizedString4`. */
export const QU_MAX = 4;

/** Cut to the schema's length and say so — a cut name is a finding, not a silent fix. */
export function shorten(value: string, max: number, field: string, warnings: string[]): string {
  const v = normal(value).trim();
  if (v.length <= max) return v;
  warnings.push(`${field} „${v}“ hat mehr als ${max} Zeichen — in der Datei gekürzt.`);
  return v.slice(0, max);
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** One `BoQBkdn` level (`Lot`, `BoQLevel`, `Item`). */
export function bkdn(type: string, length: number): string {
  return `<BoQBkdn><Type>${type}</Type><Length>${length}</Length><Num>Yes</Num></BoQBkdn>`;
}
