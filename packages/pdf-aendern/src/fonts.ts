import { PDFArray, PDFDict, PDFName, PDFNumber, type PDFObject, PDFRawStream } from '@cantoo/pdf-lib';
import { contentOps, type Operand } from './content.js';
import { decodeStreamData } from './streams.js';

/**
 * How the bytes of a shown string become text, for the redaction's checks (9.10): through the font's `ToUnicode` map
 * (9.10.3: `bfchar`, `bfrange` of both forms, code lengths from `codespacerange`), else through its encoding's
 * `Differences` by glyph name (a small glyph list: letters, digits, umlauts and accented letters, ligatures; an
 * accented letter is its base letter, as the matching drops diacritics anyway), else as Latin-1. pdf.js reads drawn
 * text better (`readBackWith`); this reading is the second net, for text no reader shows: outside the crop box, under a
 * clip, in a glyph procedure, in a form drawn by nobody. Pure.
 */

export type FontReading = (codes: Uint8Array) => string;

const latin1 = (b: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return s;
};

const utf16be = (b: Uint8Array): string => {
  let s = '';
  for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(((b[i] as number) << 8) | (b[i + 1] as number));
  return s;
};

const bytesToNumber = (b: Uint8Array): number => b.reduce((v, x) => v * 256 + x, 0);

/** A ToUnicode CMap: code (by its byte length) → text. */
interface UnicodeMap {
  lengths: number[];
  map: Map<string, string>;
}

const key = (len: number, code: number) => `${len}:${code}`;

/** Read a ToUnicode CMap's bytes (see the file's comment). */
export function parseToUnicode(bytes: Uint8Array): UnicodeMap {
  const ops = contentOps(bytes);
  const map = new Map<string, string>();
  const lengths = new Set<number>();
  const dst = (o: Operand | undefined): string | null => (o?.k === 'str' ? utf16be(o.v) : o?.k === 'name' ? glyphText(o.v) : null);
  for (const { op, operands } of ops) {
    if (op === 'endcodespacerange') {
      for (let i = 0; i + 1 < operands.length; i += 2) {
        const lo = operands[i];
        if (lo?.k === 'str' && lo.v.length > 0) lengths.add(lo.v.length);
      }
    } else if (op === 'endbfchar') {
      for (let i = 0; i + 1 < operands.length; i += 2) {
        const src = operands[i];
        const d = dst(operands[i + 1]);
        if (src?.k === 'str' && src.v.length > 0 && d !== null) {
          lengths.add(src.v.length);
          map.set(key(src.v.length, bytesToNumber(src.v)), d);
        }
      }
    } else if (op === 'endbfrange') {
      for (let i = 0; i + 2 < operands.length; i += 3) {
        const lo = operands[i];
        const hi = operands[i + 1];
        const d = operands[i + 2];
        if (lo?.k !== 'str' || hi?.k !== 'str' || lo.v.length === 0) continue;
        const len = lo.v.length;
        lengths.add(len);
        const a = bytesToNumber(lo.v);
        const z = Math.min(bytesToNumber(hi.v), a + 0xffff);
        if (d?.k === 'arr') {
          d.v.forEach((x, k) => {
            const t = dst(x);
            if (t !== null && a + k <= z) map.set(key(len, a + k), t);
          });
        } else if (d?.k === 'str' && d.v.length > 0) {
          // the last byte of the destination counts up
          const base = Array.from(d.v);
          for (let c = a; c <= z; c += 1) {
            const v = base.slice();
            v[v.length - 1] = ((base[base.length - 1] as number) + (c - a)) & 0xff;
            map.set(key(len, c), utf16be(Uint8Array.from(v)));
          }
        }
      }
    }
  }
  return { lengths: [...lengths].sort((x, y) => y - x), map };
}

/** Text of `codes` through a ToUnicode map: the longest code length that maps first; an unmapped code read by `fallback` (a simple font's encoding, as pdf.js does), or skipped. */
function throughMap(m: UnicodeMap, codes: Uint8Array, fallback: FontReading | null): string {
  let s = '';
  const lengths = m.lengths.length > 0 ? m.lengths : [1];
  let i = 0;
  while (i < codes.length) {
    let done = false;
    for (const len of lengths) {
      if (i + len > codes.length) continue;
      const t = m.map.get(key(len, bytesToNumber(codes.subarray(i, i + len))));
      if (t !== undefined) {
        s += t;
        i += len;
        done = true;
        break;
      }
    }
    if (!done) {
      const len = Math.min(...lengths);
      if (fallback) s += fallback(codes.subarray(i, i + len));
      i += len;
    }
  }
  return s;
}

const DIGITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const ACCENTS = /^([A-Za-z])(acute|grave|circumflex|dieresis|tilde|ring|cedilla|caron|macron|breve|dotaccent|ogonek|hungarumlaut|slash|stroke|commaaccent)$/;
const NAMED: Record<string, string> = { space: ' ', hyphen: '-', period: '.', comma: ',', germandbls: 'ß', ae: 'ae', AE: 'AE', oe: 'oe', OE: 'OE', fi: 'fi', fl: 'fl', ff: 'ff', ffi: 'ffi', ffl: 'ffl', dotlessi: 'i', at: '@', ampersand: '&', slash: '/', underscore: '_', nbspace: ' ' };

/** The text of a glyph name (a few of the Adobe Glyph List's names, `uniXXXX` and `uXXXX`); empty when not known. */
export function glyphText(name: string): string {
  if (/^[A-Za-z]$/.test(name)) return name;
  const d = DIGITS.indexOf(name);
  if (d >= 0) return String(d);
  if (NAMED[name] !== undefined) return NAMED[name] as string;
  const a = ACCENTS.exec(name);
  if (a) return a[1] as string;
  const uni = /^uni([0-9A-Fa-f]{4})+$/.exec(name);
  if (uni) return (name.slice(3).match(/.{4}/g) ?? []).map((h) => String.fromCharCode(Number.parseInt(h, 16))).join('');
  const u = /^u([0-9A-Fa-f]{4,6})$/.exec(name);
  if (u) return String.fromCodePoint(Number.parseInt(u[1] as string, 16));
  return '';
}

/** The text of a simple font's codes through its `Differences` (by glyph name), other codes as Latin-1. */
function throughDifferences(diff: Map<number, string>, codes: Uint8Array): string {
  let s = '';
  for (const c of codes) {
    const g = diff.get(c);
    s += g !== undefined ? glyphText(g) : String.fromCharCode(c);
  }
  return s;
}

/** How many readings `fontReadings` gives, always (so the readings of a stream's strings can be joined channel by channel). */
export const READINGS = 2;

/**
 * The readings of a font worth matching (see the file's comment), `READINGS` of them: the best one (ToUnicode, else
 * Differences, else Latin-1) and the Differences reading when the font has both. A composite font (Type0) without a
 * ToUnicode map has no reading here (its codes are glyph numbers: read as letters they would find terms by chance);
 * pdf.js's drawn text is the only reading of it.
 */
export function fontReadings(font: PDFDict | undefined): FontReading[] {
  let tuReading: FontReading | null = null;
  let diffReading: FontReading | null = null;
  const composite = font?.lookup(PDFName.of('Subtype')) === PDFName.of('Type0');
  if (font) {
    const tu = font.lookup(PDFName.of('ToUnicode'));
    if (tu instanceof PDFRawStream) {
      const d = decodeStreamData(tu);
      if (d.ok) {
        const m = parseToUnicode(d.bytes);
        if (m.map.size > 0) tuReading = (codes) => throughMap(m, codes, composite ? null : (c) => (diffReading ?? latin1)(c));
      }
    }
    const enc = font.lookup(PDFName.of('Encoding'));
    if (enc instanceof PDFDict) {
      const diffs = enc.lookup(PDFName.of('Differences'));
      if (diffs instanceof PDFArray) {
        const diff = new Map<number, string>();
        let code = 0;
        for (const x of diffs.asArray()) {
          const v = font.context.lookup(x) as PDFObject | undefined;
          if (v instanceof PDFNumber) code = v.asNumber();
          else if (v instanceof PDFName) diff.set(code++, v.decodeText());
        }
        if (diff.size > 0) diffReading = (codes) => throughDifferences(diff, codes);
      }
    }
  }
  const none: FontReading = () => '';
  const best = tuReading ?? (composite ? none : (diffReading ?? latin1));
  return [best, tuReading && diffReading ? diffReading : best];
}

/** The bytes of a string read as UTF-16BE (for a text string with its byte order mark). */
export const utf16beText = utf16be;
