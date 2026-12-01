import type { Attachment, MailReadResult, Mail, Meldung, TextProvenance } from '../types.js';
import { htmlToText } from './html.js';
import {
  addresses,
  readDate,
  encodedWords,
  field,
  type MailHeaderRow,
  headerText,
  splitHeader,
  messageIds,
  parameter,
} from './header.js';
import { decodeBase64, binary, bytesFrom, decodeText, qpDecode } from './charset.js';

/**
 * An .eml file (RFC 5322 + MIME, RFC 2045–2049).
 *
 * The body is chosen as a mail client would show it: in multipart/alternative
 * text/plain is preferred (the sender's own text, no markup to reduce), else
 * text/html reduced to text; in multipart/mixed the first text part is the
 * body and the rest are attachments; in multipart/related the first part is
 * the body and the others are inline resources. A forwarded message/rfc822
 * part is kept as an attachment (`.eml`), not read into this mail's text.
 */

interface MailPart {
  kopf: MailHeaderRow[];
  typ: string;
  params: Record<string, string>;
  dispo: string | null;
  dispoParams: Record<string, string>;
  cte: string;
  /** Raw body, binary string, still in its transfer encoding. */
  roh: string;
  teile: MailPart[];
}

const MAX_DEPTH = 12;

function split(binaryText: string): { kopf: string; rumpf: string } {
  const m = /\r?\n\r?\n/.exec(binaryText);
  if (!m) return { kopf: binaryText, rumpf: '' };
  return { kopf: binaryText.slice(0, m.index), rumpf: binaryText.slice(m.index + m[0].length) };
}

function regexText(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function decompose(
  binaryText: string,
  report: Meldung[],
  depth: number,
  defaultType = 'text/plain',
): MailPart {
  const { kopf: kopfRoh, rumpf: stem } = split(binaryText);
  const header = splitHeader(headerText(kopfRoh));
  const ct = parameter(field(header, 'content-type') ?? defaultType);
  const cd = field(header, 'content-disposition');
  const dispo = cd ? parameter(cd) : null;
  const part: MailPart = {
    kopf: header,
    typ: ct.wert || defaultType,
    params: ct.params,
    dispo: dispo?.wert ?? null,
    dispoParams: dispo?.params ?? {},
    cte: (field(header, 'content-transfer-encoding') ?? '7bit').trim().toLowerCase(),
    roh: stem,
    teile: [],
  };
  if (part.typ.startsWith('multipart/')) {
    const limit = part.params.boundary;
    if (!limit) {
      report.push({ art: 'unklar', text: `${part.typ} ohne boundary, als Text gelesen.` });
      part.typ = 'text/plain';
      return part;
    }
    if (depth >= MAX_DEPTH) {
      report.push({
        art: 'verworfen',
        text: 'MIME-Verschachtelung zu tief, innere Teile nicht gelesen.',
      });
      return part;
    }
    const separator = new RegExp(`(?:^|\\r?\\n)--${regexText(limit)}(--)?[ \\t]*(?=\\r?\\n|$)`, 'g');
    const chunks: string[] = [];
    let last = -1;
    let end = false;
    for (const m of stem.matchAll(separator)) {
      if (last >= 0) chunks.push(stem.slice(last, m.index));
      last = m.index + m[0].length;
      if (m[1]) {
        end = true;
        break;
      }
    }
    if (last >= 0 && !end) {
      chunks.push(stem.slice(last));
      report.push({
        art: 'unklar',
        text: `Abschlussgrenze von ${part.typ} fehlt, letzter Teil bis Dateiende gelesen.`,
      });
    }
    if (last < 0) report.push({ art: 'unklar', text: `${part.typ}: keine Teile gefunden.` });
    const insideType = part.typ === 'multipart/digest' ? 'message/rfc822' : 'text/plain';
    part.teile = chunks.map((s) => decompose(s.replace(/^\r?\n/, ''), report, depth + 1, insideType));
  }
  return part;
}

function decodeStem(part: MailPart, report: Meldung[]): Uint8Array {
  switch (part.cte) {
    case 'base64':
      return decodeBase64(part.roh);
    case 'quoted-printable':
      return qpDecode(part.roh);
    case '7bit':
    case '8bit':
    case 'binary':
      return bytesFrom(part.roh);
    default:
      report.push({
        art: 'unklar',
        text: `Transferkodierung „${part.cte}" unbekannt, unverändert gelesen.`,
      });
      return bytesFrom(part.roh);
  }
}

function fileNameOf(part: MailPart): string | null {
  return part.dispoParams.filename ?? part.params.name ?? null;
}

function isAttachment(part: MailPart): boolean {
  if (part.dispo === 'attachment') return true;
  if (part.typ.startsWith('multipart/')) return false;
  if (part.typ === 'text/plain' || part.typ === 'text/html')
    return fileNameOf(part) !== null && part.dispo !== 'inline';
  return true;
}

interface MailCollection {
  plain: string[];
  html: string[];
  anhaenge: Attachment[];
  bericht: Meldung[];
}

function text(part: MailPart, report: Meldung[]): string {
  const d = decodeText(decodeStem(part, report), part.params.charset);
  if (d.hinweis) report.push({ art: 'info', text: d.hinweis });
  return d.text.replace(/\r\n?/g, '\n');
}

function extensionFor(mime: string): string {
  const table: Record<string, string> = {
    'application/pdf': 'pdf',
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/gif': 'gif',
    'message/rfc822': 'eml',
    'text/plain': 'txt',
    'text/html': 'html',
  };
  return table[mime] ?? 'dat';
}

function asAttachment(part: MailPart, s: MailCollection, inline: boolean): void {
  const bytes =
    part.typ === 'message/rfc822' && part.cte !== 'base64'
      ? bytesFrom(part.roh)
      : decodeStem(part, s.bericht);
  let fileName = fileNameOf(part);
  if (!fileName && part.typ === 'message/rfc822') {
    const inside = splitHeader(headerText(split(binary(bytes)).kopf));
    const subject = encodedWords(field(inside, 'subject') ?? '').trim();
    fileName = `${subject || 'Weitergeleitete Nachricht'}.eml`;
    s.bericht.push({
      art: 'info',
      text: `Weitergeleitete Nachricht „${subject}" als Anhang behalten, nicht mit ausgewertet.`,
    });
  }
  if (!fileName) fileName = `Anhang_${s.anhaenge.length + 1}.${extensionFor(part.typ)}`;
  const a: Attachment = { dateiname: fileName, mime: part.typ || 'application/octet-stream', bytes, inline };
  const cid = field(part.kopf, 'content-id');
  if (cid) a.contentId = cid.replace(/^<|>$/g, '');
  s.anhaenge.push(a);
}

function collect(part: MailPart, s: MailCollection, role: 'koerper' | 'ressource'): void {
  if (part.typ === 'multipart/alternative') {
    const plain = part.teile.find((t) => t.typ === 'text/plain' && !isAttachment(t));
    const choice =
      plain ??
      part.teile.find((t) => t.typ.startsWith('multipart/')) ??
      part.teile.find((t) => t.typ === 'text/html') ??
      part.teile[0];
    if (choice) collect(choice, s, role);
    // Resources of the HTML alternative (logos) are still part of the mail.
    for (const t of part.teile) {
      if (t !== choice && t.typ === 'multipart/related') {
        for (const r of t.teile.slice(1)) collect(r, s, 'ressource');
      }
    }
    return;
  }
  if (part.typ === 'multipart/related') {
    const [firstOne, ...rest] = part.teile;
    if (firstOne) collect(firstOne, s, role);
    for (const r of rest) collect(r, s, 'ressource');
    return;
  }
  if (part.typ.startsWith('multipart/')) {
    for (const t of part.teile) collect(t, s, role);
    return;
  }
  if (role === 'ressource' && part.dispo !== 'attachment') {
    asAttachment(part, s, true);
    return;
  }
  if (isAttachment(part)) {
    asAttachment(part, s, part.dispo === 'inline' && !!field(part.kopf, 'content-id'));
    return;
  }
  if (part.typ === 'text/html') s.html.push(text(part, s.bericht));
  else if (part.typ.startsWith('text/')) s.plain.push(text(part, s.bericht));
  else asAttachment(part, s, false);
}

/** Read an .eml file. Never throws; a file without any header is refused. */
export function readEml(bytes: Uint8Array, fileName: string): MailReadResult<Mail> {
  const report: Meldung[] = [];
  const raw = binary(bytes).replace(/^﻿|^\xEF\xBB\xBF/, '');
  // mbox „From " line in front of the headers
  const withoutMbox = raw.replace(/^From [^\r\n]*\r?\n/, '');
  const rootDir = decompose(withoutMbox, report, 0);
  const header = rootDir.kopf;
  if (
    !field(header, 'from') &&
    !field(header, 'subject') &&
    !field(header, 'date') &&
    !field(header, 'message-id')
  ) {
    return {
      ok: false,
      fehler: `${fileName}: keine E-Mail-Kopfzeilen (From, Subject, Date) gefunden.`,
      bericht: report,
    };
  }
  const s: MailCollection = { plain: [], html: [], anhaenge: [], bericht: report };
  collect(rootDir, s, 'koerper');
  let textContent = '';
  let provenance: TextProvenance = 'keiner';
  if (s.plain.length > 0) {
    textContent = s.plain.join('\n\n');
    provenance = 'text/plain';
  } else if (s.html.length > 0) {
    textContent = htmlToText(s.html.join('\n'));
    provenance = 'text/html';
    report.push({ art: 'info', text: 'Nur HTML-Text vorhanden, zu Text reduziert.' });
  } else {
    report.push({ art: 'unklar', text: 'Kein lesbarer Text in der Nachricht.' });
  }
  const dateRaw = field(header, 'date');
  const date = readDate(dateRaw);
  if (dateRaw && !date)
    report.push({ art: 'unklar', text: `Datum „${dateRaw}" nicht lesbar, Rohwert behalten.` });
  if (!dateRaw) report.push({ art: 'unklar', text: 'Kein Datum in der Nachricht.' });
  const messageId = messageIds(field(header, 'message-id'))[0] ?? null;
  if (!messageId)
    report.push({
      art: 'info',
      text: 'Keine Message-ID; Doppelte werden über den Inhalt erkannt.',
    });
  const lists = field(header, 'list-unsubscribe')
    ? 'List-Unsubscribe'
    : field(header, 'list-id')
      ? 'List-Id'
      : null;
  const precedence = (field(header, 'precedence') ?? '').toLowerCase();
  const circular =
    lists ?? (/^(bulk|list|junk)$/.test(precedence) ? `Precedence: ${precedence}` : null);
  return {
    ok: true,
    bericht: report,
    ergebnis: {
      format: 'eml',
      dateiname: fileName,
      messageId,
      inReplyTo: messageIds(field(header, 'in-reply-to'))[0] ?? null,
      references: messageIds(field(header, 'references')),
      betreff: encodedWords(field(header, 'subject') ?? '')
        .replace(/\s+/g, ' ')
        .trim(),
      von: addresses(field(header, 'from'))[0] ?? null,
      an: addresses(field(header, 'to')),
      cc: addresses(field(header, 'cc')),
      datum: date,
      datumRoh: dateRaw,
      text: textContent.replace(/\r\n?/g, '\n'),
      textHerkunft: provenance,
      anhaenge: s.anhaenge,
      rundschreiben: circular,
      roh: bytes,
      bericht: report,
    },
  };
}
