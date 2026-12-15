import { describe, expect, it } from 'vitest';
import { inBeta } from './block-status.js';
import { blockById } from './catalogue.js';
import {
  addDefaultWorkflow,
  DEFAULT_WORKFLOWS,
  defaultWorkflowBlocked,
  defaultWorkflowInside,
  offeredDefaultWorkflows,
} from './default-workflows.js';
import { allBlocks } from './nesting.js';
import { addWorkflowKind } from './kit-graph.js';
import { INPUT_NODE_ID, OUTPUT_NODE_ID, WORKFLOW_NODE_ID } from './nodes.js';
import { workflowKindOf } from './workflow-kinds.js';
import { readPlugs } from './plug.js';
import { definitionOf, emptyWorkflow, innerWorkflow, workflowIssues } from './workflow.js';

describe('fertige Workflows (NE6.1)', () => {
  it('holds the nine of NC6, in its order', () => {
    expect(DEFAULT_WORKFLOWS.map((d) => d.label)).toEqual([
      'Räume → Bodenbelag-LV',
      'Türliste → Positionen',
      'Modell → Positionen',
      'Mengen aus dem Plan',
      'Gedrucktes LV übernehmen',
      'Preise schätzen',
      'Angebote vergleichen',
      'Prüfen vor dem Versand',
      'Lese-LV einarbeiten',
    ]);
  });

  it('offers those whose Bausteine can all be inserted today; each other one says what keeps it', () => {
    expect(offeredDefaultWorkflows().map((d) => d.id)).toEqual([
      'raeume-bodenbelag',
      'tuerliste-positionen',
      // NE8.7: „Modell → Liste“, the IFC-Ansicht and „Übernehmen“ left Vorbereitung.
      'modell-positionen',
      'gedrucktes-lv',
      'preise-schaetzen',
      // NE14.5: Rollen an IN and „Preise lesen“ in the Beta.
      'angebote-vergleichen',
      'pruefen-vor-versand',
      'lese-lv-einarbeiten',
    ]);
    for (const d of offeredDefaultWorkflows()) {
      for (const b of d.blocks) {
        const def = blockById(typeof b === 'string' ? b : b.definition);
        expect(def && inBeta(def), `${d.label}: ${typeof b === 'string' ? b : b.id}`).toBe(true);
      }
    }
    expect(DEFAULT_WORKFLOWS.filter((d) => defaultWorkflowBlocked(d) !== null).map((d) => [d.id, defaultWorkflowBlocked(d)])).toEqual([
      ['mengen-aus-plan', expect.stringContaining('PDF-Werkzeug')],
    ]);
  });

  it('a Baustein in Vorbereitung keeps a fertigen Workflow out, named', () => {
    const d = { ...DEFAULT_WORKFLOWS[0], id: 'x', label: 'x', blocks: ['normverweise' as const], wires: [] } as (typeof DEFAULT_WORKFLOWS)[number];
    expect(defaultWorkflowBlocked(d)).toBe('„Normverweise“ ist in Vorbereitung.');
  });

  it('every offered one builds: each wire passes connectionProblem(), IN and OUT carry its plugs', () => {
    for (const d of offeredDefaultWorkflows()) {
      const inside = defaultWorkflowInside(d);
      expect(inside.connections).toHaveLength(d.wires.length);
      const input = inside.blocks.find((b) => b.definition === INPUT_NODE_ID);
      const output = inside.blocks.find((b) => b.definition === OUTPUT_NODE_ID);
      expect(input && definitionOf(input)?.outputs).toEqual(d.takes.filter((k) => k !== null));
      expect(output && definitionOf(output)?.inputs).toEqual([...d.gives]);
    }
  });

  it('goes in as a Workflow node without a kind, named, ids free on every level, not wired outside', () => {
    let root = addWorkflowKind(emptyWorkflow('LV-Erstellung'), 'lv-assembly').workflow;
    const before = root.connections.length;
    const first = addDefaultWorkflow(root, 'raeume-bodenbelag');
    if (!first.ok) throw new Error(first.reason);
    root = first.workflow;
    const second = addDefaultWorkflow(root, 'raeume-bodenbelag');
    if (!second.ok) throw new Error(second.reason);
    root = second.workflow;
    expect([first.id, second.id]).toEqual(['wf-raeume-bodenbelag', 'wf-raeume-bodenbelag-2']);
    const node = root.blocks.find((b) => b.id === second.id);
    expect(node?.definition).toBe(WORKFLOW_NODE_ID);
    expect(node?.label).toBe('Räume → Bodenbelag-LV');
    expect(node && workflowKindOf(node)).toBeNull();
    expect(root.connections).toHaveLength(before);
    const ids = allBlocks(root).map((f) => f.block.id);
    expect(new Set(ids).size).toBe(ids.length);
    // The inside's LV kept its id-free name; the node gives an LV out.
    expect(innerWorkflow(node ?? { id: '', definition: '', config: {} })?.blocks.some((b) => b.definition === 'lv')).toBe(true);
    expect(node && definitionOf(node)?.outputs).toEqual(['lv']);
  });

  it('NE14.5: „Angebote vergleichen“ has the tendered LV and three offers at IN by their Rolle, all wires fitting', () => {
    const d = DEFAULT_WORKFLOWS.find((x) => x.id === 'angebote-vergleichen');
    if (!d) throw new Error('fehlt');
    const inside = defaultWorkflowInside(d);
    const input = inside.blocks.find((b) => b.definition === INPUT_NODE_ID);
    expect(readPlugs(input?.config ?? {}).map((p) => [p.kind ?? null, p.role ?? null])).toEqual([
      ['lv', 'ausschreibung'],
      [null, 'angebot'],
      [null, 'angebot'],
      [null, 'angebot'],
    ]);
    expect(inside.blocks.map((b) => b.definition)).toEqual([INPUT_NODE_ID, 'preise-lesen', 'preisspiegel', OUTPUT_NODE_ID]);
    expect(workflowIssues(inside).filter((i) => i.text.includes('passt nicht'))).toEqual([]);
  });

  it('one that is not offered is refused with its reason', () => {
    expect(addDefaultWorkflow(emptyWorkflow('x'), 'mengen-aus-plan')).toMatchObject({
      ok: false,
      reason: expect.stringContaining('„Mengen aus dem Plan“ ist noch nicht zu haben: Wartet auf das PDF-Werkzeug'),
    });
    expect(addDefaultWorkflow(emptyWorkflow('x'), 'gibt-es-nicht')).toEqual({ ok: false, reason: 'Diesen fertigen Workflow gibt es nicht.' });
  });
});
