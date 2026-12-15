import type { SnapKind } from '../tool/snap.js';
import { distance, flattenCurve, gaussArea, liesIn } from '../view/geometry.js';
import type { PageModel, Point } from '../view/types.js';
import { hasVectorGeometry } from './symbol-search.js';

/**
 * „Raum per Klick“ (PW14): the planner clicks into a room; this looks for the closed boundary around the click in the
 * plan's own lines and proposes it as a polygon, with the openings it had to close and the closed outlines inside it
 * (a column, a shaft) as proposed deductions. Pure and in page units (PDF points, y up). It never makes an area: what
 * it returns is a **proposal**; a Fläche arises only when the planner confirms it.
 *
 * **Which lines bound** (the planner's one control, `BoundaryRule`): solid lines at least as heavy as a width on paper —
 * „nur dicke Linien“ from 0,35 mm, „mittlere und dicke“ from 0,25 mm — or „alle Linien“. On an Ausführungsplan the cut
 * walls are the heavy lines; hatches inside the walls, door leaves and arcs, dimension lines, furniture and the stamps'
 * lines are thin, so „dicke Linien“ finds the clear room. Dashed and dash-dot lines never bound (axes, what lies above
 * the cut), text never does, and a filled area without a stroke bounds only under „alle Linien“ (a dot of a leader, a
 * level's triangle, a scale bar would otherwise become holes; walls drawn only as fills need „alle Linien“).
 *
 * **How** (an arrangement of the lines, exact where the plan is): the lines near the click — curves as straight pieces
 * within `ARC_TOLERANCE_MM` on paper — are split where they cross or touch (ends closer than `SNAP_MM` on paper meet;
 * an end that stops that short of another line meets it), lines that end nowhere are pruned, and the smallest closed
 * cycle around the click is its room. Its corners are the plan's own vertices (an end of a drawn line, `endpunkt`, or
 * where two lines cross, `schnitt`); a corner on an arc's approximation is not snapped (`null`). The search starts in a
 * window around the click and grows it while the boundary found still runs along the window's edge, so a dense page is
 * only read where the room is.
 *
 * **Openings** (`luecke`): a door opening is two lines of a wall that stop and go on in the same direction after a gap.
 * Such a gap up to the setting is closed by a **bridge** along the line — only from a line that ends freely or turns
 * at a corner, never from one that runs into another line (a T-junction), never across another line (a loose stroke
 * standing in the opening, a dimension's tick, does not count), and only where the wall's other face has the same gap
 * beside it (`partners`: two door jambs that happen to stand on one line across a corridor are no opening). Bridges on
 * the room's boundary are named with their widths and drawn as such; one that lies inside a wall divides the wall only.
 * The setting is never widened: when no closed boundary is found, the reason says the smallest gap that would close
 * one (`kleinsteLuecke`, searched up to `MAX_SEARCH_GAP_M`), and the planner decides; a face that reaches through a
 * wider opening (two rooms joined by a door) is proposed with that said (`durchOeffnung`).
 *
 * **Holes**: closed outlines inside the room that touch its boundary nowhere (a column) are proposed as deductions,
 * each with its area; whether one is deducted or measured over is the planner's decision, never proposed here. An
 * outline that touches the boundary (a shaft in a corner) is part of the boundary: the polygon goes round it.
 *
 * **Limits** (said in the guide): only vector drawings (a scan is refused by name); a click on a line is refused; a
 * boundary that encloses more than half of the sheet is the sheet's frame, not a room; a face whose holes cover more
 * than half of it is a wall around rooms; a narrow face is proposed with the question whether the click lies in a wall;
 * more than `MAX_PIECES` pieces of line around the click are refused (choose heavier lines).
 */

/** The planner's one control: which lines bound a room. */
export type BoundaryRule = 'dick' | 'mittel' | 'alle';
export const BOUNDARY_RULES: readonly BoundaryRule[] = ['dick', 'mittel', 'alle'];
/** The least width on paper (mm) a solid line needs to bound, per rule (vorbelegt, the common pen weights of a plan). */
export const BOUNDARY_WIDTH_MM: Readonly<Record<BoundaryRule, number>> = { dick: 0.35, mittel: 0.25, alle: 0 };
/** The rule in words, as the reasons and the guide say it. */
export const BOUNDARY_RULE_WORD: Readonly<Record<BoundaryRule, string>> = {
  dick: 'dicke Linien (ab 0,35 mm)',
  mittel: 'mittlere und dicke Linien (ab 0,25 mm)',
  alle: 'alle Linien',
};
/** The same after „aus“: „aus dicken Linien (ab 0,35 mm)“. */
export const BOUNDARY_RULE_FROM: Readonly<Record<BoundaryRule, string>> = {
  dick: 'dicken Linien (ab 0,35 mm)',
  mittel: 'mittleren und dicken Linien (ab 0,25 mm)',
  alle: 'allen Linien',
};

/**
 * The gap closed by default: 1,80 m in the building, or 36 mm on paper without a confirmed scale (1,80 m at 1:50). Wide
 * enough for doors and windows up to that width, so a room whose window is wider than a door (1,76 m in the example
 * plan) closes on the first click; a wider opening is never closed by itself (the reason names the gap that would).
 */
export const DEFAULT_GAP_M = 1.8;
export const DEFAULT_GAP_PAPER_MM = 36;
/** How closely an arc is followed by its straight pieces, mm on paper (at 1:50: 2,5 mm in the building). */
export const ARC_TOLERANCE_MM = 0.05;
/** Ends and lines closer than this (mm on paper) meet. */
export const SNAP_MM = 0.1;
/** More pieces of line than this in the search window: refused (the window would take too long). */
export const MAX_PIECES = 150000;
/** The smallest gap that would close a room is searched up to this (m in the building; on paper: `MAX_SEARCH_GAP_PAPER_MM`). */
export const MAX_SEARCH_GAP_M = 3;
export const MAX_SEARCH_GAP_PAPER_MM = 60;
/** A boundary enclosing more than this share of the sheet is its frame or title block, not a room. */
export const SHEET_SHARE = 0.5;
/** Holes covering more than this share of the face: the click lies in a wall around rooms. */
export const WALL_SHARE = 0.5;
/** Narrower than this on average (m; on paper: `NARROW_PAPER_MM`), a proposal asks whether the click lies in a wall. */
export const NARROW_M = 0.4;
export const NARROW_PAPER_MM = 8;

export const NO_GEOMETRY_ROOM = 'Die Seite hat keine Vektorgeometrie; auf einem Scan findet die Raumerkennung keine Grenze.';
export const ON_LINE = 'Der Klick liegt auf einer Linie des Plans. In den Raum klicken, nicht auf seine Grenze.';

/** What the planner set: which lines, how wide an opening may be closed, and the scale that holds at the click. */
export interface RoomSearch {
  linien: BoundaryRule;
  /** The widest opening to close: metres in the building, or — without a scale — millimetres on paper. */
  luecke: number;
  /** Metres in the building per page unit (the confirmed scale that holds at the click), or `null`: `luecke` is in mm on paper. */
  meterJeEinheit: number | null;
}

/** An opening closed on the room's boundary: from, to, and its width in the search's unit (m, or mm on paper). */
export interface RoomBridge {
  von: Point;
  bis: Point;
  breite: number;
}

/** A closed outline inside the room, proposed as a deduction. */
export interface RoomHole {
  punkte: Point[];
  fang: (SnapKind | null)[];
  /** Page units². */
  flaeche: number;
  /** Its outline follows an arc (approximated). */
  bogen: boolean;
}

export interface RoomFound {
  ok: true;
  /** The room's corners, counter-clockwise, page units (collinear corners dropped). */
  punkte: Point[];
  /** Per corner: `endpunkt` (an end of a drawn line), `schnitt` (where two lines meet), `null` (on an arc's approximation). */
  fang: (SnapKind | null)[];
  /** The openings closed on the boundary, in order along it. */
  bruecken: RoomBridge[];
  /** Closed outlines inside, largest first. */
  loecher: RoomHole[];
  /** Some side (of the room or of a hole) follows an arc, approximated as straight pieces. */
  bogenAngenaehert: boolean;
  /** A side of the room itself follows an arc. */
  bogenRand: boolean;
  /** Page units², the polygon's area before any deduction. */
  flaeche: number;
  /** Things the planner should look at (a narrow face, an opening the face reaches through), in German. */
  hinweise: string[];
  /**
   * The face reaches through an opening wider than the setting (into the next room, most likely): the gap, in the
   * search's unit, that closes the narrowest such opening; `null` when it reaches through none.
   */
  durchOeffnung: number | null;
}

export interface RoomNotFound {
  ok: false;
  grund: string;
  /** The smallest gap (in the search's unit) with which a room around the click closes, when one up to the limit does. */
  kleinsteLuecke: number | null;
}

export type RoomResult = RoomFound | RoomNotFound;

/* ---------- the lines ---------- */

type LineKind = 'linie' | 'bogen' | 'bruecke' | 'rahmen';

interface Line {
  a: Point;
  b: Point;
  kind: LineKind;
  /** `a` / `b` is an end of a drawn line (not a point inside an arc's approximation). */
  endA: boolean;
  endB: boolean;
  /** Half the drawn width, page units (a click closer than that lies on the line). */
  half: number;
}

const solid = (dash: readonly number[] | null): boolean => dash === null || dash.length === 0 || dash.every((d) => !(d > 0));

/** The lines that bound under `rule`: solid strokes of the width, under „alle“ also fills; curves as straight pieces. */
function boundaryLines(model: PageModel, rule: BoundaryRule, flatten: number): Line[] {
  const least = BOUNDARY_WIDTH_MM[rule] / 1000 / model.einheitMeter;
  const out: Line[] = [];
  for (const path of model.pfade) {
    const stroked = path.strich && solid(path.strichelung) && path.linienbreite >= least * 0.97;
    const filled = rule === 'alle' && path.fuellung;
    if (!stroked && !filled) continue;
    const half = stroked ? path.linienbreite / 2 : 0;
    for (const t of path.teilpfade) {
      let from = t.start;
      for (const s of t.segmente) {
        if (s.art === 'linie') {
          if (distance(s.von, s.bis) > 1e-9) out.push({ a: s.von, b: s.bis, kind: 'linie', endA: true, endB: true, half });
        } else {
          const pts = [s.von, ...flattenCurve(s, flatten)];
          for (let i = 1; i < pts.length; i += 1) {
            const a = pts[i - 1] as Point;
            const b = pts[i] as Point;
            if (distance(a, b) > 1e-9) out.push({ a, b, kind: 'bogen', endA: i === 1, endB: i === pts.length - 1, half });
          }
        }
        from = s.bis;
      }
      // a closed sub-path closes; a fill closes every sub-path
      if ((t.geschlossen || filled) && t.segmente.length > 0 && distance(from, t.start) > 1e-9) out.push({ a: from, b: t.start, kind: 'linie', endA: true, endB: true, half });
    }
  }
  return out;
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const boxOfLine = (l: Line, grow = 0): Box => ({ x0: Math.min(l.a.x, l.b.x) - grow, y0: Math.min(l.a.y, l.b.y) - grow, x1: Math.max(l.a.x, l.b.x) + grow, y1: Math.max(l.a.y, l.b.y) + grow });

/** Lines in cells of a grid, for „which lines come near here“. */
class Grid {
  private readonly cells = new Map<number, number[]>();
  constructor(
    readonly lines: readonly Line[],
    readonly cell: number,
    grow: number,
  ) {
    lines.forEach((l, i) => {
      const b = boxOfLine(l, grow);
      for (let x = Math.floor(b.x0 / cell); x <= Math.floor(b.x1 / cell); x += 1) {
        for (let y = Math.floor(b.y0 / cell); y <= Math.floor(b.y1 / cell); y += 1) {
          const k = key(x, y);
          const list = this.cells.get(k);
          if (list) list.push(i);
          else this.cells.set(k, [i]);
        }
      }
    });
  }
  /** The lines registered in the cells over `b` (each once). */
  near(b: Box): number[] {
    const c = this.cell;
    const seen = new Set<number>();
    for (let x = Math.floor(b.x0 / c); x <= Math.floor(b.x1 / c); x += 1) {
      for (let y = Math.floor(b.y0 / c); y <= Math.floor(b.y1 / c); y += 1) {
        for (const i of this.cells.get(key(x, y)) ?? []) seen.add(i);
      }
    }
    return [...seen];
  }
  /** Every cell's list (for the pairs of lines that may meet). */
  each(): IterableIterator<number[]> {
    return this.cells.values();
  }
}

const key = (x: number, y: number): number => (x + 1048576) * 2097152 + (y + 1048576);

/** A grid cell for `lines` over `box`: about two lines per cell, never below `least`. */
function cellFor(lines: readonly Line[], least: number): number {
  if (lines.length === 0) return Math.max(least, 1);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let len = 0;
  for (const l of lines) {
    x0 = Math.min(x0, l.a.x, l.b.x);
    y0 = Math.min(y0, l.a.y, l.b.y);
    x1 = Math.max(x1, l.a.x, l.b.x);
    y1 = Math.max(y1, l.a.y, l.b.y);
    len += distance(l.a, l.b);
  }
  const area = Math.max((x1 - x0) * (y1 - y0), 1);
  return Math.max(least, Math.sqrt(area / Math.max(1, lines.length / 2)), (len / lines.length) * 0.5);
}

/** Distance from `p` to segment a–b, and the parameter of the nearest point. */
function toSegment(p: Point, a: Point, b: Point): { d: number; t: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return { d: distance(p, a), t: 0 };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return { d: Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)), t };
}

const cross = (ax: number, ay: number, bx: number, by: number): number => ax * by - ay * bx;

/* ---------- bridges across openings ---------- */

interface End {
  p: Point;
  /** Unit direction pointing out of the line at this end. */
  d: Point;
  line: number;
}

/**
 * The ends from which a line may be continued across a gap: every end of a drawn line that neither runs on (another line
 * goes on past it in the same direction) nor runs into the middle of another line (a T-junction).
 */
function freeEnds(lines: readonly Line[], grid: Grid, tol: number): End[] {
  const out: End[] = [];
  lines.forEach((l, i) => {
    if (l.kind === 'rahmen' || l.kind === 'bruecke') return;
    const len = distance(l.a, l.b);
    const u = { x: (l.b.x - l.a.x) / len, y: (l.b.y - l.a.y) / len };
    for (const [p, isEnd, d] of [
      [l.a, l.endA, { x: -u.x, y: -u.y }],
      [l.b, l.endB, u],
    ] as [Point, boolean, Point][]) {
      if (!isEnd) continue;
      let free = true;
      for (const j of grid.near({ x0: p.x - tol, y0: p.y - tol, x1: p.x + tol, y1: p.y + tol })) {
        if (j === i) continue;
        const m = lines[j] as Line;
        const near = toSegment(p, m.a, m.b);
        if (near.d > tol) continue;
        const ml = distance(m.a, m.b);
        const parallel = Math.abs(cross(u.x, u.y, (m.b.x - m.a.x) / ml, (m.b.y - m.a.y) / ml)) < 0.02;
        if (parallel) {
          // another line on the same line that goes on past this end: the line does not end here
          const beyond = { x: p.x + d.x * tol * 2, y: p.y + d.y * tol * 2 };
          if (toSegment(beyond, m.a, m.b).d <= tol) {
            free = false;
            break;
          }
          continue;
        }
        // this end runs into another line away from that line's ends: a T-junction, no opening
        if (distance(p, m.a) > tol && distance(p, m.b) > tol) {
          free = false;
          break;
        }
      }
      if (free) out.push({ p, d, line: i });
    }
  });
  return out;
}

/** Whether a line other than the bridge's own two crosses the bridge a–b between its ends (touching an end does not count). */
function crossed(a: Point, b: Point, own: readonly number[], lines: readonly Line[], grid: Grid, tol: number): boolean {
  const len = distance(a, b);
  const r = { x: b.x - a.x, y: b.y - a.y };
  for (const j of grid.near({ x0: Math.min(a.x, b.x) - tol, y0: Math.min(a.y, b.y) - tol, x1: Math.max(a.x, b.x) + tol, y1: Math.max(a.y, b.y) + tol })) {
    if (own.includes(j)) continue;
    const m = lines[j] as Line;
    if (m.kind === 'rahmen' || m.kind === 'bruecke') continue;
    const s = { x: m.b.x - m.a.x, y: m.b.y - m.a.y };
    const den = cross(r.x, r.y, s.x, s.y);
    const ml = Math.hypot(s.x, s.y);
    if (Math.abs(den) < 1e-9 * len * ml) continue;
    const t = cross(m.a.x - a.x, m.a.y - a.y, s.x, s.y) / den;
    const v = cross(m.a.x - a.x, m.a.y - a.y, r.x, r.y) / den;
    if (t * len > tol && (1 - t) * len > tol && v >= -tol / ml && v <= 1 + tol / ml && !loose(j, lines, grid, tol)) return true;
  }
  return false;
}

/** A stroke that touches no other line at either end (a dimension's tick standing in an opening): it bounds nothing, so it blocks no bridge. */
function loose(i: number, lines: readonly Line[], grid: Grid, tol: number): boolean {
  const l = lines[i] as Line;
  return [l.a, l.b].every((p) => grid.near({ x0: p.x - tol, y0: p.y - tol, x1: p.x + tol, y1: p.y + tol }).every((j) => j === i || toSegment(p, (lines[j] as Line).a, (lines[j] as Line).b).d > tol));
}

interface Candidate {
  e: End;
  f: End;
  len: number;
}

/** Every opening up to `gap` (page units): from a free end, the nearest free end ahead on the same line, facing back. */
function openings(lines: readonly Line[], grid: Grid, gap: number, tol: number): Candidate[] {
  const ends = freeEnds(lines, grid, tol);
  if (ends.length === 0) return [];
  const cell = Math.max(gap, tol * 4);
  const at = new Map<number, number[]>();
  ends.forEach((e, i) => {
    const k = key(Math.floor(e.p.x / cell), Math.floor(e.p.y / cell));
    const list = at.get(k);
    if (list) list.push(i);
    else at.set(k, [i]);
  });
  const out: Candidate[] = [];
  const taken = new Set<string>();
  ends.forEach((e, i) => {
    let best: { j: number; along: number } | null = null;
    const cx = Math.floor(e.p.x / cell);
    const cy = Math.floor(e.p.y / cell);
    for (let x = cx - 1; x <= cx + 1; x += 1) {
      for (let y = cy - 1; y <= cy + 1; y += 1) {
        for (const j of at.get(key(x, y)) ?? []) {
          if (j === i) continue;
          const f = ends[j] as End;
          if (f.line === e.line) continue;
          if (e.d.x * f.d.x + e.d.y * f.d.y > -0.9998) continue;
          const vx = f.p.x - e.p.x;
          const vy = f.p.y - e.p.y;
          const along = vx * e.d.x + vy * e.d.y;
          if (along <= tol || along > gap + tol) continue;
          if (Math.abs(cross(e.d.x, e.d.y, vx, vy)) > tol) continue;
          if (!best || along < best.along) best = { j, along };
        }
      }
    }
    if (!best) return;
    const f = ends[best.j] as End;
    const k = i < best.j ? `${i}|${best.j}` : `${best.j}|${i}`;
    if (taken.has(k)) return;
    if (crossed(e.p, f.p, [e.line, f.line], lines, grid, tol)) return;
    taken.add(k);
    out.push({ e, f, len: distance(e.p, f.p) });
  });
  return out.filter((c) => out.some((o) => o !== c && partners(c, o, tol)));
}

/**
 * Whether two gaps are the two faces of one opening through a wall: parallel, side by side over at least half the longer
 * one, and no farther apart than the opening is wide. A door or a window cuts both faces of its wall; two door jambs that
 * happen to stand on one line across a room are one gap without such a partner, and stay open.
 */
function partners(c: Candidate, o: Candidate, tol: number): boolean {
  const d = c.e.d;
  if (Math.abs(cross(d.x, d.y, o.e.d.x, o.e.d.y)) > 0.02) return false;
  const off = cross(d.x, d.y, o.e.p.x - c.e.p.x, o.e.p.y - c.e.p.y);
  if (Math.abs(off) <= tol || Math.abs(off) > Math.max(c.len, o.len)) return false;
  const along = (p: Point) => (p.x - c.e.p.x) * d.x + (p.y - c.e.p.y) * d.y;
  const [a0, a1] = [along(o.e.p), along(o.f.p)].sort((x, y) => x - y) as [number, number];
  const overlap = Math.min(c.len, a1) - Math.max(0, a0);
  return overlap >= 0.5 * Math.max(c.len, o.len);
}

/* ---------- the arrangement ---------- */

interface Edge {
  u: number;
  v: number;
  kind: LineKind;
}

/** Points merged within a tolerance; the first point of a cluster keeps its place (ends of lines are put in first). */
class Vertices {
  readonly pts: Point[] = [];
  /** The point is an end of a drawn line (`endpunkt`), else made where lines meet (`schnitt`) or on an arc (`bogen`). */
  readonly how: ('endpunkt' | 'schnitt' | 'bogen')[] = [];
  private readonly cells = new Map<number, number[]>();
  constructor(readonly tol: number) {}
  id(p: Point, how: 'endpunkt' | 'schnitt' | 'bogen'): number {
    const c = this.tol;
    const cx = Math.floor(p.x / c);
    const cy = Math.floor(p.y / c);
    let best = -1;
    let bestD = c;
    for (let x = cx - 1; x <= cx + 1; x += 1) {
      for (let y = cy - 1; y <= cy + 1; y += 1) {
        for (const i of this.cells.get(key(x, y)) ?? []) {
          const d = distance(this.pts[i] as Point, p);
          if (d <= bestD) {
            best = i;
            bestD = d;
          }
        }
      }
    }
    if (best >= 0) {
      if (how === 'endpunkt' && this.how[best] !== 'endpunkt') this.how[best] = 'endpunkt';
      return best;
    }
    const id = this.pts.push(p) - 1;
    this.how.push(how);
    const k = key(cx, cy);
    const list = this.cells.get(k);
    if (list) list.push(id);
    else this.cells.set(k, [id]);
    return id;
  }
}

const RANK: Record<LineKind, number> = { linie: 3, bogen: 3, bruecke: 2, rahmen: 1 };

interface Arrangement {
  verts: Vertices;
  edges: Edge[];
  /** Too many pieces: refused. */
  tooMany: boolean;
}

/** The lines split where they cross or touch, as edges between merged vertices (each pair of vertices once). */
function arrange(lines: readonly Line[], tol: number): Arrangement {
  const verts = new Vertices(tol);
  // ends first, so a corner keeps the plan's own coordinates
  const endOf = (_: Line, end: boolean) => (end ? 'endpunkt' : 'bogen');
  for (const l of lines) {
    if (l.kind === 'rahmen') continue;
    verts.id(l.a, endOf(l, l.endA));
    verts.id(l.b, endOf(l, l.endB));
  }
  const splits: number[][] = lines.map(() => []);
  const grid = new Grid(lines, cellFor(lines, tol * 8), tol);
  const done = new Set<number>();
  const n = lines.length;
  for (const list of grid.each()) {
    for (let x = 0; x < list.length; x += 1) {
      for (let y = x + 1; y < list.length; y += 1) {
        const i = Math.min(list[x] as number, list[y] as number);
        const j = Math.max(list[x] as number, list[y] as number);
        const k = i * n + j;
        if (done.has(k)) continue;
        done.add(k);
        meet(lines, i, j, tol, splits);
      }
    }
  }
  const edges = new Map<number, Edge>();
  let pieces = 0;
  lines.forEach((l, i) => {
    const len = distance(l.a, l.b);
    const ts = [...new Set((splits[i] as number[]).filter((t) => t * len > tol && (1 - t) * len > tol))].sort((p, q) => p - q);
    const at = (t: number): Point => ({ x: l.a.x + (l.b.x - l.a.x) * t, y: l.a.y + (l.b.y - l.a.y) * t });
    const ids = [verts.id(l.a, l.kind === 'rahmen' ? 'schnitt' : endOf(l, l.endA)), ...ts.map((t) => verts.id(at(t), 'schnitt')), verts.id(l.b, l.kind === 'rahmen' ? 'schnitt' : endOf(l, l.endB))];
    for (let s = 1; s < ids.length; s += 1) {
      const u = ids[s - 1] as number;
      const v = ids[s] as number;
      if (u === v) continue;
      pieces += 1;
      const k = Math.min(u, v) * 4194304 + Math.max(u, v);
      const there = edges.get(k);
      if (!there || RANK[l.kind] > RANK[there.kind]) edges.set(k, { u, v, kind: l.kind });
    }
  });
  return { verts, edges: [...edges.values()], tooMany: pieces > MAX_PIECES };
}

/** Where lines `i` and `j` cross, touch or run along each other: the parameters to split each at. */
function meet(lines: readonly Line[], i: number, j: number, tol: number, splits: number[][]): void {
  const L = lines[i] as Line;
  const M = lines[j] as Line;
  const r = { x: L.b.x - L.a.x, y: L.b.y - L.a.y };
  const s = { x: M.b.x - M.a.x, y: M.b.y - M.a.y };
  const lr = Math.hypot(r.x, r.y);
  const ls = Math.hypot(s.x, s.y);
  const si = splits[i] as number[];
  const sj = splits[j] as number[];
  // an end of one line on the other (touching, a T, a line stopping just short): split the other there
  for (const [p, other, list, len] of [
    [L.a, M, sj, ls],
    [L.b, M, sj, ls],
    [M.a, L, si, lr],
    [M.b, L, si, lr],
  ] as [Point, Line, number[], number][]) {
    const near = toSegment(p, other.a, other.b);
    if (near.d <= tol && near.t * len > tol && (1 - near.t) * len > tol) list.push(near.t);
  }
  const den = cross(r.x, r.y, s.x, s.y);
  if (Math.abs(den) <= 1e-9 * lr * ls) return;
  const t = cross(M.a.x - L.a.x, M.a.y - L.a.y, s.x, s.y) / den;
  const u = cross(M.a.x - L.a.x, M.a.y - L.a.y, r.x, r.y) / den;
  if (t * lr > tol && (1 - t) * lr > tol && u * ls > tol && (1 - u) * ls > tol) {
    si.push(t);
    sj.push(u);
  }
}

/** The arrangement without the edges that end nowhere (repeatedly: a dimension tick, a line into the room). */
function prune(a: Arrangement): Edge[] {
  const deg = new Map<number, number>();
  for (const e of a.edges) {
    deg.set(e.u, (deg.get(e.u) ?? 0) + 1);
    deg.set(e.v, (deg.get(e.v) ?? 0) + 1);
  }
  const by = new Map<number, number[]>();
  a.edges.forEach((e, k) => {
    for (const v of [e.u, e.v]) {
      const list = by.get(v);
      if (list) list.push(k);
      else by.set(v, [k]);
    }
  });
  const gone = new Set<number>();
  const queue = [...deg.entries()].filter(([, d]) => d <= 1).map(([v]) => v);
  while (queue.length > 0) {
    const v = queue.pop() as number;
    for (const k of by.get(v) ?? []) {
      if (gone.has(k)) continue;
      gone.add(k);
      const e = a.edges[k] as Edge;
      const w = e.u === v ? e.v : e.u;
      const d = (deg.get(w) ?? 0) - 1;
      deg.set(w, d);
      deg.set(v, (deg.get(v) ?? 0) - 1);
      if (d === 1) queue.push(w);
    }
  }
  return a.edges.filter((_, k) => !gone.has(k));
}

/** A closed walk along half-edges with the face on its left: its half-edges (2k = u→v, 2k+1 = v→u of edge k). */
interface Cycle {
  he: number[];
  area: number;
  box: Box;
}

function cycles(pts: readonly Point[], edges: readonly Edge[]): Cycle[] {
  const from = (h: number) => (h % 2 === 0 ? (edges[h >> 1] as Edge).u : (edges[h >> 1] as Edge).v);
  const to = (h: number) => (h % 2 === 0 ? (edges[h >> 1] as Edge).v : (edges[h >> 1] as Edge).u);
  const out = new Map<number, number[]>();
  for (let h = 0; h < edges.length * 2; h += 1) {
    const v = from(h);
    const list = out.get(v);
    if (list) list.push(h);
    else out.set(v, [h]);
  }
  const angle = (h: number) => {
    const a = pts[from(h)] as Point;
    const b = pts[to(h)] as Point;
    return Math.atan2(b.y - a.y, b.x - a.x);
  };
  const place = new Map<number, number>();
  for (const list of out.values()) {
    list.sort((p, q) => angle(p) - angle(q));
    for (const [i, h] of list.entries()) place.set(h, i);
  }
  const next = (h: number): number => {
    const twin = h ^ 1;
    const list = out.get(to(h)) as number[];
    const i = place.get(twin) as number;
    return list[(i - 1 + list.length) % list.length] as number;
  };
  const seen = new Uint8Array(edges.length * 2);
  const result: Cycle[] = [];
  for (let h0 = 0; h0 < edges.length * 2; h0 += 1) {
    if (seen[h0]) continue;
    const he: number[] = [];
    let h = h0;
    let area = 0;
    const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    while (!seen[h]) {
      seen[h] = 1;
      he.push(h);
      const a = pts[from(h)] as Point;
      const b = pts[to(h)] as Point;
      area += a.x * b.y - b.x * a.y;
      box.x0 = Math.min(box.x0, a.x);
      box.y0 = Math.min(box.y0, a.y);
      box.x1 = Math.max(box.x1, a.x);
      box.y1 = Math.max(box.y1, a.y);
      h = next(h);
    }
    result.push({ he, area: area / 2, box });
  }
  return result;
}

/* ---------- the room around the click ---------- */

/** One search in a window: the face found, or why none. */
type FaceIn =
  | { kind: 'raum'; outer: Point[]; outerHow: ('endpunkt' | 'schnitt' | 'bogen')[]; outerKinds: LineKind[]; holes: { punkte: Point[]; how: ('endpunkt' | 'schnitt' | 'bogen')[]; bogen: boolean }[]; bridges: { a: Point; b: Point }[] }
  | { kind: 'rand' | 'offen' | 'auf-linie' | 'zu-viele' };

interface Units {
  tol: number;
  flatten: number;
  /** A length in page units in the search's unit (m, or mm on paper). */
  toSetting: (len: number) => number;
  fromSetting: (v: number) => number;
  onPaper: boolean;
}

function unitsOf(model: PageModel, search: RoomSearch): Units {
  const paperMm = (mm: number) => mm / 1000 / model.einheitMeter;
  const m = search.meterJeEinheit;
  return {
    tol: paperMm(SNAP_MM),
    flatten: paperMm(ARC_TOLERANCE_MM),
    toSetting: m !== null && m > 0 ? (len) => len * m : (len) => len * model.einheitMeter * 1000,
    fromSetting: m !== null && m > 0 ? (v) => v / m : (v) => v / model.einheitMeter / 1000,
    onPaper: !(m !== null && m > 0),
  };
}

/** Split a closed walk of vertices into loops that visit no vertex twice (a column joined by a line, a shaft in a corner). */
function loops(vs: readonly number[], kinds: readonly LineKind[]): { vs: number[]; kinds: LineKind[] }[] {
  const out: { vs: number[]; kinds: LineKind[] }[] = [];
  const stack: { v: number; kind: LineKind }[] = [];
  const pos = new Map<number, number>();
  vs.forEach((v, i) => {
    const at = pos.get(v);
    if (at !== undefined) {
      const loop = stack.splice(at);
      for (const x of loop) pos.delete(x.v);
      out.push({ vs: loop.map((x) => x.v), kinds: loop.map((x) => x.kind) });
    }
    pos.set(v, stack.length);
    stack.push({ v, kind: kinds[i] as LineKind });
  });
  if (stack.length > 0) out.push({ vs: stack.map((x) => x.v), kinds: stack.map((x) => x.kind) });
  return out;
}

function faceIn(lines: readonly Line[], box: Box | null, click: Point, gap: number, u: Units): FaceIn {
  const grid = new Grid(lines, cellFor(lines, u.tol * 8), u.tol);
  const bridges = openings(lines, grid, gap, u.tol).map((c): Line => ({ a: c.e.p, b: c.f.p, kind: 'bruecke', endA: true, endB: true, half: 0 }));
  const frame: Line[] = box
    ? [
        [box.x0, box.y0, box.x1, box.y0],
        [box.x1, box.y0, box.x1, box.y1],
        [box.x1, box.y1, box.x0, box.y1],
        [box.x0, box.y1, box.x0, box.y0],
      ].map(([x0, y0, x1, y1]) => ({ a: { x: x0 as number, y: y0 as number }, b: { x: x1 as number, y: y1 as number }, kind: 'rahmen' as const, endA: false, endB: false, half: 0 }))
    : [];
  // a click on a drawn line is no click into a room
  for (const i of grid.near({ x0: click.x - u.tol * 20, y0: click.y - u.tol * 20, x1: click.x + u.tol * 20, y1: click.y + u.tol * 20 })) {
    const l = lines[i] as Line;
    if (toSegment(click, l.a, l.b).d <= Math.max(u.tol, l.half)) return { kind: 'auf-linie' };
  }
  const all = [...lines, ...bridges, ...frame];
  const arr = arrange(all, u.tol);
  if (arr.tooMany) return { kind: 'zu-viele' };
  const edges = prune(arr);
  const pts = arr.verts.pts;
  const cs = cycles(pts, edges);
  const from = (h: number) => (h % 2 === 0 ? (edges[h >> 1] as Edge).u : (edges[h >> 1] as Edge).v);
  const polygon = (c: Cycle) => c.he.map((h) => pts[from(h)] as Point);
  const inBox = (b: Box, p: Point) => p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1;
  let outer: Cycle | null = null;
  for (const c of cs) {
    if (!(c.area > 0) || !inBox(c.box, click)) continue;
    if (outer && c.area >= outer.area) continue;
    if (liesIn(click, polygon(c))) outer = c;
  }
  if (!outer) return { kind: 'offen' };
  const kindOf = (h: number) => (edges[h >> 1] as Edge).kind;
  if (outer.he.some((h) => kindOf(h) === 'rahmen')) return { kind: 'rand' };
  const how = arr.verts.how;
  // the face's own walk, split at a vertex visited twice: the outer loop, and loops of outlines joined to it (holes)
  const walk = loops(
    outer.he.map(from),
    outer.he.map((h) => kindOf(h)),
  );
  const measured = walk.map((l) => ({ ...l, area: gaussArea(l.vs.map((v) => pts[v] as Point)) }));
  const main = measured.reduce((a, b) => (b.area > a.area ? b : a));
  const holes: { punkte: Point[]; how: ('endpunkt' | 'schnitt' | 'bogen')[]; bogen: boolean }[] = [];
  const asHole = (l: { vs: number[]; kinds: LineKind[] }) => {
    const vs = [...l.vs].reverse();
    holes.push({ punkte: vs.map((v) => pts[v] as Point), how: vs.map((v) => how[v] as 'endpunkt'), bogen: l.kinds.includes('bogen') });
  };
  for (const l of measured) if (l !== main && l.area < -1e-9) asHole(l);
  // outlines inside that touch the boundary nowhere: holes, unless they lie in a smaller face inside this one
  const outerPoly = main.vs.map((v) => pts[v] as Point);
  const onOuter = new Set(outer.he.map(from));
  const area = main.area;
  const face = outer;
  const within = (b: Box) => b.x0 >= face.box.x0 && b.x1 <= face.box.x1 && b.y0 >= face.box.y0 && b.y1 <= face.box.y1;
  const faces = cs.filter((d) => d !== face && d.area > 0 && d.area < area && within(d.box));
  for (const c of cs) {
    if (!(c.area < 0) || -c.area >= area) continue;
    if (!within(c.box)) continue;
    const v0 = from(c.he[0] as number);
    if (onOuter.has(v0)) continue;
    const p0 = pts[v0] as Point;
    if (!liesIn(p0, outerPoly)) continue;
    const deeper = faces.some((d) => d.area > -c.area + 1e-9 && inBox(d.box, p0) && liesIn(p0, polygon(d)));
    if (deeper) continue;
    for (const l of loops(
      c.he.map(from),
      c.he.map((h) => kindOf(h)),
    )) {
      if (gaussArea(l.vs.map((v) => pts[v] as Point)) < -1e-9) asHole(l);
    }
  }
  // the bridges on the boundary, a split one joined again
  const ring = main.vs.map((v) => pts[v] as Point);
  const bridgesOn: { a: Point; b: Point }[] = [];
  main.kinds.forEach((k, i) => {
    if (k !== 'bruecke') return;
    const a = ring[i] as Point;
    const b = ring[(i + 1) % ring.length] as Point;
    const last = bridgesOn[bridgesOn.length - 1];
    if (last && main.kinds[(i - 1 + ring.length) % ring.length] === 'bruecke' && distance(last.b, a) < 1e-9 && Math.abs(cross(last.b.x - last.a.x, last.b.y - last.a.y, b.x - a.x, b.y - a.y)) < 1e-6 * distance(last.a, last.b) * distance(a, b)) last.b = b;
    else bridgesOn.push({ a, b });
  });
  return { kind: 'raum', outer: ring, outerHow: main.vs.map((v) => how[v] as 'endpunkt'), outerKinds: main.kinds, holes, bridges: bridgesOn };
}

/** The polygon without corners on a straight run (a tick's or a T's point on a wall's face); corners on arcs stay. */
function simplify(pts: readonly Point[], how: readonly ('endpunkt' | 'schnitt' | 'bogen')[], kinds: readonly LineKind[]): { punkte: Point[]; how: ('endpunkt' | 'schnitt' | 'bogen')[]; bogen: boolean } {
  const keep: number[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i += 1) {
    const a = pts[(i - 1 + n) % n] as Point;
    const b = pts[i] as Point;
    const c = pts[(i + 1) % n] as Point;
    const la = distance(a, b);
    const lc = distance(b, c);
    const turn = Math.abs(cross(b.x - a.x, b.y - a.y, c.x - b.x, c.y - b.y)) / (la * lc || 1);
    const ahead = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) > 0;
    const arc = kinds[(i - 1 + n) % n] === 'bogen' || kinds[i] === 'bogen';
    if (!arc && ahead && turn < 1e-6) continue;
    keep.push(i);
  }
  return { punkte: keep.map((i) => pts[i] as Point), how: keep.map((i) => how[i] as 'endpunkt'), bogen: kinds.includes('bogen') };
}

const snapOf = (h: 'endpunkt' | 'schnitt' | 'bogen'): SnapKind | null => (h === 'bogen' ? null : h);

/** A length in words in the search's unit: „88,5 cm“, „1,01 m“, „1,135 m“; on paper „17,7 mm auf dem Papier“. */
export function openingWidthText(value: number, onPaper: boolean): string {
  if (onPaper) return `${(Math.round(value * 10) / 10).toFixed(1).replace('.', ',')} mm auf dem Papier`;
  if (value < 1) {
    const cm = Math.round(value * 1000) / 10;
    return `${Number.isInteger(cm) ? String(cm) : cm.toFixed(1).replace('.', ',')} cm`;
  }
  const mm = Math.round(value * 1000);
  return `${(mm / 1000).toFixed(mm % 10 === 0 ? 2 : 3).replace('.', ',')} m`;
}

/** The setting in words: „1,20 m“, „24 mm auf dem Papier“. */
export function gapText(value: number, onPaper: boolean): string {
  if (onPaper) return `${String(Math.round(value * 10) / 10).replace('.', ',')} mm auf dem Papier`;
  return `${(Math.round(value * 100) / 100).toFixed(2).replace('.', ',')} m`;
}

/** „2 Öffnungen überbrückt: 88,5 cm und 1,01 m“, „1 Öffnung überbrückt: 88,5 cm“, „keine Öffnung überbrückt“. */
export function bridgesSentence(widths: readonly number[], onPaper: boolean): string {
  if (widths.length === 0) return 'keine Öffnung überbrückt';
  const words = widths.map((w) => openingWidthText(w, onPaper));
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} und ${words[words.length - 1]}`;
  return `${widths.length === 1 ? '1 Öffnung' : `${widths.length} Öffnungen`} überbrückt: ${list}`;
}

/** The frame of the page and all its lines (the window that needs no edge of its own). */
function extentOf(model: PageModel, lines: readonly Line[]): Box {
  const [x0, y0, x1, y1] = model.sichtbar;
  const b = { x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) };
  for (const l of lines) {
    b.x0 = Math.min(b.x0, l.a.x, l.b.x);
    b.y0 = Math.min(b.y0, l.a.y, l.b.y);
    b.x1 = Math.max(b.x1, l.a.x, l.b.x);
    b.y1 = Math.max(b.y1, l.a.y, l.b.y);
  }
  return b;
}

/** The face around the click with openings up to `gap` (page units), growing the window while the face runs along its edge. */
function faceAround(lines: readonly Line[], all: Grid, extent: Box, click: Point, gap: number, u: Units, start: number): FaceIn {
  let half = Math.max(start, gap * 4);
  for (;;) {
    const box = { x0: click.x - half, y0: click.y - half, x1: click.x + half, y1: click.y + half };
    const covers = box.x0 <= extent.x0 && box.y0 <= extent.y0 && box.x1 >= extent.x1 && box.y1 >= extent.y1;
    const sub = covers ? lines : all.near(box).map((i) => lines[i] as Line);
    if (sub.length > MAX_PIECES) return { kind: 'zu-viele' };
    const r = faceIn(sub, covers ? null : box, click, gap, u);
    if (r.kind === 'rand' && !covers) {
      half *= 2;
      continue;
    }
    return r.kind === 'rand' ? { kind: 'offen' } : r;
  }
}

/**
 * The room around `click` on `model`'s page under `search`: the proposal, or why there is none (with the smallest gap
 * that would close one). Nothing throws.
 */
export function detectRoom(model: PageModel, click: Point, search: RoomSearch): RoomResult {
  const none = (grund: string, kleinsteLuecke: number | null = null): RoomNotFound => ({ ok: false, grund, kleinsteLuecke });
  if (!hasVectorGeometry(model)) return none(NO_GEOMETRY_ROOM);
  const u = unitsOf(model, search);
  const rule = BOUNDARY_RULE_WORD[search.linien];
  const lines = boundaryLines(model, search.linien, u.flatten);
  if (lines.length === 0) return none(`Auf der Seite gibt es keine durchgezogene Linie, die als Grenze zählt (${rule}). Eine andere Auswahl der Linien versuchen.`);
  if (!(search.luecke >= 0) || !Number.isFinite(search.luecke)) return none('Die Lücke fehlt oder ist keine Zahl ab 0.');
  const gap = u.fromSetting(search.luecke);
  const grid = new Grid(lines, cellFor(lines, u.tol * 8), u.tol);
  const extent = extentOf(model, lines);
  const start = 50 / 1000 / model.einheitMeter;
  const [sx0, sy0, sx1, sy1] = model.sichtbar;
  const sheet = Math.abs((sx1 - sx0) * (sy1 - sy0));
  type Try = { ok: true; found: RoomFound } | { ok: false; why: 'offen' | 'blatt' | 'wand' | 'auf-linie' | 'zu-viele'; holes?: number };
  const attempt = (g: number): Try => {
    const r = faceAround(lines, grid, extent, click, g, u, start);
    if (r.kind !== 'raum') return { ok: false, why: r.kind === 'auf-linie' ? 'auf-linie' : r.kind === 'zu-viele' ? 'zu-viele' : 'offen' };
    const shape = simplify(r.outer, r.outerHow, r.outerKinds);
    const area = Math.abs(gaussArea(shape.punkte));
    if (area > sheet * SHEET_SHARE) return { ok: false, why: 'blatt' };
    const holes = r.holes
      .map((h) => {
        const s = simplify(
          h.punkte,
          h.how,
          h.punkte.map(() => (h.bogen ? 'bogen' : 'linie')),
        );
        return { punkte: s.punkte, fang: s.how.map(snapOf), flaeche: Math.abs(gaussArea(s.punkte)), bogen: h.bogen };
      })
      .filter((h) => h.flaeche > 0)
      .sort((a, b) => b.flaeche - a.flaeche);
    const holeArea = holes.reduce((s, h) => s + h.flaeche, 0);
    if (holeArea > area * WALL_SHARE) return { ok: false, why: 'wand', holes: holes.length };
    const hinweise: string[] = [];
    let perimeter = 0;
    for (let i = 0; i < shape.punkte.length; i += 1) perimeter += distance(shape.punkte[i] as Point, shape.punkte[(i + 1) % shape.punkte.length] as Point);
    const width = u.toSetting((2 * area) / perimeter);
    if (width < (u.onPaper ? NARROW_PAPER_MM : NARROW_M)) {
      hinweise.push(`Die Fläche ist im Mittel nur ${openingWidthText(width, u.onPaper)} breit. Liegt der Klick in einer Wand? Dann den Vorschlag verwerfen.`);
    }
    return {
      ok: true,
      found: {
        ok: true,
        punkte: shape.punkte,
        fang: shape.how.map(snapOf),
        bruecken: r.bridges.map((b) => ({ von: b.a, bis: b.b, breite: u.toSetting(distance(b.a, b.b)) })),
        loecher: holes,
        bogenAngenaehert: shape.bogen || holes.some((h) => h.bogen),
        bogenRand: shape.bogen,
        flaeche: area,
        hinweise,
        durchOeffnung: null,
      },
    };
  };
  const limit = u.fromSetting(u.onPaper ? MAX_SEARCH_GAP_PAPER_MM : MAX_SEARCH_GAP_M);
  const first = attempt(gap);
  if (first.ok) {
    // an opening wider than the setting that the face reaches through (into the next room): said, with the gap that closes it
    const ring = first.found.punkte;
    const through = openings(lines, grid, limit, u.tol)
      .filter((c) => c.len > gap + u.tol)
      .filter((c) => {
        const mid = { x: (c.e.p.x + c.f.p.x) / 2, y: (c.e.p.y + c.f.p.y) / 2 };
        return liesIn(mid, ring) && ring.every((p, i) => toSegment(mid, p, ring[(i + 1) % ring.length] as Point).d > u.tol);
      })
      .map((c) => c.len);
    if (through.length === 0) return first.found;
    const narrowest = roundUp(u.toSetting(Math.min(...through)), u.toSetting(u.tol), u.onPaper);
    return {
      ...first.found,
      durchOeffnung: narrowest,
      hinweise: [
        ...first.found.hinweise,
        `Die Fläche reicht durch eine Öffnung, die breiter ist als die eingestellte Lücke (${gapText(search.luecke, u.onPaper)}), vielleicht in einen Nachbarraum. Mit einer Lücke von ${gapText(narrowest, u.onPaper)} wird die schmalste geschlossen.`,
      ],
    };
  }
  if (first.why === 'auf-linie') return none(ON_LINE);
  if (first.why === 'zu-viele') return none(`Um den Klick liegen mehr als ${String(MAX_PIECES).replace(/\B(?=(\d{3})+$)/g, '.')} Linienstücke; so viele verbindet die Raumerkennung nicht. Eine Auswahl mit weniger Linien versuchen oder die Fläche von Hand zeichnen.`);
  if (first.why === 'wand') return none(`Der Klick liegt in einer Wand: Die gefundene Grenze umschließt ${first.holes === 1 ? 'einen Raum, der' : `${first.holes} Räume, die`} in ihr ausgespart ${first.holes === 1 ? 'wäre' : 'wären'}. In den Raum klicken.`);
  const head = `Um den Klick schließt sich keine Grenze aus ${BOUNDARY_RULE_FROM[search.linien]} mit Öffnungen bis ${gapText(search.luecke, u.onPaper)}${first.why === 'blatt' ? ': Die nächste geschlossene Grenze umschließt mehr als die Hälfte des Blatts, das ist der Blattrand, kein Raum.' : '.'}`;
  // the smallest gap that would close a room: among the openings the page has, the narrowest with which it closes
  const widths = [...new Set(openings(lines, grid, limit, u.tol).map((c) => c.len).filter((l) => l > gap + u.tol))].sort((a, b) => a - b);
  let lo = 0;
  let hi = widths.length - 1;
  let found: number | null = null;
  if (widths.length > 0 && attempt((widths[hi] as number) + u.tol).ok) {
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (attempt((widths[mid] as number) + u.tol).ok) {
        found = widths[mid] as number;
        hi = mid - 1;
      } else lo = mid + 1;
    }
  }
  if (found !== null) {
    const v = u.toSetting(found);
    const setting = roundUp(v, u.toSetting(u.tol), u.onPaper);
    return none(`${head} Die kleinste Lücke, die den Raum schließen würde: ${gapText(setting, u.onPaper)}; eingestellt sind ${gapText(search.luecke, u.onPaper)}.`, setting);
  }
  return none(`${head} Auch mit Öffnungen bis ${gapText(u.onPaper ? MAX_SEARCH_GAP_PAPER_MM : MAX_SEARCH_GAP_M, u.onPaper)} schließt sich keine Grenze: Der Klick liegt außerhalb eines Raums, oder die Grenze hat eine Lücke, die keine Öffnung in einer Wand ist (geschlossen wird nur, wo eine Linie nach der Lücke in gleicher Richtung weitergeht und die andere Seite der Wand dieselbe Lücke hat).`);
}

/**
 * A gap as the setting says it (whole centimetres in the building, a tenth of a mm on paper), rounded up so that it
 * closes the opening: the bridge takes an opening up to the setting and the meeting tolerance, so what lies within half
 * that tolerance rounds down (1,51003 m measured from rounded coordinates is 1,51 m, not 1,52 m; 88,5 cm is 0,89 m).
 */
function roundUp(v: number, tol: number, onPaper: boolean): number {
  const step = onPaper ? 0.1 : 0.01;
  const n = Math.ceil((v - tol / 2) / step - 1e-9);
  return Math.round(Math.max(n, 1) * step * 1000) / 1000;
}
