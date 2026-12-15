/**
 * A content stream read as tokens (ISO 32000-1, 7.2 and 7.8.2), not by patterns over its bytes: what a page or a form
 * really draws, and the strings it holds. Comments (`% /Fa Do`) are skipped, a string is read with all its escapes
 * (octal, `\` at a line's end, nested parentheses), a hex string in any case and with white space, a name with its `#xx`
 * escapes; an inline image's data (`BI … ID … EI`) is stepped over. Lenient like a reader: what is not understood is
 * skipped, never thrown. Pure; used by the redaction (`redact.ts`) and its checks (`scan.ts`).
 */

export type Operand =
  | { k: 'num'; v: number }
  | { k: 'name'; v: string }
  | { k: 'str'; v: Uint8Array; hex: boolean }
  | { k: 'arr'; v: Operand[] }
  | { k: 'dict'; v: [string, Operand][] }
  | { k: 'kw'; v: string };

export interface ContentOp {
  op: string;
  operands: Operand[];
}

const isWhite = (b: number): boolean => b === 0 || b === 9 || b === 10 || b === 12 || b === 13 || b === 32;
const isDelim = (b: number): boolean => b === 0x28 || b === 0x29 || b === 0x3c || b === 0x3e || b === 0x5b || b === 0x5d || b === 0x7b || b === 0x7d || b === 0x2f || b === 0x25;
const isRegular = (b: number): boolean => !isWhite(b) && !isDelim(b);
const hexVal = (b: number): number => (b >= 0x30 && b <= 0x39 ? b - 0x30 : b >= 0x41 && b <= 0x46 ? b - 0x37 : b >= 0x61 && b <= 0x66 ? b - 0x57 : -1);

const latin1 = (b: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return s;
};

type Token = Operand | { k: 'op'; v: string } | { k: 'open'; v: '[' | '<<' } | { k: 'close'; v: ']' | '>>' };

/** Read the tokens of `b` (see the file's comment); calls `emit` for each, in order. */
function lex(b: Uint8Array, emit: (t: Token, end: number) => number | undefined): void {
  let i = 0;
  const n = b.length;
  while (i < n) {
    const c = b[i] as number;
    if (isWhite(c)) {
      i += 1;
      continue;
    }
    if (c === 0x25) {
      while (i < n && b[i] !== 10 && b[i] !== 13) i += 1;
      continue;
    }
    if (c === 0x28) {
      // a literal string (7.3.4.2)
      const out: number[] = [];
      let depth = 1;
      i += 1;
      while (i < n && depth > 0) {
        const d = b[i] as number;
        if (d === 0x5c) {
          const e = b[i + 1];
          i += 2;
          if (e === undefined) break;
          if (e >= 0x30 && e <= 0x37) {
            let v = e - 0x30;
            for (let k = 0; k < 2 && (b[i] as number) >= 0x30 && (b[i] as number) <= 0x37; k += 1) v = v * 8 + ((b[i++] as number) - 0x30);
            out.push(v & 0xff);
          } else if (e === 0x6e) out.push(10);
          else if (e === 0x72) out.push(13);
          else if (e === 0x74) out.push(9);
          else if (e === 0x62) out.push(8);
          else if (e === 0x66) out.push(12);
          else if (e === 13) {
            if (b[i] === 10) i += 1;
          } else if (e === 10) {
            /* a line continued */
          } else out.push(e);
          continue;
        }
        if (d === 0x28) depth += 1;
        else if (d === 0x29) {
          depth -= 1;
          if (depth === 0) {
            i += 1;
            break;
          }
        }
        out.push(d);
        i += 1;
      }
      const at = emit({ k: 'str', v: Uint8Array.from(out), hex: false }, i);
      if (at !== undefined) i = at;
      continue;
    }
    if (c === 0x3c) {
      if (b[i + 1] === 0x3c) {
        i += 2;
        emit({ k: 'open', v: '<<' }, i);
        continue;
      }
      // a hex string (7.3.4.3): any case, white space ignored, an odd last digit followed by 0
      const out: number[] = [];
      let hi = -1;
      i += 1;
      while (i < n && b[i] !== 0x3e) {
        const v = hexVal(b[i] as number);
        i += 1;
        if (v < 0) continue;
        if (hi < 0) hi = v;
        else {
          out.push(hi * 16 + v);
          hi = -1;
        }
      }
      if (hi >= 0) out.push(hi * 16);
      i += 1;
      emit({ k: 'str', v: Uint8Array.from(out), hex: true }, i);
      continue;
    }
    if (c === 0x3e) {
      i += b[i + 1] === 0x3e ? 2 : 1;
      emit({ k: 'close', v: '>>' }, i);
      continue;
    }
    if (c === 0x5b) {
      i += 1;
      emit({ k: 'open', v: '[' }, i);
      continue;
    }
    if (c === 0x5d) {
      i += 1;
      emit({ k: 'close', v: ']' }, i);
      continue;
    }
    if (c === 0x7b || c === 0x7d || c === 0x29) {
      i += 1;
      continue;
    }
    if (c === 0x2f) {
      // a name (7.3.5), its #xx escapes undone
      const out: number[] = [];
      i += 1;
      while (i < n && isRegular(b[i] as number)) {
        const d = b[i] as number;
        if (d === 0x23 && hexVal(b[i + 1] ?? 0) >= 0 && hexVal(b[i + 2] ?? 0) >= 0) {
          out.push(hexVal(b[i + 1] as number) * 16 + hexVal(b[i + 2] as number));
          i += 3;
        } else {
          out.push(d);
          i += 1;
        }
      }
      emit({ k: 'name', v: latin1(Uint8Array.from(out)) }, i);
      continue;
    }
    // a number or a keyword (an operator, true, false, null)
    const start = i;
    while (i < n && isRegular(b[i] as number)) i += 1;
    const word = latin1(b.subarray(start, i));
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) emit({ k: 'num', v: Number(word) }, i);
    else if (word === 'true' || word === 'false' || word === 'null') emit({ k: 'kw', v: word }, i);
    else {
      const at = emit({ k: 'op', v: word }, i);
      if (at !== undefined) i = at;
    }
  }
}

/** Components per sample of an inline image's colour space when the content says it (Table 94); `null`: a named one. */
const INLINE_COMPONENTS: Readonly<Record<string, number>> = { G: 1, DeviceGray: 1, RGB: 3, DeviceRGB: 3, CMYK: 4, DeviceCMYK: 4, I: 1, Indexed: 1 };

/**
 * The length of an unfiltered inline image's data from its dictionary (8.9.7, Table 93: `W`, `H`, `BPC`, `CS`, or
 * `IM` for a mask: rows of whole bytes); `null` when filtered or not readable from the dictionary alone.
 */
function inlineDataLength(dict: readonly [string, Operand][]): number | null {
  const get = (...keys: string[]) => dict.find(([k]) => keys.includes(k))?.[1];
  if (get('F', 'Filter')) return null;
  const num = (o: Operand | undefined) => (o?.k === 'num' && Number.isInteger(o.v) && o.v > 0 ? o.v : null);
  const w = num(get('W', 'Width'));
  const h = num(get('H', 'Height'));
  const mask = get('IM', 'ImageMask');
  const isMask = mask?.k === 'kw' && mask.v === 'true';
  const bpc = isMask ? 1 : num(get('BPC', 'BitsPerComponent'));
  const cs = get('CS', 'ColorSpace');
  const comps = isMask ? 1 : cs?.k === 'name' ? (INLINE_COMPONENTS[cs.v] ?? null) : cs?.k === 'arr' && cs.v[0]?.k === 'name' && (cs.v[0].v === 'I' || cs.v[0].v === 'Indexed') ? 1 : null;
  if (w === null || h === null || bpc === null || comps === null) return null;
  return h * Math.ceil((w * comps * bpc) / 8);
}

/**
 * Where an inline image's data (after `ID` and one white-space byte) ends, and where its `EI` ends; `n` when none.
 * Unfiltered, the dictionary says how many bytes the data has (8.9.7): `EI` must follow them (after white space).
 * Otherwise, or when it does not, the first `EI` followed by white space, a delimiter or the end — as pdf.js reads it,
 * which does not ask for white space before `EI` either (`<01>EI` ends there). Readers still differ in places (pdf.js
 * also looks at the bytes after `EI`): the pixel proof counts what pdf.js reads against this reading.
 */
function inlineImageEnd(b: Uint8Array, from: number, dict: readonly [string, Operand][] = []): { data: number; after: number } {
  const n = b.length;
  /** `EI` after the data ending at `end` (white space between): where it ends, or `null`. */
  const eiAfter = (end: number): number | null => {
    let i = end;
    while (i < n && isWhite(b[i] as number)) i += 1;
    return b[i] === 0x45 && b[i + 1] === 0x49 && (i + 2 >= n || isWhite(b[i + 2] as number) || isDelim(b[i + 2] as number)) ? i + 2 : null;
  };
  const len = inlineDataLength(dict);
  if (len !== null && from + len <= n) {
    const after = eiAfter(from + len);
    if (after !== null) return { data: from + len, after };
  }
  // ASCII filters end their data with their own end marker (7.4.2, 7.4.3), as pdf.js reads them
  const filter = dict.find(([k]) => k === 'F' || k === 'Filter')?.[1];
  const first = filter?.k === 'name' ? filter.v : filter?.k === 'arr' && filter.v[0]?.k === 'name' ? filter.v[0].v : null;
  const marker = first === 'AHx' || first === 'ASCIIHexDecode' ? [0x3e] : first === 'A85' || first === 'ASCII85Decode' ? [0x7e, 0x3e] : null;
  if (marker) {
    for (let i = from; i + marker.length <= n; i += 1) {
      if (!marker.every((m, k) => b[i + k] === m)) continue;
      const after = eiAfter(i + marker.length);
      if (after !== null) return { data: i + marker.length, after };
      break;
    }
  }
  for (let i = from; i < n - 1; i += 1) {
    if (b[i] === 0x45 && b[i + 1] === 0x49 && (i + 2 >= n || isWhite(b[i + 2] as number) || isDelim(b[i + 2] as number))) return { data: i, after: i + 2 };
  }
  return { data: n, after: n };
}

/** The operators of a content stream with their operands, in order (see the file's comment). An inline image is one `BI` with its dictionary as operands. */
export function contentOps(b: Uint8Array): ContentOp[] {
  return readOps(b, null);
}

/** Where an operator stands in its content stream's bytes: from the end of the operator before it (its operands, white space and comments) to the end of its own keyword. */
export interface OpSpan {
  start: number;
  end: number;
}

/** The operators of a content stream (`contentOps`) and, for each, where it stands in the bytes (`OpSpan`): to rewrite a stream around its operators. */
export function contentOpSpans(b: Uint8Array): { ops: ContentOp[]; spans: OpSpan[] } {
  const spans: OpSpan[] = [];
  return { ops: readOps(b, spans), spans };
}

function readOps(b: Uint8Array, spans: OpSpan[] | null): ContentOp[] {
  let last = 0;
  const ops: ContentOp[] = [];
  let operands: Operand[] = [];
  const stack: { kind: '[' | '<<'; items: Operand[] }[] = [];
  let inlineDict: Operand[] | null = null;
  const push = (o: Operand) => {
    const top = stack[stack.length - 1];
    if (top) top.items.push(o);
    else if (inlineDict) inlineDict.push(o);
    else operands.push(o);
  };
  lex(b, (t, end) => {
    if (t.k === 'open') {
      stack.push({ kind: t.v, items: [] });
      return undefined;
    }
    if (t.k === 'close') {
      const top = stack.pop();
      if (!top) return undefined;
      if (top.kind === '[') push({ k: 'arr', v: top.items });
      else push({ k: 'dict', v: pairs(top.items) });
      return undefined;
    }
    if (t.k !== 'op') {
      push(t);
      return undefined;
    }
    if (stack.length > 0) {
      // an operator inside an array or a dictionary is malformed: the open ones close here
      while (stack.length > 0) {
        const top = stack.pop() as { kind: '[' | '<<'; items: Operand[] };
        push(top.kind === '[' ? { k: 'arr', v: top.items } : { k: 'dict', v: pairs(top.items) });
      }
    }
    if (t.v === 'BI') {
      inlineDict = [];
      return undefined;
    }
    if (t.v === 'ID' && inlineDict) {
      const dict = pairs(inlineDict);
      inlineDict = null;
      const { after } = inlineImageEnd(b, end + 1, dict);
      ops.push({ op: 'BI', operands: [{ k: 'dict', v: dict }] });
      spans?.push({ start: last, end: after });
      last = after;
      operands = [];
      return after;
    }
    ops.push({ op: t.v, operands });
    spans?.push({ start: last, end });
    last = end;
    operands = [];
    return undefined;
  });
  return ops;
}

function pairs(items: Operand[]): [string, Operand][] {
  const out: [string, Operand][] = [];
  for (let i = 0; i + 1 < items.length; i += 2) {
    const k = items[i] as Operand;
    if (k.k === 'name') out.push([k.v, items[i + 1] as Operand]);
  }
  return out;
}

/** The resource names a content stream uses, by resource kind (Table 33): what it really draws, read from its operators. */
export interface ResourceUse {
  XObject: Set<string>;
  Font: Set<string>;
  ExtGState: Set<string>;
  Shading: Set<string>;
  Pattern: Set<string>;
  ColorSpace: Set<string>;
  Properties: Set<string>;
}

export const RESOURCE_KINDS = ['XObject', 'Font', 'ExtGState', 'Shading', 'Pattern', 'ColorSpace', 'Properties'] as const;

export const emptyUse = (): ResourceUse => ({ XObject: new Set(), Font: new Set(), ExtGState: new Set(), Shading: new Set(), Pattern: new Set(), ColorSpace: new Set(), Properties: new Set() });

const DEVICE_SPACES = new Set(['DeviceGray', 'DeviceRGB', 'DeviceCMYK', 'Pattern', 'G', 'RGB', 'CMYK', 'I', 'Indexed']);

/** Add what `ops` use to `into` (see `ResourceUse`). */
export function resourcesUsed(ops: readonly ContentOp[], into: ResourceUse = emptyUse()): ResourceUse {
  const lastName = (o: readonly Operand[]): string | null => {
    const x = o[o.length - 1];
    return x && x.k === 'name' ? x.v : null;
  };
  const firstName = (o: readonly Operand[]): string | null => {
    const x = o[0];
    return x && x.k === 'name' ? x.v : null;
  };
  for (const { op, operands } of ops) {
    const add = (kind: keyof ResourceUse, name: string | null) => {
      if (name !== null) into[kind].add(name);
    };
    switch (op) {
      case 'Do':
        add('XObject', lastName(operands));
        break;
      case 'Tf':
        add('Font', firstName(operands));
        break;
      case 'gs':
        add('ExtGState', lastName(operands));
        break;
      case 'sh':
        add('Shading', lastName(operands));
        break;
      case 'scn':
      case 'SCN':
        add('Pattern', lastName(operands));
        break;
      case 'cs':
      case 'CS': {
        const n = lastName(operands);
        if (n !== null && !DEVICE_SPACES.has(n)) add('ColorSpace', n);
        break;
      }
      case 'BDC':
      case 'DP': {
        const p = operands[1];
        if (p && p.k === 'name') add('Properties', p.v);
        break;
      }
      case 'BI': {
        const d = operands[0];
        if (d && d.k === 'dict') for (const [k, v] of d.v) if ((k === 'CS' || k === 'ColorSpace') && v.k === 'name' && !DEVICE_SPACES.has(v.v)) add('ColorSpace', v.v);
        break;
      }
      default:
        break;
    }
  }
  return into;
}

/** The text-showing operators (9.4.3) and where their string or array stands. */
export const SHOW_TEXT = new Set(['Tj', 'TJ', "'", '"']);

/** Every string and every name in `operands`, nested (for the strings a content stream holds beyond the text it shows). */
export function operandStrings(operands: readonly Operand[], strings: Uint8Array[] = [], names: string[] = []): { strings: Uint8Array[]; names: string[] } {
  for (const o of operands) {
    if (o.k === 'str') strings.push(o.v);
    else if (o.k === 'name') names.push(o.v);
    else if (o.k === 'arr') operandStrings(o.v, strings, names);
    else if (o.k === 'dict')
      for (const [k, v] of o.v) {
        names.push(k);
        operandStrings([v], strings, names);
      }
  }
  return { strings, names };
}

/** The strings a text-showing operator shows (a `TJ` array's strings in order). */
export function shownStrings(op: ContentOp): Uint8Array[] {
  if (!SHOW_TEXT.has(op.op)) return [];
  const last = op.operands[op.operands.length - 1];
  if (!last) return [];
  if (last.k === 'str') return [last.v];
  if (last.k === 'arr') return last.v.flatMap((x) => (x.k === 'str' ? [x.v] : []));
  return [];
}
