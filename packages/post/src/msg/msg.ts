import { htmlToText } from '../mime/html.js';
import {
  addresses,
  readDate,
  field,
  isoWithOffset,
  splitHeader,
  messageIds,
} from '../mime/header.js';
import { decodeText } from '../mime/charset.js';
import type { Address, Attachment, MailReadResult, Mail, Meldung, TextProvenance } from '../types.js';
import { type Cfb, type CfbEntry, CfbError, kind, readCfb } from './cfb.js';
import { unpackRtf, rtfToText } from './rtf.js';

/**
 * An Outlook .msg ([MS-OXMSG]): MAPI properties stored in a compound file.
 *
 * Fixed-size values sit in `__properties_version1.0`; strings and binaries in
 * streams `__substg1.0_<id><type>`. Recipients and attachments are storages
 * of their own. What cannot be read is reported with the reason; the rest of
 * the message is still returned.
 */

const PT_STRING8 = 0x001e;
const PT_UNICODE = 0x001f;
const PT_BINARY = 0x0102;
const PT_LONG = 0x0003;
const PT_SYSTIME = 0x0040;

export const PR = {
  SUBJECT: 0x0037,
  CLIENT_SUBMIT_TIME: 0x0039,
  SENT_REPRESENTING_NAME: 0x0042,
  SENT_REPRESENTING_EMAIL: 0x0065,
  TRANSPORT_HEADERS: 0x007d,
  SENDER_NAME: 0x0c1a,
  SENDER_EMAIL: 0x0c1f,
  RECIPIENT_TYPE: 0x0c15,
  DELIVERY_TIME: 0x0e06,
  BODY: 0x1000,
  RTF_COMPRESSED: 0x1009,
  HTML: 0x1013,
  INTERNET_MESSAGE_ID: 0x1035,
  INTERNET_REFERENCES: 0x1039,
  IN_REPLY_TO: 0x1042,
  DISPLAY_NAME: 0x3001,
  EMAIL_ADDRESS: 0x3003,
  ATTACH_DATA: 0x3701,
  ATTACH_FILENAME: 0x3704,
  ATTACH_METHOD: 0x3705,
  ATTACH_LONG_FILENAME: 0x3707,
  ATTACH_MIME_TAG: 0x370e,
  ATTACH_CONTENT_ID: 0x3712,
  SMTP_ADDRESS: 0x39fe,
  INTERNET_CPID: 0x3fde,
  MESSAGE_CODEPAGE: 0x3ffd,
  SENDER_SMTP_ADDRESS: 0x5d01,
} as const;

interface FixedText {
  /** property id → { type, 8 value bytes } */
  werte: Map<number, { typ: number; daten: Uint8Array }>;
}

function hex4(n: number): string {
  return n.toString(16).toUpperCase().padStart(4, '0');
}

function readFixed(cfb: Cfb, storage: CfbEntry, header: number): FixedText {
  const values = new Map<number, { typ: number; daten: Uint8Array }>();
  const stream = kind(storage, '__properties_version1.0');
  if (!stream) return { werte: values };
  const b = cfb.lies(stream);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let o = header; o + 16 <= b.length; o += 16) {
    const day = dv.getUint32(o, true);
    values.set(day >>> 16, { typ: day & 0xffff, daten: b.slice(o + 8, o + 16) });
  }
  return { werte: values };
}

const CODEPAGES: Record<number, string> = {
  65001: 'utf-8',
  1252: 'windows-1252',
  28591: 'iso-8859-1',
  28605: 'iso-8859-15',
  20127: 'utf-8',
  1250: 'windows-1250',
};

class MailReader {
  readonly feste: FixedText;
  constructor(
    readonly cfb: Cfb,
    readonly storage: CfbEntry,
    header: number,
    readonly charset: string,
  ) {
    this.feste = readFixed(cfb, storage, header);
  }

  strom(id: number, type: number): Uint8Array | null {
    const e = kind(this.storage, `__substg1.0_${hex4(id)}${hex4(type)}`);
    return e ? this.cfb.lies(e) : null;
  }

  text(id: number): string | null {
    const u = this.strom(id, PT_UNICODE);
    if (u) return new TextDecoder('utf-16le').decode(u).replace(/\0+$/, '');
    const a = this.strom(id, PT_STRING8);
    if (a) return decodeText(a, this.charset).text.replace(/\0+$/, '');
    return null;
  }

  binaer(id: number): Uint8Array | null {
    return this.strom(id, PT_BINARY);
  }

  zahl(id: number): number | null {
    const w = this.feste.werte.get(id);
    if (!w || w.typ !== PT_LONG) return null;
    return new DataView(w.daten.buffer, w.daten.byteOffset, 8).getInt32(0, true);
  }

  zeit(id: number): string | null {
    const w = this.feste.werte.get(id);
    if (!w || w.typ !== PT_SYSTIME) return null;
    const dv = new DataView(w.daten.buffer, w.daten.byteOffset, 8);
    const ticks = dv.getUint32(4, true) * 2 ** 32 + dv.getUint32(0, true);
    if (ticks === 0) return null;
    const ms = ticks / 10000 - 11644473600000;
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return null;
    return isoWithOffset(
      d.getUTCFullYear(),
      d.getUTCMonth() + 1,
      d.getUTCDate(),
      d.getUTCHours(),
      d.getUTCMinutes(),
      d.getUTCSeconds(),
      0,
    );
  }
}

function charsetOf(cfb: Cfb, rootDir: CfbEntry, report: Meldung[]): string {
  const sample = new MailReader(cfb, rootDir, 32, 'windows-1252');
  const cp = sample.zahl(PR.INTERNET_CPID) ?? sample.zahl(PR.MESSAGE_CODEPAGE);
  if (cp === null) return 'windows-1252';
  const snap = CODEPAGES[cp];
  if (!snap) {
    report.push({
      art: 'unklar',
      text: `Codepage ${cp} unbekannt, 8-Bit-Texte als Windows-1252 gelesen.`,
    });
    return 'windows-1252';
  }
  return snap;
}

function addressFrom(
  name: string | null,
  smtp: string | null,
  otherwise: string | null,
  report: Meldung[],
  who: string,
): Address | null {
  const address = smtp ?? otherwise;
  if (!address && !name) return null;
  if (address && !address.includes('@')) {
    report.push({
      art: 'unklar',
      text: `${who}: Exchange-Adresse ohne SMTP-Adresse („${address.slice(0, 60)}").`,
    });
  }
  return { name: name?.trim() || null, adresse: address ?? '' };
}

function readOne(bytes: Uint8Array, fileName: string, report: Meldung[]): Mail {
  const cfb = readCfb(bytes);
  const charset = charsetOf(cfb, cfb.wurzel, report);
  const m = new MailReader(cfb, cfb.wurzel, 32, charset);
  if (!kind(cfb.wurzel, '__properties_version1.0')) {
    report.push({
      art: 'unklar',
      text: 'Eigenschaftenstrom fehlt: Datum und Zahlenwerte nicht lesbar.',
    });
  }
  const header = splitHeader(m.text(PR.TRANSPORT_HEADERS) ?? '');

  const subject = m.text(PR.SUBJECT);
  if (subject === null) report.push({ art: 'unklar', text: 'Betreff (PR_SUBJECT) fehlt.' });

  const from =
    addressFrom(
      m.text(PR.SENDER_NAME) ?? m.text(PR.SENT_REPRESENTING_NAME),
      m.text(PR.SENDER_SMTP_ADDRESS),
      m.text(PR.SENDER_EMAIL) ?? m.text(PR.SENT_REPRESENTING_EMAIL),
      report,
      'Absender',
    ) ??
    addresses(field(header, 'from'))[0] ??
    null;
  if (!from) report.push({ art: 'unklar', text: 'Absender fehlt.' });

  const on: Address[] = [];
  const cc: Address[] = [];
  const attachments: Attachment[] = [];
  for (const e of cfb.wurzel.kinder) {
    if (e.typ !== 'speicher') continue;
    if (/^__recip_version1\.0_#/i.test(e.name)) {
      const r = new MailReader(cfb, e, 8, charset);
      const a = addressFrom(
        r.text(PR.DISPLAY_NAME),
        r.text(PR.SMTP_ADDRESS),
        r.text(PR.EMAIL_ADDRESS),
        report,
        'Empfänger',
      );
      if (!a) continue;
      const type = r.zahl(PR.RECIPIENT_TYPE);
      if (type === 2) cc.push(a);
      else if (type !== 3) on.push(a);
    } else if (/^__attach_version1\.0_#/i.test(e.name)) {
      const a = new MailReader(cfb, e, 8, charset);
      const name =
        a.text(PR.ATTACH_LONG_FILENAME) ??
        a.text(PR.ATTACH_FILENAME) ??
        `Anhang_${attachments.length + 1}`;
      const method = a.zahl(PR.ATTACH_METHOD);
      if (method === 5 || kind(e, '__substg1.0_3701000D')) {
        report.push({
          art: 'verworfen',
          text: `Anhang „${name}": eingebettete Nachricht, nicht gelesen (nur als Teil der .msg abgelegt).`,
        });
        continue;
      }
      if (method === 6) {
        report.push({ art: 'verworfen', text: `Anhang „${name}": OLE-Objekt, nicht gelesen.` });
        continue;
      }
      if (method !== null && method >= 2 && method <= 4) {
        report.push({
          art: 'verworfen',
          text: `Anhang „${name}": nur ein Verweis, die Datei ist nicht in der Nachricht.`,
        });
        continue;
      }
      const data = a.binaer(PR.ATTACH_DATA);
      if (!data) {
        report.push({
          art: 'verworfen',
          text: `Anhang „${name}": keine Daten (PR_ATTACH_DATA_BIN fehlt).`,
        });
        continue;
      }
      const attachment: Attachment = {
        dateiname: name,
        mime: (a.text(PR.ATTACH_MIME_TAG) ?? 'application/octet-stream').toLowerCase(),
        bytes: data,
        inline: false,
      };
      const cid = a.text(PR.ATTACH_CONTENT_ID);
      if (cid) {
        attachment.contentId = cid;
        attachment.inline = true;
      }
      attachments.push(attachment);
    }
  }

  let text = '';
  let provenance: TextProvenance = 'keiner';
  const plain = m.text(PR.BODY);
  if (plain !== null && plain.trim() !== '') {
    text = plain;
    provenance = 'text/plain';
  } else {
    const htmlBytes = m.binaer(PR.HTML);
    const htmlText = htmlBytes ? decodeText(htmlBytes, charset).text : m.text(PR.HTML);
    if (htmlText) {
      text = htmlToText(htmlText);
      provenance = 'text/html';
      report.push({ art: 'info', text: 'Nur HTML-Text vorhanden, zu Text reduziert.' });
    } else {
      const rtf = m.binaer(PR.RTF_COMPRESSED);
      if (rtf) {
        const r = unpackRtf(rtf);
        if (r.ok) {
          const t = rtfToText(r.rtf);
          text = t.text;
          provenance = 'rtf';
          report.push({
            art: 'info',
            text: t.ausHtml
              ? 'Text aus RTF mit eingebettetem HTML gelesen (vereinfachte Umwandlung).'
              : 'Text aus RTF gelesen (vereinfachte Umwandlung, Formatierung verworfen).',
          });
        } else {
          report.push({ art: 'verworfen', text: `RTF-Text nicht lesbar: ${r.fehler}` });
        }
      } else {
        report.push({ art: 'unklar', text: 'Kein lesbarer Text in der Nachricht.' });
      }
    }
  }

  let date = m.zeit(PR.CLIENT_SUBMIT_TIME) ?? m.zeit(PR.DELIVERY_TIME);
  const dateRaw = field(header, 'date');
  // The transport header keeps the sender's offset; prefer it when it is readable.
  const fromHeader = readDate(dateRaw);
  if (fromHeader) date = fromHeader;
  if (!date) report.push({ art: 'unklar', text: 'Kein Datum in der Nachricht.' });

  const messageId =
    messageIds(m.text(PR.INTERNET_MESSAGE_ID) ?? field(header, 'message-id'))[0] ?? null;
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

  return {
    format: 'msg',
    dateiname: fileName,
    messageId,
    inReplyTo: messageIds(m.text(PR.IN_REPLY_TO) ?? field(header, 'in-reply-to'))[0] ?? null,
    references: messageIds(m.text(PR.INTERNET_REFERENCES) ?? field(header, 'references')),
    betreff: (subject ?? '').replace(/\s+/g, ' ').trim(),
    von: from,
    an: on,
    cc,
    datum: date,
    datumRoh: dateRaw ?? null,
    text: text.replace(/\r\n?/g, '\n'),
    textHerkunft: provenance,
    anhaenge: attachments,
    rundschreiben: lists,
    roh: bytes,
    bericht: report,
  };
}

/** Read an Outlook .msg. Never throws; a broken compound file is refused with the reason. */
export function readMsg(bytes: Uint8Array, fileName: string): MailReadResult<Mail> {
  const report: Meldung[] = [];
  try {
    const mail = readOne(bytes, fileName, report);
    return { ok: true, ergebnis: mail, bericht: report };
  } catch (e) {
    const reason = e instanceof CfbError ? e.message : e instanceof Error ? e.message : String(e);
    return { ok: false, fehler: `${fileName}: nicht lesbar — ${reason}`, bericht: report };
  }
}
