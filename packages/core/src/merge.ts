import {
  kindOf,
  kindSetByPlanner,
  compareOz,
  compareDotted,
  composeOz,
  DEFAULT_OZ_MASK,
  headingKeyOf,
  parentTitleKey,
  titleKeyDepth,
  TOP_LEVEL_DEFAULT_NAME,
  hasQuantityAndPrice,
  type ManualChange,
  nextOzInTitle,
  type OverridableField,
  type OzMask,
  overridableFields,
  type Position,
  joinOz,
  splitOz,
  type Title,
  value,
} from '@lv-studio/lv-model';
import type { PositionProposal, ProposalResult } from '@lv-studio/module-api';

/**
 * Merging module proposals into the LV, and the lock/override machinery.
 *
 * This is the file that makes the module contract hold: a module hands over
 * proposals and nothing else, and every rule about what a manual value survives
 * lives here, once, for every module.
 */

/** The lot of a generator's positions when neither the proposal nor the run names one. */
export const DEFAULT_LOT = '1';

export interface MergeOptions {
  moduleKey: string;
  lot?: string;
  mask?: OzMask;
  /**
   * The name of the level-1 Gliederungspunkt a generator's titles go into (`headingKeyOf`): the LV's
   * Gewerk, its Vergabeeinheit (NE1.4). Without one, `TOP_LEVEL_DEFAULT_NAME`.
   */
  topName?: string | null;
}

/** A fresh generated position: locked, no overrides, nothing decided yet. */
export function positionFromProposal(proposal: PositionProposal, options: MergeOptions): Position {
  const mask = options.mask ?? DEFAULT_OZ_MASK;
  const position: Position = {
    key: proposal.key,
    oz: composeOz(
      {
        // The proposal's own lot (an outside tool's file for lot 6) beats the run's default.
        lot: proposal.lot ?? options.lot ?? DEFAULT_LOT,
        title: proposal.titleKey,
        position: proposal.positionNumber,
      },
      mask,
    ),
    title: headingKeyOf(proposal.lot ?? options.lot ?? DEFAULT_LOT, proposal.titleKey, mask),
    unit: proposal.unit,
    source: {
      shortText: proposal.shortText,
      longText: proposal.longText,
      // A missing quantity is stored as the placeholder 0 and marked, never a value.
      quantity: proposal.mengeFehlt ? 0 : proposal.quantity,
    },
    unitPrice: proposal.unitPrice,
    contributions: proposal.contributions,
    skipped: proposal.skipped,
    formula: proposal.formula,
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    module: options.moduleKey,
    ...(proposal.mengeFehlt ? { quantityMissing: true } : {}),
    ...kindFromProposal(proposal),
  };
  // A kind without quantity and price (Ausführungsbeschreibung, text
  // elements, gbn/11) has none — not a 0 that reads as one.
  if (!hasQuantityAndPrice(position)) {
    const { quantityMissing: _m, ...without } = position;
    return { ...without, unit: '', unitPrice: null, source: { ...without.source, quantity: 0 } };
  }
  return position;
}

/**
 * The Positionsart a proposal brings (gbn/10): effective `kind` (absent for a
 * Grundposition, as everywhere) and `kindSource`, the record of what the
 * generator said — so a regeneration can tell the planner's choice from it.
 */
export function kindFromProposal(
  proposal: PositionProposal,
): Pick<Position, 'kind' | 'alternativeGroup' | 'alternativeRole' | 'withTotal' | 'kindSource' | 'addOnTo'> {
  const kind = proposal.positionsart;
  if (!kind) return {};
  // A Zulage names its base by the base proposal's key (KA6.2); the reference is by key, as the
  // planner's is, so renumbering never breaks it.
  const base = kind === 'zulage' && proposal.addOnTo?.trim() ? { addOnTo: proposal.addOnTo } : {};
  const group = kind === 'wahl' ? proposal.wahlGruppe?.trim() || undefined : undefined;
  const role = kind === 'wahl' ? proposal.wahlRolle : undefined;
  // A Bedarfsposition states „mit GP" or „ohne GP" (gbn/11); unsaid is mit GP.
  const withTotalPrice = kind === 'bedarf' ? proposal.mitGp !== false : undefined;
  const details = {
    ...(group ? { alternativeGroup: group } : {}),
    ...(role ? { alternativeRole: role } : {}),
    ...(withTotalPrice !== undefined ? { withTotal: withTotalPrice } : {}),
  };
  return {
    ...(kind !== 'normal' ? { kind } : {}),
    ...details,
    ...base,
    kindSource: { kind, ...details },
  };
}

/** The fields that say what kind a position is, beyond `kind` (gbn/11). */
const ART_DETAILS = ['alternativeGroup', 'alternativeRole', 'withTotal'] as const;

/** The planner's references (gbn/11): by key, never regenerated, carried as they are. */
export function referencesFrom(old: Position): Pick<Position, 'addOnTo' | 'executionAs'> {
  return {
    ...(old.addOnTo !== undefined ? { addOnTo: old.addOnTo } : {}),
    ...(old.executionAs !== undefined ? { executionAs: old.executionAs } : {}),
  };
}

/**
 * The Positionsart after a regeneration. The planner's (it differs from what
 * the generator said last time, or the generator said nothing) wins and is
 * kept; the generator's goes through only where nobody chose. When the
 * generator now says something else under the planner's choice, that is an
 * `kindConflict` — visible, never a silent overwrite.
 */
export function kindAfterRegeneration(next: Position, old: Position): Position {
  const {
    kind: _a,
    alternativeGroup: _w,
    alternativeRole: _r,
    withTotal: _g,
    kindConflict: _k,
    addOnTo: _z,
    executionAs: _v,
    ...without
  } = next;
  if (!kindSetByPlanner(old)) {
    // Nobody chose: the generator's current word (already on `next`).
    return { ...next, ...referencesFrom(old) };
  }
  const manuell = kindOf(old);
  const newSource = next.kindSource?.kind ?? 'normal';
  const oldSource = old.kindSource?.kind ?? 'normal';
  const out: Position = {
    ...without,
    ...(old.kind ? { kind: old.kind } : {}),
    ...Object.fromEntries(ART_DETAILS.filter((f) => old[f] !== undefined).map((f) => [f, old[f]])),
    ...referencesFrom(old),
  };
  if (newSource !== manuell && (newSource !== oldSource || old.kindConflict)) {
    return { ...out, kindConflict: { source: newSource, manual: manuell } };
  }
  return out;
}

export interface GenerationResult {
  titles: Title[];
  positions: Position[];
  /**
   * Generated positions whose source row is gone since the LV before (`carryManual`): kept marked
   * „entfallen“ when they carry the planner's manual layer, else dropped. Named so the log can say
   * which; absent when there are none.
   */
  gone?: GonePosition[];
}

/** A generated position whose source row the new run no longer has. */
export interface GonePosition {
  key: string;
  oz: string;
  shortText: string;
  /** Kept in the LV, marked „entfallen“, with its manual values; false: it had none and went. */
  kept: boolean;
}

/** The calculation path of a position whose source row is gone: no quantity from the new run. */
export const GONE_FORMULA = 'Entfallen: die Quellzeile ist im neuen Lauf nicht mehr vorhanden; keine Menge daraus.';

/** Is the position „entfallen“: generated, its source row gone, kept for its manual layer (`markedGone`)? */
export function isGone(position: Position): boolean {
  return position.flags.isRemoved === true && position.formula === GONE_FORMULA;
}

/**
 * The planner's own layer on a generated position: a manual value, an unlocked field, a manual unit
 * price, a number set by hand. A position with it is not dropped when its source row goes.
 */
export function hasManualLayer(position: Position): boolean {
  return (
    Object.keys(position.overrides).length > 0 ||
    Object.values(position.unlocked).some((on) => on === true) ||
    position.manualPrice !== undefined ||
    position.ozSet === true ||
    // A Prüfmarke (gbn/21), open or done: dropping the position would drop the planner's note.
    (position.marks?.length ?? 0) > 0
  );
}

/**
 * A generated position whose source row is gone, marked „entfallen“ (the same state the update
 * contract gives, `flags.isRemoved`): out of every total, export and check, its manual layer kept.
 * Its quantity is missing, never 0 (`quantityMissing`); the formula says why. An already marked one
 * stays as it is.
 */
function markedGone(position: Position): Position {
  if (position.flags.isRemoved === true && position.formula === GONE_FORMULA) return position;
  return {
    ...position,
    source: { ...position.source, quantity: 0 },
    quantityMissing: true,
    contributions: [],
    skipped: [],
    formula: GONE_FORMULA,
    changes: {},
    flags: { isRemoved: true },
  };
}

/**
 * First generation into an empty LV. Every proposal becomes a position.
 *
 * A generator names a lot and a title (`lot`, `titleKey`); where the mask has a level more than the
 * title key (the default mask), its titles go into the level-1 Gliederungspunkt of their lot
 * (`headingKeyOf`), named after the LV's Gewerk (`topName`), else `TOP_LEVEL_DEFAULT_NAME`, until the
 * planner renames it.
 */
export function generateInto(result: ProposalResult, options: MergeOptions): GenerationResult {
  const mask = options.mask ?? DEFAULT_OZ_MASK;
  const top = options.topName?.trim() || TOP_LEVEL_DEFAULT_NAME;
  const positions = result.proposals.map((p) => positionFromProposal(p, options)).sort((a, b) => compareOz(a.oz, b.oz));
  // The lot of a title: the one of its first proposal, else the run's.
  const lotOf = new Map<string, string>();
  for (const p of result.proposals) if (!lotOf.has(p.titleKey)) lotOf.set(p.titleKey, p.lot ?? options.lot ?? DEFAULT_LOT);
  const titles: Title[] = [];
  const seen = new Set<string>();
  const add = (title: Title) => {
    if (seen.has(title.key)) return;
    seen.add(title.key);
    titles.push(title);
  };
  for (const t of result.titles) {
    const key = headingKeyOf(lotOf.get(t.key) ?? options.lot ?? DEFAULT_LOT, t.key, mask);
    const parent = key === t.key ? null : parentTitleKey(key);
    if (parent !== null) add({ key: parent, name: top });
    add({ key, name: t.name });
  }
  // A position of a title the result did not list keeps its Gliederungspunkt all the same.
  for (const p of positions) {
    const parent = parentTitleKey(p.title);
    if (parent !== null && !seen.has(parent) && titleKeyDepth(parent) === 1) add({ key: parent, name: top });
  }
  return { titles: orderedTitles(titles), positions };
}

/** Gliederungspunkte in tree order: each followed by its children, siblings in the order given. */
function orderedTitles(titles: readonly Title[]): Title[] {
  const keys = new Set(titles.map((t) => t.key));
  const out: Title[] = [];
  const walk = (parent: string | null) => {
    for (const t of titles) {
      const p = parentTitleKey(t.key);
      const own = p === null || !keys.has(p) ? null : p;
      if (own !== parent) continue;
      out.push(t);
      walk(t.key);
    }
  };
  walk(null);
  return out;
}

/**
 * Re-apply the planner's manual state to a freshly generated LV.
 *
 * `generateInto` builds positions from proposals and knows nothing about what
 * anyone did to the last ones — which is right for the first generation and
 * wrong for every one after it. A planner who unlocks a quantity, types a
 * measured value with a reason, and then loads a door list must not find their
 * value gone.
 *
 * Carried forward: `overrides`, `unlocked`, `conflicts`, Prüfmarken (`marks`), and manual positions,
 * which no generator produces and which would otherwise simply vanish. The
 * manual-change history lives on the project and is untouched by this.
 *
 * Where the regenerated source value differs from the one the override
 * replaced, that is **a conflict, not a silent overwrite** — the same
 * situation a source update produces, recorded in the same `Conflict` shape,
 * so the planner decides. Keeping the manual value and discarding it are both
 * decisions, and neither is the code's to make.
 */
export function carryManual(
  fresh: GenerationResult,
  existing: readonly Position[],
  existingTitles?: readonly Title[],
  options: { mask?: OzMask } = {},
): GenerationResult {
  const mask = options.mask ?? DEFAULT_OZ_MASK;
  const before = new Map(existing.map((position) => [position.key, position]));
  const titles = carryTitles(fresh.titles, existingTitles, existing);

  const generatedKeys = new Set(fresh.positions.map((position) => position.key));
  // Manual positions belong to the planner, not to a generator, so nothing
  // regenerates them and dropping them would be a deletion nobody asked for.
  // A generated position the planner deleted is kept too, still „entfernt":
  // its key is what stops it coming back if the generator produces it again.
  const kept = existing.filter(
    (position) =>
      (position.manual === true || position.deleted !== undefined) &&
      !generatedKeys.has(position.key),
  );
  // A generated position whose source row is gone: with the planner's manual layer it
  // stays, marked „entfallen“, never dropped silently; without one it goes. Both are named (`gone`).
  const goneBefore = existing.filter(
    (position) => position.manual !== true && position.deleted === undefined && !generatedKeys.has(position.key),
  );
  const gone: GonePosition[] = [];
  for (const position of goneBefore) {
    const keep = hasManualLayer(position);
    if (keep) kept.push(markedGone(position));
    // Already marked in an earlier run: said then.
    if (position.flags.isRemoved === true && position.formula === GONE_FORMULA && keep) continue;
    gone.push({ key: position.key, oz: position.oz, shortText: position.overrides.shortText?.value?.toString() ?? position.source.shortText, kept: keep });
  }

  // OZ the planner owns: moved or renumbered positions, and the kept ones.
  const used = new Set<string>(kept.map((position) => position.oz));
  for (const position of fresh.positions) {
    const old = before.get(position.key);
    if (old?.ozSet) used.add(old.oz);
  }

  const positions = fresh.positions.map((position) => {
    const old = before.get(position.key);
    let next: Position = position;

    if (old?.ozSet) {
      next = { ...next, oz: old.oz, title: old.title, ozSet: true };
    } else {
      const title = titles.map.get(position.title) ?? position.title;
      let oz = title === position.title ? position.oz : withTitle(position.oz, title, mask);
      if (used.has(oz)) {
        // Somebody else holds this number now: the next free one in the title.
        oz = nextOzInTitle([...used], { title }, mask);
      }
      used.add(oz);
      next = { ...next, oz, title };
    }

    if (!old) return next;

    next = {
      ...next,
      overrides: old.overrides,
      unlocked: old.unlocked,
      conflicts: old.conflicts,
      ...(old.deleted
        ? { deleted: old.deleted, flags: { ...next.flags, isRemoved: true } }
        : {}),
      // Prüfmarken stay as they were, also on a value that moved: a mark is a reminder, not a
      // conflict, and it changes nothing the generator wrote (gbn/21).
      ...(old.marks ? { marks: old.marks } : {}),
    };

    next = kindAfterRegeneration(next, old);

    for (const field of overridableFields) {
      const override = old.overrides[field];
      if (!override) continue;
      // The value the manual one replaced, against what the generator now
      // says. Equal means nothing happened; different is a conflict.
      if (String(override.original) === String(position.source[field])) continue;
      next = {
        ...next,
        conflicts: {
          ...next.conflicts,
          [field]: { source: position.source[field], manual: override.value },
        },
      };
    }

    return withPriceLayer(next, old);
  });

  const all = [...positions, ...kept].sort((a, b) => compareOz(a.oz, b.oz));
  const occupied = new Set(all.map((position) => position.title));
  // A generated title nobody fills any more goes, as it always did; one the
  // planner inserted stays, because an empty title is still their structure.
  // A Gliederungspunkt above one that stays stays too (gbn/23: it holds Gliederungspunkte).
  const staying = new Set(
    titles.list
      .filter((title) => title.manual === true || occupied.has(title.key) || titles.fresh.has(title.key))
      .map((title) => title.key),
  );
  for (const key of [...staying]) {
    for (let up = parentTitleKey(key); up !== null; up = parentTitleKey(up)) staying.add(up);
  }
  return {
    titles: titles.list.filter((title) => staying.has(title.key)),
    positions: all,
    ...(gone.length > 0 ? { gone } : {}),
  };
}

/**
 * The planner's unit price on a regenerated position (gbn/8).
 *
 * The manual EP stays the effective `unitPrice`. When the generator's price
 * under it moved, that is a `priceConflict`; when the billing unit changed,
 * the manual EP no longer applies (14,50 €/m is wrong as €/m³) — it is taken
 * off, the price is the generator's (normally `null`), and the old value
 * stands as a conflict with the reason, so the planner sees it and decides.
 */
export function withPriceLayer(fresh: Position, old: Position): Position {
  const manuell = old.manualPrice;
  if (!manuell) {
    return old.priceConflict ? { ...fresh, priceConflict: old.priceConflict } : fresh;
  }
  if (old.unit !== fresh.unit) {
    const { manualPrice: _m, ...without } = fresh;
    return {
      ...without,
      priceConflict: {
        source: fresh.unitPrice,
        manual: manuell.value,
        reason: `Einheit geändert (${old.unit || '—'} → ${fresh.unit || '—'}): der manuelle EP gilt nicht mehr`,
      },
    };
  }
  const next: Position = { ...fresh, unitPrice: manuell.value, manualPrice: manuell };
  if (String(manuell.original) === String(fresh.unitPrice)) {
    return old.priceConflict ? { ...next, priceConflict: old.priceConflict } : next;
  }
  return { ...next, priceConflict: { source: fresh.unitPrice, manual: manuell.value } };
}

/** The OZ with another title part. */
function withTitle(oz: string, title: string, mask: OzMask): string {
  const parts = splitOz(oz, mask);
  if (!parts) return oz;
  return joinOz({ title, position: parts.position }, mask);
}

/**
 * The titles after a regeneration: the planner's structure (order, names,
 * hand-inserted titles) with the generator's titles mapped into it.
 *
 * A generated title the planner renumbered keeps its generator key in
 * `herkunft`, so new positions of that title land where the planner put it.
 * Without previous titles (the first generation, or a caller that does not
 * pass them) the generator's titles are taken as they are.
 */
function carryTitles(
  freshTitles: readonly Title[],
  existingTitles: readonly Title[] | undefined,
  existing: readonly Position[],
): { list: Title[]; map: Map<string, string>; fresh: Set<string> } {
  const map = new Map<string, string>();
  if (!existingTitles || existingTitles.length === 0) {
    for (const title of freshTitles) map.set(title.key, title.key);
    return { list: freshTitles.map((t) => ({ ...t })), map, fresh: new Set(map.values()) };
  }
  const list: Title[] = existingTitles.map((t) => ({ ...t }));
  for (const title of freshTitles) {
    const moved = list.find((t) => t.origin === title.key);
    const same = moved
      ? undefined
      : list.find((t) => t.origin === undefined && t.key === title.key);
    const target = moved ?? same;
    if (target) {
      // Unmoved generated titles follow the generator's name; a hand title
      // that happens to share the number keeps the planner's.
      if (same && !same.manual) same.name = title.name;
      map.set(title.key, target.key);
      continue;
    }
    // The generator's number is taken by somebody else's title: the next free one beside it.
    const taken = new Set(list.map((t) => t.key));
    let key = title.key;
    if (taken.has(key)) {
      const parent = parentTitleKey(title.key);
      const width = (title.key.split('.').at(-1) ?? '').length;
      const prefix = parent === null ? '' : `${parent}.`;
      const siblings = [...taken].filter((k) => parentTitleKey(k) === parent);
      let n = Math.max(0, ...siblings.map((k) => Number(k.split('.').at(-1))).filter(Number.isFinite)) + 1;
      while (taken.has(`${prefix}${String(n).padStart(width, '0')}`)) n += 1;
      key = `${prefix}${String(n).padStart(width, '0')}`;
      list.push({ key, name: title.name, origin: title.key });
    } else {
      list.push({ key, name: title.name });
    }
    map.set(title.key, key);
  }
  // Titles of kept positions are not lost even if no title entry carries them.
  for (const position of existing) {
    if (position.manual !== true) continue;
    if (!list.some((t) => t.key === position.title)) {
      list.push({ key: position.title, name: position.title, manual: true });
    }
  }
  list.sort((a, b) => compareDotted(a.key, b.key));
  return { list, map, fresh: new Set(map.values()) };
}

/** A manual position the planner adds by hand: freely editable, never locked. */
export function manualPosition(
  args: { title: string; unit: string; shortText: string; longText?: string; quantity?: number },
  existing: readonly Position[],
  options: { lot?: string; mask?: OzMask } = {},
): Position {
  const mask = options.mask ?? DEFAULT_OZ_MASK;
  const title = headingKeyOf(options.lot ?? DEFAULT_LOT, args.title, mask);
  const oz = nextOzInTitle(
    existing.map((p) => p.oz),
    { title },
    mask,
  );
  return {
    key: `manual:${oz}`,
    oz,
    title,
    unit: args.unit,
    source: {
      shortText: args.shortText,
      longText: args.longText ?? '',
      quantity: args.quantity ?? 0,
    },
    unitPrice: null,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    manual: true,
  };
}

/**
 * Unlocking is a separate, deliberate step from editing. It exists so that
 * overwriting a traceable quantity is never an accident, and so the reason is
 * captured while the planner still knows it.
 */
export function unlockField(position: Position, field: OverridableField): Position {
  return { ...position, unlocked: { ...position.unlocked, [field]: true } };
}

export function lockField(position: Position, field: OverridableField): Position {
  const unlocked = { ...position.unlocked };
  delete unlocked[field];
  return { ...position, unlocked };
}

export interface OverrideResult {
  position: Position;
  /** History line for the manual-change view. Append it; never rewrite one. */
  change: ManualChange;
}

/**
 * Write a manual value. The generated value is kept as `original`, so the
 * position can be reset, the tooltip can show what it was, and a later source
 * update can tell "the source changed under a manual value" (a conflict) from
 * "the source is unchanged".
 */
export function setOverride(
  position: Position,
  field: OverridableField,
  newValue: string | number,
  reason: string,
  now: string,
  historyId: number,
): OverrideResult {
  const previous = value(position, field);
  const original = position.overrides[field]?.original ?? position.source[field];
  return {
    position: {
      ...position,
      overrides: {
        ...position.overrides,
        [field]: { value: newValue, original, date: now, reason },
      },
      unlocked: { ...position.unlocked, [field]: true },
    },
    change: {
      id: historyId,
      ts: now,
      positionKey: position.key,
      oz: position.oz,
      field,
      from: previous,
      to: newValue,
      reason,
      status: 'active',
    },
  };
}

/** Drop a manual value and fall back to the generated one. */
export function resetOverride(position: Position, field: OverridableField): Position {
  const overrides = { ...position.overrides };
  delete overrides[field];
  const unlocked = { ...position.unlocked };
  delete unlocked[field];
  const conflicts = { ...position.conflicts };
  delete conflicts[field];
  return { ...position, overrides, unlocked, conflicts };
}

/** Resolve a conflict in favour of the new source value: the manual value goes. */
export function takeSourceValue(position: Position, field: OverridableField): Position {
  return resetOverride(position, field);
}

/** Resolve a conflict in favour of the manual value: it now overrides the new source value. */
export function keepManualValue(position: Position, field: OverridableField): Position {
  const existing = position.overrides[field];
  if (!existing) return position;
  const conflicts = { ...position.conflicts };
  delete conflicts[field];
  return {
    ...position,
    // Re-base `original` on the new source value, so the next update compares
    // against what the source says now rather than against a stale value.
    overrides: {
      ...position.overrides,
      [field]: { ...existing, original: position.source[field] },
    },
    conflicts,
  };
}

export function markHistoryReplaced(
  history: readonly ManualChange[],
  positionKey: string,
  field: OverridableField,
  status: string,
): ManualChange[] {
  return history.map((h) =>
    h.positionKey === positionKey && h.field === field && h.status === 'active'
      ? { ...h, status }
      : h,
  );
}

export function nextHistoryId(history: readonly ManualChange[]): number {
  return history.reduce((max, h) => Math.max(max, h.id), 0) + 1;
}
