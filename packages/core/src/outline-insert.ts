import {
  compareOz,
  DEFAULT_OZ_MASK,
  joinOz,
  type OzMask,
  ozLevels,
  ozTitleDepth,
  ozTitleDigits,
  parentTitleKey,
  splitOz,
  type Title,
  titleKeyDepth,
} from '@lv-studio/lv-model';
import { type EditOptions, type EditResult, insertTitle, type Lv } from './lvedit.js';

/**
 * Inserting Titel and Untertitel from the LV grid: „Titel davor“,
 * „Titel danach“ and „Untertitel“, planned on a copy before anything is written.
 *
 * A plan says what the LV would look like, which OZ would change (old and new, per position and per
 * title) and whether the OZ mask has to grow an Untertitel level. The screen shows a plan that changes
 * an OZ as a preview („OZ neu“ beside „OZ“) and writes it only on „übernehmen“; a plan that changes no
 * OZ is written at once. Nothing here writes the log or the undo stack: the store does, once.
 *
 * An Untertitel in a Titel that holds positions (`insertTitle` refuses that) takes the positions with
 * it: they move under the new Untertitel and keep their position number, so only the title part of
 * their OZ changes. With `from` (the cursor row) only the positions from there on move under the new
 * Untertitel; the ones before go under a first Untertitel that carries the Titel's name, because a
 * Titel holds either positions or Untertitel, never both (a GAEB `BoQBody` is an item list or
 * categories). A position with a fixed OZ (`ozFixed`) cannot move: the plan is refused with its OZ.
 */

/** Where a new title goes, relative to the title `title` (its key). */
export type OutlineInsert =
  | { kind: 'before'; title: string; name?: string }
  | { kind: 'after'; title: string; name?: string }
  /** An Untertitel of `title`; `from`: the positions from this one on (by key) go under it. */
  | { kind: 'sub'; title: string; name?: string; from?: string };

export interface OzChange {
  /** The position's key, or the title's old key. */
  key: string;
  oz: string;
  ozNew: string;
  /** For a title: its new key. */
  keyNew?: string;
}

export type OutlinePlan =
  | {
      ok: true;
      /** The LV after the insert. */
      lv: Lv;
      /** One sentence for the log. */
      text: string;
      /** The key of the inserted title (the new Untertitel for `sub`). */
      titleKey: string;
      /** Every title the plan adds (two when an Untertitel splits a Titel at `from`). */
      added: string[];
      /** The mask the plan needs, when it is not the current one (an Untertitel level added). */
      mask: OzMask | null;
      /** Positions whose OZ changes (live and removed ones), in the new LV order. */
      positions: OzChange[];
      /** Titles already there whose key changes (old key → new key). */
      titles: OzChange[];
      /** Positions that move under a new Untertitel (keys). */
      moved: string[];
    }
  | { ok: false; grund: string };

const no = (grund: string): OutlinePlan => ({ ok: false, grund });

/**
 * The mask with an Untertitel level: Los.Titel → Los.Titel.Untertitel, Titel → Titel.Untertitel; a
 * mask that has one comes back as it is. The Untertitel gets two digits unless it says otherwise.
 */
export function withSubtitleLevel(mask: OzMask): OzMask {
  const levels = ozLevels(mask);
  if (levels.includes('subtitle')) return mask;
  return { ...mask, levels: [...levels, 'subtitle'], subtitle: mask.subtitle ?? 2 };
}

/**
 * Put an Untertitel under `parent`. A Titel without positions gets it as its last Untertitel (the
 * ordinary `insertTitle`); a Titel with positions hands them over (see the head of this file). The
 * mask must already have the Untertitel level.
 */
export function insertSubtitle(
  lv: Lv,
  parent: string,
  name: string,
  options: EditOptions = {},
  from?: string,
): EditResult & { titleKey?: string; added?: string[]; moved?: string[] } {
  const mask = options.mask ?? DEFAULT_OZ_MASK;
  const title = lv.titles.find((t) => t.key === parent);
  if (!title) return { ok: false, grund: `Titel ${parent} gibt es in diesem LV nicht.` };
  const depth = titleKeyDepth(parent) + 1;
  if (depth > ozTitleDepth(mask)) return { ok: false, grund: 'Die OZ-Maske hat keine Untertitel-Ebene.' };
  const held = lv.positions.filter((p) => p.title === parent).sort((a, b) => compareOz(a.oz, b.oz));
  if (held.length === 0) {
    const kids = lv.titles.filter((t) => parentTitleKey(t.key) === parent).length;
    const r = insertTitle(lv, kids, name, options, parent);
    return r.ok ? { ...r, ...(r.titleKey ? { added: [r.titleKey] } : {}), moved: [] } : r;
  }
  // A Titel that already holds Untertitel besides its positions (a state that should not exist):
  // handing the positions over would make a second Untertitel with a key that is taken.
  if (lv.titles.some((t) => parentTitleKey(t.key) === parent)) {
    return {
      ok: false,
      grund: `Titel ${parent} hat schon Untertitel und dazu eigene Positionen; erst die Positionen unter einen Untertitel verschieben.`,
    };
  }
  const fixed = held.find((p) => p.ozFixed);
  if (fixed) {
    return {
      ok: false,
      grund: `Position ${fixed.oz} hat eine feste OZ und kann nicht unter einen Untertitel wandern; erst die feste OZ lösen.`,
    };
  }
  const live = held.filter((p) => p.flags.isRemoved !== true);
  const at = from ? held.findIndex((p) => p.key === from) : -1;
  if (from && at < 0) return { ok: false, grund: 'Die Position steht nicht in diesem Titel.' };
  // Split only when positions stay before the cursor row (a removed one alone does not count).
  const split = at > 0 && live.some((p) => held.indexOf(p) < at);
  const digits = ozTitleDigits(mask, depth);
  const keyOf = (n: number) => `${parent}.${String(n).padStart(digits, '0')}`;
  const newName = name.trim() === '' ? 'Neuer Untertitel' : name.trim();
  const first: Title = { key: keyOf(1), name: split ? title.name : newName, manual: true };
  const second: Title | null = split ? { key: keyOf(2), name: newName, manual: true } : null;
  const into = new Map<string, string>();
  held.forEach((p, i) => {
    into.set(p.key, second && i >= at ? second.key : first.key);
  });
  const positions = lv.positions
    .map((p) => {
      const key = into.get(p.key);
      if (!key) return p;
      const parts = splitOz(p.oz, mask);
      const oz = joinOz({ lot: parts?.lot ?? null, title: key, position: parts?.position ?? p.oz.split('.').at(-1) ?? '' }, mask);
      return { ...p, oz, title: key, ...(p.manual ? {} : { ozSet: true }) };
    })
    .sort((a, b) => compareOz(a.oz, b.oz));
  const slot = lv.titles.indexOf(title) + 1;
  const titles = [...lv.titles.slice(0, slot), first, ...(second ? [second] : []), ...lv.titles.slice(slot)];
  const target = second ?? first;
  const moved = held.filter((p) => into.get(p.key) === target.key).map((p) => p.key);
  return {
    ok: true,
    lv: { titles, positions },
    text: second
      ? `Untertitel ${second.key} ${second.name} eingefügt; Titel ${parent} geteilt: ${held.length - moved.length} Position(en) unter ${first.key} ${first.name}, ${moved.length} unter ${second.key}`
      : `Untertitel ${first.key} ${first.name} eingefügt; ${held.length} Position(en) von Titel ${parent} darunter`,
    keys: held.map((p) => p.key),
    titleKey: target.key,
    added: second ? [first.key, second.key] : [first.key],
    moved,
  };
}

/**
 * Plan an insert on a copy of the LV: the new LV, the mask it needs, and every OZ that would change.
 * Refused with the reason when the insert cannot be made (a fixed OZ in the way, a third title level).
 */
export function planOutlineInsert(lv: Lv, request: OutlineInsert, options: EditOptions = {}): OutlinePlan {
  const mask = options.mask ?? DEFAULT_OZ_MASK;
  const ref = lv.titles.find((t) => t.key === request.title);
  if (!ref) return no(`Titel ${request.title} gibt es in diesem LV nicht.`);
  const name = request.name ?? '';
  let needed: OzMask | null = null;
  let r: EditResult & { titleKey?: string; added?: string[]; moved?: string[] };
  if (request.kind === 'sub') {
    const depth = titleKeyDepth(ref.key) + 1;
    if (depth > 2) return no('Ein Untertitel hat keine weitere Ebene unter sich: die OZ-Maske kennt Titel und Untertitel.');
    if (depth > ozTitleDepth(mask)) needed = withSubtitleLevel(mask);
    r = insertSubtitle(lv, ref.key, name, { ...options, mask: needed ?? mask }, request.from);
  } else {
    const parent = parentTitleKey(ref.key);
    const siblings = lv.titles.filter((t) => parentTitleKey(t.key) === parent);
    const at = siblings.indexOf(ref) + (request.kind === 'after' ? 1 : 0);
    const plain = insertTitle(lv, at, name, options, parent);
    r = plain.ok && plain.titleKey ? { ...plain, added: [plain.titleKey], moved: [] } : plain;
  }
  if (!r.ok) return r;
  const added = r.added ?? (r.titleKey ? [r.titleKey] : []);
  const used = needed ?? mask;
  // The titles that were there before, in order, against the same titles after (the added ones out).
  const kept = r.lv.titles.filter((t) => !added.includes(t.key));
  const titles: OzChange[] = [];
  lv.titles.forEach((t, i) => {
    const now = kept[i];
    if (now && now.key !== t.key) titles.push({ key: t.key, oz: outlineTitleOz(lv, t.key, mask), ozNew: outlineTitleOz(r.lv, now.key, used), keyNew: now.key });
  });
  const old = new Map(lv.positions.map((p) => [p.key, p.oz]));
  const positions: OzChange[] = r.lv.positions
    .filter((p) => old.has(p.key) && old.get(p.key) !== p.oz)
    .map((p) => ({ key: p.key, oz: old.get(p.key) as string, ozNew: p.oz }));
  return {
    ok: true,
    lv: r.lv,
    text: needed ? `${r.text}; OZ-Maske um die Untertitel-Ebene erweitert` : r.text,
    titleKey: r.titleKey ?? added.at(-1) ?? '',
    added,
    mask: needed,
    positions,
    titles,
    moved: r.moved ?? [],
  };
}

/** Whether a plan changes an OZ (then the screen shows it first and writes it only when taken). */
export function planChangesOz(plan: Extract<OutlinePlan, { ok: true }>): boolean {
  return plan.positions.length > 0 || plan.titles.length > 0;
}

/**
 * The OZ of a title as the LV writes it: the Los of its positions (or of the LV) and the title key,
 * without a position part (`1.02`, `1.02.01`).
 */
export function outlineTitleOz(lv: Lv, key: string, mask: OzMask = DEFAULT_OZ_MASK): string {
  if (!ozLevels(mask).includes('lot')) return key;
  const inside = lv.positions.find((p) => p.title === key || p.title.startsWith(`${key}.`)) ?? lv.positions[0];
  const lot = (inside && splitOz(inside.oz, mask)?.lot) || '1';
  return `${lot.padStart(mask.lot, '0')}.${key}`;
}
