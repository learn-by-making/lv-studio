import { gaussArea } from '../view/geometry.js';
import type { Point } from '../view/types.js';
import { type Box, hatchLines, onePagePdf, Pen, PT_PER_MM, rounded, SUP_SIZE, type TextOptions, textWidthPt, zigzag } from './pdf-writer.js';

/**
 * The example plan of the PDF tool: one sheet A2 landscape (594 × 420 mm) of an invented building, „Familienzentrum
 * Am Kiesweg“, Grundriss Erdgeschoss in Leistungsphase 5 at 1:50, with Detail A (the threshold of the main entrance)
 * at 1:20 in its own frame, a title block with an index table, a legend, a north arrow and a scale bar.
 *
 * Every number written on the sheet is computed from the coordinates it is drawn with: the dimension chains from the
 * wall and opening coordinates (they add up to the overall dimension), the room stamps' areas and perimeters from
 * the clear room polygons (`ROOMS`). Walls are drawn as the outline of their union with the openings cut out, so a
 * room's corner is a corner of the drawn line, where the PDF tool snaps. Building coordinates are metres (x east,
 * y north, origin at the outer face of the masonry at the south-west corner); Rohbaumaße throughout.
 * Everything is invented: building, client, office, people, numbers.
 */

const MM = PT_PER_MM;
/** A point of the sheet, in millimetres from its lower left corner. */
export const sheetPoint = (x: number, y: number): Point => ({ x: rounded(x * MM), y: rounded(y * MM) });

/** The sheet in millimetres. */
export const SHEET = { width: 594, height: 420 } as const;
/** Where the plan's origin (outer face of the masonry, south-west) lies on the sheet, mm; 1:50 = 20 mm per metre. */
const PLAN = { x: 84, y: 112, mmPerM: 20 } as const;
/** Where the detail's origin (OKFF at the inner face of the outer wall) lies on the sheet, mm; 1:20 = 50 mm per metre. */
const DETAIL = { x: 457, y: 326, mmPerM: 50 } as const;
/** The frame of Detail A on the sheet, mm: the region with its own scale. */
export const DETAIL_FRAME_MM = { x0: 404, y0: 268, x1: 584, y1: 406 } as const;
/** The title block, the legend and the drawing frame on the sheet, mm. */
const TITLE = { x0: 404, y0: 10, x1: 584, y1: 138 } as const;
const LEGEND = { x0: 404, y0: 142, x1: 584, y1: 264 } as const;
const FRAME = { x0: 20, y0: 10, x1: 584, y1: 410 } as const;

/** A point of the plan (metres) on the page. */
export const planPoint = (x: number, y: number): Point => sheetPoint(PLAN.x + x * PLAN.mmPerM, PLAN.y + y * PLAN.mmPerM);
/** A point of Detail A (metres) on the page. */
export const detailPoint = (x: number, y: number): Point => sheetPoint(DETAIL.x + x * DETAIL.mmPerM, DETAIL.y + y * DETAIL.mmPerM);
/** Plan metres to sheet millimetres. */
const px = (x: number): number => PLAN.x + x * PLAN.mmPerM;
const py = (y: number): number => PLAN.y + y * PLAN.mmPerM;

/** x0, y0, x1, y1 in metres. */
export type Rect = readonly [number, number, number, number];

/* ---------- the building (metres, Rohbau) ---------- */

/** Masonry: outer walls 24, bearing walls 24, non-bearing walls 11,5. */
const MASONRY: Rect[] = [
  [0, 0, 12.24, 0.24],
  [0, 9.5, 12.24, 9.74],
  [0, 0.24, 0.24, 9.5],
  [12, 0.24, 12.24, 9.5],
  [0.24, 5.25, 12, 5.49], // axis B
  [3.25, 0.24, 3.49, 5.25], // axis 2
  [3.49, 2.75, 12, 2.865],
  [5.5, 0.24, 5.615, 2.75],
  [9.375, 0.24, 9.49, 2.75],
  [7.375, 5.49, 7.49, 9.5],
];
/** The shaft's enclosure, drywall 12,5. */
const DRYWALL: Rect[] = [
  [6.635, 8.76, 6.76, 9.5],
  [6.76, 8.76, 7.375, 8.885],
];
/** The reinforced concrete column 30/30 on axis 2 in the Gruppenraum. */
export const COLUMN: Rect = [3.22, 7.345, 3.52, 7.645];
/** The shaft: the outer faces of its enclosure (what the area of 0.04 does not include). */
export const SHAFT: Rect = [6.635, 8.76, 7.375, 9.5];
/** External thermal insulation 16 (14,5 insulation, 1,5 render). */
const WDVS = 0.16;
const RENDER = 0.015;
const INSULATION: Rect[] = [
  [-WDVS, -WDVS, 12.24 + WDVS, 0],
  [-WDVS, 9.74, 12.24 + WDVS, 9.74 + WDVS],
  [-WDVS, 0, 0, 9.74],
  [12.24, 0, 12.24 + WDVS, 9.74],
];

export interface Room {
  nr: string;
  name: string;
  /** The clear polygon (Rohbau), counter-clockwise. */
  polygon: [number, number][];
  floor: string;
  /** Where the stamp's first line is centred, metres. */
  stamp: [number, number];
}

const box = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

/** The rooms, numbered clockwise from the entrance. RH = 2,75 m everywhere. */
export const ROOMS: Room[] = [
  { nr: '0.01', name: 'Windfang', polygon: box(3.49, 0.24, 5.5, 2.75), floor: 'Sauberlaufmatte', stamp: [4.495, 2.3] },
  { nr: '0.02', name: 'Flur', polygon: box(3.49, 2.865, 12, 5.25), floor: 'Linoleum', stamp: [8.6, 3.85] },
  { nr: '0.03', name: 'Büro', polygon: box(0.24, 0.24, 3.25, 5.25), floor: 'Linoleum', stamp: [1.745, 2.9] },
  {
    nr: '0.04',
    name: 'Gruppenraum',
    polygon: [
      [0.24, 5.49],
      [7.375, 5.49],
      [7.375, 8.76],
      [6.635, 8.76],
      [6.635, 9.5],
      [0.24, 9.5],
    ],
    floor: 'Linoleum',
    stamp: [5.95, 7.1],
  },
  { nr: '0.05', name: 'Küche', polygon: box(7.49, 5.49, 12, 9.5), floor: 'Fliesen', stamp: [9.75, 7.55] },
  { nr: '0.06', name: 'WC', polygon: box(9.49, 0.24, 12, 2.75), floor: 'Fliesen', stamp: [10.7, 1.95] },
  { nr: '0.07', name: 'Abstellraum', polygon: box(5.615, 0.24, 9.375, 2.75), floor: 'Linoleum', stamp: [8.15, 2.0] },
];
export const ROOM_HEIGHT = 2.75;

/** A room's clear area and perimeter in m² and m, from its polygon. */
export function roomArea(r: Room): number {
  return Math.abs(gaussArea(r.polygon.map(([x, y]) => ({ x, y }))));
}
export function roomPerimeter(r: Room): number {
  return r.polygon.reduce((s, [x, y], i) => {
    const [nx, ny] = r.polygon[(i + 1) % r.polygon.length] as [number, number];
    return s + Math.hypot(nx - x, ny - y);
  }, 0);
}

/** A number in metres with two decimals and a decimal comma (12,34). */
export const metres = (n: number): string => (Math.round(n * 100 + 1e-9) / 100).toFixed(2).replace('.', ',');

/** The two lines of a stamp that carry numbers: what the plan prints. */
export const stampArea = (r: Room): string => `A = ${metres(roomArea(r))} m²`;
export const stampPerimeter = (r: Room): string => `U = ${metres(roomPerimeter(r))} m`;

interface Door {
  tag: string;
  /** The wall runs along x (`h`) or y (`v`). */
  wall: 'h' | 'v';
  /** The opening along the wall, metres. */
  from: number;
  to: number;
  /** The wall's two faces across, metres (low, high). */
  faces: [number, number];
  /** Hinge at `from` or `to`; the leaf opens towards the low (−1) or high (+1) face's side. */
  hinge: 'from' | 'to';
  opens: -1 | 1;
  height: number;
  /** A change of floor covering in the opening. */
  threshold?: boolean;
  /** Where the tag stands, metres. */
  tagAt: [number, number];
}

/** The doors, numbered clockwise from the entrance; Rohbau openings 88,5 × 213,5, the WC 101, the entrance 113,5 × 226. */
export const DOORS: Door[] = [
  { tag: 'T 0.01', wall: 'h', from: 3.99, to: 5.125, faces: [-WDVS, 0.24], hinge: 'to', opens: 1, height: 2.26, threshold: true, tagAt: [3.8, 0.95] },
  { tag: 'T 0.02', wall: 'h', from: 3.99, to: 5.0, faces: [2.75, 2.865], hinge: 'from', opens: 1, height: 2.135, threshold: true, tagAt: [5.3, 3.3] },
  { tag: 'T 0.03', wall: 'v', from: 4.24, to: 5.125, faces: [3.25, 3.49], hinge: 'to', opens: -1, height: 2.135, tagAt: [2.75, 3.95] },
  { tag: 'T 0.04', wall: 'h', from: 4.115, to: 5.0, faces: [5.25, 5.49], hinge: 'from', opens: 1, height: 2.135, tagAt: [5.6, 5.0] },
  { tag: 'T 0.05', wall: 'v', from: 5.865, to: 6.75, faces: [7.375, 7.49], hinge: 'from', opens: 1, height: 2.135, threshold: true, tagAt: [8.0, 7.15] },
  { tag: 'T 0.06', wall: 'h', from: 10.49, to: 11.5, faces: [2.75, 2.865], hinge: 'to', opens: 1, height: 2.135, threshold: true, tagAt: [10.0, 3.3] },
  { tag: 'T 0.07', wall: 'h', from: 6.24, to: 7.125, faces: [2.75, 2.865], hinge: 'from', opens: -1, height: 2.135, tagAt: [7.55, 3.25] },
];

interface Window {
  tag: string;
  wall: 'S' | 'N' | 'W' | 'E';
  from: number;
  to: number;
  height: number;
  sill: number;
  /** Where tag and sill height stand, metres (inside the room). */
  labelAt: [number, number];
}

/** The windows, numbered clockwise from the entrance. */
export const WINDOWS: Window[] = [
  { tag: 'F 0.01', wall: 'S', from: 0.865, to: 2.625, height: 1.36, sill: 0.9, labelAt: [1.745, 0.75] },
  { tag: 'F 0.02', wall: 'W', from: 6.615, to: 8.375, height: 1.36, sill: 0.9, labelAt: [0.8, 8.1] },
  { tag: 'F 0.03', wall: 'N', from: 1.24, to: 3.0, height: 1.36, sill: 0.9, labelAt: [2.12, 9.05] },
  { tag: 'F 0.04', wall: 'N', from: 4.24, to: 6.0, height: 1.36, sill: 0.9, labelAt: [5.12, 9.05] },
  { tag: 'F 0.05', wall: 'N', from: 8.74, to: 10.25, height: 1.16, sill: 1.1, labelAt: [9.5, 8.5] },
  { tag: 'F 0.06', wall: 'E', from: 6.865, to: 8.125, height: 1.16, sill: 1.1, labelAt: [10.9, 7.5] },
  { tag: 'F 0.07', wall: 'E', from: 1.115, to: 1.875, height: 0.76, sill: 1.5, labelAt: [11.6, 1.5] },
  { tag: 'F 0.08', wall: 'S', from: 6.865, to: 7.875, height: 0.76, sill: 1.5, labelAt: [7.37, 0.72] },
];

/** The opening of a window through masonry and insulation. */
function windowOpening(w: Window): Rect {
  if (w.wall === 'S') return [w.from, -WDVS, w.to, 0.24];
  if (w.wall === 'N') return [w.from, 9.5, w.to, 9.74 + WDVS];
  if (w.wall === 'W') return [-WDVS, w.from, 0.24, w.to];
  return [12, w.from, 12.24 + WDVS, w.to];
}
function doorOpening(d: Door): Rect {
  return d.wall === 'h' ? [d.from, d.faces[0], d.to, d.faces[1]] : [d.faces[0], d.from, d.faces[1], d.to];
}
const OPENINGS: Rect[] = [...DOORS.map(doorOpening), ...WINDOWS.map(windowOpening)];

/** The stair in the Flur: 18 risers 17,2 / treads 28,0, rising east along axis B. */
export const STAIR = { x0: 6.74, y0: 4.115, y1: 5.25, risers: 18, riser: 0.172, tread: 0.28 } as const;
/** The round table in the Gruppenraum, Ø 1,20. */
export const TABLE = { x: 1.6, y: 6.35, r: 0.6 } as const;
/** The Sauberlaufmatte in Detail A: from 0,10 to 1,60 behind the inner face of the outer wall, top at ±0,00. */
export const MAT = { x0: 0.1, x1: 1.6, depth: 0.022 } as const;
/** The box channel outside the entrance in Detail A. */
export const CHANNEL = { x0: -0.6, x1: -0.4, top: -0.02, bottom: -0.17 } as const;

/* ---------- union outlines and hatching of rectangle sets ---------- */

const KEY = (n: number) => Math.round(n * 1e6);

/** The cells of a set of rectangles minus others, on the grid of all their edges. */
function cellsOf(include: readonly Rect[], exclude: readonly Rect[]) {
  const xs = [...new Map([...include, ...exclude].flatMap((r) => [r[0], r[2]]).map((v) => [KEY(v), v])).values()].sort((a, b) => a - b);
  const ys = [...new Map([...include, ...exclude].flatMap((r) => [r[1], r[3]]).map((v) => [KEY(v), v])).values()].sort((a, b) => a - b);
  const within = (r: Rect, x: number, y: number) => x > r[0] && x < r[2] && y > r[1] && y < r[3];
  const inside: boolean[][] = xs.slice(0, -1).map((x, i) =>
    ys.slice(0, -1).map((y, j) => {
      const cx = (x + (xs[i + 1] as number)) / 2;
      const cy = (y + (ys[j + 1] as number)) / 2;
      return include.some((r) => within(r, cx, cy)) && !exclude.some((r) => within(r, cx, cy));
    }),
  );
  const at = (i: number, j: number) => inside[i]?.[j] ?? false;
  return { xs, ys, at };
}

/** The outline of the cells: maximal straight pieces of their boundary, metres. */
export function unionOutline(include: readonly Rect[], exclude: readonly Rect[] = []): [[number, number], [number, number]][] {
  const { xs, ys, at } = cellsOf(include, exclude);
  const out: [[number, number], [number, number]][] = [];
  // vertical pieces: on line xs[i], between rows; a piece continues while the same side is inside
  for (let i = 0; i < xs.length; i += 1) {
    let start: number | null = null;
    let side = 0;
    for (let j = 0; j <= ys.length - 1; j += 1) {
      const s = j < ys.length - 1 ? Number(at(i, j)) - Number(at(i - 1, j)) : 0;
      if (s !== side) {
        if (side !== 0 && start !== null) out.push([[xs[i] as number, ys[start] as number], [xs[i] as number, ys[j] as number]]);
        start = s !== 0 ? j : null;
        side = s;
      }
    }
  }
  for (let j = 0; j < ys.length; j += 1) {
    let start: number | null = null;
    let side = 0;
    for (let i = 0; i <= xs.length - 1; i += 1) {
      const s = i < xs.length - 1 ? Number(at(i, j)) - Number(at(i, j - 1)) : 0;
      if (s !== side) {
        if (side !== 0 && start !== null) out.push([[xs[start] as number, ys[j] as number], [xs[i] as number, ys[j] as number]]);
        start = s !== 0 ? i : null;
        side = s;
      }
    }
  }
  return out;
}

/** The cells as few rectangles: runs along each row, merged with equal runs of the rows above. */
export function unionRects(include: readonly Rect[], exclude: readonly Rect[] = []): Rect[] {
  const { xs, ys, at } = cellsOf(include, exclude);
  const open = new Map<string, Rect>();
  const done: Rect[] = [];
  for (let j = 0; j < ys.length - 1; j += 1) {
    const runs: [number, number][] = [];
    for (let i = 0; i < xs.length - 1; i += 1) {
      if (!at(i, j)) continue;
      const last = runs[runs.length - 1];
      if (last && last[1] === i) last[1] = i + 1;
      else runs.push([i, i + 1]);
    }
    const keys = new Set(runs.map(([a, b]) => `${a}|${b}`));
    for (const [k, r] of open) {
      if (!keys.has(k)) {
        done.push(r);
        open.delete(k);
      }
    }
    for (const [a, b] of runs) {
      const k = `${a}|${b}`;
      const r = open.get(k);
      open.set(k, r ? [r[0], r[1], r[2], ys[j + 1] as number] : [xs[a] as number, ys[j] as number, xs[b] as number, ys[j + 1] as number]);
    }
  }
  return [...done, ...open.values()];
}

/* ---------- the pen's conventions: widths and dashes in mm on paper ---------- */

const W = { cut: 0.5, drywall: 0.35, visible: 0.25, thin: 0.18, fine: 0.13, tick: 0.35 } as const;
const DASHED = [2, 1].map((n) => n * MM);
const DASH_DOT = [8, 1.2, 0.8, 1.2].map((n) => n * MM);
const DOTTED = [0.4, 0.8].map((n) => n * MM);
/** Text sizes (font size, mm): dimension figures, stamp lines, room names. */
const SIZE = { dim: 3.2, small: 2.6, text: 3.2, name: 4.4, title: 6.4 } as const;

class Sheet {
  readonly pen = new Pen();

  width(mm: number): this {
    this.pen.lineWidth(rounded(mm * MM));
    return this;
  }
  dash(pattern: readonly number[] | null): this {
    this.pen.dash(pattern);
    return this;
  }
  /** A line between two sheet points (mm). */
  line(x0: number, y0: number, x1: number, y1: number): this {
    this.pen.segment(sheetPoint(x0, y0), sheetPoint(x1, y1));
    return this;
  }
  /** A line between two plan points (m). */
  pline(a: [number, number], b: [number, number]): this {
    this.pen.segment(planPoint(...a), planPoint(...b));
    return this;
  }
  rect(x0: number, y0: number, x1: number, y1: number, paint: 'stroke' | 'fill' | 'both' = 'stroke'): this {
    this.pen.polygon([sheetPoint(x0, y0), sheetPoint(x1, y0), sheetPoint(x1, y1), sheetPoint(x0, y1)], paint);
    return this;
  }
  /** Text at a sheet point (mm); size in mm. */
  text(x: number, y: number, s: string, size: number, options: TextOptions = {}): number {
    return this.pen.text(rounded(x * MM), rounded(y * MM), s, rounded(size * MM), options) / MM;
  }
}

/** Width of a text in mm at a size in mm. */
const tw = (s: string, size: number, bold = false) => textWidthPt(s, size * MM, bold ? 'F2' : 'F1') / MM;

/** A dimension figure: metres with a comma from 1 m, centimetres below, the half centimetre raised (88⁵, 1,13⁵). */
export function dimensionFigure(m: number): { text: string; sup?: string } {
  const half = Math.round(m * 200);
  const cm = Math.floor(half / 2);
  const five = half % 2 === 1;
  const text = cm < 100 ? String(cm) : `${Math.floor(cm / 100)},${String(cm % 100).padStart(2, '0')}`;
  return five ? { text, sup: '5' } : { text };
}
const figureWidth = (m: number, size: number) => {
  const f = dimensionFigure(m);
  return tw(f.text, size) + (f.sup ? tw(f.sup, size * SUP_SIZE) : 0);
};

/** The figures of a chain as the plan writes them, for the test: per chain, its segments in metres. */
export const CHAINS: { name: string; segments: number[] }[] = [];

interface ChainSpec {
  name: string;
  /** Along x (`h`, the line is horizontal) or along y (`v`). */
  dir: 'h' | 'v';
  /** The dimension line's position across, sheet mm. */
  at: number;
  /** The positions along, metres of the plan or of the detail (with `scale`). */
  positions: number[];
  /** Extension lines start here across (sheet mm); `null`: none (an inner chain from face to face). */
  from: number | null;
  /** Figures under the line for some segments (opening heights), by segment index. */
  below?: Record<number, number>;
  /** mm per metre and origin along (sheet mm) — the plan's by default. */
  scale?: { mmPerM: number; origin: number };
}

/** A dimension chain: line, extension lines, 45° ticks, figures above the line (left of a vertical one, reading up). */
function chain(s: Sheet, c: ChainSpec): void {
  const scale = c.scale ?? { mmPerM: PLAN.mmPerM, origin: c.dir === 'h' ? PLAN.x : PLAN.y };
  const along = (m: number) => scale.origin + m * scale.mmPerM;
  const pos = c.positions.map(along);
  const segs = c.positions.slice(1).map((p, i) => p - (c.positions[i] as number));
  CHAINS.push({ name: c.name, segments: segs.map((v) => Math.round(v * 2000) / 2000) });
  const P = (a: number, b: number): [number, number] => (c.dir === 'h' ? [a, b] : [b, a]);
  const first = pos[0] as number;
  const last = pos[pos.length - 1] as number;
  // the line, a little past the outer ticks
  s.width(W.fine).dash(null);
  s.line(...P(first - 2, c.at), ...P(last + 2, c.at));
  // extension lines
  if (c.from !== null) {
    const dirAcross = Math.sign(c.at - c.from);
    for (const p of pos) s.line(...P(p, c.from + dirAcross * 1.2), ...P(p, c.at + dirAcross * 1.8));
  }
  // ticks: 45°, rising to the right in the sheet
  s.width(W.tick);
  for (const p of pos) {
    const [x, y] = P(p, c.at);
    s.line(x - 0.9, y - 0.9, x + 0.9, y + 0.9);
  }
  // figures: above (or left of a vertical line); too long for the segment: beside it where there is room
  const gap = 0.7;
  const taken: [number, number][] = [];
  const free = (a: number, b: number) => taken.every(([u, v]) => b <= u - 0.6 || a >= v + 0.6);
  const place: { seg: number; start: number }[] = [];
  const narrow: number[] = [];
  segs.forEach((v, i) => {
    const w = figureWidth(v, SIZE.dim);
    const a = pos[i] as number;
    const b = pos[i + 1] as number;
    if (w <= b - a - 1.2) {
      const start = (a + b) / 2 - w / 2;
      place.push({ seg: i, start });
      taken.push([start, start + w]);
    } else narrow.push(i);
  });
  for (const i of narrow) {
    const w = figureWidth(segs[i] as number, SIZE.dim);
    const a = pos[i] as number;
    const b = pos[i + 1] as number;
    const tries = [b + 1.0, a - 1.0 - w, b + 1.0 + 4, a - 5 - w];
    const start = tries.find((t) => free(t, t + w)) ?? b + 1;
    place.push({ seg: i, start });
    taken.push([start, start + w]);
  }
  for (const { seg, start } of place) {
    const f = dimensionFigure(segs[seg] as number);
    const opts: TextOptions = { ...(f.sup ? { sup: f.sup } : {}), ...(c.dir === 'v' ? { angle: 90 } : {}) };
    if (c.dir === 'h') s.text(start, c.at + gap, f.text, SIZE.dim, opts);
    else s.text(c.at - gap, start, f.text, SIZE.dim, opts);
  }
  // heights of openings under the line
  for (const [k, h] of Object.entries(c.below ?? {})) {
    const i = Number(k);
    const f = dimensionFigure(h);
    const mid = ((pos[i] as number) + (pos[i + 1] as number)) / 2;
    const opts: TextOptions = { align: 'center', ...(f.sup ? { sup: f.sup } : {}), ...(c.dir === 'v' ? { angle: 90 } : {}) };
    const capped = SIZE.dim * 0.72;
    if (c.dir === 'h') s.text(mid, c.at - gap - capped, f.text, SIZE.dim, opts);
    else s.text(c.at + gap + capped, mid, f.text, SIZE.dim, opts);
  }
}

/* ---------- drawing ---------- */

function drawFrameAndTitle(s: Sheet): void {
  const t = TITLE;
  s.width(0.7).dash(null).pen.grey(0);
  s.rect(FRAME.x0, FRAME.y0, FRAME.x1, FRAME.y1);
  // title block
  s.width(0.5);
  s.rect(t.x0, t.y0, t.x1, t.y1);
  s.width(W.thin);
  const rows = [118, 100, 86, 68, 50, 38, 26];
  for (const y of rows) s.line(t.x0, y, t.x1, y);
  // index table on top: head and two entries, the newest first
  s.line(t.x0, 132, t.x1, 132);
  s.line(t.x0, 125, t.x1, 125);
  const columns = [t.x0, t.x0 + 12, t.x0 + 36, t.x1 - 14];
  for (const x of columns.slice(1)) s.line(x, 118, x, 138);
  const small = SIZE.small;
  const label = (x: number, y: number, text: string) => s.text(x + 1.5, y - 3.2, text, 2.2);
  const index: [number, string[], boolean][] = [
    [133.8, ['Index', 'Datum', 'Änderung', 'Name'], true],
    [127, ['a', '04.12.2026', 'Schacht 0.04 ergänzt, WD 30/30 ergänzt', 'MK'], false],
    [120, ['–', '20.11.2026', 'Erstausgabe Ausführungsplanung', 'MK'], false],
  ];
  for (const [y, cells, head] of index) {
    cells.forEach((text, i) => {
      s.text((columns[i] ?? t.x0) + 1.5, y, text, small, head ? { font: 'F2' } : {});
    });
  }
  // Bauvorhaben, Bauherr, Planverfasser, Planinhalt
  label(t.x0, 118, 'Bauvorhaben');
  s.text(t.x0 + 1.5, 109.2, 'Familienzentrum Am Kiesweg · Neubau', SIZE.text, { font: 'F2' });
  s.text(t.x0 + 1.5, 103.2, 'Am Kiesweg 7 · 12345 Beispielstadt', small);
  label(t.x0, 100, 'Bauherr');
  s.text(t.x0 + 1.5, 89.6, 'Gemeinde Beispielstadt, Amt für Familie und Bildung', small);
  label(t.x0, 86, 'Planverfasser');
  s.text(t.x0 + 1.5, 77.4, 'Beispiel + Partner Architekten (erfunden)', SIZE.text, { font: 'F2' });
  s.text(t.x0 + 1.5, 71.4, 'Lindenallee 3 · 12345 Beispielstadt', small);
  label(t.x0, 68, 'Planinhalt');
  s.text(t.x0 + 1.5, 58.4, 'Grundriss Erdgeschoss', SIZE.title, { font: 'F2' });
  s.text(t.x0 + 1.5, 52.4, 'mit Detail A · Schwelle Haupteingang', small);
  // the fields below: a grid
  // cells: left, bottom, top, name, value, large
  const cells: [number, number, number, string, string, boolean][] = [
    [t.x0, 38, 50, 'Leistungsphase', '5 · Ausführungsplanung', false],
    [t.x0 + 72, 38, 50, 'Maßstab', '1:50 / 1:20', false],
    [t.x0 + 118, 38, 50, 'Blattgröße', 'A2 · 594 × 420 mm', false],
    [t.x0, 26, 38, 'Projektnummer', '2026-014', false],
    [t.x0 + 46, 26, 38, 'Datum', '04.12.2026', false],
    [t.x0 + 92, 26, 38, 'gezeichnet', 'MK', false],
    [t.x0 + 136, 26, 38, 'geprüft', 'SB', false],
    [t.x0, 10, 26, 'Plannummer', 'A-5-GR-EG-001', true],
    [t.x0 + 136, 10, 26, 'Index', 'a', true],
  ];
  for (const [x0, y0, y1, name, value, big] of cells) {
    if (x0 > t.x0) s.line(x0, y0, x0, y1);
    label(x0, y1, name);
    if (big) s.text(x0 + 1.5, y0 + 3.2, value, 7.2, { font: 'F2' });
    else s.text(x0 + 1.5, y0 + 2.6, value, SIZE.text);
  }
  s.text(t.x1, 6, 'Beispielplan des PDF-Werkzeugs · alle Angaben erfunden', 2.2, { align: 'right' });
}

/** The legend of hatches and abbreviations, the notes, the north arrow and the scale bar. */
function drawLegend(s: Sheet): void {
  const l = LEGEND;
  s.width(W.thin).dash(null);
  s.rect(l.x0, l.y0, l.x1, l.y1);
  s.text(l.x0 + 3, l.y1 - 6, 'Legende', SIZE.text, { font: 'F2' });
  // hatch swatches, 14 × 6 mm
  const swatches: [string, (x0: number, y0: number, x1: number, y1: number) => void][] = [
    ['Mauerwerk', (x0, y0, x1, y1) => hatchBox(s, { x0, y0, x1, y1 }, 'masonry')],
    ['Stahlbeton', (x0, y0, x1, y1) => hatchBox(s, { x0, y0, x1, y1 }, 'concrete')],
    ['Wärmedämmung', (x0, y0, x1, y1) => hatchBox(s, { x0, y0, x1, y1 }, 'insulation')],
    ['Trockenbau', (x0, y0, x1, y1) => hatchBox(s, { x0, y0, x1, y1 }, 'drywall')],
  ];
  swatches.forEach(([name, draw], i) => {
    const x0 = l.x0 + 3;
    const y1 = l.y1 - 11 - i * 8.5;
    const y0 = y1 - 5.5;
    draw(x0, y0, x0 + 14, y1);
    s.width(W.cut * 0.7).dash(null).rect(x0, y0, x0 + 14, y1);
    s.text(x0 + 17, y0 + 1.6, name, SIZE.small);
  });
  // abbreviations
  const abbr: [string, string][] = [
    ['OKFF', 'Oberkante Fertigfußboden'],
    ['OKRF', 'Oberkante Rohfußboden'],
    ['BRH', 'Brüstungshöhe (Rohbau)'],
    ['RH', 'lichte Raumhöhe ab OKFF'],
    ['WD', 'Wanddurchbruch, B/H in cm'],
    ['UK', 'Unterkante'],
    ['UZ', 'Unterzug'],
    ['Stg', 'Steigungen'],
    ['Stb', 'Stahlbeton'],
    ['T / F', 'Tür / Fenster'],
    ['A / U', 'Fläche / Umfang'],
  ];
  abbr.forEach(([k, v], i) => {
    const x = l.x0 + 66;
    const y = l.y1 - 11.5 - i * 4.1;
    s.text(x, y, k, SIZE.small, { font: 'F2' });
    s.text(x + 13, y, v, SIZE.small);
  });
  // notes
  const notes = ['Alle Maße sind am Bau zu prüfen.', 'Maße in m und cm, Höhen in m.', 'Maße und Flächen: Rohbaumaße,', 'Flächen aus den lichten Rohbaumaßen.', 'Öffnungen: Breite über, Höhe unter', 'der Maßlinie.', 'Möblierung nur nachrichtlich.'];
  notes.forEach((n, i) => {
    s.text(l.x0 + 3, l.y1 - 48 - i * 4.1, n, SIZE.small);
  });
  // the lines of the legend
  s.width(W.fine).dash(DASHED);
  s.line(l.x0 + 3, l.y0 + 31, l.x0 + 17, l.y0 + 31);
  s.dash(DASH_DOT).line(l.x0 + 3, l.y0 + 26, l.x0 + 17, l.y0 + 26);
  s.dash(null);
  s.text(l.x0 + 20, l.y0 + 30, 'über der Schnittebene', SIZE.small);
  s.text(l.x0 + 20, l.y0 + 25, 'Achse', SIZE.small);
  // north arrow
  const nx = l.x1 - 20;
  const ny = l.y0 + 22;
  s.width(W.thin).dash(null);
  s.pen.circle(sheetPoint(nx, ny), rounded(8 * MM)).stroke();
  s.pen.polygon([sheetPoint(nx, ny + 8), sheetPoint(nx - 3, ny - 5), sheetPoint(nx, ny - 2.5)], 'fill');
  s.pen.polygon([sheetPoint(nx, ny + 8), sheetPoint(nx + 3, ny - 5), sheetPoint(nx, ny - 2.5)], 'stroke');
  s.text(nx, ny + 9.8, 'N', SIZE.text, { font: 'F2', align: 'center' });
  // scale bar 1:50, 0 … 5 m
  const sx = l.x0 + 3;
  const sy = l.y0 + 9;
  s.width(W.fine);
  for (let i = 0; i < 5; i += 1) s.rect(sx + i * 20, sy, sx + (i + 1) * 20, sy + 2, i % 2 === 0 ? 'both' : 'stroke');
  for (let i = 0; i <= 5; i += 1) s.text(sx + i * 20, sy - 3.8, String(i), SIZE.small, { align: 'center' });
  s.text(sx + 103, sy - 3.8, 'm', SIZE.small);
  s.text(sx, sy + 4, 'Maßstab 1:50', SIZE.small);
}

type Material = 'masonry' | 'concrete' | 'insulation' | 'drywall';

/** A hatch in a sheet box (mm): the patterns of the legend. */
function hatchBox(s: Sheet, b: Box, m: Material, along: 'x' | 'y' = 'x'): void {
  const pb: Box = { x0: b.x0 * MM, y0: b.y0 * MM, x1: b.x1 * MM, y1: b.y1 * MM };
  s.width(W.fine).dash(null);
  if (m === 'masonry') s.pen.segments(hatchLines(pb, 2 * MM, 45));
  if (m === 'concrete') {
    s.pen.segments(hatchLines(pb, 1.6 * MM, 45));
    s.pen.segments(hatchLines(pb, 1.6 * MM, 45, 0.5 * MM * Math.SQRT2));
  }
  if (m === 'insulation') {
    const thick = along === 'x' ? b.y1 - b.y0 : b.x1 - b.x0;
    s.pen.polyline(zigzag(pb, Math.max(thick, 1.2) * MM, along));
  }
  if (m === 'drywall') {
    if (along === 'x') s.line(b.x0, (b.y0 + b.y1) / 2, b.x1, (b.y0 + b.y1) / 2);
    else s.line((b.x0 + b.x1) / 2, b.y0, (b.x0 + b.x1) / 2, b.y1);
  }
}

/** A rectangle of the plan (m) as a sheet box (mm). */
const planBox = (r: Rect): Box => ({ x0: px(r[0]), y0: py(r[1]), x1: px(r[2]), y1: py(r[3]) });

function drawWalls(s: Sheet): void {
  s.pen.note('Waende: Mauerwerk, Stahlbeton, Daemmung, Trockenbau; Umriss als Vereinigung mit ausgeschnittenen Oeffnungen');
  // hatches first, the cut outline over them
  for (const r of unionRects(MASONRY, OPENINGS)) hatchBox(s, planBox(r), 'masonry');
  hatchBox(s, planBox(COLUMN), 'concrete');
  for (const r of unionRects(INSULATION, OPENINGS)) {
    const horizontal = r[2] - r[0] >= r[3] - r[1];
    const inner: Rect = horizontal ? [r[0], r[1] === -WDVS ? r[1] + RENDER : r[1], r[2], r[3] === 9.74 + WDVS ? r[3] - RENDER : r[3]] : [r[0] === -WDVS ? r[0] + RENDER : r[0], r[1], r[2] === 12.24 + WDVS ? r[2] - RENDER : r[2], r[3]];
    hatchBox(s, planBox(inner), 'insulation', horizontal ? 'x' : 'y');
  }
  for (const r of DRYWALL) hatchBox(s, planBox(r), 'drywall', r[2] - r[0] >= r[3] - r[1] ? 'x' : 'y');
  // the render's line, 1,5 cm inside the outer face, interrupted at the openings: thin bands just outside the
  // line, cut by the openings, each drawn as the line along its inner edge
  s.width(W.fine).dash(null);
  const e = WDVS - RENDER;
  const t = 0.0001;
  const band: Rect[] = [
    [-e, -e - t, 12.24 + e, -e],
    [-e, 9.74 + e, 12.24 + e, 9.74 + e + t],
    [-e - t, -e, -e, 9.74 + e],
    [12.24 + e, -e, 12.24 + e + t, 9.74 + e],
  ];
  for (const r of unionRects(band, OPENINGS)) {
    if (r[2] - r[0] >= r[3] - r[1]) {
      const y = r[1] < -e ? -e : r[1];
      s.pline([r[0], y], [r[2], y]);
    } else {
      const x = r[0] < -e ? -e : r[0];
      s.pline([x, r[1]], [x, r[3]]);
    }
  }
  // cut outlines
  s.width(W.cut).dash(null);
  for (const [a, b] of unionOutline(MASONRY, OPENINGS)) s.pline(a, b);
  for (const [a, b] of unionOutline(INSULATION, OPENINGS)) s.pline(a, b);
  for (const [a, b] of unionOutline([COLUMN])) s.pline(a, b);
  s.width(W.drywall);
  for (const [a, b] of unionOutline(DRYWALL)) s.pline(a, b);
  // the shaft: its cross
  s.width(W.fine);
  s.pline([6.76, 8.885], [7.375, 9.5]);
  s.pline([6.76, 9.5], [7.375, 8.885]);
}

function drawDoors(s: Sheet): void {
  s.pen.note('Tueren: Oeffnung, Tuerblatt 90 Grad geoeffnet, Anschlagbogen, Schwelle, Oeffnungsmass, Nummer');
  for (const d of DOORS) {
    const width = d.to - d.from;
    const hingeAt = d.hinge === 'from' ? d.from : d.to;
    const other = d.hinge === 'from' ? d.to : d.from;
    const face = d.opens > 0 ? d.faces[1] : d.faces[0];
    const P = (along: number, across: number): [number, number] => (d.wall === 'h' ? [along, across] : [across, along]);
    const leaf = 0.04;
    const toward = Math.sign(other - hingeAt);
    // the leaf: a thin rectangle standing at 90° on the hinge side
    const l0 = P(hingeAt, face);
    const l1 = P(hingeAt + toward * leaf, face);
    const l2 = P(hingeAt + toward * leaf, face + d.opens * width);
    const l3 = P(hingeAt, face + d.opens * width);
    s.width(W.visible).dash(null);
    s.pen.polygon([planPoint(...l0), planPoint(...l1), planPoint(...l2), planPoint(...l3)]);
    // the swing: a quarter circle from the leaf's tip to the closed position at the other jamb
    const c = planPoint(...P(hingeAt, face));
    const r = rounded(width * PLAN.mmPerM * MM);
    const angleOf = (a: [number, number]) => (Math.atan2(a[1], a[0]) * 180) / Math.PI;
    const openDir = angleOf(d.wall === 'h' ? [0, d.opens] : [d.opens, 0]);
    const closedDir = angleOf(d.wall === 'h' ? [toward, 0] : [0, toward]);
    let to = closedDir;
    if (to - openDir > 180) to -= 360;
    if (openDir - to > 180) to += 360;
    s.width(W.fine);
    s.pen.arc(c, r, openDir, to).stroke();
    // the opening's dimension line in the wall (the threshold, where the floor changes), 45° ticks at the jambs;
    // the width above it (left of a vertical wall, reading up), the height below it
    const mid = (d.faces[0] + d.faces[1]) / 2;
    s.width(d.threshold ? W.thin : W.fine);
    s.pline(P(d.from, mid), P(d.to, mid));
    s.width(W.tick);
    for (const a of [d.from, d.to]) {
      const [x, y] = P(a, mid);
      s.line(px(x) - 0.9, py(y) - 0.9, px(x) + 0.9, py(y) + 0.9);
    }
    const w = dimensionFigure(width);
    const h = dimensionFigure(d.height);
    const gap = 0.7;
    const cap = SIZE.dim * 0.72;
    const centre = (d.from + d.to) / 2;
    // an opening in the outer wall is dimensioned in the outer chain already: never twice
    const outerWall = d.faces[0] < 0;
    if (!outerWall && d.wall === 'h') {
      s.text(px(centre), py(d.faces[1]) + gap, w.text, SIZE.dim, { align: 'center', ...(w.sup ? { sup: w.sup } : {}) });
      s.text(px(centre), py(d.faces[0]) - gap - cap, h.text, SIZE.dim, { align: 'center', ...(h.sup ? { sup: h.sup } : {}) });
    } else if (!outerWall) {
      s.text(px(d.faces[0]) - gap, py(centre), w.text, SIZE.dim, { align: 'center', angle: 90, ...(w.sup ? { sup: w.sup } : {}) });
      s.text(px(d.faces[1]) + gap + cap, py(centre), h.text, SIZE.dim, { align: 'center', angle: 90, ...(h.sup ? { sup: h.sup } : {}) });
    }
    tag(s, d.tagAt, d.tag);
  }
}

/** A tag of a door or a window: its number in a thin box. */
function tag(s: Sheet, at: [number, number], text: string): void {
  const w = tw(text, SIZE.small) + 2;
  const x = px(at[0]);
  const y = py(at[1]);
  s.width(W.fine).dash(null);
  s.rect(x - w / 2, y - 1.6, x + w / 2, y + 2.6);
  s.text(x, y - 0.4, text, SIZE.small, { align: 'center' });
}

function drawWindows(s: Sheet): void {
  s.pen.note('Fenster: Rahmen, drei Glaslinien, Fensterbank innen und aussen, Nummer, BRH');
  for (const w of WINDOWS) {
    const h = w.wall === 'S' || w.wall === 'N';
    // across the wall: the outer face of the masonry and the inside face, metres
    const outer = w.wall === 'S' ? 0 : w.wall === 'N' ? 9.74 : w.wall === 'W' ? 0 : 12.24;
    const inner = w.wall === 'S' ? 0.24 : w.wall === 'N' ? 9.5 : w.wall === 'W' ? 0.24 : 12;
    const inward = Math.sign(inner - outer);
    const P = (along: number, across: number): [number, number] => (h ? [along, across] : [across, along]);
    const frame = 0.08;
    s.width(W.visible).dash(null);
    const f0 = P(w.from, outer);
    const f1 = P(w.to, outer + inward * frame);
    const fr: Rect = [Math.min(f0[0], f1[0]), Math.min(f0[1], f1[1]), Math.max(f0[0], f1[0]), Math.max(f0[1], f1[1])];
    s.pen.polygon([planPoint(fr[0], fr[1]), planPoint(fr[2], fr[1]), planPoint(fr[2], fr[3]), planPoint(fr[0], fr[3])]);
    s.width(W.fine);
    for (const g of [0.03, 0.04, 0.05]) s.pline(P(w.from + 0.02, outer + inward * g), P(w.to - 0.02, outer + inward * g));
    // sills: inside 3 cm into the room, outside 4 cm over the render
    s.width(W.thin);
    s.pline(P(w.from - 0.03, inner + inward * 0.03), P(w.to + 0.03, inner + inward * 0.03));
    s.pline(P(w.from - 0.03, inner), P(w.from - 0.03, inner + inward * 0.03));
    s.pline(P(w.to + 0.03, inner), P(w.to + 0.03, inner + inward * 0.03));
    s.pline(P(w.from, outer - inward * (WDVS + 0.04)), P(w.to, outer - inward * (WDVS + 0.04)));
    // labels in the room: the tag, the sill height
    const [lx, ly] = w.labelAt;
    tag(s, [lx, ly], w.tag);
    s.text(px(lx), py(ly) - 5.4, `BRH ${metres(w.sill)}`, SIZE.small, { align: 'center' });
  }
}

function drawStair(s: Sheet): void {
  s.pen.note('Treppe: 18 Steigungen 17,2/28,0, geschnitten, Lauflinie');
  const { x0, y0, y1, risers, tread } = STAIR;
  const x1 = x0 + (risers - 1) * tread;
  const cut = x0 + 5.5 * tread;
  // visible edge on the open side and the handrail
  s.width(W.visible).dash(null);
  s.pline([x0, y0], [cut, y0]);
  s.width(W.thin);
  s.pline([x0, y0 + 0.05], [cut, y0 + 0.05]);
  s.width(W.thin).dash(DASHED);
  s.pline([cut + 0.1, y0], [x1, y0]);
  s.pline([cut + 0.1, y0 + 0.05], [x1, y0 + 0.05]);
  // the risers
  for (let i = 0; i < risers; i += 1) {
    const x = x0 + i * tread;
    if (x < cut) {
      s.width(W.visible).dash(null);
      s.pline([x, y0], [x, y1]);
    } else if (x > cut + 0.12) {
      s.width(W.thin).dash(DASHED);
      s.pline([x, y0], [x, y1]);
    }
  }
  // the cut: two parallel lines at 45° across the flight
  s.width(W.visible).dash(null);
  const slope = (y1 - y0) * 0.35;
  s.pline([cut - slope, y0], [cut + slope, y1]);
  s.pline([cut - slope + 0.1, y0], [cut + slope + 0.1, y1]);
  // walking line: circle at the start, solid to the cut, dashed beyond, arrow at the top
  const ym = (y0 + y1) / 2;
  s.width(W.thin).dash(null);
  s.pen.circle(planPoint(x0 + 0.14, ym), rounded(1.2 * MM)).stroke();
  s.pline([x0 + 0.14 + 0.06, ym], [cut, ym]);
  s.dash(DASHED);
  s.pline([cut + 0.1, ym], [x1 - 0.02, ym]);
  s.dash(null);
  s.pen.polygon([planPoint(x1, ym), planPoint(x1 - 0.18, ym + 0.06), planPoint(x1 - 0.18, ym - 0.06)], 'fill');
  // the stair's text beside its foot, clear of the steps
  const cm1 = (m: number) => (m * 100).toFixed(1).replace('.', ',');
  const tx = px(x0) - 1.6;
  s.text(tx, py(y1) - 4.2, `${risers} Stg`, SIZE.small, { align: 'right' });
  s.text(tx, py(y1) - 8.6, `${cm1(STAIR.riser)}/${cm1(tread)}`, SIZE.small, { align: 'right' });
  s.text(tx, py(y1) - 13, `GH ${metres(risers * STAIR.riser)}`, SIZE.small, { align: 'right' });
}

function drawFittings(s: Sheet): void {
  s.pen.note('Ausstattung: WC, Waschtisch, Kuechenzeile, Tisch');
  // WC 0.06: toilet on the south wall, basin on the west wall, grab rails
  s.width(W.visible).dash(null);
  const tank: Rect = [11.18, 0.24, 11.58, 0.42];
  s.pen.polygon([planPoint(tank[0], tank[1]), planPoint(tank[2], tank[1]), planPoint(tank[2], tank[3]), planPoint(tank[0], tank[3])]);
  // bowl: an oval of two arcs
  const bx = (tank[0] + tank[2]) / 2;
  s.pen
    .move(planPoint(bx - 0.18, 0.42))
    .line(planPoint(bx - 0.18, 0.72))
    .arc(planPoint(bx, 0.72), rounded(0.18 * PLAN.mmPerM * MM), 180, 0, true)
    .line(planPoint(bx + 0.18, 0.42))
    .stroke();
  s.width(W.thin);
  s.pline([bx - 0.4, 0.3], [bx - 0.4, 1.0]);
  s.pline([bx + 0.38, 0.3], [bx + 0.38, 1.0]);
  // basin
  s.width(W.visible);
  s.pen.polygon([planPoint(9.49, 1.25), planPoint(10.04, 1.25), planPoint(10.04, 1.85), planPoint(9.49, 1.85)]);
  s.width(W.fine);
  s.pen.circle(planPoint(9.74, 1.55), rounded(0.2 * PLAN.mmPerM * MM)).stroke();
  // Küche 0.05: counter 60 cm along the north wall, sink, hob, wall cupboards above (dashed)
  s.width(W.visible).dash(null);
  s.pline([7.49, 8.9], [12, 8.9]);
  s.width(W.fine);
  s.pen.polygon([planPoint(9.05, 9.0), planPoint(9.95, 9.0), planPoint(9.95, 9.42), planPoint(9.05, 9.42)]);
  s.pen.polygon([planPoint(9.1, 9.05), planPoint(9.48, 9.05), planPoint(9.48, 9.37), planPoint(9.1, 9.37)]);
  for (const [cx, cy] of [
    [10.85, 9.05],
    [11.25, 9.05],
    [10.85, 9.35],
    [11.25, 9.35],
  ] as [number, number][])
    s.pen.circle(planPoint(cx, cy), rounded(0.09 * PLAN.mmPerM * MM)).stroke();
  s.width(W.thin).dash(DASHED);
  s.pline([7.49, 9.15], [12, 9.15]);
  s.dash(null);
  s.text(px(10.35), py(8.62), 'Küchenzeile, t = 60', SIZE.small);
  // Gruppenraum: the round table (nachrichtlich)
  s.width(W.fine).pen.grey(0.35);
  s.pen.circle(planPoint(TABLE.x, TABLE.y), rounded(TABLE.r * PLAN.mmPerM * MM)).stroke();
  s.pen.grey(0);
}

function drawAboveCut(s: Sheet): void {
  s.pen.note('Ueber der Schnittebene: Unterzug, Wanddurchbruch');
  s.width(W.thin).dash(DASHED);
  // Unterzug 24/50 on axis 2 from axis B to axis C, over the column
  s.pline([3.25, 5.49], [3.25, 7.345]);
  s.pline([3.49, 5.49], [3.49, 7.345]);
  s.pline([3.25, 7.645], [3.25, 9.5]);
  s.pline([3.49, 7.645], [3.49, 9.5]);
  s.dash(null);
  // the labels stand horizontally beside the Unterzug, each tied to its part by a short leader with a dot on it
  const middle = (SIZE.small * 0.72) / 2;
  const dot = (x: number, y: number) => s.pen.circle(sheetPoint(x, y), rounded(0.35 * MM)).fill();
  s.width(W.fine);
  dot(px(3.37), py(8.6));
  s.line(px(3.37), py(8.6), px(3.49) + 3, py(8.6));
  s.text(px(3.49) + 3.6, py(8.6) - middle, 'UZ 24/50', SIZE.small);
  dot(px(3.52), py(7.345));
  s.line(px(3.52), py(7.345), px(3.8), py(6.75));
  s.line(px(3.8), py(6.75), px(3.8) + 1.5, py(6.75));
  s.text(px(3.8) + 2.1, py(6.75) - middle, 'Stb-Stütze 30/30', SIZE.small);
  // WD 30/30 from the shaft into the kitchen, above the cut: dashed with a cross
  s.dash(DASHED);
  const wd: Rect = [7.375, 9.0, 7.49, 9.3];
  s.pen.polygon([planPoint(wd[0], wd[1]), planPoint(wd[2], wd[1]), planPoint(wd[2], wd[3]), planPoint(wd[0], wd[3])]);
  s.dash(null).width(W.fine);
  s.pline([wd[0], wd[1]], [wd[2], wd[3]]);
  s.pline([wd[0], wd[3]], [wd[2], wd[1]]);
  s.text(px(7.6), py(8.62), 'WD 30/30', SIZE.small);
  s.text(px(7.6), py(8.62) - 3.6, 'UK +2,40', SIZE.small);
  s.text(px(7.005), py(8.76) - 3.4, 'Schacht', SIZE.small, { align: 'center' });
}

function drawStamps(s: Sheet): void {
  s.pen.note('Raumstempel: Nummer und Name, A, U, RH, Belag');
  for (const r of ROOMS) {
    const [sx, sy] = r.stamp;
    const x = px(sx);
    const y = py(sy);
    const name = `${r.nr} ${r.name}`;
    s.text(x, y, name, SIZE.name, { font: 'F2', align: 'center' });
    const lines = [stampArea(r), stampPerimeter(r), `RH = ${metres(ROOM_HEIGHT)} m`, r.floor];
    lines.forEach((t, i) => {
      s.text(x, y - 4.9 - i * 3.7, t, SIZE.text, { align: 'center' });
    });
    // a thin line under the name
    const w = tw(name, SIZE.name, true);
    s.width(W.fine).dash(null);
    s.line(x - w / 2, y - 1.6, x + w / 2, y - 1.6);
  }
}

/** A level: a filled (finished) or empty (structural) triangle on a short line, with its height and name. */
function level(s: Sheet, x: number, y: number, text: string, filled: boolean): void {
  s.width(W.thin).dash(null);
  s.line(x - 2.5, y, x + 2.5, y);
  s.pen.polygon([sheetPoint(x, y), sheetPoint(x - 1.6, y + 2.6), sheetPoint(x + 1.6, y + 2.6)], filled ? 'both' : 'stroke');
  s.text(x + 3.2, y + 0.6, text, SIZE.small);
}

function drawLevels(s: Sheet): void {
  level(s, px(4.45), py(4.6), '±0,00 OKFF', true);
  level(s, px(4.45), py(4.6) - 5, '–0,12 OKRF', false);
}

/** Axes: dash-dot through the bearing walls and out to circles at both ends, left open where the chains run. */
function drawAxes(s: Sheet): void {
  const reach = 39;
  const r = 4.5;
  const face = WDVS * PLAN.mmPerM;
  const chains = face + 10 + 14 + 2;
  const xs: [string, number][] = [
    ['1', 0.12],
    ['2', 3.37],
    ['3', 12.12],
  ];
  const ys: [string, number][] = [
    ['A', 0.12],
    ['B', 5.37],
    ['C', 9.62],
  ];
  for (const [name, x] of xs) {
    s.width(W.thin).dash(DASH_DOT);
    s.line(px(x), py(0) - reach + r, px(x), py(0) - chains);
    s.line(px(x), py(0) - face, px(x), py(9.74) + face);
    s.line(px(x), py(9.74) + chains, px(x), py(9.74) + reach - r);
    s.dash(null);
    for (const y of [py(0) - reach, py(9.74) + reach]) {
      s.pen.circle(sheetPoint(px(x), y), rounded(r * MM)).stroke();
      s.text(px(x), y - 1.4, name, SIZE.text, { align: 'center', font: 'F2' });
    }
  }
  for (const [name, y] of ys) {
    s.width(W.thin).dash(DASH_DOT);
    s.line(px(0) - reach + r, py(y), px(0) - chains, py(y));
    s.line(px(0) - face, py(y), px(12.24) + face, py(y));
    s.line(px(12.24) + chains, py(y), px(12.24) + reach - r, py(y));
    s.dash(null);
    for (const x of [px(0) - reach, px(12.24) + reach]) {
      s.pen.circle(sheetPoint(x, py(y)), rounded(r * MM)).stroke();
      s.text(x, py(y) - 1.4, name, SIZE.text, { align: 'center', font: 'F2' });
    }
  }
}

/** Section 1–1: thick dash-dot ends outside the chains, arrows looking west, the number (A is the axis and the detail). */
function drawSection(s: Sheet): void {
  const x = 1.8;
  for (const [y0, y1, ty] of [
    [py(0) - 48, py(0) - 35, py(0) - 47],
    [py(9.74) + 35, py(9.74) + 48, py(9.74) + 44],
  ] as [number, number, number][]) {
    s.width(W.cut).dash(DASH_DOT);
    s.line(px(x), y0, px(x), y1);
    s.dash(null).width(W.thin);
    const ya = (y0 + y1) / 2;
    s.line(px(x), ya, px(x) - 5, ya);
    s.pen.polygon([sheetPoint(px(x) - 6.5, ya), sheetPoint(px(x) - 4.5, ya + 0.9), sheetPoint(px(x) - 4.5, ya - 0.9)], 'fill');
    s.text(px(x) - 9.5, ty, '1', SIZE.name, { font: 'F2', align: 'center' });
  }
}

/** The chains: outside three per side (openings, walls, overall), inside the clear sizes. */
function drawDimensions(s: Sheet): void {
  s.pen.note('Masse: aussen drei Ketten je Seite, innen lichte Rohbaumasse');
  const out = WDVS * PLAN.mmPerM;
  const first = 10;
  const step = 7;
  const sides: { side: 'S' | 'N' | 'W' | 'E'; openings: number[]; walls: number[]; heights: Record<number, number> }[] = [
    { side: 'S', openings: [0, 0.865, 2.625, 3.99, 5.125, 6.865, 7.875, 12.24], walls: [0, 0.24, 3.25, 3.49, 5.5, 5.615, 9.375, 9.49, 12, 12.24], heights: { 1: 1.36, 3: 2.26, 5: 0.76 } },
    { side: 'N', openings: [0, 1.24, 3.0, 4.24, 6.0, 8.74, 10.25, 12.24], walls: [0, 0.24, 7.375, 7.49, 12, 12.24], heights: { 1: 1.36, 3: 1.36, 5: 1.16 } },
    { side: 'W', openings: [0, 6.615, 8.375, 9.74], walls: [0, 0.24, 5.25, 5.49, 9.5, 9.74], heights: { 1: 1.36 } },
    { side: 'E', openings: [0, 1.115, 1.875, 6.865, 8.125, 9.74], walls: [0, 0.24, 2.75, 2.865, 5.25, 5.49, 9.5, 9.74], heights: { 1: 0.76, 3: 1.16 } },
  ];
  for (const { side, openings, walls, heights } of sides) {
    const dir = side === 'S' || side === 'N' ? 'h' : 'v';
    const face = side === 'S' ? py(0) - out : side === 'N' ? py(9.74) + out : side === 'W' ? px(0) - out : px(12.24) + out;
    const sign = side === 'S' || side === 'W' ? -1 : 1;
    const end = dir === 'h' ? 12.24 : 9.74;
    chain(s, { name: `${side}1`, dir, at: face + sign * first, positions: openings, from: face, below: heights });
    chain(s, { name: `${side}2`, dir, at: face + sign * (first + step), positions: walls, from: face });
    chain(s, { name: `${side}3`, dir, at: face + sign * (first + 2 * step), positions: [-WDVS, 0, end, end + WDVS], from: face });
  }
  // inside: the clear sizes
  const inner: [string, 'h' | 'v', number, number[]][] = [
    ['Büro h', 'h', 1.5, [0.24, 3.25]],
    ['Büro v', 'v', 0.85, [0.24, 5.25]],
    ['Gruppenraum h1', 'h', 7.495, [0.24, 3.22]],
    ['Gruppenraum h2', 'h', 7.495, [3.52, 7.375]],
    ['Gruppenraum v', 'v', 2.85, [5.49, 9.5]],
    ['Küche h', 'h', 5.72, [7.49, 12]],
    ['Küche v', 'v', 11.55, [5.49, 9.5]],
    ['Flur v', 'v', 6.0, [2.865, 5.25]],
    ['Abstellraum h', 'h', 0.98, [5.615, 9.375]],
    ['Abstellraum v', 'v', 5.95, [0.24, 2.75]],
  ];
  for (const [name, dir, at, positions] of inner) chain(s, { name, dir, at: dir === 'h' ? py(at) : px(at), positions, from: null });
}

/* ---------- Detail A, 1:20 ---------- */

const dx = (x: number) => DETAIL.x + x * DETAIL.mmPerM;
const dy = (y: number) => DETAIL.y + y * DETAIL.mmPerM;
const detailBox = (x0: number, y0: number, x1: number, y1: number): Box => ({ x0: dx(x0), y0: dy(y0), x1: dx(x1), y1: dy(y1) });

function drawDetail(s: Sheet): void {
  s.pen.note('Detail A 1:20: Schnitt durch die Schwelle des Haupteingangs');
  const f = DETAIL_FRAME_MM;
  s.width(0.5).dash(null);
  s.rect(f.x0, f.y0, f.x1, f.y1);
  s.text(f.x0 + 3, f.y1 - 7, 'Detail A · Schwelle Haupteingang T 0.01', SIZE.text, { font: 'F2' });
  s.text(f.x0 + 3, f.y1 - 12, 'Schnitt · M 1:20', SIZE.small);
  const L = -0.9;
  const R = 1.7;
  // ground, layers: hatches first
  const slab = detailBox(-0.24, -0.37, R, -0.12);
  hatchBox(s, slab, 'concrete');
  hatchBox(s, detailBox(-0.4, -0.47, R, -0.37), 'insulation', 'x');
  hatchBox(s, detailBox(-0.4, -0.37, -0.24, -0.02), 'insulation', 'y');
  hatchBox(s, detailBox(0, -0.12, R, -0.08), 'insulation', 'x');
  // screed: sparse dots
  s.width(W.fine).dash(DOTTED);
  for (const y of [-0.035, -0.05, -0.065]) s.line(dx(0.02), dy(y), dx(R), dy(y));
  s.dash(null);
  // outlines
  s.width(W.cut);
  const outline = (pts: [number, number][]) => s.pen.polygon(pts.map(([x, y]) => detailPoint(x, y)));
  outline([
    [-0.24, -0.37],
    [R, -0.37],
    [R, -0.12],
    [-0.24, -0.12],
  ]);
  outline([
    [-0.4, -0.47],
    [R, -0.47],
    [R, -0.37],
    [-0.4, -0.37],
  ]);
  outline([
    [-0.4, -0.37],
    [-0.24, -0.37],
    [-0.24, -0.02],
    [-0.4, -0.02],
  ]);
  s.width(W.visible);
  // floor build-up: insulation 4, screed 6,5 (lowered under the mat), tiles 1,5
  outline([
    [0, -0.12],
    [R, -0.12],
    [R, -0.08],
    [0, -0.08],
  ]);
  outline([
    [0, -0.08],
    [R, -0.08],
    [R, -0.015],
    [MAT.x1 + 0.02, -0.015],
    [MAT.x1 + 0.02, -MAT.depth],
    [MAT.x0 - 0.02, -MAT.depth],
    [MAT.x0 - 0.02, -0.015],
    [0, -0.015],
  ]);
  outline([
    [MAT.x1 + 0.02, -0.015],
    [R, -0.015],
    [R, 0],
    [MAT.x1 + 0.02, 0],
  ]);
  outline([
    [0, -0.015],
    [MAT.x0 - 0.02, -0.015],
    [MAT.x0 - 0.02, 0],
    [0, 0],
  ]);
  // the mat in its frame: two L-angles and the mat
  s.width(W.visible);
  outline([
    [MAT.x0, -MAT.depth],
    [MAT.x1, -MAT.depth],
    [MAT.x1, 0],
    [MAT.x0, 0],
  ]);
  s.width(W.thin);
  for (const x of [MAT.x0 - 0.02, MAT.x1]) {
    outline([
      [x, -MAT.depth],
      [x + 0.02, -MAT.depth],
      [x + 0.02, 0],
      [x, 0],
    ]);
  }
  s.width(W.fine);
  for (let x = MAT.x0 + 0.05; x < MAT.x1 - 0.01; x += 0.1) s.line(dx(x), dy(-MAT.depth), dx(x), dy(0));
  // waterproofing: a heavy line on the slab, up the slab's edge
  s.width(0.7);
  s.pen.polyline([detailPoint(R, -0.12), detailPoint(-0.24, -0.12), detailPoint(-0.24, -0.02)]);
  // threshold and door
  s.width(W.visible);
  outline([
    [-0.24, -0.02],
    [0, -0.02],
    [0, 0],
    [-0.24, 0],
  ]);
  outline([
    [-0.16, 0.005],
    [-0.09, 0.005],
    [-0.09, 0.36],
    [-0.16, 0.36],
  ]);
  // beyond the cut: the reveal of the opening (insulation, masonry), visible
  s.width(W.thin);
  for (const x of [-0.4, -0.24, 0]) s.line(dx(x), dy(x === -0.4 ? -0.02 : 0), dx(x), dy(0.4));
  s.width(W.fine);
  s.pen.polyline([detailPoint(-0.46, 0.4), detailPoint(-0.15, 0.4), detailPoint(-0.13, 0.43), detailPoint(-0.11, 0.37), detailPoint(-0.09, 0.4), detailPoint(0.06, 0.4)]);
  // outside: box channel with grating, paving, bed, gravel
  s.width(W.visible);
  outline([
    [CHANNEL.x0, CHANNEL.bottom],
    [CHANNEL.x1, CHANNEL.bottom],
    [CHANNEL.x1, CHANNEL.top],
    [CHANNEL.x0, CHANNEL.top],
  ]);
  s.width(W.fine);
  for (let x = CHANNEL.x0 + 0.02; x < CHANNEL.x1; x += 0.04) s.line(dx(x), dy(CHANNEL.top), dx(x), dy(CHANNEL.top - 0.03));
  s.width(W.visible);
  outline([
    [L, -0.1],
    [CHANNEL.x0, -0.1],
    [CHANNEL.x0, -0.02],
    [L, -0.02],
  ]);
  s.width(W.fine);
  for (let x = L + 0.12; x < CHANNEL.x0; x += 0.12) s.line(dx(x), dy(-0.1), dx(x), dy(-0.02));
  s.dash(DOTTED);
  s.line(dx(L), dy(-0.13), dx(CHANNEL.x0), dy(-0.13));
  s.dash(null);
  for (let x = L + 0.05; x < CHANNEL.x0 - 0.02; x += 0.09) for (const y of [-0.2, -0.28, -0.36]) s.pen.circle(detailPoint(x + (y === -0.28 ? 0.045 : 0), y), rounded(0.3 * MM)).stroke();
  // break lines at the ends
  s.width(W.fine);
  for (const x of [L, R]) {
    const top = x === L ? -0.02 : 0;
    s.pen.polyline([detailPoint(x, top + 0.03), detailPoint(x, -0.25), detailPoint(x - 0.03, -0.27), detailPoint(x + 0.03, -0.31), detailPoint(x, -0.33), detailPoint(x, -0.52)]);
  }
  // levels: inside at the right, beyond the break, on short extension lines; outside over the paving
  s.width(W.fine).dash(null);
  for (const y of [0, -0.12]) s.line(dx(R) + 1, dy(y), dx(R) + 5.5, dy(y));
  level(s, dx(R) + 3.5, dy(0), '±0,00 OKFF', true);
  level(s, dx(R) + 3.5, dy(-0.12), '–0,12 OKRF', false);
  level(s, dx(-0.72), dy(-0.02), '–0,02', false);
  // the layers: one leader through all of them at the right, the list above, top down
  const layers: [string, number][] = [
    ['Fliesen im Dünnbett 1,5 cm', -0.0075],
    ['Zementestrich 6,5 cm, unter der Matte abgesenkt', -0.05],
    ['Wärmedämmung 4 cm', -0.1],
    ['Abdichtung auf der Bodenplatte', -0.12],
    ['Stb-Bodenplatte 25 cm', -0.245],
    ['Wärmedämmung unter der Bodenplatte 10 cm', -0.42],
  ];
  const lx = 1.66;
  const listX = dx(0.22);
  const rowGap = 4.2;
  const lastRow = dy(0.5);
  s.width(W.fine);
  s.pen.polyline([detailPoint(lx, -0.42), sheetPoint(dx(lx), lastRow - 1.2), sheetPoint(listX - 0.5, lastRow - 1.2)]);
  layers.forEach(([text, y], i) => {
    s.pen.circle(detailPoint(lx, y), rounded(0.35 * MM)).fill();
    s.text(listX, lastRow + (layers.length - 1 - i) * rowGap, text, SIZE.small);
  });
  // outside: two labels with an underline and a leader down to what they name
  const label = (text: string, x: number, row: number, at: [number, number]) => {
    const w = tw(text, SIZE.small);
    s.text(dx(x), row, text, SIZE.small);
    s.width(W.fine);
    s.pen.polyline([detailPoint(...at), sheetPoint(dx(at[0]), row - 1.2), sheetPoint(dx(x) + w, row - 1.2)]);
    s.pen.circle(detailPoint(...at), rounded(0.35 * MM)).fill();
  };
  label('Kastenrinne 20 cm mit Gitterrost', -0.8, dy(0.5), [-0.45, -0.035]);
  label('Pflaster 8 cm, Splitt 3 cm, Schotter', -0.88, dy(0.5) + rowGap, [-0.85, -0.06]);
  label('Sauberlaufmatte im Mattenrahmen', 0.3, dy(0.14), [0.95, -0.011]);
  s.text(dx(0.03), dy(0.27), 'Haustür T 0.01', SIZE.small);
  // chains: horizontal under the drawing, vertical at the right
  const hScale = { mmPerM: DETAIL.mmPerM, origin: DETAIL.x };
  const vScale = { mmPerM: DETAIL.mmPerM, origin: DETAIL.y };
  chain(s, { name: 'Detail h', dir: 'h', at: dy(-0.47) - 9, positions: [-0.6, -0.4, -0.24, 0, MAT.x0, MAT.x1], from: dy(-0.47) - 1, scale: hScale });
  chain(s, { name: 'Detail v', dir: 'v', at: dx(R) + 30, positions: [-0.47, -0.37, -0.12, 0], from: dx(R) + 1, scale: vScale });
}

/** The plan's title under the plan, the detail mark at the entrance. */
function drawPlanTitle(s: Sheet): void {
  s.text(px(0) - 40, 22, 'Grundriss Erdgeschoss', SIZE.title, { font: 'F2' });
  s.text(px(0) - 40 + tw('Grundriss Erdgeschoss', SIZE.title, true) + 4, 22, 'M 1:50', SIZE.text);
  s.width(W.thin).dash(null);
  s.line(px(0) - 40, 20, px(0) - 40 + tw('Grundriss Erdgeschoss', SIZE.title, true), 20);
  // detail mark: a circle with A beyond the chains, a leader to the threshold
  const cx = px(5.0);
  const cy = py(0) - 37;
  s.width(W.thin).dash(null);
  s.pen.circle(sheetPoint(cx, cy), rounded(3.2 * MM)).stroke();
  s.text(cx, cy - 1.2, 'A', SIZE.text, { font: 'F2', align: 'center' });
  s.width(W.fine);
  s.line(cx, cy + 3.2, cx, py(-WDVS) - 0.8);
  s.text(cx + 4.4, cy - 1.2, 'Detail A, M 1:20', SIZE.small);
}

/** The PDF of the example sheet. */
export function sheetPdf(): Uint8Array {
  CHAINS.length = 0;
  const s = new Sheet();
  s.pen.note('Familienzentrum Am Kiesweg (erfunden) - Grundriss Erdgeschoss 1:50 mit Detail A 1:20, A2 quer');
  s.pen.grey(0);
  drawFrameAndTitle(s);
  drawLegend(s);
  drawAxes(s);
  drawWalls(s);
  drawWindows(s);
  drawDoors(s);
  drawStair(s);
  drawFittings(s);
  drawAboveCut(s);
  drawLevels(s);
  drawDimensions(s);
  drawStamps(s);
  drawSection(s);
  drawPlanTitle(s);
  drawDetail(s);
  return onePagePdf(s.pen.content(), SHEET.width * MM, SHEET.height * MM);
}
