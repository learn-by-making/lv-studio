import { describe, expect, it } from 'vitest';
import { readEml } from './mime/eml.js';
import { htmlToText } from './mime/html.js';
import {
  addresses,
  readDate,
  encodedWords,
  splitHeader,
  messageIds,
  parameter,
} from './mime/header.js';
import {
  decodeBase64,
  encodeBase64,
  decodeText,
  decodeWindows1252,
  qpDecode,
} from './mime/charset.js';

const td = (b: Uint8Array) => new TextDecoder().decode(b);
const eml = (text: string) => new Uint8Array(Buffer.from(text.replace(/\n/g, '\r\n'), 'latin1'));

describe('transfer encodings and charsets', () => {
  it('quoted-printable: soft breaks, =XX, a stray = kept', () => {
    expect(td(qpDecode('Gr=C3=BC=C3=9Fe aus dem 2. OG, sehr lan=\r\nge Zeile = Ende'))).toBe(
      'Grüße aus dem 2. OG, sehr lange Zeile = Ende',
    );
  });

  it('base64 round trip, line breaks and missing padding tolerated', () => {
    const bytes = new TextEncoder().encode('Brüstungshöhe 0,90 m');
    const b = encodeBase64(bytes);
    expect(td(decodeBase64(b.replace(/=+$/, '').replace(/(.{8})/g, '$1\r\n')))).toBe(
      'Brüstungshöhe 0,90 m',
    );
  });

  it('charsets: utf-8, iso-8859-1, windows-1252 (– as 0x96); unknown falls back and says so', () => {
    expect(decodeText(Uint8Array.of(0x47, 0xfc, 0x6c), 'iso-8859-1').text).toBe('Gül');
    expect(decodeText(Uint8Array.of(0x41, 0x96, 0x42), 'windows-1252').text).toBe('A–B');
    const unknown = decodeText(new TextEncoder().encode('Grüße'), 'x-erfunden');
    expect(unknown.text).toBe('Grüße');
    expect(unknown.hinweis).toContain('unbekannt');
    const without = decodeText(Uint8Array.of(0x47, 0xfc, 0x6c), null);
    expect(without.text).toBe('Gül');
    expect(without.hinweis).toContain('Windows-1252');
  });

  it('windows-1252 bytes 0x80–0x9F as WHATWG maps them, in every runtime; the five undefined stay', () => {
    expect(decodeWindows1252(Uint8Array.of(0x80, 0x84, 0x93, 0x94, 0x9f))).toBe('€„“”Ÿ');
    expect(decodeText(Uint8Array.of(0x96, 0x97), 'iso-8859-1').text).toBe('–—');
    expect(decodeWindows1252(Uint8Array.of(0x81, 0x8d, 0x8f, 0x90, 0x9d))).toBe(
      '\u0081\u008d\u008f\u0090\u009d',
    );
    expect(decodeWindows1252(Uint8Array.of(0x47, 0xfc, 0xdf))).toBe('Güß');
  });
});

describe('header fields', () => {
  it('unfolds continuation lines', () => {
    const k = splitHeader('Subject: Erste Zeile\r\n  zweite Zeile\r\nTo: a@example.org');
    expect(k).toEqual([
      { name: 'subject', wert: 'Erste Zeile zweite Zeile' },
      { name: 'to', wert: 'a@example.org' },
    ]);
  });

  it('RFC 2047: Q and B words, whitespace between adjacent words dropped, other text kept', () => {
    expect(encodedWords('=?utf-8?Q?R=C3=BCckfrage?= =?utf-8?B?IEJvZGVu?= Saal')).toBe(
      'Rückfrage Boden Saal',
    );
    expect(encodedWords('=?ISO-8859-1?Q?Stra=DFe_3?=')).toBe('Straße 3');
  });

  it('RFC 2231: charset, percent coding and continuations; RFC 2047 inside quotes', () => {
    expect(parameter("attachment; filename*=UTF-8''Gr%C3%BCndung.pdf").params.filename).toBe(
      'Gründung.pdf',
    );
    expect(
      parameter("attachment; filename*0*=iso-8859-1'de'Plan_%FC; filename*1=ber_alles.pdf").params
        .filename,
    ).toBe('Plan_über_alles.pdf');
    expect(parameter('attachment; filename="=?utf-8?Q?G=C3=BCte.xlsx?="').params.filename).toBe(
      'Güte.xlsx',
    );
    expect(parameter('text/plain; charset="UTF-8"; format=flowed')).toEqual({
      wert: 'text/plain',
      params: { charset: 'UTF-8', format: 'flowed' },
    });
  });

  it('addresses: quoted names with commas, encoded names, bare addresses, groups', () => {
    expect(
      addresses(
        '"Petersen, Ilse" <i.p@example.org>, b@example.org (Büro B), =?utf-8?Q?J=C3=B6rg?= <j@example.org>',
      ),
    ).toEqual([
      { name: 'Petersen, Ilse', adresse: 'i.p@example.org' },
      { name: 'Büro B', adresse: 'b@example.org' },
      { name: 'Jörg', adresse: 'j@example.org' },
    ]);
    expect(addresses('Projektteam: a@example.org, b@example.org;').map((a) => a.adresse)).toEqual([
      'a@example.org',
      'b@example.org',
    ]);
  });

  it("dates keep the sender's offset; obsolete zones read; nonsense is null", () => {
    expect(readDate('Thu, 15 Oct 2026 09:41:07 +0200')).toBe('2026-10-15T09:41:07+02:00');
    expect(readDate('15 Oct 26 23:05 EST')).toBe('2026-10-15T23:05:00-05:00');
    expect(readDate('Mon, 31 Feb 2026 10:00:00 +0100')).toBeNull();
    expect(readDate('gestern Abend')).toBeNull();
    expect(readDate('Tue, 20 Oct 2026 06:00:00 XYZ')).toBeNull();
  });

  it('Message-IDs without brackets', () => {
    expect(messageIds('<a@b> <c@d>')).toEqual(['a@b', 'c@d']);
    expect(messageIds(null)).toEqual([]);
  });
});

describe('HTML to text', () => {
  it('blocks, numbered lists, blockquote as „> ", entities, no script or style', () => {
    const t = htmlToText(
      '<html><head><style>p{}</style></head><body><script>x()</script><p>Hallo&nbsp;Frau&nbsp;Albers,</p><ol start="2"><li>Parkett</li><li>Linoleum &amp; Kautschuk</li></ol><blockquote><p>alt</p></blockquote>Gr&uuml;&szlig;e<br>Pia</body></html>',
    );
    expect(t).toBe(
      'Hallo Frau Albers,\n\n2. Parkett\n3. Linoleum & Kautschuk\n> alt\n>\nGrüße\nPia',
    );
  });
});

describe('.eml structure', () => {
  it('text/plain without MIME headers, 8bit without charset → read and said so', () => {
    const r = readEml(
      Uint8Array.from([
        ...Buffer.from(
          'From: a@example.org\r\nSubject: Test\r\nDate: Fri, 16 Oct 2026 08:15:00 +0200\r\n\r\nGr',
          'latin1',
        ),
        0xfc,
        0xdf,
        0x65,
      ]),
      't.eml',
    );
    expect(r.ok && r.ergebnis.text).toBe('Grüße');
    expect(r.ok && r.ergebnis.bericht.some((m) => m.text.includes('Windows-1252'))).toBe(true);
    expect(r.ok && r.ergebnis.bericht.some((m) => m.text.includes('Keine Message-ID'))).toBe(true);
  });

  it('multipart/alternative prefers text/plain; mixed keeps attachments with bytes', () => {
    const r = readEml(
      eml(`From: a@example.org
Subject: x
Date: Fri, 16 Oct 2026 08:15:00 +0200
Content-Type: multipart/mixed; boundary=M

--M
Content-Type: multipart/alternative; boundary="A"

--A
Content-Type: text/html; charset=utf-8

<p>HTML</p>
--A
Content-Type: text/plain; charset=utf-8

PLAIN
--A--
--M
Content-Type: application/octet-stream
Content-Disposition: attachment; filename="daten.bin"
Content-Transfer-Encoding: base64

AAEC
--M--
`),
      'x.eml',
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.ergebnis.text.trim()).toBe('PLAIN');
    expect(r.ergebnis.textHerkunft).toBe('text/plain');
    expect(r.ergebnis.anhaenge.map((a) => [a.dateiname, [...a.bytes]])).toEqual([
      ['daten.bin', [0, 1, 2]],
    ]);
  });

  it('a forwarded message/rfc822 part becomes an .eml attachment named by its subject', () => {
    const r = readEml(
      eml(`From: a@example.org
Subject: WG
Date: Fri, 16 Oct 2026 08:15:00 +0200
Content-Type: multipart/mixed; boundary=M

--M
Content-Type: text/plain

siehe Anhang
--M
Content-Type: message/rfc822

From: b@example.org
Subject: Altes Thema

Inhalt
--M--
`),
      'x.eml',
    );
    expect(r.ok && r.ergebnis.anhaenge.map((a) => a.dateiname)).toEqual(['Altes Thema.eml']);
  });

  it('a missing closing boundary is reported, the last part still read', () => {
    const r = readEml(
      eml(
        'From: a@example.org\nSubject: x\nContent-Type: multipart/mixed; boundary=B\n\n--B\nContent-Type: text/plain\n\nTeil\n',
      ),
      'x.eml',
    );
    expect(r.ok && r.ergebnis.text.trim()).toBe('Teil');
    expect(r.ok && r.ergebnis.bericht.some((m) => m.text.includes('Abschlussgrenze'))).toBe(true);
  });

  it('a file without mail headers is refused', () => {
    const r = readEml(eml('Das ist nur Text.\n\nOhne Kopf.'), 'notiz.eml');
    expect(r.ok).toBe(false);
  });
});
