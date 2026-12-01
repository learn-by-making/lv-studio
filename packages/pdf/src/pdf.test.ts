import { describe, expect, it } from 'vitest';
import { Page, render } from './document.js';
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
    for (const line of lines) expect(widthOf(line, false, 9)).toBeLessThanOrEqual(200);
  });

  it('loses no word', () => {
    const text = 'Übergangsprofil im Türdurchgang bei Wechsel des Bodenbelags setzen';
    expect(wrap(text, 160, false, 9).join(' ')).toBe(toWinAnsi(text));
  });

  it('breaks a word that is longer than the line rather than letting it run off', () => {
    const lines = wrap('Feuerwiderstandsklassenbezeichnung', 40, false, 9);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(widthOf(line, false, 9)).toBeLessThanOrEqual(40);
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

  it('keeps an umlaut as one byte, which is what WinAnsi promises', () => {
    const page = new Page(1);
    page.text(10, 10, 'Öffnung');
    const out = new TextDecoder('latin1').decode(render([page], { title: 'x', producer: 'y' }));
    expect(out).toContain('(Öffnung)');
  });
});
