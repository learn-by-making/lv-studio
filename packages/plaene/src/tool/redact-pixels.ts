import type { PageRect } from './comment.js';
import { foldText, itemBox, type PixelBox, rectsMeet } from './redact.js';
import type { PdfTextItem } from './text-select.js';

/**
 * The pixel proof of Schwärzen (PW12, third review), the pure part. A bar is laid over a text run's box as pdf.js reports
 * it, but what a font paints can stand beside that box: a stroke, an italic overhang, wrong widths, a Type 3 glyph drawn
 * away from its origin. So the view draws each picture page twice at the picture's resolution with the same renderer —
 * as it is, and from a copy in which the text operators of the hits are hidden (`@lv-studio/pdf-aendern`'s
 * `hiddenTextCopy`) — and every pixel that differs is a pixel of that text. `proveCover` says whether all of them lie
 * under the burnt bars; where some do not, it grows bars over them (each cluster's bounding box and one pixel more) and
 * proves again, unless the bars would then cover more than `GROW_MAX_SHARE` of the page: then the page is blackened as
 * a whole. Which text operators to hide is read from a copy in which each one is marked (`markedTextCopy`): pdf.js's
 * text items of that copy say the operator they come from (`itemsWithOps`), and the bars choose them (`opsUnderBars`,
 * fourth review); the page's proof is refused when that reading does not hold up (`mappingProblem`, `hiddenAsSelected`)
 * or a hit's bar shows no difference (`hitsWithoutDifference`).
 */

/** How much a channel (0…255) of a pixel must differ between the two drawings to count: any difference counts. */
export const PIXEL_THRESHOLD = 0;
/** The largest share of a page the bars may cover after growing; more, and the page is blackened as a whole. */
export const GROW_MAX_SHARE = 0.6;
/** Pixels of the text this close to each other (in pixels) form one cluster, one grown bar. */
export const CLUSTER_GAP = 2;

/** RGBA pixels of one drawing of a page. */
export interface Pixels {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

/** A mask of `width` × `height` with 1 under one of `boxes`. */
function coverMask(width: number, height: number, boxes: readonly PixelBox[]): Uint8Array {
  const m = new Uint8Array(width * height);
  for (const b of boxes) {
    const x0 = Math.max(0, Math.floor(b.x));
    const x1 = Math.min(width, Math.ceil(b.x + b.w));
    const y0 = Math.max(0, Math.floor(b.y));
    const y1 = Math.min(height, Math.ceil(b.y + b.h));
    for (let y = y0; y < y1; y += 1) m.fill(1, y * width + x0, y * width + Math.max(x0, x1));
  }
  return m;
}

/** Whether pixel `i` differs between the two drawings by more than `threshold` in any channel. */
const differs = (a: Pixels['data'], b: Pixels['data'], i: number, threshold: number): boolean => {
  const k = i * 4;
  return (
    Math.abs((a[k] as number) - (b[k] as number)) > threshold ||
    Math.abs((a[k + 1] as number) - (b[k + 1] as number)) > threshold ||
    Math.abs((a[k + 2] as number) - (b[k + 2] as number)) > threshold ||
    Math.abs((a[k + 3] as number) - (b[k + 3] as number)) > threshold
  );
};

/**
 * The pixels that differ between `before` (the page as it is) and `after` (without the hidden text) and lie under none
 * of `boxes`: how many, how many differ at all, and their clusters (pixels within `CLUSTER_GAP` of each other) as
 * bounding boxes. Light on dark counts as dark on light: the difference is absolute, per channel. Two drawings of
 * different sizes: every pixel counts as uncovered.
 */
export function uncoveredPixels(before: Pixels, after: Pixels, boxes: readonly PixelBox[], threshold = PIXEL_THRESHOLD): { count: number; differing: number; clusters: PixelBox[] } {
  const { width, height } = before;
  if (after.width !== width || after.height !== height || before.data.length < width * height * 4 || after.data.length < width * height * 4) return { count: width * height, differing: width * height, clusters: [{ x: 0, y: 0, w: width, h: height }] };
  const cover = coverMask(width, height, boxes);
  const open = new Uint8Array(width * height);
  let count = 0;
  let differing = 0;
  for (let i = 0; i < width * height; i += 1) {
    if (!differs(before.data, after.data, i, threshold)) continue;
    differing += 1;
    if (cover[i]) continue;
    open[i] = 1;
    count += 1;
  }
  const clusters: PixelBox[] = [];
  if (count === 0) return { count, differing, clusters };
  // clusters: a flood over the open pixels, neighbours within CLUSTER_GAP
  const stack: number[] = [];
  for (let start = 0; start < open.length; start += 1) {
    if (open[start] !== 1) continue;
    open[start] = 2;
    stack.push(start);
    let x0 = width;
    let y0 = height;
    let x1 = -1;
    let y1 = -1;
    while (stack.length > 0) {
      const i = stack.pop() as number;
      const x = i % width;
      const y = (i - x) / width;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -CLUSTER_GAP; dy <= CLUSTER_GAP; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -CLUSTER_GAP; dx <= CLUSTER_GAP; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const j = ny * width + nx;
          if (open[j] === 1) {
            open[j] = 2;
            stack.push(j);
          }
        }
      }
    }
    clusters.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  return { count, differing, clusters };
}

/** How near two clusters must stand to become one grown bar, in the smaller one's heights: letters of a word, words of a line. */
export const MERGE_NEAR = 0.6;
/** More clusters than this are one grown bar (their bounding box). */
const MERGE_MAX = 500;

/**
 * Clusters merged into one box when the gap between them is at most `MERGE_NEAR` times the smaller one's height (or
 * `CLUSTER_GAP`): a bar per letter would show how many letters a word has and how wide each is, one over the word does not.
 */
export function mergeNear(boxes: readonly PixelBox[]): PixelBox[] {
  if (boxes.length > MERGE_MAX) {
    const x0 = Math.min(...boxes.map((b) => b.x));
    const y0 = Math.min(...boxes.map((b) => b.y));
    return [{ x: x0, y: y0, w: Math.max(...boxes.map((b) => b.x + b.w)) - x0, h: Math.max(...boxes.map((b) => b.y + b.h)) - y0 }];
  }
  const out = boxes.map((b) => ({ ...b }));
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < out.length; i += 1) {
      const a = out[i] as PixelBox;
      for (let j = i + 1; j < out.length; j += 1) {
        const b = out[j] as PixelBox;
        const gap = Math.max(CLUSTER_GAP, MERGE_NEAR * Math.min(a.h, b.h));
        const dx = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w));
        const dy = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h));
        if (dx > gap || dy > gap) continue;
        // b into a; a has grown, so the boxes after it are looked at again
        const x = Math.min(a.x, b.x);
        const y = Math.min(a.y, b.y);
        a.w = Math.max(a.x + a.w, b.x + b.w) - x;
        a.h = Math.max(a.y + a.h, b.y + b.h) - y;
        a.x = x;
        a.y = y;
        out.splice(j, 1);
        j = i;
        changed = true;
      }
    }
  }
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

/** What `proveCover` found. */
export interface CoverProof {
  /** Every differing pixel lies under the bars (after growing them), and they cover at most `GROW_MAX_SHARE` of the page. */
  covered: boolean;
  /** Differing pixels outside the bars before growing. */
  outside: number;
  /** All differing pixels. */
  differing: number;
  /** The bars grown over the clusters outside (each cluster's box and one pixel more), in pixels. */
  grown: PixelBox[];
  /** The share of the page the bars cover with the grown ones. */
  share: number;
  /** `zu-gross`: growing would cover more than the share allowed. */
  why: 'zu-gross' | null;
}

/**
 * The proof for one page (see the file's comment): the differing pixels of `before` and `after` against the bars
 * `boxes` (pixels, as burnt in: `pixelBoxes`); outside ones grown over (each cluster's box and one pixel more) and
 * checked again; the share of the page covered then. Pure.
 */
export function proveCover(before: Pixels, after: Pixels, boxes: readonly PixelBox[], opts: { threshold?: number; maxShare?: number } = {}): CoverProof {
  const threshold = opts.threshold ?? PIXEL_THRESHOLD;
  const maxShare = opts.maxShare ?? GROW_MAX_SHARE;
  const { width, height } = before;
  const first = uncoveredPixels(before, after, boxes, threshold);
  const grown = mergeNear(first.clusters).map((c) => {
    const x = Math.max(0, c.x - 1);
    const y = Math.max(0, c.y - 1);
    return { x, y, w: Math.min(width, c.x + c.w + 1) - x, h: Math.min(height, c.y + c.h + 1) - y };
  });
  const all = [...boxes, ...grown];
  const again = grown.length > 0 ? uncoveredPixels(before, after, all, threshold) : first;
  const mask = coverMask(width, height, all);
  let covered = 0;
  for (let i = 0; i < mask.length; i += 1) covered += mask[i] as number;
  const share = width * height > 0 ? covered / (width * height) : 1;
  const tooBig = grown.length > 0 && share > maxShare;
  return { covered: again.count === 0 && !tooBig, outside: first.count, differing: first.differing, grown, share, why: tooBig ? 'zu-gross' : null };
}

/** Pixel boxes back in page units through the picture's view (`transform`: page units → pixels), rounded outward. */
export function pageRectsOf(boxes: readonly PixelBox[], transform: readonly number[]): PageRect[] {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = transform;
  const det = a * d - b * c;
  if (!Number.isFinite(det) || det === 0) return [];
  const inv = (x: number, y: number): [number, number] => [(d * (x - e) - c * (y - f)) / det, (-b * (x - e) + a * (y - f)) / det];
  return boxes.map((r) => {
    const pts = [inv(r.x, r.y), inv(r.x + r.w, r.y), inv(r.x, r.y + r.h), inv(r.x + r.w, r.y + r.h)];
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  });
}

/**
 * Which hits of a page have no differing pixel inside their bar (`hitBars`, in pixels, one per hit; their indices): the
 * hiding did not reach their text there — it was not hidden, or it paints nothing there (invisible, or drawn away from
 * its run). The last line of the proof (fourth review): such a hit refuses the page unless the caller knows why (see
 * `redact-proof.ts` of the view). Two drawings of different sizes: no hit has a difference it can trust. Pure.
 */
export function hitsWithoutDifference(before: Pixels, after: Pixels, hitBars: readonly PixelBox[], threshold = PIXEL_THRESHOLD): number[] {
  const { width, height } = before;
  if (after.width !== width || after.height !== height || before.data.length < width * height * 4 || after.data.length < width * height * 4) return hitBars.map((_, i) => i);
  const out: number[] = [];
  hitBars.forEach((b, i) => {
    const x0 = Math.max(0, Math.floor(b.x));
    const x1 = Math.min(width, Math.ceil(b.x + b.w));
    const y0 = Math.max(0, Math.floor(b.y));
    const y1 = Math.min(height, Math.ceil(b.y + b.h));
    for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) if (differs(before.data, after.data, y * width + x, threshold)) return;
    out.push(i);
  });
  return out;
}

/* ---------- which text operators to hide ---------- */

/** The tag the marked copy wraps each text operator in, followed by its page (`markedTextCopy`, `/LVSop3 <</MCID n>> BDC … EMC`). */
export const PROOF_TAG = 'LVSop';

/** A text operator of the copies (pdf-aendern's `ProofOp`): its page (1-based) and its index in that page's walk. */
export interface ProofOp {
  page: number;
  index: number;
}

/** The key of a pair, `"page:index"` (pdf-aendern's `proofOpKey`). */
export const proofOpKey = (o: ProofOp): string => `${o.page}:${o.index}`;

/** pdf.js's reading of a page of a copy: its text items, each with the operator it comes from, and the copy's marked sections it saw. */
export interface MarkedReading {
  items: PdfTextItem[];
  /** Per item: the pair of the innermost marked section tagged `PROOF_TAG<page>` it stands in, or `null` (text no marked operator shows). */
  ops: (ProofOp | null)[];
  /** Every section of the copy pdf.js saw, in order; `hidden`: opened right inside the hiding of `hiddenTextCopy` (`PROOF_HIDE_TAG`, then optional content). */
  sections: { op: ProofOp; hidden: boolean }[];
}

/** The tag `hiddenTextCopy` puts around the optional content that hides an operator: `/LVShide BMC /OC /LVSaus BDC …`. */
export const PROOF_HIDE_TAG = 'LVShide';

/** pdf.js's text content of a copy (read with `includeMarkedContent`) as a `MarkedReading` (pdf.js's ids end in `_mc<index>`). */
export function itemsWithOps(raw: readonly unknown[]): MarkedReading {
  const items: PdfTextItem[] = [];
  const ops: (ProofOp | null)[] = [];
  const sections: { op: ProofOp; hidden: boolean }[] = [];
  const open: { tag: unknown; op: ProofOp | null }[] = [];
  const tagPattern = new RegExp(`^${PROOF_TAG}(\\d+)$`);
  for (const x of raw) {
    const o = x as { type?: unknown; tag?: unknown; id?: unknown; str?: unknown };
    if (o.type === 'beginMarkedContentProps' || o.type === 'beginMarkedContent') {
      const page = typeof o.tag === 'string' ? tagPattern.exec(o.tag) : null;
      const index = page && typeof o.id === 'string' ? /_mc(\d+)$/.exec(o.id) : null;
      const op = page && index ? { page: Number(page[1]), index: Number(index[1]) } : null;
      if (op) sections.push({ op, hidden: open[open.length - 1]?.tag === 'OC' && open[open.length - 2]?.tag === PROOF_HIDE_TAG });
      open.push({ tag: o.tag, op });
      continue;
    }
    if (o.type === 'endMarkedContent') {
      open.pop();
      continue;
    }
    if (typeof o.str !== 'string') continue;
    items.push(x as PdfTextItem);
    let op: ProofOp | null = null;
    for (let k = open.length - 1; k >= 0; k -= 1) {
      const at = open[k]?.op;
      if (at) {
        op = at;
        break;
      }
    }
    ops.push(op);
  }
  return { items, ops, sections };
}

/** Whether two readings of a page hold the same text (folded, as the matcher folds, all items joined): the marked copy reads as the page does, however it splits its items. */
export const sameText = (a: readonly PdfTextItem[], b: readonly PdfTextItem[]): boolean => foldText(a.map((i) => i.str ?? '').join('')) === foldText(b.map((i) => i.str ?? '').join(''));

/** Whether a text item's text and a hit's text share letters (folded): one holds the other, or they share three in a row. */
export function textsOverlap(item: string, hit: string): boolean {
  const a = foldText(item);
  const t = foldText(hit);
  if (a === '' || t === '') return false;
  if (a.includes(t) || t.includes(a)) return true;
  const k = Math.min(3, a.length, t.length);
  for (let i = 0; i + k <= t.length; i += 1) if (a.includes(t.slice(i, i + k))) return true;
  return false;
}

const centreIn = (b: PageRect, r: PageRect): boolean => {
  const x = (b.x0 + b.x1) / 2;
  const y = (b.y0 + b.y1) / 2;
  return x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
};

/**
 * The text operators to hide for a page's proof (fourth review, V): chosen by the bars, not by a second search — every
 * operator one of whose items (as the marked copy reads them) stands under a bar of the page (its box's centre inside
 * one of `bars`, the bars before growing: the padded runs of the hits and her own areas), or touches one of her own
 * areas `own` at all. Each item of a hit's run is a piece of that run, so its centre lies under the run's bar however
 * the copy splits the runs; the centre, not any touch, keeps the lines above and below a hit (whose boxes reach into
 * its bar) from being hidden and then barred.
 */
export function opsUnderBars(reading: Pick<MarkedReading, 'items' | 'ops'>, bars: readonly PageRect[], own: readonly PageRect[] = []): ProofOp[] {
  const out = new Map<string, ProofOp>();
  reading.items.forEach((it, i) => {
    const op = reading.ops[i];
    const box = itemBox(it);
    if (!op || !box) return;
    if (bars.some((b) => centreIn(box, b)) || own.some((a) => rectsMeet(a, box))) out.set(proofOpKey(op), op);
  });
  return [...out.values()].sort((a, b) => a.page - b.page || a.index - b.index);
}

/** The operators of `selected` whose items stand in `place` (centre inside) and share letters with `text`: a hit's own operators. */
export function opsOfHit(reading: Pick<MarkedReading, 'items' | 'ops'>, selected: readonly ProofOp[], place: PageRect, text: string): ProofOp[] {
  const chosen = new Set(selected.map(proofOpKey));
  const out = new Map<string, ProofOp>();
  reading.items.forEach((it, i) => {
    const op = reading.ops[i];
    const box = itemBox(it);
    if (op && box && chosen.has(proofOpKey(op)) && centreIn(box, place) && textsOverlap(it.str ?? '', text)) out.set(proofOpKey(op), op);
  });
  return [...out.values()];
}

/** Why the proof of a page cannot be made from the marked copy's reading (each makes the page `nicht-zuordenbar`). */
export type MappingProblem =
  /** The marked copy holds other text than the page (folded, all items joined). */
  | 'anderer-text'
  /** Text no marked operator shows (a stream the copy could not mark, or read differently than the walk read it). */
  | 'ohne-nummer'
  /** pdf.js saw another number of marked sections than the walk numbered (an inline image, a form, read differently). */
  | 'abschnitte'
  /** A section of an operator this page does not draw. */
  | 'fremde-nummer'
  /** The page has a text hit, and no operator stands under its bars. */
  | 'nichts-verborgen'
  /** A text hit without a place, or no item of the copy at its place. */
  | 'treffer-ohne-befehl'
  /** A text hit none of whose operators to hide stands at its place with its letters. */
  | 'treffer-ohne-text';

/**
 * The fail-closed conditions of a page's proof (fourth review), from pdf.js's reading of the marked copy: `null` when
 * the operators `selected` (`opsUnderBars`) can stand for the page's text hits. `expected`: what the walk says pdf.js
 * must see on the page (pdf-aendern's `ProofCopyPage`: how many sections, which pairs). Only text hits count; her own
 * areas are no hits. Pure.
 */
export function mappingProblem(input: {
  reading: MarkedReading;
  view: readonly PdfTextItem[];
  expected: { sections: number | null; reach: readonly string[] };
  hits: readonly { text: string; how: string; place?: PageRect | null }[];
  selected: readonly ProofOp[];
}): MappingProblem | null {
  const { reading, view, expected, selected } = input;
  if (!sameText(reading.items, view)) return 'anderer-text';
  if (reading.items.some((it, i) => !reading.ops[i] && foldText(it.str ?? '') !== '')) return 'ohne-nummer';
  if (expected.sections === null || reading.sections.length !== expected.sections) return 'abschnitte';
  const reach = new Set(expected.reach);
  if (reading.sections.some((s) => !reach.has(proofOpKey(s.op)))) return 'fremde-nummer';
  const hits = input.hits.filter((h) => h.how === 'text');
  if (hits.length === 0) return null;
  if (selected.length === 0) return 'nichts-verborgen';
  for (const h of hits) {
    const place = h.place;
    if (!place || !reading.items.some((it) => {
      const b = itemBox(it);
      return b !== null && rectsMeet(b, place);
    }))
      return 'treffer-ohne-befehl';
  }
  // every hit has at least one operator to hide at its place, with its letters: the distinct hits so held are all of them
  const held = hits.filter((h) => opsOfHit(reading, selected, h.place as PageRect, h.text).length > 0).length;
  return held < hits.length ? 'treffer-ohne-text' : null;
}

/**
 * Whether pdf.js reads the hidden copy as hiding exactly `selected` on its page: every section it sees there opened
 * right inside an optional-content section is one of them, and each of them that it sees is (the copy's group, off,
 * is checked by the caller). `sections`: how many it must see, as in the marked copy.
 */
export function hiddenAsSelected(reading: MarkedReading, selected: readonly ProofOp[], sections: number | null): boolean {
  if (sections === null || reading.sections.length !== sections) return false;
  const want = new Set(selected.map(proofOpKey));
  const seen = new Set<string>();
  for (const s of reading.sections) {
    const k = proofOpKey(s.op);
    if (s.hidden !== want.has(k)) return false;
    seen.add(k);
  }
  return [...want].every((k) => seen.has(k));
}
