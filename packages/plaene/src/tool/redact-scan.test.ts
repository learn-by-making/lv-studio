import { describe, expect, it } from 'vitest';
import { findTerm, PDFJS_OPS, termOccurrences } from './redact.js';
import { imageShare, oddChars, type PageLook, pageLookOf, scanKindOf, unreadableChar } from './redact-scan.js';
import type { PdfTextItem } from './text-select.js';

/*
 * Scanned pages and unreadable characters (Schwärzen, fifth review): telling a scan with an invisible OCR text layer from
 * a page with text over an image, from what pdf.js's operator list says; the characters a font does not map; one of them
 * standing for a ligature of a term.
 */

const A4 = { x0: 0, y0: 0, x1: 595, y1: 842 };
const item = (str: string, x = 72, y = 700, w = str.length * 6, h = 11): PdfTextItem => ({ str, transform: [h, 0, 0, h, x, y], width: w, height: h });
const glyphs = (s: string) => [...s].map((unicode) => ({ unicode }));
const OP = { save: 10, restore: 11, transform: 12, tr: 38, formBegin: 74, formEnd: 75, beginAnnotation: 80, endAnnotation: 81, image: 85, inline: 86 };

/** An operator list: a full-page image (or `image` placed so), then text shown in rendering mode `mode`. */
function list(opts: { image?: number[] | null; text?: string; mode?: number; annotationText?: string }) {
  const fn: number[] = [];
  const args: unknown[] = [];
  const add = (f: number, a: unknown) => {
    fn.push(f);
    args.push(a);
  };
  if (opts.image !== null) {
    add(OP.save, null);
    add(OP.transform, opts.image ?? [595, 0, 0, 842, 0, 0]);
    add(OP.image, ['img_p0_1', 1240, 1754]);
    add(OP.restore, null);
  }
  if (opts.mode !== undefined) add(OP.tr, [opts.mode]);
  if (opts.text) add(PDFJS_OPS.showText, [glyphs(opts.text)]);
  if (opts.annotationText) {
    add(OP.beginAnnotation, ['1R', [0, 0, 10, 10], [1, 0, 0, 1, 0, 0], [1, 0, 0, 1, 0, 0], false]);
    add(OP.tr, [0]);
    add(PDFJS_OPS.showText, [glyphs(opts.annotationText)]);
    add(OP.endAnnotation, null);
  }
  return { fnArray: fn, argsArray: args };
}

describe('the look of a page from its operator list', () => {
  it('an image is its unit square through the transform, kept through save/restore and forms; characters and invisible ones are counted, annotations not', () => {
    const look = pageLookOf(list({ text: 'Bauherrin: Erika Mustermann', mode: 3, annotationText: 'Notiz' }));
    expect(look.images).toEqual([{ x0: 0, y0: 0, x1: 595, y1: 842 }]);
    expect(look).toMatchObject({ chars: 25, invisible: 25 });
    // a logo in a form: the form's matrix, then the image's
    const logo = pageLookOf({ fnArray: [OP.formBegin, OP.save, OP.transform, OP.image, OP.restore, OP.formEnd, OP.image], argsArray: [[[1, 0, 0, 1, 50, 760], null], null, [40, 0, 0, 40, 0, 0], ['x', 1, 1], null, null, ['y', 1, 1]] });
    expect(logo.images).toEqual([
      { x0: 50, y0: 760, x1: 90, y1: 800 },
      { x0: 0, y0: 0, x1: 1, y1: 1 },
    ]);
    // the rendering mode is graphics state: restored with it
    const restored = pageLookOf({ fnArray: [OP.save, OP.tr, OP.restore, PDFJS_OPS.showText], argsArray: [null, [3], null, [glyphs('sichtbar')]] });
    expect(restored).toMatchObject({ chars: 8, invisible: 0 });
  });

  it('the share of the box the images cover', () => {
    expect(imageShare([{ x0: 0, y0: 0, x1: 595, y1: 842 }], A4)).toBe(1);
    expect(imageShare([{ x0: -10, y0: -10, x1: 300, y1: 900 }], A4)).toBeCloseTo(300 / 595, 6);
    expect(imageShare([], A4)).toBe(0);
  });
});

describe('which pages are scans (scanKindOf)', () => {
  const scanLook = (chars: number, invisible: number, images = [A4]): PageLook => ({ images, chars, invisible });
  it('a pure text page: no scan', () => {
    expect(scanKindOf(pageLookOf(list({ image: null, text: 'Leistungsbeschreibung Rohbau' })), [item('Leistungsbeschreibung Rohbau')], A4)).toBeNull();
  });
  it('a CAD sheet with a logo image: no scan', () => {
    expect(scanKindOf(pageLookOf(list({ image: [80, 0, 0, 40, 2200, 40], text: 'Grundriss EG' })), [item('Grundriss EG')], { x0: 0, y0: 0, x1: 2384, y1: 1684 })).toBeNull();
  });
  it('a full-page background image with real, visible text over it: no scan with a text layer', () => {
    expect(scanKindOf(pageLookOf(list({ text: 'Briefkopf und Anschrift', mode: 0 })), [item('Briefkopf und Anschrift')], A4)).toBeNull();
  });
  it('a scan with an invisible OCR layer: „textschicht“', () => {
    expect(scanKindOf(pageLookOf(list({ text: 'Bauherrin: Erika Mustermann', mode: 3 })), [item('Bauherrin: Erika Mustermann')], A4)).toBe('textschicht');
    // mode 7 (clip only) paints nothing either
    expect(scanKindOf(scanLook(20, 20), [item('Text')], A4)).toBe('textschicht');
  });
  it('a scan without text: „ohne-text“', () => {
    expect(scanKindOf(pageLookOf(list({})), [], A4)).toBe('ohne-text');
    expect(scanKindOf(pageLookOf(list({})), [item('   ')], A4)).toBe('ohne-text');
  });
  it('a mixed page: a scan with a visible stamp over a fifth of its text — still a scan with a layer (80 % invisible); with half visible — none', () => {
    expect(scanKindOf(scanLook(100, 80), [item('Text')], A4)).toBe('textschicht');
    expect(scanKindOf(scanLook(100, 50), [item('Text')], A4)).toBeNull();
    // an image over less than half the page: no scan, however invisible its text
    expect(scanKindOf(scanLook(100, 100, [{ x0: 0, y0: 0, x1: 595, y1: 400 }]), [item('Text')], A4)).toBeNull();
  });
  it('without a look or a box nothing is told', () => {
    expect(scanKindOf(null, [], A4)).toBeNull();
    expect(scanKindOf(scanLook(0, 0), [], null)).toBeNull();
  });
});

describe('characters the search cannot read', () => {
  it('Private Use, U+FFFD and control characters (not white space) are unreadable; letters, digits, tabs are not', () => {
    for (const ch of ['', '', '�', '\u0001', '\u{F0001}']) expect(unreadableChar(ch)).toBe(true);
    for (const ch of ['a', 'ß', '1', '\t', '\n', ' ', 'ʕ']) expect(unreadableChar(ch)).toBe(false);
  });
  it('only one between two letters counts: a Private Use bullet at a line’s start is no sign; a code the font walk names counts', () => {
    expect(oddChars([item(' Erdarbeiten'), item('Kapitel 1')])).toBe('');
    expect(oddChars([item('Honger')])).toBe('');
    expect(oddChars([item('Hoʕnger, Max')], 'ʕ')).toBe('ʕ');
    expect(oddChars([item('Hoʕnger')])).toBe('');
    // „m²“ at a word's end: no sign
    expect(oddChars([item('24,50 m²')], '²')).toBe('');
  });
  it('one unreadable character stands for a ligature of the term (ff, fi, fl, ffi, ffl, ft, st): „Ho?nger“ is „Hofinger“, „Gra?“ not „Graf“', () => {
    const items = [item('Bauherr: Max Hoʕnger, Beispielstadt'), item('Rechnung an Max Hofinger', 72, 680)];
    expect(termOccurrences(items, 'Hofinger')).toEqual([[1]]);
    expect(termOccurrences(items, 'Hofinger', 'ʕ')).toEqual([[1], [0]]);
    expect(findTerm([{ page: 1, items, unreadable: 'ʕ' }], 'Hofinger').map((f) => f.snippet)).toEqual(['Rechnung an Max Hofinger', 'Bauherr: Max Hoʕnger, Beispielstadt']);
    expect(termOccurrences([item('Paermann')], 'Paffermann', '')).toEqual([[0]]);
    expect(termOccurrences([item('Koer')], 'Koster', '')).toEqual([[0]]);
    // no ligature in the term at that place: no wildcard (a single letter is not guessed)
    expect(termOccurrences([item('Gra')], 'Graf', '')).toEqual([]);
    expect(termOccurrences([item('Muermann')], 'Mustermann', '')).toEqual([[0]]);
  });
});
