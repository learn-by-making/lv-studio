import { type ColumnMapping, type Confidence, parseDe } from '@lv-studio/lv-model';
import { matchByName, matchByNamePart, normaliseHeader } from './synonyms.js';

/**
 * Finding the header row, and matching columns to fields.
 *
 * Two independent signals, and the honesty of the result comes from keeping
 * them apart:
 *
 *  - **The name.** Cheap, and right whenever the header is written in a
 *    language a human recognises.
 *  - **The content.** What is actually in the column — numbers in a plausible
 *    range, known finish names, the openings notation. This is what saves a
 *    column headed `Sp. 4`.
 *
 * A match from the name alone is *high*. A match from content alone is at best
 * *medium*, because the tool is guessing from a pattern. Both agreeing is the
 * only case that deserves full confidence, and disagreement drops to *low* —
 * which is exactly the case a planner should look at.
 */

/** Values the surface-trades vocabulary uses, for recognising finish columns. */
const FINISH_WORDS = [
  'teppich',
  'linoleum',
  'kautschuk',
  'estrich',
  'fliesen',
  'wandfliesen',
  'putz',
  'anstrich',
  'abhangdecke',
  'fliesensockel',
  'holz',
  'parkett',
  'vinyl',
  'beton',
  'sichtbeton',
  'tapete',
];

const OPENING_PATTERN = /^[TF]\s*[\d.,]+(\s*[×x]\s*\d+)?(\s*;\s*[TF]\s*[\d.,]+(\s*[×x]\s*\d+)?)*$/;
const ROOM_NUMBER_PATTERN = /^[\dA-Za-z]{1,4}([.\-_/][\dA-Za-z]{1,4}){1,3}$/;

function sample(rows: readonly (readonly string[])[], column: number, limit = 25): string[] {
  const out: string[] = [];
  for (const row of rows) {
    const cell = (row[column] ?? '').trim();
    if (cell !== '') out.push(cell);
    if (out.length >= limit) break;
  }
  return out;
}

function ratio(values: readonly string[], test: (value: string) => boolean): number {
  if (values.length === 0) return 0;
  return values.filter(test).length / values.length;
}

/** What the content of a column looks like, independent of its header. */
export interface ColumnSignature {
  /** Share of cells that parse as a German-formatted number. */
  numeric: number;
  /** Median of those numbers, used to tell areas from heights. */
  median: number | null;
  openings: number;
  finishes: number;
  roomNumbers: number;
  distinct: number;
}

export function signatureOf(rows: readonly (readonly string[])[], column: number): ColumnSignature {
  const values = sample(rows, column);
  const numbers = values.map(parseDe).filter((value): value is number => value !== null);
  const sorted = [...numbers].sort((a, b) => a - b);
  const median = sorted.length === 0 ? null : (sorted[Math.floor(sorted.length / 2)] as number);

  return {
    numeric: values.length === 0 ? 0 : numbers.length / values.length,
    median,
    openings: ratio(values, (value) => OPENING_PATTERN.test(value)),
    finishes: ratio(values, (value) =>
      FINISH_WORDS.some((word) => value.toLowerCase().includes(word)),
    ),
    roomNumbers: ratio(values, (value) => ROOM_NUMBER_PATTERN.test(value)),
    distinct: new Set(values.map((value) => value.toLowerCase())).size,
  };
}

/** Which field the content alone suggests, if any. */
export function matchByContent(signature: ColumnSignature): string | null {
  if (signature.openings > 0.6) return 'openings';
  if (signature.roomNumbers > 0.8 && signature.numeric < 0.5) return 'number';
  if (signature.finishes > 0.6) return null; // a finish — but which? the name decides

  if (signature.numeric > 0.8 && signature.median !== null) {
    // Clear heights cluster around 2–4 m; areas and perimeters are larger and
    // overlap, so the name has to separate those two.
    if (signature.median >= 1.8 && signature.median <= 6) return 'height';
  }
  return null;
}

/**
 * Score a row as a candidate header.
 *
 * A header row is mostly text, mostly filled, rarely numeric — and ideally
 * several of its cells look like field names.
 */
export function headerScore(row: readonly string[]): number {
  const cells = row.map((cell) => cell.trim());
  const filled = cells.filter((cell) => cell !== '');
  if (filled.length < 2) return -1;

  const numeric = filled.filter((cell) => parseDe(cell) !== null).length;
  const named = filled.filter((cell) => matchByName(cell) !== null).length;
  const partly = filled.filter((cell) => matchByNamePart(cell) !== null).length;

  return filled.length + named * 10 + partly * 3 - numeric * 5;
}

/**
 * The column names a caller expects: per field its spellings (compared after
 * `feldSchluessel`, so „EP netto [€]" meets `ep_netto`), or a function that
 * names the field of a heading, or `null`.
 */
export type ExpectedFields =
  | Readonly<Record<string, readonly string[]>>
  | ((heading: string) => string | null);

export interface HeaderRowOptions {
  /** Rows searched from the top. Default 12, or 30 with `erwarteteFelder`. */
  within?: number;
  expectedFields?: ExpectedFields;
}

/** Which row was taken as the header, and the evidence for it. */
export interface HeaderRowChoice {
  /** 0-based. `0` when no row looks like a header at all. */
  row: number;
  points: number;
  /** Expected fields the row names (only with `erwarteteFelder`). */
  fields: string[];
  /** Cells whose value comes back in the same column of another row. */
  repeated: string[];
  /** Columns with a text heading over numbers. */
  overNumbers: number;
  /** German, one sentence: why this row. */
  reason: string;
}

/** `EP netto [€]` → `ep_netto`; `Fläche (netto)` → `flaeche`. */
export function fieldKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[[(][^\])]*[\])]/g, ' ')
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function expectedIn(row: readonly string[], expected: ExpectedFields | undefined): string[] {
  if (!expected) return [];
  const found = new Set<string>();
  for (const cell of row) {
    if (cell.trim() === '') continue;
    if (typeof expected === 'function') {
      const field = expected(cell.trim());
      if (field) found.add(field);
      continue;
    }
    const key = fieldKey(cell);
    if (key === '') continue;
    for (const [field, synonyms] of Object.entries(expected)) {
      if (
        synonyms.some((s) => {
          const syn = fieldKey(s);
          return syn !== '' && (key === syn || key.startsWith(`${syn}_`));
        })
      ) {
        found.add(field);
      }
    }
  }
  return [...found];
}

const filledCount = (row: readonly string[] | undefined): number =>
  (row ?? []).filter((cell) => cell.trim() !== '').length;

/**
 * Values of `rows[index]` that come back in the same column of another table
 * row (two or more filled cells) within `span` rows. A heading is written
 * once; „Bodenbelag", „m²" or a manufacturer recur — that is data.
 * A row repeated in full (a header repeated per page) does not count.
 */
function recurring(rows: readonly (readonly string[])[], index: number, span = 30): string[] {
  const row = rows[index] as readonly string[];
  const own = row.map((cell) => cell.trim().toLowerCase());
  const out: string[] = [];
  const others: (readonly string[])[] = [];
  for (let i = Math.max(0, index - span); i < Math.min(rows.length, index + span + 1); i += 1) {
    const other = rows[i] as readonly string[];
    if (i === index || filledCount(other) < 2) continue;
    const same = other.every((cell, c) => cell.trim().toLowerCase() === (own[c] ?? ''));
    if (!same) others.push(other);
  }
  own.forEach((cell, column) => {
    if (cell === '') return;
    if (others.some((other) => (other[column] ?? '').trim().toLowerCase() === cell)) {
      out.push(row[column]?.trim() as string);
    }
  });
  return out;
}

/** Columns where this row has text and most of the next (up to five) values are numbers. */
function textOverNumbers(rows: readonly (readonly string[])[], index: number): number {
  const row = rows[index] as readonly string[];
  let count = 0;
  row.forEach((cell, column) => {
    if (cell.trim() === '' || parseDe(cell) !== null) return;
    const below = sample(rows.slice(index + 1), column, 5);
    if (below.length >= 2 && below.filter((v) => parseDe(v) !== null).length * 2 > below.length) {
      count += 1;
    }
  });
  return count;
}

const list = (values: readonly string[], max = 3): string =>
  values
    .slice(0, max)
    .map((v) => `„${v}“`)
    .join(', ') + (values.length > max ? ' …' : '');

/**
 * Find the header row in the first rows, and say why.
 *
 * Office sheets carry a title block above the table, and the room vocabulary
 * that `headerScore` rewards also appears in data („Bodenbelag", „Sockel").
 * So each row is scored on four plain signals:
 *
 *  - `headerScore`: filled, text, known room-field names, no numbers;
 *  - minus 10 per value that recurs in the same column of another row
 *    (data repeats, headings do not);
 *  - plus 3 per column with a text heading over numbers;
 *  - plus 20 per field of `erwarteteFelder` the row names.
 *
 * The highest score wins; when nothing scores above zero, row 1.
 */
export function findHeaderRow(
  rows: readonly (readonly string[])[],
  options: HeaderRowOptions = {},
): HeaderRowChoice {
  const within = options.within ?? (options.expectedFields ? 30 : 12);
  let best: HeaderRowChoice | null = null;
  let firstByOldRule = { zeile: 0, punkte: Number.NEGATIVE_INFINITY };
  for (let index = 0; index < Math.min(rows.length, within); index += 1) {
    const row = (rows[index] ?? []) as string[];
    const base = headerScore(row);
    if (base > firstByOldRule.punkte) firstByOldRule = { zeile: index, punkte: base };
    if (base < 0) continue;
    const fields = expectedIn(row, options.expectedFields);
    const repeated = recurring(rows, index);
    const overNumbers = textOverNumbers(rows, index);
    const points = base - 10 * repeated.length + 3 * overNumbers + 20 * fields.length;
    if (best === null || points > best.points) {
      best = { row: index, points, fields, repeated, overNumbers, reason: '' };
    }
  }
  if (best === null || best.points <= 0) {
    return {
      row: 0,
      points: best?.points ?? 0,
      fields: [],
      repeated: [],
      overNumbers: 0,
      reason: 'Keine Zeile sieht wie eine Kopfzeile aus; Zeile 1 übernommen.',
    };
  }
  const row = rows[best.row] as readonly string[];
  const parts = [`${filledCount(row)} Überschriften ohne Zahl`];
  if (best.fields.length > 0) parts.push(`erwartete Spalten ${best.fields.join(', ')}`);
  if (best.overNumbers > 0) parts.push(`${best.overNumbers} davon über Zahlenspalten`);
  if (best.repeated.length > 0) parts.push(`${best.repeated.length} Werte kehren wieder`);
  let reason = `Kopfzeile in Zeile ${best.row + 1} erkannt: ${parts.join(', ')}.`;
  if (firstByOldRule.zeile !== best.row) {
    const other = recurring(rows, firstByOldRule.zeile);
    if (other.length > 0) {
      reason += ` Zeile ${firstByOldRule.zeile + 1} nicht genommen: ${list(other)} kehren in derselben Spalte wieder, das sind Werte.`;
    }
  }
  return { ...best, reason };
}

/**
 * Find the header row in the first few rows; the row number of `findHeaderRow`.
 *
 * Room books routinely carry a project title, a date and an empty line above
 * the actual table; assuming row 1 would read those as column names.
 */
export function detectHeaderRow(
  rows: readonly (readonly string[])[],
  within = 12,
  options: Omit<HeaderRowOptions, 'within'> = {},
): number {
  return findHeaderRow(rows, { ...options, within }).row;
}

interface Candidate {
  column: number;
  field: string;
  confidence: Confidence;
  rank: number;
}

const RANK: Record<Confidence, number> = {
  high: 4,
  profile: 4,
  manual: 4,
  medium: 3,
  low: 2,
  none: 0,
};

/**
 * Match every column to a field.
 *
 * Where two columns claim the same field, the stronger claim wins and the
 * other is left unmapped — a duplicated mapping would silently read the wrong
 * column, which is worse than reading none.
 */
export function detectColumns(
  header: readonly string[],
  rows: readonly (readonly string[])[],
): ColumnMapping[] {
  const candidates: Candidate[] = header.map((cell, column) => {
    const signature = signatureOf(rows, column);
    const byName = matchByName(cell);
    const byPart = byName ? null : matchByNamePart(cell);
    const byContent = matchByContent(signature);

    if (byName) {
      // The name is clear. Content that disagrees is worth a second look.
      const disagrees = byContent !== null && byContent !== byName;
      return {
        column,
        field: byName,
        confidence: disagrees ? 'low' : 'high',
        rank: disagrees ? RANK.low : RANK.high,
      };
    }
    if (byPart) {
      const agrees = byContent === null || byContent === byPart;
      return {
        column,
        field: byPart,
        confidence: agrees ? 'medium' : 'low',
        rank: agrees ? RANK.medium : RANK.low,
      };
    }
    if (byContent) {
      return { column, field: byContent, confidence: 'medium', rank: RANK.medium };
    }
    return { column, field: '', confidence: 'none', rank: 0 };
  });

  const claimed = new Map<string, Candidate>();
  for (const candidate of candidates) {
    if (candidate.field === '') continue;
    const existing = claimed.get(candidate.field);
    if (!existing || candidate.rank > existing.rank) claimed.set(candidate.field, candidate);
  }

  return candidates.map((candidate) => {
    const winner = candidate.field === '' ? undefined : claimed.get(candidate.field);
    const keeps = winner !== undefined && winner.column === candidate.column;
    return {
      column: header[candidate.column] as string,
      field: keeps ? candidate.field : '',
      confidence: keeps ? candidate.confidence : 'none',
    };
  });
}

export interface DetectionResult {
  headerRow: number;
  mapping: ColumnMapping[];
  /** Fields the table does not seem to contain at all. */
  missing: string[];
}

/** Everything the importer can work out on its own, in one call. */
export function detect(
  rows: readonly (readonly string[])[],
  requiredFields: readonly string[] = [],
): DetectionResult {
  const headerRow = detectHeaderRow(rows);
  const header = (rows[headerRow] ?? []).map((cell, index) =>
    cell.trim() === '' ? `Spalte ${index + 1}` : cell.trim(),
  );
  const body = rows.slice(headerRow + 1);
  const mapping = detectColumns(header, body);
  const found = new Set(mapping.map((entry) => entry.field).filter(Boolean));
  return {
    headerRow,
    mapping,
    missing: requiredFields.filter((field) => !found.has(field)),
  };
}

/** How sure the detection is overall, for the one-line summary. */
export function detectionSummary(mapping: readonly ColumnMapping[]): {
  mapped: number;
  needsCheck: number;
} {
  const mapped = mapping.filter((entry) => entry.field !== '');
  return {
    mapped: mapped.length,
    needsCheck: mapped.filter((entry) => entry.confidence !== 'high').length,
  };
}

export { normaliseHeader };
