import type { Project, SourceStand } from '@lv-studio/lv-model';
import { exampleStack } from '@lv-studio/stapel';
import { describe, expect, it } from 'vitest';
import { loadedStandsOf } from './loaded-stands.js';

const stand = (id: string, active: boolean): SourceStand => ({ id, source: { kind: 'raumliste' }, active, fileName: `${id}.xlsx` });

describe('loadedStandsOf', () => {
  const stack = exampleStack();
  const lv = stack.tracks.find((s) => s.phase === 'lv-erstellung' && s.trade !== null);
  const grundlagen = stack.tracks.find((s) => s.phase === 'grundlagen');
  if (!lv) throw new Error('Beispiel ohne LV-Erstellung');

  it('reads the open LV from the engine: its active Stände, under the LV’s name', () => {
    const live = { stands: [stand('stand-2', true), stand('stand-1', false)] } as Pick<Project, 'stands'>;
    const out = loadedStandsOf(stack, lv.id, live);
    expect(out.map((x) => x.track)).toContain(lv.id);
    const mine = out.find((x) => x.track === lv.id);
    expect(mine?.stands.map((s) => s.stand.id)).toEqual(['stand-2']);
    expect(mine?.stands[0]?.block).toBeNull();
    expect(mine?.name).toBe(stack.trades.find((g) => g.id === lv.trade)?.name);
  });

  it('with Grundlagen open, the engine’s project is not an LV’s: only the LVs’ stored Stände count', () => {
    const live = { stands: [stand('stand-9', true)] } as Pick<Project, 'stands'>;
    const out = loadedStandsOf(stack, grundlagen?.id ?? null, live);
    expect(out.flatMap((x) => x.stands).some((s) => s.stand.id === 'stand-9')).toBe(false);
  });

  it('nothing loaded anywhere: empty', () => {
    expect(loadedStandsOf(stack, lv.id, { stands: [] })).toEqual(loadedStandsOf(stack, 'none', null).filter((x) => x.track !== lv.id));
    expect(loadedStandsOf(null, null, null)).toEqual([]);
  });
});
