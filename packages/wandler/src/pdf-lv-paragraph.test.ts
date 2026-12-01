import { describe, expect, it } from 'vitest';
import { type PdfPiece, type PdfTextPage, pdfPagesToLv } from './pdf-lv.js';

/** One fictional position whose long text has two paragraphs: lines 12 pt apart, the paragraph 24 pt. */
function page(spacings: number[]): PdfTextPage {
  const s = (x: number, y: number, text: string, bold = false): PdfPiece => ({ x, y, text, fett: bold, groesse: 9 });
  const pieceList: PdfPiece[] = [
    s(50, 760, 'OZ', true),
    s(110, 760, 'Leistungsbeschreibung', true),
    s(330, 760, 'Menge', true),
    s(390, 760, 'ME', true),
    s(50, 730, '01.0010'),
    s(110, 730, 'Innenputz', true),
    s(340, 730, '210,00'),
    s(390, 730, 'm²'),
  ];
  const lines = ['Kalkzementputz einlagig,', 'Dicke 15 mm,', 'Oberfläche gefilzt.', 'Ecken mit Eckschutzschienen,', 'verzinkt.'];
  let y = 718;
  lines.forEach((t, i) => {
    pieceList.push(s(110, y, t));
    y -= spacings[i] ?? 12;
  });
  return { nr: 1, hoehe: 842, stuecke: pieceList, probleme: [] };
}

function longText(spacings: number[]): string {
  const r = pdfPagesToLv([page(spacings)], { name: 'LV' });
  if (!r.ok) throw new Error(r.fehler);
  return String(r.ergebnis.zeilen.find((z) => z.oz === '01.0010')?.langtext);
}

describe('Langtext aus PDF: Absätze', () => {
  it('trennt am größeren Zeilenabstand und verbindet umbrochene Zeilen mit Leerzeichen', () => {
    expect(longText([12, 12, 24, 12])).toBe(
      'Kalkzementputz einlagig, Dicke 15 mm, Oberfläche gefilzt.\nEcken mit Eckschutzschienen, verzinkt.',
    );
  });

  it('trennt nichts, wo alle Zeilen gleich weit auseinander stehen', () => {
    expect(longText([12, 12, 12, 12])).not.toContain('\n');
  });

  it('sagt im Bericht, wie viele Absätze erkannt wurden und woran', () => {
    const r = pdfPagesToLv([page([12, 12, 24, 12])], { name: 'LV' });
    expect(r.bericht.some((m) => m.text.includes('1 Absatz/Absätze am größeren Zeilenabstand erkannt'))).toBe(true);
  });
});
