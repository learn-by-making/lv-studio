import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from './store.js';
import { lvSources, comparisonsWithOpen, proposedSource } from './zweites-lv.js';

beforeEach(async () => {
  useStore.getState().newProject();
  await useStore.getState().startDemo();
});

describe('Zweites Fenster: welche LVs, und was abweicht', () => {
  it('ohne Stapel gibt es nur dieses LV, und das ist auch der Vorschlag', () => {
    const p = useStore.getState().project;
    const q = lvSources(null, null, p, 'Dieses LV');
    expect(q.map((x) => x.id)).toEqual(['dieses']);
    expect(proposedSource(null, null, q)).toBe('dieses');
  });

  it('vergleicht nach OZ: gleiche Position gleich, geänderte Menge und EP abweichend, fehlende nur dort', () => {
    const open = useStore.getState().project?.positions ?? [];
    const p = open[0];
    if (!p) throw new Error('keine Position');
    expect(comparisonsWithOpen(p, open)).toEqual({ art: 'gleich', was: [] });
    const different = {
      ...p,
      unitPrice: (p.unitPrice ?? 0) + 1,
      overrides: { ...p.overrides, quantity: { value: 1, original: 2, date: '2026-11-03', reason: 'Test' } },
    };
    expect(comparisonsWithOpen(different, open)).toEqual({ art: 'abweichend', was: ['Menge', 'EP'] });
    expect(comparisonsWithOpen({ ...p, oz: '99.9999' }, open).art).toBe('nur-dort');
  });
});
