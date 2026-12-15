import type { PageSearch, SymbolFind } from '../quantities/symbol-search.js';
import { distance, liesIn } from '../view/geometry.js';
import type { Point } from '../view/types.js';
import type { MarkingState } from './history.js';
import type { Markup } from './markup.js';

/**
 * From the proposals of „Gleiche finden“ (PW13, `quantities/symbol-search.ts`) to count marks — only what the planner
 * confirms. Pure: the session keeps the proposals as view state (never saved) and asks here which of them a count
 * already holds and what a confirmation does to the markings.
 *
 * - **Numbered** in the order of their pages and, on a page, in reading order (`numberProposals`); the number stands at
 *   each dashed frame on the plan and in the list.
 * - **Schon gezählt**: a proposal is already counted when a count mark of the target count (or of a count of the same
 *   Betreff on another page) lies in its outline, grown on every side by `COUNTED_MARGIN` of its longer side — a mark
 *   set by hand in the middle of a door's opening, half a wall's thickness outside its swing, belongs to that door. Each
 *   mark belongs to the one proposal nearest to it.
 * - **Confirming** appends the chosen proposals to the target count on its page, as one change (one undo step); on
 *   another page — a count has one page — a count of the same Betreff there takes them, else a new count of the same
 *   Betreff, Ebene, OZ, Raum, symbol, colour, line and tool. Without a target, new counts are made from `neu` (its name, its symbol, a tool's presets). Every
 *   mark made so is remembered as „aus Symbolsuche“ (`Markup.ausSymbolsuche`); its place is the middle of the found
 *   outline, never snapped.
 */

/** How far outside a found outline an existing count mark still counts as „this one's“: a share of the outline's longer side (a door of 88,5: 22 cm, more than half of a 36,5 wall). */
export const COUNTED_MARGIN = 0.25;

/** A proposal: a place found, with its number and a key for the planner's choice. */
export interface SymbolProposal {
  /** `"<page>.<n>"`, stable for one search. */
  id: string;
  /** 1, 2, … over all pages searched. */
  nr: number;
  fund: SymbolFind;
}

/** The finds of the pages searched as numbered proposals (page by page, each page's finds in its reading order). */
export function numberProposals(pages: readonly PageSearch[]): SymbolProposal[] {
  const out: SymbolProposal[] = [];
  for (const p of [...pages].sort((a, b) => a.seite - b.seite)) {
    for (const [i, fund] of p.funde.entries()) out.push({ id: `${p.seite}.${i + 1}`, nr: out.length + 1, fund });
  }
  return out;
}

/** The counts whose marks say „already counted“: the target and, on any page, the counts of its Betreff (not empty). */
function relatedCounts(markups: readonly Markup[], target: Markup | null): Markup[] {
  if (!target) return [];
  const name = target.bezeichnung.trim();
  return markups.filter((m) => m.art === 'zaehlen' && (m.id === target.id || (name !== '' && m.bezeichnung.trim() === name)));
}

/** The outline of a find (a turned rectangle), grown on every side by `share` of its longer side. */
function grown(f: SymbolFind, share: number): Point[] {
  const [c0, c1, , c3] = f.umriss;
  const a = distance(c0, c1);
  const b = distance(c0, c3);
  const d = share * Math.max(a, b);
  const u = a > 0 ? { x: (c1.x - c0.x) / a, y: (c1.y - c0.y) / a } : { x: 1, y: 0 };
  const v = b > 0 ? { x: (c3.x - c0.x) / b, y: (c3.y - c0.y) / b } : { x: -u.y, y: u.x };
  const at = (p: Point, su: number, sv: number): Point => ({ x: p.x + (u.x * su + v.x * sv) * d, y: p.y + (u.y * su + v.y * sv) * d });
  return [at(c0, -1, -1), at(c1, 1, -1), at(f.umriss[2], 1, 1), at(c3, -1, 1)];
}

/** The ids of the proposals a count mark of the target (or of a count of its Betreff) already stands in. */
export function countedProposals(proposals: readonly SymbolProposal[], markups: readonly Markup[], target: Markup | null): Set<string> {
  const out = new Set<string>();
  for (const m of relatedCounts(markups, target)) {
    const here = proposals.filter((p) => p.fund.seite === m.seite);
    for (const q of m.punkte) {
      const holding = here.filter((p) => liesIn(q, grown(p.fund, COUNTED_MARGIN)));
      if (holding.length === 0) continue;
      const nearest = holding.reduce((a, b) => (distance(b.fund.mitte, q) < distance(a.fund.mitte, q) ? b : a));
      out.add(nearest.id);
    }
  }
  return out;
}

/** What a confirmation did: the new state, how many marks, and the counts changed or made (their ids). */
export interface FoundCounted {
  state: MarkingState;
  added: number;
  counts: string[];
}

/**
 * The chosen finds as count marks „aus Symbolsuche“: on the target's page into the target, on other pages (or without a
 * target) into new counts made from the target's properties or from `neu`. `id` makes a new marking's id. Nothing chosen:
 * the state as it was.
 */
export function confirmFound(state: MarkingState, input: { target: Markup | null; neu: Markup; chosen: readonly SymbolFind[]; id: () => string }): FoundCounted {
  const { target, neu, chosen } = input;
  if (chosen.length === 0) return { state, added: 0, counts: [] };
  const pages = [...new Set(chosen.map((f) => f.seite))].sort((a, b) => a - b);
  const marks = (page: number) => chosen.filter((f) => f.seite === page).map((f) => f.mitte);
  let markups = [...state.markups];
  const counts: string[] = [];
  const live = target ? markups.find((m) => m.id === target.id) : undefined;
  const name = live?.bezeichnung.trim() ?? '';
  for (const page of pages) {
    const points = marks(page);
    // into the target on its page, on another page into a count of its Betreff there
    const into = live && live.seite === page ? live : live && name !== '' ? markups.find((m) => m.art === 'zaehlen' && m.seite === page && m.bezeichnung.trim() === name) : undefined;
    if (into) {
      const before = into.ausSymbolsuche ?? [];
      const changed: Markup = {
        ...into,
        punkte: [...into.punkte, ...points],
        fang: [...into.fang, ...points.map(() => null)],
        ausSymbolsuche: [...into.punkte.map((_, i) => before[i] === true), ...points.map(() => true)],
      };
      markups = markups.map((m) => (m.id === into.id ? changed : m));
      counts.push(into.id);
      continue;
    }
    const base = live ? propertiesOf(live) : propertiesOf(neu);
    const made: Markup = { ...base, id: input.id(), seite: page, art: 'zaehlen', punkte: points, fang: points.map(() => null), ausSymbolsuche: points.map(() => true) };
    markups.push(made);
    counts.push(made.id);
  }
  return { state: { ...state, markups }, added: chosen.length, counts };
}

/** What a count made beside another carries over: its name, note, layer, OZ, room, symbol, look and tool; not its place, status or origin. */
function propertiesOf(m: Markup): Markup {
  const { id, seite, punkte, fang, status: _status, ausSymbolsuche: _found, ausPdf: _pdf, stempel: _stamp, ...rest } = m;
  return { ...rest, id, seite, art: 'zaehlen', punkte, fang };
}
