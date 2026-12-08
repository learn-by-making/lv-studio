/**
 * Bytes and characters: base64, quoted-printable, charsets.
 *
 * Mail bodies are bytes in a transfer encoding in a charset. The splitting of
 * a MIME message works on a „binary string" (one char per byte, Latin-1), so
 * no byte is changed before the part knows its own charset.
 */

/** One char per byte. */
export function binary(bytes: Uint8Array): string {
  let s = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    s += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return s;
}

export function bytesFrom(binaryText: string): Uint8Array {
  const out = new Uint8Array(binaryText.length);
  for (let i = 0; i < binaryText.length; i++) out[i] = binaryText.charCodeAt(i) & 0xff;
  return out;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_VALUE = new Int16Array(256).fill(-1);
for (let i = 0; i < B64.length; i++) B64_VALUE[B64.charCodeAt(i)] = i;
B64_VALUE['-'.charCodeAt(0)] = 62;
B64_VALUE['_'.charCodeAt(0)] = 63;

/** Base64 without a library; characters outside the alphabet (line breaks) are skipped, missing padding tolerated. */
export function decodeBase64(text: string): Uint8Array {
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 61) break; // '='
    const w = c < 256 ? (B64_VALUE[c] ?? -1) : -1;
    if (w < 0) continue;
    buffer = (buffer << 6) | w;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

export function encodeBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    s += B64[(n >> 18) & 63];
    s += B64[(n >> 12) & 63];
    s += b === undefined ? '=' : B64[(n >> 6) & 63];
    s += c === undefined ? '=' : B64[n & 63];
  }
  return s;
}

const HEX = /^[0-9A-Fa-f]{2}$/;

/** Quoted-printable (RFC 2045 §6.7): soft breaks removed, `=XX` decoded, a stray `=` kept as it is. */
export function qpDecode(text: string): Uint8Array {
  const withoutBreak = text.replace(/=[ \t]*\r?\n/g, '');
  const out: number[] = [];
  for (let i = 0; i < withoutBreak.length; i++) {
    const c = withoutBreak.charCodeAt(i);
    if (c === 61) {
      const hex = withoutBreak.slice(i + 1, i + 3);
      if (HEX.test(hex)) {
        out.push(Number.parseInt(hex, 16));
        i += 2;
        continue;
      }
    }
    out.push(c & 0xff);
  }
  return Uint8Array.from(out);
}

const ALIAS: Record<string, string> = {
  utf8: 'utf-8',
  'utf-8': 'utf-8',
  latin1: 'iso-8859-1',
  'latin-1': 'iso-8859-1',
  'iso8859-1': 'iso-8859-1',
  'iso-8859-1': 'iso-8859-1',
  'iso_8859-1': 'iso-8859-1',
  'iso-8859-15': 'iso-8859-15',
  cp1252: 'windows-1252',
  'windows-1252': 'windows-1252',
  'x-cp1252': 'windows-1252',
  'us-ascii': 'utf-8',
  ascii: 'utf-8',
};

export interface Decoded {
  text: string;
  /** Set when the charset was unknown or missing and a fallback was used. */
  hinweis?: string;
}

/**
 * Bytes 0x80–0x9F of Windows-1252 as the WHATWG Encoding Standard maps them
 * (the five bytes it leaves undefined stay as they are). Browsers decode them
 * so; Node 24 decodes them as Latin-1 control characters, which turned „–“ into
 * U+0096. Applied after every Windows-1252 decode, so a conforming decoder sees
 * no change.
 */
const CP1252_C1 =
  '€‚ƒ„…†‡ˆ‰Š‹ŒŽ' +
  '‘’“”•–—˜™š›œžŸ';

function cp1252Controls(text: string): string {
  return text.replace(/[-]/g, (c) => CP1252_C1.charAt(c.charCodeAt(0) - 0x80));
}

function decodeWith(decoder: InstanceType<typeof TextDecoder>, bytes: Uint8Array): string {
  const text = decoder.decode(bytes);
  return decoder.encoding === 'windows-1252' ? cp1252Controls(text) : text;
}

/** Bytes → text in Windows-1252, the same in every runtime. */
export function decodeWindows1252(bytes: Uint8Array): string {
  return decodeWith(new TextDecoder('windows-1252'), bytes);
}

function tryParse(bytes: Uint8Array, label: string, fatal: boolean): string | null {
  try {
    return decodeWith(new TextDecoder(label, { fatal }), bytes);
  } catch {
    return null;
  }
}

/**
 * Bytes → text in the named charset. Without a charset: UTF-8 if the bytes are
 * valid UTF-8, else Windows-1252 (what an old German mail client sends), and
 * said so. An unknown charset falls back the same way, also said so.
 */
export function decodeText(bytes: Uint8Array, charset: string | null | undefined): Decoded {
  const raw = (charset ?? '').trim().toLowerCase().replace(/^"|"$/g, '');
  if (raw) {
    const label = ALIAS[raw] ?? raw;
    const text = tryParse(bytes, label, false);
    if (text !== null) return { text };
  }
  const utf8 = tryParse(bytes, 'utf-8', true);
  const hint = raw
    ? `Zeichensatz „${raw}" unbekannt, als ${utf8 !== null ? 'UTF-8' : 'Windows-1252'} gelesen.`
    : undefined;
  if (utf8 !== null) return hint ? { text: utf8, hinweis: hint } : { text: utf8 };
  const text = tryParse(bytes, 'windows-1252', false) ?? binary(bytes);
  return {
    text,
    hinweis:
      hint ?? 'Kein Zeichensatz angegeben und kein gültiges UTF-8, als Windows-1252 gelesen.',
  };
}
