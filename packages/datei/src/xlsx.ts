import { sheetRef, dateToExcelSerial, relativeFormula, cellFrom } from './xlsx-formula.js';
import { isDateFormat, StyleTable, type XlsxConditionalStyle, type XlsxStyle } from './xlsx-styles.js';
import { type ZipEntry, writeZip, writeZipCompressed } from './zip.js';

export * from './xlsx-formula.js';
export * from './xlsx-styles.js';

/**
 * Writing `.xlsx` without a spreadsheet library.
 *
 * The smallest workbook Excel and LibreOffice open without a repair prompt:
 * `[Content_Types].xml`, `_rels/.rels`, `xl/workbook.xml` with its rels,
 * `xl/styles.xml`, optionally `xl/sharedStrings.xml`, and one
 * `xl/worksheets/sheetN.xml` per sheet.
 *
 * What it does on purpose:
 *  - **An empty cell stays empty.** `null`, `undefined` and `''` write no `<c>`
 *    at all — never a 0 and never an empty string cell.
 *  - Numbers are written invariant (`48.6`), the way the format stores them;
 *    Excel shows them in the reader's locale.
 *  - Text keeps leading zeros and dots (`01.0010` stays text), because it is
 *    written as a string cell, not as a number.
 *  - Characters XML 1.0 cannot carry are written with the OOXML escape
 *    `_xHHHH_`, and a literal `_xHHHH_` in the text is protected as
 *    `_x005F_xHHHH_`, so nothing is dropped.
 *
 * Style table: 0 = Standard, 1 = fett (Kopfzeile), 2 = Zahl mit zwei
 * Nachkommastellen (built-in format 4, `#,##0.00`) are fixed; styles a cell
 * object asks for are added behind them (`xlsx-stile.ts`).
 *
 * Extensions, all opt-in so that a workbook using none of them is
 * written byte for byte as the plain writer writes it: cell objects with formulas (and their
 * cached value), dates as serial numbers, styles and hyperlinks; per sheet
 * conditional formatting, data validation, tab colour, frozen rows and
 * columns, row/column groups, hidden columns, row heights, an Excel table
 * (ListObject) or an autofilter; per workbook defined names, the active
 * sheet and „recalculate on open".
 */

export class XlsxWriteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XlsxSchreibFehler';
  }
}

export type XlsxCell = string | number | boolean | null | undefined;

/** A link from a cell: to a cell of a sheet in this workbook, or to a file (relative path). */
export type XlsxLink =
  | { blatt: string; zelle?: string; tipp?: string }
  | { datei: string; blatt?: string; zelle?: string; tipp?: string };

/**
 * A cell with more than a plain value.
 *
 * - `formel` without the leading `=`, in the file's notation (English
 *   function names, comma separators). `wert` / `datum` is then the cached
 *   result; without one the cell has no cached value and Excel computes it
 *   on open.
 * - `datum` is an ISO day (`2027-05-03`); it is written as an Excel serial
 *   number with a date format. `datum: null` is an empty date — no cell
 *   value, but with a formula the cell still gets the date format.
 */
export interface XlsxCellObject {
  wert?: string | number | boolean | null;
  datum?: string | null;
  formel?: string;
  stil?: XlsxStyle;
  link?: XlsxLink;
}

export type XlsxValue = XlsxCell | XlsxCellObject;

export type CellNumberFormat = 'standard' | 'zwei-dezimalen';

/** A conditional-format rule: a formula relative to the top-left cell of `bereich`. */
export interface XlsxCondition {
  bereich: string;
  formel: string;
  stil: XlsxConditionalStyle;
  /** Later rules are not evaluated for a cell this rule applies to. */
  stopp?: boolean;
}

interface ValidationBase {
  bereich: string;
  /** Empty cells allowed (default true). */
  leerErlaubt?: boolean;
  titel?: string;
  hinweis?: string;
  fehlertitel?: string;
  fehler?: string;
}

/** Data validation: a dropdown list, a date range or a whole-number range. */
export type XlsxValidation =
  | (ValidationBase & { art: 'liste'; werte: readonly string[] })
  | (ValidationBase & { art: 'datum'; von: string; bis: string })
  | (ValidationBase & { art: 'ganzzahl'; von: number; bis: number });

/** Rows `von`–`bis` (1-based, inclusive) form an outline group. */
export interface XlsxRowGroup {
  von: number;
  bis: number;
  ebene?: number;
  zugeklappt?: boolean;
}

/** Columns `von`–`bis` (0-based, inclusive) form an outline group. */
export interface XlsxColumnGroup {
  von: number;
  bis: number;
  ebene?: number;
  zugeklappt?: boolean;
}

/**
 * An Excel table (ListObject) over `bereich` (header row included). The
 * header cells must be distinct, non-empty texts; Excel repairs the file
 * otherwise, so the writer refuses it.
 */
export interface XlsxTable {
  name: string;
  bereich: string;
  stil?: string;
  streifen?: boolean;
}

export interface XlsxWriteSheet {
  name: string;
  zeilen: readonly (readonly XlsxValue[])[];
  /**
   * Column widths in characters. A missing entry is estimated from the
   * content (`breitenSchaetzen`).
   */
  spaltenbreiten?: readonly (number | undefined)[];
  /**
   * The header row: bold, and frozen together with every row above it.
   * `true` (default) is row 1; a number is the 1-based row (e.g. 3 when a
   * marker and a note sit above the header); `false` means none.
   */
  kopfzeile?: boolean | number;
  /** Number format per column, applied to number cells below the header. */
  spaltenformate?: readonly (CellNumberFormat | undefined)[];
  /** Freeze rows and columns; replaces the freezing `kopfzeile` implies. */
  fixiert?: { zeilen: number; spalten: number };
  /** Tab colour, `RRGGBB`. */
  tabFarbe?: string;
  bedingteFormate?: readonly XlsxCondition[];
  pruefungen?: readonly XlsxValidation[];
  zeilenGruppen?: readonly XlsxRowGroup[];
  spaltenGruppen?: readonly XlsxColumnGroup[];
  /** 0-based column indices to hide. */
  ausgeblendeteSpalten?: readonly number[];
  /** Row heights in points, 0-based like `zeilen`. */
  zeilenhoehen?: readonly (number | undefined)[];
  tabelle?: XlsxTable;
  /** An autofilter over this range (not together with `tabelle`). */
  autofilter?: string;
}

/** A defined name; `blatt` makes it local to that sheet. */
export interface XlsxName {
  name: string;
  bezug: string;
  blatt?: string;
  kommentar?: string;
}

export interface XlsxOptions {
  /** `geteilt` (shared strings, default) or `inline` strings. */
  texte?: 'geteilt' | 'inline';
  namen?: readonly XlsxName[];
  /** 0-based index of the sheet that opens first. */
  aktivesBlatt?: number;
  /**
   * Ask Excel to recalculate everything on open. Default: on as soon as a
   * cell has a formula, so a cached value never outlives its inputs.
   */
  neuBerechnen?: boolean;
  /**
   * Cells in one row whose formulas are the same relative to their position
   * are stored as one shared formula (default true). Nothing changes in what
   * a cell computes; the file gets much smaller for a timeline.
   */
  formelnTeilen?: boolean;
}

/** Excel's own limit for one cell's text. */
export const XLSX_MAX_TEXT = 32767;
const MAX_ROWS = 1048576;
const MAX_COLS = 16384;

const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** OOXML text escape, then XML escape. Lossless for every input. */
export function ooxmlText(value: string): string {
  let out = '';
  for (const char of value.replace(/_x([0-9A-Fa-f]{4})_/g, '_x005F_x$1_')) {
    const code = char.charCodeAt(0);
    const forbidden =
      (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) ||
      code === 0xfffe ||
      code === 0xffff;
    out += forbidden ? `_x${code.toString(16).toUpperCase().padStart(4, '0')}_` : char;
  }
  return xmlEscape(out);
}

/** Column index (0-based) → `A`, `B`, …, `AA`. */
export function columnLetter(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rest = (n - 1) % 26;
    out = String.fromCharCode(65 + rest) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** Column (0-based) and row (1-based) → `B7`. */
export function cell(column: number, row: number): string {
  return `${columnLetter(column)}${row}`;
}

const FORBIDDEN_CHARS = /[[\]:*?/\\]/g;

/**
 * A sheet name Excel accepts: at most 31 characters, none of `[]:*?/\`, not
 * empty, not starting or ending with an apostrophe, unique ignoring case
 * within `vergeben` (which is updated). Returns the name actually used.
 */
export function sheetName(wish: string, taken: Set<string> = new Set()): string {
  let base = wish
    .replace(FORBIDDEN_CHARS, ' ')
    .replace(/^'+|'+$/g, '')
    .trim();
  if (base === '' || base.toLowerCase() === 'history') base = 'Tabelle';
  base = base.slice(0, 31).trim();
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n += 1) {
    const suffix = ` (${n})`;
    name = `${base.slice(0, 31 - suffix.length).trim()}${suffix}`;
  }
  taken.add(name.toLowerCase());
  return name;
}

function isObject(value: XlsxValue): value is XlsxCellObject {
  return typeof value === 'object' && value !== null;
}

function cellText(value: XlsxValue): string {
  if (isObject(value)) {
    if (value.datum) return '00.00.0000';
    return cellText(value.wert);
  }
  if (value == null) return '';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'WAHR' : 'FALSCH';
  return value;
}

/** Width estimate per column: longest line, between 6 and 60 characters. */
export function estimateWidths(dataRows: readonly (readonly XlsxValue[])[]): number[] {
  const out: number[] = [];
  for (const row of dataRows.slice(0, 500)) {
    row.forEach((value, index) => {
      const text = cellText(value);
      const length = Math.max(0, ...text.split(/\r?\n/).map((line) => line.length));
      out[index] = Math.max(out[index] ?? 0, length);
    });
  }
  return out.map((length) => Math.min(60, Math.max(6, (length ?? 0) + 2)));
}

class SharedStrings {
  private readonly index = new Map<string, number>();
  readonly liste: string[] = [];
  count = 0;

  id(text: string): number {
    this.count += 1;
    const known = this.index.get(text);
    if (known !== undefined) return known;
    const next = this.liste.length;
    this.index.set(text, next);
    this.liste.push(text);
    return next;
  }
}

function stringXml(text: string): string {
  return `<t xml:space="preserve">${ooxmlText(text)}</t>`;
}

/** What the workbook needs to know about one sheet beyond its XML. */
interface SheetParts {
  xml: string;
  rels: { id: string; typ: string; ziel: string; extern: boolean }[];
  tabelle: { nr: number; xml: string } | null;
  hatFormeln: boolean;
}

interface Context {
  options: XlsxOptions;
  shared: SharedStrings;
  stile: StyleTable;
  namen: Map<string, string>;
  tabellenNr: number;
  tabellenNamen: Set<string>;
}

const VALID_NAME = /^[A-Za-z_\\][A-Za-z0-9_.\\]*$/;
const LOOKS_LIKE_CELL = /^([A-Za-z]{1,3}\d+|[Rr]\d*[Cc]\d*|[RrCc])$/;

/** A defined or table name Excel accepts, else a German reason. */
export function nameError(name: string): string | null {
  if (!VALID_NAME.test(name)) {
    return `„${name}": Namen beginnen mit Buchstabe oder _ und enthalten nur Buchstaben, Ziffern, _ und Punkt.`;
  }
  if (LOOKS_LIKE_CELL.test(name)) return `„${name}" sieht aus wie eine Zelladresse.`;
  if (name.length > 255) return `„${name}" ist länger als 255 Zeichen.`;
  return null;
}

function rangeFrom(range: string): {
  a: { spalte: number; zeile: number };
  b: { spalte: number; zeile: number };
} {
  const [from, to = from] = range.split(':') as [string, string?];
  return { a: cellFrom(from), b: cellFrom(to) };
}

function cachedXml(
  value: string | number | boolean | null | undefined,
  ref: string,
  shared: SharedStrings,
  options: XlsxOptions,
  formula: string | null,
  style: string,
): string {
  const f = formula ?? '';
  if (value == null || (value === '' && !formula)) {
    return formula ? `<c r="${ref}"${style}>${f}</c>` : '';
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new XlsxWriteError(`Zelle ${ref}: „${value}“ ist keine endliche Zahl.`);
    }
    return `<c r="${ref}"${style}>${f}<v>${String(value)}</v></c>`;
  }
  if (typeof value === 'boolean') {
    return `<c r="${ref}" t="b"${style}>${f}<v>${value ? 1 : 0}</v></c>`;
  }
  if (value.length > XLSX_MAX_TEXT) {
    throw new XlsxWriteError(
      `Zelle ${ref}: Text mit ${value.length} Zeichen, Excel erlaubt ${XLSX_MAX_TEXT}.`,
    );
  }
  if (formula) return `<c r="${ref}" t="str"${style}>${f}<v>${ooxmlText(value)}</v></c>`;
  if (options.texte === 'inline') {
    return `<c r="${ref}" t="inlineStr"${style}><is>${stringXml(value)}</is></c>`;
  }
  return `<c r="${ref}" t="s"${style}><v>${shared.id(value)}</v></c>`;
}

function validationXml(p: XlsxValidation): string {
  const empty = p.leerErlaubt === false ? '' : ' allowBlank="1"';
  const texts = [
    p.titel ? ` promptTitle="${xmlEscape(p.titel.slice(0, 32))}"` : '',
    p.hinweis ? ` prompt="${xmlEscape(p.hinweis.slice(0, 255))}"` : '',
    p.fehlertitel ? ` errorTitle="${xmlEscape(p.fehlertitel.slice(0, 32))}"` : '',
    p.fehler ? ` error="${xmlEscape(p.fehler.slice(0, 255))}"` : '',
  ].join('');
  const show = ` showInputMessage="${p.hinweis ? 1 : 0}" showErrorMessage="1"`;
  if (p.art === 'liste') {
    for (const w of p.werte) {
      if (w === '' || /[,"]/.test(w)) {
        throw new XlsxWriteError(
          `Auswahlliste ${p.bereich}: „${w}" ist leer oder enthält Komma oder Anführungszeichen.`,
        );
      }
    }
    const list = `"${p.werte.join(',')}"`;
    if (list.length > 257) {
      throw new XlsxWriteError(`Auswahlliste ${p.bereich}: mehr als 255 Zeichen.`);
    }
    return `<dataValidation type="list"${empty}${show}${texts} sqref="${p.bereich}"><formula1>${xmlEscape(list)}</formula1></dataValidation>`;
  }
  if (p.art === 'datum') {
    const from = dateToExcelSerial(p.von);
    const to = dateToExcelSerial(p.bis);
    if (from === null || to === null) {
      throw new XlsxWriteError(`Datumsprüfung ${p.bereich}: Grenzen sind keine ISO-Daten.`);
    }
    return `<dataValidation type="date" operator="between"${empty}${show}${texts} sqref="${p.bereich}"><formula1>${from}</formula1><formula2>${to}</formula2></dataValidation>`;
  }
  return `<dataValidation type="whole" operator="between"${empty}${show}${texts} sqref="${p.bereich}"><formula1>${p.von}</formula1><formula2>${p.bis}</formula2></dataValidation>`;
}

function sheetXml(sheet: XlsxWriteSheet, ctx: Context): SheetParts {
  const { options, shared, stile: styleEntries } = ctx;
  const headerNo =
    sheet.kopfzeile === false
      ? 0
      : typeof sheet.kopfzeile === 'number'
        ? Math.max(0, Math.floor(sheet.kopfzeile))
        : 1;
  const header = headerNo > 0;
  const dataRows = sheet.zeilen;
  if (dataRows.length > MAX_ROWS) {
    throw new XlsxWriteError(`Blatt „${sheet.name}“: mehr als ${MAX_ROWS} Zeilen.`);
  }
  const colCount = Math.max(0, ...dataRows.map((row) => row.length));
  if (colCount > MAX_COLS) {
    throw new XlsxWriteError(`Blatt „${sheet.name}“: mehr als ${MAX_COLS} Spalten.`);
  }
  if (sheet.tabelle && sheet.autofilter) {
    throw new XlsxWriteError(
      `Blatt „${sheet.name}“: Tabelle und Autofilter schließen sich aus (die Tabelle filtert selbst).`,
    );
  }

  const rels: SheetParts['rels'] = [];
  const left: string[] = [];
  let hasFormulas = false;
  const shareFormulas = options.formelnTeilen !== false;
  let si = 0;

  // Row outline levels.
  const levels = new Map<number, number>();
  const hiddenRows = new Set<number>();
  const collapsedRows = new Set<number>();
  for (const g of sheet.zeilenGruppen ?? []) {
    const level = Math.min(7, Math.max(1, g.ebene ?? 1));
    for (let r = g.von; r <= g.bis; r += 1) {
      levels.set(r, Math.max(levels.get(r) ?? 0, level));
      if (g.zugeklappt) hiddenRows.add(r);
    }
    if (g.zugeklappt) collapsedRows.add(g.von - 1);
  }
  const maxLevel = Math.max(0, ...levels.values());

  const rows: string[] = [];
  const rowCount = Math.max(dataRows.length, ...[...levels.keys()]);
  for (let r = 0; r < rowCount; r += 1) {
    const row = dataRows[r] ?? [];
    const nr = r + 1;
    const cells: string[] = [];
    // Shared formulas: runs of cells in this row with the same relative form.
    const relativeForms: (string | null)[] = [];
    if (shareFormulas) {
      row.forEach((value, c) => {
        relativeForms[c] =
          isObject(value) && value.formel
            ? relativeFormula(value.formel.replace(/^=/, ''), c, nr)
            : null;
      });
    }
    const isShared = new Map<number, { si: number; master: boolean; ende: number }>();
    if (shareFormulas) {
      let c = 0;
      while (c < row.length) {
        const form = relativeForms[c];
        if (!form) {
          c += 1;
          continue;
        }
        let end = c;
        while (end + 1 < row.length && relativeForms[end + 1] === form) end += 1;
        if (end > c) {
          const id = si;
          si += 1;
          for (let k = c; k <= end; k += 1) isShared.set(k, { si: id, master: k === c, ende: end });
        }
        c = end + 1;
      }
    }

    row.forEach((value, c) => {
      const ref = `${columnLetter(c)}${nr}`;
      const isHeader = header && r === headerNo - 1;
      if (!isObject(value)) {
        if (value == null || value === '') return;
        if (typeof value === 'number') {
          if (!Number.isFinite(value)) {
            throw new XlsxWriteError(`Zelle ${ref}: „${value}“ ist keine endliche Zahl.`);
          }
          const format = r >= headerNo && sheet.spaltenformate?.[c] === 'zwei-dezimalen';
          const style = isHeader ? ' s="1"' : format ? ' s="2"' : '';
          cells.push(`<c r="${ref}"${style}><v>${String(value)}</v></c>`);
        } else if (typeof value === 'boolean') {
          cells.push(`<c r="${ref}" t="b"${isHeader ? ' s="1"' : ''}><v>${value ? 1 : 0}</v></c>`);
        } else {
          cells.push(cachedXml(value, ref, shared, options, null, isHeader ? ' s="1"' : ''));
        }
        return;
      }

      // A cell object.
      const hasDate = 'datum' in value;
      let cellStyle: XlsxStyle | undefined = value.stil;
      if (hasDate && !isDateFormat(cellStyle?.format)) cellStyle = { ...cellStyle, format: 'datum' };
      if (isHeader && cellStyle && cellStyle.fett === undefined) cellStyle = { ...cellStyle, fett: true };
      let sIndex = 0;
      if (cellStyle) sIndex = styleEntries.xf(cellStyle);
      else if (isHeader) sIndex = 1;
      else if (
        typeof value.wert === 'number' &&
        r >= headerNo &&
        sheet.spaltenformate?.[c] === 'zwei-dezimalen'
      )
        sIndex = 2;
      const style = sIndex ? ` s="${sIndex}"` : '';

      let valueCache: string | number | boolean | null | undefined = value.wert;
      if (hasDate) {
        if (value.datum == null) valueCache = null;
        else {
          const serial = dateToExcelSerial(value.datum);
          if (serial === null) {
            throw new XlsxWriteError(`Zelle ${ref}: „${value.datum}“ ist kein ISO-Datum.`);
          }
          valueCache = serial;
        }
      }

      let formulaXml: string | null = null;
      if (value.formel) {
        hasFormulas = true;
        const text = value.formel.replace(/^=/, '');
        const g = isShared.get(c);
        if (g && !g.master) formulaXml = `<f t="shared" si="${g.si}"/>`;
        else if (g) {
          formulaXml = `<f t="shared" ref="${ref}:${columnLetter(g.ende)}${nr}" si="${g.si}">${xmlEscape(text)}</f>`;
        } else formulaXml = `<f>${xmlEscape(text)}</f>`;
      }
      const xml = cachedXml(valueCache, ref, shared, options, formulaXml, style);
      if (xml) cells.push(xml);
      else if (sIndex) cells.push(`<c r="${ref}"${style}/>`);

      if (value.link) {
        const tip = value.link.tipp ? ` tooltip="${xmlEscape(value.link.tipp)}"` : '';
        const place = (sheetWish: string | undefined, z: string | undefined) => {
          if (!sheetWish) return z ? ` location="${xmlEscape(z)}"` : '';
          const name = ctx.namen.get(sheetWish) ?? sheetWish;
          return ` location="${xmlEscape(`${sheetRef(name)}${z ?? 'A1'}`)}"`;
        };
        if ('datei' in value.link) {
          if (/^[a-z][a-z0-9+.-]*:/i.test(value.link.datei) || value.link.datei.startsWith('//')) {
            throw new XlsxWriteError(
              `Zelle ${ref}: Verknüpfungen gehen nur auf relative Dateipfade, nicht auf „${value.link.datei}“.`,
            );
          }
          const id = `rId${rels.length + 1}`;
          rels.push({ id, typ: `${NS_REL}/hyperlink`, ziel: value.link.datei, extern: true });
          // An external file's sheet is not renamed by us: keep it as given.
          const target = value.link.blatt
            ? ` location="${xmlEscape(`${sheetRef(value.link.blatt)}${value.link.zelle ?? 'A1'}`)}"`
            : '';
          left.push(`<hyperlink ref="${ref}" r:id="${id}"${target}${tip}/>`);
        } else {
          left.push(`<hyperlink ref="${ref}"${place(value.link.blatt, value.link.zelle)}${tip}/>`);
        }
      }
    });
    const level = levels.get(nr);
    const height = sheet.zeilenhoehen?.[r];
    const attrs = [
      height ? ` ht="${height}" customHeight="1"` : '',
      hiddenRows.has(nr) ? ' hidden="1"' : '',
      level ? ` outlineLevel="${level}"` : '',
      collapsedRows.has(nr) ? ' collapsed="1"' : '',
    ].join('');
    if (cells.length > 0 || attrs) rows.push(`<row r="${nr}"${attrs}>${cells.join('')}</row>`);
  }

  // Rows above the header (a marker, notes) would only widen column A.
  const estimated = estimateWidths(dataRows.slice(Math.max(0, headerNo - 1)));
  const columnLevel = new Map<number, number>();
  const hiddenColumns = new Set<number>(sheet.ausgeblendeteSpalten ?? []);
  for (const g of sheet.spaltenGruppen ?? []) {
    for (let c = g.von; c <= g.bis; c += 1) {
      columnLevel.set(c, Math.min(7, Math.max(1, g.ebene ?? 1)));
      if (g.zugeklappt) hiddenColumns.add(c);
    }
  }
  const cols: string[] = [];
  for (let c = 0; c < colCount; c += 1) {
    const width = sheet.spaltenbreiten?.[c] ?? estimated[c] ?? 10;
    const extra = `${hiddenColumns.has(c) ? ' hidden="1"' : ''}${
      columnLevel.has(c) ? ` outlineLevel="${columnLevel.get(c)}"` : ''
    }`;
    cols.push(`<col min="${c + 1}" max="${c + 1}" width="${width}" customWidth="1"${extra}/>`);
  }
  const maxColumnLevel = Math.max(0, ...columnLevel.values());

  const last =
    colCount > 0 && dataRows.length > 0 ? `${columnLetter(colCount - 1)}${dataRows.length}` : 'A1';
  let frozen: string;
  if (sheet.fixiert && (sheet.fixiert.zeilen > 0 || sheet.fixiert.spalten > 0)) {
    const { zeilen: fz, spalten: fs } = sheet.fixiert;
    const left = `${columnLetter(fs)}${fz + 1}`;
    const pane = fz > 0 && fs > 0 ? 'bottomRight' : fz > 0 ? 'bottomLeft' : 'topRight';
    frozen = `<sheetView workbookViewId="0"><pane${fs > 0 ? ` xSplit="${fs}"` : ''}${
      fz > 0 ? ` ySplit="${fz}"` : ''
    } topLeftCell="${left}" activePane="${pane}" state="frozen"/><selection pane="${pane}" activeCell="${left}" sqref="${left}"/></sheetView>`;
  } else {
    frozen =
      header && dataRows.length > 0
        ? `<sheetView workbookViewId="0"><pane ySplit="${headerNo}" topLeftCell="A${headerNo + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${headerNo + 1}" sqref="A${headerNo + 1}"/></sheetView>`
        : '<sheetView workbookViewId="0"/>';
  }

  // sheetPr: tab colour and outline summary position (summary row above its group).
  const outline =
    maxLevel > 0 || maxColumnLevel > 0 ? '<outlinePr summaryBelow="0" summaryRight="0"/>' : '';
  const sheetPr =
    sheet.tabFarbe || outline
      ? `<sheetPr>${sheet.tabFarbe ? `<tabColor rgb="${styleArgb(sheet.tabFarbe)}"/>` : ''}${outline}</sheetPr>`
      : '';
  const formatPr = `<sheetFormatPr defaultRowHeight="15"${
    maxLevel > 0 ? ` outlineLevelRow="${maxLevel}"` : ''
  }${maxColumnLevel > 0 ? ` outlineLevelCol="${maxColumnLevel}"` : ''}/>`;

  // Conditional formatting, grouped by range in order; priorities are unique per sheet.
  const cf: string[] = [];
  const groups = new Map<string, string[]>();
  (sheet.bedingteFormate ?? []).forEach((b, i) => {
    const rule = `<cfRule type="expression" dxfId="${styleEntries.dxf(b.stil)}" priority="${i + 1}"${
      b.stopp ? ' stopIfTrue="1"' : ''
    }><formula>${xmlEscape(b.formel.replace(/^=/, ''))}</formula></cfRule>`;
    groups.set(b.bereich, [...(groups.get(b.bereich) ?? []), rule]);
  });
  for (const [range, rules] of groups) {
    cf.push(`<conditionalFormatting sqref="${range}">${rules.join('')}</conditionalFormatting>`);
  }

  const dv = (sheet.pruefungen ?? []).map(validationXml);

  // Table part.
  let table: SheetParts['tabelle'] = null;
  if (sheet.tabelle) {
    const t = sheet.tabelle;
    const error = nameError(t.name);
    if (error) throw new XlsxWriteError(`Tabelle: ${error}`);
    if (
      ctx.tabellenNamen.has(t.name.toLowerCase()) ||
      ctx.namen.has(`#name:${t.name.toLowerCase()}`)
    ) {
      throw new XlsxWriteError(`Tabelle „${t.name}“: Name schon vergeben.`);
    }
    ctx.tabellenNamen.add(t.name.toLowerCase());
    const { a, b } = rangeFrom(t.bereich);
    if (b.zeile <= a.zeile) {
      throw new XlsxWriteError(
        `Tabelle „${t.name}“: braucht Kopfzeile und mindestens eine Zeile.`,
      );
    }
    const headerRow = dataRows[a.zeile - 1] ?? [];
    const names: string[] = [];
    for (let c = a.spalte; c <= b.spalte; c += 1) {
      const w = headerRow[c];
      const text = isObject(w) ? (w.formel ? null : w.wert) : w;
      if (typeof text !== 'string' || text.trim() === '') {
        throw new XlsxWriteError(
          `Tabelle „${t.name}“: Kopfzelle ${columnLetter(c)}${a.zeile} ist kein Text.`,
        );
      }
      if (names.some((n) => n.toLowerCase() === text.toLowerCase())) {
        throw new XlsxWriteError(`Tabelle „${t.name}“: Überschrift „${text}“ doppelt.`);
      }
      names.push(text);
    }
    ctx.tabellenNr += 1;
    const nr = ctx.tabellenNr;
    const id = `rId${rels.length + 1}`;
    rels.push({ id, typ: `${NS_REL}/table`, ziel: `../tables/table${nr}.xml`, extern: false });
    table = {
      nr,
      xml: [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        `<table xmlns="${NS_MAIN}" id="${nr}" name="${t.name}" displayName="${t.name}" ref="${t.bereich}" totalsRowShown="0">`,
        `<autoFilter ref="${t.bereich}"/>`,
        `<tableColumns count="${names.length}">`,
        ...names.map((n, i) => `<tableColumn id="${i + 1}" name="${xmlEscape(n)}"/>`),
        '</tableColumns>',
        `<tableStyleInfo name="${xmlEscape(t.stil ?? 'TableStyleLight1')}" showFirstColumn="0" showLastColumn="0" showRowStripes="${
          t.streifen === false ? 0 : 1
        }" showColumnStripes="0"/>`,
        '</table>',
      ].join(''),
    };
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    `<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">`,
    sheetPr,
    `<dimension ref="${last === 'A1' ? 'A1' : `A1:${last}`}"/>`,
    `<sheetViews>${frozen}</sheetViews>`,
    formatPr,
    cols.length > 0 ? `<cols>${cols.join('')}</cols>` : '',
    rows.length > 0 ? `<sheetData>${rows.join('')}</sheetData>` : '<sheetData/>',
    sheet.autofilter ? `<autoFilter ref="${sheet.autofilter}"/>` : '',
    cf.join(''),
    dv.length > 0 ? `<dataValidations count="${dv.length}">${dv.join('')}</dataValidations>` : '',
    left.length > 0 ? `<hyperlinks>${left.join('')}</hyperlinks>` : '',
    '<pageMargins left="0.7" right="0.7" top="0.78740157499999996" bottom="0.78740157499999996" header="0.3" footer="0.3"/>',
    table
      ? `<tableParts count="1"><tablePart r:id="${rels[rels.length - 1]!.id}"/></tableParts>`
      : '',
    '</worksheet>',
  ].join('');
  return { xml, rels, tabelle: table, hatFormeln: hasFormulas };
}

function styleArgb(colour: string): string {
  const hex = colour.replace(/^#/, '');
  if (!/^[0-9A-Fa-f]{6}$/.test(hex)) {
    throw new XlsxWriteError(`Tab-Farbe „${colour}“ ist kein RRGGBB-Wert.`);
  }
  return `FF${hex.toUpperCase()}`;
}

const STYLES = [
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  `<styleSheet xmlns="${NS_MAIN}">`,
  '<fonts count="2">',
  '<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>',
  '<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>',
  '</fonts>',
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>',
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>',
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
  '<cellXfs count="3">',
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
  '<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
  '</cellXfs>',
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>',
  '</styleSheet>',
].join('');

function usesReferences(allSheets: readonly XlsxWriteSheet[], options: XlsxOptions): boolean {
  if ((options.namen?.length ?? 0) > 0) return true;
  return allSheets.some(
    (b) =>
      (b.bedingteFormate?.length ?? 0) > 0 ||
      b.zeilen.some((z) => z.some((w) => isObject(w) && (w.formel || w.link))),
  );
}

/**
 * The parts of the workbook, ready for a ZIP writer. Pure; useful when the
 * caller wants to choose stored or deflated itself.
 */
export function xlsxFiles(
  allSheets: readonly XlsxWriteSheet[],
  options: XlsxOptions = {},
): ZipEntry[] {
  if (allSheets.length === 0)
    throw new XlsxWriteError('Eine Arbeitsmappe braucht mindestens ein Blatt.');
  const taken = new Set<string>();
  const names = allSheets.map((sheet) => sheetName(sheet.name, taken));
  if (usesReferences(allSheets, options)) {
    allSheets.forEach((sheet, i) => {
      if (names[i] !== sheet.name) {
        throw new XlsxWriteError(
          `Blattname „${sheet.name}“ wäre als „${names[i]}“ geschrieben worden; Formeln und Verknüpfungen zeigten dann ins Leere.`,
        );
      }
    });
  }
  const ctx: Context = {
    options,
    shared: new SharedStrings(),
    stile: new StyleTable(),
    namen: new Map(allSheets.map((b, i) => [b.name, names[i]!])),
    tabellenNr: 0,
    tabellenNamen: new Set(),
  };
  for (const n of options.namen ?? []) ctx.namen.set(`#name:${n.name.toLowerCase()}`, n.name);
  const parts = allSheets.map((sheet) => sheetXml(sheet, ctx));
  const sheets = parts.map((t) => t.xml);
  const withShared = options.texte !== 'inline';
  const tables = parts.flatMap((t) => (t.tabelle ? [t.tabelle] : []));
  const hasFormulas = parts.some((t) => t.hatFormeln);

  const contentTypes = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    `<Override PartName="/xl/workbook.xml" ContentType="${CT}.sheet.main+xml"/>`,
    ...sheets.map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${CT}.worksheet+xml"/>`,
    ),
    ...tables.map(
      (t) => `<Override PartName="/xl/tables/table${t.nr}.xml" ContentType="${CT}.table+xml"/>`,
    ),
    `<Override PartName="/xl/styles.xml" ContentType="${CT}.styles+xml"/>`,
    withShared
      ? `<Override PartName="/xl/sharedStrings.xml" ContentType="${CT}.sharedStrings+xml"/>`
      : '',
    '</Types>',
  ].join('');

  const rootRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    `<Relationships xmlns="${NS_PKG_REL}">`,
    `<Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/>`,
    '</Relationships>',
  ].join('');

  // Defined names.
  const definedNames: string[] = [];
  const seen = new Set<string>();
  for (const n of options.namen ?? []) {
    const error = nameError(n.name);
    if (error) throw new XlsxWriteError(`Name: ${error}`);
    const local = n.blatt === undefined ? -1 : allSheets.findIndex((b) => b.name === n.blatt);
    if (n.blatt !== undefined && local < 0) {
      throw new XlsxWriteError(`Name „${n.name}“: Blatt „${n.blatt}“ gibt es nicht.`);
    }
    const key = `${local}|${n.name.toLowerCase()}`;
    if (seen.has(key)) throw new XlsxWriteError(`Name „${n.name}“ doppelt.`);
    seen.add(key);
    if (ctx.tabellenNamen.has(n.name.toLowerCase())) {
      throw new XlsxWriteError(`Name „${n.name}“ ist schon eine Tabelle.`);
    }
    definedNames.push(
      `<definedName name="${n.name}"${local >= 0 ? ` localSheetId="${local}"` : ''}${
        n.kommentar ? ` comment="${xmlEscape(n.kommentar)}"` : ''
      }>${xmlEscape(n.bezug.replace(/^=/, ''))}</definedName>`,
    );
  }
  const recalculate = options.neuBerechnen ?? hasFormulas;
  const active = options.aktivesBlatt ?? 0;
  if (!Number.isInteger(active) || active < 0 || active >= allSheets.length) {
    throw new XlsxWriteError(`Aktives Blatt ${active} gibt es nicht.`);
  }

  const workbook = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">`,
    active > 0
      ? `<bookViews><workbookView activeTab="${active}"/></bookViews>`
      : '<bookViews><workbookView/></bookViews>',
    '<sheets>',
    ...names.map(
      (name, i) => `<sheet name="${xmlEscape(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
    ),
    '</sheets>',
    definedNames.length > 0 ? `<definedNames>${definedNames.join('')}</definedNames>` : '',
    recalculate ? '<calcPr calcId="191029" fullCalcOnLoad="1"/>' : '',
    '</workbook>',
  ].join('');

  const n = sheets.length;
  const workbookRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    `<Relationships xmlns="${NS_PKG_REL}">`,
    ...sheets.map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="${NS_REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    ),
    `<Relationship Id="rId${n + 1}" Type="${NS_REL}/styles" Target="styles.xml"/>`,
    withShared
      ? `<Relationship Id="rId${n + 2}" Type="${NS_REL}/sharedStrings" Target="sharedStrings.xml"/>`
      : '',
    '</Relationships>',
  ].join('');

  const entries: ZipEntry[] = [
    { name: '[Content_Types].xml', daten: contentTypes },
    { name: '_rels/.rels', daten: rootRels },
    { name: 'xl/workbook.xml', daten: workbook },
    { name: 'xl/_rels/workbook.xml.rels', daten: workbookRels },
    { name: 'xl/styles.xml', daten: ctx.stile.unveraendert ? STYLES : ctx.stile.xml(NS_MAIN) },
    ...sheets.map((xml, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, daten: xml })),
  ];
  parts.forEach((t, i) => {
    if (t.rels.length === 0) return;
    entries.push({
      name: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`,
      daten: [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        `<Relationships xmlns="${NS_PKG_REL}">`,
        ...t.rels.map(
          (r) =>
            `<Relationship Id="${r.id}" Type="${r.typ}" Target="${xmlEscape(r.ziel)}"${
              r.extern ? ' TargetMode="External"' : ''
            }/>`,
        ),
        '</Relationships>',
      ].join(''),
    });
  });
  for (const t of tables) entries.push({ name: `xl/tables/table${t.nr}.xml`, daten: t.xml });
  if (withShared) {
    entries.push({
      name: 'xl/sharedStrings.xml',
      daten: [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        `<sst xmlns="${NS_MAIN}" count="${ctx.shared.count}" uniqueCount="${ctx.shared.liste.length}">`,
        ...ctx.shared.liste.map((text) => `<si>${stringXml(text)}</si>`),
        '</sst>',
      ].join(''),
    });
  }
  return entries;
}

/** The workbook as bytes, every part stored. Synchronous. */
export function writeXlsx(
  allSheets: readonly XlsxWriteSheet[],
  options: XlsxOptions = {},
): Uint8Array {
  return writeZip(xlsxFiles(allSheets, options));
}

/** The workbook as bytes, deflated where the platform can. */
export function writeXlsxCompressed(
  allSheets: readonly XlsxWriteSheet[],
  options: XlsxOptions = {},
): Promise<Uint8Array> {
  return writeZipCompressed(xlsxFiles(allSheets, options));
}
