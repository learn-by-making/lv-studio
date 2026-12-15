import { toWinAnsi, widthOf } from '@lv-studio/pdf';
import type { Point } from '../view/types.js';

/**
 * A small vector PDF writer: hand-written objects with a correct xref table, and `Pen`, which writes a page's
 * content stream — line widths, dash patterns, grey, lines, rectangles, circular arcs as Bézier curves, hatching
 * already cut to its rectangle, and Helvetica text (WinAnsi, with widths, turned, with a raised small „5“).
 * Everything stays real vector content that `planView` reads back: no clipping path, no image, no embedded font
 * (the reader does not apply a clip, so hatching is cut here, in numbers).
 *
 * It draws the example plan of the PDF tool (`sheet.ts`) and the test fixtures (`test-data/pdf-build.ts` passes it
 * on). Coordinates are PDF points (1/72 inch, y up), rounded to four decimals as they are written, so a point
 * computed again elsewhere with `rounded()` is exactly the one in the file.
 */

export type PlanPdfObject = string | { dict: string; daten: Uint8Array | string };

/** A string as Latin-1 bytes (WinAnsi agrees for ä ö ü ß ² é). */
export function latin1Bytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c > 255) throw new Error(`Zeichen ${s[i]} nicht in Latin-1`);
    out[i] = c;
  }
  return out;
}

/** Objects numbered 1…n in the order given; object 1 is the catalog. */
export function buildPdf(objects: readonly PlanPdfObject[]): Uint8Array {
  const pieces: Uint8Array[] = [];
  let lengthValue = 0;
  const write = (b: Uint8Array | string) => {
    const bytes = typeof b === 'string' ? latin1Bytes(b) : b;
    pieces.push(bytes);
    lengthValue += bytes.length;
  };
  write('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n');
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(lengthValue);
    write(`${i + 1} 0 obj\n`);
    if (typeof o === 'string') write(`${o}\n`);
    else {
      const data = typeof o.daten === 'string' ? latin1Bytes(o.daten) : o.daten;
      const dict = o.dict.replace(/>>\s*$/, '');
      write(`${dict} /Length ${data.length} >>\nstream\n`);
      write(data);
      write('\nendstream\n');
    }
    write('endobj\n');
  });
  const xref = lengthValue;
  write(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (const off of offsets) write(`${String(off).padStart(10, '0')} 00000 n \n`);
  write(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(lengthValue);
  let p = 0;
  for (const t of pieces) {
    out.set(t, p);
    p += t.length;
  }
  return out;
}

/** PDF points per millimetre on paper. */
export const PT_PER_MM = 72 / 25.4;

/** A number as it is written: four decimals. */
export const rounded = (n: number): number => Math.round(n * 1e4) / 1e4 + 0;
const num = (n: number): string => String(rounded(n));
const pt = (p: Point): string => `${num(p.x)} ${num(p.y)}`;

/** The two fonts of a page: `F1` Helvetica, `F2` Helvetica-Bold. */
export type PenFont = 'F1' | 'F2';

/** A font dictionary for Helvetica or Helvetica-Bold in WinAnsi, with its widths, so a reader knows each run's length. */
export function helveticaFont(bold: boolean): string {
  const widths: number[] = [];
  for (let c = 32; c <= 255; c += 1) widths.push(widthOf(String.fromCharCode(c), bold, 1000));
  return `<< /Type /Font /Subtype /Type1 /BaseFont /${bold ? 'Helvetica-Bold' : 'Helvetica'} /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 255 /Widths [${widths.join(' ')}] >>`;
}

/** Text in WinAnsi; a character the encoding has no place for is refused, never written as „?“. */
export function winAnsi(text: string): string {
  const encoded = toWinAnsi(text);
  for (let i = 0; i < encoded.length; i += 1) {
    if (encoded[i] === '?' && text[i] !== '?') throw new Error(`Zeichen ${text[i]} hat in WinAnsi keinen Platz`);
  }
  return encoded;
}

/** The width of a text in points at `size` (Helvetica, or Helvetica-Bold for `F2`). */
export const textWidthPt = (text: string, size: number, font: PenFont = 'F1'): number => widthOf(winAnsi(text), font === 'F2', size);

export interface TextOptions {
  font?: PenFont;
  /** Degrees, counter-clockwise; 90 reads from bottom to top. */
  angle?: number;
  /** Where (x, y) is on the baseline: the start, the middle or the end of the text. */
  align?: 'left' | 'center' | 'right';
  /** A raised small figure after the text (the half centimetre of a dimension, „88“ + „5“): its own run. */
  sup?: string;
}

/** The size and rise of a raised figure, relative to the text it follows. */
export const SUP_SIZE = 0.62;
export const SUP_RISE = 0.42;

/** A rectangle, normalised (x0 < x1, y0 < y1). */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * The parallel lines of a hatch inside a rectangle, already cut to it. `spacing` is the distance between the
 * lines, `angle` 45 (rising) or 135 (falling); lines lie on a grid anchored at the page's origin, so the hatch of
 * two rectangles side by side runs on without a step.
 */
export function hatchLines(box: Box, spacing: number, angle: 45 | 135, offset = 0): [Point, Point][] {
  const s = spacing * Math.SQRT2;
  const out: [Point, Point][] = [];
  const eps = 1e-9;
  // 45°: y = x − c (c = x − y);  135°: y = c − x (c = x + y)
  const cMin = angle === 45 ? box.x0 - box.y1 : box.x0 + box.y0;
  const cMax = angle === 45 ? box.x1 - box.y0 : box.x1 + box.y1;
  for (let k = Math.ceil((cMin - offset) / s); k * s + offset <= cMax; k += 1) {
    const c = k * s + offset;
    const lo = angle === 45 ? Math.max(box.x0, box.y0 + c) : Math.max(box.x0, c - box.y1);
    const hi = angle === 45 ? Math.min(box.x1, box.y1 + c) : Math.min(box.x1, c - box.y0);
    if (hi - lo <= eps) continue;
    const y = (x: number) => (angle === 45 ? x - c : c - x);
    out.push([
      { x: lo, y: y(lo) },
      { x: hi, y: y(hi) },
    ]);
  }
  return out;
}

/**
 * A zigzag across a band (insulation): from one long edge to the other and back, `pitch` apart along the band.
 * `along` names the band's long direction.
 */
export function zigzag(box: Box, pitch: number, along: 'x' | 'y'): Point[] {
  const [a0, a1, b0, b1] = along === 'x' ? [box.x0, box.x1, box.y0, box.y1] : [box.y0, box.y1, box.x0, box.x1];
  const points: Point[] = [];
  const at = (a: number, b: number): Point => (along === 'x' ? { x: a, y: b } : { x: b, y: a });
  let a = a0;
  let up = false;
  points.push(at(a0, b0));
  while (a + pitch / 2 < a1 - 1e-9) {
    a += pitch / 2;
    up = !up;
    points.push(at(a, up ? b1 : b0));
  }
  // the last piece ends on the band's end, part of the way across
  const rest = a1 - a;
  if (rest > 1e-9) {
    const t = rest / (pitch / 2);
    const from = up ? b1 : b0;
    const to = up ? b0 : b1;
    points.push(at(a1, from + (to - from) * t));
  }
  return points;
}

/** The control points of a circular arc of at most 90° as one cubic Bézier. */
function arcPiece(c: Point, r: number, a0: number, a1: number): [Point, Point, Point] {
  const k = (4 / 3) * Math.tan((a1 - a0) / 4);
  const p0 = { x: c.x + r * Math.cos(a0), y: c.y + r * Math.sin(a0) };
  const p3 = { x: c.x + r * Math.cos(a1), y: c.y + r * Math.sin(a1) };
  return [
    { x: p0.x - k * r * Math.sin(a0), y: p0.y + k * r * Math.cos(a0) },
    { x: p3.x + k * r * Math.sin(a1), y: p3.y - k * r * Math.cos(a1) },
    p3,
  ];
}

/**
 * Writes a content stream. Line width, dash and grey are written only when they change. Paths are built with
 * `move`, `line`, `curve`, `rect`, `arc`, `circle` and painted with `stroke`, `fill` or `fillStroke`; the
 * shortcuts `segment`, `polyline`, `polygon` paint at once.
 */
export class Pen {
  private readonly out: string[] = [];
  private width: number | null = null;
  private dashes = '';
  private strokeGrey = 0;
  private fillGrey = 0;
  private current: Point | null = null;

  /** A comment line in the stream (ASCII only). */
  note(text: string): this {
    this.out.push(`% ${text.replace(/[^\x20-\x7e]/g, '_')}`);
    return this;
  }

  /** Line width in points. */
  lineWidth(w: number): this {
    if (this.width !== w) {
      this.out.push(`${num(w)} w`);
      this.width = w;
    }
    return this;
  }

  /** Dash pattern in points; `null` or `[]`: solid. */
  dash(pattern: readonly number[] | null): this {
    const key = pattern && pattern.length > 0 ? pattern.map(num).join(' ') : '';
    if (key !== this.dashes) {
      this.out.push(`[${key}] 0 d`);
      this.dashes = key;
    }
    return this;
  }

  /** Grey of lines and fills, 0 black … 1 white. */
  grey(stroke: number, fill = stroke): this {
    if (stroke !== this.strokeGrey) this.out.push(`${num(stroke)} G`);
    if (fill !== this.fillGrey) this.out.push(`${num(fill)} g`);
    this.strokeGrey = stroke;
    this.fillGrey = fill;
    return this;
  }

  move(p: Point): this {
    this.out.push(`${pt(p)} m`);
    this.current = p;
    return this;
  }

  line(p: Point): this {
    this.out.push(`${pt(p)} l`);
    this.current = p;
    return this;
  }

  curve(k1: Point, k2: Point, p: Point): this {
    this.out.push(`${pt(k1)} ${pt(k2)} ${pt(p)} c`);
    this.current = p;
    return this;
  }

  close(): this {
    this.out.push('h');
    return this;
  }

  rect(b: Box): this {
    this.out.push(`${num(b.x0)} ${num(b.y0)} ${num(b.x1 - b.x0)} ${num(b.y1 - b.y0)} re`);
    return this;
  }

  /**
   * A circular arc from angle `from` to `to` (degrees, counter-clockwise; `to` < `from` runs clockwise), in pieces of
   * at most 90°. It starts a new subpath unless `join` and the pen already stands at its start.
   */
  arc(c: Point, r: number, from: number, to: number, join = false): this {
    const a0 = (from * Math.PI) / 180;
    const a1 = (to * Math.PI) / 180;
    const start = { x: c.x + r * Math.cos(a0), y: c.y + r * Math.sin(a0) };
    if (!join || !this.current) this.move(start);
    const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 2) - 1e-9));
    for (let i = 0; i < n; i += 1) {
      const [k1, k2, p] = arcPiece(c, r, a0 + ((a1 - a0) * i) / n, a0 + ((a1 - a0) * (i + 1)) / n);
      this.curve(k1, k2, p);
    }
    return this;
  }

  /** A full circle as four quarter arcs, starting and ending at its rightmost point. */
  circle(c: Point, r: number): this {
    this.arc(c, r, 0, 360);
    return this.close();
  }

  stroke(): this {
    this.out.push('S');
    this.current = null;
    return this;
  }

  fill(): this {
    this.out.push('f');
    this.current = null;
    return this;
  }

  fillStroke(): this {
    this.out.push('B');
    this.current = null;
    return this;
  }

  /** A straight line, stroked. */
  segment(a: Point, b: Point): this {
    return this.move(a).line(b).stroke();
  }

  /** Several straight lines as one path, stroked. */
  segments(list: readonly (readonly [Point, Point])[]): this {
    if (list.length === 0) return this;
    for (const [a, b] of list) this.move(a).line(b);
    return this.stroke();
  }

  /** A subpath through the points, not painted yet. */
  private through(points: readonly Point[]): void {
    for (const [i, p] of points.entries()) {
      if (i === 0) this.move(p);
      else this.line(p);
    }
  }

  /** An open line through the points, stroked. */
  polyline(points: readonly Point[]): this {
    this.through(points);
    return this.stroke();
  }

  /** A closed line through the points; stroked, filled or both. */
  polygon(points: readonly Point[], paint: 'stroke' | 'fill' | 'both' = 'stroke'): this {
    this.through(points);
    this.close();
    return paint === 'stroke' ? this.stroke() : paint === 'fill' ? this.fill() : this.fillStroke();
  }

  /** Text on a baseline through (x, y); see `TextOptions`. Returns the width written. */
  text(x: number, y: number, s: string, size: number, options: TextOptions = {}): number {
    const font = options.font ?? 'F1';
    const supSize = size * SUP_SIZE;
    const main = textWidthPt(s, size, font);
    const width = main + (options.sup ? textWidthPt(options.sup, supSize, font) : 0);
    const a = ((options.angle ?? 0) * Math.PI) / 180;
    const [cos, sin] = [rounded(Math.cos(a)), rounded(Math.sin(a))];
    const shift = options.align === 'center' ? width / 2 : options.align === 'right' ? width : 0;
    const run = (dx: number, dy: number, t: string, sz: number) => {
      const ox = x + (dx - shift) * cos - dy * sin;
      const oy = y + (dx - shift) * sin + dy * cos;
      const escaped = winAnsi(t).replace(/([()\\])/g, '\\$1');
      this.out.push(`BT /${font} ${num(sz)} Tf ${num(cos)} ${num(sin)} ${num(-sin)} ${num(cos)} ${num(ox)} ${num(oy)} Tm (${escaped}) Tj ET`);
    };
    run(0, 0, s, size);
    if (options.sup) run(main, size * SUP_RISE, options.sup, supSize);
    return width;
  }

  /** The content stream. */
  content(): string {
    return this.out.join('\n');
  }
}

/** One page of a document: its content stream and its size in points. */
export interface PdfPage {
  content: string;
  width: number;
  height: number;
}

/**
 * Several pages, in the order given, sharing Helvetica as `F1` and Helvetica-Bold as `F2`: the catalog, the page tree,
 * the two fonts, then each page with its content.
 */
export function pagesPdf(pages: readonly PdfPage[]): Uint8Array {
  // objects: 1 catalog, 2 pages, 3 F1, 4 F2, then per page its page and its content
  const pageRef = (i: number) => 5 + 2 * i;
  const objects: PlanPdfObject[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${pageRef(i)} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    helveticaFont(false),
    helveticaFont(true),
  ];
  pages.forEach((p, i) => {
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(p.width)} ${num(p.height)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageRef(i) + 1} 0 R >>`);
    objects.push({ dict: '<< >>', daten: p.content });
  });
  return buildPdf(objects);
}

/** One page of the given size (points) with Helvetica as `F1` and Helvetica-Bold as `F2`. */
export function onePagePdf(content: string, width: number, height: number): Uint8Array {
  return buildPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(width)} ${num(height)}] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>`,
    { dict: '<< >>', daten: content },
    helveticaFont(false),
    helveticaFont(true),
  ]);
}
