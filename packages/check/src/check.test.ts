import type { Contribution, Position } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import {
  checkDeductionShare,
  checkOutlier,
  checkZeroQuantity,
  checkWithoutUnit,
  checkWithoutShortText,
  checkWithoutSource,
  checkOzGap,
  checkRelation,
  checkEmptyTitle,
  checkRatio,
  findingsSummary,
  inferStep,
  runChecks,
  setCheckRule,
} from './index.js';
import { defaultCheckRules } from './rules.js';

const rules = defaultCheckRules();

function row(over: Partial<Contribution> = {}): Contribution {
  return {
    subjectKind: 'raum',
    roomId: '1.01',
    roomName: 'Büro',
    storey: '1. OG',
    floorArea: 20,
    perimeter: 18,
    height: 2.75,
    effectiveHeight: 2.75,
    base: 49.5,
    deduction: 0,
    quantity: 49.5,
    ...over,
  };
}

function position(over: Partial<Position> = {}): Position {
  return {
    key: 'flaechen:plasterWall',
    oz: '1.02.0010',
    title: '1.02',
    unit: 'm²',
    // 18 m perimeter × 2,75 m, which is what the generator would produce and
    // what puts the envelope in force.
    source: { shortText: 'Wandputz', longText: 'Wandputz, einlagig', quantity: 49.5 },
    unitPrice: 18.5,
    contributions: [row()],
    skipped: [],
    formula: 'Wandfläche = Umfang × Höhe − Öffnungen > 2,50 m²',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    module: 'flaechen',
    ...over,
  };
}

describe('a quantity nobody can trace', () => {
  it('is a contradiction for a generated position', () => {
    const found = checkWithoutSource([position({ key: 'gen:1', contributions: [], formula: '' })]);
    expect(found).toHaveLength(1);
    expect(found[0]?.severity).toBe('fehler');
    expect(found[0]?.evidence.map((entry) => entry.label)).toEqual(['Menge', 'Herkunft']);
  });

  it('says hand and imported positions without a calculation once per LV, as a hint', () => {
    const found = checkWithoutSource(
      Array.from({ length: 7 }, (_, i) =>
        position({
          key: `imp:${i}`,
          oz: `01.00${i}0`,
          contributions: [],
          formula: '',
          manual: true,
        }),
      ),
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.id).toBe('ohneQuelle:importiert');
    expect(found[0]?.severity).toBe('hinweis');
    expect(found[0]?.text).toBe('7 Positionen ohne Rechenweg (importiert)');
    expect(found[0]?.evidence[0]).toEqual({ label: 'Anzahl', value: '7' });
    expect(found[0]?.evidence[1]?.value).toContain('…');
  });

  it('leaves a manual position alone when it has a written calculation path', () => {
    // Typing a number is allowed. Typing one nobody can follow is not.
    expect(
      checkWithoutSource([
        position({ contributions: [], formula: 'Pauschal nach Angebot Fa. Muster', manual: true }),
      ]),
    ).toEqual([]);
  });

  it('ignores a position that was removed by an update', () => {
    expect(
      checkWithoutSource([position({ contributions: [], formula: '', flags: { isRemoved: true } })]),
    ).toEqual([]);
  });
});

describe('a zero quantity', () => {
  it('is reported, because it adds up correctly and describes nothing', () => {
    const found = checkZeroQuantity([
      position({
        contributions: [],
        skipped: ['1.05 Lager (Höhe fehlt)'],
        overrides: { quantity: { value: 0, original: 12, reason: 'x', date: '2026-10-06' } },
      }),
    ]);
    expect(found).toHaveLength(1);
    expect(found[0]?.hint).toContain('übersprungen');
  });

  it('leaves a lump sum alone, whose quantity is 1 by definition', () => {
    expect(
      checkZeroQuantity([position({ unit: 'psch', contributions: [row({ quantity: 0 })] })]),
    ).toEqual([]);
  });
});

describe('deductions against the gross quantity', () => {
  it('reports a room whose quantity is mostly deduction', () => {
    // 49,50 m² gross, 30 m² deducted: a door list in cm², or a door counted
    // several times. The numbers are in the finding so nobody has to trust it.
    const found = checkDeductionShare(
      [position({ contributions: [row({ base: 49.5, deduction: 30, quantity: 19.5 })] })],
      rules,
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.text).toContain('60,61 %');
    expect(found[0]?.evidence).toContainEqual({ label: 'Grenzwert', value: '40,00 %' });
  });

  it('is not applied at all when the threshold is empty', () => {
    const off = setCheckRule(rules, 'deductionShareMax', null);
    expect(
      checkDeductionShare(
        [position({ contributions: [row({ base: 10, deduction: 9, quantity: 1 })] })],
        off,
      ),
    ).toEqual([]);
  });

  it('says nothing about a row with no deduction', () => {
    expect(checkDeductionShare([position()], rules)).toEqual([]);
  });
});

describe('wall area against floor area', () => {
  it('reports a ratio above the band', () => {
    // A 4 m² room with 49,50 m² of wall is a shaft at best. The position is
    // recognised as a wall quantity from its numbers, not from its wording.
    const found = checkRatio([position({ contributions: [row({ floorArea: 4 })] })], rules);
    expect(found).toHaveLength(1);
    expect(found[0]?.hint).toContain('sehr hoch oder sehr schmal');
  });

  it('reports a ratio below the band only for a full-height quantity', () => {
    const low = row({ floorArea: 100, quantity: 40, height: 2.75, effectiveHeight: 2.75 });
    expect(checkRatio([position({ contributions: [low] })], rules)).toHaveLength(1);

    // Tiles to 2,00 m in a large room are legitimately below any wall band.
    // Flagging them is the false positive that gets a check switched off.
    const partial = row({ floorArea: 100, quantity: 40, height: 2.75, effectiveHeight: 2 });
    expect(
      checkRatio(
        [
          position({
            formula: 'Fliesenfläche = Umfang × 2,00 m − Öffnungen > 0,10 m²',
            contributions: [partial],
          }),
        ],
        rules,
      ),
    ).toEqual([]);
  });

  it('only looks at quantities derived from the perimeter', () => {
    // „Deckenfläche = Bodenfläche" is 1,00 by construction and says nothing
    // about a wall. A word-matching check would have flagged it.
    expect(
      checkRatio(
        [
          position({
            formula: 'Deckenfläche = Bodenfläche',
            contributions: [row({ floorArea: 20, quantity: 20 })],
          }),
        ],
        rules,
      ),
    ).toEqual([]);
  });

  it('skips a row without a floor area instead of judging it', () => {
    expect(
      checkRatio([position({ contributions: [row({ floorArea: null })] })], rules),
    ).toEqual([]);
  });
});

describe('outliers against comparable rooms', () => {
  const normal = (id: string) =>
    row({ roomId: id, floorArea: 20, quantity: 50, base: 50, deduction: 0 });

  it('needs enough comparable rooms before it says anything', () => {
    // Three rooms: each one is the other two's outlier. That is noise.
    const few = position({
      contributions: [normal('1.01'), normal('1.02'), row({ roomId: '1.03', quantity: 400 })],
    });
    expect(checkOutlier([few], rules)).toEqual([]);
  });

  it('measures against the median, which an outlier cannot drag', () => {
    const many = position({
      contributions: [
        normal('1.01'),
        normal('1.02'),
        normal('1.03'),
        normal('1.04'),
        row({ roomId: '1.09', floorArea: 20, quantity: 400, base: 400 }),
      ],
    });
    const found = checkOutlier([many], rules);
    expect(found.map((entry) => entry.at.roomId)).toEqual(['1.09']);
    expect(found[0]?.severity).toBe('hinweis');
    expect(found[0]?.evidence).toContainEqual({ label: 'Vergleichsräume', value: '5' });
  });

  it('is not applied when either threshold is empty', () => {
    const off = setCheckRule(rules, 'outlierFactor', null);
    const many = position({
      contributions: [
        normal('1.01'),
        normal('1.02'),
        normal('1.03'),
        normal('1.04'),
        row({ roomId: '1.09', floorArea: 20, quantity: 400, base: 400 }),
      ],
    });
    expect(checkOutlier([many], off)).toEqual([]);
  });
});

describe('a relation a manual value broke', () => {
  const overridden = (value: number) =>
    position({
      contributions: [row({ perimeter: 18, height: 2.75, effectiveHeight: 2.75 })],
      overrides: {
        quantity: { value, original: 49.5, reason: 'Aufmaß vor Ort', date: '2026-10-06T10:00:00Z' },
      },
    });

  it('reports a quantity that exceeds what is geometrically possible', () => {
    // 18 m × 2,75 m is 49,50 m². Someone typed 495 — one decimal place. No
    // deduction rule and no standard can make a wall larger than its envelope.
    const found = checkRelation([overridden(495)]);
    expect(found).toHaveLength(1);
    expect(found[0]?.severity).toBe('fehler');
    expect(found[0]?.evidence).toContainEqual({
      label: 'Geometrisch höchstens',
      value: '49,50 m²',
    });
    // The reason the planner gave travels with the finding: it may well be the
    // answer, and the check is not in a position to judge it.
    expect(found[0]?.evidence).toContainEqual({ label: 'Begründung', value: 'Aufmaß vor Ort' });
  });

  it('accepts a correction within tolerance', () => {
    expect(checkRelation([overridden(50)])).toEqual([]);
  });

  it('says nothing where nothing was overridden', () => {
    // Without an override the relation holds by construction, and a check that
    // can never fail is noise in the list.
    expect(checkRelation([position()])).toEqual([]);
  });

  it('checks a skirting length against the perimeter it runs along', () => {
    const skirting = (value: number) =>
      position({
        unit: 'm',
        formula: 'Sockellänge = Umfang − lichte Türbreite je Tür',
        source: { shortText: 'Sockel', longText: '', quantity: 16.9 },
        contributions: [row({ perimeter: 18, quantity: 16.9 })],
        overrides: {
          quantity: { value, original: 16.9, reason: 'Aufmaß', date: '2026-10-06T10:00:00Z' },
        },
      });
    // Shorter than the perimeter is normal — doors, built-ins, open sides.
    expect(checkRelation([skirting(12)])).toEqual([]);
    // Longer than the perimeter is impossible.
    expect(checkRelation([skirting(25)])).toHaveLength(1);
  });

  it('says nothing for a position the generator never kept inside the envelope', () => {
    // If the generated quantity was already above the limit, this is not the
    // kind of quantity the envelope describes — and guessing otherwise would
    // flag every position whose unit happens to be m².
    const notAWall = position({
      source: { shortText: 'Sonstiges', longText: '', quantity: 9000 },
      contributions: [row({ quantity: 9000 })],
      overrides: {
        quantity: { value: 9500, original: 9000, reason: 'x', date: '2026-10-06T10:00:00Z' },
      },
    });
    expect(checkRelation([notAWall])).toEqual([]);
  });

  it('says nothing when the envelope is not derivable from the row', () => {
    const noPerimeter = position({
      contributions: [row({ perimeter: null })],
      overrides: {
        quantity: { value: 999, original: 49.5, reason: 'x', date: '2026-10-06T10:00:00Z' },
      },
    });
    expect(checkRelation([noPerimeter])).toEqual([]);
  });
});

describe('running all of them', () => {
  it('reports which checks ran, so silence can be told from being switched off', () => {
    const result = runChecks({ positions: [position()], titles: [{ key: '1.02', name: 'Putz' }] });
    expect(result.findings).toEqual([]);
    expect(result.ran).toContain('ausreisser');
    expect(result.notRun).toEqual([]);
  });

  it('names a check that was not applied, with the reason', () => {
    const off = setCheckRule(setCheckRule(rules, 'wallToFloorMin', null), 'wallToFloorMax', null);
    const result = runChecks({ positions: [position()], rules: off });
    expect(result.ran).not.toContain('verhaeltnis');
    expect(result.notRun).toEqual([
      { check: 'verhaeltnis', reason: 'Kein Band für Wand zu Boden gesetzt.' },
      // Without a title list an empty title cannot be seen — not run, not passed.
      { check: 'titelLeer', reason: 'Keine Titelliste übergeben — leere Titel nicht geprüft.' },
    ]);
  });

  it('sorts contradictions above everything else', () => {
    const result = runChecks({
      positions: [
        position({ contributions: [row({ base: 49.5, deduction: 30, quantity: 19.5 })] }),
        position({ key: 'gen:1', oz: '9.99', contributions: [], formula: '' }),
      ],
    });
    expect(result.findings[0]?.severity).toBe('fehler');
    expect(findingsSummary(result.findings)).toBe('1 × Widerspruch · 1 × auffällig');
  });

  it('says plainly when it found nothing', () => {
    expect(findingsSummary([])).toBe('Keine Auffälligkeiten gefunden.');
  });

  it('changes no position', () => {
    // The whole value of a check is that running it cannot be the reason a
    // figure moved. Frozen input would throw if anything wrote to it.
    const input = Object.freeze([
      Object.freeze(position({ contributions: [row({ base: 10, deduction: 9, quantity: 1 })] })),
    ]);
    const before = JSON.stringify(input);
    runChecks({ positions: input });
    expect(JSON.stringify(input)).toBe(before);
  });
});

describe('LV structure', () => {
  const at = (oz: string, over: Partial<Position> = {}) =>
    position({ key: `import:${oz}:${over.source?.shortText ?? ''}`, oz, title: '01', ...over });

  it('infers the step from the majority and reports nothing without one', () => {
    expect(inferStep([10, 20, 30, 60, 70], 50)).toEqual({ step: 10, count: 3, of: 4 });
    // 10 → 20 → 50: one step of 10, one of 30 — a tie, so no step and no verdict.
    expect(inferStep([10, 20, 50], 50)).toBeNull();
    expect(inferStep([10], 50)).toBeNull();
  });

  it('does not call an insertion between two numbers a gap', () => {
    // Steps 5, 5, 10, 10, 10: the title is written in tens, 0015 was inserted.
    const positions = ['10', '15', '20', '30', '40', '50'].map((n) =>
      at(`1.01.${n.padStart(4, '0')}`),
    );
    expect(checkOzGap(positions, rules)).toEqual([]);
  });

  it('switches each structure check off with an empty value, and says so', () => {
    let off = rules;
    for (const key of [
      'ozDuplicate',
      'ozStepMajority',
      'titleMinPositions',
      'shortTextMinLength',
      'unitRequired',
    ] as const) {
      off = setCheckRule(off, key, null);
    }
    const positions = [at('1.01.0010', { unit: '' }), at('1.01.0010'), at('1.01.0050')];
    const result = runChecks({ positions, rules: off, titles: [{ key: '02', name: 'leer' }] });
    expect(
      result.findings.filter((f) =>
        ['ozDoppelt', 'ozLuecke', 'titelLeer', 'ohneKurztext', 'ohneEinheit'].includes(f.check),
      ),
    ).toEqual([]);
    expect(result.notRun.map((n) => n.check)).toEqual([
      'ozDoppelt',
      'ozLuecke',
      'titelLeer',
      'ohneKurztext',
      'ohneEinheit',
    ]);
  });

  it('ships every structure value as an unconfirmed placeholder', () => {
    for (const key of [
      'ozDuplicate',
      'ozStepMajority',
      'titleMinPositions',
      'shortTextMinLength',
      'unitRequired',
    ] as const) {
      expect(rules[key]).toMatchObject({ source: 'vorbelegt', confirmed: false });
      expect(rules[key].value).not.toBeNull();
    }
  });

  it('finds a title without positions, a missing short text and a missing unit', () => {
    const positions = [
      at('1.01.0010', { source: { shortText: '', longText: '', quantity: 1 } }),
      at('1.01.0020', { unit: '' }),
    ];
    expect(
      checkEmptyTitle(
        positions,
        [
          { key: '01', name: 'A' },
          { key: '02', name: 'B' },
        ],
        rules,
      ).map((f) => f.at.oz),
    ).toEqual(['02']);
    const short = checkWithoutShortText(positions, rules);
    expect(short.map((f) => f.text)).toEqual(['Kein Kurztext: 1.01.0010']);
    expect(short[0]?.evidence.length).toBeGreaterThan(0);
    expect(checkWithoutUnit(positions, rules).map((f) => f.at.oz)).toEqual(['1.01.0020']);
  });

  it('tolerates a rule set saved before the structure checks existed', () => {
    const { ozDuplicate: _gone, ...old } = rules;
    const result = runChecks({
      positions: [at('1.01.0010'), at('1.01.0010')],
      rules: old as typeof rules,
    });
    expect(result.findings.some((f) => f.check === 'ozDoppelt')).toBe(true);
  });
});

describe('a missing quantity is missing, never „Menge 0“', () => {
  it('a position with `quantityMissing` is reported as „Menge fehlt“ and marked a missing value, not a task', () => {
    const open = position({ source: { shortText: 'Belegreife', longText: '', quantity: 0 }, quantityMissing: true, contributions: [] });
    const [finding] = checkZeroQuantity([open]);
    expect(finding?.text).toBe(`Menge fehlt: ${open.oz}`);
    expect(finding).toMatchObject({ role: 'fehlt', missing: 'menge' });
    expect(finding?.evidence[0]).toEqual({ label: 'Menge', value: 'nicht gesetzt' });
    // A real 0 stays „Menge 0“ and a task.
    const zero = checkZeroQuantity([position({ source: { shortText: 'x', longText: '', quantity: 0 }, contributions: [] })])[0];
    expect(zero?.text).toBe('Menge 0: 1.02.0010');
    expect(zero).not.toHaveProperty('role');
  });
});
