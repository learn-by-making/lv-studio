import type { PdfDocument } from './document.js';
import {
  isDict,
  isKeyword,
  isName,
  isStream,
  isString,
  Reader,
  type PdfDict,
  type PdfValue,
} from './objects.js';
import { pdfText, winAnsi } from './text.js';

/**
 * Page text, best effort — only to place an annotation next to an OZ.
 *
 * Reads `Tj`, `TJ`, `'` and `"` with the position the text matrix gives
 * (`Tm`, `Td`, `TD`, `T*`, `TL`). The current transformation matrix (`cm`)
 * is **not** applied, so text in a scaled or moved form XObject lands in the
 * wrong place; form XObjects are not entered at all. A simple font's bytes are
 * read as WinAnsiEncoding when the font says so and as PDFDocEncoding
 * otherwise; a composite (Type0) font is not read, because its codes mean
 * nothing without the font's ToUnicode map — the page is then reported as
 * without readable text, never guessed.
 */

export interface TextChunk {
  x: number;
  y: number;
  text: string;
}

export interface PageText {
  stuecke: TextChunk[];
  /** Why the text is missing or incomplete; empty when it was read. */
  probleme: string[];
}

interface Font {
  lesbar: boolean;
  winAnsi: boolean;
}

async function fontEntries(doc: PdfDocument, page: PdfDict): Promise<Map<string, Font>> {
  const out = new Map<string, Font>();
  const res = await doc.geerbt(page, 'Resources');
  if (!isDict(res)) return out;
  const fonts = await doc.objekt(res.d.get('Font'));
  if (!isDict(fonts)) return out;
  for (const [name, ref] of fonts.d) {
    const f = await doc.objekt(ref);
    if (!isDict(f)) continue;
    const sub = f.d.get('Subtype');
    const enc = await doc.objekt(f.d.get('Encoding'));
    const readable = !isName(sub, 'Type0');
    out.set(name, { lesbar: readable, winAnsi: isName(enc, 'WinAnsiEncoding') });
  }
  return out;
}

export async function pageText(doc: PdfDocument, page: PdfDict): Promise<PageText> {
  const problems: string[] = [];
  const content = await doc.objekt(page.d.get('Contents'));
  const parts = Array.isArray(content) ? content : content === null ? [] : [content];
  const data: Uint8Array[] = [];
  for (const t of parts) {
    const s = await doc.objekt(t);
    if (!isStream(s)) continue;
    try {
      data.push(await doc.streamDaten(s));
    } catch (error) {
      problems.push(
        `Seiteninhalt nicht lesbar: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  const total = new Uint8Array(data.reduce((n, d) => n + d.length + 1, 0));
  let p = 0;
  for (const d of data) {
    total.set(d, p);
    total[p + d.length] = 10;
    p += d.length + 1;
  }
  const fonts = await fontEntries(doc, page);
  const chunks: TextChunk[] = [];
  const unreadableFonts = new Set<string>();

  let lineX = 0;
  let lineY = 0;
  let x = 0;
  let y = 0;
  let leading = 0;
  let fontEntry: Font = { lesbar: true, winAnsi: false };
  let fontName = '';
  const ops: PdfValue[] = [];
  const l = new Reader(total, 0);
  const n = (i: number) => {
    const v = ops[ops.length - i];
    return typeof v === 'number' ? v : 0;
  };
  const show = (w: PdfValue | undefined) => {
    const strings = Array.isArray(w) ? w.filter(isString) : isString(w) ? [w] : [];
    if (strings.length === 0) return;
    if (!fontEntry.lesbar) {
      unreadableFonts.add(fontName);
      return;
    }
    const text = strings.map((s) => (fontEntry.winAnsi ? winAnsi(s.b) : pdfText(s.b).text)).join('');
    chunks.push({ x, y, text });
  };
  const nextRow = (tx: number, ty: number) => {
    lineX += tx;
    lineY += ty;
    x = lineX;
    y = lineY;
  };

  try {
    for (;;) {
      const w = l.wert();
      if (w === undefined) break;
      if (!isKeyword(w)) {
        ops.push(w);
        continue;
      }
      switch (w.v) {
        case 'BT':
          lineX = 0;
          lineY = 0;
          x = 0;
          y = 0;
          break;
        case 'Tm':
          lineX = n(2);
          lineY = n(1);
          x = lineX;
          y = lineY;
          break;
        case 'Td':
          nextRow(n(2), n(1));
          break;
        case 'TD':
          leading = -n(1);
          nextRow(n(2), n(1));
          break;
        case 'TL':
          leading = n(1);
          break;
        case 'T*':
          nextRow(0, -leading);
          break;
        case 'Tf': {
          const name = ops[ops.length - 2];
          fontName = isName(name) ? name.v : '';
          fontEntry = fonts.get(fontName) ?? { lesbar: true, winAnsi: false };
          break;
        }
        case 'Tj':
        case 'TJ':
          show(ops[ops.length - 1]);
          break;
        case "'":
          nextRow(0, -leading);
          show(ops[ops.length - 1]);
          break;
        case '"':
          nextRow(0, -leading);
          show(ops[ops.length - 1]);
          break;
        case 'BI': {
          // inline image: skip to EI
          const ei = /\sEI[\s]/g;
          const rest = new TextDecoder('latin1').decode(total.subarray(l.pos));
          const m = ei.exec(rest);
          l.pos = m ? l.pos + m.index + m[0].length : total.length;
          break;
        }
        default:
          break;
      }
      ops.length = 0;
    }
  } catch (error) {
    problems.push(
      `Seiteninhalt nur teilweise gelesen: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (unreadableFonts.size > 0) {
    problems.push(
      `Text in Schrift ${[...unreadableFonts].join(', ')} nicht lesbar (zusammengesetzte Schrift ohne einfache Kodierung).`,
    );
  }
  return { stuecke: chunks, probleme: problems };
}
