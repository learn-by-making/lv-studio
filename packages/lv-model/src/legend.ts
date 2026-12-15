/**
 * A Legende of a column (NE13): what each abbreviation in the column of a Liste means, so that a text
 * can write the full word („LIN“ → „Linoleum“). It belongs to one column of one Liste and is filled by
 * the planner; nothing here reads a word from anywhere else.
 *
 * - **The Liste keeps its values.** Applying a legend never changes a cell: a value says where it came
 *   from, and the Liste on the wire is what the file said. The legend answers, per value, the written-out
 *   word or that it does not know the value.
 * - **Matching** is exact after trimming, and upper and lower case count as the same („LIN“, „Lin“ and
 *   „ lin “ are one value): the Positionsfächer puts such rows into one position already (it compares
 *   trimmed and in lower case), so one position must get one word. Nothing else is assumed: no prefix,
 *   no similar spelling, no word from another column.
 * - **An empty cell is missing**, never an unknown abbreviation: it gets neither a word nor a report.
 * - **A value the legend does not know** is answered as unknown; whoever writes it writes the
 *   abbreviation as it stands and reports it. Nothing is guessed.
 *
 * Everything here is pure.
 */

/** One line of a legend: the abbreviation as the planner wrote it and its full word. */
export interface LegendEntry {
  short: string;
  word: string;
}

/** A legend: its lines in the planner's order. An abbreviation stands at most once (case ignored). */
export type ColumnLegend = readonly LegendEntry[];

/** The key a value is matched by: trimmed, case ignored. */
export function legendKey(value: string): string {
  return value.trim().toLocaleLowerCase('de-DE');
}

/** What a legend says about one cell. */
export type LegendAnswer =
  /** The cell is empty: missing, not an abbreviation. */
  | { kind: 'leer' }
  /** The legend knows the value: its full word. */
  | { kind: 'bekannt'; value: string; word: string }
  /** The legend does not know the value: it is written as it stands and reported. */
  | { kind: 'unbekannt'; value: string };

/** The full word of a cell, or why there is none. The cell itself is never changed. */
export function legendAnswer(
  legend: ColumnLegend | undefined,
  cell: string | null | undefined,
): LegendAnswer {
  const value = (cell ?? '').trim();
  if (value === '') return { kind: 'leer' };
  const key = legendKey(value);
  const entry = (legend ?? []).find((e) => legendKey(e.short) === key && e.word.trim() !== '');
  return entry ? { kind: 'bekannt', value, word: entry.word.trim() } : { kind: 'unbekannt', value };
}

/** The text a cell is written with: its full word, or the abbreviation as it stands; `''` for an empty cell. */
export function legendWord(
  legend: ColumnLegend | undefined,
  cell: string | null | undefined,
): string {
  const answer = legendAnswer(legend, cell);
  return answer.kind === 'bekannt' ? answer.word : answer.kind === 'unbekannt' ? answer.value : '';
}

/**
 * The legend with one line set: the word for `short` (replacing a line with the same abbreviation,
 * case ignored, in its place); an empty word removes the line. An empty abbreviation changes nothing.
 */
export function withLegendEntry(
  legend: ColumnLegend | undefined,
  short: string,
  word: string,
): LegendEntry[] {
  const lines = [...(legend ?? [])];
  const s = short.trim();
  if (s === '') return lines;
  const key = legendKey(s);
  const at = lines.findIndex((e) => legendKey(e.short) === key);
  const w = word.trim();
  if (w === '') return lines.filter((_, i) => i !== at);
  if (at >= 0) lines[at] = { short: s, word: w };
  else lines.push({ short: s, word: w });
  return lines;
}

/** One value of a column beside its legend: the value as it stands, how many cells, and its word or `null`. */
export interface LegendRow {
  value: string;
  count: number;
  word: string | null;
}

/** A column's values beside its legend: what the planner fills and checks. */
export interface LegendView {
  /** Every value of the column (as `distinct` gave it), with its word or `null` without an entry. */
  rows: LegendRow[];
  /** The values without an entry: the planner fills them, or they are written as they stand. */
  unknown: LegendRow[];
  /** Lines of the legend whose abbreviation is not in the column: kept, said, never used here. */
  unused: LegendEntry[];
  /** Empty cells: missing, not counted as values. */
  empty: number;
}

/**
 * The values of a column (each distinct value with its count, empty cells apart) beside its legend.
 * Two spellings of one value that differ only in case each keep their row; both get the same word.
 */
export function legendView(
  legend: ColumnLegend | undefined,
  values: { distinct: readonly { value: string; count: number }[]; empty: number },
): LegendView {
  const rows: LegendRow[] = [];
  let empty = values.empty;
  for (const v of values.distinct) {
    const answer = legendAnswer(legend, v.value);
    if (answer.kind === 'leer') {
      empty += v.count;
      continue;
    }
    rows.push({
      value: v.value,
      count: v.count,
      word: answer.kind === 'bekannt' ? answer.word : null,
    });
  }
  const present = new Set(rows.map((r) => legendKey(r.value)));
  return {
    rows,
    unknown: rows.filter((r) => r.word === null),
    unused: (legend ?? []).filter((e) => !present.has(legendKey(e.short))),
    empty,
  };
}

/** A legend in words, for the screen and for messages: „LIN = Linoleum, KAU = Kautschuk“. */
export function legendText(legend: ColumnLegend | undefined): string {
  return (legend ?? []).map((e) => `${e.short} = ${e.word}`).join(', ');
}

/** A stored legend, well-formed only: lines with an abbreviation and a word, the first of a repeated abbreviation. */
export function legendFrom(value: unknown): LegendEntry[] {
  if (!Array.isArray(value)) return [];
  let out: LegendEntry[] = [];
  for (const line of value) {
    if (typeof line !== 'object' || line === null) continue;
    const { short, word } = line as Record<string, unknown>;
    if (typeof short !== 'string' || typeof word !== 'string') continue;
    if (out.some((e) => legendKey(e.short) === legendKey(short))) continue;
    out = withLegendEntry(out, short, word);
  }
  return out;
}
