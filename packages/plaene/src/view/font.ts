import {
  isDict,
  isKeyword,
  isName,
  isStream,
  isString,
  Reader,
  type PdfDict,
  type PdfDocument,
  type PdfValue,
  winAnsi,
} from '@lv-studio/leselv';

/**
 * Fonts, read only as far as an honest decoding goes.
 *
 * 1. A `/ToUnicode` CMap wins for every font — simple or composite. Its code
 *    lengths come from `codespacerange`.
 * 2. A simple font with `/WinAnsiEncoding` → Windows-1252.
 * 3. A simple font with an `/Encoding` dictionary: `/Differences` glyph names
 *    from a short table; a name not in it is reported, never guessed.
 * 4. A simple font without encoding: ASCII (0x20–0x7E) is read — the standard
 *    encodings agree there except for the two quote glyphs, which is noted —
 *    and anything above is reported.
 * 5. A composite (Type0) font without ToUnicode is **not** read: its codes
 *    mean glyph ids, not letters.
 */

export interface Font {
  name: string;
  /** `/BaseFont`, `null` when the font has none. */
  basis: string | null;
  /** `null` when the font cannot be read; `grund` then says why. */
  dekodiere: ((bytes: Uint8Array) => { text: string; unbekannt: number }) | null;
  grund: string | null;
  kodierung: 'ToUnicode' | 'WinAnsiEncoding' | 'Differences' | 'ASCII';
  /** Byte length of one code (2 for most Type0 fonts). */
  codeLaenge: (bytes: Uint8Array, pos: number) => number;
  /** Glyph advance in text space units (1/1000), `null` when the font has no widths. */
  breite: (code: number) => number | null;
}

/** Glyph names → characters, for `/Differences` (the names German plans use). */
const GLYPHS: Record<string, string> = {
  space: ' ',
  adieresis: 'ä',
  odieresis: 'ö',
  udieresis: 'ü',
  Adieresis: 'Ä',
  Odieresis: 'Ö',
  Udieresis: 'Ü',
  germandbls: 'ß',
  twosuperior: '²',
  threesuperior: '³',
  degree: '°',
  endash: '–',
  emdash: '—',
  quoteright: '’',
  quoteleft: '‘',
  quotedblbase: '„',
  quotedblleft: '“',
  quotedblright: '”',
  bullet: '•',
  multiply: '×',
  plusminus: '±',
  periodcentered: '·',
  Euro: '€',
  section: '§',
  eacute: 'é',
  egrave: 'è',
  agrave: 'à',
  ccedilla: 'ç',
  diameter: '⌀',
  Oslash: 'Ø',
  oslash: 'ø',
  mu: 'µ',
  minus: '−',
  slash: '/',
  hyphen: '-',
  period: '.',
  comma: ',',
  colon: ':',
  semicolon: ';',
  parenleft: '(',
  parenright: ')',
  zero: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
};

function glyphChar(name: string): string | null {
  if (GLYPHS[name] !== undefined) return GLYPHS[name];
  if (/^[A-Za-z]$/.test(name)) return name;
  const uni = /^uni([0-9A-F]{4})$/.exec(name);
  if (uni) return String.fromCharCode(Number.parseInt(uni[1] as string, 16));
  return null;
}

function bytesToNumber(b: Uint8Array): number {
  let v = 0;
  for (const x of b) v = v * 256 + x;
  return v;
}

function utf16(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i + 1 < b.length; i += 2) {
    s += String.fromCharCode(((b[i] as number) << 8) | (b[i + 1] as number));
  }
  return s;
}

export interface CMap {
  /** Code-space ranges: byte length and bounds. */
  bereiche: { laenge: number; von: number; bis: number }[];
  zuordnung: Map<string, string>;
}

const keyText = (lengthValue: number, code: number) => `${lengthValue}:${code}`;

/** A ToUnicode CMap (bfchar, bfrange in both forms, codespacerange). */
export function readCMap(data: Uint8Array): CMap {
  const l = new Reader(data, 0);
  const regions: CMap['bereiche'] = [];
  const assignment = new Map<string, string>();
  const stack: PdfValue[] = [];
  for (;;) {
    let w: PdfValue | undefined;
    try {
      w = l.wert();
    } catch {
      l.pos += 1;
      continue;
    }
    if (w === undefined) break;
    if (!isKeyword(w)) {
      stack.push(w);
      continue;
    }
    if (w.v === 'endcodespacerange') {
      for (let i = 0; i + 1 < stack.length; i += 2) {
        const a = stack[i];
        const b = stack[i + 1];
        if (isString(a) && isString(b))
          regions.push({ laenge: a.b.length, von: bytesToNumber(a.b), bis: bytesToNumber(b.b) });
      }
    } else if (w.v === 'endbfchar') {
      for (let i = 0; i + 1 < stack.length; i += 2) {
        const a = stack[i];
        const b = stack[i + 1];
        if (isString(a) && isString(b))
          assignment.set(keyText(a.b.length, bytesToNumber(a.b)), utf16(b.b));
      }
    } else if (w.v === 'endbfrange') {
      for (let i = 0; i + 2 < stack.length; i += 3) {
        const a = stack[i];
        const b = stack[i + 1];
        const z = stack[i + 2];
        if (!isString(a) || !isString(b)) continue;
        const from = bytesToNumber(a.b);
        const until = bytesToNumber(b.b);
        if (until - from > 65535) continue;
        for (let c = from; c <= until; c += 1) {
          if (isString(z)) {
            // increment the last UTF-16 unit
            const base = utf16(z.b);
            const last = base.charCodeAt(base.length - 1) + (c - from);
            assignment.set(
              keyText(a.b.length, c),
              base.slice(0, -1) + String.fromCharCode(last),
            );
          } else if (Array.isArray(z)) {
            const e = z[c - from];
            if (isString(e)) assignment.set(keyText(a.b.length, c), utf16(e.b));
          }
        }
      }
    }
    if (w.v.startsWith('end') || w.v.startsWith('begin')) stack.length = 0;
  }
  return { bereiche: regions, zuordnung: assignment };
}

function cmapCodeLength(cmap: CMap, bytes: Uint8Array, pos: number): number {
  if (cmap.bereiche.length === 0) return 1;
  const lengths = [...new Set(cmap.bereiche.map((b) => b.laenge))].sort((a, b) => a - b);
  for (const n of lengths) {
    if (pos + n > bytes.length) break;
    const code = bytesToNumber(bytes.subarray(pos, pos + n));
    if (cmap.bereiche.some((b) => b.laenge === n && code >= b.von && code <= b.bis)) return n;
  }
  return lengths[0] ?? 1;
}

async function widthsTable(
  doc: PdfDocument,
  f: PdfDict,
): Promise<(code: number) => number | null> {
  const widths = await doc.objekt(f.d.get('Widths'));
  const first = await doc.objekt(f.d.get('FirstChar'));
  if (Array.isArray(widths) && typeof first === 'number') {
    const w: PdfValue[] = [];
    for (const x of widths) w.push(await doc.objekt(x));
    return (code) => {
      const v = w[code - first];
      return typeof v === 'number' ? v : null;
    };
  }
  // Type0: /DescendantFonts [ << /W [...] /DW n >> ]
  const desc = await doc.objekt(f.d.get('DescendantFonts'));
  const d0 = Array.isArray(desc) ? await doc.objekt(desc[0]) : null;
  if (isDict(d0)) {
    const dw = await doc.objekt(d0.d.get('DW'));
    const defaultValue = typeof dw === 'number' ? dw : 1000;
    const wArr = await doc.objekt(d0.d.get('W'));
    const table = new Map<number, number>();
    if (Array.isArray(wArr)) {
      let i = 0;
      while (i < wArr.length) {
        const c = wArr[i];
        const n = wArr[i + 1];
        if (typeof c !== 'number') break;
        if (Array.isArray(n)) {
          n.forEach((v, k) => {
            if (typeof v === 'number') table.set(c + k, v);
          });
          i += 2;
        } else if (typeof n === 'number' && typeof wArr[i + 2] === 'number') {
          for (let k = c; k <= n; k += 1) table.set(k, wArr[i + 2] as number);
          i += 3;
        } else break;
      }
    }
    return (code) => table.get(code) ?? defaultValue;
  }
  return () => null;
}

export async function readFont(
  doc: PdfDocument,
  name: string,
  value: PdfValue | undefined,
): Promise<Font> {
  const f = await doc.objekt(value);
  const oneByte = () => 1;
  if (!isDict(f)) {
    return {
      name,
      basis: null,
      dekodiere: null,
      grund: `Schrift /${name} nicht gefunden`,
      kodierung: 'ASCII',
      codeLaenge: oneByte,
      breite: () => null,
    };
  }
  const bf = f.d.get('BaseFont');
  const base = isName(bf) ? bf.v : null;
  const typ0 = isName(f.d.get('Subtype'), 'Type0');
  const width = await widthsTable(doc, f);
  const tu = await doc.objekt(f.d.get('ToUnicode'));
  if (isStream(tu)) {
    try {
      const cmap = readCMap(await doc.streamDaten(tu));
      const lengthValue = (b: Uint8Array, p: number) => cmapCodeLength(cmap, b, p);
      return {
        name,
        basis: base,
        kodierung: 'ToUnicode',
        grund: null,
        codeLaenge: lengthValue,
        breite: width,
        dekodiere: (bytes) => {
          let text = '';
          let unknown = 0;
          for (let p = 0; p < bytes.length; ) {
            const n = lengthValue(bytes, p);
            const code = bytesToNumber(bytes.subarray(p, p + n));
            const z = cmap.zuordnung.get(keyText(n, code));
            if (z === undefined) {
              text += '�';
              unknown += 1;
            } else text += z;
            p += n;
          }
          return { text, unbekannt: unknown };
        },
      };
    } catch (error) {
      return {
        name,
        basis: base,
        dekodiere: null,
        grund: `ToUnicode-Tabelle von /${name} unlesbar (${error instanceof Error ? error.message : String(error)})`,
        kodierung: 'ToUnicode',
        codeLaenge: typ0 ? () => 2 : oneByte,
        breite: width,
      };
    }
  }
  if (typ0) {
    return {
      name,
      basis: base,
      dekodiere: null,
      grund: `zusammengesetzte Schrift /${name} (Type0) ohne ToUnicode-Tabelle — Codes sind Glyphennummern, keine Buchstaben`,
      kodierung: 'ToUnicode',
      codeLaenge: () => 2,
      breite: width,
    };
  }
  const enc = await doc.objekt(f.d.get('Encoding'));
  if (isName(enc, 'WinAnsiEncoding')) {
    return {
      name,
      basis: base,
      kodierung: 'WinAnsiEncoding',
      grund: null,
      codeLaenge: oneByte,
      breite: width,
      dekodiere: (b) => ({ text: winAnsi(b), unbekannt: 0 }),
    };
  }
  const differences = new Map<number, string | null>();
  let baseWinAnsi = false;
  if (isDict(enc)) {
    baseWinAnsi = isName(await doc.objekt(enc.d.get('BaseEncoding')), 'WinAnsiEncoding');
    const diff = await doc.objekt(enc.d.get('Differences'));
    if (Array.isArray(diff)) {
      let code = 0;
      for (const d of diff) {
        if (typeof d === 'number') code = d;
        else if (isName(d)) {
          differences.set(code, glyphChar(d.v));
          code += 1;
        }
      }
    }
  }
  return {
    name,
    basis: base,
    kodierung: differences.size > 0 ? 'Differences' : baseWinAnsi ? 'WinAnsiEncoding' : 'ASCII',
    grund: null,
    codeLaenge: oneByte,
    breite: width,
    dekodiere: (bytes) => {
      let text = '';
      let unknown = 0;
      for (const b of bytes) {
        if (differences.has(b)) {
          const z = differences.get(b);
          if (z === null || z === undefined) {
            text += '�';
            unknown += 1;
          } else text += z;
        } else if (baseWinAnsi) text += winAnsi(Uint8Array.of(b));
        else if (b >= 0x20 && b <= 0x7e) text += String.fromCharCode(b);
        else {
          text += '�';
          unknown += 1;
        }
      }
      return { text, unbekannt: unknown };
    },
  };
}
