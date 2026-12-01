import type { Address } from '../types.js';
import { decodeBase64, bytesFrom, decodeText, qpDecode } from './charset.js';

/**
 * RFC 5322 header fields, RFC 2047 encoded words, RFC 2231 parameters,
 * addresses, Message-IDs and dates.
 */

export interface MailHeaderRow {
  /** Lower case. */
  name: string;
  /** Unfolded, not yet decoded. */
  wert: string;
}

/** Split a header block into fields; a line starting with space or tab continues the previous one. */
export function splitHeader(text: string): MailHeaderRow[] {
  const fields: MailHeaderRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (/^[ \t]/.test(line)) {
      const last = fields[fields.length - 1];
      if (last) last.wert += ` ${line.trim()}`;
      continue;
    }
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    fields.push({
      name: line.slice(0, colon).trim().toLowerCase(),
      wert: line.slice(colon + 1).trim(),
    });
  }
  return fields;
}

export function field(header: readonly MailHeaderRow[], name: string): string | null {
  return header.find((k) => k.name === name)?.wert ?? null;
}

const ENCODED_WORD = /=\?([^?\s]+)\?([BbQq])\?([^?]*)\?=/g;

/** RFC 2047: `=?utf-8?Q?Gr=C3=BC=C3=9Fe?=` → „Grüße". Whitespace between two encoded words is dropped. */
export function encodedWords(value: string): string {
  const combined = value.replace(/(\?=)\s+(?==\?)/g, '$1');
  return combined.replace(ENCODED_WORD, (_, charset: string, kindValue: string, content: string) => {
    const snap = charset.split('*')[0] ?? charset;
    const bytes =
      kindValue.toUpperCase() === 'B'
        ? decodeBase64(content)
        : qpDecode(content.replace(/_/g, ' '));
    return decodeText(bytes, snap).text;
  });
}

function percentDecode(text: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '%' && /^[0-9A-Fa-f]{2}$/.test(text.slice(i + 1, i + 3))) {
      out.push(Number.parseInt(text.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      // ASCII as it stands; anything else (already decoded header text) as UTF-8.
      const c = text.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else out.push(...new TextEncoder().encode(text[i] ?? ''));
    }
  }
  return Uint8Array.from(out);
}

/** Split `a; b="c; d"; e=f` at semicolons outside quotes. */
function splitOnSemicolon(value: string): string[] {
  const pieces: string[] = [];
  let current = '';
  let inQuote = false;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c === '\\' && inQuote) {
      current += value[i + 1] ?? '';
      i++;
      continue;
    }
    if (c === '"') inQuote = !inQuote;
    if (c === ';' && !inQuote) {
      pieces.push(current);
      current = '';
      continue;
    }
    current += c;
  }
  pieces.push(current);
  return pieces.map((t) => t.trim()).filter((t) => t !== '');
}

export interface ParameterValue {
  wert: string;
  params: Record<string, string>;
}

/**
 * `text/plain; charset="utf-8"` → `{ wert: 'text/plain', params: { charset: 'utf-8' } }`.
 * RFC 2231 (`filename*=UTF-8''Gr%C3%BC.pdf`, `filename*0*=…; filename*1*=…`) is joined
 * and decoded; an RFC 2047 word inside a quoted value (what many clients send) as well.
 */
export function parameter(raw: string): ParameterValue {
  const [headerValue = '', ...rest] = splitOnSemicolon(raw);
  const params: Record<string, string> = {};
  const continuations: Record<string, { nr: number; kodiert: boolean; wert: string }[]> = {};
  for (const part of rest) {
    const same = part.indexOf('=');
    if (same <= 0) continue;
    const keyText = part.slice(0, same).trim().toLowerCase();
    let value = part.slice(same + 1).trim();
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) value = value.slice(1, -1);
    const m = /^([^*]+)\*(?:(\d+)\*?)?$/.exec(keyText);
    if (m?.[1]) {
      const name = m[1];
      const no = m[2] === undefined ? 0 : Number(m[2]);
      const encodedText = keyText.endsWith('*');
      const list = continuations[name] ?? [];
      list.push({ nr: no, kodiert: encodedText, wert: value });
      continuations[name] = list;
      continue;
    }
    params[keyText] = encodedWords(value);
  }
  for (const [name, list] of Object.entries(continuations)) {
    list.sort((a, b) => a.nr - b.nr);
    let charset = 'utf-8';
    const bytes: number[] = [];
    for (const [i, t] of list.entries()) {
      let value = t.wert;
      if (t.kodiert && i === 0) {
        const m = /^([^']*)'[^']*'(.*)$/.exec(value);
        if (m) {
          charset = m[1] || 'utf-8';
          value = m[2] ?? '';
        }
      }
      bytes.push(
        ...(t.kodiert ? percentDecode(value) : percentDecode(value.replace(/%/g, '%25'))),
      );
    }
    params[name] = decodeText(Uint8Array.from(bytes), charset).text;
  }
  return { wert: headerValue.trim().toLowerCase(), params };
}

/** Message-IDs from `<a@b> <c@d>`, without angle brackets. */
export function messageIds(value: string | null): string[] {
  if (!value) return [];
  const ids = [...value.matchAll(/<([^<>\s]+)>/g)].map((m) => m[1] ?? '');
  if (ids.length === 0 && /^\S+@\S+$/.test(value.trim())) return [value.trim()];
  return ids.filter((x) => x !== '');
}

/** Split an address list at commas outside quotes and angle brackets. */
function splitAddresses(value: string): string[] {
  const pieces: string[] = [];
  let current = '';
  let inQuote = false;
  let depth = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c === '\\' && inQuote) {
      current += c + (value[i + 1] ?? '');
      i++;
      continue;
    }
    if (c === '"') inQuote = !inQuote;
    else if (!inQuote && c === '<') depth++;
    else if (!inQuote && c === '>') depth = Math.max(0, depth - 1);
    if (c === ',' && !inQuote && depth === 0) {
      pieces.push(current);
      current = '';
      continue;
    }
    current += c;
  }
  pieces.push(current);
  return pieces.map((t) => t.trim()).filter((t) => t !== '');
}

/** `"Sandvoss, Henrike" <h.sandvoss@example.org>, b@example.org` → addresses. Groups are flattened. */
export function addresses(raw: string | null): Address[] {
  if (!raw) return [];
  // Groups: „Projektteam: a@b, c@d;" — keep the members.
  const withoutGroups = raw.replace(/(^|,)\s*[^,"<>:]+:\s*([^;]*);/g, '$1$2');
  const out: Address[] = [];
  for (const part of splitAddresses(withoutGroups)) {
    const angle = /^(.*)<([^<>]+)>\s*(?:\(.*\))?$/.exec(part);
    if (angle) {
      const name = encodedWords(
        (angle[1] ?? '')
          .trim()
          .replace(/^"(.*)"$/, '$1')
          .replace(/\\(.)/g, '$1'),
      ).trim();
      out.push({ name: name || null, adresse: (angle[2] ?? '').trim() });
      continue;
    }
    const comment = /^([^\s()]+@[^\s()]+)\s*(?:\((.*)\))?$/.exec(part);
    if (comment) {
      const name = comment[2] ? encodedWords(comment[2]).trim() : '';
      out.push({ name: name || null, adresse: comment[1] ?? '' });
    }
  }
  return out;
}

export function addressText(a: Address | null): string {
  if (!a) return 'unbekannt';
  return a.name ? `${a.name} <${a.adresse}>` : a.adresse;
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
  // German clients that localise the header (wrong, but seen)
  mär: 3,
  mai: 5,
  okt: 10,
  dez: 12,
};

const ZONES: Record<string, number> = {
  ut: 0,
  utc: 0,
  gmt: 0,
  z: 0,
  est: -300,
  edt: -240,
  cst: -360,
  cdt: -300,
  mst: -420,
  mdt: -360,
  pst: -480,
  pdt: -420,
  cet: 60,
  cest: 120,
  mez: 60,
  mesz: 120,
};

const two = (n: number) => String(n).padStart(2, '0');

/** ISO 8601 with the offset, from minutes. */
export function isoWithOffset(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  secondOfMinute: number,
  offsetMinutes: number,
): string {
  const vz = offsetMinutes < 0 ? '-' : '+';
  const v = Math.abs(offsetMinutes);
  return `${year}-${two(month)}-${two(day)}T${two(hour)}:${two(minute)}:${two(secondOfMinute)}${vz}${two(Math.floor(v / 60))}:${two(v % 60)}`;
}

/**
 * RFC 5322 date („Tue, 14 Oct 2026 10:12:33 +0200") → ISO with the sender's
 * offset. Obsolete zone names are read; an unknown zone yields `null`
 * rather than a guessed offset. The day of week is not checked.
 */
export function readDate(raw: string | null): string | null {
  if (!raw) return null;
  const m =
    /(\d{1,2})\s+([A-Za-zä]{3})[a-zä]*\.?\s+(\d{2,4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([+-]\d{4}|[A-Za-z]{1,5})?/.exec(
      raw,
    );
  if (!m) return null;
  const day = Number(m[1]);
  const month = MONTHS[(m[2] ?? '').toLowerCase()];
  let year = Number(m[3]);
  if ((m[3] ?? '').length === 2) year += year < 50 ? 2000 : 1900;
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const secondOfMinute = m[6] ? Number(m[6]) : 0;
  if (!month) return null;
  let offset = 0;
  const zoneValue = m[7];
  if (zoneValue) {
    if (/^[+-]\d{4}$/.test(zoneValue)) {
      const v = Number(zoneValue.slice(1, 3)) * 60 + Number(zoneValue.slice(3, 5));
      offset = zoneValue[0] === '-' ? -v : v;
    } else {
      const z = ZONES[zoneValue.toLowerCase()];
      if (z === undefined) return null;
      offset = z;
    }
  }
  const sample = new Date(Date.UTC(year, month - 1, day, hour, minute, secondOfMinute));
  if (
    sample.getUTCDate() !== day ||
    sample.getUTCMonth() !== month - 1 ||
    hour > 23 ||
    minute > 59 ||
    secondOfMinute > 60
  ) {
    return null;
  }
  return isoWithOffset(year, month, day, hour, minute, Math.min(secondOfMinute, 59), offset);
}

/** The header text as bytes → text: UTF-8 where valid (RFC 6532), else Windows-1252. */
export function headerText(binaryHeader: string): string {
  return decodeText(bytesFrom(binaryHeader), null).text;
}
