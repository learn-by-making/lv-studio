import { addTrack, createStack, type NetMap, netLabelCrossings, netLayout, type Track } from '@lv-studio/stapel';
import { describe, expect, it } from 'vitest';
import { LINDENHOF_IDS, lindenhofWorkflow } from './example-lindenhof.js';

/** The LV-Erstellung of Lindenhof after Fassung 2: eight Workflow nodes, four of them with an LVZ. */
function lindenhof(): Track {
  const now = '2026-11-28T08:00:00.000Z';
  const s = createStack({ name: 'Bürohaus Lindenhof', template: '2d', trades: ['Bodenbelag'], now });
  const r = addTrack(s, { phase: 'vergabe', trade: 'bodenbelag' }, { now });
  if (!r.ok) throw new Error(r.reason);
  const t = r.stack.tracks.find((x) => x.id === 'bodenbelag/lv-erstellung') as Track;
  return { ...t, workflow: lindenhofWorkflow(t.workflow.id) };
}

const stop = (m: NetMap, rid: string) => {
  const s = m.stops.find((x) => x.rid === rid);
  if (!s) throw new Error(`no stop ${rid}`);
  return s;
};

describe('the Fahrplan of Lindenhof after „Netz fein“: never one LVZ per Gewerk, never one node per kind', () => {
  it('four LVZ in four nodes are four capsules, each by its own node and block id', () => {
    const m = netLayout(lindenhof());
    const capsules = m.stops.filter((s) => s.kind === 'kapsel').map((s) => s.rid);
    expect(capsules.sort()).toEqual(
      [`wf-positions/${LINDENHOF_IDS.positionList}`, `wf-part-floors/${LINDENHOF_IDS.floors}`, `wf-part-doors/${LINDENHOF_IDS.doors}`, `wf-lv-assembly/${LINDENHOF_IDS.main}`].sort(),
    );
    expect(m.stops.filter((s) => s.main).map((s) => s.rid)).toEqual([`wf-lv-assembly/${LINDENHOF_IDS.main}`]);
  });

  it('a node without an LVZ ends at its OUT: its lines run on into the node that takes them', () => {
    const m = netLayout(lindenhof());
    const wire = (from: string, to: string) => m.segments.find((g) => g.from === from && g.to === to);
    // Planung auswerten → Mengen, Mengen → the part LVs, Texte → the main LV: through the plugs.
    expect(wire('wf-planning/liste-raeume', 'wf-quantities/flaechengewerke')?.line).toBe('LIS');
    expect(wire('wf-planning/liste-tueren', 'wf-quantities/flaechengewerke')).toBeTruthy();
    expect(wire(`wf-quantities/${LINDENHOF_IDS.assign}`, `wf-part-floors/${LINDENHOF_IDS.floors}`)?.line).toBe('LV');
    expect(wire('wf-quantities/list2lv', `wf-part-doors/${LINDENHOF_IDS.doors}`)?.line).toBe('POS');
    expect(wire('wf-texts/vorbemerkungen', `wf-lv-assembly/${LINDENHOF_IDS.main}`)?.line).toBe('TXT');
    // No IN or OUT is a stop.
    expect(m.stops.some((s) => s.definition === 'eingang' || s.definition === 'ausgang' || s.definition === 'workflow')).toBe(false);
  });

  it('the main LV: every line in on its own height, the outputs as branches on its right', () => {
    const m = netLayout(lindenhof());
    const main = stop(m, `wf-lv-assembly/${LINDENHOF_IDS.main}`);
    const heights = m.segments.filter((g) => g.to === main.rid).map((g) => g.points.at(-1)?.y);
    expect(heights.length).toBeGreaterThan(3);
    expect(new Set(heights).size).toBe(heights.length);
    for (const id of ['wf-output/lv-ausgeben', 'wf-output/ava-austausch', 'wf-lv-assembly/lv-qualitaet']) {
      const o = stop(m, id);
      expect(o.column).toBe(main.column + 1);
      expect(o.row).toBeGreaterThanOrEqual(main.row);
      expect(o.row).toBeLessThanOrEqual(main.rowEnd);
    }
    expect(stop(m, 'wf-output/lv-ausgeben').kind).toBe('ausgabe');
    expect(stop(m, 'wf-lv-assembly/lv-qualitaet').line).toBe('LV');
  });

  it('lines by family: LIS, LV, TXT, PRS with their plaques where they start', () => {
    const m = netLayout(lindenhof());
    expect([stop(m, 'wf-planning/liste-raeume').line, stop(m, 'wf-planning/liste-raeume').plaque]).toEqual(['LIS', 'before']);
    expect([stop(m, 'wf-positions/gaeb-tabelle').line, stop(m, 'wf-positions/gaeb-tabelle').plaque]).toEqual(['LV', 'before']);
    expect([stop(m, 'wf-texts/projektbeschreibung').line, stop(m, 'wf-texts/projektbeschreibung').plaque]).toEqual(['TXT', 'before']);
    // The gap prices take the LV and give prices: a new line starts there.
    expect([stop(m, `wf-lv-assembly/${LINDENHOF_IDS.gapPrices}`).line, stop(m, `wf-lv-assembly/${LINDENHOF_IDS.gapPrices}`).plaque]).toEqual(['PRS', 'after']);
    const cells = m.stops.filter((s) => s.kind !== 'kapsel').map((s) => `${s.column}:${s.row}`);
    expect(new Set(cells).size).toBe(cells.length);
  });

  it('no name is crossed by a line: the one a turn would run through (Preise lesen) ends at its stop', () => {
    const m = netLayout(lindenhof());
    const centred = { ...m, stops: m.stops.map((s) => ({ ...s, labelSide: 'centre' as const })) };
    expect(netLabelCrossings(centred)).toBeGreaterThan(0);
    expect(netLabelCrossings(m)).toBe(0);
    expect(stop(m, 'wf-part-doors/preise-lesen').labelSide).toBe('left');
    expect(m.stops.filter((s) => s.labelSide === 'centre').length).toBeGreaterThan(m.stops.length / 2);
  });
});
