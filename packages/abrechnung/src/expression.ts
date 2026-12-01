/**
 * The free mathematical notation of REB-VB 23.003 Ausgabe 2009, section 2.1.4 (FN 91): numbers with
 * comma or point, addresses of other Rechenansätze, `+ - * / **`, round brackets (nested, paired),
 * `sin cos tan asin acos atan` with the angle in **Neugrad** (gon), a closing `=`.
 *
 * The rules this evaluator holds to, as the section states them: two operators never follow each
 * other (`3 * (- 4)`, not `3 * - 4`); a power of exactly 1 is refused (it hides a missing bracket
 * around a fraction); no root of a negative value. Anything else is an error with its reason —
 * a Rechenansatz the evaluator cannot read has **no** result, never 0.
 */

export type ExpressionResult = { ok: true; wert: number; adressen: string[] } | { ok: false; grund: string };

type Token =
  | { t: 'zahl'; v: number; roh: string }
  | { t: 'adr'; v: string }
  | { t: 'op'; v: '+' | '-' | '*' | '/' | '**' }
  | { t: 'auf' }
  | { t: 'zu' }
  | { t: 'fn'; v: string };

const EXPRESSION_FUNCTIONS = ['asin', 'acos', 'atan', 'sin', 'cos', 'tan'] as const;
/** An address: up to four digits Blatt, a letter, a digit (section 2.2.5). */
export const ADDRESS = /^\d{1,4}[A-Z]\d$/;

const GON = Math.PI / 200;

function split(text: string, isAddress: (a: string) => boolean): Token[] | string {
  const out: Token[] = [];
  let i = 0;
  const s = text.replace(/=\s*$/, '');
  while (i < s.length) {
    const c = s[i] as string;
    if (c === ' ' || c === '\t') {
      i += 1;
      continue;
    }
    if (c === '(') {
      out.push({ t: 'auf' });
      i += 1;
      continue;
    }
    if (c === ')') {
      out.push({ t: 'zu' });
      i += 1;
      continue;
    }
    if (c === '*' && s[i + 1] === '*') {
      out.push({ t: 'op', v: '**' });
      i += 2;
      continue;
    }
    // The spec prints the minus as „­" in places; both are read as minus.
    if (c === '+' || c === '-' || c === '*' || c === '/' || c === '­' || c === '−') {
      out.push({ t: 'op', v: c === '­' || c === '−' ? '-' : (c as '+' | '-' | '*' | '/') });
      i += 1;
      continue;
    }
    const fn = EXPRESSION_FUNCTIONS.find((f) => s.slice(i, i + f.length).toLowerCase() === f);
    if (fn) {
      out.push({ t: 'fn', v: fn });
      i += fn.length;
      continue;
    }
    const m = /^(\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE]([+-]?\d+))?|^\d{1,4}[A-Z]\d/.exec(s.slice(i));
    if (!m) return `Zeichen „${c}“ an Stelle ${i + 1} ist kein Rechenwert, keine Adresse und kein Rechenzeichen`;
    // „321E0" is an address when an Ansatz has it, otherwise a number with exponent.
    const adr = /^\d{1,4}[A-Z]\d/.exec(s.slice(i))?.[0];
    if (adr && (isAddress(adr) || !/^\d+[eE]\d+$/.test(adr))) {
      out.push({ t: 'adr', v: adr });
      i += adr.length;
      continue;
    }
    const raw = m[0];
    const v = Number(raw.replace(',', '.'));
    if (!Number.isFinite(v)) return `„${raw}“ ist keine Zahl`;
    out.push({ t: 'zahl', v, roh: raw });
    i += raw.length;
  }
  return out;
}

/**
 * Evaluate one FN 91 expression. `wert(adresse)` returns the full-precision result of the
 * referenced Ansatz, or `null` when it has none (then this one has none either).
 */
export function compute(
  text: string,
  value: (address: string) => number | null = () => null,
  isAddress: (address: string) => boolean = () => false,
): ExpressionResult {
  const splitParts = split(text, isAddress);
  if (typeof splitParts === 'string') return { ok: false, grund: splitParts };
  const tokens: Token[] = splitParts;
  if (tokens.length === 0) return { ok: false, grund: 'leerer Rechenansatz' };
  const addresses: string[] = [];
  let pos = 0;
  let error: string | null = null;
  const fail = (g: string): number => {
    error ??= g;
    return Number.NaN;
  };
  const peek = () => tokens[pos];

  // expr := term (('+'|'-') term)* ; term := power (('*'|'/') power)* ; power := unary ('**' unary)?
  function expression(): number {
    let a = term();
    while (peek()?.t === 'op' && ((peek() as { v: string }).v === '+' || (peek() as { v: string }).v === '-')) {
      const op = (tokens[pos++] as { v: string }).v;
      if (peek()?.t === 'op') return fail('zwei Rechenzeichen folgen unmittelbar aufeinander');
      const b = term();
      a = op === '+' ? a + b : a - b;
    }
    return a;
  }
  function term(): number {
    let a = power();
    while (peek()?.t === 'op' && ((peek() as { v: string }).v === '*' || (peek() as { v: string }).v === '/')) {
      const op = (tokens[pos++] as { v: string }).v;
      if (peek()?.t === 'op') return fail('zwei Rechenzeichen folgen unmittelbar aufeinander');
      const b = power();
      if (op === '/' && b === 0) return fail('Division durch 0');
      a = op === '*' ? a * b : a / b;
    }
    return a;
  }
  function power(): number {
    const base = unit();
    if (peek()?.t === 'op' && (peek() as { v: string }).v === '**') {
      pos += 1;
      if (peek()?.t === 'op') return fail('zwei Rechenzeichen folgen unmittelbar aufeinander');
      const expTok = peek();
      const exp = unit();
      if (expTok?.t === 'zahl' && exp === 1) return fail('Potenzieren mit 1 ist nicht erlaubt (fehlt eine Klammer um den Bruch?)');
      if (base < 0 && !Number.isInteger(exp)) return fail('Wurzel aus einem negativen Wert ist nicht zugelassen');
      return base ** exp;
    }
    return base;
  }
  function unit(): number {
    const tok = tokens[pos++];
    if (!tok) return fail('Rechenansatz endet mitten im Ausdruck');
    if (tok.t === 'zahl') return tok.v;
    if (tok.t === 'adr') {
      addresses.push(tok.v);
      const w = value(tok.v);
      return w === null ? fail(`Adresse ${tok.v} hat kein Ergebnis`) : w;
    }
    if (tok.t === 'auf') {
      // A sign is allowed only right after an opening bracket: „3 * (- 4)".
      let sign = 1;
      if (peek()?.t === 'op' && ((peek() as { v: string }).v === '-' || (peek() as { v: string }).v === '+')) {
        sign = (tokens[pos++] as { v: string }).v === '-' ? -1 : 1;
      }
      const v = expression();
      if (tokens[pos++]?.t !== 'zu') return fail('Klammern sind nicht paarweise');
      return sign * v;
    }
    if (tok.t === 'fn') {
      if (tokens[pos++]?.t !== 'auf') return fail(`${tok.v} ohne Klammer`);
      const x = expression();
      if (tokens[pos++]?.t !== 'zu') return fail('Klammern sind nicht paarweise');
      switch (tok.v) {
        case 'sin':
          return Math.sin(x * GON);
        case 'cos':
          return Math.cos(x * GON);
        case 'tan':
          return Math.tan(x * GON);
        case 'asin':
          return Math.asin(x) / GON;
        case 'acos':
          return Math.acos(x) / GON;
        default:
          return Math.atan(x) / GON;
      }
    }
    if (tok.t === 'op' && pos === 1 && (tok.v === '-' || tok.v === '+')) {
      // A leading sign of the whole Ansatz (the deduction belongs into Stelle 23, but files have it).
      const v = term();
      return tok.v === '-' ? -v : v;
    }
    return fail('Rechenzeichen an einer Stelle, an der ein Wert stehen muss');
  }

  const v = expression();
  if (error) return { ok: false, grund: error };
  if (pos < tokens.length) return { ok: false, grund: tokens[pos]?.t === 'zu' ? 'Klammern sind nicht paarweise' : 'zwei Werte ohne Rechenzeichen dazwischen' };
  if (!Number.isFinite(v)) return { ok: false, grund: 'kein endliches Ergebnis' };
  return { ok: true, wert: v, adressen: addresses };
}
