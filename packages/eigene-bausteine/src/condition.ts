/**
 * Judging a row against a condition — three verdicts, like `judge()` in
 * modules/bim: `ja`, `nein`, `unklar`.
 *
 * A missing value is not a „no": „Material ist Holz" against a row with no
 * material is `unklar`, because nobody said anything. Only `gesetzt` and
 * `fehlt` read an absent value as an answer, since they are *about* presence.
 *
 * No regular expression and no expression language: a condition compares a
 * cell with a value. A shared block can therefore ask nothing of this
 * machine but string and number comparisons.
 */
import type { Condition } from './format.js';
import { type Spalte, findColumn, type Zellwert, numericText, cellText } from './table.js';

export type Verdict = 'ja' | 'nein' | 'unklar';

export interface Assessment {
  verdict: Verdict;
  /** For `unklar`: the column that was silent (or unknown). */
  silent?: string;
}

const standard = (v: string) => v.trim().toLocaleLowerCase('de-DE').replace(/\s+/g, ' ');

function same(value: Zellwert, expected: string | number): boolean {
  if (typeof value === 'number' && typeof expected === 'number') return value === expected;
  if (typeof expected === 'number') return standard(cellText(value)) === standard(numericText(expected));
  return standard(cellText(value)) === standard(expected);
}

/** One condition against one row. A column the table does not have is `unklar`, named. */
export function assess(
  b: Condition,
  values: Readonly<Record<string, Zellwert>>,
  columns: readonly Spalte[],
): Assessment {
  const column = findColumn(columns, b.spalte);
  const value: Zellwert = column ? (values[column.key] ?? null) : null;
  const existing = value !== null && !(typeof value === 'string' && value.trim() === '');
  if (b.op === 'gesetzt') return { verdict: existing ? 'ja' : 'nein' };
  if (b.op === 'fehlt') {
    // A column the table does not have at all is not „empty": it is unknown.
    if (!column) return { verdict: 'unklar', silent: b.spalte };
    return { verdict: existing ? 'nein' : 'ja' };
  }
  if (!existing) return { verdict: 'unklar', silent: column?.label ?? b.spalte };
  switch (b.op) {
    case 'gleich':
      return { verdict: same(value, b.wert) ? 'ja' : 'nein' };
    case 'ungleich':
      return { verdict: same(value, b.wert) ? 'nein' : 'ja' };
    case 'enthaelt':
      return { verdict: standard(cellText(value)).includes(standard(b.wert)) ? 'ja' : 'nein' };
    case 'enthaeltNicht':
      return { verdict: standard(cellText(value)).includes(standard(b.wert)) ? 'nein' : 'ja' };
    case 'zwischen': {
      // A text in a number column is not „outside the range" — it is unreadable.
      if (typeof value !== 'number') return { verdict: 'unklar', silent: column?.label ?? b.spalte };
      const ok = (b.von === null || value >= b.von) && (b.bis === null || value <= b.bis);
      return { verdict: ok ? 'ja' : 'nein' };
    }
  }
}

/**
 * Several conditions. `und`: any „nein" is nein, else any „unklar" is unklar.
 * `oder`: any „ja" is ja, else any „unklar" is unklar. An empty list is „ja".
 */
export function assessAll(
  conditions: readonly Condition[],
  values: Readonly<Record<string, Zellwert>>,
  columns: readonly Spalte[],
  link: 'und' | 'oder' = 'und',
): Assessment {
  if (conditions.length === 0) return { verdict: 'ja' };
  const all = conditions.map((b) => assess(b, values, columns));
  const unclear = all.find((x) => x.verdict === 'unklar');
  if (link === 'und') {
    if (all.some((x) => x.verdict === 'nein')) return { verdict: 'nein' };
    return unclear ?? { verdict: 'ja' };
  }
  if (all.some((x) => x.verdict === 'ja')) return { verdict: 'ja' };
  return unclear ?? { verdict: 'nein' };
}

/** The condition as a sentence: „Typ enthält „Innentür"". Carried into reports and notes. */
export function conditionSentence(b: Condition): string {
  const w = (v: string | number) => `„${typeof v === 'number' ? numericText(v) : v}“`;
  switch (b.op) {
    case 'gleich':
      return `${b.spalte} ist ${w(b.wert)}`;
    case 'ungleich':
      return `${b.spalte} ist nicht ${w(b.wert)}`;
    case 'enthaelt':
      return `${b.spalte} enthält ${w(b.wert)}`;
    case 'enthaeltNicht':
      return `${b.spalte} enthält nicht ${w(b.wert)}`;
    case 'zwischen':
      if (b.von !== null && b.bis !== null)
        return `${b.spalte} zwischen ${numericText(b.von)} und ${numericText(b.bis)}`;
      if (b.von !== null) return `${b.spalte} mindestens ${numericText(b.von)}`;
      return `${b.spalte} höchstens ${numericText(b.bis ?? 0)}`;
    case 'gesetzt':
      return `${b.spalte} ist angegeben`;
    case 'fehlt':
      return `${b.spalte} fehlt`;
  }
}

export function conditionsSentence(bs: readonly Condition[], link: 'und' | 'oder' = 'und') {
  return bs.length === 0
    ? 'alle Zeilen'
    : bs.map(conditionSentence).join(link === 'und' ? ' und ' : ' oder ');
}
