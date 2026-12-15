/**
 * The prices of an LV as „In Preisdatenbank übernehmen“ reads them (NE8.5): each priced position with where its
 * EP came from. Pure.
 */
import {
  isHintText,
  longTextOf,
  type Position,
  quantityMissing,
  quantityOf,
  shortTextOf,
} from '@lv-studio/lv-model';
import type { LvPriceRow } from '@lv-studio/preisdatenbank';

/**
 * Where a position's EP came from, said for the Preisdatenbank (NE8.5): set by hand with the planner's
 * reason (a Schätzpreis taken over says its source there), read from a file, or proposed by a Baustein.
 */
export function priceOrigin(p: Position, file: string | null): string {
  const hand = p.manualPrice;
  if (hand) return hand.reason.trim() ? `von Hand: ${hand.reason.trim()}` : 'von Hand';
  return file ? `aus ${file}` : 'vorbelegt';
}

/** The priced rows of an LV: no texts, no removed positions; a missing quantity stays missing. */
export function lvPriceRows(positions: readonly Position[], file: string | null): LvPriceRow[] {
  return positions
    .filter((p) => !p.flags?.isRemoved && !isHintText(p))
    .map((p) => ({
      oz: p.oz,
      kurztext: shortTextOf(p),
      langtext: longTextOf(p) || null,
      einheit: p.unit,
      menge: quantityMissing(p) ? null : quantityOf(p),
      ep: p.unitPrice ?? null,
      herkunft: priceOrigin(p, file),
    }));
}
