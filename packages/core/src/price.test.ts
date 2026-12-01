import {
  countConflicts,
  countManualChanges,
  isUnlocked,
  gapsText,
  quantityMissing,
  quantityText,
  netTotalOrMissing,
  withoutAnyPrice,
  type Position,
  sumWithGaps,
  totalOf,
} from '@lv-studio/lv-model';
import type { PositionProposal } from '@lv-studio/module-api';
import { describe, expect, it } from 'vitest';
import { carryManual, generateInto, positionFromProposal } from './merge.js';
import {
  resolvePriceConflict,
  priceLock,
  priceLocks,
  resetPrice,
  setPrice,
} from './price.js';
import { applyUpdate, planUpdate } from './update.js';

const AM = '2026-10-22T08:00:00.000Z';

function proposal(patch: Partial<PositionProposal> = {}): PositionProposal {
  return {
    key: 'm:a',
    titleKey: '01',
    titleName: 'Titel',
    positionNumber: '0010',
    unit: 'm²',
    shortText: 'Anstrich',
    longText: 'Anstrich Wand',
    quantity: 10,
    unitPrice: 9.8,
    contributions: [],
    skipped: [],
    formula: 'f',
    ...patch,
  };
}

function generated(patch: Partial<PositionProposal> = {}): Position {
  return positionFromProposal(proposal(patch), { moduleKey: 'm' });
}

function ok(r: ReturnType<typeof setPrice>) {
  if ('fehler' in r) throw new Error(r.fehler);
  return r.position;
}

describe('manual unit price (gbn/8)', () => {
  it('keeps original, reason and timestamp, and the effective price is unitPrice', () => {
    const p = ok(setPrice(generated(), 11.5, 'Rückimport X84', AM));
    expect(p.unitPrice).toBe(11.5);
    expect(p.manualPrice).toEqual({
      value: 11.5,
      original: 9.8,
      date: AM,
      reason: 'Rückimport X84',
    });
    // A second manual price keeps the first original.
    const q = ok(setPrice(p, 12, 'Nachverhandelt', AM));
    expect(q.manualPrice?.original).toBe(9.8);
    expect(countManualChanges([q])).toBe(1);
  });

  it('records null as original when there was no price, and refuses a Hinweistext', () => {
    const p = ok(setPrice(generated({ unitPrice: null }), 30, 'Schätzpreis', AM));
    expect(p.manualPrice?.original).toBeNull();
    expect('fehler' in setPrice({ ...generated(), kind: 'text' }, 1, 'x', AM)).toBe(true);
  });

  it('an empty „Grund / Quelle“ is accepted: original and moment kept, the log line says „ohne Angabe“', () => {
    const r = setPrice(generated(), 11.5, '  ', AM);
    if ('fehler' in r) throw new Error(r.fehler);
    expect(r.position.manualPrice).toMatchObject({ value: 11.5, original: 9.8, date: AM });
    expect(r.position.manualPrice?.reason.trim()).toBe('');
    expect(r.text).toMatch(/ · ohne Angabe$/);
    expect(ok(setPrice(generated(), 11.5, 'Angebot Müller', AM)).manualPrice?.reason).toBe('Angebot Müller');
  });

  it('resets to the price it replaced', () => {
    const p = ok(setPrice(generated(), 11.5, 'x', AM));
    const r = resetPrice(p).position;
    expect(r.unitPrice).toBe(9.8);
    expect(r.manualPrice).toBeUndefined();
  });

  it('survives a regeneration; a moved source price is a conflict, never an overwrite', () => {
    const manual = ok(setPrice(generated(), 11.5, 'x', AM));
    const same = carryManual(
      generateInto({ titles: [], proposals: [proposal()], warnings: [] }, { moduleKey: 'm' }),
      [manual],
    );
    expect(same.positions[0]?.unitPrice).toBe(11.5);
    expect(same.positions[0]?.priceConflict).toBeUndefined();

    const moved = carryManual(
      generateInto(
        { titles: [], proposals: [proposal({ unitPrice: 10.4 })], warnings: [] },
        { moduleKey: 'm' },
      ),
      [manual],
    );
    const p = moved.positions[0] as Position;
    expect(p.unitPrice).toBe(11.5);
    expect(p.priceConflict).toEqual({ source: 10.4, manual: 11.5 });
    expect(countConflicts([p])).toBe(1);

    // The planner decides.
    expect(resolvePriceConflict(p, 'source').position.unitPrice).toBe(10.4);
    const keepers = resolvePriceConflict(p, 'manual').position;
    expect(keepers.unitPrice).toBe(11.5);
    expect(keepers.manualPrice?.original).toBe(10.4);
    expect(keepers.priceConflict).toBeUndefined();
  });

  it('takes a manual EP off when the billing unit changed, and says so', () => {
    const manual = ok(setPrice(generated(), 11.5, 'x', AM));
    const r = carryManual(
      generateInto(
        { titles: [], proposals: [proposal({ unit: 'm', unitPrice: null })], warnings: [] },
        { moduleKey: 'm' },
      ),
      [manual],
    );
    const p = r.positions[0] as Position;
    expect(p.unitPrice).toBeNull();
    expect(p.manualPrice).toBeUndefined();
    expect(p.priceConflict?.manual).toBe(11.5);
    expect(p.priceConflict?.reason).toMatch(/Einheit geändert/);
  });

  it('keeps the manual EP through a source update', () => {
    const manual = ok(setPrice(generated(), 11.5, 'x', AM));
    const result = { titles: [], proposals: [proposal({ quantity: 12 })], warnings: [] };
    const plan = planUpdate([manual], [], [], result, { moduleKey: 'm' });
    const applied = applyUpdate([manual], [], plan, result, {}, { moduleKey: 'm' });
    expect(applied.positions[0]?.unitPrice).toBe(11.5);
    expect(applied.positions[0]?.manualPrice?.reason).toBe('x');
  });

  it('says which prices are the planner’s (preisSperren)', () => {
    const byHand = { ...generated({ unitPrice: 5 }), manual: true };
    const empty = generated({ unitPrice: null });
    const manuell = ok(setPrice(generated(), 11.5, 'Grund', AM));
    expect(priceLock(byHand)).toBeNull();
    expect(priceLock(empty)).toBeNull();
    expect(priceLock(generated())?.grund).toMatch(/Preisvorgabe/);
    expect(priceLock(manuell)).toEqual({ grund: 'Grund', am: AM });
    expect(Object.keys(priceLocks([byHand, manuell]))).toEqual([manuell.key]);
  });
});

describe('missing quantity (gbn/8)', () => {
  it('a proposal without quantity is marked, never priced as 0, and counted', () => {
    const p = generated({ mengeFehlt: true, quantity: 0, skipped: ['Menge offen'] });
    expect(p.quantityMissing).toBe(true);
    expect(quantityMissing(p)).toBe(true);
    expect(quantityText(p)).toBe('fehlt');
    expect(totalOf(p)).toBeNull();
    // Nothing traced to protect: the quantity can be typed without unlocking.
    expect(isUnlocked(p, 'quantity')).toBe(true);
    const sum = sumWithGaps([p, generated({ key: 'm:b', unitPrice: null })]);
    expect(sum).toMatchObject({ sum: 0, noQuantity: 1, noPrice: 1, complete: false });
    expect(gapsText(sum)).toBe('1 ohne Menge · 1 ohne Preis');
  });

  it('an LV without a single price has no total, not 0,00 € (issued X83)', () => {
    const without = [generated({ unitPrice: null }), generated({ key: 'm:b', unitPrice: null })];
    expect(withoutAnyPrice(without)).toBe(true);
    expect(netTotalOrMissing(without)).toBeNull();
    // One price is enough for a total; the gap is then counted, not hidden.
    const single = [...without, generated({ key: 'm:c' })];
    expect(withoutAnyPrice(single)).toBe(false);
    expect(netTotalOrMissing(single)).toBe(98);
    // An empty LV is not „ohne Preis": there is nothing to price.
    expect(withoutAnyPrice([])).toBe(false);
  });

  it('a typed quantity ends it', () => {
    const p = generated({ mengeFehlt: true, quantity: 0 });
    const typed: Position = {
      ...p,
      overrides: { quantity: { value: 7, original: 0, date: AM, reason: 'Aufmaß' } },
    };
    expect(quantityMissing(typed)).toBe(false);
    expect(totalOf(typed)).toBe(68.6);
  });
});
