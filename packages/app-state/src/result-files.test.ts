// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { excelToTable, listeFromRows, type ListType } from '@lv-studio/wandler';
import type { RunReport } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { LINDENHOF_IDS } from './example-lindenhof.js';
import { type ListeOnWire, onWire } from './liste-read.js';
import { lvOutputs } from './output.js';
import { loadExample } from './examples.js';
import { readZipStored, zipDirectory } from '@lv-studio/datei';
import {
  allDownloadFilesNow,
  blockAtReportId,
  blockTablesOf,
  defaultLvFormat,
  downloadFilesNow,
  filesMissingQuantity,
  lvDownloadChoice,
  lvHasPrices,
  lvOfBlock,
  nodeOutputFiles,
  type ResultContext,
  resultContextNow,
  resultFilesNow,
  resultFilesOf,
  resultFormatFor,
  resultZip,
  setResultFormat,
  tableOf,
  zipName,
} from './result-files.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

const ROOT = fileURLToPath(new NodeURL('../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(ROOT)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
}

const MAIN = `wf-lv-assembly/${LINDENHOF_IDS.main}`;
const text = (b: Uint8Array) => new TextDecoder().decode(b);

const ctx: ResultContext = {
  pattern: '{datum}_{projekt}_{spur}_{baustein}_{art}',
  date: new Date(2026, 10, 8),
  project: { info: {}, name: 'Lindenhof' } as unknown as ResultContext['project'],
  projectName: 'Bürohaus Lindenhof',
  track: 'Bodenbelag',
  summenRegel: resultContextNow().summenRegel,
};

/** A Liste as a „Liste“ block puts it on the wire: the file's text in every cell. */
function liste(rows: string[][], listType: ListType = 'andere', name = 'Liste.csv'): ListeOnWire {
  return onWire(listeFromRows(rows, { name, listType }).liste);
}

/** Two rooms, the second without an area: missing stays missing. */
const ROOMS = (): ListeOnWire =>
  liste(
    [
      ['Raumnummer', 'Raumname', 'Fläche [m²]'],
      ['R1', 'Büro', '21,5'],
      ['R2', 'Flur', ''],
    ],
    'raeume',
    'Raumliste.csv',
  );

function report(outputs: Record<string, Record<string, unknown[]>>): RunReport {
  return { ran: Object.keys(outputs), skipped: [], outputs: new Map(Object.entries(outputs)), cyclic: false };
}

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  useStore.getState().newProject();
});

describe('result files of a run', () => {
  it('Lindenhof: every block that ran has files, ASCII names unique per block, the main LV by its node and id', async () => {
    await loadExample('lindenhof', FILES);
    const { runReport, workflow } = useStore.getState();
    expect(runReport?.ran.length).toBeGreaterThan(5);
    for (const id of runReport?.ran ?? []) {
      const files = resultFilesNow(id);
      expect(files.length, id).toBeGreaterThan(0);
      for (const f of files) {
        expect(f.name).toMatch(/^[A-Za-z0-9._-]+$/);
        expect(f.bytes.byteLength).toBeGreaterThan(0);
        expect(f.block).toBe(id);
      }
      expect(new Set(files.map((f) => f.name.toLowerCase())).size).toBe(files.length);
    }
    // The main LV has prices, so it is an X82; positions without quantity do not stop it: the
    // real file, without <Qty>, and the positions on it for the warning before the download.
    const lv = resultFilesNow(MAIN).find((f) => f.port === 'lv');
    expect(lv?.kind).toBe('x82');
    expect(text(lv?.bytes ?? new Uint8Array())).toContain('<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA82/3.3">');
    expect(text(lv?.bytes ?? new Uint8Array())).toContain('<UP>');
    expect(text(lv?.bytes ?? new Uint8Array())).not.toContain('<Qty>0.000</Qty>');
    expect(lv?.missingQuantity?.length).toBeGreaterThan(0);
    expect(lv?.note).toMatch(/^\d+ Positionen ohne Menge: .* – ohne <Qty> geschrieben/);
    expect(lv?.name).toMatch(/_LV\.x82$/);
    expect(lv?.data?.kind).toBe('lv');
    expect(blockAtReportId(workflow, MAIN)?.id).toBe(LINDENHOF_IDS.main);
    // Two LVZ of one kind keep apart: the part LV of Böden is another file than the main LV.
    const floors = resultFilesNow(`wf-part-floors/${LINDENHOF_IDS.floors}`).find((f) => f.port === 'lv');
    expect(floors && lv && floors.bytes).not.toEqual(lv?.bytes);
    // A Workflow node gives what reaches its Ausgang; ⤓ on it takes everything inside.
    expect(nodeOutputFiles(runReport, workflow, 'wf-lv-assembly', resultContextNow()).some((f) => f.block === MAIN)).toBe(true);
    expect(downloadFilesNow('wf-quantities').length).toBeGreaterThan(1);
  });

  it('writes the LV as PDF and xlsx when chosen, and the xlsx reads back', async () => {
    await loadExample('lindenhof', FILES);
    setResultFormat(MAIN, 'lv', 'pdf');
    const pdf = resultFilesNow(MAIN).find((f) => f.port === 'lv');
    expect(pdf?.kind).toBe('pdf');
    expect(text(pdf?.bytes.slice(0, 5) ?? new Uint8Array())).toBe('%PDF-');
    setResultFormat(MAIN, 'lv', 'xlsx');
    const xlsx = resultFilesNow(MAIN).find((f) => f.port === 'lv');
    expect(text(xlsx?.bytes.slice(0, 2) ?? new Uint8Array())).toBe('PK');
    const back = await excelToTable(xlsx?.bytes ?? new Uint8Array());
    expect(back.ok).toBe(true);
    // X81 is kept as a choice although it is a default (an LV with prices would else be X82).
    setResultFormat(MAIN, 'lv', 'x81');
    expect(blockAtReportId(useStore.getState().workflow, MAIN)?.resultFormats).toEqual({ lv: 'x81' });
    expect(resultFilesNow(MAIN).find((f) => f.port === 'lv')?.kind).toBe('x81');
    // Back to the default: the field goes away, the run is not out of date, the LV is X82 again.
    setResultFormat(MAIN, 'lv', null);
    expect(blockAtReportId(useStore.getState().workflow, MAIN)?.resultFormats).toBeUndefined();
    expect(resultFilesNow(MAIN).find((f) => f.port === 'lv')?.kind).toBe('x82');
  });

  it('an LV without prices is X81, one with prices X82; X83 only when chosen', () => {
    const position = (oz: string, unitPrice: number | null, removed = false) => ({
      key: oz,
      oz,
      title: '01',
      unit: 'm2',
      source: { shortText: `Pos ${oz}`, longText: '', quantity: 10 },
      unitPrice,
      contributions: [],
      skipped: [],
      formula: '',
      overrides: {},
      unlocked: {},
      conflicts: {},
      changes: {},
      flags: removed ? { isRemoved: true } : {},
    });
    const lv = (...positions: ReturnType<typeof position>[]) => ({ titles: [{ key: '01', name: 'Titel' }], positions });
    const bare = lv(position('01.0010', null), position('01.0020', 12.5, true));
    const priced = lv(position('01.0010', null), position('01.0020', 0));
    expect(lvHasPrices(bare.positions as never)).toBe(false);
    expect(lvHasPrices(priced.positions as never)).toBe(true);
    expect(defaultLvFormat(bare)).toBe('x81');
    expect(defaultLvFormat(priced)).toBe('x82');
    const r = report({ a: { lv: [bare] }, b: { lv: [priced] } });
    expect(resultFilesOf(r, 'a', ctx)[0]?.kind).toBe('x81');
    expect(resultFilesOf(r, 'b', ctx)[0]?.kind).toBe('x82');
    expect(resultFormatFor(undefined, 'lv', [bare])).toBe('x81');
    expect(resultFormatFor(undefined, 'lv', [bare, priced])).toBe('x82');
    // The block's choice wins, X83 included.
    const chosen = { id: 'b', definition: 'lv', config: {}, resultFormats: { lv: 'x83' } };
    expect(resultFilesOf(r, 'b', ctx, chosen)[0]?.kind).toBe('x83');
    expect(resultFormatFor(chosen, 'lv', [priced])).toBe('x83');
  });

  it('„LV ausgeben“ gives one file per ticked format, with the Export-Station’s writers (KA2.4)', async () => {
    await loadExample('lindenhof', FILES);
    // The Lindenhof's Ausgabe ticks X83 and the Bieter-PDF, as GAEB and PDF schreiben had them.
    const two = resultFilesNow('wf-output/lv-ausgeben');
    expect(two.map((f) => f.kind)).toEqual(['x83', 'pdf']);
    expect(two.every((f) => f.port === 'list' && f.data?.kind === 'lv')).toBe(true);
    expect(text(two[0]?.bytes ?? new Uint8Array())).toContain('<DP>83</DP>');
    // A GAEB file with positions without quantity is written without <Qty> and says so, as the LV's is.
    expect(two[0]?.missingQuantity?.length).toBeGreaterThan(0);
    expect(two[1]?.missingQuantity).toBeUndefined();
    expect(text(two[1]?.bytes.slice(0, 5) ?? new Uint8Array())).toBe('%PDF-');

    // Every format the four old blocks wrote; a planned one is a note with its reason.
    const lv = lvOfBlock(useStore.getState().runReport, MAIN);
    if (!lv) throw new Error('kein LV');
    const formats = ['x81', 'x82', 'x83', 'bieter', 'bepreist', 'excel-lv', 'excel-lv-preise', 'csv', 'word-lv', 'lvstudio-lv/1', 'x86'];
    const prepared = lvOutputs({ id: 'a', config: { formats } }, { name: 'Bodenbelag', ...lv });
    const files = resultFilesOf(report({ a: { list: prepared } }), 'a', resultContextNow(), {
      id: 'a',
      definition: 'lv-ausgeben',
      config: { formats },
    });
    // In the order of the formats: the planned X86 after X83.
    expect(files.map((f) => f.kind)).toEqual(['x81', 'x82', 'x83', 'txt', 'pdf', 'pdf', 'xlsx', 'xlsx', 'csv', 'docx', 'json']);
    expect(files[3]?.note).toContain('X86 Auftrag');
    expect(files.find((f) => f.kind === 'docx')?.mime).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(JSON.parse(text(files.find((f) => f.kind === 'json')?.bytes ?? new Uint8Array())).format).toBe('lvstudio-lv/1');
    // Names are unique within the block; without the open project lvstudio-lv/1 is a note.
    expect(new Set(files.map((f) => f.name)).size).toBe(files.length);
    const without = resultFilesOf(report({ a: { list: prepared } }), 'a', ctx);
    expect(without.find((f) => f.note?.includes('lvstudio-lv/1 braucht das offene Projekt'))?.kind).toBe('txt');
  });

  it('⤓ offers the LV formats, the current one preselected, and writes the one chosen', async () => {
    await loadExample('lindenhof', FILES);
    expect(lvDownloadChoice(MAIN)).toEqual({ formats: ['x81', 'x82', 'x83', 'pdf', 'xlsx'], preselected: 'x82' });
    expect(lvDownloadChoice('wf-planning').formats).toEqual([]);
    const x83 = downloadFilesNow(MAIN, resultContextNow(), 'x83').find((z) => z.file.port === 'lv')?.file;
    expect(x83?.kind).toBe('x83');
    expect(text(x83?.bytes ?? new Uint8Array())).toContain('<DP>83</DP>');
    expect(x83?.missingQuantity?.length).toBeGreaterThan(0);
    const pdf = downloadFilesNow(MAIN, resultContextNow(), 'pdf').find((z) => z.file.port === 'lv')?.file;
    expect(pdf?.kind).toBe('pdf');
    expect(pdf?.missingQuantity).toBeUndefined();
    // Choosing at ⤓ does not change the block's choice.
    expect(blockAtReportId(useStore.getState().workflow, MAIN)?.resultFormats).toBeUndefined();
    // A Workflow node: one format for every LV inside.
    const inside = downloadFilesNow('wf-lv-assembly', resultContextNow(), 'x81').filter((z) => z.file.port === 'lv' && z.file.data?.kind === 'lv');
    expect(inside.length).toBeGreaterThan(0);
    expect(inside.every((z) => z.file.kind === 'x81')).toBe(true);
  });

  it('tables as xlsx (PK, reads back) or csv; text as txt; held files pass through', async () => {
    const r = report({
      raum: { list: [ROOMS()], text: ['Vorbemerkung'] },
      liste: { list: [liste([['Nr', 'Name'], ['1', 'Tür']])] },
      // KA3: a file on the Dokument wire passes through as it is.
      plan: { pdf: [{ name: 'Plan Böden.pdf', inhalt: '%PDF-1.4' }] },
    });
    const rooms = resultFilesOf(r, 'raum', ctx).find((f) => f.port === 'list');
    expect(text(rooms?.bytes.slice(0, 2) ?? new Uint8Array())).toBe('PK');
    const back = await excelToTable(rooms?.bytes ?? new Uint8Array());
    expect(back.ok && back.ergebnis.zeilen.length).toBe(2);
    // The Liste's own column names, as the planner sees them in the block.
    expect(rooms?.data).toMatchObject({ kind: 'table', header: ['Raumnummer', 'Raumname', 'Fläche [m²]'] });
    const txt = resultFilesOf(r, 'raum', ctx).find((f) => f.port === 'text');
    expect(txt?.kind).toBe('txt');
    expect(text(txt?.bytes ?? new Uint8Array())).toBe('Vorbemerkung');
    const csv = resultFilesOf(r, 'liste', ctx, { id: 'liste', definition: 'liste', config: {}, resultFormats: { list: 'csv' } });
    expect(csv[0]?.kind).toBe('csv');
    expect(text(csv[0]?.bytes ?? new Uint8Array())).toContain('Nr;Name');
    const held = resultFilesOf(r, 'plan', ctx)[0];
    expect(held?.name).toBe('Plan_Boeden.pdf');
    expect(text(held?.bytes ?? new Uint8Array())).toContain('%PDF');
  });

  it('never leaves a value out silently: what no writer takes is a text file with a note', () => {
    const r = report({ odd: { list: [42], lv: [{ what: 'kein LV' }], text: [{ n: 1 }], model: [{ size: 3 }] } });
    const files = resultFilesOf(r, 'odd', ctx);
    expect(files.map((f) => f.port).sort()).toEqual(['list', 'lv', 'model', 'text']);
    for (const f of files) {
      expect(f.kind).toBe('txt');
      expect(f.note).toBeTruthy();
      expect(text(f.bytes)).toContain(f.note as string);
    }
  });

  it('zips everything with a folder per Workflow node, and one node flat', async () => {
    await loadExample('lindenhof', FILES);
    // The GAEB files are in the ZIP as they are, and beside each one without quantities its
    // `…_Hinweis.txt` naming the positions — never a txt instead of the file.
    const files = allDownloadFilesNow();
    const missing = filesMissingQuantity(files);
    expect(missing.length).toBeGreaterThan(0);
    const bytes = resultZip(files);
    const all = zipDirectory(bytes).map((e) => e.name);
    const content = readZipStored(bytes);
    expect(all.length).toBe(files.length + missing.length);
    expect(new Set(all).size).toBe(all.length);
    expect(all.some((n) => n.startsWith('LV_zusammenstellen/') && n.endsWith('_LV.x82'))).toBe(true);
    const main = missing.find((z) => z.file.block === MAIN)?.file;
    const hint = `LV_zusammenstellen/${main?.name.replace(/\.x82$/, '')}_Hinweis.txt`;
    expect(hint).toMatch(/_LV_Hinweis\.txt$/);
    expect(all).toContain(hint);
    const hintText = text(content[hint] ?? new Uint8Array());
    expect(hintText.startsWith(`${main?.name}: ${main?.missingQuantity?.length} Positionen ohne Menge.`)).toBe(true);
    for (const m of main?.missingQuantity ?? []) expect(hintText).toContain(`${m.oz}\t${m.shortText}`);
    expect(all.some((n) => n.startsWith('Mengen/'))).toBe(true);
    expect(all.every((n) => /^[A-Za-z0-9._/-]+$/.test(n))).toBe(true);
    const one = zipDirectory(resultZip(downloadFilesNow('wf-quantities'))).map((e) => e.name);
    expect(one.length).toBeGreaterThan(1);
    expect(one.every((n) => !n.includes('/'))).toBe(true);
    expect(zipName('Mengen', ctx)).toBe('2026-11-08_Buerohaus_Lindenhof_Bodenbelag_Mengen.zip');
  });

  it('table headers are German words, never an English field name', async () => {
    const fieldName = /^[a-z][a-zA-Z0-9]*$|[a-z][A-Z]/;
    const headersOf = (files: readonly { data?: { kind: string; header?: string[] } }[]) =>
      files.flatMap((f) => (f.data?.kind === 'table' ? (f.data.header ?? []) : []));
    // Every table port with what its blocks give.
    const r = report({
      raum: {
        list: [
          liste([['Raumnummer', 'Raumname', 'Belag Boden', 'Fläche [m²]'], ['0.01', 'Büro', 'Linoleum', '21,5']], 'raeume'),
          liste([['Tür-Nr.', 'Breite [m]', 'Höhe [m]', 'von Raum', 'Türtyp'], ['T1', '1,01', '2,135', '0.01', 'T30']], 'tueren'),
          liste([['KG', 'Bezeichnung', 'Betrag [€]'], ['352', 'Bodenbelag', '10']], 'kosten'),
          liste([['Gewerk', 'OZ', 'Hersteller', 'Produkt'], ['Boden', '01.0010', 'X', 'Y']], 'produkte'),
        ],
        positions: [{ titles: [], proposals: [{ key: 'k', positionNumber: '01.0010', shortText: 'Linoleum', quantity: 3, unit: 'm2', unitPrice: null }] }],
        prices: [{ kind: 'preise-lesen', block: 'p', datei: 'a.xlsx', preise: [{ oz: '01.0010', kurztext: 'Linoleum', einheit: 'm2', ep: 30, bieter: null }] }],
        notes: [{ kind: 'hinweistabelle', zeilen: [{ nr: 1, oz: '01.0010', seite: 2, hinweis: 'prüfen', verfasser: 'A', positionKey: 'k', ozHinweis: '' }] }],
        // KA3: the register travels on the Dokument wire.
        pdf: [{ name: 'Mappe', datum: '2026-11-08', unbekanntesFeld: 1 }],
        findings: [{ kind: 'mzu', findings: [{ kind: 'warnung', text: 'ohne Menge', hint: 'zuordnen', at: { positionKey: 'k', oz: '01.0010' } }] }, { kind: 'x', findings: [{ zeilenId: 'z', feld: 'ep', dateiWert: 1, lvWert: 2, manuell: { grund: 'a', am: 'b' } }] }],
      },
    });
    const own = headersOf(resultFilesOf(r, 'raum', ctx));
    expect(own).toContain('Raumnummer');
    expect(own).toContain('Belag Boden');
    expect(own).toContain('Wert in der Datei');
    expect(own).toContain('Unbekanntes feld');
    for (const h of own) expect(h, h).not.toMatch(fieldName);
    // And every table of the Lindenhof run.
    await loadExample('lindenhof', FILES);
    const all = headersOf(allDownloadFilesNow().map((z) => z.file));
    expect(all.length).toBeGreaterThan(0);
    // Since KA3.1 the Listen of Lindenhof are read from their files at IN and keep the files' own
    // headings: „GlobalId“ is a column of the door list 11 as written, no field name of ours.
    const ownHeadings = new Set(['GlobalId']);
    for (const h of all) if (!ownHeadings.has(h)) expect(h, h).not.toMatch(fieldName);
  });

  it('a block that did not run has no files', () => {
    expect(resultFilesOf(report({}), 'x', ctx)).toEqual([]);
    expect(resultFilesOf(null, 'x', ctx)).toEqual([]);
  });
});

describe('the tables of a block in a run', () => {
  it('a block inside a Workflow node is found by its report id, the node itself has no table', () => {
    const r = report({ 'wf-a/raum': { list: [ROOMS()] } });
    const t = blockTablesOf(r.outputs, 'wf-a/raum');
    expect(t.hasTable).toBe(true);
    expect(t.ports.map((p) => p.port)).toEqual(['list']);
    const table = t.ports[0]?.tables[0];
    expect(table?.header).toEqual(['Raumnummer', 'Raumname', 'Fläche [m²]']);
    // A missing value stays missing: null, never 0 and never ''. A cell keeps the file's text.
    expect(table?.rows).toEqual([
      ['R1', 'Büro', '21,5'],
      ['R2', 'Flur', null],
    ]);
    // The plain id is not a key of the run; the node is reported through the blocks inside it.
    expect(blockTablesOf(r.outputs, 'raum')).toMatchObject({ hasTable: false, cause: 'not-run' });
    const node = blockTablesOf(r.outputs, 'wf-a');
    expect(node).toEqual({ hasTable: false, cause: 'workflow-node', reason: 'Ein Workflow hat keine eigene Tabelle; die Tabellen stehen an den Bausteinen darin.', ports: [] });
  });

  it('not run, no run yet, ran without a value, values no table can show: each with its own reason', () => {
    const r = report({
      leer: {},
      leererAusgang: { list: [] },
      nurText: { text: ['Vorbemerkung'], model: [{ name: 'a.ifc', inhalt: 'ISO' }], prices: [42], list: [{ kind: 'ausgabe', file: null }] },
    });
    expect(blockTablesOf(r.outputs, 'fehlt')).toEqual({
      hasTable: false,
      cause: 'not-run',
      reason: 'Der Baustein ist im letzten Lauf nicht gelaufen; es gibt keine Tabelle.',
      ports: [],
    });
    expect(blockTablesOf(null, 'fehlt')).toEqual({ hasTable: false, cause: 'not-run', reason: 'Noch kein Lauf: der Baustein hat keine Ergebnisse.', ports: [] });
    expect(blockTablesOf(undefined, 'fehlt')).toMatchObject({ hasTable: false, cause: 'not-run' });
    const none = 'Der Baustein ist gelaufen, hat aber an keinem Ausgang einen Wert gegeben.';
    expect(blockTablesOf(r.outputs, 'leer')).toEqual({ hasTable: false, cause: 'no-value', reason: none, ports: [] });
    expect(blockTablesOf(r.outputs, 'leererAusgang')).toEqual({
      hasTable: false,
      cause: 'no-value',
      reason: none,
      ports: [{ port: 'list', tables: [], reasons: ['Am Ausgang Liste liegt kein Wert.'] }],
    });
    const odd = blockTablesOf(r.outputs, 'nurText');
    expect(odd).toMatchObject({ hasTable: false, cause: 'no-table', reason: 'Der Baustein hat Werte gegeben, aber keiner lässt sich als Tabelle zeigen.' });
    const reasons = Object.fromEntries(odd.ports.map((p) => [p.port, p.reasons]));
    expect(reasons.text).toEqual(['Am Ausgang Text liegt Text, keine Tabelle.']);
    expect(reasons.model?.[0]).toMatch(/^Am Ausgang .+ liegt eine Datei, keine Tabelle\.$/);
    expect(reasons.prices).toEqual(['1 Wert(e) am Ausgang Preise lassen sich nicht als Tabelle zeigen.']);
    expect(reasons.list?.[0]).toMatch(/gibt ein Ausgabe-Baustein eine Datei weiter, keine Tabelle/);
    for (const p of odd.ports) expect(p.tables).toEqual([]);
  });

  it('a block with a table and a port without one has a table, the other port says why', () => {
    const r = report({ raum: { list: [ROOMS(), 42], text: ['Vorbemerkung'] } });
    const t = blockTablesOf(r.outputs, 'raum');
    expect(t.hasTable).toBe(true);
    const rooms = t.ports.find((p) => p.port === 'list');
    expect(rooms?.tables).toHaveLength(1);
    expect(rooms?.reasons).toEqual(['1 Wert(e) am Ausgang Liste lassen sich nicht als Tabelle zeigen.']);
    expect(t.ports.find((p) => p.port === 'text')?.reasons).toEqual(['Am Ausgang Text liegt Text, keine Tabelle.']);
  });

  it('the tables are the ones the result files write: same headers, same rows, one-row values joined', () => {
    const r = report({
      raum: { list: [ROOMS()] },
      // KA3: the register travels on the Dokument wire.
      register: { pdf: [{ name: 'Mappe A', datum: '2026-11-08' }, { name: 'Mappe B', seiten: 3 }] },
      liste: { list: [liste([['Nr', 'Name'], ['1', 'Tür']])] },
    });
    for (const id of ['raum', 'register', 'liste']) {
      const files = resultFilesOf(r, id, ctx).filter((f) => f.data?.kind === 'table');
      const tables = blockTablesOf(r.outputs, id).ports.flatMap((p) => p.tables);
      expect(tables.length, id).toBe(files.length);
      tables.forEach((t, i) => {
        const data = files[i]?.data;
        expect(data?.kind === 'table' && data.header).toEqual(t.header);
        expect(data?.kind === 'table' && data.rows).toEqual(t.rows.map((row) => row.map((c) => (c === null || c === undefined ? '' : typeof c === 'number' ? String(c).replace('.', ',') : String(c)))));
      });
    }
    // Two one-row objects on one port are one table of two rows, as in the file.
    expect(blockTablesOf(r.outputs, 'register').ports[0]?.tables[0]?.rows).toHaveLength(2);
    // tableOf is the one reader: a plain object is a single row, a number is no table.
    expect(tableOf({ name: 'Mappe', seiten: 3 }, 'pdf')?.single).toBe(true);
    expect(tableOf(42)).toBeNull();
  });

  it('Lindenhof: the main LV has a table by its nested report id, every block that ran gets an answer, asking twice builds nothing new', async () => {
    await loadExample('lindenhof', FILES);
    const { runReport } = useStore.getState();
    const outputs = runReport?.outputs;
    const main = blockTablesOf(outputs, MAIN);
    expect(main.hasTable).toBe(true);
    const lv = main.ports.find((p) => p.port === 'lv')?.tables[0];
    expect(lv?.header).toEqual(['OZ', 'Kurztext', 'Menge', 'Einheit', 'EP']);
    expect(lv?.rows.length).toBeGreaterThan(0);
    // Positions without quantity keep an empty cell, never 0 (the main LV has some, see above).
    const missing = resultFilesNow(MAIN).find((f) => f.port === 'lv')?.missingQuantity ?? [];
    expect(missing.length).toBeGreaterThan(0);
    const empty = (lv?.rows ?? []).filter((row) => row[2] === null).map((row) => row[0]);
    expect(empty).toEqual(missing.map((m) => m.oz));
    expect(blockTablesOf(outputs, MAIN)).toBe(main);
    expect(blockTablesOf(outputs, 'wf-lv-assembly')).toMatchObject({ hasTable: false, cause: 'workflow-node' });
    for (const id of runReport?.ran ?? []) {
      const t = blockTablesOf(outputs, id);
      if (!t.hasTable) expect(t.reason, id).toBeTruthy();
    }
  });
});
