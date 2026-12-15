/**
 * The answer to „does this text contain this redacted text?“ (Schwärzen, PW12), for every place that asks it: the
 * search that decides which pages a term redaction touches, the writer's gate, and the self-check of the written file.
 * `@lv-studio/plaene` (`redact.ts`) has the same few lines for the search and the summary, so that what loads plaene
 * does not reach this package; its test proves the two agree on every case below.
 *
 * Both sides are **folded** to letters and digits alone, character by character (`foldChar`):
 * - case folded both ways (upper case, then lower case, so that a letter whose lower case is one-way meets its capital):
 *   „ı“ and „İ“ as „i“ („YILDIZ“ finds „Yıldız“ and back), „ſ“ as „s“, „ß“ and „ẞ“ as „ss“, „ς“ as „σ“, the Kelvin
 *   sign as „k“, the Ångström sign as „a“, „ǅ“ as „dz“; letters with a stroke as their base letter (`STROKED`: „ø“ →
 *   „o“, „ł“ → „l“, „đ“ → „d“, „ħ“ → „h“, „ŧ“ → „t“) and „æ“, „œ“ as two letters;
 * - compatibility forms undone (NFKD): ligatures („ﬁ“ → „fi“), no-break, thin and other spaces, superscripts, fullwidth;
 * - every diacritic dropped, combining or spacing („ü“, „u“ + U+0308, „u“ + „¨“ drawn as a glyph of its own, „´“, „`“,
 *   „ˆ“, „˜“ …), so „Müller“ is found as „Mu¨ller“, as „MULLER“ and as „Muller“;
 * - everything that is not a letter or a digit dropped: white space, punctuation, hyphens (a soft hyphen, a word broken
 *   by a hyphen at the end of a line), zero-width and other invisible characters.
 * So „Erika Mustermann“ is found in „ERIKA  MUSTER-MANN“, in „ErikaMustermann“ and across two text runs.
 *
 * The price, accepted on purpose: letters of neighbouring words can form a term („Kim“ in „Ski mit“), and spellings
 * that differ only in diacritics or ß/ss meet („Müller“ finds „Muller“, „Masse“ finds „Maße“). For a redaction that is
 * the safe side: a false hit blackens a page more, or refuses with a sentence; a missed hit would hand the text out.
 * A spelling with other letters („Mueller“ for „Müller“) is not found, nor a letter of another script that only looks
 * the same (a Cyrillic „М“ in „Мustermann“).
 */

/** Spacing modifier letters and spacing accents that NFKD keeps as letters (U+02B9–U+02FF: „ˆ“, „ˇ“, „ʼ“ …). */
const SPACING_MODIFIERS = /[\u02B9-\u02FF]/gu;

/** Letters NFKD does not take apart, as the letters they are read as (lower case, after folding). */
const STROKED: Readonly<Record<string, string>> = { ø: 'o', ł: 'l', đ: 'd', ħ: 'h', ŧ: 't', ƀ: 'b', ɨ: 'i', æ: 'ae', œ: 'oe', ß: 'ss', ς: 'σ' };
const STROKED_ANY = new RegExp(`[${Object.keys(STROKED).join('')}]`, 'gu');

/** One character as the matching sees it (see above): letters and digits, folded case, no diacritics; may be empty or several. */
export function foldChar(ch: string): string {
  return ch
    .normalize('NFKD')
    .replace(SPACING_MODIFIERS, '')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .toLowerCase()
    .normalize('NFKD')
    .replace(SPACING_MODIFIERS, '')
    .replace(/\p{M}/gu, '')
    .replace(STROKED_ANY, (c) => STROKED[c] ?? c)
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** A text as the matching sees it: `foldChar` of each character, joined (the same as folding the whole text). */
export function foldText(s: string): string {
  return foldChar(s);
}

/** Kept for the callers of the first version: the folded text. */
export const compactText = foldText;

/** A term as typed, tidied for showing and storing in memory: NFC, white space collapsed, trimmed. */
export function tidyTerm(s: string): string {
  return s.normalize('NFC').replace(/\s+/gu, ' ').trim();
}

/** Whether `text` contains `term` (see above). A term that folds to nothing is contained nowhere. */
export function containsTerm(text: string, term: string): boolean {
  const t = foldText(term);
  return t !== '' && foldText(text).includes(t);
}

/** The first of `terms` that `text` contains, or `null`. */
export function termIn(text: string, terms: readonly string[]): string | null {
  return terms.find((t) => containsTerm(text, t)) ?? null;
}

/** Whether a text has at least one letter. */
export const hasLetter = (s: string): boolean => /\p{L}/u.test(s);

/**
 * The shortest term the planner can redact everywhere: three letters or digits (after folding). Two would be found in
 * almost every plan („EG“, „OG“, „12“); a shorter place is redacted as an area.
 */
export const MIN_TERM_CHARS = 3;

/** Whether a typed term is too short to redact everywhere (`MIN_TERM_CHARS`). */
export const termTooShort = (term: string): boolean => foldText(term).length < MIN_TERM_CHARS;

/**
 * The shortest text looked for in binary data (font programs, colour profiles, data of unknown kind), where it is
 * matched byte for byte rather than folded, and the shortest text of a redacted area that is looked for beyond the
 * redacted pages (an area's short runs, „EG“ or „1“, stand on every sheet). Shorter terms the planner typed are looked
 * for everywhere else (drawn text, strings, names, content, metadata, text files).
 */
export const BYTE_CHECK_MIN_CHARS = 4;
