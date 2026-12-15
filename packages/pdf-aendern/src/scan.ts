import { EncryptedPDFError, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, type PDFObject, PDFRawStream, PDFRef, PDFStream, PDFString } from '@cantoo/pdf-lib';
import { type ContentOp, contentOps, operandStrings, resourcesUsed, SHOW_TEXT, shownStrings } from './content.js';
import { fontReadings, READINGS } from './fonts.js';
import { decodeStreamData } from './streams.js';
import { BYTE_CHECK_MIN_CHARS, foldText, tidyTerm } from './terms.js';

/**
 * Where redacted texts still stand in a PDF's objects (Schwärzen, PW12): the one search of the structure, built on the
 * library's parse, never on patterns over the file's bytes. The writer asks it for each page it keeps unchanged (before
 * writing: a hit refuses, unless the planner chose to keep that text on that page), the summary before saving asks it
 * for every page not marked (a hit makes the page one to redact as well), and the self-check asks it for every object
 * of the written file.
 *
 * Every object is read for what it is:
 * - **every string** of a dictionary or array, any key: as the PDF's text (BOM UTF-16BE, UTF-8, PDFDocEncoding), as
 *   Latin-1 and as UTF-16, each also with XML entities (`&#252;`, `&amp;`) and percent escapes (`%6D`) undone;
 * - **every name**, key or value (`/BaseFont /Mustermann`, `/Trapped /…`), its `#xx` escapes undone;
 * - **content** (a page's, a form's, an annotation's appearance, a tiling pattern's, a Type 3 glyph's procedure),
 *   decoded with its whole filter chain and parameters and read as tokens: the strings it shows, joined in order through
 *   each reading of their font (`fontReadings`: ToUnicode, Differences, Latin-1, UTF-16BE), every other string and name
 *   in it (a marked-content property list), and its bytes as they are;
 * - **text data** (XMP metadata, a text file, a script): decoded and read as text;
 * - **binary data** (a font program, a colour profile, data of no known kind): its decoded bytes searched for each text
 *   of at least `BYTE_CHECK_MIN_CHARS` characters, as typed and without spaces, in Latin-1, UTF-8, UTF-16BE and LE, in
 *   any case — byte for byte, because in binary data a folded search would find three letters by chance;
 * - **an embedded PDF**: opened and searched the same way (two levels deep); an encrypted one, an archive or a file
 *   that cannot be read is a hit of its own („unreadable“);
 * - **images**: their pixel data is not searched (a picture's text is a known limit); their dictionary and metadata are.
 * A stream whose filters cannot be undone and that is not an image is a hit of its own: what cannot be read is refused.
 *
 * The matching is `terms.ts`'s.
 */

export interface TermHit {
  /** The redacted text found (as given); empty for a place that could not be read. */
  text: string;
  /** Where, in German words (for the sentences of the refusal). */
  where: string;
  /** The indirect object it was found in, by number; `null` for a direct value. */
  object: number | null;
  /** Set when the object is a content stream the page draws (`drawnStreams`): what draws it. */
  drawn?: DrawnBy;
}

/**
 * What draws a content stream on a page: the page itself or a form it draws (`page`, `form`: where pdf.js's text runs
 * are), or a tiling pattern, a Type 3 glyph's procedure or the group of a soft mask (`pattern`, `glyph`, `mask`: drawn,
 * possibly visibly, where no text run shows it, so no bar can be placed from the text).
 */
export type DrawnBy = 'page' | 'form' | 'pattern' | 'glyph' | 'mask';

/** Whether text drawn this way has no text run (and so no place for a bar). */
export const drawnWithoutRun = (by: DrawnBy | undefined): boolean => by === 'pattern' || by === 'glyph' || by === 'mask';

/**
 * The content streams page `i` draws — not its annotations: a picture of a page is drawn without them — by object
 * number, with what draws each (`DrawnBy`): its content, the forms it draws, the tiling patterns it paints with, the
 * glyph procedures of its Type 3 fonts and the groups of its soft masks, followed into theirs, a resource dictionary
 * inherited where one has none. Only the names a content uses are followed; one that cannot be decoded follows all of
 * its resources. A stream reached two ways counts as the one without a text run.
 */
export function drawnStreams(doc: PDFDocument, i: number): Map<number, { ref: PDFRef; by: DrawnBy }> {
  const ctx = doc.context;
  const out = new Map<number, { ref: PDFRef; by: DrawnBy }>();
  const walked = new Set<string>();
  const visit = (v: PDFObject | undefined, resources: PDFDict | undefined, by: DrawnBy, depth: number): void => {
    if (!isRef(v) || depth > 24) return;
    const s = ctx.lookup(v);
    if (!(s instanceof PDFRawStream)) return;
    const had = out.get(v.objectNumber)?.by;
    const now: DrawnBy = had && (drawnWithoutRun(had) || !drawnWithoutRun(by)) ? had : by;
    out.set(v.objectNumber, { ref: v, by: now });
    const key = `${v.tag}|${drawnWithoutRun(now)}`;
    if (walked.has(key)) return;
    walked.add(key);
    const res = s.dict.lookupMaybe(N('Resources'), PDFDict) ?? resources;
    if (!res) return;
    const d = decodeStreamData(s);
    const use = d.ok ? resourcesUsed(contentOps(d.bytes)) : null;
    const pick = (kind: 'XObject' | 'Pattern' | 'ExtGState' | 'Font'): PDFObject[] =>
      (res.lookupMaybe(N(kind), PDFDict)?.entries() ?? []).filter(([n]) => !use || use[kind].has(n.decodeText())).map(([, x]) => x);
    // what a pattern, a glyph or a mask draws stays without a text run
    const inner = (b: DrawnBy): DrawnBy => (drawnWithoutRun(now) ? now : b);
    for (const x of pick('XObject')) {
      const o = ctx.lookup(x);
      if (o instanceof PDFRawStream && o.dict.lookup(N('Subtype')) === N('Form')) visit(x, res, inner('form'), depth + 1);
    }
    for (const x of pick('Pattern')) visit(x, res, 'pattern', depth + 1);
    for (const x of pick('ExtGState')) {
      const gs = ctx.lookup(x);
      const mask = gs instanceof PDFDict ? gs.lookup(N('SMask')) : undefined;
      if (mask instanceof PDFDict) visit(mask.get(N('G')), res, 'mask', depth + 1);
    }
    for (const x of pick('Font')) {
      const f = ctx.lookup(x);
      if (!(f instanceof PDFDict) || f.lookup(N('Subtype')) !== N('Type3')) continue;
      const own = f.lookupMaybe(N('Resources'), PDFDict) ?? res;
      for (const [, p] of f.lookupMaybe(N('CharProcs'), PDFDict)?.entries() ?? []) visit(p, own, 'glyph', depth + 1);
    }
  };
  const node = doc.getPage(i).node;
  const c = node.get(N('Contents'));
  const list = isRef(c) && ctx.lookup(c) instanceof PDFArray ? (ctx.lookup(c) as PDFArray).asArray() : c instanceof PDFArray ? c.asArray() : [c];
  for (const x of list) visit(x, node.Resources(), 'page', 0);
  return out;
}

/** Every hit in what page `i` draws (`drawnStreams`), each with what draws it. */
export async function drawnHits(scanner: TermScanner, i: number): Promise<TermHit[]> {
  const out: TermHit[] = [];
  for (const { ref, by } of drawnStreams(scanner.doc, i).values()) for (const h of await scanner.scanRef(ref)) out.push({ ...h, drawn: by });
  return out;
}

type Role = { kind: 'content'; resources: PDFDict | undefined } | { kind: 'image' } | { kind: 'font' } | { kind: 'icc' } | { kind: 'code' } | { kind: 'metadata' } | { kind: 'embedded'; name: string };

const N = (s: string) => PDFName.of(s);

const latin1 = (b: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return s;
};
const utf16 = (b: Uint8Array, little: boolean): string => {
  let s = '';
  for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(little ? ((b[i + 1] as number) << 8) | (b[i] as number) : ((b[i] as number) << 8) | (b[i + 1] as number));
  return s;
};
const utf8 = (b: Uint8Array, fatal = false): string | null => {
  try {
    return new TextDecoder('utf-8', { fatal }).decode(b);
  } catch {
    return null;
  }
};

/** XML character references and the five named entities undone. */
export function xmlUnescaped(s: string): string {
  if (!s.includes('&')) return s;
  return s
    .replace(/&#x([0-9a-f]+);?/giu, (m, h: string) => safeCodePoint(Number.parseInt(h, 16)) ?? m)
    .replace(/&#(\d+);?/gu, (m, d: string) => safeCodePoint(Number.parseInt(d, 10)) ?? m)
    .replace(/&(amp|lt|gt|quot|apos|nbsp|shy);/gu, (_m, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '' })[e] ?? '');
}

const safeCodePoint = (n: number): string | null => (Number.isFinite(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : null);

/** Percent escapes (`%6D`, a URI's) undone byte by byte, read as UTF-8, else as Latin-1. */
export function percentUnescaped(s: string): string {
  if (!/%[0-9a-f]{2}/iu.test(s)) return s;
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i += 1) {
    const m = /^%([0-9a-f]{2})/iu.exec(s.slice(i, i + 3));
    if (m) {
      bytes.push(Number.parseInt(m[1] as string, 16));
      i += 2;
    } else {
      const c = s.charCodeAt(i);
      if (c < 0x80) bytes.push(c);
      else for (const x of new TextEncoder().encode(s[i] as string)) bytes.push(x);
    }
  }
  const b = Uint8Array.from(bytes);
  return utf8(b, true) ?? latin1(b);
}

/**
 * Whether a string's bytes are data rather than text (a signature, an ID: more than a tenth control bytes, no byte order
 * mark): such a string is searched byte for byte (`needles`), not folded, or three letters would be found by chance.
 */
export function looksBinary(b: Uint8Array): boolean {
  if (b.length < 8) return false;
  if ((b[0] === 0xfe && b[1] === 0xff) || (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf)) return false;
  let control = 0;
  for (const x of b) if ((x < 0x20 && x !== 9 && x !== 10 && x !== 13) || (x >= 0x7f && x < 0xa0)) control += 1;
  return control > b.length / 10;
}

/**
 * Whether a name holds a text: the text folded equals a run of the name's parts, a part ending at a sign, at a change
 * from small to capital letter or between letters and digits („ABCDEF+Mustermann-Handschrift“, „MustermannSchluessel“).
 * Not a part of a part: a name is the PDF's vocabulary too, and „Ann“ is in „Annots“, „Pat“ in „Pattern“.
 */
export function nameHolds(name: string, text: string): boolean {
  const t = foldText(text);
  if (t === '') return false;
  const parts = name
    .split(/[^\p{L}\p{N}]+|(?<=\p{Ll})(?=\p{Lu})|(?<=\p{L})(?=\p{N})|(?<=\p{N})(?=\p{L})/u)
    .map(foldText)
    .filter((p) => p !== '');
  for (let i = 0; i < parts.length; i += 1) {
    let run = '';
    for (let j = i; j < parts.length && run.length < t.length; j += 1) {
      run += parts[j];
      if (run === t) return true;
    }
  }
  return false;
}

/** Every reading of a string's bytes worth matching (see the file's comment). */
export function stringReadings(bytes: Uint8Array, asText?: string): string[] {
  const out = new Set<string>();
  if (asText !== undefined) out.add(asText);
  out.add(latin1(bytes));
  const u8 = utf8(bytes, true);
  if (u8 !== null) out.add(u8);
  if (bytes.length >= 2) {
    const be = bytes[0] === 0xfe && bytes[1] === 0xff;
    const le = bytes[0] === 0xff && bytes[1] === 0xfe;
    out.add(utf16(be || le ? bytes.subarray(2) : bytes, le));
    if (!be && !le) out.add(utf16(bytes, true));
  }
  for (const s of [...out]) {
    out.add(xmlUnescaped(s));
    out.add(percentUnescaped(s));
  }
  return [...out];
}

/** A byte string's forms for the binary search: Latin-1, UTF-8, UTF-16BE, UTF-16LE, each read back as Latin-1 and in lower case. */
function needles(text: string): string[] {
  const tidy = tidyTerm(text);
  const variants = new Set<string>();
  for (const v of [tidy, tidy.replace(/\s+/gu, '')]) for (const w of [v, v.toLocaleLowerCase('de'), v.toLocaleUpperCase('de'), v.replace(/ß/gu, 'ss'), v.replace(/ss/gu, 'ß')]) variants.add(w);
  const out = new Set<string>();
  const enc = new TextEncoder();
  for (const v of variants) {
    if (v === '') continue;
    if ([...v].every((c) => c.charCodeAt(0) <= 0xff)) out.add(v.toLowerCase());
    out.add(latin1(enc.encode(v)).toLowerCase());
    let be = '';
    let le = '';
    for (const c of v) {
      const x = c.charCodeAt(0);
      be += String.fromCharCode(x >> 8, x & 0xff);
      le += String.fromCharCode(x & 0xff, x >> 8);
    }
    out.add(be.toLowerCase());
    out.add(le.toLowerCase());
  }
  return [...out];
}

/** Whether decoded bytes are text (UTF-8 without error, or UTF-16 with its mark, few control characters): read folded, not byte for byte. */
function asTextData(b: Uint8Array): string | null {
  if (b.length >= 2 && ((b[0] === 0xfe && b[1] === 0xff) || (b[0] === 0xff && b[1] === 0xfe))) return utf16(b.subarray(2), b[0] === 0xff);
  const s = utf8(b, true);
  if (s === null) return null;
  let control = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 9 || (c > 13 && c < 32) || c === 0xfffd) control += 1;
  }
  return control <= s.length / 100 ? s : null;
}

const ARCHIVES: [number[], string][] = [
  [[0x50, 0x4b, 0x03, 0x04], 'ein ZIP-Archiv (auch Office-Dateien)'],
  [[0x1f, 0x8b], 'ein gzip-Archiv'],
  [[0x52, 0x61, 0x72, 0x21], 'ein RAR-Archiv'],
  [[0x37, 0x7a, 0xbc, 0xaf], 'ein 7z-Archiv'],
  [[0x42, 0x5a, 0x68], 'ein bzip2-Archiv'],
];

const startsWith = (b: Uint8Array, sig: readonly number[]) => sig.every((x, i) => b[i] === x);

/** The searcher of one PDF for a list of redacted texts (see the file's comment). */
export class TermScanner {
  private readonly texts: string[];
  private readonly binaryTexts: string[];
  private readonly binaryNeedles: Map<string, string[]>;
  private readonly roles = new Map<PDFObject, Role>();
  private readonly cache = new Map<string, Promise<TermHit[]>>();

  constructor(
    readonly doc: PDFDocument,
    texts: readonly string[],
    private readonly label = '',
    private readonly depth = 0,
  ) {
    this.texts = [...new Set(texts.map(tidyTerm).filter((t) => foldText(t) !== ''))];
    this.binaryTexts = this.texts.filter((t) => foldText(t).length >= BYTE_CHECK_MIN_CHARS);
    this.binaryNeedles = new Map(this.binaryTexts.map((t) => [t, needles(t)]));
    this.findRoles();
  }

  /** Whether there is anything to look for. */
  get empty(): boolean {
    return this.texts.length === 0;
  }

  /** The texts any of `candidates` contains. */
  private found(candidates: readonly string[]): string[] {
    if (candidates.length === 0) return [];
    const folded = candidates.map(foldText);
    return this.texts.filter((t) => {
      const f = foldText(t);
      return folded.some((c) => c.includes(f));
    });
  }

  private hits(texts: readonly string[], where: string, object: number | null): TermHit[] {
    return texts.map((text) => ({ text, where: `${where}${this.label}`, object }));
  }

  /* ---------- roles: what each stream is, from where it is referred to ---------- */

  private setRole(o: PDFObject | undefined, role: Role): void {
    if (!(o instanceof PDFRawStream)) return;
    const had = this.roles.get(o);
    // content wins: a stream drawn as content is read as content, whatever else refers to it
    if (had?.kind === 'content') return;
    this.roles.set(o, role);
  }

  private findRoles(): void {
    const ctx = this.doc.context;
    const seenResources = new Set<PDFObject>();
    const resourcesOf = (s: PDFRawStream, parent: PDFDict | undefined): PDFDict | undefined => s.dict.lookupMaybe(N('Resources'), PDFDict) ?? parent;
    const content = (o: PDFObject | undefined, resources: PDFDict | undefined): void => {
      if (!(o instanceof PDFRawStream)) return;
      const had = this.roles.get(o);
      if (had?.kind === 'content') return;
      this.roles.set(o, { kind: 'content', resources });
      walkResources(resources);
    };
    const walkResources = (res: PDFDict | undefined): void => {
      if (!res || seenResources.has(res)) return;
      seenResources.add(res);
      for (const [, v] of res.lookupMaybe(N('XObject'), PDFDict)?.entries() ?? []) {
        const x = ctx.lookup(v);
        if (x instanceof PDFRawStream && x.dict.lookup(N('Subtype')) === N('Form')) content(x, resourcesOf(x, res));
      }
      for (const [, v] of res.lookupMaybe(N('Pattern'), PDFDict)?.entries() ?? []) {
        const x = ctx.lookup(v);
        if (x instanceof PDFRawStream) content(x, resourcesOf(x, res));
      }
      for (const [, v] of res.lookupMaybe(N('ExtGState'), PDFDict)?.entries() ?? []) {
        const gs = ctx.lookup(v);
        const smask = gs instanceof PDFDict ? gs.lookup(N('SMask')) : undefined;
        const g = smask instanceof PDFDict ? smask.lookup(N('G')) : undefined;
        if (g instanceof PDFRawStream) content(g, resourcesOf(g, res));
      }
      for (const [, v] of res.lookupMaybe(N('Font'), PDFDict)?.entries() ?? []) {
        const f = ctx.lookup(v);
        if (!(f instanceof PDFDict) || f.lookup(N('Subtype')) !== N('Type3')) continue;
        const own = f.lookupMaybe(N('Resources'), PDFDict) ?? res;
        for (const [, p] of f.lookupMaybe(N('CharProcs'), PDFDict)?.entries() ?? []) content(ctx.lookup(p), own);
      }
    };
    for (const page of this.doc.getPages()) {
      const res = page.node.Resources();
      const c = ctx.lookup(page.node.get(N('Contents')));
      for (const s of c instanceof PDFArray ? c.asArray().map((x) => ctx.lookup(x)) : [c]) content(s, res);
      walkResources(res);
      const annots = page.node.lookupMaybe(N('Annots'), PDFArray);
      for (const a of annots?.asArray() ?? []) {
        const ad = ctx.lookup(a);
        const ap = ad instanceof PDFDict ? ad.lookupMaybe(N('AP'), PDFDict) : undefined;
        for (const [, v] of ap?.entries() ?? []) {
          const o = ctx.lookup(v);
          const streams = o instanceof PDFRawStream ? [o] : o instanceof PDFDict ? o.entries().map(([, w]) => ctx.lookup(w)) : [];
          for (const s of streams) if (s instanceof PDFRawStream) content(s, resourcesOf(s, res));
        }
      }
    }
    // every other object: what refers to what (font programs, profiles, metadata, files), and forms nobody draws
    for (const [, o] of ctx.enumerateIndirectObjects()) {
      if (o instanceof PDFRawStream) {
        const sub = o.dict.lookup(N('Subtype'));
        const type = o.dict.lookup(N('Type'));
        if (!this.roles.has(o)) {
          if (sub === N('Form') || o.dict.has(N('PatternType'))) content(o, o.dict.lookupMaybe(N('Resources'), PDFDict));
          else if (sub === N('Image')) this.roles.set(o, { kind: 'image' });
          else if (type === N('Metadata')) this.setRole(o, { kind: 'metadata' });
          else if (type === N('EmbeddedFile')) this.setRole(o, { kind: 'embedded', name: '' });
          else if (o.dict.has(N('FunctionType')) || type === N('CMap')) this.setRole(o, { kind: 'code' });
        }
      }
      this.refsIn(o instanceof PDFStream ? o.dict : o);
    }
  }

  /** The roles a dictionary or array gives to the streams it names (font programs, ICC profiles, metadata, files, CMaps). */
  private refsIn(o: PDFObject | undefined, depth = 0): void {
    if (!o || depth > 16) return;
    const ctx = this.doc.context;
    if (o instanceof PDFDict) {
      for (const k of ['FontFile', 'FontFile2', 'FontFile3']) this.setRole(ctx.lookup(o.get(N(k))), { kind: 'font' });
      this.setRole(ctx.lookup(o.get(N('Metadata'))), { kind: 'metadata' });
      for (const k of ['ToUnicode', 'Encoding', 'UseCMap']) this.setRole(ctx.lookup(o.get(N(k))), { kind: 'code' });
      const ef = o.lookup(N('EF'));
      if (ef instanceof PDFDict) {
        const name = [o.lookup(N('UF')), o.lookup(N('F'))].map((x) => (x instanceof PDFString || x instanceof PDFHexString ? x.decodeText() : '')).find((x) => x !== '') ?? '';
        for (const [, v] of ef.entries()) this.setRole(ctx.lookup(v), { kind: 'embedded', name });
      }
      for (const [, v] of o.entries()) if (!(v instanceof PDFRawStream) && !isRef(v)) this.refsIn(v, depth + 1);
    } else if (o instanceof PDFArray) {
      const first = ctx.lookup(o.get(0));
      if (first === N('ICCBased')) this.setRole(ctx.lookup(o.get(1)), { kind: 'icc' });
      for (const v of o.asArray()) if (!isRef(v)) this.refsIn(v, depth + 1);
    }
  }

  /* ---------- searching ---------- */

  /** The strings and names of a value's own structure (not following references), searched. */
  scanValue(v: PDFObject | undefined, object: number | null, skipKeys: readonly string[] = []): TermHit[] {
    const strings: string[] = [];
    const names: string[] = [];
    const binary: TermHit[] = [];
    const walk = (o: PDFObject | undefined, depth: number) => {
      if (!o || depth > 32) return;
      if (o instanceof PDFString || o instanceof PDFHexString) {
        const b = o.asBytes();
        if (looksBinary(b)) binary.push(...this.binaryHits(b, 'in Daten', object));
        else strings.push(...stringReadings(b, o.decodeText()));
      } else if (o instanceof PDFName) names.push(o.decodeText());
      else if (o instanceof PDFStream) walk(o.dict, depth + 1);
      else if (o instanceof PDFDict)
        for (const [k, x] of o.entries()) {
          if (depth === 0 && skipKeys.includes(k.decodeText())) continue;
          names.push(k.decodeText());
          walk(x, depth + 1);
        }
      else if (o instanceof PDFArray) for (const x of o.asArray()) walk(x, depth + 1);
    };
    walk(v, 0);
    return [...this.hits(this.found(strings), 'als Text', object), ...this.hits(this.foundInNames(names), 'als Name', object), ...binary].filter(uniqueHit());
  }

  /** The texts any of `names` holds (`nameHolds`). */
  private foundInNames(names: readonly string[]): string[] {
    if (names.length === 0) return [];
    const all = [...new Set(names)];
    return this.texts.filter((t) => all.some((n) => nameHolds(n, t)));
  }

  /** Every hit of the indirect object `ref` (its structure and, for a stream, its data). Cached. */
  scanRef(ref: PDFRef): Promise<TermHit[]> {
    const had = this.cache.get(ref.tag);
    if (had) return had;
    const p = this.scanObject(this.doc.context.lookup(ref), ref.objectNumber);
    this.cache.set(ref.tag, p);
    return p;
  }

  private async scanObject(o: PDFObject | undefined, object: number | null): Promise<TermHit[]> {
    if (this.empty || !o) return [];
    const out = this.scanValue(o, object);
    if (o instanceof PDFRawStream) out.push(...(await this.scanStream(o, object)));
    return out.filter(uniqueHit());
  }

  private binaryHits(b: Uint8Array, where: string, object: number | null): TermHit[] {
    if (this.binaryTexts.length === 0) return [];
    const hay = latin1(b).toLowerCase();
    return this.hits(
      this.binaryTexts.filter((t) => (this.binaryNeedles.get(t) ?? []).some((n) => hay.includes(n))),
      where,
      object,
    );
  }

  private async scanStream(s: PDFRawStream, object: number | null): Promise<TermHit[]> {
    const role = this.roles.get(s);
    if (role?.kind === 'image' || (!role && s.dict.lookup(N('Subtype')) === N('Image'))) return [];
    const d = decodeStreamData(s);
    if (!d.ok) return [{ text: '', where: `ein Datenstrom, der sich nicht lesen lässt (Filter ${d.reason})${this.label}`, object }];
    const b = d.bytes;
    if (role?.kind === 'content') return [...this.contentHits(b, role.resources, object), ...this.binaryHits(b, 'im Inhalt', object)];
    if (role?.kind === 'font') return this.binaryHits(b, 'in einer Schriftdatei', object);
    if (role?.kind === 'icc') return this.binaryHits(b, 'in einem Farbprofil', object);
    if (role?.kind === 'code') return this.binaryHits(b, 'in einer Zuordnungstabelle', object);
    if (role?.kind === 'embedded' || startsWith(b, [0x25, 0x50, 0x44, 0x46, 0x2d])) return this.fileHits(b, role?.kind === 'embedded' ? role.name : '', object);
    const text = asTextData(b);
    if (text !== null) return this.hits(this.found([text, xmlUnescaped(text)]), role?.kind === 'metadata' ? 'in den Metadaten' : 'in einem entpackten Datenstrom', object);
    return this.binaryHits(b, 'in einem entpackten Datenstrom', object);
  }

  /** An embedded file: a PDF opened and searched, an archive refused, a text read, anything else searched as bytes. */
  private async fileHits(b: Uint8Array, name: string, object: number | null): Promise<TermHit[]> {
    const what = name ? `im Anhang „${name}“` : 'in einem Anhang';
    if (startsWith(b, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
      if (this.depth >= 2) return [{ text: '', where: `${what}: eine PDF in einer PDF in einer PDF${this.label}`, object }];
      let inner: PDFDocument;
      try {
        inner = await PDFDocument.load(b.slice(), { updateMetadata: false, throwOnInvalidObject: false });
      } catch (e) {
        return [{ text: '', where: `${what}: ${e instanceof EncryptedPDFError ? 'eine verschlüsselte PDF' : 'eine PDF, die sich nicht öffnen lässt'}${this.label}`, object }];
      }
      const nested = new TermScanner(inner, this.texts, ` ${what}${this.label}`, this.depth + 1);
      return (await nested.scanAll()).map((h) => ({ ...h, object }));
    }
    for (const [sig, word] of ARCHIVES) if (startsWith(b, sig)) return [{ text: '', where: `${what}: ${word}, das sich nicht durchsuchen lässt${this.label}`, object }];
    const text = asTextData(b);
    if (text !== null) return this.hits(this.found([text, xmlUnescaped(text)]), what, object);
    return this.binaryHits(b, what, object);
  }

  /** A content stream read as tokens (see the file's comment). */
  private contentHits(b: Uint8Array, resources: PDFDict | undefined, object: number | null): TermHit[] {
    const ops: ContentOp[] = contentOps(b);
    const fonts = resources?.lookupMaybe(N('Font'), PDFDict);
    const readings = new Map<string, ReturnType<typeof fontReadings>>();
    const readingOf = (name: string | null) => {
      const k = name ?? '';
      let r = readings.get(k);
      if (!r) {
        const f = name !== null ? fonts?.lookupMaybe(N(name), PDFDict) : undefined;
        r = fontReadings(f);
        readings.set(k, r);
      }
      return r;
    };
    const shown: string[] = Array.from({ length: READINGS }, () => '');
    const others: string[] = [];
    const names: string[] = [];
    let font: string | null = null;
    const fontStack: (string | null)[] = [];
    for (const op of ops) {
      if (op.op === 'q') fontStack.push(font);
      else if (op.op === 'Q') font = fontStack.pop() ?? font;
      else if (op.op === 'Tf') {
        const f = op.operands[0];
        font = f && f.k === 'name' ? f.v : null;
      }
      const strs = shownStrings(op);
      if (strs.length > 0) {
        const r = readingOf(font);
        for (const s of strs) for (let k = 0; k < READINGS; k += 1) shown[k] += (r[k] as (c: Uint8Array) => string)(s);
      }
      // every other string and name (a marked-content property list, an inline image's dictionary); a shown string is read through its font only
      const o = operandStrings(SHOW_TEXT.has(op.op) ? [] : op.operands);
      for (const s of o.strings) if (!looksBinary(s)) others.push(...stringReadings(s));
      names.push(...o.names);
    }
    return [...this.hits(this.found(shown), 'im gezeichneten Inhalt', object), ...this.hits(this.found(others), 'als Text im Inhalt', object), ...this.hits(this.foundInNames(names), 'als Name im Inhalt', object)].filter(uniqueHit());
  }

  /** Every hit of every indirect object of the document. */
  async scanAll(): Promise<TermHit[]> {
    const out: TermHit[] = [];
    for (const [ref] of this.doc.context.enumerateIndirectObjects()) out.push(...(await this.scanRef(ref)));
    // the trailer's direct values (an Info dictionary written inline)
    const info = this.doc.context.trailerInfo.Info;
    if (info && !isRef(info)) out.push(...this.scanValue(info, null));
    return out;
  }
}

const isRef = (v: PDFObject | undefined): v is PDFRef => v instanceof PDFRef;

/** A filter keeping the first of equal hits (same text, place and object). */
function uniqueHit(): (h: TermHit) => boolean {
  const seen = new Set<string>();
  return (h) => {
    const k = `${h.text}\u0000${h.where}\u0000${h.object}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  };
}

/**
 * What copying page `i` carries (the library's `copyPages`: the page and everything it refers to, but its `Parent`; its
 * inherited attributes as its own): the indirect objects by tag, and the inherited values that are not indirect.
 */
export function pageClosure(doc: PDFDocument, i: number): { refs: PDFRef[]; inherited: PDFObject[] } {
  const ctx = doc.context;
  const node = doc.getPage(i).node;
  const seen = new Set<string>();
  const refs: PDFRef[] = [];
  const queue: PDFObject[] = [];
  const inherited: PDFObject[] = [];
  for (const [k, v] of node.entries()) if (k !== N('Parent')) queue.push(v);
  for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) {
    if (node.has(N(k))) continue;
    const v = node.getInheritableAttribute(N(k));
    if (v) {
      queue.push(v);
      if (!isRef(v)) inherited.push(v);
    }
  }
  const self = doc.getPage(i).ref;
  seen.add(self.tag);
  refs.push(self);
  while (queue.length > 0) {
    const o = queue.pop() as PDFObject;
    if (isRef(o)) {
      const r = o as PDFRef;
      if (seen.has(r.tag)) continue;
      seen.add(r.tag);
      refs.push(r);
      const v = ctx.lookup(r);
      // another page (a link's jump in the written file) is a place, not a part of this page: not followed
      if (v instanceof PDFDict && (v.lookup(N('Type')) === N('Page') || v.lookup(N('Type')) === N('Pages'))) {
        refs.pop();
        continue;
      }
      if (v) queue.push(v);
    } else if (o instanceof PDFStream) queue.push(...o.dict.entries().map(([, v]) => v));
    else if (o instanceof PDFDict) queue.push(...o.entries().map(([, v]) => v));
    else if (o instanceof PDFArray) queue.push(...o.asArray());
  }
  return { refs, inherited };
}

/** Every hit on page `i` (0-based): in what copying it carries (`pageClosure`), the page's `Parent` left out. */
export async function pageHits(scanner: TermScanner, i: number): Promise<TermHit[]> {
  const { refs, inherited } = pageClosure(scanner.doc, i);
  const self = scanner.doc.getPage(i).ref;
  const out: TermHit[] = [];
  for (const r of refs) {
    if (r === self) out.push(...scanner.scanValue(scanner.doc.getPage(i).node, r.objectNumber, ['Parent']));
    else out.push(...(await scanner.scanRef(r)));
  }
  for (const v of inherited) out.push(...scanner.scanValue(v, null));
  return out.filter(uniqueHit());
}
