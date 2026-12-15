import {
  type ColumnLegend,
  defaultProductPolicy,
  fieldFor,
  legendAnswer,
  legendKey,
  looksLikeProduct,
  type ProductField,
  type ProductPolicy,
  parseDe,
  productField,
  productText,
} from '@lv-studio/lv-model';
import type { PositionProposal, Warning } from '@lv-studio/module-api';

/**
 * The Positionsfächer: a Liste becomes positions by one decision per column.
 *
 * Per column the planner says what it does (`ColumnUse`): it **separates** positions (rows with
 * another value are another position), it makes an **own position** for each of its values, it
 * makes a **Zulage** for each value other than the base execution the planner names, or its value
 * is used **only in the text**. A column with no use is not used. Nothing else decides
 * what is one position, and the program proposes only what the Listenart's standard columns
 * suggest (the caller's `FanChoice`).
 *
 * **The quantity** is the number of rows, or the sum of one number column the planner names. A row
 * whose number is missing is left out and named, never counted as zero.
 *
 * **Grouping is a decision.** A column that is not used and whose values differ inside a position
 * is named in one line (`spalteNichtVerwendet`): those rows were merged although they differ, and
 * the planner should see which columns that concerns. A column whose every filled value is
 * different (a door number) is an identifier and is not named: merging over it is the point.
 *
 * **A Zulage** is formed per group and per value of a Zulage column other than its base execution:
 * its own count (the group's rows with that value), the unit of its group and a reference to the
 * group's position (`addOnTo`, resolved by core to the position's key), so it can never be its own
 * base. The planner names the base execution; the program proposes none, and without one no Zulage
 * is formed and the warnings say what is missing.
 *
 * **The text** of a position comes from the Positionsvorlage (`PositionTemplate`): text with
 * fields that take a column's value or its unit, and line breaks. The planner never types a
 * notation: a field is a part of its own. A field whose value is not the same in every row of the
 * position has nothing to say there: its line is left out of the text and reported, as every
 * placeholder without a value is (`renderTemplate`). Without a Vorlage the text is one line per
 * separating and text column.
 *
 * **A field written out** (NE13, „Wert, ausgeschrieben“) takes the full word of its value from the
 * column's Legende (`FanColumn.legend`, filled in the block „Liste“); a value the legend does not know
 * is written as the abbreviation it is and reported per value, with its column and its rows. Nothing
 * is guessed. Where the Vorlage writes a separating column out, the short text writes it out too.
 *
 * Everything here is pure; `fanCount()` answers the live count without building a position.
 */

/** What a column does in the Positionsfächer. Stored values German; absent means not used. */
export type ColumnUse = 'trennt' | 'eigene' | 'zulage' | 'text';

export const COLUMN_USES: readonly ColumnUse[] = ['trennt', 'eigene', 'zulage', 'text'];

/** A column of the Liste as the Positionsfächer reads it. */
export interface FanColumn {
  /** The column's name as the Liste block named it (its label, without the unit). */
  name: string;
  /** The key of its cells in `FanList.rows`. */
  key: string;
  /** Text, a number (with `unit`) or ja/nein, as the Liste block set it. */
  type: 'text' | 'zahl' | 'janein';
  /** The unit of a number column, from its heading. */
  unit?: string;
  /** NE13: the Legende of the column (abbreviation → full word), as the block „Liste“ handed it on. */
  legend?: ColumnLegend;
}

/** A Liste reduced to what the Positionsfächer needs. */
export interface FanList {
  /** The Liste's name (its file), for messages. */
  name: string;
  /** What the rows are, plural („Türen“): the title and the calculation path say it. */
  subject: string;
  columns: readonly FanColumn[];
  /** The rows, cells by column key; `null` or `''` is an empty cell. */
  rows: readonly Readonly<Record<string, string | null | undefined>>[];
  /** The column that names each row (a door number), by name. Without it a row is called by its line. */
  idColumn?: string;
}

/** The planner's choices for one block. Stored in the block's config (`fanChoiceOf`). */
export interface FanChoice {
  /** Use per column, by the column's name. A column not named is not used. */
  uses: Readonly<Record<string, ColumnUse>>;
  /** The base execution of each Zulage column, by the column's name: one of its values. */
  base?: Readonly<Record<string, string>>;
  /** A number column whose values are summed, by name. Absent: the rows are counted. */
  quantityBy?: string;
  /** The unit of the positions. Absent: „St“ when counting, the column's unit when summing. */
  unit?: string;
  /** The name of the one title. Absent: the Liste's subject. */
  title?: string;
  /** The Positionsvorlage of the positions' long text. Absent: one line per separating and text column. */
  template?: PositionTemplate;
}

/**
 * A part of a Positionsvorlage: text (line breaks included), a field that takes the value of a
 * column (`field`, by the column's name), or the unit of a column as its heading names it (`unit`).
 * A field with `writtenOut` (NE13, „Wert, ausgeschrieben“) takes the value's full word from the
 * column's Legende. Stored as parts, never as a typed notation.
 */
export type TemplatePart = string | { field: string; writtenOut?: true } | { unit: string };

/** A Positionsvorlage: its parts in order. */
export type PositionTemplate = readonly TemplatePart[];

export interface ProductOptions {
  productFields?: readonly ProductField[];
  productPolicy?: ProductPolicy;
}

/** One position the Positionsfächer forms, before its text is written. */
export interface FanGroup {
  /** Stable for the same rows and choices: `<…>` of the proposal key. */
  key: string;
  /**
   * `gruppe`: rows equal in every separating column. `eigene`: one value of an own-position column.
   * `zulage`: the rows of a group with one value of a Zulage column other than its base execution.
   */
  kind: 'gruppe' | 'eigene' | 'zulage';
  /** What makes it this position, by column name, as the first row writes it. */
  values: Readonly<Record<string, string>>;
  /** For `eigene` and `zulage`: the column. */
  column?: string;
  /** For `zulage`: the key of its group, the base position, and the base execution. */
  baseKey?: string;
  baseValue?: string;
  /** Indices into `FanList.rows`. */
  rows: number[];
  quantity: number;
}

/** The positions of a choice without their texts: what the live count and the preview read. */
export interface FanGroups {
  groups: FanGroup[];
  /** Ids of the rows left out because their quantity is missing. */
  leftOut: string[];
  /** The unit of the positions; `''` when the heading names none (then `warnings` says so). */
  unit: string;
  warnings: Warning[];
}

const norm = (value: string | null | undefined) => (value ?? '').trim().toLowerCase();
const text = (value: string | null | undefined) => (value ?? '').trim();
const YES = /^(ja|j|x|yes|true|wahr|✓)$/i;
const NO = /^(nein|n|no|false|falsch|✗|-)$/i;

const pad = (value: number, length: number) => String(value).padStart(length, '0');

/** A sum without the noise of binary fractions: rounded to six decimals, more than any cell writes. */
const withoutNoise = (value: number) => Math.round(value * 1e6) / 1e6;

/** The column of this name, or undefined. */
export function fanColumn(list: FanList, name: string): FanColumn | undefined {
  return list.columns.find((column) => column.name === name);
}

/** The text of a cell of the column `name` in row `index` (`''` when empty or unknown). */
export function fanCell(list: FanList, index: number, name: string): string {
  const column = fanColumn(list, name);
  return column ? text(list.rows[index]?.[column.key]) : '';
}

/** How a row is called: its id column's value, else „Zeile n“. */
export function rowId(list: FanList, index: number): string {
  const id = list.idColumn ? fanCell(list, index, list.idColumn) : '';
  return id === '' ? `Zeile ${index + 1}` : id;
}

/** Columns with this use, in the Liste's order (never reordered by a choice). */
export function columnsWith(list: FanList, choice: FanChoice, use: ColumnUse): FanColumn[] {
  return list.columns.filter((column) => choice.uses[column.name] === use);
}

/** Whether a row has anything at all. Empty rows are no rows. */
function filled(list: FanList, index: number): boolean {
  const row = list.rows[index] ?? {};
  return list.columns.some((column) => text(row[column.key]) !== '');
}

/** The value of an own-position column that makes a position: a yes, or any filled value of a text column. */
function ownValue(column: FanColumn, value: string): boolean {
  if (value === '') return false;
  if (column.type === 'janein') return YES.test(value);
  return !NO.test(value);
}

/**
 * The positions of a choice, without texts: the groups of equal rows (equal in every separating
 * column, ordered by those values), then one position per value of each
 * own-position column. Rows without a quantity are left out and named.
 */
export function fanGroups(list: FanList, choice: FanChoice): FanGroups {
  const warnings: Warning[] = [];
  const absent = Object.keys(choice.uses).filter((name) => fanColumn(list, name) === undefined);
  if (absent.length > 0) {
    warnings.push({
      kind: 'spalteFehlt',
      text: `Gewählt, aber nicht in der Liste „${list.name}“: ${absent.map((name) => `„${name}“`).join(', ')}`,
      hint: 'Diese Wahl wirkt nicht. Im Baustein „Liste“ die Spalte benennen, oder hier neu wählen.',
    });
  }
  const separating = columnsWith(list, choice, 'trennt');
  const quantityColumn = choice.quantityBy === undefined ? undefined : fanColumn(list, choice.quantityBy);

  let unit = choice.unit ?? (choice.quantityBy === undefined ? 'St' : (quantityColumn?.unit ?? null));
  if (choice.quantityBy !== undefined && quantityColumn === undefined) {
    warnings.push({
      kind: 'mengenspalteFehlt',
      text: `Die Mengenspalte „${choice.quantityBy}“ fehlt in der Liste „${list.name}“`,
      hint: 'Keine Position hat eine Menge. Eine andere Mengenspalte wählen, oder Zeilen zählen.',
    });
    return { groups: [], leftOut: [], unit: unit ?? '', warnings };
  }
  if (unit === null) {
    unit = '';
    warnings.push({
      kind: 'einheitFehlt',
      text: `Keine Einheit für „${choice.quantityBy}“`,
      hint: 'Die Überschrift nennt keine Einheit, zum Beispiel „Länge [m]“. Im Baustein „Liste“ die Einheit der Spalte angeben.',
    });
  }

  const leftOut: string[] = [];
  const amounts = new Map<number, number>();
  list.rows.forEach((_, index) => {
    if (!filled(list, index)) return;
    if (quantityColumn === undefined) {
      amounts.set(index, 1);
      return;
    }
    const value = parseDe(fanCell(list, index, quantityColumn.name));
    if (value === null) leftOut.push(rowId(list, index));
    else amounts.set(index, value);
  });
  if (leftOut.length > 0) {
    warnings.push({
      kind: 'mengeFehlt',
      text: `${leftOut.length} Zeile(n) ohne Wert in „${choice.quantityBy}“: ${leftOut.join(', ')}`,
      hint: 'Diese Zeilen stehen in keiner Position. Wert in der Liste ergänzen oder eine andere Mengenspalte wählen.',
    });
  }

  // Without the noise of binary fractions (a sum of areas must not read 2706,4999999999995), every
  // decimal the cells wrote kept (a width of 0,885 m stays 0,885).
  const sum = (rows: readonly number[]) => withoutNoise(rows.reduce((total, index) => total + (amounts.get(index) ?? 0), 0));
  const byKey = new Map<string, number[]>();
  for (const index of amounts.keys()) {
    const key = separating.map((column) => `${column.name}=${norm(list.rows[index]?.[column.key])}`).join('|');
    const rows = byKey.get(key);
    if (rows) rows.push(index);
    else byKey.set(key, [index]);
  }
  // Sorted by their values, numbers by size: the order does not change when the rows of the Liste move.
  const groups: FanGroup[] = [...byKey].sort((a, b) => a[0].localeCompare(b[0], 'de', { numeric: true })).map(([key, rows]) => ({
    key: key === '' ? 'alle' : key,
    kind: 'gruppe',
    values: Object.fromEntries(separating.map((column) => [column.name, fanCell(list, rows[0] as number, column.name)])),
    rows,
    quantity: sum(rows),
  }));

  const withAddOns = addOns(list, choice, groups, sum, warnings);
  groups.splice(0, groups.length, ...withAddOns);

  for (const column of columnsWith(list, choice, 'eigene')) {
    const byValue = new Map<string, number[]>();
    for (const index of amounts.keys()) {
      const value = fanCell(list, index, column.name);
      if (!ownValue(column, value)) continue;
      const rows = byValue.get(norm(value));
      if (rows) rows.push(index);
      else byValue.set(norm(value), [index]);
    }
    for (const [value, rows] of byValue) {
      groups.push({
        key: `eigene:${column.name}=${value}`,
        kind: 'eigene',
        column: column.name,
        values: { [column.name]: fanCell(list, rows[0] as number, column.name) },
        rows,
        quantity: sum(rows),
      });
    }
  }

  const merged = mergedColumns(list, choice, groups);
  if (merged.length > 0) {
    warnings.push({
      kind: 'spalteNichtVerwendet',
      text: `Nicht verwendet und innerhalb einer Position verschieden: ${merged.map((m) => `„${m.name}“ (${m.positions} Position${m.positions === 1 ? '' : 'en'})`).join(', ')}`,
      hint: 'Diese Zeilen stehen zusammen in einer Position, obwohl sich die Werte unterscheiden. „trennt“ wählen, wenn sie eigene Positionen ergeben sollen.',
    });
  }
  return { groups, leftOut, unit, warnings };
}

/**
 * Each group followed by its Zulagen: per Zulage column with a base execution, one Zulage per other
 * value among the group's rows. A Zulage column without base execution forms none and is named; so
 * is a row with an empty cell there (neither base nor another execution: nobody said which).
 */
function addOns(
  list: FanList,
  choice: FanChoice,
  groups: readonly FanGroup[],
  sum: (rows: readonly number[]) => number,
  warnings: Warning[],
): FanGroup[] {
  const columns = columnsWith(list, choice, 'zulage');
  const based = columns.filter((column) => text(choice.base?.[column.name]) !== '');
  const unbased = columns.filter((column) => !based.includes(column));
  if (unbased.length > 0) {
    warnings.push({
      kind: 'zulageOhneGrundausfuehrung',
      text: `Keine Grundausführung gewählt für ${unbased.map((column) => `„${column.name}“`).join(', ')}: keine Zulage gebildet`,
      hint: 'Die Grundausführung ist einer der Werte der Spalte. Zeilen mit einem anderen Wert werden Zulage zur Position ihrer Gruppe.',
    });
  }
  for (const column of based) {
    const base = text(choice.base?.[column.name]);
    const values = new Set(list.rows.map((row) => norm(row[column.key])));
    if (!values.has(norm(base))) {
      warnings.push({
        kind: 'grundausfuehrungFehlt',
        text: `Die Grundausführung „${base}“ kommt in „${column.name}“ nicht vor`,
        hint: 'Jede Zeile mit einem Wert wird Zulage. Eine Grundausführung aus den Werten der Spalte wählen.',
      });
    }
  }
  const empty = new Map<string, string[]>();
  const out: FanGroup[] = [];
  for (const group of groups) {
    out.push(group);
    for (const column of based) {
      const base = text(choice.base?.[column.name]);
      const byValue = new Map<string, number[]>();
      for (const index of group.rows) {
        const value = fanCell(list, index, column.name);
        if (value === '') {
          empty.set(column.name, [...(empty.get(column.name) ?? []), rowId(list, index)]);
          continue;
        }
        if (norm(value) === norm(base)) continue;
        const rows = byValue.get(norm(value));
        if (rows) rows.push(index);
        else byValue.set(norm(value), [index]);
      }
      for (const [value, rows] of [...byValue].sort((a, b) => a[0].localeCompare(b[0], 'de', { numeric: true }))) {
        out.push({
          key: `${group.key}|zulage:${column.name}=${value}`,
          kind: 'zulage',
          column: column.name,
          values: { [column.name]: fanCell(list, rows[0] as number, column.name) },
          baseKey: group.key,
          baseValue: base,
          rows,
          quantity: sum(rows),
        });
      }
    }
  }
  for (const [name, ids] of empty) {
    warnings.push({
      kind: 'zulageWertFehlt',
      text: `${ids.length} Zeile(n) ohne Wert in „${name}“: weder Grundausführung noch Zulage (${ids.join(', ')})`,
      hint: 'Diese Zeilen stehen in ihrer Position, aber in keiner Zulage. Wert in der Liste ergänzen.',
    });
  }
  return out;
}

/**
 * Unused columns whose values differ inside a group, with the number of such groups. A column whose
 * filled values are all different is an identifier and not named; neither is the quantity column.
 */
function mergedColumns(list: FanList, choice: FanChoice, groups: readonly FanGroup[]): { name: string; positions: number }[] {
  const out: { name: string; positions: number }[] = [];
  const used = (name: string) => choice.uses[name] !== undefined || name === choice.quantityBy || name === list.idColumn;
  for (const column of list.columns) {
    if (used(column.name)) continue;
    const values = list.rows.map((row) => norm(row[column.key])).filter((value) => value !== '');
    if (values.length > 0 && new Set(values).size === values.length) continue;
    const positions = groups.filter(
      (group) => group.kind === 'gruppe' && new Set(group.rows.map((index) => norm(list.rows[index]?.[column.key]))).size > 1,
    ).length;
    if (positions > 0) out.push({ name: column.name, positions });
  }
  return out;
}

/** The live count of a choice: positions, rows that went into them, rows left out. Builds no text. */
export function fanCount(
  list: FanList,
  choice: FanChoice,
): { positions: number; addOns: number; rows: number; leftOut: number } {
  const { groups, leftOut } = fanGroups(list, choice);
  const rows = new Set(groups.filter((group) => group.kind === 'gruppe').flatMap((group) => group.rows));
  const addOnCount = groups.filter((group) => group.kind === 'zulage').length;
  return { positions: groups.length - addOnCount, addOns: addOnCount, rows: rows.size, leftOut: leftOut.length };
}

/* ---------- values into text ---------- */

/** A cell as it may stand in a text: a product name only as the product policy allows. */
function shown(column: FanColumn, value: string, options: ProductOptions | undefined): string | null {
  if (value === '') return null;
  const product =
    fieldFor(options?.productFields ?? [], column.name) ??
    (looksLikeProduct(column.name) ? productField(column.name) : undefined);
  if (!product) return value;
  return productText(product, value, options?.productPolicy ?? defaultProductPolicy())?.text ?? null;
}

/** A value with the unit of its number column: „1,01 m“. */
function withUnit(column: FanColumn, value: string): string {
  return column.type === 'zahl' && column.unit ? `${value} ${column.unit}` : value;
}

/**
 * How a value names a position: „1,01 m“ (with the column's name: „Breite 1,01 m“), „Türschließer“,
 * „ohne Türschließer“; an empty cell „ohne Breite“.
 */
function namePart(
  column: FanColumn,
  value: string,
  options: ProductOptions | undefined,
  named: boolean,
  spelled?: string,
): string {
  const written = shown(column, spelled ?? value, options);
  if (written === null) return `ohne ${column.name}`;
  if (column.type === 'janein') return YES.test(value) ? column.name : NO.test(value) ? `ohne ${column.name}` : `${column.name} ${written}`;
  return named ? `${column.name} ${withUnit(column, written)}` : withUnit(column, written);
}

/* ---------- the Positionsvorlage ---------- */

/** Why a field of the Vorlage gave no value for a position. */
export type FieldGap =
  /** The rows of the position have different values: `values` with their counts. */
  | { field: string; why: 'uneinheitlich'; values: { value: string; count: number }[] }
  /** Every row of the position is empty there. */
  | { field: string; why: 'leer' }
  /** The Liste has no column of that name. */
  | { field: string; why: 'spalteFehlt' }
  /** A product name that the product policy keeps out, with no criteria in its place. */
  | { field: string; why: 'produkt' };

/**
 * One part of a Vorlage as written for a position: text, or a field with its value (`null`: none).
 * `unknown`: a field written out whose value the Legende does not know, written as it stands.
 */
export type RenderedPart = { text: string } | { field: string; value: string | null; unknown?: true };

/** A value of a column the Legende does not know, written as it stands (NE13). */
export interface UnknownValue {
  field: string;
  value: string;
}

export interface RenderedTemplate {
  /** The text: lines with a field without value left out, line breaks kept. */
  text: string;
  /** Every part as written, a field without value marked (`value: null`): what a preview shows. */
  parts: RenderedPart[];
  /** The fields that gave no value, once each, with why. */
  gaps: FieldGap[];
  /** The lines left out, as the Vorlage writes them, with the fields in them that had no value. */
  dropped: { line: string; fields: string[] }[];
  /** NE13: the values of fields written out that the Legende does not know, once each. */
  unknown: UnknownValue[];
}

/** Whether a part is a field (`field`) or a unit (`unit`). */
export function isFieldPart(part: TemplatePart): part is { field: string; writtenOut?: true } {
  return typeof part === 'object' && 'field' in part;
}

/** The columns a Vorlage writes out by their Legende (NE13), once each in order. */
export function writtenOutColumns(template: PositionTemplate | undefined): string[] {
  const out: string[] = [];
  for (const part of template ?? []) if (isFieldPart(part) && part.writtenOut && !out.includes(part.field)) out.push(part.field);
  return out;
}

/**
 * A value of a column written out by its Legende: the full word, or the value as it stands with
 * `unknown` when the legend does not know it (also when the column has none). Never a guess.
 */
export function spelledOut(column: FanColumn, value: string): { text: string; unknown: boolean } {
  const answer = legendAnswer(column.legend, value);
  if (answer.kind === 'bekannt') return { text: answer.word, unknown: false };
  return { text: value, unknown: answer.kind === 'unbekannt' };
}

/** The names of the columns a Vorlage uses, fields and units, once each in order. */
export function templateColumns(template: PositionTemplate): string[] {
  const out: string[] = [];
  for (const part of template) {
    if (typeof part === 'string') continue;
    const name = 'field' in part ? part.field : part.unit;
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

/**
 * A Vorlage as one line of text for messages: a field as „[Breite]“, a field written out as „[Belag,
 * ausgeschrieben]“, a unit as „[Einheit Breite]“.
 */
export function templateText(template: PositionTemplate): string {
  return template
    .map((part) =>
      typeof part === 'string'
        ? part
        : 'field' in part
          ? part.writtenOut
            ? `[${part.field}, ausgeschrieben]`
            : `[${part.field}]`
          : `[Einheit ${part.unit}]`,
    )
    .join('');
}

/**
 * The Vorlage written for a set of rows. A field takes the value the rows share (a number with its
 * unit only where the Vorlage puts the unit); one that differs, is empty, names no column or is a
 * product name kept out has no value, and its whole line is left out and named.
 */
export function renderTemplate(
  list: FanList,
  rows: readonly number[],
  template: PositionTemplate,
  options?: ProductOptions,
): RenderedTemplate {
  const gaps: FieldGap[] = [];
  const gap = (g: FieldGap) => {
    if (!gaps.some((x) => x.field === g.field)) gaps.push(g);
  };
  const unknown: UnknownValue[] = [];
  const parts: RenderedPart[] = template.map((part) => {
    if (typeof part === 'string') return { text: part };
    if ('unit' in part) {
      const column = fanColumn(list, part.unit);
      if (!column) gap({ field: part.unit, why: 'spalteFehlt' });
      return { field: part.unit, value: column?.unit ?? null };
    }
    const column = fanColumn(list, part.field);
    if (!column) {
      gap({ field: part.field, why: 'spalteFehlt' });
      return { field: part.field, value: null };
    }
    const shared = sharedValue(list, rows, part.field);
    if (shared.value === null) {
      const filled = shared.values.filter((v) => v.value !== '');
      gap(filled.length === 0 ? { field: part.field, why: 'leer' } : { field: part.field, why: 'uneinheitlich', values: shared.values });
      return { field: part.field, value: null };
    }
    // NE13: written out by the column's Legende; a value it does not know stays as it stands, said.
    const spelled = part.writtenOut ? spelledOut(column, shared.value) : { text: shared.value, unknown: false };
    const written = shown(column, spelled.text, options);
    if (written === null) gap({ field: part.field, why: 'produkt' });
    if (written !== null && spelled.unknown) {
      if (!unknown.some((u) => u.field === part.field && legendKey(u.value) === legendKey(shared.value)))
        unknown.push({ field: part.field, value: shared.value });
      return { field: part.field, value: written, unknown: true as const };
    }
    return { field: part.field, value: written };
  });

  // Line by line: a line with a field without value says nothing true, so it goes whole.
  const lines: { text: string; source: string; empty: string[] }[] = [{ text: '', source: '', empty: [] }];
  for (const [i, part] of parts.entries()) {
    const piece = 'text' in part ? part.text : (part.value ?? '');
    const source = typeof template[i] === 'string' ? (template[i] as string) : templateText([template[i] as TemplatePart]);
    const split = piece.split('\n');
    const sourceSplit = source.split('\n');
    split.forEach((chunk, k) => {
      if (k > 0) lines.push({ text: '', source: '', empty: [] });
      const line = lines[lines.length - 1] as { text: string; source: string; empty: string[] };
      line.text += chunk;
      line.source += 'text' in part ? (sourceSplit[k] ?? '') : source;
      if (!('text' in part) && part.value === null && !line.empty.includes(part.field)) line.empty.push(part.field);
    });
  }
  const kept = lines.filter((line) => line.empty.length === 0);
  return {
    text: kept
      .map((line) => line.text.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .trim(),
    parts,
    gaps,
    dropped: lines.filter((line) => line.empty.length > 0).map((line) => ({ line: line.source.trim(), fields: line.empty })),
    unknown,
  };
}

/** A gap as a German sentence for a warning. */
function gapText(gap: FieldGap): string {
  if (gap.why === 'uneinheitlich') return `„${gap.field}“ nicht einheitlich (${gap.values.map((v) => `${v.value === '' ? 'leer' : v.value} ${v.count}×`).join(', ')})`;
  if (gap.why === 'leer') return `„${gap.field}“ leer`;
  if (gap.why === 'produkt') return `„${gap.field}“ ist ein Produktname ohne Beschreibung`;
  return `„${gap.field}“ fehlt in der Liste`;
}

/** What a Zulage is for: „Oberfläche Furnier statt HPL“, „Türschließer“, „ohne Türschließer“. */
function addOnName(column: FanColumn, value: string, base: string, options: ProductOptions | undefined): string {
  if (column.type === 'janein' && (YES.test(value) || NO.test(value))) return namePart(column, value, options, true);
  const written = shown(column, value, options) ?? value;
  const instead = shown(column, base, options) ?? base;
  return `${column.name} ${withUnit(column, written)} statt ${withUnit(column, instead)}`;
}

/** The long text of a Zulage, literal: „Türschließer: ja statt nein.“ */
function addOnLine(column: FanColumn, value: string, base: string, options: ProductOptions | undefined): string {
  const written = shown(column, value, options) ?? value;
  const instead = shown(column, base, options) ?? base;
  return `${column.name}: ${withUnit(column, written)} statt ${withUnit(column, instead)}.`;
}

/**
 * The value of a column for a set of rows: the one value they share, or `null` with the values
 * they have when it is not the same in every row (or empty in one).
 */
export function sharedValue(
  list: FanList,
  rows: readonly number[],
  name: string,
): { value: string } | { value: null; values: { value: string; count: number }[] } {
  const counts = new Map<string, { value: string; count: number }>();
  for (const index of rows) {
    const value = fanCell(list, index, name);
    const known = counts.get(norm(value));
    if (known) known.count += 1;
    else counts.set(norm(value), { value, count: 1 });
  }
  const values = [...counts.values()];
  if (values.length === 1 && (values[0] as { value: string }).value !== '') return { value: (values[0] as { value: string }).value };
  return { value: null, values };
}

/* ---------- positions ---------- */

export interface FanOptions extends ProductOptions {
  /** Prefix of every proposal key; one block's keys must not meet another's. Default `list2lv`. */
  keyPrefix?: string;
}

export interface FanResult {
  titles: { key: string; name: string }[];
  proposals: PositionProposal[];
  warnings: Warning[];
}

/**
 * The positions of a choice: one title (the choice's or the Liste's subject), the groups ordered by
 * their values, then the own positions. Short text: the values that separate the position, a number
 * with its column's name and unit („Innentür, Breite 0,885 m“);
 * long text: one line per separating and text column. A text column whose value differs inside the
 * position has nothing to say there: its line is left out and reported.
 */
export function fanPositions(list: FanList, choice: FanChoice, options: FanOptions = {}): FanResult {
  const { groups, unit, warnings } = fanGroups(list, choice);
  const titleKey = '01';
  const titleName = choice.title?.trim() || list.subject;
  if (groups.length === 0) return { titles: [], proposals: [], warnings };

  const prefix = options.keyPrefix ?? 'list2lv';
  const separating = columnsWith(list, choice, 'trennt');
  const textual = columnsWith(list, choice, 'text');
  const differing = new Map<string, number>();
  // NE13: the columns the Vorlage writes out, and per column and value the rows written as they stand.
  const spelledColumns = new Set(choice.template === undefined ? [] : writtenOutColumns(choice.template));
  const unknownRows = new Map<string, { field: string; value: string; rows: Set<number> }>();
  const noteUnknown = (field: string, value: string, rows: readonly number[]) => {
    const key = `${field}|${legendKey(value)}`;
    const known = unknownRows.get(key) ?? { field, value, rows: new Set<number>() };
    for (const row of rows) known.rows.add(row);
    unknownRows.set(key, known);
  };
  // Fields of the Vorlage without value: per field and reason, in how many positions, which lines.
  const gaps = new Map<string, { gap: FieldGap; positions: number; lines: Set<string> }>();
  const products = new Set<string>();
  const what = separating.length === 0 ? '' : ` mit gleichem ${separating.map((column) => column.name).join(', ')}`;
  const amount =
    choice.quantityBy === undefined
      ? `Stückzahl = Anzahl der ${list.subject}`
      : `Menge = Summe „${choice.quantityBy}“ der ${list.subject}`;

  const keyOf = (group: string) => `${prefix}:${titleKey}:${group}`;
  const proposals = groups.map((group, index): PositionProposal => {
    const column = group.column === undefined ? undefined : fanColumn(list, group.column);
    const value = column ? (group.values[column.name] ?? '') : '';
    const shortText =
      group.kind === 'zulage' && column
        ? `Zulage ${addOnName(column, value, group.baseValue ?? '', options)}`
        : group.kind === 'eigene' && column
          ? namePart(column, value, options, true)
          : separating.length === 0
            ? list.subject
            : separating
                .map((c) => {
                  const value = group.values[c.name] ?? '';
                  if (!spelledColumns.has(c.name) || value === '') return namePart(c, value, options, c.type === 'zahl');
                  // Written out where the Vorlage writes it out (NE13); unknown: as it stands, reported.
                  const spelled = spelledOut(c, value);
                  if (spelled.unknown) noteUnknown(c.name, value, group.rows);
                  return namePart(c, value, options, c.type === 'zahl', spelled.text);
                })
                .join(', ');
    const lines: string[] = group.kind === 'zulage' && column ? [addOnLine(column, value, group.baseValue ?? '', options)] : [];
    if (group.kind === 'gruppe' && choice.template !== undefined) {
      const rendered = renderTemplate(list, group.rows, choice.template, options);
      lines.push(rendered.text);
      for (const u of rendered.unknown) noteUnknown(u.field, u.value, group.rows);
      for (const g of rendered.gaps) {
        const key = `${g.field}|${g.why}`;
        const known = gaps.get(key) ?? { gap: g, positions: 0, lines: new Set<string>() };
        known.positions += 1;
        for (const dropped of rendered.dropped) if (dropped.fields.includes(g.field)) known.lines.add(dropped.line);
        gaps.set(key, known);
      }
    }
    for (const c of group.kind === 'gruppe' && choice.template === undefined ? [...separating, ...textual] : []) {
      const shared = sharedValue(list, group.rows, c.name);
      if (shared.value === null) {
        // Empty in every row is nothing to say; different values are reported.
        if (shared.values.some((v) => v.value !== '')) differing.set(c.name, (differing.get(c.name) ?? 0) + 1);
        continue;
      }
      const written = shown(c, shared.value, options);
      if (written !== null) lines.push(`${c.name}: ${withUnit(c, written)}.`);
      else products.add(c.name);
    }
    const formula =
      group.kind === 'eigene'
        ? `${amount} mit „${group.column}“ = ${value}`
        : group.kind === 'zulage'
          ? `${amount}${what} und „${group.column}“ = ${value} (Grundausführung: ${group.baseValue})`
          : `${amount}${what}`;
    return {
      key: keyOf(group.key),
      titleKey,
      titleName,
      positionNumber: pad((index + 1) * 10, 4),
      unit,
      shortText,
      longText: lines.join('\n'),
      quantity: group.quantity,
      unitPrice: null,
      contributions: group.rows.map((row) => {
        const share = choice.quantityBy === undefined ? 1 : (parseDe(fanCell(list, row, choice.quantityBy)) ?? 0);
        return {
          subjectKind: 'einbau' as const,
          roomId: rowId(list, row),
          roomName: rowId(list, row),
          storey: '',
          floorArea: null,
          perimeter: null,
          height: null,
          effectiveHeight: null,
          base: share,
          deduction: 0,
          quantity: share,
        };
      }),
      skipped: [],
      formula,
      ...(group.kind === 'zulage' && group.baseKey !== undefined
        ? { positionsart: 'zulage' as const, addOnTo: keyOf(group.baseKey) }
        : {}),
    };
  });

  for (const { gap, positions, lines } of gaps.values()) {
    warnings.push({
      kind: gap.why === 'uneinheitlich' ? 'textUneinheitlich' : 'feldOhneWert',
      text: `Positionsvorlage: ${gapText(gap)} in ${positions} Position(en); dort nicht im Text: ${[...lines].map((line) => `„${line}“`).join(', ')}`,
      hint:
        gap.why === 'uneinheitlich'
          ? `„${gap.field}“ auf „trennt“ stellen, dann bekommt jede Ausführung ihre eigene Position.`
          : gap.why === 'spalteFehlt'
            ? 'Das Feld nennt eine Spalte, die die Liste nicht hat: in der Vorlage ersetzen oder im Baustein „Liste“ die Spalte benennen.'
            : 'Eine Zeile, deren Feld keinen Wert hat, steht nicht im Text.',
    });
  }
  // NE13: per value the Legende does not know: which column, which value, how many rows.
  for (const { field, value, rows } of unknownRows.values()) {
    warnings.push({
      kind: 'legendeUnbekannt',
      text: `„${field}“: „${value}“ steht nicht in der Legende (${rows.size} Zeile${rows.size === 1 ? '' : 'n'}); im Text steht „${value}“`,
      hint: 'Nichts wird geraten. Im Baustein „Liste“ in der Legende der Spalte das ganze Wort eintragen.',
    });
  }
  if (products.size > 0) {
    warnings.push({
      kind: 'produktOhneKriterien',
      text: `${products.size} Produktspalte(n) ohne Beschreibung: ${[...products].join(', ')}`,
      hint: 'Der Produktname wird nicht ausgeschrieben, und es stehen keine neutralen Kriterien an seiner Stelle. Kriterien eintragen, oder das Fabrikat bewusst mit ausschreiben.',
    });
  }
  for (const [name, count] of differing) {
    warnings.push({
      kind: 'textUneinheitlich',
      text: `„${name}“ ist in ${count} Position(en) nicht einheitlich und steht dort nicht im Text`,
      hint: `„${name}“ auf „trennt“ stellen, dann bekommt jede Ausführung ihre eigene Position.`,
    });
  }
  return { titles: [{ key: titleKey, name: titleName }], proposals, warnings };
}
