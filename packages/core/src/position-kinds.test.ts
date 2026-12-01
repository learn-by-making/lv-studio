import {
  executionLikeText,
  quantityMissing,
  type Position,
  type Title,
  addOnTargetText,
  gbnNamesToGerman,
  SCHEMA_VERSION,
} from '@lv-studio/lv-model';
import type { PositionProposal } from '@lv-studio/module-api';
import { describe, expect, it } from 'vitest';
import {
  type EditResult,
  insertExecutionDescription,
  insertDocument,
  insert,
  type Lv,
  readClipboard,
  deletePositions,
  rememberStep,
  renumber,
  undo,
  setExecutionLike,
  setPositionKind,
  setAddOnTarget,
  historyStep,
  movePositions,
  clipboardFrom,
} from './lvedit.js';
import { carryManual, type GenerationResult, positionFromProposal } from './merge.js';
import { setPrice } from './price.js';
import { migrate } from './project.js';

/** Positionsarten as an AVA knows them: the editing actions (0047, gbn/11). */

const AM = '2026-10-22T10:00:00.000Z';

function pos(key: string, oz: string, extra: Partial<Position> = {}): Position {
  return {
    key,
    oz,
    title: oz.split('.')[1] as string,
    unit: 'm²',
    source: { shortText: `Text ${key}`, longText: '', quantity: 10 },
    unitPrice: 5,
    contributions: [],
    skipped: [],
    formula: 'Wandfläche',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    module: 'trockenbau',
    ...extra,
  };
}

const TITLES: Title[] = [
  { key: '01', name: 'Wände' },
  { key: '02', name: 'Decken' },
];

function lv(): Lv {
  return {
    titles: TITLES.map((t) => ({ ...t })),
    positions: [
      pos('tb:a', '1.01.0010'),
      pos('tb:b', '1.01.0020'),
      pos('tb:c', '1.01.0030'),
      pos('tb:d', '1.02.0010'),
    ],
  };
}

function ok(r: EditResult): Extract<EditResult, { ok: true }> {
  if (!r.ok) throw new Error(r.grund);
  return r;
}

const find = (l: Lv, key: string) => l.positions.find((p) => p.key === key) as Position;

/** An LV with an AB in front of title 01 and the three walls pointing to it. */
function withExecutionDescription(): { l: Lv; ab: string } {
  const r = ok(
    insertExecutionDescription(
      lv(),
      { title: '01', before: 'tb:a' },
      { shortText: 'AB Trockenbauwände', longText: 'Gilt für alle Wände.' },
    ),
  );
  const executionDescription = r.keys[0] as string;
  const l = ok(setExecutionLike(r.lv, ['tb:a', 'tb:b', 'tb:c'], executionDescription)).lv;
  return { l, ab: executionDescription };
}

describe('Ausführungsbeschreibung (0047)', () => {
  it('is inserted with an OZ and texts, without unit, quantity and price', () => {
    const { l, ab: executionDescription } = withExecutionDescription();
    const p = find(l, executionDescription);
    expect(p.kind).toBe('ausfuehrungsbeschreibung');
    expect(p.oz).toBe('1.01.0005');
    expect(p.unit).toBe('');
    expect(p.unitPrice).toBeNull();
    expect(p.source.longText).toBe('Gilt für alle Wände.');
  });

  it('refuses an AB without a short text', () => {
    expect(insertExecutionDescription(lv(), { title: '01' }, { shortText: ' ' }).ok).toBe(
      false,
    );
  });

  it('lets three positions refer to it, by key', () => {
    const { l, ab: executionDescription } = withExecutionDescription();
    expect(l.positions.filter((p) => p.executionAs === executionDescription).map((p) => p.key)).toEqual([
      'tb:a',
      'tb:b',
      'tb:c',
    ]);
    expect(executionLikeText(find(l, 'tb:b'), l.positions)).toBe('Ausführung wie AB 1.01.0005');
  });

  it('keeps the reference through renumbering and moves', () => {
    const { l, ab: executionDescription } = withExecutionDescription();
    const fresh = ok(renumber(l)).lv;
    expect(find(fresh, executionDescription).oz).toBe('1.01.0010');
    expect(executionLikeText(find(fresh, 'tb:c'), fresh.positions)).toBe(
      'Ausführung wie AB 1.01.0010',
    );
    const shifted = ok(movePositions(fresh, [executionDescription], { title: '02', index: 0 })).lv;
    expect(executionLikeText(find(shifted, 'tb:a'), shifted.positions)).toBe(
      `Ausführung wie AB ${find(shifted, executionDescription).oz}`,
    );
    expect(find(shifted, executionDescription).title).toBe('02');
  });

  it('refuses a reference to something that is not an AB, and one from a text element', () => {
    const { l, ab: executionDescription } = withExecutionDescription();
    expect(setExecutionLike(l, ['tb:a'], 'tb:b').ok).toBe(false);
    const doc = ok(insertDocument(l, { title: '01', index: 0 }, 'Vortext'));
    expect(setExecutionLike(doc.lv, doc.keys, executionDescription).ok).toBe(false);
  });

  it('removes a reference with null', () => {
    const { l } = withExecutionDescription();
    const r = ok(setExecutionLike(l, ['tb:a'], null));
    expect(find(r.lv, 'tb:a').executionAs).toBeUndefined();
    expect(r.text).toMatch(/gelöst/);
  });

  it('is not turned into another kind while positions refer to it', () => {
    const { l, ab: executionDescription } = withExecutionDescription();
    const r = setPositionKind(l, [executionDescription], 'normal');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.grund).toMatch(/1\.01\.0010, 1\.01\.0020, 1\.01\.0030/);
  });

  it('says in the log who still points to a deleted AB', () => {
    const { l, ab: executionDescription } = withExecutionDescription();
    expect(ok(deletePositions(l, [executionDescription], AM)).text).toMatch(/darauf verweisen noch 1\.01\.0010/);
  });

  it('has no price to set', () => {
    const { l, ab: executionDescription } = withExecutionDescription();
    expect('fehler' in setPrice(find(l, executionDescription), 12, 'Angebot', AM)).toBe(true);
  });
});

describe('Dokument (Vortext)', () => {
  it('is a text element in the LV order: heading and text, no quantity, no unit, no price', () => {
    const r = ok(
      insertDocument(lv(), { title: '01', index: 0 }, 'Vortext\nIm laufenden Betrieb.'),
    );
    const d = find(r.lv, r.keys[0] as string);
    expect(d.kind).toBe('dokument');
    expect(d.source.shortText).toBe('Vortext');
    expect(d.source.longText).toBe('Im laufenden Betrieb.');
    expect([d.unit, d.unitPrice, d.source.quantity]).toEqual(['', null, 0]);
    expect(r.lv.positions.indexOf(d)).toBe(0);
    expect(insertDocument(lv(), { title: '01' }, '  ').ok).toBe(false);
  });
});

describe('setzePositionsart with the options of a kind', () => {
  it('states „mit GP" on a new Bedarfsposition unless „ohne GP" is asked for', () => {
    expect(find(ok(setPositionKind(lv(), ['tb:a'], 'bedarf')).lv, 'tb:a').withTotal).toBe(true);
    const without = ok(setPositionKind(lv(), ['tb:a'], 'bedarf', { mitGp: false }));
    expect(find(without.lv, 'tb:a').withTotal).toBe(false);
    expect(without.text).toBe('Positionsart Bedarfsposition ohne GP: 1.01.0010');
  });

  it('sets Wahlgruppe and role, and still takes the Wahlgruppe as a plain string', () => {
    const r = ok(
      setPositionKind(lv(), ['tb:a'], 'wahl', { wahlGruppe: 'A', wahlRolle: 'grund' }),
    );
    expect(find(r.lv, 'tb:a')).toMatchObject({ kind: 'wahl', alternativeGroup: 'A', alternativeRole: 'grund' });
    expect(find(ok(setPositionKind(lv(), ['tb:a'], 'wahl', 'B')).lv, 'tb:a').alternativeGroup).toBe(
      'B',
    );
    expect(setPositionKind(lv(), ['tb:a'], 'wahl', { wahlRolle: 'x' as 'grund' }).ok).toBe(false);
  });

  it('drops the fields of the old kind', () => {
    const w = ok(
      setPositionKind(lv(), ['tb:a'], 'wahl', { wahlGruppe: 'A', wahlRolle: 'grund' }),
    ).lv;
    const n = find(ok(setPositionKind(w, ['tb:a'], 'zulage')).lv, 'tb:a');
    expect(n.kind).toBe('zulage');
    expect(n.alternativeGroup).toBeUndefined();
    expect(n.alternativeRole).toBeUndefined();
  });

  it('refuses to turn a generated position into an AB (its quantity would be lost)', () => {
    const r = setPositionKind(lv(), ['tb:a'], 'ausfuehrungsbeschreibung');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.grund).toMatch(/berechnete Menge/);
  });

  it('turns a hand position into an AB and back: the quantity is then missing, not 0', () => {
    const byHand = {
      ...lv(),
      positions: [...lv().positions, pos('manual:x', '1.01.0040', { manual: true })],
    };
    const executionDescription = ok(setPositionKind(byHand, ['manual:x'], 'ausfuehrungsbeschreibung')).lv;
    expect(find(executionDescription, 'manual:x')).toMatchObject({ unit: '', unitPrice: null });
    const back = find(ok(setPositionKind(executionDescription, ['manual:x'], 'normal')).lv, 'manual:x');
    expect(quantityMissing(back)).toBe(true);
  });

  it('refuses to take quantity and price from a position a Zulage is based on', () => {
    const byHand = {
      ...lv(),
      positions: [
        pos('manual:x', '1.01.0040', { manual: true }),
        pos('manual:z', '1.01.0050', { manual: true, kind: 'zulage', addOnTo: 'manual:x' }),
      ],
    };
    expect(setPositionKind(byHand, ['manual:x'], 'text').ok).toBe(false);
  });
});

describe('Zulage zu', () => {
  it('sets the base by key, shown with its current OZ, and keeps it through renumbering', () => {
    const z = ok(setPositionKind(lv(), ['tb:c'], 'zulage', { zulageZu: 'tb:a' })).lv;
    expect(find(z, 'tb:c').addOnTo).toBe('tb:a');
    const fresh = ok(
      renumber(ok(movePositions(z, ['tb:a'], { title: '01', after: 'tb:b' })).lv),
    ).lv;
    expect(addOnTargetText(find(fresh, 'tb:c'), fresh.positions)).toBe(
      `Zulage zu ${find(fresh, 'tb:a').oz}`,
    );
  });

  it('refuses a Zulage to itself, to a missing position, and on a position that is no Zulage', () => {
    const z = ok(setPositionKind(lv(), ['tb:c'], 'zulage')).lv;
    expect(setAddOnTarget(z, ['tb:c'], 'tb:c').ok).toBe(false);
    expect(setAddOnTarget(z, ['tb:c'], 'gibt-es-nicht').ok).toBe(false);
    expect(setAddOnTarget(z, ['tb:a'], 'tb:b').ok).toBe(false);
    expect(find(ok(setAddOnTarget(z, ['tb:c'], 'tb:b')).lv, 'tb:c').addOnTo).toBe('tb:b');
  });
});

describe('the planner’s kind layer survives regeneration, undo and paste', () => {
  it('carryManual keeps role, GP choice and both references on generated positions', () => {
    const { l, ab: executionDescription } = withExecutionDescription();
    let x = ok(setPositionKind(l, ['tb:b'], 'bedarf', { mitGp: false })).lv;
    x = ok(setPositionKind(x, ['tb:c'], 'zulage', { zulageZu: 'tb:a' })).lv;
    x = ok(setPositionKind(x, ['tb:d'], 'wahl', { wahlGruppe: 'A', wahlRolle: 'alternativ' })).lv;
    const newResult: GenerationResult = { titles: TITLES, positions: lv().positions };
    const fresh = carryManual(newResult, x.positions, x.titles);
    expect(find(fresh, 'tb:a').executionAs).toBe(executionDescription);
    expect(find(fresh, 'tb:b')).toMatchObject({ kind: 'bedarf', withTotal: false });
    expect(find(fresh, 'tb:c')).toMatchObject({
      kind: 'zulage',
      addOnTo: 'tb:a',
      executionAs: executionDescription,
    });
    expect(find(fresh, 'tb:d')).toMatchObject({ alternativeGroup: 'A', alternativeRole: 'alternativ' });
    expect(find(fresh, executionDescription).kind).toBe('ausfuehrungsbeschreibung');
  });

  it('undo after a regeneration brings the reference back', () => {
    const { l } = withExecutionDescription();
    const without = ok(setExecutionLike(l, ['tb:a'], null)).lv;
    const history = rememberStep({ undo: [], redo: [] }, historyStep(l, without, 'Verweis', AM));
    const fresh: GenerationResult = { titles: TITLES, positions: lv().positions };
    const regen = carryManual(fresh, without.positions, without.titles);
    const back = undo(regen, history);
    expect(back && find(back.lv, 'tb:a').executionAs).toBe(
      l.positions.find((p) => p.key === 'tb:a')?.executionAs,
    );
  });

  it('pasting into another LV drops a reference whose key is not there', () => {
    const { l } = withExecutionDescription();
    const c = clipboardFrom(l, ['tb:a'], 'kopieren', 'Nordtor');
    const parsed = readClipboard(c.json);
    if (!parsed.ok) throw new Error(parsed.grund);
    const foreign: Lv = { titles: TITLES, positions: [pos('x:a', '1.01.0010')] };
    const r = ok(insert(foreign, parsed, { title: '01' }, { quelle: 'Anderes' }));
    expect(find(r.lv, r.keys[0] as string).executionAs).toBeUndefined();
    const here = ok(insert(l, parsed, { title: '01' }, { quelle: 'Anderes' }));
    expect(find(here.lv, here.keys[0] as string).executionAs).toBeDefined();
  });

  it('writes „—" for the quantity of an AB in the clipboard table', () => {
    const { l, ab: executionDescription } = withExecutionDescription();
    const row = clipboardFrom(l, [executionDescription], 'kopieren', 'x').tsv.split('\n')[1] as string;
    expect(row.split('\t')[3]).toBe('');
    expect(row.split('\t')[6]).toBe('ausfuehrungsbeschreibung');
  });
});

describe('generated proposals and the format (gbn/11)', () => {
  const suggestion = (extra: Partial<PositionProposal>): PositionProposal => ({
    key: 'eb:1',
    titleKey: '01',
    titleName: 'Wände',
    positionNumber: '0010',
    unit: 'm²',
    shortText: 'Wand',
    longText: '',
    quantity: 12,
    unitPrice: null,
    contributions: [],
    skipped: [],
    formula: '',
    ...extra,
  });

  it('takes Bedarf ohne GP and a Wahl role from a proposal, recorded in kindSource', () => {
    const b = positionFromProposal(suggestion({ positionsart: 'bedarf', mitGp: false }), {
      moduleKey: 'eb',
    });
    expect(b).toMatchObject({
      kind: 'bedarf',
      withTotal: false,
      kindSource: { kind: 'bedarf', withTotal: false },
    });
    const w = positionFromProposal(
      suggestion({ positionsart: 'wahl', wahlGruppe: 'A', wahlRolle: 'grund' }),
      { moduleKey: 'eb' },
    );
    expect(w.kindSource).toEqual({ kind: 'wahl', alternativeGroup: 'A', alternativeRole: 'grund' });
  });

  it('gives a proposed AB no quantity, no unit and no price', () => {
    const p = positionFromProposal(
      suggestion({ positionsart: 'ausfuehrungsbeschreibung', mengeFehlt: true }),
      { moduleKey: 'eb' },
    );
    expect([p.unit, p.unitPrice, p.source.quantity, p.quantityMissing]).toEqual([
      '',
      null,
      0,
      undefined,
    ]);
  });

  it('migrates gbn/10 → gbn/11: every Bedarfsposition states „mit GP", Wahl roles stay open', () => {
    // Built with today's names, written as the old file did (gbn/17 names).
    const old = gbnNamesToGerman({
      schemaVersion: 'gbn/10',
      name: 'Alt',
      positions: [
        pos('a', '1.01.0010', { kind: 'bedarf', kindSource: { kind: 'bedarf' } }),
        pos('b', '1.01.0020', { kind: 'wahl', alternativeGroup: 'A' }),
        pos('c', '1.01.0030'),
      ],
      history: {
        undo: [
          {
            label: 'x',
            at: AM,
            before: {
              titles: [],
              order: ['a'],
              positions: [pos('a', '1.01.0010', { kind: 'bedarf' })],
            },
            after: { titles: [], order: ['a'], positions: [] },
          },
        ],
        redo: [],
      },
    });
    const fresh = migrate(old) as {
      schemaVersion: string;
      positions: Position[];
      history: { undo: { before: { positions: Position[] } }[] };
    };
    expect(fresh.schemaVersion).toBe(SCHEMA_VERSION);
    expect(fresh.positions[0]).toMatchObject({
      withTotal: true,
      kindSource: { kind: 'bedarf', withTotal: true },
    });
    expect(fresh.positions[1]?.alternativeRole).toBeUndefined();
    expect(fresh.positions[2]?.withTotal).toBeUndefined();
    expect(fresh.history.undo[0]?.before.positions[0]?.withTotal).toBe(true);
  });

  it('migrates gbn/11 → gbn/12: a Stundenlohnposition becomes a Grundposition, the total stays', () => {
    // A gbn/11 kind the schema no longer has.
    const STUNDENLOHN = 'stundenlohn' as unknown as 'normal';
    // Built with today's names, written as the old file did (gbn/17 names).
    const old = gbnNamesToGerman({
      schemaVersion: 'gbn/11',
      name: 'Alt',
      positions: [
        pos('a', '1.01.0010', { kind: STUNDENLOHN, kindSource: { kind: STUNDENLOHN } }),
        pos('b', '1.01.0020', { kind: 'bedarf', withTotal: true }),
      ],
      history: {
        undo: [
          {
            label: 'x',
            at: AM,
            before: {
              titles: [],
              order: ['a'],
              positions: [pos('a', '1.01.0010', { kind: STUNDENLOHN })],
            },
            after: { titles: [], order: ['a'], positions: [] },
          },
        ],
        redo: [],
      },
    });
    const fresh = migrate(old) as {
      schemaVersion: string;
      positions: Position[];
      history: { undo: { before: { positions: Position[] } }[] };
    };
    expect(fresh.schemaVersion).toBe(SCHEMA_VERSION);
    expect(fresh.positions[0]).toMatchObject({ kind: 'normal', kindSource: { kind: 'normal' } });
    expect(fresh.positions[1]).toMatchObject({ kind: 'bedarf', withTotal: true });
    expect(fresh.history.undo[0]?.before.positions[0]?.kind).toBe('normal');
  });
});
