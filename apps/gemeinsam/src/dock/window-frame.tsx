/**
 * A window of its own inside the app: the Baukasten, and later the Fahrplan and
 * the file preview, never open inside the page but in a frame with a title bar like every program —
 * — makes it small (a bar at the foot), □ fills the browser window, ⧉ moves it into a browser window
 * of its own (second screen), ✕ closes. The bar drags it; each of its four edges and four corners
 * resizes it (`data-window-edge`, the rule in `window-resize.ts`); several frames lie
 * over each other and the last one clicked comes to the top; small ones lie side by side at the foot
 * (`data-window-slot`). Place, size and mode are remembered per frame in this browser — a
 * convenience, so a failing storage changes nothing but the start.
 *
 * No frame ever lies under the app's first bar, where the fixed switch top right (layout, full
 * screen, light/dark) and the toggle „Ansicht | Baukasten“ stand: the layout says
 * how high that bar is (`--window-top` on :root); full size fills the browser window below it, and
 * dragging or a remembered place never brings the title bar above it.
 *
 * Like every shared part it draws no class and no colour: the layout's CSS reads `data-window`,
 * `data-window-mode` and the parts below, and the words come from the Gestaltung (`texte.window`).
 */
import { type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useDesign } from '../controls/design-core.js';
import { FoldSign, WindowHead } from '../controls/kit.js';
import { openWindowInClick, useOwnWindowCore } from '../controls/own-window.js';
import { resizeRect, WINDOW_EDGES, WINDOW_MIN, type WindowEdge } from './window-resize.js';

export type WindowMode = 'float' | 'max' | 'min' | 'popup';

export interface WindowRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/* ---------- Which frame lies on top ---------- */

let stack: string[] = [];
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
/** Bring a frame to the top (the last one clicked lies over the others). */
export function raiseWindow(id: string): void {
  if (stack[stack.length - 1] === id) return;
  stack = [...stack.filter((x) => x !== id), id];
  for (const l of listeners) l();
}
function dropWindow(id: string): void {
  stack = stack.filter((x) => x !== id);
  for (const l of listeners) l();
}

/* ---------- Small frames side by side ---------- */

/**
 * The frames that are small, in the order they were made small. Each gets its slot
 * (`data-window-slot`, `--window-slot`), so the layout puts them side by side at the foot instead of
 * on one spot; the next one moves up when one is restored or closed.
 */
let small: string[] = [];
function setSmall(id: string, on: boolean): void {
  const has = small.includes(id);
  if (on === has) return;
  small = on ? [...small, id] : small.filter((x) => x !== id);
  for (const l of listeners) l();
}

/* ---------- What each frame shows (for the toggle „Ansicht | Baukasten“) ---------- */

let modes: Readonly<Record<string, WindowMode>> = {};
function setModeOf(id: string, mode: WindowMode | null): void {
  if ((modes[id] ?? null) === mode) return;
  const next = { ...modes };
  if (mode === null) delete next[id];
  else next[id] = mode;
  modes = next;
  for (const l of listeners) l();
}

/** How the frame `id` shows now; null while no such frame is open. */
export function useWindowMode(id: string): WindowMode | null {
  return useSyncExternalStore(subscribe, () => modes[id] ?? null, () => modes[id] ?? null);
}

/* ---------- Made small from outside ---------- */

const controls = new Map<string, { minimize: () => void; restore: () => void; show: () => void }>();

/** The Baukasten's frame. */
export const KIT_WINDOW_ID = 'baukasten';
/** The Fahrplan's frame: made small when a station or a line opens its page. */
export const TRANSIT_WINDOW_ID = 'fahrplan';

/**
 * Make the frame `id` small (the bar at the foot), when it floats or fills the browser window: a
 * page opened from it in the main view must not lie under it. A frame in a browser
 * window of its own stays. False when no such frame is open.
 */
export function minimizeWindow(id: string): boolean {
  const c = controls.get(id);
  c?.minimize();
  return c !== undefined;
}

/** Bring the frame `id` back from small to what it was, and to the top; nothing when it is not small. */
export function restoreWindow(id: string): void {
  controls.get(id)?.restore();
}

/**
 * Show the frame `id`: back from small, to the top, and a frame in a browser window
 * of its own gets the focus there. False when no such frame is open.
 */
export function showWindow(id: string): boolean {
  const c = controls.get(id);
  c?.show();
  return c !== undefined;
}

/**
 * Give the page view back (the toggle's „Ansicht“): the frame `id` goes small, and so does every
 * frame that fills the browser window, since the page lies under it. A floating frame beside it and a
 * frame in a browser window of its own stay.
 */
export function windowsToView(id: string): void {
  minimizeWindow(id);
  for (const [other, mode] of Object.entries(modes)) if (other !== id && mode === 'max') minimizeWindow(other);
}

/* ---------- Kept below the app's first bar ---------- */

/**
 * How far from the top a frame starts at least: the layout's first bar with the fixed switch
 * (`--window-top` on :root, set by the layout's CSS); 0 when the layout sets none.
 */
export function windowTop(): number {
  const root = globalThis.document?.documentElement;
  if (!root) return 0;
  const raw = getComputedStyle(root).getPropertyValue('--window-top').trim() || root.style.getPropertyValue('--window-top').trim();
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/* ---------- Remembered place (per viewer, best effort) ---------- */

const KEY = (id: string) => `lvs.window.${id}`;
function recall(id: string): { mode: WindowMode; rect: WindowRect } | null {
  try {
    const raw = globalThis.localStorage?.getItem(KEY(id));
    if (!raw) return null;
    const v = JSON.parse(raw) as { mode?: WindowMode; rect?: WindowRect };
    if (!v.rect || typeof v.rect.x !== 'number') return null;
    // A browser window cannot be reopened without a click: it comes back floating.
    return { mode: v.mode === 'max' ? 'max' : 'float', rect: v.rect };
  } catch {
    return null;
  }
}
function remember(id: string, mode: WindowMode, rect: WindowRect): void {
  try {
    globalThis.localStorage?.setItem(KEY(id), JSON.stringify({ mode, rect }));
  } catch {
    /* storage blocked: the frame simply starts at its default next time */
  }
}

/** The default place: most of the browser window, below the app's head. */
export function defaultWindowRect(): WindowRect {
  const vw = globalThis.innerWidth || 1280;
  const vh = globalThis.innerHeight || 800;
  const y = Math.max(56, windowTop() + 4);
  return { x: Math.round(vw * 0.04), y, w: Math.round(vw * 0.92), h: Math.max(320, Math.round(vh - y - 40)) };
}

/**
 * Keep at least the title bar reachable when the browser window got smaller, and never above the
 * app's first bar: the bar's ✕ must not slide under the fixed switch top right.
 */
export function inView(r: WindowRect): WindowRect {
  const vw = globalThis.innerWidth || 1280;
  const vh = globalThis.innerHeight || 800;
  const top = windowTop();
  const w = Math.min(Math.max(WINDOW_MIN.w, r.w), vw);
  const h = Math.min(Math.max(WINDOW_MIN.h, r.h), Math.max(WINDOW_MIN.h, vh - top));
  return { w, h, x: Math.min(Math.max(0, r.x), Math.max(0, vw - 120)), y: Math.max(top, Math.min(r.y, vh - 40)) };
}

/**
 * A frame held by the dock of the frame (`dock-frame.tsx`): the dock decides where it
 * stands and remembers it (`lvs.dock.<frame>`), not the frame. In a zone or large it is drawn in the
 * flow, without a place of its own; floating it stands at `rect`. The dock's own buttons (left,
 * bottom, right, free, large) stand in the title bar instead of — and □; ⧉ (a browser window of its
 * own) and ✕ stay. A press on the title bar is the dock's (`onCarry`): it carries the frame to an edge.
 */
export interface WindowDock {
  held: 'docked' | 'large' | 'float' | 'panel';
  rect: WindowRect;
  onRect: (r: WindowRect) => void;
  /** The window's own tools, right after the title (`data-window-tools`). */
  tools?: ReactNode;
  /** The dock's buttons at the start of the group at the right (the places). */
  buttons: ReactNode;
  /** After ⧉ and before ✕ (Vollbild). */
  end?: ReactNode;
  /** Signs for ⧉ and ✕ in place of the shared text signs (the layout's line symbols). */
  signs?: { popOut?: ReactNode; close?: ReactNode };
  onCarry: (e: ReactPointerEvent<HTMLElement>) => void;
  /**
   * A window in a side column: the arrow before its name folds it to its head and opens it again
   * (`data-window-fold` with `aria-expanded`; `label` is its name while open and while folded). Folded,
   * the content stays mounted, hidden (`data-window-folded`).
   */
  fold?: { folded: boolean; onFold: () => void; label: { open: string; close: string } };
  /** No ⧉ in the group at the right (`DockWindowSpec.noPopOut`: Fahrplan and Baukasten, NF2). */
  noPopOut?: boolean;
  /** A double-click on the title bar, outside its buttons (the dock: Vollbild of a window that may be large). */
  onBarDoubleClick?: () => void;
}

export function WindowFrame({
  id,
  title,
  subject,
  onClose,
  children,
  initial,
  dock,
}: {
  /** Stable name: it keys the remembered place and the browser window. */
  id: string;
  title: string;
  /** What the window shows now, quiet after its name in the head (`WindowHead`). */
  subject?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  initial?: WindowRect;
  /** Held by the dock (see `WindowDock`); without it the frame behaves as it always did. */
  dock?: WindowDock;
}) {
  const { texts, services } = useDesign();
  const t = texts.window;
  const docked = useRef(dock !== undefined);
  docked.current = dock !== undefined;
  const start = useRef(dock ? null : recall(id));
  const [mode, setMode] = useState<WindowMode>(start.current?.mode ?? 'float');
  const [ownRect, setRect] = useState<WindowRect>(() => inView(start.current?.rect ?? initial ?? defaultWindowRect()));
  const rect = dock ? dock.rect : ownRect;
  const before = useRef<WindowMode>('float');
  const frame = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const order = useSyncExternalStore(subscribe, () => stack, () => stack);
  const z = Math.max(0, order.indexOf(id));
  const slot = Math.max(0, useSyncExternalStore(subscribe, () => small, () => small).indexOf(id));

  useEffect(() => {
    raiseWindow(id);
    return () => dropWindow(id);
  }, [id]);
  useEffect(() => {
    if (mode !== 'popup' && !docked.current) remember(id, mode, rect);
  }, [id, mode, rect]);
  useEffect(() => {
    setSmall(id, mode === 'min');
    return () => setSmall(id, false);
  }, [id, mode]);
  useEffect(() => {
    setModeOf(id, mode);
  }, [id, mode]);
  useEffect(() => () => setModeOf(id, null), [id]);
  const popupDoc = useRef<Window | null>(null);
  useEffect(() => {
    controls.set(id, {
      minimize: () =>
        setMode((m) => {
          // A frame the dock holds is never made small: its place is the dock's.
          if (m === 'min' || m === 'popup' || docked.current) return m;
          before.current = m;
          return 'min';
        }),
      restore: () => {
        setMode((m) => (m === 'min' ? before.current : m));
        raiseWindow(id);
      },
      show: () => {
        setMode((m) => (m === 'min' ? before.current : m));
        raiseWindow(id);
        popupDoc.current?.focus();
      },
    });
    return () => {
      controls.delete(id);
    };
  }, [id]);

  const popupName = `lvs-window-${id}`;
  const popupTarget = useOwnWindowCore(
    mode === 'popup',
    title,
    () => {
      services.reportMessage(t.blocked);
      setMode('float');
    },
    anchor,
    popupName,
    () => setMode('float'),
  );
  popupDoc.current = mode === 'popup' ? (popupTarget?.ownerDocument.defaultView ?? null) : null;

  const drag = (e: ReactPointerEvent<HTMLElement>) => {
    if (dock) {
      if (e.button === 0 && !(e.target as HTMLElement).closest('button')) dock.onCarry(e);
      return;
    }
    if (e.button !== 0 || mode !== 'float' || (e.target as HTMLElement).closest('button')) return;
    const view = e.currentTarget.ownerDocument.defaultView ?? window;
    const sx = e.clientX;
    const sy = e.clientY;
    const r0 = rect;
    const move = (ev: PointerEvent) => setRect(inView({ ...r0, x: r0.x + ev.clientX - sx, y: r0.y + ev.clientY - sy }));
    const up = () => {
      view.removeEventListener('pointermove', move);
      view.removeEventListener('pointerup', up);
    };
    view.addEventListener('pointermove', move);
    view.addEventListener('pointerup', up);
  };

  /**
   * Pulling an edge or a corner: the new place from `resizeRect` (the smallest size, the browser
   * window, the app's first bar). The handles are for the pointer only; with the keyboard the window
   * is made full size (□); CSS `resize` offers the keyboard nothing either.
   */
  const resize = (edge: WindowEdge) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || mode !== 'float') return;
    e.preventDefault();
    e.stopPropagation();
    const view = e.currentTarget.ownerDocument.defaultView ?? window;
    const sx = e.clientX;
    const sy = e.clientY;
    const r0 = rect;
    const bounds = { vw: view.innerWidth || 1280, vh: view.innerHeight || 800, top: windowTop() };
    const place = dock ? dock.onRect : setRect;
    const move = (ev: PointerEvent) => place(resizeRect(r0, edge, ev.clientX - sx, ev.clientY - sy, bounds));
    const up = () => {
      view.removeEventListener('pointermove', move);
      view.removeEventListener('pointerup', up);
    };
    view.addEventListener('pointermove', move);
    view.addEventListener('pointerup', up);
  };

  const toggleMax = () => setMode((m) => (m === 'max' ? 'float' : 'max'));
  const minimize = () => {
    before.current = mode === 'min' ? 'float' : mode;
    setMode('min');
  };

  const body = <div data-window-body="">{children}</div>;

  if (mode === 'popup') {
    // The content is drawn into the browser window; here only a line says where it went.
    return (
      <>
        <span ref={anchor} data-window-anchor="" hidden />
        <div data-window={id} data-window-mode="popup" role="status">
          <span>{t.inOwnWindow(title)}</span>
          <button type="button" data-window-back="" onClick={() => setMode('float')}>
            {t.backHere}
          </button>
          <button type="button" data-window-close="" aria-label={t.close} title={t.close} onClick={onClose}>
            {t.closeSign}
          </button>
        </div>
        {popupTarget ? createPortal(body, popupTarget) : null}
      </>
    );
  }

  if (dock) {
    const floating = dock.held === 'float';
    return (
      <>
        <span ref={anchor} data-window-anchor="" hidden />
        <div
          ref={frame}
          data-window={id}
          data-window-mode={dock.held}
          data-window-folded={dock.fold?.folded ? '' : undefined}
          role="region"
          aria-label={title}
          style={floating ? { left: rect.x, top: rect.y, width: rect.w, height: rect.h, zIndex: 70 + z } : undefined}
          onPointerDownCapture={() => raiseWindow(id)}
        >
          <div
            data-window-bar=""
            onPointerDown={drag}
            onDoubleClick={dock.onBarDoubleClick ? (e) => !(e.target as HTMLElement).closest('button') && dock.onBarDoubleClick?.() : undefined}
          >
            {dock.fold ? (
              <button
                type="button"
                data-window-fold=""
                aria-expanded={!dock.fold.folded}
                aria-label={dock.fold.folded ? dock.fold.label.open : dock.fold.label.close}
                title={dock.fold.folded ? dock.fold.label.open : dock.fold.label.close}
                onClick={dock.fold.onFold}
              >
                <FoldSign open={!dock.fold.folded} />
              </button>
            ) : null}
            <WindowHead name={title} {...(subject ? { subject } : {})} />
            {dock.tools ? <span data-window-tools="">{dock.tools}</span> : <span data-window-space="" />}
            <span data-window-buttons="">
              {dock.buttons}
              {dock.noPopOut ? null : (
                <button
                  type="button"
                  data-window-popout=""
                  aria-label={t.popOut}
                  title={t.popOut}
                  onClick={() => {
                    openWindowInClick(popupName);
                    setMode('popup');
                  }}
                >
                  {dock.signs?.popOut ?? t.popOutSign}
                </button>
              )}
              {dock.end}
              <button type="button" data-window-close="" aria-label={t.close} title={t.close} onClick={onClose}>
                {dock.signs?.close ?? t.closeSign}
              </button>
            </span>
          </div>
          <div data-window-content="" hidden={dock.fold?.folded || undefined}>
            {body}
          </div>
          {floating ? WINDOW_EDGES.map((edge) => <div key={edge} data-window-edge={edge} aria-hidden="true" onPointerDown={resize(edge)} />) : null}
        </div>
      </>
    );
  }

  return (
    <>
      <span ref={anchor} data-window-anchor="" hidden />
      <div
        ref={frame}
        data-window={id}
        data-window-mode={mode}
        {...(mode === 'min' ? { 'data-window-slot': slot } : {})}
        role="dialog"
        aria-label={title}
        style={
          mode === 'float'
            ? { left: rect.x, top: rect.y, width: rect.w, height: rect.h, zIndex: 70 + z }
            : mode === 'min'
              ? ({ zIndex: 70 + z, '--window-slot': slot } as CSSProperties)
              : { zIndex: 70 + z }
        }
        onPointerDownCapture={() => raiseWindow(id)}
      >
        <div data-window-bar="" onPointerDown={drag} onDoubleClick={(e) => !(e.target as HTMLElement).closest('button') && toggleMax()}>
          <WindowHead name={title} {...(subject ? { subject } : {})} />
          {/* The same head as a docked window: the space pushes the group of buttons (✕ last) to the right. */}
          <span data-window-space="" />
          <span data-window-buttons="">
            {mode === 'min' ? (
              <button type="button" data-window-restore="" aria-label={t.restore} title={t.restore} onClick={() => setMode(before.current)}>
                {t.maximizeSign}
              </button>
            ) : (
              <>
                <button type="button" data-window-minimize="" aria-label={t.minimize} title={t.minimize} onClick={minimize}>
                  {t.minimizeSign}
                </button>
                <button type="button" data-window-maximize="" aria-label={mode === 'max' ? t.unmaximize : t.maximize} title={mode === 'max' ? t.unmaximize : t.maximize} aria-pressed={mode === 'max'} onClick={toggleMax}>
                  {mode === 'max' ? t.unmaximizeSign : t.maximizeSign}
                </button>
                <button
                  type="button"
                  data-window-popout=""
                  aria-label={t.popOut}
                  title={t.popOut}
                  onClick={() => {
                    openWindowInClick(popupName);
                    setMode('popup');
                  }}
                >
                  {t.popOutSign}
                </button>
              </>
            )}
            <button type="button" data-window-close="" aria-label={t.close} title={t.close} onClick={onClose}>
              {t.closeSign}
            </button>
          </span>
        </div>
        {/* Small keeps the content mounted (its state stays), only hidden. */}
        <div data-window-content="" hidden={mode === 'min' || undefined}>
          {body}
        </div>
        {/* The edges and corners that resize a floating frame; the layout's CSS places them and sets the cursor. */}
        {mode === 'float' ? WINDOW_EDGES.map((edge) => <div key={edge} data-window-edge={edge} aria-hidden="true" onPointerDown={resize(edge)} />) : null}
      </div>
    </>
  );
}
