import { eur, fmt, parseDe } from '@lv-studio/lv-model';
import { type LogDetails, reasonText } from './log.js';

/**
 * The typing mode: values typed down one column, Menge or EP, with
 * one „Grund / Quelle“ for the whole mode instead of one per value. It may stay empty (the
 * source can be given once at a higher level); the log then says „ohne Angabe“.
 *
 * This file holds only what is pure about it: reading what was typed, the reason rule and the
 * sentences for the log. It writes nothing. Every value typed in the mode goes through the one
 * manual-value path that exists already (`setOverride` for the quantity, `setPrice` for the unit
 * price), so it keeps its original, the mode's reason and its own moment exactly as a single
 * manual value does. The mode changes how fast a value is typed, not what is recorded.
 *
 * The log is not a place the mode may edit: it adds one line when the mode starts, the single
 * values add their usual lines, and the end adds one line with the count and the values as
 * details. Nothing in the project format is new.
 */

/** The column the mode types down. */
export type TypingColumn = 'menge' | 'ep';

/** Which rows the mode visits: all that take a value, or only those whose value is missing. */
export type TypingScope = 'alle' | 'fehlt';

export const TYPING_COLUMN_WORD: Readonly<Record<TypingColumn, string>> = {
  menge: 'Menge',
  ep: 'EP',
};

export const TYPING_SCOPE_WORD: Readonly<Record<TypingScope, string>> = {
  alle: 'alle Positionen',
  fehlt: 'nur Positionen, deren Wert fehlt',
};

/** What one Enter in the mode brought. */
export type TypedInput =
  | { kind: 'empty' }
  | { kind: 'number'; value: number }
  | { kind: 'refused'; reason: string };

/** A de-DE number and nothing else: digits, thousands dots, at most one decimal comma, a sign. */
const NUMBER_SHAPE = /^[+-]?[\d.]*\d[\d.]*(?:,\d*)?$/;

/**
 * Read what was typed into one cell of the mode.
 *
 * - Empty (or only spaces): `empty`. The cell stays as it was and counts as skipped — never 0,
 *   never a cleared value. That is the difference to the single editor, where an empty EP clears
 *   the price.
 * - A typed 0 (`0`, `0,00`, `-0`) is read as `empty` too: there is no number in an LV that is 0,
 * so a 0 is no value and never becomes a value by hand. Negative quantities
 *   stay numbers.
 * - A de-DE number (`12`, `12,5`, `1.234,56`; an EP may end in `€`): `number`.
 * - Anything else: `refused` with a German reason. Stricter than `parseDe` alone, which reads the
 *   leading number of a cell (`12abc` would be 12): a typed value with something behind it is not
 *   guessed at.
 */
export function readTyped(input: string, column: TypingColumn): TypedInput {
  const trimmed = input.trim();
  if (trimmed === '') return { kind: 'empty' };
  const compact = trimmed.replace(/\s/g, '');
  const bare = column === 'ep' ? compact.replace(/€$/, '') : compact;
  const n = NUMBER_SHAPE.test(bare) ? parseDe(bare) : null;
  if (n === null || !Number.isFinite(n)) {
    return {
      kind: 'refused',
      reason: `„${trimmed}“ ist keine Zahl. Bitte so eintragen: 1.234,56 — oder leer lassen, um die Zeile zu überspringen.`,
    };
  }
  // A typed 0 is no value: treated exactly like an empty entry.
  if (n === 0) return { kind: 'empty' };
  return { kind: 'number', value: n };
}

/** A value as the log shows it: a quantity with its unit, a price in euros, a missing one as „fehlt“. */
export function typingValueText(column: TypingColumn, value: number | null, unit: string): string {
  if (value === null) return 'fehlt';
  return column === 'menge' ? `${fmt(value)} ${unit}`.trim() : eur(value);
}

/** One value typed in the mode, as the end line lists it. */
export interface TypedValue {
  positionKey: string;
  oz: string;
  /** The value before, as text („fehlt“ when it was missing). */
  before: string;
  after: string;
  /** Its own moment (the manual value's `date`). */
  at: string;
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The log line for the start of the mode: column, scope with its row count, reason. */
export function typingStartText(
  column: TypingColumn,
  scope: TypingScope,
  reason: string,
  rows: number,
): string {
  return `Eingabemodus ${TYPING_COLUMN_WORD[column]} begonnen · ${TYPING_SCOPE_WORD[scope]} (${count(rows, 'Position', 'Positionen')}) · Grund / Quelle: ${reasonText(reason)}`;
}

/**
 * The log line for unlocking the missing quantities together at the start of the mode. `opened`
 * were locked and are unlocked now; `open` had no lock to begin with (a missing quantity has no
 * calculated value to protect, `isUnlocked`).
 */
export function typingUnlockText(opened: number, open: number): string {
  const parts: string[] = [];
  if (opened > 0) parts.push(`${count(opened, 'Menge', 'Mengen')} freigegeben`);
  if (open > 0) parts.push(`${count(open, 'fehlende Menge', 'fehlende Mengen')} ohne Sperre (kein berechneter Wert zu schützen)`);
  return `Eingabemodus Menge: ${parts.join(', ') || 'keine Menge freizugeben'}`;
}

/** The log line for the end of the mode: how many values were written and how many rows skipped. */
export function typingEndText(
  column: TypingColumn,
  reason: string,
  written: number,
  skipped: number,
): string {
  return `Eingabemodus ${TYPING_COLUMN_WORD[column]} beendet · ${count(written, 'Wert', 'Werte')} eingetragen, ${count(skipped, 'Zeile', 'Zeilen')} übersprungen · Grund / Quelle: ${reasonText(reason)}`;
}

/** The values of the mode as the end line's details: one row per value, in the order typed. */
export function typingEndDetails(
  column: TypingColumn,
  reason: string,
  values: readonly TypedValue[],
): LogDetails | undefined {
  if (values.length === 0) return undefined;
  return {
    sections: [
      {
        title: `Im Eingabemodus eingetragen (Grund / Quelle: ${reasonText(reason)})`,
        rows: values.map((v) => ({
          kind: TYPING_COLUMN_WORD[column],
          subject: v.oz,
          before: v.before,
          after: v.after,
        })),
      },
    ],
  };
}
