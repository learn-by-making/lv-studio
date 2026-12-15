// @vitest-environment jsdom
/**
 * Dragging a column's edge (NF5e, Befund 25): the pointer's way becomes the width, clamped, and the
 * columns that take what is left stop giving way left of the edge, so the edge stays under the pointer.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { columnDrag, columnWidthAt, fixedTableWidth, startColumnDrag } from './column-drag.js';

describe('the width under the pointer', () => {
  it('is the start plus the pointer’s way, in whole pixels', () => {
    expect(columnWidthAt(80, 1, 40, 1200)).toBe(81);
    expect(columnWidthAt(80, 5, 40, 1200)).toBe(85);
    expect(columnWidthAt(80, -12, 40, 1200)).toBe(68);
    expect(columnWidthAt(80.4, 0.4, 40)).toBe(81);
  });

  it('every small step moves it by that step: no snapping, no jump', () => {
    const seen = Array.from({ length: 30 }, (_, i) => columnWidthAt(100, i + 1, 40, 1200) - 100);
    expect(seen).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
  });

  it('stops at the least and the most width and stays there', () => {
    expect(columnWidthAt(80, -60, 40, 1200)).toBe(40);
    expect(columnWidthAt(80, -500, 40, 1200)).toBe(40);
    expect(columnWidthAt(1190, 50, 40, 1200)).toBe(1200);
    expect(columnWidthAt(80, 5000, 40)).toBe(5080);
  });
});

describe('what a drag sets', () => {
  const order = ['oz', 'short', 'qty', 'unit', 'gp'];
  const start = { oz: 112, short: 290.4, qty: 80, unit: 40, gp: 90 };

  it('left of the column that takes the rest: only the dragged column, the rest gives way', () => {
    expect(columnDrag({ order, start, flexible: ['short'], key: 'oz', dx: 25, least: 40 })).toEqual(
      { oz: 137 },
    );
  });

  it('right of it: the column that took the rest keeps its drawn width, so nothing left of the edge moves', () => {
    expect(
      columnDrag({ order, start, flexible: ['short'], key: 'qty', dx: 25, least: 40 }),
    ).toEqual({ short: 290, qty: 105 });
    expect(
      columnDrag({ order, start, flexible: ['short'], key: 'qty', dx: -60, least: 40 }),
    ).toEqual({ short: 290, qty: 40 });
  });

  it('the column that takes the rest dragged itself gets a width of its own', () => {
    expect(
      columnDrag({ order, start, flexible: ['short'], key: 'short', dx: 10, least: 40 }),
    ).toEqual({ short: 300 });
  });

  it('of two that take the rest, the one right of the edge gives way and the one left of it stays', () => {
    const items = ['nr', 'thema', 'oz', 'antwort'];
    const at = { nr: 36, thema: 300, oz: 60, antwort: 300 };
    expect(
      columnDrag({
        order: items,
        start: at,
        flexible: ['thema', 'antwort'],
        key: 'oz',
        dx: 20,
        least: 40,
      }),
    ).toEqual({ thema: 300, oz: 80 });
    expect(
      columnDrag({
        order: items,
        start: at,
        flexible: ['thema', 'antwort'],
        key: 'nr',
        dx: 20,
        least: 40,
      }),
    ).toEqual({ nr: 56 });
  });

  it('keeps the frozen widths inside the limits as well', () => {
    expect(
      columnDrag({
        order,
        start: { ...start, short: 1500 },
        flexible: ['short'],
        key: 'gp',
        dx: 1,
        least: 40,
        most: 1200,
      }),
    ).toEqual({ short: 1200, gp: 91 });
  });
});

describe('the table’s own width', () => {
  it('is the sum when every column has a width, none while one takes the rest', () => {
    expect(fixedTableWidth([112, 290, 105, 40])).toBe(547);
    expect(fixedTableWidth([112, null, 105])).toBeNull();
    expect(fixedTableWidth([])).toBe(0);
  });
});

describe('the pointer’s plumbing', () => {
  afterEach(() => document.body.replaceChildren());
  const grip = () => {
    const el = document.createElement('span');
    document.body.append(el);
    return el;
  };
  const press = (
    el: HTMLElement,
    x: number,
    on: Parameters<typeof startColumnDrag>[1],
    button = 0,
  ) =>
    startColumnDrag(
      {
        button,
        clientX: x,
        pointerId: 1,
        currentTarget: el,
        preventDefault: () => {},
        stopPropagation: () => {},
      },
      on,
    );
  const pointer = (type: string, x: number) =>
    window.dispatchEvent(new MouseEvent(type, { clientX: x }));

  it('follows the pointer and keeps the last way when let go', async () => {
    const moves: number[] = [];
    const ends: number[] = [];
    press(grip(), 100, {
      move: (dx) => moves.push(dx),
      end: (dx) => ends.push(dx),
      cancel: () => ends.push(-1),
    });
    pointer('pointermove', 103);
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    pointer('pointermove', 117);
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    pointer('pointerup', 120);
    expect(moves).toEqual([3, 17]);
    expect(ends).toEqual([20]);
    // Let go, the edge no longer follows.
    pointer('pointermove', 200);
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(moves).toEqual([3, 17]);
  });

  it('a press without a move sets nothing; Escape gives the widths back', () => {
    const said: string[] = [];
    const on = {
      move: () => said.push('move'),
      end: () => said.push('end'),
      cancel: () => said.push('cancel'),
    };
    press(grip(), 50, on);
    pointer('pointerup', 50);
    expect(said).toEqual(['cancel']);
    said.length = 0;
    press(grip(), 50, on);
    pointer('pointermove', 70);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    pointer('pointerup', 90);
    expect(said.filter((s) => s !== 'move')).toEqual(['cancel']);
  });

  it('only the main button drags', () => {
    const said: string[] = [];
    press(
      grip(),
      50,
      {
        move: () => said.push('move'),
        end: () => said.push('end'),
        cancel: () => said.push('cancel'),
      },
      2,
    );
    pointer('pointermove', 80);
    pointer('pointerup', 80);
    expect(said).toEqual([]);
  });
});
