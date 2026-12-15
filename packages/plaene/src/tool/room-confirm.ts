import type { RoomFound } from '../quantities/room-detect.js';
import type { Deduction, Markup, RoomOrigin } from './markup.js';

/**
 * From the proposal of „Raum per Klick“ (PW14, `quantities/room-detect.ts`) to an area — only when the planner takes it
 * over. Pure: the session keeps the proposal as view state (never saved, never in the undo history) and asks here what
 * the area it makes holds.
 *
 * - **The corners** are the proposal's, each with how it was found (`endpunkt`, `schnitt`; a corner on an arc's
 *   approximation unsnapped), drawn as a polygon.
 * - **The deductions** are the closed outlines inside the room the planner left ticked (a column, a shaft standing free),
 *   each as a polygon with the mode „abziehen“, as every deduction drawn by hand starts (PW1). Whether one is deducted or
 *   measured over is hers to switch in „Eigenschaften“; nothing here proposes it.
 * - **The origin** (`Markup.ausRaumerkennung`): the gap and its unit, the widths of the openings closed, whether an arc
 *   was approximated (in the room's sides or in a deduction taken with it).
 */

/** The gap as the planner set it for the search: metres in the building, or millimetres on paper. */
export interface RoomGap {
  luecke: number;
  aufPapier: boolean;
}

/** What an area taken over from a proposal holds: its corners, its deductions, its origin. */
export type RoomParts = Pick<Markup, 'punkte' | 'fang' | 'form' | 'ausRaumerkennung'> & { abzuege?: Deduction[] };

/** The parts of the area made of `found`, with the holes whose `take` is true as deductions (`take` missing: taken). */
export function roomParts(found: RoomFound, take: readonly boolean[], gap: RoomGap, deductionId: () => string): RoomParts {
  const taken = found.loecher.filter((_, i) => take[i] !== false);
  const abzuege: Deduction[] = taken.map((h) => ({ id: deductionId(), punkte: [...h.punkte], fang: [...h.fang], form: 'polygon', modus: 'abziehen' }));
  const origin: RoomOrigin = {
    luecke: gap.luecke,
    aufPapier: gap.aufPapier,
    ueberbrueckt: found.bruecken.map((b) => b.breite),
    bogen: found.bogenRand || taken.some((h) => h.bogen),
  };
  return { punkte: [...found.punkte], fang: [...found.fang], form: 'polygon', ...(abzuege.length > 0 ? { abzuege } : {}), ausRaumerkennung: origin };
}
