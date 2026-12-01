/**
 * Finding manufacturer, brand and product names in a text.
 *
 * German capitalises every noun, so „a capitalised word" says nothing about a
 * name. This finder therefore only proposes a name where the text itself says
 * so, and every find carries the reason (`grund`):
 *
 * 1. a name the office already knows — the Leitfabrikat list, or a name found
 *    elsewhere in the same text or LV;
 * 2. the words after a heading that names a product — the same vocabulary as
 *    `looksLikeProduct()` in lv-model, plus „Modell" and „Serie". **„Typ" and
 *    „Bauart" are not triggers**: they usually introduce a property (T30-1, a
 *    construction), and dropping a property is the expensive mistake;
 * 3. a ® or ™ mark;
 * 4. a headline „Name – Gattung" whose left side carries a model number, an
 *    all-capitals word or a mark (the way data sheets open);
 * 5. a word that begins with the distinctive stem of a name found by 1–4
 *    („Weberfix" after „Weber & Sohn", „Nordlicht Tiefgrund" after „Farbwerk
 *    Nordlicht").
 *
 * The result is a proposal. Nothing here decides; `neutralisieren()` builds a
 * text from it and the planner sees each name with its reason.
 */

import { looksLikeProduct } from '@lv-studio/lv-model';

export type NameKind = 'hersteller' | 'produkt';

export interface Known {
  hersteller?: readonly string[];
  produkte?: readonly string[];
}

export interface NameFind {
  /** The name as written in the text (without ® / ™). */
  name: string;
  art: NameKind;
  /** Why this was read as a name — shown to the planner. */
  grund: string;
  /** Character range of the name, including a directly following ® / ™. */
  von: number;
  bis: number;
  /** Range of an introducing word („Fabrikat", „Hersteller:", „von") that goes with the name. */
  einleitungVon: number;
}

/** Legal forms, stripped to get the name a text uses in passing. */
const LEGAL_FORM =
  /\s+(?:GmbH\s*&\s*Co\.?\s*KG|GmbH|gGmbH|AG|KG|OHG|SE|e\.\s?K\.|UG(?:\s*\(haftungsbeschränkt\))?|Ltd\.?|Inc\.?|S\.?A\.?|B\.?V\.?)\.?$/;

/** Endings of a manufacturer's generic first word: „Farbwerk", „Belagsmanufaktur". */
const COMPANY_WORD =
  /(werk|werke|manufaktur|fabrik|industrie|gruppe|handel|systeme|technik|chemie|bau|sohn|söhne|partner)$/i;

/**
 * Words that introduce a name. Built from `looksLikeProduct()`'s vocabulary —
 * each candidate is checked against it — plus „Modell" and „Serie", which
 * name a product line and are never a property. Not „Typ", not „Bauart".
 */
const TRIGGERS = [
  'Leitfabrikat',
  'Fabrikat',
  'Herstellerin',
  'Hersteller',
  'Leitprodukt',
  'Produkt',
  'Marke',
  'Erzeugnis',
  'Modell',
  'Serie',
];
const MANUFACTURER_TRIGGER = /^(leitfabrikat|fabrikat|hersteller|herstellerin)$/i;

function isTrigger(word: string): boolean {
  return /^(modell|serie)$/i.test(word) || looksLikeProduct(word);
}

/** A token that can be part of a name: capitalised, a number or a code, or „&". */
const NAME_TOKENS = /^(?:[A-ZÄÖÜ][\wÄÖÜäöüß.+/-]*|\d[\w.,+/-]*|&)$/;

function stripLegalForm(name: string): string {
  return name.replace(LEGAL_FORM, '').trim();
}

function regexEscape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalName(name: string): string {
  return stripLegalForm(name.replace(/[®™]/g, '')).toLowerCase().replace(/\s+/g, ' ').trim();
}

interface Token {
  text: string;
  von: number;
  bis: number;
}

function tokens(text: string, from: number, until: number): Token[] {
  const out: Token[] = [];
  const re = /\S+/g;
  re.lastIndex = from;
  for (let m = re.exec(text); m && m.index < until; m = re.exec(text)) {
    out.push({ text: m[0], von: m.index, bis: m.index + m[0].length });
  }
  return out;
}

/**
 * The name that starts at `start`: capitalised words, numbers and „&", up to
 * punctuation, a bracket, a line end or a lower-case word.
 */
function nameFrom(text: string, start: number): { name: string; bis: number } | null {
  const rowsEnd = text.indexOf('\n', start);
  const end = rowsEnd === -1 ? text.length : rowsEnd;
  const parts: Token[] = [];
  for (const token of tokens(text, start, end)) {
    const clean = token.text.replace(/[,;:)(®™]+$/, '').replace(/\.$/, '');
    if (!NAME_TOKENS.test(clean) || clean === '') break;
    parts.push({ text: clean, von: token.von, bis: token.von + clean.length });
    // Punctuation after the word ends the name.
    if (clean.length !== token.text.length) break;
  }
  while (parts.length > 0 && parts[parts.length - 1]?.text === '&') parts.pop();
  if (parts.length === 0) return null;
  const last = parts[parts.length - 1] as Token;
  return { name: text.slice(parts[0]?.von, last.bis), bis: last.bis };
}

function markerAfter(text: string, until: number): number {
  return /^[®™]/.test(text.slice(until)) ? until + 1 : until;
}

/** Distinctive stems of a name: what a sibling product of the same maker starts with. */
function stems(name: string, kind: NameKind): string[] {
  const words = stripLegalForm(name)
    .split(/\s+/)
    .map((w) => w.replace(/[^\wÄÖÜäöüß]/g, ''))
    .filter((w) => w.length >= 5 && /^[A-ZÄÖÜ]/.test(w));
  const candidates = kind === 'produkt' ? words.slice(0, 1) : words;
  return candidates.filter((w) => !COMPANY_WORD.test(w)).map((w) => w.toLowerCase());
}

/**
 * All name occurrences in a text, longest first where they overlap.
 *
 * `bekannt` adds names from outside the text (the Leitfabrikat list, other
 * positions of the same LV).
 */
export function findNames(text: string, known: Known = {}): NameFind[] {
  const discovered = new Map<string, { name: string; art: NameKind; grund: string }>();
  const remember = (name: string, kind: NameKind, reason: string) => {
    const clean = name.replace(/[®™]/g, '').trim();
    if (clean.length < 2) return;
    // Keyed by the spelling, so „X GmbH" and „X" are both looked for; they are
    // grouped as one name later (`normalName`).
    const key = clean.toLowerCase().replace(/\s+/g, ' ');
    if (!discovered.has(key)) discovered.set(key, { name: clean, art: kind, grund: reason });
    const without = stripLegalForm(clean);
    const withoutKey = without.toLowerCase().replace(/\s+/g, ' ');
    if (without !== clean && without.length >= 2 && !discovered.has(withoutKey)) {
      discovered.set(withoutKey, { name: without, art: kind, grund: reason });
    }
  };

  for (const h of known.hersteller ?? [])
    if (h.trim()) remember(h, 'hersteller', 'Leitfabrikat-Liste');
  for (const p of known.produkte ?? []) if (p.trim()) remember(p, 'produkt', 'Leitfabrikat-Liste');

  // 2. Words after a product heading.
  const trigger = new RegExp(
    `(?<![\\wÄÖÜäöüß])(${TRIGGERS.join('|')})(?![\\wÄÖÜäöüß])\\s*:?\\s*`,
    'g',
  );
  for (const m of text.matchAll(trigger)) {
    const word = m[1] ?? '';
    if (!isTrigger(word)) continue;
    const start = (m.index ?? 0) + m[0].length;
    const found = nameFrom(text, start);
    if (!found) continue;
    const kind: NameKind = MANUFACTURER_TRIGGER.test(word) ? 'hersteller' : 'produkt';
    remember(found.name, kind, `nach „${word}"`);
  }

  // 3. ® / ™: the marked word, and the all-capitals words directly before it.
  for (const m of text.matchAll(/([\wÄÖÜäöüß.-]+)[®™]/g)) {
    const end = (m.index ?? 0) + (m[1] ?? '').length;
    const rowsStart = text.lastIndexOf('\n', end) + 1;
    const before = tokens(text, rowsStart, end);
    let first = before.length - 1;
    const large = (t: string) => /^[A-ZÄÖÜ0-9][A-ZÄÖÜ0-9.-]*$/.test(t.replace(/[®™]$/, ''));
    if (large(before[first]?.text ?? '')) {
      while (first > 0 && large(before[first - 1]?.text ?? '')) first -= 1;
    }
    const from = before[first]?.von ?? m.index ?? 0;
    remember(text.slice(from, end), 'produkt', 'Markenzeichen ®/™');
  }

  // 4. Headline „Name – Gattung".
  for (const m of text.matchAll(/^[ \t]*([^\n–]{2,60}?)[ \t]+[–-][ \t]+\S/gm)) {
    const left = (m[1] ?? '').trim();
    const words = left.split(/\s+/);
    if (words.length > 5 || !/^[A-ZÄÖÜ]/.test(left)) continue;
    if (!words.every((w) => NAME_TOKENS.test(w.replace(/[®™]$/, '')))) continue;
    const identifier = words.some(
      (w) => /\d/.test(w) || /[®™]/.test(w) || /^[A-ZÄÖÜ]{3,}$/.test(w),
    );
    if (identifier) remember(left, 'produkt', 'Überschrift „Name – Gattung"');
  }

  // Locate every discovered name, longest first.
  const finds: NameFind[] = [];
  const occupied = (from: number, until: number) => finds.some((f) => from < f.bis && until > f.von);
  const names = [...discovered.values()].sort((a, b) => b.name.length - a.name.length);
  for (const entry of names) {
    const re = new RegExp(
      `(?<![\\wÄÖÜäöüß])${regexEscape(entry.name).replace(/\\?\s+/g, '\\s+')}(?![\\wÄÖÜäöüß])`,
      'gi',
    );
    for (const m of text.matchAll(re)) {
      const from = m.index ?? 0;
      const until = markerAfter(text, from + m[0].length);
      if (occupied(from, until)) continue;
      finds.push({ ...entry, name: m[0], von: from, bis: until, einleitungVon: intro(text, from) });
    }
  }

  // 5. Stems of what was found.
  const stemList = new Map<string, string>();
  for (const entry of discovered.values()) {
    for (const s of stems(entry.name, entry.art)) {
      if (!stemList.has(s)) stemList.set(s, entry.name);
    }
  }
  if (stemList.size > 0) {
    for (const token of tokens(text, 0, text.length)) {
      if (occupied(token.von, token.bis)) continue;
      const word = token.text.replace(/^[„"'(]+/, '');
      const from = token.von + (token.text.length - word.length);
      const small = word.toLowerCase();
      const stem = [...stemList.keys()].find((s) => small.startsWith(s));
      if (!stem || !/^[A-ZÄÖÜ]/.test(word)) continue;
      const provenance = stemList.get(stem) as string;
      const dash = word.indexOf('-');
      if (dash > 0) {
        // „Nordlicht-Farbkarte": the name is the part before the hyphen.
        finds.push({
          name: word.slice(0, dash),
          art: 'produkt',
          grund: `Wortstamm von „${provenance}"`,
          von: from,
          bis: from + dash + 1,
          einleitungVon: intro(text, from),
        });
        continue;
      }
      const until = extendStem(text, from);
      if (occupied(from, until)) continue;
      finds.push({
        name: text.slice(from, until).replace(/[®™]$/, ''),
        art: 'produkt',
        grund: `Wortstamm von „${provenance}"`,
        von: from,
        bis: until,
        einleitungVon: intro(text, from),
      });
    }
  }

  return finds.sort((a, b) => a.von - b.von);
}

/**
 * How far a stem find reaches. The following capitalised words belong to the
 * name only when the name stands alone up to the next punctuation
 * („, Weberflex Stufe Kontrast."); inside a sentence („mit Nordlicht Tiefgrund
 * vorbehandeln") only codes and numbers go with it, so the generic noun stays.
 */
function extendStem(text: string, from: number): number {
  const first = nameFrom(text, from);
  if (!first) return from;
  const afterwards = text.slice(first.bis).match(/^[®™]?\s*(\S?)/)?.[1] ?? '';
  const standalone = afterwards === '' || /[,;.)\n]/.test(afterwards);
  if (standalone) return markerAfter(text, first.bis);
  // Only the stem word plus codes: „Weberfix Kleber D2" → „Weberfix".
  const parts = tokens(text, from, first.bis);
  let until = parts[0]?.bis ?? from;
  for (const t of parts.slice(1)) {
    if (!/\d/.test(t.text) && !/^[A-ZÄÖÜ0-9]{2,}$/.test(t.text)) break;
    until = t.bis;
  }
  return markerAfter(text, until);
}

/** Start of an introducing word directly before a name, or the name's own start. */
function intro(text: string, from: number): number {
  const before = text.slice(Math.max(0, from - 30), from);
  const m = new RegExp(`(?:(?:${TRIGGERS.join('|')})[ \\t]*:?|von)[ \\t]+$`, 'i').exec(before);
  if (!m) return from;
  const word = m[0].replace(/\s*:?\s*$/, '');
  if (word.toLowerCase() !== 'von' && !isTrigger(word)) return from;
  return from - m[0].length;
}

/** Names grouped: one entry per distinct name, with how often it occurs. */
export function summariseNames(
  finds: readonly NameFind[],
): { name: string; art: NameKind; grund: string; anzahl: number }[] {
  const out = new Map<string, { name: string; art: NameKind; grund: string; anzahl: number }>();
  for (const f of finds) {
    const key = normalName(f.name);
    const da = out.get(key);
    if (da) da.anzahl += 1;
    else out.set(key, { name: f.name.replace(/[®™]/g, ''), art: f.art, grund: f.grund, anzahl: 1 });
  }
  return [...out.values()];
}
