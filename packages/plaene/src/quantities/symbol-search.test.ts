import { beforeAll, describe, expect, it } from 'vitest';
import { examplePdf } from '../example-plan/example.js';
import { DOORS, planPoint } from '../example-plan/sheet.js';
import { floorPlanPdf, M, ORIGIN } from '../test-data/floor-plan.js';
import type { PageRect } from '../tool/comment.js';
import { planView } from '../view/content.js';
import { frameOf } from '../view/geometry.js';
import type { PageModel, Path, Point, Segment, Subpath } from '../view/types.js';
import { findDifference, findQuality, findSymbol, MAX_FINDS, NO_GEOMETRY, type SymbolFind, type SymbolTemplate, symbolTemplate, TOO_FEW_LINES } from './symbol-search.js';

/* ---------- invented plans, built as vector models ---------- */

type Shape = Subpath[];
const P = (x: number, y: number): Point => ({ x, y });
const line = (a: Point, b: Point): Segment => ({ art: 'linie', von: a, bis: b });
const curve = (a: Point, k1: Point, k2: Point, b: Point): Segment => ({ art: 'kurve', von: a, k1, k2, bis: b });
/** An open polyline as one sub-path. */
const poly = (...pts: Point[]): Subpath => ({ start: pts[0] as Point, segmente: pts.slice(1).map((p, i) => line(pts[i] as Point, p)), geschlossen: false });
const closed = (...pts: Point[]): Subpath => ({ start: pts[0] as Point, segmente: pts.slice(1).map((p, i) => line(pts[i] as Point, p)), geschlossen: true });
const arc = (a: Point, k1: Point, k2: Point, b: Point): Subpath => ({ start: a, segmente: [curve(a, k1, k2, b)], geschlossen: false });

/**
 * „Fahne“: an invented symbol without any symmetry, so a mirrored one can be told — a pole 40 high, a flag to the right,
 * a short tick to the right, a foot as an arc. In its own units (page points), the pole's foot at the origin.
 */
const FLAG: Shape = [poly(P(0, 0), P(0, 40)), poly(P(0, 40), P(24, 32), P(0, 24)), poly(P(0, 10), P(6, 10)), arc(P(-8, 0), P(-8, -6), P(8, -6), P(8, 0))];
/** The same symbol with the tick missing: similar, not equal. */
const FLAG_NO_TICK: Shape = [FLAG[0] as Subpath, FLAG[1] as Subpath, FLAG[3] as Subpath];
/** The same with one more line across the flag: a superset, not equal. */
const FLAG_EXTRA: Shape = [...FLAG, poly(P(0, 32), P(14, 32))];
/** Stretched to double width only: not a uniform scale. */
const FLAG_WIDE: Shape = FLAG.map((t) => mapShape([t], (p) => P(p.x * 2, p.y))[0] as Subpath);
/** Drawn in many strokes: every line its own path, the flag's edges split in two. The pole (the template's longest line) stays one line. */
const FLAG_STROKES: Shape = [poly(P(0, 0), P(0, 40)), poly(P(0, 40), P(12, 36)), poly(P(12, 36), P(24, 32)), poly(P(24, 32), P(0, 24)), poly(P(0, 10), P(3, 10)), poly(P(3, 10), P(6, 10)), FLAG[3] as Subpath];
/** Its pole split in two: the anchor is not one line here. */
const FLAG_SPLIT_POLE: Shape = [poly(P(0, 0), P(0, 20), P(0, 40)), FLAG[1] as Subpath, FLAG[2] as Subpath, FLAG[3] as Subpath];

/** A door 50 wide: a leaf of `leaf` thickness standing up at the hinge, a quarter arc to the closed position. */
const k = 0.5522847;
const door = (w: number, leaf: number): Shape => [closed(P(0, 0), P(leaf, 0), P(leaf, w), P(0, w)), arc(P(0, w), P(w * k, w), P(w, w * k), P(w, 0))];
/** A window 50 long: a frame and three glass lines. */
const WINDOW: Shape = [closed(P(0, 0), P(50, 0), P(50, 4), P(0, 4)), poly(P(1, 1), P(49, 1)), poly(P(1, 2), P(49, 2)), poly(P(1, 3), P(49, 3))];

function mapShape(shape: Shape, f: (p: Point) => Point): Shape {
  return shape.map((t) => ({
    start: f(t.start),
    geschlossen: t.geschlossen,
    segmente: t.segmente.map((s) => (s.art === 'linie' ? line(f(s.von), f(s.bis)) : curve(f(s.von), f(s.k1), f(s.k2), f(s.bis)))),
  }));
}

/** A shape set at `at`, turned by `deg` (counter-clockwise), scaled, and mirrored first (across its vertical axis) when asked. */
function place(shape: Shape, at: Point, deg = 0, scale = 1, mirror = false): Shape {
  const r = (deg * Math.PI) / 180;
  const [c, s] = [Math.cos(r), Math.sin(r)];
  return mapShape(shape, (p) => {
    const x = (mirror ? -p.x : p.x) * scale;
    const y = p.y * scale;
    return P(at.x + c * x - s * y, at.y + s * x + c * y);
  });
}

/** A page of shapes, each shape one path (or, with `paths`, each sub-path its own path). */
function page(shapes: Shape[], seite = 1, paths: 'je-form' | 'je-linie' = 'je-form'): PageModel {
  const list: Subpath[][] = paths === 'je-form' ? shapes : shapes.flatMap((s) => s.map((t) => [t]));
  const pfade: Path[] = list.map((teilpfade, i) => ({
    id: i + 1,
    teilpfade,
    strich: true,
    fuellung: false,
    fuellregel: null,
    linienbreite: 0.5,
    strichfarbe: null,
    fuellfarbe: null,
    strichelung: null,
    rahmen: frameOf(teilpfade),
    block: null,
  }));
  return { seite, mediaBox: [0, 0, 1190, 842], sichtbar: [0, 0, 1190, 842], breite: 1190, hoehe: 842, drehung: 0, einheitMeter: 0.0254 / 72, pfade, texte: [], unlesbareTexte: [], bilder: [], bloecke: [], nichtAusgewertet: {}, bericht: [] };
}

/** The frame around a shape set by `place`, with a margin. */
function frameAround(shape: Shape, margin = 3): PageRect {
  const f = frameOf(shape);
  return { x0: f.minX - margin, y0: f.minY - margin, x1: f.maxX + margin, y1: f.maxY + margin };
}

function template(model: PageModel, frame: PageRect): SymbolTemplate {
  const t = symbolTemplate(model, frame);
  if (!t.ok) throw new Error(t.grund);
  return t.vorlage;
}

const near = (finds: readonly SymbolFind[], p: Point, d = 12): SymbolFind | undefined => finds.find((f) => Math.hypot(f.mitte.x - p.x, f.mitte.y - p.y) < d);
/** The middle of a placed shape's box. */
const middle = (shape: Shape): Point => {
  const f = frameOf(shape);
  return P((f.minX + f.maxX) / 2, (f.minY + f.maxY) / 2);
};

describe('Symbolsuche: was „gleich“ heißt', () => {
  const original = place(FLAG, P(100, 100));
  const turned = place(FLAG, P(300, 100), 37);
  const quarter = place(FLAG, P(500, 100), -90);
  const larger = place(FLAG, P(700, 100), 0, 1.5);
  const mirrored = place(FLAG, P(900, 100), 0, 1, true);
  const mirroredTurned = place(FLAG, P(100, 400), 120, 0.8, true);
  const noTick = place(FLAG_NO_TICK, P(300, 400));
  const extra = place(FLAG_EXTRA, P(500, 400));
  const wide = place(FLAG_WIDE, P(700, 400));
  const tooLarge = place(FLAG, P(900, 400), 0, 2.5);
  const tooSmall = place(FLAG, P(1100, 400), 0, 0.4);
  const model = page([original, turned, quarter, larger, mirrored, mirroredTurned, noTick, extra, wide, tooLarge, tooSmall]);
  const t = template(model, frameAround(original));
  const found = findSymbol(t, model);

  it('findet die Vorlage selbst, gedreht in jedem Winkel und skaliert, mit Drehung und Maßstab in Worten', () => {
    expect(near(found.funde, middle(original))).toMatchObject({ vorlage: true, drehung: 0, massstab: 1, gespiegelt: false });
    expect(findDifference(near(found.funde, middle(original)) as SymbolFind)).toEqual(['Vorlage']);
    const a = near(found.funde, middle(turned)) as SymbolFind;
    expect(a.drehung).toBeCloseTo(37, 0);
    expect(a.gespiegelt).toBe(false);
    expect(findDifference(a)).toEqual(['gedreht 37°']);
    expect(findDifference(near(found.funde, middle(quarter)) as SymbolFind)).toEqual(['gedreht 90° im Uhrzeigersinn']);
    const b = near(found.funde, middle(larger)) as SymbolFind;
    expect(b.massstab).toBeCloseTo(1.5, 3);
    expect(findDifference(b)).toEqual(['Maßstab 1,50']);
    for (const f of found.funde) expect(f.deckung).toBe(1);
  });

  it('nennt Gespiegelte eigens, auch gedreht und skaliert', () => {
    expect(findDifference(near(found.funde, middle(mirrored)) as SymbolFind)).toEqual(['gespiegelt']);
    const m = near(found.funde, middle(mirroredTurned)) as SymbolFind;
    expect(m.gespiegelt).toBe(true);
    expect(findDifference(m)).toEqual(['gespiegelt', 'Maßstab 0,80']);
    expect(found.funde.filter((f) => f.gespiegelt)).toHaveLength(2);
  });

  it('schlägt Ähnliches nicht vor: ein Strich fehlt, ein Strich mehr, nur in einer Richtung gestreckt, außerhalb 0,5 bis 2,0', () => {
    expect(near(found.funde, middle(noTick))).toBeUndefined();
    expect(near(found.funde, middle(extra))).toBeUndefined();
    expect(near(found.funde, middle(wide), 30)).toBeUndefined();
    expect(near(found.funde, middle(tooLarge), 40)).toBeUndefined();
    expect(near(found.funde, middle(tooSmall))).toBeUndefined();
    expect(found.funde).toHaveLength(6);
  });

  it('„locker“ nimmt die Fahne ohne Häkchen dazu, mit der Güte in Worten; „streng“ nur die genau gleichen', () => {
    const loose = findSymbol(t, model, 'locker');
    const f = near(loose.funde, middle(noTick)) as SymbolFind;
    expect(f.deckung).toBeGreaterThan(0.9);
    expect(f.deckung).toBeLessThan(0.97);
    expect(findQuality(f)).toMatch(/^9\d % der Linien getroffen, keine fremden Linien$/);
    expect(findSymbol(t, model, 'streng').funde).toHaveLength(6);
  });

  it('ein Symbol aus vielen Strichen ist dasselbe wie eines aus einem Pfad; die längste Linie muss aber eine Linie sein', () => {
    const strokes = place(FLAG_STROKES, P(300, 650), 15);
    const split = place(FLAG_SPLIT_POLE, P(600, 650));
    const m2 = page([original, strokes, split], 1, 'je-linie');
    const f = findSymbol(template(m2, frameAround(original)), m2);
    expect(findDifference(near(f.funde, middle(strokes)) as SymbolFind)).toEqual(['gedreht 15°']);
    // a limit, said in the guide: the template's longest line is the anchor, and here it is drawn in two pieces
    expect(near(f.funde, middle(split))).toBeUndefined();
  });

  it('ein spiegelgleiches Symbol heißt nie gespiegelt, ein um 180° gleiches nie gedreht', () => {
    const square: Shape = [closed(P(0, 0), P(20, 0), P(20, 20), P(0, 20)), poly(P(0, 0), P(20, 20)), poly(P(0, 20), P(20, 0))];
    const m3 = page([place(square, P(100, 100)), place(square, P(300, 100), 0, 1, true), place(square, P(500, 100), 180)]);
    const f = findSymbol(template(m3, frameAround(place(square, P(100, 100)))), m3);
    expect(f.funde).toHaveLength(3);
    expect(f.funde.every((x) => !x.gespiegelt && x.drehung === 0)).toBe(true);
  });
});

describe('Symbolsuche: Türen', () => {
  it('ein Fenster ist keine Tür; eine Tür mit dickerem Blatt ist eine andere Tür', () => {
    const d = place(door(50, 2.26), P(100, 100));
    const m = page([d, place(WINDOW, P(300, 100)), place(WINDOW, P(400, 100), 90), place(door(50, 6), P(500, 100))]);
    const f = findSymbol(template(m, frameAround(d)), m);
    expect(f.funde).toHaveLength(1);
    expect(f.funde[0]?.vorlage).toBe(true);
  });

  it('eine breitere Tür mit gleich dickem Blatt ist kein gleichmäßig skaliertes Symbol, aber auf dem Blatt nur 0,1 mm anders: sie wird vorgeschlagen und „Maßstab 1,14“ sagt es', () => {
    // 88,5 against 101 at 1:50: the leaf of 4 cm would be 4,6 cm when scaled evenly; on paper 0,32 pt, inside the tolerance
    const narrow = place(door(50.17, 2.27), P(100, 100));
    const wide = place(door(57.26, 2.27), P(300, 100));
    const m = page([narrow, wide]);
    const t = template(m, frameAround(narrow));
    for (const s of ['streng', 'normal'] as const) {
      const f = near(findSymbol(t, m, s).funde, middle(wide)) as SymbolFind;
      expect(findDifference(f), s).toEqual(['Maßstab 1,14']);
    }
  });
});

describe('Symbolsuche: Grenzen in Worten', () => {
  it('eine Linie, ein Winkel aus zwei Linien, ein leerer Rahmen: zu wenig für ein Symbol', () => {
    const m = page([[poly(P(0, 0), P(100, 0))], [poly(P(200, 0), P(250, 0), P(300, 0))], [poly(P(400, 0), P(450, 0), P(450, 50))]]);
    expect(symbolTemplate(m, { x0: -5, y0: -5, x1: 105, y1: 5 })).toEqual({ ok: false, grund: TOO_FEW_LINES });
    // one straight line in two pieces: still one line
    expect(symbolTemplate(m, { x0: 195, y0: -5, x1: 305, y1: 5 })).toEqual({ ok: false, grund: TOO_FEW_LINES });
    expect(symbolTemplate(m, { x0: 395, y0: -5, x1: 455, y1: 55 })).toEqual({ ok: false, grund: TOO_FEW_LINES });
    const empty = symbolTemplate(m, { x0: 600, y0: 600, x1: 700, y1: 700 });
    expect(empty.ok).toBe(false);
  });

  it('Linien, die über den Rahmen ragen, gehören nicht zur Vorlage und werden gezählt', () => {
    const d = place(door(50, 2.26), P(100, 100));
    const wall: Shape = [poly(P(0, 100), P(100, 100)), poly(P(150, 100), P(400, 100)), poly(P(80, 120), P(180, 120))];
    const m = page([d, wall]);
    const t = template(m, frameAround(d));
    expect(t.segmente).toBe(5);
    expect(t.abgeschnitten).toBe(3);
  });

  it('eine gescannte Seite hat keine Geometrie: das wird gesagt, statt nichts zu finden', () => {
    const scan: PageModel = {
      ...page([]),
      seite: 2,
      bilder: [{ id: 1, name: 'Im1', ecken: [P(0, 0), P(1190, 0), P(1190, 842), P(0, 842)], rahmen: { minX: 0, minY: 0, maxX: 1190, maxY: 842 }, breitePx: 4960, hoehePx: 3508, hinweis: 'Rasterbild, nicht messbar', block: null }],
    };
    expect(symbolTemplate(scan, { x0: 10, y0: 10, x1: 100, y1: 100 })).toEqual({ ok: false, grund: NO_GEOMETRY });
    const d = place(door(50, 2.26), P(100, 100));
    const m = page([d]);
    expect(findSymbol(template(m, frameAround(d)), scan)).toMatchObject({ seite: 2, funde: [], ohneGeometrie: true });
  });

  it('zu viele Treffer: die Vorlage ist zu allgemein, und nichts wird vorgeschlagen', () => {
    const box: Shape = [closed(P(0, 0), P(6, 0), P(6, 6), P(0, 6))];
    const shapes: Shape[] = [];
    for (let i = 0; i < 20; i += 1) for (let j = 0; j < 16; j += 1) shapes.push(place(box, P(20 + i * 50, 20 + j * 50)));
    const m = page(shapes);
    const f = findSymbol(template(m, frameAround(shapes[0] as Shape, 1)), m);
    expect(shapes.length).toBeGreaterThan(MAX_FINDS);
    expect(f).toMatchObject({ zuViele: true, funde: [] });
  });
});

describe('Symbolsuche auf echten PDFs', () => {
  let floor1: PageModel;
  let floor2: PageModel;
  let sheet: PageModel;
  beforeAll(async () => {
    const [a, b, c] = await Promise.all([planView(floorPlanPdf(), 1), planView(floorPlanPdf(), 2), planView(examplePdf(), 1)]);
    if (!a.ok || !b.ok || !c.ok) throw new Error('fixture');
    floor1 = a.ergebnis;
    floor2 = b.ergebnis;
    sheet = c.ergebnis;
  });
  /** A point of the Kulturspeicher plan (metres) on page 1. */
  const kp = (x: number, y: number): Point => P(ORIGIN.x + x * M, ORIGIN.y + y * M);

  it('Bodenabläufe als CAD-Block: alle drei, einer um 45° gedreht; die Revisionsöffnung ist ein anderes Symbol', () => {
    const a = kp(5.78, 14.78);
    const b = kp(6.22, 15.22);
    const f = findSymbol(template(floor1, { x0: a.x, y0: a.y, x1: b.x, y1: b.y }), floor1);
    // in reading order: the drain at (8, 17) stands highest
    expect(f.funde.map(findDifference)).toEqual([[], ['Vorlage'], ['gedreht 45°']]);
    expect(near(f.funde, kp(14.5, 17))).toBeUndefined();
  });

  it('eine Tür aus Blattlinie und Bogen: beide auf Seite 1, auf Seite 2 (1:50) im Maßstab 2,00', () => {
    const a = kp(4.95, 12.2);
    const b = kp(6.05, 13.3);
    const t = template(floor1, { x0: a.x, y0: a.y, x1: b.x, y1: b.y });
    expect(t.segmente).toBe(2);
    expect(findSymbol(t, floor1).funde.map(findDifference)).toEqual([['Vorlage'], []]);
    expect(findSymbol(t, floor2).funde.map(findDifference)).toEqual([['Maßstab 2,00']]);
  });

  /**
   * The example sheet (A2, 1:50) on a credible plan, not tuned to the search: one interior door framed — T 0.07, leaf and
   * swing, the frame reaching a little into the wall — finds the six interior doors of the count „Innentür“: three as
   * drawn (turned), the two of 1,01 m as „Maßstab 1,14“, and T 0.04 and T 0.02 named mirrored. The entrance T 0.01
   * (1,135 m, „Maßstab 1,28“) has 5 % foreign lines in its swing and is found only with „locker“. No window is proposed.
   */
  it('Beispielplan: „Gleiche finden“ an einer Innentür', () => {
    const a = planPoint(6.22, 1.845);
    const b = planPoint(7.145, 2.77);
    const t = template(sheet, { x0: a.x, y0: a.y, x1: b.x, y1: b.y });
    expect(t.segmente).toBe(5);
    const doorAt = (tag: string): Point => {
      const d = DOORS.find((x) => x.tag === tag);
      if (!d) throw new Error(tag);
      const hinge = d.hinge === 'from' ? d.from : d.to;
      const other = d.hinge === 'from' ? d.to : d.from;
      const face = d.opens > 0 ? d.faces[1] : d.faces[0];
      const along = (hinge + other) / 2;
      const across = face + (d.opens * (d.to - d.from)) / 2;
      return d.wall === 'h' ? planPoint(along, across) : planPoint(across, along);
    };
    const said = (f: readonly SymbolFind[], tag: string) => {
      const x = near(f, doorAt(tag), 8);
      return x ? findDifference(x).join(', ') : 'nicht gefunden';
    };
    const normal = findSymbol(t, sheet, 'normal').funde;
    expect(Object.fromEntries(['T 0.01', 'T 0.02', 'T 0.03', 'T 0.04', 'T 0.05', 'T 0.06', 'T 0.07'].map((tag) => [tag, said(normal, tag)]))).toEqual({
      'T 0.01': 'nicht gefunden',
      'T 0.02': 'gespiegelt, Maßstab 1,14',
      'T 0.03': 'gedreht 90° im Uhrzeigersinn',
      'T 0.04': 'gespiegelt',
      'T 0.05': 'gedreht 90°',
      'T 0.06': 'gedreht 180°, Maßstab 1,14',
      'T 0.07': 'Vorlage',
    });
    expect(normal).toHaveLength(6);
    const loose = findSymbol(t, sheet, 'locker').funde;
    expect(said(loose, 'T 0.01')).toBe('gedreht 180°, Maßstab 1,28');
    expect(findQuality(near(loose, doorAt('T 0.01'), 8) as SymbolFind)).toBe('100 % der Linien getroffen, fremde Linien im Umriss: 5 % der Linienlänge');
    expect(loose).toHaveLength(7);
  });
});

describe('Symbolsuche: Dauer', () => {
  it('eine erfundene Seite mit 20 000 Segmenten', () => {
    // a fixed pseudo-random plan: 20 000 lines of 10 to 100 pt, and five flags among them
    let seed = 7;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const flags = [place(FLAG, P(60, 60)), place(FLAG, P(300, 500), 30), place(FLAG, P(800, 200), 0, 1.3, true)];
    // the flags stand in clear places (a symbol under a hatch is a limit of its own, said in the guide)
    const clear = flags.map((f) => frameAround(f, 10));
    const free = (a: Point, b: Point) => clear.every((r) => Math.max(a.x, b.x) < r.x0 || Math.min(a.x, b.x) > r.x1 || Math.max(a.y, b.y) < r.y0 || Math.min(a.y, b.y) > r.y1);
    const shapes: Shape[] = [];
    while (shapes.length < 20000) {
      const a = P(rnd() * 1190, rnd() * 842);
      const l = 10 + rnd() * 90;
      const r = rnd() * Math.PI * 2;
      const b = P(a.x + Math.cos(r) * l, a.y + Math.sin(r) * l);
      if (free(a, b)) shapes.push([poly(a, b)]);
    }
    const model = page([...shapes, ...flags]);
    const t = template(page([flags[0] as Shape]), frameAround(flags[0] as Shape));
    const start = performance.now();
    const f = findSymbol(t, model, 'normal');
    const ms = performance.now() - start;
    console.info(`Symbolsuche, 20 000 Segmente: ${Math.round(ms)} ms, ${f.funde.length} Funde`);
    expect(ms).toBeLessThan(10000);
    for (const flag of flags) expect(near(f.funde, middle(flag))).toBeTruthy();
    expect(f.funde).toHaveLength(3);
  });
});
