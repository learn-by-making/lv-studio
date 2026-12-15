// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { type LvWorkflowNode, type Track, workflowNodesOf } from '@lv-studio/stapel';
import { innerWorkflow, isSource, mainLvBlock, ROLE_NAME, ROLE_ORDER, roleOf } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadExample } from './examples.js';
import { withLiveGraph } from './live-stack.js';
import { nodeStations } from './navigation.js';
import { resultContextNow } from './result-files.js';
import { useStack } from './stack-store.js';
import { type StationRun, stationModel } from './stations.js';
import { useStore } from './store.js';

/** 1e: the station model of a Workflow node, on the Lindenhof example as the app loads it. */

const ROOT = fileURLToPath(new NodeURL('../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(ROOT)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
}

const engine = () => useStore.getState();
const st = () => useStack.getState();

/** The open LV track with the live graph laid over it, as the navigation reads it. */
function openTrack(): Track {
  const stack = withLiveGraph(st().stack!, st().activeTrack, engine().workflow);
  return stack.tracks.find((t) => t.id === st().activeTrack)!;
}

function run(): StationRun {
  const s = engine();
  return { report: s.runReport, fingerprints: s.runFingerprints, blockFiles: s.blockFiles, context: resultContextNow(new Date(2026, 10, 17)) };
}

function mainNode(track: Track): LvWorkflowNode {
  const id = mainLvBlock(track.workflow)!.path[0];
  return workflowNodesOf(track).find((n) => n.id === id)!;
}

beforeEach(async () => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, activeNode: null, loaded: null, message: null });
  useStore.getState().newProject();
  useStore.setState({ kitPath: [] });
  await loadExample('lindenhof', FILES);
});

describe('the station model of a Workflow node', () => {
  it('has the stations of nodeStations, same ids and order, in every node of Lindenhof', () => {
    const track = openTrack();
    const nodes = workflowNodesOf(track);
    expect(nodes.length).toBeGreaterThan(1);
    for (const node of nodes) {
      const model = stationModel(track, node, track.trade ?? null, run());
      expect(model.stations.map((s) => s.id)).toEqual(nodeStations(track, node, track.trade ?? null).map((s) => s.id));
      for (const s of model.stations) expect(s.reportId).toBe(`${node.id}/${s.id}`);
    }
  });

  it('puts every station in exactly one bucket of its Art (roleOf), the Arten in their order, the run order kept inside each', () => {
    const track = openTrack();
    for (const node of workflowNodesOf(track)) {
      const model = stationModel(track, node, track.trade ?? null, run());
      expect(model.roles.map((g) => g.role)).toEqual([...ROLE_ORDER]);
      for (const g of model.roles) expect(g.label).toBe(ROLE_NAME[g.role]);
      const placed = model.roles.flatMap((g) => g.stations.map((s) => s.id));
      expect([...placed].sort()).toEqual(model.stations.map((s) => s.id).sort());
      for (const g of model.roles) {
        for (const s of g.stations) expect(s.role).toBe(roleOf(s.type) ?? 'uebersetzer');
        expect(g.stations).toEqual(model.stations.filter((s) => s.role === g.role));
      }
    }
  });

  it('counts hand edits in the main LV and says null for a source', () => {
    const track = openTrack();
    const node = mainNode(track);
    const model = stationModel(track, node, track.trade ?? null, run());
    const main = model.stations.find((s) => s.id === mainLvBlock(track.workflow)!.block.id)!;
    expect(main.state.ran).toBe(true);
    expect(typeof main.signs.handEdited).toBe('number');
    expect(main.signs.files).toBeGreaterThan(0);
    expect(main.hasTable).toBe(true);
    const all = workflowNodesOf(track).flatMap((n) => stationModel(track, n, track.trade ?? null, run()).stations);
    const source = all.find((s) => isSource({ id: s.type }));
    expect(source).toBeDefined();
    expect(source!.signs.handEdited).toBeNull();
  });

  it('takes its neighbours from the wires between stations of the node', () => {
    const track = openTrack();
    let checked = 0;
    for (const node of workflowNodesOf(track)) {
      const inside = innerWorkflow(node.block)!;
      const model = stationModel(track, node, track.trade ?? null, run());
      const ids = new Set(model.stations.map((s) => s.id));
      for (const s of model.stations) {
        const into = new Set(inside.connections.filter((c) => c.to === s.id && ids.has(c.from)).map((c) => c.from));
        const out = new Set(inside.connections.filter((c) => c.from === s.id && ids.has(c.to)).map((c) => c.to));
        expect(new Set(s.inputs)).toEqual(into);
        expect(new Set(s.outputs)).toEqual(out);
        expect(s.inputs.length).toBe(into.size);
        checked += s.inputs.length;
        // Symmetric: an input here is an output there.
        for (const i of s.inputs) expect(model.stations.find((x) => x.id === i)!.outputs).toContain(s.id);
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('says a block that has not run has no table, with the reason', () => {
    // Every Lindenhof block ran on loading: a block added in the kit afterwards has not.
    const node = mainNode(openTrack());
    engine().kitJump([]);
    engine().kitIn(node.id);
    expect(engine().addBlockToWorkflow('mengencheck', { level: true })).toBeNull();
    const track = openTrack();
    const model = stationModel(track, workflowNodesOf(track).find((n) => n.id === node.id)!, track.trade ?? null, run());
    const idle = model.stations.find((s) => s.type === 'mengencheck' && !s.state.ran);
    expect(idle).toBeDefined();
    expect(idle!.state.run).toBe(true);
    expect(idle!.hasTable).toBe(false);
    expect(idle!.tableReason).toBeTruthy();
    expect(idle!.signs.handEdited).toBeNull();
  });

  it('gives an empty model for a Workflow node without a kind', () => {
    const r = st().workflowAddEmpty('Eigene Prüfung');
    if (!r.ok) throw new Error(r.reason);
    const track = openTrack();
    const node = workflowNodesOf(track).find((n) => n.id === r.id)!;
    expect(node.kind).toBeNull();
    const model = stationModel(track, node, track.trade ?? null, run());
    expect(model.stations).toEqual([]);
    expect(model.roles.every((g) => g.stations.length === 0)).toBe(true);
    expect(model.roles).toHaveLength(ROLE_ORDER.length);
  });

  it('works without any run data: no table, no LV, no files counted, nothing changed known', () => {
    const track = openTrack();
    for (const node of workflowNodesOf(track)) {
      const model = stationModel(track, node, track.trade ?? null, null);
      expect(model.stations.map((s) => s.id)).toEqual(nodeStations(track, node, track.trade ?? null).map((s) => s.id));
      for (const s of model.stations) {
        expect(s.hasTable).toBe(false);
        expect(s.state.ran).toBe(false);
        expect(s.signs).toEqual({ handEdited: null, refresh: false, changed: null, files: null });
      }
    }
  });
});
