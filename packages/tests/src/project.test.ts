import {
  appendLog,
  generateInto,
  logToCsv,
  MIGRATIONS,
  manualPosition,
  migrate,
  ProjectFormatError,
  parseProject,
  projectFileName,
  resetOverride,
  serializeProject,
  setOverride,
  unlockField,
} from '@lv-studio/core';
import {
  DEMO_MAPPING,
  DEMO_PROJECT_NAME,
  defaultPrices,
  defaultRules,
  defaultTemplates,
  demoTableV1,
  generate,
  parseRooms,
} from '@lv-studio/flaechen';
import {
  countConflicts,
  countManualChanges,
  emptyProject,
  gbnNamesToEnglish,
  gbnNamesToGerman,
  isUnlocked,
  netTotal,
  type Project,
  quantityOf,
  SCHEMA_VERSION,
  totalOf,
} from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';

const NOW = '2026-10-06T12:00:00.000Z';

/** The demo project as a file of before the format step wrote it: gbn/17 field names (version set by each test). */
function asGbn17(): Record<string, unknown> {
  return gbnNamesToGerman(JSON.parse(serializeProject(demoProject())) as Record<string, unknown>);
}

function demoProject(): Project {
  const { rooms, warnings } = parseRooms(demoTableV1, DEMO_MAPPING);
  const result = generate({
    rooms,
    rules: defaultRules(),
    prices: defaultPrices(),
    templates: defaultTemplates(),
  });
  const lv = generateInto(result, { moduleKey: 'flaechen' });
  return {
    ...emptyProject(DEMO_PROJECT_NAME),
    module: 'flaechen',
    rooms,
    mapping: DEMO_MAPPING,
    titles: lv.titles,
    positions: lv.positions,
    settings: {
      rules: defaultRules(),
      prices: defaultPrices(),
      templates: defaultTemplates(),
    },
    log: appendLog(
      [],
      'generation',
      `LV erzeugt: ${lv.positions.length} Positionen, ${warnings.length} Warnung(en)`,
      NOW,
    ),
  };
}

describe('project file', () => {
  it('round-trips a full demo project', () => {
    const project = demoProject();
    const reopened = parseProject(serializeProject(project));
    expect(reopened).toEqual(project);
  });

  it('stamps the current schema version', () => {
    expect(demoProject().schemaVersion).toBe(SCHEMA_VERSION);
    expect(serializeProject(demoProject())).toContain('"schemaVersion": "gbn/22"');
  });

  it('opens a gbn/1 project written before file provenance existed', () => {
    // A project from the previous format: no inputs, no outputs, old version.
    const older = asGbn17();
    older.schemaVersion = 'gbn/1';
    delete older.inputs;
    delete older.outputs;

    const migrated = parseProject(JSON.stringify(older));
    // Every step of the chain ran, not just the first one.
    expect(migrated.schemaVersion).toBe(SCHEMA_VERSION);
    // Empty is the truthful answer; nothing is invented for the old file.
    expect(migrated.inputs).toEqual([]);
    expect(migrated.outputs).toEqual([]);
    // And nothing else moved.
    expect(migrated.positions).toHaveLength(12);
    expect(migrated.name).toBe(DEMO_PROJECT_NAME);
  });

  it('lifts flat openings into the building model, without inventing a second room', () => {
    const older = asGbn17();
    older.schemaVersion = 'gbn/2';
    delete older.openings;

    const migrated = parseProject(JSON.stringify(older));
    expect(migrated.openings.length).toBeGreaterThan(0);

    // Every lifted opening knows the room it was written on — and only that
    // one. Where the door leads was never in the room book, so guessing it
    // would produce a relation nobody could check.
    for (const opening of migrated.openings) {
      expect(opening.rooms).toHaveLength(1);
      expect(opening.source).toBe('raumbuch');
      expect(opening.width).toBeNull();
      expect(opening.id).not.toBe('');
    }

    // As many as the rooms carried, and the per-room view is untouched.
    const flat = migrated.rooms.reduce((sum, room) => sum + room.openings.length, 0);
    expect(migrated.openings).toHaveLength(flat);

    // Ids are derived from the room, so migrating twice gives the same ids.
    const again = parseProject(JSON.stringify(older));
    expect(again.openings.map((o) => o.id)).toEqual(migrated.openings.map((o) => o.id));
  });

  it('says what every older breakdown row was about, rather than leaving it to a default', () => {
    const older = asGbn17();
    older.schemaVersion = 'gbn/3';
    const positions = older.positions as Record<string, unknown>[];
    for (const position of positions) {
      position.contributions = (position.contributions as Record<string, unknown>[]).map(
        ({ subjectKind: _drop, ...rest }) => rest,
      );
    }

    const migrated = parseProject(JSON.stringify(older));
    const rows = migrated.positions.flatMap((position) => position.contributions);
    expect(rows.length).toBeGreaterThan(0);
    // Everything written before gbn/4 came from a room. Stated in the file,
    // so a reader does not need this build's defaults to understand it.
    for (const row of rows) expect(row.subjectKind).toBe('raum');
  });

  it('gives a gbn/4 project an empty fixture list rather than inventing one', () => {
    const older = asGbn17();
    older.schemaVersion = 'gbn/4';
    delete older.fixtures;

    const migrated = parseProject(JSON.stringify(older));
    // Floor drains cannot be reconstructed from a room book, so empty is the
    // truthful answer.
    expect(migrated.fixtures).toEqual([]);
    expect(migrated.positions).toHaveLength(12);
  });

  it('keeps openings a gbn/2 file already carries', () => {
    const older = asGbn17();
    older.schemaVersion = 'gbn/2';
    older.openings = [
      {
        id: 'T01',
        kind: 'door',
        width: 0.89,
        height: 2.1,
        area: 1.87,
        rooms: ['1.02', '1.03'],
        source: 'tuerliste',
        type: 'Holztür',
      },
    ];
    const migrated = parseProject(JSON.stringify(older));
    expect(migrated.openings).toHaveLength(1);
    expect(migrated.openings[0]?.rooms).toEqual(['1.02', '1.03']);
  });

  it('keeps provenance that a gbn/1 file unexpectedly carries', () => {
    const older = asGbn17();
    older.schemaVersion = 'gbn/1';
    older.inputs = [
      {
        id: 'i1',
        fileName: 'Raumliste.xlsx',
        kind: 'xlsx',
        importedAt: NOW,
        checksum: 'abc',
        byteLength: 10,
      },
    ];
    const migrated = parseProject(JSON.stringify(older));
    expect(migrated.inputs).toHaveLength(1);
  });

  it('gives a gbn/5 project an empty master-data record, not a guessed one', () => {
    const old = asGbn17();
    old.schemaVersion = 'gbn/5';
    old.name = 'Raumliste_final_v3.xlsx';
    delete old.info;

    const migrated = parseProject(JSON.stringify(old));
    expect(migrated.schemaVersion).toBe(SCHEMA_VERSION);
    // Empty, and deliberately not seeded from the project name: that name
    // usually came from a file, and a file name on a cover sheet under
    // „Bauvorhaben" is exactly the plausible wrong value this app refuses.
    expect(migrated.info).toEqual({});
    expect(migrated.name).toBe('Raumliste_final_v3.xlsx');
  });

  it('opens a gbn/6 project: every position a Grundposition, nothing deleted, no undo history', () => {
    const old = asGbn17();
    old.schemaVersion = 'gbn/6';
    delete old.arbeitsstand;
    delete old.verlauf;
    const positions = old.positions as Record<string, unknown>[];
    for (const p of positions) delete p.art;
    // A position a source update had flagged keeps its flag — it is not a planner's deletion.
    (positions[0] as { flags: Record<string, boolean> }).flags = { isRemoved: true };

    const migrated = parseProject(JSON.stringify(old));
    expect(migrated.schemaVersion).toBe(SCHEMA_VERSION);
    expect(migrated.positions.every((p) => p.kind === 'normal')).toBe(true);
    expect(migrated.positions[0]?.flags.isRemoved).toBe(true);
    expect(migrated.positions[0]?.deleted).toBeUndefined();
    expect(migrated.positions.some((p) => p.ozFixed || p.ozSet)).toBe(false);
    expect(migrated.workState).toEqual({});
    expect(migrated.history).toEqual({ undo: [], redo: [] });
    expect(migrated.positions).toHaveLength(positions.length);
  });

  it('opens a gbn/7 project: a skip note meaning „no quantity" becomes mengeFehlt, once', () => {
    const old = asGbn17();
    old.schemaVersion = 'gbn/7';
    const positions = old.positions as Record<string, unknown>[];
    // A GAEB position without <Qty> (0023) and a template position (0027) …
    positions[0] = {
      ...positions[0],
      skipped: ['Menge fehlt in der GAEB-Datei (nicht gesetzt — keine 0)'],
    };
    positions[1] = {
      ...positions[1],
      skipped: ['Menge offen — aus einer Vorlage übernommen, nicht gesetzt (keine 0)'],
    };
    // … and one whose quantity the planner already typed: not missing any more.
    positions[2] = {
      ...positions[2],
      skipped: ['Menge fehlt in der GAEB-Datei (nicht gesetzt — keine 0)'],
      overrides: {
        quantity: { value: 12, original: 0, date: '2026-10-01T00:00:00Z', reason: 'Aufmaß' },
      },
    };
    const migrated = parseProject(JSON.stringify(old));
    expect(migrated.schemaVersion).toBe(SCHEMA_VERSION);
    expect(migrated.positions[0]?.quantityMissing).toBe(true);
    expect(migrated.positions[1]?.quantityMissing).toBe(true);
    expect(migrated.positions[2]?.quantityMissing).toBeUndefined();
    expect(migrated.positions.slice(3).some((p) => p.quantityMissing)).toBe(false);
    // No price was manual before gbn/8: nothing is reconstructed.
    expect(migrated.positions.some((p) => p.manualPrice || p.priceConflict)).toBe(false);
  });

  it('opens a gbn/8 project unchanged, and keeps a row about a façade (gbn/9)', () => {
    const old = asGbn17();
    old.schemaVersion = 'gbn/8';
    const migrated = parseProject(JSON.stringify(old));
    expect(migrated.schemaVersion).toBe(SCHEMA_VERSION);
    expect(migrated.positions).toEqual(demoProject().positions.map((p) => ({ ...p })));
    // The new kind survives a round trip; an older reader would have refused it.
    const position = migrated.positions[0] as (typeof migrated.positions)[number];
    const row = position.contributions[0];
    if (!row) throw new Error('demo position without a breakdown row');
    const mitFassade = {
      ...migrated,
      positions: [
        { ...position, contributions: [{ ...row, subjectKind: 'bauteil' as const }] },
        ...migrated.positions.slice(1),
      ],
    };
    expect(
      parseProject(serializeProject(mitFassade)).positions[0]?.contributions[0]?.subjectKind,
    ).toBe('bauteil');
  });

  it('opens a gbn/9 project unchanged: every Positionsart in it belongs to the planner (gbn/10)', () => {
    const old = asGbn17() as {
      schemaVersion: string;
      positions: Record<string, unknown>[];
    };
    old.schemaVersion = 'gbn/9';
    old.positions = old.positions.map((p, i) => (i === 0 ? { ...p, art: 'bedarf' } : p));
    const migrated = parseProject(JSON.stringify(old));
    expect(migrated.schemaVersion).toBe(SCHEMA_VERSION);
    expect(migrated.positions[0]?.kind).toBe('bedarf');
    expect(migrated.positions[0]?.kindSource).toBeUndefined();
    expect(migrated.positions.some((p) => p.kindConflict)).toBe(false);
  });

  it('keeps a master-data field it does not know about', () => {
    // The fields belong to the Projektbeschreibung block, not to the file
    // format. A project saved by a later version must not lose entries here
    // just because this build has no screen for them.
    const project = { ...demoProject(), info: { bauvorhaben: 'Haus', zukunft: 'Wert' } };
    expect(parseProject(serializeProject(project)).info).toEqual({
      bauvorhaben: 'Haus',
      zukunft: 'Wert',
    });
  });

  it('keeps a breakdown row’s component, section and properties (gbn/13) through a save', () => {
    const project = demoProject();
    const p0 = project.positions[0];
    const c0 = p0?.contributions[0];
    if (!p0 || !c0) throw new Error('Demo ohne Mengenzeile');
    const zeile = {
      ...c0,
      subjectKind: 'bauteil' as const,
      elementId: '2O2Fr$t4X7Zf8NOew3FLOH',
      section: 'BA2',
      properties: { System: 'Sprinkler', Seite: 'Süd' },
    };
    const mit = { ...project, positions: [{ ...p0, contributions: [zeile] }] };
    const zurueck = parseProject(serializeProject(mit)).positions[0]?.contributions[0];
    expect(zurueck).toMatchObject({
      elementId: '2O2Fr$t4X7Zf8NOew3FLOH',
      section: 'BA2',
      properties: { System: 'Sprinkler', Seite: 'Süd' },
    });
  });

  it('opens a gbn/12 project unchanged: no row had a component before gbn/13', () => {
    const old = asGbn17();
    old.schemaVersion = 'gbn/12';
    const migrated = parseProject(JSON.stringify(old));
    expect(migrated.schemaVersion).toBe(SCHEMA_VERSION);
    expect(migrated.positions).toEqual(demoProject().positions);
    expect(migrated.positions.flatMap((p) => p.contributions).some((c) => c.elementId)).toBe(
      false,
    );
  });

  it('migrates gbn/14 → gbn/15: doors keep everything, wall thickness and frame stay absent until a list writes them', () => {
    const old = asGbn17();
    old.schemaVersion = 'gbn/14';
    const migrated = parseProject(JSON.stringify(old));
    expect(migrated.schemaVersion).toBe(SCHEMA_VERSION);
    expect(migrated.openings).toEqual(demoProject().openings);
    expect(migrated.openings.every((o) => o.wallThickness === undefined && o.frame === undefined)).toBe(true);
  });

  it('migrates gbn/13 → gbn/14: wires without ports get one port per kind they share, nothing dropped', () => {
    const old = asGbn17();
    old.schemaVersion = 'gbn/13';
    old.arbeitsstand = {
      workflow: {
        id: 'workflow',
        name: 'alt',
        blocks: [
          { id: 'bim', definition: 'bim', config: {} },
          { id: 'flaechengewerke', definition: 'flaechengewerke', config: {} },
          { id: 'kb', definition: 'kostenberechnung-lesen', config: {} },
          { id: 'abgleich', definition: 'kostenabgleich', config: {} },
          { id: 'excel', definition: 'excel-tabelle', config: {} },
          { id: 'hinweise', definition: 'hinweistabelle', config: {} },
          { id: 'eigen', definition: 'eigen:buero.test@1.0.0', config: {} },
        ],
        connections: [
          { from: 'bim', to: 'flaechengewerke' },
          { from: 'kb', to: 'abgleich' },
          { from: 'excel', to: 'hinweise' },
          { from: 'excel', to: 'eigen' },
        ],
      },
    };
    const migrated = parseProject(JSON.stringify(old));
    expect(migrated.schemaVersion).toBe(SCHEMA_VERSION);
    const wf = migrated.workState.workflow as { connections: unknown[] };
    expect(wf.connections).toEqual([
      { from: 'bim', to: 'flaechengewerke', fromPort: 'rooms', toPort: 'rooms' },
      { from: 'bim', to: 'flaechengewerke', fromPort: 'list', toPort: 'list' },
      // `list` was split: a Kostenberechnung travels as costs now.
      { from: 'kb', to: 'abgleich', fromPort: 'costs', toPort: 'costs' },
      // Fits no more: kept, so the workflow reports it.
      { from: 'excel', to: 'hinweise', fromPort: 'list', toPort: 'notes' },
      // An own block the catalogue does not know yet: left for the app, which has its copy.
      { from: 'excel', to: 'eigen' },
    ]);
  });

  it('gbn/16 reads the own settings under their old name „buero“', () => {
    const alt = asGbn17();
    alt.schemaVersion = 'gbn/15';
    alt.arbeitsstand = { notes: [{ id: 'buero:0', origin: 'buero', title: 'Zufahrt', text: 'über die Nordseite' }] };
    const migrated = parseProject(JSON.stringify(alt));
    expect(migrated.schemaVersion).toBe(SCHEMA_VERSION);
    expect(JSON.stringify(migrated)).not.toContain('"buero"');
    expect(JSON.stringify(migrated)).toContain('"origin":"eigene"');
  });

  it('gbn/17: an old project with `arbeitsstand.bau` opens with `arbeitsstand.abrechnung`, nothing lost (0058 Nr. 4)', () => {
    const alt = asGbn17();
    alt.schemaVersion = 'gbn/16';
    const abrechnung = {
      kg: '345',
      budget: 12000,
      vertrag: { auftragnehmer: 'Musterbau', datum: '2026-11-02', quelle: 'Preisspiegel', positionen: [{ oz: '01.0010', ep: 41.5 }] },
      aufmasse: [{ id: 'a1', name: 'EG' }],
      nachtraege: [],
      rechnungen: [],
    };
    alt.arbeitsstand = { bau: abrechnung, auftrag: { auftragnehmer: 'Musterbau' } };
    const migrated = parseProject(JSON.stringify(alt));
    expect(migrated.schemaVersion).toBe(SCHEMA_VERSION);
    expect(migrated.workState).toEqual({ billing: abrechnung, contract: { auftragnehmer: 'Musterbau' } });
    expect(Object.keys(migrated.workState)).not.toContain('bau');
  });

  it('refuses a file from a newer version instead of guessing', () => {
    const future = serializeProject(demoProject()).replace('"gbn/22"', '"gbn/99"');
    expect(() => parseProject(future)).toThrow(ProjectFormatError);
    expect(() => parseProject(future)).toThrow(/gbn\/99 ist unbekannt/);
  });

  it('refuses a file without a version', () => {
    expect(() => parseProject('{"name":"x"}')).toThrow(/keine Versionsangabe/);
  });

  it('refuses something that is not JSON', () => {
    expect(() => parseProject('not json')).toThrow(/kein gültiges JSON/);
  });

  it('names the invalid field when the content does not fit the schema', () => {
    const broken = serializeProject(demoProject()).replace('"positions": [', '"positions": {"a":[');
    expect(() => parseProject(broken)).toThrow(ProjectFormatError);
  });

  it('builds a file name that survives a file system', () => {
    expect(projectFileName('Bürohaus Lindenhof')).toBe('Bürohaus_Lindenhof.gbn');
    expect(projectFileName('  ')).toBe('Projekt.gbn');
    expect(projectFileName('a/b\\c:d')).toBe('a_b_c_d.gbn');
  });
});

describe('gbn/18: stored field names in English (format step)', () => {
  const AT = '2026-11-08T09:00:00.000Z';
  /** Every field gbn/18 renames, as a gbn/17 file wrote it. User keys (`info`, `merkmale`) read like old names on purpose. */
  const gbn17 = () => ({
    schemaVersion: 'gbn/17',
    name: 'Alt',
    info: { art: 'Neubau', am: 'Montag', arbeitsstand: 'frei' },
    rooms: [{ id: 'R1', bauabschnitt: 'BA1', note: '' }],
    titles: [{ key: '01', name: 'Wände', herkunft: '02', manuell: true }],
    positions: [
      {
        key: 'a',
        art: 'wahl',
        artQuelle: { art: 'bedarf', wahlGruppe: 'B', wahlRolle: 'grund', mitGp: false },
        artKonflikt: { source: 'bedarf', manual: 'wahl' },
        wahlGruppe: 'A',
        wahlRolle: 'alternativ',
        mitGp: true,
        zulageZu: 'b',
        ausfuehrungWie: 'c',
        ozFest: true,
        ozGesetzt: true,
        geloescht: { am: AT, grund: 'doppelt' },
        mengeFehlt: true,
        preisManuell: { value: 1, original: null, date: AT, reason: 'Angebot' },
        preisKonflikt: { source: 2, manual: 1, grund: 'Einheit geändert' },
        contributions: [{ roomId: 'R1', bauabschnitt: 'BA2', merkmale: { art: 'Kanal', bauabschnitt: 'X', am: 'y' } }],
      },
    ],
    settings: {
      flaechen: {
        rules: {
          x: { value: 0.25, source: 'ki', confirmed: false, ki: { pfad: 'ki-lokal', modell: 'qwen', am: AT } },
          y: { value: 1, source: 'planer', confirmed: true, ki: { pfad: 'bleibt' } },
        },
      },
    },
    arbeitsstand: { notes: [], checkRules: { r: { source: 'ki', ki: { pfad: 'claude-mcp', modell: '', am: AT } } } },
    verlauf: {
      zurueck: [
        {
          label: 'Löschen',
          am: AT,
          vorher: {
            titles: [{ key: '01', name: 'W', herkunft: '02' }],
            reihenfolge: ['a'],
            positionen: [{ key: 'a', art: 'bedarf', mitGp: true, geloescht: { am: AT } }],
          },
          nachher: { titles: [], reihenfolge: [], positionen: [] },
        },
      ],
      vor: [
        {
          label: 'x',
          am: AT,
          vorher: { titles: [], reihenfolge: [], positionen: [] },
          nachher: { titles: [], reihenfolge: [], positionen: [{ key: 'z', preisKonflikt: { source: null, manual: 3, grund: 'g' } }] },
        },
      ],
    },
  });
  const gbn18 = {
    schemaVersion: 'gbn/18',
    name: 'Alt',
    info: { art: 'Neubau', am: 'Montag', arbeitsstand: 'frei' },
    rooms: [{ id: 'R1', section: 'BA1', note: '' }],
    titles: [{ key: '01', name: 'Wände', origin: '02', manual: true }],
    positions: [
      {
        key: 'a',
        kind: 'wahl',
        kindSource: { kind: 'bedarf', alternativeGroup: 'B', alternativeRole: 'grund', withTotal: false },
        kindConflict: { source: 'bedarf', manual: 'wahl' },
        alternativeGroup: 'A',
        alternativeRole: 'alternativ',
        withTotal: true,
        addOnTo: 'b',
        executionAs: 'c',
        ozFixed: true,
        ozSet: true,
        deleted: { at: AT, reason: 'doppelt' },
        quantityMissing: true,
        manualPrice: { value: 1, original: null, date: AT, reason: 'Angebot' },
        priceConflict: { source: 2, manual: 1, reason: 'Einheit geändert' },
        contributions: [{ roomId: 'R1', section: 'BA2', properties: { art: 'Kanal', bauabschnitt: 'X', am: 'y' } }],
      },
    ],
    settings: {
      flaechen: {
        rules: {
          x: { value: 0.25, source: 'ki', confirmed: false, ki: { path: 'ki-lokal', model: 'qwen', at: AT } },
          y: { value: 1, source: 'planer', confirmed: true, ki: { pfad: 'bleibt' } },
        },
      },
    },
    workState: { notes: [], checkRules: { r: { source: 'ki', ki: { path: 'claude-mcp', model: '', at: AT } } } },
    history: {
      undo: [
        {
          label: 'Löschen',
          at: AT,
          before: {
            titles: [{ key: '01', name: 'W', origin: '02' }],
            order: ['a'],
            positions: [{ key: 'a', kind: 'bedarf', withTotal: true, deleted: { at: AT } }],
          },
          after: { titles: [], order: [], positions: [] },
        },
      ],
      redo: [
        {
          label: 'x',
          at: AT,
          before: { titles: [], order: [], positions: [] },
          after: { titles: [], order: [], positions: [{ key: 'z', priceConflict: { source: null, manual: 3, reason: 'g' } }] },
        },
      ],
    },
  };

  /** The step gbn/17 → gbn/18 alone; `migrate()` goes on to gbn/19 (Stände), gbn/20, gbn/21 and gbn/22. */
  const to18 = (data: Record<string, unknown>) => MIGRATIONS.find((m) => m.from === 'gbn/17')?.migrate(data);

  it('renames every field of a gbn/17 project and nothing else; values and user keys stay', () => {
    expect(to18(gbn17())).toEqual(gbn18);
    // gbn/19 adds Stand 1 of the room list, gbn/20, gbn/21 and gbn/22 nothing; nothing else changes.
    expect(migrate(gbn17())).toEqual({ ...gbn18, schemaVersion: 'gbn/22', stands: [{ id: 'stand-1', source: { kind: 'raumliste' }, active: true }] });
  });

  it('is idempotent, and leaves a gbn/18 project as it is', () => {
    expect(gbnNamesToEnglish(gbnNamesToEnglish(gbn17()))).toEqual({ ...gbn18, schemaVersion: 'gbn/17' });
    expect(gbnNamesToEnglish(gbn18)).toEqual(gbn18);
    expect(to18(gbn18)).toEqual(gbn18);
    expect(gbnNamesToGerman(gbn18)).toEqual({ ...gbn17(), schemaVersion: 'gbn/18' });
  });

  it('opens a full project of gbn/17 and of gbn/1 as the project it was, under the new names', () => {
    const project = demoProject();
    const p0 = project.positions[0];
    const c0 = p0?.contributions[0];
    if (!p0 || !c0) throw new Error('Demo ohne Mengenzeile');
    const full: Project = {
      ...project,
      rooms: project.rooms.map((r, i) => (i === 0 ? { ...r, section: 'BA1' } : r)),
      titles: project.titles.map((t, i) => (i === 0 ? { ...t, origin: '09', manual: true } : t)),
      positions: [
        {
          ...p0,
          kind: 'wahl',
          kindSource: { kind: 'bedarf', withTotal: true },
          kindConflict: { source: 'bedarf', manual: 'wahl' },
          alternativeGroup: 'A',
          alternativeRole: 'grund',
          addOnTo: 'x',
          executionAs: 'y',
          ozFixed: true,
          ozSet: true,
          deleted: { at: NOW, reason: 'doppelt' },
          quantityMissing: true,
          manualPrice: { value: 1, original: null, date: NOW, reason: 'Angebot' },
          priceConflict: { source: 2, manual: 1, reason: 'Einheit' },
          contributions: [{ ...c0, section: 'BA2', properties: { Seite: 'Süd' } }],
        },
        ...project.positions.slice(1),
      ],
      workState: { notes: [] },
      history: {
        undo: [
          {
            label: 'x',
            at: NOW,
            before: { titles: project.titles, order: [p0.key], positions: [{ ...p0, withTotal: false }] },
            after: { titles: [], order: [], positions: [] },
          },
        ],
        redo: [],
      },
    };
    const old = gbnNamesToGerman(JSON.parse(serializeProject(full)) as Record<string, unknown>);
    expect(JSON.stringify(old)).not.toMatch(/"(workState|history|kindSource|alternativeGroup|deleted|undo|before|properties)"/);
    // Read as gbn/17, the rooms get their Stand 1 (gbn/19); everything else is the project it was.
    expect(parseProject(JSON.stringify({ ...old, schemaVersion: 'gbn/17' }))).toEqual({
      ...full,
      stands: [{ id: 'stand-1', source: { kind: 'raumliste' }, active: true, mapping: DEMO_MAPPING }],
    });
    expect(parseProject(serializeProject(full))).toEqual(full);
    // From the first format on, the whole chain runs and ends under the new names.
    const first = parseProject(JSON.stringify({ ...asGbn17(), schemaVersion: 'gbn/1' }));
    expect(first.schemaVersion).toBe(SCHEMA_VERSION);
    expect(first.positions.every((p) => p.kind === 'normal')).toBe(true);
  });

  it('renames the keys of workState and the fields of its own shapes; block ids and inner shapes stay', () => {
    const change = { key: 'a', oz: '01.0010', title: '01', kurztext: 'Wand', feld: 'quantity', vorher: 1, neu: 2, differenz: 1, art: 'geaendert' };
    const old = {
      schemaVersion: 'gbn/17',
      name: 'Alt',
      arbeitsstand: {
        workflow: { id: 'workflow', name: 'W', blocks: [], connections: [] },
        liste: { table: null, file: 'l.xlsx' },
        faecher: { table: null, file: 'f.xlsx' },
        tueren: { file: 't.xlsx', warnings: [] },
        einbauten: { file: 'e.xlsx', warnings: [] },
        quellwerte: { datei: 'r.xlsx', vorher: { a: { quantity: 1, oz: '01.0010', title: '01' } }, offen: [change] },
        lvOptionen: { mask: { lot: 1 }, autoNummer: true, summenRegel: { bedarfMitGp: false } },
        bausteinDateien: { raumliste: [{ name: 'r.xlsx', rolle: 'quelle', text: 'x' }], 'lv-2': [{ name: 'b.bin', base64: 'AA==' }] },
        hinweise: [{ id: 'h' }],
        gleichwertig: 'oder gleichwertig',
        kostenZuordnung: [{ kg: '345' }],
        preisermittlung: { a: { art: 'schaetzung' } },
        zuordnungen: [{ am: 'x' }],
        modulFakten: { leitfabrikate: 2, produktnamenOffen: 1, vergleiche: 1, kostenabgleich: { zustand: 'offen', zahl: '3 auffällig' }, uebergeordnetJe: { geruest: 2 }, preisspiegelBieter: 3 },
        m3: { produktmatrix: { zeilen: [] } },
        eigeneBausteine: [{ id: 'x', art: 'spalten' }],
        formblaetter: { werte: {}, mappe: { formblaetter: ['f1'], abgehakt: {} } },
        abrechnung: { kg: '345', aufmasse: [{ id: 'a1', name: 'EG' }] },
        auftrag: { auftragnehmer: 'Musterbau', datum: null },
      },
    };
    const migrated = migrate(old) as { workState: Record<string, unknown> };
    expect(migrated.workState).toEqual({
      workflow: { id: 'workflow', name: 'W', blocks: [], connections: [] },
      list: { table: null, file: 'l.xlsx' },
      fans: { table: null, file: 'f.xlsx' },
      doors: { file: 't.xlsx', warnings: [] },
      fixtures: { file: 'e.xlsx', warnings: [] },
      sourceValues: {
        file: 'r.xlsx',
        before: { a: { quantity: 1, oz: '01.0010', title: '01' } },
        open: [{ key: 'a', oz: '01.0010', title: '01', shortText: 'Wand', field: 'quantity', before: 1, next: 2, difference: 1, kind: 'geaendert' }],
      },
      lvOptions: { mask: { lot: 1 }, autoNumber: true, sumRule: { bedarfMitGp: false } },
      blockFiles: { raumliste: [{ name: 'r.xlsx', role: 'quelle', text: 'x' }], 'lv-2': [{ name: 'b.bin', base64: 'AA==' }] },
      hints: [{ id: 'h' }],
      equivalent: 'oder gleichwertig',
      costAssignment: [{ kg: '345' }],
      priceDetermination: { a: { art: 'schaetzung' } },
      assignments: [{ am: 'x' }],
      moduleFacts: { referenceProducts: 2, productNamesOpen: 1, comparisons: 1, costCheck: { state: 'offen', count: '3 auffällig' }, overarchingPer: { geruest: 2 }, bidComparisonBidders: 3 },
      m3: { produktmatrix: { zeilen: [] } },
      ownBlocks: [{ id: 'x', art: 'spalten' }],
      formSheets: { werte: {}, mappe: { formblaetter: ['f1'], abgehakt: {} } },
      billing: { kg: '345', aufmasse: [{ id: 'a1', name: 'EG' }] },
      contract: { auftragnehmer: 'Musterbau', datum: null },
    });
    expect(gbnNamesToEnglish(migrated)).toEqual(migrated);
    const { stands: _stands, ...renamed } = migrated as Record<string, unknown>;
    expect(gbnNamesToGerman({ ...renamed, schemaVersion: 'gbn/17' })).toEqual(old);
  });

  it('refuses gbn/99 instead of guessing', () => {
    expect(() => migrate({ ...gbn18, schemaVersion: 'gbn/99' })).toThrow(/gbn\/99 ist unbekannt/);
  });
});

describe('gbn/19: Stände of the imported inputs, Stand 1 from the data a gbn/18 project has', () => {
  const AT = '2026-11-10T08:30:00.000Z';
  const CHECKSUM = 'a'.repeat(64);
  /** A gbn/18 project as the app wrote it: as parsed, under the gbn/18 version, without `stands`. */
  const asGbn18 = (p: Project): Record<string, unknown> => {
    const { stands: _none, ...raw } = JSON.parse(serializeProject(p)) as Record<string, unknown>;
    return { ...raw, schemaVersion: 'gbn/18' };
  };
  const roomInput = {
    id: 'i-1',
    fileName: 'Raumliste.xlsx',
    kind: 'xlsx',
    importedAt: AT,
    checksum: CHECKSUM,
    byteLength: 4711,
  };

  it('a room list with its input record becomes one active Stand with that record’s facts', () => {
    const project: Project = { ...demoProject(), sourceFile: 'Raumliste.xlsx', inputs: [roomInput] };
    const opened = parseProject(JSON.stringify(asGbn18(project)));
    expect(opened.schemaVersion).toBe(SCHEMA_VERSION);
    expect(opened.stands).toEqual([
      {
        id: 'stand-1',
        source: { kind: 'raumliste' },
        active: true,
        loadedAt: AT,
        fileName: 'Raumliste.xlsx',
        checksum: CHECKSUM,
        size: 4711,
        mapping: DEMO_MAPPING,
      },
    ]);
    // The room list's read table is not in a gbn/18 project, so it is not rebuilt from the rooms.
    expect(opened.stands[0]).not.toHaveProperty('table');
    // The data stays where it was: it is the active Stand's.
    expect(opened.rooms).toEqual(project.rooms);
    expect(opened.openings).toEqual(project.openings);
    expect(opened.fixtures).toEqual(project.fixtures);
    expect(opened.inputs).toEqual(project.inputs);
  });

  it('two records with the room list’s name: nothing decides, so the Stand takes neither', () => {
    const second = { ...roomInput, id: 'i-2', importedAt: '2026-11-11T08:00:00.000Z', checksum: 'b'.repeat(64) };
    const project: Project = { ...demoProject(), sourceFile: 'Raumliste.xlsx', inputs: [second, roomInput] };
    const [stand] = parseProject(JSON.stringify(asGbn18(project))).stands;
    expect(stand).toEqual({ id: 'stand-1', source: { kind: 'raumliste' }, active: true, fileName: 'Raumliste.xlsx', mapping: DEMO_MAPPING });
  });

  it('a door list, fixtures, a free list and an IFC model record no checksum: their Stände have none', () => {
    const table = { header: ['Nr', 'Breite'], rows: [['T01', '1,01']] };
    const project: Project = {
      ...emptyProject('Türen'),
      openings: [{ id: 'T01', kind: 'door', width: 1.01, height: 2.135, area: 2.16, rooms: ['1.01'], source: 'tuerliste', type: 'Holztür' }],
      // A record of another kind with the door list's name is no record of the door list.
      inputs: [{ ...roomInput, fileName: 'Tuerliste.csv', kind: 'gaeb' }],
      workState: {
        doors: { file: 'Tuerliste.csv', warnings: [] },
        fixtures: { file: 'Einbauten.csv', warnings: [] },
        list: { table, file: 'Fenster.xlsx', kind: 'fenster', mapping: [{ column: 'Nr', field: 'nummer', confidence: 'high' }], settings: {}, note: '' },
        bim: { fileName: 'Modell.ifc', pickedType: null, pickedFields: [], filters: [], includeUnclear: false },
      },
    };
    const opened = parseProject(JSON.stringify(asGbn18(project)));
    expect(opened.stands).toEqual([
      { id: 'stand-1', source: { kind: 'tuerliste' }, active: true, fileName: 'Tuerliste.csv' },
      { id: 'stand-2', source: { kind: 'einbauten' }, active: true, fileName: 'Einbauten.csv' },
      {
        id: 'stand-3',
        source: { kind: 'liste' },
        active: true,
        fileName: 'Fenster.xlsx',
        table,
        mapping: [{ column: 'Nr', field: 'nummer', confidence: 'high' }],
        // The kind the mapping names fields of: without it the mapping cannot be read back.
        listKind: 'fenster',
      },
      { id: 'stand-4', source: { kind: 'ifc' }, active: true, fileName: 'Modell.ifc' },
    ]);
    for (const stand of opened.stands) {
      expect(stand).not.toHaveProperty('checksum');
      expect(stand).not.toHaveProperty('size');
      expect(stand).not.toHaveProperty('loadedAt');
    }
    expect(opened.openings).toEqual(project.openings);
    expect(opened.workState).toEqual(project.workState);
  });

  it('a block’s file is keyed by block instance and name, with the record of that block’s definition', () => {
    const workflow = {
      id: 'workflow',
      name: 'W',
      blocks: [
        {
          id: 'mengen',
          definition: 'workflow',
          config: { workflow: { id: 'mengen', name: 'Mengen', blocks: [{ id: 'pdf-1', definition: 'mengen-aus-pdf', config: {} }], connections: [] } },
        },
      ],
      connections: [],
    };
    const project: Project = {
      ...emptyProject('Pläne'),
      inputs: [{ ...roomInput, id: 'in-1', fileName: 'Grundriss EG.pdf', kind: 'mengen-aus-pdf', byteLength: 900 }],
      workState: { workflow, blockFiles: { 'pdf-1': [{ name: 'Grundriss EG.pdf', base64: 'AA==' }], 'weg-2': [{ name: 'x.txt', text: 'x' }] } },
    };
    const opened = parseProject(JSON.stringify(asGbn18(project)));
    expect(opened.stands).toEqual([
      {
        id: 'stand-1',
        source: { kind: 'bausteindatei', block: 'pdf-1', file: 'Grundriss EG.pdf' },
        active: true,
        loadedAt: AT,
        fileName: 'Grundriss EG.pdf',
        checksum: CHECKSUM,
        size: 900,
      },
      // A block the stored graph does not name: no definition, so no record is matched.
      { id: 'stand-2', source: { kind: 'bausteindatei', block: 'weg-2', file: 'x.txt' }, active: true, fileName: 'x.txt' },
    ]);
  });

  it('a block that holds one file is one source, without the file name in the key', () => {
    const workflow = { id: 'workflow', name: 'W', blocks: [{ id: 'kb-1', definition: 'kostenberechnung-lesen', config: {} }], connections: [] };
    const project: Project = {
      ...emptyProject('Kosten'),
      inputs: [{ ...roomInput, id: 'in-1', fileName: 'Kosten V2.xlsx', kind: 'kostenberechnung-lesen', byteLength: 77 }],
      workState: { workflow, blockFiles: { 'kb-1': [{ name: 'Kosten V2.xlsx', base64: 'AA==' }] } },
    };
    expect(parseProject(JSON.stringify(asGbn18(project))).stands).toEqual([
      {
        id: 'stand-1',
        source: { kind: 'bausteindatei', block: 'kb-1' },
        active: true,
        loadedAt: AT,
        fileName: 'Kosten V2.xlsx',
        checksum: CHECKSUM,
        size: 77,
      },
    ]);
  });

  it('a project without sources gets no Stand', () => {
    const opened = parseProject(JSON.stringify(asGbn18(emptyProject('Leer'))));
    expect(opened.schemaVersion).toBe(SCHEMA_VERSION);
    expect(opened.stands).toEqual([]);
  });

  it('a room list whose name was taken over by an IFC adoption or a .gbn keeps no file name', () => {
    const ifc: Project = {
      ...demoProject(),
      sourceFile: 'Modell.ifc',
      workState: { bim: { fileName: 'Modell.ifc', pickedType: null, pickedFields: [], filters: [], includeUnclear: false } },
    };
    expect(parseProject(JSON.stringify(asGbn18(ifc))).stands[0]).toEqual({ id: 'stand-1', source: { kind: 'raumliste' }, active: true, mapping: DEMO_MAPPING });
    const gbn: Project = { ...demoProject(), sourceFile: 'Lindenhof.gbn' };
    expect(parseProject(JSON.stringify(asGbn18(gbn))).stands[0]).not.toHaveProperty('fileName');
  });

  it('a second save and load is stable', () => {
    const project: Project = { ...demoProject(), sourceFile: 'Raumliste.xlsx', inputs: [roomInput] };
    const once = parseProject(JSON.stringify(asGbn18(project)));
    expect(once.stands.map((s) => s.source)).toEqual([{ kind: 'raumliste' }]);
    const text = serializeProject(once);
    expect(text).toContain(`"schemaVersion": "${SCHEMA_VERSION}"`);
    const twice = parseProject(text);
    expect(twice).toEqual(once);
    expect(serializeProject(twice)).toBe(text);
  });

  it('the step gbn/18 → gbn/19 is followed only by gbn/19 → gbn/20, gbn/20 → gbn/21 and gbn/21 → gbn/22', () => {
    const at = MIGRATIONS.findIndex((m) => m.from === 'gbn/18');
    expect(MIGRATIONS[at]).toMatchObject({ from: 'gbn/18', to: 'gbn/19' });
    expect(MIGRATIONS.slice(at + 1).map((m) => [m.from, m.to])).toEqual([
      ['gbn/19', 'gbn/20'],
      ['gbn/20', 'gbn/21'],
      ['gbn/21', 'gbn/22'],
    ]);
  });
});

describe('gbn/20: a Stand names its copy in the project folder', () => {
  const SHA = 'c'.repeat(64);
  const link = { path: '01_Grundlagen/Raumlisten/2026-11-19_Raumliste.xlsx', sha256: SHA, size: 4711 };
  /** A gbn/19 project as the app wrote it: as parsed, under the gbn/19 version. */
  const asGbn19 = (p: Project): Record<string, unknown> => ({
    ...(JSON.parse(serializeProject(p)) as Record<string, unknown>),
    schemaVersion: 'gbn/19',
  });
  const withStands = (stands: Project['stands']): Project => ({ ...demoProject(), stands });
  const stand1 = { id: 'stand-1', source: { kind: 'raumliste' as const }, active: true, fileName: 'Raumliste.xlsx' };

  it('the migration adds nothing but the version: an older Stand has no link', () => {
    const gbn19 = asGbn19(withStands([stand1]));
    const step = MIGRATIONS.find((m) => m.from === 'gbn/19');
    expect(step?.migrate(gbn19)).toEqual({ ...gbn19, schemaVersion: 'gbn/20' });
    const opened = parseProject(JSON.stringify(gbn19));
    expect(opened.schemaVersion).toBe(SCHEMA_VERSION);
    expect(opened.stands).toEqual([stand1]);
    expect(opened.stands[0]).not.toHaveProperty('file');
  });

  it('the chain runs through: a gbn/18 project reaches the current version with its Stand 1, unlinked', () => {
    const { stands: _none, ...raw } = JSON.parse(serializeProject(demoProject())) as Record<string, unknown>;
    const opened = parseProject(JSON.stringify({ ...raw, schemaVersion: 'gbn/18' }));
    expect(opened.schemaVersion).toBe(SCHEMA_VERSION);
    expect(opened.stands.map((s) => s.source)).toEqual([{ kind: 'raumliste' }]);
    expect(opened.stands[0]).not.toHaveProperty('file');
  });

  it('a link survives saving and reading, exactly', () => {
    const project = withStands([{ ...stand1, checksum: 'a'.repeat(64), file: link }]);
    const text = serializeProject(project);
    expect(text).toContain('"path": "01_Grundlagen/Raumlisten/2026-11-19_Raumliste.xlsx"');
    const again = parseProject(text);
    expect(again.stands[0]?.file).toEqual(link);
    // The copy's hash is its own field, next to the Stand's checksum, never the same field.
    expect(again.stands[0]?.checksum).toBe('a'.repeat(64));
    expect(again).toEqual(project);
    expect(serializeProject(parseProject(serializeProject(again)))).toBe(serializeProject(again));
  });

  it('a link that is not one is dropped, and the project still opens', () => {
    const broken: unknown[] = [
      'Raumliste.xlsx',
      { path: '/abs/Raumliste.xlsx', sha256: SHA, size: 1 },
      { path: 'C:/Projekt/Raumliste.xlsx', sha256: SHA, size: 1 },
      { path: '01_Grundlagen\\Raumliste.xlsx', sha256: SHA, size: 1 },
      { path: '../anderes/Raumliste.xlsx', sha256: SHA, size: 1 },
      { path: '', sha256: SHA, size: 1 },
      { path: link.path, sha256: 'keine', size: 1 },
      { path: link.path, sha256: SHA, size: -1 },
      { path: link.path, sha256: SHA },
    ];
    for (const file of broken) {
      const raw = JSON.parse(serializeProject(withStands([stand1]))) as { stands: Record<string, unknown>[] };
      raw.stands[0] = { ...raw.stands[0], file };
      const opened = parseProject(JSON.stringify(raw));
      expect(opened.stands[0]?.file, JSON.stringify(file)).toBeUndefined();
      expect(opened.stands[0]?.fileName).toBe('Raumliste.xlsx');
      expect(serializeProject(opened)).not.toContain('"file"');
    }
  });

  it('an unknown field inside a link is not kept', () => {
    const raw = JSON.parse(serializeProject(withStands([stand1]))) as { stands: Record<string, unknown>[] };
    raw.stands[0] = { ...raw.stands[0], file: { ...link, absolute: 'D:/Projekte/Lindenhof' } };
    expect(parseProject(JSON.stringify(raw)).stands[0]?.file).toEqual(link);
  });

  it('the migration is followed only by gbn/20 → gbn/21 and gbn/21 → gbn/22', () => {
    const at = MIGRATIONS.findIndex((m) => m.from === 'gbn/19');
    expect(MIGRATIONS[at]).toMatchObject({ from: 'gbn/19', to: 'gbn/20' });
    expect(MIGRATIONS.slice(at + 1).map((m) => [m.from, m.to])).toEqual([
      ['gbn/20', 'gbn/21'],
      ['gbn/21', 'gbn/22'],
    ]);
  });
});

describe('gbn/21: Prüfmarken set by hand on a position', () => {
  /** A gbn/20 project as the app wrote it: as parsed, under the gbn/20 version. */
  const asGbn20 = (p: Project): Record<string, unknown> => ({
    ...(JSON.parse(serializeProject(p)) as Record<string, unknown>),
    schemaVersion: 'gbn/20',
  });

  it('the migration adds nothing but the version: a position written before has no mark', () => {
    const gbn20 = asGbn20(demoProject());
    const step = MIGRATIONS.find((m) => m.from === 'gbn/20');
    expect(step?.migrate(gbn20)).toEqual({ ...gbn20, schemaVersion: 'gbn/21' });
    const opened = parseProject(JSON.stringify(gbn20));
    expect(opened.schemaVersion).toBe(SCHEMA_VERSION);
    expect(opened.positions.length).toBeGreaterThan(0);
    expect(opened.positions.some((p) => 'marks' in p)).toBe(false);
    // Read as before: the same project, only under the new version.
    expect(opened).toEqual({ ...demoProject(), schemaVersion: SCHEMA_VERSION });
  });

  it('a mark survives saving and reading, exactly; an unknown field inside a mark is not kept', () => {
    const project = demoProject();
    const key = project.positions[0]?.key as string;
    const mark = { id: 'm1', field: 'quantity' as const, note: 'Aufmaß prüfen', at: '2026-11-21T08:00:00.000Z', done: { at: '2026-11-21T09:00:00.000Z' } };
    const marked: Project = { ...project, positions: project.positions.map((p) => (p.key === key ? { ...p, marks: [mark] } : p)) };
    const text = serializeProject(marked);
    expect(parseProject(text)).toEqual(marked);
    const raw = JSON.parse(text) as { positions: Record<string, unknown>[] };
    const p0 = raw.positions.find((p) => p.key === key) as Record<string, unknown>;
    p0.marks = [{ ...mark, who: 'Jemand' }];
    expect(parseProject(JSON.stringify(raw)).positions.find((p) => p.key === key)?.marks).toEqual([mark]);
  });

  it('the migration is followed only by gbn/21 → gbn/22', () => {
    const at = MIGRATIONS.findIndex((m) => m.from === 'gbn/20');
    expect(MIGRATIONS.slice(at + 1).map((m) => [m.from, m.to])).toEqual([['gbn/21', 'gbn/22']]);
  });
});

describe('gbn/22: the Prüfmarke „Duplikat“ (`CheckMark.kind`)', () => {
  /** A gbn/21 project as the app wrote it: as parsed, under the gbn/21 version. */
  const asGbn21 = (p: Project): Record<string, unknown> => ({
    ...(JSON.parse(serializeProject(p)) as Record<string, unknown>),
    schemaVersion: 'gbn/21',
  });
  const mark = { id: 'm1', field: 'quantity' as const, note: 'Aufmaß prüfen', at: '2026-11-21T08:00:00.000Z' };
  const withMark = (m: Record<string, unknown>): Project => {
    const project = demoProject();
    const key = project.positions[0]?.key as string;
    return { ...project, positions: project.positions.map((p) => (p.key === key ? ({ ...p, marks: [m] } as typeof p) : p)) };
  };

  it('the migration adds nothing but the version: a gbn/21 file with a mark by hand reads as before and is written again as gbn/22', () => {
    const gbn21 = asGbn21(withMark(mark));
    const step = MIGRATIONS.find((m) => m.from === 'gbn/21');
    expect(step?.migrate(gbn21)).toEqual({ ...gbn21, schemaVersion: 'gbn/22' });
    const opened = parseProject(JSON.stringify(gbn21));
    expect(opened).toEqual({ ...withMark(mark), schemaVersion: 'gbn/22' });
    expect(opened.positions[0]?.marks?.[0]).not.toHaveProperty('kind');
    const text = serializeProject(opened);
    expect(text).toContain('"schemaVersion": "gbn/22"');
    expect(parseProject(text)).toEqual(opened);
  });

  it('a mark „Duplikat“ survives saving and reading under the field name `kind`, value German; an unknown kind is refused', () => {
    const dup = withMark({ id: 'm1', at: '2026-11-22T08:00:00.000Z', kind: 'duplikat' });
    const text = serializeProject(dup);
    expect(text).toContain('"kind": "duplikat"');
    expect(parseProject(text)).toEqual(dup);
    expect(() => parseProject(text.replace('"kind": "duplikat"', '"kind": "kopie"'))).toThrow();
  });

  it('the migration is the last step, and an older reader refuses gbn/22', () => {
    expect(SCHEMA_VERSION).toBe('gbn/22');
    expect(MIGRATIONS.at(-1)).toMatchObject({ from: 'gbn/21', to: 'gbn/22' });
  });
});

describe('locks and manual values', () => {
  const project = demoProject();
  const target = project.positions.find((p) => p.key === 'flaechen:paintWall')!;

  it('locks generated values until they are explicitly unlocked', () => {
    expect(isUnlocked(target, 'quantity')).toBe(false);
    expect(isUnlocked(unlockField(target, 'quantity'), 'quantity')).toBe(true);
  });

  it('never locks a manual position', () => {
    const manual = manualPosition(
      { title: '05', unit: 'psch', shortText: 'Baustelleneinrichtung' },
      project.positions,
    );
    expect(isUnlocked(manual, 'quantity')).toBe(true);
    expect(manual.oz).toBe('1.05.0050');
  });

  it('keeps the generated value, the reason and the time of a manual change', () => {
    const { position, change } = setOverride(target, 'quantity', 500, 'Aufmaß vor Ort', NOW, 1);
    expect(quantityOf(position)).toBe(500);
    expect(position.overrides.quantity).toMatchObject({
      value: 500,
      original: target.source.quantity,
      reason: 'Aufmaß vor Ort',
      date: NOW,
    });
    expect(change).toMatchObject({ from: target.source.quantity, to: 500, status: 'active' });
  });

  it('goes back to the generated value on reset', () => {
    const { position } = setOverride(target, 'quantity', 500, 'Aufmaß', NOW, 1);
    const reset = resetOverride(position, 'quantity');
    expect(quantityOf(reset)).toBe(target.source.quantity);
    expect(reset.overrides.quantity).toBeUndefined();
    expect(isUnlocked(reset, 'quantity')).toBe(false);
  });

  it('keeps the original across a second manual change', () => {
    const first = setOverride(target, 'quantity', 500, 'Aufmaß', NOW, 1).position;
    const second = setOverride(first, 'quantity', 520, 'Nachtrag', NOW, 2).position;
    expect(second.overrides.quantity?.original).toBe(target.source.quantity);
  });

  it('counts manual values and conflicts for the header badges', () => {
    const edited = setOverride(target, 'quantity', 500, 'Aufmaß', NOW, 1).position;
    const positions = project.positions.map((p) => (p.key === target.key ? edited : p));
    expect(countManualChanges(positions)).toBe(1);
    expect(countConflicts(positions)).toBe(0);
  });
});

describe('totals', () => {
  const project = demoProject();

  it('leaves a position without a price out of the total rather than counting it as 0 €', () => {
    const priceless = { ...project.positions[0]!, unitPrice: null };
    expect(totalOf(priceless)).toBeNull();
    const positions = [priceless, ...project.positions.slice(1)];
    expect(netTotal(positions)).toBeCloseTo(
      netTotal(project.positions) - (totalOf(project.positions[0]!) ?? 0),
      2,
    );
  });

  it('ignores removed positions', () => {
    const removed = { ...project.positions[0]!, flags: { isRemoved: true } };
    const positions = [removed, ...project.positions.slice(1)];
    expect(netTotal(positions)).toBeLessThan(netTotal(project.positions));
  });
});

describe('log', () => {
  it('appends newest first and never reuses an id', () => {
    let log = appendLog([], 'import', 'Raumliste importiert', NOW);
    log = appendLog(log, 'generation', 'LV erzeugt', NOW);
    expect(log.map((e) => e.id)).toEqual([2, 1]);
    expect(log[0]?.text).toBe('LV erzeugt');
  });

  it('exports as semicolon CSV with a BOM', () => {
    const csv = logToCsv(appendLog([], 'export', 'Export: GAEB X83; 12 Positionen', NOW));
    expect(csv.startsWith('﻿Zeitpunkt;Art;Eintrag')).toBe(true);
    // The semicolon inside the text must not break the column count.
    expect(csv).toContain('"Export: GAEB X83; 12 Positionen"');
  });
});
