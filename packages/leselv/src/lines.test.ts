import { describe, expect, it } from 'vitest';
import { pdfPageLines, linesFromChunks } from './index.js';

function bytes(text: string): Uint8Array {
  return Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff);
}

/** Catalog, Pages, one Page per content stream, Font last. Classic xref table. */
function pdf(contents: string[]): Uint8Array {
  const n = contents.length;
  const font = 3 + 2 * n;
  const kids = contents.map((_, i) => `${3 + 2 * i} 0 R`).join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`,
    ...contents.flatMap((content, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${4 + 2 * i} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ]),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  let text = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(text.length);
    text += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = text.length;
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) text += `${String(o).padStart(10, '0')} 00000 n \n`;
  text += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return bytes(text);
}

describe('pdfSeitenzeilen', () => {
  it('reads lines per page, top to bottom, pieces on one baseline joined', async () => {
    const r = await pdfPageLines(
      pdf([
        'BT /F1 10 Tf 1 0 0 1 56 700 Tm (Technische Daten) Tj 1 0 0 1 56 680 Tm (Dicke) Tj 1 0 0 1 200 680 Tm (2,5 mm) Tj ET',
        'BT /F1 10 Tf 1 0 0 1 56 700 Tm (Rutschhemmung R10) Tj ET',
      ]),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.seiten).toHaveLength(2);
    expect(r.seiten[0]).toMatchObject({ nr: 1, zeilen: ['Technische Daten', 'Dicke 2,5 mm'] });
    expect(r.seiten[1]).toMatchObject({ nr: 2, zeilen: ['Rutschhemmung R10'], probleme: [] });
  });

  it('reports a page without text instead of returning silence', async () => {
    const r = await pdfPageLines(pdf(['BT ET']));
    expect(r.ok && r.seiten[0]?.probleme).toEqual(['Kein Text auf der Seite.']);
  });

  it('fails with a reason on bytes that are not a PDF', async () => {
    const r = await pdfPageLines(bytes('kein pdf'));
    expect(r.ok).toBe(false);
  });

  it('groups by baseline with a tolerance', () => {
    expect(
      linesFromChunks([
        { x: 100, y: 500.5, text: 'b' },
        { x: 10, y: 500, text: 'a' },
        { x: 10, y: 480, text: 'c' },
      ]),
    ).toEqual(['a b', 'c']);
  });
});
