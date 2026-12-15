import {
  appendLog,
  generateInto,
  logToCsv,
  MIGRATIONS,
  OLDER_PROJECT_REFUSAL,
  STANDS_PROJECT_REFUSAL,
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
    expect(serializeProject(demoProject())).toContain('"schemaVersion": "gbn/24"');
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

  it('refuses a project of every format before gbn/23 with one German sentence, never migrated (decision 0070)', () => {
    expect(SCHEMA_VERSION).toBe('gbn/24');
    for (const n of [1, 7, 17, 18, 21, 22]) {
      const old = serializeProject(demoProject()).replace('"gbn/24"', `"gbn/${n}"`);
      expect(() => parseProject(old)).toThrow(ProjectFormatError);
      expect(() => parseProject(old)).toThrow(OLDER_PROJECT_REFUSAL);
    }
    expect(OLDER_PROJECT_REFUSAL).toBe(
      'Dieses Projekt stammt aus einer LV-Studio-Version bis Beta 0.2 und lässt sich mit dieser Version nicht öffnen, weil die Gliederung des LV seitdem neu aufgebaut ist (bis zu vier Ebenen, kein eigenes Los).',
    );
  });

  it('refuses a gbn/23 project (before the Stände of the LV) with its own German sentence, never migrated (decision 0071)', () => {
    const old = serializeProject(demoProject()).replace('"gbn/24"', '"gbn/23"');
    expect(() => parseProject(old)).toThrow(ProjectFormatError);
    expect(() => parseProject(old)).toThrow(STANDS_PROJECT_REFUSAL);
    expect(STANDS_PROJECT_REFUSAL).toBe(
      'Dieses Projekt stammt aus einer Vorabfassung von LV-Studio und lässt sich mit dieser Version nicht öffnen, weil ein LV seitdem seine Stände im Projekt führt.',
    );
  });

  it('refuses a file from a newer version instead of guessing', () => {
    const future = serializeProject(demoProject()).replace('"gbn/24"', '"gbn/99"');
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

  it('is idempotent, and leaves a gbn/18 project as it is', () => {
    expect(gbnNamesToEnglish(gbnNamesToEnglish(gbn17()))).toEqual({ ...gbn18, schemaVersion: 'gbn/17' });
    expect(gbnNamesToEnglish(gbn18)).toEqual(gbn18);
    expect(to18(gbn18)).toEqual(gbn18);
    expect(gbnNamesToGerman(gbn18)).toEqual({ ...gbn17(), schemaVersion: 'gbn/18' });
  });

  it('refuses gbn/99 instead of guessing', () => {
    expect(() => migrate({ ...gbn18, schemaVersion: 'gbn/99' })).toThrow(/gbn\/99 ist unbekannt/);
  });
});

describe('gbn/19: Stände of the imported inputs, Stand 1 from the data a gbn/18 project has', () => {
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
  const withStands = (stands: Project['stands']): Project => ({ ...demoProject(), stands });
  const stand1 = { id: 'stand-1', source: { kind: 'raumliste' as const }, active: true, fileName: 'Raumliste.xlsx' };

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
  const withMark = (m: Record<string, unknown>): Project => {
    const project = demoProject();
    const key = project.positions[0]?.key as string;
    return { ...project, positions: project.positions.map((p) => (p.key === key ? ({ ...p, marks: [m] } as typeof p) : p)) };
  };

  it('a mark „Duplikat“ survives saving and reading under the field name `kind`, value German; an unknown kind is refused', () => {
    const dup = withMark({ id: 'm1', at: '2026-11-22T08:00:00.000Z', kind: 'duplikat' });
    const text = serializeProject(dup);
    expect(text).toContain('"kind": "duplikat"');
    expect(parseProject(text)).toEqual(dup);
    expect(() => parseProject(text.replace('"kind": "duplikat"', '"kind": "kopie"'))).toThrow();
  });

  it('the migration is the last step of the table, which ends at gbn/22', () => {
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
