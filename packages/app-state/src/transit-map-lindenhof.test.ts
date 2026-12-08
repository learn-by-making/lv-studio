import { addTrack, createStack, projectGraph, transitMap, tradeRoute } from '@lv-studio/stapel';
import { describe, expect, it } from 'vitest';
import { lindenhofWorkflow } from './example-lindenhof.js';

/** Lindenhof after Fassung 2: eight Workflow nodes, three of them with an LVZ. */
function lindenhof() {
  const now = '2026-11-08T08:00:00.000Z';
  const s = createStack({ name: 'Bürohaus Lindenhof', template: '2d', trades: ['Bodenbelag'], now });
  const r = addTrack(s, { phase: 'vergabe', trade: 'bodenbelag' }, { now });
  if (!r.ok) throw new Error(r.reason);
  const id = 'bodenbelag/lv-erstellung';
  return { ...r.stack, tracks: r.stack.tracks.map((t) => (t.id === id ? { ...t, workflow: lindenhofWorkflow(t.workflow.id) } : t)) };
}

describe('the Fahrplan of Lindenhof: node-aware, never one node per kind', () => {
  it('each Workflow node is a line; the three with an LVZ are three lines', () => {
    const map = transitMap(lindenhof());
    const lv = map.lines.filter((l) => l.track === 'bodenbelag/lv-erstellung');
    expect(lv.map((l) => l.node)).toEqual(['wf-planning', 'wf-positions', 'wf-quantities', 'wf-part-floors', 'wf-part-doors', 'wf-texts', 'wf-lv-assembly', 'wf-output']);
    const withLvz = lv.filter((l) => l.stations.some((s) => s.definition === 'lv')).map((l) => l.node);
    expect(withLvz).toEqual(['wf-positions', 'wf-part-floors', 'wf-part-doors', 'wf-lv-assembly']);
    // The LVZ of each part is its own station, by its own id.
    const lvz = lv.flatMap((l) => l.stations.filter((s) => s.definition === 'lv').map((s) => `${l.node}/${s.block}`));
    expect(new Set(lvz).size).toBe(4);
  });

  it('the wires between the nodes are transfers named by their kind; the LV goes to the Vergabe from the main LV only', () => {
    const s = lindenhof();
    const map = transitMap(s);
    const inside = map.transfers.filter((t) => t.from.includes('#') && t.to.includes('#'));
    // Planung auswerten → Mengen is one wire since KA2: the rooms travel on the one Datenart Liste.
    expect(inside.length).toBe(8);
    expect(inside.find((t) => t.from.endsWith('#wf-part-doors') && t.to.endsWith('#wf-lv-assembly'))?.label).toBe('LV');
    expect(inside.find((t) => t.from.endsWith('#wf-texts'))?.output).toBe('text');
    const toAward = map.transfers.filter((t) => t.to === 'bodenbelag/vergabe');
    expect(toAward.map((t) => t.from)).toEqual(['bodenbelag/lv-erstellung#wf-lv-assembly']);
    // The project level lists the eight nodes in the LV-Erstellung.
    expect(projectGraph(s).nodes.find((n) => n.track === 'bodenbelag/lv-erstellung')?.nested.length).toBe(8);
  });

  it('the route of the Gewerk: the parts run before „LV zusammenstellen“, the Vergabe after it', () => {
    const r = tradeRoute(lindenhof(), 'bodenbelag');
    const col = (key: string) => r.workflows.find((w) => w.key === key)?.column ?? -1;
    const k = (n: string) => `bodenbelag/lv-erstellung#${n}`;
    expect(col(k('wf-part-floors'))).toBeLessThan(col(k('wf-lv-assembly')));
    expect(col(k('wf-part-doors'))).toBeLessThan(col(k('wf-lv-assembly')));
    expect(col('bodenbelag/vergabe')).toBeGreaterThan(col(k('wf-lv-assembly')));
  });
});
