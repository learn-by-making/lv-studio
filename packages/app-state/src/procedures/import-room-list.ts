/**
 * Reading a room list: from the file's bytes and name, the settings, the profiles and the active
 * Stand to one of three ends. The same content as the active Stand; refused with its reason; or
 * read, with the rooms, the mapping, the table, the warnings, the log lines, the input record and
 * the toast.
 *
 * Plain functions over a state snapshot, so each step can be tested without the store. The store
 * action `importSourceFile` is the adapter: it hashes the bytes, calls the functions below in
 * their order, sets `busy` around the reading, applies the Stand with `standApply`, writes the
 * patch, links the file into the project folder and shows the toast. Nothing here imports the
 * store at run time or writes to it.
 */
import { recordInput } from '@lv-studio/archive';
import { appendLog } from '@lv-studio/core';
import {
  manifest as flaechenManifest,
  type RuleSet,
  type SourceTable,
  TRADES,
  takeoffBrief,
  type UnitSet,
} from '@lv-studio/flaechen';
import {
  applyProfile,
  bestProfile,
  detect,
  detectionSummary,
  type MappingProfile,
  pickSheet,
  readCsv,
  readXlsx,
  toTable,
  XlsxError,
} from '@lv-studio/import';
import {
  activeStand,
  type ColumnMapping,
  emptyProject,
  type Project,
  type SourceStand,
} from '@lv-studio/lv-model';
import type { Warning } from '@lv-studio/module-api';
import {
  buildTemplate,
  mappingFromTemplate,
  recogniseTemplate,
  type TakeoffTemplate,
} from '@lv-studio/template';
import { roomsRead, SAME_CONTENT_TEXT, type StandApplied, type StandNotice } from '../stands.js';
import type { StoreState } from '../store.js';

/** The title of the takeoff templates this app writes. */
export const TEMPLATE_TITLE = 'Flächengewerke';

/** The fields the surface-trades module needs from a room list. */
const ROOM_FIELDS = [
  'number',
  'name',
  'storey',
  'floorArea',
  'perimeter',
  'height',
  'finishFloor',
  'finishWall',
  'finishCeiling',
  'finishSkirting',
  'openings',
] as const;

/** A message for the toast line. */
export interface ImportToast {
  title: string;
  text: string;
}

/** The file has the same content as the active Stand: nothing is read again. */
export interface SameContent {
  kind: 'same';
  /** The active Stand, which the file is linked to. */
  standId: string;
  lastStand: StandNotice;
  toast: ImportToast;
}

/**
 * Why a file is not read: an old GAEB format (its specification is not public), a file that is
 * no table by its name, or a table without rows below the header.
 */
export type RefusalReason = 'old-gaeb' | 'not-a-table' | 'empty';

export interface RoomListRefusal {
  kind: 'refused';
  reason: RefusalReason;
  toast: ImportToast;
}

/** What the file says, before the Stand is applied and anything is written. */
export interface RoomListRead {
  kind: 'read';
  fileName: string;
  isWorkbook: boolean;
  /** Where the rows came from: the sheet, or the encoding and separator. */
  origin: string;
  /** Zero-based, as `detect` finds it. */
  headerRow: number;
  table: SourceTable;
  mapping: ColumnMapping[];
  /** Our own takeoff template, recognised by its marker; null for any other file. */
  ownTemplate: ReturnType<typeof recogniseTemplate>;
  /** The remembered profile the mapping came from, or null. */
  profile: MappingProfile | null;
  /** The template was made against other deduction rules than the current ones. */
  staleRules: boolean;
  rooms: StoreState['rooms'];
  warnings: Warning[];
  summary: ReturnType<typeof detectionSummary>;
  /** The project the rooms go into: the open one, or a new one named after the file. */
  base: Project;
}

/** What the reading needs from the state, read after the source values were remembered. */
export interface RoomListInput {
  fileName: string;
  bytes: Uint8Array;
  project: StoreState['project'];
  settings: StoreState['settings'];
  profiles: StoreState['profiles'];
}

/** What the store writes after a file was read and its Stand applied. */
export type RoomListPatch = Pick<
  StoreState,
  | 'screen'
  | 'project'
  | 'lastStand'
  | 'sourceTable'
  | 'rooms'
  | 'warnings'
  | 'section'
  | 'openBlock'
  | 'flowStep'
  | 'dirty'
  | 'saved'
>;

export interface RoomListWrites {
  patch: RoomListPatch;
  toast: ImportToast;
}

/** What the store hands in for the writes: the clock, the new input's id and the file's facts. */
export interface WriteLinks {
  checksum: string;
  byteLength: number;
  now: () => string;
  inputId: () => string;
}

/**
 * A template over every trade.
 *
 * Used as the label-to-field key when one of our own templates comes back: it contains every
 * column the module could ever ask for, so a returned file maps whatever subset it carries. Also
 * the source of the rule fingerprint a returned file is compared against.
 */
function fullTemplate(rules: RuleSet, units: UnitSet): TakeoffTemplate {
  return buildTemplate(
    takeoffBrief(
      TRADES.map((trade) => trade.key),
      rules,
      units,
    ),
    { module: flaechenManifest.key, title: TEMPLATE_TITLE, createdAt: '' },
  );
}

/** A workbook by its name; every other readable file is read as text. */
export function isWorkbookName(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return lower.endsWith('.xlsx') || lower.endsWith('.xlsm');
}

/** The same content as the active room list Stand: nothing changes, and that is said. */
export function sameContentOf(
  stands: readonly SourceStand[],
  checksum: string,
): SameContent | null {
  const active = activeStand(stands, { kind: 'raumliste' });
  if (active?.checksum !== checksum) return null;
  return {
    kind: 'same',
    standId: active.id,
    lastStand: {
      source: { kind: 'raumliste' },
      outcome: 'same',
      standId: active.id,
      text: SAME_CONTENT_TEXT,
    },
    toast: { title: 'Inhaltlich gleich', text: SAME_CONTENT_TEXT },
  };
}

/**
 * A file refused before it is read: an old GAEB format with the sentence `formatHint` gave for
 * it, or a file whose name is no table this app reads.
 */
export function refusalOf(fileName: string, formatHint: string | null): RoomListRefusal | null {
  // GAEB 90/2000 are recognised and refused with the reason: their specification is not public,
  // so nothing is guessed from them.
  if (formatHint)
    return {
      kind: 'refused',
      reason: 'old-gaeb',
      toast: { title: 'Format erkannt, nicht lesbar', text: formatHint },
    };
  const lower = fileName.toLowerCase();
  if (!isWorkbookName(fileName) && !lower.endsWith('.csv') && !lower.endsWith('.txt')) {
    return {
      kind: 'refused',
      reason: 'not-a-table',
      toast: { title: 'Noch nicht lesbar', text: `${fileName}: .xlsx und .csv werden gelesen.` },
    };
  }
  return null;
}

/**
 * The rows, the header, the mapping and the rooms of a file that passed `refusalOf`. Throws what
 * the readers throw; `failureToastOf` says it.
 */
export function roomListRead(input: RoomListInput): RoomListRead | RoomListRefusal {
  const { fileName, bytes, project, settings, profiles } = input;
  const isWorkbook = isWorkbookName(fileName);

  // Both readers end at the same place: rows of text, German-formatted.
  let rows: string[][];
  let origin: string;
  if (isWorkbook) {
    const sheet = pickSheet(readXlsx(bytes));
    rows = sheet.rows;
    origin = `Tabellenblatt „${sheet.name}"`;
  } else {
    const read = readCsv(bytes);
    rows = read.rows;
    origin = `${read.encoding}, Trennzeichen „${read.delimiter}"`;
  }

  if (rows.length < 2) {
    return {
      kind: 'refused',
      reason: 'empty',
      toast: { title: 'Datei leer', text: 'Die Datei enthält keine Tabelle.' },
    };
  }

  // Our own takeoff template coming back: the columns are known, so nothing is guessed. The
  // marker sits above the header row, where the header detection already skips it.
  const ownTemplate = recogniseTemplate(rows);

  const found = detect(rows, [...ROOM_FIELDS]);
  const table = toTable(rows, found.headerRow);

  // Order of preference: our own template (we wrote the header), then a remembered profile (a
  // human checked it once), then detection.
  const profile = ownTemplate ? null : bestProfile(profiles, table.header);
  const mapping = ownTemplate
    ? mappingFromTemplate(fullTemplate(settings.rules, settings.units), table.header)
    : profile
      ? applyProfile(profile, table.header, found.mapping)
      : found.mapping;

  // A list measured against other deduction rules does not fit this state. Worth saying, not
  // worth refusing: the planner decides.
  const staleRules =
    ownTemplate !== null &&
    ownTemplate.ruleStamp !== fullTemplate(settings.rules, settings.units).meta.ruleStamp;

  const parsed = roomsRead(table, mapping, settings);
  const summary = detectionSummary(mapping);
  const base = project ?? emptyProject(fileName.replace(/\.[^.]+$/, ''));

  return {
    kind: 'read',
    fileName,
    isWorkbook,
    origin,
    headerRow: found.headerRow,
    table,
    mapping,
    ownTemplate,
    profile,
    staleRules,
    rooms: parsed.rooms,
    warnings: parsed.warnings,
    summary,
    base,
  };
}

/** The project log after a read: the Stand's line, the import, the mapping and a stale rule stamp. */
function logAfter(read: RoomListRead, applied: StandApplied, now: () => string): Project['log'] {
  const { base, fileName, ownTemplate, profile, summary } = read;
  let log = appendLog(
    applied.log ? appendLog(base.log, applied.log.kind, applied.log.text, now()) : base.log,
    'import',
    `Raumliste importiert: ${fileName} · ${read.rooms.length} Räume · ${read.origin}, Kopfzeile ${read.headerRow + 1}`,
    now(),
  );
  log = appendLog(
    log,
    'mapping',
    ownTemplate
      ? `Eigene Messliste erkannt (${ownTemplate.version}, Regelstand ${ownTemplate.ruleStamp}) — Spalten übernommen, nicht geraten`
      : profile
        ? `Zuordnung aus Profil „${profile.name}" übernommen`
        : `Spalten erkannt: ${summary.mapped} zugeordnet, ${summary.needsCheck} zu prüfen`,
    now(),
  );
  if (read.staleRules) {
    log = appendLog(
      log,
      'mapping',
      'Die Vorlage wurde gegen einen anderen Regelstand erzeugt. Mengen bitte gegen die aktuellen Abzugsregeln prüfen.',
      now(),
    );
  }
  return log;
}

/** The toast after a read: a template says where its columns came from, any other list its mapping. */
function readToastOf(read: RoomListRead): ImportToast {
  const { ownTemplate, summary } = read;
  return {
    title: ownTemplate ? 'Messliste gelesen' : 'Raumliste gelesen',
    text: ownTemplate
      ? `${read.rooms.length} Räume · Spalten aus der Vorlage${read.staleRules ? ' · anderer Regelstand' : ''}`
      : `${read.rooms.length} Räume · ${summary.mapped} Spalten zugeordnet${
          summary.needsCheck > 0 ? `, ${summary.needsCheck} zu prüfen` : ''
        }`,
  };
}

/** What the store writes after a read with its Stand applied, and the toast it shows then. */
export function roomListWritesOf(
  read: RoomListRead,
  settings: StoreState['settings'],
  applied: StandApplied,
  links: WriteLinks,
): RoomListWrites {
  const { base, fileName } = read;
  const log = logAfter(read, applied, links.now);
  return {
    patch: {
      screen: 'app',
      project: {
        ...base,
        module: flaechenManifest.key,
        sourceFile: fileName,
        rooms: read.rooms,
        mapping: read.mapping,
        settings: settings as unknown as Record<string, unknown>,
        inputs: [
          recordInput({
            id: links.inputId(),
            fileName,
            kind: read.isWorkbook ? 'xlsx' : 'csv',
            importedAt: links.now(),
            // A workbook is binary: the checksum is taken over the bytes either way.
            checksum: links.checksum,
            byteLength: links.byteLength,
          }),
          ...base.inputs,
        ],
        log,
        stands: applied.stands,
      },
      lastStand: applied.notice,
      sourceTable: read.table,
      rooms: read.rooms,
      warnings: read.warnings,
      section: 'workflow',
      openBlock: 'liste',
      flowStep: 2,
      dirty: true,
      saved: false,
    },
    toast: readToastOf(read),
  };
}

/** The toast for a file a reader could not read. */
export function failureToastOf(error: unknown): ImportToast {
  return {
    title: error instanceof XlsxError ? 'Excel-Datei nicht lesbar' : 'Import fehlgeschlagen',
    text: error instanceof Error ? error.message : 'Die Datei konnte nicht gelesen werden.',
  };
}
