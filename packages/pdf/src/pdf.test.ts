import { describe, expect, it } from 'vitest';
import { jpegFrame, Page, render } from './document.js';
import { textWidth, toWinAnsi, widthOf, wrap } from './metrics.js';

/**
 * The PDF writer.
 *
 * Most of what is held here is about measurement: a line break is decided
 * before the text is drawn, so a wrong width does not look wrong — it looks
 * like a sentence that ran off the page, and nobody notices until a printed LV
 * is in someone's hands.
 */

describe('the Windows encoding', () => {
  it('keeps the German letters this app is full of', () => {
    expect(toWinAnsi('Öffnungen Größe Übergangsprofil')).toBe('Öffnungen Größe Übergangsprofil');
  });

  it('keeps the units an LV uses', () => {
    // m², m³ and · sit at 160…255, where the code point equals the byte, so
    // they come back looking unchanged.
    expect(toWinAnsi('12,50 m² · 0,81 m³')).toBe('12,50 m² · 0,81 m³');
  });

  it('moves the euro sign to the byte WinAnsi keeps it at', () => {
    // The one that looks like a loss and is not: € has no place at 160…255,
    // and WinAnsi puts it at 0x80. The output is a *byte string*, so the
    // character changes while the printed sign does not.
    const encoded = toWinAnsi('14,50 €');
    expect(encoded.charCodeAt(encoded.length - 1)).toBe(0x80);
    expect(encoded.slice(0, -1)).toBe('14,50 ');
  });

  it('normalises the dashes and spaces German text arrives with', () => {
    expect(toWinAnsi('2−3')).toBe('2-3');
    expect(toWinAnsi('12 m')).toBe('12 m');
  });

  it('marks what it cannot encode instead of dropping it', () => {
    // A character that vanishes without trace is how a unit goes missing.
    expect(toWinAnsi('Fläche ㎡')).toBe('Fläche ?');
  });
});

describe('measuring', () => {
  it('measures the empty string as nothing', () => {
    expect(widthOf('', false, 10)).toBe(0);
  });

  it('scales with the size', () => {
    const small = textWidth('Zementestrich', false, 9);
    const large = textWidth('Zementestrich', false, 18);
    expect(large).toBeCloseTo(small * 2, 5);
  });

  it('makes bold wider than regular', () => {
    expect(textWidth('Putzarbeiten', true, 10)).toBeGreaterThan(
      textWidth('Putzarbeiten', false, 10),
    );
  });

  it('measures an umlaut, not a replacement character', () => {
    // If the encoding were lost before measuring, „Öffnung" and „?ffnung"
    // would come out the same width and the break would be wrong.
    expect(textWidth('Öffnung', false, 10)).not.toBe(textWidth('?ffnung', false, 10));
  });
});

describe('wrapping', () => {
  it('breaks at spaces and keeps every line inside the width', () => {
    const text =
      'Kalkgipsputz als Innenwandputz, einlagig, d = 15 mm, Oberfläche Q2 geglättet, auf Mauerwerk.';
    const lines = wrap(text, 200, false, 9);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(widthOf(toWinAnsi(line), false, 9)).toBeLessThanOrEqual(200);
  });

  it('loses no word', () => {
    const text = 'Übergangsprofil im Türdurchgang bei Wechsel des Bodenbelags setzen';
    expect(wrap(text, 160, false, 9).join(' ')).toBe(text);
  });

  it('hands its lines on unencoded, so the page encodes € „ “ – once (NE16.1)', () => {
    const text = 'Sockel „Eiche“ – je Stück 4,50 € • gerade — laut Plan';
    const lines = wrap(text, 90, false, 9);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(' ')).toBe(text);
    for (const line of lines) expect(widthOf(toWinAnsi(line), false, 9)).toBeLessThanOrEqual(90);
  });

  it('breaks a word that is longer than the line rather than letting it run off', () => {
    const lines = wrap('Feuerwiderstandsklassenbezeichnung', 40, false, 9);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(widthOf(toWinAnsi(line), false, 9)).toBeLessThanOrEqual(40);
  });

  it('returns one line when it already fits', () => {
    expect(wrap('Teppich', 400, false, 9)).toEqual(['Teppich']);
  });
});

describe('the document', () => {
  function sample() {
    const page = new Page(1);
    page.text(56, 100, 'Putzarbeiten', { bold: true, size: 11 });
    page.text(540, 100, '12,50 m²', { align: 'right' });
    page.line(56, 110, 540, 110);
    page.leader('Summe', 56, 540, 130, '1.234,50 €', { bold: true });
    return render([page], { title: 'Test', producer: 'LV-Studio' });
  }

  const bytes = sample();
  const text = new TextDecoder('latin1').decode(bytes);

  it('starts with a PDF header and ends with the trailer', () => {
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
  });

  it('uses the base fonts, so nothing has to be embedded or fetched', () => {
    expect(text).toContain('/BaseFont /Helvetica');
    expect(text).toContain('/BaseFont /Helvetica-Bold');
    expect(text).toContain('/Encoding /WinAnsiEncoding');
    expect(text).not.toContain('/FontFile');
  });

  it('writes a cross-reference table whose offsets point at the objects', () => {
    // A wrong offset makes a file some readers open and others refuse — the
    // kind of defect that only shows up on someone else's machine.
    const xrefAt = text.lastIndexOf('startxref');
    const start = Number(
      text
        .slice(xrefAt + 9)
        .trim()
        .split('\n')[0],
    );
    expect(text.slice(start, start + 4)).toBe('xref');

    const table = text.slice(start).split('\n').slice(2);
    for (const row of table) {
      const match = /^(\d{10}) 00000 n $/.exec(row);
      if (!match) break;
      const offset = Number(match[1]);
      expect(text.slice(offset)).toMatch(/^\d+ 0 obj/);
    }
  });

  it('escapes the characters that would otherwise end a string', () => {
    const page = new Page(1);
    page.text(10, 10, 'Zarge (Stahl) \\ Holz');
    const out = new TextDecoder('latin1').decode(render([page], { title: 'x', producer: 'y' }));
    expect(out).toContain('(Zarge \\(Stahl\\) \\\\ Holz)');
  });

  it('declares the stream length it actually wrote', () => {
    const match = /<< \/Length (\d+) >>\nstream\n/.exec(text);
    expect(match).not.toBeNull();
    const declared = Number((match as RegExpExecArray)[1]);
    const from = (match as RegExpExecArray).index + (match as RegExpExecArray)[0].length;
    expect(text.slice(from, from + declared).length).toBe(declared);
    expect(text.slice(from + declared, from + declared + 9)).toBe('endstream');
  });

  it('writes no picture resources on a page without one', () => {
    expect(text).not.toContain('/XObject');
  });

  it('keeps an umlaut as one byte, which is what WinAnsi promises', () => {
    const page = new Page(1);
    page.text(10, 10, 'Öffnung');
    const out = new TextDecoder('latin1').decode(render([page], { title: 'x', producer: 'y' }));
    expect(out).toContain('(Öffnung)');
  });
});

/**
 * A JPEG as small as a test needs: start, a frame header (SOF0: 8 bit, height, width, components), some bytes that
 * stand for the scan (never decoded here; every byte value, so a lost byte would show), end.
 */
function tinyJpeg(width: number, height: number, components = 3): Uint8Array {
  const sof = [0xff, 0xc0, 0x00, 8 + 3 * components, 8, height >> 8, height & 255, width >> 8, width & 255, components];
  for (let c = 1; c <= components; c += 1) sof.push(c, 0x11, 0);
  const scan = Array.from({ length: 256 }, (_, i) => i);
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46, ...sof, ...scan, 0xff, 0xd9]);
}

describe('a picture on a page (the PDF tool’s comparison of two plan states)', () => {
  it('reads the size and the colours from the JPEG’s own frame header', () => {
    expect(jpegFrame(tinyJpeg(300, 200))).toEqual({ width: 300, height: 200, components: 3 });
    expect(jpegFrame(tinyJpeg(4000, 2800, 1))).toEqual({ width: 4000, height: 2800, components: 1 });
    expect(jpegFrame(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(jpegFrame(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
  });

  it('refuses what is no grey or RGB JPEG, and a picture without size', () => {
    const page = new Page(1);
    expect(() => page.image(0, 0, 10, 10, { jpeg: new Uint8Array([1, 2, 3, 4]) })).toThrow('Das Bild ist kein JPEG mit Bildkopf.');
    expect(() => page.image(0, 0, 10, 10, { jpeg: tinyJpeg(2, 2, 4) })).toThrow('Ein JPEG mit 4 Farbanteilen wird nicht geschrieben (nur Grau oder RGB).');
    expect(() => page.image(0, 0, 0, 10, { jpeg: tinyJpeg(2, 2) })).toThrow('Ein Bild braucht eine Breite und eine Höhe über 0.');
  });

  it('writes the JPEG unchanged as an image XObject with DCTDecode, placed by its corner, beside a legend with a colour box', () => {
    const jpeg = tinyJpeg(300, 200);
    const page = new Page(1, 600, 460);
    page.image(10, 20, 580, 386.67, { jpeg });
    page.box(10, 420, 8, 8, [0.8, 0.1, 0.1]);
    page.text(22, 427, 'alt: Grundriss.pdf, Seite 1');
    const bytes = render([page], { title: 'Vergleich', producer: 'LV-Studio' });
    const out = new TextDecoder('latin1').decode(bytes);
    expect(out).toContain('/Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Im1 7 0 R >> >>');
    expect(out).toContain(`<< /Type /XObject /Subtype /Image /Width 300 /Height 200 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`);
    // the top left corner at (10, 20) from the top: the picture's bottom at 460 − 20 − 386,67
    expect(out).toContain('q 580.00 0 0 386.67 10.00 53.33 cm /Im1 Do Q');
    expect(out).toContain('0.8 0.1 0.1 rg 10.00 32.00 8.00 8.00 re f 0 g');
    // every byte of the JPEG stands in the file as it was
    const start = out.indexOf('/Filter /DCTDecode');
    const from = out.indexOf('stream\n', start) + 'stream\n'.length;
    expect(Array.from(bytes.subarray(from, from + jpeg.length))).toEqual(Array.from(jpeg));
    expect(out.slice(from + jpeg.length, from + jpeg.length + 10)).toBe('\nendstream');
    // the cross-reference still points at every object (the info dictionary comes after the picture)
    const xrefAt = Number(out.slice(out.lastIndexOf('startxref') + 9).trim().split('\n')[0]);
    for (const row of out.slice(xrefAt).split('\n').slice(3)) {
      const m = /^(\d{10}) 00000 n $/.exec(row);
      if (!m) break;
      expect(out.slice(Number(m[1]))).toMatch(/^\d+ 0 obj/);
    }
    expect(out).toMatch(/\/Info 8 0 R/);
  });
});
