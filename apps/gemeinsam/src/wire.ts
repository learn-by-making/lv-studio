/**
 * Drawing a wire out of a port and letting go (0058), once for both layouts. The layout
 * draws the loose wire (`bewegen`, `ende`); where it ends is decided here:
 *
 * - on a port of the other side: that wire, of the kind it was drawn from — whether it fits is
 *   `connectionProblem()`'s answer, shown by the layout; drawn from a free plug, of the kind
 *   of the port it reaches, and a free plug at either end takes that kind (`plug` in the answer);
 * - on a block's body: nothing (which port was meant is not ours to guess);
 * - anywhere else on the canvas: the create dialog, from that wire's end and kind.
 *
 * A press that does not move is a click, and the port's own click (arming) handles it.
 */
import type { PlugEnd, PortKind } from '@lv-studio/workflow';
import type { Port } from './create.js';

export interface WireStart {
  /** Instance id of the block the wire leaves. */
  block: string;
  /** The kind drawn from; missing when it leaves a free plug. */
  port?: PortKind;
  /** The plug it leaves, when that is free. */
  plug?: number;
  /** `aus`: drawn out of an output; `ein`: drawn back out of an input. */
  page: 'aus' | 'ein';
}

export interface WireAction {
  /** The pointer moved: draw the loose wire to this point (client coordinates). */
  move: (x: number, y: number) => void;
  /** Let go: remove the loose wire. Called before `verbinden` or `dialog`. */
  end: () => void;
  /** `plug`: the free plug at one end, which takes the kind first. */
  connect: (from: string, to: string, port: PortKind, plug?: PlugEnd) => void;
  /** Both ends free, or nothing says which kind: the reason. */
  refuse?: (reason: string) => void;
  dialog: (port: Port) => void;
}

/** Pixels the pointer has to travel before a press is a drag rather than a click. */
const THRESHOLD = 4;

let dragged = false;

/** True once after a drag ended, so the port's click that follows it does nothing. */
export function wireWasDragged(): boolean {
  const was = dragged;
  dragged = false;
  return was;
}

/** Where a wire let go at `ziel` ends. Pure, so it is tested without pointer events. */
export function wireTarget(
  start: WireStart,
  target: Element | null,
):
  | { kind: 'verbinden'; from: string; to: string; port?: PortKind; plug?: PlugEnd }
  | { kind: 'dialog'; port: Port }
  | { kind: 'nichts' } {
  const attr = start.page === 'aus' ? 'data-port-in' : 'data-port-out';
  const port = target?.closest(`[${attr}]`);
  const other = port?.getAttribute(attr);
  if (other) {
    // The kind of the port reached, where it has one (`data-kind`); a free plug has none.
    const reached = (port?.getAttribute('data-kind') ?? undefined) as PortKind | undefined;
    const freePlug = port?.hasAttribute('data-plug-free') ? Number(port.getAttribute('data-plug')) : undefined;
    const wire = start.page === 'aus' ? { from: start.block, to: other } : { from: other, to: start.block };
    const plug: PlugEnd | undefined =
      start.plug !== undefined && start.port === undefined
        ? { block: start.block, side: start.page === 'aus' ? 'out' : 'in', plug: start.plug }
        : freePlug !== undefined && Number.isFinite(freePlug)
          ? { block: other, side: start.page === 'aus' ? 'in' : 'out', plug: freePlug }
          : undefined;
    const kind = start.port ?? reached;
    if (!plug && kind === undefined) return { kind: 'verbinden', ...wire };
    return { kind: 'verbinden', ...wire, ...(kind ? { port: kind } : {}), ...(plug ? { plug } : {}) };
  }
  if (target?.closest('[data-node]')) return { kind: 'nichts' };
  // From a free plug nothing says which kind: no create dialog.
  if (start.port === undefined) return { kind: 'nichts' };
  return {
    kind: 'dialog',
    port: start.page === 'aus' ? { from: start.block, port: start.port } : { to: start.block, port: start.port },
  };
}

/** Why a wire between two free plugs cannot be made. */
export const BOTH_FREE = 'Beide Enden sind freie Stecker: erst eines mit einem Baustein verbinden, dann hat es eine Art.';

/** Start following the pointer from a port's `pointerdown`. */
export function dragWire(
  e: { clientX: number; clientY: number; button?: number; currentTarget?: EventTarget | null },
  start: WireStart,
  h: WireAction,
): void {
  if (e.button !== undefined && e.button !== 0) return;
  dragged = false;
  // The graph may be drawn in a browser window of its own: follow the pointer there.
  const doc = (e.currentTarget instanceof Node ? e.currentTarget.ownerDocument : null) ?? document;
  const view = doc.defaultView ?? window;
  const sx = e.clientX;
  const sy = e.clientY;
  let drags = false;
  const move = (ev: PointerEvent) => {
    if (!drags && Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) <= THRESHOLD) return;
    drags = true;
    h.move(ev.clientX, ev.clientY);
  };
  const lot = (ev: PointerEvent) => {
    view.removeEventListener('pointermove', move);
    view.removeEventListener('pointerup', lot);
    if (!drags) return;
    // Only the click the browser sends right after this release is swallowed; a wire let go
    // elsewhere gets no click, and the next press must not lose its own.
    dragged = true;
    setTimeout(() => {
      dragged = false;
    }, 0);
    h.end();
    // A touch keeps its pointer on the element it started on, so ask what lies under the point.
    const below =
      typeof doc.elementFromPoint === 'function' ? doc.elementFromPoint(ev.clientX, ev.clientY) : null;
    const z = wireTarget(start, below ?? (ev.target instanceof Element ? ev.target : null));
    if (z.kind === 'verbinden') {
      if (z.port) h.connect(z.from, z.to, z.port, z.plug);
      else h.refuse?.(BOTH_FREE);
    }
    else if (z.kind === 'dialog') h.dialog(z.port);
  };
  view.addEventListener('pointermove', move);
  view.addEventListener('pointerup', lot);
}
