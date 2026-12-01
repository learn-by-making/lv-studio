import type { PdfPiece } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import { convertFile } from './convert.js';
import { readPdf, pdfToTable, joinPieces } from './pdf-read.js';

/**
 * PDFs the way other programs write them, not the way LV-Studio does: text in
 * composite (Type0) fonts with a ToUnicode map, a flipped page matrix, words
 * and amounts placed glyph by glyph, a position inside a form XObject, a
 * rotated margin note. The LV is fictional.
 */

type PdfObject = string | { dict: string; daten: string };

/** A minimal PDF writer (same idea as packages/plaene/src/test-data/pdf-build.ts). */
function buildPdf(objects: readonly PdfObject[]): Uint8Array {
  let s = '%PDF-1.7\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(s.length);
    s += `${i + 1} 0 obj\n`;
    if (typeof o === 'string') s += `${o}\n`;
    else s += `${o.dict.replace(/>>\s*$/, '')} /Length ${o.daten.length} >>\nstream\n${o.daten}\nendstream\n`;
    s += 'endobj\n';
  });
  const xref = s.length;
  s += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) s += `${String(off).padStart(10, '0')} 00000 n \n`;
  s += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

/** Two-byte codes that are the Unicode code points (Identity-H with a ToUnicode map saying so). */
const hex = (t: string) => [...t].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('');

const CMAP =
  '/CIDInit /ProcSet findresource begin 12 dict begin begincmap\n1 begincodespacerange <0000> <FFFF> endcodespacerange\n1 beginbfrange <0020> <00FF> <0020> endbfrange\n1 beginbfchar <20AC> <20AC> endbfchar\nendcmap end end';

/** Every glyph 500/1000 wide, so a run of n glyphs at size g advances n × g / 2. */
const WIDTH = 0.5;

interface TextRun {
  x: number;
  /** Distance from the top edge, as the flipped matrix counts. */
  oben: number;
  text: string;
  fett?: boolean;
  /** Place every glyph on its own, as some generators do. */
  einzeln?: boolean;
  /** Right-aligned at this x instead of starting at `x`. */
  rechts?: boolean;
}

const G = 9;

function draw(l: TextRun): string {
  const f = l.fett ? 'F1' : 'F2';
  const x0 = l.rechts ? l.x - l.text.length * G * WIDTH : l.x;
  const tm = (x: number) => `1 0 0 -1 ${x.toFixed(2)} ${l.oben} Tm`;
  if (!l.einzeln) return `BT /${f} ${G} Tf ${tm(x0)} <${hex(l.text)}> Tj ET\n`;
  return [...l.text]
    .map((c, i) => `BT /${f} ${G} Tf ${tm(x0 + i * G * WIDTH)} <${hex(c)}> Tj ET\n`)
    .join('');
}

const HEADER: TextRun[] = [
  { x: 50, oben: 80, text: 'OZ', fett: true },
  { x: 110, oben: 80, text: 'Leistungsbeschreibung', fett: true },
  { x: 330, oben: 80, text: 'Menge', fett: true },
  { x: 390, oben: 80, text: 'ME', fett: true },
  { x: 440, oben: 80, text: 'EP', fett: true },
  { x: 510, oben: 80, text: 'GP', fett: true },
];

const PAGE: TextRun[] = [
  ...HEADER,
  { x: 50, oben: 110, text: '01', fett: true },
  { x: 110, oben: 110, text: 'Rohbau', fett: true },
  { x: 50, oben: 130, text: '01.0010' },
  { x: 110, oben: 130, text: 'Baustelle einrichten', fett: true, einzeln: true },
  { x: 370, oben: 130, text: '1,000', rechts: true },
  { x: 390, oben: 130, text: 'psch' },
  { x: 480, oben: 130, text: '2.500,00', rechts: true },
  { x: 560, oben: 130, text: '2.500,00', rechts: true, einzeln: true },
  { x: 110, oben: 142, text: 'Einrichten und Räumen der Baustelle,' },
  { x: 110, oben: 154, text: 'einschließlich Bauzaun.' },
];

/** In a form XObject drawn with `Do` — Word and Acrobat put repeated parts there. */
const IN_FORM: TextRun[] = [
  { x: 50, oben: 180, text: '01.0020' },
  { x: 110, oben: 180, text: 'Mauerwerk Innenwand', fett: true },
  { x: 370, oben: 180, text: '125,50', rechts: true },
  { x: 390, oben: 180, text: 'm²' },
  { x: 480, oben: 180, text: '48,20', rechts: true },
  { x: 560, oben: 180, text: '6.049,10', rechts: true, einzeln: true },
  { x: 110, oben: 192, text: 'Kalksandstein, d = 11,5 cm.' },
];

const FONTS = '/Font << /F1 6 0 R /F2 7 0 R >>';

function foreignLv(font2 = '<< /Type /Font /Subtype /Type0 /BaseFont /ABCDEF+Arial /Encoding /Identity-H /DescendantFonts [8 0 R] /ToUnicode 9 0 R >>'): Uint8Array {
  const content = `1 0 0 -1 0 842 cm\n${PAGE.map(draw).join('')}/Fx Do\nBT /F2 7 Tf 0 -1 1 0 20 700 Tm <${hex('Gedruckt am 03.11.2026')}> Tj ET\n`;
  return buildPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << ${FONTS} /XObject << /Fx 5 0 R >> >> /Contents 4 0 R >>`,
    { dict: '<< >>', daten: content },
    {
      dict: `<< /Type /XObject /Subtype /Form /BBox [0 0 595 842] /Resources << ${FONTS} >> >>`,
      daten: IN_FORM.map(draw).join(''),
    },
    '<< /Type /Font /Subtype /Type0 /BaseFont /ABCDEF+Arial-BoldMT /Encoding /Identity-H /DescendantFonts [8 0 R] /ToUnicode 9 0 R >>',
    font2,
    '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /ABCDEF+Arial /DW 500 >>',
    { dict: '<< >>', daten: CMAP },
  ]);
}

function ok<T>(r: { ok: true; ergebnis: T } | { ok: false; fehler: string }): T {
  if (!r.ok) throw new Error(r.fehler);
  return r.ergebnis;
}

describe('PDF von anderen Programmen → Tabelle → GAEB', () => {
  it('liest Type0-Schriften über ToUnicode, auch im Formular-XObjekt und unter gespiegelter Matrix', async () => {
    const t = ok(await pdfToTable(foreignLv(), 'Fremdes_LV.pdf'));
    const lines = t.zeilen.filter((z) => z.oz === '01.0010' || z.oz === '01.0020');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ oz: '01.0010', kurztext: 'Baustelle einrichten', menge: 1, einheit: 'psch', ep: 2500, gp: 2500 });
    expect(String(lines[0]?.langtext)).toBe('Einrichten und Räumen der Baustelle, einschließlich Bauzaun.');
    expect(lines[1]).toMatchObject({ oz: '01.0020', kurztext: 'Mauerwerk Innenwand', menge: 125.5, einheit: 'm²', ep: 48.2, gp: 6049.1 });
  });

  it('meldet den gedrehten Randvermerk statt ihn in den Text zu mischen', async () => {
    const r = await pdfToTable(foreignLv(), 'Fremdes_LV.pdf');
    expect(r.bericht.some((m) => m.text.includes('1 gedrehte Textläufe'))).toBe(true);
    const t = ok(r);
    expect(JSON.stringify(t.zeilen)).not.toContain('Gedruckt am');
  });

  it('kommt bis GAEB X83 durch', async () => {
    const r = ok(await convertFile('pdf', 'gaeb', { name: 'Fremdes_LV.pdf', inhalt: foreignLv() }, { phase: '83' }));
    const xml = String(r.datei?.inhalt);
    expect(xml).toContain('Baustelle einrichten');
    expect(xml).toContain('Mauerwerk Innenwand');
    expect(xml).toContain('125.5');
  });

  it('legt neben die GAEB-Datei einen Prüfbericht, je Position nach OZ', async () => {
    const r = ok(await convertFile('pdf', 'gaeb', { name: 'Fremdes_LV.pdf', inhalt: foreignLv() }, { phase: '83' }));
    expect(r.pruefbericht?.name).toBe('Fremdes_LV_Pruefbericht.csv');
    const csv = String(r.pruefbericht?.inhalt);
    expect(csv).toContain('gedrehte Textläufe');
    expect(csv).toMatch(/01\.0010;Baustelle einrichten;/);
    expect(csv).toMatch(/01\.0020;Mauerwerk Innenwand;/);
  });

  it('legt keinen Prüfbericht neben andere Ziele', async () => {
    const r = ok(await convertFile('pdf', 'csv', { name: 'Fremdes_LV.pdf', inhalt: foreignLv() }));
    expect(r.pruefbericht).toBeUndefined();
  });

  it('meldet eine Type0-Schrift ohne ToUnicode je Seite, statt Glyphennummern als Text zu lesen', async () => {
    const pdf = foreignLv('<< /Type /Font /Subtype /Type0 /BaseFont /ABCDEF+Arial /Encoding /Identity-H /DescendantFonts [8 0 R] >>');
    const g = ok(await readPdf(pdf));
    expect(g.seiten[0]?.probleme.some((p) => p.includes('ohne ToUnicode'))).toBe(true);
    // the bold runs (with ToUnicode) are still read
    expect(g.seiten[0]?.stuecke.map((s) => s.text)).toEqual(expect.arrayContaining(['Baustelle', 'einrichten', 'Mauerwerk Innenwand']));
  });
});

describe('stueckeVerbinden', () => {
  const s = (x: number, text: string, width: number, bold = false): PdfPiece => ({ x, y: 100, text, fett: bold, groesse: 10, breite: width });

  it('fügt Zeichenläufe ohne Abstand zu einem Stück', () => {
    expect(joinPieces([s(10, 'M', 5), s(15, 'a', 5), s(20.5, 'uer', 15)]).map((t) => t.text)).toEqual(['Mauer']);
  });

  it('lässt Spalten, Wortabstände und Wechsel der Schriftstärke getrennt', () => {
    const out = joinPieces([s(10, '01.0010', 35), s(45, 'Mauer', 25, true), s(73, 'werk', 20, true), s(300, '12,50', 25)]);
    expect(out.map((t) => t.text)).toEqual(['01.0010', 'Mauer', 'werk', '12,50']);
  });

  it('fügt nur, wo beide Breiten gemessen sind', () => {
    const lacking: PdfPiece = { x: 15, y: 100, text: 'a', groesse: 10 };
    expect(joinPieces([s(10, 'M', 5), lacking])).toHaveLength(2);
  });
});
