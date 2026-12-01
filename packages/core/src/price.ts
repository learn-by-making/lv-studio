import { reasonText } from './log.js';
import {
  kindOf,
  fmt,
  hasQuantityAndPrice,
  POSITION_KIND_WORD,
  type Position,
} from '@lv-studio/lv-model';

/**
 * The manual-value path for the unit price (gbn/8, decision 0029).
 *
 * The quantity and the texts have `setOverride`; the price had none, so a
 * re-import or a Schätzpreis could only overwrite `unitPrice` and log it. Now
 * a manual EP keeps what every manual value keeps — the price it replaced,
 * the reason, the moment — and a price underneath that moves is a conflict,
 * never an overwrite.
 *
 * `unitPrice` stays the effective price (everything reads it: PDF, GAEB,
 * totals, the apps); `preisManuell` says where it came from. `carryManual`
 * and `applyUpdate` re-apply it through `withPriceLayer` in `merge.ts`.
 */

export interface PriceResult {
  position: Position;
  /** One sentence for the log. */
  text: string;
}

/** What stands in the way of writing a price without asking: `null` = free. */
export interface PriceLock {
  grund: string;
  am?: string;
}

function eurText(value: number | null): string {
  return value === null ? 'kein Preis' : `${fmt(value)} €`;
}

/**
 * Write a manual unit price. The first manual price keeps the price before it
 * as `original`; a second one keeps that first original, so a reset always
 * returns to the price the source had. A Hinweistext has no price.
 *
 * The reason or source may be empty: it is stored as given, and the log line says
 * „ohne Angabe“. Original and moment are kept either way.
 */
export function setPrice(
  position: Position,
  unitPrice: number,
  why: string,
  at: string,
): PriceResult | { fehler: string } {
  if (!hasQuantityAndPrice(position))
    return {
      fehler: `${position.oz}: ${POSITION_KIND_WORD[kindOf(position)]} hat keinen Preis.`,
    };
  if (!Number.isFinite(unitPrice) || unitPrice < 0)
    return { fehler: `${position.oz}: EP „${unitPrice}" ist kein Preis.` };
  const original = position.manualPrice?.original ?? position.unitPrice;
  const { priceConflict: _k, ...without } = position;
  return {
    position: {
      ...without,
      unitPrice: unitPrice,
      manualPrice: { value: unitPrice, original, date: at, reason: why },
    },
    text: `${position.oz} EP: ${eurText(position.unitPrice)} → ${eurText(unitPrice)} · ${reasonText(why)}`,
  };
}

/** Drop the manual price: back to the price it replaced (or the source's newer one in a conflict). */
export function resetPrice(position: Position): PriceResult {
  const manuell = position.manualPrice;
  const { manualPrice: _m, priceConflict: _k, ...without } = position;
  if (!manuell) {
    return position.priceConflict
      ? {
          position: { ...without, unitPrice: position.priceConflict.source },
          text: `${position.oz} EP: Konflikt aufgehoben, Quellpreis ${eurText(position.priceConflict.source)}`,
        }
      : { position, text: `${position.oz} EP: kein manueller Preis` };
  }
  const back = position.priceConflict ? position.priceConflict.source : manuell.original;
  return {
    position: { ...without, unitPrice: back },
    text: `${position.oz} EP: manueller Preis ${eurText(manuell.value)} zurückgesetzt auf ${eurText(back)}`,
  };
}

/**
 * Decide a price conflict. `source` takes the source's price and drops the
 * manual one; `manual` keeps the manual one and re-bases its `original` on
 * the source price, so the next regeneration compares against what the source
 * says now (the same rule as `keepManualValue`).
 */
export function resolvePriceConflict(position: Position, choice: 'source' | 'manual'): PriceResult {
  const conflict = position.priceConflict;
  if (!conflict) return { position, text: `${position.oz} EP: kein Konflikt` };
  const { priceConflict: _k, manualPrice: _m, ...without } = position;
  if (choice === 'source') {
    return {
      position: { ...without, unitPrice: conflict.source },
      text: `${position.oz} EP-Konflikt: Quellpreis ${eurText(conflict.source)} übernommen, manueller ${eurText(conflict.manual)} verworfen`,
    };
  }
  const manuell = position.manualPrice;
  return {
    position: {
      ...without,
      unitPrice: conflict.manual,
      manualPrice: {
        value: conflict.manual,
        original: conflict.source,
        date: manuell?.date ?? '',
        reason: manuell?.reason ?? 'manueller EP behalten',
      },
    },
    text: `${position.oz} EP-Konflikt: manueller Preis ${eurText(conflict.manual)} behalten (Quelle ${eurText(conflict.source)})`,
  };
}

/**
 * Is the price the planner's, so that a file must not simply replace it?
 *
 * - a manual EP (`preisManuell`) — with its reason and date;
 * - an open price conflict;
 * - a generated position with a price: that price is the planner's own entry
 *   in the generator's price table (`settings.prices`), not a file's.
 *
 * A hand or imported position's price and a generated position without price
 * are free: writing them goes through `setPrice`, which records the original.
 */
export function priceLock(position: Position): PriceLock | null {
  if (position.manualPrice) {
    return { grund: position.manualPrice.reason, am: position.manualPrice.date };
  }
  if (position.priceConflict) return { grund: 'offener EP-Konflikt' };
  if (position.manual !== true && position.unitPrice !== null) {
    return { grund: 'EP aus der Preisvorgabe des Bausteins (vom Planer eingetragen)' };
  }
  return null;
}

/** `priceLock` for every live position that has one, by key (the shape `rueckimport` asks for). */
export function priceLocks(positions: readonly Position[]): Record<string, PriceLock> {
  const out: Record<string, PriceLock> = {};
  for (const p of positions) {
    if (p.flags.isRemoved) continue;
    const lock = priceLock(p);
    if (lock) out[p.key] = lock;
  }
  return out;
}
