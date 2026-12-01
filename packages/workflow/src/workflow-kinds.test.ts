import { describe, expect, it } from 'vitest';
import { blockById } from './catalogue.js';
import {
  addWorkflowKind,
  applyProposal,
  blocksInRunOrder,
  mainLvBlock,
  nextInstanceIdIn,
  proposeConnections,
  removeWorkflowNodeProblem,
  upgradeWorkflowNodes,
  withIdsFreeIn,
} from './kit-graph.js';
import { allBlocks } from './nesting.js';
import { INPUT_NODE_ID, OUTPUT_NODE_ID, WORKFLOW_NODE_ID } from './nodes.js';
import { inputKinds, outputKinds } from './ports.js';
import { isWorkflowKind, nodeRevision, WORKFLOW_KIND_IDS, WORKFLOW_KINDS, workflowKindNode, workflowKindOf } from './workflow-kinds.js';
import { connect, definitionOf, emptyWorkflow, executionOrder, type Workflow, wireProblem } from './workflow.js';

function graph(...kinds: Parameters<typeof addWorkflowKind>[1][]): Workflow {
  let w = emptyWorkflow('LV-Erstellung');
  for (const k of kinds) w = addWorkflowKind(w, k).workflow;
  return w;
}

describe('WORKFLOW_KINDS (Fassung 2)', () => {
  it('has the fourteen kinds, each once, with German labels', () => {
    expect(WORKFLOW_KIND_IDS).toEqual([
      'planning',
      'reference-lvs',
      'templates',
      'products',
      'lv-structure',
      'positions',
      'quantities',
      'overarching',
      'texts',
      'lv-assembly',
      'prices',
      'cost-check',
      'output',
      'proof-lv',
    ]);
    expect(WORKFLOW_KINDS.find((k) => k.kind === 'lv-assembly')?.label).toBe('LV zusammenstellen');
    expect(isWorkflowKind('quantities')).toBe(true);
    expect(isWorkflowKind('mengen')).toBe(false);
  });

  it('starts a new project with the seven of 596; only the LV-Gliederung is planned', () => {
    expect(WORKFLOW_KINDS.filter((k) => k.inNewProject).map((k) => k.kind)).toEqual([
      'planning',
      'positions',
      'quantities',
      'texts',
      'lv-assembly',
      'prices',
      'output',
    ]);
    expect(WORKFLOW_KINDS.filter((k) => k.planned).map((k) => k.kind)).toEqual(['lv-structure']);
  });

  it.each(WORKFLOW_KINDS.map((k) => [k.kind, k] as const))('%s: template builds, every wire fits, ports are takes and gives', (_kind, def) => {
    const w = def.template();
    expect(executionOrder(w)).not.toBeNull();
    for (const c of w.connections) expect(wireProblem(w, c)).toBeNull();
    for (const b of w.blocks) expect(blockById(b.definition), b.definition).toBeDefined();
    expect(new Set(w.blocks.map((b) => b.id)).size).toBe(w.blocks.length);
    const node = workflowKindNode(def.kind);
    const d = definitionOf(node);
    expect(d && inputKinds(d)).toEqual(def.takes);
    expect(d && outputKinds(d)).toEqual(def.gives);
    expect(workflowKindOf(node)).toBe(def.kind);
    expect(node.label).toBe(def.label);
  });
});

describe('nextInstanceIdIn', () => {
  it('counts ids on every level', () => {
    const w = graph('lv-assembly');
    expect(nextInstanceIdIn(w, 'lv')).toBe('lv-2');
    expect(nextInstanceIdIn(w, 'flaechengewerke')).toBe('flaechengewerke');
    expect(nextInstanceIdIn(w, INPUT_NODE_ID)).toBe('eingang-2');
  });
});

describe('addWorkflowKind', () => {
  it('keeps every id unique across levels, wires following', () => {
    const w = graph('planning', 'quantities', 'lv-assembly', 'lv-assembly', 'output');
    const ids = allBlocks(w).map((f) => f.block.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(w.blocks.map((b) => b.id)).toEqual(['wf-planning', 'wf-quantities', 'wf-lv-assembly', 'wf-lv-assembly-2', 'wf-output']);
    const second = w.blocks[3];
    const inside = second?.config.workflow as Workflow;
    expect(inside.blocks.map((b) => b.id)).toContain('lv-2');
    for (const c of inside.connections) expect(wireProblem(inside, c)).toBeNull();
    expect(definitionOf(second as never)?.outputs).toEqual(['lv']);
  });

  it('renames a nested node inside too, and reports the map', () => {
    const root = graph('quantities');
    const nested: Workflow = { ...emptyWorkflow('x'), blocks: [{ ...workflowKindNode('quantities'), id: 'wf-quantities' }] };
    const r = withIdsFreeIn(root, nested);
    expect(r.workflow.blocks[0]?.id).toBe('wf-quantities-2');
    const inner = r.workflow.blocks[0]?.config.workflow as Workflow;
    expect(inner.blocks.map((b) => b.id)).toEqual(['eingang-2', 'flaechengewerke-2', 'ausgang-2']);
    expect(r.ids.get('flaechengewerke')).toBe('flaechengewerke-2');
  });
});

describe('mainLvBlock', () => {
  it('is undefined without an LV block', () => {
    expect(mainLvBlock(graph('planning'))).toBeUndefined();
  });

  it('takes the LV block marked main first', () => {
    let w = graph('lv-assembly', 'lv-assembly');
    w = { ...w, blocks: w.blocks.map((b) => (b.id === 'wf-lv-assembly' ? { ...b, config: { ...b.config, workflow: markMain(b.config.workflow as Workflow, 'lv') } } : b)) };
    expect(mainLvBlock(w)).toMatchObject({ path: ['wf-lv-assembly'], block: { id: 'lv' } });
  });

  it('else the last LV in a „LV zusammenstellen“ that feeds no other LV', () => {
    const w = graph('lv-assembly', 'lv-assembly');
    // The second node's inside: part LV → whole LV.
    const second = w.blocks[1];
    const inside = second?.config.workflow as Workflow;
    const withPart: Workflow = { ...inside, blocks: [{ id: 'lv-teil', definition: 'lv', config: {} }, ...inside.blocks] };
    const w2 = { ...w, blocks: w.blocks.map((b) => (b.id === second?.id ? { ...b, config: { ...b.config, workflow: withPart } } : b)) };
    expect(mainLvBlock(w2)).toMatchObject({ path: ['wf-lv-assembly-2'] });
    expect(mainLvBlock(w2)?.block.id).not.toBe('lv-teil');
  });

  it('else the last LV block anywhere, in run order', () => {
    const w: Workflow = {
      ...emptyWorkflow('flat'),
      blocks: [
        { id: 'b', definition: 'lv', config: {} },
        { id: 'a', definition: 'vorbemerkungen', config: {} },
      ],
      connections: [],
    };
    const wired = connect(w, 'a', 'b');
    expect(mainLvBlock(wired)?.block.id).toBe('b');
    expect(blocksInRunOrder(wired).map((f) => f.block.id)).toEqual(['a', 'b']);
  });
});

function markMain(w: Workflow, id: string): Workflow {
  return { ...w, blocks: w.blocks.map((b) => (b.id === id ? { ...b, config: { ...b.config, main: true } } : b)) };
}

describe('proposeConnections', () => {
  it('proposes kind-matching wires both ways, never one that exists', () => {
    const w = graph('planning', 'quantities', 'lv-assembly');
    const p = proposeConnections(w, 'wf-quantities');
    expect(p.map((x) => `${x.from}>${x.to}:${x.kind}`).sort()).toEqual([
      'wf-planning>wf-quantities:list',
      'wf-planning>wf-quantities:rooms',
      'wf-quantities>wf-lv-assembly:positions',
    ]);
    expect(p[0]?.reason).toMatch(/gibt .* nimmt /);
    let applied = w;
    for (const x of p) {
      const r = applyProposal(applied, x);
      expect(r.ok).toBe(true);
      if (r.ok) applied = r.workflow;
    }
    expect(proposeConnections(applied, 'wf-quantities')).toEqual([]);
  });

  it('never proposes a loop', () => {
    let w = graph('texts', 'texts');
    const r = applyProposal(w, { from: 'wf-texts', to: 'wf-texts-2', kind: 'text' });
    expect(r.ok).toBe(true);
    if (r.ok) w = r.workflow;
    // Texte gives and takes text: the wire back would close a loop.
    expect(proposeConnections(w, 'wf-texts-2')).toEqual([]);
    expect(proposeConnections(w, 'wf-texts')).toEqual([]);
  });

  it('widens a node by a kind its kind takes, through addPorts', () => {
    const bare = { ...workflowKindNode('texts'), config: { kind: 'texts', workflow: { ...emptyWorkflow('Texte'), blocks: [{ id: 'vorbemerkungen', definition: 'vorbemerkungen', config: {} }] } } };
    const w: Workflow = { ...graph('templates'), blocks: [...graph('templates').blocks, bare] };
    const p = proposeConnections(w, 'wf-texts');
    expect(p.map((x) => `${x.from}>${x.to}:${x.kind}`)).toEqual(['wf-templates>wf-texts:text']);
    const r = applyProposal(w, p[0] as (typeof p)[number]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const node = r.workflow.blocks.find((b) => b.id === 'wf-texts');
    expect(node && definitionOf(node)?.inputs).toEqual(['text']);
    expect(r.workflow.connections).toContainEqual({ from: 'wf-templates', to: 'wf-texts', fromPort: 'text', toPort: 'text' });
  });
});

describe('removeWorkflowNodeProblem', () => {
  it('refuses to remove the only LV, an unknown id or a plain block', () => {
    const w = graph('quantities', 'lv-assembly');
    expect(removeWorkflowNodeProblem(w, 'wf-lv-assembly')).toMatch(/einzige LV/);
    expect(removeWorkflowNodeProblem(w, 'wf-quantities')).toBeNull();
    expect(removeWorkflowNodeProblem(w, 'nix')).toMatch(/gibt es hier nicht/);
    const plain: Workflow = { ...w, blocks: [...w.blocks, { id: 'vorbemerkungen', definition: 'vorbemerkungen', config: {} }] };
    expect(removeWorkflowNodeProblem(plain, 'vorbemerkungen')).toMatch(/kein Workflow/);
  });

  it('lets an LV node go when another holds an LV', () => {
    const w = graph('lv-assembly', 'lv-assembly');
    expect(removeWorkflowNodeProblem(w, 'wf-lv-assembly')).toBeNull();
  });

  it('nodes are Workflow nodes with an Eingang and an Ausgang inside', () => {
    const node = workflowKindNode('quantities');
    expect(node.definition).toBe(WORKFLOW_NODE_ID);
    const inside = node.config.workflow as Workflow;
    expect(inside.blocks.map((b) => b.definition)).toEqual([INPUT_NODE_ID, 'flaechengewerke', OUTPUT_NODE_ID]);
  });
});

describe('the Ausgabe holds the AVA-Datenaustausch', () => {
  const inside = (w: Workflow, id = 'wf-output') => w.blocks.find((b) => b.id === id)?.config.workflow as Workflow;
  const wires = (w: Workflow) => w.connections.map((c) => `${c.from}>${c.to}:${c.fromPort}`);
  /** An Ausgabe as files saved before 08.11.2026 have it: GAEB and PDF, no revision. */
  function oldOutput(): Workflow {
    const w = graph('lv-assembly', 'output');
    return {
      ...w,
      blocks: w.blocks.map((b) => {
        if (b.id !== 'wf-output') return b;
        const { revision: _, ...config } = b.config;
        const old = config.workflow as Workflow;
        const blocks = old.blocks.filter((x) => x.definition !== 'ava-austausch');
        return { ...b, config: { ...config, workflow: { ...old, blocks, connections: old.connections.filter((c) => blocks.some((x) => x.id === c.to)) } } };
      }),
    };
  }

  it('a new Ausgabe has the station, fed from its Eingang, and stores revision 2', () => {
    const w = graph('lv-assembly', 'output');
    const out = w.blocks.find((b) => b.id === 'wf-output');
    expect(nodeRevision(out as never)).toBe(2);
    expect(inside(w).blocks.map((b) => b.definition)).toEqual([INPUT_NODE_ID, 'tabelle-gaeb', 'pdf-schreiben', 'ava-austausch', OUTPUT_NODE_ID]);
    expect(wires(inside(w))).toContain('eingang-2>ava-austausch:lv');
    // A new project's graph is at its revision: reading changes nothing.
    expect(upgradeWorkflowNodes(w)).toBe(w);
  });

  it('an Ausgabe of an older file gets the station once, with an id free on every level', () => {
    const old = oldOutput();
    expect(nodeRevision(old.blocks[1] as never)).toBe(1);
    const up = upgradeWorkflowNodes(old);
    expect(nodeRevision(up.blocks[1] as never)).toBe(2);
    expect(inside(up).blocks.map((b) => b.definition)).toContain('ava-austausch');
    expect(wires(inside(up))).toEqual([...wires(inside(old)), 'eingang-2>ava-austausch:lv']);
    const ids = allBlocks(up).map((f) => f.block.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    expect(upgradeWorkflowNodes(up)).toBe(up);
    // The other nodes are left as they were.
    expect(up.blocks[0]).toBe(old.blocks[0]);
  });

  it('a station the planner took out after the upgrade stays out', () => {
    const up = upgradeWorkflowNodes(oldOutput());
    const without: Workflow = {
      ...up,
      blocks: up.blocks.map((b) => {
        if (b.id !== 'wf-output') return b;
        const w = b.config.workflow as Workflow;
        return { ...b, config: { ...b.config, workflow: { ...w, blocks: w.blocks.filter((x) => x.definition !== 'ava-austausch'), connections: w.connections.filter((c) => c.to !== 'ava-austausch') } } };
      }),
    };
    expect(upgradeWorkflowNodes(without)).toBe(without);
  });

  it('an older Ausgabe that already has an AVA-Datenaustausch keeps the one it has', () => {
    const w = graph('lv-assembly', 'output');
    const old: Workflow = { ...w, blocks: w.blocks.map((b) => (b.id === 'wf-output' ? { ...b, config: { ...b.config, revision: undefined } } : b)) };
    const up = upgradeWorkflowNodes(old);
    expect(inside(up).blocks.filter((b) => b.definition === 'ava-austausch')).toHaveLength(1);
    expect(nodeRevision(up.blocks[1] as never)).toBe(2);
  });
});
