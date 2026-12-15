// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { parseDe, type Position } from '@lv-studio/lv-model';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  needsRelease,
  cursorRows,
  NO_FILTER,
  type LvPositionsRow,
  type LvColumn,
  livePositions,
  checkInput,
  columnsMinWidth,
  fitColumns,
  LV_LONG_MIN,
  LV_TEXT_MIN,
  shortTextWidth,
  visibleColumns,
  statusKindFrom,
  tablesGroups,
  tablesRows,
  partsUnderPosition,
} from './lv-table.js';
import { useStore } from './store.js';

const s = () => useStore.getState();
const live = () => livePositions(s());
const TEXTS = { quantityReason: 'Menge eingetragen', priceReason: 'EP von Hand' };
const LAYOUT = { open: undefined, edited: null, narrow: false, allLong: false, fokus: false, comparison: false, ai: 0 } as const;

beforeEach(async () => {
  s().newProject();
  await s().startDemo();
});

/** A calculated position of the demo (not hand-made, with a quantity). */
function calculated(): Position {
  const p = live().find((x) => !x.manual && x.contributions.length > 0);
  if (!p) throw new Error('demo has no calculated position');
  return p;
}

describe('LV-Tabelle: Zeilen', () => {
  it('draws titles, their positions with a cursor index, and one sum row at the end', () => {
    const rows = tablesRows(s(), {});
    expect(rows[0]?.type).toBe('titel');
    expect(rows.at(-1)?.type).toBe('summe');
    const pos = rows.filter((z): z is LvPositionsRow => z.type === 'position');
    expect(pos.length).toBe(live().length);
    expect(pos.map((z) => z.r)).toEqual(pos.map((_, i) => i));
    const z = pos[0] as LvPositionsRow;
    expect(z.level).toBe(1);
    expect(typeof z.oz).toBe('string');
    expect(z.unit).toBe(z.p.unit);
    // Missing stays missing: menge null only when it is missing or the kind has none.
    for (const x of pos) if (x.quantity === null) expect(x.quantityMissing || !x.withQuantityAndPrice).toBe(true);
  });

  it('in the Gliederung a sum row follows each Gliederungspunkt of every level, after everything below it (NE1.5)', () => {
    const rows = tablesRows(s(), {}, NO_FILTER, { outline: true });
    const titles = rows.flatMap((z) => (z.type === 'titel' ? [z.key.slice(2)] : []));
    const sums = rows.flatMap((z) => (z.type === 'titelsumme' ? [z.title] : []));
    expect([...sums].sort()).toEqual([...titles].sort());
    expect(titles.some((k) => k.includes('.'))).toBe(true);
    const at = (type: string, key: string) => rows.findIndex((z) => z.type === type && (z.type === 'titelsumme' ? z.title : z.key.slice(2)) === key);
    for (const key of titles) {
      const end = at('titelsumme', key);
      expect(end).toBeGreaterThan(at('titel', key));
      // Nothing of it after its sum, nothing of another between its head and its sum.
      for (const [i, z] of rows.entries()) {
        const of = z.type === 'position' ? z.title : z.type === 'titel' ? z.key.slice(2) : z.type === 'titelsumme' ? z.title : null;
        if (of === null) continue;
        const inside = of === key || of.startsWith(`${key}.`);
        if (i > at('titel', key) && i < end) expect(inside, `${of} in ${key}`).toBe(true);
        if (i > end && z.type !== 'titelsumme') expect(inside).toBe(false);
      }
      const head = rows[at('titel', key)];
      const sum = rows[end];
      if (head?.type === 'titel' && sum?.type === 'titelsumme') expect(sum.sum).toBe(head.sum);
    }
    expect(rows.at(-1)?.type).toBe('summe');
    // Without the Gliederung (the frozen layouts) and for a closed Gliederungspunkt: no sum row.
    expect(tablesRows(s(), {}).some((z) => z.type === 'titelsumme')).toBe(false);
    const top = titles[0] as string;
    expect(tablesRows(s(), { [top]: true }, NO_FILTER, { outline: true }).some((z) => z.type === 'titelsumme' && z.title === top)).toBe(false);
  });

  it('a closed title keeps its row and hides its positions from the cursor', () => {
    const first = tablesGroups(s())[0];
    if (!first) throw new Error('no title');
    const to = { [first.title.key]: true };
    const rows = tablesRows(s(), to);
    expect(rows.find((z) => z.type === 'titel' && z.to)).toBeDefined();
    expect(cursorRows(s(), to).some((p) => p.title === first.title.key)).toBe(false);
  });
});

describe('LV-Tabelle: Suche und Filter, in beiden Layouts', () => {
  it('search finds by OZ and text; a filter hides rows but not money from the title sum', () => {
    const p = live()[2] as Position;
    const hit = cursorRows(s(), {}, { ...NO_FILTER, search: p.oz });
    expect(hit.map((x) => x.key)).toContain(p.key);
    expect(hit.length).toBeLessThan(live().length);

    const without = tablesGroups(s());
    const conflict = tablesGroups(s(), { ...NO_FILTER, filter: 'konflikt' });
    expect(conflict.flatMap((g) => g.positions).length).toBe(0);

    s().requestUnlock({ positionKey: p.key, field: 'quantity' });
    s().applyManualValue(7, 'Aufmaß vor Ort');
    const fromManual = tablesGroups(s(), { ...NO_FILTER, filter: 'manuell' });
    expect(fromManual.flatMap((g) => g.positions).map((x) => x.key)).toEqual([p.key]);
    const g = fromManual[0];
    const equal = tablesGroups(s()).find((x) => x.title.key === g?.title.key);
    expect(g?.subtotal).toBe(equal?.subtotal);
    expect(without.length).toBeGreaterThan(0);
  });

  it('one title (Gewerk) only', () => {
    const title = tablesGroups(s()).map((g) => g.title.key);
    const only = title[title.length - 1] as string;
    expect(cursorRows(s(), {}, { ...NO_FILTER, trade: only }).every((p) => p.title === only)).toBe(true);
  });
});

describe('LV-Tabelle: Status und Bearbeitungsregeln', () => {
  it('a manual EP is a manual value in the status word', async () => {
    const p = calculated();
    expect(statusKindFrom(p)).toBe(null);
    s().setManualPrice(p.key, 12.5, 'Angebot');
    const q = live().find((x) => x.key === p.key) as Position;
    expect(statusKindFrom(q)).toBe('manuell');
  });

  it('a calculated quantity asks first, and is written only with a reason', () => {
    const p = calculated();
    expect(needsRelease(p, 'quantity')).toBe(true);
    expect(needsRelease(p, 'shortText')).toBe(false);
    expect(checkInput(p, 'quantity', '12,5', '', parseDe, TEXTS)).toEqual({ ok: false, problem: 'begruendungFehlt' });
    expect(checkInput(p, 'quantity', 'zwölf', 'x', parseDe, TEXTS)).toEqual({ ok: false, problem: 'keineZahl' });
    expect(checkInput(p, 'quantity', '12,5', ' Aufmaß ', parseDe, TEXTS)).toEqual({
      ok: true,
      change: true,
      field: 'quantity',
      value: 12.5,
      reason: 'Aufmaß',
    });
  });

  it('an empty EP means no price, never 0; without a reason the layout sentence stands', () => {
    const p = calculated();
    const empty = checkInput(p, 'unitPrice', '', '', parseDe, TEXTS);
    if (p.unitPrice == null) expect(empty).toEqual({ ok: true, change: false });
    else expect(empty).toMatchObject({ ok: true, change: true, value: null });
    expect(checkInput(p, 'unitPrice', '9,90', '', parseDe, TEXTS)).toMatchObject({ value: 9.9, reason: 'EP von Hand' });
  });
});

describe('LV-Tabelle: Teile unter einer Position', () => {
  it('a conflict is always open; the Fokus replaces the rest but keeps the reason', () => {
    const p = calculated();
    const withConflict = { ...p, conflicts: { quantity: { source: 1, manual: 2 } } } as unknown as Position;
    expect(partsUnderPosition(withConflict, LAYOUT)).toEqual(['konflikte']);
    expect(partsUnderPosition(p, { ...LAYOUT, open: { bd: true } })).toEqual(['aufschluesselung', 'quelle']);
    expect(partsUnderPosition(p, { ...LAYOUT, edited: 'unitPrice', fokus: true })).toEqual(['begruendung', 'fokus']);
    expect(partsUnderPosition(p, { ...LAYOUT, open: { st: true }, comparison: true, ai: 2 })).toEqual(['abgleich', 'ki']);
  });
});

describe('LV-Tabelle: Spalten', () => {
  const COLUMNS: LvColumn[] = [{ k: 'oz', w: 1 }, { k: 'short', w: 1 }, { k: 'kg', w: 1 }, { k: 'sync', w: 1 }, { k: 'src', w: 1 }];
  it('KG and AVA sync come with their data; switched off stays off; fixed columns stay', () => {
    const without = visibleColumns(COLUMNS, {}, false, { kg: false, sync: false }).map((c) => c.k);
    expect(without).toEqual(['oz', 'short', 'src']);
    const merged = visibleColumns(COLUMNS, { sync: false }, false, { kg: true, sync: true }).map((c) => c.k);
    expect(merged).toEqual(['oz', 'short', 'kg', 'src']);
    expect(visibleColumns(COLUMNS, { oz: false, short: false }, false, { kg: false, sync: false }, ['oz', 'short']).map((c) => c.k)).toEqual(['oz', 'short', 'src']);
    expect(visibleColumns(COLUMNS, {}, true, { kg: true, sync: true }).map((c) => c.k)).toEqual(['oz', 'short']);
  });
});

describe('the LV table fits its width (Q3)', () => {
  // Stapel's columns and widths.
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
  const keys = (cols: readonly LvColumn[]) => cols.map((c) => c.k);

  it('at 1,440 px every column stays and the short text keeps its width; the long text takes what is left, at least LV_LONG_MIN', () => {
    expect(keys(fitColumns(COLS, 1440))).toEqual(keys(COLS));
    expect(shortTextWidth(COLS, 1440)).toBe(340);
  });

  it('with the outline open (1,060 px) the short text gives way, then Herkunft and Art go; quantity, unit and prices stay', () => {
    const cols = fitColumns(COLS, 1060);
    // The long text keeps its least width (NE16.3), so Art goes as well.
    expect(keys(cols)).toEqual(['oz', 'short', 'long', 'qty', 'unit', 'ep', 'gp', 'status']);
    expect(columnsMinWidth(cols)).toBeLessThanOrEqual(1060);
    expect(shortTextWidth(cols, 1060)).toBe(1060 - (108 + LV_LONG_MIN + 112 + 86 + 92 + 118 + 120));
  });

  it('with the preview open (794 px) Herkunft, Art and Status go; never OZ, the short text, Menge, Einheit, EP or GP', () => {
    const cols = fitColumns(COLS, 794);
    expect(keys(cols)).toEqual(['oz', 'short', 'long', 'qty', 'unit', 'ep', 'gp']);
    expect(shortTextWidth(cols, 794)).toBe(LV_TEXT_MIN);
    // Even narrower: nothing else goes, the short text stays at its least width and the table scrolls.
    const tiny = fitColumns(COLS, 400);
    expect(keys(tiny)).toEqual(['oz', 'short', 'long', 'qty', 'unit', 'ep', 'gp']);
    expect(shortTextWidth(tiny, 400)).toBe(LV_TEXT_MIN);
  });

  it('half a screen (960 px): the narrow set has EP and GP, and it fits', () => {
    const narrow = visibleColumns(COLS, {}, true, { kg: false, sync: false });
    expect(keys(narrow)).toEqual(['oz', 'short', 'qty', 'unit', 'ep', 'gp', 'status']);
    expect(keys(fitColumns(narrow, 960))).toEqual(keys(narrow));
    expect(shortTextWidth(narrow, 960)).toBe(324);
    expect(columnsMinWidth(narrow)).toBeLessThanOrEqual(960);
  });

  it('the long text, once shown, never has 0 px left: the short text gives way to it, then the table scrolls (NE16.3)', () => {
    // Kita Lerchenbühl beside „Workflow“ and „Eigenschaften“: OZ, Kurztext, Langtext, Menge, ME, EP, GP in 644 px.
    const grid: LvColumn[] = [
      { k: 'oz', w: 112 },
      { k: 'short', w: 250 },
      { k: 'long', w: 360 },
      { k: 'qty', w: 80, n: true },
      { k: 'unit', w: 40 },
      { k: 'ep', w: 72, n: true },
      { k: 'gp', w: 90, n: true },
    ];
    const short = shortTextWidth(grid, 644) ?? 0;
    const others = 112 + 80 + 40 + 72 + 90;
    expect(short).toBe(LV_TEXT_MIN);
    expect(columnsMinWidth(grid)).toBe(others + LV_TEXT_MIN + LV_LONG_MIN);
    // What the long text gets: the table is at least that wide (it scrolls), and the long text has its least width.
    expect(columnsMinWidth(grid) - others - short).toBeGreaterThanOrEqual(LV_LONG_MIN);
  });

  it('a width set by hand is kept; without a measured width nothing goes', () => {
    expect(shortTextWidth(COLS, 900, { short: 420 })).toBe(420);
    expect(keys(fitColumns(COLS, null))).toEqual(keys(COLS));
  });
});
