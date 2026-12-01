/**
 * PDF object syntax (ISO 32000-1, section 7.3), read without a library.
 *
 * Only what is needed to find annotations and simple page text: the eight
 * object types, indirect references and stream bodies. Operators of a content
 * stream come out as keywords (`{ t: 'kw' }`), so the same lexer reads both.
 */

export type PdfValue =
  | null
  | boolean
  | number
  | PdfName
  | PdfString
  | PdfRef
  | PdfDict
  | PdfStream
  | PdfKeyword
  | PdfValue[];

export interface PdfName {
  t: 'name';
  v: string;
}
export interface PdfString {
  t: 'str';
  b: Uint8Array;
  hex: boolean;
}
export interface PdfRef {
  t: 'ref';
  n: number;
  g: number;
}
export interface PdfDict {
  t: 'dict';
  d: Map<string, PdfValue>;
}
export interface PdfStream {
  t: 'stream';
  dict: PdfDict;
  /** Raw (still encoded) bytes between `stream` and `endstream`. */
  roh: Uint8Array;
}
export interface PdfKeyword {
  t: 'kw';
  v: string;
}

export class PdfSyntaxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PdfSyntaxFehler';
  }
}

const WHITE = new Set([0, 9, 10, 12, 13, 32]);
const SEPARATOR = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25]);

export function isWhite(b: number | undefined): boolean {
  return b !== undefined && WHITE.has(b);
}

function isRegular(b: number | undefined): boolean {
  return b !== undefined && !WHITE.has(b) && !SEPARATOR.has(b);
}

export function isName(w: PdfValue | undefined, name?: string): w is PdfName {
  return (
    typeof w === 'object' &&
    w !== null &&
    !Array.isArray(w) &&
    w.t === 'name' &&
    (name === undefined || w.v === name)
  );
}
export function isDict(w: PdfValue | undefined): w is PdfDict {
  return typeof w === 'object' && w !== null && !Array.isArray(w) && w.t === 'dict';
}
export function isStream(w: PdfValue | undefined): w is PdfStream {
  return typeof w === 'object' && w !== null && !Array.isArray(w) && w.t === 'stream';
}
export function isRef(w: PdfValue | undefined): w is PdfRef {
  return typeof w === 'object' && w !== null && !Array.isArray(w) && w.t === 'ref';
}
export function isString(w: PdfValue | undefined): w is PdfString {
  return typeof w === 'object' && w !== null && !Array.isArray(w) && w.t === 'str';
}
export function isKeyword(w: PdfValue | undefined, v?: string): w is PdfKeyword {
  return (
    typeof w === 'object' &&
    w !== null &&
    !Array.isArray(w) &&
    w.t === 'kw' &&
    (v === undefined || w.v === v)
  );
}

/** Bytes as a Latin-1 string — for searching keywords and numbers only. */
export function latin1(bytes: Uint8Array, from = 0, until = bytes.length): string {
  let s = '';
  const end = Math.min(until, bytes.length);
  for (let i = from; i < end; i += 1) s += String.fromCharCode(bytes[i] as number);
  return s;
}

/** A cursor over bytes that reads PDF objects. */
export class Reader {
  pos: number;
  constructor(
    readonly bytes: Uint8Array,
    pos = 0,
  ) {
    this.pos = pos;
  }

  get ende(): boolean {
    return this.pos >= this.bytes.length;
  }

  private b(offset = 0): number | undefined {
    return this.bytes[this.pos + offset];
  }

  ueberspringeWeiss(): void {
    for (;;) {
      const c = this.b();
      if (c === undefined) return;
      if (WHITE.has(c)) {
        this.pos += 1;
        continue;
      }
      if (c === 0x25) {
        // comment to end of line
        while (this.b() !== undefined && this.b() !== 10 && this.b() !== 13) this.pos += 1;
        continue;
      }
      return;
    }
  }

  /** The next value, or `undefined` at the end of the input. */
  wert(): PdfValue | undefined {
    this.ueberspringeWeiss();
    const c = this.b();
    if (c === undefined) return undefined;
    if (c === 0x2f) return this.name();
    if (c === 0x28) return this.literal();
    if (c === 0x3c) {
      if (this.b(1) === 0x3c) return this.dict();
      return this.hex();
    }
    if (c === 0x5b) return this.array();
    if (c === 0x5d || c === 0x3e || c === 0x29 || c === 0x7b || c === 0x7d) {
      this.pos += 1;
      return { t: 'kw', v: String.fromCharCode(c) };
    }
    const word = this.wort();
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) {
      const number = Number(word);
      if (/^\d+$/.test(word)) {
        // n g R ?
        const remembered = this.pos;
        this.ueberspringeWeiss();
        const secondOne = this.wort();
        if (/^\d+$/.test(secondOne)) {
          this.ueberspringeWeiss();
          const third = this.wort();
          if (third === 'R') return { t: 'ref', n: number, g: Number(secondOne) };
        }
        this.pos = remembered;
      }
      return number;
    }
    if (word === 'true') return true;
    if (word === 'false') return false;
    if (word === 'null') return null;
    if (word === '') {
      this.pos += 1;
      return { t: 'kw', v: String.fromCharCode(c) };
    }
    return { t: 'kw', v: word };
  }

  private wort(): string {
    const start = this.pos;
    while (isRegular(this.b())) this.pos += 1;
    return latin1(this.bytes, start, this.pos);
  }

  private name(): PdfName {
    this.pos += 1;
    const start = this.pos;
    while (isRegular(this.b())) this.pos += 1;
    const raw = latin1(this.bytes, start, this.pos);
    const v = raw.replace(/#([0-9a-fA-F]{2})/g, (_, h: string) =>
      String.fromCharCode(Number.parseInt(h, 16)),
    );
    return { t: 'name', v };
  }

  private literal(): PdfString {
    this.pos += 1;
    const out: number[] = [];
    let depth = 1;
    for (;;) {
      const c = this.b();
      if (c === undefined) throw new PdfSyntaxError('Zeichenkette ohne Ende.');
      this.pos += 1;
      if (c === 0x5c) {
        const n = this.b();
        if (n === undefined) break;
        this.pos += 1;
        switch (n) {
          case 0x6e:
            out.push(10);
            break; // n
          case 0x72:
            out.push(13);
            break; // r
          case 0x74:
            out.push(9);
            break; // t
          case 0x62:
            out.push(8);
            break; // b
          case 0x66:
            out.push(12);
            break; // f
          case 0x28:
          case 0x29:
          case 0x5c:
            out.push(n);
            break;
          case 13:
            if (this.b() === 10) this.pos += 1;
            break; // line continuation
          case 10:
            break;
          default:
            if (n >= 0x30 && n <= 0x37) {
              let valueText = n - 0x30;
              for (let k = 0; k < 2; k += 1) {
                const d = this.b();
                if (d === undefined || d < 0x30 || d > 0x37) break;
                valueText = valueText * 8 + (d - 0x30);
                this.pos += 1;
              }
              out.push(valueText & 0xff);
            } else {
              out.push(n); // unknown escape: the backslash is ignored
            }
        }
        continue;
      }
      if (c === 0x28) depth += 1;
      if (c === 0x29) {
        depth -= 1;
        if (depth === 0) break;
      }
      if (c === 13) {
        // an end-of-line inside a literal is read as \n
        if (this.b() === 10) this.pos += 1;
        out.push(10);
        continue;
      }
      out.push(c);
    }
    return { t: 'str', b: Uint8Array.from(out), hex: false };
  }

  private hex(): PdfString {
    this.pos += 1;
    const digits: number[] = [];
    for (;;) {
      const c = this.b();
      if (c === undefined) throw new PdfSyntaxError('Hex-Zeichenkette ohne Ende.');
      this.pos += 1;
      if (c === 0x3e) break;
      if (WHITE.has(c)) continue;
      const h = Number.parseInt(String.fromCharCode(c), 16);
      if (Number.isNaN(h)) throw new PdfSyntaxError('Ungültiges Zeichen in Hex-Zeichenkette.');
      digits.push(h);
    }
    if (digits.length % 2 === 1) digits.push(0);
    const out = new Uint8Array(digits.length / 2);
    for (let i = 0; i < out.length; i += 1)
      out[i] = (digits[2 * i] as number) * 16 + (digits[2 * i + 1] as number);
    return { t: 'str', b: out, hex: true };
  }

  private array(): PdfValue[] {
    this.pos += 1;
    const out: PdfValue[] = [];
    for (;;) {
      this.ueberspringeWeiss();
      if (this.b() === undefined) throw new PdfSyntaxError('Array ohne Ende.');
      if (this.b() === 0x5d) {
        this.pos += 1;
        return out;
      }
      const w = this.wert();
      if (w === undefined) throw new PdfSyntaxError('Array ohne Ende.');
      out.push(w);
    }
  }

  private dict(): PdfDict {
    this.pos += 2;
    const d = new Map<string, PdfValue>();
    for (;;) {
      this.ueberspringeWeiss();
      const c = this.b();
      if (c === undefined) throw new PdfSyntaxError('Dictionary ohne Ende.');
      if (c === 0x3e && this.b(1) === 0x3e) {
        this.pos += 2;
        return { t: 'dict', d };
      }
      const keyText = this.wert();
      if (!isName(keyText)) throw new PdfSyntaxError('Dictionary-Schlüssel ist kein Name.');
      this.ueberspringeWeiss();
      if (this.b() === 0x3e && this.b(1) === 0x3e) {
        d.set(keyText.v, null);
        continue;
      }
      const w = this.wert();
      if (w === undefined) throw new PdfSyntaxError('Dictionary ohne Ende.');
      d.set(keyText.v, w);
    }
  }

  /** Skip the end-of-line after the `stream` keyword (CRLF or LF). */
  nachStreamZeile(): void {
    if (this.b() === 13 && this.b(1) === 10) this.pos += 2;
    else if (this.b() === 10 || this.b() === 13) this.pos += 1;
  }
}

/** First index of `muster` (ASCII) in `bytes` at or after `ab`, or -1. */
export function search(bytes: Uint8Array, pattern: string, from = 0): number {
  const m = Array.from(pattern, (c) => c.charCodeAt(0));
  const firstEntry = m[0] as number;
  outer: for (let i = from; i <= bytes.length - m.length; i += 1) {
    if (bytes[i] !== firstEntry) continue;
    for (let k = 1; k < m.length; k += 1) if (bytes[i + k] !== m[k]) continue outer;
    return i;
  }
  return -1;
}

/** Last index of `muster` (ASCII) in `bytes`, or -1. */
export function searchBackwards(bytes: Uint8Array, pattern: string): number {
  const m = Array.from(pattern, (c) => c.charCodeAt(0));
  outer: for (let i = bytes.length - m.length; i >= 0; i -= 1) {
    for (let k = 0; k < m.length; k += 1) if (bytes[i + k] !== m[k]) continue outer;
    return i;
  }
  return -1;
}
