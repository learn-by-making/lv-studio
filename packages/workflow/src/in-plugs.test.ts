import { describe, expect, it } from 'vitest';
import { inRefusal, kindOfFile } from './in-files.js';
import { INPUT_NODE_ID, WORKFLOW_NODE_ID } from './nodes.js';
import { filePlugs, readPlugs } from './plug.js';
import { editPlugs, plugFileClear, plugFileSet, portSlots, settlePlugs } from './plugs.js';
import { type Runners, runWorkflow } from './run.js';
import { definitionOf, readConnections, type Workflow } from './workflow.js';

/** A node whose IN holds two tables, each wired into its own Liste. */
function node(): Workflow {
  const inner: Workflow = {
    id: 'i',
    name: 'Planung',
    blocks: [
      { id: 'eingang', definition: INPUT_NODE_ID, config: { plugs: [] } },
      { id: 'raeume', definition: 'liste', config: {} },
      { id: 'tueren', definition: 'liste', config: {} },
    ],
    connections: [],
  };
  return { id: 'w', name: 'LV', blocks: [{ id: 'wf', definition: WORKFLOW_NODE_ID, config: { workflow: inner } }], connections: [] };
}

function wire(root: Workflow, file: string, to: string): Workflow {
  const r = plugFileSet(root, ['wf'], 'eingang', file, 'list');
  if (!r.ok) throw new Error(r.reason);
  const inner = (r.workflow.blocks[0]?.config.workflow as Workflow) ?? null;
  const next: Workflow = { ...inner, connections: [...inner.connections, { from: 'eingang', to, fromPort: 'list', toPort: 'list', plug: r.plug }] };
  return { ...r.workflow, blocks: [{ ...(r.workflow.blocks[0] as Workflow['blocks'][number]), config: { workflow: next } }] };
}

const inner = (w: Workflow) => w.blocks[0]?.config.workflow as Workflow;

describe('IN loads everything (KA3)', () => {
  it('the file decides the Datenart; a file IN does not read is refused with the formats it reads', () => {
    expect(kindOfFile('Raumliste.xlsx')).toBe('list');
    expect(kindOfFile('Tuerliste.CSV')).toBe('list');
    expect(kindOfFile('Modell.ifc')).toBe('model');
    expect(kindOfFile('LV.X83')).toBe('lv');
    expect(kindOfFile('Grundriss.pdf')).toBe('pdf');
    expect(kindOfFile('Plan.json', '{"format":"bauablauf-plan/1"}')).toBe('termine');
    expect(kindOfFile('Pos.json', '{ "format": "lvstudio-positionen/1" }')).toBe('positions');
    expect(kindOfFile('Andere.json', '{"format":"x"}')).toBeNull();
    expect(inRefusal('Brief.docx')).toBe(
      '„Brief.docx“ kann IN nicht lesen. IN liest Tabellen (xlsx, CSV), IFC-Modelle, GAEB-Dateien (X81–X86), PDF, Bauablaufpläne (bauablauf-plan/1) und Positionsdateien (lvstudio-positionen/1).',
    );
  });

  it('two plugs of one kind each hold a file; the node outside offers neither; settling keeps them', () => {
    const w = wire(wire(node(), 'Raumliste.xlsx', 'raeume'), 'Tuerliste.xlsx', 'tueren');
    const input = inner(w).blocks[0];
    expect(readPlugs(input?.config ?? {})).toEqual([
      { kind: 'list', source: { file: 'Raumliste.xlsx' } },
      { kind: 'list', source: { file: 'Tuerliste.xlsx' } },
    ]);
    expect(filePlugs(input?.config ?? {}).map((p) => p.file)).toEqual(['Raumliste.xlsx', 'Tuerliste.xlsx']);
    expect(portSlots(w.blocks[0] as Workflow['blocks'][number], 'in')).toEqual([]);
    expect(definitionOf(w.blocks[0] as Workflow['blocks'][number])?.inputs).toEqual([]);
    expect(settlePlugs(w)).toBe(w);
  });

  it('a run hands each wire the data of its own plug; a file that cannot be read is reported at IN', async () => {
    const w = wire(wire(node(), 'Raumliste.xlsx', 'raeume'), 'Fehlt.xlsx', 'tueren');
    const seen: Record<string, unknown[]> = {};
    const runners: Runners = {
      [INPUT_NODE_ID]: ({ plug }) => {
        if (plug?.file === 'Fehlt.xlsx') throw new Error('„Fehlt.xlsx“ ist nicht in der Ablage.');
        return { list: [`gelesen: ${plug?.file}`] };
      },
      liste: ({ instance, inputs }) => {
        seen[instance.id] = inputs.list ?? [];
        return { list: inputs.list ?? [] };
      },
    };
    const report = await runWorkflow(w, runners);
    expect(seen.raeume).toEqual(['gelesen: Raumliste.xlsx']);
    expect(seen.tueren).toEqual([]);
    const at = report.skipped.find((x) => x.id === 'wf/eingang');
    expect(at).toMatchObject({ reason: '„Fehlt.xlsx“ ist nicht in der Ablage.', upstream: false });
    expect(at?.label).toMatch(/ · Fehlt\.xlsx$/);
  });

  it('a wire keeps its plug through saving, and follows its plug when one before it goes', () => {
    let w = wire(node(), 'Raumliste.xlsx', 'raeume');
    // A free plug before it: plug 0 free, the file on plug 1.
    const before = inner(w);
    const shifted: Workflow = {
      ...before,
      blocks: before.blocks.map((b) => (b.id === 'eingang' ? { ...b, config: { plugs: [{}, ...(b.config.plugs as unknown[])] } } : b)),
      connections: before.connections.map((c) => ({ ...c, plug: 1 })),
    };
    w = { ...w, blocks: [{ ...(w.blocks[0] as Workflow['blocks'][number]), config: { workflow: shifted } }] };
    const r = editPlugs(w, ['wf'], 'eingang', { op: 'remove', index: 0 });
    if (!r.ok) throw new Error(r.reason);
    expect(inner(r.workflow).connections).toEqual([{ from: 'eingang', to: 'raeume', fromPort: 'list', toPort: 'list', plug: 0 }]);
    expect(readConnections(inner(r.workflow).blocks, inner(r.workflow).connections)[0]?.plug).toBe(0);
    // A plug with a wire is not removed; giving up its file frees it and takes its wires away.
    expect(editPlugs(r.workflow, ['wf'], 'eingang', { op: 'remove', index: 0 }).ok).toBe(false);
    const cleared = plugFileClear(r.workflow, ['wf'], 'eingang', 0);
    expect(readPlugs(inner(cleared).blocks[0]?.config ?? {})).toEqual([{}]);
    expect(inner(cleared).connections).toEqual([]);
  });
});
