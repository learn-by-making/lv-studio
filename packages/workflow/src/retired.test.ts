import { describe, expect, it } from 'vitest';
import { BLOCKS, blockById, searchBlocks } from './catalogue.js';
import { candidates } from './families.js';
import { addWorkflowKindWired, kindNodeOf } from './kit-graph.js';
import { blockOffered, isBuilt } from './block-status.js';
import { blockRetirement, graphHasPhase, kindOffered, kindRetiredRefusal, offeredWorkflowKinds, RETIRED_WORD, retiredRefusal } from './retired.js';
import { runWorkflow } from './run.js';
import { connectionProblem, emptyWorkflow } from './workflow.js';
import { WORKFLOW_KINDS, workflowKind, workflowKindNode } from './workflow-kinds.js';

const RETIRED = ['baustelleneinrichtung', 'geruest', 'stundenlohn'];
/** KA2.7: left the catalogue for the Eigene Einstellungen. */
const OWN_SETTINGS = ['vorlagenbibliothek', 'eigene-regeln', 'bauteilvorgaben'];
/** KA2.8: left the catalogue for a Werkzeug in the right rail. */
const TOOLS = ['wandler'];
/** KA3: IN is the one loader and reads these blocks' files itself. */
const AT_IN = ['modell-lesen', 'gaeb-tabelle', 'termine-lesen', 'positionen-aus-datei'];
const ALL = [...RETIRED, ...OWN_SETTINGS, ...TOOLS, ...AT_IN];
/** Old entries without code another block or a Werkzeug took over; retired in the grilling of 7 Dec 2026 (LVU, QPR; NE16.9). */
const SUPERSEDED = ['lvmorph', 'qualitaetspruefung'];
const reasonOf = (id: string) =>
  RETIRED.includes(id) ? /Positionsdatei an IN|normale Position/ : OWN_SETTINGS.includes(id) ? /Eigenen Einstellungen/ : AT_IN.includes(id) ? /^IN liest .* an IN laden/ : /Werkzeug in der rechten Leiste/;

/** Seven Bausteine and one workflow kind are retired. */
describe('retired Bausteine and workflow kinds', () => {
  it('exactly the three Bausteine of „Übergeordnete Positionen“, the three of the Eigene Einstellungen, the Wandler and the four readers IN took over are retired, each with a German reason', () => {
    expect(BLOCKS.filter((b) => !blockOffered(b)).map((b) => b.id).sort()).toEqual([...ALL, ...SUPERSEDED].sort());
    for (const id of ALL) {
      const def = blockById(id);
      // Retired is not planned: a project that has one keeps running it.
      expect(def && isBuilt(def), id).toBe(true);
      expect(def?.replacedBy, id).toBeUndefined();
      expect(blockRetirement(id)?.reason, id).toMatch(reasonOf(id));
      // B5.24: the Leistungsfächer is postponed, so no reason sends the planner there.
      expect(blockRetirement(id)?.reason, id).not.toMatch(/Leistungsfächer/);
      expect(BLOCKS.find((b) => b.id === id)?.help.long, id).not.toMatch(/Leistungsfächer/);
      expect(retiredRefusal(id), id).toBe(`„${def?.name}“ ${RETIRED_WORD}: ${def?.retiredReason}`);
    }
    expect(retiredRefusal('leistungsfaecher')).toBeNull();
    expect(retiredRefusal('unbekannt')).toBeNull();
  });

  it('„LV umformatieren“ and „Qualitätsprüfung“ stay retired: offered nowhere, refused with their successor, never claimed to run (NE16.9)', () => {
    for (const id of SUPERSEDED) {
      const def = blockById(id);
      expect(def && isBuilt(def), id).toBe(false);
      expect(searchBlocks('').some((b) => b.id === id), id).toBe(false);
      expect(candidates(BLOCKS, {}).some((c) => c.id === id), id).toBe(false);
      expect(candidates(BLOCKS, { from: { name: 'LV', outputs: ['lv'] } }).some((c) => c.id === id), id).toBe(false);
    }
    expect(searchBlocks('umformatieren').some((b) => b.id === 'lvmorph')).toBe(false);
    expect(retiredRefusal('lvmorph')).toBe(`„LV umformatieren“ ${RETIRED_WORD}: Das macht jetzt das Werkzeug „Wandler“ in der rechten Leiste.`);
    expect(retiredRefusal('qualitaetspruefung')).toBe(`„Qualitätsprüfung“ ${RETIRED_WORD}: Das macht jetzt der Baustein „Qualitätsprüfung (LV)“.`);
  });

  it('a retired block is in no search and no create dialog', () => {
    expect(searchBlocks('').map((b) => b.id)).not.toEqual(expect.arrayContaining(['geruest']));
    for (const id of ALL) expect(searchBlocks('').some((b) => b.id === id), id).toBe(false);
    expect(searchBlocks('Gerüst').some((b) => b.id === 'geruest')).toBe(false);
    const offered = candidates(BLOCKS, {}).map((c) => c.id);
    for (const id of ALL) expect(offered, id).not.toContain(id);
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
