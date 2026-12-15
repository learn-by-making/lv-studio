import { germanNumber } from '../quantities/count.js';
import { evaluateFormula, type FormulaNode, formulaNumber, formulaWords, nameInFormula, parseFormula, renameInFormula } from './formula.js';
import type { MarkingState } from './history.js';
import type { ColumnValue, Markup, MarkupRow } from './markup.js';

/**
 * The planner's own columns of the window „Markierungen“ (PW4): Text, Zahl, Auswahl (a fixed list of
 * options the planner defines) and Formel. The definitions are part of the marking state
 * (`MarkingState.columns`), so undo covers them and the marking file carries them once; each marking holds
 * its values by column id (`Markup.werte`). Removing a column removes its values.
 *
 * A **formula column** calculates per marking from the inputs `Wert` (the quantity that counts in the row),
 * `Anzahl`, `Höhe` (of a line or an area alike), the planner's number columns and other formula columns, referenced by name
 * (`formula.ts`: bare as one word, else in square brackets). A formula with a missing input has no value,
 * and the reason names the input; a wrong formula (it does not read, an unknown name, a text or choice
 * column, its own column, a circle through formula columns) has no value in any row, with the reason. A
 * formula column's unit is the text the planner typed; the tool cannot derive it.
 */

export type ColumnKind = 'text' | 'zahl' | 'auswahl' | 'formel';
export const COLUMN_KINDS: readonly ColumnKind[] = ['text', 'zahl', 'auswahl', 'formel'];
export const COLUMN_KIND_WORD: Record<ColumnKind, string> = { text: 'Text', zahl: 'Zahl', auswahl: 'Auswahl', formel: 'Formel' };

export interface MarkupColumn {
  id: string;
  /** The planner's name; unique (case ignored), never one of `FORMULA_INPUTS`, no square bracket. */
  name: string;
  art: ColumnKind;
  /** Auswahl only: the options, in the planner's order. */
  optionen?: string[];
  /** Formel only: the formula as typed. */
  formel?: string;
  /** Zahl and Formel: the unit as the planner typed it („m²“); empty or missing = none. */
  einheit?: string;
}

/** The inputs every formula knows, besides the columns, as the planner writes them. */
export const FORMULA_INPUTS = ['Wert', 'Anzahl', 'Höhe'] as const;
type Input = 'wert' | 'anzahl' | 'hoehe';

const fold = (name: string): string => name.trim().toLocaleLowerCase('de-DE');

/** Which input a name stands for (`Hoehe` is read as `Höhe`), or `null`. */
function inputOf(name: string): Input | null {
  const n = fold(name);
  if (n === 'wert') return 'wert';
  if (n === 'anzahl') return 'anzahl';
  if (n === 'höhe' || n === 'hoehe') return 'hoehe';
  return null;
}

/** The column a name stands for (case ignored), or `undefined`. */
export const columnNamed = (columns: readonly MarkupColumn[], name: string): MarkupColumn | undefined => columns.find((c) => fold(c.name) === fold(name));

/** Why `name` cannot name a column (`id`: the column being renamed), or `null` when it can. */
export function columnNameProblem(columns: readonly MarkupColumn[], name: string, id?: string): string | null {
  const n = name.trim();
  if (n === '') return 'Eine Spalte braucht einen Namen.';
  if (/[[\]]/.test(n)) return 'Ein Spaltenname hat keine eckige Klammer; sie steht in Formeln um Namen mit Leerzeichen.';
  if (inputOf(n)) return `„${n}“ ist schon eine Größe jeder Formel (${FORMULA_INPUTS.join(', ')}); bitte einen anderen Namen.`;
  if (columns.some((c) => c.id !== id && fold(c.name) === fold(n))) return `Eine Spalte „${n}“ gibt es schon.`;
  return null;
}

/** The first free name „<base> 1“, „<base> 2“, … */
export function freeColumnName(columns: readonly MarkupColumn[], base: string): string {
  for (let i = 1; ; i += 1) {
    const name = `${base} ${i}`;
    if (!columnNameProblem(columns, name)) return name;
  }
}

/* ---------- the columns in the state ---------- */

const columnsOf = (s: MarkingState): readonly MarkupColumn[] => s.columns ?? [];

/** The state with `columns` in place of its columns (none: no field). */
function withColumns(s: MarkingState, columns: readonly MarkupColumn[]): MarkingState {
  if (columns.length > 0) return { ...s, columns };
  const { columns: _, ...rest } = s;
  return rest;
}

/** The state with a new column at the end; a name that cannot be is not taken (the state stays). */
export function addColumn(s: MarkingState, column: MarkupColumn): MarkingState {
  const columns = columnsOf(s);
  if (columns.some((c) => c.id === column.id) || columnNameProblem(columns, column.name)) return s;
  return withColumns(s, [...columns, { ...column, name: column.name.trim() }]);
}

/**
 * The state with column `id` named `name`; the formulas that named it name it so too. A name that cannot
 * be (empty, taken, an input's, with a bracket) changes nothing: the caller says why (`columnNameProblem`).
 */
export function renameColumn(s: MarkingState, id: string, name: string): MarkingState {
  const columns = columnsOf(s);
  const column = columns.find((c) => c.id === id);
  const to = name.trim();
  if (!column || column.name === to || columnNameProblem(columns, to, id)) return s;
  const from = fold(column.name);
  return withColumns(
    s,
    columns.map((c) => {
      const named = c.id === id ? { ...c, name: to } : c;
      return named.formel === undefined ? named : { ...named, formel: renameInFormula(named.formel, (n) => (fold(n) === from ? to : null)) };
    }),
  );
}

/** The state with column `id`'s options, formula or unit changed (only what its kind has). */
export function changeColumn(s: MarkingState, id: string, change: Pick<MarkupColumn, 'optionen' | 'formel' | 'einheit'>): MarkingState {
  const columns = columnsOf(s);
  const column = columns.find((c) => c.id === id);
  if (!column) return s;
  let next: MarkupColumn = column;
  if (change.optionen !== undefined && column.art === 'auswahl') next = { ...next, optionen: change.optionen };
  if (change.formel !== undefined && column.art === 'formel') next = { ...next, formel: change.formel };
  if (change.einheit !== undefined && (column.art === 'zahl' || column.art === 'formel')) {
    if (change.einheit.trim() !== '') next = { ...next, einheit: change.einheit };
    else if (next.einheit !== undefined) {
      const { einheit: _, ...rest } = next;
      next = rest;
    }
  }
  if (next === column) return s;
  return withColumns(
    s,
    columns.map((c) => (c.id === id ? next : c)),
  );
}

/** The state with column `id` moved one place left (`-1`) or right (`1`); at the end it stays. */
export function moveColumn(s: MarkingState, id: string, by: -1 | 1): MarkingState {
  const columns = [...columnsOf(s)];
  const i = columns.findIndex((c) => c.id === id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= columns.length) return s;
  [columns[i], columns[j]] = [columns[j] as MarkupColumn, columns[i] as MarkupColumn];
  return withColumns(s, columns);
}

/** The state without column `id` and without its values in every marking (a formula that named it then has no value, with the reason). */
export function removeColumn(s: MarkingState, id: string): MarkingState {
  const columns = columnsOf(s);
  if (!columns.some((c) => c.id === id)) return s;
  return { ...withColumns(s, columns.filter((c) => c.id !== id)), markups: s.markups.map((m) => withValue(m, id, null)) };
}

/** The marking with its value of column `id` set, or taken away (`null`; an empty text is none either). */
export function withValue(m: Markup, id: string, value: ColumnValue | null): Markup {
  const now = m.werte?.[id];
  if (value === null || value === '') {
    if (now === undefined) return m;
    const { [id]: _, ...rest } = m.werte ?? {};
    if (Object.keys(rest).length > 0) return { ...m, werte: rest };
    const { werte: __, ...without } = m;
    return without;
  }
  return now === value ? m : { ...m, werte: { ...m.werte, [id]: value } };
}

/* ---------- checking the formulas ---------- */

interface Checked {
  node: FormulaNode | null;
  problem: string | null;
}

/**
 * What is wrong with each formula column by itself, before any row (column id → German reason): it does
 * not read, names something unknown, a text or choice column, its own column, or a circle through other
 * formula columns. A formula column missing from the map is right.
 */
export function formulaProblems(columns: readonly MarkupColumn[]): ReadonlyMap<string, string> {
  return new Map([...checkAll(columns)].filter(([, c]) => c.problem !== null).map(([id, c]) => [id, c.problem as string]));
}

function checkAll(columns: readonly MarkupColumn[]): Map<string, Checked> {
  const out = new Map<string, Checked>();
  const refs = new Map<string, string[]>();
  for (const c of columns) {
    if (c.art !== 'formel') continue;
    const parsed = parseFormula(c.formel ?? '');
    if (!parsed.ok) {
      out.set(c.id, { node: null, problem: parsed.reason });
      continue;
    }
    let problem: string | null = null;
    const formulas: string[] = [];
    for (const { name, at } of parsed.names) {
      if (inputOf(name)) continue;
      const other = columnNamed(columns, name);
      if (!other) problem ??= `Unbekannter Name „${name}“ an Stelle ${at}: keine Spalte und keine der Größen ${FORMULA_INPUTS.join(', ')}.`;
      else if (other.id === c.id) problem ??= `Die Formel nennt an Stelle ${at} ihre eigene Spalte „${c.name}“.`;
      else if (other.art === 'text' || other.art === 'auswahl')
        problem ??= `„${other.name}“ an Stelle ${at} ist eine ${COLUMN_KIND_WORD[other.art]}spalte; eine Formel rechnet nur mit Zahlen und Formeln.`;
      else if (other.art === 'formel') formulas.push(other.id);
    }
    out.set(c.id, { node: parsed.node, problem });
    refs.set(c.id, formulas);
  }
  // a circle through formula columns: each column on it is wrong, and says the circle
  const name = (id: string) => columns.find((c) => c.id === id)?.name ?? id;
  const state = new Map<string, 'on' | 'done'>();
  const path: string[] = [];
  const visit = (id: string): void => {
    state.set(id, 'on');
    path.push(id);
    for (const next of refs.get(id) ?? []) {
      if (state.get(next) === 'on') {
        const circle = path.slice(path.indexOf(next));
        const words = [...circle, next].map((x) => `„${name(x)}“`).join(' → ');
        for (const x of circle) {
          const c = out.get(x) as Checked;
          if (c.problem === null) out.set(x, { ...c, problem: `Die Formelspalten nennen sich im Kreis: ${words}.` });
        }
      } else if (!state.has(next)) visit(next);
    }
    path.pop();
    state.set(id, 'done');
  };
  for (const id of refs.keys()) if (!state.has(id)) visit(id);
  return out;
}

/* ---------- the cells of a row ---------- */

/** One column's cell of a row: its value, its unit, its formula in words and, without a value, why. */
export interface ColumnCell {
  id: string;
  art: ColumnKind;
  /** A text or option, a number, or `null` when none is given or a formula has none. */
  wert: ColumnValue | null;
  einheit: string;
  /** Formel: „Wert × (1 + Verschnitt) = 24,6 × (1 + 0,05) = 25,83 m²“; else empty. */
  formel: string;
  /** Formel without a value: why (a missing input by name, or what is wrong with the formula); else `null`. */
  grund: string | null;
  /** Auswahl: the value is not among the options (any more). */
  fremd?: boolean;
}

/** The cells of one row, column by column. */
export function columnCells(row: MarkupRow, columns: readonly MarkupColumn[]): ColumnCell[] {
  return cellsWith(row, columns, checkAll(columns));
}

/** The cells of many rows, the formulas read once. */
export function columnTable(rows: readonly MarkupRow[], columns: readonly MarkupColumn[]): ColumnCell[][] {
  const checked = checkAll(columns);
  return rows.map((r) => cellsWith(r, columns, checked));
}

function cellsWith(row: MarkupRow, columns: readonly MarkupColumn[], checked: ReadonlyMap<string, Checked>): ColumnCell[] {
  const done = new Map<string, ColumnCell>();
  const formulaCell = (c: MarkupColumn): ColumnCell => {
    const known = done.get(c.id);
    if (known) return known;
    const einheit = c.einheit?.trim() ?? '';
    const check = checked.get(c.id);
    const cell = (wert: number | null, formel: string, grund: string | null): ColumnCell => {
      const out = { id: c.id, art: c.art, wert, einheit, formel, grund };
      done.set(c.id, out);
      return out;
    };
    if (!check?.node || check.problem) return cell(null, '', check?.problem ?? 'Die Formel ist leer.');
    const node = check.node;
    // every input first: each one missing is named, never taken as 0
    const values = new Map<string, number>();
    const missing: string[] = [];
    const names = new Set<string>();
    const collect = (n: FormulaNode): void => {
      if (n.kind === 'name') names.add(n.name);
      else if (n.kind === 'negate') collect(n.operand);
      else if (n.kind === 'brackets') collect(n.inner);
      else if (n.kind === 'operation') {
        collect(n.left);
        collect(n.right);
      }
    };
    collect(node);
    for (const name of names) {
      const v = inputValue(row, columns, name, formulaCell);
      if (v.value === null) missing.push(v.missing);
      else values.set(fold(name), v.value);
    }
    if (missing.length > 0) return cell(null, '', `Es fehlt: ${[...new Set(missing)].join('; ')}. Ohne diese Eingänge kein Wert.`);
    const value = (name: string) => values.get(fold(name)) as number;
    const result = evaluateFormula(node, value);
    if (!result.ok) return cell(null, '', result.reason);
    const words = `${formulaWords(node)} = ${formulaWords(node, (n) => formulaNumber(value(n)))} = ${formulaNumber(result.value)}${einheit ? ` ${einheit}` : ''}`;
    return cell(result.value, words, null);
  };
  return columns.map((c) => {
    if (c.art === 'formel') return formulaCell(c);
    const v = row.werte[c.id];
    const value = v === undefined ? null : v;
    const base: ColumnCell = { id: c.id, art: c.art, wert: value, einheit: c.art === 'zahl' ? (c.einheit?.trim() ?? '') : '', formel: '', grund: null };
    return c.art === 'auswahl' && typeof value === 'string' && !(c.optionen ?? []).includes(value) ? { ...base, fremd: true } : base;
  });
}

/** The number a formula's name stands for in a row, or what is missing (in words). */
function inputValue(
  row: MarkupRow,
  columns: readonly MarkupColumn[],
  name: string,
  formulaCell: (c: MarkupColumn) => ColumnCell,
): { value: number; missing: '' } | { value: null; missing: string } {
  const input = inputOf(name);
  const none = (missing: string) => ({ value: null, missing }) as const;
  const some = (value: number) => ({ value, missing: '' }) as const;
  if (input === 'wert') return row.wert === null ? none(row.grund ? `Wert (${row.grund.replace(/\.$/, '')})` : 'Wert') : some(row.wert);
  if (input === 'anzahl') return some(row.anzahl);
  if (input === 'hoehe') return row.hoehe === null ? none('Höhe') : some(row.hoehe);
  const c = columnNamed(columns, name) as MarkupColumn;
  if (c.art === 'formel') {
    const cell = formulaCell(c);
    return typeof cell.wert === 'number' ? some(cell.wert) : none(`„${c.name}“ (${(cell.grund ?? 'ohne Wert').replace(/\.$/, '')})`);
  }
  const v = row.werte[c.id];
  return typeof v === 'number' ? some(v) : none(`„${c.name}“`);
}

/** A cell's value in words with its unit („0,05“, „25,83 m²“, „Linoleum“); `null` when it has none. */
export function cellText(cell: Pick<ColumnCell, 'wert' | 'einheit' | 'art'>): string | null {
  if (cell.wert === null) return null;
  if (typeof cell.wert === 'string') return cell.wert;
  const n = cell.art === 'formel' ? germanNumber(cell.wert, 2) : formulaNumber(cell.wert);
  return cell.einheit ? `${n} ${cell.einheit}` : n;
}

/** The names a formula of column `id` can use now, as it writes them: the inputs, then the number and formula columns. */
export function formulaNames(columns: readonly MarkupColumn[], id?: string): string[] {
  return [...FORMULA_INPUTS, ...columns.filter((c) => c.id !== id && (c.art === 'zahl' || c.art === 'formel')).map((c) => nameInFormula(c.name))];
}
