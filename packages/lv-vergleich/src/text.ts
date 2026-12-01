/**
 * Text helpers for comparing positions: normalised tokens, similarity, word diff.
 */

/** Words that carry no content for matching. Short on purpose. */
const FILLER_WORDS = new Set(
  'der die das den dem des ein eine einer eines einem einen und oder mit ohne auf in im ins an am zu zur zum für von vom bei nach vor aus über unter bis je als sowie inkl inkl. ca'.split(
    ' ',
  ),
);

/** Lower-case words and numbers, filler words removed. „3,0" stays one token. */
export function tokens(text: string): string[] {
  const out: string[] = [];
  for (const m of text.toLowerCase().matchAll(/\p{L}+|\d+(?:[.,]\d+)?/gu)) {
    if (!FILLER_WORDS.has(m[0])) out.push(m[0]);
  }
  return out;
}

/**
 * Dice coefficient of the two token sets: 2·|A∩B| / (|A|+|B|), 0…1.
 * Two empty texts are equal (1); one empty text shares nothing (0).
 */
export function similarity(a: string, b: string): number {
  const ta = new Set(tokens(a));
  const tb = new Set(tokens(b));
  if (ta.size === 0 && tb.size === 0) return 1;
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared += 1;
  return (2 * shared) / (ta.size + tb.size);
}

/** Whitespace-normalised, for „is this the same text". */
export function textNormal(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export interface WordDiff {
  kind: 'gleich' | 'weg' | 'neu';
  text: string;
}

/**
 * Word diff (longest common subsequence over whitespace-separated words).
 * `weg` is only on the left, `neu` only on the right. Consecutive words of the
 * same kind are joined.
 */
export function wordDiff(left: string, right: string): WordDiff[] {
  const a = left.split(/\s+/).filter(Boolean);
  const b = right.split(/\s+/).filter(Boolean);
  const n = a.length;
  const m = b.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      const row = lcs[i] as number[];
      row[j] =
        a[i] === b[j]
          ? ((lcs[i + 1] as number[])[j + 1] as number) + 1
          : Math.max((lcs[i + 1] as number[])[j] as number, row[j + 1] as number);
    }
  }
  const out: WordDiff[] = [];
  const push = (kind: WordDiff['kind'], word: string) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += ` ${word}`;
    else out.push({ kind, text: word });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      push('gleich', a[i] as string);
      i += 1;
      j += 1;
    } else if (((lcs[i + 1] as number[])[j] as number) >= ((lcs[i] as number[])[j + 1] as number)) {
      push('weg', a[i] as string);
      i += 1;
    } else {
      push('neu', b[j] as string);
      j += 1;
    }
  }
  while (i < n) push('weg', a[i++] as string);
  while (j < m) push('neu', b[j++] as string);
  return out;
}
