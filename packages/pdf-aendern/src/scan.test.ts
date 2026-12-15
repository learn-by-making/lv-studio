import { deflateSync } from 'node:zlib';
import { type PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFString, StandardFonts } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { contentOps, resourcesUsed, shownStrings } from './content.js';
import { DRAWN_TEXT_OPTIONS, drawnTextOf, PDFJS_OPS } from './drawn.js';
import { fontReadings, glyphText, parseToUnicode } from './fonts.js';
import { looksBinary, nameHolds, pageHits, percentUnescaped, stringReadings, TermScanner, xmlUnescaped } from './scan.js';
import { decodeStreamData, unpredict } from './streams.js';
import { withPdfJs } from './test-read.js';

/* The search of Schwärzen (PW12) under its parts: tokens, decoding, fonts, the scanner. Fictional names only. */

const latin1 = (b: Uint8Array) => String.fromCharCode(...b);
const enc = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)));

describe('a content stream read as tokens', () => {
  it('a comment or a string that names a form does not draw it; an operator does', () => {
    const ops = contentOps(enc('% /Fa Do\n(/Fb Do) Tj q /Fc Do Q [(x) 10 (/Fd Do)] TJ /Fe Do'));
    expect([...resourcesUsed(ops).XObject]).toEqual(['Fc', 'Fe']);
  });

  it('strings with every escape: octal, a line continued, nested parentheses, hex in any case with blanks, names with #xx', () => {
    const ops = contentOps(enc('(\\115uster\\\nmann \\(x\\) (a(b)c)) Tj <4d 75 73 74 65 72 6D 61 6E 6E> Tj <4D7> Tj /Mu#73ter#20mann BDC'));
    expect(ops.map((o) => o.op)).toEqual(['Tj', 'Tj', 'Tj', 'BDC']);
    expect(shownStrings(ops[0] as never).map(latin1)).toEqual(['Mustermann (x) (a(b)c)']);
    expect(shownStrings(ops[1] as never).map(latin1)).toEqual(['Mustermann']);
    expect(shownStrings(ops[2] as never).map(latin1)).toEqual(['Mp']);
    expect(ops[3]?.operands).toEqual([{ k: 'name', v: 'Muster mann' }]);
  });

  it('an inline image’s data is stepped over, however it looks; its colour space is a used resource', () => {
    const ops = contentOps(enc('BI /W 2 /H 1 /CS /Cs1 /BPC 8 ID \u0000(/Fx Do) Tjÿ EI /Fy Do'));
    expect(ops.map((o) => o.op)).toEqual(['BI', 'Do']);
    const use = resourcesUsed(ops);
    expect([...use.XObject]).toEqual(['Fy']);
    expect([...use.ColorSpace]).toEqual(['Cs1']);
  });

  it('every kind of resource a content uses: fonts, graphics states, shadings, patterns, colour spaces, marked-content properties', () => {
    const use = resourcesUsed(contentOps(enc('/GS1 gs /Cs1 cs /P1 scn /DeviceRGB CS /Sh1 sh /OC /MC0 BDC BT /F2 9 Tf (a) Tj ET EMC')));
    expect(Object.fromEntries(Object.entries(use).map(([k, v]) => [k, [...v]]))).toEqual({ XObject: [], Font: ['F2'], ExtGState: ['GS1'], Shading: ['Sh1'], Pattern: ['P1'], ColorSpace: ['Cs1'], Properties: ['MC0'] });
  });
});

describe('a stream decoded with its filters and parameters', () => {
  it('Flate with a PNG predictor (every row type) and with the TIFF predictor', async () => {
    const doc = await PDFDocument.create();
    const text = 'BT (Kundin Mustermann) Tj ET    ';
    const raw = enc(text);
    // PNG rows of 4 columns, the row types 0–4 in turn, encoded by hand
    const rows: number[] = [];
    let prev = new Uint8Array(4);
    for (let r = 0; r * 4 < raw.length; r += 1) {
      const row = raw.subarray(r * 4, r * 4 + 4);
      const type = r % 5;
      rows.push(type);
      row.forEach((x, i) => {
        const a = i > 0 ? (row[i - 1] as number) : 0;
        const b = prev[i] as number;
        const c = i > 0 ? (prev[i - 1] as number) : 0;
        const p = a + b - c;
        const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
        rows.push((x - [0, a, b, (a + b) >> 1, paeth][type]!) & 0xff);
      });
      prev = Uint8Array.from(row);
    }
    const png = deflateSync(Uint8Array.from(rows));
    const s = PDFRawStream.of(doc.context.obj({ Filter: 'FlateDecode', DecodeParms: { Predictor: 12, Columns: 4 } }) as PDFDict, png);
    const d = decodeStreamData(s);
    expect(d.ok && latin1(d.bytes)).toBe(text);
    // TIFF 2: each byte the difference to the one before
    const tiff = Uint8Array.from(raw.map((x, i) => (i % 8 === 0 ? x : (x - (raw[i - 1] as number)) & 0xff)));
    expect(latin1(unpredict(tiff, doc.context.obj({ Predictor: 2, Columns: 8 }) as PDFDict))).toBe(text);
  });

  it('a chain of filters with an array of parameters, abbreviations; a filter it cannot undo is named', async () => {
    const doc = await PDFDocument.create();
    const hex = new TextEncoder().encode(`${Buffer.from(deflateSync(enc('Mustermann'))).toString('hex')}>`);
    const s = PDFRawStream.of(doc.context.obj({ Filter: ['AHx', 'Fl'], DecodeParms: [null, { Predictor: 1 }] }) as PDFDict, hex);
    const d = decodeStreamData(s);
    expect(d.ok && latin1(d.bytes)).toBe('Mustermann');
    expect(decodeStreamData(PDFRawStream.of(doc.context.obj({ Filter: 'JBIG2Decode' }) as PDFDict, enc('x')))).toEqual({ ok: false, reason: 'JBIG2Decode' });
  });
});

describe('the readings of a font', () => {
  it('a ToUnicode map with bfchar, both forms of bfrange and two-byte codes', () => {
    const cmap = enc('1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfchar <0003> <004D> endbfchar 2 beginbfrange <0010> <0012> <0075> <0020> <0021> [<0073> <00740065>] endbfrange');
    const m = parseToUnicode(cmap);
    expect(m.lengths).toEqual([2]);
    expect([...m.map.values()].join('|')).toBe('M|u|v|w|s|te');
  });

  it('glyph names: letters, digits, umlauts and accents, ligatures, uniXXXX', () => {
    expect(['M', 'udieresis', 'germandbls', 'eacute', 'fi', 'seven', 'uni004D0075', 'u1F600', 'space', 'blob'].map(glyphText)).toEqual(['M', 'u', 'ß', 'e', 'fi', '7', 'Mu', '😀', ' ', '']);
  });

  it('a composite font without a ToUnicode map has no reading (its codes are glyph numbers); a simple one is read as Latin-1', async () => {
    const doc = await PDFDocument.create();
    const type0 = doc.context.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'X', Encoding: 'Identity-H' }) as PDFDict;
    expect(fontReadings(type0).map((r) => r(enc('\u0000M\u0000u')))).toEqual(['', '']);
    expect(fontReadings(undefined).map((r) => r(enc('Mu')))).toEqual(['Mu', 'Mu']);
  });
});

describe('strings and names', () => {
  it('a string is read as the PDF’s text, Latin-1, UTF-8 and UTF-16, each with XML entities and percent escapes undone', () => {
    const r = stringReadings(enc('<p>Muster&#x6D;ann</p> https://x.invalid/M%C3%BCller'));
    expect(r.some((x) => x.includes('Mustermann') && x.includes('Müller'))).toBe(false);
    expect(r.some((x) => x.includes('Mustermann'))).toBe(true);
    expect(r.some((x) => x.includes('Müller'))).toBe(true);
    expect(xmlUnescaped('M&#252;ller &amp; S&#246;hne&shy;')).toBe('Müller & Söhne');
    expect(percentUnescaped('Muster%6Dann%20')).toBe('Mustermann ');
  });

  it('a string of data (a signature) is not text: searched byte for byte', () => {
    expect(looksBinary(Uint8Array.from({ length: 64 }, (_, i) => (i * 37) % 256))).toBe(true);
    expect(looksBinary(new TextEncoder().encode('Erika Mustermann, Musterweg 12'))).toBe(false);
  });

  it('a name holds a text as a run of its parts, never inside a part', () => {
    expect(nameHolds('ABCDEF+Mustermann-Handschrift', 'Mustermann')).toBe(true);
    expect(nameHolds('MustermannSchluessel', 'Mustermann')).toBe(true);
    expect(nameHolds('ErikaMustermann', 'Erika Mustermann')).toBe(true);
    expect(nameHolds('Mustermann2', 'Mustermann')).toBe(true);
    expect(nameHolds('Annots', 'Ann')).toBe(false);
    expect(nameHolds('Pattern', 'Pat')).toBe(false);
    expect(nameHolds('Times-Roman', 'Roman')).toBe(true);
  });
});

describe('the scanner', () => {
  async function docWith(build: (d: PDFDocument) => void | Promise<void>): Promise<PDFDocument> {
    const d = await PDFDocument.create({ updateMetadata: false });
    d.addPage([595, 842]);
    await build(d);
    return PDFDocument.load(await d.save({ useObjectStreams: false }), { updateMetadata: false });
  }

  it('opens an embedded PDF and searches it (two levels deep); an encrypted one or an archive is named as unreadable', async () => {
    const inner = await PDFDocument.create();
    const f = await inner.embedFont(StandardFonts.Helvetica);
    inner.addPage([595, 842]).drawText('Vertrag mit Frau Mustermann', { x: 60, y: 700, size: 12, font: f });
    const innerBytes = await inner.save();
    const outer = await PDFDocument.create();
    outer.addPage([595, 842]);
    outer.context.register(outer.context.flateStream(innerBytes, { Type: 'EmbeddedFile' }));
    const middle = await outer.save();
    const doc = await docWith((d) => {
      d.context.register(d.context.flateStream(middle, { Type: 'EmbeddedFile' }));
    });
    const hits = await new TermScanner(doc, ['Mustermann']).scanAll();
    expect(hits.some((h) => h.text === 'Mustermann' && /in einem Anhang in einem Anhang$/.test(h.where))).toBe(true);
    const locked = await PDFDocument.load(innerBytes);
    locked.encrypt({ userPassword: 'a', ownerPassword: 'b' });
    const lockedBytes = await locked.save();
    const zip = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
    const doc2 = await docWith((d) => {
      d.context.register(d.context.flateStream(lockedBytes, { Type: 'EmbeddedFile' }));
      const fs = d.context.obj({ Type: 'Filespec', F: PDFString.of('Liste.xlsx'), EF: { F: d.context.register(d.context.stream(zip, { Type: 'EmbeddedFile' })) } });
      d.catalog.set(PDFName.of('LVSAnhang'), d.context.register(fs));
    });
    const where = (await new TermScanner(doc2, ['Mustermann']).scanAll()).filter((h) => h.text === '').map((h) => h.where);
    expect(where).toEqual(expect.arrayContaining(['in einem Anhang: eine verschlüsselte PDF', 'im Anhang „Liste.xlsx“: ein ZIP-Archiv (auch Office-Dateien), das sich nicht durchsuchen lässt']));
  });

  it('a content is read through its font: a ToUnicode map, Differences, Latin-1 — the strings of a TJ array joined', async () => {
    const doc = await docWith((d) => {
      const c = d.context;
      const cmap = c.register(c.flateStream('1 begincodespacerange <00> <FF> endcodespacerange 2 beginbfchar <80> <004D> <81> <0075> endbfchar'));
      const font = c.register(c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', ToUnicode: cmap }));
      const diff = c.register(c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: { Type: 'Encoding', Differences: [0x90, 'K', 'i', 'm'] } }));
      const p = d.getPage(0);
      p.node.set(PDFName.of('Resources'), c.obj({ Font: { F1: font, F2: diff } }));
      p.node.set(PDFName.of('Contents'), c.register(c.flateStream('BT /F1 9 Tf [<8081> -20 (ster) 30 (mann)] TJ /F2 9 Tf <909192> Tj ET')));
    });
    const hits = await pageHits(new TermScanner(doc, ['Mustermann', 'Kim', 'Ida']), 0);
    expect(hits.map((h) => [h.text, h.where])).toEqual([
      ['Mustermann', 'im gezeichneten Inhalt'],
      ['Kim', 'im gezeichneten Inhalt'],
    ]);
  });

  it('a binary string and a font program are searched byte for byte, for texts of four characters or more only', async () => {
    const doc = await docWith((d) => {
      const c = d.context;
      const sig = Uint8Array.from([...Array.from({ length: 40 }, (_, i) => i % 7), ...enc('Kim'), ...enc('MUSTERMANN')]);
      d.catalog.set(PDFName.of('LVSSig'), PDFHexString.of(Buffer.from(sig).toString('hex')));
      c.register(c.obj({ Type: 'FontDescriptor', FontName: 'X', FontFile2: c.register(c.flateStream(Uint8Array.from([0, 1, 2, ...enc('xkimx'), 0, 0, 0, 0x4d, 0, 0x75])) ) }));
    });
    const hits = await new TermScanner(doc, ['Kim', 'Mustermann', 'Muster']).scanAll();
    expect(hits.map((h) => [h.text, h.where]).sort()).toEqual([
      ['Muster', 'in Daten'],
      ['Mustermann', 'in Daten'],
    ]);
  });

  it('pdf.js’s operator codes are the ones read (`PDFJS_OPS`); the drawn text of a page with a stamp, read with `DRAWN_TEXT_OPTIONS`', async () => {
    const lib = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as { OPS: Record<string, number> };
    for (const [k, v] of Object.entries(PDFJS_OPS)) expect(lib.OPS[k], k).toBe(v);
    const d = await PDFDocument.create();
    const c = d.context;
    const helv = c.register(c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' }));
    const p = d.addPage([595, 842]);
    p.node.set(PDFName.of('Resources'), c.obj({ Font: { F1: helv } }));
    // a line above the crop box: pdf.js's text content leaves it out, its drawing does not
    p.node.set(PDFName.of('Contents'), c.register(c.flateStream('BT /F1 12 Tf 60 300 Td (Schnitt) Tj ET BT /F1 12 Tf 60 800 Td (0171 2345678) Tj ET')));
    p.node.set(PDFName.of('CropBox'), c.obj([0, 0, 595, 420]));
    const ap = c.register(c.flateStream('BT /F1 12 Tf 5 5 Td (Kundin Mustermann) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 40], Resources: { Font: { F1: helv } } }));
    // hidden (F 2): drawn by no viewer, yet carried: read all the same
    p.node.addAnnot(c.register(c.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [100, 100, 400, 140], F: 2, AP: { N: ap } })));
    const bytes = await d.save();
    const drawn = await withPdfJs(bytes, async (js) => drawnTextOf(await (await js.getPage(1)).getOperatorList(DRAWN_TEXT_OPTIONS as never)));
    expect(drawn.content).toBe('Schnitt0171 2345678');
    expect(drawn.annotations.map((a) => a.text)).toEqual(['Kundin Mustermann']);
    const text = await withPdfJs(bytes, async (js) => (await (await js.getPage(1)).getTextContent()).items.map((x) => ('str' in x ? x.str : '')).join(''));
    expect(text).not.toContain('0171');
  });
});
