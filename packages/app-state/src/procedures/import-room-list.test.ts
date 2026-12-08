/**
 * The steps of reading a room list over hand-built input: no store, no hashing, no project folder.
 * The files are the fictional demo files in `beispiele/` and tables built here.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import {
  defaultPrices,
  defaultRules,
  defaultTemplates,
  defaultUnits,
  manifest as flaechenManifest,
  TRADES,
  takeoffBrief,
} from '@lv-studio/flaechen';
import { createProfile, detect, toTable, XlsxError } from '@lv-studio/import';
import { emptyProject, type SourceStand } from '@lv-studio/lv-model';
import { buildTemplate, templateCsv } from '@lv-studio/template';
import { describe, expect, it } from 'vitest';
import { SAME_CONTENT_TEXT, type StandApplied } from '../stands.js';
import type { StoreState } from '../store.js';
import {
  failureToastOf,
  type RoomListInput,
  type RoomListRead,
  refusalOf,
  roomListRead,
  roomListWritesOf,
  sameContentOf,
  TEMPLATE_TITLE,
} from './import-room-list.js';

const AT = '2026-12-06T10:00:00.000Z';
const enc = (text: string) => new TextEncoder().encode(text);
const example = (name: string) =>
  new Uint8Array(
    readFileSync(fileURLToPath(new NodeURL(`../../../../beispiele/${name}`, import.meta.url))),
  );

const settings: StoreState['settings'] = {
  rules: defaultRules(),
  prices: defaultPrices(),
  templates: defaultTemplates(),
  units: defaultUnits(),
  relationUnits: {},
};

/** A small fictional room list with the usual German headings. */
const ROOMS_CSV = [
  'Raum-Nr.;Raumbezeichnung;Geschoss;NRF [m²];Umfang [m];LRH [m];Belag Boden;Belag Wand;Belag Decke;Sockel;Öffnungen',
  '0.01;Flur;EG;12,50;16,00;2,60;Fliese;Anstrich;Anstrich;Fliese;T 2,00',
  '0.02;Büro;EG;18,00;17,20;2,60;Teppich;Anstrich;Abhangdecke;Holz;T 2,00',
].join('\n');

function input(
  fileName: string,
  bytes: Uint8Array,
  over: Partial<RoomListInput> = {},
): RoomListInput {
  return { fileName, bytes, project: null, settings, profiles: [], ...over };
}

function read(
  fileName: string,
  bytes: Uint8Array,
  over: Partial<RoomListInput> = {},
): RoomListRead {
  const result = roomListRead(input(fileName, bytes, over));
  if (result.kind !== 'read') throw new Error(`not read: ${result.reason}`);
  return result;
}

/** The takeoff template this app would write now, with the current rule stamp. */
function currentTemplateCsv(): string {
  return templateCsv(
    buildTemplate(
      takeoffBrief(
        TRADES.map((trade) => trade.key),
        settings.rules,
        settings.units,
      ),
      { module: flaechenManifest.key, title: TEMPLATE_TITLE, createdAt: AT },
    ),
  );
}

function stand(over: Partial<SourceStand> = {}): SourceStand {
  return { id: 'st-1', source: { kind: 'raumliste' }, active: true, checksum: 'abc', ...over };
}

function applied(over: Partial<StandApplied> = {}): StandApplied {
  const s = stand({ id: 'st-2', checksum: 'def' });
  return {
    stands: [s],
    outcome: 'new',
    stand: s,
    log: { kind: 'stand', text: 'Neue Version 1 (Raumliste): Raumliste.csv' },
    notice: {
      source: { kind: 'raumliste' },
      outcome: 'new',
      standId: 'st-2',
      text: 'Neue Version 1',
    },
    ...over,
  } as StandApplied;
}

const links = { checksum: 'def', byteLength: 42, now: () => AT, inputId: () => 'i-1' };

describe('sameContentOf', () => {
  it('says the same content when the active room list Stand has the checksum', () => {
    const same = sameContentOf([stand()], 'abc');
    expect(same).toEqual({
      kind: 'same',
      standId: 'st-1',
      lastStand: {
        source: { kind: 'raumliste' },
        outcome: 'same',
        standId: 'st-1',
        text: SAME_CONTENT_TEXT,
      },
      toast: { title: 'Inhaltlich gleich', text: SAME_CONTENT_TEXT },
    });
  });

  it('reads on for another checksum, an inactive Stand or another source', () => {
    expect(sameContentOf([stand()], 'xyz')).toBeNull();
    expect(sameContentOf([stand({ active: false })], 'abc')).toBeNull();
    expect(sameContentOf([stand({ source: { kind: 'tuerliste' } })], 'abc')).toBeNull();
    expect(sameContentOf([], 'abc')).toBeNull();
  });
});

describe('refusals', () => {
  it('refuses an old GAEB format with the sentence it was given', () => {
    expect(refusalOf('alt.d83', 'GAEB 90 erkannt')).toEqual({
      kind: 'refused',
      reason: 'old-gaeb',
      toast: { title: 'Format erkannt, nicht lesbar', text: 'GAEB 90 erkannt' },
    });
  });

  it('refuses a file that is no table by its name', () => {
    expect(refusalOf('notizen.pdf', null)).toEqual({
      kind: 'refused',
      reason: 'not-a-table',
      toast: { title: 'Noch nicht lesbar', text: 'notizen.pdf: .xlsx und .csv werden gelesen.' },
    });
  });

  it('lets workbooks, CSV and text files through', () => {
    for (const name of ['a.xlsx', 'b.XLSM', 'c.csv', 'd.txt'])
      expect(refusalOf(name, null)).toBeNull();
  });

  it('refuses a file without rows below a header as empty', () => {
    expect(roomListRead(input('leer.csv', new Uint8Array()))).toEqual({
      kind: 'refused',
      reason: 'empty',
      toast: { title: 'Datei leer', text: 'Die Datei enthält keine Tabelle.' },
    });
    expect(roomListRead(input('eine-zeile.csv', enc('Raum-Nr.;Raumbezeichnung')))).toMatchObject({
      reason: 'empty',
    });
  });

  it('lets a reader error through for the failure toast', () => {
    expect(() => roomListRead(input('kaputt.xlsx', enc('kein Zip')))).toThrow(XlsxError);
    expect(
      failureToastOf(new XlsxError('Die Datei ist kein lesbares Excel-Format (.xlsx).')),
    ).toEqual({
      title: 'Excel-Datei nicht lesbar',
      text: 'Die Datei ist kein lesbares Excel-Format (.xlsx).',
    });
    expect(failureToastOf(new Error('kaputt'))).toEqual({
      title: 'Import fehlgeschlagen',
      text: 'kaputt',
    });
    expect(failureToastOf('?')).toEqual({
      title: 'Import fehlgeschlagen',
      text: 'Die Datei konnte nicht gelesen werden.',
    });
  });
});

describe('roomListRead', () => {
  it('detects the columns of a plain list and names a new project after the file', () => {
    const r = read('Raumliste EG.csv', enc(ROOMS_CSV));
    expect(r.ownTemplate).toBeNull();
    expect(r.profile).toBeNull();
    expect(r.staleRules).toBe(false);
    expect(r.isWorkbook).toBe(false);
    expect(r.headerRow).toBe(0);
    expect(r.rooms.map((room) => room.number)).toEqual(['0.01', '0.02']);
    expect(r.summary.mapped).toBeGreaterThan(0);
    expect(r.base.name).toBe('Raumliste EG');
    expect(r.origin).toMatch(/Trennzeichen „;"$/);
  });

  it('reads a workbook from beispiele/ by its sheet', () => {
    const r = read('Raumliste_Lindenhof.xlsx', example('Raumliste_Lindenhof.xlsx'));
    expect(r.isWorkbook).toBe(true);
    expect(r.origin).toBe('Tabellenblatt „Raumbuch"');
    expect(r.rooms.length).toBe(37);
  });

  it('puts the rooms into the open project', () => {
    const project = { ...emptyProject('Musterhaus'), log: [] };
    expect(read('r.csv', enc(ROOMS_CSV), { project }).base).toBe(project);
  });

  it('takes a remembered profile over detection', () => {
    const rows = ROOMS_CSV.split('\n').map((line) => line.split(';'));
    const found = detect(rows, ['number', 'name']);
    const table = toTable(rows, found.headerRow);
    const profile = createProfile({
      id: 'pr-1',
      name: 'Musterbüro',
      header: table.header,
      mapping: found.mapping,
      createdAt: AT,
    });
    const r = read('r.csv', enc(ROOMS_CSV), { profiles: [profile] });
    expect(r.profile?.name).toBe('Musterbüro');
    const writes = roomListWritesOf(r, settings, applied(), links);
    expect(writes.patch.project?.log.map((l) => l.text)).toContain(
      'Zuordnung aus Profil „Musterbüro" übernommen',
    );
  });

  it('recognises our own template with the current rule stamp: no stale note', () => {
    const r = read('Messliste.csv', enc(currentTemplateCsv()));
    expect(r.ownTemplate).not.toBeNull();
    expect(r.profile).toBeNull();
    expect(r.staleRules).toBe(false);
    const writes = roomListWritesOf(r, settings, applied(), links);
    expect(writes.toast).toEqual({
      title: 'Messliste gelesen',
      text: `${r.rooms.length} Räume · Spalten aus der Vorlage`,
    });
    expect(
      writes.patch.project?.log.some((l) => l.text.startsWith('Die Vorlage wurde gegen')),
    ).toBe(false);
  });

  it('says when our own template was made against another rule stamp', () => {
    const r = read('Aufmassvorlage_Lindenhof.csv', example('Aufmassvorlage_Lindenhof.csv'));
    expect(r.ownTemplate?.ruleStamp).toBe('18nidaf');
    expect(r.staleRules).toBe(true);
    const writes = roomListWritesOf(r, settings, applied(), links);
    expect(writes.toast).toEqual({
      title: 'Messliste gelesen',
      text: '2 Räume · Spalten aus der Vorlage · anderer Regelstand',
    });
    // The log keeps the newest line first.
    expect(writes.patch.project?.log.map((l) => l.text)).toEqual([
      'Die Vorlage wurde gegen einen anderen Regelstand erzeugt. Mengen bitte gegen die aktuellen Abzugsregeln prüfen.',
      'Eigene Messliste erkannt (gbn-vorlage/1, Regelstand 18nidaf) — Spalten übernommen, nicht geraten',
      'Raumliste importiert: Aufmassvorlage_Lindenhof.csv · 2 Räume · utf-8, Trennzeichen „;", Kopfzeile 4',
      'Neue Version 1 (Raumliste): Raumliste.csv',
    ]);
  });
});

describe('roomListWritesOf', () => {
  it('writes the rooms, the input record, the Stände and the log, and opens the room list', () => {
    const r = read('Raumliste EG.csv', enc(ROOMS_CSV));
    const a = applied();
    const { patch, toast } = roomListWritesOf(r, settings, a, links);
    expect(patch).toMatchObject({
      screen: 'app',
      lastStand: a.notice,
      sourceTable: r.table,
      rooms: r.rooms,
      warnings: r.warnings,
      section: 'workflow',
      openBlock: 'liste',
      flowStep: 2,
      dirty: true,
      saved: false,
    });
    expect(patch.project).toMatchObject({
      module: flaechenManifest.key,
      sourceFile: 'Raumliste EG.csv',
      mapping: r.mapping,
      stands: a.stands,
    });
    expect(patch.project?.inputs[0]).toMatchObject({
      id: 'i-1',
      fileName: 'Raumliste EG.csv',
      kind: 'csv',
      importedAt: AT,
      checksum: 'def',
      byteLength: 42,
    });
    expect(patch.project?.log[0]?.text).toMatch(/^Spalten erkannt: \d+ zugeordnet, \d+ zu prüfen$/);
    expect(toast.title).toBe('Raumliste gelesen');
    expect(toast.text).toMatch(/^2 Räume · \d+ Spalten zugeordnet/);
  });

  it('writes no Stand line when the Stand has none', () => {
    const r = read('r.csv', enc(ROOMS_CSV));
    const { patch } = roomListWritesOf(r, settings, applied({ log: null }), links);
    expect(patch.project?.log.map((l) => l.kind)).toEqual(['mapping', 'import']);
  });
});
