import {
  kindOf,
  compareOz,
  MAX_OUTLINE_DEPTH,
  DEFAULT_OZ_MASK,
  joinOz,
  ozDepth,
  ozHeadingDigits,
  ozHeadingStep,
  nextHeadingNumber,
  outlineTextsAfterRekey,
  type OutlineText,
  parentTitleKey,
  positionNumber,
  splitOz,
  titleKeyDepth,
  fmt,
  hasQuantityAndPrice,
  type LvState,
  longTextOf,
  type OzMask,
  POSITION_KIND_WORD,
  type Position,
  type PositionKind,
  parseDe,
  positionKinds,
  positionKindWord,
  quantityOf,
  shortTextOf,
  type Title,
  type History,
  type HistoryEntry,
  type AlternativeRole,
  alternativeRoles,
  addOnUnitWarning,
  positionNamesToEnglish,
} from '@lv-studio/lv-model';
import { withDuplicateMark } from './check-marks.js';
import { NO_REASON } from './log.js';
import { isGone } from './merge.js';

/**
 * Editing the structure of an LV the way an AVA program does: delete, move,
 * insert, duplicate, cut / copy / paste, renumber, Positionsart.
 *
 * The order of an LV **is** its OZ order — `carryManual` and every export
 * sort by OZ — so moving a position means giving it a new OZ. A generated
 * position that was moved or renumbered is marked `ozGesetzt`, and the next
 * regeneration keeps its number and title instead of the generator's: the
 * source link (key, rooms, formula) never changes, only where it stands.
 * A deletion is `geloescht` + `flags.isRemoved`, and it survives a
 * regeneration for the same reason.
 *
 * Every function is pure and returns either the new LV with one sentence for
 * the log, or a refusal with the reason in German. Nothing here writes the log
 * or the undo stack — the store does, once per action.
 */

export interface Lv {
  titles: Title[];
  positions: Position[];
  /** The texts beside Gliederungspunkte (gbn/23); absent: none. Every edit carries them. */
  outlineTexts?: OutlineText[];
}

export interface EditOptions {
  mask?: OzMask;
  /**
   * Renumber the target title after a move or insert (`true`), or slot the
   * position into the gap between its neighbours and renumber only when there
   * is none (`false`, the default: an OZ is assigned once).
   */
  autoNumbering?: boolean;
}

export type EditResult =
  | {
      ok: true;
      lv: Lv;
      /** One sentence for the log. */
      text: string;
      /** The positions the action created or touched, e.g. to select them. */
      keys: string[];
      /** Further log lines after `text`, one entry each (e.g. one per removed position). */
      lines?: string[];
    }
  | { ok: false; grund: string };

/** Where a position goes: a title, and a place in it. */
export interface Target {
  title: string;
  /** Index among the title's live (not removed) positions, after taking the moved ones out. Default: end. */
  index?: number;
  /** Insert before this position. Wins over `index`. */
  before?: string;
  /** Insert after this position. Wins over `index`. */
  after?: string;
}

const no = (why: string): EditResult => ({ ok: false, grund: why });

function maskOf(options: EditOptions): OzMask {
  return options.mask ?? DEFAULT_OZ_MASK;
}

function isLive(position: Position): boolean {
  return position.flags.isRemoved !== true;
}

function number(oz: string): number {
  return positionNumber(oz);
}

function sorted(positions: Position[]): Position[] {
  return [...positions].sort((a, b) => compareOz(a.oz, b.oz));
}

/** The positions of a title in LV order, removed ones included. */
export function positionsIn(lv: Lv, title: string): Position[] {
  return sorted(lv.positions.filter((p) => p.title === title));
}

function freeKey(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

function titleName(lv: Lv, key: string): string {
  return lv.titles.find((t) => t.key === key)?.name ?? key;
}

/* ---------- numbering ---------- */

type Numbering = { ok: true; numbers: Map<string, number> } | { ok: false; grund: string };

/** New position numbers for a title's positions in the given order: each the next multiple of `step`. */
function numberAll(sequence: readonly Position[], mask: OzMask): Numbering {
  const numbers = new Map<string, number>();
  let before = 0;
  for (let i = 0; i < sequence.length; i += 1) {
    const p = sequence[i] as Position;
    const n = Math.floor(before / mask.step) * mask.step + mask.step;
    if (String(n).length > mask.position) {
      return { ok: false, grund: `Die OZ-Maske hat nur ${mask.position} Stellen für Positionen.` };
    }
    numbers.set(p.key, n);
    before = n;
  }
  return { ok: true, numbers };
}

/**
 * Numbers for the positions in `neu`, slotted between their neighbours. Fails
 * when a gap is too small — then the caller renumbers the title.
 */
function fitIn(sequence: readonly Position[], fresh: ReadonlySet<string>, mask: OzMask): Numbering {
  const numbers = new Map<string, number>();
  let i = 0;
  let before = 0;
  while (i < sequence.length) {
    const p = sequence[i] as Position;
    if (!fresh.has(p.key)) {
      before = number(p.oz);
      i += 1;
      continue;
    }
    const run: Position[] = [];
    while (i < sequence.length && fresh.has((sequence[i] as Position).key)) {
      run.push(sequence[i] as Position);
      i += 1;
    }
    const afterwards = sequence[i];
    if (!afterwards) {
      run.forEach((x, k) => {
        numbers.set(x.key, Math.floor(before / mask.step) * mask.step + mask.step * (k + 1));
      });
    } else {
      const until = number(afterwards.oz);
      const gap = until - before;
      if (gap - 1 < run.length) return { ok: false, grund: 'keine Lücke' };
      run.forEach((x, k) => {
        numbers.set(x.key, before + Math.floor((gap * (k + 1)) / (run.length + 1)));
      });
    }
    before = numbers.get((run.at(-1) as Position).key) as number;
  }
  for (const n of numbers.values()) {
    if (String(n).length > mask.position) {
      return { ok: false, grund: `Die OZ-Maske hat nur ${mask.position} Stellen für Positionen.` };
    }
  }
  return { ok: true, numbers };
}

/** Write numbers into a title's positions; generated ones whose OZ changes become `ozGesetzt`. */
function setNumbers(
  positions: Position[],
  title: string,
  numbers: Map<string, number>,
  mask: OzMask,
): Position[] {
  return positions.map((p) => {
    const n = numbers.get(p.key);
    if (n === undefined) return p;
    const oz = joinOz({ title, position: n }, mask);
    if (oz === p.oz && p.title === title) return p;
    return { ...p, oz, title, ...(p.manual ? {} : { ozSet: true }) };
  });
}

/**
 * Put `reihe` (the title's positions in their new order) into the LV with
 * OZ for the ones in `neu`; renumbers the title when asked or when no gap is
 * free. Returns the positions and whether the title was renumbered.
 */
function orderTitles(
  lv: Lv,
  title: string,
  sequence: Position[],
  fresh: ReadonlySet<string>,
  options: EditOptions,
): { ok: true; positions: Position[]; renumbered: boolean } | { ok: false; grund: string } {
  const mask = maskOf(options);
  const without = lv.positions.filter((p) => !sequence.some((r) => r.key === p.key));
  let renumbered = options.autoNumbering === true;
  let numbers: Numbering = renumbered ? numberAll(sequence, mask) : fitIn(sequence, fresh, mask);
  if (!numbers.ok && !renumbered) {
    renumbered = true;
    numbers = numberAll(sequence, mask);
  }
  if (!numbers.ok) return numbers;
  return {
    ok: true,
    positions: sorted([...without, ...setNumbers(sequence, title, numbers.numbers, mask)]),
    renumbered: renumbered,
  };
}

/** The title's positions with `einfuegen` placed at the target, moved ones taken out first. */
function sequenceWith(lv: Lv, destination: Target, toInsert: Position[]): Position[] {
  const weg = new Set(toInsert.map((p) => p.key));
  const rest = positionsIn(lv, destination.title).filter((p) => !weg.has(p.key));
  let at = rest.length;
  if (destination.before !== undefined && rest.some((p) => p.key === destination.before)) {
    at = rest.findIndex((p) => p.key === destination.before);
  } else if (destination.after !== undefined && rest.some((p) => p.key === destination.after)) {
    at = rest.findIndex((p) => p.key === destination.after) + 1;
  } else if (destination.index !== undefined) {
    // The index counts what the planner sees: live positions.
    const live = rest.filter(isLive);
    const anchor = live[Math.max(0, destination.index)];
    at = anchor ? rest.indexOf(anchor) : rest.length;
  }
  return [...rest.slice(0, at), ...toInsert, ...rest.slice(at)];
}

/* ---------- delete ---------- */

/**
 * Delete positions. They stay in the LV as „entfernt" (`geloescht` +
 * `flags.isRemoved`): out of every total, export and check, back with undo
 * or `wiederherstellen`, and a regeneration does not bring them back.
 */
export function deletePositions(
  lv: Lv,
  keys: readonly string[],
  at: string,
  why?: string,
): EditResult {
  const destination = new Set(keys);
  const hits = lv.positions.filter((p) => destination.has(p.key) && isLive(p));
  if (hits.length === 0) return no('Keine Position zum Löschen markiert.');
  const positions = lv.positions.map((p) =>
    destination.has(p.key) && isLive(p)
      ? {
          ...p,
          flags: { ...p.flags, isRemoved: true },
          deleted: why ? { at, reason: why } : { at },
        }
      : p,
  );
  // References to a deleted position stay (undo brings it back); the log says who points there.
  const orphaned = referencesFromOutside(
    lv,
    hits.map((p) => p.key),
  );
  return {
    ok: true,
    lv: { ...lv, positions },
    text: `${hits.length === 1 ? 'Position' : `${hits.length} Positionen`} gelöscht: ${hits
      .map((p) => `${p.oz} ${shortTextOf(p)}`.trim())
      .join(', ')}${
      orphaned.length > 0 ? ` · darauf verweisen noch ${orphaned.map((p) => p.oz).join(', ')}` : ''
    }`,
    keys: hits.map((p) => p.key),
  };
}

/** What went with an „entfallen“ position, in words: its values by hand with their reasons, its marks. */
function goneWith(p: Position): string[] {
  const out: string[] = [];
  const why = (reason: string | undefined) => (reason?.trim() ? ` (Grund / Quelle: ${reason.trim()})` : ` (${NO_REASON})`);
  const o = p.overrides;
  if (o.quantity) out.push(`Menge von Hand ${fmt(Number(o.quantity.value))} ${p.unit}`.trimEnd() + why(o.quantity.reason));
  if (o.shortText) out.push(`Kurztext von Hand${why(o.shortText.reason)}`);
  if (o.longText) out.push(`Langtext von Hand${why(o.longText.reason)}`);
  if (p.manualPrice) out.push(`EP von Hand ${fmt(p.manualPrice.value)} €${why(p.manualPrice.reason)}`);
  if (p.ozSet) out.push('OZ von Hand');
  const marks = p.marks ?? [];
  if (marks.length > 0) {
    const notes = marks.map((m) => m.note).filter((n): n is string => !!n);
    out.push(
      `${marks.length === 1 ? '1 Prüfmarke' : `${marks.length} Prüfmarken`}${notes.length > 0 ? ` (${notes.map((n) => `„${n}“`).join(', ')})` : ''}`,
    );
  }
  return out;
}

/**
 * Remove every „entfallen“ position (its source row is gone; it was kept for a value by hand or a
 * mark) from the LV, with what it carried: the planner asks for a clean LV („Tabula rasa“). One edit,
 * so one undo step brings them all back; the log names each position and what went with it, one line
 * each (`lines`). A source row that comes back later is generated new, as any new row.
 */
export function removeGonePositions(lv: Lv): EditResult {
  const gone = lv.positions.filter(isGone);
  if (gone.length === 0) return no('Keine entfallene Position im LV.');
  const n = gone.length;
  return {
    ok: true,
    lv: { ...lv, positions: lv.positions.filter((p) => !isGone(p)) },
    text: `${n === 1 ? '1 entfallene Position' : `${n} entfallene Positionen`} entfernt`,
    keys: gone.map((p) => p.key),
    lines: gone.map((p) => {
      const what = goneWith(p);
      return `Entfallene Position entfernt: ${`${p.oz} ${shortTextOf(p)}`.trim()}${what.length > 0 ? ` · mit ${what.join(', ')}` : ''}`;
    }),
  };
}

/** How many positions `removeGonePositions` would remove now. */
export function gonePositionCount(lv: Pick<Lv, 'positions'>): number {
  return lv.positions.filter(isGone).length;
}

/** Bring back positions the planner deleted. A position removed by a source update is not the planner's to restore. */
export function restorePositions(lv: Lv, keys: readonly string[]): EditResult {
  const destination = new Set(keys);
  const hits = lv.positions.filter((p) => destination.has(p.key) && p.deleted !== undefined);
  if (hits.length === 0) return no('Keine gelöschte Position markiert.');
  const positions = lv.positions.map((p) => {
    if (!destination.has(p.key) || p.deleted === undefined) return p;
    const { deleted: _weg, ...rest } = p;
    const { isRemoved: _auch, ...flags } = p.flags;
    return { ...rest, flags };
  });
  return {
    ok: true,
    lv: { ...lv, positions },
    text: `Wiederhergestellt: ${hits.map((p) => p.oz).join(', ')}`,
    keys: hits.map((p) => p.key),
  };
}

/* ---------- move ---------- */

/**
 * Move positions to a title and a place in it, keeping their order. Generated
 * positions keep their key, rooms and formula — only the OZ changes, and
 * `ozGesetzt` makes the next regeneration keep it.
 */
export function movePositions(
  lv: Lv,
  keys: readonly string[],
  destination: Target,
  options: EditOptions = {},
): EditResult {
  const refused = positionRefusal(lv, destination.title);
  if (refused) return no(refused);
  const chosen = sorted(lv.positions.filter((p) => keys.includes(p.key)));
  if (chosen.length === 0) return no('Keine Position zum Verschieben markiert.');

  const before = new Map(chosen.map((p) => [p.key, p.oz]));
  const sequence = sequenceWith(lv, destination, chosen);
  const fresh = new Set(chosen.map((p) => p.key));
  const ordered = orderTitles(lv, destination.title, sequence, fresh, options);
  if (!ordered.ok) return ordered;

  // The titles the positions came from get renumbered too when asked.
  let positions = ordered.positions;
  if (options.autoNumbering) {
    for (const quelle of new Set(chosen.map((p) => p.title))) {
      if (quelle === destination.title) continue;
      const r = numberTitles({ ...lv, positions }, quelle, options);
      if (r.ok) positions = r.positions;
    }
  }
  const nachher = new Map(positions.map((p) => [p.key, p.oz]));
  const paths = chosen.map((p) => `${before.get(p.key)} → ${nachher.get(p.key)}`);
  return {
    ok: true,
    lv: { ...lv, positions },
    text: `Verschoben nach ${destination.title} ${titleName(lv, destination.title)}: ${paths.join(', ')}${
      ordered.renumbered ? ` · Gliederungspunkt ${destination.title} neu nummeriert` : ''
    }`,
    keys: chosen.map((p) => p.key),
  };
}

/* ---------- renumber ---------- */

function numberTitles(
  lv: Lv,
  title: string,
  options: EditOptions,
): { ok: true; positions: Position[] } | { ok: false; grund: string } {
  const mask = maskOf(options);
  const sequence = positionsIn(lv, title);
  // Live positions first: a deleted one should not take a number the printed LV shows.
  const ordered = [...sequence.filter(isLive), ...sequence.filter((p) => !isLive(p))];
  const numbers = numberAll(ordered, mask);
  if (!numbers.ok) return numbers;
  const without = lv.positions.filter((p) => p.title !== title);
  return {
    ok: true,
    positions: sorted([
      ...without,
      ...setNumbers(sequence, title, numbers.numbers, mask),
    ]),
  };
}

/**
 * Renumber by the OZ mask, e.g. `1.01.0010` in steps of 10. `title: true` renumbers the keys of
 * the Gliederungspunkte as well (01, 02, … in their order).
 */
export function renumber(
  lv: Lv,
  options: EditOptions & { titles?: readonly string[]; title?: boolean } = {},
): EditResult {
  let currentLv: Lv = lv;
  if (options.title) {
    const r = titleKeys(currentLv, currentLv.titles, options);
    if (!r.ok) return r;
    currentLv = r.lv;
  }
  const which = options.titles
    ? options.titles
    : currentLv.titles.map((t) => t.key).filter((k) => currentLv.positions.some((p) => p.title === k));
  let positions = currentLv.positions;
  for (const title of which) {
    const r = numberTitles({ ...currentLv, positions }, title, options);
    if (!r.ok) return no(`Gliederungspunkt ${title}: ${r.grund}`);
    positions = r.positions;
  }
  const changedFlag = positions.filter(
    (p) => lv.positions.find((q) => q.key === p.key)?.oz !== p.oz,
  ).length;
  const mask = maskOf(options);
  return {
    ok: true,
    lv: { ...currentLv, positions },
    text: `Neu nummeriert (Maske ${joinOz({ title: Array.from({ length: Math.min(ozDepth(mask), 2) }, () => '1').join('.'), position: mask.step }, mask)}, Schritt ${mask.step}): ${changedFlag} OZ geändert`,
    keys: positions.map((p) => p.key),
  };
}

/** The titles at or below `key`: the title itself and every `key.…` after it. */
function subtreeOf(titles: readonly Title[], key: string): Title[] {
  return titles.filter((t) => t.key === key || t.key.startsWith(`${key}.`));
}

/** The direct children of a title (`null`: the top-level titles), in LV order. */
function childrenOf(titles: readonly Title[], parent: string | null): Title[] {
  return titles.filter((t) => parentTitleKey(t.key) === parent);
}

/** Index in `titles` right after the title `key` and all of its descendants. */
function subtreeEnd(titles: readonly Title[], key: string): number {
  let end = titles.findIndex((t) => t.key === key) + 1;
  while (end < titles.length && (titles[end] as Title).key.startsWith(`${key}.`)) end += 1;
  return end;
}

/** The last part of a title key as a number (`01.03` → 3). */
function lastNumber(key: string): number {
  return Number(key.split('.').at(-1));
}

/**
 * Give the Gliederungspunkte keys 01, 02, … (below them `01.01`, `01.02`, …) in the order of
 * `sequence`. A Gliederungspunkt's level is the number of parts of its current key, or what
 * `depthOf` says (a move to another level); its parent is the nearest one before it that is one
 * level up. The first top-level number is the lowest existing one (at most 1). Positions follow
 * their Gliederungspunkt with their position number; texts beside Gliederungspunkte follow theirs.
 */
function titleKeys(
  lv: Lv,
  sequence: readonly Title[],
  options: EditOptions,
  depthOf: (t: Title) => number = (t) => titleKeyDepth(t.key),
): { ok: true; lv: Lv; renamed: Map<string, string> } | { ok: false; grund: string } {
  const mask = maskOf(options);
  const start = Math.min(
    ...sequence.filter((t) => depthOf(t) === 1 && titleKeyDepth(t.key) === 1).map((t) => Number(t.key)).filter(Number.isFinite),
    1,
  );
  const fresh = new Map<string, string>();
  const counters: number[] = [];
  const path: string[] = [];
  for (const t of sequence) {
    const depth = depthOf(t);
    if (depth > 1 && path[depth - 2] === undefined) {
      return { ok: false, grund: `Gliederungspunkt ${t.key} hat keinen Gliederungspunkt über sich.` };
    }
    // Each level counts in its own step (1 or 10); the top level starts at 0 when the LV has a 0.
    const step = ozHeadingStep(mask, depth);
    const previous = counters[depth - 1];
    const n = previous === undefined ? (depth === 1 && start === 0 ? 0 : step) : previous + step;
    const digits = ozHeadingDigits(mask, depth);
    if (String(n).length > digits) {
      return { ok: false, grund: `Gliederungspunkt „${t.name}“ bräuchte auf Ebene ${depth} die Nummer ${n}; die Ebene hat ${digits} ${digits === 1 ? 'Stelle' : 'Stellen'}.` };
    }
    counters[depth - 1] = n;
    counters.length = depth;
    const part = String(n).padStart(digits, '0');
    const key = depth === 1 ? part : `${path[depth - 2]}.${part}`;
    path[depth - 1] = key;
    path.length = depth;
    fresh.set(t.key, key);
  }
  const titles = sequence.map((t) => {
    const key = fresh.get(t.key) ?? t.key;
    if (key === t.key) return { ...t };
    return { ...t, key, ...(t.manual ? {} : { origin: t.origin ?? t.key }) };
  });
  const positions = lv.positions.map((p) => {
    const key = fresh.get(p.title);
    if (key === undefined || key === p.title) return p;
    const oz = joinOz({ title: key, position: splitOz(p.oz, mask)?.position ?? p.oz.split('.').at(-1) ?? '' }, mask);
    return { ...p, oz, title: key, ...(p.manual ? {} : { ozSet: true }) };
  });
  const outlineTexts = outlineTextsAfterRekey(lv.outlineTexts, fresh, titles, lv.titles);
  return { ok: true, lv: { titles, positions: sorted(positions), ...(outlineTexts ? { outlineTexts } : {}) }, renamed: fresh };
}

/** What a Gliederungspunkt is called in a sentence: its key and name. */
function headingWords(title: Title): string {
  return `Gliederungspunkt ${title.key} ${title.name}`.trim();
}

/** The reason a Gliederungspunkt that does not exist is refused. */
function noHeading(key: string): string {
  return `Gliederungspunkt ${key} gibt es in diesem LV nicht.`;
}

/** Why `parent` takes no Gliederungspunkt: it holds positions. `null` when it may. */
export function headingRefusal(lv: Pick<Lv, 'titles' | 'positions'>, parent: string): string | null {
  if (!lv.positions.some((p) => p.title === parent)) return null;
  return `Gliederungspunkt ${parent} hält Positionen; ein Gliederungspunkt hält entweder Gliederungspunkte oder Positionen. Erst die Positionen verschieben.`;
}

/**
 * Why `title` takes no positions, or `null` when it may: it holds Gliederungspunkte, or texts that
 * stand beside Gliederungspunkte (a text beside positions is a position of kind `text`).
 */
export function positionRefusal(lv: Lv, title: string): string | null {
  if (!lv.titles.some((t) => t.key === title)) return noHeading(title);
  if (lv.titles.some((t) => parentTitleKey(t.key) === title)) {
    return `Gliederungspunkt ${title} hält Gliederungspunkte und nimmt keine Positionen auf; ein Gliederungspunkt hält entweder Gliederungspunkte oder Positionen.`;
  }
  if ((lv.outlineTexts ?? []).some((t) => t.parent === title)) {
    return `In Gliederungspunkt ${title} steht ein Text für Gliederungspunkte; Positionen kommen erst hinein, wenn der Text dort weg ist.`;
  }
  return null;
}

/** The deepest level below and at `key` counted from `key` itself (1: no Gliederungspunkt under it). */
function subtreeHeight(titles: readonly Title[], key: string): number {
  const own = titleKeyDepth(key);
  return Math.max(1, ...subtreeOf(titles, key).map((t) => titleKeyDepth(t.key) - own + 1));
}

/**
 * Where a Gliederungspunkt moved to another parent would reach: the level of its deepest
 * Gliederungspunkt there (`parent` `null`: the top level).
 */
export function deepestAfterMove(lv: Pick<Lv, 'titles'>, titleKey: string, parent: string | null): number {
  return (parent === null ? 0 : titleKeyDepth(parent)) + subtreeHeight(lv.titles, titleKey);
}

/**
 * Move a Gliederungspunkt with everything under it to another place among its siblings, or under
 * another parent (`parent`; `null` the top level), on any level as long as no fifth level arises.
 * Refused, with the reason: into itself, under a Gliederungspunkt that holds positions, deeper than
 * four levels. The order of Gliederungspunkte is their OZ order, so they are renumbered in their new
 * order; their positions follow with their position numbers (a generated one becomes `ozGesetzt`, so
 * a regeneration keeps where the planner put it), and so do the texts beside them.
 *
 * The mask in `options` must have the levels the move reaches (`planOutlineMove` widens it).
 */
export function moveTitle(
  lv: Lv,
  titleKey: string,
  index: number,
  options: EditOptions = {},
  parent?: string | null,
): EditResult & { renamed?: ReadonlyMap<string, string> } {
  const title = lv.titles.find((t) => t.key === titleKey);
  if (!title) return no(noHeading(titleKey));
  const from = parentTitleKey(titleKey);
  const target = parent === undefined ? from : parent;
  if (target !== from) {
    if (target !== null && (target === titleKey || target.startsWith(`${titleKey}.`))) {
      return no(`${headingWords(title)} kann nicht in sich selbst verschoben werden.`);
    }
    if (target !== null && !lv.titles.some((t) => t.key === target)) return no(noHeading(target));
    if (target !== null) {
      const why = headingRefusal(lv, target);
      if (why) return no(why);
    }
    const deepest = deepestAfterMove(lv, titleKey, target);
    if (deepest > MAX_OUTLINE_DEPTH) {
      return no(
        `Ein LV hat höchstens ${MAX_OUTLINE_DEPTH} Gliederungsebenen; mit ${titleKey} ${target === null ? 'auf der obersten Ebene' : `unter ${target}`} entstünde die ${deepest === 5 ? 'fünfte' : `${deepest}.`}.`,
      );
    }
  }
  const moving = subtreeOf(lv.titles, titleKey);
  const rest = lv.titles.filter((t) => !moving.includes(t));
  const siblings = childrenOf(rest, target);
  const at = Math.max(0, Math.min(index, siblings.length));
  const anchor = siblings[at];
  const place = anchor
    ? rest.indexOf(anchor)
    : siblings.length > 0
      ? subtreeEnd(rest, (siblings.at(-1) as Title).key)
      : target === null
        ? rest.length
        : subtreeEnd(rest, target);
  const sequence = [...rest.slice(0, place), ...moving, ...rest.slice(place)];
  if (target === from && sequence.every((t, i) => t.key === lv.titles[i]?.key)) {
    return no(`${headingWords(title)} steht schon an dieser Stelle.`);
  }
  const shift = (target === null ? 1 : titleKeyDepth(target) + 1) - titleKeyDepth(titleKey);
  const shifted = new Set(moving);
  const r = titleKeys(lv, sequence, options, (t) => titleKeyDepth(t.key) + (shifted.has(t) ? shift : 0));
  if (!r.ok) return r;
  const newKey = r.renamed.get(titleKey) ?? titleKey;
  const level = titleKeyDepth(newKey);
  return {
    ok: true,
    lv: r.lv,
    text: `${headingWords(title)} verschoben, jetzt ${newKey}${shift !== 0 ? ` auf Ebene ${level}` : ''}; Gliederungspunkte neu nummeriert`,
    keys: r.lv.positions.filter((p) => p.title === newKey || p.title.startsWith(`${newKey}.`)).map((p) => p.key),
    renamed: r.renamed,
  };
}

/** The LV with other titles; the texts beside them follow (`before`: the titles as they were). */
function withTitles(lv: Lv, titles: Title[]): Lv {
  const outlineTexts = outlineTextsAfterRekey(lv.outlineTexts, new Map(), titles, lv.titles);
  return { ...lv, titles, ...(outlineTexts ? { outlineTexts } : {}) };
}

/** Rename a Gliederungspunkt. Its number and its positions' OZ stay. */
export function renameTitle(lv: Lv, titleKey: string, name: string): EditResult {
  const title = lv.titles.find((t) => t.key === titleKey);
  if (!title) return no(noHeading(titleKey));
  const newName = name.trim();
  if (newName === '') return no('Der Name darf nicht leer sein.');
  if (newName === title.name) return no('Der Name ist schon so.');
  return {
    ok: true,
    lv: { ...lv, titles: lv.titles.map((t) => (t.key === titleKey ? { ...t, name: newName } : t)) },
    text: `Gliederungspunkt ${titleKey} umbenannt: „${title.name}“ → „${newName}“`,
    keys: [],
  };
}

/**
 * Delete a Gliederungspunkt with everything under it. Only an empty one: one that holds positions
 * (live or „entfernt“), itself or further down, is refused; the positions are moved or deleted first.
 */
export function deleteTitle(lv: Lv, titleKey: string): EditResult {
  const title = lv.titles.find((t) => t.key === titleKey);
  if (!title) return no(noHeading(titleKey));
  const gone = subtreeOf(lv.titles, titleKey);
  const goneKeys = new Set(gone.map((t) => t.key));
  const held = lv.positions.filter((p) => goneKeys.has(p.title));
  if (held.length > 0) {
    return no(`${headingWords(title)} enthält ${held.length} Position(en). Erst verschieben oder löschen.`);
  }
  return {
    ok: true,
    lv: withTitles(lv, lv.titles.filter((t) => !goneKeys.has(t.key))),
    text: `${headingWords(title)} gelöscht${gone.length > 1 ? ` (mit ${gone.length - 1} Gliederungspunkt(en) darunter)` : ''}`,
    keys: [],
  };
}

/* ---------- insert ---------- */

/**
 * Insert a Gliederungspunkt by hand at a place among its siblings (`parent`: under that one, `null`
 * the top level). Refused where the parent holds positions (`planOutlineInsert` moves them in) and
 * where the mask has no level for it (`planOutlineInsert` widens the mask).
 */
export function insertTitle(
  lv: Lv,
  index: number,
  name: string,
  options: EditOptions = {},
  parent: string | null = null,
): EditResult & { titleKey?: string } {
  const mask = maskOf(options);
  const depth = parent === null ? 1 : titleKeyDepth(parent) + 1;
  if (parent !== null) {
    if (!lv.titles.some((t) => t.key === parent)) return no(noHeading(parent));
    if (depth > MAX_OUTLINE_DEPTH) {
      return no(`Ein LV hat höchstens ${MAX_OUTLINE_DEPTH} Gliederungsebenen; unter ${parent} entstünde die fünfte.`);
    }
    if (depth > ozDepth(mask)) return no(`Die OZ-Maske hat ${ozDepth(mask)} Gliederungsebene(n); unter ${parent} entstünde Ebene ${depth}.`);
    const why = headingRefusal(lv, parent);
    if (why) return no(why);
  }
  const siblings = childrenOf(lv.titles, parent);
  const at = Math.max(0, Math.min(index, siblings.length));
  const before = siblings[at - 1];
  const afterwards = siblings[at];
  const a = before ? lastNumber(before.key) : 0;
  const b = afterwards ? lastNumber(afterwards.key) : Number.POSITIVE_INFINITY;
  const newName = name.trim() === '' ? 'Neuer Gliederungspunkt' : name.trim();
  const slot = before
    ? subtreeEnd(lv.titles, before.key)
    : afterwards
      ? lv.titles.indexOf(afterwards)
      : parent === null
        ? lv.titles.length
        : subtreeEnd(lv.titles, parent);
  const prefix = parent === null ? '' : `${parent}.`;
  // The next number in the level's step when it is free, else any free one between the neighbours.
  const stepped = nextHeadingNumber(a, ozHeadingStep(mask, depth));
  const free = stepped < b ? stepped : a + 1;
  if (!options.autoNumbering && b - a > 1 && String(free).length <= ozHeadingDigits(mask, depth)) {
    const key = `${prefix}${String(free).padStart(ozHeadingDigits(mask, depth), '0')}`;
    const titles = [...lv.titles.slice(0, slot), { key, name: newName, manual: true }, ...lv.titles.slice(slot)];
    return {
      ok: true,
      lv: withTitles(lv, titles),
      text: `Gliederungspunkt ${key} ${newName} eingefügt`,
      keys: [],
      titleKey: key,
    };
  }
  // No free number between the neighbours: the titles are renumbered.
  const placeholder: Title = { key: `${prefix}__neu__`, name: newName, manual: true };
  const sequence = [...lv.titles.slice(0, slot), placeholder, ...lv.titles.slice(slot)];
  const r = titleKeys(lv, sequence, options);
  if (!r.ok) return r;
  const index2 = sequence.indexOf(placeholder);
  const key = r.lv.titles[index2]?.key ?? '';
  const titles = r.lv.titles.map((t, i) => (i === index2 ? { key, name: newName, manual: true } : t));
  return {
    ok: true,
    lv: { ...r.lv, titles },
    text: `Gliederungspunkt ${key} ${newName} eingefügt; Gliederungspunkte neu nummeriert`,
    keys: [],
    titleKey: key,
  };
}

export interface NewPosition {
  shortText: string;
  longText?: string;
  unit?: string;
  quantity?: number;
  unitPrice?: number | null;
  art?: PositionKind;
  wahlGruppe?: string;
  /** Role in the Wahl group (gbn/11). Only with `art: 'wahl'`. */
  wahlRolle?: AlternativeRole;
  /** Bedarfsposition mit / ohne GP (gbn/11). Only with `art: 'bedarf'`; default mit GP. */
  mitGp?: boolean;
  /** Key of the base position (gbn/11). Only with `art: 'zulage'`. */
  zulageZu?: string;
  /** Key of an Ausführungsbeschreibung (gbn/11). Only on a kind with quantity and price. */
  ausfuehrungWie?: string;
}

/** The kind-specific fields of `felder` that belong to `art`, and nothing else. */
function kindFields(
  kind: PositionKind,
  felder: Omit<NewPosition, 'shortText'>,
): Pick<Position, 'alternativeGroup' | 'alternativeRole' | 'withTotal' | 'addOnTo' | 'executionAs'> {
  const group = felder.wahlGruppe?.trim();
  return {
    ...(kind === 'wahl' && group ? { alternativeGroup: group } : {}),
    ...(kind === 'wahl' && felder.wahlRolle ? { alternativeRole: felder.wahlRolle } : {}),
    ...(kind === 'bedarf' ? { withTotal: felder.mitGp !== false } : {}),
    ...(kind === 'zulage' && felder.zulageZu ? { addOnTo: felder.zulageZu } : {}),
    ...(hasQuantityAndPrice({ kind }) && felder.ausfuehrungWie
      ? { executionAs: felder.ausfuehrungWie }
      : {}),
  };
}

function byHandPosition(
  felder: NewPosition,
  title: string,
  key: string,
  extra: Partial<Position> = {},
): Position {
  const kind = felder.art ?? 'normal';
  // A kind without quantity and price has none — not a 0 (gbn/11).
  const withQuantity = hasQuantityAndPrice({ kind });
  return {
    key,
    oz: '',
    title,
    unit: withQuantity ? (felder.unit ?? '') : '',
    source: {
      shortText: felder.shortText,
      longText: felder.longText ?? '',
      quantity: withQuantity ? (felder.quantity ?? 0) : 0,
    },
    unitPrice: withQuantity ? (felder.unitPrice ?? null) : null,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    manual: true,
    kind,
    ...kindFields(kind, felder),
    ...extra,
  };
}

/** Place new hand positions at a target and number them. */
function place(
  lv: Lv,
  fresh: Position[],
  destination: Target,
  options: EditOptions,
): { ok: true; lv: Lv; positions: Position[] } | { ok: false; grund: string } {
  const refused = positionRefusal(lv, destination.title);
  if (refused) return { ok: false, grund: refused };
  const withNew: Lv = { ...lv, positions: [...lv.positions, ...fresh] };
  const sequence = sequenceWith(withNew, destination, fresh);
  const ordered = orderTitles(withNew, destination.title, sequence, new Set(fresh.map((p) => p.key)), options);
  if (!ordered.ok) return ordered;
  // Hand positions are named after their first OZ, as `manualPosition` does.
  const taken = new Set(lv.positions.map((p) => p.key));
  const renamed = new Map<string, string>();
  const positions = ordered.positions.map((p) => {
    if (!fresh.some((n) => n.key === p.key)) return p;
    const key = freeKey(`manual:${p.oz}`, taken);
    taken.add(key);
    renamed.set(p.key, key);
    return { ...p, key };
  });
  return {
    ok: true,
    lv: { ...lv, positions },
    positions: positions.filter((p) => [...renamed.values()].includes(p.key)),
  };
}

/**
 * Insert a hand position above or below a position, or at a place in a
 * title. Freely editable, never locked, no source (like `manualPosition`).
 */
export function insertPosition(
  lv: Lv,
  destination: Target,
  felder: NewPosition,
  options: EditOptions = {},
): EditResult {
  const r = place(lv, [byHandPosition(felder, destination.title, '__neu__0')], destination, options);
  if (!r.ok) return r;
  const p = r.positions[0] as Position;
  const kind = kindOf(p);
  return {
    ok: true,
    lv: r.lv,
    text: `${kind === 'normal' ? 'Position' : positionKindWord(p)} ${p.oz} eingefügt${
      felder.shortText ? `: ${felder.shortText}` : ''
    }`,
    keys: [p.key],
  };
}

/** A text between positions (kind `text`): words only, no quantity, no price. */
export function insertHintText(
  lv: Lv,
  destination: Target,
  text: string,
  options: EditOptions = {},
): EditResult {
  const { short, long } = shortAndLong(text);
  return insertPosition(lv, destination, { shortText: short, longText: long, art: 'text' }, options);
}

/** First line = short text, the rest = long text. */
function shortAndLong(text: string): { short: string; long: string } {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  return { short: (lines[0] ?? '').trim(), long: lines.slice(1).join('\n').trim() };
}

/**
 * An Ausführungsbeschreibung (gbn/11): a position with OZ, short and long
 * text, **without** quantity, unit and price — shown as „—" with the word,
 * never as 0. Other positions point to it with `setExecutionLike`.
 */
export function insertExecutionDescription(
  lv: Lv,
  destination: Target,
  texts: { shortText: string; longText?: string },
  options: EditOptions = {},
): EditResult {
  if (texts.shortText.trim() === '') {
    return no('Eine Ausführungsbeschreibung braucht einen Kurztext.');
  }
  return insertPosition(
    lv,
    destination,
    {
      shortText: texts.shortText.trim(),
      longText: texts.longText ?? '',
      art: 'ausfuehrungsbeschreibung',
    },
    options,
  );
}

/* ---------- duplicate ---------- */

/** The planner's current values of a position as a hand position's fields. */
function fieldsOf(p: Position): NewPosition {
  return {
    shortText: shortTextOf(p),
    longText: longTextOf(p),
    unit: p.unit,
    quantity: quantityOf(p),
    unitPrice: p.unitPrice,
    art: kindOf(p),
    ...(p.alternativeGroup ? { wahlGruppe: p.alternativeGroup } : {}),
    ...(p.alternativeRole ? { wahlRolle: p.alternativeRole } : {}),
    ...(p.withTotal !== undefined ? { mitGp: p.withTotal } : {}),
    ...(p.addOnTo ? { zulageZu: p.addOnTo } : {}),
    ...(p.executionAs ? { ausfuehrungWie: p.executionAs } : {}),
  };
}

/**
 * Duplicate positions: each copy is a hand position directly below its
 * original, with the current texts, quantity and price. A copy of a generated
 * quantity does not follow its rooms — its formula says what it was copied
 * from, so nobody takes it for a calculated number.
 *
 * With `at` (the moment of the edit; the store always passes it) each copy carries one Prüfmarke
 * „Duplikat“ on the whole position (gbn/22) and none of its original's marks.
 */
export function duplicatePositions(
  lv: Lv,
  keys: readonly string[],
  options: EditOptions = {},
  at?: string,
): EditResult {
  const originals = sorted(lv.positions.filter((p) => keys.includes(p.key) && isLive(p)));
  if (originals.length === 0) return no('Keine Position zum Duplizieren markiert.');
  let currentLv = lv;
  const fresh: string[] = [];
  const paths: string[] = [];
  for (const o of originals) {
    const duplicateOf = byHandPosition(fieldsOf(o), o.title, `__kopie__${fresh.length}`, {
      formula: o.manual
        ? o.formula
        : `Kopie von ${o.oz}: Menge zum Zeitpunkt des Kopierens, folgt der Quelle nicht`,
    });
    const r = place(currentLv, [at === undefined ? duplicateOf : withDuplicateMark(duplicateOf, at)], { title: o.title, after: o.key }, options);
    if (!r.ok) return r;
    currentLv = r.lv;
    const p = r.positions[0] as Position;
    fresh.push(p.key);
    paths.push(`${o.oz} → ${p.oz}`);
  }
  return {
    ok: true,
    lv: currentLv,
    text: `Dupliziert: ${paths.join(', ')}`,
    keys: fresh,
  };
}

/* ---------- Positionsart ---------- */

/** What a kind needs beside the word (gbn/11). Each applies only to its kind. */
export interface PositionKindOptions {
  /** Wahl: the group („A"). */
  wahlGruppe?: string;
  /** Wahl: `grund` (in the total) or `alternativ` (not in it). */
  wahlRolle?: AlternativeRole;
  /** Bedarf: mit GP (default) or ohne GP (never in the total). */
  mitGp?: boolean;
  /** Zulage: the key of its base position. */
  zulageZu?: string;
}

/** Live positions outside `keys` that point to one of `keys` (Zulage base or „Ausführung wie"). */
function referencesFromOutside(lv: Lv, keys: readonly string[]): Position[] {
  return lv.positions.filter(
    (p) =>
      isLive(p) &&
      !keys.includes(p.key) &&
      ((p.addOnTo !== undefined && keys.includes(p.addOnTo)) ||
        (p.executionAs !== undefined && keys.includes(p.executionAs))),
  );
}

/**
 * The unit warnings of the Zulagen among `keys`, appended to the log sentence
 * (" — Achtung: …"). The edit is not refused: a Zulage in another unit than
 * its base, or on a lump sum, is reported, and the quality check keeps
 * reporting it (`zulageEinheit`).
 */
function unitWarnings(positions: readonly Position[], keys: readonly string[]): string {
  const w = positions
    .filter((p) => keys.includes(p.key))
    .map((p) => addOnUnitWarning(p, positions))
    .filter((x): x is string => x !== null);
  return w.length > 0 ? ` — Achtung: ${w.join(' ')}` : '';
}

/** A Zulage's base must be a live position with quantity and price, and not the Zulage itself. */
function checkBase(lv: Lv, keys: readonly string[], baseKey: string): string | null {
  if (keys.includes(baseKey)) return 'Eine Zulage kann nicht Zulage zu sich selbst sein.';
  const basis = lv.positions.find((p) => p.key === baseKey && isLive(p));
  if (!basis) return 'Die Grundposition der Zulage gibt es in diesem LV nicht.';
  if (!hasQuantityAndPrice(basis)) {
    return `${basis.oz} ist ${POSITION_KIND_WORD[kindOf(basis)]} und hat keine Menge — eine Zulage braucht eine Position mit Menge und Preis.`;
  }
  return null;
}

/**
 * Set the Positionsart. The fourth argument is the
 * Wahlgruppe, or the options for the kind: Wahlgruppe and role,
 * mit/ohne GP, the Zulage's base. Fields of another kind are dropped.
 *
 * To a kind without quantity and price (Ausführungsbeschreibung, Text):
 * refused for a generated position (its calculated quantity would
 * be lost) and for a position others point to as a Zulage base; quantity,
 * unit and price go. Back to a kind with quantity: the quantity is **missing**
 * (`mengeFehlt`), never 0. An Ausführungsbeschreibung others refer to is not
 * turned into something else — their „Ausführung wie" would point nowhere.
 */
export function setPositionKind(
  lv: Lv,
  keys: readonly string[],
  kind: PositionKind,
  optionen?: string | PositionKindOptions,
): EditResult {
  if (!(positionKinds as readonly string[]).includes(kind)) {
    return no(`Unbekannte Positionsart „${kind}“.`);
  }
  const opt: PositionKindOptions =
    typeof optionen === 'string' ? { wahlGruppe: optionen } : (optionen ?? {});
  if (opt.wahlRolle !== undefined && !(alternativeRoles as readonly string[]).includes(opt.wahlRolle)) {
    return no(`Unbekannte Rolle „${opt.wahlRolle}“ (grund oder alternativ).`);
  }
  const hits = lv.positions.filter((p) => keys.includes(p.key));
  if (hits.length === 0) return no('Keine Position markiert.');
  const newWord = POSITION_KIND_WORD[kind] || 'Grundposition';
  const withQuantity = hasQuantityAndPrice({ kind });
  if (!withQuantity) {
    const calculated = hits.find((p) => !p.manual && hasQuantityAndPrice(p));
    if (calculated) {
      return no(
        `${calculated.oz} hat eine berechnete Menge aus der Quelle; als ${newWord} ginge sie verloren. Eine ${newWord} einfügen statt umwandeln.`,
      );
    }
    const baseOf = referencesFromOutside(lv, keys).find(
      (p) => p.addOnTo !== undefined && keys.includes(p.addOnTo),
    );
    if (baseOf) {
      return no(
        `${baseOf.oz} ist Zulage zu einer der markierten Positionen; ohne Menge und Preis hätte sie keine Grundposition mehr.`,
      );
    }
  }
  if (kind !== 'ausfuehrungsbeschreibung') {
    const executionDescriptionKeys = hits.filter((p) => kindOf(p) === 'ausfuehrungsbeschreibung').map((p) => p.key);
    const referenced = referencesFromOutside(lv, executionDescriptionKeys).filter(
      (p) => p.executionAs !== undefined && executionDescriptionKeys.includes(p.executionAs),
    );
    if (referenced.length > 0) {
      return no(
        `Auf die Ausführungsbeschreibung verweisen noch ${referenced.map((p) => p.oz).join(', ')}; erst diese Verweise lösen.`,
      );
    }
  }
  if (kind === 'zulage' && opt.zulageZu !== undefined) {
    const error = checkBase(lv, keys, opt.zulageZu);
    if (error) return no(error);
  }
  const positions = lv.positions.map((p) => {
    if (!keys.includes(p.key)) return p;
    // Setting the Positionsart again is the planner's decision on a conflict (gbn/10).
    const {
      alternativeGroup: _g,
      alternativeRole: _r,
      withTotal: _m,
      addOnTo: _z,
      executionAs: _v,
      kindConflict: _k,
      ...without
    } = p;
    const before = kindOf(p);
    // Keep what the position had for its own kind unless the call says otherwise.
    const same = before === kind;
    const felder = kindFields(kind, {
      wahlGruppe: opt.wahlGruppe ?? (same ? p.alternativeGroup : undefined),
      wahlRolle: opt.wahlRolle ?? (same ? p.alternativeRole : undefined),
      mitGp: opt.mitGp ?? (same ? p.withTotal : undefined),
      zulageZu: opt.zulageZu ?? (same ? p.addOnTo : undefined),
      ausfuehrungWie: p.executionAs,
    });
    const next: Position = { ...without, kind, ...felder };
    if (!withQuantity) {
      const { quantityMissing: _f, manualPrice: _p, priceConflict: _pk, ...rest } = next;
      const { quantity: _q, ...overrides } = rest.overrides;
      return {
        ...rest,
        overrides,
        unit: '',
        unitPrice: null,
        source: { ...rest.source, quantity: 0 },
      };
    }
    if (!hasQuantityAndPrice({ kind: before }) && next.overrides.quantity === undefined) {
      // It had no quantity; the 0 underneath is a placeholder, not a quantity.
      return { ...next, quantityMissing: true };
    }
    return next;
  });
  const example = positions.find((p) => p.key === hits[0]?.key) as Position;
  const word = kind === 'normal' ? 'Grundposition' : positionKindWord(example);
  return {
    ok: true,
    lv: { ...lv, positions },
    text: `Positionsart ${word}: ${hits.map((p) => p.oz).join(', ')}${unitWarnings(positions, keys)}`,
    keys: hits.map((p) => p.key),
  };
}

/**
 * „Ausführung wie AB …" (gbn/11): point positions to an
 * Ausführungsbeschreibung by its key — it survives renumbering and moves.
 * `null` removes the reference. Only kinds with quantity and price refer.
 */
export function setExecutionLike(
  lv: Lv,
  keys: readonly string[],
  executionDescriptionKey: string | null,
): EditResult {
  const hits = lv.positions.filter((p) => keys.includes(p.key) && isLive(p));
  if (hits.length === 0) return no('Keine Position markiert.');
  let executionDescription: Position | undefined;
  if (executionDescriptionKey !== null) {
    executionDescription = lv.positions.find((p) => p.key === executionDescriptionKey && isLive(p));
    if (!executionDescription || kindOf(executionDescription) !== 'ausfuehrungsbeschreibung') {
      return no('Die gewählte Ausführungsbeschreibung gibt es in diesem LV nicht.');
    }
    const without = hits.find((p) => !hasQuantityAndPrice(p));
    if (without) {
      return no(
        `${without.oz} ist ${POSITION_KIND_WORD[kindOf(without)]}; „Ausführung wie" gibt es nur bei Positionen mit Menge und Preis.`,
      );
    }
  }
  const positions = lv.positions.map((p) => {
    if (!hits.some((t) => t.key === p.key)) return p;
    const { executionAs: _v, ...without } = p;
    return executionDescription ? { ...without, executionAs: executionDescription.key } : without;
  });
  const oz = hits.map((p) => p.oz).join(', ');
  return {
    ok: true,
    lv: { ...lv, positions },
    text: executionDescription
      ? `Ausführung wie AB ${executionDescription.oz}: ${oz}`
      : `Verweis auf Ausführungsbeschreibung gelöst: ${oz}`,
    keys: hits.map((p) => p.key),
  };
}

/**
 * The base position of a Zulage (gbn/11), by key. `null` removes it — the
 * quality check then reports the Zulage without base.
 */
export function setAddOnTarget(
  lv: Lv,
  keys: readonly string[],
  baseKey: string | null,
): EditResult {
  const hits = lv.positions.filter((p) => keys.includes(p.key) && isLive(p));
  if (hits.length === 0) return no('Keine Position markiert.');
  const noAddOn = hits.find((p) => kindOf(p) !== 'zulage');
  if (noAddOn) {
    return no(
      `${noAddOn.oz} ist keine Zulageposition; erst die Positionsart „Zulage" setzen.`,
    );
  }
  let basis: Position | undefined;
  if (baseKey !== null) {
    const error = checkBase(lv, keys, baseKey);
    if (error) return no(error);
    basis = lv.positions.find((p) => p.key === baseKey);
  }
  const positions = lv.positions.map((p) => {
    if (!hits.some((t) => t.key === p.key)) return p;
    const { addOnTo: _z, ...without } = p;
    return basis ? { ...without, addOnTo: basis.key } : without;
  });
  const oz = hits.map((p) => p.oz).join(', ');
  return {
    ok: true,
    lv: { ...lv, positions },
    text: basis
      ? `Zulage zu ${basis.oz}: ${oz}${unitWarnings(positions, keys)}`
      : `Grundposition der Zulage gelöst: ${oz}`,
    keys: hits.map((p) => p.key),
  };
}

/* ---------- clipboard ---------- */

/** Marker of the internal clipboard format. A pasted text with it is read without guessing. */
export const CLIPBOARD_FORMAT = 'lvstudio-positionen/1' as const;

export interface Clipboard {
  format: typeof CLIPBOARD_FORMAT;
  /** `ausschneiden`: the positions were deleted where they came from; pasting them there again moves them back. */
  art: 'kopieren' | 'ausschneiden';
  /** Which LV they came from (the store passes the Spur or project name). */
  quelle: string;
  positionen: Position[];
}

export const CLIPBOARD_COLUMNS = [
  'OZ',
  'Kurztext',
  'Langtext',
  'Menge',
  'Einheit',
  'EP',
  'Positionsart',
] as const;

function cellText(text: string): string {
  return text.replace(/[\t\r\n]+/g, ' ').trim();
}

/**
 * The clipboard content for marked positions: a tab-separated table for
 * Excel and other programs, and the internal JSON with every field.
 */
export function clipboardFrom(
  lv: Lv,
  keys: readonly string[],
  kind: Clipboard['art'],
  quelle: string,
): { tsv: string; json: string; anzahl: number } {
  const positionList = sorted(lv.positions.filter((p) => keys.includes(p.key)));
  const lines = [
    CLIPBOARD_COLUMNS.join('\t'),
    ...positionList.map((p) =>
      [
        p.oz,
        cellText(shortTextOf(p)),
        cellText(longTextOf(p)),
        hasQuantityAndPrice(p) ? fmt(quantityOf(p)) : '',
        p.unit,
        p.unitPrice == null ? '' : fmt(p.unitPrice),
        kindOf(p),
      ].join('\t'),
    ),
  ];
  const content: Clipboard = { format: CLIPBOARD_FORMAT, art: kind, quelle, positionen: positionList };
  return { tsv: lines.join('\n'), json: JSON.stringify(content), anzahl: positionList.length };
}

export type ReadClipboard =
  | { ok: true; aus: 'intern'; inhalt: Clipboard; meldungen: string[] }
  | { ok: true; aus: 'tabelle'; felder: NewPosition[]; meldungen: string[] }
  | { ok: false; grund: string };

/** Columns a pasted table is read by. References (Zulage base, AB) are keys and never come from a table. */
const HEADS: Record<
  Exclude<keyof NewPosition, 'wahlRolle' | 'mitGp' | 'zulageZu' | 'ausfuehrungWie'> | 'oz',
  RegExp
> = {
  oz: /^(oz|pos\.?|ordnungszahl)$/i,
  shortText: /^(kurztext|text|bezeichnung|leistung)$/i,
  longText: /^langtext$/i,
  quantity: /^(menge|anzahl)$/i,
  unit: /^(einheit|me)$/i,
  unitPrice: /^(ep|einheitspreis)$/i,
  art: /^(positionsart|art)$/i,
  wahlGruppe: /^(wahlgruppe|gruppe)$/i,
};

/**
 * Read pasted text: the internal format by its marker, otherwise a table
 * (tab-separated, as Excel copies) with a header row naming its columns. A
 * table without a recognisable header is refused rather than read by
 * position — guessing which column is the quantity is how a wrong number
 * gets into a tender.
 */
export function readClipboard(text: string): ReadClipboard {
  const bare = text.trim();
  if (bare === '') return { ok: false, grund: 'Die Zwischenablage ist leer.' };
  if (bare.startsWith('{') && bare.includes(CLIPBOARD_FORMAT)) {
    try {
      const content = JSON.parse(bare) as Clipboard;
      if (content.format !== CLIPBOARD_FORMAT || !Array.isArray(content.positionen)) {
        return { ok: false, grund: 'Das interne Format ist unvollständig.' };
      }
      // Copied by a build before gbn/18: its positions under today's names.
      return { ok: true, aus: 'intern', inhalt: { ...content, positionen: positionNamesToEnglish(content.positionen) }, meldungen: [] };
    } catch {
      return { ok: false, grund: 'Das interne Format ist beschädigt.' };
    }
  }
  const lines = bare
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((z) => z.split('\t'));
  const head = (lines[0] ?? []).map((k) => k.trim());
  const column = (feld: keyof typeof HEADS) => head.findIndex((k) => HEADS[feld].test(k));
  const short = column('shortText');
  if (short < 0) {
    return {
      ok: false,
      grund:
        'Die eingefügte Tabelle hat keine Kopfzeile mit „Kurztext“. Ohne Überschriften wird keine Spalte geraten.',
    };
  }
  const messages: string[] = [];
  const felder: NewPosition[] = [];
  const idx = {
    lang: column('longText'),
    menge: column('quantity'),
    einheit: column('unit'),
    ep: column('unitPrice'),
    art: column('art'),
    gruppe: column('wahlGruppe'),
  };
  lines.slice(1).forEach((z, i) => {
    const value = (k: number) => (k >= 0 ? (z[k] ?? '').trim() : '');
    if (z.every((c) => c.trim() === '')) return;
    const kindText = value(idx.art).toLowerCase();
    const kind = (positionKinds as readonly string[]).includes(kindText)
      ? (kindText as PositionKind)
      : 'normal';
    const quantityText = value(idx.menge);
    const amount = quantityText === '' ? null : parseDe(quantityText);
    if (quantityText !== '' && amount == null) {
      messages.push(`Zeile ${i + 2}: Menge „${quantityText}“ ist keine Zahl, Menge leer gelassen.`);
    }
    const unitPriceText = value(idx.ep);
    const unitPrice = unitPriceText === '' ? null : parseDe(unitPriceText);
    if (unitPriceText !== '' && unitPrice == null) {
      messages.push(`Zeile ${i + 2}: EP „${unitPriceText}“ ist keine Zahl, ohne Preis übernommen.`);
    }
    if (amount == null && hasQuantityAndPrice({ kind })) {
      messages.push(`Zeile ${i + 2}: ohne Menge — als 0 eingefügt und vom Planer zu setzen.`);
    }
    felder.push({
      shortText: value(short),
      longText: value(idx.lang),
      unit: value(idx.einheit),
      quantity: amount ?? 0,
      unitPrice: unitPrice,
      art: kind,
      ...(value(idx.gruppe) ? { wahlGruppe: value(idx.gruppe) } : {}),
    });
  });
  if (felder.length === 0)
    return { ok: false, grund: 'Die Tabelle hat keine Zeilen unter der Kopfzeile.' };
  return { ok: true, aus: 'tabelle', felder, meldungen: messages };
}

/**
 * Paste at a target. Positions cut from this same LV are moved back to life
 * at the target — the same position, same key, same source link. Everything
 * else becomes hand positions with the pasted values.
 *
 * Positions copied in LV-Studio (`lvstudio-positionen/1`, art `kopieren`) carry, with `at`, one
 * Prüfmarke „Duplikat“ each (gbn/22); a table from elsewhere and a cut (a move) carry none.
 */
export function insert(
  lv: Lv,
  parsed: Exclude<ReadClipboard, { ok: false }>,
  destination: Target,
  options: EditOptions & { quelle?: string; at?: string } = {},
): EditResult {
  if (
    parsed.aus === 'intern' &&
    parsed.inhalt.art === 'ausschneiden' &&
    parsed.inhalt.quelle === options.quelle
  ) {
    const keys = parsed.inhalt.positionen
      .map((p) => p.key)
      .filter((k) => lv.positions.some((p) => p.key === k && p.deleted !== undefined));
    if (keys.length === parsed.inhalt.positionen.length && keys.length > 0) {
      const once = restorePositions(lv, keys);
      if (!once.ok) return once;
      const r = movePositions(once.lv, keys, destination, options);
      if (!r.ok) return r;
      return { ...r, text: `Ausgeschnitten und eingefügt: ${r.text.replace(/^Verschoben /, '')}` };
    }
  }
  // A reference (Zulage base, „Ausführung wie") travels only where its key is in this LV.
  const knownOnes = new Set(lv.positions.filter(isLive).map((p) => p.key));
  const felder =
    parsed.aus === 'intern'
      ? parsed.inhalt.positionen.map((p) => {
          const { zulageZu: addOnTarget, ausfuehrungWie: executionLike, ...f } = fieldsOf(p);
          return {
            ...f,
            ...(addOnTarget && knownOnes.has(addOnTarget) ? { zulageZu: addOnTarget } : {}),
            ...(executionLike && knownOnes.has(executionLike) ? { ausfuehrungWie: executionLike } : {}),
          };
        })
      : parsed.felder;
  if (felder.length === 0) return no('Nichts zum Einfügen.');
  const provenance =
    parsed.aus === 'intern'
      ? parsed.inhalt.positionen.map((p) =>
          p.manual
            ? p.formula
            : `Eingefügt aus ${parsed.inhalt.quelle} ${p.oz}: Menge zum Zeitpunkt des Kopierens, folgt der Quelle nicht`,
        )
      : felder.map(() => 'Eingefügt aus einer Tabelle');
  const copied = parsed.aus === 'intern' && parsed.inhalt.art === 'kopieren' && options.at !== undefined;
  const fresh = felder.map((f, i) => {
    const p = byHandPosition(f, destination.title, `__einf__${i}`, { formula: provenance[i] ?? '' });
    return copied ? withDuplicateMark(p, options.at as string) : p;
  });
  const r = place(lv, fresh, destination, options);
  if (!r.ok) return r;
  return {
    ok: true,
    lv: r.lv,
    text: `${r.positions.length} ${r.positions.length === 1 ? 'Position' : 'Positionen'} eingefügt in ${destination.title}: ${r.positions
      .map((p) => p.oz)
      .join(
        ', ',
      )}${parsed.meldungen.length > 0 ? ` · ${parsed.meldungen.length} Hinweis(e)` : ''}`,
    keys: r.positions.map((p) => p.key),
  };
}

/* ---------- undo / redo ---------- */

/** How many undo steps a project keeps. The log, not this stack, is the record. */
export const HISTORY_LIMIT = 100;

/** One undo step between two states of the LV: the order plus only the positions that differ. */
export function historyStep(
  before: Lv,
  nachher: Lv,
  label: string,
  at: string,
): HistoryEntry {
  const old = new Map(before.positions.map((p) => [p.key, p]));
  const fresh = new Map(nachher.positions.map((p) => [p.key, p]));
  const different = (a: Position | undefined, b: Position | undefined) =>
    a !== b && JSON.stringify(a) !== JSON.stringify(b);
  const keys = new Set([...old.keys(), ...fresh.keys()]);
  const diff = [...keys].filter((k) => different(old.get(k), fresh.get(k)));
  return {
    label,
    at,
    before: {
      titles: before.titles,
      order: before.positions.map((p) => p.key),
      positions: diff.map((k) => old.get(k)).filter((p): p is Position => p !== undefined),
      ...(before.outlineTexts && before.outlineTexts.length > 0 ? { outlineTexts: before.outlineTexts } : {}),
    },
    after: {
      titles: nachher.titles,
      order: nachher.positions.map((p) => p.key),
      positions: diff.map((k) => fresh.get(k)).filter((p): p is Position => p !== undefined),
      ...(nachher.outlineTexts && nachher.outlineTexts.length > 0 ? { outlineTexts: nachher.outlineTexts } : {}),
    },
  };
}

/**
 * Apply one side of an undo step to the LV as it is now.
 *
 * A regeneration may have run in between: a generated position then keeps
 * what the generator says now (source values, rooms, formula) and gets the
 * manual layer of the step back — the manual layer is what undo is about.
 * Positions the step did not know (new from a regeneration) stay.
 */
export function applySnapshot(currentLv: Lv, snapshot: LvState, others: LvState): Lv {
  const rightNow = new Map(currentLv.positions.map((p) => [p.key, p]));
  const origin = new Map(snapshot.positions.map((p) => [p.key, p]));
  const knownOnes = new Set([...snapshot.order, ...others.order]);
  // Positions the step itself took out of the LV (`removeGonePositions`): this side has them, the
  // other does not, so going back to this side brings them back even when they are generated.
  const otherSide = new Set(others.order);
  const positions: Position[] = [];
  for (const key of snapshot.order) {
    const saved = origin.get(key);
    const da = rightNow.get(key);
    if (!saved) {
      if (da) positions.push(da);
      continue;
    }
    if (saved.manual || !da) {
      if (saved.manual || da || !otherSide.has(key)) positions.push(saved);
      continue;
    }
    positions.push(withManualLayer(da, saved));
  }
  for (const p of currentLv.positions) if (!knownOnes.has(p.key)) positions.push(p);
  return { titles: snapshot.titles, positions: sorted(positions), ...(snapshot.outlineTexts ? { outlineTexts: snapshot.outlineTexts } : {}) };
}

/** The generator's layer of `generiert` with the planner's layer of `hand`. */
function withManualLayer(generatedOnes: Position, byHand: Position): Position {
  const {
    kind: _a,
    alternativeGroup: _w,
    alternativeRole: _r,
    withTotal: _m,
    addOnTo: _z,
    executionAs: _v,
    ozSet: _g,
    deleted: _l,
    manualPrice: _p,
    priceConflict: _k,
    marks: _mk,
    ...basis
  } = generatedOnes;
  return {
    ...basis,
    oz: byHand.oz,
    title: byHand.title,
    overrides: byHand.overrides,
    unlocked: byHand.unlocked,
    conflicts: byHand.conflicts,
    flags: byHand.flags,
    ...(byHand.kind ? { kind: byHand.kind } : {}),
    ...(byHand.alternativeGroup !== undefined ? { alternativeGroup: byHand.alternativeGroup } : {}),
    ...(byHand.alternativeRole !== undefined ? { alternativeRole: byHand.alternativeRole } : {}),
    ...(byHand.withTotal !== undefined ? { withTotal: byHand.withTotal } : {}),
    ...(byHand.addOnTo !== undefined ? { addOnTo: byHand.addOnTo } : {}),
    ...(byHand.executionAs !== undefined ? { executionAs: byHand.executionAs } : {}),
    ...(byHand.ozSet ? { ozSet: true } : {}),
    ...(byHand.deleted ? { deleted: byHand.deleted } : {}),
    // The planner's price layer (gbn/8): a manual EP is the effective price.
    ...(byHand.manualPrice ? { manualPrice: byHand.manualPrice, unitPrice: byHand.unitPrice } : {}),
    ...(byHand.priceConflict ? { priceConflict: byHand.priceConflict } : {}),
    // Prüfmarken (gbn/21) are the planner's layer too: undo sets them back as they were.
    ...(byHand.marks ? { marks: byHand.marks } : {}),
  };
}

/** Push a step; a new action empties the redo side, as everywhere. */
export function rememberStep(
  history: History,
  schritt: HistoryEntry,
  limit = HISTORY_LIMIT,
): History {
  return { undo: [...history.undo, schritt].slice(-limit), redo: [] };
}

export function undo(
  lv: Lv,
  history: History,
): { lv: Lv; verlauf: History; label: string } | null {
  const schritt = history.undo.at(-1);
  if (!schritt) return null;
  return {
    lv: applySnapshot(lv, schritt.before, schritt.after),
    verlauf: { undo: history.undo.slice(0, -1), redo: [...history.redo, schritt] },
    label: schritt.label,
  };
}

export function redo(
  lv: Lv,
  history: History,
): { lv: Lv; verlauf: History; label: string } | null {
  const schritt = history.redo.at(-1);
  if (!schritt) return null;
  return {
    lv: applySnapshot(lv, schritt.after, schritt.before),
    verlauf: { undo: [...history.undo, schritt], redo: history.redo.slice(0, -1) },
    label: schritt.label,
  };
}
