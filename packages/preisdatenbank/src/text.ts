/**
 * Search words: lower case, umlauts folded, letters and digits kept together.
 *
 * „T30" stays one word and is not „T" plus „30": a door T30 and a door T90
 * share „t" and a number, and a search for T30 that finds T90 is the worst
 * kind of hit — plausible. A decimal stays one word too („2,5").
 */

const FILLER_WORDS = new Set(
  'der die das den dem des ein eine einer eines einem einen und oder mit ohne auf in im ins an am zu zur zum fuer von vom bei nach vor aus ueber unter bis je als sowie inkl ca liefern montieren'.split(
    ' ',
  ),
);

export function folds(text: string): string {
  return text
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss');
}

export function searchWords(text: string): string[] {
  const out: string[] = [];
  for (const m of folds(text).matchAll(/[a-z0-9]+(?:[.,][0-9]+)?/g)) {
    const w = m[0].replace('.', ',');
    if (!FILLER_WORDS.has(w)) out.push(w);
  }
  return out;
}

/** A word with a digit is a code or a dimension: it must match exactly, never as a prefix. */
export function isIdentifier(word: string): boolean {
  return /\d/.test(word);
}

/** Unit spelling only (m2 = m²); m and m² stay different. */
export function normalUnit(unit: string | null | undefined): string {
  return folds((unit ?? '').trim())
    .replace(/\s+/g, '')
    .replace(/²/g, '2')
    .replace(/³/g, '3')
    .replace(/^qm$/, 'm2')
    .replace(/^cbm$/, 'm3')
    .replace(/^(stk|stck|st)\.?$/, 'stk')
    .replace(/\.$/, '');
}
