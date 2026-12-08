import { describe, expect, it } from 'vitest';
import { projectGraph } from './project-graph.js';
import { addTrack, createStack } from './stack.js';
import { tradeRoute, routeStationsOf, stationsOf, transitMap } from './transit-map.js';
import { workflowNodesOf } from './lv-track.js';
import { addBlock, connect, emptyWorkflow, innerWorkflow, INPUT_NODE_ID, OUTPUT_NODE_ID, PORT_NAME, type PortKind } from '@lv-studio/workflow';
import type { Track } from './types.js';

/** Two Gewerke with their LV-Erstellung (lvprojekt/4); Bodenbelag also with its Vergabe. */
const lindenhof = () => {
  const s = createStack({ name: 'Bürohaus Lindenhof', template: '2d', trades: ['Bodenbelag', 'Maler'], now: '2026-11-07T08:00:00.000Z' });
  const r = addTrack(s, { phase: 'vergabe', trade: 'bodenbelag' }, { now: '2026-11-07T08:00:00.000Z' });
  if (!r.ok) throw new Error(r.reason);
  return r.stack;
};
const LV = 'bodenbelag/lv-erstellung';
const lvTrack = (s: ReturnType<typeof lindenhof>) => s.tracks.find((t) => t.id === LV) as Track;

describe('the Fahrplan as a transit map', () => {
  it('reads the project graph: a Spur is a line, an LV track one line per Workflow node, every Zufluss a transfer', () => {
    const s = lindenhof();
    const map = transitMap(s);
    const g = projectGraph(s);
    // Every Spur is on the map, in the project graph's order.
    expect([...new Set(map.lines.map((l) => l.track))]).toEqual(g.nodes.map((n) => n.track));
    for (const track of s.tracks) {
      const nodes = workflowNodesOf(track);
      const lines = map.lines.filter((l) => l.track === track.id);
      if (nodes.length === 0) expect(lines.map((l) => [l.key, l.node])).toEqual([[track.id, null]]);
      else expect(lines.map((l) => l.key)).toEqual(nodes.map((n) => `${track.id}#${n.id}`));
      const n = g.nodes.find((x) => x.track === track.id);
      for (const l of lines) expect(l.row).toBe(n?.row);
    }
    // One transfer per Zufluss, and one per wire between two Workflow nodes, named by its kind.
    const nodeWires = s.tracks.flatMap((t) => {
      const ids = new Set(workflowNodesOf(t).map((n) => n.id));
      return t.workflow.connections.filter((c) => ids.has(c.from) && ids.has(c.to));
    });
    expect(map.transfers.length).toBe(s.inflows.length + nodeWires.length);
    const inside = map.transfers.filter((t) => t.from.startsWith(`${LV}#`) && t.to.startsWith(`${LV}#`));
    expect(inside.length).toBeGreaterThan(0);
    for (const t of inside) expect(t.label).toBe(PORT_NAME[t.output as PortKind]);
    expect(map.rows).toEqual(g.rows);
  });

  it('a node line’s stations are its inner blocks in run order, without Eingang and Ausgang', () => {
    const s = lindenhof();
    const map = transitMap(s);
    // The Vergabe: one station, the Preisspiegel, a Spur of its own.
    const award = map.lines.find((l) => l.key === 'bodenbelag/vergabe');
    expect(award?.stations.map((st) => st.definition)).toEqual(['preisspiegel']);
    expect(award?.node).toBeNull();
    for (const n of workflowNodesOf(lvTrack(s))) {
      const line = map.lines.find((l) => l.key === `${LV}#${n.id}`);
      const inner = (innerWorkflow(n.block)?.blocks ?? []).filter((b) => b.definition !== INPUT_NODE_ID && b.definition !== OUTPUT_NODE_ID);
      expect(line?.stations.map((st) => st.block).sort()).toEqual(inner.map((b) => b.id).sort());
      expect(line?.stations.every((st) => st.node === n.id && st.state === 'offen')).toBe(true);
      expect(line?.label).toBe(n.label);
    }
    // „LV zusammenstellen“ comes after what feeds it, the Vergabe after that.
    const col = (key: string) => map.lines.find((l) => l.key === key)?.column ?? -1;
    expect(col(`${LV}#wf-lv-assembly`)).toBeGreaterThan(col(`${LV}#wf-quantities`));
    expect(col('bodenbelag/vergabe')).toBeGreaterThan(col(`${LV}#wf-lv-assembly`));
  });

  it('the Zufluss LV to the Vergabe leaves from the node that makes the Gewerk’s LV; Grundlagen arrives at the first node', () => {
    const s = lindenhof();
    const map = transitMap(s);
    const toAward = map.transfers.find((t) => t.to === 'bodenbelag/vergabe' && t.output === 'lv');
    expect(toAward?.from).toBe(`${LV}#wf-lv-assembly`);
    const first = workflowNodesOf(lvTrack(s))[0]?.id;
    const fromBasics = map.transfers.filter((t) => t.to.startsWith(`${LV}#`) && !t.from.startsWith(`${LV}#`) && !t.quiet);
    expect(fromBasics.length).toBeGreaterThan(0);
    expect(fromBasics.every((t) => t.to === `${LV}#${first}`)).toBe(true);
    // Hinweise to Offene Punkte: quiet, from the LV track too.
    expect(map.transfers.some((t) => t.quiet && t.from.startsWith(`${LV}#`))).toBe(true);
  });

  it('a station carries ▢, ❄ and ◇ from its block', () => {
    const s = lindenhof();
    const track = lvTrack(s);
    const node = workflowNodesOf(track).find((n) => n.id === 'wf-lv-assembly');
    const inner = node ? innerWorkflow(node.block) : null;
    const lv = inner?.blocks.find((b) => b.definition === 'lv');
    if (!node || !inner || !lv) throw new Error('no LVZ in „LV zusammenstellen“');
    const frozenLv = { ...lv, frozen: true, checkpoint: {} };
    const changed: Track = {
      ...track,
      workflow: {
        ...track.workflow,
        blocks: track.workflow.blocks.map((b) =>
          b.id === node.id ? { ...b, config: { ...b.config, workflow: { ...inner, blocks: inner.blocks.map((x) => (x.id === lv.id ? frozenLv : x)) } } } : b,
        ),
      },
    };
    const st = stationsOf(changed, node.id).find((x) => x.block === lv.id);
    expect([st?.workBlock, st?.frozen, st?.checkpoint]).toEqual([true, true, true]);
  });

  it('the tree: every line under exactly one phase, phases in the project’s order, none empty', () => {
    const map = transitMap(lindenhof());
    const all = map.phases.flatMap((p) => p.lines);
    expect(all.sort()).toEqual(map.lines.map((l) => l.key).sort());
    expect(map.phases.every((p) => p.lines.length > 0)).toBe(true);
  });

  it('one Gewerk: its lines in hand-over order, the LV-Erstellung as its nodes, the project-wide ones apart', () => {
    const s = lindenhof();
    const r = tradeRoute(s, 'bodenbelag');
    expect(r.workflows.every((w) => s.tracks.find((x) => x.id === w.track)?.trade === 'bodenbelag')).toBe(true);
    expect(r.workflows.filter((w) => w.track === LV).map((w) => w.node).sort()).toEqual(workflowNodesOf(lvTrack(s)).map((n) => n.id).sort());
    expect(r.projectWide.length).toBe(s.tracks.filter((x) => x.trade === null).length);
    const keys = r.workflows.map((w) => w.key);
    expect(keys.indexOf(`${LV}#wf-lv-assembly`)).toBeLessThan(keys.indexOf('bodenbelag/vergabe'));
    const assembly = r.workflows.find((w) => w.key === `${LV}#wf-lv-assembly`);
    expect(assembly?.outputs.map((o) => o.name)).toContain('lv');
    expect(assembly?.inputs.length).toBeGreaterThan(0);
    // The data between lines of this Gewerk, without the Hinweise to Offene Punkte.
    expect(r.transfers.length).toBeGreaterThan(0);
    expect(r.transfers.every((e) => keys.includes(e.from) && keys.includes(e.to) && e.output !== 'hinweise')).toBe(true);
  });

  it('a branch shows every fork: two sources joining one block stand at depth 0 in two lanes', () => {
    let w = emptyWorkflow('Probe');
    const a = addBlock(w, 'liste', { listType: 'raeume' });
    w = a.workflow;
    const b = addBlock(w, 'liste', { listType: 'tueren' });
    w = b.workflow;
    const c = addBlock(w, 'flaechengewerke');
    w = c.workflow;
    w = connect(w, a.instance.id, c.instance.id);
    w = connect(w, b.instance.id, c.instance.id);
    const track = { ...lindenhof().tracks[0], workflow: w } as Track;
    const { stations, edges } = routeStationsOf(track);
    const at = (id: string) => stations.find((x) => x.block === id);
    expect(at(a.instance.id)?.depth).toBe(0);
    expect(at(b.instance.id)?.depth).toBe(0);
    expect(new Set([at(a.instance.id)?.lane, at(b.instance.id)?.lane]).size).toBe(2);
    expect(at(c.instance.id)?.depth).toBe(1);
    expect(at(c.instance.id)?.from.sort()).toEqual([a.instance.id, b.instance.id].sort());
    expect(edges.length).toBe(2);
  });
});
