import { decodeWindows1252 } from '../mime/charset.js';
import { htmlToText } from '../mime/html.js';

/**
 * The RTF body of an Outlook message (PR_RTF_COMPRESSED, [MS-OXRTFCP]) and a
 * small RTF → text reduction.
 *
 * Decompression follows the specification: a 4096-byte dictionary preloaded
 * with a fixed RTF prefix, control bytes read least significant bit first,
 * references of 12 bits offset and 4 bits length (+2). The CRC is not
 * checked. Tested only with data written by our own compressor
 * (`rtfKomprimieren`) — no real Outlook file was at hand (decision 0036).
 */

export const RTF_PREAMBLE =
  '{\\rtf1\\ansi\\mac\\deff0\\deftab720{\\fonttbl;}{\\f0\\fnil \\froman \\fswiss \\fmodern \\fscript \\fdecor MS Sans SerifSymbolArialTimes New RomanCourier{\\colortbl\\red0\\green0\\blue0\r\n\\par \\pard\\plain\\f0\\fs20\\b\\i\\u\\tab\\tx';

const LZFU = 0x75465a4c;
const MELA = 0x414c454d;

export type RtfResult = { ok: true; rtf: Uint8Array } | { ok: false; fehler: string };

export function unpackRtf(data: Uint8Array): RtfResult {
  if (data.length < 16) return { ok: false, fehler: 'RTF-Kopf unvollständig.' };
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const compSize = dv.getUint32(0, true);
  const rawSize = dv.getUint32(4, true);
  const kindValue = dv.getUint32(8, true);
  if (kindValue === MELA) return { ok: true, rtf: data.slice(16, 16 + rawSize) };
  if (kindValue !== LZFU)
    return { ok: false, fehler: `Unbekannte RTF-Kompression 0x${kindValue.toString(16)}.` };
  const dict = new Uint8Array(4096);
  for (let i = 0; i < RTF_PREAMBLE.length; i++) dict[i] = RTF_PREAMBLE.charCodeAt(i);
  let writeOne = RTF_PREAMBLE.length;
  const end = Math.min(data.length, 4 + compSize);
  const out: number[] = [];
  let i = 16;
  aussen: while (i < end) {
    const control = data[i++] ?? 0;
    for (let bit = 0; bit < 8 && i < end; bit++) {
      if (control & (1 << bit)) {
        const ref = ((data[i] ?? 0) << 8) | (data[i + 1] ?? 0);
        i += 2;
        const offset = ref >> 4;
        const length = (ref & 0xf) + 2;
        if (offset === writeOne) break aussen;
        for (let k = 0; k < length; k++) {
          const c = dict[(offset + k) % 4096] ?? 0;
          out.push(c);
          dict[writeOne] = c;
          writeOne = (writeOne + 1) % 4096;
        }
      } else {
        const c = data[i++] ?? 0;
        out.push(c);
        dict[writeOne] = c;
        writeOne = (writeOne + 1) % 4096;
      }
    }
  }
  if (out.length < rawSize)
    return {
      ok: false,
      fehler: `RTF nach dem Entpacken kürzer als angegeben (${out.length} von ${rawSize} Bytes).`,
    };
  return { ok: true, rtf: Uint8Array.from(out.slice(0, rawSize)) };
}

/**
 * Compress for tests: literals and back-references into the dictionary
 * (only matches inside the preloaded prefix and earlier output, greedy).
 */
export function compressRtf(rtf: Uint8Array): Uint8Array {
  const dict = new Uint8Array(4096);
  for (let i = 0; i < RTF_PREAMBLE.length; i++) dict[i] = RTF_PREAMBLE.charCodeAt(i);
  let writeOne = RTF_PREAMBLE.length;
  const stem: number[] = [];
  let i = 0;
  const write = (c: number) => {
    dict[writeOne] = c;
    writeOne = (writeOne + 1) % 4096;
  };
  let isDone = false;
  while (!isDone) {
    let control = 0;
    const group: number[] = [];
    for (let bit = 0; bit < 8; bit++) {
      if (i >= rtf.length) {
        control |= 1 << bit;
        group.push((writeOne >> 4) & 0xff, (writeOne << 4) & 0xf0);
        isDone = true;
        break;
      }
      // longest match in the dictionary (not overlapping the write position)
      let bestLength = 0;
      let bestOffset = 0;
      for (let v = 0; v < 4096; v++) {
        if (v === writeOne) continue;
        let l = 0;
        while (
          l < 17 &&
          i + l < rtf.length &&
          dict[(v + l) % 4096] === rtf[i + l] &&
          (v + l) % 4096 !== writeOne
        )
          l++;
        if (l > bestLength) {
          bestLength = l;
          bestOffset = v;
        }
      }
      if (bestLength >= 2) {
        control |= 1 << bit;
        const ref = (bestOffset << 4) | (bestLength - 2);
        group.push((ref >> 8) & 0xff, ref & 0xff);
        for (let k = 0; k < bestLength; k++) write(rtf[i + k] ?? 0);
        i += bestLength;
      } else {
        group.push(rtf[i] ?? 0);
        write(rtf[i] ?? 0);
        i++;
      }
    }
    stem.push(control, ...group);
  }
  const out = new Uint8Array(16 + stem.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, stem.length + 12, true);
  dv.setUint32(4, rtf.length, true);
  dv.setUint32(8, LZFU, true);
  dv.setUint32(12, 0, true);
  out.set(stem, 16);
  return out;
}

const SKIP = new Set([
  'fonttbl',
  'colortbl',
  'stylesheet',
  'info',
  'pict',
  'object',
  'header',
  'footer',
  'headerl',
  'headerr',
  'footerl',
  'footerr',
  'themedata',
  'colorschememapping',
  'latentstyles',
  'datastore',
  'xmlnstbl',
  'listtable',
  'listoverridetable',
  'rsidtbl',
  'generator',
  'mmathpr',
  'filetbl',
  'revtbl',
]);

export interface RtfText {
  text: string;
  /** The RTF encapsulated HTML (`\fromhtml1`); the text went through the HTML reduction. */
  ausHtml: boolean;
}

/**
 * RTF → text: groups, control words, `\'hh` (Windows-1252), `\uN` with its
 * fallback skipped, `\par`/`\line`/`\tab`. Destinations that hold no body text
 * are skipped. Encapsulated HTML (`\fromhtml1`) is rebuilt from `\*\htmltag`
 * and the text outside `\htmlrtf` and then reduced like an HTML body.
 */
export function rtfToText(rtf: Uint8Array): RtfText {
  const s = decodeWindows1252(rtf);
  const html = /\\fromhtml1/.test(s);
  interface MailState {
    ueberspringen: boolean;
    uc: number;
    htmltag: boolean;
    htmlrtf: boolean;
  }
  const stack: MailState[] = [];
  let z: MailState = { ueberspringen: false, uc: 1, htmltag: false, htmlrtf: false };
  let out = '';
  let omit = 0;
  let starGroup = false;
  let firstInGroup = false;
  const emit = (t: string) => {
    if (omit > 0) {
      const n = Math.min(omit, t.length);
      omit -= n;
      t = t.slice(n);
      if (!t) return;
    }
    if (z.ueberspringen) return;
    if (html && z.htmlrtf && !z.htmltag) return;
    out += t;
  };
  let i = 0;
  while (i < s.length) {
    const c = s[i] ?? '';
    if (c === '{') {
      stack.push(z);
      z = { ...z };
      firstInGroup = true;
      starGroup = false;
      i++;
      continue;
    }
    if (c === '}') {
      z = stack.pop() ?? z;
      firstInGroup = false;
      i++;
      continue;
    }
    if (c === '\\') {
      const n = s[i + 1] ?? '';
      if (n === '*') {
        starGroup = true;
        i += 2;
        continue;
      }
      if (n === "'") {
        const hex = s.slice(i + 2, i + 4);
        const b = Number.parseInt(hex, 16);
        if (Number.isFinite(b)) emit(decodeWindows1252(Uint8Array.of(b)));
        i += 4;
        continue;
      }
      if (n === '\\' || n === '{' || n === '}') {
        emit(n);
        i += 2;
        continue;
      }
      if (n === '~') {
        emit(' ');
        i += 2;
        continue;
      }
      if (n === '-' || n === '_') {
        i += 2;
        continue;
      }
      if (n === '\r' || n === '\n') {
        emit('\n');
        i += 2;
        continue;
      }
      const m = /^([a-zA-Z]{1,32})(-?\d{1,10})? ?/.exec(s.slice(i + 1, i + 50));
      if (!m) {
        i += 2;
        continue;
      }
      i += 1 + m[0].length;
      const wordText = (m[1] ?? '').toLowerCase();
      const param = m[2] !== undefined ? Number(m[2]) : null;
      if (
        firstInGroup &&
        (SKIP.has(wordText) || (starGroup && !(html && wordText === 'htmltag')))
      ) {
        z.ueberspringen = true;
      }
      if (firstInGroup && starGroup && html && wordText === 'htmltag') z.htmltag = true;
      firstInGroup = false;
      starGroup = false;
      switch (wordText) {
        case 'par':
        case 'line':
          emit('\n');
          break;
        case 'tab':
          emit('\t');
          break;
        case 'uc':
          z.uc = param ?? 1;
          break;
        case 'u': {
          let code = param ?? 0;
          if (code < 0) code += 65536;
          emit(String.fromCharCode(code));
          omit = z.uc;
          break;
        }
        case 'htmlrtf':
          z.htmlrtf = param !== 0;
          break;
        case 'bin':
          i += param ?? 0;
          break;
        default:
          break;
      }
      continue;
    }
    if (c === '\r' || c === '\n') {
      i++;
      continue;
    }
    firstInGroup = false;
    emit(c);
    i++;
  }
  if (html) return { text: htmlToText(out), ausHtml: true };
  return {
    text: out
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
    ausHtml: false,
  };
}
