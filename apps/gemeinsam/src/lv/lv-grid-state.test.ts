import type { LvColumn } from '@lv-studio/app-state';
import { describe, expect, it } from 'vitest';
import {
  closedFor,
  GRID_LIMITS,
  GRID_START,
  gridColumns,
  gridKey,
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
