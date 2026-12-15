import { describe, expect, it } from 'vitest';
import { INPUT_NODE_ID, WORKFLOW_NODE_ID } from './nodes.js';
import { readPlugs } from './plug.js';
import { PLUG_ROLE_NAME, PLUG_ROLES, plugRoleOf } from './plug-role.js';
import { editPlugs, plugFileSet, settlePlugs } from './plugs.js';
import { type Bundle, runWorkflow } from './run.js';
import { type BlockInstance, connect, connectionProblem, type Workflow, wireProblem, workflowIssues } from './workflow.js';

/**
 * NE14: a plug of IN carries a Rolle the planner chooses (Ausschreibung, Angebot, Vorlage, Vergleich);
 * `connectionProblem()` reads it where an input asks for one, and the Rolle travels with the value.
 * Fictional files only.
 */

const IN = (plugs: unknown[]): BlockInstance => ({ id: 'in', definition: INPUT_NODE_ID, config: { plugs } });

function level(plugs: unknown[], ...blocks: string[]): Workflow {
  return { id: 'w', name: 'Angebote', blocks: [IN(plugs), ...blocks.map((d) => ({ id: d, definition: d, config: {} }))], connections: [] };
}

const lv = (file: string, role?: string) => ({ kind: 'lv', source: { file }, ...(role ? { role } : {}) });

describe('the Rolle of a plug', () => {
  it('is one of four words, stored as they are and read back; anything else is no Rolle', () => {
    expect(PLUG_ROLES.map((r) => PLUG_ROLE_NAME[r])).toEqual(['Ausschreibungs-LV', 'Angebot', 'Vorlagen-LV', 'Vergleichs-LV']);
    const plugs = readPlugs({ plugs: [lv('LV.X83', 'ausschreibung'), lv('A.X84', 'angebot'), lv('B.X84', 'Angebot'), lv('C.X84')] });
    expect(plugs.map((p) => p.role ?? null)).toEqual(['ausschreibung', 'angebot', null, null]);
  });

  it('is set and taken away in the plug list of IN, and kept through a new file, a new name and a freed plug', () => {
    const root = level([lv('A.X84')]);
    const set = editPlugs(root, [], 'in', { op: 'role', index: 0, role: 'angebot' });
    if (!set.ok) throw new Error(set.reason);
    expect(readPlugs(set.workflow.blocks[0]?.config ?? {})[0]?.role).toBe('angebot');
    const renamed = editPlugs(set.workflow, [], 'in', { op: 'rename', index: 0, name: 'Bieter Nord' });
    if (!renamed.ok) throw new Error(renamed.reason);
    expect(readPlugs(renamed.workflow.blocks[0]?.config ?? {})[0]).toMatchObject({ name: 'Bieter Nord', role: 'angebot' });
    const other = plugFileSet(set.workflow, [], 'in', 'B.X84', 'lv', 0);
    if (!other.ok) throw new Error(other.reason);
    expect(readPlugs(other.workflow.blocks[0]?.config ?? {})[0]).toMatchObject({ source: { file: 'B.X84' }, role: 'angebot' });
    const cleared = editPlugs(set.workflow, [], 'in', { op: 'role', index: 0, role: null });
    if (!cleared.ok) throw new Error(cleared.reason);
    expect(readPlugs(cleared.workflow.blocks[0]?.config ?? {})[0]?.role).toBeUndefined();
    // A cable plug left without cable is free again, its Rolle stays.
    const free = settlePlugs(level([{ kind: 'lv', role: 'ausschreibung' }]));
    expect(readPlugs(free.blocks[0]?.config ?? {})[0]).toEqual({ role: 'ausschreibung' });
  });

  it('belongs to IN only: OUT refuses it', () => {
    const root: Workflow = { id: 'w', name: 'w', blocks: [{ id: 'out', definition: 'ausgang', config: { plugs: [{ kind: 'lv' }] } }], connections: [] };
    const r = editPlugs(root, [], 'out', { op: 'role', index: 0, role: 'angebot' });
    expect(r.ok ? null : r.reason).toBe('Eine Verwendung hat nur ein Stecker von IN.');
  });
});

describe('connectionProblem() reads the Rolle', () => {
  it('fits: the tendered LV and an offer into the Preisspiegel, each its own wire', () => {
    let wf = level([lv('LV.X83', 'ausschreibung'), lv('A.X84', 'angebot'), lv('B.X84', 'angebot')], 'preisspiegel');
    for (const plug of [0, 1, 2]) {
      expect(connectionProblem(wf, 'in', 'preisspiegel', 'lv', plug)).toBeNull();
      wf = connect(wf, 'in', 'preisspiegel', 'lv', plug);
    }
    expect(wf.connections.map((c) => c.plug)).toEqual([0, 1, 2]);
    expect(connectionProblem(wf, 'in', 'preisspiegel', 'lv', 1)).toBe('Diese Verbindung besteht bereits.');
  });

  it('a second cable drawn from IN without a plug takes the next file of the kind', () => {
    let wf = level([lv('A.X84', 'angebot'), lv('B.X84', 'angebot')], 'preisspiegel');
    wf = { ...wf, connections: [{ from: 'in', to: 'preisspiegel', fromPort: 'lv', toPort: 'lv', plug: 0 }] };
    expect(connectionProblem(wf, 'in', 'preisspiegel', 'lv')).toBeNull();
    wf = connect(wf, 'in', 'preisspiegel', 'lv');
    expect(wf.connections.map((c) => c.plug)).toEqual([0, 1]);
  });

  it('wrong Rolle: refused with the Rolle asked, the plug and where to set it', () => {
    const wf = level([lv('Muster.X81', 'vorlage')], 'preisspiegel');
    expect(connectionProblem(wf, 'in', 'preisspiegel', 'lv', 0)).toBe(
      '„Preisspiegel“ nimmt am Eingang LV nur Ausschreibungs-LV oder Angebot, der Stecker „Muster.X81“ von IN hat die Verwendung Vorlagen-LV. Die Verwendung wird an IN gesetzt: „Eigenschaften“ von IN, bei den Steckern.',
    );
    // Without a port, the same reason.
    expect(connectionProblem(wf, 'in', 'preisspiegel')).toContain('hat die Verwendung Vorlagen-LV');
    const adopt = level([lv('A.X84', 'angebot')], 'uebernehmen-bewerten');
    expect(connectionProblem(adopt, 'in', 'uebernehmen-bewerten', 'lv', 0)).toContain('nur Vorlagen-LV, der Stecker „A.X84“ von IN hat die Verwendung Angebot');
  });

  it('no Rolle where one is required: refused, nothing guessed from the file name', () => {
    const wf = level([lv('13_Angebot_Nord.X84')], 'preisspiegel');
    expect(connectionProblem(wf, 'in', 'preisspiegel', 'lv', 0)).toBe(
      '„Preisspiegel“ nimmt am Eingang LV nur Ausschreibungs-LV oder Angebot; der Stecker „13_Angebot_Nord.X84“ von IN hat die Verwendung Standard. Die Verwendung wird an IN gesetzt: „Eigenschaften“ von IN, bei den Steckern.',
    );
  });

  it('no Rolle where one is asked but not required: fits (Übernehmen, Preise lesen)', () => {
    expect(connectionProblem(level([lv('Ref.X82')], 'uebernehmen-bewerten'), 'in', 'uebernehmen-bewerten', 'lv', 0)).toBeNull();
    expect(connectionProblem(level([{ kind: 'lv' }], 'preise-lesen'), 'in', 'preise-lesen', 'lv', 0)).toBeNull();
  });

  it('no Rolle asked: every Rolle fits (LV-Vergleich), and a wire from another block is not asked', () => {
    expect(connectionProblem(level([lv('A.X84', 'angebot')], 'lv-vergleich'), 'in', 'lv-vergleich', 'lv', 0)).toBeNull();
    const wf: Workflow = { id: 'w', name: 'w', blocks: [{ id: 'lv', definition: 'lv', config: {} }, { id: 'ps', definition: 'preisspiegel', config: {} }], connections: [] };
    expect(connectionProblem(wf, 'lv', 'ps', 'lv')).toBeNull();
  });

  it('a Rolle changed after the wire was drawn: the wire is named in the issues', () => {
    let wf = level([lv('A.X84', 'angebot')], 'preisspiegel');
    wf = connect(wf, 'in', 'preisspiegel', 'lv', 0);
    const changed = editPlugs(wf, [], 'in', { op: 'role', index: 0, role: 'vergleich' });
    if (!changed.ok) throw new Error(changed.reason);
    const c = changed.workflow.connections[0];
    if (!c) throw new Error('kein Kabel');
    expect(wireProblem(changed.workflow, c)).toContain('hat die Verwendung Vergleichs-LV');
    expect(workflowIssues(changed.workflow).some((i) => i.hint.includes('hat die Verwendung Vergleichs-LV'))).toBe(true);
  });
});

describe('the Rolle travels with the value', () => {
  const readIn = async ({ plug }: { plug?: { file: string; kind: string } }): Promise<Bundle> => (plug ? { lv: [{ datei: plug.file, positions: [] }] } : {});

  it('from a file plug: each value carries the Rolle of its plug', async () => {
    let wf = level([lv('LV.X83', 'ausschreibung'), lv('A.X84', 'angebot'), lv('B.X84')], 'preisspiegel');
    wf = connect(connect(wf, 'in', 'preisspiegel', 'lv', 0), 'in', 'preisspiegel', 'lv', 1);
    // A file loaded for the block (or an older project) may still lie on a plug without a Rolle: refused as a
    // new wire, it arrives without one when it is there.
    expect(connect(wf, 'in', 'preisspiegel', 'lv', 2)).toBe(wf);
    wf = { ...wf, connections: [...wf.connections, { from: 'in', to: 'preisspiegel', fromPort: 'lv', toPort: 'lv', plug: 2 }] };
    let seen: unknown[] = [];
    await runWorkflow(wf, {
      [INPUT_NODE_ID]: readIn as never,
      preisspiegel: ({ inputs }) => {
        seen = inputs.lv ?? [];
        return {};
      },
    });
    expect(seen.map((v) => [(v as { datei: string }).datei, plugRoleOf(v)])).toEqual([
      ['LV.X83', 'ausschreibung'],
      ['A.X84', 'angebot'],
      ['B.X84', null],
    ]);
  });

  it('from a cable plug of a Workflow node: what came from outside carries the plug’s Rolle', async () => {
    const inside: Workflow = {
      id: 'i',
      name: 'Angebote vergleichen',
      blocks: [IN([{ kind: 'lv', role: 'ausschreibung' }]), { id: 'ps', definition: 'preisspiegel', config: {} }],
      connections: [{ from: 'in', to: 'ps', fromPort: 'lv', toPort: 'lv' }],
    };
    const root: Workflow = {
      id: 'r',
      name: 'r',
      blocks: [
        { id: 'lv', definition: 'lv', config: {} },
        { id: 'node', definition: WORKFLOW_NODE_ID, config: { workflow: inside } },
      ],
      connections: [{ from: 'lv', to: 'node', fromPort: 'lv', toPort: 'lv' }],
    };
    let seen: unknown[] = [];
    await runWorkflow(root, {
      lv: () => ({ lv: [{ titles: [], positions: [] }] }),
      preisspiegel: ({ inputs }) => {
        seen = inputs.lv ?? [];
        return {};
      },
    });
    expect(seen.map(plugRoleOf)).toEqual(['ausschreibung']);
  });
});
