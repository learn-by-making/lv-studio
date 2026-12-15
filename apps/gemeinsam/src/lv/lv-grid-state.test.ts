import type { LvColumn } from '@lv-studio/app-state';
import { describe, expect, it } from 'vitest';
import { columnDrag } from '../controls/column-drag.js';
import {
  closedFor,
  GRID_LIMITS,
  GRID_START,
  gridColumns,
  gridKey,
  gridLayout,
  ozColumnWidth,
  presetOf,
  readSurface,
  repairSurface,
  ROW_STEPS,
  rowHeightOf,
  rowMovable,
  rowStepOf,
  TEXT_STEPS,
  textStepOf,
  titleClick,
  withRowStep,
  withTextStep,
  writeSurface,
} from './lv-grid-state.js';

const COLS: LvColumn[] = [
  { k: 'oz', w: 108 },
  { k: 'art', w: 124 },
  { k: 'short', w: 340 },
  { k: 'long', w: 360 },
  { k: 'qty', w: 112, n: true },
  { k: 'unit', w: 86 },
  { k: 'ep', w: 92, n: true },
  { k: 'gp', w: 118, n: true },
  { k: 'src', w: 180 },
  { k: 'status', w: 120 },
];

function memory(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    get length() {
      return m.size;
    },
  };
}

describe('the grid surface: row height, text size, title view, widths', () => {
  it('starts on „normal“ (20 px row, 11.5 px text, as in the design’s table), the whole LV open, Tabelle without the column Langtext', () => {
    expect(repairSurface(null)).toEqual(GRID_START);
    expect(presetOf(GRID_START)).toBe('normal');
    expect(GRID_START.fold).toBe('offen');
    expect(GRID_START).toMatchObject({ rowHeight: 20, textSize: 11.5, view: 'tabelle', longColumn: false });
    // a stored size stays the planner's, to the half pixel; an older whole one reads as it was
    expect(repairSurface({ textSize: 13, rowHeight: 20 })).toMatchObject({ textSize: 13, rowHeight: 20 });
    expect(repairSurface({ textSize: 12.4 }).textSize).toBe(12.5);
  });

  it('repairs a stored value instead of throwing it away', () => {
    const s = repairSurface({ rowHeight: 300, textSize: 2, fold: 'quer', widths: { short: 9999, qty: 'breit', ep: 30 } });
    expect(s.rowHeight).toBe(GRID_LIMITS.rowHeight[1]);
    expect(s.textSize).toBe(GRID_LIMITS.textSize[0]);
    expect(s.fold).toBe('offen');
    expect(repairSurface({ view: 'liste', longColumn: 'ja' })).toMatchObject({ view: 'tabelle', longColumn: false });
    expect(repairSurface({ view: 'baum', longColumn: true })).toMatchObject({ view: 'baum', longColumn: true });
    expect(s.widths).toEqual({ short: GRID_LIMITS.width[1], ep: GRID_LIMITS.width[0] });
    // a row is never lower than its text plus 7 px
    expect(repairSurface({ rowHeight: 18, textSize: 18 }).rowHeight).toBe(25);
    expect(repairSurface('kaputt')).toEqual(GRID_START);
  });

  it('is remembered under lvs.grid.<id>; broken JSON gives the start, blocked storage is fine', () => {
    const st = memory();
    writeSurface(st, 'frame', { ...GRID_START, rowHeight: 30, fold: 'titel' });
    expect(gridKey('frame')).toBe('lvs.grid.frame');
    expect(readSurface(st, 'frame')).toMatchObject({ rowHeight: 30, fold: 'titel' });
    st.setItem('lvs.grid.frame', '{nicht json');
    expect(readSurface(st, 'frame')).toEqual(GRID_START);
    expect(readSurface(null, 'frame')).toEqual(GRID_START);
    const blocked = { setItem: () => { throw new Error('voll'); } };
    expect(() => writeSurface(blocked, 'frame', GRID_START)).not.toThrow();
  });

  it('remembers the switch „Prüfmarken“ with the surface: off at the start, only a true turns it on', () => {
    expect(GRID_START.marks).toBe(false);
    const st = memory();
    writeSurface(st, 'frame', { ...GRID_START, marks: true });
    expect(readSurface(st, 'frame').marks).toBe(true);
    // An older stored surface without the field, or a value that is not true: off.
    expect(repairSurface({ rowHeight: 22 }).marks).toBe(false);
    expect(repairSurface({ marks: 'ja' }).marks).toBe(false);
  });

  it('named steps (the table’s „Darstellung“): the start is normal · normal, a row step keeps its look over another text', () => {
    expect([rowStepOf(GRID_START), textStepOf(GRID_START)]).toEqual(['normal', 'normal']);
    // Every row step over every text step is a row of its own, and the grid's limits hold.
    for (const t of TEXT_STEPS) {
      const rows = ROW_STEPS.map((r) => withRowStep(withTextStep(GRID_START, t), r));
      expect(new Set(rows.map((x) => x.rowHeight)).size).toBe(3);
      for (const [i, x] of rows.entries()) {
        expect([rowStepOf(x), textStepOf(x)]).toEqual([ROW_STEPS[i], t]);
        expect(x).toEqual(repairSurface(x));
      }
    }
    expect(withRowStep(GRID_START, 'kompakt').rowHeight).toBe(19);
    expect(withRowStep(GRID_START, 'weit').rowHeight).toBe(24);
    expect(withTextStep(GRID_START, 'klein')).toMatchObject({ textSize: 11, rowHeight: 20 });
    // The row step stays when the text changes.
    const wide = withRowStep(GRID_START, 'weit');
    expect(rowStepOf(withTextStep(wide, 'gross'))).toBe('weit');
    expect(withTextStep(wide, 'gross')).toMatchObject({ textSize: 13, rowHeight: rowHeightOf('weit', 13) });
  });

  it('a stored surface in pixels (the old plus and minus) is shown at its nearest step, nothing is lost', () => {
    // The presets: dicht is klein · kompakt, weit (32 px over 15 px) groß · weit.
    expect([textStepOf(repairSurface({ rowHeight: 18, textSize: 11 })), rowStepOf(repairSurface({ rowHeight: 18, textSize: 11 }))]).toEqual(['klein', 'kompakt']);
    expect([textStepOf(repairSurface({ rowHeight: 32, textSize: 15 })), rowStepOf(repairSurface({ rowHeight: 32, textSize: 15 }))]).toEqual(['gross', 'weit']);
    // One step up from the start each, as the old buttons left it: 22 px over 12.5 px.
    const old = repairSurface({ rowHeight: 22, textSize: 12.5 });
    expect([textStepOf(old), rowStepOf(old)]).toEqual(['gross', 'normal']);
    // Read, not rewritten: the pixels stay until a step is chosen.
    expect(old).toMatchObject({ rowHeight: 22, textSize: 12.5 });
    // Komfort's 26 px rows over the start's text read as weit.
    expect(rowStepOf(repairSurface({ rowHeight: 26, textSize: 11.5 }))).toBe('weit');
  });
});

describe('the three title views', () => {
  const keys = ['01', '02', '03'];
  it('„nur die Titel“ closes all, „ganzes LV“ none, „einzeln“ all but the current one', () => {
    expect(closedFor('titel', keys)).toEqual({ '01': true, '02': true, '03': true });
    expect(closedFor('offen', keys)).toEqual({});
    expect(closedFor('einzeln', keys, '02')).toEqual({ '01': true, '03': true });
  });

  it('a title click: one by one opens that title and closes the others; otherwise only that title', () => {
    const one = titleClick('einzeln', closedFor('einzeln', keys, '01'), keys, '03');
    expect(one).toEqual({ '01': true, '02': true });
    expect(titleClick('einzeln', one, keys, '03')).toEqual({ '01': true, '02': true, '03': true });
    expect(titleClick('titel', closedFor('titel', keys), keys, '02')).toEqual({ '01': true, '02': false, '03': true });
    expect(titleClick('offen', {}, keys, '01')).toEqual({ '01': true });
  });

  it('„einzeln“ on an Untertitel keeps its Titel open', () => {
    const nested = ['01', '01.01', '01.02', '02'];
    expect(closedFor('einzeln', nested, '01.02')).toEqual({ '01.01': true, '02': true });
    expect(titleClick('einzeln', closedFor('einzeln', nested, '01.01'), nested, '01.02')).toEqual({ '01.01': true, '02': true });
  });
});

describe('the drawn widths and a dragged edge (NF5e)', () => {
  const GRID: LvColumn[] = [
    { k: 'oz', w: 112 },
    { k: 'short', w: 340 },
    { k: 'qty', w: 80 },
    { k: 'unit', w: 40 },
    { k: 'ep', w: 72 },
    { k: 'gp', w: 90 },
    { k: 'status', w: 120 },
  ];
  const WITH_LONG: LvColumn[] = [GRID[0] as LvColumn, GRID[1] as LvColumn, { k: 'long', w: 360 }, ...GRID.slice(2)];
  const [least, most] = GRID_LIMITS.width;
  /** Where each column's right edge stands in a box `box` px wide, as a table with fixed layout draws it. */
  function edges(cols: readonly LvColumn[], box: number, widths: Record<string, number>): Record<string, number> {
    const l = gridLayout(cols, box, widths);
    const fixed = l.widths.reduce<number>((n, w) => n + (w ?? 0), 0);
    const table = l.width ?? Math.max(box, l.minWidth);
    const out: Record<string, number> = {};
    let x = 0;
    cols.forEach((c, i) => {
      x += l.widths[i] ?? Math.max(0, table - fixed);
      out[c.k] = x;
    });
    return out;
  }
  /** Drag the right edge of `key` from the widths drawn now by every step of `way`, and say how far the edge went each time. */
  function drag(cols: readonly LvColumn[], box: number, hand: Record<string, number>, key: string, way: number[]): number[] {
    const before = edges(cols, box, hand);
    const l = gridLayout(cols, box, hand);
    const start: Record<string, number> = {};
    let x = 0;
    for (const c of cols) {
      start[c.k] = (before[c.k] as number) - x;
      x = before[c.k] as number;
    }
    return way.map((dx) => {
      const widths = { ...hand, ...columnDrag({ order: cols.map((c) => c.k), start, flexible: l.flexible, key, dx, least, most }) };
      return (edges(cols, box, widths)[key] as number) - (before[key] as number);
    });
  }
  const WAY = [1, 2, 3, 5, 8, 13, 21, 34, 55, -1, -7, -20];

  it('without the long text the short text takes what is left; the table fills its box', () => {
    const l = gridLayout(GRID, 1000, {});
    expect(l.widths).toEqual([112, null, 80, 40, 72, 90, 120]);
    expect(l.width).toBeNull();
    expect(l.flexible).toEqual(['short']);
    expect(edges(GRID, 1000, {}).status).toBe(1000);
  });

  it('with the long text shown the long text takes the rest and the short text gives way to its least', () => {
    // Room enough: the short text keeps its own width; narrow: it gives way, down to what is left beside the others.
    expect(gridLayout(WITH_LONG, 1100, {}).widths[1]).toBe(340);
    const l = gridLayout(WITH_LONG, 900, {});
    expect(l.widths[2]).toBeNull();
    expect(l.widths[1]).toBe(900 - (112 + 160 + 80 + 40 + 72 + 90 + 120));
    expect(l.flexible).toEqual(['short', 'long']);
  });

  it('when every column has a width the table is as wide as they are: no room spread over them', () => {
    const l = gridLayout(GRID, 1000, { short: 300 });
    expect(l.widths).toEqual([112, 300, 80, 40, 72, 90, 120]);
    expect(l.width).toBe(814);
    expect(l.flexible).toEqual([]);
  });

  it('an edge left or right of the short text follows the pointer step by step (was: stood still or jumped)', () => {
    // „ME“ (40 px) stands at the least width already: it is dragged only wider below.
    expect(drag(GRID, 806, {}, 'unit', [1, 5, 30])).toEqual([1, 5, 30]);
    for (const key of ['oz', 'short', 'qty', 'ep', 'gp', 'status']) {
      expect(drag(GRID, 806, {}, key, WAY), key).toEqual(WAY);
      expect(drag(GRID, 1400, {}, key, WAY), key).toEqual(WAY);
    }
  });

  it('with the long text shown, and after an earlier drag, too', () => {
    for (const key of ['oz', 'short', 'long', 'qty', 'gp']) expect(drag(WITH_LONG, 1300, {}, key, WAY), key).toEqual(WAY);
    for (const key of ['oz', 'qty', 'status']) expect(drag(GRID, 900, { short: 260, qty: 120 }, key, WAY), key).toEqual(WAY);
  });

  it('stops at the least width and does not move further', () => {
    // Menge is 80 px; the least width is 40: the edge goes 40 px to the left and no further.
    expect(drag(GRID, 1000, {}, 'qty', [-10, -40, -41, -100])).toEqual([-10, -40, least - 80, least - 80]);
  });
});

describe('columns that fit and „+ n Spalten“', () => {
  it('without a width nothing goes', () => {
    expect(gridColumns(COLS, null).hidden).toEqual([]);
  });

  it('narrow: Herkunft, Art and Status give way in order; OZ, Kurztext, Menge, Einheit, EP and GP never go', () => {
    const { cols, hidden } = gridColumns(COLS, 700);
    expect(hidden.map((c) => c.k)).toEqual(['art', 'src', 'status']);
    for (const k of ['oz', 'short', 'qty', 'unit', 'ep', 'gp']) expect(cols.some((c) => c.k === k)).toBe(true);
    // even at a width nothing fits, the six stay (the table scrolls)
    expect(gridColumns(COLS, 100).cols.map((c) => c.k)).toEqual(['oz', 'short', 'long', 'qty', 'unit', 'ep', 'gp']);
  });

  it('a column shown on purpose comes back in its place', () => {
    const { cols, hidden } = gridColumns(COLS, 700, {}, ['src']);
    expect(hidden.map((c) => c.k)).toEqual(['art', 'status']);
    expect(cols.map((c) => c.k)).toEqual(['oz', 'short', 'long', 'qty', 'unit', 'ep', 'gp', 'src']);
  });

  it('a row moves by its grip unless it is removed or a filter hides its neighbours', () => {
    expect(rowMovable({ flags: {} }, false)).toBe(true);
    expect(rowMovable({ flags: { isRemoved: true } }, false)).toBe(false);
    expect(rowMovable({ flags: {} }, true)).toBe(false);
  });
});

describe('the OZ column of four levels (GL.4)', () => {
  it('widens with the levels and the digits, never below the column’s own width', () => {
    const two = { headings: [1, 2], position: 4, step: 10 };
    const four = { headings: [1, 2, 2, 2], position: 4, step: 10 };
    expect(ozColumnWidth(two, 2, 11.5, 112)).toBe(112);
    const wide = ozColumnWidth(four, 4, 11.5, 112);
    expect(wide).toBeGreaterThan(160);
    // „1.01.01.01.0010“: 15 characters of about 0.58 em, the grip, four indent steps
    expect(wide).toBe(Math.ceil(20 + 48 + 15 * 11.5 * 0.58 + 6));
    expect(ozColumnWidth(four, 4, 13)).toBeGreaterThan(wide);
    // the LV's levels count, not the mask's
    expect(ozColumnWidth(four, 2, 11.5, 112)).toBe(112);
  });
});
