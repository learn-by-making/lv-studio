import type { Calibration } from '../quantities/calibration.js';
import type { MarkupColumn } from './columns.js';
import type { TextComment } from './comment.js';
import type { PageComparison } from './compare.js';
import type { MarkingState } from './history.js';
import type { Markup } from './markup.js';
import type { NameFields, PageName } from './page-names.js';
import type { RecognisedPage } from './recognised.js';
import type { Region } from './region.js';

/**
 * Seiten bearbeiten (PW10): the working copy of a PDF's pages as a **plan**, not as bytes — an ordered list of the
 * pages the new PDF will have, each named by the open document it comes from, its page there and the turn the
 * planner gave it. Pure: the operations return a new plan and never change the one handed in; writing the PDF is
 * `@lv-studio/pdf-aendern`'s (`writePagePlan`), the session keeps the plan in its marking state so undo covers it.
 *
 * **Rotation and the markings.** A marking's points are page units of the page's default user space (PDF points,
 * y up), before the page's own `/Rotate`: the vector model reads `/Rotate` as `drehung` and only the view matrix
 * (`viewMatrix`) turns the drawing. A turn in the plan changes `/Rotate` of the written page and nothing in its
 * content, so every point stays where it is and lies on the same drawn element after the turn; renumbering only
 * changes page numbers (`page-plan.test.ts` and pdf-aendern's round trip prove it on the written PDF).
 *
 * **Renumbering** (`planMarkings`): every item with a page — markings, calibrations, regions, comments,
 * comparisons, page names (PW11) — moves to the position its page has in the plan (the first, when a page stands there twice); items
 * of pages left out are not carried and are counted, a comparison so left out is named. The markings of another
 * open document come along with its pages when they are open in the tool (the caller hands its state in).
 */

/** A page's turn, clockwise, added to its own `/Rotate`. */
export type PageTurn = 0 | 90 | 180 | 270;

export interface PlannedPage {
  /** The open document the page comes from (the session's id). */
  doc: string;
  /** Its page there, 1-based. */
  page: number;
  /** The turn the planner gave it, clockwise. */
  turn: PageTurn;
  /**
   * The page's name, written into the new PDF as its bookmark and page label. Missing = none. The names of „Seiten
   * benennen“ (PW11) are not kept here but beside the pages, by the page of their own document
   * (`MarkingState.pageNames`), so they follow their page through every operation; `namedPlan` (`page-names.ts`)
   * fills this field from them when a PDF is written.
   */
  name?: string;
}

/** The pages of the new PDF in their order. */
export type PagePlan = readonly PlannedPage[];

/** The document's own pages as they are: the plan before any change. */
export const identityPlan = (doc: string, pages: number): PagePlan => Array.from({ length: Math.max(0, pages) }, (_, i) => ({ doc, page: i + 1, turn: 0 as PageTurn }));

/** The plan of a marking state, or the document's own pages when it has none. */
export const planOf = (s: MarkingState, doc: string, pages: number): PagePlan => s.pagePlan ?? identityPlan(doc, pages);

/** Whether the plan is the document's own pages, unchanged. */
export function isIdentityPlan(plan: PagePlan, doc: string, pages: number): boolean {
  return plan.length === pages && plan.every((p, i) => p.doc === doc && p.page === i + 1 && p.turn === 0 && p.name === undefined);
}

/** The state with `plan` as its working copy; the document's own pages unchanged leave no plan behind. */
export function withPagePlan(s: MarkingState, plan: PagePlan, doc: string, pages: number): MarkingState {
  if (isIdentityPlan(plan, doc, pages)) {
    if (s.pagePlan === undefined) return s;
    const { pagePlan: _, ...without } = s;
    return without;
  }
  return { ...s, pagePlan: plan };
}

const turnBy = (t: PageTurn, by: number): PageTurn => ((((t + by) % 360) + 360) % 360) as PageTurn;

/** The positions (0-based) of the plan that exist, without repeats, in ascending order. */
export function cleanPositions(plan: PagePlan, positions: readonly number[]): number[] {
  return [...new Set(positions)].filter((i) => Number.isInteger(i) && i >= 0 && i < plan.length).sort((a, b) => a - b);
}

/** The pages at `positions` turned by `by` degrees (90 right, -90 left, 180). */
export function rotatePages(plan: PagePlan, positions: readonly number[], by: 90 | -90 | 180): PagePlan {
  const at = new Set(cleanPositions(plan, positions));
  return plan.map((p, i) => (at.has(i) ? { ...p, turn: turnBy(p.turn, by) } : p));
}

/** The plan without the pages at `positions`. */
export function deletePages(plan: PagePlan, positions: readonly number[]): PagePlan {
  const at = new Set(cleanPositions(plan, positions));
  return plan.filter((_, i) => !at.has(i));
}

/** The pages at `positions` alone, in the plan's order (Herausnehmen). */
export function extractPages(plan: PagePlan, positions: readonly number[]): PagePlan {
  return cleanPositions(plan, positions).map((i) => plan[i] as PlannedPage);
}

/**
 * The pages at `positions` moved together, in their order, to stand before the page now at `before` (0 …
 * length; `length`: at the end). The plan and where the moved pages stand now (for the selection).
 */
export function movePages(plan: PagePlan, positions: readonly number[], before: number): { plan: PagePlan; moved: number[] } {
  const at = cleanPositions(plan, positions);
  if (at.length === 0) return { plan, moved: [] };
  const target = Math.max(0, Math.min(plan.length, Math.round(before)));
  const chosen = new Set(at);
  const moving = at.map((i) => plan[i] as PlannedPage);
  const rest = plan.filter((_, i) => !chosen.has(i));
  // where `before` lands once the moving pages are out
  const insertAt = target - at.filter((i) => i < target).length;
  const next = [...rest.slice(0, insertAt), ...moving, ...rest.slice(insertAt)];
  const moved = moving.map((_, k) => insertAt + k);
  return { plan: next.every((p, i) => p === plan[i]) ? plan : next, moved };
}

/** The pages at `positions` one step earlier (`-1`) or later (`1`) as a block (Alt+arrow); at the edge nothing moves. */
export function nudgePages(plan: PagePlan, positions: readonly number[], by: -1 | 1): { plan: PagePlan; moved: number[] } {
  const at = cleanPositions(plan, positions);
  if (at.length === 0) return { plan, moved: [] };
  const first = at[0] as number;
  const last = at[at.length - 1] as number;
  if (by === -1 && first === 0) return { plan, moved: at };
  if (by === 1 && last === plan.length - 1) return { plan, moved: at };
  return movePages(plan, at, by === -1 ? first - 1 : last + 2);
}

/** `pages` inserted to stand before the page now at `before` (`length`: at the end). */
export function insertPages(plan: PagePlan, before: number, pages: PagePlan): PagePlan {
  const at = Math.max(0, Math.min(plan.length, Math.round(before)));
  return [...plan.slice(0, at), ...pages, ...plan.slice(at)];
}

/** Several plans one after the other (Zusammenführen). */
export const mergePlans = (plans: readonly PagePlan[]): PagePlan => plans.flat();

/** The plan cut before each of `cuts` (positions, 0-based); empty parts are left out. */
export function splitAt(plan: PagePlan, cuts: readonly number[]): PagePlan[] {
  const at = [...new Set(cuts.filter((c) => Number.isInteger(c) && c > 0 && c < plan.length))].sort((a, b) => a - b);
  const bounds = [0, ...at, plan.length];
  const parts: PagePlan[] = [];
  for (let k = 0; k + 1 < bounds.length; k += 1) parts.push(plan.slice(bounds[k], bounds[k + 1]));
  return parts.filter((p) => p.length > 0);
}

/** The plan in parts of `n` pages each (the last may be shorter); `n` below 1 gives the plan whole. */
export function splitEvery(plan: PagePlan, n: number): PagePlan[] {
  const size = Math.floor(n);
  if (!(size >= 1)) return plan.length > 0 ? [plan] : [];
  return splitAt(
    plan,
    Array.from({ length: Math.ceil(plan.length / size) }, (_, k) => k * size),
  );
}

/** The first position of page `page` of `doc` in the plan, or `-1`. */
export const positionOf = (plan: PagePlan, doc: string, page: number): number => plan.findIndex((p) => p.doc === doc && p.page === page);

/** What the working copy changed against the document's own pages, counted for the line under the pages. */
export interface PlanChanges {
  /** Pages standing turned. */
  turned: number;
  /** Own pages no longer in the plan. */
  deleted: number;
  /** Pages from other documents (or an own page a second time). */
  inserted: number;
  /** The own pages left stand in another order. */
  reordered: boolean;
}

export function planChanges(plan: PagePlan, doc: string, pages: number): PlanChanges {
  const seen = new Set<number>();
  const own: number[] = [];
  let inserted = 0;
  for (const p of plan) {
    if (p.doc === doc && !seen.has(p.page)) {
      seen.add(p.page);
      own.push(p.page);
    } else inserted += 1;
  }
  const reordered = own.some((p, i) => i > 0 && p < (own[i - 1] as number));
  return { turned: plan.filter((p) => p.turn !== 0).length, deleted: Math.max(0, pages - seen.size), inserted, reordered };
}

/* ---------- the markings follow their pages ---------- */

/** What stands on some pages of a document: the planner is told before the pages go. */
export interface OnPages {
  markups: number;
  calibrations: number;
  regions: number;
  comments: number;
  comparisons: number;
}

/** What `s` has on `pages`. */
export function itemsOnPages(s: MarkingState, pages: readonly number[]): OnPages {
  const on = new Set(pages);
  return {
    markups: s.markups.filter((m) => on.has(m.seite)).length,
    calibrations: [...s.calibrations.keys()].filter((p) => on.has(p)).length,
    regions: (s.regions ?? []).filter((r) => on.has(r.seite)).length,
    comments: s.comments.filter((c) => on.has(c.seite)).length,
    comparisons: (s.comparisons ?? []).filter((c) => on.has(c.seite)).length,
  };
}

/** The pages of `doc` the plan's pages at `positions` are, that no other position of the plan keeps. */
export function pagesLeaving(plan: PagePlan, positions: readonly number[], doc: string): number[] {
  const at = new Set(cleanPositions(plan, positions));
  const kept = new Set(plan.filter((p, i) => !at.has(i) && p.doc === doc).map((p) => p.page));
  return [...new Set(plan.filter((p, i) => at.has(i) && p.doc === doc && !kept.has(p.page)).map((p) => p.page))];
}

/** One open document whose pages may stand in a plan: its id, its file name and its markings now (or none). */
export interface PlanSource {
  id: string;
  name: string;
  state: MarkingState | null;
}

/** What renumbering left out: counted, and each comparison named. */
export interface LeftOut extends Omit<OnPages, 'comparisons'> {
  /** Each comparison left out, in words („Vergleich von Seite 3 mit „Grundriss.pdf“, Seite 2“). */
  comparisons: string[];
  /** Values of an own column whose id another document uses for a different column. */
  columnValues: number;
}

export interface PlanMarkings {
  state: MarkingState;
  leftOut: LeftOut;
  /** The documents whose markings were not open (only their pages came along), by name. */
  withoutMarkings: string[];
}

const NOTHING_LEFT_OUT = (): LeftOut => ({ markups: 0, calibrations: 0, regions: 0, comments: 0, comparisons: [], columnValues: 0 });

/** A free id: `id` itself, else with a running suffix. */
function freeId(id: string, used: Set<string>): string {
  let out = id;
  for (let k = 2; used.has(out); k += 1) out = `${id}-${k}`;
  used.add(out);
  return out;
}

const sameColumn = (a: MarkupColumn, b: MarkupColumn): boolean => a.name === b.name && a.art === b.art;

/** In words: a comparison left out with its page. */
export const comparisonWord = (c: PageComparison): string => `Vergleich von Seite ${c.seite} mit „${c.dokument}“, Seite ${c.andereSeite}`;

/**
 * The marking state of the new PDF written from `plan` under the name `newName`: every item of each source at the
 * new number of its page; what stands on pages the plan leaves out is not carried and is counted. Ids that two
 * documents share are made unique; comment numbers that two documents share are numbered on. A marking taken over
 * from an annotation of the source PDF loses that link (`ausPdf`: the annotation has another id in the new file);
 * the working copy itself (`pagePlan`) is not part of the result.
 */
export function planMarkings(plan: PagePlan, sources: readonly PlanSource[], newName: string): PlanMarkings {
  const leftOut = NOTHING_LEFT_OUT();
  const where = new Map<string, number>();
  plan.forEach((p, i) => {
    const key = `${p.doc}\u0000${p.page}`;
    if (!where.has(key)) where.set(key, i + 1);
  });
  const newPage = (doc: string, page: number): number | null => where.get(`${doc}\u0000${page}`) ?? null;
  const inPlan = new Set(plan.map((p) => p.doc));
  const markups: Markup[] = [];
  const calibrations = new Map<number, Calibration>();
  const regions: Region[] = [];
  const comments: TextComment[] = [];
  const comparisons: PageComparison[] = [];
  const columns: MarkupColumn[] = [];
  const pageNames: PageName[] = [];
  let nameFields: NameFields | undefined;
  const recognised: RecognisedPage[] = [];
  const used = { markup: new Set<string>(), region: new Set<string>(), comment: new Set<string>(), comparison: new Set<string>() };
  const numbers = new Set<number>();
  const withoutMarkings: string[] = [];
  let nextNumber = 1;
  // the documents in the order their first page stands in the plan
  const order = [...inPlan].map((id) => sources.find((s) => s.id === id)).filter((s): s is PlanSource => s !== undefined);
  for (const src of order) {
    const s = src.state;
    if (!s) {
      withoutMarkings.push(src.name);
      continue;
    }
    // columns: one list; an id another document took for a different column loses this document's values
    const foreignColumn = new Set<string>();
    for (const c of s.columns ?? []) {
      const there = columns.find((x) => x.id === c.id);
      if (!there) columns.push(c);
      else if (!sameColumn(there, c)) foreignColumn.add(c.id);
    }
    for (const m of s.markups) {
      const p = newPage(src.id, m.seite);
      if (p === null) {
        leftOut.markups += 1;
        continue;
      }
      let werte = m.werte;
      if (werte && foreignColumn.size > 0) {
        const kept = Object.entries(werte).filter(([k]) => !foreignColumn.has(k));
        leftOut.columnValues += Object.keys(werte).length - kept.length;
        werte = Object.fromEntries(kept);
      }
      const { ausPdf: _, werte: __, ...rest } = m;
      markups.push({ ...rest, ...(werte && Object.keys(werte).length > 0 ? { werte } : {}), id: freeId(m.id, used.markup), seite: p });
    }
    for (const [page, cal] of s.calibrations) {
      const p = newPage(src.id, page);
      if (p === null) leftOut.calibrations += 1;
      else if (!calibrations.has(p)) calibrations.set(p, { ...cal, seite: p });
    }
    for (const r of s.regions ?? []) {
      const p = newPage(src.id, r.seite);
      if (p === null) leftOut.regions += 1;
      else regions.push({ ...r, id: freeId(r.id, used.region), seite: p });
    }
    const mine = s.comments.filter((c) => newPage(src.id, c.seite) !== null);
    leftOut.comments += s.comments.length - mine.length;
    for (const c of [...mine].sort((a, b) => a.nummer - b.nummer)) {
      const nummer = numbers.has(c.nummer) ? nextNumber : c.nummer;
      numbers.add(nummer);
      nextNumber = Math.max(nextNumber, nummer + 1);
      while (numbers.has(nextNumber)) nextNumber += 1;
      const { ausPdf: _, ...rest } = c;
      comments.push({ ...rest, id: freeId(c.id, used.comment), nummer, seite: newPage(src.id, c.seite) as number });
    }
    for (const c of s.comparisons ?? []) {
      const p = newPage(src.id, c.seite);
      if (p === null) {
        leftOut.comparisons.push(`${comparisonWord(c)} (${src.name})`);
        continue;
      }
      // a comparison with a page of its own document follows that page into the new PDF when it is there
      const own = c.dokument === src.name ? newPage(src.id, c.andereSeite) : null;
      const moved = own !== null ? { dokument: newName, andereSeite: own } : {};
      if (comparisons.some((x) => x.seite === p)) continue;
      comparisons.push({ ...c, ...moved, id: freeId(c.id, used.comparison), seite: p });
    }
    // the page names go to their pages' new numbers (a page twice in the plan: its first place); the fields of the first
    // document that has some come along, named by the new number of the page they were drawn on (or its first page)
    for (const n of s.pageNames ?? []) {
      const p = newPage(src.id, n.seite);
      if (p !== null && !pageNames.some((x) => x.seite === p)) pageNames.push({ ...n, seite: p });
    }
    if (!nameFields && s.nameFields) {
      const first = plan.findIndex((p) => p.doc === src.id);
      nameFields = { ...s.nameFields, seite: newPage(src.id, s.nameFields.seite) ?? first + 1 };
    }
    // the recognised text (PW15) follows its page as the names do; its boxes are page units, which a turn leaves as they are
    for (const r of s.recognised ?? []) {
      const p = newPage(src.id, r.seite);
      if (p !== null && !recognised.some((x) => x.seite === p)) recognised.push({ ...r, seite: p });
    }
  }
  comments.sort((a, b) => a.nummer - b.nummer);
  const state: MarkingState = {
    markups,
    calibrations,
    comments,
    ...(columns.length > 0 ? { columns } : {}),
    ...(regions.length > 0 ? { regions } : {}),
    ...(comparisons.length > 0 ? { comparisons: comparisons.sort((a, b) => a.seite - b.seite) } : {}),
    ...(pageNames.length > 0 ? { pageNames: pageNames.sort((a, b) => a.seite - b.seite) } : {}),
    ...(nameFields ? { nameFields } : {}),
    ...(recognised.length > 0 ? { recognised: recognised.sort((a, b) => a.seite - b.seite) } : {}),
  };
  return { state, leftOut, withoutMarkings };
}

/** Whether anything was left out. */
export const leftOutAny = (l: LeftOut): boolean => l.markups + l.calibrations + l.regions + l.comments + l.comparisons.length + l.columnValues > 0;

/* ---------- names of the files written ---------- */

/** A file name's part made safe: no path signs or control characters, spaces kept, at most 60 characters. */
export function safeFilePart(s: string): string {
  const clean = [...s]
    .map((c) => (c.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(c) ? ' ' : c))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');
  return clean.slice(0, 60).trim();
}

const base = (pdfName: string): string => pdfName.replace(/\.pdf$/i, '');

/** „Grundriss EG_bearbeitet.pdf“: the proposed name of the working copy written. */
export const editedPdfName = (pdfName: string): string => `${base(pdfName)}_bearbeitet.pdf`;

/** „Grundriss EG_Seiten_2-4.pdf“, „…_Seiten_1,3,5.pdf“: the pages taken out (their numbers in the working copy). */
export function extractedPdfName(pdfName: string, positions: readonly number[]): string {
  const at = [...new Set(positions)].sort((a, b) => a - b).map((i) => i + 1);
  const consecutive = at.every((p, i) => i === 0 || p === (at[i - 1] as number) + 1);
  const pages = at.length === 1 ? `Seite_${at[0]}` : consecutive ? `Seiten_${at[0]}-${at[at.length - 1]}` : `Seiten_${at.join(',')}`;
  return `${base(pdfName)}_${pages}.pdf`;
}

/** „Grundriss EG_Teil_2.pdf“, or with a bookmark's title „Grundriss EG_2_Ansichten.pdf“. */
export function partPdfName(pdfName: string, n: number, title?: string): string {
  const t = title ? safeFilePart(title) : '';
  return t ? `${base(pdfName)}_${n}_${t}.pdf` : `${base(pdfName)}_Teil_${n}.pdf`;
}
