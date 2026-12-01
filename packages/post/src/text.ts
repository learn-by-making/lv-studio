/**
 * Small text helpers for the rules: word matching that survives umlauts,
 * sentences with offsets, tokens for comparing names, dates in file names.
 */

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A keyword at the start of a word („Fenster" in „Fensterlaibungen"), case
 * insensitive. A JavaScript `\b` falls either side of an umlaut, so the
 * boundary is written with Unicode letter classes.
 */
export function wordStart(wordText: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(wordText.trim())}`, 'iu');
}

/** A whole word with an optional German ending („geändert", „geänderte"; not „Standard" for „Stand"). */
export function wholeWord(wordText: string): RegExp {
  const w = escapeRegex(wordText.trim());
  const end = /[\p{L}]$/u.test(wordText.trim()) ? '(?:e|en|er|es|em|s|n)?(?![\\p{L}\\p{N}])' : '';
  return new RegExp(`(?<![\\p{L}\\p{N}])${w}${end}`, 'iu');
}

export interface Chunk {
  text: string;
  von: number;
  bis: number;
}

const ABBREVIATION =
  /(?:^|[\s(])(z|b|ca|bzw|nr|pkt|ggf|inkl|evtl|dr|hr|fr|usw|u|a|s|d|h|std|abs|bspw|vgl|max|min|tel|str|og|eg|ug|dg)$/i;

/** Split a text into sentences, with offsets relative to `basis`. Ordinals and abbreviations do not end a sentence. */
export function sentences(text: string, base = 0): Chunk[] {
  const out: Chunk[] = [];
  let start = 0;
  const close = (until: number) => {
    const raw = text.slice(start, until);
    const front = raw.length - raw.trimStart().length;
    const t = raw.trim();
    if (t)
      out.push({
        text: t.replace(/\s+/g, ' '),
        von: base + start + front,
        bis: base + start + front + raw.trim().length,
      });
    start = until;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\n' && text[i + 1] === '\n') {
      close(i);
      continue;
    }
    if (c !== '.' && c !== '!' && c !== '?') continue;
    const afterwards = text.slice(i + 1);
    const m = /^["“”»«)]*\s+(?=["„“»(]?[\p{Lu}\p{N}])/u.exec(afterwards);
    if (!m && i + 1 < text.length) continue;
    if (c === '.') {
      const before = text.slice(Math.max(0, i - 8), i);
      // an ordinal („2. OG", „3. Stock") or an abbreviation does not end a sentence
      if (/(^|\s)\d{1,2}$/.test(before)) continue;
      if (ABBREVIATION.test(before)) continue;
    }
    const to = /^["“”»«)]*/.exec(afterwards)?.[0].length ?? 0;
    close(i + 1 + to);
  }
  close(text.length);
  return out;
}

const STOP = new Set([
  'der',
  'die',
  'das',
  'und',
  'des',
  'den',
  'dem',
  'mit',
  'von',
  'für',
  'stand',
  'index',
  'neu',
  'alt',
  'fassung',
  'ohne',
  'aus',
  'zum',
  'zur',
  'vom',
  'bei',
  'nach',
  'auf',
]);

/** „2. OG", „2.OG", „2 OG" → „2og"; so a storey can be compared across spellings. */
export function storeys(text: string): string {
  return text.replace(
    /(\d{1,2})\s*\.?\s*(og|ug|eg|dg|obergeschoss|untergeschoss)(?![\p{L}])/giu,
    (_, n: string, g: string) => `${n}${g.slice(0, 2).toLowerCase()}`,
  );
}

/** Lower-case tokens of a name: storeys joined, short words and filler dropped. */
export function tokens(text: string): string[] {
  const t = storeys(text.replace(/[_-]+/g, ' ')).toLowerCase();
  return t
    .split(/[^\p{L}\p{N}]+/u)
    .filter(
      (w) => w !== '' && !STOP.has(w) && (w.length >= 3 || /\d/.test(w)) && !/^\d{1,4}$/.test(w),
    );
}

/** ISO date out of a file name or a text: 2026-10-14, 20261014, 14.10.2026. */
export function dateInText(text: string): string | null {
  const iso = /(?<!\d)(20\d{2})[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?!\d)/.exec(text);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const de = /(?<!\d)(0?[1-9]|[12]\d|3[01])\.(0?[1-9]|1[0-2])\.(20\d{2})(?!\d)/.exec(text);
  if (de) return `${de[3]}-${(de[2] ?? '').padStart(2, '0')}-${(de[1] ?? '').padStart(2, '0')}`;
  return null;
}

/** `2026-10-14T…` → „14.10.2026". */
export function germanDate(iso: string | null): string | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : null;
}

export function extensionOfName(name: string): string {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name);
  return m ? (m[1] ?? '').toLowerCase() : '';
}

export function stemOfName(name: string): string {
  return name.replace(/\.[A-Za-z0-9]{1,8}$/, '');
}
