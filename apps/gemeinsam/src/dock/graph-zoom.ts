/**
 * Zoom and pan of the Baukasten graphs, on every level and in every layout:
 * Ctrl + mouse wheel zooms around the pointer (as in CAD programs), the middle mouse button or
 * Space + drag moves the view.
 *
 * It works on the plane (the element that holds the nodes) and its scrolling parent, and touches
 * nothing else: the plane gets `transform: scale(…)`, the scroll extent follows the transformed
 * box by itself. The scale is one value for the whole session, so a level entered later is drawn
 * as the one just left. Code that measures inside a plane (wires, drag) divides by
 * `planeScale()` — positions stay in the plane's own, unscaled units.
 */
import { type RefObject, useEffect, useRef } from 'react';

export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 2.5;

let current = 1;
/** When the last pan with the middle button moved, so its release is not read as a click. */
let pannedAt = 0;

/** How much the plane around `el` is scaled (1 when it is not). */
export function planeScale(el: Element | null): number {
  if (!(el instanceof HTMLElement) || el.offsetWidth === 0) return 1;
  const s = el.getBoundingClientRect().width / el.offsetWidth;
  return Number.isFinite(s) && s > 0 ? s : 1;
}

/** True just after a pan moved the view: a middle-button click that ends one is no click. */
export function wasPanned(): boolean {
  return Date.now() - pannedAt < 400;
}

export function clampZoom(z: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
}

const EDITABLE = 'input, textarea, select, button, [contenteditable="true"], [data-erstelldialog], [data-knoten-parameter]';

function applyScale(plane: HTMLElement, z: number): void {
  plane.style.transformOrigin = '0 0';
  plane.style.transform = z === 1 ? '' : `scale(${z})`;
  plane.setAttribute('data-zoom', String(Math.round(z * 100) / 100));
}

/**
 * Hook for one graph: pass the ref of its plane. The scrolling parent gets the wheel and the pan.
 * `host` overrides the scrolling element when it is not the plane's parent.
 */
export function useGraphZoom(plane: RefObject<HTMLElement | null>, host?: RefObject<HTMLElement | null>): void {
  const installed = useRef<{ el: HTMLElement; box: HTMLElement; off: () => void } | null>(null);
  // The plane may appear after the first render (an empty level draws none): look again each time,
  // install once per element.
  useEffect(() => {
    const el = plane.current;
    const box = host?.current ?? el?.parentElement;
    if (!el || !box || (installed.current?.el === el && installed.current.box === box)) return;
    installed.current?.off();
    const doc = box.ownerDocument;
    applyScale(el, current);

    const zoomAt = (next: number, mx: number, my: number) => {
      const before = current;
      const z = clampZoom(next);
      if (z === before) return;
      // The plane point under the pointer stays under it.
      const px = (box.scrollLeft + mx) / before;
      const py = (box.scrollTop + my) / before;
      current = z;
      applyScale(el, z);
      box.scrollLeft = px * z - mx;
      box.scrollTop = py * z - my;
    };

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = box.getBoundingClientRect();
      zoomAt(current * Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };

    let space = false;
    let over = false;
    const setCursor = (on: boolean) => {
      box.style.cursor = on ? 'grab' : '';
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !over || e.ctrlKey || e.altKey || e.metaKey) return;
      if ((e.target as Element | null)?.closest?.(EDITABLE)) return;
      e.preventDefault();
      space = true;
      setCursor(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      space = false;
      setCursor(false);
    };
    const onEnter = () => {
      over = true;
    };
    const onLeave = () => {
      over = false;
      space = false;
      setCursor(false);
    };

    const onPointerDown = (e: PointerEvent) => {
      const middle = e.button === 1;
      if (!middle && !(e.button === 0 && space)) return;
      e.preventDefault();
      e.stopPropagation();
      const sx = e.clientX;
      const sy = e.clientY;
      const sl = box.scrollLeft;
      const st = box.scrollTop;
      let moved = false;
      box.style.cursor = 'grabbing';
      const move = (ev: PointerEvent) => {
        if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 3) moved = true;
        box.scrollLeft = sl - (ev.clientX - sx);
        box.scrollTop = st - (ev.clientY - sy);
      };
      const up = () => {
        doc.removeEventListener('pointermove', move);
        doc.removeEventListener('pointerup', up);
        doc.removeEventListener('pointercancel', up);
        if (moved && middle) pannedAt = Date.now();
        setCursor(space);
      };
      doc.addEventListener('pointermove', move);
      doc.addEventListener('pointerup', up);
      doc.addEventListener('pointercancel', up);
    };
    // The browser's autoscroll on the middle button would fight the pan.
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 1) e.preventDefault();
    };

    box.addEventListener('wheel', onWheel, { passive: false });
    box.addEventListener('pointerdown', onPointerDown, true);
    box.addEventListener('mousedown', onMouseDown, true);
    box.addEventListener('pointerenter', onEnter);
    box.addEventListener('pointerleave', onLeave);
    doc.addEventListener('keydown', onKeyDown);
    doc.addEventListener('keyup', onKeyUp);
    const off = () => {
      box.removeEventListener('wheel', onWheel);
      box.removeEventListener('pointerdown', onPointerDown, true);
      box.removeEventListener('mousedown', onMouseDown, true);
      box.removeEventListener('pointerenter', onEnter);
      box.removeEventListener('pointerleave', onLeave);
      doc.removeEventListener('keydown', onKeyDown);
      doc.removeEventListener('keyup', onKeyUp);
      setCursor(false);
    };
    installed.current = { el, box, off };
  });
  useEffect(
    () => () => {
      installed.current?.off();
      installed.current = null;
    },
    [],
  );
}
