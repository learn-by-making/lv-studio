import type { PageRect } from '../tool/comment.js';
import { distance, liesIn } from '../view/geometry.js';
import type { PageModel, Point } from '../view/types.js';

/**
 * „Gleiche finden“ (PW13): the planner frames one symbol on a page; this finds the places of the page (or of other pages)
 * where the same drawing stands again — moved, turned by any angle, scaled uniformly, or mirrored — and says how well each
 * one matches. Pure and in page units (PDF points, y up). It never counts: what it returns are **proposals**; count marks
 * arise only when the planner confirms them (`tool/symbol-count.ts`).
 *
 * Why not `symbols.ts`: that groups whole candidates — one block instance or one free path — by a signature of their
 * pairwise point distances. It needs the symbol to be one unit of the PDF (a door drawn as a leaf path and an arc path,
 * as on the example sheet, is two candidates there), and its signature is blind to rotation, scale and mirroring, so it
 * can neither say „gedreht 90°“ nor tell mirrored from not, nor give a quality. This search works on the lines inside the
 * planner's frame instead and recovers the transform itself; `symbols.ts` stays as it is for its own use.
 *
 * **What „gleich“ means here, testable:**
 * - **The template** is every segment of a drawn path (stroked or filled; a closed sub-path with its closing side)
 *   lying wholly inside the frame, end and control points. A segment that reaches over the frame (a wall running past
 *   the door) is foreign and left out, and the count of those is said. Text is not geometry and never part of it.
 * - **The transform** of a place is a similarity: it maps the template's longest segment (its anchor; a curve by its
 *   chord) onto a segment of the page of the same kind whose length is within `SCALE_RANGE` of it, end on end, in both
 *   directions, and once more mirrored — four tries per segment of the page. That gives the turn (any angle), the scale
 *   and whether it is mirrored.
 * - **The match** under a transform: the template's lines are sampled along their length (`SAMPLES_PER_DIAGONAL` per
 *   diagonal of the template); a sample counts as found where a line of the page passes within the tolerance
 *   (`STRICTNESS[…].abstand` of the template's diagonal, times the scale; never below `MIN_TOLERANCE`). `deckung` is the
 *   share of the template's line length found. Lines of the page lying wholly inside the found outline (the template's
 *   box carried over) but not on the template are **foreign**; `fremd` is their length as a share of the template's. A
 *   place is proposed when `deckung` is at least and `fremd` at most what the chosen strictness asks („streng · normal ·
 *   locker“, the planner's one control). So a symbol drawn as one path is found as one drawn in many strokes, and lines
 *   split differently still match — only the anchor must be one segment in both (see the limits).
 * - **One place, one proposal**: tries that land on the same place (closer than a quarter of the symbol's size) are one;
 *   the better match wins, at a tie the unmirrored one and the smaller turn. So a symbol that is its own mirror image is
 *   never called mirrored, and a symmetric one is not called turned by 180°.
 *
 * **Limits, said in the guide:** only vector drawings (a page without line work — a scan — is refused by name: no picture
 * search); the template's longest line must be one segment in each place too; foreign lines inside a found outline
 * (furniture, a dimension) lower its quality and can hide it; a different width with the same leaf thickness (not a
 * uniform scale) is told apart only where the difference exceeds the tolerance — at 1:50 a door 1,01 m against 88,5 cm
 * differs by 0,1 mm on paper in its leaf and is proposed as „Maßstab 1,14“; scales outside 0,5 to 2,0 are not searched;
 * a template of fewer than three straight segments (two with a curve among them), or one straight line however split, is
 * refused, and so is a search that would propose more than `MAX_FINDS` places on a page (the template is too plain to
 * mean one symbol). A dense page of 20 000 segments takes well under a second (`symbol-search.test.ts` says how long).
 */

/** The planner's one control: how close a place must come to the template. */
export type SearchStrictness = 'streng' | 'normal' | 'locker';
export const SEARCH_STRICTNESS: readonly SearchStrictness[] = ['streng', 'normal', 'locker'];

/**
 * Per strictness: `abstand`, the tolerance as a share of the template's diagonal (at 1:50 a door of 88,5 cm has a diagonal
 * of about 25 mm on paper: „normal“ allows 0,25 mm); `deckung`, the share of the template's line length that must be found;
 * `fremd`, the most foreign line length inside the found outline, as a share of the template's. Vorbelegt, not a rule.
 */
export const STRICTNESS: Readonly<Record<SearchStrictness, { abstand: number; deckung: number; fremd: number }>> = {
  streng: { abstand: 0.005, deckung: 0.99, fremd: 0.01 },
  normal: { abstand: 0.01, deckung: 0.97, fremd: 0.03 },
  locker: { abstand: 0.02, deckung: 0.9, fremd: 0.1 },
};

/** Scales searched: half to double the template's size. Outside, nothing is proposed. */
export const SCALE_RANGE = { min: 0.5, max: 2 } as const;
/** Fewer straight segments than this in the frame: the template is refused (a line or an angle is found at every corner, no symbol). */
export const MIN_TEMPLATE_SEGMENTS = 3;
/** With a curve among them, two segments suffice (a door drawn as a leaf line and its arc). */
export const MIN_TEMPLATE_SEGMENTS_WITH_CURVE = 2;
/** More segments than this in the frame: refused (the frame holds a piece of the plan, not one symbol). */
export const MAX_TEMPLATE_SEGMENTS = 400;
/** More places than this in one search: refused as a whole (the template is too plain). */
export const MAX_FINDS = 300;
/** The smallest tolerance in page units (≈ 0,035 mm): below it, rounding in the PDF would count as a difference. */
export const MIN_TOLERANCE = 0.1;
/** Samples per diagonal of the template along its lines. */
export const SAMPLES_PER_DIAGONAL = 32;
/** How closely a curve of the page is followed by straight pieces for the comparison, page units. */
const FLATTEN = 0.05;

export const NO_GEOMETRY = 'Die Seite hat keine Vektorgeometrie; auf einem Scan findet die Symbolsuche nichts.';
export const TOO_FEW_LINES = 'Das Symbol hat zu wenig Linien, um es sicher wiederzufinden.';

/** One segment, as end points (a line) or end and control points (a cubic Bézier). */
interface Seg {
  kurve: boolean;
  /** [von, bis] or [von, k1, k2, bis]. */
  p: Point[];
  /** Length along the segment (a curve: along its flattened form). */
  len: number;
}

const lerp = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

function bezier(p: readonly Point[], t: number): Point {
  const [a, b, c, d] = p as [Point, Point, Point, Point];
  const u = 1 - t;
  const w0 = u * u * u;
  const w1 = 3 * u * u * t;
  const w2 = 3 * u * t * t;
  const w3 = t * t * t;
  return { x: w0 * a.x + w1 * b.x + w2 * c.x + w3 * d.x, y: w0 * a.y + w1 * b.y + w2 * c.y + w3 * d.y };
}

const at = (s: Seg, t: number): Point => (s.kurve ? bezier(s.p, t) : lerp(s.p[0] as Point, s.p[1] as Point, t));
const first = (s: Seg): Point => s.p[0] as Point;
const last = (s: Seg): Point => s.p[s.p.length - 1] as Point;

/** A curve as straight pieces within `FLATTEN` (by halving until flat), its points from start to end. */
function flatten(s: Seg): Point[] {
  if (!s.kurve) return [first(s), last(s)];
  const out: Point[] = [first(s)];
  const piece = (t0: number, t1: number, depth: number) => {
    const a = bezier(s.p, t0);
    const b = bezier(s.p, t1);
    const m = bezier(s.p, (t0 + t1) / 2);
    const chord = distance(a, b);
    const off = chord === 0 ? distance(a, m) : Math.abs((b.x - a.x) * (a.y - m.y) - (a.x - m.x) * (b.y - a.y)) / chord;
    if (depth >= 12 || (off <= FLATTEN && depth >= 2)) {
      out.push(b);
      return;
    }
    piece(t0, (t0 + t1) / 2, depth + 1);
    piece((t0 + t1) / 2, t1, depth + 1);
  };
  piece(0, 1, 0);
  return out;
}

function lengthOf(s: Seg): number {
  const pts = flatten(s);
  let l = 0;
  for (let i = 1; i < pts.length; i += 1) l += distance(pts[i - 1] as Point, pts[i] as Point);
  return l;
}

/** Every segment the page draws (stroked or filled paths; a closed sub-path with its closing side), with its path's id. */
function segmentsOf(model: PageModel): Seg[] {
  const out: Seg[] = [];
  for (const path of model.pfade) {
    if (!path.strich && !path.fuellung) continue;
    for (const t of path.teilpfade) {
      let from = t.start;
      for (const s of t.segmente) {
        const seg: Seg = s.art === 'linie' ? { kurve: false, p: [s.von, s.bis], len: 0 } : { kurve: true, p: [s.von, s.k1, s.k2, s.bis], len: 0 };
        seg.len = lengthOf(seg);
        if (seg.len > 1e-9) out.push(seg);
        from = s.bis;
      }
      if (t.geschlossen && t.segmente.length > 0 && distance(from, t.start) > 1e-9) out.push({ kurve: false, p: [from, t.start], len: distance(from, t.start) });
    }
  }
  return out;
}

/** Whether the page has line work at all (a scan has none: only a picture). */
export function hasVectorGeometry(model: PageModel): boolean {
  return model.pfade.some((p) => (p.strich || p.fuellung) && p.teilpfade.some((t) => t.segmente.length > 0));
}

const inside = (r: PageRect, p: Point): boolean => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1;

/** The rectangle around points. */
function boxOf(points: readonly Point[]): PageRect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x0, y0, x1, y1 };
}

/** A sample of the template: a point on its lines and the line length it stands for. */
interface Sample {
  p: Point;
  w: number;
}

/** What the planner framed, cleaned: the segments wholly inside the frame, their box, their samples. */
export interface SymbolTemplate {
  seite: number;
  /** The frame the planner drew (normalised). */
  rahmen: PageRect;
  /** The box of the template's own lines (the outline carried to each place). */
  umriss: PageRect;
  /** The middle of that box: where a count mark of the template stands. */
  mitte: Point;
  /** The box's diagonal, page units (the measure of the tolerance). */
  diagonale: number;
  /** Segments in the template. */
  segmente: number;
  /** Segments that reach over the frame: foreign, left out. */
  abgeschnitten: number;
  /** Total line length, page units. */
  laenge: number;
  /** @internal */
  readonly teile: readonly Seg[];
  /** @internal the anchor: the longest segment (a curve by its chord). */
  readonly anker: Seg;
  /** @internal samples in the order they are checked (spread over the template, far from the anchor first). */
  readonly proben: readonly Sample[];
}

export type TemplateResult = { ok: true; vorlage: SymbolTemplate } | { ok: false; grund: string };

const chord = (s: Seg): number => distance(first(s), last(s));

/** The template from what the planner framed on a page; refused with one sentence when it cannot mean one symbol. */
export function symbolTemplate(model: PageModel, frame: PageRect): TemplateResult {
  const r: PageRect = { x0: Math.min(frame.x0, frame.x1), y0: Math.min(frame.y0, frame.y1), x1: Math.max(frame.x0, frame.x1), y1: Math.max(frame.y0, frame.y1) };
  if (!hasVectorGeometry(model)) return { ok: false, grund: NO_GEOMETRY };
  const all = segmentsOf(model);
  const teile: Seg[] = [];
  let cut = 0;
  for (const s of all) {
    const n = s.p.filter((p) => inside(r, p)).length;
    if (n === s.p.length) teile.push(s);
    else if (n > 0) cut += 1;
    else {
      // both ends outside, but crossing the frame: foreign as well
      const b = boxOf(s.p);
      if (b.x0 <= r.x1 && b.x1 >= r.x0 && b.y0 <= r.y1 && b.y1 >= r.y0 && flatten(s).some((p, i, pts) => i > 0 && segmentCrossesRect(pts[i - 1] as Point, p, r))) cut += 1;
    }
  }
  if (teile.length === 0) {
    const picture = model.bilder.some((b) => b.rahmen.minX <= r.x1 && b.rahmen.maxX >= r.x0 && b.rahmen.minY <= r.y1 && b.rahmen.maxY >= r.y0);
    return { ok: false, grund: picture ? `Im Rahmen liegt keine Linie, nur ein Bild. ${NO_GEOMETRY}` : 'Im Rahmen liegt keine Linie ganz; das Symbol bilden nur Linien, die ganz im Rahmen liegen.' };
  }
  if (teile.length > MAX_TEMPLATE_SEGMENTS) return { ok: false, grund: `Im Rahmen liegen ${teile.length} Linien; ein Symbol hat hier höchstens ${MAX_TEMPLATE_SEGMENTS}. Den Rahmen enger um ein Symbol ziehen.` };
  if (teile.length < (teile.some((s) => s.kurve) ? MIN_TEMPLATE_SEGMENTS_WITH_CURVE : MIN_TEMPLATE_SEGMENTS)) return { ok: false, grund: TOO_FEW_LINES };
  const points = teile.flatMap((s) => flatten(s));
  const umriss = boxOf(points);
  const diagonale = Math.hypot(umriss.x1 - umriss.x0, umriss.y1 - umriss.y0);
  if (!(diagonale > MIN_TOLERANCE * 10) || straight(points, diagonale)) return { ok: false, grund: TOO_FEW_LINES };
  const anker = teile.reduce((a, b) => (chord(b) > chord(a) ? b : a));
  if (!(chord(anker) > 0)) return { ok: false, grund: TOO_FEW_LINES };
  const laenge = teile.reduce((s, x) => s + x.len, 0);
  return {
    ok: true,
    vorlage: {
      seite: model.seite,
      rahmen: r,
      umriss,
      mitte: { x: (umriss.x0 + umriss.x1) / 2, y: (umriss.y0 + umriss.y1) / 2 },
      diagonale,
      segmente: teile.length,
      abgeschnitten: cut,
      laenge,
      teile,
      anker,
      proben: samplesOf(teile, anker, diagonale),
    },
  };
}

/** Whether all points lie on one straight line (within a thousandth of the extent): one line, split or not, is no symbol. */
function straight(points: readonly Point[], extent: number): boolean {
  let a = points[0] as Point;
  let b = a;
  let best = 0;
  for (const p of points) {
    const d = distance(a, p);
    if (d > best) {
      best = d;
      b = p;
    }
  }
  a = b;
  best = 0;
  for (const p of points) {
    const d = distance(a, p);
    if (d > best) {
      best = d;
      b = p;
    }
  }
  if (best === 0) return true;
  return points.every((p) => Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / best <= extent * 1e-3);
}

function segmentCrossesRect(a: Point, b: Point, r: PageRect): boolean {
  if (inside(r, a) || inside(r, b)) return true;
  const edges: [Point, Point][] = [
    [{ x: r.x0, y: r.y0 }, { x: r.x1, y: r.y0 }],
    [{ x: r.x1, y: r.y0 }, { x: r.x1, y: r.y1 }],
    [{ x: r.x1, y: r.y1 }, { x: r.x0, y: r.y1 }],
    [{ x: r.x0, y: r.y1 }, { x: r.x0, y: r.y0 }],
  ];
  return edges.some(([c, d]) => crosses(a, b, c, d));
}

function crosses(a: Point, b: Point, c: Point, d: Point): boolean {
  const o = (p: Point, q: Point, s: Point) => Math.sign((q.x - p.x) * (s.y - p.y) - (q.y - p.y) * (s.x - p.x));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
}

/** The samples of the template, ordered so a wrong place fails early: round the segments, the farthest from the anchor first. */
function samplesOf(teile: readonly Seg[], anker: Seg, diagonale: number): Sample[] {
  const step = diagonale / SAMPLES_PER_DIAGONAL;
  const mid = at(anker, 0.5);
  const per = teile
    .map((s) => {
      const n = Math.max(1, Math.ceil(s.len / step));
      const list: Sample[] = [];
      for (let i = 0; i < n; i += 1) list.push({ p: at(s, (i + 0.5) / n), w: s.len / n });
      return { d: distance(at(s, 0.5), mid), list };
    })
    .sort((a, b) => b.d - a.d);
  const out: Sample[] = [];
  const count = per.reduce((s, x) => s + x.list.length, 0);
  for (let k = 0; out.length < count; k += 1) {
    for (const s of per) {
      // spread along a segment too: its middle first, then outwards
      const i = spreadIndex(k, s.list.length);
      if (i !== null) out.push(s.list[i] as Sample);
    }
  }
  return out;
}

/** The k-th index of n taken in the order middle, then alternately outwards; `null` when k ≥ n. */
function spreadIndex(k: number, n: number): number | null {
  if (k >= n) return null;
  const m = Math.floor(n / 2);
  const off = Math.ceil(k / 2);
  return k % 2 === 1 ? m - off : m + off >= n ? m - off : m + off;
}

/* ---------- the page as a grid of straight pieces ---------- */

interface Piece {
  a: Point;
  b: Point;
  seg: number;
}

/** The page's lines as straight pieces in cells of side `cell`, for „is a line within the tolerance here?“. */
class PieceGrid {
  readonly pieces: Piece[] = [];
  private readonly cells = new Map<number, number[]>();
  constructor(
    readonly segs: readonly Seg[],
    readonly cell: number,
  ) {
    segs.forEach((s, i) => {
      const pts = flatten(s);
      for (let k = 1; k < pts.length; k += 1) this.add({ a: pts[k - 1] as Point, b: pts[k] as Point, seg: i });
    });
  }
  private key(i: number, j: number): number {
    return (i + 1048576) * 2097152 + (j + 1048576);
  }
  private add(p: Piece): void {
    const id = this.pieces.push(p) - 1;
    const c = this.cell;
    const x0 = Math.min(p.a.x, p.b.x);
    const x1 = Math.max(p.a.x, p.b.x);
    const i0 = Math.floor(x0 / c);
    const i1 = Math.floor(x1 / c);
    for (let i = i0; i <= i1; i += 1) {
      // the piece's y-range within this column
      let ya: number;
      let yb: number;
      if (p.b.x === p.a.x) {
        ya = p.a.y;
        yb = p.b.y;
      } else {
        const lo = Math.max(x0, i * c);
        const hi = Math.min(x1, (i + 1) * c);
        const y = (x: number) => p.a.y + ((p.b.y - p.a.y) * (x - p.a.x)) / (p.b.x - p.a.x);
        ya = y(lo);
        yb = y(hi);
      }
      const j0 = Math.floor(Math.min(ya, yb) / c);
      const j1 = Math.floor(Math.max(ya, yb) / c);
      for (let j = j0; j <= j1; j += 1) {
        const k = this.key(i, j);
        const list = this.cells.get(k);
        if (list) list.push(id);
        else this.cells.set(k, [id]);
      }
    }
  }
  /** Whether a piece passes within `tol` of `q` (`tol` at most a cell). */
  near(q: Point, tol: number): boolean {
    const c = this.cell;
    for (let i = Math.floor((q.x - tol) / c); i <= Math.floor((q.x + tol) / c); i += 1) {
      for (let j = Math.floor((q.y - tol) / c); j <= Math.floor((q.y + tol) / c); j += 1) {
        const list = this.cells.get(this.key(i, j));
        if (!list) continue;
        for (const id of list) {
          const p = this.pieces[id] as Piece;
          if (pieceDistance(q, p.a, p.b) <= tol) return true;
        }
      }
    }
    return false;
  }
  /** The segments with a piece in the cells over `r`. */
  segmentsIn(r: PageRect): Set<number> {
    const c = this.cell;
    const out = new Set<number>();
    for (let i = Math.floor(r.x0 / c); i <= Math.floor(r.x1 / c); i += 1) {
      for (let j = Math.floor(r.y0 / c); j <= Math.floor(r.y1 / c); j += 1) {
        for (const id of this.cells.get(this.key(i, j)) ?? []) out.add((this.pieces[id] as Piece).seg);
      }
    }
    return out;
  }
}

function pieceDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  if (len === 0) return distance(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/* ---------- the transforms and the search ---------- */

/** A similarity: x' = a·x + c·y + e, y' = b·x + d·y + f, with (a, b) = s·(cos, sin) and, mirrored, (c, d) = (b, −a). */
interface Similarity {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
  gespiegelt: boolean;
}

const move = (t: Similarity, p: Point): Point => ({ x: t.a * p.x + t.c * p.y + t.e, y: t.b * p.x + t.d * p.y + t.f });

/** The similarity that takes `p0`→`q0` and `p1`→`q1`, mirrored or not. */
function similarity(p0: Point, p1: Point, q0: Point, q1: Point, mirrored: boolean): Similarity | null {
  const ux = p1.x - p0.x;
  const uy = mirrored ? -(p1.y - p0.y) : p1.y - p0.y;
  const vx = q1.x - q0.x;
  const vy = q1.y - q0.y;
  const n = ux * ux + uy * uy;
  if (n === 0) return null;
  // α = v / u as complex numbers (u conjugated when mirrored)
  const a = (vx * ux + vy * uy) / n;
  const b = (vy * ux - vx * uy) / n;
  const t: Similarity = mirrored ? { a, b, c: b, d: -a, e: 0, f: 0, gespiegelt: true } : { a, b, c: -b, d: a, e: 0, f: 0, gespiegelt: false };
  const m = move(t, p0);
  t.e = q0.x - m.x;
  t.f = q0.y - m.y;
  return t;
}

/** One place where the template stands again: a proposal, never a count. */
export interface SymbolFind {
  seite: number;
  /** Where a count mark of it would stand: the middle of its outline. */
  mitte: Point;
  /** The template's box carried to this place: four corners. */
  umriss: [Point, Point, Point, Point];
  /** Turn in degrees, counter-clockwise on the page, −180 < drehung ≤ 180 (for a mirrored one: after mirroring across the page's horizontal). */
  drehung: number;
  /** Uniform scale against the template. */
  massstab: number;
  gespiegelt: boolean;
  /** Share of the template's line length found here, 0…1. */
  deckung: number;
  /** Foreign line length wholly inside the outline, as a share of the template's (0 = none). */
  fremd: number;
  /** One number for the match: `deckung − fremd`, 0…1. */
  guete: number;
  /** This is the framed symbol itself. */
  vorlage: boolean;
}

export interface PageSearch {
  seite: number;
  funde: SymbolFind[];
  /** The page has no line work (a scan): not searched. */
  ohneGeometrie: boolean;
  /** More than `MAX_FINDS` places: the search stopped; nothing of it is proposed. */
  zuViele: boolean;
}

const degrees = (t: Similarity): number => {
  const d = (Math.atan2(t.b, t.a) * 180) / Math.PI;
  const r = Math.round(d * 10) / 10;
  return r <= -180 ? r + 360 : r;
};

/**
 * The places of `model`'s page where `template` stands again, best first in reading order (top to bottom, left to right).
 * On the template's own page the template itself is among them (`vorlage`). Nothing throws.
 */
export function findSymbol(template: SymbolTemplate, model: PageModel, strictness: SearchStrictness = 'normal'): PageSearch {
  const none: PageSearch = { seite: model.seite, funde: [], ohneGeometrie: false, zuViele: false };
  if (!hasVectorGeometry(model)) return { ...none, ohneGeometrie: true };
  const rule = STRICTNESS[strictness];
  const segs = segmentsOf(model);
  const tolOf = (s: number) => Math.max(MIN_TOLERANCE, rule.abstand * template.diagonale * s);
  const cell = Math.max(2 * tolOf(SCALE_RANGE.max), template.diagonale / 8);
  const grid = new PieceGrid(segs, cell);
  const anchor = template.anker;
  const len = chord(anchor);
  const [a0, a1] = [first(anchor), last(anchor)];
  const total = template.proben.reduce((s, x) => s + x.w, 0);
  const corners = [
    { x: template.umriss.x0, y: template.umriss.y0 },
    { x: template.umriss.x1, y: template.umriss.y0 },
    { x: template.umriss.x1, y: template.umriss.y1 },
    { x: template.umriss.x0, y: template.umriss.y1 },
  ];
  // the template's own pieces, for „is this line of the page on the template?“
  const ownPieces: [Point, Point][] = template.teile.flatMap((s) => {
    const pts = flatten(s);
    return pts.slice(1).map((p, i) => [pts[i] as Point, p] as [Point, Point]);
  });
  const finds: SymbolFind[] = [];
  const radius = (f: SymbolFind) => 0.25 * template.diagonale * f.massstab;
  const better = (x: SymbolFind, y: SymbolFind): boolean => {
    if (Math.abs(x.guete - y.guete) > 0.01) return x.guete > y.guete;
    if (x.gespiegelt !== y.gespiegelt) return !x.gespiegelt;
    if (Math.abs(Math.abs(x.drehung) - Math.abs(y.drehung)) > 0.5) return Math.abs(x.drehung) < Math.abs(y.drehung);
    return Math.abs(x.massstab - 1) < Math.abs(y.massstab - 1);
  };
  for (let i = 0; i < segs.length; i += 1) {
    const s = segs[i] as Seg;
    if (s.kurve !== anchor.kurve) continue;
    const l = chord(s);
    if (l < len * SCALE_RANGE.min * 0.999 || l > len * SCALE_RANGE.max * 1.001) continue;
    const [b0, b1] = [first(s), last(s)];
    for (const mirrored of [false, true]) {
      for (const [q0, q1] of [
        [b0, b1],
        [b1, b0],
      ] as [Point, Point][]) {
        const t = similarity(a0, a1, q0, q1, mirrored);
        if (!t) continue;
        const scale = Math.hypot(t.a, t.b);
        const tol = tolOf(scale);
        // the template's lines found along the page's
        let missed = 0;
        const allowed = (1 - rule.deckung) * total;
        let failed = false;
        for (const sample of template.proben) {
          if (grid.near(move(t, sample.p), tol)) continue;
          missed += sample.w;
          if (missed > allowed + 1e-12) {
            failed = true;
            break;
          }
        }
        if (failed) continue;
        const deckung = 1 - missed / total;
        // foreign lines wholly inside the outline here
        const outline = corners.map((p) => move(t, p)) as [Point, Point, Point, Point];
        const fremd = foreignShare(outline, tol, grid, ownPieces, t, template, scale);
        if (fremd > rule.fremd + 1e-12) continue;
        const mitte = move(t, template.mitte);
        const f: SymbolFind = {
          seite: model.seite,
          mitte,
          umriss: outline,
          drehung: degrees(t),
          massstab: scale,
          gespiegelt: t.gespiegelt,
          deckung,
          fremd,
          guete: Math.max(0, Math.min(1, deckung - fremd)),
          vorlage: model.seite === template.seite && distance(mitte, template.mitte) <= tol && Math.abs(scale - 1) < 1e-3,
        };
        const same = finds.findIndex((g) => distance(g.mitte, f.mitte) < Math.max(radius(g), radius(f)));
        if (same >= 0) {
          if (better(f, finds[same] as SymbolFind)) finds[same] = { ...f, vorlage: f.vorlage || (finds[same] as SymbolFind).vorlage };
          else if (f.vorlage) finds[same] = { ...(finds[same] as SymbolFind), vorlage: true };
          continue;
        }
        finds.push(f);
        if (finds.length > MAX_FINDS) return { ...none, zuViele: true };
      }
    }
  }
  // the template itself is never „turned“ or „mirrored“ against itself
  const out = finds.map((f) => (f.vorlage ? { ...f, drehung: 0, massstab: 1, gespiegelt: false } : f));
  out.sort((x, y) => (Math.abs(y.mitte.y - x.mitte.y) > template.diagonale / 2 ? y.mitte.y - x.mitte.y : x.mitte.x - y.mitte.x));
  return { ...none, funde: out };
}

/** The length of the page's lines lying wholly inside `outline` (grown by `tol`) and not on the template there, as a share of the template's length there. */
function foreignShare(outline: readonly Point[], tol: number, grid: PieceGrid, own: readonly [Point, Point][], t: Similarity, template: SymbolTemplate, scale: number): number {
  const box = boxOf(outline);
  const grown = growPolygon(outline, tol);
  const step = (template.diagonale * scale) / SAMPLES_PER_DIAGONAL;
  // the template's pieces carried here, inverted once: a page point is on the template when its image back is near an own piece
  const det = t.a * t.d - t.b * t.c;
  const back = (p: Point): Point => {
    const x = p.x - t.e;
    const y = p.y - t.f;
    return { x: (t.d * x - t.c * y) / det, y: (-t.b * x + t.a * y) / det };
  };
  const ownTol = tol / scale;
  let foreign = 0;
  for (const id of grid.segmentsIn({ x0: box.x0 - tol, y0: box.y0 - tol, x1: box.x1 + tol, y1: box.y1 + tol })) {
    const s = grid.segs[id] as Seg;
    if (!s.p.every((p) => liesIn(p, grown))) continue;
    const n = Math.max(1, Math.ceil(s.len / step));
    for (let i = 0; i < n; i += 1) {
      const q = back(at(s, (i + 0.5) / n));
      if (!own.some(([a, b]) => pieceDistance(q, a, b) <= ownTol)) foreign += s.len / n;
    }
  }
  return foreign / (template.laenge * scale);
}

/** A convex polygon grown outwards by `d` (each corner pushed away from the middle). */
function growPolygon(pts: readonly Point[], d: number): Point[] {
  const c = { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
  return pts.map((p) => {
    const l = distance(p, c);
    return l === 0 ? p : { x: p.x + ((p.x - c.x) / l) * d * Math.SQRT2, y: p.y + ((p.y - c.y) / l) * d * Math.SQRT2 };
  });
}

/* ---------- in words ---------- */

const de = (n: number, digits: number): string => n.toFixed(digits).replace('.', ',');

/** How a place differs from the template, in words: „Vorlage“, „gedreht 90°“, „Maßstab 1,14“, „gespiegelt“; empty: the same. */
export function findDifference(f: SymbolFind): string[] {
  if (f.vorlage) return ['Vorlage'];
  const out: string[] = [];
  if (f.gespiegelt) out.push('gespiegelt');
  else if (Math.abs(f.drehung) >= 0.5) out.push(`gedreht ${de(Math.round(Math.abs(f.drehung)), 0)}°${f.drehung < 0 ? ' im Uhrzeigersinn' : ''}`);
  if (Math.abs(f.massstab - 1) >= 0.005) out.push(`Maßstab ${de(f.massstab, 2)}`);
  return out;
}

/** The match in words: „97 % der Linien getroffen, keine fremden Linien“. */
export function findQuality(f: SymbolFind): string {
  const hit = `${Math.round(f.deckung * 100)} % der Linien getroffen`;
  const foreign = f.fremd < 0.005 ? 'keine fremden Linien' : `fremde Linien im Umriss: ${Math.round(f.fremd * 100)} % der Linienlänge`;
  return `${hit}, ${foreign}`;
}

/** How the comparison was made, in one sentence for the panel (the strictness's numbers). */
export function strictnessSentence(s: SearchStrictness): string {
  const r = STRICTNESS[s];
  return `Gesucht wird gedreht in jedem Winkel, gespiegelt und im Maßstab ${de(SCALE_RANGE.min, 1)} bis ${de(SCALE_RANGE.max, 1)}; eine Stelle gilt als gleich, wenn mindestens ${Math.round(r.deckung * 100)} % der Linien der Vorlage auf ${de(r.abstand * 100, 1)} % ihrer Diagonale genau getroffen sind und höchstens ${Math.round(r.fremd * 100)} % fremde Linien im Umriss liegen.`;
}
