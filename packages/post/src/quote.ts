/**
 * Separate what a mail says now from what it quotes.
 *
 * A reply carries the previous mail below it („Am … schrieb …:", Outlook's
 * „Von: … Gesendet: …" block, „-----Ursprüngliche Nachricht-----") or inline
 * as „> …" lines. Quoted text was evaluated when it arrived; reading it again
 * would answer a point twice or file a question that is already open. So only
 * the `neu` sections are evaluated.
 *
 * A **forward** is different: the forwarded mail is new to this office. In a
 * mail whose subject starts with WG:/Fwd: or whose separator says
 * „Weitergeleitete Nachricht", the part below the separator is `weitergeleitet`
 * and is evaluated (proposals from it say so).
 *
 * The signature (after „-- " or a closing formula such as „Mit freundlichen
 * Grüßen") is `signatur` and not evaluated.
 */

export type SectionKind = 'neu' | 'zitat' | 'weitergeleitet' | 'signatur';

export interface Section {
  art: SectionKind;
  /** Offsets into the text. */
  von: number;
  bis: number;
  text: string;
}

export interface QuoteSplit {
  abschnitte: Section[];
  /** The `neu` sections joined (what the sender wrote now). */
  neu: string;
  /** The quoted sections joined. */
  zitat: string;
  /** Which marker cut the reply from the quoted mail, if any. */
  trenner: string | null;
}

interface MailRow {
  text: string;
  von: number;
  bis: number;
}

function linesOf(text: string): MailRow[] {
  const out: MailRow[] = [];
  let pos = 0;
  for (const t of text.split('\n')) {
    out.push({ text: t, von: pos, bis: pos + t.length });
    pos += t.length + 1;
  }
  return out;
}

const ORIGINAL =
  /^\s*-{2,}\s*(Ursprüngliche Nachricht|Original Message|Originalnachricht)\s*-{2,}\s*$/i;
const FORWARDED =
  /^\s*-{2,}\s*(Weitergeleitete Nachricht|Forwarded message|Weitergeleitete E-Mail)\s*-{2,}\s*$/i;
const WROTE = /^\s*(Am|On)\s.+\b(schrieb|wrote)\b[^:]*:\s*$/i;
const WROTE_START = /^\s*(Am|On)\s+\S/i;
const FROM = /^\s*\*?(Von|From)\s*:\*?\s*\S/i;
const SENT = /^\s*\*?(Gesendet|Sent|Datum|Date)\s*:\*?\s*\S/i;
const SEPARATOR_LINE = /^\s*_{8,}\s*$/;
export const CLOSING =
  // `\b` falls either side of „ß", so the end of the word is a Unicode lookahead.
  /^\s*((mit\s+)?(freundlichen|besten|vielen|herzlichen|schönen|liebe[n]?|viele|beste|freundliche|herzliche)\s+gr(ü|ue)(ß|ss)(e|en)|mfg|gru(ß|ss)|best regards|kind regards)(?![\p{L}])/iu;
const SIGNATURE = /^--\s?$/;

/** Find where the quoted original starts, and whether it is a forward. */
function intersection(lines: MailRow[]): { index: number; trenner: string; weiter: boolean } | null {
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i]?.text ?? '';
    if (/^\s*>/.test(t)) continue;
    if (FORWARDED.test(t)) return { index: i, trenner: t.trim(), weiter: true };
    if (ORIGINAL.test(t)) return { index: i, trenner: t.trim(), weiter: false };
    if (WROTE.test(t)) return { index: i, trenner: t.trim(), weiter: false };
    const next = lines[i + 1]?.text ?? '';
    if (WROTE_START.test(t) && !/[.!?]\s*$/.test(t) && WROTE.test(`${t} ${next}`)) {
      return { index: i, trenner: `${t.trim()} ${next.trim()}`, weiter: false };
    }
    if (FROM.test(t)) {
      for (let k = i + 1; k <= i + 5 && k < lines.length; k++) {
        if (SENT.test(lines[k]?.text ?? '')) {
          const start = i > 0 && SEPARATOR_LINE.test(lines[i - 1]?.text ?? '') ? i - 1 : i;
          return { index: start, trenner: 'Von: … Gesendet: …', weiter: false };
        }
      }
    }
  }
  return null;
}

export function isForward(subject: string): boolean {
  return /^\s*(wg|fwd?|fw|weitergeleitet)\s*:/i.test(subject);
}

export function splitQuote(
  text: string,
  options: { weiterleitung?: boolean } = {},
): QuoteSplit {
  const lines = linesOf(text);
  const s = intersection(lines);
  const end = s ? s.index : lines.length;
  const kinds: SectionKind[] = [];
  let signature = false;
  for (let i = 0; i < end; i++) {
    const t = lines[i]?.text ?? '';
    if (!signature && (SIGNATURE.test(t) || CLOSING.test(t))) signature = true;
    if (signature) kinds.push('signatur');
    else kinds.push(/^\s*>/.test(t) ? 'zitat' : 'neu');
  }
  const bottom: SectionKind =
    s && (s.weiter || options.weiterleitung) ? 'weitergeleitet' : 'zitat';
  for (let i = end; i < lines.length; i++) {
    const t = lines[i]?.text ?? '';
    // Inside a forward, a quote of a quote stays a quote, and the separator line is no content.
    const separatorRow = i === end && bottom === 'weitergeleitet';
    kinds.push(separatorRow || (bottom === 'weitergeleitet' && /^\s*>/.test(t)) ? 'zitat' : bottom);
  }
  // In a forward, the forwarded mail's own signature is not evaluated either.
  if (bottom === 'weitergeleitet') {
    let sig = false;
    for (let i = end + 1; i < lines.length; i++) {
      const t = lines[i]?.text ?? '';
      if (kinds[i] !== 'weitergeleitet') continue;
      if (!sig && (SIGNATURE.test(t) || CLOSING.test(t))) sig = true;
      if (sig) kinds[i] = 'signatur';
    }
  }
  const sections: Section[] = [];
  for (const [i, z] of lines.entries()) {
    const kindValue = kinds[i] ?? 'neu';
    const lastOne = sections[sections.length - 1];
    if (lastOne && lastOne.art === kindValue) {
      lastOne.bis = z.bis;
      lastOne.text = text.slice(lastOne.von, lastOne.bis);
    } else {
      sections.push({ art: kindValue, von: z.von, bis: z.bis, text: z.text });
    }
  }
  const connect = (kindValue: SectionKind) =>
    sections
      .filter((a) => a.art === kindValue)
      .map((a) => a.text.trim())
      .filter((t) => t !== '')
      .join('\n\n');
  return {
    abschnitte: sections,
    neu: connect('neu'),
    zitat: connect('zitat'),
    trenner: s?.trenner ?? null,
  };
}
