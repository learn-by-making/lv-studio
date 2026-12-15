/**
 * Small pieces every GAEB writer of this package shares (`export.ts` for X81–X83, `priced.ts` for
 * X84 and X86): escaping, the `<p><span>` text form (with bold and lists since NE12), the limits the XSD 3.3 sets on the values we
 * write. Internal to `packages/gaeb`; not part of its public API.
 */

import { isFormattedText, listLead, type ResolvedBlock, type ResolvedRun, resolveText } from '@lv-studio/lv-model';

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

/** One `<p><span>` per line of a plain text — `tgMLText` and `tgFTextTC` carry no bare text. */
function plainParagraphs(text: string): string {
  return text
    .split(/\r?\n/)
    .map((row) => (row.trim() === '' ? '<p/>' : `<p><span>${esc(normal(row))}</span></p>`))
    .join('');
}

/**
 * Bold as the Fachdokumentation 3.3 names it (11.3.2, S. 82–85): the property `font-weight` with the value
 * `bold` in the `style` attribute of a `span` (`tgspan`, `tgAttStyle`).
 */
const BOLD_STYLE = 'font-weight:bold';

/** The runs of a block as `span`s, bold with its style; a paragraph without words is `<p/>`. */
function paragraphOf(runs: readonly ResolvedRun[], lead = ''): string {
  const spans = [...(lead === '' ? [] : [{ text: lead, bold: false }]), ...runs]
    .filter((r) => r.text !== '')
    .map((r) => `<span${r.bold ? ` style="${BOLD_STYLE}"` : ''}>${esc(normal(r.text))}</span>`)
    .join('');
  return spans === '' ? '<p/>' : `<p>${spans}</p>`;
}

/**
 * List items as `ul` / `ol` with `li` (`tgul`, `tgol`, `tgli`): an item deeper than the one before is a list
 * nested in that item's `li`; one kind of list after the other at the same level is a list of its own.
 */
function listXml(items: readonly ResolvedBlock[], level: number): string {
  let out = '';
  let k = 0;
  while (k < items.length) {
    const kind = (items[k] as ResolvedBlock).list ?? 'ul';
    let lis = '';
    while (k < items.length) {
      const item = items[k] as ResolvedBlock;
      if (item.level <= level && item.list !== kind && lis !== '') break;
      k += 1;
      let m = k;
      while (m < items.length && (items[m] as ResolvedBlock).level > level) m += 1;
      const children = items.slice(k, m);
      k = m;
      lis += `<li>${paragraphOf(item.runs)}${children.length > 0 ? listXml(children, level + 1) : ''}</li>`;
    }
    out += `<${kind}>${lis}</${kind}>`;
  }
  return out;
}

/**
 * The paragraphs of a long text (`tgFTextTC`, `DetailTxt/Text`): a plain text one `<p><span>` per line as
 * always; a formatted one (NE12) with bold as a styled `span` and its lists as `ul` / `ol`.
 */
export function paragraphs(text: string): string {
  if (!isFormattedText(text)) return plainParagraphs(text);
  const blocks = resolveText(text);
  let out = '';
  let i = 0;
  while (i < blocks.length) {
    const block = blocks[i] as ResolvedBlock;
    if (block.list === null) {
      out += paragraphOf(block.runs);
      i += 1;
      continue;
    }
    let j = i;
    while (j < blocks.length && (blocks[j] as ResolvedBlock).list !== null) j += 1;
    out += listXml(blocks.slice(i, j), 1);
    i = j;
  }
  return out;
}

/**
 * The paragraphs of a Kurztext or a label (`tgMLText`: `p` with `span` and `br`, no list): bold as a styled
 * `span`; a list item written as a paragraph with its lead in words („• “, „1. “).
 */
export function lineParagraphs(text: string): string {
  if (!isFormattedText(text)) return plainParagraphs(text);
  return resolveText(text)
    .map((b) => paragraphOf(b.runs, listLead(b)))
    .join('');
}

/** Whether a Kurztext loses a list in GAEB (`tgMLText` has none): what the report of the export says. */
export function listsInLine(text: string): boolean {
  return isFormattedText(text) && resolveText(text).some((b) => b.list !== null);
}

/** `tgDescription` holds `CompleteText` (`DetailTxt` + `OutlineText`) or `OutlineText` alone. */
export function descriptionXml(short: string, long: string): string {
  const outline = `<OutlineText><OutlTxt><TextOutlTxt>${lineParagraphs(short)}</TextOutlTxt></OutlTxt></OutlineText>`;
  return long.trim() === '' ? outline : `<CompleteText><DetailTxt><Text>${paragraphs(long)}</Text></DetailTxt>${outline}</CompleteText>`;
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
