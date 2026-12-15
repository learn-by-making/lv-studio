/**
 * Dragging the edge of a table's column (NF5e, Befund 25): the edge stays under the pointer, as the
 * division between two windows does. One helper for every table with widths to drag (the LV grid, the
 * Offene Punkte, the Positionsfächer).
 *
 * Why an edge jumped: those tables fill their box, and one or two columns without a width of their own
 * (Kurztext, Langtext, „Punkt / Frage“, „Werte“) take what is left. A column standing right of such a
 * column could only grow to the left (the column that takes the rest gave way, the dragged edge stayed),
 * and with no such column left the browser spread the room over every column, so the edge moved by a part
 * of the pointer's way. The rule here: a drag sets the dragged column's width; every column that takes the
 * rest and stands left of the dragged edge keeps the width it is drawn with, so nothing left of the edge
 * moves. A column that takes the rest right of the edge gives way; when none is left, the table is as wide
 * as its columns (`fixedTableWidth`) and grows or shrinks at its right, as a spreadsheet does.
 *
 * The pure part (`columnWidthAt`, `columnDrag`, `fixedTableWidth`) is unit-tested; `startColumnDrag` is the
 * pointer's plumbing: the pointer is captured, the moves are taken once per frame, Escape or a cancelled
 * pointer gives the widths back, and a press without a move sets nothing.
 */

/** A column's width after its edge was dragged `dx` px from `start`: whole pixels, never below `least`, never above `most`. */
export function columnWidthAt(
  start: number,
  dx: number,
  least: number,
  most = Number.POSITIVE_INFINITY,
): number {
  return Math.min(most, Math.max(least, Math.round(start + dx)));
}

export interface ColumnDragInput {
  /** The columns drawn, left to right, by key. */
  order: readonly string[];
  /** Their widths as drawn when the edge was pressed (px), by key. */
  start: Readonly<Record<string, number>>;
  /** The columns that take what is left of the table's width (no width of their own now). */
  flexible: readonly string[];
  /** The column whose right edge is dragged. */
  key: string;
  /** The pointer's way since the press (px). */
  dx: number;
  least: number;
  most?: number;
}

/**
 * The widths a drag sets, by key: the dragged column's (`columnWidthAt`), and the drawn width of every
 * column that takes the rest and stands left of the dragged edge, so it stops giving way. A column that
 * takes the rest right of the edge is left out: it gives the room.
 */
export function columnDrag(i: ColumnDragInput): Record<string, number> {
  const at = i.order.indexOf(i.key);
  const most = i.most ?? Number.POSITIVE_INFINITY;
  const out: Record<string, number> = {};
  for (const k of i.flexible) {
    const where = i.order.indexOf(k);
    if (k === i.key || where < 0 || where > at) continue;
    out[k] = columnWidthAt(i.start[k] ?? i.least, 0, i.least, most);
  }
  out[i.key] = columnWidthAt(i.start[i.key] ?? i.least, i.dx, i.least, most);
  return out;
}

/**
 * The table's own width when every column has one (no column takes what is left): their sum, so the
 * browser spreads no room over them; null while a column takes the rest (the table fills its box).
 */
export function fixedTableWidth(widths: readonly (number | null | undefined)[]): number | null {
  let sum = 0;
  for (const w of widths) {
    if (w == null) return null;
    sum += w;
  }
  return sum;
}

/** What a table does while its edge is dragged. */
export interface ColumnDragHandlers {
  /** The pointer's way since the press, at most once per frame. */
  move: (dx: number) => void;
  /** The pointer was let go after it moved: keep the widths of the last way. */
  end: (dx: number) => void;
  /** Escape, a cancelled pointer, or let go without a move: give the widths back. */
  cancel: () => void;
}

/**
 * Follow the pointer pressed on a column's edge (`e`, a pointer-down on the grip). Only the main button;
 * the event goes no further (the head's click does not take it). The grip keeps the pointer while it is
 * pressed, so the edge follows outside the table and outside the window too.
 */
export function startColumnDrag(
  e: {
    button: number;
    clientX: number;
    pointerId: number;
    currentTarget: EventTarget | null;
    preventDefault(): void;
    stopPropagation(): void;
  },
  on: ColumnDragHandlers,
): void {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const grip = e.currentTarget as HTMLElement | null;
  const view = grip?.ownerDocument?.defaultView ?? (typeof window === 'undefined' ? null : window);
  if (!grip || !view) return;
  const x0 = e.clientX;
  let dx = 0;
  let moved = false;
  let frame: number | null = null;
  try {
    grip.setPointerCapture?.(e.pointerId);
  } catch {
    /* a pointer that is gone already: the listeners on the window still follow */
  }
  const flush = () => {
    frame = null;
    on.move(dx);
  };
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== undefined && e.pointerId !== undefined && ev.pointerId !== e.pointerId)
      return;
    dx = ev.clientX - x0;
    if (dx !== 0) moved = true;
    if (!moved) return;
    if (typeof view.requestAnimationFrame !== 'function') flush();
    else if (frame === null) frame = view.requestAnimationFrame(flush);
  };
  const stop = () => {
    if (frame !== null) view.cancelAnimationFrame?.(frame);
    frame = null;
    view.removeEventListener('pointermove', move);
    view.removeEventListener('pointerup', up);
    view.removeEventListener('pointercancel', cancel);
    view.removeEventListener('keydown', key, true);
    try {
      grip.releasePointerCapture?.(e.pointerId);
    } catch {
      /* released already */
    }
  };
  const up = (ev: PointerEvent) => {
    if (ev.clientX !== undefined) dx = ev.clientX - x0;
    if (dx !== 0) moved = true;
    stop();
    if (moved) on.end(dx);
    else on.cancel();
  };
  const cancel = () => {
    stop();
    on.cancel();
  };
  const key = (ev: KeyboardEvent) => {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation();
    cancel();
  };
  view.addEventListener('pointermove', move);
  view.addEventListener('pointerup', up);
  view.addEventListener('pointercancel', cancel);
  view.addEventListener('keydown', key, true);
}
