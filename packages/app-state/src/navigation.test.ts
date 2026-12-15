import { exampleStack, PHASES, createPhase, setWorkflowPhase, workflowNodesOf, setLastRun, createStack, addTrack } from '@lv-studio/stapel';
import { WORKFLOW_KINDS } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { firstStation, missingWorkflowsOf, type NavStation, navigationModel, otherWorkOf, startStation, stepsOfOpen, targetForTrade, tradeSwitch, workflowTabsOf } from './navigation.js';

describe('Navigationsmodell', () => {
  const stack = exampleStack();
  const quantities = stack.tracks.find((s) => s.phase === 'lv-erstellung' && s.trade !== null);
  if (!quantities) throw new Error('Beispiel ohne LV-Erstellung');
  const nav = navigationModel(stack, quantities.id);

  it('has one workflow per kind, grouped into the phases of the project, in order', () => {
    // The LV-Erstellung is one workflow per Workflow node, the other kinds one each.
    const nodes = workflowNodesOf(quantities).length;
    expect(nav.workflows.map((w) => w.phase)).toEqual(PHASES.flatMap((p) => (p.key === 'lv-erstellung' ? Array(nodes).fill(p.key) : [p.key])));
    expect(nav.phases.map((p) => p.id)).toEqual(['lv-erstellung', 'vergabe', 'bau', 'projekt'].filter((id) => nav.phases.some((p) => p.id === id)));
    expect(nav.phases.flatMap((p) => p.workflows).length).toBe(nav.workflows.length);
    expect(nav.active?.track).toBe(quantities.id);
    expect(nav.trade?.id).toBe(quantities.trade);
  });

  it('keeps an empty phase, marked leer, and follows a workflow put into another phase', () => {
    const W = { now: '2026-11-05T10:00:00.000Z' };
    const a = createPhase(stack, { name: 'Kostenschätzung' }, W);
    if (!a.ok) throw new Error(a.reason);
    const empty = navigationModel(a.stack, quantities.id).phases.find((p) => p.id === 'kostenschaetzung');
    expect(empty).toMatchObject({ name: 'Kostenschätzung', empty: true, target: null, active: false, workflows: [] });
    // A Vergabe of the Gewerk moves (the LV-Erstellung stays in the Ausschreibung always).
    const b = addTrack(a.stack, { phase: 'vergabe', trade: quantities.trade }, W);
    if (!b.ok) throw new Error(b.reason);
    const awarding = b.stack.tracks.find((s) => s.phase === 'vergabe' && s.trade === quantities.trade);
    if (!awarding) throw new Error('keine Vergabe');
    const z = setWorkflowPhase(b.stack, awarding.id, 'kostenschaetzung', W);
    if (!z.ok) throw new Error(z.reason);
    const n = navigationModel(z.stack, awarding.id);
    const voll = n.phases.find((p) => p.id === 'kostenschaetzung');
    expect(voll).toMatchObject({ empty: false, active: true });
    expect(new Set(voll?.workflows.map((w) => w.track))).toEqual(new Set([awarding.id]));
    expect(voll?.target).toMatchObject({ kind: 'workflow', track: awarding.id });
    expect(n.active).toMatchObject({ ablaufphaseId: 'kostenschaetzung', ablaufphase: 'Kostenschätzung' });
  });

  it('a created workflow opens its Spur; a missing one says so and is created by the jump', () => {
    for (const w of nav.workflows) {
      expect(w.angelegt).toBe(w.track !== null);
      expect(w.target).toMatchObject({ kind: 'workflow', phase: w.phase, track: w.track });
      if (!w.angelegt) expect(w.needsWork).toBe(false);
      if (w.projektweit && w.target.kind === 'workflow') expect(w.target.trade).toBe(null);
    }
  });

  it('outside (NB1.2): the top-level blocks beside the Workflow nodes, none while every block stands in one', () => {
    expect(nav.outside).toEqual([]);
    const loose = { id: 'mengencheck-9', definition: 'mengencheck', config: {} };
    const withLoose = {
      ...stack,
      tracks: stack.tracks.map((t) => (t.id === quantities.id ? { ...t, workflow: { ...t.workflow, blocks: [...t.workflow.blocks, loose] } } : t)),
    };
    const n = navigationModel(withLoose, quantities.id);
    expect(n.outside.map((s) => s.id)).toEqual(['mengencheck-9']);
    expect(n.outside[0]).toMatchObject({ definition: 'mengencheck', state: 'wartet', needsWork: false });
    expect(n.outside[0]?.target).toEqual({ kind: 'workflow', phase: quantities.phase, track: quantities.id, trade: quantities.trade, station: 'mengencheck-9', node: null, kit: true });
    // It is in no Workflow node's stations.
    for (const w of n.workflows) expect(w.stations.map((s) => s.id)).not.toContain('mengencheck-9');
  });

  it('stations of another workflow come from its Fahrplan, with work', () => {
    const wf = nav.workflows.find((w) => w.phase === 'vergabe' && w.track);
    const track = stack.tracks.find((t) => t.id === wf?.track);
    expect(wf?.stations.map((s) => s.id)).toEqual(track?.steps.map((s) => s.id));
    for (const w of nav.workflows) for (const s of w.stations) expect(s.needsWork).toBe(s.state === 'offen' || s.state === 'fehlt');
    // What needs work is listed with its station.
    for (const a of nav.work) expect(a.workflow.needsWork).toBe(true);
  });

  it('where a jump leads: the start station of a workflow, the first station with work', () => {
    expect(startStation('mengen', [])).toBe('mengen');
    expect(startStation('texte', [{ id: 'vorbemerkungen' }])).toBe('vorbemerkungen');
    const st = (id: string, work: boolean): NavStation => ({
      id,
      label: id,
      state: work ? 'offen' : 'erledigt',
      needsWork: work,
      target: { kind: 'workflow', phase: 'mengen', track: 's', trade: null, station: id },
    });
    expect(firstStation([st('a', false), st('b', true), st('c', true)])).toBe('b');
    expect(firstStation([st('a', false), st('b', false)])).toBe('a');
    const other = stack.trades.find((g) => g.id !== quantities.trade);
    if (other) {
      const z = targetForTrade(stack, other.id, 'mengen');
      expect(z).toMatchObject({ kind: 'workflow', trade: other.id });
    }
  });
});

describe('the workflows of the LV track', () => {
  const W = '2026-11-08T09:00:00.000Z';
  const stack = createStack({ name: 'Neu', template: '2d', trades: ['Bodenbelag'], now: W });
  const lv = stack.tracks.find((t) => t.phase === 'lv-erstellung');
  if (!lv) throw new Error('kein LV-Track');
  const nodes = workflowNodesOf(lv);

  it('a new project: one tab per Workflow node in block order, key track#node, no number, then Vergabe and Bau', () => {
    const nav = navigationModel(stack, lv.id);
    const tabs = nav.workflows.filter((w) => w.track === lv.id);
    expect(tabs.map((w) => w.label)).toEqual(WORKFLOW_KINDS.filter((k) => k.inNewProject).map((k) => k.label));
    expect(tabs.map((w) => w.key)).toEqual(nodes.map((n) => `${lv.id}#${n.id}`));
    expect(tabs.every((w) => w.nr === '' && w.node !== null)).toBe(true);
    expect(tabs[0]?.groupStart).toBe(nav.workflows.indexOf(tabs[0] as (typeof tabs)[number]) > 0);
    const after = nav.workflows.slice(nav.workflows.indexOf(tabs.at(-1) as (typeof tabs)[number]) + 1).map((w) => w.phase);
    expect(after.slice(0, 2)).toEqual(['vergabe', 'bau']);
    // the first is active without a node; the node given is active with one
    expect(tabs.filter((w) => w.active).map((w) => w.node)).toEqual([nodes[0]?.id]);
    const texts = nodes.find((n) => n.kind === 'texts');
    expect(navigationModel(stack, lv.id, null, texts?.id).active?.node).toBe(texts?.id);
  });

  it('stations are the inner blocks in run order, without Eingang and Ausgang, each a target in its node', () => {
    const nav = navigationModel(stack, lv.id);
    const quantities = nav.workflows.find((w) => w.label === 'Mengen');
    expect(quantities?.stations.map((s) => s.id)).toEqual(['flaechengewerke']);
    const assembly = nav.workflows.find((w) => w.label === 'LV zusammenstellen');
    expect(assembly?.stations.map((s) => s.id)).toEqual(['lv', 'lv-qualitaet', 'normverweise']);
    expect(assembly?.stations[0]?.target).toMatchObject({ kind: 'workflow', track: lv.id, node: assembly?.node, station: 'lv' });
    expect(assembly?.target).toMatchObject({ node: assembly?.node, station: null });
  });

  it('station states come from the remembered run (node/block), the LVZ from the Fahrplan step', () => {
    const planning = nodes.find((n) => n.kind === 'planning');
    if (!planning) throw new Error('keine Planung');
    const ran = setLastRun(stack, lv.id, {
      at: W,
      nodes: { [`${planning.id}/liste-raeume`]: { state: 'gut' }, [`${planning.id}/liste-tueren`]: { state: 'fehler', reason: 'Keine Datei.' } },
      fingerprints: {},
    });
    const withSteps = { ...ran, tracks: ran.tracks.map((t) => (t.id === lv.id ? { ...t, steps: [{ id: 'mengen', label: 'mengen', state: 'offen' as const, count: '2 Konflikte' }] } : t)) };
    const nav = navigationModel(withSteps, lv.id, null, planning.id);
    const p = nav.workflows.find((w) => w.node === planning.id);
    expect(p?.stations.find((s) => s.id === 'liste-raeume')?.state).toBe('erledigt');
    expect(p?.stations.find((s) => s.id === 'liste-tueren')).toMatchObject({ state: 'fehlt', needsWork: true });
    expect(p).toMatchObject({ state: 'fehlt', needsWork: true, arbeitsStation: 'liste-tueren' });
    const lvz = nav.workflows.find((w) => w.label === 'LV zusammenstellen')?.stations.find((s) => s.id === 'lv');
    expect(lvz).toMatchObject({ state: 'offen', count: '2 Konflikte' });
    // without a remembered run a station waits
    expect(nav.workflows.find((w) => w.label === 'Texte')?.stations.every((s) => s.state === 'wartet')).toBe(true);
    expect(nav.work.some((a) => a.station?.id === 'liste-tueren')).toBe(true);
  });
});

describe('the top bar of the frame: one tab per Workflow, the LV switch keeps the Workflow', () => {
  const W = { now: '2026-11-25T09:00:00.000Z' };
  const base = createStack({ name: 'Zwei LV', template: '2d', trades: ['Bodenbelag', 'Maler'], now: W.now });
  const added = addTrack(base, { phase: 'vergabe', trade: base.trades[0]?.id ?? null }, W);
  if (!added.ok) throw new Error(added.reason);
  const stack = added.stack;
  const [floor, paint] = stack.trades;
  if (!floor || !paint) throw new Error('zwei Gewerke erwartet');
  const lvOf = (trade: string) => stack.tracks.find((t) => t.trade === trade && t.phase === 'lv-erstellung');
  const floorLv = lvOf(floor.id);
  const paintLv = lvOf(paint.id);
  const floorVergabe = stack.tracks.find((t) => t.trade === floor.id && t.phase === 'vergabe');
  if (!floorLv || !paintLv || !floorVergabe) throw new Error('Spuren fehlen');

  it('one tab per Workflow: each Workflow node of the LV-Erstellung by its own name, every other created track one tab; not created ones are no tabs but in the plus', () => {
    const nav = navigationModel(stack, floorLv.id);
    const tabs = workflowTabsOf(nav, stack);
    expect(new Set(tabs.map((t) => t.key)).size).toBe(tabs.length);
    const lv = tabs.filter((t) => t.track === floorLv.id);
    const nodes = workflowNodesOf(floorLv);
    expect(nodes.length).toBeGreaterThan(1);
    // NF1: the tab says the Workflow's name, never the kind „LV-Erstellung“.
    expect(lv.map((t) => [t.node, t.label])).toEqual(nodes.map((n) => [n.id, n.label]));
    expect(lv.map((t) => t.label)).not.toContain('LV-Erstellung');
    expect(lv.every((t) => t.trackLabel === 'LV-Erstellung' && t.workflows.length === 1)).toBe(true);
    expect(lv.map((t) => t.target)).toEqual(nodes.map((n) => expect.objectContaining({ kind: 'workflow', track: floorLv.id, node: n.id })));
    // The first node is open: its tab, and only its.
    expect(lv.map((t) => t.active)).toEqual(nodes.map((_, i) => i === 0));
    expect(tabs.filter((t) => t.active)).toHaveLength(1);
    expect(tabs.map((t) => t.track)).toContain(floorVergabe.id);
    expect(tabs.find((t) => t.track === floorVergabe.id)).toMatchObject({ node: null, key: floorVergabe.id, label: 'Vergabe' });
    expect(tabs.every((t) => nav.workflows.find((w) => w.track === t.track)?.angelegt)).toBe(true);
    // In the model's order; the gap where the phase changes between two shown tabs.
    const order = nav.workflows.filter((w) => w.angelegt).map((w) => (w.node ? `${w.track}#${w.node}` : w.track));
    expect(tabs.map((t) => t.key)).toEqual([...new Set(order)]);
    expect(tabs.map((t) => t.groupStart)).toEqual(tabs.map((t, i) => i > 0 && t.ablaufphaseId !== tabs[i - 1]?.ablaufphaseId));
    // The plus: what this LV does not have yet — the Abrechnung, never a created one.
    const missing = missingWorkflowsOf(nav);
    expect(missing.map((w) => w.phase)).toContain('bau');
    expect(missing.every((w) => !w.angelegt && w.target.kind === 'workflow' && w.target.track === null)).toBe(true);
    expect(missing.map((w) => w.phase)).not.toContain('vergabe');
    // Maler has no Vergabe: there it is offered.
    expect(missingWorkflowsOf(navigationModel(stack, paintLv.id)).map((w) => w.phase)).toContain('vergabe');
  });

  it('a tab needs work when its Workflow does, by the model; each tab leads to its own node, the open one is marked', () => {
    const first = workflowNodesOf(floorLv)[0];
    const second = workflowNodesOf(floorLv)[1];
    if (!first || !second) throw new Error('zwei Knoten erwartet');
    const tabs = workflowTabsOf(navigationModel(stack, floorLv.id, null, second.id), stack);
    const open = tabs.find((t) => t.active);
    expect(open).toMatchObject({ track: floorLv.id, node: second.id, label: second.label });
    expect(open?.target).toMatchObject({ kind: 'workflow', track: floorLv.id, node: second.id });
    for (const t of tabs) expect(t.needsWork).toBe(t.workflows.some((w) => w.needsWork));
    const others = workflowTabsOf(navigationModel(stack, floorVergabe.id), stack).filter((t) => t.track === floorLv.id);
    expect(others.find((t) => t.node === first.id)?.target).toMatchObject({ track: floorLv.id, node: first.id });
    expect(others.some((t) => t.active)).toBe(false);
  });

  it('a Workflow put in by „+“ gets a tab of its own, named by its name; a name twice gets its number', () => {
    const nodes = workflowNodesOf(floorLv);
    const copy = nodes[0]?.block;
    if (!copy) throw new Error('Knoten fehlt');
    const added = { ...copy, id: 'wf-neu', label: copy.label ?? copy.id };
    const more = { ...stack, tracks: stack.tracks.map((t) => (t.id === floorLv.id ? { ...t, workflow: { ...t.workflow, blocks: [...t.workflow.blocks, added] } } : t)) };
    const tabs = workflowTabsOf(navigationModel(more, floorLv.id, null, 'wf-neu'), more).filter((t) => t.track === floorLv.id);
    expect(tabs).toHaveLength(nodes.length + 1);
    expect(tabs.at(-1)).toMatchObject({ node: 'wf-neu', active: true, label: `${added.label} 2` });
  });

  it('changing the LV keeps the Workflow: same kind, the same node by kind; without it „missing“ and nothing opened', () => {
    const nodes = workflowNodesOf(floorLv);
    const pick = nodes.find((n) => n.kind !== null && n.id !== workflowNodesOf(paintLv)[0]?.id) ?? nodes[1];
    if (!pick) throw new Error('Knoten fehlt');
    const kept = tradeSwitch(stack, paint.id, { track: floorLv.id, node: pick.id });
    const paintNode = workflowNodesOf(paintLv).find((n) => n.kind === pick.kind);
    expect(kept).toEqual({ kind: 'open', target: { kind: 'workflow', phase: 'lv-erstellung', track: paintLv.id, trade: paint.id, station: null, node: paintNode?.id ?? null } });
    // Vergabe of Bodenbelag → Maler has none: said, with the target that creates it; no fall back.
    const missing = tradeSwitch(stack, paint.id, { track: floorVergabe.id });
    expect(missing).toEqual({ kind: 'missing', phase: 'vergabe', label: 'Vergabe', target: { kind: 'workflow', phase: 'vergabe', track: null, trade: paint.id, station: null, node: null } });
    // Back to Bodenbelag from Maler's LV-Erstellung: its LV-Erstellung, the first node without a kind asked.
    expect(tradeSwitch(stack, floor.id, { track: paintLv.id })).toMatchObject({ kind: 'open', target: { track: floorLv.id, node: nodes[0]?.id } });
    // A project-wide Workflow stays, only the LV changes.
    const wide = stack.tracks.find((t) => t.trade === null);
    if (wide) expect(tradeSwitch(stack, paint.id, { track: wide.id })).toEqual({ kind: 'open', target: { kind: 'workflow', phase: wide.phase, track: wide.id, trade: paint.id, station: null, node: null } });
    // Without an open Workflow: as for Stapel and Reiter.
    expect(tradeSwitch(stack, paint.id, { track: null })).toEqual({ kind: 'open', target: targetForTrade(stack, paint.id, 'lv-erstellung') });
    // targetForTrade itself still falls back to the LV-Erstellung (Stapel and Reiter keep it).
    expect(targetForTrade(stack, paint.id, 'vergabe')).toMatchObject({ track: paintLv.id });
  });

  it('a second Workflow of the same kind gets its own tab, in the project order; a name twice gets its number', () => {
    const again = addTrack(stack, { phase: 'vergabe', trade: floor.id }, W);
    if (!again.ok) throw new Error(again.reason);
    const two = again.stack;
    const [first, second] = two.tracks.filter((t) => t.trade === floor.id && t.phase === 'vergabe');
    if (!first || !second) throw new Error('zwei Vergaben erwartet');
    // The LV-Erstellung open: both Vergaben are tabs, none of them open, each leads to its own track.
    const tabs = workflowTabsOf(navigationModel(two, floorLv.id), two);
    const vergaben = tabs.filter((t) => t.phase === 'vergabe');
    expect(vergaben.map((t) => t.track)).toEqual([first.id, second.id]);
    expect(vergaben.map((t) => t.label)).toEqual(['Vergabe', 'Vergabe 2']);
    expect(vergaben.map((t) => t.target)).toEqual([
      expect.objectContaining({ kind: 'workflow', track: first.id }),
      expect.objectContaining({ kind: 'workflow', track: second.id }),
    ]);
    expect(vergaben.some((t) => t.active)).toBe(false);
    expect(vergaben[1]?.groupStart).toBe(false);
    expect(new Set(tabs.map((t) => t.key)).size).toBe(tabs.length);
    // The second one open: its tab is the open one, the first stays a tab.
    const open = workflowTabsOf(navigationModel(two, second.id), two).filter((t) => t.phase === 'vergabe');
    expect(open.map((t) => [t.track, t.active])).toEqual([
      [first.id, false],
      [second.id, true],
    ]);
    expect(open[1]?.workflows.every((w) => w.track === second.id)).toBe(true);
    // The model the other layouts read is unchanged: one Vergabe row, the open track in it.
    expect(navigationModel(two, second.id).workflows.filter((w) => w.phase === 'vergabe').map((w) => w.track)).toEqual([second.id]);
    // Named by hand: the names as they are, no number.
    const renamed = { ...two, tracks: two.tracks.map((t) => (t.id === second.id ? { ...t, name: 'Vergabe Los 2' } : t)) };
    expect(workflowTabsOf(navigationModel(renamed, floorLv.id), renamed).filter((t) => t.phase === 'vergabe').map((t) => t.label)).toEqual(['Vergabe', 'Vergabe Los 2']);
  });
});

describe('the open Workflow’s steps, the other Workflows’ work', () => {
  const stack = exampleStack();
  const lv = stack.tracks.find((s) => s.phase === 'lv-erstellung' && s.trade !== null);
  const offen = stack.tracks.find((s) => s.phase === 'offen');
  if (!lv || !offen) throw new Error('Beispiel ohne LV-Erstellung oder Offene Punkte');

  it('stepsOfOpen: the steps of an open Workflow without Workflow nodes; none for the LV-Erstellung or without one', () => {
    expect(stepsOfOpen(navigationModel(stack, lv.id))).toEqual([]);
    expect(stepsOfOpen(null)).toEqual([]);
    const nav = navigationModel(stack, offen.id, lv.trade);
    expect(stepsOfOpen(nav).map((s) => s.id)).toEqual(offen.steps.map((s) => s.id));
    expect(stepsOfOpen(nav).every((s) => s.target.kind === 'workflow' && s.target.track === offen.id)).toBe(true);
  });

  it('otherWorkOf: one line per Workflow (track) that is not open and needs work, counting its Stationen with work', () => {
    const nav = navigationModel(stack, offen.id, lv.trade);
    const tabs = workflowTabsOf(nav, stack);
    const others = otherWorkOf(tabs);
    expect(others.some((o) => o.track === offen.id)).toBe(false);
    expect(new Set(others.map((o) => o.track)).size).toBe(others.length);
    for (const o of others) {
      const group = tabs.filter((x) => x.track === o.track);
      expect(group.some((t) => t.active)).toBe(false);
      const t = group.find((x) => x.needsWork);
      expect(t).toBeDefined();
      expect(o.label).toBe(t?.trackLabel);
      expect(o.count).toBeGreaterThan(0);
      expect(o.target).toEqual(t?.target);
    }
    // The LV-Erstellung's Workflows are one line under its name, not one per tab.
    if (others.some((o) => o.track === lv.id)) expect(others.find((o) => o.track === lv.id)?.label).toBe(lv.name);
    expect(otherWorkOf(tabs.map((t) => ({ ...t, active: false, needsWork: false, workflows: t.workflows.map((w) => ({ ...w, needsWork: false, stations: [] })) })))).toEqual([]);
  });
});
