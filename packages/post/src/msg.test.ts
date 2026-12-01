import { describe, expect, it } from 'vitest';
import { readMail } from './mail.js';
import { readCfb } from './msg/cfb.js';
import { PR } from './msg/msg.js';
import { RTF_PREAMBLE, unpackRtf, compressRtf, rtfToText } from './msg/rtf.js';
import { writeCfb, writeMsg } from './test-helpers.js';

const enc = new TextEncoder();

function structureMsg(extra: Partial<Parameters<typeof writeMsg>[0]> = {}) {
  return writeMsg({
    eigenschaften: {
      [PR.SUBJECT]: { typ: 'text', wert: 'AW: Offene Punkte – Zwischenstand 2' },
      [PR.SENDER_NAME]: { typ: 'text', wert: 'Tim Okonkwo' },
      [PR.SENDER_SMTP_ADDRESS]: { typ: 'text', wert: 't.okonkwo@hafenstatik.example.org' },
      [PR.CLIENT_SUBMIT_TIME]: { typ: 'zeit', wert: new Date('2026-10-16T07:30:00Z') },
      [PR.BODY]: {
        typ: 'text',
        wert: 'Zu Punkt 1: T30-RS ist ausreichend.\r\n\r\nGruß\r\nTim Okonkwo',
      },
      [PR.INTERNET_MESSAGE_ID]: { typ: 'text', wert: '<msg-001@hafenstatik.example.org>' },
      [PR.IN_REPLY_TO]: { typ: 'text', wert: '<zs2-20261014.4711@muster-architekten.example.org>' },
      [PR.INTERNET_CPID]: { typ: 'zahl', wert: 65001 },
    },
    empfaenger: [
      {
        [PR.DISPLAY_NAME]: { typ: 'text', wert: 'Lena Albers' },
        [PR.SMTP_ADDRESS]: { typ: 'text', wert: 'l.albers@muster-architekten.example.org' },
        [PR.RECIPIENT_TYPE]: { typ: 'zahl', wert: 1 },
      },
      {
        [PR.DISPLAY_NAME]: { typ: 'text', wert: 'Kai Rehder' },
        [PR.SMTP_ADDRESS]: { typ: 'text', wert: 'k.rehder@muster-architekten.example.org' },
        [PR.RECIPIENT_TYPE]: { typ: 'zahl', wert: 2 },
      },
    ],
    anhaenge: [
      {
        [PR.ATTACH_LONG_FILENAME]: { typ: 'text', wert: 'KH-T-301_Positionsplan-3OG_Index-a.pdf' },
        [PR.ATTACH_METHOD]: { typ: 'zahl', wert: 1 },
        [PR.ATTACH_MIME_TAG]: { typ: 'text', wert: 'application/pdf' },
        // larger than the mini stream cutoff: read through the regular FAT
        [PR.ATTACH_DATA]: { typ: 'binaer', wert: new Uint8Array(5000).map((_, i) => i % 251) },
      },
      {
        [PR.ATTACH_LONG_FILENAME]: { typ: 'text', wert: 'Verweis.pdf' },
        [PR.ATTACH_METHOD]: { typ: 'zahl', wert: 2 },
      },
    ],
    ...extra,
  });
}

describe('compound file', () => {
  it('reads storages and streams back, mini stream and regular sectors', () => {
    const small = enc.encode('klein');
    const large = new Uint8Array(9000).fill(7);
    const cfb = readCfb(
      writeCfb([
        { name: 'A', kinder: [{ name: 'klein', daten: small }] },
        { name: 'gross', daten: large },
      ]),
    );
    expect(cfb.wurzel.kinder.map((k) => [k.name, k.typ])).toEqual([
      ['A', 'speicher'],
      ['gross', 'strom'],
    ]);
    const a = cfb.wurzel.kinder[0];
    expect(new TextDecoder().decode(cfb.lies(a?.kinder[0] as never))).toBe('klein');
    expect(cfb.lies(cfb.wurzel.kinder[1] as never)).toEqual(large);
  });

  it('refuses a broken file with a reason instead of half a result', () => {
    const b = writeCfb([{ name: 'x', daten: enc.encode('x') }]);
    const broken = b.slice(0, 600);
    const r = readMail(broken, 'kaputt.msg');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.fehler).toMatch(/kaputt\.msg: nicht lesbar — /);
    expect(readMail(enc.encode('kein msg'), 'falsch.msg').ok).toBe(false);
  });

  it('a FAT chain that loops is refused', () => {
    const b = writeCfb([{ name: 'gross', daten: new Uint8Array(5000) }]);
    const dv = new DataView(b.buffer);
    const start = readCfb(b).wurzel.kinder[0]?.start ?? 0;
    // FAT sector 0 sits at offset 512: let the stream's second sector point back to its first
    dv.setUint32(512 + (start + 1) * 4, start, true);
    expect(() => readCfb(b).lies(readCfb(b).wurzel.kinder[0] as never)).toThrow(/Kreis/);
  });
});

describe('.msg', () => {
  it('subject, sender, recipients (to/cc), date, body, ids, attachments; a reference attachment is reported', () => {
    const r = readMail(structureMsg(), 'Tragwerk.msg');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const m = r.ergebnis;
    expect(m.format).toBe('msg');
    expect(m.betreff).toBe('AW: Offene Punkte – Zwischenstand 2');
    expect(m.von).toEqual({ name: 'Tim Okonkwo', adresse: 't.okonkwo@hafenstatik.example.org' });
    expect(m.an.map((a) => a.name)).toEqual(['Lena Albers']);
    expect(m.cc.map((a) => a.name)).toEqual(['Kai Rehder']);
    expect(m.datum).toBe('2026-10-16T07:30:00+00:00');
    expect(m.text).toContain('Zu Punkt 1: T30-RS ist ausreichend.');
    expect(m.messageId).toBe('msg-001@hafenstatik.example.org');
    expect(m.inReplyTo).toBe('zs2-20261014.4711@muster-architekten.example.org');
    expect(m.anhaenge.map((a) => [a.dateiname, a.bytes.length, a.mime])).toEqual([
      ['KH-T-301_Positionsplan-3OG_Index-a.pdf', 5000, 'application/pdf'],
    ]);
    expect(m.anhaenge[0]?.bytes[260]).toBe(260 % 251);
    expect(r.bericht.some((b) => b.art === 'verworfen' && b.text.includes('Verweis.pdf'))).toBe(
      true,
    );
  });

  it('8-bit strings use the message code page', () => {
    const r = readMail(
      writeMsg({
        eigenschaften: {
          [PR.SUBJECT]: {
            typ: 'text8',
            wert: Uint8Array.from([0x52, 0xfc, 0x63, 0x6b, 0x66, 0x72, 0x61, 0x67, 0x65]),
          },
          [PR.BODY]: { typ: 'text8', wert: Uint8Array.from([0x47, 0x72, 0xfc, 0xdf, 0x65]) },
          [PR.MESSAGE_CODEPAGE]: { typ: 'zahl', wert: 1252 },
        },
      }),
      'alt.msg',
    );
    expect(r.ok && [r.ergebnis.betreff, r.ergebnis.text]).toEqual(['Rückfrage', 'Grüße']);
  });

  it('without plain body the compressed RTF is read; missing parts are reported', () => {
    const rtf = enc.encode(
      "{\\rtf1\\ansi\\ansicpg1252 {\\fonttbl\\f0 Arial;}\\f0 Zu Punkt 4: Ert\\'fcchtigung entf\\'e4llt.\\par Gru\\'df}",
    );
    const r = readMail(
      writeMsg({
        eigenschaften: { [PR.RTF_COMPRESSED]: { typ: 'binaer', wert: compressRtf(rtf) } },
        ohneEigenschaften: true,
      }),
      'rtf.msg',
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.ergebnis.textHerkunft).toBe('rtf');
    expect(r.ergebnis.text).toBe('Zu Punkt 4: Ertüchtigung entfällt.\nGruß');
    const texts = r.bericht.map((b) => b.text).join(' | ');
    expect(texts).toContain('Betreff (PR_SUBJECT) fehlt');
    expect(texts).toContain('Kein Datum');
    expect(texts).toContain('Absender fehlt');
  });
});

describe('RTF', () => {
  it('the dictionary prefix is 207 characters ([MS-OXRTFCP])', () => {
    expect(RTF_PREAMBLE.length).toBe(207);
  });

  it('LZFu round trip, uncompressed MELA, unknown compression refused', () => {
    const text = enc.encode('{\\rtf1\\ansi\\deff0 Hallo Hallo Hallo \\par}');
    const r = unpackRtf(compressRtf(text));
    expect(r.ok && new TextDecoder().decode(r.rtf)).toBe(new TextDecoder().decode(text));
    const mela = new Uint8Array(16 + 3);
    const dv = new DataView(mela.buffer);
    dv.setUint32(0, 15, true);
    dv.setUint32(4, 3, true);
    dv.setUint32(8, 0x414c454d, true);
    mela.set(enc.encode('abc'), 16);
    expect(unpackRtf(mela)).toEqual({ ok: true, rtf: enc.encode('abc') });
    dv.setUint32(8, 0x12345678, true);
    expect(unpackRtf(mela).ok).toBe(false);
  });

  it('encapsulated HTML (\\fromhtml1) is rebuilt and reduced', () => {
    const rtf = enc.encode(
      "{\\rtf1\\ansi\\fromhtml1 {\\*\\htmltag19 <p>}\\htmlrtf {\\htmlrtf0 Punkt 2: ja{\\*\\htmltag84 </p>}{\\*\\htmltag19 <p>}Gr\\'fc\\'dfe{\\*\\htmltag84 </p>}}}",
    );
    expect(rtfToText(rtf)).toEqual({ text: 'Punkt 2: ja\n\nGrüße', ausHtml: true });
  });

  it("\\'96 and \\'84…\\'93 are the Windows-1252 dash and quotes, not control characters", () => {
    const rtf = enc.encode("{\\rtf1\\ansi 0,90 \\'96 1,10 m, \\'84Bestand\\'93}");
    expect(rtfToText(rtf).text).toBe('0,90 – 1,10 m, „Bestand“');
  });
});
