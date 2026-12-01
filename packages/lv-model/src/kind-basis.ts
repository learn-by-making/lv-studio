import type { Position, PositionKind, AlternativeRole } from './schema.js';

/**
 * The questions every consumer asks about a Positionsart (gbn/11, 0047), in
 * one place without dependencies, so `position.ts` (totals) and
 * `position-kind.ts` (words, sums) can both ask without a cycle.
 */

/** Absent means Grundposition — every project before gbn/7 had nothing else. */
export function kindOf(position: Pick<Position, 'kind'>): PositionKind {
  return position.kind ?? 'normal';
}

/** Kinds that carry a quantity, a unit and a unit price. */
export const KINDS_WITH_QUANTITY_AND_PRICE: readonly PositionKind[] = [
  'normal',
  'bedarf',
  'wahl',
  'zulage',
];

/** Text elements: placed in the LV order, no position semantics (no quantity, no price, no unit). */
export const TEXT_ELEMENTS: readonly PositionKind[] = ['text', 'dokument'];

/**
 * Does this position carry a quantity and a price? `false` for an
 * Ausführungsbeschreibung and for text elements: their quantity is not 0 but
 * **does not exist** — shown as „—" with the word, never as a number.
 */
export function hasQuantityAndPrice(position: Pick<Position, 'kind'>): boolean {
  return KINDS_WITH_QUANTITY_AND_PRICE.includes(kindOf(position));
}

/** Is this a text element (Hinweistext or Dokument/Vortext) rather than a position? */
export function isTextElement(position: Pick<Position, 'kind'>): boolean {
  return TEXT_ELEMENTS.includes(kindOf(position));
}

/** Is this an Ausführungsbeschreibung (a position with OZ and texts, without quantity and price)? */
export function isExecutionDescription(position: Pick<Position, 'kind'>): boolean {
  return kindOf(position) === 'ausfuehrungsbeschreibung';
}

/** A Bedarfsposition **ohne** Gesamtpreis: its line total is not formed and enters no sum. */
export function isContingencyWithoutTotalPrice(position: Pick<Position, 'kind' | 'withTotal'>): boolean {
  return kindOf(position) === 'bedarf' && position.withTotal === false;
}

/** The role of a Wahlposition, or `null` when it is none or nobody set one. */
export function alternativeRoleOf(position: Pick<Position, 'kind' | 'alternativeRole'>): AlternativeRole | null {
  return kindOf(position) === 'wahl' ? (position.alternativeRole ?? null) : null;
}

/* ---------- which kinds enter the net total (0047) ---------- */

/**
 * The project's sum rule (0047). Two shares are never in the total, whatever
 * this says: a Bedarfsposition **ohne** GP (it has no GP) and a Wahlposition
 * `alternativ` (it is offered instead of its Grundposition). The others are
 * decisions an office makes per project. Defaults (confirmed by J,
 * 2026-10-28): a Bedarfsposition mit GP forms its GP but stays **out** of the
 * total — the footer shows it as its own share; Zulagen are in. Stundenlohn is
 * no kind of its own (gbn/12): it is a Grund- or a Bedarfsposition and counts
 * as that.
 */
export interface SumRule {
  /** Bedarfspositionen mit GP in der Nettosumme. Default `false`. */
  bedarfMitGp: boolean;
  /** Zulagepositionen in der Nettosumme. Default `true`. */
  zulage: boolean;
}

export const DEFAULT_SUM_RULE: Readonly<SumRule> = {
  bedarfMitGp: false,
  zulage: true,
};

/**
 * A partial rule (as stored in a project's options) completed by the defaults.
 * Keys the rule no longer has (`stundenlohn`, before gbn/12) are dropped.
 */
export function sumRuleFrom(part?: Partial<SumRule> | null): SumRule {
  const rule = { ...DEFAULT_SUM_RULE };
  if (typeof part?.bedarfMitGp === 'boolean') rule.bedarfMitGp = part.bedarfMitGp;
  if (typeof part?.zulage === 'boolean') rule.zulage = part.zulage;
  return rule;
}

/**
 * The share a position belongs to in the sum. `wahlOffen`: a Wahlposition
 * whose role nobody set — it counts like before gbn/11, and the quality
 * check reports its group.
 */
export type SumShare =
  | 'grund'
  | 'bedarfMitGp'
  | 'bedarfOhneGp'
  | 'wahlGrund'
  | 'wahlAlternativ'
  | 'wahlOffen'
  | 'zulage'
  | 'ohneMengeUndPreis';

export function sumShareOf(
  position: Pick<Position, 'kind' | 'withTotal' | 'alternativeRole'>,
): SumShare {
  switch (kindOf(position)) {
    case 'normal':
      return 'grund';
    case 'bedarf':
      return position.withTotal === false ? 'bedarfOhneGp' : 'bedarfMitGp';
    case 'wahl':
      return position.alternativeRole === 'grund'
        ? 'wahlGrund'
        : position.alternativeRole === 'alternativ'
          ? 'wahlAlternativ'
          : 'wahlOffen';
    case 'zulage':
      return 'zulage';
    default:
      return 'ohneMengeUndPreis';
  }
}

/** Does this share enter the net total under the rule? */
export function shareInSum(share: SumShare, rule: SumRule): boolean {
  switch (share) {
    case 'grund':
    case 'wahlGrund':
    case 'wahlOffen':
      return true;
    case 'bedarfMitGp':
      return rule.bedarfMitGp;
    case 'zulage':
      return rule.zulage;
    default:
      return false;
  }
}

/** Does this live position's line total enter the net total? Removed ones never do. */
export function countsInSum(
  position: Pick<Position, 'kind' | 'withTotal' | 'alternativeRole' | 'flags'>,
  rule: SumRule = DEFAULT_SUM_RULE,
): boolean {
  if (position.flags.isRemoved) return false;
  return shareInSum(sumShareOf(position), rule);
}
