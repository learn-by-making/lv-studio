import { describe, expect, it } from 'vitest';
import { blockOffered, isBuilt } from './block-status.js';
import { BLOCK_PHASES, BLOCKS, blockById, blocksByPhase, type PortKind } from './catalogue.js';
import { PORT_FORMAT_LABEL, PORT_FORMATS, portFormat, portFormatLabel } from './ports.js';
import { addBlock, connect, connectionProblem, emptyWorkflow } from './workflow.js';
import { blockCode, classificationOf } from './families.js';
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
    // The BIM checks, the converters and the module blocks stand in the catalogue from „bim-pruefung“ to „ava-austausch“.
    const ids = BLOCKS.map((block) => block.id);
    const added = BLOCKS.slice(ids.indexOf('bim-pruefung'), ids.indexOf('ava-austausch') + 1);
    // 45 until 08.12.2026, when „Mengen zuordnen“ moved to the LV beside the LVZ (it has a phase too);
    // 45 again with „LV aus PDF lesen“ (KA4) beside „LV lesen“; 42 since KA2, when „Excel → Tabelle“,
    // „Kostenberechnung lesen“ and the Leitfabrikat-Liste became the one „Liste“ at the catalogue's head;
    // 40 since KA2.3, when the Informationsauswertung and „IFC → Tabelle“ became „Modell → Liste“ there;
    // 37 since KA2.4, when GAEB, PDF, Tabelle and Austausch schreiben became the one „LV ausgeben“;
    // 36 since KA2.5, when Herstellertexte importieren and Neutralisieren became one block.
    expect(added).toHaveLength(36);
    expect(blockById('assign-quantities')?.phase).toBeDefined();
    for (const block of added) expect(block.phase, block.id).toBeDefined();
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

describe('the planned block „Positionsfächer“ (KA1, 08.12.2026)', () => {
  it('is in the POS family, an Übersetzer from Liste to Positionen, planned and saying so', () => {
    const def = blockById('positionsfaecher');
    expect(def).toMatchObject({ name: 'Positionsfächer', status: 'planned', inputs: ['list'], outputs: ['positions'] });
    expect(classificationOf('positionsfaecher')).toEqual({ family: 'POS', role: 'uebersetzer' });
    expect(blockCode('positionsfaecher')).toBe('PFA');
    expect(isBuilt(def as NonNullable<typeof def>)).toBe(false);
    const help = BLOCKS.find((b) => b.id === 'positionsfaecher')?.help;
    expect(help?.long).toContain('noch nicht gebaut');
    expect(help?.long).toMatch(/Spalte für Spalte/);
    expect(help?.long).toMatch(/Zulage/);
    expect(help?.long).toMatch(/Positionsvorlage/);
  });

  it('can be planned and connected: a Liste in, its positions on to the LV', () => {
    let wf = addBlock(emptyWorkflow('t'), 'liste').workflow;
    wf = addBlock(wf, 'positionsfaecher').workflow;
    wf = addBlock(wf, 'lv').workflow;
    expect(connectionProblem(wf, 'liste', 'positionsfaecher')).toBeNull();
    wf = connect(wf, 'liste', 'positionsfaecher');
    expect(connectionProblem(wf, 'positionsfaecher', 'lv')).toBeNull();
    wf = connect(wf, 'positionsfaecher', 'lv');
    expect(wf.connections).toHaveLength(2);
  });

  it('never pretends to run: the run reports it with its reason and goes on', async () => {
    let wf = addBlock(emptyWorkflow('t'), 'liste').workflow;
    wf = addBlock(wf, 'positionsfaecher').workflow;
    wf = connect(wf, 'liste', 'positionsfaecher');
    const report = await runWorkflow(wf, { liste: () => ({ list: ['Türen'] }), positionsfaecher: () => ({ positions: ['erfunden'] }) });
    expect(report.ran).toEqual(['liste']);
    expect(report.skipped.map((s) => s.id)).toEqual(['positionsfaecher']);
    expect(report.outputs.get('positionsfaecher')).toBeUndefined();
  });
});
