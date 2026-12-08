/**
 * The steps of making the LV over a hand-built state and a hand-built run report: no store, no
 * demo project, no run of the chain.
 */
import type { GenerationResult } from '@lv-studio/core';
import { emptyProject, type Position } from '@lv-studio/lv-model';
import {
  type Bundle,
  blockFingerprints,
  type RunReport,
  runSummary,
  type Workflow,
} from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { EMPTY_MODULE_RESULTS } from '../module-results.js';
import type { StoreState } from '../store.js';
import {
  checkResultAfter,
  fingerprintsAfter,
  type RunLinks,
  resultsPatch,
  runEndOf,
  runOptionsOf,
  runPlanOf,
} from './generate-lv.js';

const AT = '2026-12-06T10:00:00.000Z';
const now = () => AT;

/** Liste (Räume) → Flächengewerke → LV → Mengencheck. */
const CHAIN: Workflow = {
  id: 'w',
  name: 'Kette',
  blocks: [
    { id: 'liste', definition: 'liste', config: { listType: 'raeume' } },
    { id: 'flg', definition: 'flaechengewerke', config: {} },
    { id: 'lv', definition: 'lv', config: {} },
    { id: 'check', definition: 'mengencheck', config: {} },
  ],
  connections: [
    { from: 'liste', to: 'flg', fromPort: 'list', toPort: 'list' },
    { from: 'flg', to: 'lv', fromPort: 'positions', toPort: 'positions' },
    { from: 'lv', to: 'check', fromPort: 'lv', toPort: 'lv' },
  ],
};

/** A chain without an LV block (a Produkte track, say). */
const NO_LV: Workflow = {
  id: 'w2',
  name: 'Ohne LV',
  blocks: [{ id: 'herstellertexte-neutralisieren', definition: 'herstellertexte-neutralisieren', config: {} }],
  connections: [],
};

const DOOR = { code: 'tuer', message: 'Tür T1 ohne Raum' };

function snapshot(over: Partial<Record<keyof StoreState, unknown>> = {}): StoreState {
  return {
    project: { ...emptyProject('Musterhaus'), log: [] },
    workflow: CHAIN,
    settings: { rules: {} },
    rooms: [],
    bim: {
      model: null,
      mapped: null,
      fileName: null,
      pickedType: null,
      pickedFields: [],
      filters: [],
      includeUnclear: false,
    },
    ifcSource: null,
    openings: [],
    fixtures: [],
    listTable: null,
    listKind: null,
    listMapping: [],
    listSettings: {},
    fansTable: null,
    fansMapping: null,
    fansDerived: [],
    checkRules: {},
    notes: [],
    services: [],
    equivalent: 'oder gleichwertig',
    hints: [],
    costsAssignment: [],
    trackContext: null,
    runReport: null,
    runFingerprints: null,
    doorWarnings: [DOOR],
    fixtureWarnings: [],
    moduleResults: EMPTY_MODULE_RESULTS,
    ownBlockRuns: [],
    ...over,
  } as unknown as StoreState;
}

const links: RunLinks = {
  moduleKey: 'flaechen',
  files: () => undefined,
  fileList: () => [],
  state: () => snapshot(),
  stack: () => null,
  now,
  ablegen: () => {},
};
const noFiles = () => [];

function report(over: Partial<RunReport> & { outputs?: Map<string, Bundle> } = {}): RunReport {
  return { ran: [], skipped: [], outputs: new Map(), cyclic: false, ...over };
}

function position(key: string, oz: string): Position {
  return { key, oz, shortText: `Position ${oz}`, flags: {} } as unknown as Position;
}

const LV: GenerationResult = {
  titles: [{ key: '01', name: 'Bodenbelag' }],
  positions: [position('p1', '01.0010'), position('p2', '01.0020')],
  gone: [
    { key: 'p3', oz: '01.0030', shortText: 'Sockelleiste', kept: true },
    { key: 'p4', oz: '01.0040', shortText: 'Schutz', kept: false },
  ],
} as unknown as GenerationResult;

const CHECK = { findings: [{ id: 'f1' }], ran: ['menge'], notRun: [] };

describe('what the run needs', () => {
  it('nothing runs without a project', () => {
    expect(runPlanOf(snapshot({ project: null }), undefined, links, noFiles)).toBeNull();
  });

  it('takes the plain values from the snapshot and the live links from the store', () => {
    const plan = runPlanOf(
      snapshot({ trackContext: { name: 'Bodenbeläge', trade: 'Bodenbelag', track: 't1' } }),
      undefined,
      links,
      noFiles,
    );
    expect(plan?.target).toBeUndefined();
    expect(plan?.force).toBe(false);
    expect(plan?.changed).toBeNull();
    expect(plan?.mainRid).toBe('lv');
    expect(plan?.context.mainLv).toBe('lv');
    expect(plan?.context.lvName).toBe('Bodenbeläge');
    expect(plan?.context.trade).toBe('Bodenbelag');
    expect(plan?.context.moduleKey).toBe('flaechen');
    expect(plan?.context.ifcModelle).toEqual([]);
    expect(plan?.context.bimTable).toBeNull();
    expect(plan?.context.state).toBe(links.state);
    expect(plan?.context.ablegen).toBe(links.ablegen);
  });

  it('a full run passes no target and nothing to reuse', () => {
    const plan = runPlanOf(snapshot(), { showProgress: true }, links, noFiles);
    const options = plan
      ? runOptionsOf(plan, { frozen: () => undefined, onProgress: () => {} })
      : null;
    expect(options?.target).toBeUndefined();
    expect(options?.reuse).toBeUndefined();
    expect(options?.breathe).toBe(true);
  });
});

describe('a forced run', () => {
  it('runs only its target, never writes the LV, and the main LV it ran reads „veraltet“', () => {
    const last = report({ ran: ['liste', 'flg', 'lv', 'check'] });
    const then = blockFingerprints(CHAIN, noFiles);
    const s = snapshot({ runReport: last, runFingerprints: then });
    const plan = runPlanOf(s, { target: 'liste', force: true }, links, noFiles);
    if (!plan) throw new Error('no plan');
    expect(plan.force).toBe(true);
    const options = runOptionsOf(plan, { frozen: () => undefined, onProgress: () => {} });
    expect(options.reuse).toBe(last);
    expect(['liste', 'flg', 'lv'].map((id) => options.isStale?.(id))).toEqual([
      true,
      false,
      false,
    ]);

    const run = report({
      ran: ['liste', 'flg', 'lv', 'check'],
      reused: ['check'],
      outputs: new Map([['lv', { lv: [LV] }]]),
    });
    const prints = fingerprintsAfter(plan, run, noFiles);
    expect(prints.fresh).toEqual(['liste', 'flg', 'lv']);
    expect(prints.runFingerprints.lv).toBe('!');

    const end = runEndOf(
      plan,
      run,
      { fresh: prints.fresh, moduleResults: EMPTY_MODULE_RESULTS, checkResult: null },
      s,
      now,
    );
    expect(end.kind).toBe('refreshed');
    expect(end.toast).toBeNull();
    expect(end.patch).toEqual({ runReport: run, warnings: [DOOR], checkResult: null });
  });
});

describe('the four ends', () => {
  it('a refresh that did not reach the main LV keeps the LV and says „Aktualisiert“', () => {
    const then = blockFingerprints(CHAIN, noFiles);
    const s = snapshot({
      runReport: report({ ran: ['liste', 'flg', 'lv', 'check'] }),
      runFingerprints: then,
    });
    const plan = runPlanOf(s, { target: 'flg' }, links, noFiles);
    if (!plan) throw new Error('no plan');
    const run = report({
      ran: ['liste', 'flg', 'lv', 'check'],
      reused: ['liste', 'lv', 'check'],
    });
    const prints = fingerprintsAfter(plan, run, noFiles);
    expect(prints.fresh).toEqual(['flg']);
    // Kept behind a block that ran again: out of date. Kept before it: its fingerprint of the last run.
    expect(prints.runFingerprints.lv).toBe('!');
    expect(prints.runFingerprints.check).toBe('!');
    expect(prints.runFingerprints.liste).toBe(then.liste);

    const end = runEndOf(
      plan,
      run,
      { fresh: prints.fresh, moduleResults: EMPTY_MODULE_RESULTS, checkResult: null },
      s,
      now,
    );
    expect(end.kind).toBe('refreshed');
    expect(end.toast).toEqual({ title: 'Aktualisiert', text: runSummary(run) });
  });

  it('nothing produced: „Kein LV erzeugt“ with the block that stopped it', () => {
    const s = snapshot();
    const plan = runPlanOf(s, undefined, links, noFiles);
    if (!plan) throw new Error('no plan');
    const run = report({
      ran: ['liste'],
      skipped: [
        { id: 'flg', label: 'Flächengewerke', reason: 'Keine Räume mit Höhe', upstream: false },
        { id: 'lv', label: 'LV', reason: 'Kein Eingang', upstream: true },
      ],
    });
    const end = runEndOf(
      plan,
      run,
      { fresh: run.ran, moduleResults: EMPTY_MODULE_RESULTS, checkResult: null },
      s,
      now,
    );
    expect(end.kind).toBe('no-lv');
    expect(end.toast).toEqual({
      title: 'Kein LV erzeugt',
      text: 'Flächengewerke: Keine Räume mit Höhe',
    });
    expect(end.patch).toEqual({ runReport: run, warnings: [DOOR], checkResult: null });
  });

  it('a chain without an LV block that produced something ran fine: „Kette ausgeführt“', () => {
    const s = snapshot({ workflow: NO_LV, ownBlockRuns: [{ id: 'herstellertexte-neutralisieren' }] });
    const plan = runPlanOf(s, undefined, links, noFiles);
    if (!plan) throw new Error('no plan');
    expect(plan.mainRid).toBeNull();
    const run = report({ ran: ['herstellertexte-neutralisieren'] });
    const end = runEndOf(
      plan,
      run,
      { fresh: run.ran, moduleResults: EMPTY_MODULE_RESULTS, checkResult: null },
      s,
      now,
    );
    expect(end.kind).toBe('chain-ran');
    expect(end.toast).toEqual({ title: 'Kette ausgeführt', text: runSummary(run) });
  });

  it('an LV produced becomes the project’s LV, with its log lines and „LV erzeugt“', () => {
    const s = snapshot();
    const plan = runPlanOf(s, undefined, links, noFiles);
    if (!plan) throw new Error('no plan');
    const run = report({
      ran: ['liste', 'flg', 'lv', 'check'],
      outputs: new Map<string, Bundle>([
        [
          'flg',
          {
            positions: [
              { positions: [], warnings: [{ code: 'hoehe', message: 'Raum 1.01 ohne Höhe' }] },
            ],
          },
        ],
        ['lv', { lv: [LV] }],
        ['check', { findings: [CHECK] }],
      ]),
    });
    const checkResult = checkResultAfter(run);
    expect(checkResult).toEqual({ findings: CHECK.findings, ran: ['menge'], notRun: [] });
    const end = runEndOf(
      plan,
      run,
      { fresh: run.ran, moduleResults: EMPTY_MODULE_RESULTS, checkResult },
      s,
      now,
    );
    if (end.kind !== 'lv') throw new Error(end.kind);
    expect(end.logLines).toEqual([
      `LV erzeugt: 2 Positionen, noch keine Preise · ${runSummary(run)}`,
      'Quellzeile entfallen, Position bleibt als „entfallen“ mit den Werten von Hand: 01.0030 Sockelleiste',
      'Quellzeile entfallen, Position ohne Werte von Hand aus dem LV genommen: 01.0040 Schutz',
    ]);
    // The log keeps the newest entry first.
    expect(end.patch.project?.log.map((e) => [e.kind, e.text, e.ts])).toEqual(
      [...end.logLines].reverse().map((t) => ['generation', t, AT]),
    );
    expect(end.patch.project?.positions).toBe(LV.positions);
    expect(end.patch.project?.titles).toBe(LV.titles);
    expect(end.patch.warnings).toEqual([DOOR, { code: 'hoehe', message: 'Raum 1.01 ohne Höhe' }]);
    expect(end.patch.checkResult).toBe(checkResult);
    expect(end.patch.flowStep).toBe(4);
    expect(end.patch.selected).toBe('p1');
    expect(end.patch.dirty).toBe(true);
    expect(end.patch.saved).toBe(false);
    expect('workflow' in end.patch).toBe(false);
    expect(end.toast).toEqual({ title: 'LV erzeugt', text: `2 Positionen · ${runSummary(run)}` });
  });
});

describe('after the run', () => {
  it('no check ran: no check result, rather than an empty one', () => {
    expect(
      checkResultAfter(report({ ran: ['lv'], outputs: new Map([['lv', { lv: [LV] }]]) })),
    ).toBeNull();
  });

  it('the results keep the graph when no Schätzpreise proposal is to be kept', () => {
    const filed = {};
    const patch = resultsPatch(CHAIN, report({ ran: ['lv'] }), EMPTY_MODULE_RESULTS, filed);
    expect(patch.filedFiles).toBe(filed);
    expect(patch.moduleResults).toBe(EMPTY_MODULE_RESULTS);
    expect('workflow' in patch).toBe(false);
    expect('hints' in patch).toBe(false);
  });
});
