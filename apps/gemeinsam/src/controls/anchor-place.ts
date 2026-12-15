/**
 * Where a floating box stands beside the element it points at (NF4's demo pointer, NF8a's hints): the part of
 * the element seen on screen, and the side of it the box takes with its arrow's offset. Shared by the demo's box
 * (`dock/demo.tsx`) and the hint (`hint.tsx`).
 */

export interface AnchorRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Beside the element right, left, below or above; `innen` inside the corner of a large one (the middle). */
export type AnchorSide = 'rechts' | 'links' | 'unten' | 'oben' | 'innen';

/** The space between the element and the box, and the least distance to the window's edge. */
const GAP = 14;
const EDGE = 8;

/**
 * The part of an element on screen: its box cut by every ancestor that clips (scrolls) and by the browser
 * window. Null when nothing of it is seen (hidden, folded, scrolled away).
 */
export function visibleRect(el: Element): AnchorRect | null {
  const r = el.getBoundingClientRect();
  let left = r.left;
  let top = r.top;
  let right = r.right;
  let bottom = r.bottom;
  for (let p = el.parentElement; p; p = p.parentElement) {
    const style = globalThis.getComputedStyle?.(p);
    // A browser always computes `overflow`; an empty value (a document without layout) clips nothing.
    if (!style || style.overflow === 'visible' || style.overflow === '') continue;
    const c = p.getBoundingClientRect();
    left = Math.max(left, c.left);
    top = Math.max(top, c.top);
    right = Math.min(right, c.right);
    bottom = Math.min(bottom, c.bottom);
  }
  left = Math.max(left, 0);
  top = Math.max(top, 0);
  right = Math.min(right, globalThis.innerWidth || right);
  bottom = Math.min(bottom, globalThis.innerHeight || bottom);
  if (right - left < 4 || bottom - top < 4) return null;
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/**
 * Where a box of `w` × `h` stands beside the spot `r` in a window of `vw` × `vh`: right, left, below or above, the
 * first that fits; inside the spot's top right corner for a spot too large for any (the middle). `arrow`: the
 * arrow's offset along the box's edge that faces the spot, pointing at the spot's centre.
 */
export function anchorPlace(r: AnchorRect, w: number, h: number, vw: number, vh: number): { side: AnchorSide; x: number; y: number; arrow: number } {
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  // A wide spot (the middle) takes the box in its corner; a tall, narrow one (a window of a side, 14 Dec 2026)
  // still has it beside, never over its head and its buttons.
  const wide = r.w > vw / 2;
  const large = wide || r.h > vh / 2;
  const sideY = clamp(cy - h / 2, EDGE, vh - h - EDGE);
  const sideX = clamp(cx - w / 2, EDGE, vw - w - EDGE);
  if (!wide) {
    if (r.x + r.w + GAP + w <= vw - EDGE) return { side: 'rechts', x: r.x + r.w + GAP, y: sideY, arrow: clamp(cy - sideY, 12, h - 12) };
    if (r.x - GAP - w >= EDGE) return { side: 'links', x: r.x - GAP - w, y: sideY, arrow: clamp(cy - sideY, 12, h - 12) };
  }
  if (!large) {
    if (r.y + r.h + GAP + h <= vh - EDGE) return { side: 'unten', x: sideX, y: r.y + r.h + GAP, arrow: clamp(cx - sideX, 12, w - 12) };
    if (r.y - GAP - h >= EDGE) return { side: 'oben', x: sideX, y: r.y - GAP - h, arrow: clamp(cx - sideX, 12, w - 12) };
  }
  return { side: 'innen', x: clamp(r.x + r.w - w - GAP, EDGE, vw - w - EDGE), y: clamp(r.y + GAP, EDGE, vh - h - EDGE), arrow: 0 };
}
