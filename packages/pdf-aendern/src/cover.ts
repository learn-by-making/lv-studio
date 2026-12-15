/**
 * The rule every page written as a picture keeps (Schwärzen, PW12): **a redacted text found on it by any source is
 * covered** — by a bar whose rectangle is known to cover the place, by the page being blackened as a whole, or, where
 * the text has no place the tool can show, by the planner's own areas on that page together with her word that she
 * looked at the result picture of that page. `@lv-studio/plaene` builds the plan of the pages so that this holds
 * (`redactionPlan`, the same lines as `uncoveredHits` there, proven equal by its test); the writer asks it again before
 * it writes anything and refuses otherwise (`writeRedacted`).
 *
 * A hit's `how`:
 * - `text`: in a run of the page's text, `place` its box: covered when the bars together cover the box — and, because a
 *   font can paint beside the box it reports (a thick stroke, an italic overhang, wrong widths, a Type 3 glyph drawn
 *   away from its origin), only on a page whose pixel proof says every pixel of that text lies under a bar
 *   (`pixelProof`, `unprovenPages`);
 * - `anmerkung`: in an annotation: covered, because a picture is drawn without the page's annotations and they go;
 * - `daten`: in what the page carries but does not draw (a string or name of its dictionaries, a font file, metadata):
 *   covered, because it goes with the page;
 * - `ohne-ort`: drawn where the tool cannot show it (a tiling pattern, a Type 3 glyph, a soft mask, drawn text without
 *   a text run, a content read differently than the text runs, a place that cannot be read): it may be visible.
 * Pure.
 */

/** A rectangle in page units (y up). */
export interface PlanRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface PlannedHit {
  /** The redacted text; empty for a place that cannot be read. */
  text: string;
  how: 'text' | 'anmerkung' | 'daten' | 'ohne-ort';
  /** For `text`: the box of the run(s) it stands in. */
  place?: PlanRect | null;
}

/** One page written as a picture, as planned. */
export interface PlannedPage {
  page: number;
  /** Blackened as a whole: the picture is one black area, nothing of the page is drawn. */
  whole: boolean;
  /** The bars burnt into the picture (page units, already grown by their pad). */
  bars: readonly PlanRect[];
  hits: readonly PlannedHit[];
  /** The planner's own areas on this page. */
  own: readonly PlanRect[];
  /** The planner said she looked at the result picture of this page (with her areas instead of blackening it whole). */
  looked: boolean;
  /**
   * The view proved on two drawings of the page — as it is, and with the hits' text operators hidden — that every pixel
   * of that text lies under a burnt bar (`@lv-studio/plaene`'s `proveCover`). A picture page with a text hit must carry
   * it (`unprovenPages`): a bar laid over a run's reported box does not by itself cover what the font paints.
   */
  pixelProof?: boolean;
}

export interface UncoveredHit {
  page: number;
  text: string;
  /** `ohne-ort`: a hit without a place, on a page neither whole nor looked at; `ohne-balken`: a run no bar covers. */
  why: 'ohne-ort' | 'ohne-balken';
}

/** Whether `r` lies wholly within the union of `bars` (bars may overlap and meet). */
export function rectCovered(r: PlanRect, bars: readonly PlanRect[]): boolean {
  const x0 = Math.min(r.x0, r.x1);
  const x1 = Math.max(r.x0, r.x1);
  const y0 = Math.min(r.y0, r.y1);
  const y1 = Math.max(r.y0, r.y1);
  if (![x0, x1, y0, y1].every(Number.isFinite)) return false;
  const near = bars.filter((b) => b.x0 < x1 && b.x1 > x0 && b.y0 < y1 && b.y1 > y0);
  if (near.length === 0) return false;
  // the rectangle cut at every edge of a bar: each cell must lie inside some bar
  const xs = [...new Set([x0, x1, ...near.flatMap((b) => [b.x0, b.x1]).filter((x) => x > x0 && x < x1)])].sort((a, b) => a - b);
  const ys = [...new Set([y0, y1, ...near.flatMap((b) => [b.y0, b.y1]).filter((y) => y > y0 && y < y1)])].sort((a, b) => a - b);
  for (let i = 0; i + 1 < xs.length; i += 1)
    for (let j = 0; j + 1 < ys.length; j += 1) {
      const cx = ((xs[i] as number) + (xs[i + 1] as number)) / 2;
      const cy = ((ys[j] as number) + (ys[j + 1] as number)) / 2;
      if (!near.some((b) => cx >= b.x0 && cx <= b.x1 && cy >= b.y0 && cy <= b.y1)) return false;
    }
  return true;
}

/**
 * The pages of `plan` written as pictures that have a text hit but no pixel proof (`PlannedPage.pixelProof`): not
 * blackened as a whole, and not the planner's own areas she looked at. Empty: the plan may be written.
 */
export function unprovenPages(plan: readonly PlannedPage[]): number[] {
  return plan.filter((p) => !p.whole && p.hits.some((h) => h.how === 'text') && p.pixelProof !== true && !(p.looked && p.own.length > 0)).map((p) => p.page);
}

/** The hits of `plan` that nothing covers (see the file's comment); empty: the plan may be written. */
export function uncoveredHits(plan: readonly PlannedPage[]): UncoveredHit[] {
  const out: UncoveredHit[] = [];
  for (const p of plan) {
    if (p.whole) continue;
    for (const h of p.hits) {
      if (h.how === 'anmerkung' || h.how === 'daten') continue;
      if (h.how === 'text' && h.place && rectCovered(h.place, p.bars)) continue;
      if (h.how === 'ohne-ort' && p.looked && p.own.length > 0) continue;
      out.push({ page: p.page, text: h.text, why: h.how === 'text' ? 'ohne-balken' : 'ohne-ort' });
    }
  }
  return out;
}
