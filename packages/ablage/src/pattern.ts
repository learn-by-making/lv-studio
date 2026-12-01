/**
 * The mechanism behind a name pattern with German placeholders (`{datum}_{name}`), shared by the
 * names of result files (`result-name.ts`) and of loaded files (`input-name.ts`): parsing with a
 * reason for anything unknown, and the drop rule for an empty placeholder.
 */

export type PatternPiece<P extends string> = { literal: string } | { placeholder: P };

const SEPARATOR_ONLY = /^[\s._-]+$/;

/** The pieces of a pattern, or the reason it cannot be used. Placeholders are read case-blind. */
export function parsePattern<P extends string>(
  pattern: string,
  allowed: readonly P[],
): PatternPiece<P>[] | { reason: string } {
  const pieces: PatternPiece<P>[] = [];
  const re = /\{([^{}]*)\}/g;
  let at = 0;
  for (let m = re.exec(pattern); m !== null; m = re.exec(pattern)) {
    if (m.index > at) pieces.push({ literal: pattern.slice(at, m.index) });
    const word = (m[1] ?? '').trim().toLowerCase();
    if (!(allowed as readonly string[]).includes(word)) {
      return {
        reason: `Unbekannter Platzhalter „{${m[1] ?? ''}}“. Erlaubt sind ${allowed.map((p) => `{${p}}`).join(', ')}.`,
      };
    }
    pieces.push({ placeholder: word as P });
    at = m.index + m[0].length;
  }
  if (at < pattern.length) pieces.push({ literal: pattern.slice(at) });
  if (pieces.some((p) => 'literal' in p && /[{}]/.test(p.literal))) {
    return { reason: 'Eine Klammer im Muster ist nicht geschlossen.' };
  }
  return pieces;
}

/** Why a pattern cannot be used, or null. */
export function patternProblem<P extends string>(pattern: string, allowed: readonly P[]): string | null {
  if (pattern.trim() === '') return 'Das Muster ist leer.';
  const r = parsePattern(pattern, allowed);
  return 'reason' in r ? r.reason : null;
}

/**
 * The pattern filled in, before `pathPart`: an empty placeholder drops out with one separator beside
 * it (the one after it, else the one before). `null` when nothing but separators is left.
 */
export function fillPattern<P extends string>(
  parsed: readonly PatternPiece<P>[],
  values: Readonly<Record<P, string>>,
): string | null {
  const pieces = [...parsed];
  for (let i = 0; i < pieces.length; ) {
    const p = pieces[i] as PatternPiece<P>;
    if ('placeholder' in p && values[p.placeholder] === '') {
      const next = pieces[i + 1];
      const before = pieces[i - 1];
      if (next && 'literal' in next && SEPARATOR_ONLY.test(next.literal)) pieces.splice(i, 2);
      else if (before && 'literal' in before && SEPARATOR_ONLY.test(before.literal)) {
        pieces.splice(i - 1, 2);
        i -= 1;
      } else pieces.splice(i, 1);
      continue;
    }
    i += 1;
  }
  const raw = pieces.map((p) => ('literal' in p ? p.literal : values[p.placeholder])).join('');
  return raw.replace(/[\s._-]/g, '') === '' ? null : raw;
}
