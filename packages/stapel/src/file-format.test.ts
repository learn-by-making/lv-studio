import { describe, expect, it } from 'vitest';
import { exampleStack } from './example.js';
import { BETA_02_FORMAT_REFUSAL, MIGRATIONS, migrate, OLDER_FORMAT_REFUSAL, parse, STANDS_FORMAT_REFUSAL, serialize, StackFormatError } from './file.js';
import { contentNamesToEnglish, stackNamesToEnglish, stackNamesToGerman } from './format-names.js';
import { createStack } from './stack.js';
import { STACK_FORMAT } from './types.js';

/**
 * The format step `lvprojekt/2 → /3`: the field names in English, every stored
 * string value as it was. The fixture is written out by hand, the way a file of `/2` looks.
 */

const T = '2026-10-20T09:00:00.000Z';
const WORKFLOW = { id: 'maler/mengen', name: 'Mengen & Preise', blocks: [], connections: [] };

/** A Spur's content as gbn/17 stored it: German field names, also inside the working state. */
const CONTENT_17 = {
  schemaVersion: 'gbn/17',
  name: 'Lindenhof',
  info: { gewerk: 'Maler', art: 'Info-Schlüssel des Planers' },
  positions: [{ key: 'p1', art: 'bedarf', mitGp: false, wahlGruppe: null }],
  verlauf: { zurueck: [], vor: [] },
  arbeitsstand: { abrechnung: { aufmasse: [] }, quellwerte: { datei: 'raeume.csv', vorher: [], offen: [] } },
};
const CONTENT_18 = {
  schemaVersion: 'gbn/18',
  name: 'Lindenhof',
  info: { gewerk: 'Maler', art: 'Info-Schlüssel des Planers' },
  positions: [{ key: 'p1', kind: 'bedarf', withTotal: false, alternativeGroup: null }],
  history: { undo: [], redo: [] },
  workState: { billing: { aufmasse: [] }, sourceValues: { file: 'raeume.csv', before: [], open: [] } },
};

const ITEM_2 = {
  id: 'p1',
  art: 'frage',
  thema: 'Wie hoch ist die Brüstung?',
  spur: 'maler/mengen',
  oz: '01.02',
  von: 'a. muster',
  am: T,
  antwort: 'Einen Meter',
  erledigt: true,
  nr: 1,
  quelle: 'notiz:maler/mengen:n1',
};
const ITEM_3 = {
  id: 'p1',
  kind: 'frage',
  topic: 'Wie hoch ist die Brüstung?',
  track: 'maler/mengen',
  oz: '01.02',
  by: 'a. muster',
  at: T,
  answer: 'Einen Meter',
  done: true,
  nr: 1,
  source: 'notiz:maler/mengen:n1',
};

/** Every field `/2` stored, under its German name. */
const FILE_2 = {
  format: 'lvprojekt/2',
  id: 'lindenhof',
  name: 'Bürohaus Lindenhof',
  vorlage: '2d',
  phasen: [{ id: 'lv-erstellung', name: 'LV-Erstellung', reihenfolge: 1 }],
  gewerke: [{ id: 'maler', name: 'Maler', losNr: '02', kostengruppe: '345' }],
  spuren: [
    {
      id: 'grundlagen',
      phase: 'grundlagen',
      gewerk: null,
      name: 'Grundlagen',
      workflow: { ...WORKFLOW, id: 'grundlagen' },
      schritte: [],
      verarbeitet: {},
      notizen: [],
      angelegt: T,
      geaendert: T,
    },
    {
      id: 'maler/mengen',
      phase: 'mengen',
      phaseId: 'lv-erstellung',
      gewerk: 'maler',
      name: 'Mengen & Preise',
      workflow: WORKFLOW,
      inhalt: CONTENT_17,
      schritte: [{ id: 'quellen', label: 'Quellen', zustand: 'erledigt', zahl: '1 von 1' }],
      verarbeitet: { 'grundlagen#raeume': 1 },
      notizen: [{ id: 'n1', text: 'Brüstung?', von: 'a. muster', am: T, herkunft: 'planer', art: 'frage', oz: '01.02' }],
      lastRun: { at: T, nodes: { lv: { state: 'gut' } }, fingerprints: { lv: 'f1' } },
      angelegt: T,
      geaendert: T,
    },
  ],
  zufluesse: [{ von: { spur: 'grundlagen', ausgang: 'raeume' }, nach: { spur: 'maler/mengen' } }],
  ausgaenge: [{ spur: 'grundlagen', name: 'raeume', revision: 1, pruefsumme: 'ab12', anlass: 'Raumliste 14.10.', am: T }],
  offenePunkte: [ITEM_2],
  zwischenstaende: [{ id: 'z1', name: 'Zwischenstand 1', am: T, punkte: [ITEM_2] }],
  werkzeuge: {
    termine: { plan: 1 },
    bimPruefung: { statusbuch: [] },
    ablage: { manifest: null },
    register: { eintraege: [] },
    post: { format: 'lvstudio-post/1' },
    bauablauf: { datei: 'plan.json' },
    preisindex: { gewerke: {} },
  },
  hinweise: [
    { id: 'h1', text: 'Alle', geltung: 'alle', von: 'büro', am: T, herkunft: 'eigene' },
    { id: 'h2', text: 'Ein Workflow', geltung: { spur: 'maler/mengen' }, von: 'büro', am: T, herkunft: 'planer', oz: '01.02' },
    { id: 'h3', text: 'Eine Phase', geltung: { phase: 'texte' }, von: 'modul', am: T, herkunft: 'modul' },
  ],
  module: { flaechen: false },
  modulGedaechtnis: { 'maler/mengen': { flaechen: { blocks: [], connections: [], bruecken: [] } } },
  log: [
    { am: T, wer: 'planer', was: 'Projekt angelegt' },
    { am: T, wer: 'a. muster', was: 'Notiz', spur: 'maler/mengen' },
  ],
  angelegt: T,
  geaendert: T,
};

/** The same file as `/3` names it, written out by hand. */
const FILE_3 = {
  format: 'lvprojekt/3',
  id: 'lindenhof',
  name: 'Bürohaus Lindenhof',
  template: '2d',
  phases: [{ id: 'lv-erstellung', name: 'LV-Erstellung', order: 1 }],
  trades: [{ id: 'maler', name: 'Maler', lot: '02', costGroup: '345' }],
  tracks: [
    {
      id: 'grundlagen',
      phase: 'grundlagen',
      trade: null,
      name: 'Grundlagen',
      workflow: { ...WORKFLOW, id: 'grundlagen' },
      steps: [],
      processed: {},
      notes: [],
      created: T,
      changed: T,
    },
    {
      id: 'maler/mengen',
      phase: 'mengen',
      phaseId: 'lv-erstellung',
      trade: 'maler',
      name: 'Mengen & Preise',
      workflow: WORKFLOW,
      content: CONTENT_17,
      steps: [{ id: 'quellen', label: 'Quellen', state: 'erledigt', count: '1 von 1' }],
      processed: { 'grundlagen#raeume': 1 },
      notes: [{ id: 'n1', text: 'Brüstung?', by: 'a. muster', at: T, origin: 'planer', kind: 'frage', oz: '01.02' }],
      lastRun: { at: T, nodes: { lv: { state: 'gut' } }, fingerprints: { lv: 'f1' } },
      created: T,
      changed: T,
    },
  ],
  inflows: [{ from: { track: 'grundlagen', output: 'raeume' }, to: { track: 'maler/mengen' } }],
  outputs: [{ track: 'grundlagen', name: 'raeume', revision: 1, checksum: 'ab12', occasion: 'Raumliste 14.10.', at: T }],
  openItems: [ITEM_3],
  snapshots: [{ id: 'z1', name: 'Zwischenstand 1', at: T, items: [ITEM_3] }],
  tools: {
    dates: { plan: 1 },
    bimCheck: { statusbuch: [] },
    filing: { manifest: null },
    register: { eintraege: [] },
    mailbox: { format: 'lvstudio-post/1' },
    constructionPlan: { datei: 'plan.json' },
    priceIndex: { gewerke: {} },
  },
  hints: [
    { id: 'h1', text: 'Alle', scope: 'alle', by: 'büro', at: T, origin: 'eigene' },
    { id: 'h2', text: 'Ein Workflow', scope: { track: 'maler/mengen' }, by: 'büro', at: T, origin: 'planer', oz: '01.02' },
    { id: 'h3', text: 'Eine Phase', scope: { phase: 'texte' }, by: 'modul', at: T, origin: 'modul' },
  ],
  modules: { flaechen: false },
  // The module memory has a format of its own (`ModuleMemory`, read by `moduleMemoryNamesToEnglish`).
  moduleMemory: { 'maler/mengen': { flaechen: { blocks: [], connections: [], bruecken: [] } } },
  log: [
    { at: T, who: 'planer', what: 'Projekt angelegt' },
    { at: T, who: 'a. muster', what: 'Notiz', track: 'maler/mengen' },
  ],
  created: T,
  changed: T,
};

describe('lvprojekt/3: the field names in English (format step)', () => {
  it('the migration /2 → /3 renames every field of the file, and nothing inside a workflow, a content or a tool', () => {
    const step = MIGRATIONS.find((m) => m.from === 'lvprojekt/2');
    expect(step?.migrate(structuredClone(FILE_2))).toEqual(FILE_3);
    // migrate() goes on through the table to lvstudio/6, which is older than lvstudio/7: refused (KA2).
    expect(() => migrate(structuredClone(FILE_2))).toThrow(OLDER_FORMAT_REFUSAL);
  });

  it('a file of lvprojekt/1, /2 or /3 is refused with one German sentence, not migrated (KA2)', () => {
    const { phasen: _phases, ...withoutPhases } = FILE_2;
    expect(() => parse(JSON.stringify({ ...withoutPhases, format: 'lvprojekt/1' }))).toThrow(OLDER_FORMAT_REFUSAL);
    expect(() => parse(JSON.stringify(FILE_2))).toThrow(OLDER_FORMAT_REFUSAL);
    expect(() => parse(JSON.stringify(FILE_3))).toThrow(StackFormatError);
    expect(() => parse(JSON.stringify(FILE_3))).toThrow(OLDER_FORMAT_REFUSAL);
  });

  it('a Spur content of gbn/16 or gbn/17 is lifted to gbn/18; an older or a newer one keeps its names', () => {
    expect(contentNamesToEnglish(CONTENT_17)).toEqual(CONTENT_18);
    expect(contentNamesToEnglish({ schemaVersion: 'gbn/16', arbeitsstand: { bau: { aufmasse: [] } } })).toEqual({
      schemaVersion: 'gbn/18',
      workState: { billing: { aufmasse: [] } },
    });
    expect(contentNamesToEnglish(CONTENT_18)).toEqual(CONTENT_18);
    // gbn/15 is migrated in full when it is parsed (`parseProject`); only the Abrechnung name moves here, as before.
    const old = { schemaVersion: 'gbn/15', positions: [{ key: 'p', art: 'normal' }], arbeitsstand: { bau: {} } };
    expect(contentNamesToEnglish(old)).toEqual({ ...old, arbeitsstand: { abrechnung: {} } });
    const newer = { schemaVersion: 'gbn/99', arbeitsstand: { x: 1 } };
    expect(contentNamesToEnglish(newer)).toBe(newer);
  });

  it('refuses a newer format with a German message, under either name', () => {
    expect(() => parse(JSON.stringify({ ...FILE_3, format: 'lvstudio/10' }))).toThrow(StackFormatError);
    expect(() => parse(JSON.stringify({ ...FILE_3, format: 'lvstudio/10' }))).toThrow(/neueren LV-Studio-Version.*bis lvstudio\/9/);
    expect(() => parse(JSON.stringify({ ...FILE_3, format: 'lvprojekt/10' }))).toThrow(/neueren LV-Studio-Version.*bis lvstudio\/9/);
  });

  it('the format is lvstudio/9, the version table still ends at lvstudio/6, and the renaming is idempotent and reversible', () => {
    expect(STACK_FORMAT).toBe('lvstudio/9');
    expect(MIGRATIONS.at(-1)).toMatchObject({ from: 'lvstudio/5', to: 'lvstudio/6' });
    expect(stackNamesToEnglish(FILE_3)).toEqual(FILE_3);
    expect(stackNamesToEnglish(stackNamesToEnglish(FILE_2))).toEqual(stackNamesToEnglish(FILE_2));
    const { format: _f2, ...german } = FILE_2;
    const { format: _f3, ...english } = FILE_3;
    expect(stackNamesToGerman(english)).toEqual(german);
  });

  it('round trip: the demo stack saves as lvstudio/9 and reads back; written as /2 it is refused', () => {
    const s = exampleStack();
    const text = serialize(s);
    expect(JSON.parse(text).format).toBe('lvstudio/9');
    expect(serialize(parse(text))).toBe(text);
    const asOld = { ...stackNamesToGerman(JSON.parse(text)), format: 'lvprojekt/2' };
    expect(JSON.stringify(asOld)).not.toContain('"tracks"');
    expect(() => parse(JSON.stringify(asOld))).toThrow(OLDER_FORMAT_REFUSAL);
  });
});

describe('lvstudio/5 → /6: the LV-Erstellung and the old LV kinds back in their phase, the lock of a phase', () => {
  type Raw = Record<string, unknown>;
  /**
   * Lindenhof as lvstudio/5 wrote it: Maler's LV-Erstellung put into the Vergabe, Grundlagen too, and
   * a Lese-LV of its own (kept beside the LV track by an older file) in the Vergabe.
   */
  const file5 = (): Raw & { tracks: Raw[] } => {
    const raw = JSON.parse(serialize(createStack({ name: 'Lindenhof', template: '2d', trades: ['Bodenbelag', 'Maler'], now: T }))) as Raw & { tracks: Raw[] };
    const lv = raw.tracks.find((t) => t.id === 'maler/lv-erstellung') as Raw;
    const ownProof: Raw = { ...lv, id: 'maler/leselv', phase: 'leselv', name: 'Lese-LV', phaseId: 'vergabe' };
    return {
      ...raw,
      format: 'lvstudio/5',
      tracks: [...raw.tracks.map((t) => (t.id === 'maler/lv-erstellung' || t.id === 'grundlagen' ? { ...t, phaseId: 'vergabe' } : t)), ownProof],
    };
  };

  it('the migration drops the phaseId of an LV-Erstellung and of an old LV kind, nothing else; no workflow comes out locked', () => {
    const before = file5();
    const step = MIGRATIONS.find((m) => m.from === 'lvstudio/5');
    const after = step?.migrate(structuredClone(before)) as Raw & { tracks: Raw[] };
    expect(after.format).toBe('lvstudio/6');
    const { phaseId: _gone, ...lvWithout } = before.tracks.find((t) => t.id === 'maler/lv-erstellung') as Raw;
    expect(after.tracks.find((t) => t.id === 'maler/lv-erstellung')).toEqual(lvWithout);
    const { phaseId: _gone2, ...proofWithout } = before.tracks.find((t) => t.id === 'maler/leselv') as Raw;
    expect(after.tracks.find((t) => t.id === 'maler/leselv')).toEqual(proofWithout);
    expect(after.tracks.find((t) => t.id === 'grundlagen')).toEqual(before.tracks.find((t) => t.id === 'grundlagen'));
    expect(after.tracks.filter((t) => 'phaseLocked' in t)).toEqual([]);
    expect({ ...after, tracks: null }).toEqual({ ...before, format: 'lvstudio/6', tracks: null });
  });

  it('a file of lvstudio/5 or /6 does not open: it is refused with one German sentence (KA2)', () => {
    expect(() => parse(JSON.stringify(file5()))).toThrow(OLDER_FORMAT_REFUSAL);
    expect(() => parse(JSON.stringify({ ...file5(), format: 'lvstudio/6' }))).toThrow(OLDER_FORMAT_REFUSAL);
  });

  it('a file of lvstudio/7 (Beta 0.2) does not open either: one German sentence that says what it is (GL.1, decision 0070)', () => {
    expect(() => parse(JSON.stringify({ ...file5(), format: 'lvstudio/7' }))).toThrow(BETA_02_FORMAT_REFUSAL);
    expect(BETA_02_FORMAT_REFUSAL).toBe(
      'Diese Projektdatei stammt aus LV-Studio Beta 0.2 und lässt sich mit dieser Version nicht öffnen, weil die Gliederung des LV seitdem neu aufgebaut ist (bis zu vier Ebenen, kein eigenes Los).',
    );
  });

  it('a file of lvstudio/8 (before the Stände of the LV, never released) does not open: one German sentence (NE9, decision 0071)', () => {
    expect(() => parse(JSON.stringify({ ...file5(), format: 'lvstudio/8' }))).toThrow(STANDS_FORMAT_REFUSAL);
    expect(STANDS_FORMAT_REFUSAL).toBe(
      'Diese Projektdatei stammt aus einer Vorabfassung von LV-Studio und lässt sich mit dieser Version nicht öffnen, weil ein LV seitdem seine Stände in der Projektdatei führt.',
    );
  });
});

describe('an older file’s Ausgabe gets the AVA station on reading', () => {
  type Raw = Record<string, unknown>;
  const lvTrack = (stack: Raw) => (stack.tracks as Raw[]).find((t) => t.phase === 'lv-erstellung') as Raw;
  const outputNode = (stack: Raw) => ((lvTrack(stack).workflow as Raw).blocks as Raw[]).find((b) => (b.config as Raw).kind === 'output') as Raw;
  const inside = (stack: Raw) => (outputNode(stack).config as Raw).workflow as { blocks: Raw[]; connections: Raw[] };
  const definitions = (stack: Raw) => inside(stack).blocks.map((b) => b.definition);
  /** Take the station out of the Ausgabe; `revision` as the file is to carry it (undefined: a file before 08.11.2026). */
  function withoutStation(stack: Raw, revision: number | undefined): Raw {
    const raw = JSON.parse(JSON.stringify(stack)) as Raw;
    const node = outputNode(raw);
    const w = inside(raw);
    const ava = w.blocks.find((b) => b.definition === 'ava-austausch')?.id;
    w.blocks = w.blocks.filter((b) => b.id !== ava);
    w.connections = w.connections.filter((c) => c.to !== ava && c.from !== ava);
    const config = node.config as Raw;
    if (revision === undefined) delete config.revision;
    else config.revision = revision;
    return raw;
  }
  const fresh = () => JSON.parse(serialize(createStack({ name: 'Lindenhof', template: '2d', trades: ['Bodenbelag'], now: T }))) as Raw;

  it('a new project’s Ausgabe has the station and keeps it through save and open', () => {
    const stack = fresh();
    expect(definitions(stack)).toContain('ava-austausch');
    expect(definitions(parse(JSON.stringify(stack)) as unknown as Raw)).toEqual(definitions(stack));
  });

  it('a file saved before has it after opening, fed from the Eingang, and saves with revision 2', () => {
    const old = withoutStation(fresh(), undefined);
    expect(definitions(old)).not.toContain('ava-austausch');
    const opened = JSON.parse(serialize(parse(JSON.stringify(old)))) as Raw;
    expect(definitions(opened)).toContain('ava-austausch');
    const ava = inside(opened).blocks.find((b) => b.definition === 'ava-austausch')?.id;
    expect(inside(opened).connections.some((c) => c.to === ava && c.fromPort === 'lv')).toBe(true);
    expect((outputNode(opened).config as Raw).revision).toBe(2);
  });

  it('taken out by the planner after that, it stays out', () => {
    const removed = withoutStation(fresh(), 2);
    expect(definitions(parse(JSON.stringify(removed)) as unknown as Raw)).not.toContain('ava-austausch');
  });
});
