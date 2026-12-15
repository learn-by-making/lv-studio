import { PDFArray, PDFDict, type PDFDocument, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import { contentOps, shownStrings, SHOW_TEXT } from './content.js';
import { parseToUnicode } from './fonts.js';
import { decodeStreamData } from './streams.js';

/**
 * Codes a font does not map to text (Schwärzen, fifth review, A6b). A composite font (Type0) with the encoding
 * `Identity-H` or `Identity-V` shows two-byte codes; its `ToUnicode` map (9.10.3) says which text each stands for. A
 * code the map lacks — a ligature glyph a producer forgot, say „fi“ — is read by pdf.js as the code itself, a character
 * that has nothing to do with what the reader sees („Hoʕnger“ for „Hofinger“). The search then cannot find the word.
 *
 * `unmappedChars` walks a page's content and every form it draws (each stream once, `Do` followed into the form's own
 * resources), keeps the font of `Tf` through `q`/`Q`, and reads each text object (`BT` … `ET`) through its fonts' maps;
 * a code the map lacks that stands between two mapped letters of the same text object is named — as the character
 * pdf.js reads for it. A code at a word's edge (a symbol, a bullet) is no sign. A composite font without any ToUnicode
 * map, and a simple font (pdf.js reads its codes through its encoding), are not counted here. Pure, never throws.
 */

const N = (s: string) => PDFName.of(s);
const LETTER = /\p{L}/u;

type UnicodeMap = ReturnType<typeof parseToUnicode>;

/** The ToUnicode map of a composite font with an Identity encoding, read once; `null`: not such a font, or no map. */
function identityMap(font: PDFDict | undefined, cache: Map<PDFDict, UnicodeMap | null>): UnicodeMap | null {
  if (!font) return null;
  if (cache.has(font)) return cache.get(font) ?? null;
  let m: UnicodeMap | null = null;
  const enc = font.lookup(N('Encoding'));
  if (font.lookup(N('Subtype')) === N('Type0') && (enc === N('Identity-H') || enc === N('Identity-V'))) {
    const tu = font.lookup(N('ToUnicode'));
    if (tu instanceof PDFRawStream) {
      const d = decodeStreamData(tu);
      if (d.ok) {
        const parsed = parseToUnicode(d.bytes);
        if (parsed.map.size > 0) m = parsed;
      }
    }
  }
  cache.set(font, m);
  return m;
}

/** The characters pdf.js reads on page `i` (0-based) of `doc` for codes its fonts do not map, between two mapped letters (see the file's comment); empty: none. */
export function unmappedChars(doc: PDFDocument, i: number): string {
  const found = new Set<string>();
  try {
    const ctx = doc.context;
    const maps = new Map<PDFDict, UnicodeMap | null>();
    const seen = new Set<PDFRawStream>();
    const walk = (stream: PDFRawStream, resources: PDFDict | undefined, depth: number): void => {
      if (seen.has(stream) || depth > 8) return;
      seen.add(stream);
      const d = decodeStreamData(stream);
      if (!d.ok) return;
      const fonts = resources?.lookupMaybe(N('Font'), PDFDict);
      const xo = resources?.lookupMaybe(N('XObject'), PDFDict);
      let font: PDFDict | undefined;
      const saved: (PDFDict | undefined)[] = [];
      // one text object: each code with its text, or `null` where the map lacks it
      let run: { text: string | null; code: number }[] = [];
      const flush = () => {
        run.forEach((x, k) => {
          const before = run[k - 1]?.text;
          const after = run[k + 1]?.text;
          if (x.text === null && typeof before === 'string' && typeof after === 'string' && LETTER.test(before.slice(-1)) && LETTER.test(after.slice(0, 1))) found.add(String.fromCharCode(x.code));
        });
        run = [];
      };
      for (const o of contentOps(d.bytes)) {
        if (o.op === 'q') saved.push(font);
        else if (o.op === 'Q') font = saved.pop();
        else if (o.op === 'BT' || o.op === 'ET') flush();
        else if (o.op === 'Tf') {
          const name = o.operands[0];
          font = name?.k === 'name' ? fonts?.lookupMaybe(N(name.v), PDFDict) : undefined;
        } else if (SHOW_TEXT.has(o.op)) {
          const m = identityMap(font, maps);
          for (const s of shownStrings(o)) {
            // a font this walk does not read: its text breaks the run
            if (!m) run.push({ text: '', code: 0 });
            else for (let k = 0; k + 1 < s.length; k += 2) {
              const code = ((s[k] as number) << 8) | (s[k + 1] as number);
              run.push({ text: m.map.get(`2:${code}`) ?? null, code });
            }
          }
        } else if (o.op === 'Do') {
          const n = o.operands[o.operands.length - 1];
          const x = n?.k === 'name' ? ctx.lookup(xo?.get(N(n.v))) : undefined;
          if (x instanceof PDFRawStream && x.dict.lookup(N('Subtype')) === N('Form')) walk(x, x.dict.lookupMaybe(N('Resources'), PDFDict) ?? resources, depth + 1);
        }
      }
      flush();
    };
    const node = doc.getPage(i).node;
    const resources = node.Resources();
    const c = node.get(N('Contents'));
    const list = ctx.lookup(c) instanceof PDFArray ? (ctx.lookup(c) as PDFArray).asArray() : c === undefined ? [] : [c];
    for (const r of list) {
      const s = ctx.lookup(r);
      if (s instanceof PDFRawStream) walk(s, resources, 0);
    }
  } catch {
    // what cannot be read names nothing
  }
  return [...found].join('');
}
