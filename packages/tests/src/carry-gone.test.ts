import { carryManual, GONE_FORMULA, generateInto, setOverride } from '@lv-studio/core';
import { DEMO_MAPPING, defaultPrices, defaultRules, defaultTemplates, demoTableV1, generate, parseRooms } from '@lv-studio/flaechen';
import { checkGaebStructure, exportGaeb } from '@lv-studio/gaeb';
import { type Position, quantityMissing, quantityOf } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';

/**
 * A generated position whose source row is gone: with the planner's manual layer it
 * stays in the LV, marked „entfallen“, its manual values kept; without one it goes. Both are named.
 */

const OPTIONS = { moduleKey: 'flaechen' };
const settings = { rules: defaultRules(), prices: defaultPrices(), templates: defaultTemplates() };
const { rooms } = parseRooms(demoTableV1, DEMO_MAPPING);
const full = generateInto(generate({ rooms, ...settings }), OPTIONS);
const first = full.positions[0] as Position;
const second = full.positions[1] as Position;
/** The same run without the rows of `key`: its source row is gone. */
const without = (...keys: string[]) => ({ titles: full.titles, positions: full.positions.filter((p) => !keys.includes(p.key)) });
const withManual = (p: Position) => setOverride(p, 'quantity', 99, 'Aufmaß vor Ort', '2026-11-19T00:00:00.000Z', 1).position;
const lvWith = (p: Position) => full.positions.map((x) => (x.key === p.key ? p : x));

describe('carryManual keeps a position whose source row is gone', () => {
  it('with a manual value: kept, „entfallen“, the value with its reason, no quantity from the new run, named', () => {
    const existing = lvWith(withManual(first));
    const after = carryManual(without(first.key), existing, full.titles);
    const kept = after.positions.find((p) => p.key === first.key);
    expect(kept).toBeDefined();
    expect(kept?.flags.isRemoved).toBe(true);
    expect(kept?.deleted).toBeUndefined();
    expect(kept?.overrides.quantity).toEqual(existing[0]?.overrides.quantity);
    expect(kept?.formula).toBe(GONE_FORMULA);
    expect(kept?.contributions).toEqual([]);
    expect(kept && quantityMissing(kept)).toBe(false); // a manual quantity ends „missing“
    expect(kept?.quantityMissing).toBe(true);
    expect(kept?.oz).toBe(first.oz);
    expect(after.gone).toEqual([{ key: first.key, oz: first.oz, shortText: first.source.shortText, kept: true }]);
  });

  it('without a manual layer: it goes as before, and is named', () => {
    const after = carryManual(without(second.key), full.positions, full.titles);
    expect(after.positions.some((p) => p.key === second.key)).toBe(false);
    expect(after.gone).toEqual([{ key: second.key, oz: second.oz, shortText: second.source.shortText, kept: false }]);
  });

  it('a second run without the row keeps it and does not name it again; the row back ends the mark and keeps the value', () => {
    const once = carryManual(without(first.key), lvWith(withManual(first)), full.titles);
    const twice = carryManual(without(first.key), once.positions, once.titles);
    expect(twice.positions.find((p) => p.key === first.key)?.flags.isRemoved).toBe(true);
    expect(twice.gone).toBeUndefined();
    const back = carryManual(full, twice.positions, twice.titles);
    const p = back.positions.find((x) => x.key === first.key);
    expect(p?.flags.isRemoved).toBeUndefined();
    expect(p?.formula).toBe(first.formula);
    expect(p?.quantityMissing).toBeUndefined();
    expect(p?.overrides.quantity?.value).toBe(99);
    expect(p?.overrides.quantity?.reason).toBe('Aufmaß vor Ort');
    expect(p && quantityOf(p)).toBe(99);
    expect(back.gone).toBeUndefined();
  });

  it('an „entfallen“ position does not go out in GAEB, and the file passes the structure check', () => {
    const after = carryManual(without(first.key), lvWith(withManual(first)), full.titles);
    const out = exportGaeb(after.positions, after.titles, { projectName: 'Beispiel', phase: '83', version: '3.3' });
    expect(out.positionCount).toBe(full.positions.length - 1);
    // Its short text is its own in this LV, so it must not stand in the file.
    expect(full.positions.filter((p) => p.source.shortText === first.source.shortText)).toHaveLength(1);
    expect(out.xml).not.toContain(first.source.shortText);
    expect(checkGaebStructure(out.xml).errors).toEqual([]);
  });
});
