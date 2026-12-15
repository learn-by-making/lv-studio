import { describe, expect, it } from 'vitest';
import { planView } from '../view/content.js';
import { hatchLines, onePagePdf, Pen, rounded, SUP_SIZE, textWidthPt, winAnsi, zigzag } from './pdf-writer.js';
import { dimensionFigure, unionOutline, unionRects } from './sheet.js';

const page = async (draw: (p: Pen) => void) => {
  const pen = new Pen();
  draw(pen);
  const r = await planView(onePagePdf(pen.content(), 400, 300), 1);
  if (!r.ok) throw new Error(r.fehler);
  return r.ergebnis;
};

describe('PDF-Schreiber des Beispielplans', () => {
  it('Schraffur: parallele Linien, auf das Rechteck geschnitten, auf einem Raster vom Ursprung', () => {
    const box = { x0: 10, y0: 20, x1: 50, y1: 32 };
    const lines = hatchLines(box, 4, 45);
    expect(lines.length).toBeGreaterThan(5);
    const on = (v: number, a: number, b: number) => v >= a - 1e-9 && v <= b + 1e-9;
    for (const [a, b] of lines) {
      for (const p of [a, b]) expect(on(p.x, box.x0, box.x1) && on(p.y, box.y0, box.y1)).toBe(true);
      // 45°: rising one to one
      expect(b.y - a.y).toBeCloseTo(b.x - a.x, 9);
    }
    // the neighbour box continues the same lines: a line ending on x = 50 goes on at x = 50
    const next = hatchLines({ x0: 50, y0: 20, x1: 90, y1: 32 }, 4, 45);
    const ends = lines.filter(([, b]) => Math.abs(b.x - 50) < 1e-9).map(([, b]) => rounded(b.y));
    const starts = next.filter(([a]) => Math.abs(a.x - 50) < 1e-9).map(([a]) => rounded(a.y));
    expect(starts).toEqual(expect.arrayContaining(ends));
    // spacing is the distance between the lines
    const falling = hatchLines({ x0: 0, y0: 0, x1: 100, y1: 100 }, 5, 135);
    const cs = falling.map(([a]) => a.x + a.y).sort((p, q) => p - q);
    expect((cs[1] as number) - (cs[0] as number)).toBeCloseTo(5 * Math.SQRT2, 9);
  });

  it('Zickzack: von Kante zu Kante über das Band, endet am Bandende', () => {
    const z = zigzag({ x0: 0, y0: 0, x1: 10, y1: 2 }, 2, 'x');
    expect(z[0]).toEqual({ x: 0, y: 0 });
    expect(z.at(-1)?.x).toBe(10);
    expect(z.every((p) => p.y >= 0 && p.y <= 2)).toBe(true);
  });

  it('Bogen: Viertelkreise als Bézier, Endpunkte genau, die Mitte auf dem Radius', async () => {
    const m = await page((p) => p.lineWidth(0.5).arc({ x: 100, y: 100 }, 50, 90, 0).stroke());
    const segs = m.pfade[0]?.teilpfade[0]?.segmente ?? [];
    expect(segs).toHaveLength(1);
    const s = segs[0];
    if (s?.art !== 'kurve') throw new Error('kein Bogen');
    expect([s.von, s.bis]).toEqual([
      { x: 100, y: 150 },
      { x: 150, y: 100 },
    ]);
    // the curve at t = 0,5 lies on the circle within 0,03 %
    const mid = (a: number, b: number, c: number, d: number) => (a + 3 * b + 3 * c + d) / 8;
    const x = mid(s.von.x, s.k1.x, s.k2.x, s.bis.x);
    const y = mid(s.von.y, s.k1.y, s.k2.y, s.bis.y);
    expect(Math.hypot(x - 100, y - 100) / 50).toBeCloseTo(1, 3);
    const full = await page((p) => p.circle({ x: 0, y: 0 }, 10).stroke());
    expect(full.pfade[0]?.teilpfade[0]?.segmente).toHaveLength(4);
  });

  it('Linienbreite und Strichelung kommen so zurück, wie sie geschrieben sind', async () => {
    const m = await page((p) => {
      p.lineWidth(1.4).dash([5, 2]).segment({ x: 0, y: 0 }, { x: 10, y: 0 });
      p.lineWidth(1.4).dash(null).segment({ x: 0, y: 5 }, { x: 10, y: 5 });
    });
    expect(m.pfade.map((x) => [x.linienbreite, x.strichelung])).toEqual([
      [1.4, [5, 2]],
      [1.4, null],
    ]);
  });

  it('Text: WinAnsi mit Umlauten und Zeichen, mit Breiten; gedreht; die hochgestellte 5 als eigener, kleiner, gehobener Lauf', async () => {
    const m = await page((p) => {
      p.text(20, 200, 'Wärmedämmung ±0,00 · 594 × 420 mm · A = 5,05 m² – Ö', 10);
      p.text(20, 150, '1,13', 10, { sup: '5', align: 'center' });
      p.text(300, 50, 'Höhe', 8, { angle: 90 });
    });
    expect(m.texte.map((t) => t.text)).toEqual(['Wärmedämmung ±0,00 · 594 × 420 mm · A = 5,05 m² – Ö', '1,13', '5', 'Höhe']);
    expect(m.texte.every((t) => t.breite !== null && t.breite > 0)).toBe(true);
    const [, main, sup, turned] = m.texte;
    expect(sup?.groesse).toBeCloseTo(10 * SUP_SIZE, 3);
    expect((sup?.y ?? 0) - (main?.y ?? 0)).toBeGreaterThan(3);
    expect(sup?.x).toBeCloseTo((main?.x ?? 0) + textWidthPt('1,13', 10), 3);
    // centred over both runs
    expect(main?.x).toBeCloseTo(20 - (textWidthPt('1,13', 10) + textWidthPt('5', 10 * SUP_SIZE)) / 2, 3);
    expect(turned?.winkel).toBeCloseTo(90, 6);
  });

  it('ein Zeichen ohne Platz in WinAnsi wird abgelehnt, nicht als „?“ geschrieben', () => {
    expect(() => winAnsi('⁵')).toThrow(/WinAnsi/);
    expect(winAnsi('Frage?')).toBe('Frage?');
  });

  it('Maßzahlen: Meter mit Komma ab 1 m, Zentimeter darunter, der halbe Zentimeter hochgestellt', () => {
    expect([2.01, 0.885, 1.135, 0.24, 0.115, 12.24, 0.015, 4.365].map((m) => dimensionFigure(m))).toEqual([
      { text: '2,01' },
      { text: '88', sup: '5' },
      { text: '1,13', sup: '5' },
      { text: '24' },
      { text: '11', sup: '5' },
      { text: '12,24' },
      { text: '1', sup: '5' },
      { text: '4,36', sup: '5' },
    ]);
  });

  it('Vereinigung von Rechtecken mit ausgeschnittenen Öffnungen: Umriss mit Ecken, wo Wände sich treffen', () => {
    // an L of two walls with a door cut out of the long one
    const walls = [
      [0, 0, 5, 0.24],
      [0, 0.24, 0.24, 3],
    ] as const;
    const door = [[2, 0, 3, 0.24]] as const;
    const outline = unionOutline(walls, door);
    const corners = new Set(outline.flatMap(([a, b]) => [a.join('|'), b.join('|')]));
    for (const c of ['0|0', '2|0', '3|0', '5|0', '5|0.24', '3|0.24', '2|0.24', '0.24|0.24', '0.24|3', '0|3']) expect(corners).toContain(c);
    // no line where the two walls join, none across the door
    expect(outline.some(([a, b]) => a[1] === 0.24 && b[1] === 0.24 && a[0] < 0.24)).toBe(false);
    expect(outline.some(([a, b]) => a[1] === b[1] && a[0] >= 2 && b[0] <= 3)).toBe(false);
    // the cells as rectangles cover the walls without the door: 5 × 0,24 + 0,24 × 2,76 − 1 × 0,24
    const area = unionRects(walls, door).reduce((s, r) => s + (r[2] - r[0]) * (r[3] - r[1]), 0);
    expect(area).toBeCloseTo(5 * 0.24 + 0.24 * 2.76 - 0.24, 9);
  });
});
