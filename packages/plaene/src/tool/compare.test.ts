import { describe, expect, it } from 'vitest';
import { onePagePdf, Pen } from '../example-plan/pdf-writer.js';
import { planView } from '../view/content.js';
import type { PageModel, Point } from '../view/types.js';
import {
  alignByPoints,
  applySimilarity,
  comparisonFileName,
  comparisonOn,
  comparisonPdf,
  compositeComparison,
  IDENTITY_SIMILARITY,
  invertSimilarity,
  type PageComparison,
  type PointPair,
  parseCssRgb,
  type Rgb,
  type Similarity,
  sameSizeAlignment,
  similarityMatrix,
  similarityParts,
  withComparison,
  withoutComparison,
} from './compare.js';
import { EMPTY_MARKINGS, type MarkingState, record, startHistory, undo } from './history.js';
import { readMarkingFile, writeMarkingFile } from './marking-file.js';
import { apply } from '../view/geometry.js';

const close = (p: Point, q: Point, eps = 1e-9) => {
  expect(p.x).toBeCloseTo(q.x, -Math.log10(eps) - 1);
  expect(p.y).toBeCloseTo(q.y, -Math.log10(eps) - 1);
};
/** Pairs from points of the other page and a transform that is known. */
const pairsBy = (t: Similarity, dort: Point[]): PointPair[] => dort.map((d) => ({ dort: d, hier: applySimilarity(t, d) }));
const fitted = (pairs: PointPair[]) => {
  const r = alignByPoints(pairs);
  if (!r.ok) throw new Error(r.reason);
  return r;
};

describe('Ausrichten aus Punktpaaren (Ähnlichkeit: verschieben, drehen, ein Maßstab)', () => {
  const corners = [
    { x: 100, y: 100 },
    { x: 500, y: 120 },
    { x: 300, y: 400 },
  ];

  it('reine Verschiebung: aus zwei Paaren genau, ohne Restabweichung', () => {
    const r = fitted(pairsBy({ a: 1, b: 0, e: 35.5, f: -12 }, corners.slice(0, 2)));
    expect(r.transform.a).toBeCloseTo(1, 12);
    expect(r.transform.b).toBeCloseTo(0, 12);
    expect(r.transform.e).toBeCloseTo(35.5, 9);
    expect(r.transform.f).toBeCloseTo(-12, 9);
    expect(r.residual.mean).toBeCloseTo(0, 9);
    expect(similarityParts(r.transform)).toMatchObject({ scale: 1, degrees: 0 });
  });

  it('Drehung um 90°: der zweite Plan liegt quer', () => {
    const turn: Similarity = { a: 0, b: 1, e: 842, f: 0 };
    const r = fitted(pairsBy(turn, corners.slice(0, 2)));
    expect(similarityParts(r.transform).degrees).toBeCloseTo(90, 9);
    expect(similarityParts(r.transform).scale).toBeCloseTo(1, 12);
    close(applySimilarity(r.transform, { x: 10, y: 20 }), { x: 822, y: 10 });
  });

  it('Maßstab 1:2: der zweite Plan ist halb so groß gedruckt (1:100 statt 1:50)', () => {
    const half: Similarity = { a: 2, b: 0, e: -40, f: 15 };
    const r = fitted(pairsBy(half, corners));
    expect(similarityParts(r.transform).scale).toBeCloseTo(2, 12);
    expect(r.residual.max).toBeCloseTo(0, 9);
    // and back: the open page onto the other one
    close(applySimilarity(invertSimilarity(r.transform), applySimilarity(half, { x: 7, y: 9 })), { x: 7, y: 9 });
  });

  it('drei verrauschte Paare: kleinste Quadrate, die Restabweichung wird genannt und ist klein', () => {
    const truth: Similarity = { a: 0.98 * Math.cos(0.3), b: 0.98 * Math.sin(0.3), e: 20, f: -30 };
    const noise = [
      { x: 0.4, y: -0.3 },
      { x: -0.2, y: 0.5 },
      { x: -0.3, y: -0.2 },
    ];
    const pairs = corners.map((d, i) => {
      const h = applySimilarity(truth, d);
      return { dort: d, hier: { x: h.x + (noise[i] as Point).x, y: h.y + (noise[i] as Point).y } };
    });
    const r = fitted(pairs);
    expect(Math.abs(similarityParts(r.transform).degrees - (0.3 * 180) / Math.PI)).toBeLessThan(0.2);
    expect(Math.abs(similarityParts(r.transform).scale - 0.98)).toBeLessThan(0.002);
    expect(r.residual.mean).toBeGreaterThan(0.05);
    expect(r.residual.mean).toBeLessThan(0.6);
    expect(r.residual.max).toBeGreaterThanOrEqual(r.residual.mean);
    // a least-squares fit: no other similarity misses less in sum (a step either way costs)
    const cost = (t: Similarity) => pairs.reduce((s, p) => s + ((applySimilarity(t, p.dort).x - p.hier.x) ** 2 + (applySimilarity(t, p.dort).y - p.hier.y) ** 2), 0);
    for (const k of ['a', 'b', 'e', 'f'] as const) for (const step of [1e-3, -1e-3]) expect(cost({ ...r.transform, [k]: r.transform[k] + step })).toBeGreaterThan(cost(r.transform));
  });

  it('weist Paare ab, aus denen sich nichts ablesen lässt, mit einem Satz', () => {
    const reason = (pairs: PointPair[]) => {
      const r = alignByPoints(pairs);
      return r.ok ? '' : r.reason;
    };
    const p = (x: number, y: number, hx = x, hy = y): PointPair => ({ dort: { x, y }, hier: { x: hx, y: hy } });
    expect(reason([])).toBe('Zum Ausrichten braucht es mindestens zwei Punktpaare, hier ist keins.');
    expect(reason([p(0, 0)])).toBe('Zum Ausrichten braucht es mindestens zwei Punktpaare, hier ist es eins.');
    expect(reason([p(0, 0), p(10, 0), p(0, 10), p(10, 10)])).toBe('Ausgerichtet wird mit zwei oder drei Punktpaaren, nicht mit 4.');
    expect(reason([p(100, 100), p(100.5, 100, 300, 100)])).toBe(
      'Punkt 1 und Punkt 2 liegen im zweiten Plan aufeinander; daraus lassen sich Drehung und Maßstab nicht ablesen. Weiter auseinander liegende Punkte wählen.',
    );
    expect(reason([p(100, 100), p(300, 100, 100.5, 100)])).toBe(
      'Punkt 1 und Punkt 2 liegen im offenen Plan aufeinander; daraus lassen sich Drehung und Maßstab nicht ablesen. Weiter auseinander liegende Punkte wählen.',
    );
    expect(reason([p(100, 100), p(400, 100), p(100, 100.2)])).toContain('Punkt 1 und Punkt 3 liegen im zweiten Plan aufeinander');
    expect(reason([p(0, 0, 0, 0), p(1000, 0, 3, 0)])).toBe('Die Punktpaare ergeben einen Maßstab zwischen den Plänen jenseits von 1:50; sie gehören wohl nicht zueinander.');
  });

  it('die Ausrichtung als PDF-Matrix bildet dieselben Punkte ab', () => {
    const t: Similarity = { a: 0.5, b: -0.5, e: 3, f: 4 };
    const q = apply(similarityMatrix(t), 11, 13);
    close(q, applySimilarity(t, { x: 11, y: 13 }));
  });
});

describe('Ausrichten über gleiche Seitengröße', () => {
  it('gleiche Größe: der Rahmen der zweiten Seite wird auf den der offenen geschoben; sonst von Hand', () => {
    expect(sameSizeAlignment([0, 0, 1190.55, 841.89], [0, 0, 1190.6, 841.9])).toEqual(IDENTITY_SIMILARITY);
    expect(sameSizeAlignment([0, 0, 595, 842], [10, 20, 605, 862])).toEqual({ a: 1, b: 0, e: -10, f: -20 });
    expect(sameSizeAlignment([0, 0, 1190.55, 841.89], [0, 0, 1683.78, 1190.55])).toBeNull();
    expect(sameSizeAlignment([0, 0, 595, 842], [0, 0, 842, 595])).toBeNull();
  });
});

const PAIR: PageComparison = {
  id: 'v1',
  seite: 1,
  dokument: 'Grundriss EG Index a.pdf',
  andereSeite: 2,
  offen: 'neu',
  ausrichtung: { a: 0.5, b: 0.01, e: 12.25, f: -3 },
  wie: 'punkte',
  paare: [
    { hier: { x: 10, y: 20 }, dort: { x: 30, y: 40 } },
    { hier: { x: 400, y: 20 }, dort: { x: 800, y: 40 } },
  ],
};

describe('der Vergleich im Stand der Markierungen: je Seite einer, mit Rückgängig', () => {
  it('setzen, ersetzen, entfernen', () => {
    const one = withComparison(EMPTY_MARKINGS, PAIR);
    expect(comparisonOn(one, 1)).toBe(PAIR);
    expect(comparisonOn(one, 2)).toBeNull();
    const two = withComparison(one, { ...PAIR, id: 'v2', andereSeite: 3, wie: 'gleiche-groesse', paare: undefined } as PageComparison);
    expect(two.comparisons).toHaveLength(1);
    expect(comparisonOn(two, 1)?.andereSeite).toBe(3);
    const gone = withoutComparison(two, 1);
    expect(gone).not.toHaveProperty('comparisons');
    expect(withoutComparison(gone, 1)).toBe(gone);
    // the history takes each step back
    let h = startHistory();
    h = record(h, one);
    h = record(h, two);
    expect(comparisonOn(undo(h).present, 1)?.andereSeite).toBe(2);
  });
});

describe('Markierungsdatei Fassung 4: Vergleichspaare', () => {
  const state: MarkingState = withComparison({ ...EMPTY_MARKINGS }, PAIR);
  const file = { pdf: { name: 'Grundriss EG Index b.pdf', pages: 2 }, state };

  it('Rundlauf: Seite, zweite PDF und Seite, Rolle, Ausrichtung und Punktpaare kommen unverändert zurück', () => {
    const text = writeMarkingFile(file);
    const json = JSON.parse(text);
    expect(json).toMatchObject({
      version: 4,
      comparisons: [
        {
          id: 'v1',
          page: 1,
          document: 'Grundriss EG Index a.pdf',
          otherPage: 2,
          open: 'neu',
          alignment: { a: 0.5, b: 0.01, e: 12.25, f: -3 },
          by: 'punkte',
          pairs: [
            { here: [10, 20], other: [30, 40] },
            { here: [400, 20], other: [800, 40] },
          ],
        },
      ],
    });
    const r = readMarkingFile(text);
    if (!r.ok) throw new Error(r.reason);
    expect(r.file.state.comparisons).toEqual([PAIR]);
    expect(writeMarkingFile(r.file)).toBe(text);
    // without a comparison: no field
    expect(JSON.parse(writeMarkingFile({ ...file, state: EMPTY_MARKINGS }))).not.toHaveProperty('comparisons');
  });

  it('liest Fassung 3 weiter; Vergleiche in Fassung 3 weist er ab', () => {
    const json = JSON.parse(writeMarkingFile(file));
    const { comparisons: _, ...three } = json;
    const r = readMarkingFile(JSON.stringify({ ...three, version: 3 }));
    expect(r.ok && r.file.state).toEqual(EMPTY_MARKINGS);
    const old = readMarkingFile(JSON.stringify({ ...json, version: 3 }));
    expect(old.ok ? '' : old.reason).toBe('Die Datei: „comparisons“ gibt es erst ab Fassung 4, die Datei hat Fassung 3.');
  });

  it('weist falsche Vergleiche mit einem Satz ab, ohne zu werfen', () => {
    const json = JSON.parse(writeMarkingFile(file));
    const entry = json.comparisons[0];
    const reason = (c: unknown[]) => {
      const r = readMarkingFile(JSON.stringify({ ...json, comparisons: c }));
      return r.ok ? '' : r.reason;
    };
    expect(reason([{ ...entry }, { ...entry, id: 'v2' }])).toBe('Seite 1 hat zwei Vergleiche; eine Seite wird mit höchstens einer zweiten verglichen.');
    expect(reason([entry, { ...entry, page: 2 }])).toBe('Die Kennung „v1“ steht für zwei Vergleiche.');
    expect(reason([{ ...entry, document: ' ' }])).toBe('Vergleich 1 nennt keine zweite PDF.');
    expect(reason([{ ...entry, otherPage: 0 }])).toBe('Vergleich 1: die zweite Seite 0 gibt es nicht.');
    expect(reason([{ ...entry, open: 'mittel' }])).toBe('Vergleich 1: „mittel“ ist als open unbekannt.');
    expect(reason([{ ...entry, alignment: { a: 0, b: 0, e: 0, f: 0 } }])).toBe('Vergleich 1: die Ausrichtung hat keinen Maßstab.');
    expect(reason([{ ...entry, alignment: { a: 1, b: 0, e: 0 } }])).toBe('Vergleich 1, „alignment“: „f“ ist keine Zahl.');
    expect(reason([{ ...entry, by: 'gleiche-groesse' }])).toBe('Vergleich 1: nur ein Vergleich, der an Punkten ausgerichtet ist, hat „pairs“.');
    expect(reason([{ ...entry, pairs: [entry.pairs[0]] }])).toBe('Vergleich 1: an Punkten ausgerichtet, aber nicht mit zwei oder drei Punktpaaren.');
    expect(reason([{ ...entry, pairs: [{ here: [1, 2], other: [3] }, entry.pairs[1]] }])).toBe('Vergleich 1, Punktpaar 1: ein Punkt ist nicht [x, y].');
  });
});

/* ---------- the picture: two invented plans over each other ---------- */

const RED: Rgb = { r: 198, g: 40, b: 40 };
const BLUE: Rgb = { r: 21, g: 101, b: 192 };
const W = 200;
const H = 120;

/** An invented plan 200 × 120 pt: the outer walls of a room and one inner wall at `inner` (x); `scale` and `shift` print it elsewhere. */
function plan(inner: number, scale = 1, shift: Point = { x: 0, y: 0 }): Uint8Array {
  const p = (x: number, y: number): Point => ({ x: x * scale + shift.x, y: y * scale + shift.y });
  const pen = new Pen().lineWidth(2 * scale).grey(0);
  pen.polygon([p(20, 20), p(180, 20), p(180, 100), p(20, 100)]);
  pen.segment(p(inner, 20), p(inner, 100));
  return onePagePdf(pen.content(), W * scale + shift.x, H * scale + shift.y);
}

async function model(pdf: Uint8Array): Promise<PageModel> {
  const r = await planView(pdf, 1);
  if (!r.ok) throw new Error(r.fehler);
  return r.ergebnis;
}

/**
 * The page as a canvas would give it, simulated: RGBA pixels of 1 pt, y down, white paper, black where a stroked
 * straight line of the model passes within half its width. `through` maps a pixel's centre (units of the open page)
 * onto the model's page first (the other page laid over by its alignment).
 */
function raster(m: PageModel, through: Similarity = IDENTITY_SIMILARITY): Uint8ClampedArray {
  const out = new Uint8ClampedArray(W * H * 4).fill(255);
  const back = invertSimilarity(through);
  const scale = Math.hypot(back.a, back.b);
  const lines = m.pfade
    .filter((p) => p.strich)
    .flatMap((p) => p.teilpfade.flatMap((t) => {
      const pts = [t.start, ...t.segmente.map((s) => s.bis)];
      if (t.geschlossen) pts.push(t.start);
      return pts.slice(1).map((b, i) => ({ a: pts[i] as Point, b, half: p.linienbreite / 2 }));
    }));
  const near = (q: Point, a: Point, b: Point) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(q.x - (a.x + t * dx), q.y - (a.y + t * dy));
  };
  for (let row = 0; row < H; row += 1) {
    for (let col = 0; col < W; col += 1) {
      const q = applySimilarity(back, { x: col + 0.5, y: H - row - 0.5 });
      if (lines.some((l) => near(q, l.a, l.b) <= l.half + 0.01 * scale)) out.fill(0, (row * W + col) * 4, (row * W + col) * 4 + 3);
    }
  }
  return out;
}

const at = (px: Uint8ClampedArray, x: number, y: number): Rgb => {
  const i = ((H - 1 - y) * W + x) * 4;
  return { r: px[i] as number, g: px[i + 1] as number, b: px[i + 2] as number };
};

describe('Bildtest: zwei erfundene Planstände übereinander, jeder in seinem Farbton, Gemeinsames dunkel', () => {
  it('Wand verschoben: gemeinsame Außenwand dunkel, alte Innenwand im Ton „alt“, neue im Ton „neu“, Papier weiß', async () => {
    const alt = raster(await model(plan(100)));
    const neu = raster(await model(plan(130)));
    const both = compositeComparison(alt, neu, { alt: RED, neu: BLUE, show: 'beide', opacityAlt: 1, opacityNeu: 1 });
    const common = at(both, 60, 20);
    expect(Math.max(common.r, common.g, common.b)).toBeLessThan(40);
    expect(at(both, 100, 60)).toEqual(RED);
    expect(at(both, 130, 60)).toEqual(BLUE);
    expect(at(both, 60, 60)).toEqual({ r: 255, g: 255, b: 255 });
    // each alone: the other's lines are gone, its own in its hue
    const onlyOld = compositeComparison(alt, neu, { alt: RED, neu: BLUE, show: 'alt', opacityAlt: 1, opacityNeu: 1 });
    expect(at(onlyOld, 130, 60)).toEqual({ r: 255, g: 255, b: 255 });
    expect(at(onlyOld, 60, 20)).toEqual(RED);
    const onlyNew = compositeComparison(alt, neu, { alt: RED, neu: BLUE, show: 'neu', opacityAlt: 1, opacityNeu: 1 });
    expect(at(onlyNew, 100, 60)).toEqual({ r: 255, g: 255, b: 255 });
    expect(at(onlyNew, 60, 20)).toEqual(BLUE);
    // the opacity of one page: half way from paper to its hue
    const faint = compositeComparison(alt, neu, { alt: RED, neu: BLUE, show: 'beide', opacityAlt: 1, opacityNeu: 0.5 });
    const half = at(faint, 130, 60);
    expect(Math.abs(half.r - (255 + BLUE.r) / 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(half.b - (255 + BLUE.b) / 2)).toBeLessThanOrEqual(1);
  });

  it('der neue Stand halb so groß und verschoben gedruckt: an drei Ecken ausgerichtet, deckt die Außenwand wieder', async () => {
    const altModel = await model(plan(100));
    const smaller = await model(plan(130, 0.5, { x: 7, y: 5 }));
    // three corners of the room, read off each page (the other page: half size, shifted)
    const pairs: PointPair[] = [
      { hier: { x: 20, y: 20 }, dort: { x: 17, y: 15 } },
      { hier: { x: 180, y: 20 }, dort: { x: 97, y: 15 } },
      { hier: { x: 180, y: 100 }, dort: { x: 97, y: 55 } },
    ];
    const r = fitted(pairs);
    expect(similarityParts(r.transform).scale).toBeCloseTo(2, 9);
    expect(r.residual.max).toBeCloseTo(0, 9);
    const both = compositeComparison(raster(altModel), raster(smaller, r.transform), { alt: RED, neu: BLUE, show: 'beide', opacityAlt: 1, opacityNeu: 1 });
    const common = at(both, 60, 100);
    expect(Math.max(common.r, common.g, common.b)).toBeLessThan(40);
    expect(at(both, 100, 60)).toEqual(RED);
    expect(at(both, 130, 60)).toEqual(BLUE);
    // without the alignment the walls miss each other: no dark at the common wall
    const unaligned = compositeComparison(raster(altModel), raster(smaller), { alt: RED, neu: BLUE, show: 'beide', opacityAlt: 1, opacityNeu: 1 });
    expect(at(unaligned, 60, 100)).toEqual(RED);
  });

  it('ein durchsichtiges Pixel zählt als Papier; ohne zweite Seite steht die erste allein', () => {
    const clear = new Uint8ClampedArray([0, 0, 0, 0]);
    const black = new Uint8ClampedArray([0, 0, 0, 255]);
    expect(Array.from(compositeComparison(clear, black, { alt: RED, neu: BLUE, show: 'beide', opacityAlt: 1, opacityNeu: 1 }))).toEqual([BLUE.r, BLUE.g, BLUE.b, 255]);
    expect(Array.from(compositeComparison(black, null, { alt: RED, neu: BLUE, show: 'beide', opacityAlt: 1, opacityNeu: 1 }))).toEqual([RED.r, RED.g, RED.b, 255]);
  });
});

describe('Farben aus dem Layout', () => {
  it('liest, was der Browser für eine Farbe ausrechnet; anderes bleibt der Leinwand', () => {
    expect(parseCssRgb('rgb(198, 40, 40)')).toEqual(RED);
    expect(parseCssRgb('rgba(21, 101, 192, 0.5)')).toEqual(BLUE);
    expect(parseCssRgb('rgb(21 101 192 / 50%)')).toEqual(BLUE);
    expect(parseCssRgb('#c62828')).toEqual(RED);
    expect(parseCssRgb('#fff')).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseCssRgb('oklch(0.5 0.2 30)')).toBeNull();
    expect(parseCssRgb('')).toBeNull();
  });
});

/** A JPEG as small as a test needs (frame header only; never decoded here). */
function tinyJpeg(width: number, height: number): Uint8Array {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0x12, 0x34, 0xff, 0xd9]);
}

describe('Ausgabe als neue PDF-Seite', () => {
  it('ein vorgeschlagener Name, der keine der beiden PDFs überschreibt', () => {
    expect(comparisonFileName('Grundriss EG.pdf', 1)).toBe('Grundriss EG_Vergleich_Seite_1.pdf');
    expect(comparisonFileName('Plan.PDF', 3)).toBe('Plan_Vergleich_Seite_3.pdf');
  });

  it('das Bild in der Größe der offenen Seite, darunter die Legende in Worten mit einem Kästchen je Farbe; die PDF liest sich zurück', async () => {
    const bytes = comparisonPdf({
      jpeg: tinyJpeg(1191, 842),
      width: 1190.55,
      height: 841.89,
      title: 'Vergleich Grundriss EG',
      legend: [
        { text: 'Zwei Planstände übereinander (Bild, nicht messbar)', bold: true },
        { text: 'alt: Grundriss EG Index a.pdf, Seite 1', colour: RED },
        { text: 'neu: Grundriss EG Index b.pdf, Seite 1', colour: BLUE },
        { text: 'Deckungsgleiches erscheint dunkel.' },
      ],
    });
    const r = await planView(bytes, 1);
    if (!r.ok) throw new Error(r.fehler);
    expect(r.ergebnis.bilder).toHaveLength(1);
    expect(r.ergebnis.bilder[0]).toMatchObject({ breitePx: 1191, hoehePx: 842 });
    // the picture fills the page's width at its top; the legend band below it
    const frame = r.ergebnis.bilder[0]?.rahmen;
    expect(frame?.minX).toBeCloseTo(0, 2);
    expect(frame?.maxX).toBeCloseTo(1190.55, 2);
    expect(frame?.maxY).toBeCloseTo(r.ergebnis.hoehe, 2);
    const texts = r.ergebnis.texte.map((t) => t.text);
    expect(texts).toContain('alt: Grundriss EG Index a.pdf, Seite 1');
    expect(texts).toContain('neu: Grundriss EG Index b.pdf, Seite 1');
    // the colour boxes: filled paths in the two hues
    const fills = r.ergebnis.pfade.filter((p) => p.fuellung).map((p) => p.fuellfarbe?.werte.map((v) => Math.round(v * 255)));
    expect(fills).toContainEqual([RED.r, RED.g, RED.b]);
    expect(fills).toContainEqual([BLUE.r, BLUE.g, BLUE.b]);
  });
});
