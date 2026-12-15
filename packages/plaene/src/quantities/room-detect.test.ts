import { beforeAll, describe, expect, it } from 'vitest';
import { examplePdf } from '../example-plan/example.js';
import { planPoint, ROOMS, roomArea, roomPerimeter } from '../example-plan/sheet.js';
import { planView } from '../view/content.js';
import { frameOf, gaussArea } from '../view/geometry.js';
import type { PageModel, Path, Point, Segment, Subpath } from '../view/types.js';
import { type BoundaryRule, bridgesSentence, DEFAULT_GAP_M, DEFAULT_GAP_PAPER_MM, detectRoom, NO_GEOMETRY_ROOM, ON_LINE, openingWidthText, type RoomFound, type RoomResult } from './room-detect.js';

/* ---------- invented plans at 1:50, built as vector models (metres of the building → page points) ---------- */

/** Page points per metre at 1:50 (20 mm on paper). */
const M = (72 / 25.4) * 20;
/** Metres in the building per page unit at 1:50. */
const SCALE = 1 / M;
const ORIGIN = { x: 100, y: 100 };
const P = (x: number, y: number): Point => ({ x: ORIGIN.x + x * M, y: ORIGIN.y + y * M });
const line = (a: Point, b: Point): Segment => ({ art: 'linie', von: a, bis: b });
const poly = (...pts: Point[]): Subpath => ({ start: pts[0] as Point, segmente: pts.slice(1).map((p, i) => line(pts[i] as Point, p)), geschlossen: false });
const closed = (...pts: Point[]): Subpath => ({ start: pts[0] as Point, segmente: pts.slice(1).map((p, i) => line(pts[i] as Point, p)), geschlossen: true });
const rect = (x0: number, y0: number, x1: number, y1: number): Subpath => closed(P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1));

/** Line widths in mm on paper, as page units. */
const MM = 72 / 25.4;
const CUT = 0.5 * MM;
const THIN = 0.18 * MM;

interface Stroke {
  t: Subpath;
  width?: number;
  dash?: number[] | null;
  fill?: boolean;
  stroke?: boolean;
}

function page(strokes: Stroke[], extra: Partial<PageModel> = {}): PageModel {
  const pfade: Path[] = strokes.map((s, i) => ({
    id: i + 1,
    teilpfade: [s.t],
    strich: s.stroke !== false,
    fuellung: s.fill === true,
    fuellregel: s.fill ? 'nonzero' : null,
    linienbreite: s.width ?? CUT,
    strichfarbe: null,
    fuellfarbe: null,
    strichelung: s.dash ?? null,
    rahmen: frameOf([s.t]),
    block: null,
  }));
  return { seite: 1, mediaBox: [0, 0, 1684, 1191], sichtbar: [0, 0, 1684, 1191], breite: 1684, hoehe: 1191, drehung: 0, einheitMeter: 0.0254 / 72, pfade, texte: [], unlesbareTexte: [], bilder: [], bloecke: [], nichtAusgewertet: {}, bericht: [], ...extra };
}

const cut = (t: Subpath): Stroke => ({ t });
const search = (linien: BoundaryRule = 'dick', luecke = DEFAULT_GAP_M, meterJeEinheit: number | null = SCALE) => ({ linien, luecke, meterJeEinheit });

/** The result's area in m² and perimeter in m at 1:50. */
function measured(r: RoomFound): { area: number; perimeter: number } {
  let u = 0;
  r.punkte.forEach((p, i) => {
    const q = r.punkte[(i + 1) % r.punkte.length] as Point;
    u += Math.hypot(q.x - p.x, q.y - p.y);
  });
  return { area: Math.abs(gaussArea(r.punkte)) * SCALE * SCALE, perimeter: u * SCALE };
}

function found(r: RoomResult): RoomFound {
  if (!r.ok) throw new Error(r.grund);
  return r;
}

/** A wall's two faces as loose lines (no jamb), from a to b along x or y, thickness t, with openings [from, to] cut out. */
function wallLines(dir: 'h' | 'v', at: number, from: number, to: number, t: number, openings: [number, number][] = []): Stroke[] {
  const pieces: [number, number][] = [];
  let s = from;
  for (const [o0, o1] of [...openings].sort((a, b) => a[0] - b[0])) {
    pieces.push([s, o0]);
    s = o1;
  }
  pieces.push([s, to]);
  return pieces.flatMap(([a, b]) => [at, at + t].map((c) => cut(dir === 'h' ? poly(P(a, c), P(b, c)) : poly(P(c, a), P(c, b)))));
}

/* ---------- the acceptance: rectangle, L, door gap, open room, column ---------- */

describe('Raum per Klick: erfundene Räume', () => {
  it('ein Rechteckraum: die Fläche aus den Ecken des Plans, alle Ecken gefangen', () => {
    // inner face 4,00 × 3,00, outer face 24 cm further out
    const model = page([cut(rect(0, 0, 4, 3)), cut(rect(-0.24, -0.24, 4.24, 3.24))]);
    const r = found(detectRoom(model, P(2, 1.5), search()));
    expect(measured(r).area).toBeCloseTo(12, 6);
    expect(measured(r).perimeter).toBeCloseTo(14, 6);
    expect(r.punkte).toHaveLength(4);
    expect(r.fang).toEqual(['endpunkt', 'endpunkt', 'endpunkt', 'endpunkt']);
    expect(r.bruecken).toEqual([]);
    expect(r.loecher).toEqual([]);
    expect(r.bogenAngenaehert).toBe(false);
    expect(gaussArea(r.punkte)).toBeGreaterThan(0);
  });

  it('ein L-Raum: sechs Ecken, die Fläche des L', () => {
    const inner = closed(P(0, 0), P(6, 0), P(6, 2), P(2.5, 2), P(2.5, 5), P(0, 5));
    const outer = closed(P(-0.24, -0.24), P(6.24, -0.24), P(6.24, 2.24), P(2.74, 2.24), P(2.74, 5.24), P(-0.24, 5.24));
    const r = found(detectRoom(page([cut(inner), cut(outer)]), P(1, 1), search()));
    expect(measured(r).area).toBeCloseTo(6 * 2 + 2.5 * 3, 6);
    expect(measured(r).perimeter).toBeCloseTo(22, 6);
    expect(r.punkte).toHaveLength(6);
  });

  it('ein Raum mit Türlücke: die Öffnung wird bis zur eingestellten Lücke geschlossen und genannt', () => {
    // two rooms 4 × 3 side by side; the wall between (x 4,00 … 4,115) has a door 88,5 cm from y 1,00; walls drawn as loose lines
    const strokes = [
      cut(rect(-0.24, -0.24, 8.355, 3.24)),
      cut(poly(P(0, 0), P(8.115, 0))),
      cut(poly(P(0, 3), P(8.115, 3))),
      cut(poly(P(0, 0), P(0, 3))),
      cut(poly(P(8.115, 0), P(8.115, 3))),
      ...wallLines('v', 4, 0, 3, 0.115, [[1, 1.885]]),
    ];
    const model = page(strokes);
    const r = found(detectRoom(model, P(2, 1.5), search()));
    expect(measured(r).area).toBeCloseTo(12, 5);
    expect(r.bruecken).toHaveLength(1);
    expect(r.bruecken[0]?.breite).toBeCloseTo(0.885, 6);
    expect(bridgesSentence(r.bruecken.map((b) => b.breite), false)).toBe('1 Öffnung überbrückt: 88,5 cm');
    expect(r.punkte).toHaveLength(4);
    // the same from the other room: its own face is closed
    expect(measured(found(detectRoom(model, P(6, 1.5), search()))).area).toBeCloseTo(4 * 3, 5);
    expect(r.durchOeffnung).toBeNull();
    // a gap narrower than the opening: the face reaches through the door into the next room, and says so
    const narrow = found(detectRoom(model, P(2, 1.5), search('dick', 0.8)));
    // both rooms and the wall between them: drawn without jambs, the wall is open at the door too
    expect(measured(narrow).area).toBeCloseTo(8.115 * 3, 5);
    expect(narrow.durchOeffnung).toBe(0.89);
    expect(narrow.hinweise).toEqual(['Die Fläche reicht durch eine Öffnung, die breiter ist als die eingestellte Lücke (0,80 m), vielleicht in einen Nachbarraum. Mit einer Lücke von 0,89 m wird die schmalste geschlossen.']);
    // with that gap it closes
    expect(found(detectRoom(model, P(2, 1.5), search('dick', narrow.durchOeffnung ?? 0))).bruecken).toHaveLength(1);
  });

  it('eine Öffnung zur Seite hin, breiter als die Lücke: keine Grenze, und der Grund nennt die kleinste Lücke', () => {
    // a room 4 × 3 in a building whose outer wall (24) has an opening 1,50 wide to the outside
    const strokes = [...wallLines('h', -0.24, -0.24, 4.24, 0.24, [[1, 2.5]]), ...wallLines('h', 3, -0.24, 4.24, 0.24), ...wallLines('v', -0.24, -0.24, 3.24, 0.24), ...wallLines('v', 4, -0.24, 3.24, 0.24)];
    // set to 1,20 m by the planner (the default 1,80 m would close the 1,50 m opening)
    const r = detectRoom(page(strokes), P(2, 1.5), search('dick', 1.2));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.kleinsteLuecke).toBe(1.5);
    expect(r.grund).toBe('Um den Klick schließt sich keine Grenze aus dicken Linien (ab 0,35 mm) mit Öffnungen bis 1,20 m. Die kleinste Lücke, die den Raum schließen würde: 1,50 m; eingestellt sind 1,20 m.');
    const wide = found(detectRoom(page(strokes), P(2, 1.5), search('dick', r.kleinsteLuecke ?? 0)));
    expect(measured(wide).area).toBeCloseTo(12, 5);
  });

  it('ein offener Raum: keine geschlossene Grenze, kein geratenes Polygon', () => {
    // three walls, the fourth side open
    const model = page([cut(poly(P(0, 3), P(0, 0), P(4, 0), P(4, 3))), cut(poly(P(-0.24, 3), P(-0.24, -0.24), P(4.24, -0.24), P(4.24, 3)))]);
    const r = detectRoom(model, P(2, 1.5), search());
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.kleinsteLuecke).toBeNull();
    expect(r.grund).toBe(
      'Um den Klick schließt sich keine Grenze aus dicken Linien (ab 0,35 mm) mit Öffnungen bis 1,80 m. Auch mit Öffnungen bis 3,00 m schließt sich keine Grenze: Der Klick liegt außerhalb eines Raums, oder die Grenze hat eine Lücke, die keine Öffnung in einer Wand ist (geschlossen wird nur, wo eine Linie nach der Lücke in gleicher Richtung weitergeht und die andere Seite der Wand dieselbe Lücke hat).',
    );
  });

  it('ein Raum mit Stütze: der Innenumriss ist ein vorgeschlagener Abzug, die Fläche bleibt brutto', () => {
    const model = page([cut(rect(0, 0, 5, 4)), cut(rect(-0.24, -0.24, 5.24, 4.24)), cut(rect(2, 1.5, 2.3, 1.8))]);
    const r = found(detectRoom(model, P(1, 1), search()));
    expect(measured(r).area).toBeCloseTo(20, 6);
    expect(r.loecher).toHaveLength(1);
    expect((r.loecher[0]?.flaeche ?? 0) * SCALE * SCALE).toBeCloseTo(0.09, 6);
    expect(r.loecher[0]?.punkte).toHaveLength(4);
    expect(r.loecher[0]?.fang.every((f) => f === 'endpunkt')).toBe(true);
    // a click into the column finds the column, with the question whether that is a wall
    const column = found(detectRoom(model, P(2.15, 1.65), search()));
    expect(measured(column).area).toBeCloseTo(0.09, 6);
    expect(column.hinweise[0]).toBe('Die Fläche ist im Mittel nur 15 cm breit. Liegt der Klick in einer Wand? Dann den Vorschlag verwerfen.');
  });
});

describe('Raum per Klick: Linien, Bögen, Grenzen', () => {
  it('Bögen werden als Vieleck angenähert, und das Ergebnis sagt es', () => {
    // 4 × 4, the corner (4, 4) rounded by a quarter circle r = 2 (a cubic Bézier)
    const k = 0.5522847498 * 2;
    const t: Subpath = {
      start: P(0, 0),
      segmente: [line(P(0, 0), P(4, 0)), line(P(4, 0), P(4, 2)), { art: 'kurve', von: P(4, 2), k1: P(4, 2 + k), k2: P(2 + k, 4), bis: P(2, 4) }, line(P(2, 4), P(0, 4))],
      geschlossen: true,
    };
    const r = found(detectRoom(page([cut(t)]), P(1, 1), search()));
    expect(r.bogenAngenaehert).toBe(true);
    expect(measured(r).area).toBeCloseTo(12 + Math.PI, 2);
    expect(r.punkte.length).toBeGreaterThan(8);
    // a corner on the arc's approximation is not snapped
    expect(r.fang.filter((f) => f === null).length).toBeGreaterThan(0);
  });

  it('gestrichelte Linien, dünne Linien und Text begrenzen nicht', () => {
    const room = [cut(rect(0, 0, 6, 4)), cut(rect(-0.24, -0.24, 6.24, 4.24))];
    // an axis across the room (dash-dot, heavy), a dimension line with ticks, a table (thin)
    const clutter: Stroke[] = [
      { t: poly(P(3, -1), P(3, 5)), width: CUT, dash: [8 * MM, 1.2 * MM, 0.8 * MM, 1.2 * MM] },
      { t: poly(P(-0.1, 1), P(6.1, 1)), width: 0.13 * MM },
      { t: poly(P(-0.045, 0.955), P(0.045, 1.045)), width: 0.35 * MM },
      { t: poly(P(5.955, 0.955), P(6.045, 1.045)), width: 0.35 * MM },
      { t: rect(1, 2, 2, 3), width: THIN },
    ];
    const r = found(detectRoom(page([...room, ...clutter]), P(4.5, 2.5), search()));
    expect(measured(r).area).toBeCloseTo(24, 6);
    expect(r.loecher).toEqual([]);
    // „alle Linien“: the dimension line divides the room and the table is a hole (the planner's choice, said in the guide)
    const all = found(detectRoom(page([...room, ...clutter]), P(4.5, 2.5), search('alle')));
    expect(measured(all).area).toBeCloseTo(6 * 3, 6);
    expect(all.loecher).toHaveLength(1);
  });

  it('eine Fläche ohne Strich begrenzt nur unter „alle Linien“', () => {
    const room = [cut(rect(0, 0, 6, 4)), cut(rect(-0.24, -0.24, 6.24, 4.24))];
    const dot: Stroke = { t: rect(2, 2, 2.05, 2.05), fill: true, stroke: false };
    expect(found(detectRoom(page([...room, dot]), P(4, 1), search())).loecher).toEqual([]);
    expect(found(detectRoom(page([...room, dot]), P(4, 1), search('alle'))).loecher).toHaveLength(1);
  });

  it('ein Scan hat keine Vektorgeometrie: das Werkzeug sagt es', () => {
    const scan = page([], {
      bilder: [{ id: 1, name: 'Im1', ecken: [P(0, 0), P(10, 0), P(10, 10), P(0, 10)], rahmen: { minX: 0, minY: 0, maxX: 1000, maxY: 1000 }, breitePx: 1000, hoehePx: 1000, hinweis: 'Rasterbild, nicht messbar', block: null }],
    });
    expect(detectRoom(scan, P(2, 2), search())).toEqual({ ok: false, grund: NO_GEOMETRY_ROOM, kleinsteLuecke: null });
  });

  it('ein Klick auf eine Linie ist kein Klick in einen Raum', () => {
    const model = page([cut(rect(0, 0, 4, 3)), cut(rect(-0.24, -0.24, 4.24, 3.24))]);
    expect(detectRoom(model, P(4, 1.5), search())).toEqual({ ok: false, grund: ON_LINE, kleinsteLuecke: null });
  });

  it('nur dünne Linien: der Grund nennt die Auswahl', () => {
    const r = detectRoom(page([{ t: rect(0, 0, 4, 3), width: THIN }]), P(2, 1.5), search());
    expect(r).toEqual({ ok: false, grund: 'Auf der Seite gibt es keine durchgezogene Linie, die als Grenze zählt (dicke Linien (ab 0,35 mm)). Eine andere Auswahl der Linien versuchen.', kleinsteLuecke: null });
    expect(found(detectRoom(page([{ t: rect(0, 0, 4, 3), width: THIN }]), P(2, 1.5), search('alle'))).punkte).toHaveLength(4);
  });

  it('ein Klick in eine Wand um Räume wird abgelehnt', () => {
    // a building outline and, not touching it, one room's outline inside: the face between is a wall around the room
    const model = page([cut(rect(-0.3, -0.3, 6.3, 4.3)), cut(rect(0, 0, 6, 4))]);
    const r = detectRoom(model, P(-0.15, 2), search());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.grund).toBe('Der Klick liegt in einer Wand: Die gefundene Grenze umschließt einen Raum, der in ihr ausgespart wäre. In den Raum klicken.');
  });

  it('ohne Maßstab gilt die Lücke in mm auf dem Papier', () => {
    const strokes = [cut(poly(P(0, 0), P(8.115, 0))), cut(poly(P(0, 3), P(8.115, 3))), cut(poly(P(0, 0), P(0, 3))), cut(poly(P(8.115, 0), P(8.115, 3))), ...wallLines('v', 4, 0, 3, 0.115, [[1, 1.885]])];
    const model = page(strokes);
    // 88,5 cm at 1:50 are 17,7 mm on paper
    const r = found(detectRoom(model, P(2, 1.5), search('dick', 24, null)));
    expect(r.bruecken[0]?.breite).toBeCloseTo(17.7, 6);
    expect(openingWidthText(r.bruecken[0]?.breite ?? 0, true)).toBe('17,7 mm auf dem Papier');
    const narrow = found(detectRoom(model, P(2, 1.5), search('dick', 10, null)));
    expect(narrow.durchOeffnung).toBe(17.7);
    expect(narrow.hinweise[0]).toBe('Die Fläche reicht durch eine Öffnung, die breiter ist als die eingestellte Lücke (10 mm auf dem Papier), vielleicht in einen Nachbarraum. Mit einer Lücke von 17,7 mm auf dem Papier wird die schmalste geschlossen.');
  });

  it('zwei Türleibungen auf einer Linie quer durch einen Flur sind keine Öffnung', () => {
    // a corridor 2,00 wide between two walls (24, union outlines with jambs); one door in each wall, their right jambs on one line
    const pieces: Stroke[] = [
      // south wall: faces y = -0,24 and 0, door 3,00 … 3,885
      cut(poly(P(0, 0), P(3, 0))),
      cut(poly(P(3.885, 0), P(10, 0))),
      cut(poly(P(0, -0.24), P(3, -0.24))),
      cut(poly(P(3.885, -0.24), P(10, -0.24))),
      cut(poly(P(3, -0.24), P(3, 0))),
      cut(poly(P(3.885, -0.24), P(3.885, 0))),
      // north wall: faces y = 2 and 2,24, door 3,25 … 3,885 (its right jamb on the south door's)
      cut(poly(P(0, 2), P(3.25, 2))),
      cut(poly(P(3.885, 2), P(10, 2))),
      cut(poly(P(0, 2.24), P(3.25, 2.24))),
      cut(poly(P(3.885, 2.24), P(10, 2.24))),
      cut(poly(P(3.25, 2), P(3.25, 2.24))),
      cut(poly(P(3.885, 2), P(3.885, 2.24))),
      // the corridor's ends
      cut(poly(P(0, -0.24), P(0, 2.24))),
      cut(poly(P(10, -0.24), P(10, 2.24))),
    ];
    const r = found(detectRoom(page(pieces), P(6, 1), search('dick', 2.5)));
    expect(measured(r).area).toBeCloseTo(10 * 2, 5);
    // the two doors are closed along the corridor's faces; the jambs' line across it is not
    expect(r.bruecken.map((b) => Math.round(b.breite * 1000)).sort((a, b) => a - b)).toEqual([635, 885]);
  });
});

/* ---------- the example sheet: every room against its stamp ---------- */

describe('Raum per Klick auf dem Beispielplan', () => {
  let sheet: PageModel;
  beforeAll(async () => {
    const r = await planView(examplePdf(), 1);
    if (!r.ok) throw new Error(r.fehler);
    sheet = r.ergebnis;
  });
  /** A click into a room: under its stamp's first line (text never bounds; the click is clear of its lines). */
  const into = (nr: string): Point => {
    const room = ROOMS.find((x) => x.nr === nr);
    if (!room) throw new Error(nr);
    return planPoint(room.stamp[0], room.stamp[1] - 0.3);
  };
  const mPerUnit = (0.0254 / 72) * 50;
  const row = (r: RoomResult, nr: string) => {
    const room = ROOMS.find((x) => x.nr === nr);
    if (!room || !r.ok) return null;
    let u = 0;
    r.punkte.forEach((p, i) => {
      const q = r.punkte[(i + 1) % r.punkte.length] as Point;
      u += Math.hypot(q.x - p.x, q.y - p.y);
    });
    return { area: r.flaeche * mPerUnit * mPerUnit, stampArea: roomArea(room), perimeter: u * mPerUnit, stampPerimeter: roomPerimeter(room) };
  };

  it('mit der Vorgabe 1,80 m: alle sieben Räume beim ersten Klick, Fläche und Umfang wie im Stempel; 0.04 mit der Stütze als Abzug', () => {
    expect(DEFAULT_GAP_M).toBe(1.8);
    expect(DEFAULT_GAP_PAPER_MM).toBe(36);
    const lines: string[] = [];
    for (const room of ROOMS) {
      const start = performance.now();
      const r = detectRoom(sheet, into(room.nr), search('dick', DEFAULT_GAP_M, mPerUnit));
      const ms = performance.now() - start;
      const x = row(r, room.nr);
      expect(x, room.nr).not.toBeNull();
      if (!x || !r.ok) continue;
      expect(Math.abs(x.area - x.stampArea), room.nr).toBeLessThan(0.0005);
      expect(Math.abs(x.perimeter - x.stampPerimeter), room.nr).toBeLessThan(0.0005);
      lines.push(`${room.nr}: ${x.area.toFixed(3)} m² (Stempel ${x.stampArea.toFixed(3)}), U ${x.perimeter.toFixed(3)} m (Stempel ${x.stampPerimeter.toFixed(3)}), ${r.punkte.length} Ecken, ${bridgesSentence(r.bruecken.map((b) => b.breite), false)}, ${r.loecher.length} Innenumriss, ${ms.toFixed(1)} ms`);
    }
    console.info(`Raum per Klick, Beispielplan, dicke Linien, Lücke 1,80 m:\n${lines.join('\n')}`);
    const group = found(detectRoom(sheet, into('0.04'), search('dick', 1.8, mPerUnit)));
    // the shaft in the corner is part of the boundary (the polygon goes round it), the column is a hole
    expect(group.punkte).toHaveLength(6);
    expect(group.loecher).toHaveLength(1);
    expect((group.loecher[0]?.flaeche ?? 0) * mPerUnit * mPerUnit).toBeCloseTo(0.09, 4);
    expect(group.bruecken.map((b) => openingWidthText(b.breite, false))).toEqual(['88,5 cm', '88,5 cm', '1,76 m', '1,76 m', '1,76 m']);
    const flur = found(detectRoom(sheet, into('0.02'), search('dick', 1.8, mPerUnit)));
    expect(bridgesSentence(flur.bruecken.map((b) => b.breite), false)).toBe('5 Öffnungen überbrückt: 1,01 m, 88,5 cm, 1,01 m, 88,5 cm und 88,5 cm');
  });

  it('mit 1,20 m eingestellt: vier Räume; Büro, Gruppenraum und Küche nennen die kleinste Lücke (ihre Fenster)', () => {
    const at = (nr: string) => detectRoom(sheet, into(nr), search('dick', 1.2, mPerUnit));
    for (const nr of ['0.01', '0.02', '0.06', '0.07']) {
      const x = row(at(nr), nr);
      expect(x, nr).not.toBeNull();
      if (x) expect(Math.abs(x.area - x.stampArea), nr).toBeLessThan(0.0005);
    }
    const smallest = Object.fromEntries(['0.03', '0.04', '0.05'].map((nr) => [nr, (at(nr) as { kleinsteLuecke: number | null }).kleinsteLuecke]));
    expect(smallest).toEqual({ '0.03': 1.76, '0.04': 1.76, '0.05': 1.51 });
    const office = at('0.03');
    expect(office.ok).toBe(false);
    if (!office.ok) {
      expect(office.grund).toBe(
        'Um den Klick schließt sich keine Grenze aus dicken Linien (ab 0,35 mm) mit Öffnungen bis 1,20 m: Die nächste geschlossene Grenze umschließt mehr als die Hälfte des Blatts, das ist der Blattrand, kein Raum. Die kleinste Lücke, die den Raum schließen würde: 1,76 m; eingestellt sind 1,20 m.',
      );
    }
  });

  it('größere Lücken teilen keinen Raum: bis 3,00 m bleiben alle sieben, wie sie sind', () => {
    for (const room of ROOMS) {
      const x = row(detectRoom(sheet, into(room.nr), search('dick', 3, mPerUnit)), room.nr);
      expect(x, room.nr).not.toBeNull();
      if (x) expect(Math.abs(x.area - x.stampArea), room.nr).toBeLessThan(0.0005);
    }
  });

  it('ein Klick in eine Wand, auf eine Linie, außerhalb des Gebäudes', () => {
    const wall = found(detectRoom(sheet, planPoint(3.37, 2.0), search('dick', 1.8, mPerUnit)));
    expect(wall.hinweise[0]).toMatch(/^Die Fläche ist im Mittel nur 2\d,\d cm breit\. Liegt der Klick in einer Wand\?/);
    expect(detectRoom(sheet, planPoint(3.25, 2.0), search('dick', 1.8, mPerUnit))).toEqual({ ok: false, grund: ON_LINE, kleinsteLuecke: null });
    const outside = detectRoom(sheet, planPoint(-2, -2), search('dick', 1.8, mPerUnit));
    expect(outside.ok).toBe(false);
    if (!outside.ok) expect(outside.kleinsteLuecke).toBeNull();
  });

  it('„mittlere und dicke Linien“ und „alle Linien“ finden kleinere Flächen (Türblätter, Möbel, Maßlinien begrenzen dann mit)', () => {
    const flur = (rule: BoundaryRule) => row(detectRoom(sheet, into('0.02'), search(rule, 1.8, mPerUnit)), '0.02');
    expect(flur('mittel')?.area).toBeLessThan(20.29);
    expect(flur('alle')?.area).toBeLessThan(flur('mittel')?.area ?? 0);
  });
});

/* ---------- how long ---------- */

describe('Raum per Klick: Dauer', () => {
  /** A plan of 8 × 6 rooms of 4 × 4 m, walls 24 as loose double lines with a door 88,5 in each, hatched (thin) and furnished (thin), with `total` segments in all. */
  function busyPlan(total: number, heavyClutter = false): PageModel {
    const strokes: Stroke[] = [];
    const nx = 8;
    const ny = 6;
    for (let i = 0; i <= nx; i += 1) {
      const x = i * 4.24 - 0.24;
      const doors: [number, number][] = [];
      for (let j = 0; j < ny; j += 1) if (i > 0 && i < nx) doors.push([j * 4.24 + 1, j * 4.24 + 1.885]);
      strokes.push(...wallLines('v', x, -0.24, ny * 4.24, 0.24, doors));
    }
    for (let j = 0; j <= ny; j += 1) {
      const y = j * 4.24 - 0.24;
      const doors: [number, number][] = [];
      for (let i = 0; i < nx; i += 1) if (j > 0 && j < ny) doors.push([i * 4.24 + 2, i * 4.24 + 2.885]);
      strokes.push(...wallLines('h', y, -0.24, nx * 4.24, 0.24, doors));
    }
    let seed = 11;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    while (strokes.length < total) {
      const a = P(rnd() * nx * 4.24, rnd() * ny * 4.24);
      const l = (0.2 + rnd()) * M;
      const r = rnd() * Math.PI;
      strokes.push({ t: poly(a, { x: a.x + Math.cos(r) * l, y: a.y + Math.sin(r) * l }), width: heavyClutter ? CUT : THIN });
    }
    return page(strokes);
  }

  it('eine erfundene Seite mit 20 000 Segmenten', () => {
    const model = busyPlan(20000);
    const click = P(4.24 * 3 + 1.2, 4.24 * 2 + 3.1);
    let start = performance.now();
    const r = found(detectRoom(model, click, search()));
    const thick = performance.now() - start;
    expect(measured(r).area).toBeCloseTo(16, 4);
    expect(r.bruecken).toHaveLength(4);
    start = performance.now();
    const all = detectRoom(model, click, search('alle'));
    const every = performance.now() - start;
    start = performance.now();
    const open = detectRoom(busyPlan(20000, true), click, search());
    const dense = performance.now() - start;
    console.info(`Raum per Klick, 20 000 Segmente: dicke Linien ${Math.round(thick)} ms, alle Linien ${Math.round(every)} ms (${all.ok ? `${all.punkte.length} Ecken` : 'keine Grenze'}), 20 000 dicke Linien wirr ${Math.round(dense)} ms (${open.ok ? `${open.punkte.length} Ecken` : open.grund.slice(0, 60)})`);
    expect(thick).toBeLessThan(5000);
    expect(every).toBeLessThan(20000);
    expect(dense).toBeLessThan(20000);
  });
});
