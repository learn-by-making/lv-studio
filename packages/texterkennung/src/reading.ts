import type { PixelWord, RecognitionTurn } from '@lv-studio/plaene';
import type { TesseractPage } from './client.js';
import type { Piece, PixelBox } from './picture.js';

/**
 * What the engine answered, as plain data: the words of a piece with their line, moved to the whole picture and kept
 * once where pieces overlap; and the choice of the turn from readings of the smaller picture.
 */

/** The words of one answer in reading order, each with the number of its line (from 0), and how many lines. */
export function wordsOf(page: TesseractPage): { words: PixelWord[]; lines: number } {
  const words: PixelWord[] = [];
  let line = 0;
  for (const b of page.blocks ?? []) {
    for (const p of b.paragraphs ?? []) {
      for (const l of p.lines ?? []) {
        const on = (l.words ?? []).filter((w) => typeof w.text === 'string' && w.text.trim() !== '' && w.bbox && w.bbox.x1 > w.bbox.x0 && w.bbox.y1 > w.bbox.y0);
        if (on.length === 0) continue;
        for (const w of on) words.push({ text: w.text.trim(), box: { x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 }, confidence: Number.isFinite(w.confidence) ? w.confidence : 0, line });
        line += 1;
      }
    }
  }
  return { words, lines: line };
}

/** How good a reading is for choosing the turn: the confidence of its words, each weighed by its letters and digits. */
export function readingScore(words: readonly PixelWord[]): { confidence: number; letters: number } {
  let letters = 0;
  let sum = 0;
  for (const w of words) {
    const n = (w.text.match(/[\p{L}\p{N}]/gu) ?? []).length;
    letters += n;
    sum += n * w.confidence;
  }
  return { confidence: letters > 0 ? sum / letters : 0, letters };
}

/** A reading at the first turn this good (and with this many letters) is taken without trying the others. */
export const UPRIGHT_CONFIDENCE = 70;
export const UPRIGHT_LETTERS = 12;

/** Whether the upright reading is good enough to keep without trying the other three turns. */
export const uprightEnough = (words: readonly PixelWord[]): boolean => {
  const s = readingScore(words);
  return s.confidence >= UPRIGHT_CONFIDENCE && s.letters >= UPRIGHT_LETTERS;
};

/**
 * The turn whose reading is best: the most confident, weighed by letters (a turn that reads nothing scores 0); on a
 * tie the earlier turn of the list (upright first).
 */
export function chooseTurn(readings: readonly { turn: RecognitionTurn; words: readonly PixelWord[] }[]): RecognitionTurn {
  let best: { turn: RecognitionTurn; score: number } | null = null;
  for (const r of readings) {
    const s = readingScore(r.words);
    // a reading with a few letters only is weak evidence: its confidence counts in proportion
    const score = s.confidence * Math.min(1, s.letters / UPRIGHT_LETTERS);
    if (!best || score > best.score + 1e-9) best = { turn: r.turn, score };
  }
  return best?.turn ?? 0;
}

const inside = (x: number, y: number, b: PixelBox): boolean => x >= b.x0 && x < b.x1 && y >= b.y0 && y < b.y1;

/**
 * The words of each piece on the whole picture: moved by the piece's corner, kept only when their middle lies in the
 * piece's core (so a word in an overlap counts once), the lines numbered anew over all pieces in reading order (top to
 * bottom by their highest word, then left to right).
 */
export function mergePieces(parts: readonly { piece: Piece; words: readonly PixelWord[] }[]): { words: PixelWord[]; lines: number } {
  const kept: { w: PixelWord; key: string }[] = [];
  parts.forEach(({ piece, words }, k) => {
    for (const w of words) {
      const box = { x0: w.box.x0 + piece.read.x0, y0: w.box.y0 + piece.read.y0, x1: w.box.x1 + piece.read.x0, y1: w.box.y1 + piece.read.y0 };
      if (!inside((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, piece.core)) continue;
      kept.push({ w: { ...w, box }, key: `${k}:${w.line}` });
    }
  });
  const lineTop = new Map<string, { y: number; x: number }>();
  for (const { w, key } of kept) {
    const t = lineTop.get(key);
    lineTop.set(key, t ? { y: Math.min(t.y, w.box.y0), x: Math.min(t.x, w.box.x0) } : { y: w.box.y0, x: w.box.x0 });
  }
  const order = [...lineTop.entries()].sort((a, b) => a[1].y - b[1].y || a[1].x - b[1].x).map(([key]) => key);
  const number = new Map(order.map((key, i) => [key, i]));
  const words = kept.map(({ w, key }) => ({ ...w, line: number.get(key) as number })).sort((a, b) => a.line - b.line || a.box.x0 - b.box.x0);
  return { words, lines: order.length };
}
