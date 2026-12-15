import { sheetName } from '@lv-studio/datei';
import type { GaebPhase } from '@lv-studio/gaeb';
import {
  type Position,
  quantityMissing,
  quantityOf,
  shortTextOf,
  type Title,
  totalOf,
} from '@lv-studio/lv-model';
import {
  type CellValue,
  type ConvertedTable,
  cellText,
  headingOf,
  isMoneyColumn,
  type Message,
  tableToLv,
  tableToRows,
  type WordBlock,
  wordBlocks,
} from '@lv-studio/wandler';
import {
  type ConversionResult,
  type OutputFile,
  readFileContent,
  type SourceContent,
  writeContent,
} from './convert.js';
import { CONVERSIONS, FILE_FORMATS, type FileFormat, formatFromFileName } from './matrix.js';
import { pdfTextLines } from './pdf-read.js';
import { readProject } from './project.js';

/**
 * The Wandler as a session: the files added (each read once, when it is added), the open conversions
 * (each a source, a target format and what writing it gave) and the conversions finished in this
 * session. The parts of `@lv-studio/gemeinsam/converter` show a desk and change it through its methods;
 * the standalone tool keeps one for its window, LV-Studio one for the session (outside its page).
 *
 * Reading happens when a file is added, so the source's preview and its report stand before anything
 * is converted; writing happens when a target is chosen (a conversion is written in memory, it costs
 * no more than converting), so the target's preview is the file that „Umwandeln“ hands out. Nothing
 * throws: a file that cannot be read or written is a report line with the reader's or writer's reason.
 * Which targets a source has is `CONVERSIONS`' answer, never this file's. No DOM, no React.
 */

/** Rows of a table preview at most; the rest is counted. */
export const PREVIEW_ROWS = 500;
/** Lines of a text preview at most; the rest is counted. */
export const PREVIEW_LINES = 2000;
/** Paragraphs and tables of a Word preview at most; the rest is counted. */
export const PREVIEW_BLOCKS = 400;

/* ------------------------------------------------------------------ *
 * What a preview shows
 * ------------------------------------------------------------------ */

/** A table as a sheet: every row as the cells show it (de-DE numbers, money with two decimals), row 1 first. */
export interface SheetView {
  name: string;
  rows: string[][];
  /** The heading row, counted from 1 (notes may stand above it). */
  headRow: number;
  /** Per row, per cell: whether it holds a number (drawn at the right); an OZ is text. */
  numbers: boolean[][];
  /** Rows left out of `rows`. */
  more: number;
}

/** One row of an LV: a title, or a position whose missing quantity is `null`, never 0. */
export type LvRow =
  | { kind: 'titel'; oz: string; name: string }
  | {
      kind: 'position';
      oz: string;
      text: string;
      quantity: number | null;
      unit: string;
      unitPrice: number | null;
      total: number | null;
    };

/** An LV as titles and positions in their order. */
export interface LvView {
  name: string;
  rows: LvRow[];
  /** Rows left out of `rows`. */
  more: number;
  titles: number;
  positions: number;
}

/** What the source's preview shows: an LV as a tree, tables as sheets, a text, a Word document's reading. */
export type SourceView =
  | { kind: 'lv'; lv: LvView }
  | { kind: 'sheets'; sheets: SheetView[] }
  | { kind: 'text'; lines: string[]; more: number }
  | { kind: 'word'; blocks: WordBlock[]; more: number }
  | { kind: 'none' };

/**
 * What the target's preview shows, as the written file looks: Excel and CSV as their sheets (what the
 * writer puts in each row), GAEB and text as their lines, the project file as the LV read back from it,
 * Word as the reading of its paragraphs and tables, a PDF as its bytes beside what it carries.
 */
export type TargetView =
  | { kind: 'sheets'; sheets: SheetView[] }
  | { kind: 'text'; lines: string[]; more: number }
  | { kind: 'lv'; lv: LvView }
  | { kind: 'word'; blocks: WordBlock[]; more: number }
  | {
      kind: 'pdf';
      bytes: Uint8Array;
      inside: { kind: 'lv'; lv: LvView } | { kind: 'sheets'; sheets: SheetView[] };
    };

/** What was read, counted: an LV's titles and positions, or the tables with the first one's rows and columns. */
export type ContentCounts =
  | { kind: 'lv'; titles: number; positions: number }
  | { kind: 'tables'; tables: number; rows: number; columns: number };

function lines(text: string): { lines: string[]; more: number } {
  const all = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  return { lines: all.slice(0, PREVIEW_LINES), more: Math.max(0, all.length - PREVIEW_LINES) };
}

function textOf(content: Uint8Array | string): string {
  if (typeof content === 'string') return content;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(content).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(content);
  }
}

/** A table as it was read: its headings as row 1, then its rows. */
export function sheetOfTable(table: ConvertedTable): SheetView {
  const shown = table.zeilen.slice(0, PREVIEW_ROWS);
  const body = shown.map((row) => table.spalten.map((s) => cellText(row[s.key], s)));
  return {
    name: table.name,
    rows: [table.spalten.map(headingOf), ...body],
    headRow: 1,
    numbers: [table.spalten.map(() => false), ...shown.map((row) => table.spalten.map((s) => typeof row[s.key] === 'number'))],
    more: Math.max(0, table.zeilen.length - PREVIEW_ROWS),
  };
}

/** A table as the Excel and CSV writers write it (`tableToRows`): a template's marker, the notes, the headings, the rows. */
export function sheetAsWritten(table: ConvertedTable, name = table.name): SheetView {
  const { zeilen, kopfzeile } = tableToRows(table);
  const shown = zeilen.slice(0, kopfzeile + PREVIEW_ROWS);
  const rows = shown.map((row, i) =>
    i < kopfzeile
      ? row.map((v) => (v === null ? '' : String(v)))
      : row.map((v: CellValue, c) => cellText(v, table.spalten[c] ?? { key: '', label: '' })),
  );
  const numbers = shown.map((row, i) => row.map((v) => i >= kopfzeile && typeof v === 'number'));
  return { name, rows, headRow: kopfzeile, numbers, more: Math.max(0, zeilen.length - shown.length) };
}

/** The full OZ of a title: its first position's OZ without the last part (`1.01.0010` → `1.01`), else its key. */
function titleOz(key: string, firstOz: string | undefined): string {
  const cut = firstOz ? firstOz.lastIndexOf('.') : -1;
  return firstOz && cut > 0 ? firstOz.slice(0, cut) : key;
}

/**
 * Titles and positions as rows: each title, then its positions, in the order of the titles; positions
 * of a title the list does not name after them under a title row of their own. `ozs`: the OZ as the
 * file wrote it, per position, where it differs from the position's (a table without the lot).
 */
export function lvView(
  name: string,
  titles: readonly Title[],
  positions: readonly Position[],
  ozs?: readonly string[],
): LvView {
  const oz = (p: Position) => ozs?.[positions.indexOf(p)] ?? p.oz;
  const rows: LvRow[] = [];
  const keys = [
    ...titles.map((t) => t.key),
    ...new Set(positions.map((p) => p.title).filter((k) => !titles.some((t) => t.key === k))),
  ];
  let titleCount = 0;
  for (const key of keys) {
    const own = positions.filter((p) => p.title === key);
    const title = titles.find((t) => t.key === key);
    if (title || own.length > 0) {
      rows.push({
        kind: 'titel',
        oz: titleOz(key, own[0] ? oz(own[0]) : undefined),
        name: title?.name ?? '',
      });
      titleCount += 1;
    }
    for (const p of own) {
      rows.push({
        kind: 'position',
        oz: oz(p),
        text: shortTextOf(p),
        quantity: quantityMissing(p) ? null : quantityOf(p),
        unit: p.unit,
        unitPrice: p.unitPrice,
        total: quantityMissing(p) ? null : totalOf(p),
      });
    }
  }
  return {
    name,
    rows: rows.slice(0, PREVIEW_ROWS),
    more: Math.max(0, rows.length - PREVIEW_ROWS),
    titles: titleCount,
    positions: positions.length,
  };
}

/**
 * The LV behind what was read, when it is one: a project's own LV, or a table every row of which is a
 * position (`tableToLv`, a missing quantity kept as missing). A table that loses a row on the way is
 * shown as the table it is, so the preview never hides a row. An IFC model is never an LV.
 */
export function lvOfContent(format: FileFormat, content: SourceContent): LvView | null {
  if (content.lv) return lvView(content.lv.name, content.lv.titel, content.lv.positionen);
  const table = content.tabellen[0];
  if (!table || format === 'ifc' || content.tabellen.length > 1) return null;
  const r = tableToLv(table, {
    mengeFehltErlaubt: true,
    ...(format === 'pdf' ? { einheitFehltBeiFehlenderMenge: true } : {}),
  });
  if (!r.ok || r.ergebnis.positionen.length !== table.zeilen.length || table.zeilen.length === 0)
    return null;
  const ozKey = table.spalten.find((s) => s.key === 'oz')?.key;
  const ozs = ozKey
    ? table.zeilen.map((row, i) => String(row[ozKey] ?? r.ergebnis.positionen[i]?.oz ?? ''))
    : undefined;
  return lvView(table.name, r.ergebnis.titel, r.ergebnis.positionen, ozs);
}

/** What a source shows once read: its LV, else its tables. */
export function sourceViewOf(format: FileFormat, content: SourceContent): SourceView {
  const lv = lvOfContent(format, content);
  return lv ? { kind: 'lv', lv } : { kind: 'sheets', sheets: content.tabellen.map(sheetOfTable) };
}

/** What was read, counted. */
export function countsOf(view: SourceView, content: SourceContent): ContentCounts {
  if (view.kind === 'lv')
    return { kind: 'lv', titles: view.lv.titles, positions: view.lv.positions };
  const first = content.tabellen[0];
  return {
    kind: 'tables',
    tables: content.tabellen.length,
    rows: first?.zeilen.length ?? 0,
    columns: first?.spalten.length ?? 0,
  };
}

function blocksView(blocks: WordBlock[]): { blocks: WordBlock[]; more: number } {
  return {
    blocks: blocks.slice(0, PREVIEW_BLOCKS),
    more: Math.max(0, blocks.length - PREVIEW_BLOCKS),
  };
}

/** The sheets the Excel writer writes, each under the name Excel gives it (`sheetName`). */
function sheetsAsWritten(tables: readonly ConvertedTable[]): SheetView[] {
  const taken = new Set<string>();
  return tables.map((t) => sheetAsWritten(t, sheetName(t.name, taken)));
}

/** The written file as its preview shows it. */
export async function targetViewOf(
  to: FileFormat,
  result: ConversionResult,
  from: FileFormat,
  content: SourceContent,
): Promise<TargetView | null> {
  const file = result.datei;
  if (!file) return null;
  switch (to) {
    case 'xlsx':
      return { kind: 'sheets', sheets: sheetsAsWritten(result.tabellen) };
    case 'csv':
      return { kind: 'sheets', sheets: [sheetAsWritten(result.tabelle, file.name)] };
    case 'gaeb':
    case 'txt':
      return { kind: 'text', ...lines(textOf(file.inhalt)) };
    case 'json': {
      const back = readProject(textOf(file.inhalt));
      return back.ok
        ? {
            kind: 'lv',
            lv: lvView(back.ergebnis.name, back.ergebnis.titel, back.ergebnis.positionen),
          }
        : { kind: 'text', ...lines(textOf(file.inhalt)) };
    }
    case 'docx': {
      const bytes =
        typeof file.inhalt === 'string' ? new TextEncoder().encode(file.inhalt) : file.inhalt;
      const read = await wordBlocks(bytes);
      return read.ok ? { kind: 'word', ...blocksView(read.ergebnis) } : null;
    }
    case 'pdf': {
      const bytes =
        typeof file.inhalt === 'string' ? new TextEncoder().encode(file.inhalt) : file.inhalt;
      const lv = result.kette.at(-1) === 'LV → PDF' ? lvOfContent(from, content) : null;
      return {
        kind: 'pdf',
        bytes,
        inside: lv
          ? { kind: 'lv', lv }
          : { kind: 'sheets', sheets: [sheetOfTable(result.tabelle)] },
      };
    }
    case 'ifc':
      return null;
  }
}

/* ------------------------------------------------------------------ *
 * Reading a source
 * ------------------------------------------------------------------ */

/** A source's reading: on its way, read (what, shown how, counted), or not read (why, and what can still be shown). */
export type Reading =
  | { state: 'reading' }
  | {
      state: 'read';
      content: SourceContent;
      view: SourceView;
      counts: ContentCounts;
      report: Message[];
    }
  | { state: 'failed'; error: string; view: SourceView; report: Message[] };

/** Read a file for the Wandler: what it holds, how its preview shows it, the reader's report. Never throws. */
export async function readSourceFile(
  name: string,
  bytes: Uint8Array,
  format: FileFormat | null,
): Promise<Reading> {
  if (format === null) {
    const ext = /\.([^.]+)$/.exec(name)?.[1];
    return {
      state: 'failed',
      error: `${ext ? `„.${ext}“` : 'Eine Datei ohne Endung'} liest der Wandler nicht. Er liest Excel, CSV, PDF, GAEB (X8x), Word (.docx), IFC, LV-Studio-Projekte und Text.`,
      view: { kind: 'none' },
      report: [],
    };
  }
  const r = await readFileContent(format, { name, inhalt: bytes });
  if (r.ok) {
    const view = sourceViewOf(format, r.ergebnis);
    return {
      state: 'read',
      content: r.ergebnis,
      view,
      counts: countsOf(view, r.ergebnis),
      report: r.bericht,
    };
  }
  // Not read: what can still be shown of it — a text's lines, a PDF's text, a Word document's paragraphs.
  let view: SourceView = { kind: 'none' };
  if (format === 'txt') view = { kind: 'text', ...lines(textOf(bytes)) };
  if (format === 'pdf') {
    const t = await pdfTextLines(bytes);
    if (t.ok && t.ergebnis.zeilen.length > 0)
      view = {
        kind: 'text',
        lines: t.ergebnis.zeilen.slice(0, PREVIEW_LINES),
        more: Math.max(0, t.ergebnis.zeilen.length - PREVIEW_LINES),
      };
  }
  if (format === 'docx') {
    const w = await wordBlocks(bytes);
    if (w.ok && w.ergebnis.length > 0) view = { kind: 'word', ...blocksView(w.ergebnis) };
  }
  return { state: 'failed', error: r.fehler, view, report: r.bericht };
}

/* ------------------------------------------------------------------ *
 * The targets of a source
 * ------------------------------------------------------------------ */

/** Why a target cannot be chosen now, besides the matrix's reason. */
export type TargetBlock =
  | 'keine-quelle'
  | 'liest'
  | 'nicht-gelesen'
  | 'nicht-moeglich'
  | 'in-vorbereitung';

export interface TargetChoice {
  format: FileFormat;
  /** Null: it can be chosen. */
  blocked: TargetBlock | null;
  /** The matrix's reason for a pair that does not go (or the reader's, for a source not read). */
  reason: string | null;
  /** When it goes only for some inputs, the matrix's condition. */
  condition: string | null;
}

/** Nothing writes IFC: its button says it is in preparation, whatever the source. */
const PLANNED: ReadonlySet<FileFormat> = new Set(['ifc']);

/** Every target format for a source, in the order of `FILE_FORMATS`, chosen or not and why (`CONVERSIONS`). */
export function targetsFor(source: SourceFile | null): TargetChoice[] {
  return FILE_FORMATS.map((to) => {
    const from = source?.format ?? null;
    if (PLANNED.has(to)) {
      const k = from ? CONVERSIONS[from][to] : null;
      return {
        format: to,
        blocked: 'in-vorbereitung',
        reason: k && !k.verfuegbar ? k.grund : null,
        condition: null,
      };
    }
    if (!source) return { format: to, blocked: 'keine-quelle', reason: null, condition: null };
    if (source.reading.state === 'reading')
      return { format: to, blocked: 'liest', reason: null, condition: null };
    if (source.reading.state === 'failed' || from === null)
      return {
        format: to,
        blocked: 'nicht-gelesen',
        reason: source.reading.state === 'failed' ? source.reading.error : null,
        condition: null,
      };
    const k = CONVERSIONS[from][to];
    if (!k.verfuegbar)
      return { format: to, blocked: 'nicht-moeglich', reason: k.grund, condition: null };
    return { format: to, blocked: null, reason: null, condition: k.bedingung ?? null };
  });
}

/** Whether a source can go to a target now. */
export function canGo(source: SourceFile | null | undefined, to: FileFormat | null): boolean {
  if (!source || !to) return false;
  return targetsFor(source).find((t) => t.format === to)?.blocked === null;
}

/* ------------------------------------------------------------------ *
 * Tags, sizes, the chain, the report
 * ------------------------------------------------------------------ */

/** The tag of a format in the list of files: a file type, not a block's Kürzel. */
export const FORMAT_TAG: Readonly<Record<FileFormat, string>> = {
  xlsx: 'XLSX',
  csv: 'CSV',
  pdf: 'PDF',
  gaeb: 'X8x',
  docx: 'DOCX',
  ifc: 'IFC',
  json: 'JSON',
  txt: 'TXT',
};

/** The file's own type in capitals, as a conversion names its two ends („X83“, „XLSX“). */
export function fileTag(name: string, format: FileFormat | null): string {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toUpperCase();
  if (format === 'gaeb' || format === 'json') return ext ?? FORMAT_TAG[format];
  return format ? FORMAT_TAG[format] : (ext ?? '?');
}

/** A size as a file list says it, in German: „512 B“, „184 KB“, „1,2 MB“, „38 MB“. */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb).toLocaleString('de-DE')} KB`;
  const mb = kb / 1024;
  return `${mb.toLocaleString('de-DE', { maximumFractionDigits: mb < 10 ? 1 : 0 })} MB`;
}

/** The two steps of a conversion: what ran when it was written, else what the matrix plans. */
export function chainOf(
  source: SourceFile | null | undefined,
  conversion: ConversionTab,
): string[] {
  if (conversion.written.state === 'written') return conversion.written.result.kette;
  const from = source?.format;
  if (!from || !conversion.target) return [];
  const k = CONVERSIONS[from][conversion.target];
  return k.verfuegbar ? k.kette : [];
}

/** One line of the report as the Wandler shows it: what was read (counted), a message of a step, or the error. */
export type ReportLine =
  | { kind: 'gelesen'; counts: ContentCounts }
  | { kind: 'fehler'; text: string }
  | { kind: Message['art']; text: string; step?: string; row?: number };

const line = (m: Message): ReportLine => ({
  kind: m.art,
  text: m.text,
  ...(m.schritt ? { step: m.schritt } : {}),
  ...(m.zeile ? { row: m.zeile } : {}),
});

/** The report of a conversion: what was read, the reader's lines, then the writer's (or why it stopped). */
export function reportOf(
  source: SourceFile | null | undefined,
  conversion: ConversionTab | null,
): ReportLine[] {
  if (!source) return [];
  const out: ReportLine[] = [];
  const r = source.reading;
  if (r.state === 'reading') return out;
  if (r.state === 'failed') return [{ kind: 'fehler', text: r.error }, ...r.report.map(line)];
  out.push({ kind: 'gelesen', counts: r.counts }, ...r.report.map(line));
  const w = conversion?.source === source.id ? conversion.written : null;
  if (w?.state === 'written') out.push(...w.report.map(line));
  if (w?.state === 'failed') out.push(...w.report.map(line), { kind: 'fehler', text: w.error });
  return out;
}

/** How many lines of each kind a report has. */
export function reportCounts(lines: readonly ReportLine[]): Record<ReportLine['kind'], number> {
  const n: Record<ReportLine['kind'], number> = {
    gelesen: 0,
    fehler: 0,
    verworfen: 0,
    unklar: 0,
    info: 0,
  };
  for (const l of lines) n[l.kind] += 1;
  return n;
}

/**
 * What the written Excel file holds beyond its rows, as the writer guarantees it (`@lv-studio/datei`'s
 * `writeXlsx`: the heading row bold and frozen; a column whose unit is € with two decimals): the sheets'
 * names and the money columns, for „Eigenschaften“.
 */
export function excelFacts(result: ConversionResult): { sheets: string[]; moneyColumns: string[] } {
  const taken = new Set<string>();
  return {
    sheets: result.tabellen.map((t) => sheetName(t.name, taken)),
    moneyColumns: [
      ...new Set(
        result.tabellen.flatMap((t) => t.spalten.filter(isMoneyColumn).map((s) => s.label)),
      ),
    ],
  };
}

/* ------------------------------------------------------------------ *
 * The desk
 * ------------------------------------------------------------------ */

/** A file added to the Wandler. */
export interface SourceFile {
  id: string;
  name: string;
  bytes: Uint8Array;
  format: FileFormat | null;
  /** Where it came from when the host offered it (LV-Studio: a file of the project), in the host's words. */
  origin?: string;
  reading: Reading;
}

/** What writing a conversion gave. */
export type Written =
  | { state: 'none' }
  | { state: 'writing' }
  | { state: 'written'; result: ConversionResult; view: TargetView | null; report: Message[] }
  | { state: 'failed'; error: string; report: Message[] };

/** One open conversion: a tab. */
export interface ConversionTab {
  id: string;
  /** The source file's id, or null before one is chosen. */
  source: string | null;
  target: FileFormat | null;
  /** The GAEB phase to write; null: the writer's default (X82 with prices, else X83). */
  phase: GaebPhase | null;
  written: Written;
  /** The tab's name given by hand (the standalone Wandler); without it the tab follows its automatic name. */
  name?: string;
  /**
   * The source file's name a saved conversion named while its file is not loaded (a conversion file opened without
   * its files): the tab says so and waits for it. Gone once a file is its source.
   */
  expected?: string;
}

/** A conversion handed out in this session („Zuletzt“). */
export interface Finished {
  id: string;
  /** The source file's name. */
  source: string;
  from: FileFormat;
  to: FileFormat;
  /** „X83 → XLSX“. */
  tags: string;
  at: Date;
  file: OutputFile;
  /** For GAEB: the check list beside it. */
  check?: OutputFile;
}

export interface DeskState {
  sources: SourceFile[];
  conversions: ConversionTab[];
  /** The conversion shown (always one of `conversions`: the desk keeps at least one). */
  current: string;
  finished: Finished[];
  /** How many parts show the desk now (LV-Studio's windows follow it while its page is shown). */
  shown: number;
  /**
   * Whether the tabs differ from what was last saved (`saved()`) — their names, sources, targets and phases, what a
   * conversion file keeps; the file list, the choice of the tab shown and what was written do not count.
   */
  unsaved: boolean;
}

/** A conversion to open again (from a conversion file): its name, its source's name, its target and phase, its file when it came with one. */
export interface RestoredConversion {
  name: string | null;
  source: string | null;
  target: FileFormat | null;
  phase: GaebPhase | null;
  /** The source file itself (from a package); the same object for two conversions is one file in the list. */
  file?: { name: string; bytes: Uint8Array } | null;
}

/** The source's name a conversion names: its file's, or the one it waits for. */
function sourceNameOf(state: Pick<DeskState, 'sources'>, c: ConversionTab): string | null {
  const s = c.source ? state.sources.find((x) => x.id === c.source) : undefined;
  return s?.name ?? c.expected ?? null;
}

/** What a conversion file keeps of the tabs, as one string to compare. */
function savedKeyOf(state: Pick<DeskState, 'sources' | 'conversions'>): string {
  return JSON.stringify(state.conversions.map((c) => [c.name ?? null, sourceNameOf(state, c), c.target, c.phase]));
}

/** A tab nobody has touched: no source, none awaited, no target, no name. */
const untouched = (c: ConversionTab): boolean => !c.source && !c.expected && !c.target && !c.name;

/** The phases the GAEB writer offers (`ConversionOptions.phase`), in the order a choice lists them. */
export const GAEB_PHASES: readonly GaebPhase[] = ['81', '83', '82'];

type Listener = () => void;

export class ConverterDesk {
  private state: DeskState;
  private readonly listeners = new Set<Listener>();
  private next = 1;
  private readonly now: () => Date;
  /** The latest write asked for each conversion: an older one that arrives later is dropped. */
  private readonly writes = new Map<string, number>();
  /** What the tabs were when they were last saved (`savedKeyOf`). */
  private savedKey: string;

  constructor(options: { now?: () => Date } = {}) {
    this.now = options.now ?? (() => new Date());
    const first = this.empty();
    this.state = { sources: [], conversions: [first], current: first.id, finished: [], shown: 0, unsaved: false };
    this.savedKey = savedKeyOf(this.state);
  }

  get(): DeskState {
    return this.state;
  }

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  private set(patch: Partial<DeskState>): void {
    const next = { ...this.state, ...patch };
    next.unsaved = savedKeyOf(next) !== this.savedKey;
    this.state = next;
    for (const l of this.listeners) l();
  }

  /** The tabs as they are now were saved (or opened from a file): nothing is unsaved. */
  saved(): void {
    this.savedKey = savedKeyOf(this.state);
    this.set({});
  }

  private empty(): ConversionTab {
    return {
      id: `umwandlung-${this.next++}`,
      source: null,
      target: null,
      phase: null,
      written: { state: 'none' },
    };
  }

  private change(id: string, patch: Partial<ConversionTab>): void {
    this.set({
      conversions: this.state.conversions.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  }

  /** The conversion shown. */
  currentConversion(): ConversionTab {
    return (
      this.state.conversions.find((c) => c.id === this.state.current) ??
      (this.state.conversions[0] as ConversionTab)
    );
  }

  sourceOf(conversion: ConversionTab | null | undefined): SourceFile | null {
    return conversion?.source
      ? (this.state.sources.find((s) => s.id === conversion.source) ?? null)
      : null;
  }

  /** A file as a source of the list, not read yet. */
  private listed(f: { name: string; bytes: Uint8Array; origin?: string }): SourceFile {
    return {
      id: `quelle-${this.next++}`,
      name: f.name,
      bytes: f.bytes,
      format: formatFromFileName(f.name),
      ...(f.origin ? { origin: f.origin } : {}),
      reading: { state: 'reading' },
    };
  }

  /**
   * Add files (several at once): each is listed and read. The first becomes the source of the conversion `into`
   * when it is given (a tab waiting for its source takes whatever file is chosen for it), else of the shown
   * conversion when it has none yet and waits for none, or when `choose` asks for it. A conversion waiting for a
   * file of exactly this name takes it. Resolves when all are read.
   */
  async add(
    files: readonly { name: string; bytes: Uint8Array; origin?: string }[],
    options: { choose?: boolean; into?: string } = {},
  ): Promise<void> {
    const added = files.map((f) => this.listed(f));
    if (added.length === 0) return;
    this.set({ sources: [...this.state.sources, ...added] });
    const first = added[0] as SourceFile;
    if (options.into) this.setSource(options.into, first.id);
    else {
      // The shown conversion takes the first new file when it has none yet; one with a source keeps it, one that
      // waits for its own file takes only that file (below).
      const shown = this.currentConversion();
      if (options.choose || (!shown.source && !shown.expected)) this.pick(first.id);
    }
    // A conversion opened without its file takes a file of the name it waits for.
    for (const c of this.state.conversions) {
      if (c.source || !c.expected) continue;
      const fits = added.find((s) => s.name === c.expected);
      if (fits) this.setSource(c.id, fits.id);
    }
    await this.readAll(added);
  }

  /** Read files of the list; a conversion that waited for one of them writes, or lets a target go it cannot reach. */
  private async readAll(added: readonly SourceFile[]): Promise<void> {
    await Promise.all(
      added.map(async (s) => {
        const reading = await readSourceFile(s.name, s.bytes, s.format);
        this.set({
          sources: this.state.sources.map((x) => (x.id === s.id ? { ...x, reading } : x)),
        });
        // A conversion that waited for this file writes now.
        for (const c of this.state.conversions) {
          if (c.source !== s.id) continue;
          if (c.target && !canGo(this.sourceOf(c), c.target)) this.change(c.id, { target: null });
          else if (c.target) void this.write(c.id);
        }
      }),
    );
  }

  /** Take a file off the list; a conversion that used it has no source any more. */
  remove(sourceId: string): void {
    this.set({
      sources: this.state.sources.filter((s) => s.id !== sourceId),
      conversions: this.state.conversions.map((c) =>
        c.source === sourceId ? { ...c, source: null, written: { state: 'none' } } : c,
      ),
    });
  }

  /** Choose a file as the shown conversion's source; its target stays where the new source can go there. */
  pick(sourceId: string): void {
    this.setSource(this.currentConversion().id, sourceId);
  }

  /**
   * A file of the list as a conversion's source; the file it waited for is no longer awaited; its target stays
   * where the new source can go there.
   */
  private setSource(id: string, sourceId: string): void {
    const c = this.state.conversions.find((x) => x.id === id);
    if (!c || !this.state.sources.some((s) => s.id === sourceId) || c.source === sourceId) return;
    const { expected: _gone, ...rest } = c;
    this.set({
      conversions: this.state.conversions.map((x) =>
        x.id === id ? { ...rest, source: sourceId, written: { state: 'none' } } : x,
      ),
    });
    const now = this.state.conversions.find((x) => x.id === id);
    const source = this.sourceOf(now);
    if (c.target && source?.reading.state !== 'reading' && !canGo(source, c.target))
      this.change(id, { target: null });
    else if (c.target && source?.reading.state === 'read') void this.write(id);
  }

  /**
   * Name a tab by hand; an empty name (or only spaces) gives it back its automatic name. The name is kept in a
   * conversion file.
   */
  rename(id: string, name: string): void {
    const c = this.state.conversions.find((x) => x.id === id);
    if (!c) return;
    const given = name.trim();
    if ((c.name ?? '') === given) return;
    const { name: _old, ...rest } = c;
    this.set({
      conversions: this.state.conversions.map((x) => (x.id === id ? (given ? { ...rest, name: given } : rest) : x)),
    });
  }

  /**
   * Open saved conversions as tabs (a conversion file or a package): each with its name, target and phase; with its
   * file when it came with one (listed and read; one file object for two conversions is one file of the list), else
   * waiting for the file its source names (never shown as converted while it is missing). `replace`: they take the
   * place of the open tabs; else they come after them (a tab nobody touched goes). `current`: which of them is shown
   * (counted from 0). The ids of the new tabs; resolves when their files are read.
   */
  async restore(
    saved: readonly RestoredConversion[],
    options: { replace: boolean; current?: number },
  ): Promise<string[]> {
    if (saved.length === 0) return [];
    const files = new Map<{ name: string; bytes: Uint8Array }, SourceFile>();
    const tabs: ConversionTab[] = saved.map((r) => {
      const tab = this.empty();
      let source: SourceFile | undefined;
      if (r.file) {
        source = files.get(r.file) ?? this.listed(r.file);
        files.set(r.file, source);
      }
      const expected = !source && r.source ? r.source : null;
      return {
        ...tab,
        source: source?.id ?? null,
        target: r.target,
        phase: r.phase,
        ...(r.name?.trim() ? { name: r.name.trim() } : {}),
        ...(expected ? { expected } : {}),
      };
    });
    const kept = options.replace || this.state.conversions.every(untouched) ? [] : this.state.conversions;
    const shown = tabs[Math.min(Math.max(0, options.current ?? 0), tabs.length - 1)] as ConversionTab;
    const added = [...files.values()];
    this.set({
      sources: [...this.state.sources, ...added],
      conversions: [...kept, ...tabs],
      current: shown.id,
    });
    await this.readAll(added);
    return tabs.map((t) => t.id);
  }

  /** Choose the shown conversion's target (only one its source can go to); it is written at once. */
  async target(format: FileFormat): Promise<void> {
    const c = this.currentConversion();
    if (!canGo(this.sourceOf(c), format)) return;
    this.change(c.id, { target: format, written: { state: 'none' } });
    await this.write(c.id);
  }

  /** The GAEB phase of the shown conversion (null: the writer's default); written again when GAEB is the target. */
  async phase(phase: GaebPhase | null): Promise<void> {
    const c = this.currentConversion();
    this.change(c.id, { phase });
    if (c.target === 'gaeb') await this.write(c.id);
  }

  /** „+“: a new conversion, shown. */
  open(): string {
    const c = this.empty();
    this.set({ conversions: [...this.state.conversions, c], current: c.id });
    return c.id;
  }

  choose(id: string): void {
    if (this.state.conversions.some((c) => c.id === id)) this.set({ current: id });
  }

  /** Close a conversion; the last one closed leaves a new empty one. */
  close(id: string): void {
    const list = this.state.conversions;
    const at = list.findIndex((c) => c.id === id);
    if (at < 0) return;
    const rest = list.filter((c) => c.id !== id);
    if (rest.length === 0) rest.push(this.empty());
    const current =
      this.state.current === id
        ? (rest[Math.min(at, rest.length - 1)] as ConversionTab).id
        : this.state.current;
    this.set({ conversions: rest, current });
  }

  /** Write a conversion (in memory): its preview and its report. */
  private async write(id: string): Promise<void> {
    const c = this.state.conversions.find((x) => x.id === id);
    const source = this.sourceOf(c);
    if (!c?.target || !source || source.reading.state !== 'read' || !source.format) return;
    const ticket = (this.writes.get(id) ?? 0) + 1;
    this.writes.set(id, ticket);
    this.change(id, { written: { state: 'writing' } });
    const { content, report } = source.reading;
    const r = await writeContent(
      source.format,
      c.target,
      content,
      { datum: this.now(), ...(c.target === 'gaeb' && c.phase ? { phase: c.phase } : {}) },
      { name: source.name, bericht: report },
    );
    let written: Written;
    if (r.ok) {
      let view: TargetView | null = null;
      try {
        view = await targetViewOf(c.target, r.ergebnis, source.format, content);
      } catch {
        view = null;
      }
      written = { state: 'written', result: r.ergebnis, view, report: r.bericht };
    } else written = { state: 'failed', error: r.fehler, report: r.bericht };
    if (this.writes.get(id) !== ticket) return;
    const still = this.state.conversions.find((x) => x.id === id);
    if (!still || still.source !== c.source || still.target !== c.target || still.phase !== c.phase)
      return;
    this.change(id, { written });
  }

  /**
   * „Umwandeln“: write the shown conversion anew (today's date on a PDF) and keep it under „Zuletzt“.
   * The finished conversion (its file to hand out), or null when it cannot be written.
   */
  async convert(): Promise<Finished | null> {
    const c = this.currentConversion();
    const source = this.sourceOf(c);
    if (!source?.format || !c.target || !canGo(source, c.target)) return null;
    await this.write(c.id);
    const w = this.state.conversions.find((x) => x.id === c.id)?.written;
    if (w?.state !== 'written' || !w.result.datei) return null;
    const done: Finished = {
      id: `fertig-${this.next++}`,
      source: source.name,
      from: source.format,
      to: c.target,
      tags: `${fileTag(source.name, source.format)} → ${fileTag(w.result.datei.name, c.target)}`,
      at: this.now(),
      file: w.result.datei,
      ...(w.result.pruefbericht ? { check: w.result.pruefbericht } : {}),
    };
    this.set({ finished: [done, ...this.state.finished] });
    return done;
  }

  /** A part shows the desk now (`true`) or no longer (`false`). */
  showing(on: boolean): void {
    this.set({ shown: Math.max(0, this.state.shown + (on ? 1 : -1)) });
  }
}

/** The tags of a conversion's two ends as far as they are known („X83 → XLSX“, „X83“, or null). */
export function conversionTags(
  source: SourceFile | null,
  conversion: ConversionTab,
): { from: string; to: string | null } | null {
  if (!source) return null;
  const from = fileTag(source.name, source.format);
  if (!conversion.target) return { from, to: null };
  const written = conversion.written.state === 'written' ? conversion.written.result.datei : null;
  if (written) return { from, to: fileTag(written.name, conversion.target) };
  if (conversion.target === 'gaeb')
    return { from, to: conversion.phase ? `X${conversion.phase}` : FORMAT_TAG.gaeb };
  return { from, to: FORMAT_TAG[conversion.target] };
}
