import { describe, expect, it } from 'vitest';
import { NEW_BLOCKS } from './blocks.js';
import { BLOCK_PHASES, BLOCKS, blockById, blocksByPhase, type PortKind } from './catalogue.js';
import { PORT_FORMAT_LABEL, PORT_FORMATS, portFormat, portFormatLabel } from './ports.js';
import { addBlock, connect, connectionProblem, emptyWorkflow } from './workflow.js';

/** The v16 module list, planned in 0024, runnable since decision 0040. */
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
  'weitere-formate',
  'vergabeterminplan',
  'lv-morph',
  'lv-qualitaet',
];

/** Blocks with code behind them since decision 0029, by phase. */
const WORKING_0029: Record<string, string> = {
  'kostenberechnung-lesen': 'grundlagen',
  herstellertexte: 'produkte',
  neutralisieren: 'produkte',
  'leitfabrikat-liste': 'produkte',
  'lv-vergleich': 'vorlagen',
  'uebernehmen-bewerten': 'vorlagen',
  schaetzpreise: 'mengen',
  kostenabgleich: 'mengen',
  'ava-rueckimport': 'export',
  preisspiegel: 'vergabe', // since 0058 D5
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
      expect(block?.available, id).toBe(true);
      expect(BLOCK_PHASES).toContain(block?.phase);
      expect(block?.description.length, id).toBeGreaterThan(10);
    }
    // „Textbausteine" is the existing Vorbemerkungen block.
    expect(blockById('textbausteine')).toBeUndefined();
  });

  it('runs the module blocks of 0029, each in its phase', () => {
    for (const [id, phase] of Object.entries(WORKING_0029)) {
      expect(blockById(id)?.available, id).toBe(true);
      expect(blockById(id)?.phase, id).toBe(phase);
    }
    expect(blockById('produktcheck')?.available).toBe(true);
    // Neutralisieren is text in, text out; the Leitfabrikat list is optional.
    expect(blockById('neutralisieren')?.inputs).toEqual(['text', 'products']);
    expect(blockById('neutralisieren')?.outputs).toEqual(['text']);
  });

  it('wires the Produkte, Kosten and Lese-LV chains through connectionProblem', () => {
    const chains: [string, string][] = [
      ['herstellertexte', 'neutralisieren'],
      ['leitfabrikat-liste', 'neutralisieren'],
      ['leitfabrikat-liste', 'produktcheck'],
      ['lv', 'produktcheck'],
      ['kostenberechnung-lesen', 'kostenabgleich'],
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
    expect(blockById('qualitaetspruefung')?.available).toBe(false);
    expect(blockById('qualitaetspruefung')?.replacedBy).toBe('lv-qualitaet');
    expect(blockById('lvmorph')?.available).toBe(false);
    expect(blockById('lvmorph')?.replacedBy).toBe('wandler');
    for (const b of BLOCKS) {
      if (b.replacedBy) expect(blockById(b.replacedBy)?.available, b.id).toBe(true);
    }
  });

  it('gives every new block a phase; IFC readers hold their model as a file', () => {
    for (const block of NEW_BLOCKS) expect(block.phase, block.id).toBeDefined();
    for (const id of ['bim-pruefung', 'informationsauswertung', 'modellvergleich', 'ifc-tabelle']) {
      expect(blockById(id)?.inputs).toEqual([]);
      expect(blockById(id)?.files?.inputs.some((f) => f.format === 'ifc')).toBe(true);
    }
  });

  it('connects the ITO list to „Listen → LV" through connectionProblem', () => {
    let wf = addBlock(emptyWorkflow('t'), 'informationsauswertung').workflow;
    wf = addBlock(wf, 'list2lv').workflow;
    expect(connectionProblem(wf, 'informationsauswertung', 'list2lv')).toBeNull();
    wf = connect(wf, 'informationsauswertung', 'list2lv');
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
    const kinds: PortKind[] = ['rooms', 'list', 'positions', 'lv', 'text', 'findings'];
    expect(kinds.map(portFormat)).toEqual(['liste', 'liste', 'gaeb', 'gaeb', 'dokument', 'liste']);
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
  it('is one available block that takes and gives a list, and replaces „LV umformatieren"', () => {
    const w = blockById('wandler');
    expect(w?.available).toBe(true);
    expect(w?.inputs).toEqual(['list']);
    expect(w?.outputs).toEqual(['list']);
    const old = blockById('lvmorph');
    expect(old?.name).toBe('LV umformatieren');
    expect(old?.description).toContain('Wandler');
    let wf = addBlock(emptyWorkflow('t'), 'excel-tabelle').workflow;
    wf = addBlock(wf, 'wandler').workflow;
    wf = addBlock(wf, 'tabelle-gaeb').workflow;
    expect(connectionProblem(wf, 'excel-tabelle', 'wandler')).toBeNull();
    wf = connect(wf, 'excel-tabelle', 'wandler');
    expect(connectionProblem(wf, 'wandler', 'tabelle-gaeb')).toBeNull();
  });
});
