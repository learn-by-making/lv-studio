import type { RecognitionTurn } from '@lv-studio/plaene';

/**
 * The page's picture prepared for the recognition, pure: grey (one byte a pixel: an A0 sheet's 32 million pixels are
 * 32 MB, not 128), turned by a quarter, half or three quarters, made smaller for trying the turn, cut into pieces, and
 * written as a PGM (the simplest picture format the engine's image library reads, without a canvas).
 */

/** A grey picture: one byte a pixel, rows from the top. */
export interface Grey {
  data: Uint8Array;
  width: number;
  height: number;
}

/** RGBA (as pdf.js draws it on white) to grey. */
export function toGrey(rgba: { data: Uint8Array | Uint8ClampedArray; width: number; height: number }): Grey {
  const n = rgba.width * rgba.height;
  const out = new Uint8Array(n);
  const d = rgba.data;
  for (let i = 0, j = 0; i < n; i += 1, j += 4) {
    const a = d[j + 3] ?? 255;
    const y = ((d[j] ?? 255) * 77 + (d[j + 1] ?? 255) * 150 + (d[j + 2] ?? 255) * 29) >> 8;
    // a pixel not fully drawn stands on white
    out[i] = a === 255 ? y : Math.round((y * a + 255 * (255 - a)) / 255);
  }
  return { data: out, width: rgba.width, height: rgba.height };
}

/** The picture turned clockwise by `turn`. */
export function turnGrey(g: Grey, turn: RecognitionTurn): Grey {
  if (turn === 0) return g;
  const { width: W, height: H, data } = g;
  const w = turn === 180 ? W : H;
  const h = turn === 180 ? H : W;
  const out = new Uint8Array(W * H);
  for (let yn = 0; yn < h; yn += 1) {
    for (let xn = 0; xn < w; xn += 1) {
      let x: number;
      let y: number;
      if (turn === 90) {
        x = yn;
        y = H - 1 - xn;
      } else if (turn === 180) {
        x = W - 1 - xn;
        y = H - 1 - yn;
      } else {
        x = W - 1 - yn;
        y = xn;
      }
      out[yn * w + xn] = data[y * W + x] as number;
    }
  }
  return { data: out, width: w, height: h };
}

/** A box `{ x0, y0, x1, y1 }` in pixels, y down. */
export interface PixelBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * A box found on the picture turned by `turn` back on the picture as it was handed in (`width` × `height`, before the
 * turn).
 */
export function unturnBox(b: PixelBox, turn: RecognitionTurn, width: number, height: number): PixelBox {
  const back = (xn: number, yn: number): [number, number] => {
    if (turn === 90) return [yn, height - xn];
    if (turn === 180) return [width - xn, height - yn];
    if (turn === 270) return [width - yn, xn];
    return [xn, yn];
  };
  const [ax, ay] = back(b.x0, b.y0);
  const [bx, by] = back(b.x1, b.y1);
  return { x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by) };
}

/** The piece `box` of the picture (clipped to it). */
export function cropGrey(g: Grey, box: PixelBox): Grey {
  const x0 = Math.max(0, Math.floor(box.x0));
  const y0 = Math.max(0, Math.floor(box.y0));
  const x1 = Math.min(g.width, Math.ceil(box.x1));
  const y1 = Math.min(g.height, Math.ceil(box.y1));
  const w = Math.max(0, x1 - x0);
  const h = Math.max(0, y1 - y0);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) out.set(g.data.subarray((y0 + y) * g.width + x0, (y0 + y) * g.width + x0 + w), y * w);
  return { data: out, width: w, height: h };
}

/** The picture made smaller by a whole `factor` (the mean of each `factor` × `factor` square). */
export function shrinkGrey(g: Grey, factor: number): Grey {
  const f = Math.max(1, Math.floor(factor));
  if (f === 1) return g;
  const w = Math.max(1, Math.floor(g.width / f));
  const h = Math.max(1, Math.floor(g.height / f));
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let sum = 0;
      for (let dy = 0; dy < f; dy += 1) {
        const row = (y * f + dy) * g.width + x * f;
        for (let dx = 0; dx < f; dx += 1) sum += g.data[row + dx] as number;
      }
      out[y * w + x] = Math.round(sum / (f * f));
    }
  }
  return { data: out, width: w, height: h };
}

/** The longest side of the smaller picture the turn is tried on. */
export const PROBE_SIDE = 1600;

/** The factor that brings the longer side to at most `PROBE_SIDE`. */
export const probeFactor = (g: Pick<Grey, 'width' | 'height'>): number => Math.max(1, Math.ceil(Math.max(g.width, g.height) / PROBE_SIDE));

/** A picture of at most this many pixels is read in one piece (an A4 page at 300 dpi has 8.7 million). */
export const ONE_PIECE_PIXELS = 12_000_000;
/** A larger picture is read in pieces of this side … */
export const PIECE_SIDE = 3000;
/** … that overlap by this much, so a word on a cut stands whole in one of them. */
export const PIECE_OVERLAP = 200;

/** A piece to read: the rectangle read, and the core that keeps the words whose middle lies in it. */
export interface Piece {
  read: PixelBox;
  core: PixelBox;
}

/** The pieces of a picture of `width` × `height`: one, or a grid of overlapping pieces whose cores tile the picture. */
export function piecesFor(width: number, height: number): Piece[] {
  if (width * height <= ONE_PIECE_PIXELS) {
    const all = { x0: 0, y0: 0, x1: width, y1: height };
    return [{ read: all, core: all }];
  }
  const cuts = (n: number): number[] => {
    const k = Math.max(1, Math.ceil(n / PIECE_SIDE));
    return Array.from({ length: k + 1 }, (_, i) => Math.round((i * n) / k));
  };
  const xs = cuts(width);
  const ys = cuts(height);
  const out: Piece[] = [];
  for (let j = 0; j + 1 < ys.length; j += 1) {
    for (let i = 0; i + 1 < xs.length; i += 1) {
      const core = { x0: xs[i] as number, y0: ys[j] as number, x1: xs[i + 1] as number, y1: ys[j + 1] as number };
      out.push({
        core,
        read: { x0: Math.max(0, core.x0 - PIECE_OVERLAP), y0: Math.max(0, core.y0 - PIECE_OVERLAP), x1: Math.min(width, core.x1 + PIECE_OVERLAP), y1: Math.min(height, core.y1 + PIECE_OVERLAP) },
      });
    }
  }
  return out;
}

/** The picture as a binary PGM (P5), which the engine's image library reads. */
export function pgm(g: Grey): Uint8Array {
  const head = new TextEncoder().encode(`P5\n${g.width} ${g.height}\n255\n`);
  const out = new Uint8Array(head.length + g.data.length);
  out.set(head, 0);
  out.set(g.data, head.length);
  return out;
}
