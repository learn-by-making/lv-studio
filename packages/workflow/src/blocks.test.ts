import { describe, expect, it } from 'vitest';
import { blockOffered, isBuilt } from './block-status.js';
import { BLOCK_PHASES, BLOCKS, blockById, blocksByPhase, type PortKind, shippedBlock } from './catalogue.js';
import { PORT_FORMAT_LABEL, PORT_FORMATS, portFormat, portFormatLabel } from './ports.js';
import { addBlock, connect, connectionProblem, emptyWorkflow, readWorkflow, type Workflow } from './workflow.js';
import { runWorkflow } from './run.js';

/** Whether the catalogue block `id` is built; undefined for an unknown id. */
const built = (id: string) => {
  const b = blockById(id);
  return b ? isBuilt(b) : undefined;
};

/** The module blocks under „more module blocks“ in `blocks/index.ts`: each one runs. */
const V16_0040 = [
  'grundlagenregister',
  'plan-ansicht-pdf',
  'ifc-ansicht',
  'vorlagenbibliothek',
  'mengen-aus-pdf',
  'kostengruppen-din276',
  'normverweise',
  'baustelleneinrichtung',
  'geruest',
  'stundenlohn',
  'vergabeterminplan',
  'lv-morph',
  'lv-qualitaet',
];

/** The module blocks under „module blocks“ in `blocks/index.ts`, by phase. */
const WORKING_0029: Record<string, string> = {
  // Herstellertexte importieren and Neutralisieren are one block since KA2.5.
  'herstellertexte-neutralisieren': 'produkte',
  'lv-vergleich': 'vorlagen',
  'uebernehmen-bewerten': 'vorlagen',
  schaetzpreise: 'mengen',
  kostenabgleich: 'mengen',
  'ava-rueckimport': 'export',
  preisspiegel: 'vergabe',
  'pdf-kommentare': 'leselv',
  hinweistabelle: 'leselv',
  einarbeiten: 'leselv',
};

describe('blocks added in 0024', () => {
  it('keeps every id unique across the whole catalogue', () => {
    expect(new Set(BLOCKS.map((b) => b.id)).size).toBe(BLOCKS.length);
  });

  it('runs every v16 module since 0040, with a phase and one line', () => {
    for (const id of V16_0040) {
      const block = blockById(id);
      expect(block, id).toBeDefined();
      expect(built(id), id).toBe(true);
      expect(BLOCK_PHASES).toContain(block?.phase);
      expect(block?.description.length, id).toBeGreaterThan(10);
    }
    // „Textbausteine" is the existing Vorbemerkungen block.
    expect(blockById('textbausteine')).toBeUndefined();
  });

  it('runs the module blocks of 0029, each in its phase', () => {
    for (const [id, phase] of Object.entries(WORKING_0029)) {
      expect(built(id), id).toBe(true);
      expect(blockById(id)?.phase, id).toBe(phase);
    }
    expect(built('produktcheck')).toBe(true);
    // „Kostenberechnung lesen“ and the Leitfabrikat-Liste of 0029 are the one „Liste“ since KA2.
    expect(built('liste')).toBe(true);
    expect(blockById('liste')?.phase).toBe('grundlagen');
    // „Herstellertexte neutralisieren“ holds the texts and takes text in, text out; the
    // Leitfabrikat list (a Liste of Produkte) is optional.
    expect(blockById('herstellertexte-neutralisieren')?.inputs).toEqual(['text', 'list']);
    expect(blockById('herstellertexte-neutralisieren')?.outputs).toEqual(['text']);
    expect(blockById('herstellertexte')).toBeUndefined();
    expect(blockById('neutralisieren')).toBeUndefined();
  });

  it('wires the Produkte, Kosten and Lese-LV chains through connectionProblem', () => {
    const chains: [string, string][] = [
      ['liste', 'herstellertexte-neutralisieren'],
      ['liste', 'produktcheck'],
      ['lv', 'produktcheck'],
      ['liste', 'kostenabgleich'],
      ['lv', 'kostenabgleich'],
      ['lv', 'schaetzpreise'],
      ['lv', 'ava-rueckimport'],
      ['lv', 'lv-vergleich'],
      ['uebernehmen-bewerten', 'lv'],
      ['pdf-kommentare', 'hinweistabelle'],
      ['hinweistabelle', 'einarbeiten'],
    ];
    for (const [from, to] of chains) {
      let wf = addBlock(emptyWorkflow('t'), from).workflow;
      wf = addBlock(wf, to).workflow;
      expect(connectionProblem(wf, from, to), `${from} → ${to}`).toBeNull();
    }
  });

  it('keeps the superseded entries unavailable and names their successor', () => {
    expect(built('qualitaetspruefung')).toBe(false);
    expect(blockById('qualitaetspruefung')?.replacedBy).toBe('lv-qualitaet');
    expect(built('lvmorph')).toBe(false);
    expect(blockById('lvmorph')?.replacedBy).toBe('wandler');
    for (const b of BLOCKS) {
      if (b.replacedBy) expect(built(b.replacedBy), b.id).toBe(true);
    }
  });

  it('gives every new block a phase; IFC readers hold their model as a file', () => {
    // Until NB3.2 (09.12.2026) the BIM checks, the converters and the module blocks stood together in
    // the catalogue (36 of them); since the catalogue is ordered by family, the blocks without a phase
    // are named instead: the blocks older than 0024, the Strukturbausteine and the AI blocks. Every
    // other block has a phase.
    const withoutPhase = BLOCKS.filter((block) => block.phase === undefined).map((block) => block.id);
    expect(withoutPhase.sort()).toEqual(
      [
        'aufmassvorlage', 'ausgang', 'bauteilvorgaben', 'claude-mcp', 'eigene-regeln', 'eingang', 'flaechengewerke', 'ki-lokal', 'ki-winzig',
        'leistungsfaecher', 'list2lv', 'lv', 'lvmorph', 'mengencheck', 'mengenfaecher', 'produktcheck', 'projektbeschreibung',
        'qualitaetspruefung', 'vorbemerkungen',
      ].sort(),
    );
    expect(blockById('assign-quantities')?.phase).toBeDefined();
    for (const id of ['bim-pruefung', 'modell-liste', 'modellvergleich']) {
      expect(blockById(id)?.inputs).toEqual([]);
      expect(blockById(id)?.files?.inputs.some((f) => f.format === 'ifc')).toBe(true);
    }
  });

  it('connects the list of „Modell → Liste“ to „Listen → LV" through connectionProblem', () => {
    let wf = addBlock(emptyWorkflow('t'), 'modell-liste').workflow;
    wf = addBlock(wf, 'list2lv').workflow;
    expect(connectionProblem(wf, 'modell-liste', 'list2lv')).toBeNull();
    wf = connect(wf, 'modell-liste', 'list2lv');
    expect(wf.connections).toHaveLength(1);
  });

  it('groups the catalogue by phase, in phase order', () => {
    const groups = blocksByPhase();
    const phases = groups.map((g) => g.phase).filter((p) => p !== null);
    expect(phases).toEqual(BLOCK_PHASES.filter((p) => phases.includes(p)));
    expect(groups.flatMap((g) => g.blocks)).toHaveLength(BLOCKS.length);
    expect(groups.at(-1)?.phase).toBeNull();
  });
});

describe('portArt', () => {
  it('maps every engine port onto one of the five display kinds', () => {
    const kinds: PortKind[] = ['list', 'positions', 'lv', 'text', 'findings'];
    expect(kinds.map(portFormat)).toEqual(['liste', 'gaeb', 'gaeb', 'dokument', 'liste']);
    expect(portFormatLabel('lv')).toBe('GAEB');
    expect(PORT_FORMATS.map((role) => PORT_FORMAT_LABEL[role])).toEqual([
      'Liste',
      'Dokument',
      'IFC',
      'GAEB',
      'PDF',
    ]);
  });
});

describe('Wandler (0042)', () => {
  it('is a retired block that takes and gives a list (a Werkzeug in the right rail since KA2.8), and replaces „LV umformatieren"', () => {
    const w = blockById('wandler');
    // KA2.8: not offered; a stored chain keeps it and it still runs.
    expect(built('wandler')).toBe(true);
    expect(w?.status).toBe('retired');
    expect(w?.retiredReason).toContain('Werkzeug in der rechten Leiste');
    expect(blockOffered(w as NonNullable<typeof w>)).toBe(false);
    expect(w?.inputs).toEqual(['list']);
    expect(w?.outputs).toEqual(['list']);
    const old = blockById('lvmorph');
    expect(old?.name).toBe('LV umformatieren');
    expect(old?.description).toContain('Wandler');
    let wf = addBlock(emptyWorkflow('t'), 'liste').workflow;
    wf = addBlock(wf, 'wandler').workflow;
    wf = addBlock(wf, 'lv-ausgeben').workflow;
    expect(connectionProblem(wf, 'liste', 'wandler')).toBeNull();
    wf = connect(wf, 'liste', 'wandler');
    // Decision 8 (KA2.4): „LV ausgeben“ takes an LV only; Tabelle → GAEB is the Wandler's own.
    expect(connectionProblem(wf, 'wandler', 'lv-ausgeben')).not.toBeNull();
  });
});

describe('the planned block „Positionsfächer“ went into „Listen → Positionen“ (KA6)', () => {
  it('is no block of the catalogue any more, and the Positionsfächer is in „Listen → Positionen“', () => {
    expect(shippedBlock('positionsfaecher')).toBeUndefined();
    expect(BLOCKS.some((b) => b.code === 'PFA')).toBe(false);
    expect(blockById('list2lv')).toMatchObject({ name: 'Listen → Positionen', inputs: ['list'], outputs: ['positions'] });
  });

  it('a project of 0.2.0 that placed it still opens and runs: the block is named as unknown, the rest runs', async () => {
    const stored = {
      ...emptyWorkflow('t'),
      blocks: [
        { id: 'liste', definition: 'liste', config: { listType: 'tueren' } },
        { id: 'positionsfaecher', definition: 'positionsfaecher', config: {} },
      ],
      connections: [{ from: 'liste', to: 'positionsfaecher', kind: 'list' }],
    } as unknown as Workflow;
    const wf = readWorkflow(stored);
    expect(wf.blocks.map((b) => b.definition)).toEqual(['liste', 'positionsfaecher']);
    const report = await runWorkflow(wf, { liste: () => ({ list: ['Türen'] }) });
    expect(report.ran).toEqual(['liste']);
    expect(report.skipped.map((s) => s.id)).toEqual(['positionsfaecher']);
  });
});
