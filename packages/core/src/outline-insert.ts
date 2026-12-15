import {
  childHeadings,
  compareOz,
  DEFAULT_OZ_MASK,
  joinOz,
  MAX_OUTLINE_DEPTH,
  type OzMask,
  ozDepth,
  ozHeadingDigits,
  ozHeadingStep,
  parentTitleKey,
  splitOz,
  type Title,
  titleKeyDepth,
} from '@lv-studio/lv-model';
import {
  deepestAfterMove,
  type EditOptions,
  type EditResult,
  insertTitle,
  type Lv,
  moveTitle,
  movePositions,
  positionRefusal,
  type Target,
} from './lvedit.js';
import { isTextPosition, type OutlineTextPlace, planHintTextsOut, planTextMove, type TextMoveResult } from './outline-text.js';

/**
 * Inserting and moving Gliederungspunkte and positions in the outline of one to four levels
 * (gbn/23, decision 0070), planned on a copy before anything is written.
 *
 * A plan says what the LV would look like, which OZ would change (old and new, per position and per
 * Gliederungspunkt) and whether the OZ mask needs a level more. The screen shows a plan that changes
 * an OZ as a preview („OZ neu“ beside „OZ“) and writes it only on „übernehmen“; a plan that changes no
 * OZ is written at once. Nothing here writes the log or the undo stack: the store does, once.
 *
 * A Gliederungspunkt holds either Gliederungspunkte or positions (and texts beside Gliederungspunkte).
 * So a Gliederungspunkt inserted below one that holds positions takes **all** of them: they move into
 * it and keep their position number, only the heading part of their OZ changes. To split, the planner
 * inserts a second Gliederungspunkt beside it and moves positions there. A move that would put
 * positions beside Gliederungspunkte in one parent is refused with the reason, never repaired: a
 * Gliederungspunkt dropped onto one that holds positions, positions dropped onto one that holds
 * Gliederungspunkte. The only other refusal is a fifth level.
 */

/** Where a new Gliederungspunkt goes, relative to the Gliederungspunkt `title` (its key). */
export type OutlineInsert =
  | { kind: 'before'; title: string; name?: string }
  | { kind: 'after'; title: string; name?: string }
  /** Below `title`, as its last Gliederungspunkt; the positions `title` holds move into it. */
  | { kind: 'sub'; title: string; name?: string };

export interface OzChange {
  /** The position's key, or the Gliederungspunkt's old key. */
  key: string;
  oz: string;
  ozNew: string;
  /** For a Gliederungspunkt: its new key. */
  keyNew?: string;
}

export type OutlinePlan =
  | {
      ok: true;
      /** The LV after the change. */
      lv: Lv;
      /** One sentence for the log. */
      text: string;
      /** The Gliederungspunkt the change is about: the inserted one, the moved one (its new key), the one positions moved into. */
      titleKey: string;
      /** Every Gliederungspunkt the plan adds. */
      added: string[];
      /** The mask the plan needs, when it is not the current one (a level added). */
      mask: OzMask | null;
      /** Positions whose OZ changes (live and removed ones), in the new LV order. */
      positions: OzChange[];
      /** Gliederungspunkte already there whose key changes (old key → new key). */
      titles: OzChange[];
      /** Positions that move into another Gliederungspunkt or to another place (keys). */
      moved: string[];
    }
  | { ok: false; grund: string };

const no = (grund: string): OutlinePlan => ({ ok: false, grund });

const fifthLevel = (parent: string) => `Ein LV hat höchstens ${MAX_OUTLINE_DEPTH} Gliederungsebenen; unter ${parent} entstünde die fünfte.`;

/**
 * The mask with one outline level more, of two digits (`1.01` → `1.01.01`); a mask that has four
 * comes back as it is.
 */
export function withOutlineLevel(mask: OzMask): OzMask {
  if (ozDepth(mask) >= MAX_OUTLINE_DEPTH) return mask;
  return { ...mask, headings: [...mask.headings, 2] };
}

/** The mask widened to `depth` levels (at most four), or `null` when it has them already. */
function maskFor(mask: OzMask, depth: number): OzMask | null {
  if (depth <= ozDepth(mask)) return null;
  let m = mask;
  while (ozDepth(m) < Math.min(depth, MAX_OUTLINE_DEPTH)) m = withOutlineLevel(m);
  return m;
}

/** A sentence for the log when the mask grew. */
function maskWords(needed: OzMask | null): string {
  return needed ? `; OZ-Maske um ${needed.headings.length === 1 ? 'eine Ebene' : `Ebene ${needed.headings.length}`} erweitert` : '';
}

type Inserted = EditResult & { titleKey?: string; added?: string[]; moved?: string[] };

/**
 * Put a new Gliederungspunkt as the first and only one below `parent`, which holds positions: every
 * position (removed ones too) moves into it with its position number. A generated `parent` hands its
 * generator key (`origin`) on, so a regeneration puts new positions of that generator title into the
 * new Gliederungspunkt and not beside it. The mask must have the level.
 */
function takePositionsBelow(lv: Lv, parent: Title, name: string, mask: OzMask): Inserted {
  const held = lv.positions.filter((p) => p.title === parent.key).sort((a, b) => compareOz(a.oz, b.oz));
  const depth = titleKeyDepth(parent.key) + 1;
  const key = `${parent.key}.${String(ozHeadingStep(mask, depth)).padStart(ozHeadingDigits(mask, depth), '0')}`;
  const newName = name.trim() === '' ? 'Neuer Gliederungspunkt' : name.trim();
  const origin = parent.manual ? undefined : (parent.origin ?? parent.key);
  const child: Title = { key, name: newName, manual: true, ...(origin ? { origin } : {}) };
  const { origin: _handed, ...parentNow } = parent;
  const positions = lv.positions
    .map((p) => {
      if (p.title !== parent.key) return p;
      const oz = joinOz({ title: key, position: splitOz(p.oz, mask)?.position ?? p.oz.split('.').at(-1) ?? '' }, mask);
      return { ...p, oz, title: key, ...(p.manual ? {} : { ozSet: true }) };
    })
    .sort((a, b) => compareOz(a.oz, b.oz));
  const at = lv.titles.indexOf(parent);
  const titles = [...lv.titles.slice(0, at), parentNow, child, ...lv.titles.slice(at + 1)];
  return {
    ok: true,
    lv: { ...lv, titles, positions },
    text: `Gliederungspunkt ${key} ${newName} eingefügt; ${held.length} Position(en) aus ${parent.key} hineinverschoben`,
    keys: held.map((p) => p.key),
    titleKey: key,
    added: [key],
    moved: held.map((p) => p.key),
  };
}

/** What changed between two LVs: OZ of positions, keys of Gliederungspunkte already there (`renamed`). */
function changes(
  lv: Lv,
  next: Lv,
  renamed: ReadonlyMap<string, string>,
  mask: OzMask,
  used: OzMask,
): { positions: OzChange[]; titles: OzChange[] } {
  const titles: OzChange[] = [];
  for (const t of lv.titles) {
    const now = renamed.get(t.key);
    if (now !== undefined && now !== t.key) titles.push({ key: t.key, oz: outlineTitleOz(lv, t.key, mask), ozNew: outlineTitleOz(next, now, used), keyNew: now });
  }
  const old = new Map(lv.positions.map((p) => [p.key, p.oz]));
  const positions = next.positions
    .filter((p) => old.has(p.key) && old.get(p.key) !== p.oz)
    .map((p) => ({ key: p.key, oz: old.get(p.key) as string, ozNew: p.oz }));
  return { positions, titles };
}

/** The keys of the Gliederungspunkte that were there before, old → new, read by their order (an insert keeps it). */
function renamedByOrder(lv: Lv, next: Lv, added: readonly string[]): Map<string, string> {
  const kept = next.titles.filter((t) => !added.includes(t.key));
  return new Map(lv.titles.map((t, i) => [t.key, kept[i]?.key ?? t.key]));
}

/**
 * Plan a new Gliederungspunkt at `index` among the Gliederungspunkte of `parent` (`null`: the top
 * level). Below a Gliederungspunkt that holds positions it is the first one and takes all of them.
 * The mask grows a level when the new one needs it; refused only where a fifth level would arise
 * (and for a Gliederungspunkt the LV does not have, or one that holds both, which should not exist).
 */
export function planHeadingInsert(
  lv: Lv,
  parent: string | null,
  index: number,
  name = '',
  options: EditOptions = {},
): OutlinePlan {
  const mask = options.mask ?? DEFAULT_OZ_MASK;
  const above = parent === null ? null : lv.titles.find((t) => t.key === parent);
  if (parent !== null && !above) return no(`Gliederungspunkt ${parent} gibt es in diesem LV nicht.`);
  const depth = parent === null ? 1 : titleKeyDepth(parent) + 1;
  if (parent !== null && depth > MAX_OUTLINE_DEPTH) return no(fifthLevel(parent));
  const needed = maskFor(mask, depth);
  const used = needed ?? mask;
  let r: Inserted;
  if (above && lv.positions.some((p) => p.title === above.key)) {
    if (lv.titles.some((t) => parentTitleKey(t.key) === above.key)) {
      return no(
        `Gliederungspunkt ${above.key} hält Gliederungspunkte und Positionen; erst die Positionen in einen seiner Gliederungspunkte verschieben.`,
      );
    }
    r = takePositionsBelow(lv, above, name, used);
  } else {
    const plain = insertTitle(lv, index, name, { ...options, mask: used }, parent);
    r = plain.ok && plain.titleKey ? { ...plain, added: [plain.titleKey], moved: [] } : plain;
  }
  if (!r.ok) return r;
  const added = r.added ?? (r.titleKey ? [r.titleKey] : []);
  const { positions, titles } = changes(lv, r.lv, renamedByOrder(lv, r.lv, added), mask, used);
  return {
    ok: true,
    lv: r.lv,
    text: `${r.text}${maskWords(needed)}`,
    titleKey: r.titleKey ?? added.at(-1) ?? '',
    added,
    mask: needed,
    positions,
    titles,
    moved: r.moved ?? [],
  };
}

/**
 * Plan an insert on a copy of the LV: „davor“ and „danach“ beside the Gliederungspunkt `title`,
 * „darunter“ (`sub`) as its last Gliederungspunkt, taking its positions when it holds them.
 */
export function planOutlineInsert(lv: Lv, request: OutlineInsert, options: EditOptions = {}): OutlinePlan {
  const ref = lv.titles.find((t) => t.key === request.title);
  if (!ref) return no(`Gliederungspunkt ${request.title} gibt es in diesem LV nicht.`);
  const name = request.name ?? '';
  if (request.kind === 'sub') {
    const below = lv.titles.filter((t) => parentTitleKey(t.key) === ref.key).length;
    return planHeadingInsert(lv, ref.key, below, name, options);
  }
  const parent = parentTitleKey(ref.key);
  const siblings = lv.titles.filter((t) => parentTitleKey(t.key) === parent);
  return planHeadingInsert(lv, parent, siblings.indexOf(ref) + (request.kind === 'after' ? 1 : 0), name, options);
}

/**
 * What is dragged: one Gliederungspunkt with everything under it, positions (keys), or a text beside
 * Gliederungspunkte (its id; GL.5).
 */
export type OutlineDrag =
  | { kind: 'gliederungspunkt'; title: string }
  | { kind: 'positionen'; keys: readonly string[] }
  | { kind: 'text'; id: string };

/**
 * Where it is dropped:
 * - `before` / `after` with `title`: beside that Gliederungspunkt, among its siblings. Positions
 *   dropped `after` a Gliederungspunkt go first into it (the row below a heading is its first
 *   position); `before` one they have no place.
 * - `into` with `title`: into that Gliederungspunkt (`null`: the top level), at `index` among what
 *   it holds (its Gliederungspunkte with the moved one taken out, or its live positions), default
 *   the end.
 * - `before` / `after` with `position`: beside that position, in its Gliederungspunkt. A
 *   Gliederungspunkt dropped there is refused (it would stand beside positions).
 * - `before` / `after` with `text`: beside that text beside Gliederungspunkte (GL.5). A Gliederungspunkt
 *   goes only after it (before it stands the Gliederungspunkt the text follows); positions never.
 */
export type OutlineDrop =
  | { kind: 'before' | 'after'; title: string }
  | { kind: 'into'; title: string | null; index?: number }
  | { kind: 'before' | 'after'; position: string }
  | { kind: 'before' | 'after'; text: string };

/**
 * Plan a drag and drop in the outline on a copy of the LV: what would happen (the new LV, every OZ
 * and key that changes, the mask a move to a deeper level needs) or the German reason why not. The
 * screen asks this for every drop target it shows; the store's `moveInOutline` writes the same plan.
 *
 * Positions keep their key, rooms and formula; a generated one whose OZ changes becomes `ozGesetzt`,
 * so `carryManual()` keeps it where the planner put it. Texts beside Gliederungspunkte follow theirs.
 *
 * A text beside Gliederungspunkte (GL.5) moves among them; dropped among positions it becomes a
 * text position there. Text positions dragged beside Gliederungspunkte become texts there when nothing
 * is lost (`hintTextsCrossRefusal`).
 */
export function planOutlineMove(lv: Lv, drag: OutlineDrag, drop: OutlineDrop, options: EditOptions = {}): OutlinePlan {
  if (drag.kind === 'text') return planOutlineTextMove(lv, drag.id, drop, options);
  return drag.kind === 'gliederungspunkt' ? planHeadingMove(lv, drag.title, drop, options) : planPositionMove(lv, drag.keys, drop, options);
}

/** A move of texts as an outline plan: no Gliederungspunkt changes, no mask grows. */
function textPlan(r: TextMoveResult): OutlinePlan {
  if (!r.ok) return r;
  return { ok: true, lv: r.lv, text: r.text, titleKey: r.titleKey, added: [], mask: null, positions: r.positions, titles: [], moved: r.moved };
}

/** The place of a text the drop names, among Gliederungspunkte (a drop beside a position is not one). */
function textPlaceOf(drop: OutlineDrop): OutlineTextPlace | null {
  if ('position' in drop) return null;
  if ('text' in drop) return { kind: drop.kind, text: drop.text };
  if (drop.kind === 'into') return { kind: 'into', title: drop.title, ...(drop.index === undefined ? {} : { index: drop.index }) };
  return { kind: drop.kind, title: drop.title };
}

function planOutlineTextMove(lv: Lv, id: string, drop: OutlineDrop, options: EditOptions): OutlinePlan {
  if ('position' in drop) {
    const q = lv.positions.find((p) => p.key === drop.position);
    if (!q) return no('Diese Position gibt es in diesem LV nicht.');
    const target: Target = drop.kind === 'before' ? { title: q.title, before: q.key } : { title: q.title, after: q.key };
    return textPlan(planTextMove(lv, id, { position: target }, options));
  }
  return textPlan(planTextMove(lv, id, textPlaceOf(drop) as OutlineTextPlace, options));
}

function planHeadingMove(lv: Lv, titleKey: string, drop: OutlineDrop, options: EditOptions): OutlinePlan {
  const mask = options.mask ?? DEFAULT_OZ_MASK;
  const title = lv.titles.find((t) => t.key === titleKey);
  if (!title) return no(`Gliederungspunkt ${titleKey} gibt es in diesem LV nicht.`);
  const inside = (key: string) => key === titleKey || key.startsWith(`${titleKey}.`);
  const rest = lv.titles.filter((t) => !inside(t.key));
  let parent: string | null;
  let index: number;
  if ('position' in drop) {
    const p = lv.positions.find((x) => x.key === drop.position);
    if (!p) return no('Diese Position gibt es in diesem LV nicht.');
    // Beside a position is inside its Gliederungspunkt, which holds positions: `moveTitle` says why not.
    parent = p.title;
    index = 0;
  } else if ('text' in drop) {
    const near = (lv.outlineTexts ?? []).find((t) => t.id === drop.text);
    if (!near) return no('Diesen Text gibt es in diesem LV nicht.');
    if (drop.kind === 'before') {
      return no('Vor einem Text steht kein Gliederungspunkt: der Text gehört zu dem Gliederungspunkt davor. Den Gliederungspunkt nach dem Text ablegen.');
    }
    parent = near.parent ?? null;
    if (parent !== null && inside(parent)) return no(`Gliederungspunkt ${titleKey} ${title.name} kann nicht in sich selbst verschoben werden.`);
    index = childHeadings(lv, parent).slice(0, near.slot).filter((t) => !inside(t.key)).length;
  } else if (drop.kind === 'into') {
    parent = drop.title;
    index = drop.index ?? rest.filter((t) => parentTitleKey(t.key) === parent).length;
  } else {
    if (drop.title === titleKey) return no(`Gliederungspunkt ${titleKey} ${title.name} steht schon an dieser Stelle.`);
    if (inside(drop.title)) return no(`Gliederungspunkt ${titleKey} ${title.name} kann nicht in sich selbst verschoben werden.`);
    const ref = lv.titles.find((t) => t.key === drop.title);
    if (!ref) return no(`Gliederungspunkt ${drop.title} gibt es in diesem LV nicht.`);
    parent = parentTitleKey(ref.key);
    index = rest.filter((t) => parentTitleKey(t.key) === parent).indexOf(ref) + (drop.kind === 'after' ? 1 : 0);
  }
  const reach = parent !== null && inside(parent) ? 0 : deepestAfterMove(lv, titleKey, parent);
  const needed = reach <= MAX_OUTLINE_DEPTH ? maskFor(mask, reach) : null;
  const used = needed ?? mask;
  const r = moveTitle(lv, titleKey, index, { ...options, mask: used }, parent);
  if (!r.ok) return r;
  const renamed = r.renamed ?? new Map<string, string>();
  const { positions, titles } = changes(lv, r.lv, renamed, mask, used);
  return {
    ok: true,
    lv: r.lv,
    text: `${r.text}${maskWords(needed)}`,
    titleKey: renamed.get(titleKey) ?? titleKey,
    added: [],
    mask: needed,
    positions,
    titles,
    moved: r.keys,
  };
}

function planPositionMove(lv: Lv, keys: readonly string[], drop: OutlineDrop, options: EditOptions): OutlinePlan {
  const mask = options.mask ?? DEFAULT_OZ_MASK;
  const chosen = lv.positions.filter((p) => keys.includes(p.key));
  if (chosen.length === 0) return no('Keine Position zum Verschieben markiert.');
  // Text positions dragged where texts beside Gliederungspunkte stand.
  const texts = chosen.filter((p) => !p.flags.isRemoved).every(isTextPosition);
  if ('text' in drop) {
    if (!texts) return no('Neben Texten für Gliederungspunkte stehen keine Positionen; Positionen auf einen Gliederungspunkt oder zwischen Positionen ziehen.');
    return textPlan(planHintTextsOut(lv, keys, { kind: drop.kind, text: drop.text }));
  }
  if (texts && !('position' in drop)) {
    const at = drop.title === null ? null : lv.titles.find((t) => t.key === drop.title);
    const takesNoPositions = drop.title === null || (at !== undefined && at !== null && positionRefusal(lv, at.key) !== null);
    if (drop.kind === 'before' && at) return textPlan(planHintTextsOut(lv, keys, { kind: 'before', title: at.key }));
    if (takesNoPositions && at !== undefined) {
      const index = drop.kind === 'after' ? 0 : drop.kind === 'into' ? drop.index : undefined;
      return textPlan(planHintTextsOut(lv, keys, { kind: 'into', title: drop.title, ...(index === undefined ? {} : { index }) }));
    }
  }
  let target: Target;
  if ('position' in drop) {
    const q = lv.positions.find((p) => p.key === drop.position);
    if (!q) return no('Diese Position gibt es in diesem LV nicht.');
    if (keys.includes(q.key)) return no('Die Positionen stehen schon an dieser Stelle.');
    target = drop.kind === 'before' ? { title: q.title, before: q.key } : { title: q.title, after: q.key };
  } else if (drop.kind === 'into') {
    if (drop.title === null) return no('Positionen stehen immer in einem Gliederungspunkt; sie auf einen Gliederungspunkt oder zwischen Positionen ziehen.');
    target = { title: drop.title, ...(drop.index === undefined ? {} : { index: drop.index }) };
  } else if (drop.kind === 'after') {
    target = { title: drop.title, index: 0 };
  } else {
    return no('Vor einem Gliederungspunkt stehen keine Positionen; sie auf einen Gliederungspunkt oder zwischen Positionen ziehen.');
  }
  const r = movePositions(lv, keys, target, options);
  if (!r.ok) return r;
  const before = new Map(lv.positions.map((p) => [p.key, `${p.title} ${p.oz}`]));
  if (r.lv.positions.every((p) => before.get(p.key) === `${p.title} ${p.oz}`)) return no('Die Positionen stehen schon an dieser Stelle.');
  const { positions } = changes(lv, r.lv, new Map(), mask, mask);
  return { ok: true, lv: r.lv, text: r.text, titleKey: target.title, added: [], mask: null, positions, titles: [], moved: r.keys };
}

/** Whether a plan changes an OZ (then the screen shows it first and writes it only when taken). */
export function planChangesOz(plan: Extract<OutlinePlan, { ok: true }>): boolean {
  return plan.positions.length > 0 || plan.titles.length > 0;
}

/**
 * The OZ of a Gliederungspunkt as the LV writes it: its key, each part padded to its level's digits
 * (`1.02`, `1.02.01`). Since gbn/23 the key is the whole path; `lv` is kept for the callers.
 */
export function outlineTitleOz(_lv: Lv, key: string, mask: OzMask = DEFAULT_OZ_MASK): string {
  return key
    .split('.')
    .map((x, i) => x.padStart(ozHeadingDigits(mask, i + 1), '0'))
    .join('.');
}
