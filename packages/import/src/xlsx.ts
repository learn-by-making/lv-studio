import { XMLParser } from 'fast-xml-parser';
import { unzipSync } from 'fflate';

/**
 * Reading `.xlsx` without a spreadsheet library.
 *
 * An xlsx is a ZIP of XML, and this app already carries an XML parser for
 * GAEB. What it needed was an unzip (fflate, ~20 KB) rather than a full
 * spreadsheet toolkit — the alternative would have roughly doubled the size of
 * the single-file build for one feature.
 *
 * Scope is deliberately "read a table", not "support Excel". Formulas are read
 * as their last computed value, charts and pivot tables are ignored, and
 * anything beyond cells is none of our business.
 *
 * Three things are easy to get wrong and are handled explicitly:
 *
 *  1. **Empty cells are omitted from the XML.** Without reading each cell's
 *     `r="C7"` reference the columns shift, silently, by however many blanks
 *     a row happens to contain. This is the classic xlsx bug.
 *  2. **Numbers are stored invariant** (`48.6`) while everything downstream
 *     reads German (`48,6`). Handing `"48.6"` to `parseDe` would turn 48,6 m²
 *     into 486 m² — the same trap the GAEB importer fell into once.
 *  3. **Dates are numbers** with a date-ish number format. Without checking
 *     the style, a Planstand column reads as 46017.
 */

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  removeNSPrefix: true,
  // openpyxl — and Excel itself — write non-ASCII as numeric character
  // references (`B&#252;ro`). Without this, `Fläche [m²]` never matches a
  // synonym and the openings pattern misses its `×`.
  processEntities: true,
  htmlEntities: true,
});

type XmlNode = Record<string, unknown>;

function asArray(value: unknown): unknown[] {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

/** All text below a node — shared strings are often split into runs. */
function textOf(node: unknown): string {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (typeof node === 'number' || typeof node === 'boolean') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  let out = '';
  for (const [key, child] of Object.entries(node as XmlNode)) {
    if (key.startsWith('@_')) continue;
    out += textOf(child);
  }
  return out;
}

export class XlsxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XlsxError';
  }
}

/** `A1` → 0, `B1` → 1, `AA1` → 26. */
export function columnIndexOf(reference: string): number {
  let index = 0;
  for (const char of reference) {
    const code = char.charCodeAt(0);
    if (code < 65 || code > 90) break;
    index = index * 26 + (code - 64);
  }
  return index - 1;
}

/** Excel serial date → ISO day. Day 60 is Excel's phantom 29 Feb 1900. */
export function serialToDate(serial: number): Date {
  const days = serial < 61 ? serial : serial - 1;
  const epoch = Date.UTC(1899, 11, 31);
  return new Date(epoch + days * 86400000);
}

/** Built-in number format ids that mean a date or a time. */
const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

function isDateFormatCode(code: string): boolean {
  // Strip quoted literals and colour/condition blocks before looking for d/m/y.
  const bare = code.replace(/\[[^\]]*\]/g, '').replace(/"[^"]*"/g, '');
  return /[dmyh]/i.test(bare) && !/^[#0.,%\s]*$/.test(bare);
}

/** Which style indices render as a date. */
function dateStyles(files: Record<string, Uint8Array>): Set<number> {
  const raw = files['xl/styles.xml'];
  const dates = new Set<number>();
  if (!raw) return dates;

  const doc = parser.parse(new TextDecoder().decode(raw)) as XmlNode;
  const styleSheet = (asArray(doc.styleSheet)[0] ?? {}) as XmlNode;

  const custom = new Map<number, string>();
  for (const entry of asArray((asArray(styleSheet.numFmts)[0] as XmlNode)?.numFmt)) {
    const node = entry as XmlNode;
    const id = Number(node['@_numFmtId']);
    const code = String(node['@_formatCode'] ?? '');
    if (Number.isFinite(id)) custom.set(id, code);
  }

  const formats = asArray((asArray(styleSheet.cellXfs)[0] as XmlNode)?.xf);
  formats.forEach((entry, index) => {
    const id = Number((entry as XmlNode)['@_numFmtId']);
    if (!Number.isFinite(id)) return;
    if (BUILTIN_DATE_FORMATS.has(id)) dates.add(index);
    else {
      const code = custom.get(id);
      if (code && isDateFormatCode(code)) dates.add(index);
    }
  });

  return dates;
}

function sharedStrings(files: Record<string, Uint8Array>): string[] {
  const raw = files['xl/sharedStrings.xml'];
  if (!raw) return [];
  const doc = parser.parse(new TextDecoder().decode(raw)) as XmlNode;
  const table = (asArray(doc.sst)[0] ?? {}) as XmlNode;
  return asArray(table.si).map((entry) => textOf(entry));
}

/**
 * Render a cell as text for the generic table.
 *
 * German formatting for numbers, because that is what the rest of the chain
 * parses — and the planner sees the same thing they would see in Excel.
 */
function formatNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  // Up to six decimals, trailing zeros removed, comma as the decimal mark.
  return value.toFixed(6).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');
}

function formatDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getUTCDate())}.${pad(date.getUTCMonth() + 1)}.${date.getUTCFullYear()}`;
}

export interface XlsxSheet {
  name: string;
  rows: string[][];
}

export interface XlsxWorkbook {
  sheets: XlsxSheet[];
}

function readSheet(
  xml: string,
  strings: readonly string[],
  dates: ReadonlySet<number>,
): string[][] {
  const doc = parser.parse(xml) as XmlNode;
  const worksheet = (asArray(doc.worksheet)[0] ?? {}) as XmlNode;
  const data = (asArray(worksheet.sheetData)[0] ?? {}) as XmlNode;

  const rows: string[][] = [];

  for (const rowNode of asArray(data.row)) {
    const row = rowNode as XmlNode;
    const cells: string[] = [];

    for (const cellNode of asArray(row.c)) {
      const cell = cellNode as XmlNode;
      const reference = String(cell['@_r'] ?? '');
      // Place the cell by its own reference: blanks are simply not written.
      const column = reference === '' ? cells.length : columnIndexOf(reference);
      while (cells.length < column) cells.push('');

      const type = String(cell['@_t'] ?? '');
      const styleIndex = Number(cell['@_s']);
      let text = '';

      if (type === 's') {
        const index = Number(textOf(cell.v));
        text = strings[index] ?? '';
      } else if (type === 'inlineStr') {
        text = textOf(cell.is);
      } else if (type === 'str' || type === 'e') {
        text = textOf(cell.v);
      } else if (type === 'b') {
        text = textOf(cell.v) === '1' ? 'WAHR' : 'FALSCH';
      } else {
        const raw = textOf(cell.v).trim();
        if (raw === '') text = '';
        else {
          const value = Number(raw);
          if (!Number.isFinite(value)) text = raw;
          else if (Number.isFinite(styleIndex) && dates.has(styleIndex)) {
            text = formatDate(serialToDate(value));
          } else text = formatNumber(value);
        }
      }

      cells[column] = text.trim();
    }

    const rowIndex = Number(row['@_r']);
    // Rows can be skipped too, and a gap must not pull the table up.
    if (Number.isFinite(rowIndex) && rowIndex >= 1) {
      while (rows.length < rowIndex - 1) rows.push([]);
      rows[rowIndex - 1] = cells;
    } else {
      rows.push(cells);
    }
  }

  return trimTrailing(rows);
}

function trimTrailing(rows: string[][]): string[][] {
  const isEmpty = (row: string[]) => row.every((cell) => cell === '');
  let end = rows.length;
  while (end > 0 && isEmpty(rows[end - 1] ?? [])) end -= 1;
  const kept = rows.slice(0, end);
  if (kept.length === 0) return kept;

  const width = Math.max(...kept.map((row) => row.length));
  let lastUsed = -1;
  for (let column = 0; column < width; column += 1) {
    if (kept.some((row) => (row[column] ?? '') !== '')) lastUsed = column;
  }
  return kept.map((row) => {
    const padded = row.slice(0, lastUsed + 1);
    while (padded.length < lastUsed + 1) padded.push('');
    return padded;
  });
}

/** Sheet names in workbook order, paired with the file each one lives in. */
function sheetFiles(files: Record<string, Uint8Array>): { name: string; path: string }[] {
  const workbookRaw = files['xl/workbook.xml'];
  if (!workbookRaw) throw new XlsxError('Keine Excel-Datei: xl/workbook.xml fehlt.');

  const relationships = new Map<string, string>();
  const relsRaw = files['xl/_rels/workbook.xml.rels'];
  if (relsRaw) {
    const doc = parser.parse(new TextDecoder().decode(relsRaw)) as XmlNode;
    for (const entry of asArray((asArray(doc.Relationships)[0] as XmlNode)?.Relationship)) {
      const node = entry as XmlNode;
      relationships.set(String(node['@_Id'] ?? ''), String(node['@_Target'] ?? ''));
    }
  }

  const doc = parser.parse(new TextDecoder().decode(workbookRaw)) as XmlNode;
  const workbook = (asArray(doc.workbook)[0] ?? {}) as XmlNode;
  const sheets = asArray((asArray(workbook.sheets)[0] as XmlNode)?.sheet);

  return sheets.map((entry, index) => {
    const node = entry as XmlNode;
    const id = String(node['@_id'] ?? '');
    const target = relationships.get(id) ?? `worksheets/sheet${index + 1}.xml`;
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    return { name: String(node['@_name'] ?? `Tabelle ${index + 1}`), path };
  });
}

export function readXlsx(bytes: Uint8Array): XlsxWorkbook {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new XlsxError('Die Datei ist kein lesbares Excel-Format (.xlsx).');
  }
  if (!files['xl/workbook.xml']) {
    throw new XlsxError(
      'Die Datei ist keine .xlsx-Arbeitsmappe. Ältere .xls-Dateien bitte in Excel als .xlsx speichern.',
    );
  }

  const strings = sharedStrings(files);
  const dates = dateStyles(files);

  const sheets: XlsxSheet[] = [];
  for (const { name, path } of sheetFiles(files)) {
    const raw = files[path];
    if (!raw) continue;
    sheets.push({ name, rows: readSheet(new TextDecoder().decode(raw), strings, dates) });
  }

  if (sheets.length === 0) throw new XlsxError('Die Arbeitsmappe enthält kein Tabellenblatt.');
  return { sheets };
}

/** The sheet a room list most likely lives in: the first one with real rows. */
export function pickSheet(workbook: XlsxWorkbook): XlsxSheet {
  return (
    workbook.sheets.find((sheet) => sheet.rows.length > 1) ?? (workbook.sheets[0] as XlsxSheet)
  );
}
