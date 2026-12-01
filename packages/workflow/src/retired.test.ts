import { describe, expect, it } from 'vitest';
import { BLOCKS, blockById, searchBlocks } from './catalogue.js';
import { candidates } from './families.js';
import { addWorkflowKindWired, kindNodeOf } from './kit-graph.js';
import { blockOffered, blockRetirement, graphHasPhase, kindOffered, kindRetiredRefusal, offeredWorkflowKinds, RETIRED_WORD, retiredRefusal } from './retired.js';
import { runWorkflow } from './run.js';
import { connectionProblem, emptyWorkflow } from './workflow.js';
import { WORKFLOW_KINDS, workflowKind, workflowKindNode } from './workflow-kinds.js';

const RETIRED = ['baustelleneinrichtung', 'geruest', 'stundenlohn'];

/** Three Bausteine and one workflow kind are retired. */
describe('retired Bausteine and workflow kinds', () => {
  it('exactly the three Bausteine of „Übergeordnete Positionen“ are retired, each with a German reason', () => {
    expect(BLOCKS.filter((b) => !blockOffered(b)).map((b) => b.id)).toEqual(RETIRED);
    for (const id of RETIRED) {
      const def = blockById(id);
      // Retired is not planned: a project that has one keeps running it.
      expect(def?.available, id).toBe(true);
      expect(def?.replacedBy, id).toBeUndefined();
      expect(blockRetirement(id)?.reason, id).toMatch(/Leistungsfächer|normale Position/);
      expect(retiredRefusal(id), id).toBe(`„${def?.name}“ ${RETIRED_WORD}: ${def?.retired?.reason}`);
    }
    expect(retiredRefusal('leistungsfaecher')).toBeNull();
    expect(retiredRefusal('unbekannt')).toBeNull();
  });

  it('a retired block is in no search and no create dialog', () => {
    expect(searchBlocks('').map((b) => b.id)).not.toEqual(expect.arrayContaining(['geruest']));
    for (const id of RETIRED) expect(searchBlocks('').some((b) => b.id === id), id).toBe(false);
    expect(searchBlocks('Gerüst').some((b) => b.id === 'geruest')).toBe(false);
    const offered = candidates(BLOCKS, {}).map((c) => c.id);
    for (const id of RETIRED) expect(offered, id).not.toContain(id);
    expect(offered).toContain('leistungsfaecher');
    // From a list output: the Gerüst took a list and is still not offered.
    expect(candidates(BLOCKS, { from: { name: 'Türliste', outputs: ['list'] } }).some((c) => c.id === 'geruest')).toBe(false);
  });

  it('the kind „Übergeordnete Positionen“ is retired: not offered, never in a new project; the list keeps its 14 kinds', () => {
    expect(WORKFLOW_KINDS).toHaveLength(14);
    const overarching = workflowKind('overarching');
    expect(kindOffered(overarching)).toBe(false);
    expect(overarching.inNewProject).toBe(false);
    expect(offeredWorkflowKinds().map((k) => k.kind)).not.toContain('overarching');
    expect(offeredWorkflowKinds()).toHaveLength(13);
    expect(kindRetiredRefusal('overarching')).toMatch(/^„Übergeordnete Positionen“ wird nicht mehr angeboten: /);
    expect(kindRetiredRefusal('texts')).toBeNull();
    // The template stays for saved projects and their tests: it still builds.
    expect(overarching.template().blocks.map((b) => b.definition)).toEqual(['eingang', 'baustelleneinrichtung', 'geruest', 'stundenlohn', 'ausgang']);
  });

  it('a stored graph with the kind and its three blocks keeps its wires and runs them', async () => {
    const root = addWorkflowKindWired({ ...emptyWorkflow('LV-Erstellung'), blocks: [workflowKindNode('lv-assembly')] }, 'overarching').workflow;
    const node = kindNodeOf(root, 'overarching');
    expect(node?.label).toBe('Übergeordnete Positionen');
    // The node's wire into „LV zusammenstellen“ is there; connectionProblem still allows it.
    const wire = root.connections.find((c) => c.from === node?.id);
    expect(wire).toBeDefined();
    expect(graphHasPhase(root, 'uebergeordnet', 'overarching')).toBe(true);
    expect(graphHasPhase({ ...emptyWorkflow('x'), blocks: [workflowKindNode('texts')] }, 'uebergeordnet', 'overarching')).toBe(false);
    // Inside the node, the template's wires still pass the one authority.
    const inside = workflowKind('overarching').template();
    for (const c of inside.connections) expect(connectionProblem({ ...inside, connections: inside.connections.filter((x) => x !== c) }, c.from, c.to, c.fromPort)).toBeNull();
    // Retired is not „cannot run“: the run does not refuse the blocks (no runner here means skipped, not planned).
    const report = await runWorkflow(inside, {});
    for (const id of RETIRED) expect(report.skipped.find((s) => s.id === id)?.reason ?? '', id).not.toMatch(/nicht verfügbar|nicht gebaut/);
  });
});
