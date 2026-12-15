import {
  childHeadings,
  kindOf,
  longTextOf,
  type ManualChange,
  type OutlineText,
  outlineTextsIn,
  parentTitleKey,
  plainText,
  type Position,
  shortTextOf,
  type TextFields,
  type Title,
  withoutFormatting,
} from '@lv-studio/lv-model';
import { setOverride } from './merge.js';
import {
  type EditOptions,
  type EditResult,
  insertPosition,
  type Lv,
  positionRefusal,
  type Target,
} from './lvedit.js';

/**
 * Texts in the Gliederung (GL.5, decision 0070): a text beside Gliederungspunkte or at the start of the LV
 * (`OutlineText`, no OZ), and the texts between positions, which stay positions of the kind `text` with an
 * OZ. For the planner both are „Text“ (NE1b.1, 10.12.2026); in GAEB both are a `Remark`.
 *
 * Every function is pure and returns the LV after the change with one sentence for the log, or the German
 * reason why not. The store writes the log line and the undo step, once per action.
 *
 * A text crosses between the two kinds only where nothing is lost: a text beside Gliederungspunkte dropped
 * among positions becomes a text position (its first line the Kurztext, the rest the Langtext, as typed), and
 * a text position dragged beside Gliederungspunkte becomes a text there when it is the planner's own (not
 * generated), carries no Prüfmarke and no open conflict, and no position points to it.
 */

/** Where a text goes among the Gliederungspunkte. */
export type OutlineTextPlace =
  /** The very start of the LV: before everything else. */
  | { kind: 'start' }
  /** Beside the Gliederungspunkt `title`, among its siblings: right before it, or right after it (and all below it). */
  | { kind: 'before' | 'after'; title: string }
  /** Right before or after another text beside Gliederungspunkte. */
  | { kind: 'before' | 'after'; text: string }
  /** Into the Gliederungspunkt `title` (`null`: the top level), after `index` of its Gliederungspunkte (default: the end). */
  | { kind: 'into'; title: string | null; index?: number };

/** Where a text stands: its parent, its slot, and its place in the list of texts. */
interface Spot {
  parent: string | null;
  slot: number;
  /** Where it goes in the list of texts (without the text being moved). */
  at: number;
}

type Resolved =
  | { ok: true; spot: Spot }
  | { ok: false; grund: string }
  | { ok: 'positionen'; title: string; index?: number };

const textsOf = (lv: Pick<Lv, 'outlineTexts'>): OutlineText[] => [...(lv.outlineTexts ?? [])];

const parentOf = (t: OutlineText): string | null => t.parent ?? null;

const noText = 'Diesen Text gibt es in diesem LV nicht.';

/** The text with the line breaks of every system as `\n` and nothing trailing. */
export function normalizeText(text: string): string {
  return text.replace(/\r\n?/g, '\n').trimEnd();
}

/**
 * The first line of a text in plain words, for a row and a sentence (empty: the text is empty). A formatted
 * text (NE12) is read without its marks; a field with its value when the project's fields are given, else
 * by its name.
 */
export function firstLine(text: string, fields?: TextFields): string {
  return (plainText(text, fields ? { fields } : {}).split('\n').find((line) => line.trim() !== '') ?? '').trim();
}

/**
 * A text as a text position's Kurztext (its first line) and Langtext (the rest, as it was typed). The
 * Kurztext carries no formatting (NE12: GAEB's Kurztext has no place for a list, and every reader of a
 * Kurztext reads it as words): bold and a list mark of the first line are left out, a field and a reference
 * stay.
 */
export function textToShortAndLong(text: string): { shortText: string; longText: string } {
  const t = normalizeText(text);
  const at = t.indexOf('\n');
  return at < 0
    ? { shortText: withoutFormatting(t), longText: '' }
    : { shortText: withoutFormatting(t.slice(0, at)), longText: t.slice(at + 1) };
}

/** The whole text of a text position: its Kurztext, then its Langtext on the next line. */
export function textOfPosition(p: Position): string {
  const long = longTextOf(p);
  return long === '' ? shortTextOf(p) : `${shortTextOf(p)}\n${long}`;
}

/** Whether a position is a text between positions (kind `text`). */
export function isTextPosition(p: Position): boolean {
  return kindOf(p) === 'text';
}

const quoted = (text: string) => {
  const first = firstLine(text);
  return first === '' ? 'ohne Text' : `„${first.length > 40 ? `${first.slice(0, 39)}…` : first}“`;
};

const headingWords = (t: Title) => `Gliederungspunkt ${t.key} ${t.name}`.trim();

/** Where a text stands, in words for the log and the page: „am Anfang des LV“, „vor Gliederungspunkt 1.02 Boden“. */
function spotWords(lv: Pick<Lv, 'titles'>, parent: string | null, slot: number): string {
  const heads = childHeadings(lv, parent);
  const next = heads[slot];
  const before = heads[slot - 1];
  if (parent === null && slot === 0) return 'am Anfang des LV';
  if (next) return `vor ${headingWords(next)}`;
  if (before) return `nach ${headingWords(before)}`;
  const up = lv.titles.find((t) => t.key === parent);
  return up ? `in ${headingWords(up)}` : 'am Ende des LV';
}

/** Where the text `id` stands, in words („am Anfang des LV“, „nach Gliederungspunkt 2 Ausbau“); null when it is not there. */
export function outlineTextWhere(
  lv: Pick<Lv, 'titles' | 'outlineTexts'>,
  id: string,
): string | null {
  const text = (lv.outlineTexts ?? []).find((t) => t.id === id);
  return text ? spotWords(lv, parentOf(text), text.slot) : null;
}

/** A free id for a new text: `t1`, `t2` … */
function freeId(texts: readonly OutlineText[]): string {
  const taken = new Set(texts.map((t) => t.id));
  let n = texts.length + 1;
  while (taken.has(`t${n}`)) n += 1;
  return `t${n}`;
}

/** The index in `texts` of the first (`first`) or after the last text of `parent` at `slot`; none: the end. */
function edgeOf(
  texts: readonly OutlineText[],
  parent: string | null,
  slot: number,
  first: boolean,
): number {
  const same = texts
    .map((t, i) => (parentOf(t) === parent && t.slot === slot ? i : -1))
    .filter((i) => i >= 0);
  if (same.length === 0) return texts.length;
  return first ? (same[0] as number) : (same.at(-1) as number) + 1;
}

/** Why the Gliederungspunkt `key` takes no text beside Gliederungspunkte (it holds positions); null when it does. */
function holdsPositions(lv: Lv, key: string): boolean {
  return lv.positions.some((p) => p.title === key);
}

/**
 * Where a place is, on the LV with the moved text (if any) taken out of `texts`. A place among positions
 * comes back as `positionen` (the text would be a text position there).
 */
function resolve(lv: Lv, texts: readonly OutlineText[], place: OutlineTextPlace): Resolved {
  if (place.kind === 'start')
    return { ok: true, spot: { parent: null, slot: 0, at: edgeOf(texts, null, 0, true) } };
  if ('text' in place) {
    const at = texts.findIndex((t) => t.id === place.text);
    const ref = texts[at];
    if (!ref) return { ok: false, grund: noText };
    return {
      ok: true,
      spot: { parent: parentOf(ref), slot: ref.slot, at: place.kind === 'before' ? at : at + 1 },
    };
  }
  if (place.kind === 'into') {
    const key = place.title;
    if (key !== null && !lv.titles.some((t) => t.key === key))
      return { ok: false, grund: `Gliederungspunkt ${key} gibt es in diesem LV nicht.` };
    if (key !== null && holdsPositions(lv, key))
      return {
        ok: 'positionen',
        title: key,
        ...(place.index === undefined ? {} : { index: place.index }),
      };
    const heads = childHeadings(lv, key).length;
    const slot = Math.max(0, Math.min(place.index ?? heads, heads));
    return { ok: true, spot: { parent: key, slot, at: edgeOf(texts, key, slot, false) } };
  }
  const title = lv.titles.find((t) => t.key === place.title);
  if (!title)
    return { ok: false, grund: `Gliederungspunkt ${place.title} gibt es in diesem LV nicht.` };
  const parent = parentTitleKey(title.key);
  const index = childHeadings(lv, parent).indexOf(title);
  // Before it: the last text before it; after it: the first text after it (and all below it).
  return place.kind === 'before'
    ? { ok: true, spot: { parent, slot: index, at: edgeOf(texts, parent, index, false) } }
    : { ok: true, spot: { parent, slot: index + 1, at: edgeOf(texts, parent, index + 1, true) } };
}

/** The texts with `text` put at `spot`. */
function placed(texts: readonly OutlineText[], text: OutlineText, spot: Spot): OutlineText[] {
  const { parent: _p, ...rest } = text;
  const moved: OutlineText = {
    ...rest,
    ...(spot.parent === null ? {} : { parent: spot.parent }),
    slot: spot.slot,
  };
  return [...texts.slice(0, spot.at), moved, ...texts.slice(spot.at)];
}

const withTexts = (lv: Lv, texts: OutlineText[]): Lv => {
  const { outlineTexts: _before, ...rest } = lv;
  return texts.length > 0 ? { ...rest, outlineTexts: texts } : rest;
};

const positionsHere = (title: string) =>
  `In Gliederungspunkt ${title} stehen Positionen: dort steht ein Text zwischen den Positionen („Text davor“ oder „Text danach“ an einer Position).`;

/**
 * A new text beside Gliederungspunkte or at the start of the LV. Refused with the reason where positions
 * stand (a text there is a text position) and where the place does not exist. An empty text is allowed: the
 * planner writes it on its page. `keys` of the result: the new text's id.
 */
export function insertOutlineText(
  lv: Lv,
  place: OutlineTextPlace,
  text = '',
): EditResult & { id?: string } {
  const texts = textsOf(lv);
  const where = resolve(lv, texts, place);
  if (where.ok === 'positionen') return { ok: false, grund: positionsHere(where.title) };
  if (!where.ok) return where;
  const id = freeId(texts);
  const fresh: OutlineText = { id, slot: 0, text: normalizeText(text) };
  return {
    ok: true,
    lv: withTexts(lv, placed(texts, fresh, where.spot)),
    text: `Text eingefügt ${spotWords(lv, where.spot.parent, where.spot.slot)}${fresh.text === '' ? '' : `: ${quoted(fresh.text)}`}`,
    keys: [id],
    id,
  };
}

/** The text `id` written anew (paragraphs separated by an empty line). Refused when it is gone or unchanged. */
export function editOutlineText(lv: Lv, id: string, text: string): EditResult {
  const texts = textsOf(lv);
  const old = texts.find((t) => t.id === id);
  if (!old) return { ok: false, grund: noText };
  const now = normalizeText(text);
  if (now === old.text) return { ok: false, grund: 'Der Text ist schon so.' };
  return {
    ok: true,
    lv: withTexts(
      lv,
      texts.map((t) => (t.id === id ? { ...t, text: now } : t)),
    ),
    text: `Text ${spotWords(lv, parentOf(old), old.slot)} geändert: ${quoted(now)}`,
    keys: [id],
  };
}

/** Delete the text `id` (undo brings it back). */
export function deleteOutlineText(lv: Lv, id: string): EditResult {
  const texts = textsOf(lv);
  const old = texts.find((t) => t.id === id);
  if (!old) return { ok: false, grund: noText };
  return {
    ok: true,
    lv: withTexts(
      lv,
      texts.filter((t) => t.id !== id),
    ),
    text: `Text ${spotWords(lv, parentOf(old), old.slot)} gelöscht: ${quoted(old.text)}`,
    keys: [],
  };
}

/**
 * The whole text of a text position written anew, as the planner's value: the first line its
 * Kurztext, the rest its Langtext (each by `setOverride`, as a field edited in the table, with the
 * reason). One edit, so the store writes one undo step; `changes` are the lines of the manual history.
 */
export function editTextPosition(
  lv: Lv,
  key: string,
  text: string,
  reason: string,
  at: string,
  firstHistoryId: number,
): EditResult & { changes?: ManualChange[] } {
  const p = lv.positions.find((x) => x.key === key && x.flags.isRemoved !== true);
  if (!p) return { ok: false, grund: 'Diese Position gibt es in diesem LV nicht.' };
  if (!isTextPosition(p))
    return {
      ok: false,
      grund: `Position ${p.oz} ist kein Text; ihr Text steht in Kurztext und Langtext.`,
    };
  const next = textToShortAndLong(text);
  let position = p;
  const changes: ManualChange[] = [];
  for (const field of ['shortText', 'longText'] as const) {
    const was = field === 'shortText' ? shortTextOf(position) : longTextOf(position);
    if (was === next[field]) continue;
    const r = setOverride(
      position,
      field,
      next[field],
      reason,
      at,
      firstHistoryId + changes.length,
    );
    position = r.position;
    changes.push(r.change);
  }
  if (changes.length === 0) return { ok: false, grund: 'Der Text ist schon so.' };
  return {
    ok: true,
    lv: { ...lv, positions: lv.positions.map((x) => (x.key === key ? position : x)) },
    text: `Text ${p.oz} geändert: ${quoted(next.shortText)}`,
    keys: [key],
    changes,
  };
}

/* ---------- moves ---------- */

/** A move of texts, as `planOutlineMove` reports it (the plan's fields the store and the screen read). */
export interface TextMove {
  lv: Lv;
  text: string;
  /** The Gliederungspunkt it is about (the parent, or the one it became a text position in); `''` the top level. */
  titleKey: string;
  /** The positions a text became (keys). */
  moved: string[];
  /** Positions whose OZ changed on the way (a renumbering of their Gliederungspunkt). */
  positions: { key: string; oz: string; ozNew: string }[];
}

export type TextMoveResult = ({ ok: true } & TextMove) | { ok: false; grund: string };

const no = (grund: string): TextMoveResult => ({ ok: false, grund });

function ozChanges(lv: Lv, next: Lv): TextMove['positions'] {
  const old = new Map(lv.positions.map((p) => [p.key, p.oz]));
  return next.positions
    .filter((p) => old.has(p.key) && old.get(p.key) !== p.oz)
    .map((p) => ({ key: p.key, oz: old.get(p.key) as string, ozNew: p.oz }));
}

/**
 * Move the text `id` to `place`; a place among positions (into a Gliederungspunkt that holds them, beside
 * a position: `target`) makes it a text position there, with its words as they were.
 */
export function planTextMove(
  lv: Lv,
  id: string,
  place: OutlineTextPlace | { position: Target },
  options: EditOptions = {},
): TextMoveResult {
  const texts = textsOf(lv);
  const text = texts.find((t) => t.id === id);
  if (!text) return no(noText);
  if ('text' in place && place.text === id) return no('Der Text steht schon an dieser Stelle.');
  const rest = texts.filter((t) => t.id !== id);
  const without = withTexts(lv, rest);
  const where: Resolved | { ok: 'ziel'; target: Target } =
    'position' in place ? { ok: 'ziel', target: place.position } : resolve(without, rest, place);
  if (where.ok === false) return where;
  if (where.ok === true) {
    const next = placed(rest, text, where.spot);
    const group = (list: readonly OutlineText[]) =>
      list
        .filter((t) => parentOf(t) === parentOf(text) && t.slot === text.slot)
        .map((t) => t.id)
        .join(' ');
    if (
      where.spot.parent === parentOf(text) &&
      where.spot.slot === text.slot &&
      group(next) === group(texts)
    ) {
      return no('Der Text steht schon an dieser Stelle.');
    }
    return {
      ok: true,
      lv: withTexts(lv, next),
      text: `Text ${quoted(text.text)} verschoben, jetzt ${spotWords(lv, where.spot.parent, where.spot.slot)}`,
      titleKey: where.spot.parent ?? '',
      moved: [],
      positions: [],
    };
  }
  // Among positions: a text position there, with the same words.
  const target: Target =
    where.ok === 'ziel'
      ? where.target
      : { title: where.title, ...(where.index === undefined ? {} : { index: where.index }) };
  const refused = positionRefusal(without, target.title);
  if (refused) return no(refused);
  const { shortText, longText } = textToShortAndLong(text.text);
  const r = insertPosition(without, target, { shortText, longText, art: 'text' }, options);
  if (!r.ok) return r;
  const key = r.keys[0] as string;
  const oz = r.lv.positions.find((p) => p.key === key)?.oz ?? '';
  return {
    ok: true,
    lv: r.lv,
    text: `Text ${quoted(text.text)} zwischen Positionen verschoben: jetzt Text ${oz} in Gliederungspunkt ${target.title}`,
    titleKey: target.title,
    moved: [key],
    positions: ozChanges(without, r.lv),
  };
}

/**
 * Why the positions `keys` cannot become texts beside Gliederungspunkte without losing something; null
 * when they can. Only the planner's own text positions cross, without Prüfmarke, open conflict or a position
 * pointing to them.
 */
export function hintTextsCrossRefusal(lv: Lv, keys: readonly string[]): string | null {
  const chosen = lv.positions.filter((p) => keys.includes(p.key) && p.flags.isRemoved !== true);
  if (chosen.length === 0) return 'Keine Position zum Verschieben markiert.';
  for (const p of chosen) {
    if (kindOf(p) !== 'text') {
      return 'Neben Gliederungspunkten stehen keine Positionen, nur Texte; Positionen auf einen Gliederungspunkt oder zwischen Positionen ziehen.';
    }
    if (!p.manual)
      return `Text ${p.oz} ist erzeugt; neben Gliederungspunkten verlöre er seine Quelle. Er bleibt zwischen Positionen.`;
    if ((p.marks ?? []).length > 0)
      return `Text ${p.oz} trägt eine Prüfmarke; neben Gliederungspunkten ginge sie verloren.`;
    if (Object.keys(p.conflicts).length > 0)
      return `Text ${p.oz} hat einen offenen Konflikt; erst entscheiden, dann verschieben.`;
    const pointing = lv.positions.find(
      (q) =>
        q.flags.isRemoved !== true &&
        !keys.includes(q.key) &&
        (q.addOnTo === p.key || q.executionAs === p.key),
    );
    if (pointing)
      return `Position ${pointing.oz} verweist auf Text ${p.oz}; er bleibt zwischen Positionen.`;
  }
  return null;
}

/**
 * Text positions (`keys`, in their LV order) dragged beside Gliederungspunkte become texts there, with their
 * words; the positions leave the LV (undo brings them back). Refused with the reason when one of them
 * would lose something (`hintTextsCrossRefusal`) or the place does not take texts.
 */
export function planHintTextsOut(
  lv: Lv,
  keys: readonly string[],
  place: OutlineTextPlace,
): TextMoveResult {
  const why = hintTextsCrossRefusal(lv, keys);
  if (why) return no(why);
  const chosen = lv.positions.filter((p) => keys.includes(p.key) && p.flags.isRemoved !== true);
  const remaining = lv.positions.filter((p) => !chosen.includes(p));
  const base: Lv = { ...lv, positions: remaining };
  const texts = textsOf(lv);
  const where = resolve(base, texts, place);
  if (where.ok === 'positionen')
    return no(
      `In Gliederungspunkt ${where.title} stehen Positionen; dort bleibt ein Text zwischen den Positionen. Ihn zwischen die Positionen ziehen.`,
    );
  if (!where.ok) return where;
  let next = texts;
  let at = where.spot.at;
  for (const p of chosen) {
    const fresh: OutlineText = {
      id: freeId(next),
      slot: 0,
      text: normalizeText(textOfPosition(p)),
    };
    next = placed(next, fresh, { ...where.spot, at });
    at += 1;
  }
  return {
    ok: true,
    lv: withTexts(base, next),
    text: `${chosen.length === 1 ? `Text ${chosen[0]?.oz}` : `${chosen.length} Texte (${chosen.map((p) => p.oz).join(', ')})`} neben Gliederungspunkte verschoben, jetzt ohne OZ ${spotWords(base, where.spot.parent, where.spot.slot)}`,
    titleKey: where.spot.parent ?? '',
    moved: [],
    positions: [],
  };
}

/** The entries of one parent in reading order: its texts and its Gliederungspunkte. */
export function siblingEntries(
  lv: Pick<Lv, 'titles' | 'outlineTexts'>,
  parent: string | null,
): ({ kind: 'text'; text: OutlineText } | { kind: 'gliederungspunkt'; title: Title })[] {
  const heads = childHeadings(lv, parent);
  const texts = outlineTextsIn(lv, parent);
  const out: ({ kind: 'text'; text: OutlineText } | { kind: 'gliederungspunkt'; title: Title })[] =
    [];
  heads.forEach((title, i) => {
    for (const text of texts.filter((t) => t.slot === i)) out.push({ kind: 'text', text });
    out.push({ kind: 'gliederungspunkt', title });
  });
  for (const text of texts.filter((t) => t.slot >= heads.length)) out.push({ kind: 'text', text });
  return out;
}
