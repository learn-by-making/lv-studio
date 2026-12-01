/**
 * Decoding PDF strings.
 *
 * A text string outside a content stream (`/Contents`, `/T`, `/Title` …) is
 * UTF-16BE when it starts with the BOM FE FF, UTF-8 when it starts with
 * EF BB BF (PDF 2.0), and **PDFDocEncoding** otherwise (ISO 32000-1, Annex D).
 * PDFDocEncoding equals Latin-1 except for 0x18–0x1F and 0x80–0xAD, so the
 * table below lists only those. Text inside a content stream is encoded by the
 * font, not by PDFDocEncoding; `winAnsi` covers the one encoding simple
 * generated PDFs use.
 */

/** PDFDocEncoding where it differs from Latin-1 (Annex D, table D.2). */
const PDFDOC: Record<number, string> = {
  24: '˘', // breve
  25: 'ˇ', // caron
  26: 'ˆ', // circumflex
  27: '˙', // dotaccent
  28: '˝', // hungarumlaut
  29: '˛', // ogonek
  30: '˚', // ring
  31: '˜', // tilde
  128: '•', // bullet
  129: '†', // dagger
  130: '‡', // daggerdbl
  131: '…', // ellipsis
  132: '—', // emdash
  133: '–', // endash
  134: 'ƒ', // florin
  135: '⁄', // fraction
  136: '‹', // guilsinglleft
  137: '›', // guilsinglright
  138: '−', // minus
  139: '‰', // perthousand
  140: '„', // quotedblbase
  141: '“', // quotedblleft
  142: '”', // quotedblright
  143: '‘', // quoteleft
  144: '’', // quoteright
  145: '‚', // quotesinglbase
  146: '™', // trademark
  147: 'ﬁ', // fi
  148: 'ﬂ', // fl
  149: 'Ł', // Lslash
  150: 'Œ', // OE
  151: 'Š', // Scaron
  152: 'Ÿ', // Ydieresis
  153: 'Ž', // Zcaron
  154: 'ı', // dotlessi
  155: 'ł', // lslash
  156: 'œ', // oe
  157: 'š', // scaron
  158: 'ž', // zcaron
  160: '€', // Euro
};

/** Codes PDFDocEncoding leaves undefined; they decode to U+FFFD and are counted. */
const PDFDOC_UNDEFINED = new Set([0x7f, 0x9f, 0xad]);

/** Windows-1252 where it differs from Latin-1 (the font encoding WinAnsiEncoding). */
const WINANSI: Record<number, string> = {
  128: '€',
  130: '‚',
  131: 'ƒ',
  132: '„',
  133: '…',
  134: '†',
  135: '‡',
  136: 'ˆ',
  137: '‰',
  138: 'Š',
  139: '‹',
  140: 'Œ',
  142: 'Ž',
  145: '‘',
  146: '’',
  147: '“',
  148: '”',
  149: '•',
  150: '–',
  151: '—',
  152: '˜',
  153: '™',
  154: 'š',
  155: '›',
  156: 'œ',
  158: 'ž',
  159: 'Ÿ',
};

export interface Decoded {
  text: string;
  /** Which decoding was used, for the record. */
  kodierung: 'UTF-16BE' | 'UTF-8' | 'PDFDocEncoding';
  /** Bytes that had no character (U+FFFD in the text). */
  unlesbar: number;
}

/** A PDF text string → text. */
export function pdfText(bytes: Uint8Array): Decoded {
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    let text = '';
    let unreadable = 0;
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      text += String.fromCharCode(((bytes[i] as number) << 8) | (bytes[i + 1] as number));
    }
    if ((bytes.length - 2) % 2 === 1) unreadable += 1;
    // Lone surrogates are left as they are; `toWellFormed` would hide them.
    return { text, kodierung: 'UTF-16BE', unlesbar: unreadable };
  }
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(3));
    return { text, kodierung: 'UTF-8', unlesbar: (text.match(/�/g) ?? []).length };
  }
  let text = '';
  let unreadable = 0;
  for (const b of bytes) {
    if (PDFDOC_UNDEFINED.has(b)) {
      text += '�';
      unreadable += 1;
    } else text += PDFDOC[b] ?? String.fromCharCode(b);
  }
  return { text, kodierung: 'PDFDocEncoding', unlesbar: unreadable };
}

/** Bytes of a simple font with WinAnsiEncoding → text. */
export function winAnsi(bytes: Uint8Array): string {
  let text = '';
  for (const b of bytes) text += WINANSI[b] ?? String.fromCharCode(b);
  return text;
}

/**
 * A PDF date (`D:YYYYMMDDHHmmSSOHH'mm'`, section 7.9.4) → ISO 8601.
 *
 * Only the year is required by the format; missing parts default as the
 * specification says (month and day 01, time 00). Without an offset the time
 * is written without a zone, because the file does not say which one.
 * Returns `null` for anything else.
 */
export function pdfDate(raw: string): string | null {
  const m =
    /^(?:D:)?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?(?:([Zz+-])(?:(\d{2})'?(?:(\d{2})'?)?)?)?\s*$/.exec(
      raw.trim(),
    );
  if (!m) return null;
  const [, j, mo = '01', t = '01', h = '00', mi = '00', s = '00', o, oh = '00', om = '00'] = m;
  if (Number(mo) < 1 || Number(mo) > 12 || Number(t) < 1 || Number(t) > 31) return null;
  if (Number(h) > 23 || Number(mi) > 59 || Number(s) > 59) return null;
  const base = `${j}-${mo}-${t}T${h}:${mi}:${s}`;
  if (o === undefined) return base;
  if (o === 'Z' || o === 'z') return `${base}Z`;
  return `${base}${o}${oh}:${om}`;
}
