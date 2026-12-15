/**
 * Tips („Tipps“): short help in a floating box while the person is in a mode, a tool or a view. The model is pure
 * (no React, no DOM) and knows no app: a host hands in its tips (data with ids and context keys) and the context it
 * is in now, ordered from the most to the least specific; the model says which one tip to show.
 *
 * - First open: tips are on and nothing is seen.
 * - „Verstanden“ marks one tip seen: it is not shown again (`markSeen`).
 * - The switch turns all tips off; turned on again, every tip is shown again (`switchTips` clears `seen`).
 *
 * The state is kept as text in the browser (`readTipState`, `writeTipState`): one state per browser for every
 * app that shows tips. Tips are told apart by their ids only, so the PDF tool's tips and, later, LV-Studio's
 * share one switch and one list of seen tips; ids therefore carry their app's prefix (`pdf.…`).
 *
 * It lives in `controls/` and not in a package: it is screen behaviour of a shared part (which help box to show),
 * not engine behaviour, and `controls/` imports none of the other folders, so any layout and tool can use it.
 */

/** One tip. `when` is a context key the host sets (`werkzeug:abzug`, `modus:messen`, `ansicht:summen`, `leer`). */
export interface Tip {
  /** Unique over every app that shows tips (one state per browser): `pdf.werkzeug.abzug`. */
  id: string;
  when: string;
  /** The element the box points at: the one with `data-tip-anchor="<anchor>"`; without it (or not found) a corner. */
  anchor?: string;
  /** Which side of the anchor the box prefers (`unten` by default; `rechts` beside a vertical strip). */
  side?: TipSide;
  title: string;
  text: string;
}

/** The side of the anchor a box prefers. */
export type TipSide = 'unten' | 'rechts';

/** Where a box stands: beside its anchor (which side), or in the corner without one. */
export type TipPlacement = 'unten' | 'oben' | 'rechts' | 'links' | 'ecke';

export interface TipState {
  on: boolean;
  /** The ids of the tips marked „Verstanden“. */
  seen: readonly string[];
}

/** The first open: tips on, none seen. */
export const FIRST_TIP_STATE: TipState = { on: true, seen: [] };

/**
 * The one tip to show now: the first unseen tip whose `when` is the most specific key of `context` that has one
 * (within one key, the order of `tips`); `null` when tips are off or every tip of the context is seen.
 */
export function tipFor(tips: readonly Tip[], context: readonly string[], state: TipState): Tip | null {
  if (!state.on) return null;
  const seen = new Set(state.seen);
  for (const key of context) {
    const tip = tips.find((t) => t.when === key && !seen.has(t.id));
    if (tip) return tip;
  }
  return null;
}

/** „Verstanden“: the tip is not shown again. An id already seen gives the same state back. */
export function markSeen(state: TipState, id: string): TipState {
  return state.seen.includes(id) ? state : { ...state, seen: [...state.seen, id] };
}

/** Tips off (none shown) or on again (every tip shown again: `seen` is cleared). An unchanged switch gives the same state back. */
export function switchTips(state: TipState, on: boolean): TipState {
  if (state.on === on) return state;
  return on ? { on: true, seen: [] } : { on: false, seen: state.seen };
}

/* ---------- kept in the browser ---------- */

/** The format's name and version in the kept text. */
export const TIP_FORMAT = 'lvs-tipps';
export const TIP_FORMAT_VERSION = 1;

/** The state as text to keep. */
export function writeTipState(state: TipState): string {
  return JSON.stringify({ format: TIP_FORMAT, version: TIP_FORMAT_VERSION, on: state.on, seen: [...state.seen] });
}

/**
 * The kept text read strictly: anything but this format in version 1 with a boolean `on` and a list of strings
 * `seen` gives the first-open state (never throws). A missing text (`null`) is the first open too.
 */
export function readTipState(raw: string | null): TipState {
  if (raw === null) return FIRST_TIP_STATE;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return FIRST_TIP_STATE;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return FIRST_TIP_STATE;
  const v = value as Record<string, unknown>;
  if (v.format !== TIP_FORMAT || v.version !== TIP_FORMAT_VERSION || typeof v.on !== 'boolean') return FIRST_TIP_STATE;
  if (!Array.isArray(v.seen) || !v.seen.every((id) => typeof id === 'string')) return FIRST_TIP_STATE;
  return { on: v.on, seen: [...new Set(v.seen as string[])] };
}

/** Where the state's text is kept (the browser's `localStorage` in `tips.tsx`; a test hands in its own). */
export interface TipStorage {
  read(): string | null;
  write(raw: string): void;
}

/* ---------- where the box stands ---------- */

/** A rectangle in viewport pixels (as `getBoundingClientRect` gives it). */
export interface TipRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface TipSize {
  width: number;
  height: number;
}

/** The box's place: its top left corner in viewport pixels, and which side it took. */
export interface TipPlace {
  left: number;
  top: number;
  placement: TipPlacement;
}

/** The space between the anchor and the box, and between the box and the viewport's edge. */
export const TIP_GAP = 8;
export const TIP_MARGIN = 8;

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

/**
 * Where the box stands. Beside the anchor on its preferred side (`unten`: below, then above; `rechts`: right, then
 * left), then on the two other sides; on a side the box is moved along the anchor to stay inside the viewport. A
 * side fits only when the whole box stays `TIP_MARGIN` inside the viewport. Without an anchor, or when no side
 * fits, the box stands in the bottom right corner of `corner` (its container; the viewport without one), never
 * outside the viewport's top left.
 */
export function placeTip(anchor: TipRect | null, box: TipSize, viewport: TipSize, side: TipSide = 'unten', corner?: TipRect): TipPlace {
  const g = TIP_GAP;
  const m = TIP_MARGIN;
  if (anchor) {
    const right = anchor.left + anchor.width;
    const bottom = anchor.top + anchor.height;
    const alongX = clamp(anchor.left, m, viewport.width - box.width - m);
    const alongY = clamp(anchor.top, m, viewport.height - box.height - m);
    const fitsX = box.width <= viewport.width - 2 * m;
    const fitsY = box.height <= viewport.height - 2 * m;
    const tries: Record<Exclude<TipPlacement, 'ecke'>, () => TipPlace | null> = {
      unten: () => (fitsX && bottom + g + box.height <= viewport.height - m ? { left: alongX, top: bottom + g, placement: 'unten' } : null),
      oben: () => (fitsX && anchor.top - g - box.height >= m ? { left: alongX, top: anchor.top - g - box.height, placement: 'oben' } : null),
      rechts: () => (fitsY && right + g + box.width <= viewport.width - m ? { left: right + g, top: alongY, placement: 'rechts' } : null),
      links: () => (fitsY && anchor.left - g - box.width >= m ? { left: anchor.left - g - box.width, top: alongY, placement: 'links' } : null),
    };
    const order = side === 'rechts' ? (['rechts', 'links', 'unten', 'oben'] as const) : (['unten', 'oben', 'rechts', 'links'] as const);
    for (const p of order) {
      const place = tries[p]();
      if (place) return place;
    }
  }
  const c = corner ?? { left: 0, top: 0, width: viewport.width, height: viewport.height };
  const cornerRight = Math.min(c.left + c.width, viewport.width);
  const cornerBottom = Math.min(c.top + c.height, viewport.height);
  return { left: Math.max(m, cornerRight - box.width - m), top: Math.max(m, cornerBottom - box.height - m), placement: 'ecke' };
}
