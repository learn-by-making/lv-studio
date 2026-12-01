import type { Matrix, Point } from '../view/types.js';

/** Symbols the count tool can place; the first one is the default. */
export const COUNT_SYMBOLS = ['✓', '○', '×', '●', '■'] as const;
export type CountSymbol = (typeof COUNT_SYMBOLS)[number];

const apply = (m: Matrix, p: Point): Point => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });

function reversal(m: Matrix): Matrix {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/**
 * The four corners of a rectangle from two opposite corners, in the order a, b-ish, b, a-ish
 * (a closed polygon, so the area and perimeter rules of a `flaeche` apply unchanged). The sides
 * run parallel to the screen: with the page's view matrix the corners are built in screen space
 * and mapped back, so a page with /Rotate still gets a rectangle on screen.
 */
export function rectangleCorners(a: Point, b: Point, view?: Matrix): Point[] {
  if (!view) {
    return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
  }
  const va = apply(view, a);
  const vb = apply(view, b);
  const back = reversal(view);
  return [va, { x: vb.x, y: va.y }, vb, { x: va.x, y: vb.y }].map((p, i) => (i === 0 ? a : i === 2 ? b : apply(back, p)));
}
