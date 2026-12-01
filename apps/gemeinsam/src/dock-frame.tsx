/**
 * The frame around the middle („the dock and the shell“): a top bar with one button per
 * window and the full screen, a slot for the tabs, the middle, four zones (left, right, top — package
 * A — and bottom) and floating windows — all drawn from the arrangement of `dock.ts`, which says where
 * each window is.
 *
 * - A window is the shared `WindowFrame`, held by the dock (`WindowDock`): in a zone, floating, as a
 *   panel at half width, or large over the middle. Its title line carries, after the title, the
 *   window's own controls (`DockWindowContent.bar`), then the dock's buttons (groß, and the places the
 *   window may have: oben, links, unten, rechts, frei), ⧉ (a browser window of its own, for a second
 *   screen) and ✕. A window that stays a narrow column (`narrowColumn`) keeps its side zone at half
 *   width, narrowed to `DOCK_NARROW_COLUMN` (`data-dock-narrow-column` on the work area).
 * - The top bar: the layout's `brand` at the left; at the right `end` (notes, open items, the search),
 *   the window buttons, `tail` (light/dark) and the full-screen sign, always there. Under the work
 *   area the layout's `status` line.
 * - Its title line carries it as well: while carried, the edge it would land at shows itself
 *   (`data-dock-landing`); let go there, it docks; let go in the middle, it floats.
 * - A zone's inner border and the border between two windows in one zone are dragged; a double-click
 *   resets them. The keyboard moves a border with the arrow keys.
 * - Below `DOCK_NARROW_BELOW` the side windows lie over the middle as a panel, one at a time, closed
 *   by × or Escape. Escape also brings a large window back.
 * - The arrangement is remembered in this browser (`localStorage`, the layout's key); what no longer
 *   fits the screen is repaired on reading and said once (`onMessage`).
 *
 * Like every shared part it writes no class, no colour and no word: everything is `data-*`, and the
 * words come from the layout (`DockWords`). Sizes are geometry and stand inline as custom properties
 * (`--dock-left`, `--dock-right`, `--dock-bottom`) for the layout's CSS. Motion is the layout's CSS
 * too: a window is mounted anew where it lands, so an entrance animation runs on docking and opening
 * only; `data-dock-input="key"` says the last input was the keyboard, `data-dock-ready` that the
 * first paint is over, and `data-dock-enter` on the place a window was mounted at that it came after
 * the first paint and from the pointer (decided once, at mounting).
 */
import {
  type CSSProperties,
  Fragment,
  type HTMLAttributes,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  closeWindow,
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
  toggleLarge,
  toggleWindow,
  writeArrangement,
  zoneMax,
  zoneMin,
} from './dock.js';
import { WindowFrame } from './window-frame.js';

/** The words of the frame, from the layout. */
export interface DockWords {
  /** The accessible name of the group of window buttons in the top bar. */
  windows: string;
  /** The tooltip of a window button. */
  toggle: (title: string, open: boolean) => string;
  /** Names and signs of the title line's buttons (only the places the window may have are offered). */
  to: Record<DockSpot, { label: string; sign: string }>;
  large: { label: string; sign: string };
  unlarge: { label: string; sign: string };
  /** × of a panel at half width: closes the panel, the window keeps its place. */
  closePanel: string;
  /** A zone's border: its accessible name. */
  grip: (zone: DockZone) => string;
  /** The border between two windows in a zone. */
  split: string;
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
  content: ReactNode;
  /** Controls of the window's own in its title line, right after the title (e.g. the Fahrplan's „Legende“). */
  bar?: ReactNode;
  /** The word on its switch in the top bar, where it differs from the title („Stationen“ for „LV-Erstellung“). */
  switchLabel?: string;
  /**
   * A short form of the switch's word for a narrow bar (optional): drawn beside the word as
   * `data-dock-toggle-short`, hidden from a screen reader; the layout's CSS chooses which is seen. The
   * switch's name stays the full word.
   */
  switchShort?: string;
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
      const next = toggleWindow(a, id, viewRef.current, setup.config);
      setArrangement(next);
      if (narrowRef.current && isSide(next, id, columns)) setPanel(id);
    },
    [columns, setup.config],
  );
  const show = useCallback(
    (id: string) => {
      const a = current.current;
      const w = a.windows[id];
      if (!w) return;
      const next = w.place === 'closed' ? toggleWindow(a, id, viewRef.current, setup.config) : a;
      if (next !== a) setArrangement(next);
      if (narrowRef.current && isSide(next, id, columns)) setPanel(id);
    },
    [columns, setup.config],
  );
  const isShown = (id: string) => {
    const w = arrangement.windows[id];
    if (!w || w.place === 'closed') return false;
    return !(narrow && isSide(arrangement, id, columns)) || panel === id;
  };
  return { setup, arrangement, view, narrow, panel, repairs: first.repairs, act, setPanel, toggle, show, isShown, setTop };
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
 * (the layout's CSS makes the window a row, „Stationen“ at the top or bottom), the title line as well.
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

/**
 * Where a window is mounted (a zone's slot, floating, a panel, large). Whether it enters with motion is
 * decided once, when it is mounted: after the first paint and from the pointer (`data-dock-enter`). A
 * later key press or click changes nothing, so an entrance is never replayed (before, the
 * first click after any key press slid every docked window in again).
 */
function Mounted({ root, children, ...rest }: { root: RefObject<HTMLDivElement | null>; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  const [enter] = useState(() => {
    const r = root.current;
    return r?.hasAttribute('data-dock-ready') && r.getAttribute('data-dock-input') !== 'key' ? '' : undefined;
  });
  return (
    <div {...rest} data-dock-enter={enter}>
      {children}
    </div>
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
  onMessage,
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
  /** Says a sentence to the planner (the layout's message line). */
  onMessage?: (text: string) => void;
}) {
  const { arrangement: a, narrow, panel, act, setPanel, toggle, setup } = dock;
  const words = setup.words;
  const root = useRef<HTMLDivElement>(null);
  const work = useRef<HTMLDivElement>(null);
  const [carry, setCarry] = useState<Carry | null>(null);
  const [resizing, setResizing] = useState<'col' | 'row' | null>(null);
  const layout = dockLayout(a, narrow, panel, setup.config);
  const columns = narrowColumns(setup.config);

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
   * A top or bottom zone that holds only a window following its content (`fitsRow`, „Stationen“ in two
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

  // No entrance while the page is first drawn.
  useEffect(() => {
    let b = 0;
    const a1 = requestAnimationFrame(() => {
      b = requestAnimationFrame(() => root.current?.setAttribute('data-dock-ready', ''));
    });
    return () => {
      cancelAnimationFrame(a1);
      cancelAnimationFrame(b);
    };
  }, []);

  // Escape: a large window comes back, then a panel closes.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (dock.arrangement.large) act((x) => ({ ...x, large: null }));
      else if (dock.panel) setPanel(null);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [dock.arrangement.large, dock.panel, act, setPanel]);

  const input = (how: 'key' | 'pointer') => () => {
    if (root.current?.getAttribute('data-dock-input') !== how) root.current?.setAttribute('data-dock-input', how);
  };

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

  /**
   * The title line after the title: the window's own controls, then large, then the places the window
   * may have (`DockWindowSpec.places`) in the order top, left, bottom, right, float (⧉ and ✕ follow).
   */
  const buttons = (id: string) => {
    const w = a.windows[id];
    const spec = setup.config.windows.find((s) => s.id === id);
    const large = a.large === id;
    const own = windows.find((x) => x.id === id)?.bar;
    return (
      <>
        {own ? <span data-dock-window-bar={id}>{own}</span> : null}
        {spec?.canBeLarge ? (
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
        ) : null}
        {(['top', 'left', 'bottom', 'right', 'float'] as const).filter((to) => placesOf(setup.config, id).includes(to)).map((to) => (
          <button
            key={to}
            type="button"
            data-dock-to={to}
            aria-pressed={w?.place === to}
            aria-label={words.to[to].label}
            title={words.to[to].label}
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
    return (
      <WindowFrame
        id={id}
        title={win.title}
        onClose={() => {
          if (held === 'panel') setPanel(null);
          else act((x) => closeWindow(x, id, setup.config));
        }}
        dock={{
          held,
          rect: w.rect,
          onRect: (r) => act((x, v) => setFloatRect(x, id, r, v)),
          buttons: buttons(id),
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
    const reset = () => act((x, v) => (rowFitOf(x, z, setup.config) && need.current[z] !== undefined ? fitRowZone(x, z, need.current[z] ?? 0, v, true) : resetZone(x, z, v)));
    const grow = z === 'left' ? 'ArrowRight' : z === 'right' ? 'ArrowLeft' : z === 'top' ? 'ArrowDown' : 'ArrowUp';
    const shrink = z === 'left' ? 'ArrowLeft' : z === 'right' ? 'ArrowRight' : z === 'top' ? 'ArrowUp' : 'ArrowDown';
    return (
      <div data-dock-zone={z}>
        {ids.map((id, i) => (
          <Fragment key={`${z}:${id}`}>
            {i > 0 ? (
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
            <Mounted root={root} data-dock-slot={id} data-dock-in={z} style={{ flex: `${a.windows[id]?.share ?? 1} 1 0px` }}>
              {frame(id, 'docked')}
            </Mounted>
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

  return (
    <div
      ref={root}
      data-dock-frame=""
      data-dock-narrow={narrow ? '' : undefined}
      data-dock-carrying={carry ? '' : undefined}
      data-dock-resizing={resizing ?? undefined}
      onKeyDownCapture={input('key')}
      onPointerDownCapture={input('pointer')}
    >
      <header data-dock-top="">
        {brand ? <div data-dock-brand="">{brand}</div> : null}
        <div data-dock-space="" />
        {end ? <div data-dock-end="">{end}</div> : null}
        <div data-dock-toggles="" role="group" aria-label={words.windows}>
          {windows.map((w) => {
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
        </div>
        {tail ? <div data-dock-tail="">{tail}</div> : null}
        <FullscreenButton words={words.fullscreen} />
      </header>
      {tabs ? <div data-dock-tabs="">{tabs}</div> : null}
      <div
        ref={work}
        data-dock-work=""
        style={{ '--dock-left': sizeVar('left'), '--dock-right': sizeVar('right'), '--dock-top': sizeVar('top'), '--dock-bottom': sizeVar('bottom') } as CSSProperties}
        data-dock-narrow-column={narrow && (layout.zones.left.length > 0 || layout.zones.right.length > 0) ? '' : undefined}
      >
        {zone('top')}
        {zone('left')}
        <main data-dock-middle="">
          <div data-dock-middle-body="">{middle}</div>
          {layout.large ? (
            <Mounted root={root} data-dock-large-slot="" key={`large:${layout.large}`}>
              {frame(layout.large, 'large')}
            </Mounted>
          ) : null}
        </main>
        {zone('right')}
        {zone('bottom')}
        {layout.panel ? (
          <Mounted root={root} data-dock-panel={panelSide ?? ''} key={`panel:${layout.panel}`}>
            {frame(layout.panel, 'panel')}
          </Mounted>
        ) : null}
        {carry?.target ? (
          <div data-dock-landing={carry.target} aria-hidden="true">
            <span>{words.landing[carry.target]}</span>
          </div>
        ) : null}
      </div>
      <div data-dock-floating="">
        {layout.floating.map((id) => (
          <Mounted root={root} key={`float:${id}`} data-dock-slot={id} data-dock-in="float">
            {frame(id, 'float')}
          </Mounted>
        ))}
      </div>
      {status ? <footer data-dock-status="">{status}</footer> : null}
    </div>
  );
}
