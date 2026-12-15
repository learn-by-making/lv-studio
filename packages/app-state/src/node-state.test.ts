import {
  addBlock,
  type Bundle,
  connect,
  emptyWorkflow,
  INPUT_NODE_ID,
  innerWorkflow,
  OUTPUT_NODE_ID,
  type RunReport,
  type Workflow,
  WORKFLOW_KINDS,
  workflowKindNode,
} from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { nodeBalance, blockFingerprints, nodeStates, nodeState, passThroughRan } from './node-state.js';

function construction(blocks: string[], wire: [string, string][] = []): Workflow {
  let w = emptyWorkflow('Test');
  for (const b of blocks) w = addBlock(w, b).workflow;
  for (const [a, b] of wire) w = connect(w, a, b);
  return w;
}

function makeReport(r: Partial<RunReport> & { outputs?: Map<string, Bundle> }): RunReport {
  return { ran: [], skipped: [], outputs: new Map(), cyclic: false, ...r };
}

describe('knotenZustand (Zustand am Knoten)', () => {
  it('before any run: an input not wired is an error, a source is open', () => {
    const workflow = construction(['liste', 'lv']);
    const e = { workflow, report: null, path: [] };
    const lv = nodeState(e, 'lv');
    expect(lv.stage).toBe('fehler');
    expect(lv.error?.kind).toBe('eingangFehlt');
    expect(lv.run).toBe(false);
    expect(nodeState(e, 'liste').stage).toBe('offen');
  });

  it('a block skipped for a reason of its own is an error with that reason', () => {
    const workflow = construction(['liste', 'flaechengewerke'], [['liste', 'flaechengewerke']]);
    const report = makeReport({ skipped: [{ id: 'liste', label: 'Raumliste', reason: 'Keine Raumliste geladen.', upstream: false }] });
    const z = nodeState({ workflow, report, path: [] }, 'liste');
    expect(z.stage).toBe('fehler');
    expect(z.error).toEqual({ kind: 'nichtGelaufen', text: 'Keine Raumliste geladen.' });
  });

  it('a door list with nothing to read while the project has no doors is a Hinweis, not an error (KB6.4)', () => {
    const workflow = construction(['liste', 'flaechengewerke'], [['liste', 'flaechengewerke']]);
    const reason = 'Keine Türliste geladen.';
    const report = makeReport({ skipped: [{ id: 'liste', label: 'Liste', reason, upstream: false, hint: true }] });
    const z = nodeState({ workflow, report, path: [] }, 'liste');
    expect(z.stage).toBe('warnung');
    expect(z.error).toBeNull();
    expect(z.warnings).toEqual([{ kind: 'pruefen', count: 1, texts: [reason], items: [{ text: reason, role: 'information' }] }]);
    // It gave nothing: missing stays missing.
    expect(z.results).toEqual([]);
    expect(z.ran).toBe(false);
  });

  it('an open Prüfpunkt is a mark at the output and a task, never the node’s state „prüfen“ (NF3); other warnings keep theirs', () => {
    const workflow = construction(['liste']);
    const report = makeReport({ ran: ['liste'], outputs: new Map([['liste', { list: [{}] }]]) });
    const open = nodeState({ workflow, report, path: [], marks: { checkpoints: new Map([['liste', 'open']]) } }, 'liste');
    expect(open.stage).toBe('gut');
    expect(open.checkpoint).toBe('open');
    expect(open.warnings).toEqual([{ kind: 'checkpoint', count: 1, texts: [] }]);
    const confirmed = nodeState({ workflow, report, path: [], marks: { checkpoints: new Map([['liste', 'confirmed']]) } }, 'liste');
    expect(confirmed).toMatchObject({ stage: 'gut', checkpoint: 'confirmed', warnings: [] });
    // A warning of its own stays „prüfen“ with the Prüfpunkt beside it.
    const hint = makeReport({ ran: ['liste'], outputs: new Map([['liste', { positions: [{ proposals: [], warnings: [{ text: 'Höhe fehlt' }] }] }]]) });
    expect(nodeState({ workflow, report: hint, path: [], marks: { checkpoints: new Map([['liste', 'open']]) } }, 'liste').stage).toBe('warnung');
  });

  it('a block that waits on one before it waits (◌), not a second error or warning (the cause is there)', () => {
    const workflow = construction(['liste', 'flaechengewerke'], [['liste', 'flaechengewerke']]);
    const report = makeReport({
      skipped: [
        { id: 'liste', label: 'Raumliste', reason: 'Keine Raumliste geladen.', upstream: false },
        { id: 'flaechengewerke', label: 'Flächengewerke', reason: 'Raumliste lief nicht.', upstream: true },
      ],
    });
    const z = nodeState({ workflow, report, path: [] }, 'flaechengewerke');
    expect(z.stage).toBe('wartet');
    expect(z.error).toBeNull();
    expect(z.warnings).toEqual([{ kind: 'vorgelagert', count: 1, texts: ['Raumliste lief nicht.'] }]);
  });

  it('ran: counts what a planner counts, and the findings, warnings and conflicts make a warning', () => {
    const workflow = construction(['liste', 'flaechengewerke', 'lv', 'mengencheck'], [
      ['liste', 'flaechengewerke'],
      ['flaechengewerke', 'lv'],
      ['lv', 'mengencheck'],
    ]);
    const conflict = { conflicts: { quantity: {} } };
    const outputs = new Map<string, Bundle>([
      ['liste', { list: [{}] }],
      ['flaechengewerke', { positions: [{ titles: [], proposals: [{}, {}], warnings: [{ kind: 'hoehe', text: 'Raum 1.02 ohne Höhe', hint: '' }] }] }],
      ['lv', { lv: [{ titles: [], positions: [conflict, { conflicts: {} }] }] }],
      ['mengencheck', { findings: [{ findings: [{ text: 'Wand auffällig' }], ran: [], notRun: [{ check: 'x', reason: 'Schwelle leer' }] }] }],
    ]);
    const report = makeReport({ ran: ['liste', 'flaechengewerke', 'lv', 'mengencheck'], outputs });
    const e = { workflow, report, path: [] };
    const room = nodeState(e, 'liste');
    expect(room.stage).toBe('gut');
    expect(room.results).toEqual([{ port: 'list', count: 1 }]);
    const gen = nodeState(e, 'flaechengewerke');
    expect(gen.stage).toBe('warnung');
    expect(gen.results).toEqual([{ port: 'positions', count: 2 }]);
    expect(gen.warnings).toEqual([{ kind: 'pruefen', count: 1, texts: ['Raum 1.02 ohne Höhe'], items: [{ text: 'Raum 1.02 ohne Höhe' }] }]);
    const lv = nodeState(e, 'lv');
    expect(lv.warnings).toEqual([{ kind: 'konflikt', count: 1, texts: [] }]);
    expect(lv.results).toEqual([{ port: 'lv', count: 2 }]);
    const check = nodeState(e, 'mengencheck');
    expect(check.warnings.map((w) => w.kind)).toEqual(['befunde', 'nichtGeprueft']);
    expect(check.results).toEqual([{ port: 'findings', count: 1 }]);
    expect(nodeBalance(e)).toMatchObject({ gut: 1, warnung: 3, fehler: 0 });
    expect(nodeStates(e).size).toBe(4);
  });

  it('a block with no code is „geplant" — never an error; a former Plus block is open (one build, 0065)', () => {
    const workflow = construction(['qualitaetspruefung']);
    expect(nodeState({ workflow, report: null, path: [] }, 'qualitaetspruefung').stage).toBe('geplant');
    const w2 = construction(['preisspiegel']);
    expect(nodeState({ workflow: w2, report: null, path: [] }, w2.blocks[0]?.id as string).stage).not.toBe('geplant');
  });

  it('inside a Workflow node the report is read by path', () => {
    const workflow = construction(['liste']);
    const report = makeReport({ skipped: [{ id: 'knoten1/liste', label: 'Raumliste', reason: 'Keine Datei.', upstream: false }] });
    expect(nodeState({ workflow, report, path: ['knoten1'] }, 'liste').error?.text).toBe('Keine Datei.');
    expect(nodeState({ workflow, report, path: [] }, 'liste').stage).toBe('offen');
  });

  it('before any run: behind a block with an error a block waits, and says on whom', () => {
    const workflow = construction(['liste', 'lv', 'mengencheck'], [['lv', 'mengencheck']]);
    const e = { workflow, report: null, path: [] };
    expect(nodeState(e, 'lv').stage).toBe('fehler');
    const check = nodeState(e, 'mengencheck');
    expect(check.stage).toBe('wartet');
    expect(check.warnings[0]?.texts[0]).toMatch(/^wartet auf „/);
    expect(nodeBalance(e)).toMatchObject({ fehler: 1, wartet: 1, offen: 1 });
  });

  it('ran, then changed: the block and every block behind it are out of date (↻)', () => {
    const workflow = construction(['liste', 'flaechengewerke', 'lv'], [
      ['liste', 'flaechengewerke'],
      ['flaechengewerke', 'lv'],
    ]);
    const outputs = new Map<string, Bundle>([
      ['liste', { list: [{}] }],
      ['flaechengewerke', { positions: [{ titles: [], proposals: [{}], warnings: [] }] }],
      ['lv', { lv: [{ titles: [], positions: [{ conflicts: {} }] }] }],
    ]);
    const report = makeReport({ ran: ['liste', 'flaechengewerke', 'lv'], outputs });
    const run = blockFingerprints(workflow);
    expect(nodeState({ workflow, report, path: [], state: { run } }, 'lv').stage).toBe('gut');

    const geaendert: Workflow = {
      ...workflow,
      blocks: workflow.blocks.map((b) => (b.id === 'flaechengewerke' ? { ...b, config: { ...b.config, x: 1 } } : b)),
    };
    const e = { workflow: geaendert, report, path: [], state: { run } };
    expect(nodeState(e, 'liste').stage).toBe('gut');
    const gen = nodeState(e, 'flaechengewerke');
    expect(gen.stage).toBe('veraltet');
    expect(gen.warnings[0]?.kind).toBe('geaendert');
    const lv = nodeState(e, 'lv');
    expect(lv.stage).toBe('veraltet');
    expect(lv.warnings[0]?.texts[0]).toMatch(/ist nicht aktuell/);
  });

  it('a new file on a block makes it out of date; without a stand nothing is', () => {
    const workflow = construction(['liste']);
    const report = makeReport({ ran: ['liste'], outputs: new Map([['liste', { list: [{}] }]]) });
    const old = [{ name: 'raeume.xlsx', inhalt: new Uint8Array(10) }];
    const run = blockFingerprints(workflow, () => old);
    const created = [{ name: 'raeume.xlsx', inhalt: new Uint8Array(12) }];
    expect(nodeState({ workflow, report, path: [], state: { run, files: () => old } }, 'liste').stage).toBe('gut');
    expect(nodeState({ workflow, report, path: [], state: { run, files: () => created } }, 'liste').stage).toBe('veraltet');
    expect(nodeState({ workflow, report, path: [] }, 'liste').stage).toBe('gut');
  });

  it('same name and size, different stamp (checksum): out of date', () => {
    const workflow = construction(['liste']);
    const report = makeReport({ ran: ['liste'], outputs: new Map([['liste', { list: [{}] }]]) });
    const old = [{ name: 'raeume.xlsx', inhalt: new Uint8Array(10), stamp: 'sha-alt' }];
    const run = blockFingerprints(workflow, () => old);
    const next = [{ name: 'raeume.xlsx', inhalt: new Uint8Array(10), stamp: 'sha-neu' }];
    expect(nodeState({ workflow, report, path: [], state: { run, files: () => old } }, 'liste').stage).toBe('gut');
    expect(nodeState({ workflow, report, path: [], state: { run, files: () => next } }, 'liste').stage).toBe('veraltet');
  });
});

describe('a Workflow node whose Eingang is not fed', () => {
  it('Positionen and Texte of a new project are no error before a run; a block without its wire still is', () => {
    const top: Workflow = { ...emptyWorkflow('LV-Erstellung'), blocks: WORKFLOW_KINDS.filter((k) => k.inNewProject).map((k) => workflowKindNode(k.kind)) };
    for (const id of ['wf-positions', 'wf-texts']) {
      const z = nodeState({ workflow: top, report: null, path: [] }, id);
      expect(z.stage, id).not.toBe('fehler');
      expect(z.error).toBeNull();
    }
    expect(nodeState({ workflow: construction(['flaechengewerke']), report: null, path: [] }, 'flaechengewerke').error?.kind).toBe('eingangFehlt');
  });
});

describe('Eingang and Ausgang inside a Workflow node pass through', () => {
  const node = workflowKindNode('positions');
  const inside = innerWorkflow(node) as Workflow;
  const ends = inside.blocks.filter((b) => b.definition === INPUT_NODE_ID || b.definition === OUTPUT_NODE_ID).map((b) => b.id);
  const leaf = inside.blocks.find((b) => !ends.includes(b.id))?.id as string;

  it('show the run of their workflow: ran once a block inside ran, as the node outside says', () => {
    expect(ends.length).toBe(2);
    const ran = makeReport({ ran: [`${node.id}/${leaf}`] });
    const top = { ...emptyWorkflow('LV-Erstellung'), blocks: [node] };
    expect(nodeState({ workflow: top, report: ran, path: [] }, node.id).ran).toBe(true);
    for (const id of ends) {
      const z = nodeState({ workflow: inside, report: ran, path: [node.id] }, id);
      expect(z.stage, id).toBe('gut');
      expect(z.ran, id).toBe(true);
    }
  });

  it('open before a run and when nothing inside ran; other blocks and the top level are not theirs to answer', () => {
    const other = makeReport({ ran: ['wf-other/x'] });
    for (const id of ends) {
      expect(nodeState({ workflow: inside, report: null, path: [node.id] }, id).stage).toBe('offen');
      expect(nodeState({ workflow: inside, report: other, path: [node.id] }, id).ran).toBe(false);
    }
    expect(passThroughRan(other, [node.id], INPUT_NODE_ID)).toBe(false);
    expect(passThroughRan(other, [], INPUT_NODE_ID)).toBeUndefined();
    expect(passThroughRan(other, [node.id], 'liste')).toBeUndefined();
  });
});
