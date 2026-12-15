import { decodePDFRawStream, PDFArray, PDFDict, PDFName, PDFNumber, type PDFObject, PDFRawStream } from '@cantoo/pdf-lib';

/**
 * A stream's data decoded with its whole filter chain **and** each filter's decode parameters (7.4, Table 8): the
 * library's decoders (Flate, LZW with EarlyChange, ASCII85, ASCIIHex, RunLength) one by one, then the PNG predictors
 * (10–15, per row) and the TIFF predictor 2 of Table 8 (Predictor, Colors, BitsPerComponent, Columns), which the
 * library does not apply. A filter the check cannot undo (DCT, JPX, JBIG2, CCITT, Crypt other than Identity) is said by
 * name. Pure; the redaction's checks decode with it (`scan.ts`, `fonts.ts`).
 */

export type Decoded = { ok: true; bytes: Uint8Array } | { ok: false; reason: string };

const ABBREVIATIONS: Record<string, string> = { AHx: 'ASCIIHexDecode', A85: 'ASCII85Decode', LZW: 'LZWDecode', Fl: 'FlateDecode', RL: 'RunLengthDecode' };
const LIBRARY = new Set(['FlateDecode', 'LZWDecode', 'ASCII85Decode', 'ASCIIHexDecode', 'RunLengthDecode']);

const numberIn = (d: PDFDict | undefined, k: string, fallback: number): number => {
  const v = d?.lookup(PDFName.of(k));
  return v instanceof PDFNumber ? v.asNumber() : fallback;
};

/** Undo a PNG (10–15) or TIFF (2) predictor (7.4.4.4). */
export function unpredict(data: Uint8Array, parms: PDFDict | undefined): Uint8Array {
  const predictor = numberIn(parms, 'Predictor', 1);
  if (predictor <= 1) return data;
  const colors = Math.max(1, numberIn(parms, 'Colors', 1));
  const bpc = Math.max(1, numberIn(parms, 'BitsPerComponent', 8));
  const columns = Math.max(1, numberIn(parms, 'Columns', 1));
  const rowBytes = Math.ceil((colors * bpc * columns) / 8);
  const bpp = Math.max(1, Math.ceil((colors * bpc) / 8));
  if (predictor === 2) {
    if (bpc !== 8) return data;
    const out = Uint8Array.from(data);
    for (let r = 0; r < out.length; r += rowBytes) for (let i = r + bpp; i < Math.min(r + rowBytes, out.length); i += 1) out[i] = ((out[i] as number) + (out[i - bpp] as number)) & 0xff;
    return out;
  }
  const out: number[] = [];
  let prev = new Uint8Array(rowBytes);
  for (let p = 0; p < data.length; p += rowBytes + 1) {
    const type = data[p] as number;
    const row = data.subarray(p + 1, p + 1 + rowBytes);
    const cur = new Uint8Array(rowBytes);
    for (let i = 0; i < row.length; i += 1) {
      const a = i >= bpp ? (cur[i - bpp] as number) : 0;
      const b = prev[i] as number;
      const c = i >= bpp ? (prev[i - bpp] as number) : 0;
      const x = row[i] as number;
      let v: number;
      switch (type) {
        case 1:
          v = x + a;
          break;
        case 2:
          v = x + b;
          break;
        case 3:
          v = x + ((a + b) >> 1);
          break;
        case 4: {
          const pa = Math.abs(b - c);
          const pb = Math.abs(a - c);
          const pc = Math.abs(a + b - 2 * c);
          v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default:
          v = x;
      }
      cur[i] = v & 0xff;
    }
    for (let i = 0; i < row.length; i += 1) out.push(cur[i] as number);
    prev = cur;
  }
  return Uint8Array.from(out);
}

/** The filter names and decode parameters of a stream dictionary, in order (abbreviations spelled out). */
export function filterChain(dict: PDFDict): { filters: string[]; parms: (PDFDict | undefined)[] } | null {
  const f = dict.lookup(PDFName.of('Filter'));
  const p = dict.lookup(PDFName.of('DecodeParms')) ?? dict.lookup(PDFName.of('DP'));
  const names: PDFObject[] = f === undefined ? [] : f instanceof PDFArray ? f.asArray().map((x) => dict.context.lookup(x) as PDFObject) : [f];
  if (!names.every((x) => x instanceof PDFName)) return null;
  const filters = (names as PDFName[]).map((x) => ABBREVIATIONS[x.decodeText()] ?? x.decodeText());
  const parms = filters.map((_, i) => {
    const v = p instanceof PDFArray ? dict.context.lookup(p.get(i)) : i === 0 ? p : undefined;
    return v instanceof PDFDict ? v : undefined;
  });
  return { filters, parms };
}

/** Decode a stream's data (see the file's comment). Never throws. */
export function decodeStreamData(stream: PDFRawStream): Decoded {
  const chain = filterChain(stream.dict);
  if (!chain) return { ok: false, reason: 'ein Filter, der kein Name ist' };
  let data: Uint8Array = stream.contents;
  // a dictionary of one filter, made in the stream's own context and never registered there
  const ctx = stream.dict.context;
  for (const [i, f] of chain.filters.entries()) {
    const parms = chain.parms[i];
    if (f === 'Crypt') {
      const name = parms?.lookup(PDFName.of('Name'));
      if (name === undefined || name === PDFName.of('Identity')) continue;
      return { ok: false, reason: 'Crypt' };
    }
    if (!LIBRARY.has(f)) return { ok: false, reason: f };
    try {
      const dict = ctx.obj({ Filter: f, ...(f === 'LZWDecode' && parms?.has(PDFName.of('EarlyChange')) ? { DecodeParms: { EarlyChange: numberIn(parms, 'EarlyChange', 1) } } : {}) }) as PDFDict;
      data = decodePDFRawStream(PDFRawStream.of(dict, data.slice())).decode();
    } catch (e) {
      return { ok: false, reason: `${f} (${e instanceof Error ? e.message : String(e)})` };
    }
    if ((f === 'FlateDecode' || f === 'LZWDecode') && parms) data = unpredict(data, parms);
  }
  return { ok: true, bytes: data };
}
