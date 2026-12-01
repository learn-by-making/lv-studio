import { formatted } from './data-list.js';
import type { DataField, DataValue, FieldKind } from './types.js';

/**
 * Formulas in a form's mask: a field's value made from the Datenliste.
 *
 * Two kinds, decided by the first character:
 *
 * - **Text** — `{Bauvorhaben}, {Bauort}` or `Vergabe {Vergabenummer} – {Gewerk}`: every
 *   placeholder is replaced by its value, formatted by its kind (a date as `20.11.2026`).
 * - **Rechnung** — starts with `=`: `= {lvNetto} * 1,19`, `= {Angebotsfrist} + 30`,
 *   `= {Ausführungsende} - {Ausführungsbeginn}`. Numbers, `+ - * /`, brackets. A date plus or
 *   minus a number is a date (days); a date minus a date is a number of days. Read by a small
 *   parser — nothing is evaluated as code.
 *
 * A placeholder names a field by its key or its label (case and umlauts do not matter). If **one**
 * value is missing, the whole field is missing and says which — half a sentence or a sum with a
 * hole would read as complete (the rule of `packages/vorbemerkungen`: a placeholder with no value
 * drops its line).
 */

export type FormulaResult =
  | { ok: true; wert: string }
  | { ok: false; fehlt: string[]; fehler: null }
  | { ok: false; fehlt: []; fehler: string };

function fold(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9:]+/g, '');
}

/** The Datenliste field a placeholder means, by key or label. */
export function placeholderField(name: string, list: readonly DataField[]): DataField | undefined {
  const n = fold(name);
  return (
    list.find((f) => fold(f.key) === n) ??
    // „{Terminliste.Submission}": list name and column, when two lists share a heading.
    list.find((f) => fold(`${f.gruppe}${f.label}`) === n) ??
    list.find((f) => fold(f.label) === n)
  );
}

const PLACEHOLDER = /\{([^{}]+)\}/g;

/** The placeholders a formula uses (for the editor: which fields it reads). */
export function formulaPlaceholder(formula: string): string[] {
  return [...formula.matchAll(PLACEHOLDER)].map((m) => (m[1] ?? '').trim());
}

/* -------------------------------------------------------------- arithmetic */

type NumberValue = { art: 'zahl'; v: number; betrag: boolean } | { art: 'datum'; tag: number };

const DAY_MS = 86_400_000;

function dateToDay(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) {
    const de = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(iso.trim());
    if (!de) return null;
    return Date.UTC(Number(de[3]), Number(de[2]) - 1, Number(de[1])) / DAY_MS;
  }
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS;
}

function dayToIso(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** `48210.5`, `48.210,50`, `48210,50 €` → 48210.5; else `null`. */
function numberFrom(text: string): number | null {
  let t = text.replace(/[€\s]/g, '');
  // A comma is the decimal sign; a dot groups thousands („31.500" is 31500).
  if (t.includes(',') || /^-?\d{1,3}(\.\d{3})+$/.test(t))
    t = t.replace(/\./g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

class FormError extends Error {}

function compute(expression: string, values: (name: string) => NumberValue): NumberValue {
  let pos = 0;
  const empty = () => {
    while (expression[pos] === ' ') pos += 1;
  };
  const operand = (): NumberValue => {
    empty();
    const c = expression[pos];
    if (c === '(') {
      pos += 1;
      const v = sum();
      empty();
      if (expression[pos] !== ')') throw new FormError('schließende Klammer fehlt');
      pos += 1;
      return v;
    }
    if (c === '-') {
      pos += 1;
      const v = operand();
      if (v.art === 'datum') throw new FormError('ein Datum lässt sich nicht verneinen');
      return { ...v, v: -v.v };
    }
    if (c === '{') {
      const end = expression.indexOf('}', pos);
      if (end < 0) throw new FormError('„}“ fehlt');
      const name = expression.slice(pos + 1, end);
      pos = end + 1;
      return values(name);
    }
    const m = /^\d+(?:[.,]\d+)?/.exec(expression.slice(pos));
    if (!m)
      throw new FormError(
        c === undefined ? 'Ausdruck endet zu früh' : `„${c}“ an Stelle ${pos + 1} nicht verstanden`,
      );
    pos += m[0].length;
    return { art: 'zahl', v: Number(m[0].replace(',', '.')), betrag: false };
  };
  const product = (): NumberValue => {
    let a = operand();
    for (;;) {
      empty();
      const op = expression[pos];
      if (op !== '*' && op !== '/') return a;
      pos += 1;
      const b = operand();
      if (a.art === 'datum' || b.art === 'datum')
        throw new FormError('mit einem Datum lässt sich nicht multiplizieren oder teilen');
      if (op === '/' && b.v === 0) throw new FormError('Teilung durch 0');
      a = { art: 'zahl', v: op === '*' ? a.v * b.v : a.v / b.v, betrag: a.betrag || b.betrag };
    }
  };
  const sum = (): NumberValue => {
    let a = product();
    for (;;) {
      empty();
      const op = expression[pos];
      if (op !== '+' && op !== '-') return a;
      pos += 1;
      const b = product();
      if (a.art === 'datum' && b.art === 'datum') {
        if (op === '+') throw new FormError('zwei Daten lassen sich nicht addieren');
        a = { art: 'zahl', v: a.tag - b.tag, betrag: false };
      } else if (a.art === 'datum' && b.art === 'zahl') {
        a = { art: 'datum', tag: op === '+' ? a.tag + b.v : a.tag - b.v };
      } else if (a.art === 'zahl' && b.art === 'datum') {
        if (op === '-') throw new FormError('eine Zahl minus ein Datum ergibt nichts');
        a = { art: 'datum', tag: b.tag + a.v };
      } else if (a.art === 'zahl' && b.art === 'zahl') {
        a = { art: 'zahl', v: op === '+' ? a.v + b.v : a.v - b.v, betrag: a.betrag || b.betrag };
      }
    }
  };
  const result = sum();
  empty();
  if (pos < expression.length) throw new FormError(`„${expression.slice(pos)}“ am Ende nicht verstanden`);
  return result;
}

const NUMBER = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });

/**
 * Evaluate a formula. `format` overrides how a Rechnung is written (default: a date as a date,
 * anything with a sum in it as a sum, else a plain number).
 */
export function evaluateFormula(
  formula: string,
  list: readonly DataField[],
  values: ReadonlyMap<string, DataValue>,
  format?: FieldKind,
): FormulaResult {
  const isMissing: string[] = [];
  const unknown: string[] = [];
  const lookUp = (name: string): { feld: DataField; wert: string } | null => {
    const f = placeholderField(name, list);
    if (!f) {
      unknown.push(name.trim());
      return null;
    }
    const w = values.get(f.key)?.wert ?? null;
    if (w === null) {
      if (!isMissing.includes(f.label)) isMissing.push(f.label);
      return null;
    }
    return { feld: f, wert: w };
  };
  const text = formula.trim();
  if (!text.startsWith('=')) {
    const value = text.replace(PLACEHOLDER, (_, name: string) => {
      const n = lookUp(name);
      return n ? formatted(n.wert, n.feld.art) : '';
    });
    if (unknown.length > 0)
      return {
        ok: false,
        fehlt: [],
        fehler: `unbekannt: ${unknown.map((u) => `{${u}}`).join(', ')}`,
      };
    if (isMissing.length > 0) return { ok: false, fehlt: isMissing, fehler: null };
    return { ok: true, wert: value };
  }
  let result: NumberValue;
  try {
    result = compute(text.slice(1), (name) => {
      const n = lookUp(name);
      // A missing value still parses (as 0) so every missing one is named; the result is dropped.
      if (!n) return { art: 'zahl', v: 0, betrag: false };
      if (n.feld.art === 'datum') {
        const day = dateToDay(n.wert);
        if (day === null) throw new FormError(`„${n.feld.label}“ ist kein Datum: ${n.wert}`);
        return { art: 'datum', tag: day };
      }
      const z = numberFrom(n.wert);
      if (z === null) throw new FormError(`„${n.feld.label}“ ist keine Zahl: ${n.wert}`);
      return { art: 'zahl', v: z, betrag: n.feld.art === 'betrag' };
    });
  } catch (e) {
    if (e instanceof FormError) return { ok: false, fehlt: [], fehler: e.message };
    throw e;
  }
  if (unknown.length > 0)
    return {
      ok: false,
      fehlt: [],
      fehler: `unbekannt: ${unknown.map((u) => `{${u}}`).join(', ')}`,
    };
  if (isMissing.length > 0) return { ok: false, fehlt: isMissing, fehler: null };
  if (result.art === 'datum')
    return { ok: true, wert: formatted(dayToIso(result.tag), 'datum') };
  const kindValue = format ?? (result.betrag ? 'betrag' : 'zahl');
  const v = Math.round(result.v * 100) / 100;
  if (kindValue === 'betrag') return { ok: true, wert: formatted(String(v), 'betrag') };
  return { ok: true, wert: NUMBER.format(v) };
}
