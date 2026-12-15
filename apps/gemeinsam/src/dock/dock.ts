/**
 * The arrangement of the windows around the middle (the frame): four zones — left,
 * right, top (for the window „Workflow“), bottom — each with its size and its windows,
 * which share the zone by their shares; every window is docked in a zone, floats at its own
 * rectangle, or is closed; one of them may be large (it fills the middle; never remembered).
 *
 * Each window says where it may stand (`DockWindowSpec.places`): the title line offers only
 * those places, a carried window lands only there, and a stored place it may not have is repaired to
 * its start. Without a list a window has the default places: left, bottom, right, float.
 *
 * The side goes before the middle (14 Dec 2026): a side zone (left, right) that holds a window runs the whole height
 * of the work area; the top and the bottom zone belong to the middle and are only as wide as it, between the open
 * sides (the layout's grid). So a side's width and a row zone's height never limit each other: `zoneMax` of a side
 * asks only the other side and the middle's width, of a row zone only the other row zone and the middle's height.
 *
 * Opening a window never replaces another (14 Dec 2026): it joins its zone below (or after) the windows
 * there, and they share the zone evenly; what the planner no longer wants, she closes. There is no lock (a
 * stored `locked` is read and dropped). The middle itself may fill the work area (`dockLayout`'s `full`, not
 * remembered).
 * A window in a side column folds to its head and opens again (`toggleFold`, `isFolded`), remembered.
 *
 * Pure: no DOM, no React, no storage. The frame (`dock-frame.tsx`) draws what this says and calls
 * the actions; it hands in the size of the browser window (`DockView`). Reading a stored arrangement
 * repairs what no longer fits — a zone too wide for the screen, a window off the screen, a window the
 * frame no longer has — and names every repair (`DockRepair`); nothing is thrown away silently.
 */

export type DockZone = 'left' | 'right' | 'top' | 'bottom';
export const DOCK_ZONES: readonly DockZone[] = ['left', 'right', 'top', 'bottom'];

/** The places a window may have besides closed: a zone or floating. */
export type DockSpot = DockZone | 'float';

/** The places of a window that names none: left, bottom, right, float — not top. */
export const DOCK_DEFAULT_PLACES: readonly DockSpot[] = ['left', 'bottom', 'right', 'float'];

/** Where a window is: in a zone, floating, or closed. */
export type DockPlace = DockZone | 'float' | 'closed';

export interface DockRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The browser window, and how much of it lies above the work area (top bar and tabs). */
export interface DockView {
  vw: number;
  vh: number;
  top: number;
}

export interface DockWindowState {
  place: DockPlace;
  /** Its part of the zone against the other windows there (any positive number; only ratios count). */
  share: number;
  /** Where it floats; kept while docked, so floating again brings it back there. */
  rect: DockRect;
  /** Where it opens again after being closed. */
  back: DockSpot;
  /**
   * Folded to its head in a side column (the arrow in its head, `toggleFold`): the other windows of
   * the zone take the room. Remembered; it counts only while the window stands at the left or right.
   */
  folded?: boolean;
  /**
   * It was large when it was closed, so opening it again makes it large again (`openWindow`); remembered.
   * Only a window that may be large (`canBeLarge`). A window that starts closed with `startLarge` has it.
   */
  backLarge?: boolean;
}

export interface DockZoneState {
  /** Width (left, right) or height (top, bottom) in pixels. */
  size: number;
  /** The windows docked here, in their order (top to bottom, left to right). */
  windows: string[];
}

export interface DockArrangement {
  zones: Record<DockZone, DockZoneState>;
  windows: Record<string, DockWindowState>;
  /** The window that fills the middle; not remembered. */
  large: string | null;
}

export interface DockWindowSpec {
  id: string;
  /** Where it stands in a fresh arrangement. */
  start: DockPlace;
  /** Where a window that starts closed opens first (default: floating). */
  back?: DockSpot;
  /** It may be made large (Fahrplan and Baukasten). */
  canBeLarge?: boolean;
  /** Starting closed, it opens large the first time (the Baukasten fills the middle); afterwards as it was closed (`backLarge`). */
  startLarge?: boolean;
  /**
   * Its head has no ⧉ (a browser window of its own): Fahrplan and Baukasten (NF2, 14 Dec 2026). Its places, Vollbild and
   * ✕ stay; it is also carried by its head and made large by a double-click on it.
   */
  noPopOut?: boolean;
  /** Where it may stand; `start` and `back` are among them. Default `DOCK_DEFAULT_PLACES`. */
  places?: readonly DockSpot[];
  /**
   * At half width it stays in its side zone as a narrow column (`DOCK_NARROW_COLUMN`) instead of lying
   * over the middle as a panel („Workflow“, the way through the work, stays usable).
   */
  narrowColumn?: boolean;
  /**
   * Alone in the top or the bottom zone, the zone's height follows the window's content („Workflow“
   * in two rows): the frame measures the content, fits the zone to it on docking, makes it higher when
   * the content grows and lets a drag make it higher, never lower than the content (`fitRowZone`). Such
   * a zone may be as low as `DOCK_MIN.top`, also at the bottom.
   */
  fitsRow?: boolean;
  /**
   * Windows that belong together in one zone (Eigenschaften and Gliederung). Since no window replaces another
   * (14 Dec 2026) every window stacks; the field stays for the tools that name it.
   */
  stacksWith?: readonly string[];
}

export interface DockConfig {
  windows: readonly DockWindowSpec[];
  /** Windows the frame had and gave up: a stored place of theirs is dropped without a word. */
  retired?: readonly string[];
  /** The start size of a zone where the layout's own differs from `DOCK_SIZE` (a tool's narrow page list). */
  sizes?: Partial<Record<DockZone, number>>;
}

/** A zone's start size in this arrangement: the layout's own, else `DOCK_SIZE`. */
export const startSize = (zone: DockZone, config?: DockConfig): number => config?.sizes?.[zone] ?? DOCK_SIZE[zone];

/** The smallest sizes: a zone, a window inside a zone, the middle, a floating window. */
export const DOCK_MIN = { side: 200, top: 64, bottom: 140, window: 120, middleW: 360, middleH: 200, floatW: 320, floatH: 200 } as const;

/** The size a zone starts with, and comes back to on a double-click on its border. */
export const DOCK_SIZE: Readonly<Record<DockZone, number>> = { left: 320, right: 380, top: 84, bottom: 300 };

/** Below this width the side windows lie over the middle as panels (half a screen). */
export const DOCK_NARROW_BELOW = 1100;

/** At half width, the width of a side zone that holds a narrow column (`DockWindowSpec.narrowColumn`). */
export const DOCK_NARROW_COLUMN = 180;

/** The places window `id` may have in `config` (an unknown window: none). */
export function placesOf(config: DockConfig, id: string): readonly DockSpot[] {
  const spec = config.windows.find((s) => s.id === id);
  return spec ? (spec.places ?? DOCK_DEFAULT_PLACES) : [];
}

/** Whether window `id` may stand at `to` (closed is always allowed). */
export function mayStand(config: DockConfig, id: string, to: DockPlace): boolean {
  return to === 'closed' || placesOf(config, id).includes(to);
}

/** How close to an edge of the work area a carried window lands in that edge's zone. */
export const DOCK_EDGE = 64;

/** What reading a stored arrangement had to change, so the frame can say it. */
export type DockRepair =
  | { kind: 'unreadable' }
  | { kind: 'unknown-window'; window: string }
  | { kind: 'missing-window'; window: string }
  | { kind: 'zone-size'; zone: DockZone; from: number; to: number }
  | { kind: 'float-rect'; window: string }
  | { kind: 'zone-list'; zone: DockZone }
  /** A window stored at a place it may no longer have: back at its start. */
  | { kind: 'place-not-allowed'; window: string };

const isZone = (x: unknown): x is DockZone => x === 'left' || x === 'right' || x === 'top' || x === 'bottom';
const isPlace = (x: unknown): x is DockPlace => isZone(x) || x === 'float' || x === 'closed';
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/* ---------- sizes ---------- */

/** A zone that lies across the work area (top, bottom): its size is a height. */
export const isRowZone = (zone: DockZone): boolean => zone === 'top' || zone === 'bottom';

/** The window whose content `zone` follows (`DockWindowSpec.fitsRow`): alone in a top or bottom zone; else null. */
export function rowFitOf(a: DockArrangement, zone: DockZone, config?: DockConfig): string | null {
  if (!config || !isRowZone(zone)) return null;
  const ids = a.zones[zone].windows;
  const id = ids.length === 1 ? ids[0] : undefined;
  return id !== undefined && config.windows.find((s) => s.id === id)?.fitsRow ? id : null;
}

/** The smallest size of `zone`; a row zone that follows its window's content (`rowFitOf`) may be as low as `DOCK_MIN.top`. */
export function zoneMin(zone: DockZone, a?: DockArrangement, config?: DockConfig): number {
  if (a && rowFitOf(a, zone, config)) return DOCK_MIN.top;
  return zone === 'bottom' ? DOCK_MIN.bottom : zone === 'top' ? DOCK_MIN.top : DOCK_MIN.side;
}

/** Whether a zone takes room: it holds a window (a large one counts, it comes back). */
const shown = (a: DockArrangement, zone: DockZone) => a.zones[zone].windows.length > 0;

/** The largest size `zone` may have now: the middle keeps its smallest size beside the other zone. */
export function zoneMax(a: DockArrangement, zone: DockZone, view: DockView): number {
  if (isRowZone(zone)) {
    const across: DockZone = zone === 'top' ? 'bottom' : 'top';
    const taken = shown(a, across) ? a.zones[across].size : 0;
    return Math.max(zoneMin(zone), view.vh - view.top - taken - DOCK_MIN.middleH);
  }
  const other: DockZone = zone === 'left' ? 'right' : 'left';
  const taken = shown(a, other) ? a.zones[other].size : 0;
  return Math.max(zoneMin(zone), view.vw - taken - DOCK_MIN.middleW);
}

/** A floating window's place, kept on the screen and below the top bar, at least its smallest size. */
export function fitRect(r: DockRect, view: DockView): DockRect {
  const w = clamp(r.w, DOCK_MIN.floatW, view.vw);
  const h = clamp(r.h, DOCK_MIN.floatH, Math.max(DOCK_MIN.floatH, view.vh - view.top));
  // At least 120 px of the title line stay on the screen, and never above the top bar.
  const x = clamp(r.x, Math.min(0, 120 - w), Math.max(0, view.vw - 120));
  const y = clamp(r.y, view.top, Math.max(view.top, view.vh - 40));
  return { x, y, w, h };
}

/** Where a window floats when nobody has placed it yet: in the middle, a little to the right. */
export function defaultRect(view: DockView): DockRect {
  const w = Math.min(640, Math.max(DOCK_MIN.floatW, Math.round(view.vw * 0.4)));
  const h = Math.min(520, Math.max(DOCK_MIN.floatH, Math.round((view.vh - view.top) * 0.6)));
  return fitRect({ x: Math.round((view.vw - w) / 2 + 40), y: view.top + 40, w, h }, view);
}

/* ---------- the start ---------- */

/** A fresh arrangement: every window at its start place, every zone at its start size. */
export function startArrangement(config: DockConfig, view: DockView): DockArrangement {
  const a: DockArrangement = {
    zones: {
      left: { size: startSize('left', config), windows: [] },
      right: { size: startSize('right', config), windows: [] },
      top: { size: startSize('top', config), windows: [] },
      bottom: { size: startSize('bottom', config), windows: [] },
    },
    windows: {},
    large: null,
  };
  for (const s of config.windows) {
    a.windows[s.id] = {
      place: s.start,
      share: 1,
      rect: defaultRect(view),
      back: s.start === 'closed' ? (s.back ?? 'float') : s.start,
      ...(s.start === 'closed' && s.startLarge && s.canBeLarge ? { backLarge: true } : {}),
    };
    if (isZone(s.start)) a.zones[s.start].windows.push(s.id);
  }
  return fitArrangement(a, view, config).arrangement;
}

/** Back to the start, for every window and zone. */
export function resetArrangement(config: DockConfig, view: DockView): DockArrangement {
  return startArrangement(config, view);
}

/* ---------- fitting the screen ---------- */

/**
 * The arrangement made to fit `view`: zone sizes between their smallest and what leaves the middle its
 * smallest size (left and right give way in proportion), floating windows on the screen. Each change
 * is named; a fitting arrangement comes back as it was, with no repairs. With `config`, a row zone that
 * follows its window's content keeps its lower smallest size (`zoneMin`).
 */
export function fitArrangement(a: DockArrangement, view: DockView, config?: DockConfig): { arrangement: DockArrangement; repairs: DockRepair[] } {
  const repairs: DockRepair[] = [];
  const zones = { left: { ...a.zones.left }, right: { ...a.zones.right }, top: { ...a.zones.top }, bottom: { ...a.zones.bottom } };
  const size = (zone: DockZone, to: number) => {
    const from = zones[zone].size;
    const next = Math.round(to);
    if (next === from) return;
    zones[zone].size = next;
    repairs.push({ kind: 'zone-size', zone, from, to: next });
  };
  for (const z of DOCK_ZONES) if (zones[z].size < zoneMin(z, a, config)) size(z, zoneMin(z, a, config));
  const room = view.vw - DOCK_MIN.middleW;
  const left = zones.left.windows.length > 0 ? zones.left.size : 0;
  const right = zones.right.windows.length > 0 ? zones.right.size : 0;
  if (left + right > room) {
    const scale = Math.max(0, room) / (left + right);
    if (left > 0) size('left', Math.max(DOCK_MIN.side, left * scale));
    if (right > 0) size('right', Math.max(DOCK_MIN.side, right * scale));
  }
  const topTaken = zones.top.windows.length > 0 ? zones.top.size : 0;
  const bottomMax = Math.max(zoneMin('bottom', a, config), view.vh - view.top - topTaken - DOCK_MIN.middleH);
  if (zones.bottom.size > bottomMax) size('bottom', bottomMax);
  const bottomTaken = zones.bottom.windows.length > 0 ? zones.bottom.size : 0;
  const topMax = Math.max(zoneMin('top', a, config), view.vh - view.top - bottomTaken - DOCK_MIN.middleH);
  if (zones.top.size > topMax) size('top', topMax);
  const windows: Record<string, DockWindowState> = {};
  for (const [id, w] of Object.entries(a.windows)) {
    const rect = fitRect(w.rect, view);
    const moved = rect.x !== w.rect.x || rect.y !== w.rect.y || rect.w !== w.rect.w || rect.h !== w.rect.h;
    if (moved && w.place === 'float') repairs.push({ kind: 'float-rect', window: id });
    windows[id] = moved ? { ...w, rect } : w;
  }
  if (repairs.length === 0 && Object.entries(windows).every(([id, w]) => a.windows[id] === w)) return { arrangement: a, repairs };
  return { arrangement: { ...a, zones, windows }, repairs };
}

/* ---------- actions ---------- */

function without(a: DockArrangement, id: string): Record<DockZone, DockZoneState> {
  const zones = { ...a.zones };
  for (const z of DOCK_ZONES) {
    if (zones[z].windows.includes(id)) zones[z] = { ...zones[z], windows: zones[z].windows.filter((x) => x !== id) };
  }
  return zones;
}

/** The share a window gets on joining `zone`: the mean of those there, so the zone splits evenly. */
function joiningShare(a: DockArrangement, zone: DockZone): number {
  const there = a.zones[zone].windows.map((x) => a.windows[x]?.share ?? 1);
  return there.length > 0 ? there.reduce((s, v) => s + v, 0) / there.length : 1;
}

/**
 * Move a window to a zone (at `index`, else at the end) or to floating. A closed window opens
 * there. Moving it where it already is changes nothing. A large window stays large. With `config`, a
 * place the window may not have changes nothing either.
 */
export function moveWindow(a: DockArrangement, id: string, to: DockSpot, view: DockView, index?: number, config?: DockConfig): DockArrangement {
  const w = a.windows[id];
  if (!w) return a;
  if (config && !mayStand(config, id, to)) return a;
  if (w.place === to && (to === 'float' || index === undefined)) return a;
  const zones = without(a, id);
  const base = { ...a, zones };
  let share = w.share;
  if (isZone(to)) {
    share = joiningShare(base, to);
    const list = [...zones[to].windows];
    list.splice(index === undefined ? list.length : clamp(index, 0, list.length), 0, id);
    zones[to] = { ...zones[to], windows: list };
  }
  const next: DockArrangement = { ...base, windows: { ...a.windows, [id]: { ...w, place: to, back: to, share, rect: fitRect(w.rect, view) } } };
  return fitArrangement(unfitted(a, next, config), view, config).arrangement;
}

/**
 * A row zone that followed its window's content (`rowFitOf`) and no longer does — a second window
 * joined, or the window left — takes its start size again where it is lower, so a window that comes
 * there (the Fahrplan at the bottom) is not squeezed to the height of two rows.
 */
function unfitted(before: DockArrangement, after: DockArrangement, config?: DockConfig): DockArrangement {
  let zones = after.zones;
  for (const z of DOCK_ZONES) {
    if (!rowFitOf(before, z, config) || rowFitOf(after, z, config) || zones[z].size >= DOCK_SIZE[z]) continue;
    zones = { ...zones, [z]: { ...zones[z], size: DOCK_SIZE[z] } };
  }
  return zones === after.zones ? after : { ...after, zones };
}

/** Close a window; it remembers where it was, and whether it was large (`backLarge`). A large window stops being large. */
export function closeWindow(a: DockArrangement, id: string, config?: DockConfig): DockArrangement {
  const w = a.windows[id];
  if (!w || w.place === 'closed') return a;
  const back: DockSpot = w.place === 'float' ? 'float' : w.place;
  const { backLarge: _, ...rest } = w;
  const closed: DockWindowState = { ...rest, place: 'closed', back, ...(a.large === id ? { backLarge: true } : {}) };
  return unfitted(a, { ...a, zones: without(a, id), large: a.large === id ? null : a.large, windows: { ...a.windows, [id]: closed } }, config);
}

/**
 * Open a closed window where it was last, large again when it was closed large (`backLarge`, a window that
 * may be large). It never replaces another window: in a zone it joins at the end, below (or after) the
 * windows there, and the zone is shared evenly (`moveWindow`). An open window stays as it is.
 */
export function openWindow(a: DockArrangement, id: string, view: DockView, config?: DockConfig): DockArrangement {
  const w = a.windows[id];
  if (w?.place !== 'closed') return a;
  if (w.backLarge) {
    const { backLarge: _, ...plain } = w;
    const opened = openWindow({ ...a, windows: { ...a.windows, [id]: plain } }, id, view, config);
    const large = config?.windows.find((s) => s.id === id)?.canBeLarge && opened.windows[id]?.place !== 'closed';
    return large ? { ...opened, large: id } : opened;
  }
  return moveWindow(a, id, w.back, view, undefined, config);
}

/** Open a closed window (`openWindow`), or close an open one (the switches in the top bar and the rails). */
export function toggleWindow(a: DockArrangement, id: string, view: DockView, config?: DockConfig): DockArrangement {
  const w = a.windows[id];
  if (!w) return a;
  if (w.place !== 'closed') return closeWindow(a, id, config);
  return openWindow(a, id, view, config);
}

/** Whether a window shows only its head: folded and standing in a side column (left or right). */
export function isFolded(a: DockArrangement, id: string): boolean {
  const w = a.windows[id];
  return w?.folded === true && (w.place === 'left' || w.place === 'right');
}

/** Fold a window of a side column to its head, or open it again; a window elsewhere stays as it is. */
export function toggleFold(a: DockArrangement, id: string): DockArrangement {
  const w = a.windows[id];
  if (!w || (w.place !== 'left' && w.place !== 'right')) return a;
  const next: DockWindowState = { ...w };
  if (isFolded(a, id)) delete next.folded;
  else next.folded = true;
  return { ...a, windows: { ...a.windows, [id]: next } };
}

/**
 * A zone's border dragged to `size`: kept between its smallest size (`min`, by default `zoneMin`; the
 * frame hands in the content's height for a zone that follows it) and what leaves the middle its own.
 */
export function resizeZone(a: DockArrangement, zone: DockZone, size: number, view: DockView, min: number = zoneMin(zone)): DockArrangement {
  const next = Math.round(clamp(size, min, zoneMax(a, zone, view)));
  if (next === a.zones[zone].size) return a;
  return { ...a, zones: { ...a.zones, [zone]: { ...a.zones[zone], size: next } } };
}

/**
 * A row zone that follows its window's content (`rowFitOf`) fitted to `need`, the height the content
 * asks for (measured by the frame): `exact` (on docking) to that height, else only higher, never lower
 * — a zone dragged higher stays so. Never beyond what leaves the middle its smallest size.
 */
export function fitRowZone(a: DockArrangement, zone: DockZone, need: number, view: DockView, exact: boolean): DockArrangement {
  const min = Math.min(Math.max(need, DOCK_MIN.top), zoneMax(a, zone, view));
  return resizeZone(a, zone, exact ? min : Math.max(a.zones[zone].size, min), view, min);
}

/** A double-click on a zone's border: back to its start size (as far as the screen allows). */
export function resetZone(a: DockArrangement, zone: DockZone, view: DockView, config?: DockConfig): DockArrangement {
  return resizeZone(a, zone, startSize(zone, config), view);
}

/**
 * The border between window `index` and `index + 1` of `zone` moved by `delta` pixels, in a zone
 * `length` pixels long: both keep at least `DOCK_MIN.window`; the others keep their size.
 */
export function resizeSplit(a: DockArrangement, zone: DockZone, index: number, delta: number, length: number): DockArrangement {
  const ids = a.zones[zone].windows;
  const first = ids[index];
  const second = ids[index + 1];
  if (!first || !second || length <= 0) return a;
  const shares = ids.map((x) => a.windows[x]?.share ?? 1);
  const sum = shares.reduce((s, v) => s + v, 0);
  const px = shares.map((s) => (s / sum) * length);
  const pair = (px[index] ?? 0) + (px[index + 1] ?? 0);
  if (pair < DOCK_MIN.window * 2) return a;
  const one = clamp((px[index] ?? 0) + delta, DOCK_MIN.window, pair - DOCK_MIN.window);
  px[index] = one;
  px[index + 1] = pair - one;
  const windows = { ...a.windows };
  ids.forEach((x, i) => {
    const w = windows[x];
    if (w) windows[x] = { ...w, share: (px[i] ?? 0) / length };
  });
  return { ...a, windows };
}

/** A double-click on a split: the windows of the zone share it evenly. */
export function resetSplit(a: DockArrangement, zone: DockZone): DockArrangement {
  const windows = { ...a.windows };
  for (const x of a.zones[zone].windows) {
    const w = windows[x];
    if (w) windows[x] = { ...w, share: 1 };
  }
  return { ...a, windows };
}

/** A floating window moved or resized. */
export function setFloatRect(a: DockArrangement, id: string, rect: DockRect, view: DockView): DockArrangement {
  const w = a.windows[id];
  if (!w) return a;
  return { ...a, windows: { ...a.windows, [id]: { ...w, rect: fitRect(rect, view) } } };
}

/** Make a window large, or bring it back; only a window that may be large and is open. */
export function toggleLarge(a: DockArrangement, id: string, config: DockConfig): DockArrangement {
  if (a.large === id) return { ...a, large: null };
  const w = a.windows[id];
  const spec = config.windows.find((s) => s.id === id);
  if (!w || w.place === 'closed' || !spec?.canBeLarge) return a;
  return { ...a, large: id };
}

/* ---------- landing ---------- */

/**
 * The zone a window carried to `point` would land in: near the left, right, top or bottom edge of the
 * work area `area`, among the places the window may have (`places`); null in the middle
 * (it floats). Outside the area: no zone either.
 */
export function landingZone(point: { x: number; y: number }, area: DockRect, edge: number = DOCK_EDGE, places: readonly DockSpot[] = DOCK_ZONES): DockZone | null {
  const { x, y } = point;
  if (x < area.x || x > area.x + area.w || y < area.y || y > area.y + area.h) return null;
  const toLeft = x - area.x;
  const toRight = area.x + area.w - x;
  const toTop = y - area.y;
  const toBottom = area.y + area.h - y;
  const near = (
    [
      ['left', toLeft],
      ['right', toRight],
      ['top', toTop],
      ['bottom', toBottom],
    ] as const
  ).filter(([z, d]) => d <= edge && places.includes(z));
  if (near.length === 0) return null;
  return [...near].sort((p, q) => p[1] - q[1])[0]?.[0] ?? null;
}

/* ---------- what is drawn where ---------- */

export interface DockLayout {
  /** The windows drawn in each zone, in order (a large window and, at half width, the side zones left out). */
  zones: Record<DockZone, string[]>;
  /** At half width: the side window shown as a panel over the middle. */
  panel: string | null;
  /** Floating windows. */
  floating: string[];
  /** The window filling the middle. */
  large: string | null;
  /** The middle fills the work area: no zone is drawn (its Vollbild). */
  full: boolean;
}

/** The windows that stay a narrow column at half width (`DockWindowSpec.narrowColumn`). */
export function narrowColumns(config: DockConfig | undefined): ReadonlySet<string> {
  return new Set((config?.windows ?? []).filter((s) => s.narrowColumn).map((s) => s.id));
}

/**
 * What the frame draws: at half width (`narrow`) the side zones take no room — except for a window
 * that stays a narrow column (`config`) — and `panel`, another window docked at a side,
 * lies over the middle until it is closed.
 */
export function dockLayout(a: DockArrangement, narrow: boolean, panel: string | null, config?: DockConfig, full = false): DockLayout {
  const large = a.large && a.windows[a.large] && a.windows[a.large]?.place !== 'closed' ? a.large : null;
  const columns = narrowColumns(config);
  // The middle in full: the zones are not drawn (their windows keep their places); floating ones stay.
  const inZone = (z: DockZone) => (full ? [] : a.zones[z].windows.filter((x) => x !== large));
  const side = (z: DockZone) => (narrow ? inZone(z).filter((x) => columns.has(x)) : inZone(z));
  const sidePanel = !full && narrow && panel && panel !== large && !columns.has(panel) ? (['left', 'right'] as const).some((z) => a.zones[z].windows.includes(panel)) : false;
  return {
    zones: { left: side('left'), right: side('right'), top: inZone('top'), bottom: inZone('bottom') },
    panel: sidePanel ? panel : null,
    floating: Object.keys(a.windows).filter((x) => a.windows[x]?.place === 'float' && x !== large),
    large,
    full,
  };
}

/* ---------- stored ---------- */

/** The arrangement as stored: everything but `large` (large is never remembered). */
export function writeArrangement(a: DockArrangement): string {
  return JSON.stringify({ zones: a.zones, windows: a.windows });
}

/**
 * A stored arrangement read back for `config` and `view`. Whatever cannot be used is repaired and
 * named: unreadable text gives the start; a window the frame no longer has is dropped; one it has
 * and the text lacks gets its start place; a zone list that disagrees with the windows' places is
 * rebuilt from the places; sizes and floating places are fitted to the screen.
 */
export function readArrangement(raw: string | null | undefined, config: DockConfig, view: DockView): { arrangement: DockArrangement; repairs: DockRepair[] } {
  const start = startArrangement(config, view);
  if (raw === null || raw === undefined || raw === '') return { arrangement: start, repairs: [] };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { arrangement: start, repairs: [{ kind: 'unreadable' }] };
  }
  if (!data || typeof data !== 'object') return { arrangement: start, repairs: [{ kind: 'unreadable' }] };
  const d = data as { zones?: Record<string, unknown>; windows?: Record<string, unknown> };
  const repairs: DockRepair[] = [];
  const known = new Set(config.windows.map((s) => s.id));
  const allowed = (id: string, p: DockPlace) => mayStand(config, id, p);
  const windows: Record<string, DockWindowState> = {};
  for (const [id, v] of Object.entries(d.windows && typeof d.windows === 'object' ? d.windows : {})) {
    if (!known.has(id)) {
      // A window the frame gave up (`retired`) goes without a word; any other is named.
      if (!config.retired?.includes(id)) repairs.push({ kind: 'unknown-window', window: id });
      continue;
    }
    const w = (v ?? {}) as Partial<Record<keyof DockWindowState, unknown>>;
    const fresh = start.windows[id] as DockWindowState;
    const r = (w.rect ?? {}) as Partial<Record<keyof DockRect, unknown>>;
    const rect = finite(r.x) && finite(r.y) && finite(r.w) && finite(r.h) ? { x: r.x, y: r.y, w: r.w, h: r.h } : fresh.rect;
    const place = isPlace(w.place) ? w.place : fresh.place;
    const back = isZone(w.back) || w.back === 'float' ? w.back : fresh.back;
    // A place the window may no longer have: its start place, and said.
    if (!allowed(id, place) || !allowed(id, back)) repairs.push({ kind: 'place-not-allowed', window: id });
    windows[id] = {
      place: allowed(id, place) ? place : fresh.place,
      share: finite(w.share) && w.share > 0 ? w.share : 1,
      rect,
      back: allowed(id, back) ? back : fresh.back,
      // A stored `locked` (the lock went on 14 Dec 2026) is dropped without a word: it changes nothing on the screen.
      ...(w.folded === true ? { folded: true } : {}),
      ...(w.backLarge === true && config.windows.find((s) => s.id === id)?.canBeLarge ? { backLarge: true } : {}),
    };
  }
  for (const s of config.windows) {
    if (windows[s.id]) continue;
    windows[s.id] = start.windows[s.id] as DockWindowState;
    // A new window that starts closed changes nothing on the screen: added without a word.
    if (s.start !== 'closed') repairs.push({ kind: 'missing-window', window: s.id });
  }
  const zones = {} as Record<DockZone, DockZoneState>;
  for (const z of DOCK_ZONES) {
    const v = (d.zones?.[z] ?? {}) as { size?: unknown; windows?: unknown };
    // A retired window in a stored list is not a disagreement: it is left out before comparing.
    const listed = Array.isArray(v.windows) ? v.windows.filter((x): x is string => typeof x === 'string' && !config.retired?.includes(x)) : [];
    // The places decide; the stored order is kept for the windows that are really here.
    const here = Object.keys(windows).filter((x) => windows[x]?.place === z);
    const ordered = [...new Set(listed)].filter((x) => here.includes(x));
    const list = [...ordered, ...here.filter((x) => !ordered.includes(x))];
    if (list.length !== listed.length || list.some((x, i) => listed[i] !== x)) repairs.push({ kind: 'zone-list', zone: z });
    zones[z] = { size: finite(v.size) ? v.size : DOCK_SIZE[z], windows: list };
  }
  const fitted = fitArrangement({ zones, windows, large: null }, view, config);
  return { arrangement: fitted.arrangement, repairs: [...repairs, ...fitted.repairs] };
}
