import { describe, expect, it } from 'vitest';
import { BLOCKS, blockById, PORT_KINDS } from './catalogue.js';
import { CLASSIFICATION, FAMILY_PORTS } from './families.js';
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

  it('`list` is an element list only: prices, costs, notes, products and registers have their own kind', () => {
    const listProducers = BLOCKS.filter((b) => b.outputs.includes('list')).map(
      (b) => CLASSIFICATION[b.id]?.family,
    );
    expect(new Set(listProducers)).toEqual(new Set(['ELM']));
    // Prices, and the LV (part) with its empty prices filled — never a list.
    expect(blockById('schaetzpreise')?.outputs).toEqual(['prices', 'lv']);
    expect(blockById('kostenberechnung-lesen')?.outputs).toEqual(['costs']);
    expect(blockById('pdf-kommentare')?.outputs).toEqual(['notes']);
    expect(blockById('leitfabrikat-liste')?.outputs).toEqual(['products']);
    expect(blockById('grundlagenregister')?.outputs).toEqual(['register']);
  });

  it('a Kostenberechnung no longer fits a Produktcheck, a Leitfabrikat list does', () => {
    let wf: Workflow = { id: 'w', name: 'w', blocks: [], connections: [] };
    for (const id of [
      'kostenberechnung-lesen',
      'leitfabrikat-liste',
      'produktcheck',
      'kostenabgleich',
    ]) {
      wf = addBlock(wf, id).workflow;
    }
    expect(connectionProblem(wf, 'kostenberechnung-lesen', 'produktcheck')).toContain(
      'liefert Kosten',
    );
    expect(connectionProblem(wf, 'leitfabrikat-liste', 'produktcheck')).toBeNull();
    expect(connectionProblem(wf, 'kostenberechnung-lesen', 'kostenabgleich')).toBeNull();
  });
});

describe('connections name their ports', () => {
  it('two blocks sharing two kinds get one wire per kind, and each goes on its own', () => {
    let wf = addBlock(defaultWorkflow(), 'bim').workflow;
    wf = connect(wf, 'bim', 'flaechengewerke');
    const two = wf.connections.filter((c) => c.from === 'bim');
    expect(two.map((c) => c.fromPort)).toEqual(['rooms', 'list']);
    expect(connectionProblem(wf, 'bim', 'flaechengewerke')).toBe(
      'Diese Verbindung besteht bereits.',
    );
    const withoutList = disconnect(wf, 'bim', 'flaechengewerke', 'list');
    expect(withoutList.connections.filter((c) => c.from === 'bim').map((c) => c.fromPort)).toEqual([
      'rooms',
    ]);
    expect(connectionProblem(withoutList, 'bim', 'flaechengewerke')).toBeNull();
    expect(connectionProblem(withoutList, 'bim', 'flaechengewerke', 'rooms')).toBe(
      'Diese Verbindung besteht bereits.',
    );
    expect(connectionProblem(withoutList, 'bim', 'lv', 'rooms')).toContain(
      'nimmt Räume nicht entgegen',
    );
  });

  it('a wire carries only its own kind', async () => {
    let wf = addBlock(defaultWorkflow(), 'bim').workflow;
    wf = connect(wf, 'bim', 'flaechengewerke', 'rooms');
    let visited: unknown[] = ['nicht gelaufen'];
    await runWorkflow(wf, {
      raumliste: () => ({ rooms: ['r'] }),
      bim: () => ({ rooms: ['b'], list: ['türen'] }),
      flaechengewerke: ({ inputs }) => {
        visited = valuesOf(inputs, 'list');
        return { positions: [valuesOf<string>(inputs, 'rooms').join('+')] };
      },
      lv: () => ({ lv: ['lv'] }),
    });
    expect(visited).toEqual([]);
  });
});

describe('files as connectable ports', () => {
  it('the BIM block hands its model on; an IFC block takes it on its file port, or holds its own', async () => {
    const bim = blockById('bim');
    const table = blockById('ifc-tabelle');
    expect(bim && outputKinds(bim)).toContain('model');
    expect(table && inputKinds(table)).toContain('model');
    // The file port is no wire input: unwired, the block reads the model it holds and is not „ohne Quelle".
    expect(table?.inputs).toEqual([]);

    let wf: Workflow = { id: 'w', name: 'w', blocks: [], connections: [] };
    wf = addBlock(wf, 'bim').workflow;
    wf = addBlock(wf, 'ifc-tabelle').workflow;
    expect(workflowIssues(wf).filter((i) => i.blockId === 'ifc-tabelle')).toEqual([]);
    wf = connect(wf, 'bim', 'ifc-tabelle');
    expect(wf.connections).toEqual([
      { from: 'bim', to: 'ifc-tabelle', fromPort: 'model', toPort: 'model' },
    ]);
    let reached: unknown[] = [];
    await runWorkflow(wf, {
      bim: () => ({ rooms: ['r'], model: ['modell.ifc'] }),
      'ifc-tabelle': ({ inputs }) => {
        reached = valuesOf(inputs, 'model');
        return { list: ['tabelle'] };
      },
    });
    expect(reached).toEqual(['modell.ifc']);
  });
});

describe('reading connections an older file wrote', () => {
  const blocks = [
    { id: 'bim', definition: 'bim', config: {} },
    { id: 'flaechengewerke', definition: 'flaechengewerke', config: {} },
    { id: 'excel', definition: 'excel-tabelle', config: {} },
    { id: 'hinweise', definition: 'hinweistabelle', config: {} },
  ];

  it('a connection without ports becomes one wire per kind both share today', () => {
    expect(readConnections(blocks, [{ from: 'bim', to: 'flaechengewerke' }])).toEqual([
      { from: 'bim', to: 'flaechengewerke', fromPort: 'rooms', toPort: 'rooms' },
      { from: 'bim', to: 'flaechengewerke', fromPort: 'list', toPort: 'list' },
    ]);
  });

  it('one with ports stays as written', () => {
    const c = { from: 'bim', to: 'flaechengewerke', fromPort: 'rooms', toPort: 'rooms' };
    expect(readConnections(blocks, [c, c])).toEqual([c]);
  });

  it('one that fits no more is kept and reported, never dropped', () => {
    // A spreadsheet wired into the Hinweistabelle travelled as `list`; the table now takes `notes`.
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
      ? { id, name: 'Preise nehmen', description: '', maturity: 'experimental' as const, available: true, icon: 'list', inputs: ['prices' as const], outputs: [] }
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
