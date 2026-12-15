// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { useStore } from '@lv-studio/app-state';
import { beforeEach, describe, expect, it } from 'vitest';
import { LV_GRID_COLUMNS } from './lv-grid.js';
import { columnData, standChangeFor } from './lv-table.js';

const st = () => useStore.getState();

beforeEach(async () => {
  await st().startDemo();
  await st().generateLv();
}, 60_000);

describe('the column „Seit Stand“ of the LV grid (NE9)', () => {
  it('appears only once the LV has a Stand, and marks a changed and a new position from the engine’s answer', () => {
    expect(LV_GRID_COLUMNS.some((c) => c.k === 'stand')).toBe(true);
    expect(columnData().stand).toBe(false);
    expect(st().lvStandSave('Versand 1').ok).toBe(true);
    expect(columnData().stand).toBe(true);
    const p = st().project?.positions.find((x) => x.contributions.length > 0);
    if (!p) throw new Error('keine Position');
    expect(standChangeFor(p.key)).toBeUndefined();
    st().requestUnlock({ positionKey: p.key, field: 'quantity' });
    st().applyManualValue(77, 'fiktiv');
    expect(standChangeFor(p.key)).toMatchObject({ status: 'geaendert', differences: ['menge'] });
    const r = st().insertPosition(
      { title: p.title },
      { shortText: 'Von Hand', unit: 'St', quantity: 1 },
    );
    expect(r.ok).toBe(true);
    expect(r.ok && standChangeFor(r.keys[0] as string)?.status).toBe('neu');
  });
});
