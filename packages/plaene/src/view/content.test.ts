import { describe, expect, it } from 'vitest';
import { floorPlanPdf, M, ORIGIN } from '../test-data/floor-plan.js';
import { simplePage, latin1Bytes, buildPdf } from '../test-data/pdf-build.js';
import { viewMatrix, apply } from './geometry.js';
import { planView, pageCount } from './content.js';
import type { PageModel } from './types.js';

async function model(bytes: Uint8Array, page = 1): Promise<PageModel> {
  const r = await planView(bytes, page);
  if (!r.ok) throw new Error(r.fehler);
  return r.ergebnis;
}

const nearTo = (a: number, b: number, d = 1e-4) => expect(Math.abs(a - b)).toBeLessThan(d);

describe('Plan-Ansicht: Grundriss EG (Vektor)', () => {
  it('liest Seitengröße, Drehung und Seiteneinheit', async () => {
    const m = await model(floorPlanPdf());
    expect(m.mediaBox).toEqual([0, 0, 1190.55, 841.89]);
    expect(m.drehung).toBe(0);
    nearTo(m.einheitMeter, 0.0254 / 72, 1e-12);
    expect(m.bilder).toHaveLength(0);
  });

  it('wendet die CTM auf jeden Eckpunkt an (Café-Rechteck)', async () => {
    const m = await model(floorPlanPdf());
    const cafe = m.pfade[2];
    expect(cafe?.teilpfade).toHaveLength(1);
    expect(cafe?.teilpfade[0]?.geschlossen).toBe(true);
    nearTo(cafe?.teilpfade[0]?.start.x ?? 0, ORIGIN.x + 4.25 * M);
    nearTo(cafe?.teilpfade[0]?.start.y ?? 0, ORIGIN.y + 0.25 * M);
    expect(cafe?.strich).toBe(true);
    expect(cafe?.fuellung).toBe(false);
    nearTo(cafe?.linienbreite ?? 0, 0.02 * M);
    expect(cafe?.strichfarbe?.css).toBe('rgb(102,102,102)');
  });

  it('hält Bézier-Segmente exakt als Kurven (Türanschlag, Stütze)', async () => {
    const m = await model(floorPlanPdf());
    const door = m.pfade[6];
    expect(door?.teilpfade.map((t) => t.segmente.map((s) => s.art))).toEqual([
      ['linie'],
      ['kurve'],
    ]);
    const pillar = m.pfade[8];
    expect(pillar?.fuellung).toBe(true);
    expect(pillar?.fuellregel).toBe('nonzero');
    expect(pillar?.teilpfade[0]?.segmente.every((s) => s.art === 'kurve')).toBe(true);
  });

  it('folgt Formular-XObjects als Blöcke, mit Drehung', async () => {
    const m = await model(floorPlanPdf());
    expect(m.bloecke.map((b) => b.name)).toEqual(['BA', 'BA', 'BA', 'RO', 'RO']);
    expect(m.bloecke.every((b) => b.tiefe === 1 && b.objekt !== null)).toBe(true);
    const rotated = m.pfade.filter((p) => p.block === 3);
    expect(rotated).toHaveLength(3);
    // the 0.3 m square, rotated 45°: its outline is 0.3·√2 m wide
    const square = rotated[0];
    nearTo((square?.rahmen.maxX ?? 0) - (square?.rahmen.minX ?? 0), 0.3 * Math.SQRT2 * M, 1e-3);
  });

  it('liest Textläufe mit Position, Größe und Winkel', async () => {
    const m = await model(floorPlanPdf());
    const texts = m.texte.map((t) => t.text);
    expect(texts).toContain('0.03 Café');
    expect(texts).toContain('NGF 104,50 m²');
    expect(texts).toContain('Maßstab 1:100');
    expect(texts).toContain('Kulturspeicher Kranhafen (fiktiv)');
    const cafe = m.texte.find((t) => t.text === '0.03 Café');
    nearTo(cafe?.x ?? 0, ORIGIN.x + 6 * M);
    nearTo(cafe?.groesse ?? 0, 0.3 * M);
    expect(cafe?.kodierung).toBe('WinAnsiEncoding');
    expect(m.texte.find((t) => t.text === '9,00')?.winkel).toBeCloseTo(90, 5);
  });

  it('meldet Textläufe ohne Zeichenbreiten statt sie zu verschweigen', async () => {
    const m = await model(floorPlanPdf());
    expect(m.texte.every((t) => t.breite === null)).toBe(true);
    expect(m.bericht.some((b) => b.text.includes('ohne Zeichenbreiten'))).toBe(true);
  });

  it('gibt die Ansichtsmatrix für SVG (y nach unten)', async () => {
    const m = await model(floorPlanPdf());
    const { matrix, breite: width, hoehe: height } = viewMatrix(m);
    expect([width, height]).toEqual([1190.55, 841.89]);
    const p = apply(matrix, 0, 0);
    nearTo(p.x, 0);
    nearTo(p.y, 841.89);
  });
});

describe('Plan-Ansicht: Sonderfälle', () => {
  it('Rasterplan: Bild als „Rasterbild, nicht messbar" mit Rahmen, keine Pfade', async () => {
    const pdf = simplePage(
      'q 800 0 0 560 20 30 cm /Im1 Do Q\nq 10 0 0 10 5 5 cm BI /W 2 /H 1 /CS /G /BPC 8 ID \x00\xff EI Q',
      '<< /XObject << /Im1 5 0 R >> >>',
      [
        {
          dict: '<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 >>',
          daten: '\x80',
        },
      ],
      '/MediaBox [0 0 842 595] /Rotate 90',
    );
    const m = await model(pdf);
    expect(m.pfade).toHaveLength(0);
    expect(m.bilder).toHaveLength(2);
    expect(m.bilder[0]).toMatchObject({
      name: 'Im1',
      hinweis: 'Rasterbild, nicht messbar',
      rahmen: { minX: 20, minY: 30, maxX: 820, maxY: 590 },
      breitePx: 1,
    });
    expect(m.bilder[1]).toMatchObject({ name: 'inline', breitePx: 2, hoehePx: 1 });
    expect(m.drehung).toBe(90);
    expect(viewMatrix(m)).toMatchObject({ breite: 595, hoehe: 842 });
    expect(m.bericht.some((b) => b.text.includes('nicht messbar'))).toBe(true);
  });

  it('zählt nicht ausgewertete Operatoren und nennt sie', async () => {
    const m = await model(
      simplePage('0 0 100 100 re W n 2 J 1 j 1 0 0 rg 10 10 m 50 50 l S /Sh0 sh 10 20 30 foo'),
    );
    expect(m.nichtAusgewertet).toEqual({ W: 1, J: 1, j: 1, sh: 1, foo: 1 });
    expect(m.pfade).toHaveLength(1);
    const text = m.bericht.map((b) => b.text).join(' ');
    expect(text).toContain('Beschneidungspfad nicht angewendet: W ×1');
    expect(text).toContain('nicht unterstützt: foo ×1');
  });

  it('dekodiert Type0 mit ToUnicode und meldet Type0 ohne', async () => {
    const cmap =
      '/CIDInit /ProcSet findresource begin 12 dict begin begincmap\n1 begincodespacerange <0000> <FFFF> endcodespacerange\n2 beginbfchar <0001> <0054> <0002> <00FC> endbfchar\n1 beginbfrange <0003> <0004> <0072> endbfrange\nendcmap end end';
    const pdf = buildPdf([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>',
      {
        dict: '<< >>',
        daten:
          'BT /F1 10 Tf 20 100 Td <0001000200030004> Tj ET BT /F2 10 Tf 20 50 Td <00010002> Tj ET',
      },
      '<< /Type /Font /Subtype /Type0 /BaseFont /Fiktiv /Encoding /Identity-H /DescendantFonts [8 0 R] /ToUnicode 7 0 R >>',
      '<< /Type /Font /Subtype /Type0 /BaseFont /Fiktiv2 /Encoding /Identity-H /DescendantFonts [8 0 R] >>',
      { dict: '<< >>', daten: cmap },
      '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Fiktiv /DW 500 /W [1 [600 550]] >>',
    ]);
    const m = await model(pdf);
    expect(m.texte).toHaveLength(1);
    expect(m.texte[0]).toMatchObject({ text: 'Türs', kodierung: 'ToUnicode', x: 20, y: 100 });
    // widths: 600 + 550 + 500 + 500 per mille of 10 pt
    expect(m.texte[0]?.breite).toBeCloseTo(21.5, 6);
    expect(m.unlesbareTexte).toHaveLength(1);
    expect(m.unlesbareTexte[0]?.grund).toContain('ohne ToUnicode');
    expect(m.bericht.some((b) => b.text.includes('1 Textläufe nicht gelesen'))).toBe(true);
  });

  it('liest /Differences und meldet unbekannte Glyphennamen', async () => {
    const pdf = simplePage(
      'BT /F1 12 Tf 10 10 Td <4180C0> Tj ET',
      '<< /Font << /F1 5 0 R >> >>',
      [
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding << /Type /Encoding /Differences [128 /odieresis 192 /fantasieglyphe] >> >>',
      ],
    );
    const m = await model(pdf);
    expect(m.texte[0]?.text).toBe('Aö�');
    expect(m.texte[0]?.kodierung).toBe('Differences');
    expect(m.bericht.some((b) => b.text.includes('1 Zeichen ohne bekannte Bedeutung'))).toBe(true);
  });

  it('liest FlateDecode-Inhalt', async () => {
    const raw = latin1Bytes('0 0 1 rg 10 10 50 20 re f');
    const stream = new Blob([new Uint8Array(raw)])
      .stream()
      .pipeThrough(new CompressionStream('deflate'));
    const isPacked = new Uint8Array(await new Response(stream).arrayBuffer());
    const m = await model(
      simplePage(isPacked, '<< >>', [], '/MediaBox [0 0 100 100]', '<< /Filter /FlateDecode >>'),
    );
    expect(m.pfade).toHaveLength(1);
    expect(m.pfade[0]?.fuellfarbe?.css).toBe('rgb(0,0,255)');
  });

  it('begrenzt die Verschachtelung von Formularen und erkennt Selbstaufrufe', async () => {
    const pdf = buildPdf([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /XObject << /X 5 0 R >> >> /Contents 4 0 R >>',
      { dict: '<< >>', daten: '/X Do' },
      {
        dict: '<< /Type /XObject /Subtype /Form /BBox [0 0 10 10] /Resources << /XObject << /X 5 0 R >> >> >>',
        daten: '0 0 m 1 1 l S /X Do',
      },
    ]);
    const m = await model(pdf);
    expect(m.bloecke).toHaveLength(1);
    expect(m.nichtAusgewertet['Do (Kreis)']).toBe(1);
    const deep = await planView(pdf, 1, { maxTiefe: 0 });
    expect(deep.ok && deep.ergebnis.nichtAusgewertet['Do (zu tief)']).toBe(1);
  });

  it('liest Strichelung und Farbräume', async () => {
    const m = await model(
      simplePage(
        '[3 2] 0 d 0 0 0 1 K /CS0 CS 0.5 SC 0 0 m 10 0 l S /Pattern cs /P1 scn 0 0 5 5 re f',
        '<< /ColorSpace << /CS0 [/ICCBased 5 0 R] >> >>',
        [{ dict: '<< /N 1 >>', daten: '' }],
      ),
    );
    expect(m.pfade[0]?.strichelung).toEqual([3, 2]);
    expect(m.pfade[0]?.strichfarbe).toMatchObject({ raum: 'grau', css: 'rgb(128,128,128)' });
    expect(m.pfade[1]?.fuellfarbe?.css).toBeNull();
    expect(Object.keys(m.nichtAusgewertet).some((k) => k.startsWith('cs'))).toBe(true);
  });

  it('lehnt Nicht-PDF und fehlende Seiten mit Grund ab', async () => {
    const a = await planView(latin1Bytes('kein pdf'));
    expect(a.ok).toBe(false);
    const b = await planView(floorPlanPdf(), 3);
    expect(b.ok === false && b.fehler).toContain('Seite 3 gibt es nicht');
    const n = await pageCount(floorPlanPdf());
    expect(n.ok && n.ergebnis).toBe(2);
  });
});
