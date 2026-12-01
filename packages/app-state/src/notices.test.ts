/**
 * „Hinweise“ of the open LV (sorted in round 2): tasks (counted) and missing
 * values (not counted), collected from the run report, the node states, the rules, the LV, the
 * project folder and the marks; sorted by a field, never by the sentence; nothing judged anew.
 */
import {
  addBlock,
  type BlockInstance,
  type Bundle,
  connect,
  emptyWorkflow,
  type RunReport,
  type Workflow,
  workflowKindNode,
} from '@lv-studio/workflow';
import type { Position } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import type { LinkedCheck } from './project-folder.js';
import { openMarksIn } from './check-marks.js';
import { NOTICE_ORDER, projectNoticesOf } from './notices.js';

function construction(blocks: string[], wire: [string, string][] = []): Workflow {
  let w = emptyWorkflow('Test');
  for (const b of blocks) w = addBlock(w, b).workflow;
  for (const [a, b] of wire) w = connect(w, a, b);
  return w;
}

/** One Workflow node `wf` around `inner`, as the LV track has them. */
function track(inner: Workflow): { top: Workflow; node: BlockInstance } {
  const base = workflowKindNode('positions', 'wf');
  const node: BlockInstance = { ...base, config: { ...(base.config as object), workflow: inner } };
  return { top: { ...emptyWorkflow('LV-Erstellung'), blocks: [node] }, node };
}

function makeReport(r: Partial<RunReport>): RunReport {
  return { ran: [], skipped: [], outputs: new Map(), cyclic: false, ...r };
}

const PLACE = { track: 'sp-1', phase: 'lv-erstellung' as const, trade: 'g-1' };

const INNER = construction(
  ['raumliste', 'flaechengewerke', 'lv', 'mengencheck', 'schaetzpreise'],
  [
    ['raumliste', 'flaechengewerke'],
    ['flaechengewerke', 'lv'],
    ['lv', 'mengencheck'],
    ['lv', 'schaetzpreise'],
  ],
);

/** A full run with a warning, a conflict carried on by the price block, findings and a check not applied. */
function fullRun(): RunReport {
  const lv = { titles: [], positions: [{ conflicts: { quantity: {} } }, { conflicts: {} }] };
  const outputs = new Map<string, Bundle>([
    ['wf/raumliste', { rooms: [{}, {}] }],
    [
      'wf/flaechengewerke',
      {
        positions: [
          {
            titles: [],
            proposals: [{}],
            warnings: [{ kind: 'hoehe', text: 'Raum 1.02 ohne Höhe', hint: '' }],
          },
        ],
      },
    ],
    ['wf/lv', { lv: [lv] }],
    [
      'wf/mengencheck',
      {
        findings: [
          {
            findings: [{ text: 'Wand auffällig' }],
            ran: [],
            notRun: [{ check: 'x', reason: 'Schwelle leer' }],
          },
        ],
      },
    ],
    ['wf/schaetzpreise', { lv: [lv] }],
  ]);
  return makeReport({
    ran: ['wf/raumliste', 'wf/flaechengewerke', 'wf/lv', 'wf/mengencheck', 'wf/schaetzpreise'],
    outputs,
  });
}

describe('projectNoticesOf', () => {
  const NONE = { tasks: [], missing: [] };

  it('an empty project, no run: two empty lists, not an error', () => {
    expect(projectNoticesOf({ workflow: emptyWorkflow('leer'), report: null })).toEqual(NONE);
    const { top } = track(INNER);
    expect(
      projectNoticesOf({
        workflow: top,
        report: null,
        place: PLACE,
        folder: { message: null, check: null },
      }),
    ).toEqual(NONE);
  });

  it('never throws on a graph it cannot read', () => {
    const broken = {
      blocks: [{ id: 'x', definition: 'workflow', config: { workflow: { blocks: null } } }],
      connections: null,
    } as unknown as Workflow;
    expect(() => projectNoticesOf({ workflow: broken, report: makeReport({}), rules: { a: { value: 1, confirmed: false } } })).not.toThrow();
  });

  it('a partial run: the block that did not run is listed with its reason and its station; the ones behind it are not', () => {
    const { top } = track(INNER);
    const report = makeReport({
      skipped: [
        {
          id: 'wf/raumliste',
          label: 'Raumliste',
          reason: 'Keine Raumliste geladen.',
          upstream: false,
        },
        {
          id: 'wf/flaechengewerke',
          label: 'Flächengewerke',
          reason: 'Raumliste lief nicht.',
          upstream: true,
        },
        { id: 'wf/lv', label: 'LV', reason: 'Flächengewerke lief nicht.', upstream: true },
      ],
    });
    const { tasks } = projectNoticesOf({ workflow: top, report, place: PLACE });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      kind: 'nichtGelaufen',
      text: 'Raumliste: Keine Raumliste geladen.',
      target: {
        kind: 'workflow',
        phase: 'lv-erstellung',
        track: 'sp-1',
        trade: 'g-1',
        node: 'wf',
        station: 'raumliste',
      },
    });
  });

  it('each task of a run: warnings, conflicts once at the LVZ, findings — in the order of what stops, then what to check; a check not applied is no task', () => {
    const { top } = track(INNER);
    const report = fullRun();
    report.skipped.push({
      id: 'wf/extra',
      label: 'Extra',
      reason: 'Keine Datei.',
      upstream: false,
    });
    const { tasks, missing } = projectNoticesOf({ workflow: top, report, place: PLACE });
    expect(tasks.map((n) => n.kind)).toEqual(['nichtGelaufen', 'konflikt', 'pruefen', 'befunde']);
    expect(missing).toEqual([]);
    const conflict = tasks.find((n) => n.kind === 'konflikt');
    expect(conflict).toMatchObject({ count: 1, target: { node: 'wf', station: 'lv' } });
    expect(tasks.find((n) => n.kind === 'pruefen')).toMatchObject({
      text: 'Flächengewerke',
      count: 1,
      lines: ['Raum 1.02 ohne Höhe'],
    });
    expect(tasks.find((n) => n.kind === 'befunde')?.lines).toEqual(['Wand auffällig']);
    // The order is the declared one.
    const ranks = tasks.map((n) => NOTICE_ORDER.indexOf(n.kind));
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
  });

  it('sorted by the field a message carries, never by its sentence: information goes, a missing template is a missing value, a missing price or quantity is counted from the LV only', () => {
    const { top } = track(INNER);
    const report = fullRun();
    const fg = report.outputs.get('wf/flaechengewerke') as { positions: { warnings: unknown[] }[] };
    (fg.positions[0] as { warnings: unknown[] }).warnings = [
      // The same words as a task would have: the role decides, not the text.
      { kind: 'finishRecognised', role: 'information', text: 'Belag „Teppich“ als Teppich erkannt', hint: '' },
      { kind: 'finishUnknown', role: 'fehlt', missing: 'vorlage', text: 'Belag „Betonwerkstein“: keine Positionsvorlage — nicht ausgeschrieben', hint: '' },
      { kind: 'finishUnknown', role: 'fehlt', missing: 'vorlage', text: 'Decke „Sichtbeton“: keine Positionsvorlage — nicht ausgeschrieben', hint: '' },
      { kind: 'price', role: 'fehlt', missing: 'preis', text: '2 Position(en) ohne Einheitspreis', hint: '' },
    ];
    // „Mengen zuordnen“: a quantity left open on purpose is a missing value; one without position is a task.
    const mzu = report.outputs.get('wf/mengencheck') as { findings: { findings: unknown[] }[] };
    (mzu.findings[0] as { findings: unknown[] }).findings = [
      { text: '1.01 Belegreife: Menge offen — die Bauleitung legt sie fest.', role: 'fehlt', missing: 'menge' },
      { text: 'Zementestrich: gerechnete Menge ohne Position in der Positionsliste.' },
    ];
    const positions = [
      { key: 'a', oz: '1.01', flags: {}, quantityMissing: true, overrides: {}, unitPrice: null },
      { key: 'b', oz: '1.02', flags: {}, overrides: {}, unitPrice: null },
      { key: 'c', oz: '1.03', flags: {}, overrides: {}, unitPrice: 3 },
      { key: 'd', oz: '1.04', flags: { isRemoved: true }, quantityMissing: true, overrides: {}, unitPrice: null },
    ] as unknown as Position[];
    const { tasks, missing } = projectNoticesOf({ workflow: top, report, place: PLACE, positions });
    // The generator has no task left; the check one.
    expect(tasks.some((n) => n.kind === 'pruefen')).toBe(false);
    expect(tasks.find((n) => n.kind === 'befunde')).toMatchObject({ count: 1, lines: ['Zementestrich: gerechnete Menge ohne Position in der Positionsliste.'] });
    expect(missing).toEqual([
      { id: 'fehlt:mengen', kind: 'mengen', count: 1, target: { kind: 'position', key: 'a' } },
      { id: 'fehlt:preise', kind: 'preise', count: 2, target: { kind: 'position', key: 'a' } },
      {
        id: 'fehlt:vorlagen',
        kind: 'vorlagen',
        count: 2,
        lines: ['Belag „Betonwerkstein“: keine Positionsvorlage — nicht ausgeschrieben', 'Decke „Sichtbeton“: keine Positionsvorlage — nicht ausgeschrieben'],
        target: { kind: 'workflow', node: 'wf', station: 'flaechengewerke', track: 'sp-1', phase: 'lv-erstellung', trade: 'g-1' },
      },
    ]);
  });

  it('„Regeln bestätigen“: per block that applies the rules, the set values not confirmed; empty values are no task; gone when confirmed', () => {
    const { top } = track(INNER);
    const rules = {
      a: { value: 0.1, confirmed: false },
      b: { value: 2.5, confirmed: true },
      c: { value: null, confirmed: false },
      d: { value: 7, confirmed: false },
    };
    const { tasks } = projectNoticesOf({ workflow: top, report: null, place: PLACE, rules });
    expect(tasks).toEqual([
      {
        id: 'regeln:wf/flaechengewerke',
        kind: 'regeln',
        text: 'Flächengewerke',
        count: 2,
        target: { kind: 'workflow', node: 'wf', station: 'flaechengewerke', track: 'sp-1', phase: 'lv-erstellung', trade: 'g-1' },
      },
    ]);
    const confirmed = Object.fromEntries(Object.entries(rules).map(([k, v]) => [k, v.value == null ? v : { ...v, confirmed: true }]));
    expect(projectNoticesOf({ workflow: top, report: null, place: PLACE, rules: confirmed }).tasks).toEqual([]);
    // Without a block that applies them, nothing to confirm here.
    expect(projectNoticesOf({ workflow: emptyWorkflow('x'), report: null, rules }).tasks).toEqual([]);
  });

  it('„nicht aktuell“ is one task with the number of blocks, not one per block', () => {
    const { top } = track(INNER);
    // '!': kept from an earlier run while a block before ran again — the block and all behind it are not current.
    const { tasks } = projectNoticesOf({
      workflow: top,
      report: fullRun(),
      runFingerprints: { 'wf/flaechengewerke': '!' },
      place: PLACE,
    });
    const stale = tasks.filter((n) => n.kind === 'nichtAktuell');
    expect(stale).toHaveLength(1);
    expect(stale[0]?.count).toBeGreaterThanOrEqual(4);
    expect(stale[0]?.target).toMatchObject({ node: 'wf', station: 'flaechengewerke' });
    // after what is to check
    expect(tasks.findIndex((n) => n.kind === 'nichtAktuell')).toBeGreaterThan(tasks.findIndex((n) => n.kind === 'befunde'));
  });

  it('the project folder: its own sentences, last; it leads to „Ablage“', () => {
    const check = {
      at: '2026-11-21T10:00:00Z',
      found: {},
      stands: {},
      unknown: [],
      report: {
        fehlend: [{}],
        veraendert: [],
        unbekannt: [],
        nochVorhanden: [],
        unveraendert: 3,
        zusammenfassung: '1 Datei fehlt im Projektordner.',
      },
    } as unknown as LinkedCheck;
    const { tasks } = projectNoticesOf({
      workflow: emptyWorkflow('x'),
      report: null,
      folder: { message: 'Raumliste.csv: nicht abgelegt.', check },
    });
    expect(tasks.map((n) => [n.kind, n.text])).toEqual([
      ['ordner', '1 Datei fehlt im Projektordner.'],
      ['ordner', 'Raumliste.csv: nicht abgelegt.'],
    ]);
    expect(tasks[0]?.target).toEqual({ kind: 'werkzeug', id: 'ablage' });
    expect(tasks[0]?.count).toBe(1);
  });

  it('a folder check without missing or changed files says nothing', () => {
    const check = {
      at: '',
      found: {},
      stands: {},
      unknown: [],
      report: {
        fehlend: [],
        veraendert: [],
        unbekannt: [],
        nochVorhanden: [],
        unveraendert: 3,
        zusammenfassung: 'Alles in Ordnung.',
      },
    } as unknown as LinkedCheck;
    expect(
      projectNoticesOf({
        workflow: emptyWorkflow('x'),
        report: null,
        folder: { message: null, check },
      }),
    ).toEqual(NONE);
  });

  it('the open Prüfmarken: one task with their number, a line per mark, leading to the first marked position', () => {
    const position = (key: string, oz: string, marks: unknown[]) =>
      ({ key, oz, flags: {}, marks }) as unknown as Parameters<typeof openMarksIn>[0][number];
    const marks = openMarksIn([
      position('a', '01.01', []),
      position('b', '01.02', [
        { id: 'm1', field: 'quantity', note: 'Aufmaß prüfen', at: '2026-11-21T10:00:00Z' },
        { id: 'm2', at: '2026-11-21T10:01:00Z', done: { at: '2026-11-21T11:00:00Z' } },
      ]),
      position('c', '02.01', [{ id: 'm1', at: '2026-11-21T10:02:00Z', kind: 'duplikat' }]),
    ]);
    const { tasks } = projectNoticesOf({ workflow: emptyWorkflow('x'), report: null, marks });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      kind: 'pruefmarken',
      count: 2,
      lines: ['01.02 Menge · „Aufmaß prüfen“', '02.01 Position · Duplikat'],
      target: { kind: 'position', key: 'b' },
    });
    // A done mark only: no task.
    const done = openMarksIn([
      position('b', '01.02', [{ id: 'm1', at: 'x', done: { at: 'y' } }]),
    ]);
    expect(projectNoticesOf({ workflow: emptyWorkflow('x'), report: null, marks: done })).toEqual(NONE);
    // Its place in the order: after the checkpoints, before „nicht aktuell“.
    expect(NOTICE_ORDER.indexOf('pruefmarken')).toBe(NOTICE_ORDER.indexOf('checkpoint') + 1);
    expect(NOTICE_ORDER.indexOf('nichtAktuell')).toBe(NOTICE_ORDER.indexOf('pruefmarken') + 1);
  });
});
