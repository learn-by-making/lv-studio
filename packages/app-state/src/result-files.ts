/**
 * Result files of a run: what each
 * block put on its outputs, as files a person can download, preview and keep — made from the run
 * data (`RunReport.outputs`), and with the writers the rest of the app uses. „LV ausgeben“ gives one
 * file per ticked format (`lvFormatFile`, the dispatcher its „Schreiben“ uses). Otherwise: the LV through the Export-Station (`stationsFile`, GAEB X81/X82/X83 and PDF) or the Excel export
 * (`excelLv`), tables through `packages/datei` (xlsx, csv), text as UTF-8, files a block holds (model,
 * PDF, GAEB, Termine) passed through as they are.
 *
 * Blocks are identified by their report id (`wf-x/id`, `reportId`), never by their kind: several
 * nodes of one kind each have their own files. **Nothing is silently left out**: a value no writer
 * can take becomes a small text file with a note saying why (`ResultFile.note`). An LV as GAEB with
 * positions without quantity is written all the same — without `<Qty>`, never 0 — and carries those
 * positions (`ResultFile.missingQuantity`): the UI warns before the download, and the ZIP puts a
 * `…_Hinweis.txt` beside it.
 *
 * The LV's format: the block's choice (`resultFormats.lv`) wins; without one an LV
 * with prices is X82 and one without is X81 (`defaultLvFormat`). X83 is only ever chosen.
 */
import { pathPart, RESULT_NAME_MAX, resultFileName, dayOf, uniqueResultNames } from '@lv-studio/ablage';
import { csvBytes, type XlsxCell, writeXlsx, type ZipEntry, writeZip } from '@lv-studio/datei';
import type { OzMask, Position, Project, Title } from '@lv-studio/lv-model';
import { quantityMissing, quantityOf, shortTextOf } from '@lv-studio/lv-model';
import { excelLv } from '@lv-studio/qualitaet';
import { type BidComparison, bidComparisonAsTable } from '@lv-studio/rueckimport';
import { isListe } from '@lv-studio/wandler';
import {
  type BlockInstance,
  type Bundle,
  changeWorkflowAtPath,
  innerWorkflow,
  instanceLabel,
  OUTPUT_NODE_ID,
  PORT_NAME,
  type PortKind,
  type RunReport,
  type Workflow,
  workflowAtPath,
} from '@lv-studio/workflow';
import { fileNamePatternFor, useFileNames } from './file-names.js';
import { isGaebFormat, type MissingQuantity, missingQuantities, missingQuantityList, missingQuantityNote } from './gaeb-gate.js';
import { sumsRuleNow } from './lv-actions.js';
import { excelLvFile, wordLvFile } from './areas/quality-run.js';
import { listeTable } from './liste-read.js';
import { OUTPUT_FORMATE, type OutputPrepared } from './output.js';
import { lvFormatFile, type LvFileEnv, type OutputWriters } from './procedures/write-output.js';
import { columnLabel } from './result-columns.js';
import { useStack } from './stack-store.js';
import { stationsFile, useStore } from './store.js';
import { fieldsOfProject, lvWithFields, textNotes } from './text-notes.js';

/**
 * The formats a result file of one kind can take, the default first; for an LV the
 * default depends on its prices (`defaultLvFormat`).
 */
export type ResultFormat = 'x81' | 'x82' | 'x83' | 'pdf' | 'xlsx' | 'csv' | 'txt' | 'held';

export const RESULT_FORMATS: Readonly<Record<PortKind, readonly ResultFormat[]>> = {
  lv: ['x81', 'x82', 'x83', 'pdf', 'xlsx'],
  list: ['xlsx', 'csv'],
  positions: ['xlsx', 'csv'],
  prices: ['xlsx', 'csv'],
  notes: ['xlsx', 'csv'],
  findings: ['xlsx', 'csv'],
  text: ['txt'],
  model: ['held'],
  pdf: ['held'],
  termine: ['held'],
};

/** The words of a format for a choice („Ergebnis als …“). */
export const RESULT_FORMAT_LABEL: Readonly<Record<ResultFormat, string>> = {
  x81: 'GAEB X81',
  x82: 'GAEB X82',
  x83: 'GAEB X83',
  pdf: 'PDF',
  xlsx: 'Excel (xlsx)',
  csv: 'CSV',
  txt: 'Text (txt)',
  held: 'Datei, wie sie ist',
};

/** What a preview shows of a file without reading its bytes again. */
export type ResultData =
  | { kind: 'table'; header: string[]; rows: string[][] }
  | { kind: 'text'; text: string }
  | { kind: 'lv'; name: string; titles: readonly Title[]; positions: readonly Position[] };

/** One file of a block's result. */
export interface ResultFile {
  /** The block's report id (`wf-x/id`). */
  block: string;
  /** The output it came from. */
  port: PortKind;
  /** ASCII file name, unique within its block. */
  name: string;
  /** The extension: `x83`, `xlsx`, `txt`, `pdf`, `ifc` … */
  kind: string;
  mime: string;
  bytes: Uint8Array;
  /** What the person should know: a value that could not be written, a writer's warning. */
  note?: string;
  /** What the preview draws (tables, text, the LV); absent for files passed through. */
  data?: ResultData;
  /**
   * An LV as GAEB (X81/X82/X83) with positions without quantity, written without `<Qty>`:
   * the UI warns before handing it out, and the ZIP puts a `…_Hinweis.txt` beside it.
   */
  missingQuantity?: MissingQuantity[];
}

/** What the names and the LV writer need beside the run. */
export interface ResultContext {
  /** The file name pattern in force (`fileNamePatternFor`). */
  pattern: string;
  date: Date;
  /** For the LV writers: master data and name. */
  project: Pick<Project, 'info' | 'name'>;
  projectName: string;
  /** The track's name in a file name: the Gewerk of an LV track. */
  track: string;
  summenRegel: ReturnType<typeof sumsRuleNow>;
  /** The project's OZ mask, for the GAEB files of „LV ausgeben“. */
  mask?: OzMask;
  /** For lvstudio-lv/1 of „LV ausgeben“: the open project and its track; without it that file is a note. */
  exchange?: LvFileEnv['exchange'];
}

const MIME: Readonly<Record<string, string>> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv;charset=utf-8',
  txt: 'text/plain;charset=utf-8',
  pdf: 'application/pdf',
  x81: 'application/xml;charset=utf-8',
  x82: 'application/xml;charset=utf-8',
  x83: 'application/xml;charset=utf-8',
  x84: 'application/xml;charset=utf-8',
  x86: 'application/xml;charset=utf-8',
  xml: 'application/xml;charset=utf-8',
  json: 'application/json',
  zip: 'application/zip',
};
export function mimeOf(ext: string): string {
  return MIME[ext.toLowerCase()] ?? 'application/octet-stream';
}

const encoder = new TextEncoder();
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Uint8Array);
const isPrimitive = (v: unknown): v is string | number | boolean => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';

/* ---------- tables out of what the blocks gave ---------- */

/**
 * A table made from a block's output: German column headings and one row per object. A cell a value
 * did not carry is `null` (empty in a file), never 0.
 */
export interface ResultTable {
  header: string[];
  rows: XlsxCell[][];
}
type Table = ResultTable;

/**
 * One row per object; columns are the plain fields (one level of nesting as `a.b`), at most 40.
 * The header a person reads is German (`columnLabel`), never the field name.
 */
function objectsTable(items: readonly unknown[], port?: PortKind): Table | null {
  const objects = items.filter(isRecord);
  if (objects.length === 0) return null;
  const columns: string[] = [];
  const flat = objects.map((o) => {
    const row: Record<string, XlsxCell> = {};
    for (const [k, v] of Object.entries(o)) {
      if (isPrimitive(v) || v === null) row[k] = v;
      else if (Array.isArray(v) && v.every(isPrimitive)) row[k] = v.join(', ');
      else if (isRecord(v)) {
        for (const [k2, v2] of Object.entries(v)) {
          if (isPrimitive(v2) || v2 === null) row[`${k}.${k2}`] = v2;
        }
      }
    }
    for (const k of Object.keys(row)) if (!columns.includes(k) && columns.length < 40) columns.push(k);
    return row;
  });
  if (columns.length === 0) return null;
  return { header: columns.map((c) => columnLabel(c, port)), rows: flat.map((r) => columns.map((c) => r[c] ?? null)) };
}

/** Lists a block's report keeps its rows in, the likely ones first. */
const ROW_LISTS = ['findings', 'preise', 'vorschlaege', 'zeilen', 'kommentare', 'liste', 'items', 'rows'];

/** The first list of objects in a report (`{ kind, preise: [...] }`), one level down too (`spiegel.zeilen`). */
function rowListOf(v: Record<string, unknown>, depth = 0): unknown[] | null {
  const lists = Object.entries(v).filter(([, x]) => Array.isArray(x) && x.some(isRecord)) as [string, unknown[]][];
  lists.sort(([a], [b]) => (ROW_LISTS.includes(b) ? 1 : 0) - (ROW_LISTS.includes(a) ? 1 : 0) || ROW_LISTS.indexOf(a) - ROW_LISTS.indexOf(b));
  if (lists[0]) return lists[0][1];
  if (depth > 0) return null;
  for (const x of Object.values(v)) {
    if (isRecord(x)) {
      const inner = rowListOf(x, depth + 1);
      if (inner) return inner;
    }
  }
  return null;
}

/**
 * `missingEmpty`: a position without quantity (`quantityMissing`, as the GAEB gate reads it) gets an
 * empty cell instead of `quantityOf`'s number. Used for the LV's table (`blockTablesOf`); the files of
 * table ports keep what they wrote before.
 */
function positionsTable(positions: readonly Position[], missingEmpty = false): Table {
  return {
    header: ['OZ', 'Kurztext', 'Menge', 'Einheit', 'EP'],
    rows: positions
      .filter((p) => !p.flags?.isRemoved)
      .map((p) => [p.oz, shortTextOf(p), missingEmpty && quantityMissing(p) ? null : quantityOf(p), p.unit, p.unitPrice]),
  };
}

function proposalsTable(proposals: readonly Record<string, unknown>[]): Table {
  return {
    header: ['OZ', 'Kurztext', 'Menge', 'Einheit', 'EP'],
    rows: proposals.map((p) => [
      String(p.positionNumber ?? p.key ?? ''),
      String(p.shortText ?? ''),
      typeof p.quantity === 'number' ? p.quantity : null,
      String(p.unit ?? ''),
      typeof p.unitPrice === 'number' ? p.unitPrice : null,
    ]),
  };
}

/**
 * The table of one value a block put on an output, or null when no table can show it. What the
 * result files write as xlsx/csv and what `blockTablesOf` answers come from here, so a table on
 * screen and the file have the same columns.
 *
 * Read in this order: a list of objects (one row each); a value carrying `table: { header, rows }`;
 * findings; an LV's or a list's `positions`; `proposals`; a block's report (`{ kind, … }`) by its
 * row list (`findings`, `preise`, `zeilen` …, one level down too); a plain object with fields of its
 * own as one row; else its first list of objects. `port` only chooses the German column headings.
 *
 * `single` is true for a plain object made into one row: the files join such rows of one port into
 * one table (`joinRows`).
 */
export function tableOf(value: unknown, port?: PortKind): { table: ResultTable; single: boolean } | null {
  if (Array.isArray(value)) {
    const t = objectsTable(value, port);
    return t ? { table: t, single: false } : null;
  }
  if (!isRecord(value)) return null;
  const v = value;
  // A Liste (KA2): its columns under their own headings, the cells as the file had them.
  if (isListe(v)) {
    const t = listeTable(v);
    return { table: { header: t.header, rows: t.rows.map((r) => r.map((c) => (c === '' ? null : c))) }, single: false };
  }
  // A Preisspiegel (NE14.3): its table, one column of prices per bidder („EP Bieter“), so every price says
  // its offer; an empty price stays empty.
  if (v.kind === 'preisspiegel' && isRecord(v.spiegel) && Array.isArray(v.spiegel.bieter) && Array.isArray(v.spiegel.zeilen)) {
    const t = bidComparisonAsTable(v.spiegel as unknown as BidComparison);
    return {
      table: {
        header: t.spalten.map((s) => (s.einheit ? `${s.label} (${s.einheit})` : s.label)),
        rows: t.zeilen.map((z) => t.spalten.map((s) => { const c = z[s.key]; return isPrimitive(c) ? c : c == null ? null : String(c); })),
      },
      single: false,
    };
  }
  const table = v.table;
  if (isRecord(table) && Array.isArray(table.header) && Array.isArray(table.rows)) {
    return { table: { header: table.header.map(String), rows: (table.rows as unknown[][]).map((r) => r.map((c) => (isPrimitive(c) ? c : c == null ? null : String(c)))) }, single: false };
  }
  if (Array.isArray(v.findings) && v.findings.some((f) => isRecord(f) && typeof f.text === 'string')) {
    const findings = v.findings.filter(isRecord);
    return {
      table: {
        header: ['Schwere', 'Befund', 'Hinweis', 'OZ'],
        rows: findings.map((f) => [String(f.severity ?? ''), String(f.text ?? ''), String(f.hint ?? ''), isRecord(f.at) ? String(f.at.oz ?? '') : '']),
      },
      single: false,
    };
  }
  if (Array.isArray(v.positions) && v.positions.every((p) => isRecord(p) && typeof p.oz === 'string')) {
    return { table: positionsTable(v.positions as Position[]), single: false };
  }
  if (Array.isArray(v.proposals)) return { table: proposalsTable(v.proposals.filter(isRecord)), single: false };
  // A block's report (`{ kind, block, preise: [...] }`): its rows, not one row of its kind.
  const rows = typeof v.kind === 'string' ? rowListOf(v) : null;
  if (rows) {
    const t = objectsTable(rows, port);
    if (t) return { table: t, single: false };
  }
  // A plain object with fields of its own is one row (a room, a product).
  if (Object.values(v).some((x) => isPrimitive(x))) {
    const t = objectsTable([v], port);
    return t ? { table: t, single: true } : null;
  }
  // Else the first list of objects it carries (a report with its rows).
  for (const x of Object.values(v)) {
    if (Array.isArray(x)) {
      const t = objectsTable(x, port);
      if (t) return { table: t, single: false };
    }
  }
  return null;
}

/** Rows of several one-row tables in one table, columns joined. */
function joinRows(parts: readonly Table[]): Table {
  const header: string[] = [];
  for (const p of parts) for (const h of p.header) if (!header.includes(h)) header.push(h);
  return { header, rows: parts.flatMap((p) => p.rows.map((r) => header.map((h) => r[p.header.indexOf(h)] ?? null))) };
}

/** The tables of one port as its files have them: the one-row values joined into one table first, then the others. */
function joinedTables(singles: readonly Table[], tables: readonly Table[]): Table[] {
  return [...(singles.length > 0 ? [joinRows(singles)] : []), ...tables];
}

/** An Ausgabe block's prepared value (`OutputPrepared`): a file to pass through, not a table. */
const isPrepared = (v: unknown): v is Record<string, unknown> => isRecord(v) && v.kind === 'ausgabe';

/* ---------- the tables of one block in a run ---------- */

/** Why a block in a run shows no table. */
export type NoTableCause =
  /** No entry in the run's outputs: it did not run (skipped, not reached, or no run yet). */
  | 'not-run'
  /** A Workflow node: the run reports the blocks inside it, not the node. */
  | 'workflow-node'
  /** It ran, but no output carries a value. */
  | 'no-value'
  /** It ran and gave values, but none is of a kind a table can show (text, a file, an unreadable value). */
  | 'no-table';

/** The tables of one output of a block. */
export interface PortTables {
  port: PortKind;
  /** As the result files have them: one-row values joined into one table first, then one per value. */
  tables: readonly ResultTable[];
  /** Why values on this port gave no table (German), one sentence each; empty when all did. */
  reasons: readonly string[];
}

/**
 * The tables of one block in a run, per output, or why there are none. `hasTable` alone answers „does
 * this station have a table“; `ports` are already built, so nothing has to be read twice. A table
 * without rows counts as a table (an empty list is a result, not a missing one).
 */
export type BlockTables =
  | { hasTable: true; ports: readonly PortTables[] }
  | { hasTable: false; cause: NoTableCause; reason: string; ports: readonly PortTables[] };

const NO_RUN = 'Noch kein Lauf: der Baustein hat keine Ergebnisse.';
const NOT_RUN = 'Der Baustein ist im letzten Lauf nicht gelaufen; es gibt keine Tabelle.';
const WORKFLOW_NODE = 'Ein Workflow hat keine eigene Tabelle; die Tabellen stehen an den Bausteinen darin.';
const NO_VALUE = 'Der Baustein ist gelaufen, hat aber an keinem Ausgang einen Wert gegeben.';
const NO_TABLE = 'Der Baustein hat Werte gegeben, aber keiner lässt sich als Tabelle zeigen.';

function portTables(port: PortKind, all: readonly unknown[]): PortTables {
  const name = PORT_NAME[port];
  if (all.length === 0) return { port, tables: [], reasons: [`Am Ausgang ${name} liegt kein Wert.`] };
  if (port === 'text') return { port, tables: [], reasons: [`Am Ausgang ${name} liegt Text, keine Tabelle.`] };
  // A file port: its files are no table; the register of plans beside them on the Dokument wire is (KA3).
  const values = port === 'pdf' ? all.filter((v) => !heldFile(v)) : RESULT_FORMATS[port][0] === 'held' ? [] : all;
  if (values.length === 0) return { port, tables: [], reasons: [`Am Ausgang ${name} liegt eine Datei, keine Tabelle.`] };
  const singles: Table[] = [];
  const tables: Table[] = [];
  let prepared = 0;
  let unreadable = 0;
  for (const v of values) {
    if (isPrepared(v)) {
      prepared += 1;
      continue;
    }
    // An LV is its positions; a quantity it lacks stays empty, as its GAEB file leaves out `<Qty>`.
    if (port === 'lv') {
      if (isLv(v)) tables.push(positionsTable(v.positions, true));
      else unreadable += 1;
      continue;
    }
    const t = tableOf(v, port);
    if (!t) unreadable += 1;
    else if (t.single) singles.push(t.table);
    else tables.push(t.table);
  }
  const reasons = [
    ...(prepared > 0 ? [`Am Ausgang ${name} gibt ein Ausgabe-Baustein eine Datei weiter, keine Tabelle; die Tabelle steht am Baustein, der ihn speist.`] : []),
    ...(unreadable > 0 ? [`${unreadable} Wert(e) am Ausgang ${name} lassen sich nicht als Tabelle zeigen.`] : []),
  ];
  return { port, tables: joinedTables(singles, tables), reasons };
}

/** Per bundle of a run (a new run gives new bundles, so nothing goes stale). */
const tablesMade = new WeakMap<Bundle, BlockTables>();

/**
 * The tables of the block at report id `id` (`wf-x/id` inside Workflow nodes, as `RunReport.outputs`
 * keys it) in a run, per output port in the order the block gave them, or `hasTable: false` with the
 * cause and a German reason. `outputs` is `RunReport.outputs`; null or undefined: no run yet. Pure: no
 * store, no files written. A missing value stays missing — a cell is `null`, a port without value is
 * named in `reasons`, never a 0 or an empty table in its place. Ports a value never reached are not in
 * `RunReport.outputs` and so not listed.
 */
export function blockTablesOf(outputs: ReadonlyMap<string, Bundle> | null | undefined, id: string): BlockTables {
  const bundle = outputs?.get(id);
  if (!outputs || !bundle) {
    if (!outputs) return { hasTable: false, cause: 'not-run', reason: NO_RUN, ports: [] };
    const inside = [...outputs.keys()].some((k) => k.startsWith(`${id}/`));
    return inside ? { hasTable: false, cause: 'workflow-node', reason: WORKFLOW_NODE, ports: [] } : { hasTable: false, cause: 'not-run', reason: NOT_RUN, ports: [] };
  }
  const known = tablesMade.get(bundle);
  if (known) return known;
  const ports = (Object.keys(bundle) as PortKind[]).filter((port) => port in RESULT_FORMATS).map((port) => portTables(port, bundle[port] ?? []));
  const result: BlockTables = ports.some((p) => p.tables.length > 0)
    ? { hasTable: true, ports }
    : ports.some((p) => (bundle[p.port]?.length ?? 0) > 0)
      ? { hasTable: false, cause: 'no-table', reason: NO_TABLE, ports }
      : { hasTable: false, cause: 'no-value', reason: NO_VALUE, ports };
  tablesMade.set(bundle, result);
  return result;
}

const asText = (c: XlsxCell): string => (c === null || c === undefined ? '' : typeof c === 'number' ? String(c).replace('.', ',') : String(c));

/* ---------- one block's files ---------- */

interface Draft {
  port: PortKind;
  /** Words for `{art}`: the port's name, with a part number when one port gives several files. */
  kind: string;
  ext: string;
  bytes: Uint8Array;
  note?: string;
  data?: ResultData;
  /** Keep this name (a held file passed through). */
  keepName?: string;
  /** The writer's mime type, where the extension does not say it (docx). */
  mime?: string;
  missingQuantity?: MissingQuantity[];
}

function noteDraft(port: PortKind, note: string): Draft {
  return { port, kind: `${PORT_NAME[port]} Hinweis`, ext: 'txt', bytes: encoder.encode(`${note}\n`), note, data: { kind: 'text', text: note } };
}

function sheetName(port: PortKind): string {
  return PORT_NAME[port].replace(/[[\]:*?/\\]/g, '-').slice(0, 31) || 'Daten';
}

function tableDraft(port: PortKind, table: Table, format: ResultFormat | null, kind: string): Draft {
  const data: ResultData = { kind: 'table', header: table.header, rows: table.rows.map((r) => r.map(asText)) };
  if (format === 'csv') return { port, kind, ext: 'csv', bytes: csvBytes([table.header, ...table.rows]), data };
  return { port, kind, ext: 'xlsx', bytes: writeXlsx([{ name: sheetName(port), zeilen: [table.header, ...table.rows] }]), data };
}

/** The file of a held value (`{ name, inhalt | bytes | content | text }`), or null. */
function heldFile(value: unknown): { name: string; bytes: Uint8Array } | null {
  if (!isRecord(value) || typeof value.name !== 'string') return null;
  for (const k of ['inhalt', 'bytes', 'content', 'text', 'data']) {
    const c = value[k];
    if (c instanceof Uint8Array) return { name: value.name, bytes: c };
    if (typeof c === 'string') return { name: value.name, bytes: encoder.encode(c) };
  }
  return null;
}

function isLv(value: unknown): value is { titles: Title[]; positions: Position[]; name?: string } {
  return isRecord(value) && Array.isArray(value.titles) && Array.isArray(value.positions);
}

/**
 * The LV a block gave in a run (the first LV on its `lv` output), by report id (`wf-x/id`); null
 * when it did not run or gave none. What the page of a part LV shows.
 */
export function lvOfBlock(report: RunReport | null | undefined, id: string): { titles: Title[]; positions: Position[] } | null {
  const lv = report?.outputs.get(id)?.lv?.find(isLv);
  return lv ? { titles: lv.titles, positions: lv.positions } : null;
}

/**
 * „With prices“: at least one position that is not removed has a unit price. 0 is a
 * price; `null` is none. One priced position is enough — an X82 writes the others without `<UP>`.
 */
export function lvHasPrices(positions: readonly Position[]): boolean {
  return positions.some((p) => !p.flags?.isRemoved && p.unitPrice !== null && p.unitPrice !== undefined);
}

/** The format of an LV result without a choice at the block: X82 with prices, else X81. */
export function defaultLvFormat(value: unknown): ResultFormat {
  return isLv(value) && lvHasPrices(value.positions) ? 'x82' : 'x81';
}

/** `chosen` null: each LV in its default (`defaultLvFormat`). */
function lvDrafts(values: readonly unknown[], chosen: ResultFormat | null, ctx: ResultContext, lvName: string): Draft[] {
  return values.map((value, i) => {
    const kind = values.length > 1 ? `LV ${i + 1}` : 'LV';
    if (!isLv(value)) return noteDraft('lv', `Ein Wert am Ausgang LV ist kein LV (Titel und Positionen fehlen) und wurde nicht als Datei geschrieben.`);
    const format = chosen ?? defaultLvFormat(value);
    const data: ResultData = { kind: 'lv', name: lvName, titles: value.titles, positions: value.positions };
    try {
      if (format === 'xlsx') {
        // Excel carries no formatting: plain words, a field with the project's value now (NE12.4).
        const fields = fieldsOfProject(ctx.project);
        const r = excelLv({ name: lvName, titles: value.titles, positions: lvWithFields(value, fields).positions }, { preise: 'mit', langtexte: true });
        const hints = [...r.hinweise, ...textNotes(value, fields, 'none')];
        return { port: 'lv', kind, ext: 'xlsx', bytes: r.bytes, data, ...(hints.length > 0 ? { note: hints.join(' · ') } : {}) };
      }
      // The warning comes before the download, not instead of the file: written without `<Qty>`.
      const f = stationsFile(value, ctx.project, {
        format: format === 'pdf' || format === 'x81' || format === 'x82' ? format : 'x83',
        version: '3.3',
        sourceRefs: false,
        pdfPrices: true,
        pdfVat: 19,
        stamp: ctx.date,
        summenRegel: ctx.summenRegel,
        allowMissingQuantity: true,
      });
      if ('blocked' in f) throw new Error('Mengen-Sperre trotz Freigabe');
      const bytes = typeof f.content === 'string' ? encoder.encode(f.content) : f.content;
      const missing = isGaebFormat(format) ? missingQuantities(value.positions) : [];
      const notes = [...(missing.length > 0 ? [`${missingQuantityList(missing)} – ohne <Qty> geschrieben`] : []), ...(f.note ? [f.note] : [])];
      return {
        port: 'lv',
        kind,
        ext: f.extension,
        bytes,
        data,
        ...(notes.length > 0 ? { note: notes.join(' · ') } : {}),
        ...(missing.length > 0 ? { missingQuantity: missing } : {}),
      };
    } catch (error) {
      return noteDraft('lv', `Das LV ließ sich nicht als ${RESULT_FORMAT_LABEL[format]} schreiben: ${error instanceof Error ? error.message : 'unbekannter Fehler'}.`);
    }
  });
}

function draftsOf(port: PortKind, given: readonly unknown[], format: ResultFormat | null, ctx: ResultContext, lvName: string): Draft[] {
  let values = given;
  if (values.length === 0) return [];
  if (port === 'lv') return lvDrafts(values, format, ctx, lvName);
  if (port === 'text') {
    const texts = values.map((v) => (typeof v === 'string' ? v : isRecord(v) && typeof v.text === 'string' ? v.text : null));
    const out: Draft[] = [];
    const ok = texts.filter((t): t is string => t !== null);
    if (ok.length > 0) {
      const text = ok.join('\n\n');
      out.push({ port, kind: PORT_NAME[port], ext: 'txt', bytes: encoder.encode(text), data: { kind: 'text', text } });
    }
    const left = texts.length - ok.length;
    if (left > 0) out.push(noteDraft(port, `${left} Wert(e) am Ausgang Text sind kein Text und wurden nicht als Datei geschrieben.`));
    return out;
  }
  const held: Draft[] = [];
  if (RESULT_FORMATS[port][0] === 'held') {
    // The register of plans travels on the Dokument wire beside the PDFs (KA3): it is written as a table below.
    const rest = port === 'pdf' ? values.filter((v) => !heldFile(v) && tableOf(v, port) !== null) : [];
    held.push(...values.filter((v) => !rest.includes(v)).map((v) => {
      const f = heldFile(v);
      if (!f) return noteDraft(port, `Ein Wert am Ausgang ${PORT_NAME[port]} trägt keine Datei und wurde nicht geschrieben.`);
      const ext = /\.([A-Za-z0-9]{1,8})$/.exec(f.name)?.[1]?.toLowerCase() ?? 'dat';
      const textual = /^(x8\d|xml|csv|txt|json|ifc)$/.test(ext);
      return {
        port,
        kind: PORT_NAME[port],
        ext,
        bytes: f.bytes,
        keepName: f.name,
        ...(textual && f.bytes.byteLength < 2_000_000 ? { data: { kind: 'text' as const, text: new TextDecoder().decode(f.bytes) } } : {}),
      };
    }));
    if (rest.length === 0) return held;
    values = rest;
  }
  // A table port. „LV ausgeben“ prepared its LV once per ticked format: one file each.
  const out: Draft[] = [...held];
  const singles: Table[] = [];
  const tables: Table[] = [];
  for (const v of values) {
    if (isPrepared(v)) {
      out.push(preparedDraft(port, v as unknown as OutputPrepared, ctx));
      continue;
    }
    const t = tableOf(v, port);
    if (!t) out.push(noteDraft(port, `Ein Wert am Ausgang ${PORT_NAME[port]} lässt sich nicht als Tabelle schreiben.`));
    else if (t.single) singles.push(t.table);
    else tables.push(t.table);
  }
  const all = joinedTables(singles, tables);
  all.forEach((t, i) => {
    out.push(tableDraft(port, t, format === 'held' ? 'xlsx' : format, all.length > 1 ? `${PORT_NAME[port]} ${i + 1}` : PORT_NAME[port]));
  });
  return out;
}

/** The writers of the result files: the same as „Schreiben“ has, without the store. */
const RESULT_WRITERS: OutputWriters = {
  stationsFile,
  exportWordLv: (o, lv) => (lv ? wordLvFile(lv, o) : null),
  exportExcelLv: (o, lv) => (lv ? excelLvFile(lv, o) : null),
};

/**
 * The file of one prepared format of „LV ausgeben“ (`lvFormatFile`). A planned format, a refusal of
 * the writer and every other Ausgabe's payload (written only with „Schreiben“) become a note. A GAEB
 * file is written as the other LV results are: without `<Qty>` where a quantity is missing, and it
 * carries those positions.
 */
function preparedDraft(port: PortKind, p: OutputPrepared, ctx: ResultContext): Draft {
  if (p.outputBlock !== 'lv-ausgeben' || !p.lv) {
    return noteDraft(port, 'Ein Ausgabe-Baustein schreibt seine Datei erst mit „Schreiben“; das Ergebnis davor steht am Baustein, der ihn speist.');
  }
  if (p.lock) return noteDraft(port, `${p.formatLabel}: ${p.lock}`);
  const format = OUTPUT_FORMATE['lv-ausgeben'].formate.find((f) => f.id === p.format);
  const env: LvFileEnv = {
    project: ctx.project,
    exchange: ctx.exchange ?? null,
    stamp: ctx.date,
    sumRule: ctx.summenRegel,
    ...(ctx.mask ? { mask: ctx.mask } : {}),
    allowMissingQuantity: true,
  };
  const r = lvFormatFile(p.format, p.lv, env, RESULT_WRITERS, 'LV ausgeben');
  if (!r.ok) return noteDraft(port, `${p.formatLabel} nicht geschrieben: ${r.reason}`);
  const f = r.file;
  const missing = isGaebFormat(p.format) ? missingQuantities(p.lv.positions) : [];
  const notes = [...(missing.length > 0 ? [`${missingQuantityList(missing)} – ohne <Qty> geschrieben`] : []), ...(f.note ? [f.note] : [])];
  return {
    port,
    kind: format?.art ?? p.formatLabel,
    ext: /\.([A-Za-z0-9]{1,8})$/.exec(f.fileName)?.[1]?.toLowerCase() ?? 'dat',
    bytes: typeof f.content === 'string' ? encoder.encode(f.content) : f.content,
    mime: f.mime,
    data: { kind: 'lv', name: p.lv.name, titles: p.lv.titles, positions: p.lv.positions },
    ...(notes.length > 0 ? { note: notes.join(' · ') } : {}),
    ...(missing.length > 0 ? { missingQuantity: missing } : {}),
  };
}

/** The LV's name in its files: the block's name, with the Gewerk in front where it does not say it. */
function lvNameOf(ctx: ResultContext, label: string): string {
  const lead = ctx.track || ctx.projectName;
  return !lead || label.includes(lead) ? label : `${lead} ${label}`;
}

/** The block at a report id (`wf-x/id`), or undefined. */
export function blockAtReportId(workflow: Workflow, id: string): BlockInstance | undefined {
  const parts = id.split('/');
  const own = parts.pop() as string;
  return workflowAtPath(workflow, parts).blocks.find((b) => b.id === own);
}

/** The block's own choice for a port (`resultFormats`), if the kind offers it; else null. */
export function chosenResultFormat(block: BlockInstance | undefined, port: PortKind): ResultFormat | null {
  const chosen = block?.resultFormats?.[port];
  return chosen && (RESULT_FORMATS[port] as readonly string[]).includes(chosen) ? (chosen as ResultFormat) : null;
}

/**
 * The format of a port's files: the block's choice if the kind offers it, else the default. For an
 * LV the default follows its data (`values`, the LVs on the port): X82 when one has prices, else X81.
 */
export function resultFormatFor(block: BlockInstance | undefined, port: PortKind, values: readonly unknown[] = []): ResultFormat {
  const chosen = chosenResultFormat(block, port);
  if (chosen) return chosen;
  if (port === 'lv') return values.some((v) => defaultLvFormat(v) === 'x82') ? 'x82' : 'x81';
  return RESULT_FORMATS[port][0] as ResultFormat;
}

/**
 * The files of one block's result, by its report id. Empty when it did not run. `block` gives the
 * name and the chosen formats; without it the id is the name and the defaults apply.
 */
export function resultFilesOf(report: RunReport | null, id: string, ctx: ResultContext, block?: BlockInstance): ResultFile[] {
  const bundle: Bundle | undefined = report?.outputs.get(id);
  if (!report || !bundle) return [];
  const label = block ? instanceLabel(block) : (id.split('/').pop() as string);
  // Writing an LV or a workbook on every draw would cost; a run's files are kept with the run.
  const key = [id, label, ctx.pattern, ctx.projectName, ctx.track, dayOf(ctx.date), JSON.stringify(block?.resultFormats ?? {})].join('|');
  const known = made.get(report)?.get(key);
  if (known) return known;
  const files = writeFiles(bundle, id, label, ctx, block);
  const perRun = made.get(report) ?? new Map<string, ResultFile[]>();
  perRun.set(key, files);
  made.set(report, perRun);
  return files;
}

/** The files already made, per run (a new run is a new report, so nothing goes stale). */
const made = new WeakMap<RunReport, Map<string, ResultFile[]>>();

function writeFiles(bundle: Bundle, id: string, label: string, ctx: ResultContext, block: BlockInstance | undefined): ResultFile[] {
  const drafts: Draft[] = [];
  for (const port of Object.keys(bundle) as PortKind[]) {
    if (!(port in RESULT_FORMATS)) continue;
    // An LV without a choice takes its format from its own prices, each LV on its own.
    const format = port === 'lv' ? chosenResultFormat(block, port) : resultFormatFor(block, port);
    drafts.push(...draftsOf(port, bundle[port] ?? [], format, ctx, lvNameOf(ctx, label)));
  }
  const names = drafts.map((d) => {
    if (d.keepName) {
      const n = resultFileName('{baustein}', { date: ctx.date, project: '', track: '', block: d.keepName.replace(/\.[^.]*$/, ''), kind: '', ext: d.ext });
      if ('name' in n) return n.name;
    }
    const r = resultFileName(ctx.pattern, { date: ctx.date, project: ctx.projectName, track: ctx.track, block: label, kind: d.kind, ext: d.ext });
    // The pattern was checked where it was set; a failure here falls back to the block and kind.
    if ('name' in r) return r.name;
    const f = resultFileName('{baustein}_{art}', { date: ctx.date, project: '', track: '', block: label, kind: d.kind, ext: d.ext });
    return 'name' in f ? f.name : `ergebnis.${d.ext}`.slice(0, RESULT_NAME_MAX);
  });
  const unique = uniqueResultNames(names);
  return drafts.map((d, i) => ({
    block: id,
    port: d.port,
    name: unique[i] as string,
    kind: d.ext,
    mime: d.mime ?? mimeOf(d.ext),
    bytes: d.bytes,
    ...(d.note ? { note: d.note } : {}),
    ...(d.data ? { data: d.data } : {}),
    ...(d.missingQuantity ? { missingQuantity: d.missingQuantity } : {}),
  }));
}

/** Report ids of every block that ran inside a node (`prefix` = the node's report id), in run order. */
export function idsInside(report: RunReport | null, prefix: string): string[] {
  return (report?.ran ?? []).filter((id) => id.startsWith(`${prefix}/`));
}

/**
 * The files a Workflow node gives: those of the blocks wired into its Ausgang, on the ports wired
 * there. Empty for a block that is no Workflow node.
 */
export function nodeOutputFiles(report: RunReport | null, root: Workflow, nodeId: string, ctx: ResultContext): ResultFile[] {
  const node = blockAtReportId(root, nodeId);
  const inside = node ? innerWorkflow(node) : undefined;
  if (!inside) return [];
  const outs = new Set(inside.blocks.filter((b) => b.definition === OUTPUT_NODE_ID).map((b) => b.id));
  const wired = inside.connections.filter((c) => outs.has(c.to));
  const files: ResultFile[] = [];
  for (const from of [...new Set(wired.map((c) => c.from))]) {
    const ports = new Set(wired.filter((c) => c.from === from).map((c) => c.fromPort));
    const rid = `${nodeId}/${from}`;
    const block = inside.blocks.find((b) => b.id === from);
    if (block && innerWorkflow(block)) {
      files.push(...nodeOutputFiles(report, root, rid, ctx).filter((f) => ports.has(f.port)));
      continue;
    }
    files.push(...resultFilesOf(report, rid, ctx, block).filter((f) => ports.has(f.port)));
  }
  return files;
}

/* ---------- from the stores ---------- */

/** The context for the open track now: pattern in force, project, Gewerk, sum rule. */
export function resultContextNow(date: Date = new Date()): ResultContext {
  const s = useStore.getState();
  const stack = useStack.getState().stack;
  const project = s.project ?? ({ info: {}, name: '' } as unknown as Pick<Project, 'info' | 'name'>);
  return {
    pattern: fileNamePatternFor(stack, useFileNames.getState().own).pattern,
    date,
    project,
    projectName: stack?.name ?? project.name,
    track: s.trackContext?.trade ?? s.trackContext?.name ?? '',
    summenRegel: sumsRuleNow(s),
    mask: s.lvOptions.mask,
    exchange: s.project ? { project: s.project, trackContext: s.trackContext } : null,
  };
}

/** The result files of the block at a report id in the open track's last run. */
export function resultFilesNow(id: string, ctx: ResultContext = resultContextNow()): ResultFile[] {
  const s = useStore.getState();
  return resultFilesOf(s.runReport, id, ctx, blockAtReportId(s.workflow, id));
}

/** One file in a ZIP: the folder is the path of Workflow node names it sits in (ASCII). */
export interface ZipFile {
  folder: string;
  file: ResultFile;
}

/** The folder of a block in a ZIP: the names of the Workflow nodes on its path, from `from` on. */
export function folderOf(root: Workflow, id: string, from = 0): string {
  const names: string[] = [];
  let w = root;
  for (const part of id.split('/').slice(0, -1)) {
    const b = w.blocks.find((x) => x.id === part);
    names.push(pathPart(b ? instanceLabel(b) : part));
    w = (b && innerWorkflow(b)) ?? w;
  }
  return names.slice(from).join('/');
}

/** A block with its LV result in `lvFormat` for one download, its other choices kept. */
function withLvFormat(block: BlockInstance | undefined, lvFormat: ResultFormat | undefined): BlockInstance | undefined {
  if (!block || !lvFormat) return block;
  return { ...block, resultFormats: { ...block.resultFormats, lv: lvFormat } };
}

/**
 * Every file a node gives for ⤓: a block its own files; a Workflow node the files of every block
 * inside, in a folder per inner Workflow node. `lvFormat`: the format chosen at the download
 * for every LV in it; without it each block's choice or default.
 */
export function downloadFilesNow(id: string, ctx: ResultContext = resultContextNow(), lvFormat?: ResultFormat): ZipFile[] {
  const s = useStore.getState();
  const block = blockAtReportId(s.workflow, id);
  if (!block || !innerWorkflow(block)) {
    return resultFilesOf(s.runReport, id, ctx, withLvFormat(block, lvFormat)).map((file) => ({ folder: '', file }));
  }
  const depth = id.split('/').length;
  return idsInside(s.runReport, id).flatMap((rid) =>
    resultFilesOf(s.runReport, rid, ctx, withLvFormat(blockAtReportId(s.workflow, rid), lvFormat)).map((file) => ({
      folder: folderOf(s.workflow, rid, depth),
      file,
    })),
  );
}

/**
 * The LV formats a ⤓ offers: empty when no LV is in the download; else the formats of an LV and
 * the one preselected — the format the LV files have now (the block's choice or the default), or
 * null when the LVs inside a Workflow node differ.
 */
export function lvDownloadChoice(id: string, ctx: ResultContext = resultContextNow()): { formats: readonly ResultFormat[]; preselected: ResultFormat | null } {
  const lvFiles = downloadFilesNow(id, ctx).filter((z) => z.file.port === 'lv' && z.file.data?.kind === 'lv');
  if (lvFiles.length === 0) return { formats: [], preselected: null };
  const kinds = new Set(lvFiles.map((z) => z.file.kind));
  const only = kinds.size === 1 ? ([...kinds][0] as string) : null;
  const preselected = only && (RESULT_FORMATS.lv as readonly string[]).includes(only) ? (only as ResultFormat) : null;
  return { formats: RESULT_FORMATS.lv, preselected };
}

/** The GAEB files of a download with positions without quantity, for the warning before it. */
export function filesMissingQuantity(files: readonly ZipFile[]): ZipFile[] {
  return files.filter((z) => (z.file.missingQuantity?.length ?? 0) > 0);
}

/** Every result file of the open track's last run, a folder per Workflow node. */
export function allDownloadFilesNow(ctx: ResultContext = resultContextNow()): ZipFile[] {
  const s = useStore.getState();
  return (s.runReport?.ran ?? []).flatMap((rid) =>
    resultFilesOf(s.runReport, rid, ctx, blockAtReportId(s.workflow, rid)).map((file) => ({ folder: folderOf(s.workflow, rid), file })),
  );
}

/** `…_Hinweis.txt` beside a file: its name without the extension, within the length of a result name. */
function hintName(name: string): string {
  const suffix = '_Hinweis.txt';
  return `${name.replace(/\.[^.]*$/, '').slice(0, RESULT_NAME_MAX - suffix.length)}${suffix}`;
}

/**
 * The ZIP of result files: names made unique per folder, every entry stored (`zipSchreiben`). Beside
 * a GAEB file with positions without quantity lies `…_Hinweis.txt` naming them.
 */
export function resultZip(files: readonly ZipFile[]): Uint8Array {
  const byFolder = new Map<string, { name: string; bytes: Uint8Array }[]>();
  for (const z of files) {
    const list = byFolder.get(z.folder) ?? [];
    list.push({ name: z.file.name, bytes: z.file.bytes });
    const missing = z.file.missingQuantity ?? [];
    if (missing.length > 0) list.push({ name: hintName(z.file.name), bytes: encoder.encode(missingQuantityNote(z.file.name, missing)) });
    byFolder.set(z.folder, list);
  }
  const entries: ZipEntry[] = [];
  for (const [folder, list] of byFolder) {
    const names = uniqueResultNames(list.map((x) => x.name));
    list.forEach((x, i) => {
      entries.push({ name: folder ? `${folder}/${names[i]}` : (names[i] as string), daten: x.bytes });
    });
  }
  return writeZip(entries);
}

/** The name of a ZIP for `what` (a node's name, or „Ergebnisse“) under the pattern in force. */
export function zipName(what: string, ctx: ResultContext): string {
  const r = resultFileName(ctx.pattern, { date: ctx.date, project: ctx.projectName, track: ctx.track, block: what, kind: '', ext: 'zip' });
  if ('name' in r) return r.name;
  const f = resultFileName('{datum}_{baustein}', { date: ctx.date, project: '', track: '', block: what, kind: '', ext: 'zip' });
  return 'name' in f ? f.name : 'Ergebnisse.zip';
}

/** Choose the format of a block's result files on one output (null: back to the default). */
export function setResultFormat(id: string, port: PortKind, format: ResultFormat | null): void {
  const s = useStore.getState();
  const parts = id.split('/');
  const own = parts.pop() as string;
  const workflow = changeWorkflowAtPath(s.workflow, parts, (w) => ({
    ...w,
    blocks: w.blocks.map((b) => {
      if (b.id !== own) return b;
      const { [port]: _, ...others } = b.resultFormats ?? {};
      // An LV's default follows its prices, so every choice there is kept, X81 too.
      const isDefault = port !== 'lv' && format === RESULT_FORMATS[port][0];
      const next = format && !isDefault ? { ...others, [port]: format } : others;
      const { resultFormats: __, ...rest } = b;
      return Object.keys(next).length > 0 ? { ...rest, resultFormats: next } : rest;
    }),
  }));
  useStore.setState({ workflow, dirty: true, saved: false });
}

/**
 * A result file's name without what all names of this run share in front (`{datum}_{projekt}_{spur}_`
 * by default): what tells two files apart in a narrow list. The full name stays in the tooltip.
 */
export function shortResultName(name: string, ctx: Pick<ResultContext, 'pattern' | 'date' | 'projectName' | 'track'>): string {
  const marker = 'Qblockmark';
  const r = resultFileName(ctx.pattern, { date: ctx.date, project: ctx.projectName, track: ctx.track, block: marker, kind: 'K', ext: 'x' });
  if (!('name' in r)) return name;
  const at = r.name.indexOf(marker);
  const prefix = at > 0 ? r.name.slice(0, at) : '';
  return prefix && name.startsWith(prefix) && name.length > prefix.length ? name.slice(prefix.length) : name;
}
