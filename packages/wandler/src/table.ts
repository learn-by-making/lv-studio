import {
  type CsvWriteOptions,
  writeCsv,
  columnLetter,
  textFrom,
  type XlsxWriteSheet,
  XlsxWriteError,
  sheetName as xlsxBlattName,
  writeXlsx,
  writeXlsxCompressed,
  readZip,
} from '@lv-studio/datei';
import {
  type ExpectedFields,
  findHeaderRow,
  type HeaderRowChoice,
  readCsv,
  readXlsx,
} from '@lv-studio/import';
import {
  errorText,
  type Message,
  type Column,
  type ConvertedTable,
  type ConverterResult,
  type CellValue,
} from './types.js';
import { detectTemplate, markerRow } from './template.js';

/**
 * Spreadsheet rows ⇄ `Tabelle`.
 *
 * Reading reuses the importer (`readXlsx`, `readCsv`, `findHeaderRow`) and
 * adds what a generic table needs on top: column keys, units out of the
 * heading, the rows above the header, merged cells and empty columns — each
 * of which is reported, never silently dropped or filled.
 */

/* ------------------------------------------------------------------ *
 * Headings
 * ------------------------------------------------------------------ */

/** Units accepted in round brackets; square brackets take any short content. */
const ROUND_UNITS =
  /^(m|m²|m2|m³|m3|cm|mm|km|kg|t|st|stk|stck|psch|h|€|eur|%|l|lfm|lfdm|m\/s|kn|kw|w)$/i;

/**
 * `Fläche [m²]` → { label: „Fläche", einheit: „m²" }.
 *
 * Anchored to the end of the heading, as `unitOf()` is: a unit is what the
 * heading says last, in brackets. `Pos. (alt)` is not a unit, so round
 * brackets only count for a known unit word.
 */
export function unitFromHeading(heading: string): { label: string; einheit?: string } {
  const text = heading.trim();
  const square = /^(.*?)\s*\[\s*([^\]]{1,12}?)\s*\]$/.exec(text);
  if (square && (square[1] ?? '').trim() !== '') {
    return { label: (square[1] as string).trim(), einheit: square[2] as string };
  }
  const round = /^(.*?)\s*\(\s*([^)]{1,8}?)\s*\)$/.exec(text);
  if (round && (round[1] ?? '').trim() !== '' && ROUND_UNITS.test(round[2] as string)) {
    return { label: (round[1] as string).trim(), einheit: round[2] as string };
  }
  return { label: text };
}

/** The heading a column is written under: `label [einheit]`. */
export function headingOf(column: Column): string {
  return column.einheit ? `${column.label} [${column.einheit}]` : column.label;
}

/** `Fläche (netto)` → `flaeche_netto`. Never empty. */
export function columnKey(label: string, fallback = 'spalte'): string {
  const key = label
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return key === '' ? fallback : key;
}

function unique(key: string, assigned: Set<string>): string {
  let out = key;
  for (let n = 2; assigned.has(out); n += 1) out = `${key}_${n}`;
  assigned.add(out);
  return out;
}

/* ------------------------------------------------------------------ *
 * Cells
 * ------------------------------------------------------------------ */

const NUMBER_DE = /^-?(0|[1-9]\d*)(,\d+)?$/;
const NUMBER_DE_GROUPED = /^-?[1-9]\d{0,2}(\.\d{3})+,\d+$/;

/**
 * A cell as the importer rendered it → value.
 *
 * Only an unambiguous German number becomes a number (`48,6`, `12`,
 * `1.234,50`). Leading zeros (`0010`), dots (`1.03`, a room number) and
 * dates stay text — reading those as numbers changes what they say.
 */
export function cellValue(text: string, detectNumbers = true): CellValue {
  const t = text.trim();
  if (t === '') return null;
  if (!detectNumbers) return t;
  if (NUMBER_DE.test(t)) return Number(t.replace(',', '.'));
  if (NUMBER_DE_GROUPED.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'));
  return t;
}

/* ------------------------------------------------------------------ *
 * Merged cells
 * ------------------------------------------------------------------ */

interface Range {
  ref: string;
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

function cellEntry(ref: string): { r: number; c: number } | null {
  const m = /^([A-Z]+)(\d+)$/.exec(ref.trim().toUpperCase());
  if (!m) return null;
  let c = 0;
  for (const ch of m[1] as string) c = c * 26 + (ch.charCodeAt(0) - 64);
  return { r: Number(m[2]) - 1, c: c - 1 };
}

function range(ref: string): Range | null {
  const [a, b] = ref.split(':');
  const start = cellEntry(a ?? '');
  const end = cellEntry(b ?? a ?? '');
  if (!start || !end) return null;
  return {
    ref,
    r1: Math.min(start.r, end.r),
    c1: Math.min(start.c, end.c),
    r2: Math.max(start.r, end.r),
    c2: Math.max(start.c, end.c),
  };
}

/* ------------------------------------------------------------------ *
 * Rows → Tabelle
 * ------------------------------------------------------------------ */

export interface SheetOptions {
  /** 0-based header row; otherwise our marker, then `findHeaderRow`. */
  kopfzeile?: number;
  /**
   * Column names the caller expects (field → spellings, or a function naming
   * the field of a heading). A row naming them scores higher in the header
   * detection; the report says which were found.
   */
  erwarteteFelder?: ExpectedFields;
  /** Turn unambiguous German numbers into numbers. Default `true`. */
  zahlenErkennen?: boolean;
  /** Merged ranges of the sheet (`A1:C1`), as `excelZuTabelle` reads them. */
  verbunden?: readonly string[];
  /**
   * Copy a merged cell's value into every cell of its range below the header.
   * Default `false`: the value stays in the first cell and the range is
   * reported. Filling is the planner's decision, so it is an option.
   */
  verbundeneAuffuellen?: boolean;
}

function isComment(row: readonly string[] | undefined): boolean {
  return (row?.[0] ?? '').trim().startsWith('#');
}

function isEmpty(row: readonly string[] | undefined): boolean {
  return (row ?? []).every((cell) => cell.trim() === '');
}

function findHeaderRowIn(
  rows: readonly string[][],
  templateRow: number | null,
  expectedFields?: ExpectedFields,
): { kopf: number; wahl?: HeaderRowChoice } {
  if (templateRow !== null) {
    for (let i = templateRow + 1; i < rows.length; i += 1) {
      if (!isComment(rows[i]) && !isEmpty(rows[i])) return { kopf: i };
    }
    return { kopf: rows.length };
  }
  // Notes and markers must not win the header detection.
  const withoutComments = rows.map((row) => (isComment(row) ? [] : row));
  const choice = findHeaderRow(withoutComments, expectedFields ? { expectedFields: expectedFields } : {});
  let headRow = choice.row;
  while (headRow < rows.length && (isComment(rows[headRow]) || isEmpty(rows[headRow]))) headRow += 1;
  return { kopf: headRow, wahl: choice };
}

/**
 * Rows of one sheet (or CSV) → `Tabelle`. Pure and synchronous; this is what
 * `excelZuTabelle` and `csvZuTabelle` call after reading the file.
 */
export function sheetToTable(
  input: readonly (readonly string[])[],
  name: string,
  options: SheetOptions = {},
): ConverterResult<ConvertedTable> {
  const rows = input.map((row) => row.map((cell) => cell ?? ''));
  const report: Message[] = [];
  const hints: string[] = [];

  if (rows.every((row) => isEmpty(row))) {
    return { ok: false, fehler: `„${name}“ enthält keine Zeilen.`, bericht: report };
  }

  const template = detectTemplate(rows);
  const wasFound =
    options.kopfzeile === undefined
      ? findHeaderRowIn(rows, template?.zeilenIndex ?? null, options.erwarteteFelder)
      : null;
  const headRow = options.kopfzeile ?? wasFound?.kopf ?? 0;
  if (headRow >= rows.length) {
    return { ok: false, fehler: `„${name}“: keine Kopfzeile gefunden.`, bericht: report };
  }
  if (template) {
    report.push({
      art: 'info',
      text: `Eigene Vorlage erkannt (${template.version}, ${template.art || 'ohne Art'}); Kopfzeile ohne Erkennung übernommen.`,
      zeile: template.zeilenIndex + 1,
    });
  } else if (wasFound?.wahl && (headRow > 0 || wasFound.wahl.fields.length > 0)) {
    // Why this row: the evidence of the detection, in its own words.
    const text =
      wasFound.wahl.row === headRow
        ? wasFound.wahl.reason
        : `Kopfzeile in Zeile ${headRow + 1} erkannt (erste gefüllte Zeile ab Zeile ${wasFound.wahl.row + 1}).`;
    report.push({ art: 'info', text, zeile: headRow + 1 });
  }

  // Everything above the header: the marker, our notes, or dropped.
  for (let i = 0; i < headRow; i += 1) {
    const row = rows[i] as string[];
    if (isEmpty(row) || i === template?.zeilenIndex) continue;
    if (isComment(row)) {
      hints.push(
        row
          .filter((c) => c.trim() !== '')
          .join(' ')
          .replace(/^#\s?/, '')
          .trim(),
      );
      continue;
    }
    report.push({
      art: 'verworfen',
      text: `Zeile ${i + 1} über der Kopfzeile nicht übernommen: „${row.filter((c) => c.trim() !== '').join(' · ')}“`,
      zeile: i + 1,
    });
  }

  const header = rows[headRow] as string[];
  const body = rows.slice(headRow + 1).map((row) => [...row]);
  const width = Math.max(header.length, ...body.map((row) => row.length));

  // Merged ranges.
  const ranges = (options.verbunden ?? []).map(range).filter((b): b is Range => b !== null);
  for (const b of ranges) {
    if (b.r2 < headRow) continue;
    if (b.r1 <= headRow && b.r2 >= headRow) {
      if (b.c2 > b.c1) {
        const lacking = [];
        for (let c = b.c1 + 1; c <= b.c2; c += 1) {
          if ((header[c] ?? '').trim() === '') lacking.push(columnLetter(c));
        }
        report.push({
          art: 'unklar',
          text: `Kopfzeile verbunden über ${b.ref}: ${lacking.length > 0 ? `Spalte ${lacking.join(', ')} ohne eigene Überschrift` : 'Überschriften geprüft'}.`,
          zeile: headRow + 1,
        });
      }
      continue;
    }
    const valueText = rows[b.r1]?.[b.c1] ?? '';
    const cells = (b.r2 - b.r1 + 1) * (b.c2 - b.c1 + 1) - 1;
    if (options.verbundeneAuffuellen) {
      for (let r = b.r1; r <= b.r2; r += 1) {
        const row = body[r - headRow - 1];
        if (!row) continue;
        for (let c = b.c1; c <= b.c2; c += 1) row[c] = valueText;
      }
      report.push({
        art: 'unklar',
        text: `Verbundene Zellen ${b.ref}: Wert „${valueText}“ in alle ${cells + 1} Zellen übernommen (auf Wunsch aufgefüllt).`,
        zeile: b.r1 + 1,
      });
    } else {
      report.push({
        art: 'unklar',
        text: `Verbundene Zellen ${b.ref}: Wert „${valueText}“ steht nur in der ersten Zelle, die übrigen ${cells} bleiben leer.`,
        zeile: b.r1 + 1,
      });
    }
  }

  // Columns.
  const assigned = new Set<string>();
  const columns: (Column | null)[] = [];
  const empty: string[] = [];
  const withoutValues: string[] = [];
  const labels = new Map<string, string[]>();
  for (let c = 0; c < width; c += 1) {
    const heading = (header[c] ?? '').trim();
    const hasValues = body.some((row) => (row[c] ?? '').trim() !== '');
    const letter = columnLetter(c);
    if (heading === '' && !hasValues) {
      empty.push(letter);
      columns.push(null);
      continue;
    }
    let label: string;
    let unit: string | undefined;
    if (heading === '') {
      label = `Spalte ${letter}`;
      report.push({
        art: 'unklar',
        text: `Spalte ${letter} hat Werte, aber keine Überschrift; als „${label}“ übernommen.`,
        spalte: label,
      });
    } else {
      ({ label, einheit: unit } = unitFromHeading(heading));
      if (!hasValues) withoutValues.push(heading);
    }
    const seen = labels.get(label.toLowerCase()) ?? [];
    seen.push(letter);
    labels.set(label.toLowerCase(), seen);
    const column: Column = {
      key: unique(columnKey(label, `spalte_${letter.toLowerCase()}`), assigned),
      label,
    };
    if (unit) column.einheit = unit;
    columns.push(column);
  }
  if (empty.length > 0) {
    report.push({
      art: 'verworfen',
      text: `Leere Spalte${empty.length > 1 ? 'n' : ''} ohne Überschrift weggelassen: ${empty.join(', ')}.`,
    });
  }
  if (withoutValues.length > 0) {
    report.push({
      art: 'info',
      text: `Spalte${withoutValues.length > 1 ? 'n' : ''} ohne Werte: ${withoutValues.map((s) => `„${s}“`).join(', ')}.`,
    });
  }
  for (const [label, letters] of labels) {
    if (letters.length > 1) {
      report.push({
        art: 'unklar',
        text: `Überschrift „${label}“ kommt mehrfach vor (Spalten ${letters.join(', ')}); die Spalten bleiben getrennt.`,
        spalte: label,
      });
    }
  }

  // Rows.
  const numberValues = options.zahlenErkennen !== false;
  const lines: Record<string, CellValue>[] = [];
  const lineNumbers: number[] = [];
  let emptyRows = 0;
  body.forEach((row, index) => {
    if (isEmpty(row)) {
      emptyRows += 1;
      return;
    }
    const out: Record<string, CellValue> = {};
    columns.forEach((column, c) => {
      if (column) out[column.key] = cellValue(row[c] ?? '', numberValues);
    });
    lines.push(out);
    lineNumbers.push(headRow + 2 + index);
  });
  if (emptyRows > 0) {
    report.push({ art: 'info', text: `${emptyRows} leere Zeile(n) übersprungen.` });
  }

  const table: ConvertedTable = {
    name,
    spalten: columns.filter((s): s is Column => s !== null),
    zeilen: lines,
    hinweise: hints,
    zeilennummern: lineNumbers,
  };
  if (template) {
    table.vorlage = { version: template.version, art: template.art, zeile: template.zeile };
  }
  return { ok: true, ergebnis: table, bericht: report };
}

/* ------------------------------------------------------------------ *
 * Files → Tabelle
 * ------------------------------------------------------------------ */

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  if (!m) return null;
  return (m[1] as string)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Merged ranges per sheet name, read from the workbook's XML. */
export async function mergedCells(bytes: Uint8Array): Promise<Map<string, string[]>> {
  const files = await readZip(bytes);
  const workbook = textFrom(files, 'xl/workbook.xml') ?? '';
  const rels = textFrom(files, 'xl/_rels/workbook.xml.rels') ?? '';
  const targets = new Map<string, string>();
  for (const tag of rels.match(/<Relationship\b[^>]*>/g) ?? []) {
    const id = attr(tag, 'Id');
    const target = attr(tag, 'Target');
    if (id && target) targets.set(id, target);
  }
  const out = new Map<string, string[]>();
  (workbook.match(/<sheet\b[^>]*>/g) ?? []).forEach((tag, index) => {
    const name = attr(tag, 'name') ?? '';
    const id = attr(tag, 'r:id');
    const target = (id && targets.get(id)) || `worksheets/sheet${index + 1}.xml`;
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    const xml = textFrom(files, path) ?? '';
    const refs = (xml.match(/<mergeCell\b[^>]*>/g) ?? [])
      .map((cell) => attr(cell, 'ref'))
      .filter((ref): ref is string => ref !== null);
    out.set(name, refs);
  });
  return out;
}

export interface ExcelOptions extends Omit<SheetOptions, 'verbunden'> {
  /** Sheet by name or 0-based index; default the first sheet with rows. */
  blatt?: string | number;
}

/** Any sheet of an `.xlsx` → `Tabelle`. */
export async function excelToTable(
  bytes: Uint8Array,
  options: ExcelOptions = {},
): Promise<ConverterResult<ConvertedTable>> {
  let workbook: ReturnType<typeof readXlsx>;
  try {
    workbook = readXlsx(bytes);
  } catch (error) {
    return { ok: false, fehler: errorText(error), bericht: [] };
  }
  const sheets = workbook.sheets;
  const sheet =
    typeof options.blatt === 'number'
      ? sheets[options.blatt]
      : typeof options.blatt === 'string'
        ? sheets.find((s) => s.name === options.blatt)
        : (sheets.find((s) => s.rows.length > 1) ?? sheets[0]);
  if (!sheet) {
    return {
      ok: false,
      fehler: `Blatt „${String(options.blatt)}“ nicht gefunden. Vorhanden: ${sheets.map((s) => s.name).join(', ')}.`,
      bericht: [],
    };
  }

  const upfront: Message[] = [];
  const others = sheets.filter((s) => s !== sheet && s.rows.length > 0).map((s) => s.name);
  if (others.length > 0) {
    upfront.push({
      art: 'verworfen',
      text: `Weitere Blätter nicht übernommen: ${others.map((n) => `„${n}“`).join(', ')}.`,
    });
  }

  let connected: string[] = [];
  try {
    connected = (await mergedCells(bytes)).get(sheet.name) ?? [];
  } catch (error) {
    upfront.push({
      art: 'unklar',
      text: `Verbundene Zellen konnten nicht geprüft werden: ${errorText(error)}`,
    });
  }

  const result = sheetToTable(sheet.rows, sheet.name, { ...options, verbunden: connected });
  return { ...result, bericht: [...upfront, ...result.bericht] };
}

/** A CSV file → `Tabelle`. Encoding and separator are detected and reported. */
export function csvToTable(
  bytes: Uint8Array,
  name: string,
  options: Omit<SheetOptions, 'verbunden' | 'verbundeneAuffuellen'> = {},
): ConverterResult<ConvertedTable> {
  let read: ReturnType<typeof readCsv>;
  try {
    read = readCsv(bytes);
  } catch (error) {
    return { ok: false, fehler: errorText(error), bericht: [] };
  }
  const separator = read.delimiter === '\t' ? 'Tabulator' : `„${read.delimiter}“`;
  const result = sheetToTable(read.rows, name, options);
  return {
    ...result,
    bericht: [
      { art: 'info', text: `Gelesen als ${read.encoding}, Trennzeichen ${separator}.` },
      ...result.bericht,
    ],
  };
}

/* ------------------------------------------------------------------ *
 * Tabelle → files
 * ------------------------------------------------------------------ */

/**
 * The table as rows: marker (for templates), notes as `#` lines, header,
 * body. `kopfzeile` is the 1-based header row.
 */
export function tableToRows(table: ConvertedTable): {
  zeilen: CellValue[][];
  kopfzeile: number;
} {
  const lines: CellValue[][] = [];
  if (table.vorlage)
    lines.push([table.vorlage.zeile || markerRow(table.vorlage.art, table.name)]);
  for (const hint of table.hinweise) lines.push([`# ${hint}`]);
  lines.push(table.spalten.map(headingOf));
  const headerRow = lines.length;
  for (const row of table.zeilen) {
    lines.push(table.spalten.map((column) => row[column.key] ?? null));
  }
  return { zeilen: lines, kopfzeile: headerRow };
}

function isMoney(column: Column): boolean {
  return /^(€|eur)$/i.test(column.einheit ?? '');
}

/** Keys in rows that no column declares — reported, because they are not written. */
function foreignKeys(table: ConvertedTable): string[] {
  const known = new Set(table.spalten.map((s) => s.key));
  const out = new Set<string>();
  for (const row of table.zeilen) {
    for (const [key, value] of Object.entries(row)) {
      if (!known.has(key) && value !== null) out.add(key);
    }
  }
  return [...out];
}

function sheetOf(table: ConvertedTable): XlsxWriteSheet {
  const { zeilen: lines, kopfzeile: headerRow } = tableToRows(table);
  return {
    name: table.name,
    zeilen: lines,
    kopfzeile: headerRow,
    spaltenformate: table.spalten.map((s) => (isMoney(s) ? 'zwei-dezimalen' : undefined)),
  };
}

function xlsxReport(tables: readonly ConvertedTable[]): Message[] {
  const report: Message[] = [];
  const assigned = new Set<string>();
  for (const table of tables) {
    const name = xlsxBlattName(table.name, assigned);
    if (name !== table.name) {
      report.push({
        art: 'info',
        text: `Blattname „${table.name}“ als „${name}“ geschrieben (Excel: höchstens 31 Zeichen, ohne []:*?/\\, eindeutig).`,
      });
    }
    const foreign = foreignKeys(table);
    if (foreign.length > 0) {
      report.push({
        art: 'verworfen',
        text: `„${table.name}“: Werte ohne Spalte nicht geschrieben (${foreign.join(', ')}).`,
      });
    }
  }
  return report;
}

export interface XlsxFile {
  bytes: Uint8Array;
  dateiname: string;
}

function fileNameText(name: string, extension: string): string {
  const base =
    name
      .trim()
      .replace(/[^\wäöüÄÖÜß-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'Tabelle';
  return `${base}.${extension}`;
}

/** One or more tables → `.xlsx` (one sheet each), stored. Synchronous. */
export function tableToXlsx(tables: ConvertedTable | readonly ConvertedTable[]): ConverterResult<XlsxFile> {
  const list = Array.isArray(tables) ? tables : [tables as ConvertedTable];
  const report = xlsxReport(list);
  try {
    const bytes = writeXlsx(list.map(sheetOf));
    return {
      ok: true,
      ergebnis: { bytes, dateiname: fileNameText(list[0]?.name ?? '', 'xlsx') },
      bericht: report,
    };
  } catch (error) {
    if (error instanceof XlsxWriteError) return { ok: false, fehler: error.message, bericht: report };
    throw error;
  }
}

/** The same, deflated where the platform can. */
export async function tableToXlsxCompressed(
  tables: ConvertedTable | readonly ConvertedTable[],
): Promise<ConverterResult<XlsxFile>> {
  const list = Array.isArray(tables) ? tables : [tables as ConvertedTable];
  const report = xlsxReport(list);
  try {
    const bytes = await writeXlsxCompressed(list.map(sheetOf));
    return {
      ok: true,
      ergebnis: { bytes, dateiname: fileNameText(list[0]?.name ?? '', 'xlsx') },
      bericht: report,
    };
  } catch (error) {
    if (error instanceof XlsxWriteError) return { ok: false, fehler: error.message, bericht: report };
    throw error;
  }
}

/** A table → CSV text (German defaults: `;`, decimal comma, BOM). */
export function tableToCsv(
  table: ConvertedTable,
  options: CsvWriteOptions = {},
): ConverterResult<{ text: string; dateiname: string }> {
  const report: Message[] = [];
  const foreign = foreignKeys(table);
  if (foreign.length > 0) {
    report.push({
      art: 'verworfen',
      text: `Werte ohne Spalte nicht geschrieben (${foreign.join(', ')}).`,
    });
  }
  const { zeilen: lines } = tableToRows(table);
  return {
    ok: true,
    ergebnis: { text: writeCsv(lines, options), dateiname: fileNameText(table.name, 'csv') },
    bericht: report,
  };
}
