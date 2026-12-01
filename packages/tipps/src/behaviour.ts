import { popupDomId, tipDomId } from './anchors.js';
import { fitsLayout, TIPS, tipsAt } from './catalogue.js';
import type { Layout, Tip } from './types.js';

/**
 * The behaviour model (0044 §3). Pure: the apps pass in what the small store
 * in app-state remembers (`useTipps`) and get back at most one tip.
 *
 * Rules:
 * - A hover tip shows on hover **and** on keyboard focus of its element, and
 *   Esc hides it. It is text next to the element, never a layer that catches
 *   clicks.
 * - A first-visit popup shows once per view, the first time the view is
 *   entered, one at a time, never while an action runs. It is non-modal
 *   (`role="dialog"`, `aria-modal="false"`): focus stays where it was, input
 *   keeps working, Esc or × closes it. Closing — or leaving the view — marks
 *   the view as seen.
 * - „Alle aus“ silences both kinds; per module switches silence that
 *   module's tips; „alle Tipps wieder zeigen“ resets seen views and switches.
 *   The Hilfe page stays reachable in every case.
 */

/** What the store remembers, structurally (app-state does not import this package). */
export interface TipSwitches {
  /** All tips off. */
  off: boolean;
  /** Module keys whose tips are off. */
  modulesOff: readonly string[];
}

export const TIPS_ON: TipSwitches = { off: false, modulesOff: [] };

function switchesFrom(value: boolean | TipSwitches | undefined): TipSwitches {
  if (value === undefined) return TIPS_ON;
  if (typeof value === 'boolean') return { off: value, modulesOff: [] };
  return value;
}

/** False when the switches silence this tip. */
export function tipAllowed(tip: Tip, switches: boolean | TipSwitches | undefined): boolean {
  const s = switchesFrom(switches);
  return !s.off && !s.modulesOff.includes(tip.module);
}

/**
 * The hover tip for an anchor in a layout, or null (none, popup-only, or
 * switched off). The apps render `kurz` and point `aria-describedby` at
 * `tipDomId(anker)`.
 */
export function tipFor(
  anchor: string,
  layout: Layout,
  switches?: boolean | TipSwitches,
): Tip | null {
  for (const t of tipsAt(anchor)) {
    if (t.kind === 'erstbesuch') continue;
    if (!fitsLayout(t, layout)) continue;
    if (!tipAllowed(t, switches)) return null;
    return t;
  }
  return null;
}

export interface FirstVisitOptions {
  /** Default: tips of either layout. */
  layout?: Layout;
  /** True while an action runs (import, workflow run, export, a drag): no popup then. */
  running?: boolean;
  /** The anchor of a popup already open; then no second one. */
  open?: string | null;
}

/**
 * The popup for the first visit of a view, or null.
 *
 * `ansicht` is the view's anchor (`ansicht:matrix`, `spur:mengen`,
 * `block:flaechengewerke`, `werkzeug:termine`, `ki:chat`); `gesehen` the views
 * already visited; `aus` the switches (or simply `true` for all off).
 */
export function firstVisitTip(
  view: string,
  seen: readonly string[],
  aus: boolean | TipSwitches,
  options: FirstVisitOptions = {},
): Tip | null {
  if (options.running) return null;
  if (options.open && options.open !== view) return null;
  if (seen.includes(view)) return null;
  for (const t of tipsAt(view)) {
    if (t.kind === 'hover') continue;
    if (!fitsLayout(t, options.layout)) continue;
    return tipAllowed(t, aus) ? t : null;
  }
  return null;
}

/** Views that have a first-visit popup (for the Hilfe page and for tests). */
export function firstVisitViews(layout?: Layout): string[] {
  return [
    ...new Set(
      TIPS.filter((t) => t.kind !== 'hover' && fitsLayout(t, layout)).map((t) => t.target),
    ),
  ];
}

/** Everything the apps put on the element and the bubble/popup for accessibility. */
export function tipAria(anchor: string): {
  /** On the element: `aria-describedby`. */
  describedBy: string;
  /** On the bubble: `id`, with `role="tooltip"`. */
  tooltipId: string;
  /** On the popup: `id`, with `role="dialog"`, `aria-modal="false"`. */
  popupId: string;
  /** On the popup heading: `id`; the popup gets `aria-labelledby` with it. */
  popupTitleId: string;
} {
  const id = tipDomId(anchor);
  const popup = popupDomId(anchor);
  return { describedBy: id, tooltipId: id, popupId: popup, popupTitleId: `${popup}-titel` };
}

/**
 * Timing. With `prefers-reduced-motion: reduce` the bubble and popup appear
 * and disappear without a fade or slide; the hover delay stays, because it is
 * not motion — it keeps a bubble from flashing up while the pointer crosses.
 */
export function tipTimings(reducedMotion: boolean): {
  delayMs: number;
  showMs: number;
  hideMs: number;
} {
  return reducedMotion
    ? { delayMs: 500, showMs: 0, hideMs: 0 }
    : { delayMs: 500, showMs: 120, hideMs: 80 };
}
