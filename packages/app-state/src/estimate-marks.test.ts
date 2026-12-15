import type { Position } from '@lv-studio/lv-model';
import { blockFingerprints, blockWithId, type Workflow } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import {
  adoptionSentence,
  confirmPrices,
  estimateAdoption,
  estimateFillsOf,
  estimateMarks,
  estimateRows,
  keepEstimateFills,
  lvEstimates,
  mainLvEstimates,
  openEstimateCount,
  revokePrices,
} from './estimate-marks.js';
import { fillNullPrices, mergeLvParts, offersFrom, pricedLvOut } from './price-fill.js';
import type { EstimatedPricesPayload } from './module-results.js';

/** Schätzpreise bestätigen: confirmations on the SCH block, marks in the LV. */

const pos = (key: string, unitPrice: number | null, extra: Partial<Position> = {}): Position =>
  ({
    key,
    oz: `01.${key}`,
    title: '01',
    unit: 'm²',
    source: { shortText: `Position ${key}`, quantity: 10 },
    unitPrice,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    ...extra,
  }) as unknown as Position;

const workflow = (): Workflow => ({
  id: 'w',
  name: 'Bodenbelag',
  blocks: [
    {
      id: 'wf-lv',
      definition: 'workflow',
      label: 'LV zusammenstellen',
      config: {
        workflow: {
          id: 'i',
          name: 'LV zusammenstellen',
          blocks: [
            {
              id: 'sch',
              definition: 'schaetzpreise',
              label: 'Schätzpreise für Lücken',
              config: {},
            },
            { id: 'lv', definition: 'lv', config: { main: true } },
          ],
          connections: [{ from: 'sch', to: 'lv', fromPort: 'prices', toPort: 'prices' }],
        },
      },
    },
  ],
  connections: [],
});

const payload: EstimatedPricesPayload = {
  kind: 'schaetzpreise',
  block: 'sch',
  vorschlaege: [
    {
      positionKey: 'a',
      lv: 'LV',
      oz: '01.a',
      kurztext: 'A',
      einheit: 'm²',
      kandidaten: [],
      min: 10,
      median: 12.5,
      max: 15,
      vorschlag: 12.5,
      grund: 'Median',
      hinweise: [],
    },
    {
      positionKey: 'b',
      lv: 'LV',
      oz: '01.b',
      kurztext: 'B',
      einheit: 'm²',
      kandidaten: [],
      min: 4,
      median: 4,
      max: 4,
      vorschlag: 4,
      grund: 'ein Ansatz',
      hinweise: [],
    },
    {
      positionKey: 'c',
      lv: 'LV',
      oz: '01.c',
      kurztext: 'C',
      einheit: 'm²',
      kandidaten: [],
      min: null,
      median: null,
      max: null,
      vorschlag: null,
      grund: 'kein Ansatz',
      hinweise: [],
    },
  ],
  ansaetze: 2,
  bericht: [],
};

const who = { at: '2026-11-08T10:00:00.000Z', by: 'a. muster' };

describe('Schätzpreise in the LV', () => {
  it('a fill from Schätzpreise names its block; a read price that agrees makes it no estimate', () => {
    const lv = { titles: [], positions: [pos('a', null), pos('b', null)] };
    const only = fillNullPrices(lv, offersFrom([payload]));
    expect(only.fills.map((f) => f.estimate)).toEqual(['sch', 'sch']);
    const backed = fillNullPrices(lv, [
      ...offersFrom([payload]),
      { oz: '01.a', unit: 'm²', unitPrice: 12.5, source: 'Angebot.X84' },
    ]);
    expect(backed.fills.find((f) => f.positionKey === 'a')?.estimate).toBeUndefined();
    expect(backed.fills.find((f) => f.positionKey === 'b')?.estimate).toBe('sch');
  });

  it('a part LV hands its Schätzpreise on through the merge and the SCH copy', () => {
    const part = {
      titles: [],
      positions: [pos('a', 12.5)],
      priceFills: [
        { positionKey: 'a', oz: '01.a', unitPrice: 12.5, source: 'Schätzpreis', estimate: 'sch' },
      ],
    };
    const merged = mergeLvParts([part, { titles: [], positions: [pos('x', 3)] }]);
    expect(merged.fills).toEqual([
      { positionKey: 'a', oz: '01.a', unitPrice: 12.5, source: 'Schätzpreis', estimate: 'sch' },
    ]);
    const out = pricedLvOut({ lv: [part] }, { ...payload, block: 'sch-2' });
    const copy = out.lv?.[0] as { priceFills: { positionKey: string; estimate?: string }[] };
    expect(copy.priceFills.map((f) => [f.positionKey, f.estimate])).toEqual([['a', 'sch']]);
  });

  it('marks an unconfirmed Schätzpreis open, a confirmed one confirmed; a price by hand or a changed price is none', () => {
    const fills = [
      { positionKey: 'a', unitPrice: 12.5, block: 'sch' },
      { positionKey: 'b', unitPrice: 4, block: 'sch' },
      { positionKey: 'm', unitPrice: 9, block: 'sch' },
      { positionKey: 'z', unitPrice: 7, block: 'sch' },
    ];
    const positions = [
      pos('a', 12.5),
      pos('b', 4),
      pos('m', 9, {
        manualPrice: { value: 9, original: null, reason: 'Angebot', date: who.at },
      } as Partial<Position>),
      pos('z', 8),
    ];
    const w = confirmPrices(workflow(), 'sch', [{ positionKey: 'b', unitPrice: 4 }], who);
    const marks = estimateMarks(w, fills, positions);
    expect([...marks.keys()]).toEqual(['a', 'b']);
    expect(marks.get('a')).toMatchObject({ state: 'open', blockName: 'Schätzpreise für Lücken' });
    expect(marks.get('b')).toMatchObject({
      state: 'confirmed',
      confirmed: { by: 'a. muster', at: who.at, unitPrice: 4 },
    });
    expect(openEstimateCount(marks)).toBe(1);
  });
});

describe('confirming on the SCH block', () => {
  it('confirms several at once, all at once, and takes a confirmation back', () => {
    let w = confirmPrices(
      workflow(),
      'sch',
      [
        { positionKey: 'a', unitPrice: 12.5 },
        { positionKey: 'b', unitPrice: 4 },
      ],
      who,
    );
    expect(estimateRows(w, payload).map((r) => r.state)).toEqual(['confirmed', 'confirmed', null]);
    w = revokePrices(w, 'sch', ['a']);
    expect(estimateRows(w, payload).map((r) => r.state)).toEqual(['open', 'confirmed', null]);
    w = revokePrices(w, 'sch', ['b']);
    expect(blockWithId(w, 'sch')?.block.priceConfirmations).toBeUndefined();
  });

  it('a confirmation holds for its price: another proposal after a run is open again', () => {
    const w = confirmPrices(workflow(), 'sch', [{ positionKey: 'a', unitPrice: 12.5 }], who);
    const moved = {
      ...payload,
      vorschlaege: payload.vorschlaege.map((v) =>
        v.positionKey === 'a' ? { ...v, vorschlag: 13 } : v,
      ),
    };
    expect(estimateRows(w, moved)[0]?.state).toBe('open');
  });

  it('confirming changes no fingerprint: nothing is out of date, no Prüfpunkt reopens', () => {
    const before = blockFingerprints(workflow());
    const after = blockFingerprints(
      keepEstimateFills(
        confirmPrices(workflow(), 'sch', [{ positionKey: 'a', unitPrice: 12.5 }], who),
        'lv',
        [{ positionKey: 'a', unitPrice: 12.5, block: 'sch' }],
      ),
    );
    expect(after).toEqual(before);
  });
});

describe('the main LV keeps its Schätzpreise', () => {
  it('without a run the kept fills mark the LV; with a run the fills of the run win', () => {
    const w = keepEstimateFills(workflow(), 'lv', [
      { positionKey: 'a', unitPrice: 12.5, block: 'sch' },
    ]);
    expect(keepEstimateFills(w, 'lv', [{ positionKey: 'a', unitPrice: 12.5, block: 'sch' }])).toBe(
      w,
    );
    const project = { positions: [pos('a', 12.5), pos('b', 4)] };
    expect([...mainLvEstimates({ workflow: w, runReport: null, project }).keys()]).toEqual(['a']);
    const runReport = {
      ran: ['wf-lv/lv'],
      skipped: [],
      cyclic: false,
      outputs: new Map<string, Record<string, unknown[]>>([
        [
          'wf-lv/lv',
          {
            lv: [
              {
                titles: [],
                positions: project.positions,
                priceFills: [
                  {
                    positionKey: 'b',
                    oz: '01.b',
                    unitPrice: 4,
                    source: 'Schätzpreis',
                    estimate: 'sch',
                  },
                ],
              },
            ],
          },
        ],
      ]),
    };
    expect([...mainLvEstimates({ workflow: w, runReport, project }).keys()]).toEqual(['b']);
    expect([...lvEstimates({ workflow: w, runReport }, 'wf-lv/lv').keys()]).toEqual(['b']);
    expect(estimateFillsOf(undefined)).toEqual([]);
  });
});

describe('Schätzpreise übernehmen (NB4.5)', () => {
  it('takes only confirmed proposals, leaves an EP by hand and a position without a proposal alone', () => {
    const w = confirmPrices(workflow(), 'sch', [{ positionKey: 'a', unitPrice: 12.5 }], who);
    const positions = [pos('a', null), pos('b', null), pos('c', null)];
    const a = estimateAdoption(w, payload, positions);
    expect(a.take).toEqual([{ positionKey: 'a', oz: '01.a', unitPrice: 12.5, reason: 'Median', replaces: null }]);
    // b has a proposal nobody confirmed; c has none and is not counted at all.
    expect(a.open).toBe(1);
    expect(adoptionSentence(a, 1)).toBe('1 Schätzpreis als EP in 1 Position übernommen; 1 Vorschlag ist noch nicht bestätigt.');
  });

  it('a confirmation for another price does not hold; an EP by hand stays and is named; one already in is not doubled', () => {
    let w = confirmPrices(workflow(), 'sch', [{ positionKey: 'a', unitPrice: 11 }], who);
    expect(estimateAdoption(w, payload, [pos('a', null)]).take).toEqual([]);
    w = confirmPrices(w, 'sch', [{ positionKey: 'a', unitPrice: 12.5 }, { positionKey: 'b', unitPrice: 4 }], who);
    const hand = { value: 9, original: null, date: who.at, reason: 'eigener Preis' };
    const taken = { value: 12.5, original: null, date: who.at, reason: 'Median' };
    const a = estimateAdoption(w, payload, [pos('a', 12.5, { manualPrice: taken }), pos('b', 9, { manualPrice: hand })]);
    expect(a.take).toEqual([]);
    expect(a.done).toEqual(['01.a']);
    expect(a.ownPrice).toEqual(['01.b']);
    expect(adoptionSentence(a, 0)).toBe(
      'Kein Schätzpreis übernommen; 1 Position hat schon einen EP von Hand und bleibt, wie sie ist (01.b); 1 war schon übernommen.',
    );
    // Narrowed to one position, and a removed one is gone.
    const gone = estimateAdoption(w, payload, [pos('a', null, { flags: { isRemoved: true } } as Partial<Position>)], ['a']);
    expect(gone.gone).toEqual(['01.a']);
    expect(gone.open).toBe(0);
  });
});
