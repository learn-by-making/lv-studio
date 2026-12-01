/**
 * The life of an estimated unit price (0063): how the EP of a position in the estimate came about —
 * which prices of the office's database were candidates, from which project and bidder, of which
 * date, indexed how, the spread, what the planner changed by hand and why, and his notes. Like the
 * life of a position, but for the price.
 *
 * It is the planner's own record and **never leaves the project**: it lives in the working state,
 * not in the position, so no GAEB file, PDF, table or AVA exchange can carry it.
 */
import type { EstimatedPrice } from './estimated-prices.js';

export interface PriceDeterminationCandidate {
  kurztext: string;
  /** The EP the estimate used (after the index, where one applied). */
  ep: number;
  /** Project, Gewerk, bidder and index path as the price database names them. */
  quelle: string;
  datum: string | null;
  /** `oz`: same OZ in an earlier LV; `text`: a similar short text. */
  art: 'oz' | 'text';
  /** 0…1, for a text match. */
  aehnlichkeit: number;
}

export interface PriceDeterminationStep {
  /** When (ISO). */
  am: string;
  /** `datei`: taken from a returned file (offer, order) by the Rückimport, with how it was matched (0064). */
  art: 'schaetzpreis' | 'hand' | 'notiz' | 'datei';
  /** The EP after this step; `null` for a note. */
  ep: number | null;
  /** How the EP was found, or why it was changed, or the note. */
  text: string;
  kandidaten?: PriceDeterminationCandidate[];
  spanne?: { min: number | null; median: number | null; max: number | null };
}

/** Per position key, oldest first. Append-only, like the log. */
export type PriceDetermination = Readonly<Record<string, readonly PriceDeterminationStep[]>>;

/** The step a taken-over estimate leaves: the proposal with every candidate behind it. */
export function stepFromEstimatedPrice(s: EstimatedPrice, at: string): PriceDeterminationStep {
  return {
    am: at,
    art: 'schaetzpreis',
    ep: s.vorschlag,
    text: s.grund,
    kandidaten: s.kandidaten.map((k) => ({
      kurztext: k.ansatz.kurztext,
      ep: k.ep,
      quelle: k.ansatz.quelle,
      datum: k.ansatz.datum ?? null,
      art: k.art,
      aehnlichkeit: k.aehnlichkeit,
    })),
    spanne: { min: s.min, median: s.median, max: s.max },
  };
}

/** Add a step to one position's record; nothing is overwritten or removed. */
export function pricingAdded(old: PriceDetermination, positionKey: string, step: PriceDeterminationStep): PriceDetermination {
  return { ...old, [positionKey]: [...(old[positionKey] ?? []), step] };
}
