/**
 * The frame around the middle („the dock and the shell“): a top bar with one button per
 * window and the full screen, a slot for the tabs, the middle, four zones (left, right, top — package
 * A — and bottom) and floating windows — all drawn from the arrangement of `dock.ts`, which says where
 * each window is.
 *
 * - A window is the shared `WindowFrame`, held by the dock (`WindowDock`): in a zone, floating, as a
 *   panel at half width, or large over the middle. Its title line carries, after the title, the
 *   window's own tools (`DockWindowContent.bar`), then at the right one group of buttons in this
 *   order: the places the window may have (links, rechts, unten, oben, schwebend), ⧉ (a browser window of
 *   its own; not for `noPopOut`, Fahrplan and Baukasten), Vollbild (a window that may be large) and ✕. The
 *   sign of the place the window has now is pressed (`aria-pressed`, its tooltip names the place); the
 *   layout draws it quietly. A window that stays a narrow column (`narrowColumn`) keeps its side zone at
 *   half width, narrowed to `DOCK_NARROW_COLUMN` (`data-dock-narrow-column` on the work area). A double-click
 *   on the head of a window that may be large makes it large and back.
 * - Opening a window from a rail or the top bar never replaces another: it stacks below the open windows of
 *   its side, and they share the side evenly (`openWindow`, 14 Dec 2026).
 * - The side goes before the middle (14 Dec 2026): the layout's grid gives an open side zone the whole height of the
 *   work area and the top and bottom zones only the middle's width; a closed side is 0px wide (`--dock-left`,
 *   `--dock-right`), so a top or bottom window then reaches that edge. A large window fills the middle only.
 * - The middle has a head (`middleHead`: the work window's tools) with its Vollbild at the right: the
 *   middle then fills the work area, the zones are not drawn (`Dock.full`, not remembered; Escape ends it).
 * - The top bar: the layout's `brand` at the left; at the right `end`, the switches of the windows
 *   that have theirs in the bar (`switchAt: 'bar'`, the default), `tail` (undo, save, light/dark) and
 *   the full-screen sign, always there. Under the work area the layout's `status` line.
 * - Beside the work area the two side rails (`rails`, the shared `Rail`): the layout lists their
 *   entries; an entry `{ window }` is the switch of that window (`switchAt: 'rail'`), marked while it
 *   is seen. Whether a rail shows its names is remembered beside the arrangement (`<key>.rails`); at
 *   half width the rails stay columns of signs.
 * - Its title line carries it as well: while carried, the edge it would land at shows itself
 *   (`data-dock-landing`); let go there, it docks; let go in the middle, it floats.
 * - A zone's inner border and the border between two windows in one zone are dragged; a double-click
 *   resets them. The keyboard moves a border with the arrow keys. The sizes are remembered with the
 *   arrangement.
 * - A window in a side column folds to its head by the arrow before its name (`DockWords.fold`); the
 *   others take its room, and no border to drag stands beside it (`data-dock-gap` instead).
 * - Below `DOCK_NARROW_BELOW` the side windows lie over the middle as a panel, one at a time, closed
 *   by × or Escape. Escape also brings a large window back.
 * - The arrangement is remembered in this browser (`localStorage`, the layout's key); what no longer
 *   fits the screen is repaired on reading and said once (`onMessage`).
 *
 * Like every shared part it writes no class, no colour and no word: everything is `data-*`, and the
 * words come from the layout (`DockWords`). Sizes are geometry and stand inline as custom properties
 * (`--dock-left`, `--dock-right`, `--dock-bottom`) for the layout's CSS. A window docks, opens and
 * floats without motion: it is mounted where it lands and simply stands there.
 */
import {
  type CSSProperties,
  Fragment,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  closeWindow,
  openWindow,
  DOCK_NARROW_BELOW,
  DOCK_NARROW_COLUMN,
  type DockArrangement,
  type DockConfig,
  type DockRepair,
  type DockSpot,
  type DockView,
  type DockZone,
  dockLayout,
  fitArrangement,
  fitRowZone,
  isRowZone,
  landingZone,
  moveWindow,
  narrowColumns,
  placesOf,
  readArrangement,
  resetSplit,
  resetZone,
  resizeSplit,
  resizeZone,
  rowFitOf,
  setFloatRect,
  isFolded,
  toggleFold,
  toggleLarge,
  toggleWindow,
  writeArrangement,
  zoneMax,
  zoneMin,
} from './dock.js';
import { Rail, type RailEntry, type RailItem, type RailWords } from './rail.js';
import { WindowFrame } from './window-frame.js';

/** The words of the frame, from the layout. */
export interface DockWords {
  /** The accessible name of the group of window buttons in the top bar. */
  windows: string;
  /** The tooltip of a window button. */
  toggle: (title: string, open: boolean) => string;
  /** Names and signs of the title line's buttons (only the places the window may have are offered). */
  to: Record<DockSpot, { label: string; sign: ReactNode }>;
  /** The tooltip of the place sign of the place the window has now (it names that place); else its `to` label. */
  at?: Record<DockSpot, string>;
  large: { label: string; sign: ReactNode };
  unlarge: { label: string; sign: ReactNode };
  /** The Vollbild of the middle (in its head): its name while normal (`off`) and while full (`on`). */
  middleFull: { off: string; on: string; signOff: ReactNode; signOn: ReactNode };
  /** Line signs for ⧉ and ✕ in the title line (else the shared text signs). */
  signs?: { popOut?: ReactNode; close?: ReactNode };
  /** × of a panel at half width: closes the panel, the window keeps its place. */
  closePanel: string;
  /** A zone's border: its accessible name. */
  grip: (zone: DockZone) => string;
  /** The border between two windows in a zone. */
  split: string;
  /** The arrow in the head of a window in a side column: fold it to its head, open it again (by its title). */
  fold?: { open: (title: string) => string; close: (title: string) => string };
  /** What the edge says while a carried window would land there. */
  landing: Record<DockZone, string>;
  /** The full-screen button (a sign; `label` is its name, `on`/`off` its tooltip, `unavailable` where the browser refuses). */
  fullscreen: { label: string; on: string; off: string; signOn: string; signOff: string; unavailable?: string };
  /** One sentence for what reading the remembered arrangement had to repair. */
  repaired: (repairs: readonly DockRepair[]) => string;
}

/** What the layout hands in: where the arrangement is remembered, which windows, the words. */
export interface DockSetup {
  /** The localStorage key, e.g. `lvs.dock.frame`. */
  storageKey: string;
  config: DockConfig;
  words: DockWords;
}

/** One window: its id (as in the config), its title and what it shows. */
export interface DockWindowContent {
  id: string;
  title: string;
  /** What the window shows now, quiet after its title in the head (the open Workflow, the selection …). */
  subject?: ReactNode;
  content: ReactNode;
  /** Controls of the window's own in its title line, right after the title (e.g. the Fahrplan's „Legende“). */
  bar?: ReactNode;
  /** The word on its switch in the top bar, where it differs from the title („Workflow“ for „LV-Erstellung“). */
  switchLabel?: string;
  /**
   * A short form of the switch's word for a narrow bar (optional): drawn beside the word as
   * `data-dock-toggle-short`, hidden from a screen reader; the layout's CSS chooses which is seen. The
   * switch's name stays the full word.
   */
  switchShort?: string;
  /** Where its switch stands: in the top bar (default) or in a side rail, where the layout lists it. */
  switchAt?: 'bar' | 'rail';
  /** The switch's sign (an inline SVG): before the word in the top bar, alone in a closed rail. */
  icon?: ReactNode;
}

/** An entry of a side rail: the switch of a window of the dock, or the layout's own entry. */
export type DockRailSlot = RailEntry | { window: string; section?: number; end?: boolean };

/** The two side rails: their entries in order, their words, and what stands at the foot of the left one. */
export interface DockRails {
  left: readonly DockRailSlot[];
  right: readonly DockRailSlot[];
  words: RailWords;
  /** At the foot of the left rail (the planner's logo). */
  foot?: ReactNode;
}

/** Whether each rail shows its names, remembered in this browser beside the arrangement. */
function useRailsOpen(key: string): [{ left: boolean; right: boolean }, (side: 'left' | 'right', open: boolean) => void] {
  const [open, setOpen] = useState(() => {
    try {
      const v = JSON.parse(stored(key) ?? '{}') as { left?: unknown; right?: unknown };
      return { left: v.left === true, right: v.right === true };
    } catch {
      return { left: false, right: false };
    }
  });
  useEffect(() => store(key, JSON.stringify(open)), [key, open]);
  return [open, useCallback((side: 'left' | 'right', to: boolean) => setOpen((o) => ({ ...o, [side]: to })), [])];
}

/* ---------- the arrangement as React state ---------- */

function viewNow(top: number): DockView {
  const vw = globalThis.innerWidth || 1280;
  const vh = globalThis.innerHeight || 800;
  return { vw, vh, top };
}

function stored(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function store(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    /* storage blocked: the arrangement lasts for this session */
  }
}

export interface Dock {
  setup: DockSetup;
  arrangement: DockArrangement;
  view: DockView;
  /** Half a screen: the side windows lie over the middle. */
  narrow: boolean;
  /** At half width, the side window shown over the middle. */
  panel: string | null;
  /** What reading the remembered arrangement repaired (empty when nothing). */
  repairs: readonly DockRepair[];
  act: (change: (a: DockArrangement, view: DockView) => DockArrangement) => void;
  setPanel: (id: string | null) => void;
  /** The top bar's button: open or close a window (at half width: show or hide its panel). */
  toggle: (id: string) => void;
  /** Make sure a window is open and seen. */
  show: (id: string) => void;
  /** Whether a window is open and seen. */
  isShown: (id: string) => boolean;
  /** Tell the dock how much lies above the work area (measured by the frame). */
  setTop: (top: number) => void;
  /** The middle fills the work area (its Vollbild); not remembered. */
  full: boolean;
  setFull: (full: boolean) => void;
}

/** A window at a side; at half width it lies over the middle as a panel — unless it stays a narrow column (`columns`). */
const isSide = (a: DockArrangement, id: string, columns: ReadonlySet<string> = new Set()) => {
  const p = a.windows[id]?.place;
  return (p === 'left' || p === 'right') && !columns.has(id);
};

/** The arrangement of `setup`, read from this browser, kept there on every change. */
export function useDock(setup: DockSetup): Dock {
  const [top, setTop] = useState(0);
  const [size, setSize] = useState(() => viewNow(0));
  const view = useMemo(() => ({ ...size, top }), [size, top]);
  const [first] = useState(() => readArrangement(stored(setup.storageKey), setup.config, viewNow(0)));
  const [arrangement, setArrangement] = useState(first.arrangement);
  const [panel, setPanel] = useState<string | null>(null);
  const [full, setFullState] = useState(false);
  const fullRef = useRef(full);
  fullRef.current = full;
  const current = useRef(arrangement);
  current.current = arrangement;
  const viewRef = useRef(view);
  viewRef.current = view;
  const narrow = view.vw < DOCK_NARROW_BELOW;
  const narrowRef = useRef(narrow);
  narrowRef.current = narrow;
  const columns = useMemo(() => narrowColumns(setup.config), [setup.config]);

  useEffect(() => {
    store(setup.storageKey, writeArrangement(arrangement));
  }, [setup.storageKey, arrangement]);
  useEffect(() => {
    const resized = () => setSize(viewNow(0));
    globalThis.addEventListener?.('resize', resized);
    return () => globalThis.removeEventListener?.('resize', resized);
  }, []);
  // A smaller screen: the zones give way and floating windows come back on the screen.
  useEffect(() => {
    setArrangement((a) => fitArrangement(a, view, setup.config).arrangement);
  }, [view, setup.config]);

  const act = useCallback((change: (a: DockArrangement, view: DockView) => DockArrangement) => {
    setArrangement((a) => change(a, viewRef.current));
  }, []);
  const toggle = useCallback(
    (id: string) => {
      const a = current.current;
      if (narrowRef.current && isSide(a, id, columns)) {
        setPanel((p) => (p === id ? null : id));
        return;
      }
      // A docked window asked for while the middle is full: the middle gives the zones back first.
      if (fullRef.current && a.windows[id]?.place !== 'closed' && a.windows[id]?.place !== 'float') {
        setFullState(false);
        return;
      }
      const next = toggleWindow(a, id, viewRef.current, setup.config);
      setArrangement(next);
      if (next.windows[id]?.place !== 'float' && next.windows[id]?.place !== 'closed') setFullState(false);
      if (narrowRef.current && isSide(next, id, columns)) setPanel(id);
    },
    [columns, setup.config],
  );
  const show = useCallback(
    (id: string) => {
      const a = current.current;
      const w = a.windows[id];
      if (!w) return;
      const next = w.place === 'closed' ? openWindow(a, id, viewRef.current, setup.config) : a;
      if (next !== a) setArrangement(next);
      if (next.windows[id]?.place !== 'float') setFullState(false);
      if (narrowRef.current && isSide(next, id, columns)) setPanel(id);
    },
    [columns, setup.config],
  );
  const isShown = (id: string) => {
    const w = arrangement.windows[id];
    if (!w || w.place === 'closed') return false;
    // A large window fills the middle: seen, also while the middle is full.
    if (arrangement.large === id) return true;
    // While the middle is full, only floating windows are seen.
    if (full && w.place !== 'float') return false;
    return !(narrow && isSide(arrangement, id, columns)) || panel === id;
  };
  const setFull = useCallback((f: boolean) => setFullState(f), []);
  return { setup, arrangement, view, narrow, panel, repairs: first.repairs, act, setPanel, toggle, show, isShown, setTop, full, setFull };
}

/* ---------- the frame ---------- */

/* ---------- a row zone that follows its window's content ---------- */

/** The height the children of `el` take, with its padding: what a stretched title line would need. */
function naturalHeight(el: HTMLElement): number {
  const kids = [...el.children].filter((k): k is HTMLElement => k instanceof HTMLElement && k.offsetHeight > 0);
  if (kids.length === 0) return 0;
  const top = Math.min(...kids.map((k) => k.offsetTop));
  const bottom = Math.max(...kids.map((k) => k.offsetTop + k.offsetHeight));
  const cs = getComputedStyle(el);
  return bottom - top + (Number.parseFloat(cs.paddingTop) || 0) + (Number.parseFloat(cs.paddingBottom) || 0);
}

/**
 * How many pixels the docked window in `slot` lacks in height to show its content whole (negative: has
 * to spare): its content against the room it has, and, where the title line stands beside the content
 * (the layout's CSS makes the window a row, „Workflow“ at the top or bottom), the title line as well.
 * Layout sizes only (offset, client), so an entrance's transform does not count. Null where nothing is drawn.
 */
export function heightLack(slot: HTMLElement): number | null {
  const win = slot.querySelector<HTMLElement>('[data-window]');
  const content = win?.querySelector<HTMLElement>(':scope > [data-window-content]');
  const body = content?.firstElementChild;
  if (!win || !content || !(body instanceof HTMLElement)) return null;
  let lack = body.offsetHeight - content.clientHeight;
  const bar = win.querySelector<HTMLElement>(':scope > [data-window-bar]');
  if (bar && getComputedStyle(win).flexDirection === 'row') lack = Math.max(lack, naturalHeight(bar) - bar.clientHeight);
  return lack;
}

type Carry = { id: string; target: DockZone | null };

/** The Vollbild of the middle, at the right of its head: the middle fills the work area, or gives the zones back. */
function MiddleFullButton({ dock }: { dock: Dock }) {
  const w = dock.setup.words.middleFull;
  return (
    <button
      type="button"
      data-dock-middle-full=""
      aria-pressed={dock.full}
      aria-label={dock.full ? w.on : w.off}
      title={dock.full ? w.on : w.off}
      onClick={() => dock.setFull(!dock.full)}
    >
      {dock.full ? w.signOn : w.signOff}
    </button>
  );
}

/**
 * The full-screen button (Fullscreen API, from a click; F11 works as well): a sign with its name, always
 * there. Where the browser does not allow full screen it stays visible and cannot be pressed.
 */
function FullscreenButton({ words }: { words: DockWords['fullscreen'] }) {
  const possible = typeof document !== 'undefined' && document.fullscreenEnabled === true;
  const [on, setOn] = useState(() => typeof document !== 'undefined' && !!document.fullscreenElement);
  useEffect(() => {
    const fresh = () => setOn(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', fresh);
    return () => document.removeEventListener('fullscreenchange', fresh);
  }, []);
  return (
    <button
      type="button"
      data-dock-fullscreen=""
      aria-pressed={on}
      aria-label={words.label}
      title={!possible ? (words.unavailable ?? words.on) : on ? words.off : words.on}
      disabled={!possible}
      onClick={() => {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.documentElement.requestFullscreen?.().catch(() => undefined);
      }}
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d={on ? 'M6 2v4H2 M10 2v4h4 M6 14v-4H2 M10 14v-4h4' : 'M2 6V2h4 M14 6V2h-4 M2 10v4h4 M14 10v4h-4'} />
      </svg>
    </button>
  );
}

export function DockFrame({
  dock,
  windows,
  brand,
  end,
  tail,
  tabs,
  middle,
  status,
  rails,
  middleHead,
  toggleAfter,
  onMessage,
  over,
}: {
  dock: Dock;
  windows: readonly DockWindowContent[];
  /** Left in the top bar (the program's menu). */
  brand?: ReactNode;
  /** Right in the top bar, before the window buttons (notes, open items, the search). */
  end?: ReactNode;
  /** Right in the top bar, after the window buttons and before the full-screen sign (light/dark). */
  tail?: ReactNode;
  /** The tabs under the top bar. */
  tabs?: ReactNode;
  middle: ReactNode;
  /** The status line under the work area. */
  status?: ReactNode;
  /** The side rails at the left and the right of the work area. */
  rails?: DockRails;
  /** The head of the middle: the work window's tools; the Vollbild of the middle follows at the right. Without it no head. */
  middleHead?: ReactNode;
  /** In the group of window switches, after them (the frame's „Baukasten“, which switches the middle). */
  toggleAfter?: ReactNode;
  /** Says a sentence to the planner (the layout's message line). */
  onMessage?: (text: string) => void;
  /**
   * Drawn over the work area inside the frame (the guided demo's ring and box, 14 Dec 2026): the frame is fixed, so it
   * is one layer of its own; only what stands inside it is ordered with its menus, sheets and floating windows, which
   * then lie above and take their own clicks.
   */
  over?: ReactNode;
}) {
  const { arrangement: a, narrow, panel, act, setPanel, toggle, setup } = dock;
  const words = setup.words;
  const root = useRef<HTMLDivElement>(null);
  const work = useRef<HTMLDivElement>(null);
  const [carry, setCarry] = useState<Carry | null>(null);
  const [resizing, setResizing] = useState<'col' | 'row' | null>(null);
  const layout = dockLayout(a, narrow, panel, setup.config, dock.full);
  const columns = narrowColumns(setup.config);
  const [railsOpen, setRailOpen] = useRailsOpen(`${setup.storageKey}.rails`);

  // What lies above the work area: the floating windows stay below it.
  useLayoutEffect(() => {
    const el = work.current;
    if (!el) return;
    const measure = () => dock.setTop(Math.round(el.getBoundingClientRect().top));
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [dock.setTop]);

  /*
   * A top or bottom zone that holds only a window following its content (`fitsRow`, „Workflow“ in two
   * rows): measured after each drawing and whenever the content changes its size. On docking the zone
   * takes the content's height; otherwise it only grows (a remembered size too low, a scroll bar that
   * came, a title line that wraps at half width), so a zone dragged higher stays so. The first look after
   * opening only grows as well: a remembered higher size is the planner's.
   */
  const need = useRef<Partial<Record<DockZone, number>>>({});
  const fitted = useRef<Partial<Record<DockZone, string>> | null>(null);
  const drawn = useRef(a);
  drawn.current = a;
  const lowest = (x: DockArrangement, z: DockZone, v: DockView): number => {
    const n = rowFitOf(x, z, setup.config) ? need.current[z] : undefined;
    return n === undefined ? zoneMin(z, x, setup.config) : Math.max(zoneMin(z, x, setup.config), Math.min(n, zoneMax(x, z, v)));
  };
  const fitRows = useCallback(() => {
    const el = root.current;
    if (!el) return;
    const x = drawn.current;
    const before = fitted.current;
    const now: Partial<Record<DockZone, string>> = {};
    for (const z of ['top', 'bottom'] as const) {
      const id = rowFitOf(x, z, setup.config);
      const slot = id && x.large !== id ? [...el.querySelectorAll<HTMLElement>(`[data-dock-in='${z}']`)].find((s) => s.getAttribute('data-dock-slot') === id) : undefined;
      const lack = slot ? heightLack(slot) : null;
      if (!id || lack === null) {
        delete need.current[z];
        continue;
      }
      now[z] = id;
      const n = x.zones[z].size + Math.ceil(lack);
      need.current[z] = n;
      const exact = before !== null && before[z] !== id;
      act((y, v) => fitRowZone(y, z, n, v, exact));
    }
    fitted.current = now;
  }, [act, setup.config]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again whenever the arrangement or the half width changes what is drawn
  useLayoutEffect(() => {
    fitRows();
  }, [fitRows, a, narrow]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: observed anew when the windows of the row zones change (their slots are mounted anew)
  useEffect(() => {
    const el = root.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => fitRows());
    for (const z of ['top', 'bottom'] as const) {
      for (const part of el.querySelectorAll(`[data-dock-in='${z}'] [data-window-body], [data-dock-in='${z}'] [data-window-bar] > *`)) ro.observe(part);
    }
    return () => ro.disconnect();
  }, [fitRows, a.zones.top.windows, a.zones.bottom.windows, a.large]);

  // Said once: what the remembered arrangement could not keep as it was.
  const told = useRef(false);
  useEffect(() => {
    if (told.current || dock.repairs.length === 0) return;
    told.current = true;
    onMessage?.(words.repaired(dock.repairs));
  }, [dock.repairs, onMessage, words]);

  // Escape: a large window comes back, then a panel closes.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (dock.arrangement.large) act((x) => ({ ...x, large: null }));
      else if (dock.panel) setPanel(null);
      else if (dock.full) dock.setFull(false);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [dock.arrangement.large, dock.panel, dock.full, dock.setFull, act, setPanel]);

  const place = (id: string, to: DockSpot) => {
    act((x, v) => moveWindow(x, id, to, v, undefined, setup.config));
    if (narrow && (to === 'left' || to === 'right') && !columns.has(id)) setPanel(id);
    else if (panel === id) setPanel(null);
  };

  /** The title line carries the window: to an edge it docks, elsewhere it floats. */
  const carryOf = (id: string, held: 'docked' | 'large' | 'float' | 'panel') => (e: ReactPointerEvent<HTMLElement>) => {
    if (held === 'large') return;
    const own = e.currentTarget.ownerDocument.defaultView;
    if (own && own !== window) return;
    e.preventDefault();
    const w0 = a.windows[id];
    if (!w0) return;
    const sx = e.clientX;
    const sy = e.clientY;
    let moving = false;
    let target: DockZone | null = null;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      if (!moving && Math.abs(dx) + Math.abs(dy) < 6) return;
      moving = true;
      if (held === 'float') act((x, v) => setFloatRect(x, id, { ...w0.rect, x: w0.rect.x + dx, y: w0.rect.y + dy }, v));
      const r = work.current?.getBoundingClientRect();
      // Only at an edge the window may stand at.
      target = r ? landingZone({ x: ev.clientX, y: ev.clientY }, { x: r.left, y: r.top, w: r.width, h: r.height }, undefined, placesOf(setup.config, id)) : null;
      setCarry({ id, target });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setCarry(null);
      if (!moving) return;
      if (target) place(id, target);
      else if (held !== 'float' && placesOf(setup.config, id).includes('float')) {
        const { w, h } = w0.rect;
        act((x, v) => moveWindow(setFloatRect(x, id, { x: ev.clientX - w / 2, y: ev.clientY - 16, w, h }, v), id, 'float', v, undefined, setup.config));
        if (panel === id) setPanel(null);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** The window's own tools in its title line, right after the title. */
  const tools = (id: string) => {
    const own = windows.find((x) => x.id === id)?.bar;
    return own ? <span data-dock-window-bar={id}>{own}</span> : undefined;
  };

  /** Vollbild of a window that may be large: after ⧉, before ✕. */
  const largeButton = (id: string) => {
    const spec = setup.config.windows.find((s) => s.id === id);
    if (!spec?.canBeLarge) return undefined;
    const large = a.large === id;
    return (
      <button
        type="button"
        data-dock-large=""
        aria-pressed={large}
        aria-label={large ? words.unlarge.label : words.large.label}
        title={large ? words.unlarge.label : words.large.label}
        onClick={() => act((x) => toggleLarge(x, id, setup.config))}
      >
        {large ? words.unlarge.sign : words.large.sign}
      </button>
    );
  };

  /**
   * The group at the right of the title line, before ⧉: the places the window may have
   * (`DockWindowSpec.places`) in the order left, right, bottom, top, float; the one it has now is pressed.
   */
  const buttons = (id: string) => {
    const w = a.windows[id];
    const large = a.large === id;
    return (
      <>
        {(['left', 'right', 'bottom', 'top', 'float'] as const).filter((to) => placesOf(setup.config, id).includes(to)).map((to) => (
          <button
            key={to}
            type="button"
            data-dock-to={to}
            aria-pressed={w?.place === to}
            aria-label={words.to[to].label}
            title={w?.place === to && words.at ? words.at[to] : words.to[to].label}
            onClick={() => {
              if (large) act((x) => ({ ...x, large: null }));
              place(id, to);
            }}
          >
            {words.to[to].sign}
          </button>
        ))}
      </>
    );
  };

  const frame = (id: string, held: 'docked' | 'large' | 'float' | 'panel') => {
    const win = windows.find((x) => x.id === id);
    const w = a.windows[id];
    if (!win || !w) return null;
    const side = held === 'docked' && (w.place === 'left' || w.place === 'right');
    const spec = setup.config.windows.find((s) => s.id === id);
    const fold = side && words.fold ? { folded: isFolded(a, id), onFold: () => act((x) => toggleFold(x, id)), label: { open: words.fold.open(win.title), close: words.fold.close(win.title) } } : undefined;
    return (
      <WindowFrame
        id={id}
        title={win.title}
        {...(win.subject ? { subject: win.subject } : {})}
        onClose={() => {
          if (held === 'panel') setPanel(null);
          else act((x) => closeWindow(x, id, setup.config));
        }}
        dock={{
          held,
          rect: w.rect,
          onRect: (r) => act((x, v) => setFloatRect(x, id, r, v)),
          tools: tools(id),
          buttons: buttons(id),
          end: largeButton(id),
          // Fahrplan and Baukasten: no browser window of their own (NF2; their other signs came back on 14 Dec 2026).
          ...(spec?.noPopOut ? { noPopOut: true } : {}),
          ...(spec?.canBeLarge && held !== 'panel' ? { onBarDoubleClick: () => act((x) => toggleLarge(x, id, setup.config)) } : {}),
          ...(words.signs ? { signs: words.signs } : {}),
          ...(fold ? { fold } : {}),
          onCarry: carryOf(id, held),
        }}
      >
        <div data-dock-window-body={id} data-dock-carried={carry?.id === id ? '' : undefined}>
          {win.content}
        </div>
      </WindowFrame>
    );
  };

  /** Dragging a zone's inner border. */
  const gripDrag = (zone: DockZone) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const s0 = a.zones[zone].size;
    const sx = e.clientX;
    const sy = e.clientY;
    setResizing(isRowZone(zone) ? 'row' : 'col');
    const move = (ev: PointerEvent) => {
      const size =
        zone === 'left' ? s0 + ev.clientX - sx : zone === 'right' ? s0 - (ev.clientX - sx) : zone === 'top' ? s0 + ev.clientY - sy : s0 - (ev.clientY - sy);
      act((x, v) => resizeZone(x, zone, size, v, lowest(x, zone, v)));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setResizing(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** Dragging the border between window `index` and the next in a zone. */
  const splitDrag = (zone: DockZone, index: number) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const box = e.currentTarget.parentElement?.getBoundingClientRect();
    const length = box ? (isRowZone(zone) ? box.width : box.height) : 0;
    const a0 = a;
    const sx = e.clientX;
    const sy = e.clientY;
    setResizing(isRowZone(zone) ? 'col' : 'row');
    const move = (ev: PointerEvent) => {
      const d = isRowZone(zone) ? ev.clientX - sx : ev.clientY - sy;
      act(() => resizeSplit(a0, zone, index, d, length));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setResizing(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const zone = (z: DockZone) => {
    const ids = layout.zones[z];
    if (ids.length === 0) return null;
    const step = (d: number) => act((x, v) => resizeZone(x, z, x.zones[z].size + d, v, lowest(x, z, v)));
    const reset = () => act((x, v) => (rowFitOf(x, z, setup.config) && need.current[z] !== undefined ? fitRowZone(x, z, need.current[z] ?? 0, v, true) : resetZone(x, z, v, setup.config)));
    const grow = z === 'left' ? 'ArrowRight' : z === 'right' ? 'ArrowLeft' : z === 'top' ? 'ArrowDown' : 'ArrowUp';
    const shrink = z === 'left' ? 'ArrowLeft' : z === 'right' ? 'ArrowRight' : z === 'top' ? 'ArrowUp' : 'ArrowDown';
    return (
      <div data-dock-zone={z}>
        {ids.map((id, i) => (
          <Fragment key={`${z}:${id}`}>
            {i > 0 && (isFolded(a, id) || isFolded(a, ids[i - 1] ?? '')) ? (
              // Beside a folded window there is nothing to share: a gap, no border to drag.
              <div data-dock-gap={z} aria-hidden="true" />
            ) : i > 0 ? (
              <div
                data-dock-split={z}
                role="separator"
                aria-orientation={isRowZone(z) ? 'vertical' : 'horizontal'}
                aria-label={words.split}
                aria-valuenow={Math.round((a.windows[ids[i - 1] ?? '']?.share ?? 1) * 100)}
                tabIndex={-1}
                onPointerDown={splitDrag(z, i - 1)}
                onDoubleClick={() => act((x) => resetSplit(x, z))}
              />
            ) : null}
            <div data-dock-slot={id} data-dock-in={z} style={{ flex: isFolded(a, id) ? '0 0 auto' : `${a.windows[id]?.share ?? 1} 1 0px` }}>
              {frame(id, 'docked')}
            </div>
          </Fragment>
        ))}
        <div
          data-dock-grip={z}
          role="separator"
          aria-orientation={isRowZone(z) ? 'horizontal' : 'vertical'}
          aria-label={words.grip(z)}
          aria-valuenow={a.zones[z].size}
          tabIndex={0}
          onPointerDown={gripDrag(z)}
          onDoubleClick={reset}
          onKeyDown={(e) => {
            if (e.key === grow) step(16);
            else if (e.key === shrink) step(-16);
            else if (e.key === 'Home' || e.key === 'Enter') reset();
            else return;
            e.preventDefault();
          }}
        />
      </div>
    );
  };

  // At half width a side zone that still shows a narrow column is narrow too.
  const sizeVar = (z: DockZone) => {
    if (layout.zones[z].length === 0) return '0px';
    const size = narrow && (z === 'left' || z === 'right') ? Math.min(a.zones[z].size, DOCK_NARROW_COLUMN) : a.zones[z].size;
    return `${size}px`;
  };
  const panelSide = layout.panel ? a.windows[layout.panel]?.place : null;

  /** A rail's entries, a window's switch drawn as an item marked while the window is seen. */
  const railEntries = (slots: readonly DockRailSlot[]): RailEntry[] =>
    slots.flatMap((slot): RailEntry[] => {
      if (!('window' in slot)) return [slot];
      const w = windows.find((x) => x.id === slot.window);
      if (!w) return [];
      const item: RailItem = {
        id: w.id,
        label: w.switchLabel ?? w.title,
        icon: w.icon,
        marked: dock.isShown(w.id),
        onPress: () => toggle(w.id),
        section: slot.section,
        end: slot.end,
        data: { 'data-dock-toggle': w.id },
      };
      return [item];
    });
  const rail = (side: 'left' | 'right') =>
    rails ? (
      <Rail
        side={side}
        entries={railEntries(rails[side])}
        open={railsOpen[side]}
        onOpen={(o) => setRailOpen(side, o)}
        words={rails.words}
        foot={side === 'left' ? rails.foot : undefined}
        canOpen={!narrow}
      />
    ) : null;

  return (
    <div
      ref={root}
      data-dock-frame=""
      data-dock-narrow={narrow ? '' : undefined}
      data-dock-carrying={carry ? '' : undefined}
      data-dock-resizing={resizing ?? undefined}
    >
      <header data-dock-top="">
        {brand ? <div data-dock-brand="">{brand}</div> : null}
        <div data-dock-space="" />
        {end ? <div data-dock-end="">{end}</div> : null}
        <div data-dock-toggles="" role="group" aria-label={words.windows}>
          {windows.filter((w) => (w.switchAt ?? 'bar') === 'bar').map((w) => {
            const open = dock.isShown(w.id);
            return (
              <button
                key={w.id}
                type="button"
                data-dock-toggle={w.id}
                aria-pressed={open}
                title={words.toggle(w.switchLabel ?? w.title, open)}
                onClick={() => toggle(w.id)}
              >
                {w.icon}
                {w.switchShort ? (
                  <>
                    <span data-dock-toggle-word="">{w.switchLabel ?? w.title}</span>
                    <span data-dock-toggle-short="" aria-hidden="true">
                      {w.switchShort}
                    </span>
                  </>
                ) : (
                  (w.switchLabel ?? w.title)
                )}
              </button>
            );
          })}
          {toggleAfter}
        </div>
        {tail ? <div data-dock-tail="">{tail}</div> : null}
        <FullscreenButton words={words.fullscreen} />
      </header>
      {tabs ? <div data-dock-tabs="">{tabs}</div> : null}
      <div data-dock-body="">
      {rail('left')}
      <div
        ref={work}
        data-dock-work=""
        style={{ '--dock-left': sizeVar('left'), '--dock-right': sizeVar('right'), '--dock-top': sizeVar('top'), '--dock-bottom': sizeVar('bottom') } as CSSProperties}
        data-dock-narrow-column={narrow && (layout.zones.left.length > 0 || layout.zones.right.length > 0) ? '' : undefined}
        data-dock-full={dock.full ? '' : undefined}
      >
        {zone('top')}
        {zone('left')}
        <main data-dock-middle="" data-dock-middle-headed={middleHead !== undefined ? '' : undefined}>
          {middleHead !== undefined ? (
            <div data-dock-middle-head="">
              <div data-dock-middle-tools="">{middleHead}</div>
              <span data-dock-middle-buttons="">
                <MiddleFullButton dock={dock} />
              </span>
            </div>
          ) : null}
          <div data-dock-middle-body="">{middle}</div>
          {layout.large ? (
            <div data-dock-large-slot="" key={`large:${layout.large}`}>
              {frame(layout.large, 'large')}
            </div>
          ) : null}
        </main>
        {zone('right')}
        {zone('bottom')}
        {layout.panel ? (
          <div data-dock-panel={panelSide ?? ''} key={`panel:${layout.panel}`}>
            {frame(layout.panel, 'panel')}
          </div>
        ) : null}
        {carry?.target ? (
          <div data-dock-landing={carry.target} aria-hidden="true">
            <span>{words.landing[carry.target]}</span>
          </div>
        ) : null}
      </div>
      {rail('right')}
      </div>
      {over}
      <div data-dock-floating="">
        {layout.floating.map((id) => (
          <div key={`float:${id}`} data-dock-slot={id} data-dock-in="float">
            {frame(id, 'float')}
          </div>
        ))}
      </div>
      {status ? <footer data-dock-status="">{status}</footer> : null}
    </div>
  );
}
