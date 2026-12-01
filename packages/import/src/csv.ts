import type { SourceTable } from '@lv-studio/lv-model';

/**
 * Reading a CSV as it actually arrives from a German office.
 *
 * Three things go wrong in practice, and all three are handled here rather
 * than blamed on the sender:
 *
 *  - **The separator is a semicolon.** German Excel writes `;` because the
 *    comma is the decimal mark. Both turn up, and so do tabs.
 *  - **The encoding is not always UTF-8.** "Als CSV speichern" in a German
 *    Excel still produces Windows-1252 often enough to matter, and a file read
 *    as the wrong encoding turns `Büro` into `BÃ¼ro` — survivable to look at,
 *    fatal for a column match.
 *  - **The header is not always in row 1.** Project titles, empty rows and
 *    merged banners sit above it.
 *
 * The third one is `detect.ts`; the first two are here.
 */

export type Delimiter = ';' | ',' | '\t' | '|';

export interface DecodedText {
  text: string;
  /** Which encoding was used — shown to the planner, not hidden. */
  encoding: 'utf-8' | 'windows-1252';
  /** True when a byte-order mark was present and removed. */
  hadBom: boolean;
}

/**
 * Decode bytes to text, preferring UTF-8 and falling back rather than
 * producing mojibake. Strict UTF-8 decoding is the test: if the bytes are not
 * valid UTF-8, they are almost certainly the German legacy code page.
 */
export function decodeText(bytes: Uint8Array): DecodedText {
  const hadBom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const body = hadBom ? bytes.subarray(3) : bytes;
  try {
    return {
      text: new TextDecoder('utf-8', { fatal: true }).decode(body),
      encoding: 'utf-8',
      hadBom,
    };
  } catch {
    return {
      text: new TextDecoder('windows-1252').decode(body),
      encoding: 'windows-1252',
      hadBom,
    };
  }
}

const CANDIDATES: Delimiter[] = [';', ',', '\t', '|'];

/**
 * Guess the separator by counting occurrences outside quotes and preferring
 * the one that gives the most *consistent* column count across lines.
 *
 * Counting alone is not enough: a file full of German long texts has more
 * commas than semicolons while still being semicolon-separated.
 */
export function detectDelimiter(text: string): Delimiter {
  const lines = text
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .slice(0, 20);
  if (lines.length === 0) return ';';

  let best: { delimiter: Delimiter; score: number } = { delimiter: ';', score: -1 };

  for (const delimiter of CANDIDATES) {
    const counts = lines.map((line) => splitLine(line, delimiter).length);
    const columns = counts[0] ?? 1;
    if (columns < 2) continue;
    const consistent = counts.filter((count) => count === columns).length;
    // Consistency first, then width: a wrong guess usually gives 1 column or
    // a different count on every line.
    const score = consistent * 100 + columns;
    if (score > best.score) best = { delimiter, score };
  }

  return best.score < 0 ? ';' : best.delimiter;
}

/** Split one line, honouring quotes. Not whole-file aware — see `parseCsv`. */
function splitLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i] as string;
    if (inQuotes) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i += 1;
        } else inQuotes = false;
      } else field += char;
      continue;
    }
    if (char === '"') {
      inQuotes = true;
      continue;
    }
    if (char === delimiter) {
      out.push(field);
      field = '';
      continue;
    }
    field += char;
  }
  out.push(field);
  return out;
}

export interface CsvOptions {
  delimiter?: Delimiter;
}

/**
 * Parse the whole text into rows.
 *
 * Quoted fields may contain newlines, so this walks characters rather than
 * splitting on lines — a long text with a line break inside quotes is normal
 * in a room book's remarks column.
 */
export function parseCsvRows(text: string, options: CsvOptions = {}): string[][] {
  const delimiter = options.delimiter ?? detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const endField = () => {
    row.push(field.trim());
    field = '';
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i] as string;

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else inQuotes = false;
      } else field += char;
      continue;
    }

    if (char === '"') {
      inQuotes = true;
      continue;
    }
    if (char === delimiter) {
      endField();
      continue;
    }
    if (char === '\r') {
      if (text[i + 1] === '\n') i += 1;
      endRow();
      continue;
    }
    if (char === '\n') {
      endRow();
      continue;
    }
    field += char;
  }

  // A file that ends without a newline still has a last row.
  if (field !== '' || row.length > 0) endRow();

  return trimEmpty(rows);
}

/** Drop trailing empty rows and columns — spreadsheets are full of them. */
function trimEmpty(rows: string[][]): string[][] {
  const isEmptyRow = (row: string[]) => row.every((cell) => cell === '');
  let end = rows.length;
  while (end > 0 && isEmptyRow(rows[end - 1] as string[])) end -= 1;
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

export interface ReadCsvResult {
  rows: string[][];
  delimiter: Delimiter;
  encoding: DecodedText['encoding'];
  hadBom: boolean;
}

/** Bytes in, rows out, with everything that was guessed reported back. */
export function readCsv(bytes: Uint8Array, options: CsvOptions = {}): ReadCsvResult {
  const decoded = decodeText(bytes);
  const delimiter = options.delimiter ?? detectDelimiter(decoded.text);
  return {
    rows: parseCsvRows(decoded.text, { delimiter }),
    delimiter,
    encoding: decoded.encoding,
    hadBom: decoded.hadBom,
  };
}

/** Turn detected rows into a table, given which row is the header. */
export function toTable(rows: readonly string[][], headerRow: number): SourceTable {
  const header = (rows[headerRow] ?? []).map((cell, index) =>
    cell.trim() === '' ? `Spalte ${index + 1}` : cell.trim(),
  );
  const width = header.length;
  const body = rows.slice(headerRow + 1).map((row) => {
    const cells = row.slice(0, width);
    while (cells.length < width) cells.push('');
    return cells;
  });
  // Where each kept row sits in the file, so a warning can name the real line
  // even with a header block above the table or blank lines in between.
  const kept = body
    .map((row, index) => ({ row, line: headerRow + 2 + index }))
    .filter((entry) => entry.row.some((cell) => cell !== ''));
  return {
    header,
    rows: kept.map((entry) => entry.row),
    lines: kept.map((entry) => entry.line),
  };
}
