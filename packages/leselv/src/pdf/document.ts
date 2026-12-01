import { inflateRaw } from '@lv-studio/datei';
import type { Message } from '@lv-studio/wandler';
import {
  isDict,
  isKeyword,
  isName,
  isRef,
  isStream,
  isWhite,
  Reader,
  latin1,
  type PdfDict,
  type PdfStream,
  type PdfValue,
  search,
  searchBackwards,
} from './objects.js';

/**
 * A PDF document: where each object is, and how to read it.
 *
 * Order of trust:
 * 1. the cross-reference data at `startxref` — a classic table (`xref`) or a
 *    cross-reference stream (`/Type /XRef`, PDF 1.5), following `/Prev` and
 *    `/XRefStm`, newest entry wins;
 * 2. if that cannot be read, every `n g obj` in the file is found by scanning
 *    (the last definition wins, as with incremental updates) — reported;
 * 3. objects inside object streams (`/Type /ObjStm`) are found through type-2
 *    entries, or by the scan.
 *
 * Streams are decoded with `FlateDecode` (through the platform's
 * `DecompressionStream('deflate')`, PNG predictors included) and
 * `ASCIIHexDecode`; any other filter is reported, never guessed.
 */

type CommentPlace = { art: 'datei'; offset: number } | { art: 'objstm'; stm: number; index: number };

export class PdfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PdfFehler';
  }
}

async function throughStream(data: Uint8Array, stream: DecompressionStream): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  const written = writer
    .write(new Uint8Array(data))
    .then(() => writer.close())
    .catch(() => undefined);
  const reader = stream.readable.getReader();
  const parts: Uint8Array[] = [];
  let lengthValue = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    lengthValue += value.length;
  }
  await written;
  const out = new Uint8Array(lengthValue);
  let p = 0;
  for (const t of parts) {
    out.set(t, p);
    p += t.length;
  }
  return out;
}

/** zlib (RFC 1950) inflate; falls back to raw inflate without the checksum. */
export async function inflate(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new PdfError('Komprimierte PDF-Daten (FlateDecode) können hier nicht entpackt werden.');
  }
  try {
    return await throughStream(data, new DecompressionStream('deflate'));
  } catch {
    // Some writers put a stray end-of-line inside /Length or a wrong Adler-32.
    try {
      return await inflateRaw(data.subarray(2));
    } catch {
      throw new PdfError('Komprimierte PDF-Daten (FlateDecode) sind beschädigt.');
    }
  }
}

function number(w: PdfValue | undefined, fallback: number): number {
  return typeof w === 'number' ? w : fallback;
}

/** PNG predictors (10–15) and TIFF 2 are refused except PNG; 1 = none. */
function predictor(data: Uint8Array, parms: PdfDict | undefined): Uint8Array {
  if (!parms) return data;
  const pred = number(parms.d.get('Predictor'), 1);
  if (pred === 1) return data;
  if (pred < 10) throw new PdfError(`Prädiktor ${pred} wird nicht unterstützt.`);
  const colours = number(parms.d.get('Colors'), 1);
  const bits = number(parms.d.get('BitsPerComponent'), 8);
  const columns = number(parms.d.get('Columns'), 1);
  const bpp = Math.max(1, Math.ceil((colours * bits) / 8));
  const line = Math.ceil((colours * bits * columns) / 8);
  const out = new Uint8Array(Math.floor(data.length / (line + 1)) * line);
  let previous = new Uint8Array(line);
  let o = 0;
  for (let i = 0; i + line + 1 <= data.length; i += line + 1) {
    const type = data[i] as number;
    const now = new Uint8Array(line);
    for (let k = 0; k < line; k += 1) {
      const raw = data[i + 1 + k] ?? 0;
      const left = k >= bpp ? (now[k - bpp] as number) : 0;
      const top = previous[k] as number;
      const topLeft = k >= bpp ? (previous[k - bpp] as number) : 0;
      let v: number;
      switch (type) {
        case 0:
          v = raw;
          break;
        case 1:
          v = raw + left;
          break;
        case 2:
          v = raw + top;
          break;
        case 3:
          v = raw + Math.floor((left + top) / 2);
          break;
        case 4: {
          const p = left + top - topLeft;
          const pa = Math.abs(p - left);
          const pb = Math.abs(p - top);
          const pc = Math.abs(p - topLeft);
          v = raw + (pa <= pb && pa <= pc ? left : pb <= pc ? top : topLeft);
          break;
        }
        default:
          throw new PdfError(`PNG-Filtertyp ${type} unbekannt.`);
      }
      now[k] = v & 0xff;
    }
    if (o + line <= out.length) out.set(now, o);
    o += line;
    previous = now;
  }
  return out;
}

function asciiHex(data: Uint8Array): Uint8Array {
  const s = latin1(data).replace(/\s+/g, '');
  const end = s.indexOf('>');
  const hex = end >= 0 ? s.slice(0, end) : s;
  const full = hex.length % 2 === 1 ? `${hex}0` : hex;
  const out = new Uint8Array(full.length / 2);
  for (let i = 0; i < out.length; i += 1)
    out[i] = Number.parseInt(full.slice(2 * i, 2 * i + 2), 16);
  return out;
}

export class PdfDocument {
  private orte = new Map<number, CommentPlace>();
  private cache = new Map<number, PdfValue>();
  private objStms = new Map<
    number,
    Promise<{ offsets: [number, number][]; daten: Uint8Array; first: number }>
  >();
  trailer: PdfDict = { t: 'dict', d: new Map() };
  readonly bericht: Message[] = [];
  /** How the objects were located: `xref` or `scan`. */
  verzeichnis: 'xref' | 'scan' = 'xref';

  private constructor(readonly bytes: Uint8Array) {}

  static async laden(bytes: Uint8Array): Promise<PdfDocument> {
    if (latin1(bytes, 0, Math.min(1024, bytes.length)).indexOf('%PDF-') < 0) {
      throw new PdfError('Keine PDF-Datei (Kennung %PDF- fehlt).');
    }
    const doc = new PdfDocument(bytes);
    try {
      await doc.leseVerzeichnis();
      if (!doc.trailer.d.has('Root')) throw new PdfError('Trailer ohne /Root.');
      if (!isDict(await doc.objekt(doc.trailer.d.get('Root'))))
        throw new PdfError('/Root unlesbar.');
    } catch (error) {
      doc.bericht.push({
        art: 'unklar',
        text: `Querverweistabelle nicht lesbar (${error instanceof Error ? error.message : String(error)}); Objekte durch Durchsuchen der Datei gefunden.`,
      });
      doc.orte.clear();
      doc.cache.clear();
      await doc.durchsuchen();
    }
    if (doc.trailer.d.has('Encrypt')) {
      throw new PdfError(
        'Die PDF-Datei ist verschlüsselt; Anmerkungen können nicht gelesen werden.',
      );
    }
    return doc;
  }

  private async leseVerzeichnis(): Promise<void> {
    const sx = searchBackwards(this.bytes, 'startxref');
    if (sx < 0) throw new PdfError('startxref fehlt');
    const l = new Reader(this.bytes, sx + 'startxref'.length);
    const offset = l.wert();
    if (typeof offset !== 'number') throw new PdfError('startxref ohne Zahl');
    const seen = new Set<number>();
    let nextOne: number | null = offset;
    let firstOne = true;
    while (nextOne !== null) {
      if (seen.has(nextOne)) throw new PdfError('/Prev im Kreis');
      seen.add(nextOne);
      const trailer = await this.leseAbschnitt(nextOne);
      if (firstOne) {
        this.trailer = trailer;
        firstOne = false;
      }
      const stm = trailer.d.get('XRefStm');
      if (typeof stm === 'number' && !seen.has(stm)) {
        seen.add(stm);
        await this.leseAbschnitt(stm);
      }
      const prev = trailer.d.get('Prev');
      nextOne = typeof prev === 'number' ? prev : null;
    }
  }

  /** One xref section (table or stream) at `offset`; returns its trailer dictionary. */
  private async leseAbschnitt(offset: number): Promise<PdfDict> {
    if (offset < 0 || offset >= this.bytes.length)
      throw new PdfError(`xref-Offset ${offset} außerhalb der Datei`);
    const l = new Reader(this.bytes, offset);
    l.ueberspringeWeiss();
    if (latin1(this.bytes, l.pos, l.pos + 4) === 'xref') {
      l.pos += 4;
      for (;;) {
        const a = l.wert();
        if (isKeyword(a, 'trailer')) break;
        const count = l.wert();
        if (typeof a !== 'number' || typeof count !== 'number')
          throw new PdfError('xref-Unterabschnitt unlesbar');
        for (let i = 0; i < count; i += 1) {
          const off = l.wert();
          const gen = l.wert();
          const type = l.wert();
          if (typeof off !== 'number' || typeof gen !== 'number' || !isKeyword(type)) {
            throw new PdfError('xref-Eintrag unlesbar');
          }
          const no = a + i;
          if (type.v === 'n' && !this.orte.has(no) && off > 0)
            this.orte.set(no, { art: 'datei', offset: off });
          if (type.v === 'f' && !this.orte.has(no)) this.orte.set(no, { art: 'datei', offset: -1 });
        }
      }
      const t = l.wert();
      if (!isDict(t)) throw new PdfError('Trailer unlesbar');
      return t;
    }
    // cross-reference stream
    const obj = this.objektBei(offset);
    if (!isStream(obj.wert) || !isName(obj.wert.dict.d.get('Type'), 'XRef')) {
      throw new PdfError('weder xref-Tabelle noch XRef-Stream am Offset');
    }
    const s = obj.wert;
    const data = await this.streamDaten(s);
    const w = s.dict.d.get('W');
    if (!Array.isArray(w) || w.length < 3 || !w.every((x) => typeof x === 'number'))
      throw new PdfError('/W fehlt');
    const [w0, w1, w2] = w as number[];
    const size = number(s.dict.d.get('Size'), 0);
    const indexRaw = s.dict.d.get('Index');
    const index = Array.isArray(indexRaw) ? (indexRaw as number[]) : [0, size];
    const width = (w0 as number) + (w1 as number) + (w2 as number);
    let p = 0;
    const field = (n: number) => {
      let v = 0;
      for (let k = 0; k < n; k += 1) v = v * 256 + (data[p++] ?? 0);
      return v;
    };
    for (let i = 0; i + 1 < index.length; i += 2) {
      const start = index[i] as number;
      const count = index[i + 1] as number;
      for (let k = 0; k < count; k += 1) {
        if (p + width > data.length) throw new PdfError('XRef-Stream zu kurz');
        const type = w0 === 0 ? 1 : field(w0 as number);
        const f2 = field(w1 as number);
        const f3 = field(w2 as number);
        const no = start + k;
        if (this.orte.has(no)) continue;
        if (type === 1) this.orte.set(no, { art: 'datei', offset: f2 });
        else if (type === 2) this.orte.set(no, { art: 'objstm', stm: f2, index: f3 });
        else if (type === 0) this.orte.set(no, { art: 'datei', offset: -1 });
      }
    }
    return s.dict;
  }

  /** Fallback: every `n g obj` in the file; the last one wins. */
  private async durchsuchen(): Promise<void> {
    this.verzeichnis = 'scan';
    const text = latin1(this.bytes);
    const re = /(\d+)\s+(\d+)\s+obj\b/g;
    let lastTrailer: PdfDict | null = null;
    for (let m = re.exec(text); m !== null; m = re.exec(text)) {
      const before = m.index > 0 ? this.bytes[m.index - 1] : 10;
      if (!isWhite(before) && m.index > 0) continue;
      this.orte.set(Number(m[1]), { art: 'datei', offset: m.index });
    }
    const tr = /trailer\s*<</g;
    for (let m = tr.exec(text); m !== null; m = tr.exec(text)) {
      try {
        const l = new Reader(this.bytes, m.index + 'trailer'.length);
        const t = l.wert();
        if (isDict(t)) lastTrailer = t;
      } catch {
        // a broken trailer is skipped; the next one may do
      }
    }
    // Object streams and XRef streams found by the scan.
    for (const [no, place] of [...this.orte]) {
      if (place.art !== 'datei') continue;
      let valueText: PdfValue;
      try {
        valueText = this.objektBei(place.offset).wert;
      } catch {
        continue;
      }
      if (!isStream(valueText)) continue;
      const type = valueText.dict.d.get('Type');
      if (isName(type, 'XRef') && valueText.dict.d.has('Root')) lastTrailer ??= valueText.dict;
      if (isName(type, 'ObjStm')) {
        try {
          const { offsets } = await this.objStm(no);
          offsets.forEach(([objNo], index) => {
            if (!this.orte.has(objNo) || this.orte.get(objNo)?.art === 'objstm') {
              this.orte.set(objNo, { art: 'objstm', stm: no, index });
            }
          });
        } catch (error) {
          this.bericht.push({
            art: 'unklar',
            text: `Objektstrom ${no} nicht lesbar: ${error instanceof Error ? error.message : String(error)}`,
          });
        }
      }
    }
    if (!lastTrailer) {
      // last resort: a catalog object
      for (const [no, place] of this.orte) {
        if (place.art !== 'datei') continue;
        try {
          const w = this.objektBei(place.offset).wert;
          if (isDict(w) && isName(w.d.get('Type'), 'Catalog')) {
            lastTrailer = { t: 'dict', d: new Map([['Root', { t: 'ref', n: no, g: 0 }]]) };
          }
        } catch {
          // skip
        }
      }
    }
    if (!lastTrailer) throw new PdfError('Kein Katalog (/Root) gefunden.');
    this.trailer = lastTrailer;
  }

  /** The indirect object starting at `offset` (sync; streams stay encoded). */
  private objektBei(offset: number): { nr: number; wert: PdfValue } {
    const l = new Reader(this.bytes, offset);
    const no = l.wert();
    const gen = l.wert();
    const kw = l.wert();
    if (typeof no !== 'number' || typeof gen !== 'number' || !isKeyword(kw, 'obj')) {
      throw new PdfError(`kein Objekt am Offset ${offset}`);
    }
    const valueText = l.wert() ?? null;
    if (isDict(valueText)) {
      const remembered = l.pos;
      l.ueberspringeWeiss();
      if (latin1(this.bytes, l.pos, l.pos + 6) === 'stream') {
        l.pos += 6;
        l.nachStreamZeile();
        const start = l.pos;
        const lengthW = valueText.d.get('Length');
        let lengthValue = typeof lengthW === 'number' ? lengthW : -1;
        if (isRef(lengthW)) {
          const place = this.orte.get(lengthW.n);
          if (place?.art === 'datei' && place.offset >= 0) {
            try {
              const v = this.objektBei(place.offset).wert;
              if (typeof v === 'number') lengthValue = v;
            } catch {
              lengthValue = -1;
            }
          }
        }
        const fits =
          lengthValue >= 0 &&
          start + lengthValue <= this.bytes.length &&
          /^\s*endstream/.test(latin1(this.bytes, start + lengthValue, start + lengthValue + 20));
        if (!fits) {
          const e = search(this.bytes, 'endstream', start);
          if (e < 0) throw new PdfError(`Stream in Objekt ${no} ohne endstream`);
          let end = e;
          if (this.bytes[end - 1] === 10) end -= 1;
          if (this.bytes[end - 1] === 13) end -= 1;
          lengthValue = end - start;
        }
        return {
          nr: no,
          wert: { t: 'stream', dict: valueText, roh: this.bytes.subarray(start, start + lengthValue) },
        };
      }
      l.pos = remembered;
    }
    return { nr: no, wert: valueText };
  }

  private objStm(
    no: number,
  ): Promise<{ offsets: [number, number][]; daten: Uint8Array; first: number }> {
    let p = this.objStms.get(no);
    if (!p) {
      p = (async () => {
        const place = this.orte.get(no);
        if (place?.art !== 'datei' || place.offset < 0)
          throw new PdfError(`Objektstrom ${no} nicht gefunden`);
        const s = this.objektBei(place.offset).wert;
        if (!isStream(s)) throw new PdfError(`Objekt ${no} ist kein Strom`);
        const data = await this.streamDaten(s);
        const n = number(s.dict.d.get('N'), 0);
        const first = number(s.dict.d.get('First'), 0);
        const l = new Reader(data, 0);
        const offsets: [number, number][] = [];
        for (let i = 0; i < n; i += 1) {
          const a = l.wert();
          const b = l.wert();
          if (typeof a !== 'number' || typeof b !== 'number')
            throw new PdfError(`Kopf von Objektstrom ${no} unlesbar`);
          offsets.push([a, b]);
        }
        return { offsets, daten: data, first };
      })();
      this.objStms.set(no, p);
    }
    return p;
  }

  /** Resolve a value: references are followed (up to 32 deep), anything else returned as is. */
  async objekt(w: PdfValue | undefined): Promise<PdfValue> {
    let valueText: PdfValue | undefined = w;
    for (let depth = 0; depth < 32 && isRef(valueText); depth += 1) valueText = await this.lade(valueText.n);
    return valueText ?? null;
  }

  /** Object by number, or `null` when it is free or missing. */
  async lade(no: number): Promise<PdfValue> {
    if (this.cache.has(no)) return this.cache.get(no) as PdfValue;
    const place = this.orte.get(no);
    let valueText: PdfValue = null;
    if (place?.art === 'datei' && place.offset >= 0) {
      valueText = this.objektBei(place.offset).wert;
    } else if (place?.art === 'objstm') {
      const { offsets, daten: data, first } = await this.objStm(place.stm);
      const entry = offsets[place.index];
      if (entry && entry[0] === no) {
        valueText = new Reader(data, first + entry[1]).wert() ?? null;
      }
    }
    this.cache.set(no, valueText);
    return valueText;
  }

  /** Decoded bytes of a stream. Throws `PdfFehler` naming an unsupported filter. */
  async streamDaten(s: PdfStream): Promise<Uint8Array> {
    const filterW = await this.objekt(s.dict.d.get('Filter'));
    const parmsW = await this.objekt(s.dict.d.get('DecodeParms'));
    const filter = Array.isArray(filterW) ? filterW : filterW === null ? [] : [filterW];
    const parms = Array.isArray(parmsW) ? parmsW : [parmsW];
    let data = s.roh;
    for (let i = 0; i < filter.length; i += 1) {
      const f = filter[i];
      const name = isName(f) ? f.v : '?';
      const p = parms[i];
      const pd = isDict(p ?? undefined) ? (p as PdfDict) : undefined;
      if (name === 'FlateDecode' || name === 'Fl') data = predictor(await inflate(data), pd);
      else if (name === 'ASCIIHexDecode' || name === 'AHx') data = asciiHex(data);
      else throw new PdfError(`Filter /${name} wird nicht unterstützt`);
    }
    return data;
  }

  /** The pages in document order (page tree walked depth-first). */
  async seiten(): Promise<PdfDict[]> {
    const catalogue = await this.objekt(this.trailer.d.get('Root'));
    if (!isDict(catalogue)) throw new PdfError('Katalog (/Root) unlesbar.');
    const out: PdfDict[] = [];
    const seen = new Set<PdfValue>();
    const go = async (nodeW: PdfValue | undefined, depth: number): Promise<void> => {
      const node = await this.objekt(nodeW);
      if (!isDict(node) || seen.has(node) || depth > 64) return;
      seen.add(node);
      const type = node.d.get('Type');
      const kids = await this.objekt(node.d.get('Kids'));
      if (isName(type, 'Pages') || (Array.isArray(kids) && !isName(type, 'Page'))) {
        if (Array.isArray(kids)) for (const k of kids) await go(k, depth + 1);
        return;
      }
      out.push(node);
    };
    await go(catalogue.d.get('Pages'), 0);
    return out;
  }

  /** An inheritable page attribute (`Resources`, `MediaBox` …), following `/Parent`. */
  async geerbt(page: PdfDict, keyText: string): Promise<PdfValue> {
    let node: PdfValue = page;
    for (let i = 0; i < 64 && isDict(node); i += 1) {
      if (node.d.has(keyText)) return this.objekt(node.d.get(keyText));
      node = await this.objekt(node.d.get('Parent'));
    }
    return null;
  }

  /** Number of the indirect object a value refers to, if it is a reference. */
  static nummer(w: PdfValue | undefined): number | null {
    return isRef(w) ? w.n : null;
  }
}
