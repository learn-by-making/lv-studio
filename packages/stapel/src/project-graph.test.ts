import { describe, expect, it } from 'vitest';
import { parse, serialize } from './file.js';
import { connectTracks, disconnectTracks, projectGraph, spurConnectionProblem } from './project-graph.js';
import { addTrack, createStack } from './stack.js';
import type { ProjectStack, When } from './types.js';
import { workflowNodesOf } from './lv-track.js';
import { DEFAULT_INFLOWS } from './templates.js';

const W: When = { now: '2026-11-07T09:00:00.000Z' };

/** Two Gewerke with their LV-Erstellung (lvprojekt/4); Bodenbelag also with its Vergabe. */
function lindenhof(): ProjectStack {
  const s = createStack({ name: 'Bürohaus Lindenhof', template: '2d', trades: ['Bodenbelag', 'Maler'], now: '2026-11-07T08:00:00.000Z' });
  const r = addTrack(s, { phase: 'vergabe', trade: 'bodenbelag' }, { now: '2026-11-07T08:00:00.000Z' });
  if (!r.ok) throw new Error(r.reason);
  return r.stack;
}

describe('the project level: Spuren as workflow nodes, Zuflüsse as wires', () => {
  it('every Spur is a node with its outputs and inputs; wired ports name the other Spur', () => {
    const s = lindenhof();
    const g = projectGraph(s);
    expect(g.nodes.length).toBe(s.tracks.length);
    expect(g.edges.length).toBe(s.inflows.length);
    const quantities = g.nodes.find((n) => n.track === 'bodenbelag/lv-erstellung');
    expect(quantities?.outputs.map((o) => o.name)).toContain('lv');
    const lv = quantities?.outputs.find((o) => o.name === 'lv');
    expect(lv?.label).toBe('LV');
    expect(lv?.wired.map((w) => w.track)).toContain('bodenbelag/vergabe');
    // Before any run the state is open.
    expect(quantities?.state).toBe('offen');
    expect(quantities?.ranAt).toBeNull();
  });

  it('columns follow the hand-overs (every wire runs to the right), rows the Gewerke (project-wide first)', () => {
    const g = projectGraph(lindenhof());
    expect(g.rows[0]?.id).toBeNull();
    expect(g.rows.map((r) => r.name).slice(1)).toEqual(['Bodenbelag', 'Maler']);
    const floor = g.nodes.filter((n) => n.trade === 'bodenbelag');
    expect(new Set(floor.map((n) => n.row))).toEqual(new Set([1]));
    const column = new Map(g.nodes.map((n) => [n.track, n.column]));
    for (const e of g.edges.filter((x) => !x.quiet)) expect(column.get(e.to)).toBeGreaterThan(column.get(e.from) ?? -1);
    // Offene Punkte collects the Hinweise of every workflow: last column, its wires quiet.
    const open = g.nodes.find((n) => n.phase === g.nodes.find((x) => x.track.endsWith('offen'))?.phase && n.track.endsWith('offen'));
    if (open) expect(open.column).toBe(Math.max(...g.nodes.map((n) => n.column)));
    expect(g.edges.filter((e) => e.quiet).every((e) => e.output === 'hinweise')).toBe(true);
    // Workflows in one column and Gewerk get their own place in the cell.
    const cells = new Set(g.nodes.map((n) => `${n.column}:${n.row}:${n.slot}`));
    expect(cells.size).toBe(g.nodes.length);
  });

  it('wiring goes through the Zufluss rules: refused loops say why, a wire comes and goes, the file keeps it', () => {
    const s = lindenhof();
    expect(spurConnectionProblem(s, 'maler/lv-erstellung', 'lv', 'bodenbelag/vergabe')).toBeNull();
    const loop = spurConnectionProblem(s, 'bodenbelag/vergabe', 'auftrag', 'bodenbelag/lv-erstellung');
    expect(loop).toMatch(/Kreis/);
    const disconnected = disconnectTracks(s, 'bodenbelag/lv-erstellung', 'lv', 'bodenbelag/vergabe', W);
    if (!disconnected.ok) throw new Error(disconnected.reason);
    expect(projectGraph(disconnected.stack).edges.length).toBe(s.inflows.length - 1);
    const reconnected = connectTracks(disconnected.stack, 'bodenbelag/lv-erstellung', 'lv', 'bodenbelag/vergabe', W);
    if (!reconnected.ok) throw new Error(reconnected.reason);
    expect(projectGraph(parse(serialize(reconnected.stack))).edges.length).toBe(s.inflows.length);
  });
  it('the LV-Erstellung: ports from the standard Zuflüsse, and its Workflow nodes listed in tab order', () => {
    const s = lindenhof();
    const g = projectGraph(s);
    const node = g.nodes.find((n) => n.track === 'bodenbelag/lv-erstellung');
    const track = s.tracks.find((t) => t.id === 'bodenbelag/lv-erstellung');
    if (!node || !track) throw new Error('no LV-Erstellung');
    const rules = DEFAULT_INFLOWS.filter((r) => r.to === 'lv-erstellung').map((r) => r.output);
    expect(node.inputs.map((p) => p.name)).toEqual(expect.arrayContaining(rules));
    expect(node.outputs.map((p) => p.name)).toEqual(expect.arrayContaining(DEFAULT_INFLOWS.filter((r) => r.from === 'lv-erstellung').map((r) => r.output)));
    expect(node.nested.map((n) => n.id)).toEqual(workflowNodesOf(track).map((n) => n.id));
    expect(node.nested.find((n) => n.id === 'wf-lv-assembly')?.kind).toBe('lv-assembly');
    expect(node.nested.every((n) => n.state === 'offen')).toBe(true);
    // Every other Spur has no nested workflows.
    expect(g.nodes.filter((n) => n.track !== node.track && !n.track.endsWith('/lv-erstellung')).every((n) => n.nested.length === 0)).toBe(true);
  });
});
