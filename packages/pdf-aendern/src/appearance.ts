import {
  appendBezierCurve,
  beginText,
  closePath,
  endText,
  fill,
  fillEvenOdd,
  lineTo,
  moveText,
  moveTo,
  type PDFFont,
  type PDFOperator,
  popGraphicsState,
  pushGraphicsState,
  setDashPattern,
  setFillingRgbColor,
  setFontAndSize,
  setGraphicsState,
  setLineWidth,
  setStrokingRgbColor,
  showText,
  stroke,
} from '@cantoo/pdf-lib';
import type { DraftText, PageBox, PagePoint, PdfAnnotationDraft, Rgb } from './draft.js';

/**
 * The appearance of an annotation (ISO 32000-1, 12.5.5): what it looks like, drawn by us, so every viewer shows
 * the same and a burnt-in page shows it too. The operators come from the library's own writers (`@cantoo/pdf-lib`'s
 * `operators`), never spelled here. Everything is in page units: the form's bounding box is the annotation's
 * rectangle and its matrix the identity, so by the algorithm of 12.5.5 the drawing stands where its points are.
 */

/** The two faces of Helvetica the appearances use, with the names they have in the form's resources. */
export interface Faces {
  regular: PDFFont;
  bold: PDFFont;
  regularKey: string;
  boldKey: string;
}

/** An ExtGState the appearance needs: its key in the form's resources and its entries. */
export interface GraphicsStateNeed {
  key: string;
  ca?: number;
  multiply?: boolean;
}

export interface Appearance {
  operators: PDFOperator[];
  /** Everything drawn, grown by the line width: the annotation's rectangle. */
  box: PageBox;
  states: GraphicsStateNeed[];
  usesText: boolean;
  /** A callout's line leaves its box here (a FreeText with `calloutTip`). */
  calloutFrom?: PagePoint;
}

/** Bezier constant for a quarter circle. */
const KAPPA = 0.5522847498;
/** The white ground under a value written on the plan. */
const WHITE: Rgb = [1, 1, 1];

class Pen {
  readonly ops: PDFOperator[] = [];
  readonly states: GraphicsStateNeed[] = [];
  usesText = false;
  private x0 = Number.POSITIVE_INFINITY;
  private y0 = Number.POSITIVE_INFINITY;
  private x1 = Number.NEGATIVE_INFINITY;
  private y1 = Number.NEGATIVE_INFINITY;

  constructor(readonly faces: Faces) {}

  grow(p: PagePoint, pad = 0): void {
    this.x0 = Math.min(this.x0, p.x - pad);
    this.y0 = Math.min(this.y0, p.y - pad);
    this.x1 = Math.max(this.x1, p.x + pad);
    this.y1 = Math.max(this.y1, p.y + pad);
  }

  box(): PageBox {
    if (!Number.isFinite(this.x0)) return { x0: 0, y0: 0, x1: 1, y1: 1 };
    // an annotation's rectangle is never empty: a horizontal line still has some height
    const w = this.x1 - this.x0 < 1 ? 0.5 : 0;
    const h = this.y1 - this.y0 < 1 ? 0.5 : 0;
    return { x0: this.x0 - w, y0: this.y0 - h, x1: this.x1 + w, y1: this.y1 + h };
  }

  state(need: Omit<GraphicsStateNeed, 'key'>): void {
    const key = `GS${this.states.length}`;
    this.states.push({ key, ...need });
    this.ops.push(setGraphicsState(key));
  }

  look(colour: Rgb, width: number, dash: readonly number[]): void {
    this.ops.push(setStrokingRgbColor(...colour), setLineWidth(width), setDashPattern([...dash], 0));
  }

  path(points: readonly PagePoint[], closed: boolean, pad: number): void {
    const [first, ...rest] = points;
    if (!first) return;
    this.ops.push(moveTo(first.x, first.y));
    this.grow(first, pad);
    for (const p of rest) {
      this.ops.push(lineTo(p.x, p.y));
      this.grow(p, pad);
    }
    if (closed) this.ops.push(closePath());
  }

  curve(c1: PagePoint, c2: PagePoint, to: PagePoint, pad: number): void {
    this.ops.push(appendBezierCurve(c1.x, c1.y, c2.x, c2.y, to.x, to.y));
    for (const p of [c1, c2, to]) this.grow(p, pad);
  }

  ellipse(b: PageBox, pad: number): void {
    const cx = (b.x0 + b.x1) / 2;
    const cy = (b.y0 + b.y1) / 2;
    const rx = Math.abs(b.x1 - b.x0) / 2;
    const ry = Math.abs(b.y1 - b.y0) / 2;
    this.ops.push(moveTo(cx + rx, cy));
    this.grow({ x: cx + rx, y: cy }, pad);
    const quarter = (from: PagePoint, to: PagePoint, fromTangent: PagePoint, toTangent: PagePoint) =>
      this.curve({ x: from.x + fromTangent.x * KAPPA, y: from.y + fromTangent.y * KAPPA }, { x: to.x - toTangent.x * KAPPA, y: to.y - toTangent.y * KAPPA }, to, pad);
    quarter({ x: cx + rx, y: cy }, { x: cx, y: cy + ry }, { x: 0, y: ry }, { x: -rx, y: 0 });
    quarter({ x: cx, y: cy + ry }, { x: cx - rx, y: cy }, { x: -rx, y: 0 }, { x: 0, y: -ry });
    quarter({ x: cx - rx, y: cy }, { x: cx, y: cy - ry }, { x: 0, y: -ry }, { x: rx, y: 0 });
    quarter({ x: cx, y: cy - ry }, { x: cx + rx, y: cy }, { x: rx, y: 0 }, { x: 0, y: ry });
    this.ops.push(closePath());
  }

  stroke(): void {
    this.ops.push(stroke());
  }

  /** A line of text, `x` its left and `y` its baseline; letters Helvetica cannot write become „?“. */
  text(line: string, x: number, y: number, size: number, bold: boolean, colour: Rgb): number {
    const face = bold ? this.faces.bold : this.faces.regular;
    const s = writable(line, face);
    const width = face.widthOfTextAtSize(s, size);
    this.usesText = true;
    this.ops.push(setFillingRgbColor(...colour), beginText(), setFontAndSize(bold ? this.faces.boldKey : this.faces.regularKey, size), moveText(x, y), showText(face.encodeText(s)), endText());
    this.grow({ x, y: y - size * 0.25 });
    this.grow({ x: x + width, y: y + size * 0.8 });
    return width;
  }

  width(line: string, size: number, bold: boolean): number {
    const face = bold ? this.faces.bold : this.faces.regular;
    return face.widthOfTextAtSize(writable(line, face), size);
  }

  rect(b: PageBox, colour: Rgb): void {
    this.ops.push(setFillingRgbColor(...colour));
    this.path(
      [
        { x: b.x0, y: b.y0 },
        { x: b.x1, y: b.y0 },
        { x: b.x1, y: b.y1 },
        { x: b.x0, y: b.y1 },
      ],
      true,
      0,
    );
    this.ops.push(fill());
  }
}

/** Letters the standard font's encoding has; the rest as their nearest („−“ as „-“) or „?“. */
const NEAREST: Readonly<Record<string, string>> = { '−': '-', ' ': ' ', ' ': ' ', ' ': ' ', '→': '->', '⇄': '<->', '≤': '<=', '≥': '>=' };
const charsets = new WeakMap<PDFFont, Set<number>>();
export function writable(line: string, face: PDFFont): string {
  let set = charsets.get(face);
  if (!set) {
    set = new Set(face.getCharacterSet());
    charsets.set(face, set);
  }
  const known = set;
  return [...line.replace(/[\r\n\t]+/g, ' ')]
    .map((ch) => {
      if (known.has(ch.codePointAt(0) ?? -1)) return ch;
      const near = NEAREST[ch];
      return near !== undefined && [...near].every((c) => known.has(c.codePointAt(0) ?? -1)) ? near : '?';
    })
    .join('');
}

const signedArea = (pts: readonly PagePoint[]): number => {
  let s = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i] as PagePoint;
    const b = pts[(i + 1) % pts.length] as PagePoint;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
};

/** The length of a cloud's scallop in points. */
const SCALLOP = 9;

/** A revision cloud around `pts`: half circles bulging outward along each side (two quarter Beziers each). */
function cloud(pen: Pen, pts: readonly PagePoint[], pad: number): void {
  const first = pts[0];
  if (!first || pts.length < 3) {
    pen.path(pts, true, pad);
    return;
  }
  const ccw = signedArea(pts) > 0;
  pen.ops.push(moveTo(first.x, first.y));
  pen.grow(first, pad);
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i] as PagePoint;
    const b = pts[(i + 1) % pts.length] as PagePoint;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len === 0) continue;
    const n = Math.max(1, Math.round(len / SCALLOP));
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    // outward: right of the way round for a counter-clockwise polygon (y up), left for a clockwise one
    const nx = ccw ? uy : -uy;
    const ny = ccw ? -ux : ux;
    const r = len / n / 2;
    for (let k = 0; k < n; k += 1) {
      const p = { x: a.x + ux * 2 * r * k, y: a.y + uy * 2 * r * k };
      const q = { x: p.x + ux * 2 * r, y: p.y + uy * 2 * r };
      const top = { x: p.x + ux * r + nx * r, y: p.y + uy * r + ny * r };
      pen.curve({ x: p.x + nx * r * KAPPA, y: p.y + ny * r * KAPPA }, { x: top.x - ux * r * KAPPA, y: top.y - uy * r * KAPPA }, top, pad);
      pen.curve({ x: top.x + ux * r * KAPPA, y: top.y + uy * r * KAPPA }, { x: q.x + nx * r * KAPPA, y: q.y + ny * r * KAPPA }, q, pad);
    }
  }
  pen.ops.push(closePath());
}

/** A value on the plan: on a white ground, centred on `at`. */
function label(pen: Pen, text: string, at: PagePoint, colour: Rgb): void {
  const size = 8;
  const w = pen.width(text, size, false);
  pen.ops.push(pushGraphicsState());
  pen.rect({ x0: at.x - w / 2 - 2, y0: at.y - size * 0.55, x1: at.x + w / 2 + 2, y1: at.y + size * 0.75 }, WHITE);
  pen.text(text, at.x - w / 2, at.y - size * 0.3, size, false, colour);
  pen.ops.push(popGraphicsState());
}

/** Lines of text with their top left at (`left`, `top`); the box they take. */
function textBlock(pen: Pen, t: DraftText, left: number, top: number, colour: Rgb): PageBox {
  const lead = t.size * 1.3;
  let right = left;
  t.lines.forEach((line, i) => {
    const w = pen.text(line, left, top - lead * i - t.size * 0.95, t.size, !!t.boldFirst && i === 0, colour);
    right = Math.max(right, left + w);
  });
  return { x0: left, y0: top - lead * t.lines.length - t.size * 0.1, x1: right, y1: top };
}

const textSize = (pen: Pen, t: DraftText): { w: number; h: number } => ({
  w: Math.max(0, ...t.lines.map((l, i) => pen.width(l, t.size, !!t.boldFirst && i === 0))),
  h: t.size * 1.3 * t.lines.length + t.size * 0.2,
});

/** The appearance of one draft. */
export function appearanceOf(d: PdfAnnotationDraft, faces: Faces): Appearance {
  const pen = new Pen(faces);
  let calloutFrom: PagePoint | undefined;
  const { colour, width, dash } = d.stroke;
  const pad = width / 2 + 0.5;
  const pts = d.points;
  pen.ops.push(pushGraphicsState());
  switch (d.subtype) {
    case 'Line':
    case 'PolyLine':
      pen.look(colour, width, dash);
      pen.path(pts, false, pad);
      pen.stroke();
      break;
    case 'Polygon': {
      if (d.fill && !d.cloud) {
        pen.ops.push(pushGraphicsState());
        pen.state({ ca: d.fill.opacity });
        pen.ops.push(setFillingRgbColor(...d.fill.colour));
        pen.path(pts, true, pad);
        for (const inner of d.inner ?? []) if (inner.hole) pen.path(inner.points, true, pad);
        pen.ops.push(fillEvenOdd(), popGraphicsState());
      }
      pen.look(colour, width, dash);
      if (d.cloud) cloud(pen, pts, pad);
      else pen.path(pts, true, pad);
      pen.stroke();
      for (const inner of d.inner ?? []) {
        pen.look(colour, width * 0.75, inner.hole ? dash : [4, 3]);
        pen.path(inner.points, true, pad);
        pen.stroke();
      }
      break;
    }
    case 'Square':
    case 'Circle': {
      const b = d.box ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
      pen.look(colour, width, dash);
      if (d.subtype === 'Circle') pen.ellipse(b, pad);
      else
        pen.path(
          [
            { x: b.x0, y: b.y0 },
            { x: b.x1, y: b.y0 },
            { x: b.x1, y: b.y1 },
            { x: b.x0, y: b.y1 },
          ],
          true,
          pad,
        );
      pen.stroke();
      break;
    }
    case 'Highlight':
      pen.state({ multiply: true });
      for (const b of d.boxes ?? []) pen.rect(b, d.fill?.colour ?? colour);
      break;
    case 'Underline':
    case 'StrikeOut':
      for (const b of d.boxes ?? []) {
        const h = Math.abs(b.y1 - b.y0);
        const y = d.subtype === 'Underline' ? Math.min(b.y0, b.y1) + Math.max(0.5, h * 0.08) : (b.y0 + b.y1) / 2;
        pen.look(colour, Math.max(0.75, h / 14), []);
        pen.path(
          [
            { x: b.x0, y },
            { x: b.x1, y },
          ],
          false,
          0,
        );
        pen.stroke();
        pen.grow({ x: b.x0, y: b.y0 });
        pen.grow({ x: b.x1, y: b.y1 });
      }
      break;
    case 'Text': {
      // a note's sign: a small sheet with lines, its middle at the point
      const p = pts[0] ?? { x: 0, y: 0 };
      const s = 8;
      pen.rect({ x0: p.x - s, y0: p.y - s, x1: p.x + s, y1: p.y + s }, d.fill?.colour ?? WHITE);
      pen.look(colour, 1, []);
      pen.path(
        [
          { x: p.x - s, y: p.y - s },
          { x: p.x + s, y: p.y - s },
          { x: p.x + s, y: p.y + s },
          { x: p.x - s, y: p.y + s },
        ],
        true,
        1,
      );
      pen.stroke();
      for (const k of [3, 0, -3]) {
        pen.path(
          [
            { x: p.x - s + 3, y: p.y + k },
            { x: p.x + s - 3, y: p.y + k },
          ],
          false,
          1,
        );
        pen.stroke();
      }
      break;
    }
    case 'Stamp': {
      const p = pts[0] ?? { x: 0, y: 0 };
      const t = d.text ?? { lines: [], size: 10 };
      const { w, h } = textSize(pen, t);
      const box = { x0: p.x - w / 2 - 6, y0: p.y - h / 2 - 4, x1: p.x + w / 2 + 6, y1: p.y + h / 2 + 4 };
      pen.look(colour, width, []);
      pen.path(
        [
          { x: box.x0, y: box.y0 },
          { x: box.x1, y: box.y0 },
          { x: box.x1, y: box.y1 },
          { x: box.x0, y: box.y1 },
        ],
        true,
        pad,
      );
      pen.stroke();
      textBlock(pen, { ...t, boldFirst: true }, p.x - w / 2, p.y + h / 2, colour);
      break;
    }
    case 'FreeText': {
      const p = pts[0] ?? { x: 0, y: 0 };
      const t = d.text ?? { lines: [], size: 10 };
      if (!d.calloutTip) {
        // plain text: its first line's middle at the point
        textBlock(pen, t, p.x, p.y + t.size * 0.65, colour);
        break;
      }
      // a Legende: the box stands with its left middle at the point, the arrow from its nearer side to the tip
      const { w, h } = textSize(pen, t);
      const box = { x0: p.x, y0: p.y - h / 2 - 4, x1: p.x + w + 12, y1: p.y + h / 2 + 4 };
      pen.rect(box, WHITE);
      pen.look(colour, width, dash);
      pen.path(
        [
          { x: box.x0, y: box.y0 },
          { x: box.x1, y: box.y0 },
          { x: box.x1, y: box.y1 },
          { x: box.x0, y: box.y1 },
        ],
        true,
        pad,
      );
      pen.stroke();
      textBlock(pen, t, box.x0 + 6, box.y1 - 4, colour);
      const tip = d.calloutTip;
      const from = calloutStart(box, tip);
      calloutFrom = from;
      pen.path([from, tip], false, pad);
      pen.stroke();
      const ang = Math.atan2(from.y - tip.y, from.x - tip.x);
      const head = (s: number) => ({ x: tip.x + 7 * Math.cos(ang + s), y: tip.y + 7 * Math.sin(ang + s) });
      pen.look(colour, width, []);
      pen.path([head(0.4), tip, head(-0.4)], false, pad);
      pen.stroke();
      break;
    }
  }
  if (d.label) label(pen, d.label.text, d.label.at, colour);
  pen.ops.push(popGraphicsState());
  return { operators: pen.ops, box: pen.box(), states: pen.states, usesText: pen.usesText, ...(calloutFrom ? { calloutFrom } : {}) };
}

/** Where a callout's line leaves its box: the side nearer the tip, at the tip's height as far as the box reaches. */
function calloutStart(box: PageBox, tip: PagePoint): PagePoint {
  return { x: tip.x < box.x0 ? box.x0 : tip.x > box.x1 ? box.x1 : tip.x < (box.x0 + box.x1) / 2 ? box.x0 : box.x1, y: Math.max(box.y0, Math.min(box.y1, tip.y)) };
}
