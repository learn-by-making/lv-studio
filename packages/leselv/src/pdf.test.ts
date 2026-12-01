import { describe, expect, it } from 'vitest';
import { readAnnotations, PdfDocument, pdfDate, pdfText, winAnsi } from './index.js';
import { Reader, type PdfString } from './pdf/objects.js';

/* ---------- a tiny PDF builder for tests ---------- */

type CommentPart = string | Uint8Array;

function bytesOf(t: CommentPart): Uint8Array {
  if (typeof t !== 'string') return t;
  return Uint8Array.from(t, (c) => c.charCodeAt(0) & 0xff);
}

function connect(parts: CommentPart[]): Uint8Array {
  const b = parts.map(bytesOf);
  const out = new Uint8Array(b.reduce((n, x) => n + x.length, 0));
  let p = 0;
  for (const x of b) {
    out.set(x, p);
    p += x.length;
  }
  return out;
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate');
  const w = cs.writable.getWriter();
  void w.write(new Uint8Array(data)).then(() => w.close());
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}

/** Objects 1..n (body without „n 0 obj"), classic xref table. */
function pdf(objects: CommentPart[], trailerExtra = '', root = 1): Uint8Array {
  const parts: CommentPart[] = ['%PDF-1.4\n'];
  const offsets: number[] = [];
  let pos = 9;
  objects.forEach((o, i) => {
    offsets.push(pos);
    const t = connect([`${i + 1} 0 obj\n`, o, '\nendobj\n']);
    parts.push(t);
    pos += t.length;
  });
  const xref = [
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`,
    ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`),
  ].join('');
  parts.push(
    `${xref}trailer\n<< /Size ${objects.length + 1} /Root ${root} 0 R ${trailerExtra}>>\nstartxref\n${pos}\n%%EOF\n`,
  );
  return connect(parts);
}

const CATALOGUE = '<< /Type /Catalog /Pages 2 0 R >>';
const PAGE_KEYS = (kids: string) => `<< /Type /Pages /Kids [${kids}] /Count 1 >>`;
const FONT = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';

function stream(content: string, extra = ''): string {
  return `<< /Length ${content.length} ${extra}>>\nstream\n${content}\nendstream`;
}

/** Catalog(1), Pages(2), Page(3), Content(4), Font(5), then the annotations from 6. */
function simple(annots: string[], content = 'BT ET', pageExtra = ''): Uint8Array {
  const refs = annots.map((_, i) => `${i + 6} 0 R`).join(' ');
  return pdf([
    CATALOGUE,
    PAGE_KEYS('3 0 R'),
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R /Annots [${refs}] ${pageExtra}>>`,
    stream(content),
    FONT,
    ...annots,
  ]);
}

async function readOne(bytes: Uint8Array, options = {}) {
  const r = await readAnnotations(bytes, options);
  if (!r.ok) throw new Error(r.fehler);
  return r.ergebnis;
}

function str(src: string): PdfString {
  return new Reader(bytesOf(src)).wert() as PdfString;
}

/* ---------- strings and dates ---------- */

describe('PDF strings', () => {
  it('literal escapes, nested parens and octal', () => {
    expect(pdfText(str('(a\\(b\\) (c) \\\\ \\101\\n)').b).text).toBe('a(b) (c) \\ A\n');
  });

  it('line continuation inside a literal', () => {
    expect(pdfText(str('(ab\\\ncd)').b).text).toBe('abcd');
  });

  it('hex string, odd digit count padded', () => {
    expect(pdfText(str('<48 65 6C6C 6F2>').b).text).toBe('Hello ');
  });

  it('UTF-16BE with BOM', () => {
    expect(pdfText(str('<FEFF00DC0062006500720020263A>').b)).toMatchObject({
      text: 'Über ☺',
      kodierung: 'UTF-16BE',
    });
  });

  it('UTF-8 with BOM (PDF 2.0)', () => {
    expect(pdfText(str('<EFBBBFC3A4>').b)).toMatchObject({ text: 'ä', kodierung: 'UTF-8' });
  });

  it('PDFDocEncoding differs from Latin-1 at 0x80–0xA0', () => {
    expect(pdfText(Uint8Array.from([0x85, 0x84, 0x8c, 0x8d, 0xa0, 0xe4])).text).toBe('–—„“€ä');
  });

  it('undefined PDFDocEncoding bytes are counted, not dropped', () => {
    expect(pdfText(Uint8Array.from([0x41, 0x9f]))).toMatchObject({ text: 'A�', unlesbar: 1 });
  });

  it('WinAnsi for page text', () => {
    expect(winAnsi(Uint8Array.from([0x96, 0x80, 0xfc]))).toBe('–€ü');
  });
});

describe('pdfDatum', () => {
  it('full date with offset', () => {
    expect(pdfDate("D:20261015143000+02'00'")).toBe('2026-10-15T14:30:00+02:00');
  });
  it('Z and missing parts', () => {
    expect(pdfDate('D:20261015Z')).toBe('2026-10-15T00:00:00Z');
    expect(pdfDate('D:2026')).toBe('2026-01-01T00:00:00');
  });
  it('garbage is null', () => {
    expect(pdfDate('gestern')).toBeNull();
    expect(pdfDate('D:20261345')).toBeNull();
  });
});

/* ---------- annotations ---------- */

describe('leseAnmerkungen', () => {
  it('reads all six comment subtypes and names the others', async () => {
    const kinds = ['Text', 'FreeText', 'Highlight', 'StrikeOut', 'Underline', 'Square'];
    const e = await readOne(
      simple([
        ...kinds.map(
          (a, i) =>
            `<< /Type /Annot /Subtype /${a} /Rect [10 ${100 + i * 20} 50 ${110 + i * 20}] /Contents (${a}) >>`,
        ),
        '<< /Type /Annot /Subtype /Link /Rect [0 0 1 1] >>',
        '<< /Type /Annot /Subtype /Popup /Rect [0 0 1 1] >>',
      ]),
    );
    expect(e.kommentare.map((k) => k.art)).toEqual(kinds);
    expect(e.bericht.some((m) => m.text.includes('/Link nicht übernommen (kein Kommentar)'))).toBe(
      true,
    );
    expect(e.bericht.some((m) => m.text.includes('/Popup nicht übernommen'))).toBe(true);
  });

  it('takes the OZ from the comment text', async () => {
    const e = await readOne(
      simple(['<< /Subtype /Text /Rect [0 0 10 10] /Contents (1.01.0030: Menge prüfen) >>']),
    );
    expect(e.kommentare[0]).toMatchObject({ oz: '1.01.0030', ozHerkunft: 'kommentartext' });
  });

  it('does not read a leading date as OZ', async () => {
    const e = await readOne(
      simple(['<< /Subtype /Text /Rect [0 0 10 10] /Contents (12.10.2026 besprochen) >>']),
    );
    expect(e.kommentare[0]!.oz).toBeNull();
  });

  it('takes the nearest OZ at or above the mark from uncompressed page text', async () => {
    const content =
      'BT /F1 10 Tf 1 0 0 1 56 700 Tm (01.0010) Tj 1 0 0 1 56 600 Tm (01.0020) Tj 0 -14 Td (Text) Tj ET';
    const e = await readOne(
      simple(['<< /Subtype /Text /Rect [500 590 518 608] /Contents (Bitte prüfen) >>'], content),
    );
    expect(e.kommentare[0]).toMatchObject({ oz: '01.0020', ozHerkunft: 'seitentext' });
  });

  it('only known OZ count when a list is given', async () => {
    const content = 'BT /F1 10 Tf 1 0 0 1 56 700 Tm (01.0010) Tj 1 0 0 1 56 650 Tm (12.10) Tj ET';
    const e = await readOne(
      simple(['<< /Subtype /Text /Rect [500 640 518 660] /Contents (x) >>'], content),
      {
        bekannteOz: ['1.01.0010'],
      },
    );
    expect(e.kommentare[0]!.oz).toBe('01.0010');
  });

  it('unassigned when no OZ is above the mark', async () => {
    const content = 'BT /F1 10 Tf 1 0 0 1 56 100 Tm (01.0010) Tj ET';
    const e = await readOne(
      simple(['<< /Subtype /Text /Rect [500 600 518 618] /Contents (x) >>'], content),
    );
    expect(e.kommentare[0]).toMatchObject({ oz: null, ozHerkunft: null });
    expect(e.kommentare[0]!.ozHinweis).toMatch(/keine OZ/);
  });

  it('reads the marked text of a highlight', async () => {
    const content =
      'BT /F1 10 Tf 1 0 0 1 100 500 Tm (Gipsplatte) Tj 1 0 0 1 100 300 Tm (anderes) Tj ET';
    const e = await readOne(simple(['<< /Subtype /Highlight /Rect [95 495 200 512] >>'], content));
    expect(e.kommentare[0]!.markierterText).toBe('Gipsplatte');
    expect(e.kommentare[0]!.text).toBe('');
  });

  it('reports a comment without text and an unreadable date, keeping the raw date', async () => {
    const e = await readOne(simple(['<< /Subtype /Text /Rect [0 0 10 10] /M (letzte Woche) >>']));
    expect(e.kommentare[0]!.datumRoh).toBe('letzte Woche');
    expect(e.bericht.some((m) => m.text.includes('ohne Text'))).toBe(true);
    expect(e.bericht.some((m) => m.text.includes('nicht lesbar — roh übernommen'))).toBe(true);
  });

  it('falls back to /CreationDate and links replies via /IRT', async () => {
    const e = await readOne(
      simple([
        '<< /Subtype /Text /Rect [0 0 10 10] /Contents (Frage) /CreationDate (D:20261001) >>',
        '<< /Subtype /Text /Rect [0 0 10 10] /Contents (Antwort) /IRT 6 0 R >>',
      ]),
    );
    expect(e.kommentare[0]!.datum).toBe('2026-10-01T00:00:00');
    expect(e.kommentare[1]!.antwortAuf).toBe(e.kommentare[0]!.id);
  });

  it('reads inline annotation dictionaries and an /Annots array behind a reference', async () => {
    const bytes = pdf([
      CATALOGUE,
      PAGE_KEYS('3 0 R'),
      '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Annots 5 0 R >>',
      stream('BT ET'),
      '[<< /Subtype /Text /Rect [0 0 1 1] /Contents (inline) >>]',
    ]);
    const e = await readOne(bytes);
    expect(e.kommentare[0]).toMatchObject({ id: 'pdf:1:#1', text: 'inline' });
  });

  it('a reference to a missing annotation is reported', async () => {
    const bytes = pdf([
      CATALOGUE,
      PAGE_KEYS('3 0 R'),
      '<< /Type /Page /Parent 2 0 R /Annots [9 0 R] >>',
    ]);
    const e = await readOne(bytes);
    expect(e.kommentare).toHaveLength(0);
    expect(e.bericht.some((m) => m.art === 'verworfen' && m.text.includes('Anmerkung 9'))).toBe(
      true,
    );
  });

  it('a composite font makes the page text unreadable, reported', async () => {
    const bytes = pdf([
      CATALOGUE,
      PAGE_KEYS('3 0 R'),
      '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F0 5 0 R >> >> /Contents 4 0 R /Annots [6 0 R] >>',
      stream('BT /F0 10 Tf 1 0 0 1 56 700 Tm <0012> Tj ET'),
      '<< /Type /Font /Subtype /Type0 /BaseFont /X /Encoding /Identity-H >>',
      '<< /Subtype /Text /Rect [500 690 510 700] /Contents (x) >>',
    ]);
    const e = await readOne(bytes);
    expect(e.kommentare[0]!.oz).toBeNull();
    expect(e.bericht.some((m) => m.text.includes('zusammengesetzte Schrift'))).toBe(true);
  });

  it('inherits /Resources from the page tree', async () => {
    const bytes = pdf([
      CATALOGUE,
      '<< /Type /Pages /Kids [3 0 R] /Count 1 /Resources << /Font << /F1 5 0 R >> >> >>',
      '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Annots [6 0 R] >>',
      stream('BT /F1 10 Tf 1 0 0 1 56 700 Tm (01.0010) Tj ET'),
      FONT,
      '<< /Subtype /Text /Rect [500 690 510 700] /Contents (x) >>',
    ]);
    expect((await readOne(bytes)).kommentare[0]!.oz).toBe('01.0010');
  });

  it('an unsupported stream filter is reported, the comment kept', async () => {
    const bytes = simple(['<< /Subtype /Text /Rect [0 0 1 1] /Contents (x) >>'], 'abc');
    const text = new TextDecoder('latin1')
      .decode(bytes)
      .replace('<< /Length 3 >>', '<< /Length 3 /Filter /LZWDecode >>');
    const e = await readOne(bytesOf(text));
    expect(e.kommentare).toHaveLength(1);
    expect(e.bericht.some((m) => m.text.includes('/LZWDecode wird nicht unterstützt'))).toBe(true);
  });
});

describe('PDF structure', () => {
  it('refuses a file that is not a PDF', async () => {
    const r = await readAnnotations(bytesOf('hallo'));
    expect(r.ok).toBe(false);
  });

  it('refuses an encrypted file with a reason', async () => {
    const r = await readAnnotations(
      pdf([CATALOGUE, PAGE_KEYS(''), '<< /Filter /Standard >>'], '/Encrypt 3 0 R '),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fehler).toMatch(/verschlüsselt/);
  });

  it('a broken xref falls back to scanning, and says so', async () => {
    const good = simple(['<< /Subtype /Text /Rect [0 0 1 1] /Contents (x) >>']);
    const text = new TextDecoder('latin1')
      .decode(good)
      .replace(/startxref\n\d+/, 'startxref\n99999');
    const e = await readOne(bytesOf(text));
    expect(e.kommentare).toHaveLength(1);
    expect(e.bericht.some((m) => m.text.includes('Querverweistabelle nicht lesbar'))).toBe(true);
  });

  it('a wrong /Length is repaired by looking for endstream', async () => {
    const good = simple(
      ['<< /Subtype /Text /Rect [500 690 510 700] /Contents (x) >>'],
      'BT /F1 10 Tf 1 0 0 1 56 700 Tm (01.0010) Tj ET',
    );
    const text = new TextDecoder('latin1')
      .decode(good)
      .replace(/<< \/Length \d+ >>/, '<< /Length 5 >>');
    expect((await readOne(bytesOf(text))).kommentare[0]!.oz).toBe('01.0010');
  });

  it('reads a compressed xref stream with PNG predictor and an object stream', async () => {
    // Objects 1 (catalog), 2 (pages), 3 (page), 6 (annot) live in object stream 5.
    const inObjStm: [number, string][] = [
      [1, CATALOGUE],
      [2, PAGE_KEYS('3 0 R')],
      [
        3,
        '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Annots [6 0 R] /Resources << /Font << /F1 8 0 R >> >> >>',
      ],
      [
        6,
        '<< /Type /Annot /Subtype /FreeText /Rect [500 690 510 700] /Contents <FEFF00C4006E0064006500720075006E0067> /T (Bauherr) >>',
      ],
    ];
    let header = '';
    let body = '';
    for (const [no, o] of inObjStm) {
      header += `${no} ${body.length} `;
      body += `${o}\n`;
    }
    const objStmData = await deflate(bytesOf(header + body));
    const content = await deflate(bytesOf('BT /F1 10 Tf 1 0 0 1 56 700 Tm (01.0050) Tj ET'));

    const parts: CommentPart[] = ['%PDF-1.5\n'];
    let pos = 9;
    const offs = new Map<number, number>();
    const object = (no: number, ...contentParts: CommentPart[]) => {
      offs.set(no, pos);
      const t = connect([`${no} 0 obj\n`, ...contentParts, '\nendobj\n']);
      parts.push(t);
      pos += t.length;
    };
    object(
      4,
      `<< /Length ${content.length} /Filter /FlateDecode >>\nstream\n`,
      content,
      '\nendstream',
    );
    object(
      5,
      `<< /Type /ObjStm /N 4 /First ${header.length} /Length ${objStmData.length} /Filter /FlateDecode >>\nstream\n`,
      objStmData,
      '\nendstream',
    );
    object(8, FONT);
    const xrefOffset = pos;
    // rows: type(1) field2(2) field3(1), PNG Up predictor per row
    const lines: number[][] = [];
    const entry = (type: number, f2: number, f3: number) =>
      lines.push([type, (f2 >> 8) & 0xff, f2 & 0xff, f3]);
    entry(0, 0, 255); // 0
    entry(2, 5, 0); // 1
    entry(2, 5, 1); // 2
    entry(2, 5, 2); // 3
    entry(1, offs.get(4)!, 0); // 4
    entry(1, offs.get(5)!, 0); // 5
    entry(2, 5, 3); // 6
    entry(1, xrefOffset, 0); // 7 (the xref stream itself)
    entry(1, offs.get(8)!, 0); // 8
    const raw: number[] = [];
    let previous = [0, 0, 0, 0];
    for (const z of lines) {
      raw.push(2, ...z.map((v, i) => (v - (previous[i] as number)) & 0xff));
      previous = z;
    }
    const xrefData = await deflate(Uint8Array.from(raw));
    object(
      7,
      `<< /Type /XRef /Size 9 /W [1 2 1] /Root 1 0 R /Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 4 >> /Length ${xrefData.length} >>\nstream\n`,
      xrefData,
      '\nendstream',
    );
    parts.push(`startxref\n${xrefOffset}\n%%EOF\n`);
    const bytes = connect(parts);

    const doc = await PdfDocument.laden(bytes);
    expect(doc.verzeichnis).toBe('xref');
    expect(doc.bericht).toHaveLength(0);
    const e = await readOne(bytes);
    expect(e.kommentare).toHaveLength(1);
    expect(e.kommentare[0]).toMatchObject({
      art: 'FreeText',
      text: 'Änderung',
      verfasser: 'Bauherr',
      oz: '01.0050',
    });
  });
});
