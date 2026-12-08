import { allBlocks, mainLvBlock, wireProblem, type Workflow, WORKFLOW_KINDS } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { isLvKind, isLvTrack, lvTrackFor, lvTrackOf, lvTracks, workflowNodesOf } from './lv-track.js';
import { isOldLvKind, LV_CREATION_PHASE, OLD_LV_KINDS, OLD_LV_PHASES, PHASES, PROCESS_PHASE_OF, phaseIdOfTrack, phaseOf } from './phases.js';
import { createStack } from './stack.js';
import { LV_CREATION_INFLOWS, LV_CREATION_WIRES, lvCreationWorkflow } from './templates.js';
import type { ProjectStack, Track } from './types.js';

const T0 = '2026-11-08T08:00:00.000Z';

describe('lv-track', () => {
  const stack = createStack({ name: 'Lindenhof', template: '2d', trades: ['Bodenbelag', 'Maler'], now: T0, who: 'a. muster' });

  it('finds the LV track of each Gewerk', () => {
    const floor = lvTrackOf(stack, 'bodenbelag');
    expect(floor?.trade).toBe('bodenbelag');
    expect(isLvTrack(floor)).toBe(true);
    expect(lvTrackOf(stack, 'maler')?.trade).toBe('maler');
    expect(lvTrackOf(stack, 'fliesen')).toBeUndefined();
    expect(lvTrackOf(stack, null)).toBeUndefined();
  });

  it('lists one LV track per Gewerk, in file order', () => {
    expect(lvTracks(stack).map((t) => t.trade)).toEqual(['bodenbelag', 'maler']);
    expect(lvTracks(null)).toEqual([]);
  });

  it('tells the LV kind from the others: only lv-erstellung since lvprojekt/4, never two per Gewerk', () => {
    expect(isLvKind('mengen')).toBe(false);
    expect(isLvKind('lv-erstellung')).toBe(true);
    expect(isLvKind('texte')).toBe(false);
    expect(isLvKind('vergabe')).toBe(false);
    expect(isLvTrack(stack.tracks.find((t) => t.phase === 'texte'))).toBe(false);
    expect(isLvTrack(undefined)).toBe(false);
  });

  it('finds an old kind as a node of the LV track; a workflow of an old kind outside it answers itself', () => {
    const merged = lvTrackOf(stack, 'bodenbelag') as Track;
    expect(lvTrackFor(stack, 'bodenbelag', 'mengen')).toEqual({ track: merged, node: 'wf-quantities' });
    expect(lvTrackFor(stack, 'bodenbelag', 'leselv')).toEqual({ track: merged, node: null });
    expect(lvTrackFor(stack, 'bodenbelag', 'lv-erstellung')).toEqual({ track: merged, node: null });
    // A Texte workflow of its own (an older file kept it beside the LV track) is no node of the LV
    // track; without an LV track it answers itself. Its phase is the Ausschreibung, whatever it stored.
    const own: Track = { ...merged, id: 'fliesen/texte', trade: 'fliesen', phase: 'texte', phaseId: 'vergabe' };
    const s: ProjectStack = { ...stack, tracks: [...stack.tracks, own] };
    expect(lvTrackFor(s, 'fliesen', 'texte')).toEqual({ track: own, node: null });
    expect(isLvTrack(own)).toBe(false);
    expect(phaseIdOfTrack(own)).toBe('lv-erstellung');
    expect(lvTrackFor(stack, 'fliesen', 'texte')).toBeUndefined();
  });
});

describe('the LV-Erstellung model (lvprojekt/4)', () => {
  it('has its phase, offered in PHASES in place of the old LV kinds', () => {
    expect(phaseOf('lv-erstellung')).toBe(LV_CREATION_PHASE);
    expect(PROCESS_PHASE_OF['lv-erstellung']).toBe('lv-erstellung');
    expect(PHASES.some((p) => p.key === 'lv-erstellung')).toBe(true);
    expect(PHASES.some((p) => isOldLvKind(p.key))).toBe(false);
  });

  it('maps the seven old LV kinds onto workflow kinds', () => {
    expect(OLD_LV_KINDS).toEqual({
      produkte: 'products',
      vorlagen: 'templates',
      mengen: 'quantities',
      texte: 'texts',
      uebergeordnet: 'overarching',
      export: 'output',
      leselv: 'proof-lv',
    });
    expect(isOldLvKind('mengen')).toBe(true);
    expect(isOldLvKind('vergabe')).toBe(false);
    expect(OLD_LV_PHASES.map((p) => p.key)).toEqual(Object.keys(OLD_LV_KINDS));
    expect(OLD_LV_PHASES.every((p) => PROCESS_PHASE_OF[p.key] === 'lv-erstellung')).toBe(true);
  });

  it('builds the graph of a new Gewerk: seven workflows in tab order, wired, ids unique, main LV in LV zusammenstellen', () => {
    const wf: Workflow = lvCreationWorkflow();
    const nodes = workflowNodesOf({ workflow: wf });
    expect(nodes.map((n) => n.kind)).toEqual(WORKFLOW_KINDS.filter((k) => k.inNewProject).map((k) => k.kind));
    expect(nodes.map((n) => n.label)).toEqual(['Planung auswerten', 'Positionen', 'Mengen', 'Texte', 'LV zusammenstellen', 'Preise', 'Ausgabe']);
    expect(wf.connections).toHaveLength(LV_CREATION_WIRES.length);
    for (const c of wf.connections) expect(wireProblem(wf, c)).toBeNull();
    const ids = allBlocks(wf).map((f) => f.block.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(allBlocks(wf).some((f) => f.block.definition === 'assign-quantities')).toBe(false);
    expect(mainLvBlock(wf)?.path).toEqual(['wf-lv-assembly']);
  });

  it('prepares the Zuflüsse of one LV track per Gewerk', () => {
    expect(LV_CREATION_INFLOWS.filter((r) => r.output !== 'hinweise')).toEqual([
      { from: 'grundlagen', output: 'raeume', to: 'lv-erstellung' },
      { from: 'grundlagen', output: 'kostenrahmen', to: 'lv-erstellung' },
      { from: 'lv-erstellung', output: 'lv', to: 'vergabe' },
      { from: 'vergabe', output: 'auftrag', to: 'bau' },
    ]);
    expect(LV_CREATION_INFLOWS.filter((r) => r.output === 'hinweise').map((r) => r.from)).toEqual(['grundlagen', 'lv-erstellung', 'vergabe', 'bau']);
  });
});
