import {
  applyUpdate,
  carryManual,
  diffRooms,
  generateInto,
  manualPosition,
  nextHistoryId,
  planUpdate,
  setOverride,
  unlockField,
} from '@lv-studio/core';
import {
  DEMO_MAPPING,
  defaultPrices,
  defaultRules,
  defaultTemplates,
  demoTableV1,
  demoTableV2,
  generate,
  parseRooms,
} from '@lv-studio/flaechen';
import { type Position, quantityOf, value } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';

/**
 * The source-update flow end to end: demo list v1 → one manual change →
 * list v2 → preview → apply with a decision.
 */

const OPTIONS = { moduleKey: 'flaechen' };
const settings = {
  rules: defaultRules(),
  prices: defaultPrices(),
  templates: defaultTemplates(),
};

function runGenerate(table: typeof demoTableV1) {
  const { rooms } = parseRooms(table, DEMO_MAPPING);
  return { rooms, result: generate({ rooms, ...settings }) };
}

const v1 = runGenerate(demoTableV1);
const v2 = runGenerate(demoTableV2);
const initial = generateInto(v1.result, OPTIONS);

describe('diffRooms', () => {
  const diff = diffRooms(v1.rooms, v2.rooms);

  it('finds the two added, three changed and one removed room', () => {
    expect(diff.added.map((r) => r.id)).toEqual(['2.12', '2.13']);
    expect(diff.removed.map((r) => r.id)).toEqual(['1.11']);
    expect(diff.changed.map((r) => r.id).sort()).toEqual(['0.05', '1.04', '2.03']);
  });

  it('reports which fields changed, field by field', () => {
    const office = diff.changed.find((r) => r.id === '1.04');
    expect(office?.fields).toEqual([
      { field: 'Fläche', before: '24,60', after: '27,10' },
      { field: 'Umfang', before: '20,40', after: '21,40' },
    ]);
  });

  it('counts the rest as unchanged', () => {
    expect(diff.unchanged).toBe(v2.rooms.length - diff.added.length - diff.changed.length);
  });

  it('ignores row order', () => {
    const shuffled = [...v1.rooms].reverse();
    const diffSame = diffRooms(v1.rooms, shuffled);
    expect(diffSame.added).toEqual([]);
    expect(diffSame.removed).toEqual([]);
    expect(diffSame.changed).toEqual([]);
  });
});

describe('planUpdate', () => {
  it('shows new, changed and removed positions without applying anything', () => {
    const plan = planUpdate(initial.positions, v1.rooms, v2.rooms, v2.result, OPTIONS);

    // Kautschuk appears in v2 (new room 2.13) → a new position.
    expect(plan.effects.filter((e) => e.kind === 'new').map((e) => e.key)).toEqual([
      'flaechen:rubber',
    ]);
    // Room 1.11 was the only Estrich room → the sealed-screed position falls away.
    expect(plan.effects.filter((e) => e.kind === 'removed').map((e) => e.key)).toEqual([
      'flaechen:screedSealed',
    ]);
    expect(plan.effects.filter((e) => e.kind === 'changed').length).toBeGreaterThan(0);
    expect(initial.positions.some((p) => p.flags.isChanged)).toBe(false);
  });

  it('reports no conflict when nothing was changed by hand', () => {
    const plan = planUpdate(initial.positions, v1.rooms, v2.rooms, v2.result, OPTIONS);
    expect(plan.conflicts).toEqual([]);
  });
});

describe('a manual value meeting a changed source value', () => {
  // Hand-edit the carpet quantity, which v2 changes too (room 0.05 becomes carpet).
  const target = initial.positions.find((p) => p.key === 'flaechen:carpet');
  if (!target) throw new Error('fixture: carpet position missing');
  const edited = setOverride(
    target,
    'quantity',
    400,
    'Aufmaß vor Ort',
    '2026-10-10T09:00:00.000Z',
    nextHistoryId([]),
  );
  const positions = initial.positions.map((p) => (p.key === target.key ? edited.position : p));
  const history = [edited.change];
  const plan = planUpdate(positions, v1.rooms, v2.rooms, v2.result, OPTIONS);

  it('is reported as exactly one conflict', () => {
    expect(plan.conflicts).toHaveLength(1);
    expect(plan.conflicts[0]).toMatchObject({
      id: 'flaechen:carpet.quantity',
      field: 'quantity',
      fieldLabel: 'Menge',
      manualValue: '400,00 m²',
      reason: 'Aufmaß vor Ort',
    });
  });

  it('keeps the manual value when the planner decides so, and re-bases it', () => {
    const applied = applyUpdate(
      positions,
      history,
      plan,
      v2.result,
      {
        'flaechen:carpet.quantity': 'manual',
      },
      OPTIONS,
    );
    const carpet = applied.positions.find((p) => p.key === 'flaechen:carpet');
    expect(quantityOf(carpet!)).toBe(400);
    expect(carpet?.conflicts.quantity).toBeUndefined();
    // `original` now points at the new source value, so the next update
    // compares against what the source says today.
    expect(carpet?.overrides.quantity?.original).toBe(carpet?.source.quantity);
    expect(applied.openConflicts).toBe(0);
  });

  it('drops the manual value when the planner takes the source value', () => {
    const applied = applyUpdate(
      positions,
      history,
      plan,
      v2.result,
      {
        'flaechen:carpet.quantity': 'source',
      },
      OPTIONS,
    );
    const carpet = applied.positions.find((p) => p.key === 'flaechen:carpet');
    expect(carpet?.overrides.quantity).toBeUndefined();
    expect(quantityOf(carpet!)).toBe(carpet?.source.quantity);
    // The history line survives, marked as superseded — it is not deleted.
    expect(applied.manualHistory[0]).toMatchObject({ status: 'durch Quellwert ersetzt' });
  });

  it('leaves an undecided conflict open and visible', () => {
    const applied = applyUpdate(positions, history, plan, v2.result, {}, OPTIONS);
    const carpet = applied.positions.find((p) => p.key === 'flaechen:carpet');
    expect(carpet?.conflicts.quantity).toMatchObject({ manual: 400 });
    expect(applied.openConflicts).toBe(1);
    // The manual value still wins until the planner decides.
    expect(quantityOf(carpet!)).toBe(400);
  });
});

describe('applyUpdate', () => {
  const plan = planUpdate(initial.positions, v1.rooms, v2.rooms, v2.result, OPTIONS);
  const applied = applyUpdate(initial.positions, [], plan, v2.result, {}, OPTIONS);

  it('never deletes a position whose rooms are gone', () => {
    const sealed = applied.positions.find((p) => p.key === 'flaechen:screedSealed');
    expect(sealed).toBeDefined();
    expect(sealed?.flags.isRemoved).toBe(true);
    expect(quantityOf(sealed!)).toBe(0);
    expect(sealed?.contributions).toEqual([]);
  });

  it('appends a new position at the end of its title', () => {
    const rubber = applied.positions.find((p) => p.key === 'flaechen:rubber');
    expect(rubber?.flags.isNew).toBe(true);
    expect(rubber?.oz).toBe('1.05.0030');
  });

  it('keeps the LV sorted by OZ', () => {
    const ozs = applied.positions.map((p) => p.oz);
    expect([...ozs].sort()).toEqual(ozs);
  });

  it('records the rooms, positions and decisions for the log', () => {
    const titles = applied.details.sections.map((s) => s.title);
    expect(titles).toEqual(['Räume', 'Positionen']);
    const rooms = applied.details.sections[0]?.rows ?? [];
    expect(rooms.filter((r) => r.kind === 'neu')).toHaveLength(2);
    expect(rooms.filter((r) => r.kind === 'entfernt')).toHaveLength(1);
  });

  it('leaves manual positions untouched', () => {
    const manual = {
      ...initial.positions[0]!,
      key: 'manual:1.05.0090',
      oz: '1.05.0090',
      manual: true as const,
    };
    const result = applyUpdate([...initial.positions, manual], [], plan, v2.result, {}, OPTIONS);
    const found = result.positions.find((p) => p.key === 'manual:1.05.0090');
    expect(found).toEqual(manual);
  });

  it('updates the texts when the contributing rooms change', () => {
    const carpet = applied.positions.find((p) => p.key === 'flaechen:carpet');
    // Room 0.05 switched from Linoleum to Teppich in v2.
    expect(value(carpet!, 'longText')).toContain('0.05');
  });
});

/**
 * Regenerating is not starting over.
 *
 * Found by the Mengencheck: its envelope check never fired, because running the
 * check regenerates the LV and the manual value it was meant to judge had
 * silently disappeared. Every path that regenerates was affected — changing a
 * billing unit, loading a door list, adopting rooms from a model — and in each
 * of them the planner's typed value, its reason and its timestamp were simply
 * gone. `carryManual` is the fix and this is the test that keeps it.
 */
describe('a regeneration keeps the manual layer', () => {
  const settings = {
    rules: defaultRules(),
    prices: defaultPrices(),
    templates: defaultTemplates(),
  };
  const { rooms } = parseRooms(demoTableV1, DEMO_MAPPING);
  const fresh = () => generateInto(generate({ rooms, ...settings }), { moduleKey: 'flaechen' });

  const withOverride = () => {
    const first = fresh();
    const target = first.positions.find((p) => p.key === 'flaechen:plasterWall') as Position;
    const changed = setOverride(
      unlockField(target, 'quantity'),
      'quantity',
      1200,
      'Aufmaß vor Ort',
      '2026-10-06T10:00:00Z',
      1,
    ).position;
    return [changed, ...first.positions.filter((p) => p.key !== changed.key)];
  };

  it('keeps the value, the reason and the unlocked state', () => {
    const carried = carryManual(fresh(), withOverride());
    const position = carried.positions.find((p) => p.key === 'flaechen:plasterWall') as Position;
    expect(quantityOf(position)).toBe(1200);
    expect(position.overrides.quantity).toMatchObject({ reason: 'Aufmaß vor Ort' });
    expect(position.unlocked.quantity).toBe(true);
  });

  it('reports a conflict instead of letting the new source value win silently', () => {
    // The same manual value, but the source moved under it: revision 2 of the
    // room list is the fixture the update flow already uses for exactly this.
    const changedSource = parseRooms(demoTableV2, DEMO_MAPPING);
    const regenerated = generateInto(generate({ rooms: changedSource.rooms, ...settings }), {
      moduleKey: 'flaechen',
    });

    const carried = carryManual(regenerated, withOverride());
    const position = carried.positions.find((p) => p.key === 'flaechen:plasterWall') as Position;
    // The manual value still stands — and the planner is told the ground moved.
    expect(quantityOf(position)).toBe(1200);
    expect(position.conflicts.quantity).toMatchObject({ manual: 1200 });
  });

  it('does not delete a position the planner wrote by hand', () => {
    // No generator produces it, so nothing would ever bring it back.
    const byHand = manualPosition(
      { title: '01', unit: 'psch', shortText: 'Baustelleneinrichtung', quantity: 1 },
      fresh().positions,
    );
    const carried = carryManual(fresh(), [...fresh().positions, byHand]);
    expect(carried.positions.find((p) => p.key === byHand.key)).toBeDefined();
  });

  it('leaves a first generation exactly as it was', () => {
    const first = fresh();
    expect(carryManual(first, [])).toEqual(first);
  });
});
