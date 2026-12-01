import {
  carryManual,
  clipboardFrom,
  duplicatePositions,
  type EditResult,
  GONE_FORMULA,
  generateInto,
  gonePositionCount,
  historyStep,
  insert,
  isGone,
  type Lv,
  readClipboard,
  redo,
  rememberStep,
  removeGonePositions,
  setCheckMark,
  setCheckMarkDone,
  setOverride,
  setPrice,
  settleDuplicateMarks,
  undo,
} from '@lv-studio/core';
import { DEMO_MAPPING, defaultPrices, defaultRules, defaultTemplates, demoTableV1, generate, parseRooms } from '@lv-studio/flaechen';
import type { History, Position } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';

/**
 * Package E (2026-11-22): the Prüfmarke „Duplikat“ on a copy, gone with its first change
 * (gbn/22); „Alle entfallenen Positionen entfernen“ in one undo step, each named in the log.
 */

const OPTIONS = { moduleKey: 'flaechen' };
const settings = { rules: defaultRules(), prices: defaultPrices(), templates: defaultTemplates() };
const { rooms } = parseRooms(demoTableV1, DEMO_MAPPING);
const full = generateInto(generate({ rooms, ...settings }), OPTIONS);
const lv0: Lv = { titles: full.titles, positions: full.positions };
const first = full.positions[0] as Position;
const second = full.positions[1] as Position;
const T1 = '2026-11-22T08:00:00.000Z';
const T2 = '2026-11-22T09:00:00.000Z';

function ok(r: EditResult): { lv: Lv; text: string; keys: string[]; lines?: string[] } {
  if (!r.ok) throw new Error(r.grund);
  return r;
}
const at = (lv: Pick<Lv, 'positions'>, key: string) => lv.positions.find((p) => p.key === key) as Position;
const emptyHistory = (): History => ({ undo: [], redo: [] });
/** One undo step over an edit, as the store takes it. */
const step = (before: Lv, after: Lv) => rememberStep(emptyHistory(), historyStep(before, after, 'Schritt', T2));
const replace = (lv: Lv, p: Position): Position[] => lv.positions.map((x) => (x.key === p.key ? p : x));

describe('E1: the mark „Duplikat“ on a copy', () => {
  // The original carries a mark by hand: the copy must not take it over.
  const marked = ok(setCheckMark(lv0, first.key, { field: 'quantity', note: 'Aufmaß' }, T1)).lv;

  it('a duplicate gets one mark „Duplikat“ on the whole position and none of its original’s', () => {
    const d = ok(duplicatePositions(marked, [first.key], {}, T2));
    const copy = at(d.lv, d.keys[0] as string);
    expect(copy.marks).toEqual([{ id: 'm1', at: T2, kind: 'duplikat' }]);
    expect(at(d.lv, first.key).marks).toEqual(at(marked, first.key).marks);
  });

  it('a paste of copied positions gets it too; a table from elsewhere and a cut do not', () => {
    const copied = readClipboard(clipboardFrom(marked, [first.key], 'kopieren', 'P').json);
    if (!copied.ok) throw new Error(copied.grund);
    const pasted = ok(insert(marked, copied, { title: first.title }, { quelle: 'P', at: T2 }));
    expect(at(pasted.lv, pasted.keys[0] as string).marks).toEqual([{ id: 'm1', at: T2, kind: 'duplikat' }]);
    const table = readClipboard('Kurztext\tEinheit\tMenge\nNeu\tm2\t3');
    if (!table.ok) throw new Error(table.grund);
    const fromTable = ok(insert(marked, table, { title: first.title }, { at: T2 }));
    expect(at(fromTable.lv, fromTable.keys[0] as string).marks).toBeUndefined();
    const cut = readClipboard(clipboardFrom(marked, [first.key], 'ausschneiden', 'anderes Projekt').json);
    if (!cut.ok) throw new Error(cut.grund);
    const moved = ok(insert(marked, cut, { title: first.title }, { quelle: 'P', at: T2 }));
    expect(at(moved.lv, moved.keys[0] as string).marks).toBeUndefined();
  });

  it('goes with the first change of the position; another mark, its note or a renumbering is no change', () => {
    const d = ok(duplicatePositions(lv0, [first.key], {}, T1));
    const key = d.keys[0] as string;
    const copy = at(d.lv, key);
    // Another mark set and set done: the „Duplikat“ mark stays.
    const other = ok(setCheckMark(d.lv, key, { note: 'später' }, T2)).lv;
    const done = ok(setCheckMarkDone(other, key, 'm2', true, T2)).lv;
    const quiet = settleDuplicateMarks(d.lv.positions, done.positions);
    expect(quiet.settled).toEqual([]);
    expect(quiet.positions).toBe(done.positions);
    // Only the OZ moved: no change of the position.
    expect(settleDuplicateMarks(d.lv.positions, replace(d.lv, { ...copy, oz: `${copy.oz}9`, ozSet: true })).settled).toEqual([]);
    for (const changed of [
      setOverride(copy, 'quantity', 99, 'Aufmaß', T2, 1).position,
      setOverride(copy, 'shortText', 'Anders', '', T2, 1).position,
      { ...copy, unit: 'm' },
    ]) {
      const r = settleDuplicateMarks(d.lv.positions, replace(d.lv, changed));
      expect(r.settled.map((p) => p.key)).toEqual([key]);
      expect(at(r, key)).not.toHaveProperty('marks');
    }
    const priced = setPrice(copy, 12, '', T2);
    if ('fehler' in priced) throw new Error(priced.fehler);
    const withOther = { ...priced.position, marks: [...(copy.marks ?? []), { id: 'm2', at: T2 }] };
    // A mark by hand stays; only „Duplikat“ goes.
    expect(at(settleDuplicateMarks(d.lv.positions, replace(d.lv, withOther)), key).marks).toEqual([{ id: 'm2', at: T2 }]);
  });

  it('undo of the copy takes position and mark away; undo of the first change brings the mark back', () => {
    const d = ok(duplicatePositions(lv0, [first.key], {}, T1));
    const key = d.keys[0] as string;
    const back = undo(d.lv, step(lv0, d.lv));
    expect(back?.lv.positions.some((p) => p.key === key)).toBe(false);
    const edited = setOverride(at(d.lv, key), 'quantity', 5, 'x', T2, 1).position;
    const after: Lv = { titles: d.lv.titles, positions: settleDuplicateMarks(d.lv.positions, replace(d.lv, edited)).positions };
    expect(at(after, key).marks).toBeUndefined();
    const undone = undo(after, step(d.lv, after));
    expect(undone && at(undone.lv, key).marks).toEqual([{ id: 'm1', at: T1, kind: 'duplikat' }]);
  });
});

describe('E2: „Alle entfallenen Positionen entfernen“', () => {
  // Two positions with the planner's layer whose source rows go: kept „entfallen“.
  const withHand = setOverride(first, 'quantity', 12, 'Aufmaß Büro', T1, 1).position;
  const priced = setPrice(second, 14.5, '', T1);
  if ('fehler' in priced) throw new Error(priced.fehler);
  const marked: Position = { ...priced.position, marks: [{ id: 'm1', note: 'nachfragen', at: T1 }] };
  const before = full.positions.map((p) => (p.key === first.key ? withHand : p.key === second.key ? marked : p));
  const without = { titles: full.titles, positions: full.positions.filter((p) => p.key !== first.key && p.key !== second.key) };
  const gone = carryManual(without, before, full.titles);
  const lv: Lv = { titles: gone.titles, positions: gone.positions };

  it('the fixture: two positions „entfallen“', () => {
    expect(lv.positions.filter(isGone).map((p) => p.key).sort()).toEqual([first.key, second.key].sort());
    expect(at(lv, first.key).formula).toBe(GONE_FORMULA);
    expect(gonePositionCount(lv)).toBe(2);
  });

  it('removes all of them with what they carried, and names each one in its own log line', () => {
    const r = ok(removeGonePositions(lv));
    expect(r.lv.positions.some(isGone)).toBe(false);
    expect(r.lv.positions.length).toBe(lv.positions.length - 2);
    expect(r.text).toBe('2 entfallene Positionen entfernt');
    expect(r.lines).toEqual([
      `Entfallene Position entfernt: ${first.oz} ${first.source.shortText} · mit Menge von Hand 12,00 ${first.unit} (Grund / Quelle: Aufmaß Büro)`,
      `Entfallene Position entfernt: ${second.oz} ${second.source.shortText} · mit EP von Hand 14,50 € (ohne Angabe), 1 Prüfmarke („nachfragen“)`,
    ]);
    expect(gonePositionCount(r.lv)).toBe(0);
  });

  it('with none, it does nothing and says so', () => {
    expect(removeGonePositions(lv0)).toEqual({ ok: false, grund: 'Keine entfallene Position im LV.' });
  });

  it('one undo step brings all of them back as they were; redo removes them again', () => {
    const r = ok(removeGonePositions(lv));
    const back = undo(r.lv, step(lv, r.lv));
    if (!back) throw new Error('no undo');
    expect(back.lv.positions).toEqual(lv.positions);
    const again = redo(back.lv, back.verlauf);
    expect(again?.lv.positions).toEqual(r.lv.positions);
  });

  it('a regeneration right after does not bring them back as „entfallen“; a row that comes back is generated new', () => {
    const r = ok(removeGonePositions(lv));
    const next = carryManual(without, r.lv.positions, r.lv.titles);
    expect(next.positions.some((p) => p.key === first.key || p.key === second.key)).toBe(false);
    expect(next.gone ?? []).toEqual([]);
    const back = carryManual(full, r.lv.positions, r.lv.titles);
    expect(at(back, first.key)).toEqual(first);
  });
});
