import type { Position } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { preisdatenbankUebernehmenBehaviour } from './blocks/preisdatenbank-uebernehmen.js';
import { lvPriceRows, priceOrigin } from './price-adoption-lv.js';
import type { PriceAdoptionPayload } from './module-results.js';
import type { RunnerContext } from './runners.js';

/** A fictional position of an LV. */
function pos(key: string, oz: string, extra: Partial<Position> = {}): Position {
  return {
    key,
    oz,
    title: oz.split('.').slice(0, -1).join('.'),
    unit: 'm²',
    source: { shortText: `Text ${key}`, longText: '', quantity: 10 },
    unitPrice: null,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    ...extra,
  } as Position;
}

describe('In Preisdatenbank übernehmen: the prices of an LV (NE8.5)', () => {
  const hand = pos('a', '1.01.0010', {
    unitPrice: 12.5,
    manualPrice: {
      value: 12.5,
      original: null,
      date: '2026-12-01T10:00:00.000Z',
      reason: 'Schätzpreis aus der Preisdatenbank (3 Preise, Median)',
    },
  });
  const preset = pos('b', '1.01.0020', { unitPrice: 4 });
  const none = pos('c', '1.01.0030');
  const text = pos('d', '1.01.0040', { kind: 'text', unitPrice: null });

  it('says where each EP came from: by hand with its reason, from a file, preset', () => {
    expect(priceOrigin(hand, null)).toBe(
      'von Hand: Schätzpreis aus der Preisdatenbank (3 Preise, Median)',
    );
    expect(priceOrigin(preset, 'Angebot.X84')).toBe('aus Angebot.X84');
    expect(priceOrigin(preset, null)).toBe('vorbelegt');
  });

  it('takes the priced positions, never a text, a missing price stays missing', () => {
    const rows = lvPriceRows([hand, preset, none, text], null);
    expect(rows.map((r) => r.oz)).toEqual(['1.01.0010', '1.01.0020', '1.01.0030']);
    expect(rows[2]?.ep).toBeNull();
  });

  it('the run says what would go in, one source per LV with the price level the planner named; nothing is written', async () => {
    const run = preisdatenbankUebernehmenBehaviour.runner?.({
      lvName: 'Bodenbelag',
      now: () => '2026-12-10T09:00:00.000Z',
    } as unknown as RunnerContext);
    if (!run) throw new Error('no runner');
    const out = await run({
      instance: {
        id: 'pdu',
        definition: 'preisdatenbank-uebernehmen',
        config: { preisstand: '2026-11-30' },
      },
      inputs: { lv: [{ titles: [], positions: [hand, preset, none, text], warnings: [] }] },
    });
    const [p] = (out.list ?? []) as PriceAdoptionPayload[];
    expect(p?.aufnahmen).toHaveLength(1);
    const a = p?.aufnahmen[0];
    expect(a?.quelle).toMatchObject({ art: 'lv', preisstand: '2026-11-30' });
    expect(a?.eintraege.map((e) => [e.oz, e.ep, e.herkunft])).toEqual([
      ['1.01.0010', 12.5, 'von Hand: Schätzpreis aus der Preisdatenbank (3 Preise, Median)'],
      ['1.01.0020', 4, 'vorbelegt'],
    ]);
    expect(a?.ausgelassen).toEqual(['1.01.0030: kein Einheitspreis']);
    expect(p?.vorschau.preise).toBe(2);
  });
});
