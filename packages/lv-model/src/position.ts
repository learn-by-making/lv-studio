import {
  hasQuantityAndPrice,
  isContingencyWithoutTotalPrice,
  DEFAULT_SUM_RULE,
  type SumRule,
  countsInSum,
} from './kind-basis.js';
import { fmt, round2 } from './num.js';
import type { OverridableField, Position, PositionSource, SubjectKind } from './schema.js';

/**
 * The effective value of a field: the manual value if one exists, otherwise the
 * value the module generated. Everything that displays or exports a position
 * goes through here — reading `position.source` directly silently ignores
 * manual changes.
 */
export function value<F extends OverridableField>(position: Position, field: F): PositionSource[F] {
  const override = position.overrides[field];
  if (override === undefined) return position.source[field];
  return override.value as PositionSource[F];
}

export function shortTextOf(position: Position): string {
  return value(position, 'shortText');
}

export function longTextOf(position: Position): string {
  return value(position, 'longText');
}

export function quantityOf(position: Position): number {
  return value(position, 'quantity');
}

/**
 * What the rows of this position's breakdown are about.
 *
 * `raum` when they all are, which is every surface quantity; otherwise the
 * kind they share. Mixed is possible in principle and falls back to `raum`,
 * because a header has to say one thing — and the rows carry their own kind,
 * so nothing is lost.
 */
export function subjectOf(position: Position): SubjectKind {
  const kinds = new Set(position.contributions.map((row) => row.subjectKind));
  if (kinds.size !== 1) return 'raum';
  return [...kinds][0] as SubjectKind;
}

/**
 * Is this a lump sum that still has measured rooms behind it?
 *
 * Then the quantity is 1 and the rooms say what the 1 covers — so the
 * breakdown must show both, and must not call the 1 a sum. The single place
 * this question is answered; the dialog and the CSV both ask here.
 */
export function isLumpSumOverRooms(position: Position): boolean {
  return position.unit === 'psch' && position.contributions.length > 0;
}

/**
 * Is the quantity missing (gbn/8)? True while the source had none and nobody
 * typed one: the stored 0 is then a placeholder, not a quantity. The one place
 * that answers it — never read a 0 or a skip note as the answer.
 */
export function quantityMissing(position: Position): boolean {
  return (
    position.quantityMissing === true &&
    position.overrides.quantity === undefined &&
    hasQuantityAndPrice(position)
  );
}

/**
 * The source side of a conflict on `field`, or `null` when the source has no value — a quantity the
 * source no longer gives (`quantityMissing` on the position): the conflict keeps the stored
 * placeholder 0, which is not a quantity and must read „fehlt“, never 0. Every
 * conflict view asks here. `undefined` when there is no conflict on the field.
 */
export function conflictSource(position: Position, field: OverridableField): string | number | null | undefined {
  const c = position.conflicts[field];
  if (!c) return undefined;
  if (field === 'quantity' && position.quantityMissing === true) return null;
  return c.source;
}

/**
 * The quantity for display: „fehlt" when it is missing, „—" for a kind
 * without quantity (Ausführungsbeschreibung, text elements — gbn/11), else
 * the German number. Never „0" for something that has no quantity.
 */
export function quantityText(position: Position): string {
  if (!hasQuantityAndPrice(position)) return '—';
  return quantityMissing(position) ? 'fehlt' : fmt(quantityOf(position));
}

/** The quantity, or `null` when it is missing or the kind has none — never the placeholder 0. */
export function quantityOrNull(position: Position): number | null {
  if (!hasQuantityAndPrice(position)) return null;
  return quantityMissing(position) ? null : quantityOf(position);
}

/**
 * Quantity × unit price as arithmetic, whatever the kind says about the GP:
 * what a Bedarfsposition ohne GP *would* add, for the footer's „nicht in der
 * Summe" line. `null` without price, quantity, or for a kind without them.
 */
export function arithmeticAmount(position: Position): number | null {
  if (!hasQuantityAndPrice(position) || position.unitPrice == null || quantityMissing(position)) {
    return null;
  }
  return round2(quantityOf(position) * position.unitPrice);
}

/**
 * Line total (GP), or `null` when there is no unit price or no quantity, the
 * kind has none, or it is a Bedarfsposition ohne GP (0047: no GP is formed —
 * show „ohne GP", never 0). Never 0 as a stand-in.
 */
export function totalOf(position: Position): number | null {
  if (isContingencyWithoutTotalPrice(position)) return null;
  return arithmeticAmount(position);
}

/** A sum with its gaps: positions without price or quantity are counted, never priced as 0. */
export interface SumWithGaps {
  sum: number;
  /** Live positions without a unit price (kinds without quantity and price not counted). */
  noPrice: number;
  /** Live positions whose quantity is missing. */
  noQuantity: number;
  complete: boolean;
}

export function sumWithGaps(
  positions: readonly Position[],
  rule: SumRule = DEFAULT_SUM_RULE,
): SumWithGaps {
  const live = positions.filter((p) => !p.flags.isRemoved && hasQuantityAndPrice(p));
  const noPrice = live.filter((p) => p.unitPrice == null).length;
  const noQuantity = live.filter((p) => quantityMissing(p)).length;
  return {
    sum: netTotal(positions, rule),
    noPrice: noPrice,
    noQuantity: noQuantity,
    complete: noPrice === 0 && noQuantity === 0,
  };
}

/** „3 ohne Menge · 2 ohne Preis", or `''` when the sum is complete. */
export function gapsText(sum: SumWithGaps): string {
  const parts: string[] = [];
  if (sum.noQuantity > 0) parts.push(`${sum.noQuantity} ohne Menge`);
  if (sum.noPrice > 0) parts.push(`${sum.noPrice} ohne Preis`);
  return parts.join(' · ');
}

/**
 * True when there are positions that take a price and not one of them has it —
 * an LV as issued (X83), before any offer. Its total is not 0,00 €; it does not
 * exist yet, and showing a zero would claim a price nobody gave.
 */
export function withoutAnyPrice(positions: readonly Position[]): boolean {
  const live = positions.filter((p) => !p.flags.isRemoved && hasQuantityAndPrice(p));
  return live.length > 0 && live.every((p) => p.unitPrice == null);
}

/** The net total to show: `null` when no position has a price yet (`withoutAnyPrice`). */
export function netTotalOrMissing(
  positions: readonly Position[],
  rule: SumRule = DEFAULT_SUM_RULE,
): number | null {
  return withoutAnyPrice(positions) ? null : netTotal(positions, rule);
}

/** True when the unit price is the planner's manual value (gbn/8). */
export function hasManualPrice(position: Position): boolean {
  return position.manualPrice !== undefined;
}

/**
 * Net total of a set of positions. Positions without a price contribute
 * nothing; which kinds count is the sum rule's (0047): never a Bedarfsposition
 * ohne GP or a Wahlposition `alternativ`, the rest per project (default: in).
 * A title subtotal is this over the title's positions.
 */
export function netTotal(
  positions: readonly Position[],
  rule: SumRule = DEFAULT_SUM_RULE,
): number {
  return round2(
    positions.filter((p) => countsInSum(p, rule)).reduce((sum, p) => sum + (totalOf(p) ?? 0), 0),
  );
}

/** Formatted for display, with the unit appended for quantities. */
export function formatFieldValue(
  position: Position,
  field: OverridableField,
  raw: string | number,
): string {
  return field === 'quantity' ? `${fmt(raw as number)} ${position.unit}` : String(raw);
}

export function hasOverride(position: Position, field: OverridableField): boolean {
  return position.overrides[field] !== undefined;
}

export function isUnlocked(position: Position, field: OverridableField): boolean {
  // Manual positions carry no lock at all: they have no source value to protect.
  // Nor does a missing quantity: there is no traced value to overwrite by accident.
  return (
    position.manual === true ||
    position.unlocked[field] === true ||
    (field === 'quantity' && position.quantityMissing === true)
  );
}

export function hasOpenConflict(position: Position): boolean {
  return Object.keys(position.conflicts).length > 0;
}

/** Manual values, the manual unit price included (gbn/8). */
export function countManualChanges(positions: readonly Position[]): number {
  return positions.reduce(
    (n, p) => n + Object.keys(p.overrides).length + (p.manualPrice ? 1 : 0),
    0,
  );
}

/** Open conflicts, the price conflict (gbn/8) and the Positionsart conflict (gbn/10) included. */
export function countConflicts(positions: readonly Position[]): number {
  return positions.reduce(
    (n, p) =>
      n + Object.keys(p.conflicts).length + (p.priceConflict ? 1 : 0) + (p.kindConflict ? 1 : 0),
    0,
  );
}

/** Does the position have any open conflict, the price included? */
export function hasAnyOpenConflict(position: Position): boolean {
  return (
    hasOpenConflict(position) ||
    position.priceConflict !== undefined ||
    position.kindConflict !== undefined
  );
}
