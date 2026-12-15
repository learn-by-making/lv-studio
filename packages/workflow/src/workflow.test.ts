import { describe, expect, it } from 'vitest';
import { isBuilt } from './block-status.js';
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
    const available = BLOCKS.filter((block) => isBuilt(block))
      .map((block) => block.id)
      .sort();
    expect(available).toEqual([
      'assign-quantities',
      'aufmassvorlage',
      'ausgang',
      'ava-austausch',
      'ava-rueckimport',
      'baustelleneinrichtung',
      'bauteilvorgaben',
      'bericht-schreiben',
      'bezugspositionen',
      'bim-pruefung',
      'eigene-regeln',
      'einarbeiten',
      'eingang',
      'flaechengewerke',
      'gaeb-tabelle',
      'geruest',
      'grundlagenregister',
      'herstellertexte-neutralisieren',
      'hinweistabelle',
      'ifc-ansicht',
      'kostenabgleich',
      'kostengruppen-din276',
      // 'leistungsfaecher' is planned since B5.24: postponed, it does not run.
      'list2lv',
      'liste',
      'lv',
      'lv-aus-pdf',
      'lv-ausgeben',
      'lv-morph',
      'lv-qualitaet',
      'lv-vergleich',
      'mengen-aus-pdf',
      'mengencheck',
      'mengenfaecher',
      'modell-lesen',
      'modell-liste',
      'modellvergleich',
      'normverweise',
      'pdf-kommentare',
      'plan-ansicht-pdf',
      'positionen-aus-datei',
      'preisdatenbank-uebernehmen',
      'preise-lesen',
      'preisspiegel',
      'produktcheck',
      'projektbeschreibung',
      'schaetzpreise',
      'stundenlohn',
      'termine-lesen',
      'uebernehmen-bewerten',
      'vergabeterminplan',
      'vorbemerkungen',
      'vorlagenbibliothek',
      'wandler',
    ]);
  });

  it('searches name, description and contents', () => {
    expect(searchBlocks('fliesen').map((b) => b.id)).toEqual([]);
    // Matches the contents of one block …
    expect(searchBlocks('abzugsregeln').map((b) => b.id)).toEqual(['flaechengewerke']);
    // The description of „Eigene Regeln“ would match, but it is retired (KA2.7, Eigene Einstellungen): no search finds it.
    expect(searchBlocks('abzugswerte').map((b) => b.id)).toEqual([]);
    // … and the description of another.
    expect(searchBlocks('Kostenberechnung').map((b) => b.id)).toContain('kostenabgleich');
    expect(searchBlocks('räume').map((b) => b.id)).toContain('modell-liste');
    // The first three in catalogue order (NB3.2: the Übersetzer one can insert, by name).
    expect(
      searchBlocks('', 'BEF')
        .map((b) => b.id)
        .slice(0, 3),
    ).toEqual(['ava-rueckimport', 'bezugspositionen', 'einarbeiten']);
  });
});

describe('composing a workflow', () => {
  it('starts from the chain that works today', () => {
    const workflow = defaultWorkflow();
    expect(workflow.blocks.map((b) => b.id)).toEqual(['liste', 'flaechengewerke', 'lv']);
    expect(isRunnable(workflow)).toBe(true);
  });

  it('names a second instance of the same block', () => {
    const first = addBlock(emptyWorkflow('x'), 'liste');
    const second = addBlock(first.workflow, 'liste');
    expect(second.instance.id).toBe('liste-2');
    expect(nextInstanceId(second.workflow, 'liste')).toBe('liste-3');
  });

  it('takes the connections with it when a block is removed', () => {
    const workflow = removeBlock(defaultWorkflow(), 'flaechengewerke');
    expect(workflow.blocks.map((b) => b.id)).toEqual(['liste', 'lv']);
    expect(workflow.connections).toEqual([]);
  });

  it('falls back to the catalogue name, and prefers a given label', () => {
    const workflow = defaultWorkflow();
    expect(instanceLabel(workflow.blocks[0]!)).toBe('Liste');
    expect(instanceLabel({ ...workflow.blocks[0]!, label: 'Raumbuch EG' })).toBe('Raumbuch EG');
  });
});

describe('what may connect to what', () => {
  const workflow = addBlock(defaultWorkflow(), 'produktcheck').workflow;

  it('allows a connection when an output meets an input', () => {
    expect(connectionProblem(workflow, 'flaechengewerke', 'produktcheck')).toBeNull();
  });

  it('explains a mismatch instead of just refusing', () => {
    const problem = connectionProblem(workflow, 'liste', 'lv');
    expect(problem).toContain('liefert Liste');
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
    expect(connectionProblem(workflow, 'liste', 'flaechengewerke')).toContain(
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
    const unchanged = connect(workflow, 'liste', 'lv');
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
    const cut = disconnect(defaultWorkflow(), 'liste', 'flaechengewerke');
    expect(cut.connections).toEqual([
      { from: 'flaechengewerke', to: 'lv', fromPort: 'positions', toPort: 'positions' },
    ]);
    expect(cut.blocks).toHaveLength(3);
  });
});

describe('graph shape', () => {
  it('orders blocks from source to result', () => {
    const order = executionOrder(defaultWorkflow());
    expect(order?.map((b) => b.id)).toEqual(['liste', 'flaechengewerke', 'lv']);
  });

  it('puts each block in a column behind its feeders', () => {
    const columns = graphColumns(defaultWorkflow());
    expect(columns.get('liste')).toBe(0);
    expect(columns.get('flaechengewerke')).toBe(1);
    expect(columns.get('lv')).toBe(2);
  });

  it('keeps a second source in the first column', () => {
    const { workflow } = addBlock(defaultWorkflow(), 'modell-liste');
    const connected = connect(workflow, 'modell-liste', 'flaechengewerke');
    const columns = graphColumns(connected);
    expect(columns.get('modell-liste')).toBe(0);
    expect(columns.get('flaechengewerke')).toBe(1);
  });

  it('reports a cycle rather than looping forever', () => {
    const broken: Workflow = {
      ...defaultWorkflow(),
      connections: [
        { from: 'liste', to: 'flaechengewerke', fromPort: 'list', toPort: 'list' },
        { from: 'flaechengewerke', to: 'lv', fromPort: 'positions', toPort: 'positions' },
        { from: 'lv', to: 'liste', fromPort: 'lv', toPort: 'lv' },
      ],
    };
    expect(executionOrder(broken)).toBeNull();
    expect(workflowIssues(broken).some((i) => i.text.includes('Kreis'))).toBe(true);
  });
});

describe('what stands between a workflow and a result', () => {
  it('blocks on a block that cannot run yet', () => {
    // The Qualitätsprüfung is planned (the Produktcheck runs).
    const { workflow } = addBlock(defaultWorkflow(), 'qualitaetspruefung');
    const connected = connect(workflow, 'lv', 'qualitaetspruefung');
    const issues = workflowIssues(connected);
    expect(issues.some((i) => i.level === 'blocker' && i.text.includes('Qualitätsprüfung'))).toBe(
      true,
    );
    expect(isRunnable(connected)).toBe(false);
  });

  it('only hints when a block is merely unconnected', () => {
    const { workflow } = addBlock(defaultWorkflow(), 'modell-liste');
    const issues = workflowIssues(workflow);
    // „Modell → Liste“ is a source: it needs nothing, so it raises nothing.
    expect(issues).toEqual([]);

    const orphan = removeBlock(defaultWorkflow(), 'liste');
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
