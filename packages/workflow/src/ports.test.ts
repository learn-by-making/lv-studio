import { describe, expect, it } from 'vitest';
import { BLOCKS, blockById, PORT_KINDS } from './catalogue.js';
import { classificationOf, FAMILY_PORTS } from './families.js';
import { outputKinds, inputKinds, PORT_FAMILY, portFormat } from './ports.js';
import { runWorkflow, valuesOf } from './run.js';
import {
  addBlock,
  connect,
  connectionProblem,
  defaultWorkflow,
  disconnect,
  readConnections,
  type Workflow,
  workflowIssues,
} from './workflow.js';

describe('port kinds by data structure (0058)', () => {
  it('every port kind belongs to one family, and that family may output it', () => {
    for (const kind of PORT_KINDS) {
      const family = PORT_FAMILY[kind];
      expect(FAMILY_PORTS[family]).toContain(kind);
      expect(portFormat(kind)).toBeTruthy();
    }
  });

  it('every table is the one Datenart Liste (KA2); prices and notes keep their own kind', () => {
    const listProducers = BLOCKS.filter((b) => b.outputs.includes('list')).map(
      (b) => classificationOf(b.id)?.family,
    );
    expect(new Set(listProducers)).toEqual(new Set(['LIS']));
    // Prices, and the LV (part) with its empty prices filled — never a list.
    expect(blockById('schaetzpreise')?.outputs).toEqual(['prices', 'lv']);
    expect(blockById('liste')?.outputs).toEqual(['list']);
    expect(blockById('pdf-kommentare')?.outputs).toEqual(['notes']);
    // KA3: the register and every PDF are one Datenart, the Dokument; a GAEB file is an LV.
    expect(blockById('grundlagenregister')?.outputs).toEqual(['pdf']);
    expect(PORT_KINDS).not.toContain('register');
    expect(PORT_KINDS).not.toContain('gaeb');
    expect(PORT_KINDS).not.toContain('rooms');
    expect(PORT_KINDS).not.toContain('products');
    expect(PORT_KINDS).not.toContain('costs');
  });

  it('a Liste fits the Produktcheck, the Kostenabgleich and the Flächengewerke; the Listenart is read inside', () => {
    let wf: Workflow = { id: 'w', name: 'w', blocks: [], connections: [] };
    for (const id of ['liste', 'produktcheck', 'kostenabgleich', 'flaechengewerke', 'lv']) {
      wf = addBlock(wf, id).workflow;
    }
    expect(connectionProblem(wf, 'liste', 'produktcheck')).toBeNull();
    expect(connectionProblem(wf, 'liste', 'kostenabgleich')).toBeNull();
    expect(connectionProblem(wf, 'liste', 'flaechengewerke')).toBeNull();
    expect(connectionProblem(wf, 'liste', 'lv')).not.toBeNull();
  });
});

describe('connections name their ports', () => {
  it('the Liste of a model goes on the one Liste wire, and it goes on its own', () => {
    let wf = addBlock(defaultWorkflow(), 'modell-liste').workflow;
    wf = connect(wf, 'modell-liste', 'flaechengewerke');
    expect(wf.connections.filter((c) => c.from === 'modell-liste').map((c) => c.fromPort)).toEqual(['list']);
    expect(connectionProblem(wf, 'modell-liste', 'flaechengewerke')).toBe('Diese Verbindung besteht bereits.');
    const without = disconnect(wf, 'modell-liste', 'flaechengewerke', 'list');
    expect(without.connections.filter((c) => c.from === 'modell-liste')).toEqual([]);
    expect(connectionProblem(without, 'modell-liste', 'flaechengewerke', 'list')).toBeNull();
    expect(connectionProblem(without, 'modell-liste', 'lv', 'list')).not.toBeNull();
  });

  it('a wire carries only its own kind', async () => {
    let wf = addBlock(defaultWorkflow(), 'modell-liste').workflow;
    wf = connect(wf, 'modell-liste', 'flaechengewerke', 'list');
    let visited: unknown[] = ['nicht gelaufen'];
    await runWorkflow(wf, {
      liste: () => ({ list: ['r'] }),
      // A runner that hands on more than its ports: the model reaches no list wire.
      'modell-liste': () => ({ list: ['b'], model: ['modell'] }),
      flaechengewerke: ({ inputs }) => {
        visited = valuesOf(inputs, 'model');
        return { positions: [valuesOf<string>(inputs, 'list').join('+')] };
      },
      lv: () => ({ lv: ['lv'] }),
    });
    expect(visited).toEqual([]);
  });
});

describe('files as connectable ports', () => {
  it('„Modell lesen“ hands its model on; an IFC block takes it on its file port, or holds its own', async () => {
    const reader = blockById('modell-lesen');
    const table = blockById('modell-liste');
    expect(reader && outputKinds(reader)).toContain('model');
    expect(table && inputKinds(table)).toContain('model');
    // The file port is no wire input: unwired, the block reads the model it holds and is not „ohne Quelle".
    expect(table?.inputs).toEqual([]);

    let wf: Workflow = { id: 'w', name: 'w', blocks: [], connections: [] };
    wf = addBlock(wf, 'modell-lesen').workflow;
    wf = addBlock(wf, 'modell-liste').workflow;
    expect(workflowIssues(wf).filter((i) => i.blockId === 'modell-liste')).toEqual([]);
    wf = connect(wf, 'modell-lesen', 'modell-liste');
    expect(wf.connections).toEqual([
      { from: 'modell-lesen', to: 'modell-liste', fromPort: 'model', toPort: 'model' },
    ]);
    let reached: unknown[] = [];
    await runWorkflow(wf, {
      'modell-lesen': () => ({ model: ['modell.ifc'] }),
      'modell-liste': ({ inputs }) => {
        reached = valuesOf(inputs, 'model');
        return { list: ['tabelle'] };
      },
    });
    expect(reached).toEqual(['modell.ifc']);
  });
});

describe('reading connections an older file wrote', () => {
  const blocks = [
    { id: 'modell', definition: 'modell-liste', config: {} },
    { id: 'flaechengewerke', definition: 'flaechengewerke', config: {} },
    { id: 'excel', definition: 'liste', config: {} },
    { id: 'hinweise', definition: 'hinweistabelle', config: {} },
    { id: 'sp', definition: 'schaetzpreise', config: {} },
    { id: 'lv', definition: 'lv', config: {} },
  ];

  it('a connection without ports becomes one wire per kind both share today', () => {
    expect(readConnections(blocks, [{ from: 'modell', to: 'flaechengewerke' }])).toEqual([
      { from: 'modell', to: 'flaechengewerke', fromPort: 'list', toPort: 'list' },
    ]);
    expect(readConnections(blocks, [{ from: 'sp', to: 'lv' }])).toEqual([
      { from: 'sp', to: 'lv', fromPort: 'prices', toPort: 'prices' },
      { from: 'sp', to: 'lv', fromPort: 'lv', toPort: 'lv' },
    ]);
  });

  it('one with ports stays as written', () => {
    const c = { from: 'modell', to: 'flaechengewerke', fromPort: 'list', toPort: 'list' };
    expect(readConnections(blocks, [c, c])).toEqual([c]);
  });

  it('one that fits no more is kept and reported, never dropped', () => {
    // An older file wired a spreadsheet into the Hinweistabelle as `list`; the table takes `notes`.
    const parsed = readConnections(blocks, [{ from: 'excel', to: 'hinweise' }]);
    expect(parsed).toEqual([{ from: 'excel', to: 'hinweise', fromPort: 'list', toPort: 'notes' }]);
    const wf: Workflow = { id: 'w', name: 'w', blocks, connections: parsed };
    const issue = workflowIssues(wf).find((i) => i.text.startsWith('Verbindung'));
    expect(issue?.text).toContain('passt nicht');
    expect(issue?.hint).toContain('Liste passt nicht auf Eingang Hinweise');
  });
});

describe('wires of the four blocks that got their family (0058 Nr. 3)', () => {
  const blocks = [
    { id: 'spiegel', definition: 'preisspiegel', config: {} },
    { id: 'nehmer', definition: 'preis-nehmer', config: {} },
    { id: 'gaeb', definition: 'gaeb-tabelle', config: {} },
    { id: 'listen', definition: 'list2lv', config: {} },
    { id: 'ava', definition: 'ava-austausch', config: {} },
    { id: 'ansicht', definition: 'ifc-ansicht', config: {} },
  ];
  // A block that takes prices, the way an own block or the coming „In Preisdatenbank übernehmen“ does.
  const find = (id: string) =>
    id === 'preis-nehmer'
      ? { id, name: 'Preise nehmen', description: '', status: 'ready' as const, inputs: ['prices' as const], outputs: [] }
      : blockById(id);

  it('a wire saved on the old output moves to the new kind where the other end takes it', () => {
    const parsed = readConnections(blocks, [{ from: 'spiegel', to: 'nehmer', fromPort: 'findings', toPort: 'findings' }], find);
    expect(parsed).toEqual([{ from: 'spiegel', to: 'nehmer', fromPort: 'prices', toPort: 'prices' }]);
  });

  it('one whose other end does not take the new kind is kept as written and reported', () => {
    const old = [
      { from: 'gaeb', to: 'listen', fromPort: 'list', toPort: 'list' },
      { from: 'ava', to: 'ansicht', fromPort: 'findings', toPort: 'findings' },
    ];
    const parsed = readConnections(blocks, old, find);
    expect(parsed).toEqual(old);
    const wf: Workflow = { id: 'w', name: 'w', blocks, connections: parsed };
    const texts = workflowIssues(wf).filter((i) => i.text.startsWith('Verbindung')).map((i) => i.hint);
    expect(texts.some((t) => t?.includes('„LV lesen“ hat keinen Ausgang Liste'))).toBe(true);
    expect(texts.some((t) => t?.includes('„AVA-Datenaustausch“ hat keinen Ausgang Befunde'))).toBe(true);
  });
});
