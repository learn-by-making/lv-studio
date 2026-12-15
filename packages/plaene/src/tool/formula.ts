import { germanNumber } from '../quantities/count.js';

/**
 * The formulas of the planner's formula columns (PW4): a small reader and calculator, pure, without
 * `eval`, `Function` or a dependency.
 *
 * A formula has numbers, names, the four operations and round brackets:
 * - **numbers** are German: digits with a decimal comma („1,05“). A dot is refused (in German it groups
 *   thousands), so „1.05“ never silently means 105;
 * - **operations** + − × ÷; typed alternatives are accepted: `-` and `–` for −, `*` and `·` for ×, `/` and
 *   `:` for ÷. A leading minus negates („−[Abzug]“). × and ÷ bind before + and −;
 * - **names** stand bare when they are one word of letters, digits and `_` („Wert“, „Verschnitt“), and in
 *   square brackets when they have spaces or other signs („[Menge mit Verschnitt]“). Upper and lower case
 *   are the same.
 *
 * `parseFormula` reads the text once and says, in German and where it can with the place (1 = the first
 * sign), what is wrong; `evaluateFormula` calculates it for one row with the values its names stand for.
 * Which names exist and what they stand for is the columns' business (`columns.ts`), not this file's.
 */

export type FormulaOp = '+' | '−' | '×' | '÷';

export type FormulaNode =
  | { kind: 'number'; value: number; at: number }
  | { kind: 'name'; name: string; at: number }
  | { kind: 'negate'; operand: FormulaNode; at: number }
  | { kind: 'operation'; op: FormulaOp; left: FormulaNode; right: FormulaNode; at: number }
  | { kind: 'brackets'; inner: FormulaNode; at: number };

/** A name of a formula with the place it stands at (1 = the first sign). */
export interface FormulaName {
  name: string;
  at: number;
}

export type FormulaParse = { ok: true; node: FormulaNode; names: FormulaName[] } | { ok: false; reason: string };

type Token =
  | { kind: 'number'; value: number; text: string; at: number }
  | { kind: 'name'; name: string; text: string; at: number }
  | { kind: 'op'; op: FormulaOp; text: string; at: number }
  | { kind: '(' | ')'; text: string; at: number };

const OPS: Readonly<Record<string, FormulaOp>> = { '+': '+', '-': '−', '−': '−', '–': '−', '*': '×', '×': '×', '·': '×', '/': '÷', '÷': '÷', ':': '÷' };

/** Whether a name can stand without brackets: one word of letters, digits and `_`, not starting with a digit. */
export const bareName = (name: string): boolean => /^[\p{L}_][\p{L}\p{N}_]*$/u.test(name);

/** A name as a formula writes it: bare when it can be, else in square brackets. */
export const nameInFormula = (name: string): string => (bareName(name) ? name : `[${name}]`);

class Wrong extends Error {}
const wrong = (reason: string): never => {
  throw new Wrong(reason);
};

function tokens(text: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i] as string;
    const at = i + 1;
    if (/\s/.test(c)) {
      i += 1;
      continue;
    }
    if (c in OPS) {
      out.push({ kind: 'op', op: OPS[c] as FormulaOp, text: c, at });
      i += 1;
      continue;
    }
    if (c === '(' || c === ')') {
      out.push({ kind: c, text: c, at });
      i += 1;
      continue;
    }
    if (/\d/.test(c)) {
      const m = /^\d+(,\d+)?/.exec(text.slice(i)) as RegExpExecArray;
      const after = text.slice(i + m[0].length);
      if (/^\.\d/.test(after)) wrong(`„${/^[\d.,]+/.exec(text.slice(i))?.[0]}“ an Stelle ${at}: Dezimalstellen mit Komma schreiben (z. B. 1,05); ein Punkt ist in einer Formel nicht erlaubt.`);
      if (after.startsWith(',')) wrong(`Nach dem Komma an Stelle ${at + m[0].length} fehlen die Dezimalstellen.`);
      out.push({ kind: 'number', value: Number(m[0].replace(',', '.')), text: m[0], at });
      i += m[0].length;
      continue;
    }
    if (c === '[') {
      const end = text.indexOf(']', i + 1);
      if (end < 0) wrong(`Die eckige Klammer „[“ an Stelle ${at} wird nicht geschlossen.`);
      const name = text.slice(i + 1, end).trim();
      if (name === '') wrong(`An Stelle ${at} steht „[]“ ohne Namen darin.`);
      if (name.includes('[')) wrong(`An Stelle ${at} steht eine eckige Klammer in einer eckigen Klammer.`);
      out.push({ kind: 'name', name, text: text.slice(i, end + 1), at });
      i = end + 1;
      continue;
    }
    if (c === ']') wrong(`Die eckige Klammer „]“ an Stelle ${at} hat keine öffnende Klammer.`);
    const word = /^[\p{L}_][\p{L}\p{N}_]*/u.exec(text.slice(i));
    if (word) {
      out.push({ kind: 'name', name: word[0], text: word[0], at });
      i += word[0].length;
      continue;
    }
    if (c === ',') wrong(`Das Komma an Stelle ${at} steht ohne Zahl davor.`);
    wrong(`Das Zeichen „${c}“ an Stelle ${at} ist in einer Formel nicht erlaubt (erlaubt sind Zahlen, Namen, + − × ÷ und Klammern).`);
  }
  return out;
}

/** Read a formula. Never throws: a wrong formula gives its reason in German. */
export function parseFormula(text: string): FormulaParse {
  if (text.trim() === '') return { ok: false, reason: 'Die Formel ist leer.' };
  try {
    const list = tokens(text);
    let i = 0;
    const names: FormulaName[] = [];
    const peek = (): Token | undefined => list[i];
    const operand = (): FormulaNode => {
      const t = peek();
      if (!t) {
        const last = list[list.length - 1] as Token;
        return wrong(`Die Formel endet nach „${last.text}“; es fehlt eine Zahl oder ein Name.`);
      }
      i += 1;
      if (t.kind === 'number') return { kind: 'number', value: t.value, at: t.at };
      if (t.kind === 'name') {
        names.push({ name: t.name, at: t.at });
        return { kind: 'name', name: t.name, at: t.at };
      }
      if (t.kind === 'op' && t.op === '−') return { kind: 'negate', operand: operand(), at: t.at };
      if (t.kind === '(') {
        if (peek()?.kind === ')') wrong(`Die Klammern an Stelle ${t.at} sind leer.`);
        const inner = sum();
        const close = peek();
        if (close?.kind !== ')') return wrong(`Die Klammer „(“ an Stelle ${t.at} wird nicht geschlossen.`);
        i += 1;
        return { kind: 'brackets', inner, at: t.at };
      }
      return wrong(`An Stelle ${t.at} steht „${t.text}“, wo eine Zahl oder ein Name stehen muss.`);
    };
    const product = (): FormulaNode => {
      let left = operand();
      for (let t = peek(); t?.kind === 'op' && (t.op === '×' || t.op === '÷'); t = peek()) {
        i += 1;
        left = { kind: 'operation', op: t.op, left, right: operand(), at: t.at };
      }
      return left;
    };
    function sum(): FormulaNode {
      let left = product();
      for (let t = peek(); t?.kind === 'op' && (t.op === '+' || t.op === '−'); t = peek()) {
        i += 1;
        left = { kind: 'operation', op: t.op, left, right: product(), at: t.at };
      }
      return left;
    }
    const node = sum();
    const rest = peek();
    if (rest) {
      if (rest.kind === ')') wrong(`Die Klammer „)“ an Stelle ${rest.at} hat keine öffnende Klammer.`);
      wrong(`Vor „${rest.text}“ an Stelle ${rest.at} fehlt ein Rechenzeichen (+ − × ÷).`);
    }
    return { ok: true, node, names };
  } catch (e) {
    if (e instanceof Wrong) return { ok: false, reason: e.message };
    throw e;
  }
}

/** A number in a formula's words: at most three decimals, without trailing zeros („0,05“, „24,6“, „3“). */
export function formulaNumber(v: number): string {
  return germanNumber(v, 3).replace(/0+$/, '').replace(/,$/, '');
}

/** The formula in words, each name written by `show` (a name, or the value it stands for). */
export function formulaWords(node: FormulaNode, show: (name: string) => string = nameInFormula): string {
  switch (node.kind) {
    case 'number':
      return formulaNumber(node.value);
    case 'name':
      return show(node.name);
    case 'negate':
      return `−${formulaWords(node.operand, show)}`;
    case 'brackets':
      return `(${formulaWords(node.inner, show)})`;
    case 'operation':
      return `${formulaWords(node.left, show)} ${node.op} ${formulaWords(node.right, show)}`;
  }
}

export type FormulaResult = { ok: true; value: number } | { ok: false; reason: string };

/**
 * Calculate a formula; `value` gives the number each name stands for (every name must have one: missing
 * inputs are the caller's to report first). A division by 0 gives no value, with its place.
 */
export function evaluateFormula(node: FormulaNode, value: (name: string) => number): FormulaResult {
  const calc = (n: FormulaNode): number => {
    switch (n.kind) {
      case 'number':
        return n.value;
      case 'name':
        return value(n.name);
      case 'negate':
        return -calc(n.operand);
      case 'brackets':
        return calc(n.inner);
      case 'operation': {
        const a = calc(n.left);
        const b = calc(n.right);
        if (n.op === '+') return a + b;
        if (n.op === '−') return a - b;
        if (n.op === '×') return a * b;
        if (b === 0) return wrong(`Division durch 0 an Stelle ${n.at} („${formulaWords(n.right)}“ ist 0).`);
        return a / b;
      }
    }
  };
  try {
    const v = calc(node);
    return Number.isFinite(v) ? { ok: true, value: v } : { ok: false, reason: 'Das Ergebnis ist keine endliche Zahl.' };
  } catch (e) {
    if (e instanceof Wrong) return { ok: false, reason: e.message };
    throw e;
  }
}

/**
 * The formula with `rename(name)` in place of each name (`null`: the name stays as written). The text
 * between the names is kept as typed. A formula that does not read stays as it is.
 */
export function renameInFormula(text: string, rename: (name: string) => string | null): string {
  let list: Token[];
  try {
    list = tokens(text);
  } catch {
    return text;
  }
  let out = '';
  let from = 0;
  for (const t of list) {
    if (t.kind !== 'name') continue;
    const to = rename(t.name);
    if (to === null) continue;
    out += text.slice(from, t.at - 1) + nameInFormula(to);
    from = t.at - 1 + t.text.length;
  }
  return out + text.slice(from);
}
