import { describe, expect, it } from 'vitest';
import { BLOCKS, blockById, searchBlocks } from './catalogue.js';
import {
  addBlock,
  connect,
  connectionKinds,
  connectionProblem,
  defaultWorkflow,
  disconnect,
  emptyWorkflow,
  executionOrder,
  graphColumns,
  instanceLabel,
  isRunnable,
  nextInstanceId,
  removeBlock,
  workflowIssues,
  type Workflow,
} from './workflow.js';

describe('catalogue', () => {
  it('describes every block with what it takes and gives', () => {
    for (const block of BLOCKS) {
      expect(block.name).not.toBe('');
      expect(block.description).not.toBe('');
      expect(Array.isArray(block.inputs)).toBe(true);
      expect(Array.isArray(block.outputs)).toBe(true);
    }
  });

  it('marks exactly the blocks that have working code as available', () => {
    const available = BLOCKS.filter((block) => block.available)
      .map((block) => block.id)
      .sort();
    expect(available).toEqual([
      'assign-quantities',
      'aufmassvorlage',
      'ausgang',
      'austausch-schreiben',
      'ava-austausch',
      'ava-rueckimport',
      'baustelleneinrichtung',
      'bauteilvorgaben',
      'bericht-schreiben',
      'bim',
      'bim-pruefung',
      'eigene-regeln',
      'einarbeiten',
      'einbauten',
      'excel-tabelle',
      'flaechengewerke',
      'gaeb-tabelle',
      'geruest',
      'grundlagenregister',
      'herstellertexte',
      'hinweistabelle',
      'ifc-ansicht',
      'ifc-tabelle',
      'informationsauswertung',
      'kostenabgleich',
      'kostenberechnung-lesen',
      'kostengruppen-din276',
      'leistungsfaecher',
      'leitfabrikat-liste',
      'list2lv',
      'lv',
      'lv-morph',
      'lv-qualitaet',
      'lv-vergleich',
      'mengen-aus-pdf',
      'mengencheck',
      'mengenfaecher',
      'modell-lesen',
      'modellvergleich',
      'neutralisieren',
      'normverweise',
      'pdf-kommentare',
      'pdf-schreiben',
      'plan-ansicht-pdf',
      'positionen-aus-datei',
      'preisdatenbank-uebernehmen',
      'preise-lesen',
      'preisspiegel',
      'produktcheck',
      'projektbeschreibung',
      'raumliste',
      'schaetzpreise',
      'stundenlohn',
      'tabelle-gaeb',
      'termine-lesen',
      'tuerliste',
      'uebernehmen-bewerten',
      'vergabeterminplan',
      'vorbemerkungen',
      'vorlagenbibliothek',
      'wandler',
      'weitere-formate',
    ]);
  });

  it('searches name, description and contents', () => {
    expect(searchBlocks('fliesen').map((b) => b.id)).toEqual([]);
    // Matches the contents of one block …
    expect(searchBlocks('abzugsregeln').map((b) => b.id)).toEqual(['flaechengewerke']);
    // … and the description of another.
    expect(searchBlocks('abzugswerte').map((b) => b.id)).toEqual(['eigene-regeln']);
    expect(searchBlocks('räume').map((b) => b.id)).toContain('bim');
    // The first three in catalogue order; the 0024 checks follow them.
    expect(
      searchBlocks('', 'BEF')
        .map((b) => b.id)
        .slice(0, 3),
    ).toEqual(['mengencheck', 'qualitaetspruefung', 'produktcheck']);
  });
});

describe('composing a workflow', () => {
  it('starts from the chain that works today', () => {
    const workflow = defaultWorkflow();
    expect(workflow.blocks.map((b) => b.id)).toEqual(['raumliste', 'flaechengewerke', 'lv']);
    expect(isRunnable(workflow)).toBe(true);
  });

  it('names a second instance of the same block', () => {
    const first = addBlock(emptyWorkflow('x'), 'raumliste');
    const second = addBlock(first.workflow, 'raumliste');
    expect(second.instance.id).toBe('raumliste-2');
    expect(nextInstanceId(second.workflow, 'raumliste')).toBe('raumliste-3');
  });

  it('takes the connections with it when a block is removed', () => {
    const workflow = removeBlock(defaultWorkflow(), 'flaechengewerke');
    expect(workflow.blocks.map((b) => b.id)).toEqual(['raumliste', 'lv']);
    expect(workflow.connections).toEqual([]);
  });

  it('falls back to the catalogue name, and prefers a given label', () => {
    const workflow = defaultWorkflow();
    expect(instanceLabel(workflow.blocks[0]!)).toBe('Raumliste');
    expect(instanceLabel({ ...workflow.blocks[0]!, label: 'Raumbuch EG' })).toBe('Raumbuch EG');
  });
});

describe('what may connect to what', () => {
  const workflow = addBlock(defaultWorkflow(), 'produktcheck').workflow;

  it('allows a connection when an output meets an input', () => {
    expect(connectionProblem(workflow, 'flaechengewerke', 'produktcheck')).toBeNull();
  });

  it('explains a mismatch instead of just refusing', () => {
    const problem = connectionProblem(workflow, 'raumliste', 'lv');
    expect(problem).toContain('liefert Räume');
    expect(problem).toContain('erwartet Positionen, Text');
  });

  it('says so when a block gives nothing or takes nothing', () => {
    const withNotes = addBlock(workflow, 'vorbemerkungen').workflow;
    expect(connectionProblem(withNotes, 'lv', 'vorbemerkungen')).toContain('nimmt nichts entgegen');
    const withRules = addBlock(workflow, 'eigene-regeln').workflow;
    expect(connectionProblem(withRules, 'eigene-regeln', 'lv')).toContain('gibt nichts weiter');
  });

  it('refuses a block connected to itself', () => {
    expect(connectionProblem(workflow, 'lv', 'lv')).toContain('mit sich selbst');
  });

  it('refuses a duplicate', () => {
    expect(connectionProblem(workflow, 'raumliste', 'flaechengewerke')).toContain(
      'besteht bereits',
    );
  });

  it('refuses a cycle, because a workflow runs one way', () => {
    // Two LV-Morph instances: lv in, lv out, so both directions type-check and
    // the cycle rule is what has to catch it.
    const first = addBlock(workflow, 'lvmorph');
    const second = addBlock(first.workflow, 'lvmorph');
    const connected = connect(second.workflow, 'lvmorph', 'lvmorph-2');
    expect(connectionProblem(connected, 'lvmorph-2', 'lvmorph')).toContain('Kreis');
  });

  it('ignores a connect() that would be invalid', () => {
    const unchanged = connect(workflow, 'raumliste', 'lv');
    expect(unchanged.connections).toEqual(workflow.connections);
  });

  it('names what a connection carries', () => {
    expect(
      connectionKinds(workflow, {
        from: 'flaechengewerke',
        to: 'lv',
        fromPort: 'positions',
        toPort: 'positions',
      }),
    ).toEqual(['positions']);
  });

  it('disconnects without touching the blocks', () => {
    const cut = disconnect(defaultWorkflow(), 'raumliste', 'flaechengewerke');
    expect(cut.connections).toEqual([
      { from: 'flaechengewerke', to: 'lv', fromPort: 'positions', toPort: 'positions' },
    ]);
    expect(cut.blocks).toHaveLength(3);
  });
});

describe('graph shape', () => {
  it('orders blocks from source to result', () => {
    const order = executionOrder(defaultWorkflow());
    expect(order?.map((b) => b.id)).toEqual(['raumliste', 'flaechengewerke', 'lv']);
  });

  it('puts each block in a column behind its feeders', () => {
    const columns = graphColumns(defaultWorkflow());
    expect(columns.get('raumliste')).toBe(0);
    expect(columns.get('flaechengewerke')).toBe(1);
    expect(columns.get('lv')).toBe(2);
  });

  it('keeps a second source in the first column', () => {
    const { workflow } = addBlock(defaultWorkflow(), 'bim');
    const connected = connect(workflow, 'bim', 'flaechengewerke');
    const columns = graphColumns(connected);
    expect(columns.get('bim')).toBe(0);
    expect(columns.get('flaechengewerke')).toBe(1);
  });

  it('reports a cycle rather than looping forever', () => {
    const broken: Workflow = {
      ...defaultWorkflow(),
      connections: [
        { from: 'raumliste', to: 'flaechengewerke', fromPort: 'rooms', toPort: 'rooms' },
        { from: 'flaechengewerke', to: 'lv', fromPort: 'positions', toPort: 'positions' },
        { from: 'lv', to: 'raumliste', fromPort: 'lv', toPort: 'lv' },
      ],
    };
    expect(executionOrder(broken)).toBeNull();
    expect(workflowIssues(broken).some((i) => i.text.includes('Kreis'))).toBe(true);
  });
});

describe('what stands between a workflow and a result', () => {
  it('blocks on a block that cannot run yet', () => {
    // The Qualitätsprüfung is still planned (the Produktcheck runs since 0029).
    const { workflow } = addBlock(defaultWorkflow(), 'qualitaetspruefung');
    const connected = connect(workflow, 'lv', 'qualitaetspruefung');
    const issues = workflowIssues(connected);
    expect(issues.some((i) => i.level === 'blocker' && i.text.includes('Qualitätsprüfung'))).toBe(
      true,
    );
    expect(isRunnable(connected)).toBe(false);
  });

  it('only hints when a block is merely unconnected', () => {
    const { workflow } = addBlock(defaultWorkflow(), 'bim');
    const issues = workflowIssues(workflow);
    // BIM is a source: it needs nothing, so it raises nothing.
    expect(issues).toEqual([]);

    const orphan = removeBlock(defaultWorkflow(), 'raumliste');
    const hint = workflowIssues(orphan).find((i) => i.blockId === 'flaechengewerke');
    expect(hint?.level).toBe('hinweis');
    expect(hint?.text).toContain('keine Quelle');
    // A missing connection does not stop the rest from running.
    expect(isRunnable(orphan)).toBe(true);
  });

  it('flags a block the catalogue does not know', () => {
    const workflow = {
      ...emptyWorkflow('x'),
      blocks: [{ id: 'ghost', definition: 'ghost', config: {} }],
    };
    expect(workflowIssues(workflow)[0]?.text).toContain('Unbekannter Baustein');
    expect(blockById('ghost')).toBeUndefined();
  });
});
