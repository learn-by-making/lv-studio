import {
  type ChangesSince,
  changesSince,
  existingFor,
  lineageOf,
  markSent,
  originOf,
  outputFileName,
  recordInput,
  recordOutput,
  serializeLineage,
  sha256,
  summarise,
} from '@lv-studio/archive';
import {
  type ComponentCatalogue,
  catalogueSummary,
  confirmCatalogue,
  DEMO_DOCUMENT_NAME,
  demoCatalogue,
  demoDocument,
  readDocument,
  toRequirement,
} from '@lv-studio/bauteilvorgaben';
import {
  manifest as bimManifest,
  DEMO_IFC,
  DEMO_IFC_FILE,
  defaultFields,
  type ElementField,
  type ElementFilter,
  elementFields,
  elementTable,
  elementTypes,
  extractRoomData,
  type IfcElementType,
  type MappedRooms,
  mapSpacesToRooms,
  parseSpf,
  type RoomDataFile,
  type SpfModel,
  typeLabel,
} from '@lv-studio/bim';
import {
  type CheckResult,
  type CheckRuleKey,
  type CheckRules,
  defaultCheckRules,
  setCheckRule,
} from '@lv-studio/check';
import {
  type ApplyReport,
  appendLog,
  reasonText,
  appendStand,
  applyRuleSet,
  applyUpdate,
  breakdownFileName,
  type Decision,
  type GenerationResult,
  type GonePosition,
  generateInto,
  EMPTY_SOURCE_VALUES,
  logToCsv,
  manualPosition,
  rememberStep,
  nextHistoryId,
  ProjectFormatError,
  parseRuleSet,
  planUpdate,
  type SourceValuesState,
  quantityBreakdownCsv,
  sourceValueSnapshot,
  type RecentProject,
  RuleSetError,
  resetOverride,
  ruleSetFileName,
  ruleSetSummary,
  type SaveMode,
  serialiseRuleSet,
  setOverride,
  toRuleSet,
  type UpdatePlan,
  historyStep,
} from '@lv-studio/core';
import {
  choicesFor,
  DEMO_DOOR_FILE,
  DEMO_DOOR_MAPPING,
  DEMO_FILE_V1,
  DEMO_FILE_V2,
  DEMO_FIXTURE_FILE,
  DEMO_FIXTURE_MAPPING,
  DEMO_MAPPING,
  DEMO_PROJECT_NAME,
  defaultPrices,
  defaultRules,
  defaultTemplates,
  defaultUnits,
  demoDoorTable,
  demoFixtureTable,
  demoTableV1,
  demoTableV2,
  FINISH_LABEL,
  manifest as flaechenManifest,
  generate,
  MEASURES,
  type MeasureKey,
  measureFor,
  type PriceSet,
  parseDoors,
  parseFixtures,
  parseRooms,
  type RelationUnits,
  type RuleKey,
  type RuleSet,
  reconcileDoors,
  reconcileFixtures,
  type SourceTable,
  type TemplateSet,
  TRADES,
  type TradeKey,
  takeoffBrief,
  type UnitSet,
  unconfirmedCount,
} from '@lv-studio/flaechen';
import { exportGaeb, type GaebPhase, type GaebVersion } from '@lv-studio/gaeb';
import {
  applyProfile,
  bestProfile,
  createProfile,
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
  chooseOption,
  demoServices,
  type Service,
  servicesSummary,
  writeText,
} from '@lv-studio/leistungsfaecher';
import {
  DEMO_DOOR_LIST_FILE,
  DEMO_EQUIPMENT_FILE,
  demoDoorList,
  demoEquipmentList,
  detectionSentence,
  detectList,
  generateFromList,
  kindById,
  type ListKind,
  type ListSettings,
  mapColumns,
} from '@lv-studio/list-lv';
import {
  activeStand,
  type BuildingOpening,
  type ColumnMapping,
  countConflicts,
  countManualChanges,
  emptyProject,
  eur,
  type Fixture,
  netTotal,
  type OutputPurpose,
  type OutputRecord,
  type OverridableField,
  withoutAnyPrice,
  type OzMask,
  type Position,
  type Project,
  type Room,
  SCHEMA_VERSION,
  type SourceRef,
  specialKindsText,
  type Title,
  countSpecialKinds,
} from '@lv-studio/lv-model';
import { lvJson } from '@lv-studio/lv-export';
import {
  type ComponentMapping,
  confirmFactors,
  DEMO_WALL_FILE,
  type DerivedColumn,
  demoWallList,
  type FactorTable,
  guessColumns,
  mappingFrom,
  mappingSentence,
  proposeFactors,
  type QuantityColumn,
  setFactor,
} from '@lv-studio/mengenfaecher';
import type { ConfirmableValue, ProposalResult, Warning } from '@lv-studio/module-api';
import { buildLvPdf } from '@lv-studio/pdf';
import {
  coverSheet,
  demoProjectInfo,
  missingFor,
  type ProjectInfo,
  projectSummary,
  projectTitle,
} from '@lv-studio/projekt';
import {
  buildTemplate,
  mappingFromTemplate,
  recogniseTemplate,
  type TakeoffTemplate,
  templateConvention,
  templateCsv,
  templateInstructions,
  templateJson,
} from '@lv-studio/template';
import {
  demoBlocks,
  demoTopics,
  generatedBlocks,
  notesSummary,
  type ProjectFacts,
  type TextBlock,
  type Topic,
  type TopicCatalogue,
} from '@lv-studio/vorbemerkungen';
import { tableToCsv, tableToPdf } from '@lv-studio/wandler';
import {
  addBlock,
  type Family,
  type PortKind,
  blockById,
  type Connection,
  connect,
  connectionProblem,
  defaultWorkflow,
  addPorts,
  editPlugs,
  type PlugEdit,
  type PlugEnd,
  plugConnection,
  settlePlugs,
  expand,
  blockWithId,
  disconnect,
  validPath,
  hasBlock,
  pathNames,
  PORT_NAME,
  instanceLabel,
  type NodePosition,
  setPosition,
  workflowAtPath,
  changeWorkflowAtPath,
  collapse,
  type RunReport,
  removeBlock,
  runSummary,
  runWorkflow,
  valuesOf,
  type Workflow,
  mainLvBlock,
  reportId,
  type BlockInstance,
  isKindGraph,
  nextInstanceIdIn,
  workflowKindOf,
  WORKFLOW_NODE_ID,
  blockAt,
  changedSince,
  neededFor,
  retiredRefusal,
} from '@lv-studio/workflow';
import { create } from 'zustand';
import { frozenBundleOf, useRunProgress } from './frozen-output.js';
import { type LvBasis, type WorkState, workStateFields, projectWithWorkState } from './work-state.js';
import { OUTPUT_FORMATE, type OutputPrepared, outputFromRun, isOutputBlock } from './output.js';
import { download, downloadBytes } from './download.js';
import { gaebQuantityGate, type MissingQuantity, missingQuantityReason } from './gaeb-gate.js';
import { blockFingerprints } from './node-state.js';
import { blockInsertIn } from './kette.js';
import { estimateFillsOf, keepEstimateFills, keepEstimateProposals } from './estimate-marks.js';
import type { LvWithFills } from './price-fill.js';
import {
  type LvActionsState,
  lvActions,
  sourceValuesAfterGenerierung,
  STANDARD_LV_OPTIONS,
  sumsRuleNow,
} from './lv-actions.js';
import { type M3State, m3Actions } from './m3/index.js';
import type { StackAccess } from './m3/typen.js';
import {
  type OwnBlocksState,
  ownBlocksActions,
  ownRunsFrom,
} from './m4/own-blocks.js';
import { type AvaComparisonState, avaComparisonActions } from './m5/ava-comparison.js';
import { type AvaExchangeState, avaExchangeActions } from './m5/ava-exchange.js';
import { type FormSheetsState, formSheetsActions } from './m6/form-sheets.js';
import { type ConstructionState, constructionActions } from './m7/construction.js';
import { type PriceDatabaseState, priceDatabaseActions } from './m6/price-database.js';
import { type ModuleActionsState, moduleActions } from './module-actions.js';
import { type TypingModeState, typingActions } from './typing-mode.js';
import { type CheckMarksState, checkMarkActions, withDuplicatesSettled } from './check-marks.js';
import { type FiledFile, buildRunners, checkResultsOf, generatedLvs, type IfcModelSource } from './runners.js';
import { hasModuleResults, moduleResultsOf } from './runners-module.js';
import { BrowserStorage } from './storage/browser.js';
import { ProjectFolder, projectFolder } from './storage/folder.js';
import { fileLoadedInput, folderHooks, type PlacedOutput } from './folder-hooks.js';
import { graphLockProblem } from './graph-lock.js';
import { APP_VERSION } from './version.js';
import {
  fingerprintFilesNow,
  projectWithStands,
  remapped,
  standsWithFirst,
  roomsRead,
  SAME_CONTENT_TEXT,
  type StandApplied,
  standApply,
  type StandStep,
  type StandsState,
  standLoadOf,
  standsActions,
  stepBytes,
} from './stands.js';
import { lvStaleOf, projectForRecord, type SourceLoaded, settlePending, sourceLoadedWith, staleExportQuestion } from './source-loaded.js';

/**
 * Application state.
 *
 * The project is the single artifact that gets saved; everything else here is
 * view state that may be thrown away. Actions call into @lv-studio/core rather
 * than reimplementing merge, lock or update rules, so the UI cannot drift from
 * the tested behaviour.
 */

export type Screen = 'start' | 'app';
export type ActiveModule = 'flaechen' | 'bim';
export type FlowStep = 1 | 2 | 3 | 4;

/** The sections of the left rail. */
export type Section =
  | 'projekte'
  | 'workflow'
  | 'ergebnisse'
  | 'pruefung'
  | 'baukasten'
  | 'einstellungen'
  | 'hilfe';

export type EditorView = 'graph' | 'liste';

/**
 * Layout presets from the Layout settings screen. They change how much of the
 * workspace the planner sees at once, not what it contains.
 */
export type LayoutPreset = 'standard' | 'navigation' | 'alltag' | 'lv' | 'lesen';

export interface LayoutShape {
  /** Rail: full labels, icons only, or hidden. */
  rail: 'voll' | 'schmal' | 'aus';
  /** Show the workflow chain above the open block. */
  chain: boolean;
  /** Show the title tree beside the LV table. */
  tree: boolean;
  /** Show the details panel beside the LV. */
  details: boolean;
}

export const LAYOUT_PRESETS: Record<LayoutPreset, LayoutShape> = {
  standard: { rail: 'voll', chain: true, tree: true, details: true },
  navigation: { rail: 'voll', chain: true, tree: true, details: false },
  alltag: { rail: 'schmal', chain: true, tree: true, details: true },
  lv: { rail: 'schmal', chain: false, tree: true, details: true },
  lesen: { rail: 'aus', chain: false, tree: false, details: true },
};
export type Tab = 'module' | 'log' | 'appearance' | 'about';
export type LvView = 'tree' | 'table';
export type LvFilter = 'all' | 'manual' | 'new' | 'removed' | 'conflict';
export type AppTheme = 'orbit' | 'klar' | 'typo' | 'weich';
export type Mode = 'light' | 'dark';
export type ExportFormat = 'x83' | 'x81' | 'x82' | 'csv' | 'pdf';

export interface Settings {
  rules: RuleSet;
  prices: PriceSet;
  templates: TemplateSet;
  /** Which measure each position is billed in. */
  units: UnitSet;
  /** Same, for the relation positions. Empty means each one's default. */
  relationUnits: RelationUnits;
}

export interface Toast {
  id: number;
  title: string;
  sub?: string;
}

export interface UnlockRequest {
  positionKey: string;
  field: OverridableField;
}

export interface ExportState {
  format: ExportFormat;
  version: GaebVersion;
  titles: Record<string, boolean>;
  sourceRefs: boolean;
  /** Why this file is being produced — it decides where it is kept. */
  purpose: OutputPurpose;
  /** PDF only: an LV goes out blank for tendering or priced for an estimate. */
  pdfPrices: boolean;
  /** PDF only: VAT in percent for the gross total. */
  pdfVat: number;
  /** Who it goes to, for `versendet`. */
  recipient: string;
  /** Which tool it is meant for, for `schnittstelle`. */
  tool: string;
  /** GAEB only: write it although positions have no quantity — for this export, never kept. */
  allowMissingQuantity?: boolean;
  /** Write it although the LV is not current: asked once, for this export, never kept. */
  allowStale?: boolean;
}

export interface UpdateState {
  stage: 'pick' | 'preview';
  table?: SourceTable;
  fileName?: string;
  rooms?: Room[];
  warnings?: Warning[];
  result?: ProposalResult;
  plan?: UpdatePlan;
  decisions: Record<string, Decision>;
}

const MODULE_OPTIONS = { moduleKey: flaechenManifest.key };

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

/** One adapter for the whole session; it holds the open file handle. */
/** German labels for the retention classes, used in the log and the UI. */
export const PURPOSE_LABEL: Record<OutputPurpose, string> = {
  arbeitsstand: 'Arbeitsstand',
  versendet: 'versendet',
  schnittstelle: 'Schnittstelle',
};

const TEMPLATE_TITLE = 'Flächengewerke';

/**
 * The parts a takeoff template consists of.
 *
 * Four files rather than one, because they go to four different places: the
 * table to the person measuring, the instructions to whoever has to understand
 * it, the column list to a measuring tool, the JSON back into an app. Each is
 * the same knowledge in the form its reader can use.
 */
export type TemplatePart = 'tabelle' | 'anleitung' | 'konvention' | 'json';

export const TEMPLATE_PARTS: Record<
  TemplatePart,
  {
    label: string;
    extension: string;
    mime: string;
    purpose: string;
    render: (template: TakeoffTemplate) => string;
  }
> = {
  tabelle: {
    label: 'Tabelle',
    extension: 'csv',
    mime: 'text/csv;charset=utf-8',
    purpose: 'Zum Ausfüllen in Excel oder LibreOffice. Kommt ohne Spaltenraten zurück.',
    render: templateCsv,
  },
  anleitung: {
    label: 'Anleitung',
    extension: 'md',
    mime: 'text/markdown;charset=utf-8',
    purpose: 'Zum Lesen und Ausdrucken: was gemessen wird, wie es geschrieben wird, warum.',
    render: templateInstructions,
  },
  konvention: {
    label: 'Spaltenkonvention',
    extension: 'txt',
    mime: 'text/plain;charset=utf-8',
    purpose: 'Die Spaltennamen für ein Messwerkzeug (Bluebeam, QGIS) zum Anlegen.',
    render: templateConvention,
  },
  json: {
    label: 'Schema',
    extension: 'json',
    mime: 'application/json;charset=utf-8',
    purpose: 'Das erwartete Schema, maschinenlesbar — für ein anderes Werkzeug.',
    render: templateJson,
  },
};

/**
 * A template over every trade.
 *
 * Used as the label-to-field key when one of our own templates comes back: it
 * contains every column the module could ever ask for, so a returned file maps
 * whatever subset it carries. Also the source of the rule fingerprint a
 * returned file is compared against.
 */
/**
 * The BIM block's model as the runners see it, with its file text where the app still has it —
 * „IFC → Tabelle" and the IFC-Ansicht read the text, so a model wired into them works (0058).
 */
function ifcModelOfBim(
  name: string,
  model: NonNullable<BimState['model']>,
  source: { name: string; text: string } | null,
): IfcModelSource {
  return source && source.name === name ? { name, model, text: source.text } : { name, model };
}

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

const storage = new BrowserStorage();

/**
 * The optional project folder (per project, `project-folder.ts`). What the store produces
 * goes there through `placeOutput`, else it is a download.
 */
const folder = projectFolder;

/**
 * A produced file: into the open project's folder when one is connected (an LV file into
 * `<Gewerk>/1_Ausschreibung/LV/<Datum_Fassung>/`, a rule set or the Messliste into
 * `…/Mengenermittlung`), else — or when writing there failed — a download, as before. Where it went.
 */
async function placeOutput(
  place: 'lv' | 'mengenermittlung',
  fileName: string,
  content: string | Uint8Array,
  mime: string,
): Promise<PlacedOutput | null> {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
  const placed = folderHooks.connected?.() ? ((await folderHooks.fileOutput?.(place, fileName, bytes)) ?? null) : null;
  if (!placed) downloadBytes(fileName, content, mime);
  return placed;
}

/** `herkunft.json` beside a placed output, from the project as it is now. */
async function placeLineage(placed: PlacedOutput | null, project: Project, at: string): Promise<void> {
  if (placed) await folderHooks.fileLineage?.(placed.path, serializeLineage(lineageOf(project, at)));
}

let outputCounter = 0;
function nextOutputId(): string {
  outputCounter += 1;
  return `o-${Date.now().toString(36)}-${outputCounter}`;
}

function now(): string {
  return new Date().toISOString();
}

/**
 * What a GAEB export says about Positionsarten it cannot write. The exporter
 * is unvalidated and the elements for Bedarf / Wahl / Zulage / Stundenlohn /
 * Ausführungsbeschreibung / Hinweistext / Dokument are an open question
 * (docs/open-questions-gaeb.md), so every such position goes out as a plain
 * item — and the export says so, **listing every position by kind** (0047),
 * instead of leaving it to luck.
 */
export function positionKindNotExportiert(positions: readonly Position[]): string {
  const n = countSpecialKinds(positions);
  if (n === 0) return '';
  return `${n} ${n === 1 ? 'Position hat' : 'Positionen haben'} eine Positionsart, die nicht in GAEB geschrieben wird – dort als Normalposition: ${specialKindsText(positions)}`;
}

/** A file the Export-Station makes for an LV, before it is written. */
export interface StationsFile {
  content: string | Uint8Array;
  label: string;
  extension: string;
  kind: string;
  mime: string;
  /** First warning, for the toast. */
  note: string;
  /** What the GAEB file cannot say about Positionsarten, for the log; empty otherwise. */
  withoutKind: string;
}

/** A GAEB file the gate stopped: the positions without quantity, nothing written. */
export interface StationsBlocked {
  blocked: MissingQuantity[];
}

/**
 * The Export-Station's file for an LV: GAEB X81/X82/X83, the LV-PDF, the Mengenermittlung as CSV.
 * One builder for the station (`runExport`) and the Ausgabe-Bausteine (`ausgabeSchreiben`) —
 * the same LV gives the same bytes, whichever button wrote it. A GAEB file of an LV with positions
 * without quantity is not made unless `allowMissingQuantity` (`gaebQuantityGate`).
 */
export function stationsFile(
  lv: { titles: readonly Title[]; positions: readonly Position[] },
  project: Pick<Project, 'info' | 'name'>,
  o: {
    format: ExportFormat;
    version: GaebVersion;
    sourceRefs: boolean;
    pdfPrices: boolean;
    pdfVat: number;
    stamp: Date;
    summenRegel: ReturnType<typeof sumsRuleNow>;
    allowMissingQuantity?: boolean;
    /** The project's OZ mask, so the GAEB file declares the right levels. */
    mask?: OzMask;
  },
): StationsFile | StationsBlocked {
  const blocked = gaebQuantityGate(lv.positions, o.format, o.allowMissingQuantity);
  if (blocked) return { blocked };
  const positions = [...lv.positions];
  const titles = [...lv.titles];
  if (o.format === 'pdf') {
    const pdf = buildLvPdf(
      titles.map((entry) => ({ oz: entry.key, name: entry.name })),
      positions,
      {
        projectName: projectTitle(project.info, project.name),
        // No master data, no cover sheet — rather than a sheet of headings
        // with nothing after them, which reads as a document somebody forgot
        // to finish.
        cover:
          Object.keys(project.info).length === 0
            ? undefined
            : { ...coverSheet(project.info), beschreibung: project.info.beschreibung },
        withPrices: o.pdfPrices,
        vat: o.pdfVat,
        date: o.stamp,
        producer: `LV-Studio ${APP_VERSION}`,
        sumRule: o.summenRegel,
      },
    );
    return {
      content: pdf.bytes,
      label: o.pdfPrices ? 'LV_PDF_bepreist' : 'LV_PDF_blanko',
      extension: 'pdf',
      kind: 'pdf',
      mime: 'application/pdf',
      note: pdf.unpriced.length > 0 ? `${pdf.unpriced.length} Position(en) ohne Preis gedruckt` : '',
      withoutKind: '',
    };
  }
  if (o.format === 'csv') {
    return {
      content: quantityBreakdownCsv(positions),
      label: 'Mengenermittlung',
      extension: 'csv',
      kind: 'csv',
      mime: 'text/csv;charset=utf-8',
      note: '',
      withoutKind: '',
    };
  }
  // X81 (Leistungsbeschreibung) and X83 without prices, X82 with: one exporter.
  const phase: GaebPhase = o.format === 'x81' ? '81' : o.format === 'x83' ? '83' : '82';
  // Only the name, which `<BoQInfo><Name>` already carries. The master
  // data has more that GAEB has a place for — award number, client,
  // deadline — but the exporter is unvalidated and its element names are
  // not something to add from memory. Written down in
  // docs/open-questions-gaeb.md instead of guessed at here.
  const result = exportGaeb(positions, titles, {
    projectName: projectTitle(project.info, project.name),
    phase,
    version: o.version,
    includeSourceReferences: o.sourceRefs,
    programSystem: `LV-Studio ${APP_VERSION}`,
    ...(o.mask ? { mask: o.mask } : {}),
  });
  // The Positionsart has no element in the unvalidated exporter: every
  // position goes out as a plain item. Said per export, never silently.
  const withoutKind = positionKindNotExportiert(positions);
  const warning = (result.warnings[0] as string | undefined) ?? '';
  return {
    content: result.xml,
    label: `LV_X${phase}`,
    extension: `x${phase}`,
    kind: `x${phase}`,
    mime: 'application/xml;charset=utf-8',
    note: withoutKind ? (warning ? `${warning} · ${withoutKind}` : withoutKind) : warning,
    withoutKind,
  };
}

/** What `exportSchreiben` writes: a finished file and the words for the log and the toast. */
export interface ToWritingFile {
  fileName: string;
  content: string | Uint8Array;
  mime: string;
  /** `x83`, `pdf`, `xlsx` … — the output record's kind. */
  kind: string;
  /** The middle of the log line, e.g. „X83 · 120 Positionen“. */
  what: string;
  /** Appended to the log line (the Positionsart sentence of a GAEB file). */
  extra?: string;
  /** Appended to the toast. */
  note?: string;
}

/** The BIM state of a store with no model read. */
function emptyBim(): BimState {
  return {
    data: null,
    mapped: null,
    error: null,
    model: null,
    fileName: null,
    types: [],
    pickedType: null,
    fields: [],
    pickedFields: [],
    filters: [],
    includeUnclear: false,
    planStorey: null,
    planRoom: null,
  };
}

/** The field in an undo label („Langtext 1.01.0010"). */
const FIELD_WORD: Record<string, string> = { shortText: 'Kurztext', longText: 'Langtext', quantity: 'Menge', unit: 'Einheit' };

/** The project with one more undo step: the LV before and after a manual-layer change. */
function withStep(before: Project, edited: Project, label: string): Project {
  // A „Duplikat“ mark goes with the first change of its position (gbn/22).
  const after = withDuplicatesSettled(before, edited, now());
  return {
    ...after,
    history: rememberStep(
      before.history,
      historyStep(
        { titles: before.titles, positions: before.positions },
        { titles: after.titles, positions: after.positions },
        label,
        now(),
      ),
    ),
  };
}

function defaultSettings(): Settings {
  return {
    rules: defaultRules(),
    prices: defaultPrices(),
    templates: defaultTemplates(),
    units: defaultUnits(),
    relationUnits: {},
  };
}

/** Read settings out of a loaded project, falling back per key rather than wholesale. */
export function settingsFrom(project: Project): Settings {
  const stored = project.settings as Partial<Settings>;
  const fallback = defaultSettings();
  return {
    rules: { ...fallback.rules, ...(stored.rules ?? {}) },
    prices: { ...fallback.prices, ...(stored.prices ?? {}) },
    templates: { ...fallback.templates, ...(stored.templates ?? {}) },
    // A project saved before units were choosable has no `units` key and gets
    // today's defaults — which are the units it already had. No migration.
    units: { ...fallback.units, ...(stored.units ?? {}) },
    relationUnits: { ...fallback.relationUnits, ...(stored.relationUnits ?? {}) },
  };
}

/** What `regenerateNotes` did: written, or refused with the reason. */
export type NotesRegenerated = { ok: true } | { ok: false; reason: string };

/** Why `regenerateNotes` left the generated blocks as they are. */
export const NOTES_LV_STALE =
  'Das LV ist nicht aktuell: die erzeugten Bausteine bleiben, wie sie sind, bis das LV aktualisiert ist.';
const NOTES_WITHOUT_PROJECT = 'Kein Projekt geöffnet.';

export interface BimState {
  /** What the reader got out of the model. */
  data: RoomDataFile | null;
  /** The rooms it maps to, with the provenance of every value. */
  mapped: MappedRooms | null;
  /** Why reading failed, in the planner's words. */
  error: string | null;
  /**
   * The parsed model, kept so the takeoff can read any type without re-parsing.
   *
   * It stays out of the project file on purpose: a `.gbn` records what was
   * taken from a model, not the model. The IFC file is the architect's
   * document and belongs where it was.
   */
  model: SpfModel | null;
  fileName: string | null;
  /** Every listable type in the model, most common first. */
  types: IfcElementType[];
  /** The type the takeoff is on. */
  pickedType: string | null;
  /** Parameters that type actually has, with how complete each one is. */
  fields: ElementField[];
  /** The columns ticked for the list, in the order they were discovered. */
  pickedFields: string[];
  /**
   * Which elements the list is about.
   *
   * Selection, not filtering: it decides what the list *covers*, and it is the
   * only place in the chain where the set can shrink. „Listen → LV" evaluates
   * what arrives and never sorts anything out, so a quantity can only ever be
   * short for a reason recorded here.
   */
  filters: ElementFilter[];
  /** Take along the elements no criterion could judge. Off by default. */
  includeUnclear: boolean;
  /** Which storey the plan shows; `null` means the first one with a plan. */
  planStorey: string | null;
  /** The room clicked in the plan, so the drawing and the detail line agree. */
  planRoom: string | null;
}

/** The whole store state, for pure helpers that read it (`arbeitsstandAus`, `faktenAusStore`). */
export type StoreState = State;

interface State
  extends LvActionsState,
    ModuleActionsState,
    TypingModeState,
    CheckMarksState,
    M3State,
    OwnBlocksState,
    AvaExchangeState,
    AvaComparisonState,
    PriceDatabaseState,
    FormSheetsState,
    ConstructionState,
    StandsState {
  /**
   * Put a room list's table through the room reading with a mapping (the room list's adopt path, the
   * one `importSourceFile` and going back to a Stand share); the Stände take `step`. Does not run
   * the chain.
   */
  roomTableAdopt: (table: SourceTable, mapping: ColumnMapping[], fileName: string, step: StandStep) => StandApplied;
  /**
   * The project stack, as far as the engine may touch it (0040). Set by
   * `stapel-store.ts` when it loads; null when the engine runs without a stack.
   */
  stackAccess: StackAccess | null;
  screen: Screen;
  section: Section;
  /** The composed workflow and which of its blocks is open on the workspace. */
  workflow: Workflow;
  openBlock: string | null;
  /** The "Workflow anpassen" editor, shown over the workspace. */
  editorOpen: boolean;
  editorView: EditorView;
  selectedBlock: string | null;
  selectedConnection: Connection | null;
  /** The "Baustein hinzufügen" side panel on the workspace. */
  addPanelOpen: boolean;
  /** Pending connection start in the graph editor. */
  connectFrom: string | null;
  catalogueQuery: string;
  catalogueFamily: Family | 'alle';
  catalogueSelected: string | null;
  layoutPreset: LayoutPreset;
  layout: LayoutShape;
  activeModule: ActiveModule;
  bim: BimState;
  project: Project | null;
  settings: Settings;
  rooms: Room[];
  warnings: Warning[];
  sourceTable: SourceTable | null;
  flowStep: FlowStep;
  tab: Tab;
  view: LvView;
  filter: LvFilter;
  search: string;
  selected: string | null;
  collapsed: Record<string, boolean>;
  navOpen: boolean;
  dirty: boolean;
  saved: boolean;
  /** How this browser can persist: write back into a file, or download only. */
  saveMode: SaveMode;
  /** False when IndexedDB is unavailable — then there is no crash safety. */
  autosaveAvailable: boolean;
  recent: RecentProject[];
  /** Remembered column mappings, matched against a file's header. */
  profiles: MappingProfile[];
  /** The project folder, when the planner chose one. */
  folderName: string | null;
  folderSupported: boolean;
  /** An autosave found at startup, offered for recovery. */
  recovery: Project | null;
  busy: boolean;
  mode: Mode;
  appTheme: AppTheme;
  accent: string;
  background: string;
  unlockRequest: UnlockRequest | null;
  breakdownKey: string | null;
  /** What the last workflow run did — and, more usefully, did not do. */
  runReport: RunReport | null;
  /**
   * What every block looked like when `runReport` was made (`blockFingerprints`, by report
   * id): a block that differs now is out of date (↻). Null without a run.
   */
  runFingerprints: Record<string, string> | null;
  /**
   * The inputs loaded since the LV was last brought up to date: `sourceLoaded`
   * adds one when blocks behind it are left „veraltet“; a run that leaves nothing stale and gives
   * the main LV an output clears the list. Kept in the work state (`pendingSources`).
   */
  pendingSources: SourceRef[];
  /**
   * The source facts of the run that wrote the project's LV (`sourceFile`, `sourceRevision`): the
   * export record of an LV that is „veraltet“ names these, not inputs loaded afterwards. Only in
   * memory: null after opening, where the project's own facts are taken.
   */
  lvBasis: LvBasis | null;
  /**
   * The blocks (report ids) that read „veraltet“ when the project was saved with pending sources:
   * opening marks only these, so a block updated before saving stays current.
   * Read from the work state (`staleBlocks`); null when the file has none (then everything behind a
   * pending source is marked, as before). Not used once a run in this session made fingerprints.
   */
  savedStale: string[] | null;
  /**
   * The thresholds the Mengencheck compares against.
   *
   * Plausibility bands, not norms — they ship unconfirmed and the planner
   * confirms them per project, exactly like the deduction rules. Clearing one
   * switches its check off, and the result says so rather than reading as
   * „nothing found".
   */
  checkRules: CheckRules;
  /**
   * The component list the Mengenfächer block holds, and how it is read.
   *
   * `derived` is the part that needs a decision rather than a mapping: a m³
   * column the list does not have, obtained from a m² column and a thickness
   * that exists only inside the designation. Every factor in it is the
   * planner's, proposed and confirmed per designation — never per row and
   * never silently.
   */
  fansTable: SourceTable | null;
  fansFile: string | null;
  fansMapping: ComponentMapping | null;
  fansDerived: DerivedColumn[];
  fansNote: string;
  /**
   * The preliminary notes: the own blocks and the generated ones together.
   *
   * One list on purpose. A planner reorders and switches blocks on and off
   * without caring who wrote them, and a generated block that cannot be moved
   * below an own one would be a second-class citizen in its own document.
   * `origin` keeps them distinguishable where that matters.
   */
  notes: TextBlock[];
  /** The checklist of points the notes should answer. */
  topics: TopicCatalogue;
  /**
   * The service catalogue: Neben-, Besondere und Standardleistungen.
   *
   * One list, three kinds. The kind decides where an entry goes, and a
   * `neben` entry has no path to a position at all.
   */
  services: Service[];
  /** What a component type must be. Office property, like the rule set. */
  catalogue: ComponentCatalogue;
  /** What the last document reading found, and how much it could not read. */
  readResult: { found: number; skipped: number; skippedLines: string[]; document: string } | null;
  /** What the last run of the checks found, and which checks were applied. */
  checkResult: CheckResult | null;
  /** The finding the planner is looking at, so the LV can scroll to it. */
  openFinding: string | null;
  /** The door list the Türliste block holds, and what it disagrees about. */
  openings: BuildingOpening[];
  doorFile: string | null;
  /**
   * What matching the door list against the room book found.
   *
   * Kept apart from `warnings`, which holds what the last generation found and
   * is replaced on every run. A reconciliation finding that disappears the
   * moment someone presses „LV erzeugen" is worse than none — it was there
   * once, so nobody looks again.
   */
  doorWarnings: Warning[];
  /** The fixture list the Einbauten block holds, and what it could not use. */
  fixtures: Fixture[];
  fixtureFile: string | null;
  fixtureWarnings: Warning[];
  /** What reading the last rule set changed, and what it could not. */
  ruleSetReport: (ApplyReport & { name: string }) | null;

  /**
   * The „Listen → LV" block's state.
   *
   * A table, what kind of list it was taken to be, how its columns map, and —
   * the part that matters — what happens to each column: described in the
   * position, charged as a ZULAGE over a base value, or a position of its own.
   */
  listTable: SourceTable | null;
  listFile: string | null;
  listKind: ListKind | null;
  listMapping: ColumnMapping[];
  listSettings: ListSettings;
  listNote: string;
  exportState: ExportState | null;
  updateState: UpdateState | null;
  toasts: Toast[];
  /**
   * New source values still to acknowledge, and the snapshot taken before a
   * source change. Per project (folded into `arbeitsstand`).
   */
  sourceValues: SourceValuesState;
  /**
   * The IFC file last read, kept in memory only so `useStapel` can hand it
   * back to the Spur it belongs to. Never saved: a project records what was
   * taken from a model, not the model.
   */
  ifcSource: { name: string; text: string } | null;
  /** The model picks of a reopened project whose model is not loaded. */
  workStateBim: WorkState['bim'] | null;
  /** „IFC erneut laden …" after reopening a project that took data from a model; null once it is read. */
  ifcHint: string | null;

  startDemo: () => Promise<void>;
  newProject: () => void;
  loadProject: (project: Project, fileName: string) => void;
  closeProject: () => void;
  importSourceFile: (file: File) => Promise<void>;
  saveMappingProfile: (name: string) => void;
  openProjectFromFile: () => Promise<void>;
  saveProject: () => Promise<void>;
  saveProjectAs: () => Promise<void>;
  autosaveNow: () => Promise<void>;
  refreshRecent: () => Promise<void>;
  openRecentProject: (id: string) => Promise<void>;
  forgetRecentProject: (id: string) => Promise<void>;
  chooseFolder: () => Promise<void>;
  forgetFolder: () => Promise<void>;
  markOutputSent: (outputId: string, recipient: string) => Promise<void>;
  checkRecovery: () => Promise<void>;
  acceptRecovery: () => void;
  dismissRecovery: () => Promise<void>;
  renameProject: (name: string) => void;
  markSaved: () => void;

  setSection: (section: Section) => void;
  openBlockOnWorkspace: (instanceId: string | null) => void;
  setEditorOpen: (open: boolean) => void;
  setEditorView: (view: EditorView) => void;
  selectBlock: (instanceId: string | null) => void;
  selectConnection: (connection: Connection | null) => void;
  setAddPanelOpen: (open: boolean) => void;
  /**
   * Add a block and wire it where it obviously belongs. With `ebene` (the Baukasten's own adding)
   * on the level the Baukasten shows (`bkPfad`); without, on the top level, where a module that
   * adds a block expects it. In a graph of Workflow nodes (the LV track) a block always lands inside
   * a node, where a tab shows it: at the top level a page adds into the node of the open tab,
   * and the Baukasten's own adding is refused. Returns the refusal reason, or null.
   */
  addBlockToWorkflow: (definitionId: string, options?: { level?: boolean }) => string | null;
  /** Removing, wiring and moving happen on the level the Baukasten shows (`bkPfad`, 0058 D3). */
  removeBlockFromWorkflow: (instanceId: string) => void;
  startConnection: (instanceId: string | null) => void;
  /** With `port` only that wire (0058); without, every kind both blocks share. */
  finishConnection: (instanceId: string, port?: PortKind) => void;
  /** With `port` only that wire; without, every wire between the two blocks. */
  disconnectBlocks: (from: string, to: string, port?: PortKind) => void;
  /** Where the planner dropped a node on the Baukasten plane; saved with the workflow (0058). */
  nodeMove: (instanceId: string, pos: NodePosition) => void;
  /** The Workflow nodes the Baukasten has stepped into, outermost first; empty: the top level (0058). */
  kitPath: string[];
  /** Step into a Workflow node on the level shown. */
  kitIn: (instanceId: string) => void;
  /** Step out to a level: 0 is the top. */
  kitOut: (depth: number) => void;
  /** Put blocks of the level shown into one Workflow node; the reason when refused, else `null`. */
  kitCollapse: (ids: readonly string[], name: string) => string | null;
  /** Open a Workflow node on the level shown; the reason when refused, else `null`. */
  kitExpand: (instanceId: string) => string | null;
  /**
   * Inside a Workflow node: one more kind on its Eingang or Ausgang, so the node takes or gives it
   * outside (0058, D3 rest). The reason when refused, else `null`; logged.
   */
  kitPortAdd: (direction: 'eingang' | 'ausgang', kind: PortKind) => string | null;
  /**
   * The plugs of an Eingang or Ausgang on the level shown: add, remove a free one, rename, set
   * the number. The reason when refused, else `null`; logged.
   */
  kitPlugs: (blockId: string, edit: PlugEdit) => string | null;
  /**
   * A cable `from` → `to` of `kind` let go on a free plug: the plug takes the kind and shows its name. The
   * wire itself is made by the layout's connect action right after; the reason when refused.
   */
  kitPlugTake: (from: string, to: string, kind: PortKind, end: PlugEnd) => string | null;
  /** Show the level `pfad` (a block found on another level, 0058 D3 rest). */
  kitJump: (path: readonly string[]) => void;
  setCatalogueQuery: (query: string) => void;
  setCatalogueFamily: (family: Family | 'alle') => void;
  setCatalogueSelected: (id: string | null) => void;
  setLayoutPreset: (preset: LayoutPreset) => void;
  setLayoutShape: (patch: Partial<LayoutShape>) => void;

  goToStep: (step: FlowStep) => void;
  setTab: (tab: Tab) => void;
  setActiveModule: (module: ActiveModule) => void;
  /**
   * Read an IFC file; its Stand (name, time, checksum of the text, size) is written once the
   * checksum is there — await it. `restore` (a Spur's model read back in the session) writes none.
   */
  /**
   * Read an IFC model. `bytes`: the file as loaded, filed into the project folder; the
   * text is what is read. Without them the text's UTF-8 bytes are filed.
   */
  readIfc: (text: string, fileName: string, options?: { restore?: boolean; bytes?: Uint8Array }) => Promise<void>;
  loadDemoIfc: () => Promise<void>;
  /** The model's rooms (and openings) into the chain; only the blocks that read them run. */
  adoptBimRooms: () => Promise<void>;
  /** Change one service of the Leistungsfächer catalogue. */
  setService: (id: string, patch: Partial<Service>) => void;
  /** Pick one of a service's options; it decides the text and maybe the unit. */
  chooseServiceOption: (id: string, key: string) => void;
  /** Write a service's text by hand; this clears the chosen option. */
  writeServiceText: (id: string, text: string) => void;
  loadDemoServices: () => void;
  /** Change one component entry of the Bauteilvorgaben catalogue. */
  setCatalogue: (catalogue: ComponentCatalogue) => void;
  confirmCatalogueNow: () => void;
  loadDemoCatalogue: () => void;
  /** Read requirements out of a document into the catalogue. */
  readRequirements: (text: string, document: string) => void;
  loadDemoDocument: () => void;
  /** Change one text block of the preliminary notes. */
  setNote: (id: string, patch: Partial<TextBlock>) => void;
  /** Add an empty block the office fills in. */
  addNote: () => void;
  removeNote: (id: string) => void;
  /** Move a block up or down in the document. */
  moveNote: (id: string, by: -1 | 1) => void;
  /** Write the blocks LV-Studio can write about this project's own work. */
  /**
   * Refused (with the reason, also as a toast) while the LV is „veraltet“ (`lvStale`):
   * the generated blocks would name inputs the LV was not calculated from. `evenIfStale`: the
   * examples, which build their notes mid-chain as before.
   */
  regenerateNotes: (options?: { evenIfStale?: boolean }) => NotesRegenerated;
  /** Load the fictional demo library and its checklist. */
  loadDemoNotes: () => void;
  /** Change one point of the checklist. */
  setTopic: (key: string, patch: Partial<Topic>) => void;
  addTopic: () => void;
  removeTopic: (key: string) => void;
  /** Change one field of the project's master data. */
  setProjectField: (key: string, value: string) => void;
  /** Fill the master data with the fictional demo project. */
  /** The demo's project data; `patch` sets what differs in one example (Lindenhof: its Gewerk). */
  loadDemoProjectInfo: (patch?: Readonly<ProjectInfo>) => void;
  /** A component list into the Mengenfächer; `options.step` says what its Stand does (default: a load without bytes). */
  adoptComponentList: (table: SourceTable, fileName: string, options?: { step?: StandStep; mapping?: Record<string, unknown> }) => void;
  loadDemoWallList: () => void;
  /** Change one quantity column: its label, unit, parts or shares. */
  setFansQuantity: (column: string, patch: Partial<QuantityColumn>) => void;
  /** Tick or untick a property as one that separates positions. */
  toggleFansGroup: (property: string) => void;
  /** Add or remove a derived quantity, e.g. m³ from m² and a thickness. */
  addDerived: (from: string, by: string) => void;
  removeDerived: (label: string) => void;
  setDerivedFactor: (label: string, value: string, factor: number | null) => void;
  confirmDerivedFactors: (label: string) => void;
  setDerived: (label: string, patch: Partial<DerivedColumn>) => void;
  /** Run the Mengenfächer through the chain. */
  generateFansNow: () => Promise<void>;
  /** Change one check threshold; `null` switches that check off. */
  setCheckRule: (key: CheckRuleKey, value: number | null) => void;
  /** Put the Mengencheck into the chain and run it. */
  runCheckNow: () => Promise<void>;
  /** Open a finding: jump to its position in the LV. */
  openFindingAt: (id: string) => void;
  /** Put the takeoff on one IFC type and discover what it carries. */
  setBimType: (type: string) => void;
  /** Tick or untick one column of the element list. */
  toggleBimField: (key: string) => void;
  /** Every column, or back to the proposal. */
  setBimFields: (which: 'alle' | 'vorschlag' | 'keine') => void;
  /** Add an empty criterion to the selection. */
  addBimFilter: () => void;
  /** Change one criterion; an empty field removes it. */
  setBimFilter: (index: number, patch: Partial<ElementFilter>) => void;
  removeBimFilter: (index: number) => void;
  setBimIncludeUnclear: (on: boolean) => void;
  setPlanStorey: (storey: string) => void;
  setPlanRoom: (number: string) => void;
  /** Hand the element list to „Listen → LV". */
  adoptElementList: () => void;
  setMapping: (mapping: ColumnMapping[]) => void;
  confirmRule: (key: RuleKey) => void;
  confirmAllRules: () => void;
  /** `null` clears the value: the rule is then not applied at all. */
  setRuleValue: (key: RuleKey, value: number | null) => void;
  setPrice: (key: string, value: number | null) => void;
  /** Write the project's rule values out as a shareable file. */
  exportRuleSet: (name: string) => Promise<void>;
  /** Read a rule set file into the project's rule values. */
  importRuleSet: (file: File) => Promise<void>;
  /** Change the measure a position is billed in. Drops its unit price. */
  setUnit: (key: string, measure: MeasureKey) => void;
  /**
   * Walk the workflow and write whatever LV came out of it. With a `target` (a report id, ↻ on a
   * node): only it and what is stale before it run; the rest keeps the last run's output,
   * and the project's LV changes only when the main LV block ran. `force` (with a target, for
   * `sourceLoaded`): the target runs even when nothing about it changed, nothing else runs again,
   * and the project's LV is never written.
   */
  generateLv: (options?: { target?: string; showProgress?: boolean; force?: boolean }) => Promise<void>;
  /**
   * An input was loaded: the blocks that read it run again, on every level; what is
   * behind them reads „veraltet“; the LV stays. `sourceLoaded` in refresh.ts, `sourceLoadedWith`.
   */
  sourceLoaded: (source: SourceRef) => Promise<SourceLoaded>;
  /** Read any structured list into the „Listen → LV" block. */
  loadList: (file: File) => Promise<void>;
  /** Take a table that is already read, from a file or from the demo. */
  adoptList: (table: SourceTable, fileName: string, options?: { step?: StandStep; mapping?: ColumnMapping[]; listKind?: string }) => void;
  /** The two fictional demo lists: one recognised, one deliberately not. */
  loadDemoList: (which: 'tueren' | 'ausstattung') => void;
  /** Override what kind of list this is, when the proposal was wrong. */
  setListKind: (id: string) => void;
  /** Correct one column's mapping by hand. */
  setListColumn: (column: string, field: string) => void;
  /** Which fields and free columns make two rows the same position; `undefined` restores the default. */
  setListGroupBy: (keys: string[] | undefined) => void;
  /** Which field or free column is summed as the quantity; `undefined` counts rows. */
  setListQuantity: (key: string | undefined, unit?: string) => void;
  /** Turn the list into positions and hand them to the LV. */
  generateFromListNow: () => void;
  /** Load the fictional demo door list into the Türliste block; `sourceLoaded`, no LV run. */
  loadDemoDoors: () => Promise<void>;
  /** Load the fictional demo fixture list into the Einbauten block; `sourceLoaded`, no LV run. */
  loadDemoFixtures: () => Promise<void>;
  /** Change the measure a relation position is billed in. */
  setRelationUnit: (key: keyof RelationUnits, measure: MeasureKey) => void;

  setView: (view: LvView) => void;
  setFilter: (filter: LvFilter) => void;
  setSearch: (search: string) => void;
  select: (key: string | null) => void;
  toggleTitle: (title: string) => void;
  addManualPosition: () => void;

  requestUnlock: (request: UnlockRequest | null) => void;
  applyManualValue: (value: string | number, reason: string) => void;
  resetValue: (positionKey: string, field: OverridableField) => void;
  showBreakdown: (key: string | null) => void;

  openUpdate: () => void;
  loadUpdateSource: () => void;
  setDecision: (id: string, decision: Decision) => void;
  applyUpdateNow: () => void;
  closeUpdate: () => void;

  openExport: () => void;
  setExport: (patch: Partial<ExportState>) => void;
  /**
   * Writes the file of `exportState`; refuses a GAEB file with positions without quantity unless
   * overridden, and any file of an LV that is not current unless `allowStale`: then
   * `stale` is set and `reason` is the question to ask (`staleExportQuestion`).
   */
  runExport: () => Promise<{ ok: true } | { ok: false; reason: string; stale?: true }>;
  /**
   * Write a finished file the one way an export is written: into the folder for its purpose (else
   * a download), with its checksum and the project state in `outputs`, and a log line. The
   * Export-Station and the Ausgabe-Bausteine both end here. Returns where it went, or null
   * without a project.
   */
  exportWrite: (
    file: ToWritingFile,
    target?: { purpose: OutputPurpose; recipient?: string; tool?: string },
  ) => Promise<string | null>;
  /**
   * „Schreiben“ of an Ausgabe-Baustein: writes what its last run prepared, in the format of
   * its config, with the exporter the rest of the app uses. The only way such a block writes — a
   * run never does. A GAEB file with positions without quantity is refused (`missing` names them)
   * unless `allowMissingQuantity` is set for this one write.
   */
  outputWrite: (
    blockId: string,
    options?: { allowMissingQuantity?: boolean },
  ) => Promise<{ ok: true; text: string } | { ok: false; reason: string; missing?: MissingQuantity[] }>;
  closeExport: () => void;
  exportBreakdown: () => void;
  exportLog: () => void;

  /** Which trades the takeoff template should cover. */
  templateTrades: TradeKey[];
  toggleTemplateTrade: (trade: TradeKey) => void;
  /** Write one part of the takeoff template out. */
  exportTemplatePart: (part: TemplatePart) => Promise<void>;

  setMode: (mode: Mode) => void;
  setAppTheme: (theme: AppTheme) => void;
  setAccent: (accent: string) => void;
  setBackground: (background: string) => void;
  toggleNav: () => void;
  toast: (title: string, sub?: string) => void;
  dismissToast: (id: number) => void;
}

let toastId = 0;

/** Why the Baukasten adds no block beside the Workflow nodes of an LV track, and what to do instead. */
export const TOP_LEVEL_REFUSAL =
  'Auf dieser Ebene stehen nur Workflows. Zuerst in einen Workflow hineinsteigen (Doppelklick auf den Knoten), dann den Baustein dort einfügen.';

export const useStore = create<State>((set, get) => ({
  screen: 'start',
  section: 'workflow',
  workflow: defaultWorkflow(),
  openBlock: 'flaechengewerke',
  editorOpen: false,
  editorView: 'graph',
  selectedBlock: null,
  selectedConnection: null,
  addPanelOpen: false,
  connectFrom: null,
  catalogueQuery: '',
  catalogueFamily: 'alle',
  catalogueSelected: 'flaechengewerke',
  layoutPreset: 'standard',
  layout: LAYOUT_PRESETS.standard,
  activeModule: 'flaechen',
  bim: {
    data: null,
    mapped: null,
    error: null,
    model: null,
    fileName: null,
    types: [],
    pickedType: null,
    fields: [],
    pickedFields: [],
    filters: [],
    includeUnclear: false,
    planStorey: null,
    planRoom: null,
  },
  project: null,
  settings: defaultSettings(),
  rooms: [],
  warnings: [],
  sourceTable: null,
  flowStep: 1,
  tab: 'module',
  view: 'tree',
  filter: 'all',
  search: '',
  selected: null,
  collapsed: {},
  navOpen: true,
  dirty: false,
  saved: false,
  saveMode: 'download' as SaveMode,
  autosaveAvailable: false,
  recent: [],
  profiles: [],
  folderName: null,
  folderSupported: ProjectFolder.supported,
  recovery: null,
  busy: false,
  mode:
    typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches
      ? 'light'
      : 'dark',
  appTheme: 'orbit',
  accent: 'petrol',
  background: 'umbra',
  unlockRequest: null,
  breakdownKey: null,
  runReport: null,
  runFingerprints: null,
  pendingSources: [],
  lvBasis: null,
  savedStale: null,
  checkRules: defaultCheckRules(),
  fansTable: null,
  fansFile: null,
  fansMapping: null,
  fansDerived: [],
  fansNote: '',
  notes: [],
  topics: [],
  services: [],
  catalogue: [],
  readResult: null,
  checkResult: null,
  openFinding: null,
  openings: [],
  doorFile: null,
  doorWarnings: [],
  fixtures: [],
  fixtureFile: null,
  fixtureWarnings: [],
  ruleSetReport: null,
  listTable: null,
  listFile: null,
  listKind: null,
  listMapping: [],
  listSettings: {},
  listNote: '',
  exportState: null,
  updateState: null,
  templateTrades: TRADES.map((trade) => trade.key),
  toasts: [],
  sourceValues: EMPTY_SOURCE_VALUES,
  ifcSource: null,
  workStateBim: null,
  ifcHint: null,
  ...lvActions(set, get),
  ...moduleActions(set, get),
  ...typingActions(set, get),
  // Prüfmarken by hand (gbn/21): reminders on a position or a value, never a value themselves.
  ...checkMarkActions(set, get),
  // Round 3 (0040): Pläne, IFC-Ansicht, Vorlagen, Übergeordnet, Qualität, Produktmatrix, Post.
  ...m3Actions(set, get),
  // Own blocks without code (0043).
  ...ownBlocksActions(set, get),
  // AVA-Datenaustausch (0046).
  ...avaExchangeActions(set, get),
  // LV aus der AVA zurückholen, Drei-Wege-Abgleich (0048).
  ...avaComparisonActions(set, get),
  // Preisdatenbank (0051): own settings, the prices across projects.
  ...priceDatabaseActions(set, get),
  // Formblätter (0053): one Datenliste feeds the award's forms.
  ...formSheetsActions(set, get),
  ...constructionActions(set, get),
  // Stände of the imported inputs (gbn/19).
  ...standsActions(set, get),
  stackAccess: null,

  startDemo: async () => {
    const settings = defaultSettings();
    const { rooms, warnings } = parseRooms(demoTableV1, DEMO_MAPPING);

    let log = appendLog(
      [],
      'import',
      `Raumliste importiert: ${DEMO_FILE_V1} · ${rooms.length} Räume`,
      now(),
    );
    log = appendLog(
      log,
      'mapping',
      `Spalten zugeordnet: ${DEMO_MAPPING.filter((m) => m.field !== '').length} von ${DEMO_MAPPING.length}`,
      now(),
    );

    set({
      screen: 'app',
      project: {
        ...emptyProject(DEMO_PROJECT_NAME),
        module: flaechenManifest.key,
        sourceFile: DEMO_FILE_V1,
        rooms,
        mapping: DEMO_MAPPING,
        settings: settings as unknown as Record<string, unknown>,
        log,
        // Stand 1 of the demo's room list: its table and mapping; no bytes, so no checksum.
        stands: appendStand([], { kind: 'raumliste' }, { fileName: DEMO_FILE_V1, loadedAt: now(), table: demoTableV1, mapping: DEMO_MAPPING }).stands,
      },
      settings,
      rooms,
      warnings,
      sourceTable: demoTableV1,
      workflow: defaultWorkflow(),
      section: 'workflow',
      openBlock: 'flaechengewerke',
      tab: 'module',
      dirty: false,
      saved: false,
    });

    // The same run everything else uses, so the demo cannot drift from the
    // real path — and so it fails loudly here if the chain ever breaks.
    await get().generateLv();
    set({ dirty: false, saved: false });
  },

  newProject: () => {
    // A new project has no file yet; forget the old handle.
    storage.reset();
    const settings = defaultSettings();
    const project = { ...emptyProject('Neues Projekt'), module: flaechenManifest.key };
    set({
      // Nothing of the previous project's working state carries over.
      ...workStateFields(project, {
        checkRules: defaultCheckRules(),
        lvOptions: STANDARD_LV_OPTIONS,
      }),
      bim: emptyBim(),
      ifcSource: null,
      screen: 'app',
      project,
      settings,
      rooms: [],
      warnings: [],
      sourceTable: null,
      workflow: defaultWorkflow(),
      section: 'workflow',
      openBlock: 'raumliste',
      flowStep: 1,
      tab: 'module',
      selected: null,
      dirty: false,
      saved: false,
    });
  },

  loadProject: (project, fileName) => {
    const settings = settingsFrom(project);
    set({
      // The project's own working state, and nothing of the previous one's.
      ...workStateFields(project, {
        checkRules: defaultCheckRules(),
        lvOptions: STANDARD_LV_OPTIONS,
      }),
      bim: emptyBim(),
      ifcSource: null,
      screen: 'app',
      project: { ...project, sourceFile: project.sourceFile ?? fileName },
      settings,
      rooms: project.rooms,
      warnings: [],
      sourceTable: null,
      flowStep: project.positions.length > 0 ? 4 : 1,
      tab: 'module',
      selected: project.positions[0]?.key ?? null,
      dirty: false,
      saved: true,
    });
  },

  closeProject: () => set({ screen: 'start', project: null, selected: null }),

  renameProject: (name) => {
    const project = get().project;
    if (!project) return;
    set({ project: { ...project, name }, dirty: true, saved: false });
  },

  markSaved: () => set({ dirty: false, saved: true }),

  /**
   * Persistence.
   *
   * Every one of these tolerates a browser that cannot do the thing: a missing
   * picker becomes a download, a missing IndexedDB becomes "no autosave". The
   * UI says which mode is active rather than letting the planner find out by
   * losing work.
   */

  /**
   * Read a real room list.
   *
   * The file is decoded, the header row found, the columns matched, and the
   * result handed to the same pipeline the demo uses. Nothing is assumed: the
   * encoding, the separator and the header row are all reported back so the
   * planner can see what was guessed.
   */
  importSourceFile: async (file) => {
    // The same content as the active Stand: nothing changes, and that is said.
    const loaded = new Uint8Array(await file.arrayBuffer());
    const checksum = await sha256(loaded);
    const active = activeStand(get().project?.stands ?? [], { kind: 'raumliste' });
    if (active?.checksum === checksum) {
      set({ lastStand: { source: { kind: 'raumliste' }, outcome: 'same', standId: active.id, text: SAME_CONTENT_TEXT } });
      get().toast('Inhaltlich gleich', SAME_CONTENT_TEXT);
      // A version without a link gets it now: the same content, no new version.
      await fileLoadedInput(active.id, file.name, loaded);
      return;
    }
    get().sourceValuesRemember(file.name);
    const { project, settings, profiles } = get();
    const lower = file.name.toLowerCase();
    const isWorkbook = lower.endsWith('.xlsx') || lower.endsWith('.xlsm');

    // GAEB 90/2000 are recognised and refused with the reason (0035, 0040) —
    // their specification is not public, so nothing is guessed from them.
    const old = get().formatHint(file.name, loaded);
    if (old) {
      get().toast('Format erkannt, nicht lesbar', old);
      return;
    }

    if (!isWorkbook && !lower.endsWith('.csv') && !lower.endsWith('.txt')) {
      get().toast('Noch nicht lesbar', `${file.name}: .xlsx und .csv werden gelesen.`);
      return;
    }

    set({ busy: true });
    try {
      const bytes = loaded;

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
        get().toast('Datei leer', 'Die Datei enthält keine Tabelle.');
        return;
      }
      const read = { rows };

      // Our own takeoff template coming back: the columns are known, so
      // nothing is guessed. The marker sits above the header row, where the
      // header detection already skips it.
      const ownTemplate = recogniseTemplate(read.rows);

      const found = detect(read.rows, [...ROOM_FIELDS]);
      const table = toTable(read.rows, found.headerRow);

      // Order of preference: our own template (we wrote the header), then a
      // remembered profile (a human checked it once), then detection.
      const profile = ownTemplate ? null : bestProfile(profiles, table.header);
      const mapping = ownTemplate
        ? mappingFromTemplate(fullTemplate(settings.rules, settings.units), table.header)
        : profile
          ? applyProfile(profile, table.header, found.mapping)
          : found.mapping;

      // A list measured against other deduction rules does not fit this state.
      // Worth saying, not worth refusing: the planner decides.
      const staleRules =
        ownTemplate !== null &&
        ownTemplate.ruleStamp !== fullTemplate(settings.rules, settings.units).meta.ruleStamp;

      const parsed = roomsRead(table, mapping, settings);
      const summary = detectionSummary(mapping);
      const base = project ?? emptyProject(file.name.replace(/\.[^.]+$/, ''));
      // The Stand of this file: a new one, or an older one with the same content again.
      const applied = standApply(get(), { kind: 'raumliste' }, { kind: 'load', facts: { checksum, size: bytes.length } }, file.name, { table, mapping }, now());

      let log = appendLog(
        applied.log ? appendLog(base.log, applied.log.kind, applied.log.text, now()) : base.log,
        'import',
        `Raumliste importiert: ${file.name} · ${parsed.rooms.length} Räume · ${origin}, Kopfzeile ${found.headerRow + 1}`,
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
      if (staleRules) {
        log = appendLog(
          log,
          'mapping',
          'Die Vorlage wurde gegen einen anderen Regelstand erzeugt. Mengen bitte gegen die aktuellen Abzugsregeln prüfen.',
          now(),
        );
      }

      set({
        screen: 'app',
        project: {
          ...base,
          module: flaechenManifest.key,
          sourceFile: file.name,
          rooms: parsed.rooms,
          mapping,
          settings: settings as unknown as Record<string, unknown>,
          inputs: [
            recordInput({
              id: `i-${Date.now().toString(36)}`,
              fileName: file.name,
              kind: isWorkbook ? 'xlsx' : 'csv',
              importedAt: now(),
              // A workbook is binary: the checksum is taken over the bytes either way.
              checksum,
              byteLength: bytes.length,
            }),
            ...base.inputs,
          ],
          log,
          stands: applied.stands,
        },
        lastStand: applied.notice,
        sourceTable: table,
        rooms: parsed.rooms,
        warnings: parsed.warnings,
        section: 'workflow',
        openBlock: 'raumliste',
        flowStep: 2,
        dirty: true,
        saved: false,
      });

      // The file into the project folder, linked to its version (nothing without a folder).
      await fileLoadedInput(applied.stand?.id, file.name, bytes);
      get().toast(
        ownTemplate ? 'Messliste gelesen' : 'Raumliste gelesen',
        ownTemplate
          ? `${parsed.rooms.length} Räume · Spalten aus der Vorlage${staleRules ? ' · anderer Regelstand' : ''}`
          : `${parsed.rooms.length} Räume · ${summary.mapped} Spalten zugeordnet${
              summary.needsCheck > 0 ? `, ${summary.needsCheck} zu prüfen` : ''
            }`,
      );
    } catch (error) {
      get().toast(
        error instanceof XlsxError ? 'Excel-Datei nicht lesbar' : 'Import fehlgeschlagen',
        error instanceof Error ? error.message : 'Die Datei konnte nicht gelesen werden.',
      );
    } finally {
      set({ busy: false });
    }
  },

  /** Remember the current mapping, so the next file of this shape needs no work. */
  saveMappingProfile: (name) => {
    const { project, sourceTable, profiles } = get();
    if (!project || !sourceTable) return;
    const profile = createProfile({
      id: `pr-${Date.now().toString(36)}`,
      name: name.trim() || (project.sourceFile ?? 'Profil'),
      header: sourceTable.header,
      mapping: project.mapping,
      createdAt: now(),
    });
    set({ profiles: [profile, ...profiles.filter((entry) => entry.name !== profile.name)] });
    get().toast('Profil gespeichert', profile.name);
  },

  openProjectFromFile: async () => {
    set({ busy: true });
    try {
      const opened = await storage.open();
      if (!opened) return; // cancelled
      get().loadProject(opened.project, opened.fileName);
      set({ saveMode: storage.mode });
      await get().refreshRecent();
      get().toast('Projekt geöffnet', opened.fileName);
    } catch (error) {
      const message =
        error instanceof ProjectFormatError
          ? error.message
          : 'Die Datei konnte nicht gelesen werden.';
      get().toast('Öffnen fehlgeschlagen', message);
    } finally {
      set({ busy: false });
    }
  },

  saveProject: async () => {
    const project = projectWithWorkState(get());
    if (!project) return;
    set({ busy: true });
    try {
      await storage.save(project);
      set({ dirty: false, saved: true, saveMode: storage.mode });
      await get().refreshRecent();
      get().toast('Gespeichert', storage.mode === 'file' ? project.name : 'Als Download abgelegt');
    } catch {
      get().toast('Speichern fehlgeschlagen', 'Versuche „Speichern unter".');
    } finally {
      set({ busy: false });
    }
  },

  saveProjectAs: async () => {
    const project = projectWithWorkState(get());
    if (!project) return;
    set({ busy: true });
    try {
      await storage.saveAs(project);
      set({ dirty: false, saved: true, saveMode: storage.mode });
      await get().refreshRecent();
      get().toast('Gespeichert', project.name);
    } catch {
      get().toast('Speichern fehlgeschlagen', 'Bitte erneut versuchen.');
    } finally {
      set({ busy: false });
    }
  },

  /** Silent, frequent, crash safety only — never a substitute for saving. */
  autosaveNow: async () => {
    const { autosaveAvailable } = get();
    const project = projectWithWorkState(get());
    if (!project || !autosaveAvailable) return;
    await storage.autosave(project);
  },

  refreshRecent: async () => {
    const [recent, caps] = await Promise.all([storage.recent(), storage.capabilities()]);
    set({ recent, autosaveAvailable: caps.autosave, saveMode: storage.mode });
  },

  openRecentProject: async (id) => {
    set({ busy: true });
    try {
      const opened = await storage.openRecent(id);
      if (!opened) {
        get().toast('Nicht gefunden', 'Der Eintrag lässt sich nicht mehr öffnen.');
        return;
      }
      get().loadProject(opened.project, opened.fileName);
      set({ saveMode: storage.mode });
      get().toast('Projekt geöffnet', opened.fileName);
    } catch {
      get().toast('Öffnen fehlgeschlagen', 'Die gespeicherte Fassung ist unlesbar.');
    } finally {
      set({ busy: false });
    }
  },

  forgetRecentProject: async (id) => {
    await storage.forgetRecent(id);
    await get().refreshRecent();
  },

  /**
   * Look for an autosave at startup. It is only worth offering when it holds
   * actual work — an empty project would just be noise.
   */
  /**
   * Choose the project folder. Everything keeps working without one — exports
   * become downloads and the provenance still lands in the project.
   */
  chooseFolder: async () => {
    // The folder belongs to the open project (`connectProjectFolder`).
    const chosen = (await folderHooks.connect?.()) ?? false;
    if (!chosen) return;
    set({ folderName: folder.name });
    get().toast('Projektordner gewählt', folder.name);
  },

  forgetFolder: async () => {
    await folderHooks.disconnect?.();
    set({ folderName: null });
  },

  /**
   * Mark a produced file as sent, after the fact.
   *
   * This is the moment a file stops being disposable and becomes a record of
   * what someone received. The file stays where it lies — „versendet“ is a fact
   * in the record, not a place — so the checksum still holds; the
   * `herkunft.json` beside it is written again.
   */
  markOutputSent: async (outputId, recipient) => {
    const project = get().project;
    if (!project) return;
    const record = project.outputs.find((output) => output.id === outputId);
    if (!record || record.purpose === 'versendet') return;

    const updated = markSent(record, recipient.trim() || 'unbekannt', now());
    const next: Project = {
      ...project,
      outputs: project.outputs.map((output) => (output.id === outputId ? updated : output)),
      log: appendLog(
        project.log,
        'export',
        `Versand: ${record.kind.toUpperCase()} an „${updated.recipient}" · Datei ${record.fileName} · Stand Quelle Rev. ${record.origin.sourceRevision}, ${record.origin.unconfirmedRules} Regeln unbestätigt`,
        now(),
      ),
    };
    set({ project: next, dirty: true, saved: false });
    // An old record names `ausgang` …: nothing is written there any more.
    if (record.folder?.includes('/')) {
      const path = `${record.folder}/${record.fileName}`;
      await placeLineage({ path, folder: record.folder, fileName: record.fileName, hints: [] }, next, now());
    }
    get().toast('Als versendet vermerkt', `${record.fileName} → ${updated.recipient}`);
  },

  checkRecovery: async () => {
    await get().refreshRecent();
    // The project folder is kept per project and comes back when that project opens.
    const project = await storage.loadAutosave();
    if (project && (project.positions.length > 0 || project.rooms.length > 0)) {
      set({ recovery: project });
    }
  },

  acceptRecovery: () => {
    const recovery = get().recovery;
    if (!recovery) return;
    get().loadProject(recovery, recovery.sourceFile ?? '');
    // Recovered work is by definition unsaved.
    set({ recovery: null, dirty: true, saved: false });
    get().toast('Wiederhergestellt', 'Bitte gleich speichern.');
  },

  dismissRecovery: async () => {
    set({ recovery: null });
    await storage.clearAutosave();
  },

  setSection: (section) => set({ section, editorOpen: false }),

  /**
   * Open a block on the workspace. Selecting a block from the chain is a
   * shortcut into the one pipeline, not a separate mode: the room-list block
   * lands on the import step, the LV block on the finished list.
   */
  openBlockOnWorkspace: (openBlock) => {
    if (openBlock === null) {
      set({ openBlock: null });
      return;
    }
    // On any level (0058, D3 rest): a block inside a Workflow node opens like one on top.
    const instance = blockWithId(get().workflow, openBlock)?.block;
    const definition = instance ? blockById(instance.definition) : undefined;
    const patch: Partial<State> = { openBlock, section: 'workflow', addPanelOpen: false };
    if (definition?.id === 'raumliste') patch.flowStep = 1;
    if (definition?.id === 'flaechengewerke') patch.flowStep = 3;
    if (definition?.id === 'lv') patch.flowStep = 4;
    if (definition?.id === 'bim') patch.activeModule = 'bim';
    else if (definition) patch.activeModule = 'flaechen';
    set(patch as State);
  },

  setEditorOpen: (editorOpen) => set({ editorOpen, connectFrom: null }),
  setEditorView: (editorView) => set({ editorView, connectFrom: null }),
  selectBlock: (selectedBlock) => set({ selectedBlock, selectedConnection: null }),
  selectConnection: (selectedConnection) => set({ selectedConnection, selectedBlock: null }),
  setAddPanelOpen: (addPanelOpen) => set({ addPanelOpen }),

  addBlockToWorkflow: (definitionId, options) => {
    // In a graph of workflow kinds (the LV track, lvprojekt/4) a page adds into the node the
    // Baukasten stands in, not beside the nodes; its id is free on every level.
    const root = get().workflow;
    const nested = root.blocks.some((b) => workflowKindOf(b) !== null);
    let path = options?.level || nested ? get().kitPath : [];
    const definition = blockById(definitionId);
    if (!definition) return null;
    // A retired block is not added anew; one already in the graph keeps running.
    const retired = retiredRefusal(definition);
    if (retired) return retired;
    // At the top level of such a graph only Workflow nodes stand; a block beside them would show in
    // no tab and no station. A Workflow node itself belongs there.
    if (nested && path.length === 0 && definitionId !== WORKFLOW_NODE_ID) {
      if (options?.level) return TOP_LEVEL_REFUSAL;
      // A page stands on a tab: the open one, else the first, as the tabs show it (`navigationModel`).
      const nodes = root.blocks.filter((b) => b.definition === WORKFLOW_NODE_ID);
      const open = get().stackAccess?.activeNode() ?? null;
      const node = nodes.find((b) => b.id === open) ?? nodes[0];
      if (node) path = [node.id];
    }
    const workflow = workflowAtPath(root, path);
    const instance: BlockInstance = { id: nextInstanceIdIn(root, definitionId), definition: definitionId, config: {} };
    const result = { workflow: { ...workflow, blocks: [...workflow.blocks, instance] }, instance };
    let next = result.workflow;

    // Wire the new block in where it obviously belongs. The planner can rewire
    // it in the editor; an unconnected block that silently does nothing is the
    // worse default.
    //
    // Two directions, because a block has two ways of belonging somewhere:
    // behind the last block whose output it accepts, or — for a source, which
    // has no inputs at all — in front of the first block that accepts what it
    // produces. Only looking for a feeder left every new source dangling.
    const feeder = [...workflow.blocks]
      .reverse()
      .find((block) => connectionProblem(next, block.id, result.instance.id) === null);
    if (feeder) next = connect(next, feeder.id, result.instance.id);

    const consumer =
      feeder === undefined
        ? workflow.blocks.find(
            (block) => connectionProblem(next, result.instance.id, block.id) === null,
          )
        : undefined;
    if (consumer) next = connect(next, result.instance.id, consumer.id);

    set({
      workflow: changeWorkflowAtPath(get().workflow, path, () => next),
      selectedBlock: result.instance.id,
      addPanelOpen: false,
      dirty: true,
      saved: false,
    });
    // A block with no ports is not "not yet connected" — it never will be, and
    // saying so would send the planner looking for a wire that does not exist.
    const standalone = definition.inputs.length === 0 && definition.outputs.length === 0;
    const wiredTo = feeder ?? consumer;
    get().toast(
      `„${definition.name}“ hinzugefügt`,
      definition.available
        ? wiredTo
          ? `Verbunden mit „${blockById(wiredTo.definition)?.name ?? wiredTo.id}“`
          : standalone
            ? 'Eigenständiger Baustein, arbeitet ohne Verbindung'
            : 'Noch nicht verbunden'
        : 'Baustein ist noch nicht verfügbar',
    );
    return null;
  },

  removeBlockFromWorkflow: (instanceId) => {
    if (graphLockProblem()) return;
    const { openBlock } = get();
    set({
      // A plug that lost its last cable is free again.
      workflow: settlePlugs(changeWorkflowAtPath(get().workflow, get().kitPath, (w) => removeBlock(w, instanceId))),
      selectedBlock: null,
      openBlock: openBlock === instanceId ? null : openBlock,
      dirty: true,
      saved: false,
    });
  },

  startConnection: (connectFrom) => set({ connectFrom }),

  finishConnection: (instanceId, port) => {
    const { connectFrom } = get();
    const workflow = workflowAtPath(get().workflow, get().kitPath);
    if (connectFrom === null) return;
    const problem = graphLockProblem() ?? connectionProblem(workflow, connectFrom, instanceId, port);
    if (problem !== null) {
      set({ connectFrom: null });
      get().toast('Verbindung nicht möglich', problem);
      return;
    }
    const next = connect(workflow, connectFrom, instanceId, port);
    set({
      workflow: changeWorkflowAtPath(get().workflow, get().kitPath, () => next),
      connectFrom: null,
      selectedConnection: next.connections[next.connections.length - 1] ?? null,
      dirty: true,
      saved: false,
    });
  },

  disconnectBlocks: (from, to, port) => {
    if (graphLockProblem()) return;
    set((s) => ({
      // A plug that lost its last cable is free again.
      workflow: settlePlugs(changeWorkflowAtPath(s.workflow, s.kitPath, (w) => disconnect(w, from, to, port))),
      selectedConnection: null,
      dirty: true,
      saved: false,
    }));
  },

  nodeMove: (instanceId, pos) => {
    if (graphLockProblem()) return;
    const workflow = changeWorkflowAtPath(get().workflow, get().kitPath, (w) => setPosition(w, instanceId, pos));
    if (workflow !== get().workflow) set({ workflow, dirty: true, saved: false });
  },

  kitPath: [],
  kitIn: (instanceId) => {
    const path = [...get().kitPath, instanceId];
    if (workflowAtPath(get().workflow, path) === workflowAtPath(get().workflow, get().kitPath)) return;
    set({ kitPath: path, selectedBlock: null, selectedConnection: null, connectFrom: null });
  },
  kitOut: (depth) => set({ kitPath: get().kitPath.slice(0, Math.max(0, depth)), selectedBlock: null, selectedConnection: null, connectFrom: null }),
  kitCollapse: (ids, name) => {
    const locked = graphLockProblem();
    if (locked) return locked;
    const r = collapse(workflowAtPath(get().workflow, get().kitPath), ids, name);
    if (!r.ok) return r.reason;
    const project = get().project;
    const text = `Workflow-Knoten „${name}“ aus ${ids.length} Baustein${ids.length === 1 ? '' : 'en'} zusammengeklappt`;
    set({
      workflow: changeWorkflowAtPath(get().workflow, get().kitPath, () => r.workflow),
      selectedBlock: r.id,
      selectedConnection: null,
      ...(project ? { project: { ...project, log: appendLog(project.log, 'edit', text, now()) } } : {}),
      dirty: true,
      saved: false,
    });
    return null;
  },
  kitExpand: (instanceId) => {
    const locked = graphLockProblem();
    if (locked) return locked;
    const level = workflowAtPath(get().workflow, get().kitPath);
    const node = level.blocks.find((b) => b.id === instanceId);
    const r = expand(level, instanceId);
    if (!r.ok) return r.reason;
    const project = get().project;
    const text = `Workflow-Knoten „${node ? instanceLabel(node) : instanceId}“ aufgeklappt`;
    set({
      workflow: changeWorkflowAtPath(get().workflow, get().kitPath, () => r.workflow),
      selectedBlock: null,
      selectedConnection: null,
      ...(project ? { project: { ...project, log: appendLog(project.log, 'edit', text, now()) } } : {}),
      dirty: true,
      saved: false,
    });
    return null;
  },

  kitPortAdd: (direction, kind) => {
    const locked = graphLockProblem();
    if (locked) return locked;
    const path = validPath(get().workflow, get().kitPath);
    if (path.length === 0) return 'Anschlüsse werden innen in einem Workflow-Knoten ergänzt: erst hineinsteigen.';
    const r = addPorts(workflowAtPath(get().workflow, path), direction, kind);
    if (!r.ok) return r.reason;
    const project = get().project;
    const name = pathNames(get().workflow, path).at(-1)?.name ?? '';
    const text = `Workflow-Knoten „${name}“: ${direction === 'eingang' ? 'Eingang' : 'Ausgang'} ${PORT_NAME[kind]} ergänzt`;
    set({
      workflow: changeWorkflowAtPath(get().workflow, path, () => r.workflow),
      ...(project ? { project: { ...project, log: appendLog(project.log, 'edit', text, now()) } } : {}),
      dirty: true,
      saved: false,
    });
    return null;
  },
  kitPlugs: (blockId, edit) => {
    const locked = graphLockProblem();
    if (locked) return locked;
    const r = editPlugs(get().workflow, get().kitPath, blockId, edit);
    if (!r.ok) return r.reason;
    const project = get().project;
    const block = workflowAtPath(get().workflow, get().kitPath).blocks.find((b) => b.id === blockId);
    const what = edit.op === 'add' ? 'Stecker ergänzt' : edit.op === 'remove' ? 'Stecker entfernt' : edit.op === 'rename' ? `Stecker umbenannt in „${edit.name.trim()}“` : `${edit.count} Stecker`;
    const text = `${block ? instanceLabel(block) : blockId}: ${what}`;
    set({
      workflow: r.workflow,
      ...(project ? { project: { ...project, log: appendLog(project.log, 'edit', text, now()) } } : {}),
      dirty: true,
      saved: false,
    });
    return null;
  },
  kitPlugTake: (from, to, kind, end) => {
    const locked = graphLockProblem();
    if (locked) return locked;
    const r = plugConnection(workflowAtPath(get().workflow, get().kitPath), from, to, kind, end);
    if (!r.ok) return r.reason;
    set({ workflow: changeWorkflowAtPath(get().workflow, get().kitPath, () => r.workflow), dirty: true, saved: false });
    return null;
  },
  kitJump: (path) => {
    const valid = validPath(get().workflow, path);
    set({ kitPath: valid, selectedBlock: null, selectedConnection: null, connectFrom: null });
  },

  setCatalogueQuery: (catalogueQuery) => set({ catalogueQuery }),
  setCatalogueFamily: (catalogueFamily) => set({ catalogueFamily }),
  setCatalogueSelected: (catalogueSelected) => set({ catalogueSelected }),

  setLayoutPreset: (layoutPreset) =>
    set({ layoutPreset, layout: { ...LAYOUT_PRESETS[layoutPreset] } }),

  setLayoutShape: (patch) =>
    set((s) => ({ layout: { ...s.layout, ...patch }, layoutPreset: s.layoutPreset })),

  goToStep: (flowStep) => set({ flowStep, section: 'workflow' }),
  setTab: (tab) => set({ tab }),
  setActiveModule: (activeModule) => set({ activeModule, tab: 'module' }),

  /**
   * Read an IFC file. This runs on the main thread for now: the sample model
   * parses in milliseconds, but a real building will need a worker — noted in
   * docs/bim-spike.md rather than pretended away.
   */
  readIfc: async (text, fileName, options) => {
    // The model being replaced keeps its Stand: Stand 1 first, from the state before the read.
    const ensured = options?.restore || !get().project ? null : standsWithFirst(get(), { kind: 'ifc' });
    let read = false;
    try {
      const data = extractRoomData(text, fileName);
      const mapped = mapSpacesToRooms(data);
      // Parsed twice on purpose for now — once for the rooms, once for the
      // takeoff — because `extractRoomData` owns its own reading and giving it
      // a second return value would make the simpler path harder to read.
      const model = parseSpf(text);
      const types = elementTypes(model);
      const project = get().project;
      set({
        ...(ensured && project ? { project: { ...project, stands: ensured } } : {}),
        ifcSource: { name: fileName, text },
        ifcHint: null,
        workStateBim: null,
        bim: {
          data,
          mapped,
          error: null,
          model,
          fileName,
          types,
          pickedType: null,
          fields: [],
          pickedFields: [],
          filters: [],
          includeUnclear: false,
          planStorey: null,
          planRoom: null,
        },
      });
      get().toast(
        'Modell gelesen',
        `${data.spaces.length} Räume · ${data.warnings.length} Hinweis(e)`,
      );
      read = true;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unbekannter Fehler';
      set({
        bim: {
          data: null,
          mapped: null,
          error: message,
          model: null,
          fileName: null,
          types: [],
          pickedType: null,
          fields: [],
          pickedFields: [],
          filters: [],
          includeUnclear: false,
          planStorey: null,
          planRoom: null,
        },
      });
      get().toast('Modell konnte nicht gelesen werden', message);
    }
    if (!read || options?.restore || !get().project) return;
    // The IFC's Stand: facts only (name, time, checksum and size of the text as read), never the model.
    const step = await standLoadOf(text);
    // What is filed is the file as loaded, not the text encoded again.
    const original = options?.bytes ?? stepBytes(step);
    const applied = standApply(get(), { kind: 'ifc' }, step, fileName, {}, now());
    const project = get().project;
    if (!project) return;
    if (applied.outcome === 'same') {
      set({ lastStand: applied.notice });
      get().toast('Inhaltlich gleich', SAME_CONTENT_TEXT);
      await fileLoadedInput(applied.stand?.id, fileName, original);
      return;
    }
    set({ lastStand: applied.notice, project: projectWithStands(project, applied, now()), dirty: true, saved: false });
    await fileLoadedInput(applied.stand?.id, fileName, original);
  },

  loadDemoIfc: () => get().readIfc(DEMO_IFC, DEMO_IFC_FILE),

  /**
   * Hand the model's rooms to the surface-trades module.
   *
   * The same call the spreadsheet path makes, on purpose: from here on there is
   * no difference between rooms from Excel and rooms from a model.
   */
  adoptBimRooms: async () => {
    get().sourceValuesRemember(get().bim.fileName ?? 'IFC-Modell');
    const { bim, settings, project, workflow } = get();
    const mapped = bim.mapped;
    if (!mapped || mapped.rooms.length === 0) return;

    const base = project ?? { ...emptyProject(bim.data?.source.file ?? 'Modellprojekt') };

    // Adopting means putting the model into the chain, not replacing what is
    // already in it. A project with a room list *and* a model keeps both.
    let next = workflow;
    // The LV track's graph: into the Workflow node of its kind.
    if (isKindGraph(next)) next = blockInsertIn(next, 'bim').workflow;
    else if (!hasBlock(next, 'bim')) {
      const added = addBlock(next, 'bim');
      next = added.workflow;
      const consumer = next.blocks.find(
        (block) => connectionProblem(next, added.instance.id, block.id) === null,
      );
      if (consumer) next = connect(next, added.instance.id, consumer.id);
    }

    // The model brings its openings along. A door list the planner imported by
    // hand stays — it carries fire ratings and locks a model rarely has — so
    // only openings that came from a model before are replaced, and an IFC
    // opening whose id is already in the list is left to the list.
    const openingsBefore = get().openings.length;
    const kept = get().openings.filter((opening) => opening.source !== 'ifc');
    const keptIds = new Set(kept.map((opening) => opening.id));
    const fromModel = mapped.openings.filter((opening) => !keptIds.has(opening.id));
    const openings = [...kept, ...fromModel];

    set({
      workflow: next,
      openings,
      project: {
        ...base,
        module: flaechenManifest.key,
        sourceFile: bim.data?.source.file ?? base.sourceFile,
        settings: settings as unknown as Record<string, unknown>,
        openings,
        log: appendLog(
          base.log,
          'import',
          `IFC-Raumdaten übernommen: ${bim.data?.source.file ?? ''} (${bim.data?.source.schema ?? ''}) · ${mapped.rooms.length} Räume · ${fromModel.length} Öffnungen aus Raumbegrenzungen · Quelle: ${bimManifest.id}`,
          now(),
        ),
      },
      warnings: [...mapped.warnings],
      activeModule: 'flaechen',
      tab: 'module',
      dirty: true,
      saved: false,
    });

    // Loading does not recalculate: the IFC block shows the rooms, and the Türliste block the
    // openings the model brought; what is behind them reads „veraltet“.
    await get().sourceLoaded({ kind: 'ifc' });
    if (fromModel.length > 0 || kept.length !== openingsBefore) await get().sourceLoaded({ kind: 'tuerliste' });
    get().toast('Räume übernommen', `${mapped.rooms.length} Räume · ${mapped.openings.length} Öffnungen`);
  },

  setBimType: (type) => {
    const { bim } = get();
    if (!bim.model) return;
    const fields = elementFields(bim.model, type);
    // Criteria name fields of the old type; carrying them over would silently
    // judge the new type by a parameter it does not have.
    set({
      bim: {
        ...bim,
        pickedType: type,
        fields,
        pickedFields: defaultFields(fields),
        filters: [],
        includeUnclear: false,
      },
    });
  },

  addBimFilter: () => {
    const { bim } = get();
    const first = bim.fields[0];
    if (!first) return;
    set({
      bim: {
        ...bim,
        filters: [...bim.filters, { field: first.key, operator: 'ist', values: [] }],
      },
    });
  },

  setBimFilter: (index, patch) => {
    const { bim } = get();
    set({
      bim: {
        ...bim,
        filters: bim.filters.map((filter, at) =>
          at === index
            ? {
                ...filter,
                ...patch,
                // A different field means the old values belong to nothing.
                values:
                  patch.field !== undefined && patch.field !== filter.field
                    ? []
                    : (patch.values ?? filter.values),
              }
            : filter,
        ),
      },
    });
  },

  removeBimFilter: (index) => {
    const { bim } = get();
    set({ bim: { ...bim, filters: bim.filters.filter((_, at) => at !== index) } });
  },

  setBimIncludeUnclear: (on) => {
    const { bim } = get();
    set({ bim: { ...bim, includeUnclear: on } });
  },

  setPlanStorey: (storey) => {
    const { bim } = get();
    // The selected room belongs to the storey that was showing.
    set({ bim: { ...bim, planStorey: storey, planRoom: null } });
  },

  setPlanRoom: (number) => {
    const { bim } = get();
    set({ bim: { ...bim, planRoom: bim.planRoom === number ? null : number } });
  },

  toggleBimField: (key) => {
    const { bim } = get();
    const on = bim.pickedFields.includes(key);
    // Kept in discovery order rather than click order, so the table does not
    // reshuffle itself while someone is ticking boxes.
    const next = on
      ? bim.pickedFields.filter((entry) => entry !== key)
      : bim.fields
          .map((field) => field.key)
          .filter((entry) => entry === key || bim.pickedFields.includes(entry));
    set({ bim: { ...bim, pickedFields: next } });
  },

  setBimFields: (which) => {
    const { bim } = get();
    const next =
      which === 'alle'
        ? bim.fields.map((field) => field.key)
        : which === 'keine'
          ? []
          : defaultFields(bim.fields);
    set({ bim: { ...bim, pickedFields: next } });
  },

  /**
   * The element list goes to „Listen → LV", not to a second LV generator.
   *
   * It is a table like any other table, so it takes the path a table takes:
   * column detection, the planner's mapping, and their decision about what
   * becomes a ZULAGE. A „doors from IFC" generator would be a second code path
   * for the same job.
   */
  adoptElementList: () => {
    const { bim, workflow } = get();
    if (!bim.model || !bim.pickedType) return;
    if (bim.pickedFields.length === 0) {
      get().toast('Keine Spalte gewählt', 'Mindestens ein Parameter muss in der Liste stehen.');
      return;
    }

    const built = elementTable(bim.model, bim.pickedType, bim.pickedFields, {
      fileName: bim.fileName ?? undefined,
      filters: bim.filters,
      includeUnclear: bim.includeUnclear,
    });
    if (built.count === 0) {
      get().toast('Keine Elemente', `Das Modell enthält kein ${typeLabel(bim.pickedType)}.`);
      return;
    }

    // The model becomes a source block in the chain, wired into „Listen → LV",
    // the same way a spreadsheet would be.
    let next = workflow;
    // The LV track's graph: into the Workflow node of its kind.
    if (isKindGraph(next)) next = blockInsertIn(next, 'bim').workflow;
    else if (!hasBlock(next, 'bim')) {
      next = addBlock(next, 'bim').workflow;
    }
    // The LV track's graph: into the Workflow node of its kind.
    if (isKindGraph(next)) next = blockInsertIn(next, 'list2lv').workflow;
    else if (!hasBlock(next, 'list2lv')) {
      next = addBlock(next, 'list2lv').workflow;
    }
    if (connectionProblem(next, 'bim', 'list2lv') === null) {
      next = connect(next, 'bim', 'list2lv');
    }
    set({ workflow: next });

    // The name carries the selection, so the list says what it is about
    // wherever it turns up later.
    const selected =
      built.selection.sentence === 'ohne Auswahl' ? '' : ` · ${built.selection.sentence}`;
    get().adoptList(
      built.table,
      `${bim.fileName ?? 'Modell'} · ${typeLabel(bim.pickedType)}${selected}`,
    );
    const project = get().project;
    if (project) {
      set({
        project: {
          ...project,
          log: appendLog(
            project.log,
            'import',
            `Elementliste aus Modell: ${built.note} · Spalten: ${built.table.header.join(', ')}` +
              (built.selection.unclear > 0
                ? ` · ${built.selection.unclear} Element(e) nicht beurteilbar${
                    bim.includeUnclear ? ', mit übernommen' : ', nicht in der Liste'
                  }`
                : ''),
            now(),
          ),
        },
      });
    }
  },

  setService: (id, patch) => {
    set({
      services: get().services.map((service) =>
        service.id === id ? { ...service, ...patch } : service,
      ),
      dirty: true,
      saved: false,
    });
  },

  chooseServiceOption: (id, key) => {
    set({
      services: get().services.map((service) =>
        service.id === id ? chooseOption(service, key) : service,
      ),
      dirty: true,
      saved: false,
    });
  },

  writeServiceText: (id, text) => {
    set({
      services: get().services.map((service) =>
        service.id === id ? writeText(service, text) : service,
      ),
      dirty: true,
      saved: false,
    });
  },

  loadDemoServices: () => {
    const services = demoServices();
    set({ services, dirty: true, saved: false });
    get().toast('Beispiel-Leistungen geladen', servicesSummary(services));
  },

  setCatalogue: (catalogue) => set({ catalogue, dirty: true, saved: false }),

  confirmCatalogueNow: () => {
    const catalogue = confirmCatalogue(get().catalogue);
    set({ catalogue, dirty: true, saved: false });
    get().toast('Vorgaben bestätigt', catalogueSummary(catalogue));
  },

  loadDemoCatalogue: () => {
    const catalogue = demoCatalogue();
    set({ catalogue, dirty: true, saved: false });
    get().toast('Beispiel-Katalog geladen', catalogueSummary(catalogue));
  },

  /**
   * Read a document into the catalogue.
   *
   * Every hit lands as an **unconfirmed** requirement carrying the sentence it
   * came from. Nothing is overwritten: a requirement the office already typed
   * stands, and a reading that disagrees is added as its own entry rather than
   * replacing one somebody stood behind.
   */
  readRequirements: (text, document) => {
    const { catalogue } = get();
    const result = readDocument(text, document);

    // Grouped by the section heading the reader was under: that is as close as
    // a flat document gets to saying which component a requirement is about,
    // and guessing further would put a fire rating on the wrong wall.
    const next = catalogue.map((entry) => {
      const mine = result.found.filter((read) =>
        read.origin.at.toLowerCase().includes(entry.designation.split(' ')[0]?.toLowerCase() ?? ''),
      );
      if (mine.length === 0) return entry;
      const known = new Set(entry.requirements.map((requirement) => requirement.label));
      const added = mine
        .filter((read) => !known.has(read.label))
        .map((read, index) => toRequirement(read, `gelesen-${entry.designation}-${index}`));
      return added.length === 0
        ? entry
        : { ...entry, requirements: [...entry.requirements, ...added] };
    });

    set({
      catalogue: next,
      readResult: { found: result.found.length, skipped: result.skipped, skippedLines: result.skippedLines, document },
      dirty: true,
      saved: false,
    });
    get().toast(
      'Unterlage gelesen',
      `${result.found.length} Vorgabe(n) gefunden · ${result.skipped} Zeile(n) nicht verstanden`,
    );
  },

  loadDemoDocument: () => get().readRequirements(demoDocument, DEMO_DOCUMENT_NAME),

  setNote: (id, patch) => {
    set({
      notes: get().notes.map((note) => (note.id === id ? { ...note, ...patch } : note)),
      dirty: true,
      saved: false,
    });
  },

  addNote: () => {
    const { notes } = get();
    let index = notes.length + 1;
    while (notes.some((note) => note.id === `buero:${index}`)) index += 1;
    set({
      notes: [
        ...notes,
        {
          id: `buero:${index}`,
          topic: '',
          title: 'Neuer Baustein',
          text: '',
          origin: 'eigene',
          active: true,
          scope: '',
        },
      ],
      dirty: true,
      saved: false,
    });
  },

  removeNote: (id) => {
    set({ notes: get().notes.filter((note) => note.id !== id), dirty: true, saved: false });
  },

  moveNote: (id, by) => {
    const notes = [...get().notes];
    const at = notes.findIndex((note) => note.id === id);
    const to = at + by;
    if (at < 0 || to < 0 || to >= notes.length) return;
    const [moved] = notes.splice(at, 1);
    if (moved) notes.splice(to, 0, moved);
    set({ notes, dirty: true, saved: false });
  },

  /**
   * Rewrite the generated blocks from what the project now contains.
   *
   * Replaced rather than merged: these blocks are a statement about the current
   * state of the document, and a „Grundlagen" paragraph naming a file that was
   * swapped out two imports ago would be worse than none. The own
   * blocks are untouched, and their position in the order is kept.
   */
  regenerateNotes: (options) => {
    const { project, notes, checkResult, settings } = get();
    if (!project) return { ok: false, reason: NOTES_WITHOUT_PROJECT };
    // Not from inputs loaded after the LV was made, next to that LV's formulas.
    if (!options?.evenIfStale && lvStaleOf(get()).stale) {
      get().toast('Vorbemerkungen nicht aktualisiert', NOTES_LV_STALE);
      return { ok: false, reason: NOTES_LV_STALE };
    }

    const rules = Object.values(
      (settings as unknown as { rules?: Record<string, ConfirmableValue> }).rules ?? {},
    );
    const facts: ProjectFacts = {
      inputs: project.inputs.map((input) => ({
        fileName: input.fileName,
        kind: input.kind,
        checksum: input.checksum,
        importedAt: input.importedAt,
      })),
      sourceRevision: project.sourceRevision,
      rules: rules.map((rule) => ({
        label: rule.label,
        value: rule.value,
        unit: rule.unit,
        confirmed: rule.confirmed,
        reference: rule.reference,
      })),
      formulas: [
        ...new Set(
          project.positions
            .filter((position) => !position.flags.isRemoved && position.formula !== '')
            .map((position) => position.formula),
        ),
      ],
      skipped: [...new Set(project.positions.flatMap((position) => position.skipped))],
      findings: (checkResult?.findings ?? []).map((finding) => finding.text),
    };

    const generated = generatedBlocks(facts);
    const byId = new Map(generated.map((block) => [block.id, block]));
    const kept = notes
      .map((note) => (note.origin === 'erzeugt' ? byId.get(note.id) : note))
      .filter((note): note is TextBlock => note !== undefined);
    const added = generated.filter((block) => !notes.some((note) => note.id === block.id));

    set({ notes: [...kept, ...added], dirty: true, saved: false });
    get().toast(
      'Vorbemerkungen aktualisiert',
      `${generated.length} erzeugte(r) Baustein(e) aus den Projektdaten`,
    );
    return { ok: true };
  },

  loadDemoNotes: () => {
    const topics = demoTopics();
    const notes = demoBlocks();
    set({ notes, topics, dirty: true, saved: false });
    // The examples build their notes as before, whatever state their chain is in mid-build.
    get().regenerateNotes({ evenIfStale: true });
    get().toast('Beispiel-Bausteine geladen', notesSummary(topics, get().notes));
  },

  setTopic: (key, patch) => {
    set({
      topics: get().topics.map((topic) => (topic.key === key ? { ...topic, ...patch } : topic)),
      dirty: true,
      saved: false,
    });
  },

  addTopic: () => {
    const { topics } = get();
    let index = topics.length + 1;
    while (topics.some((topic) => topic.key === `punkt${index}`)) index += 1;
    set({
      topics: [
        ...topics,
        {
          key: `punkt${index}`,
          label: 'Neuer Punkt',
          note: '',
          reference: '',
          clause: '',
          edition: '',
        },
      ],
      dirty: true,
      saved: false,
    });
  },

  removeTopic: (key) => {
    set({ topics: get().topics.filter((topic) => topic.key !== key), dirty: true, saved: false });
  },

  setProjectField: (key, value) => {
    const { project } = get();
    if (!project) return;
    const info: ProjectInfo = { ...project.info };
    // An emptied field is removed rather than stored as an empty string: the
    // record says what is known, and `''` is not a value anybody entered.
    if (value.trim() === '') delete info[key];
    else info[key] = value;
    set({ project: { ...project, info }, dirty: true, saved: false });
  },

  loadDemoProjectInfo: (patch) => {
    const { project } = get();
    if (!project) return;
    const info: ProjectInfo = { ...demoProjectInfo(), ...patch };
    set({
      project: {
        ...project,
        info,
        log: appendLog(project.log, 'import', `Projektangaben: ${projectSummary(info)}`, now()),
      },
      dirty: true,
      saved: false,
    });
    get().toast('Projektangaben übernommen', projectSummary(info));
  },

  adoptComponentList: (table, fileName, options) => {
    const step: StandStep = options?.step ?? { kind: 'load' };
    const mapping = (options?.mapping as ComponentMapping | undefined) ?? mappingFrom(guessColumns(table));
    const applied = standApply(get(), { kind: 'mengenfaecher' }, step, fileName, { table, mapping: mapping as unknown as Record<string, unknown> }, now());
    // Filed into the project folder when the step brought the bytes; not awaited here.
    void fileLoadedInput(applied.stand?.id, fileName, stepBytes(step));
    if (applied.outcome === 'same') {
      set({ lastStand: applied.notice });
      get().toast('Inhaltlich gleich', SAME_CONTENT_TEXT);
      return;
    }
    get().sourceValuesRemember(fileName);
    const project = get().project;
    // Going back to a Stand keeps the derived columns: their factors are the planner's decisions.
    const activating = step.kind === 'activate';
    set({
      ...(project ? { project: projectWithStands(project, applied, now()) } : {}),
      lastStand: applied.notice,
      fansTable: table,
      fansFile: fileName,
      fansMapping: mapping,
      // Nothing derived by default: a derived column means a factor, and a
      // factor is a decision about money.
      fansDerived: activating ? get().fansDerived : [],
      fansNote: mappingSentence(mapping),
      section: 'workflow',
      openBlock: 'mengenfaecher',
      dirty: true,
      saved: false,
    });
    get().toast(`${fileName} gelesen`, mappingSentence(mapping));
  },

  loadDemoWallList: () => get().adoptComponentList(demoWallList, DEMO_WALL_FILE),

  setFansQuantity: (column, patch) => {
    const mapping = get().fansMapping;
    if (!mapping) return;
    const fansMapping = {
      ...mapping,
      quantities: mapping.quantities.map((entry) => (entry.column === column ? { ...entry, ...patch } : entry)),
    };
    set({ fansMapping, ...remapped(get(), 'mengenfaecher', { mapping: fansMapping as unknown as Record<string, unknown> }), dirty: true, saved: false });
  },

  toggleFansGroup: (property) => {
    const mapping = get().fansMapping;
    if (!mapping) return;
    const on = mapping.groupBy.includes(property);
    const fansMapping = {
      ...mapping,
      // Kept in the order the properties are in, so the heading of a split
      // position reads the same way every time.
      groupBy: on
        ? mapping.groupBy.filter((entry) => entry !== property)
        : mapping.properties.filter((entry) => entry === property || mapping.groupBy.includes(entry)),
    };
    set({ fansMapping, ...remapped(get(), 'mengenfaecher', { mapping: fansMapping as unknown as Record<string, unknown> }), dirty: true, saved: false });
  },

  addDerived: (from, by) => {
    const { fansTable, fansMapping, fansDerived } = get();
    if (!fansTable || !fansMapping) return;
    const column = fansTable.header.indexOf(by);
    if (column < 0) return;
    const factors = proposeFactors(
      fansTable.rows.map((row) => row[column] ?? ''),
      { label: 'Dicke', unit: 'm' },
    );
    const label = 'Beton';
    if (fansDerived.some((entry) => entry.label === label)) return;
    set({
      fansDerived: [
        ...fansDerived,
        { label, unit: 'm³', from, by, factors, factorLabel: 'Dicke', factorUnit: 'm' },
      ],
      dirty: true,
      saved: false,
    });
  },

  removeDerived: (label) => {
    set({
      fansDerived: get().fansDerived.filter((entry) => entry.label !== label),
      dirty: true,
      saved: false,
    });
  },

  setDerived: (label, patch) => {
    set({
      fansDerived: get().fansDerived.map((entry) =>
        entry.label === label ? { ...entry, ...patch } : entry,
      ),
      dirty: true,
      saved: false,
    });
  },

  setDerivedFactor: (label, value, factor) => {
    set({
      fansDerived: get().fansDerived.map((entry) =>
        entry.label === label
          ? { ...entry, factors: setFactor(entry.factors, value, factor) }
          : entry,
      ),
      dirty: true,
      saved: false,
    });
  },

  confirmDerivedFactors: (label) => {
    const { fansDerived } = get();
    const entry = fansDerived.find((item) => item.label === label);
    if (!entry) return;
    const confirmed: FactorTable = confirmFactors(entry.factors);
    const open = confirmed.filter((item) => item.factor.value == null).length;
    set({
      fansDerived: fansDerived.map((item) =>
        item.label === label ? { ...item, factors: confirmed } : item,
      ),
      dirty: true,
      saved: false,
    });
    get().toast(
      'Faktoren bestätigt',
      open === 0
        ? `${confirmed.length} Bezeichnung(en)`
        : `${confirmed.length - open} bestätigt · ${open} ohne Wert bleiben offen`,
    );
  },

  generateFansNow: async () => {
    const { workflow, fansMapping } = get();
    if (!fansMapping) return;

    let next = workflow;
    // The LV track's graph: into the Workflow node of its kind.
    if (isKindGraph(next)) next = blockInsertIn(next, 'mengenfaecher').workflow;
    else if (!hasBlock(next, 'mengenfaecher')) {
      const added = addBlock(next, 'mengenfaecher');
      next = added.workflow;
      const consumer = next.blocks.find(
        (block) => connectionProblem(next, added.instance.id, block.id) === null,
      );
      if (consumer) next = connect(next, added.instance.id, consumer.id);
    }
    set({ workflow: next });

    await get().generateLv();
  },

  setCheckRule: (key, value) => {
    const { checkRules } = get();
    set({ checkRules: setCheckRule(checkRules, key, value), dirty: true, saved: false });
  },

  /**
   * Run the checks.
   *
   * Through `runWorkflow` like everything else: the block is added to the chain
   * if it is not there, wired behind the LV, and executed. There is no second
   * path from positions to findings, for the same reason there is no second
   * path from rooms to an LV.
   */
  runCheckNow: async () => {
    const { workflow, project } = get();
    if (!project) return;

    let next = workflow;
    // The LV track's graph: into the Workflow node of its kind.
    if (isKindGraph(next)) next = blockInsertIn(next, 'mengencheck').workflow;
    else if (!hasBlock(next, 'mengencheck')) {
      const added = addBlock(next, 'mengencheck');
      next = added.workflow;
      // Behind the LV where there is one: those OZ numbers are the ones the
      // planner reads, and the manual values are already on them.
      const candidates = [
        ...next.blocks.filter((block) => block.definition === 'lv'),
        ...next.blocks.filter((block) => block.definition !== 'lv'),
      ];
      const feeder = candidates.find(
        (block) => connectionProblem(next, block.id, added.instance.id) === null,
      );
      if (feeder) next = connect(next, feeder.id, added.instance.id);
    }
    set({ workflow: next });

    await get().generateLv();
    const result = get().checkResult;
    get().toast(
      'Mengen geprüft',
      result
        ? `${result.findings.length} Befund(e) · ${result.ran.length} von ${result.ran.length + result.notRun.length} Prüfungen angewandt`
        : 'Der Check konnte nicht laufen — siehe Bericht über der Kette.',
    );
  },

  openFindingAt: (id) => {
    const finding = get().checkResult?.findings.find((entry) => entry.id === id);
    if (!finding) return;
    set({
      openFinding: id,
      section: 'ergebnisse',
      breakdownKey: finding.at.positionKey,
    });
  },

  roomTableAdopt: (table, mapping, fileName, step) => {
    const applied = standApply(get(), { kind: 'raumliste' }, step, fileName, { table, mapping }, now());
    if (applied.outcome === 'same' || !get().project) {
      set({ lastStand: applied.notice });
      return applied;
    }
    get().sourceValuesRemember(fileName);
    const { rooms, warnings } = roomsRead(table, mapping, get().settings);
    const project = get().project as Project;
    set({
      project: { ...projectWithStands(project, applied, now()), sourceFile: fileName, rooms, mapping },
      lastStand: applied.notice,
      sourceTable: table,
      rooms,
      warnings,
      dirty: true,
      saved: false,
    });
    return applied;
  },

  setMapping: (mapping) => {
    const { project, settings, sourceTable } = get();
    if (!project || !sourceTable) return;
    const { rooms, warnings } = roomsRead(sourceTable, mapping, settings);
    // The room list's Stand says how its data is read now.
    const applied = standApply(get(), { kind: 'raumliste' }, { kind: 'remap' }, project.sourceFile ?? 'Raumliste', { table: sourceTable, mapping }, now());
    set({
      project: { ...projectWithStands(project, applied, now()), mapping, rooms },
      rooms,
      warnings,
      dirty: true,
      saved: false,
    });
  },

  confirmRule: (key) => {
    const { settings, project } = get();
    // Nothing to confirm while there is no value: a confirmed blank would
    // claim a decision nobody made.
    if (settings.rules[key].value == null) return;
    const rules = { ...settings.rules, [key]: { ...settings.rules[key], confirmed: true } };
    const next = { ...settings, rules };
    set({
      settings: next,
      project: project
        ? { ...project, settings: next as unknown as Record<string, unknown> }
        : project,
      dirty: true,
      saved: false,
    });
  },

  confirmAllRules: () => {
    const { settings, project } = get();
    const rules = Object.fromEntries(
      // Empty values stay empty. „Alle bestätigen" settles the placeholders,
      // and it must not look as if it had settled the open questions too.
      Object.entries(settings.rules).map(([k, v]) => [
        k,
        v.value == null ? v : { ...v, confirmed: true },
      ]),
    ) as RuleSet;
    const next = { ...settings, rules };
    set({
      settings: next,
      project: project
        ? { ...project, settings: next as unknown as Record<string, unknown> }
        : project,
      dirty: true,
      saved: false,
    });
  },

  setRuleValue: (key, value) => {
    const { settings, project } = get();
    // Changing a rule value un-confirms it: the planner confirmed the old
    // number. Clearing it back to null is allowed and means „no rule" again —
    // the field has to be emptiable, or an accidental entry could not be undone.
    const rules = {
      ...settings.rules,
      [key]: {
        ...settings.rules[key],
        value,
        // It is the planner's number now, not our placeholder — and clearing
        // it hands the question back, so the source goes back with it.
        source: value == null ? ('vorbelegt' as const) : ('planer' as const),
        confirmed: false,
      },
    };
    const next = { ...settings, rules };
    set({
      settings: next,
      project: project
        ? { ...project, settings: next as unknown as Record<string, unknown> }
        : project,
      dirty: true,
      saved: false,
    });
  },

  setPrice: (key, value) => {
    const { settings, project } = get();
    const next = { ...settings, prices: { ...settings.prices, [key]: value } as PriceSet };
    set({
      settings: next,
      project: project
        ? { ...project, settings: next as unknown as Record<string, unknown> }
        : project,
      dirty: true,
      saved: false,
    });
  },

  loadList: async (file) => {
    set({ busy: true });
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const lower = file.name.toLowerCase();
      const rows =
        lower.endsWith('.xlsx') || lower.endsWith('.xlsm')
          ? pickSheet(readXlsx(bytes)).rows
          : readCsv(bytes).rows;
      if (rows.length < 2) {
        get().toast('Datei leer', 'Die Datei enthält keine Tabelle.');
        return;
      }
      const headerRow = detect(rows).headerRow;
      get().adoptList(toTable(rows, headerRow), file.name, { step: await standLoadOf(bytes) });
    } catch (error) {
      get().toast(
        error instanceof XlsxError ? 'Excel-Datei nicht lesbar' : 'Import fehlgeschlagen',
        error instanceof Error ? error.message : 'Die Datei konnte nicht gelesen werden.',
      );
    } finally {
      set({ busy: false });
    }
  },

  adoptList: (table, fileName, options) => {
    const step: StandStep = options?.step ?? { kind: 'load' };
    const found = detectList(table);
    // A Stand brings back the kind and the mapping it was read with; a file is detected.
    const kind = (options?.listKind ? kindById(options.listKind) : undefined) ?? found.kind;
    const mapping = options?.mapping ?? found.mapping;
    const applied = standApply(get(), { kind: 'liste' }, step, fileName, { table, mapping, listKind: kind.id }, now());
    // Filed into the project folder when the step brought the bytes; not awaited here.
    void fileLoadedInput(applied.stand?.id, fileName, stepBytes(step));
    if (applied.outcome === 'same') {
      set({ lastStand: applied.notice });
      get().toast('Inhaltlich gleich', SAME_CONTENT_TEXT);
      return;
    }
    get().sourceValuesRemember(fileName);
    const project = get().project;
    const activating = step.kind === 'activate';
    set({
      ...(project ? { project: projectWithStands(project, applied, now()) } : {}),
      lastStand: applied.notice,
      listTable: table,
      listFile: fileName,
      listKind: kind,
      listMapping: mapping,
      // Settings start empty: the default grouping keeps every differing
      // column apart, and rows are counted. Going back to a Stand keeps the
      // planner's grouping: it is not part of a Stand.
      listSettings: activating ? get().listSettings : {},
      listNote: activating ? `Version wieder aktiv: ${fileName} · ${kind.label}` : detectionSentence(found),
      section: 'workflow',
      openBlock: 'list2lv',
      dirty: true,
      saved: false,
    });
    get().toast(`${fileName} gelesen`, activating ? applied.notice.text : detectionSentence(found));
  },

  loadDemoList: (which) => {
    const table = which === 'tueren' ? demoDoorList : demoEquipmentList;
    const name = which === 'tueren' ? DEMO_DOOR_LIST_FILE : DEMO_EQUIPMENT_FILE;
    get().adoptList(table, name);
  },

  setListKind: (id) => {
    const { listTable } = get();
    const kind = kindById(id);
    if (!kind || !listTable) return;
    const listMapping = mapColumns(listTable.header, kind);
    set({
      listKind: kind,
      listMapping,
      ...remapped(get(), 'liste', { table: listTable, mapping: listMapping, listKind: kind.id }),
      // The grouping was about the old kind's fields and means nothing here.
      listSettings: {},
      listNote: `Listenart von Hand gesetzt: ${kind.label}`,
      dirty: true,
      saved: false,
    });
  },

  setListColumn: (column, field) => {
    const mapping = get().listMapping.map((entry) =>
      entry.column === column
        ? { ...entry, field, confidence: 'manual' as const }
        : // A field may only be claimed once: giving it to this column takes
          // it from whoever had it.
          entry.field === field && field !== ''
          ? { ...entry, field: '', confidence: 'none' as const }
          : entry,
    );
    set({ listMapping: mapping, ...remapped(get(), 'liste', { mapping }), dirty: true, saved: false });
  },

  setListGroupBy: (keys) => {
    const { groupBy: _, ...rest } = get().listSettings;
    set({
      listSettings: keys === undefined ? rest : { ...rest, groupBy: [...keys] },
      dirty: true,
      saved: false,
    });
  },

  setListQuantity: (key, unit) => {
    const { quantityBy: _, unit: __, ...rest } = get().listSettings;
    set({
      listSettings: {
        ...rest,
        ...(key === undefined ? {} : { quantityBy: key }),
        ...(unit === undefined || unit === '' ? {} : { unit }),
      },
      dirty: true,
      saved: false,
    });
  },

  generateFromListNow: () => {
    const { listTable, listKind, listMapping, listSettings, project } = get();
    if (!listTable || !listKind || !project) return;

    const result = generateFromList(listTable, listMapping, listKind, listSettings, 'list2lv');
    if (result.proposals.length === 0) {
      get().toast('Keine Positionen', 'Bitte mindestens eine Merkmalsspalte zuordnen.');
      return;
    }

    const lv = generateInto(
      { titles: result.titles, proposals: result.proposals, warnings: result.warnings },
      { moduleKey: 'list2lv' },
    );
    const grouping =
      listSettings.groupBy === undefined
        ? 'alle Merkmale'
        : listSettings.groupBy.length === 0
          ? 'alles eine Position'
          : listSettings.groupBy.join(', ');
    const at = now();

    set({
      project: {
        ...project,
        titles: lv.titles,
        positions: lv.positions,
        log: appendLog(
          project.log,
          'generation',
          `LV aus Liste erzeugt: ${listKind.label} · ${lv.positions.length} Positionen · gleich in: ${grouping}${listSettings.quantityBy ? ` · Menge aus ${listSettings.quantityBy}` : ''}`,
          at,
        ),
      },
      warnings: [...result.warnings],
      selected: lv.positions[0]?.key ?? null,
      dirty: true,
      saved: false,
    });
    get().toast('LV aus Liste erzeugt', `${lv.positions.length} Positionen`);
  },

  loadDemoDoors: async () => {
    const { project, workflow } = get();
    const parsed = parseDoors(demoDoorTable, DEMO_DOOR_MAPPING);

    // Put the block in the chain if it is not there yet — loading a list the
    // workflow never reads would look like it worked and do nothing.
    let next = workflow;
    // The LV track's graph: into the Workflow node of its kind.
    if (isKindGraph(next)) next = blockInsertIn(next, 'tuerliste').workflow;
    else if (!hasBlock(next, 'tuerliste')) {
      const added = addBlock(next, 'tuerliste');
      next = added.workflow;
      const consumer = next.blocks.find(
        (block) => connectionProblem(next, added.instance.id, block.id) === null,
      );
      if (consumer) next = connect(next, added.instance.id, consumer.id);
    }

    const mismatches = reconcileDoors(get().rooms, parsed.openings);
    // The demo's door list as a Stand: table and mapping, no bytes.
    const applied = standApply(get(), { kind: 'tuerliste' }, { kind: 'load' }, DEMO_DOOR_FILE, { table: demoDoorTable, mapping: DEMO_DOOR_MAPPING }, now());

    set({
      workflow: next,
      openings: parsed.openings,
      doorFile: DEMO_DOOR_FILE,
      doorWarnings: [...parsed.warnings, ...mismatches],
      lastStand: applied.notice,
      project: project
        ? {
            ...projectWithStands(project, applied, now()),
            openings: parsed.openings,
            log: appendLog(
              project.log,
              'import',
              `Türliste importiert: ${DEMO_DOOR_FILE} · ${parsed.openings.length} Türen · ${mismatches.length} Abweichung(en) zum Raumbuch`,
              now(),
            ),
          }
        : project,
      dirty: true,
      saved: false,
    });

    await get().sourceLoaded({ kind: 'tuerliste' });
    get().toast(
      'Türliste geladen',
      `${parsed.openings.length} Türen${mismatches.length > 0 ? ` · ${mismatches.length} Abweichung(en)` : ''}`,
    );
  },

  loadDemoFixtures: async () => {
    const { project, workflow } = get();
    const parsed = parseFixtures(demoFixtureTable, DEMO_FIXTURE_MAPPING);

    let next = workflow;
    // The LV track's graph: into the Workflow node of its kind.
    if (isKindGraph(next)) next = blockInsertIn(next, 'einbauten').workflow;
    else if (!hasBlock(next, 'einbauten')) {
      const added = addBlock(next, 'einbauten');
      next = added.workflow;
      const consumer = next.blocks.find(
        (block) => connectionProblem(next, added.instance.id, block.id) === null,
      );
      if (consumer) next = connect(next, added.instance.id, consumer.id);
    }

    const stray = reconcileFixtures(get().rooms, parsed.fixtures);
    const findings = [...parsed.warnings, ...stray];
    const applied = standApply(get(), { kind: 'einbauten' }, { kind: 'load' }, DEMO_FIXTURE_FILE, { table: demoFixtureTable, mapping: DEMO_FIXTURE_MAPPING }, now());

    set({
      workflow: next,
      fixtures: parsed.fixtures,
      fixtureFile: DEMO_FIXTURE_FILE,
      fixtureWarnings: findings,
      lastStand: applied.notice,
      project: project
        ? {
            ...projectWithStands(project, applied, now()),
            fixtures: parsed.fixtures,
            log: appendLog(
              project.log,
              'import',
              `Einbauverzeichnis importiert: ${DEMO_FIXTURE_FILE} · ${parsed.fixtures.length} verwendbar · ${findings.length} Hinweis(e)`,
              now(),
            ),
          }
        : project,
      dirty: true,
      saved: false,
    });

    await get().sourceLoaded({ kind: 'einbauten' });
    get().toast(
      'Einbauten geladen',
      `${parsed.fixtures.length} Einbauten${findings.length > 0 ? ` · ${findings.length} Hinweis(e)` : ''}`,
    );
  },

  setRelationUnit: (key, measure) => {
    const { settings, project } = get();
    if (settings.relationUnits[key] === measure) return;
    const next: Settings = {
      ...settings,
      relationUnits: { ...settings.relationUnits, [key]: measure },
      // Same reflex as for a surface position: the price was per old unit.
      prices: { ...settings.prices, [key]: null } as PriceSet,
    };
    set({
      settings: next,
      project: project
        ? { ...project, settings: next as unknown as Record<string, unknown> }
        : project,
      dirty: true,
      saved: false,
    });
  },

  exportRuleSet: async (name) => {
    const { settings, project } = get();
    const stamp = new Date();
    const at = stamp.toISOString();

    const file = toRuleSet(settings.rules, { name, createdAt: at });
    const content = serialiseRuleSet(file);
    const fileName = ruleSetFileName(name, stamp);

    // A rule set is an interface file: it is what someone else reads back. In the project folder
    // it lies with the Mengenermittlung of the Gewerk.
    const placed = await placeOutput('mengenermittlung', fileName, content, 'application/json;charset=utf-8');
    const where = placed ? `${placed.folder}/${placed.fileName}` : `Download ${fileName}`;

    if (project) {
      const record = await recordOutput(projectForRecord(get(), project) ?? project, unconfirmedCount(settings.rules), {
        id: nextOutputId(),
        fileName: placed?.fileName ?? fileName,
        kind: 'json',
        purpose: 'schnittstelle',
        content,
        createdAt: at,
        folder: placed?.folder ?? null,
        tool: 'Regelsatz',
      });
      const next: Project = {
        ...project,
        outputs: [record, ...project.outputs],
        log: appendLog(project.log, 'export', `Regelsatz exportiert: ${where} · ${file.entries.length} Werte`, at),
      };
      set({ project: next, dirty: true, saved: false });
      await placeLineage(placed, next, at);
    }

    get().toast('Regelsatz erstellt', where);
  },

  importRuleSet: async (file) => {
    const { settings, project } = get();
    set({ busy: true });
    try {
      const parsed = parseRuleSet(await file.text());
      const { rules, report } = applyRuleSet(settings.rules, parsed);
      const next: Settings = { ...settings, rules };

      set({
        settings: next,
        ruleSetReport: { ...report, name: parsed.meta.name },
        project: project
          ? {
              ...project,
              settings: next as unknown as Record<string, unknown>,
              log: appendLog(
                project.log,
                'import',
                `Regelsatz eingelesen: „${parsed.meta.name}" · ${ruleSetSummary(report)}`,
                now(),
              ),
            }
          : project,
        dirty: true,
        saved: false,
      });

      get().toast(`Regelsatz „${parsed.meta.name}"`, ruleSetSummary(report));
    } catch (error) {
      get().toast(
        error instanceof RuleSetError ? 'Regelsatz nicht lesbar' : 'Import fehlgeschlagen',
        error instanceof Error ? error.message : 'Die Datei konnte nicht gelesen werden.',
      );
    } finally {
      set({ busy: false });
    }
  },

  setUnit: (key, measure) => {
    const { settings, project } = get();
    const definitionKey = key as keyof UnitSet;
    if (!choicesFor(definitionKey).includes(measure)) return;
    if (settings.units[definitionKey] === measure) return;

    const before = measureFor(definitionKey, settings.units);
    const next: Settings = {
      ...settings,
      units: { ...settings.units, [definitionKey]: measure },
      // The price was per old unit. Keeping it would turn €/m into €/Stk
      // silently, which is worse than an empty field.
      prices: { ...settings.prices, [definitionKey]: null } as PriceSet,
    };

    set({
      settings: next,
      project: project
        ? {
            ...project,
            settings: next as unknown as Record<string, unknown>,
            log: appendLog(
              project.log,
              // `edit` rather than a new log kind: the kinds are part of the
              // persisted project format, and widening that enum for a label
              // would mean a schema bump with a no-op migration. A changed
              // unit is an edit by the planner, which is what this says.
              'edit',
              `Abrechnungseinheit geändert: ${FINISH_LABEL[definitionKey]} ${MEASURES[before].label} (${MEASURES[before].unit}) → ${MEASURES[measure].label} (${MEASURES[measure].unit}). Einheitspreis entfällt, Menge wird neu gerechnet.`,
              now(),
            ),
          }
        : project,
      dirty: true,
      saved: false,
    });

    get().toast(
      'Abrechnungseinheit geändert',
      `${FINISH_LABEL[definitionKey]} · ${MEASURES[measure].unit} · Einheitspreis neu angeben`,
    );
  },

  generateLv: async (options) => {
    const { project, settings, rooms, workflow, bim } = get();
    if (!project) return;
    // ↻ on a node: what is current since the last run is passed on.
    const target = options?.target;
    // `force` (sourceLoaded): the target runs, nothing else runs again, the LV is not written.
    const force = !!(target && options?.force);
    const last = get().runReport;
    const then = get().runFingerprints;
    // The block files and the active Stände' checksums: what every fingerprint is made with.
    const filesOf = (id: string) => fingerprintFilesNow(get())[id] ?? [];
    const changed = target && last && then ? changedSince(workflow, then, filesOf) : null;
    // Only a run that is no `sourceLoaded` run settles the pending sources.
    const settle = () => {
      if (!force) settlePending(get, set);
    };

    // Files the converter blocks wrote in this run (0042), for the app to offer.
    const filed: Record<string, FiledFile> = {};
    // The LV block that makes the project's LV, found before the run.
    const mainLv = mainLvBlock(workflow);
    const report = await runWorkflow(
      workflow,
      buildRunners({
        rooms,
        bimRooms: bim.mapped?.rooms ?? [],
        ifcModelle: bim.model ? [ifcModelOfBim(bim.fileName ?? 'Modell', bim.model, get().ifcSource)] : [],
        openings: get().openings,
        fixtures: get().fixtures,
        bimTable:
          bim.model && bim.pickedType && bim.pickedFields.length > 0
            ? (() => {
                const built = elementTable(bim.model, bim.pickedType, bim.pickedFields, {
                  fileName: bim.fileName ?? undefined,
                  filters: bim.filters,
                  includeUnclear: bim.includeUnclear,
                });
                return { table: built.table, note: built.note };
              })()
            : null,
        list: {
          table: get().listTable,
          kind: get().listKind,
          mapping: get().listMapping,
          settings: get().listSettings,
        },
        fans: {
          table: get().fansTable,
          settings: get().fansMapping
            ? {
                mapping: get().fansMapping as ComponentMapping,
                derived: get().fansDerived,
                titleKey: '01',
                titleName: 'Bauteile',
              }
            : null,
        },
        checkRules: get().checkRules,
        info: project.info,
        notes: get().notes,
        services: get().services,
        existing: project.positions,
        existingTitles: project.titles,
        // Only the main LV carries the manual layer.
        ...(mainLv ? { mainLv: mainLv.block.id } : {}),
        settings,
        moduleKey: MODULE_OPTIONS.moduleKey,
        // The files each block instance holds (0024), the module blocks' context (0029).
        files: (id) => get().blockFiles[id]?.at(-1),
        fileList: (id) => get().blockFiles[id] ?? [],
        equivalent: get().equivalent,
        hints: get().hints,
        costsAssignment: get().costsAssignment,
        lvName: get().trackContext?.name ?? project.name,
        trade: get().trackContext?.trade ?? (project.info.gewerk || null),
        track: get().trackContext?.track ?? null,
        // Round 3 (0040): the blocks that read their own store slice, and the stack.
        state: () => get(),
        stack: () => get().stackAccess?.read() ?? null,
        now: () => now(),
        ablegen: (id, file) => {
          filed[id] = file;
        },
      }),
      {
        ...(target
          ? { target, reuse: last, isStale: (id: string) => (force ? id === target : !changed || changed.has(id)) }
          : {}),
        // „aktualisieren aus“: a frozen block passes on what it kept.
        frozen: (id) => frozenBundleOf(blockAt(workflow, id)),
        onProgress: (progress) => useRunProgress.setState({ progress, target: target ?? null }),
        ...(options?.showProgress ? { breathe: true } : {}),
      },
    );
    useRunProgress.setState({ progress: null, target: null });

    // What the blocks looked like for this run: a later change makes them out of date. A
    // block a refresh did not need keeps its fingerprint of the run it last ran in.
    // What ran in this run, not passed on from the last one or from a frozen block.
    const passed = new Set([...(report.reused ?? []), ...(report.frozen ?? [])]);
    const fresh = report.ran.filter((id) => !passed.has(id));
    const nowPrints = blockFingerprints(workflow, filesOf);
    const needed = target ? new Set(neededFor(workflow, target.split('/'))) : null;
    const kept = new Set((report.reused ?? []).filter((id) => !needed?.has(id)));
    const keepsOld = (id: string) => kept.has(id) || [...kept].some((k) => k.startsWith(`${id}/`));
    // A kept block behind one that ran again is out of date: its input is not what it saw.
    const ranAgain = new Set(fresh);
    const behind = needed
      ? changedSince(workflow, Object.fromEntries(Object.entries(nowPrints).map(([id, fp]) => [id, ranAgain.has(id) ? `${fp}!` : fp])), filesOf)
      : new Set<string>();
    // A forced run never writes the LV (below): a main LV block it had to run gives an output the
    // project does not have, so it reads „veraltet“.
    const mainRid = mainLv ? reportId(mainLv.path, mainLv.block.id) : null;
    const forcedMain = force && mainRid !== null && fresh.includes(mainRid);
    set({
      runFingerprints: {
        ...(needed && then
          ? Object.fromEntries(
              Object.entries(nowPrints).map(([id, fp]) => [id, kept.has(id) && behind.has(id) ? '!' : keepsOld(id) ? (then[id] ?? fp) : fp]),
            )
          : nowPrints),
        ...(forcedMain && mainRid ? { [mainRid]: '!' } : {}),
      },
    });
    // What the module blocks produced — reachable from the store like the checks.
    const moduleResults = moduleResultsOf(report.outputs, report.ran);
    const hintTable = moduleResults.hinweistabellen.at(-1);
    // Reports of the own blocks (0043), kept beside the module results.
    set({ ownBlockRuns: ownRunsFrom(report) });
    // The Schätzpreise proposals stay on their blocks, so their page lists them after opening.
    const keptProposals = keepEstimateProposals(get().workflow, report.outputs);
    set({
      moduleResults,
      filedFiles: filed,
      ...(hintTable ? { hints: hintTable.zeilen } : {}),
      ...(keptProposals !== get().workflow ? { workflow: keptProposals } : {}),
    });
    // The offers of a Preisspiegel go into the Preisdatenbank by themselves (0051);
    // a block with config `preisdatenbank: false` (every demo block) keeps them out.
    if (moduleResultsOf(report.outputs, fresh).preisspiegel.length > 0) void get().pricesFromBidComparison({ still: true });

    // Findings travel with the run, like everything else the chain produced.
    // Null rather than an empty result when no check ran at all: „nothing
    // found" and „not checked" are different answers.
    const checks = checkResultsOf(report.outputs, report.ran);
    const checkResult =
      checks.length === 0
        ? null
        : {
            findings: checks.flatMap((entry) => entry.findings),
            ran: [...new Set(checks.flatMap((entry) => entry.ran))],
            notRun: checks.flatMap((entry) => entry.notRun),
          };

    // Whichever block ended up holding an LV — the app does not need to know
    // which instance that was, and a planner may well have renamed it.
    // An LV a block only read or previewed („GAEB → LV“, LV-Morph) is not one of them.
    const produced = generatedLvs(report);
    const proposals = report.ran.flatMap((id) =>
      valuesOf<ProposalResult>(report.outputs.get(id), 'positions'),
    );
    // A refresh that did not reach the main LV leaves the project's LV as it is (the manual layer
    // stays): it shows what the blocks gave.
    if (target && (force || !mainRid || !fresh.includes(mainRid))) {
      set({ runReport: report, warnings: [...get().doorWarnings, ...get().fixtureWarnings, ...proposals.flatMap((r) => [...r.warnings])], checkResult });
      if (!force) get().toast('Aktualisiert', runSummary(report));
      settle();
      return;
    }
    // The door-list findings travel with every run: they are about the source
    // documents, not about this generation, and they stay until the documents
    // change.
    const warnings = [
      ...get().doorWarnings,
      ...get().fixtureWarnings,
      ...proposals.flatMap((r) => [...r.warnings]),
    ];

    if (produced.length === 0) {
      // Nothing was produced: say what stopped it rather than leaving the
      // button looking broken.
      const blocking = report.skipped.filter((entry) => !entry.upstream);
      set({ runReport: report, warnings, checkResult });
      // A Spur whose chain has no LV block (Produkte, Lese-LV …) ran fine.
      const withoutLv = !hasBlock(workflow, 'lv');
      if (
        withoutLv &&
        (hasModuleResults(moduleResults) || get().ownBlockRuns.length > 0)
      ) {
        get().toast('Kette ausgeführt', runSummary(report));
        settle();
        return;
      }
      get().toast(
        'Kein LV erzeugt',
        blocking[0] ? `${blocking[0].label}: ${blocking[0].reason}` : runSummary(report),
      );
      settle();
      return;
    }

    // Already carries the manual layer: the LV block produced it that way, so
    // every block behind it saw the LV the planner actually has.
    // The main LV's output by its report id; a workflow without one keeps the last.
    const mainOut = mainLv
      ? valuesOf<GenerationResult & { kind?: unknown }>(report.outputs.get(reportId(mainLv.path, mainLv.block.id)), 'lv').find((x) => x.kind === undefined)
      : undefined;
    const lv = (mainOut ?? produced[produced.length - 1]) as GenerationResult;
    let log = appendLog(
      project.log,
      'generation',
      `LV erzeugt: ${lv.positions.length} Positionen, ${withoutAnyPrice(lv.positions) ? 'noch keine Preise' : `Summe ${eur(netTotal(lv.positions))}`} · ${runSummary(report)}`,
      now(),
    );
    // Positions whose source row is gone are named, never dropped silently.
    const named = (list: readonly GonePosition[]) => list.map((g) => `${g.oz} ${g.shortText}`).join('; ');
    const goneKept = (lv.gone ?? []).filter((g) => g.kept);
    const goneDropped = (lv.gone ?? []).filter((g) => !g.kept);
    if (goneKept.length > 0) log = appendLog(log, 'generation', `Quellzeile entfallen, Position bleibt als „entfallen“ mit den Werten von Hand: ${named(goneKept)}`, now());
    if (goneDropped.length > 0) log = appendLog(log, 'generation', `Quellzeile entfallen, Position ohne Werte von Hand aus dem LV genommen: ${named(goneDropped)}`, now());

    // The main LV's Schätzpreise stay known after the file is opened again.
    const keptFills = mainLv
      ? keepEstimateFills(get().workflow, mainLv.block.id, estimateFillsOf((mainOut as LvWithFills | undefined)?.priceFills))
      : get().workflow;
    set({
      ...(keptFills !== get().workflow ? { workflow: keptFills } : {}),
      project: { ...project, titles: lv.titles, positions: lv.positions, log },
      // The inputs this LV was calculated from: the export record of a stale LV names them.
      lvBasis: { ...(project.sourceFile !== undefined ? { sourceFile: project.sourceFile } : {}), sourceRevision: project.sourceRevision },
      warnings,
      runReport: report,
      checkResult,
      flowStep: 4,
      selected: lv.positions[0]?.key ?? null,
      dirty: true,
      saved: false,
    });
    // What moved since a source was replaced is listed for acknowledgement.
    set({ sourceValues: sourceValuesAfterGenerierung(get()) });
    get().toast('LV erzeugt', `${lv.positions.length} Positionen · ${runSummary(report)}`);
    settle();
  },

  sourceLoaded: (source) => sourceLoadedWith(get, set, source),

  setView: (view) => set({ view }),
  setFilter: (filter) => set({ filter }),
  setSearch: (search) => set({ search }),
  select: (selected) => set({ selected }),
  toggleTitle: (title) =>
    set((s) => ({ collapsed: { ...s.collapsed, [title]: !s.collapsed[title] } })),

  addManualPosition: () => {
    const { project } = get();
    if (!project) return;
    const title = project.titles[0]?.key ?? '01';
    const position = manualPosition(
      { title, unit: 'psch', shortText: 'Neue Position' },
      project.positions,
    );
    set({
      project: withStep(
        project,
        {
          ...project,
          positions: [...project.positions, position],
          log: appendLog(project.log, 'edit', `Position manuell angelegt: ${position.oz}`, now()),
        },
        'Position anlegen',
      ),
      selected: position.key,
      dirty: true,
      saved: false,
    });
  },

  requestUnlock: (unlockRequest) => set({ unlockRequest }),

  applyManualValue: (value, reason) => {
    const { project, unlockRequest } = get();
    if (!project || !unlockRequest) return;
    const target = project.positions.find((p) => p.key === unlockRequest.positionKey);
    if (!target) return;
    const { position, change } = setOverride(
      target,
      unlockRequest.field,
      value,
      reason,
      now(),
      nextHistoryId(project.manualHistory),
    );
    set({
      project: withStep(
        project,
        {
          ...project,
          positions: project.positions.map((p) => (p.key === position.key ? position : p)),
          manualHistory: [change, ...project.manualHistory],
          log: appendLog(
            project.log,
            'edit',
            `${position.oz} ${unlockRequest.field}: manuell geändert auf ${String(value)} · ${reasonText(reason)}`,
            now(),
          ),
        },
        `${FIELD_WORD[unlockRequest.field] ?? unlockRequest.field} ${position.oz}`,
      ),
      unlockRequest: null,
      dirty: true,
      saved: false,
    });
  },

  resetValue: (positionKey, field) => {
    const { project } = get();
    if (!project) return;
    const target = project.positions.find((p) => p.key === positionKey);
    if (!target) return;
    const position = resetOverride(target, field);
    set({
      project: withStep(
        project,
        {
          ...project,
          positions: project.positions.map((p) => (p.key === positionKey ? position : p)),
          log: appendLog(
            project.log,
            'reset',
            `${position.oz} ${field}: auf Quellwert zurückgesetzt`,
            now(),
          ),
        },
        `${FIELD_WORD[field] ?? field} ${position.oz} zurückgesetzt`,
      ),
      dirty: true,
      saved: false,
    });
  },

  showBreakdown: (breakdownKey) => set({ breakdownKey }),

  openUpdate: () => set({ updateState: { stage: 'pick', decisions: {} } }),
  closeUpdate: () => set({ updateState: null }),

  loadUpdateSource: () => {
    const { project, settings, rooms } = get();
    if (!project) return;
    const parsed = parseRooms(demoTableV2, project.mapping);
    const result = generate({ rooms: parsed.rooms, ...settings });
    const plan = planUpdate(project.positions, rooms, parsed.rooms, result, MODULE_OPTIONS);
    set({
      updateState: {
        stage: 'preview',
        table: demoTableV2,
        fileName: DEMO_FILE_V2,
        rooms: parsed.rooms,
        warnings: [...parsed.warnings, ...result.warnings],
        result,
        plan,
        decisions: {},
      },
    });
  },

  setDecision: (id, decision) =>
    set((s) =>
      s.updateState
        ? {
            updateState: {
              ...s.updateState,
              decisions: { ...s.updateState.decisions, [id]: decision },
            },
          }
        : s,
    ),

  applyUpdateNow: () => {
    const { project, updateState } = get();
    if (!project || !updateState?.plan || !updateState.result || !updateState.rooms) return;
    const applied = applyUpdate(
      project.positions,
      project.manualHistory,
      updateState.plan,
      updateState.result,
      updateState.decisions,
      MODULE_OPTIONS,
    );
    const diff = updateState.plan.rooms;
    // The new version of the room list is a Stand of its own; the demo has no bytes.
    const stand = standApply(get(), { kind: 'raumliste' }, { kind: 'load' }, updateState.fileName ?? 'Raumliste', updateState.table ? { table: updateState.table, mapping: project.mapping } : {}, now());
    const log = appendLog(
      stand.log ? appendLog(project.log, stand.log.kind, stand.log.text, now()) : project.log,
      'update',
      `Quelle aktualisiert: ${updateState.fileName} · ${diff.added.length} neu, ${diff.changed.length} geändert, ${diff.removed.length} entfernt · ${updateState.plan.effects.length} Positionen betroffen, ${updateState.plan.conflicts.length} Konflikt(e)`,
      now(),
      applied.details,
    );
    set({
      lastStand: stand.notice,
      project: {
        ...project,
        stands: stand.stands,
        rooms: updateState.rooms,
        sourceFile: updateState.fileName ?? project.sourceFile,
        sourceRevision: project.sourceRevision + 1,
        positions: applied.positions,
        manualHistory: applied.manualHistory,
        log,
      },
      rooms: updateState.rooms,
      warnings: updateState.warnings ?? [],
      sourceTable: updateState.table ?? null,
      updateState: null,
      sourceValues: sourceValuesAfterGenerierung({
        ...get(),
        sourceValues: {
          ...get().sourceValues,
          file: updateState.fileName ?? get().sourceValues.file,
          before: get().sourceValues.before ?? sourceValueSnapshot(project.positions),
        },
        project: { ...project, positions: applied.positions },
      }),
      filter: applied.openConflicts > 0 ? 'conflict' : 'all',
      dirty: true,
      saved: false,
    });
    get().toast(
      'Quelle aktualisiert',
      `${updateState.plan.effects.length} Positionen betroffen${applied.openConflicts > 0 ? ` · ${applied.openConflicts} Konflikt offen` : ''}`,
    );
  },

  openExport: () => {
    const project = get().project;
    if (!project || project.positions.length === 0) return;
    set({
      exportState: {
        format: 'x83',
        version: '3.3',
        titles: Object.fromEntries(project.titles.map((t) => [t.key, true])),
        sourceRefs: false,
        // Default to disposable: nothing becomes evidence by habit.
        purpose: 'arbeitsstand',
        pdfPrices: false,
        pdfVat: 19,
        recipient: '',
        tool: 'Bluebeam',
      },
    });
  },

  setExport: (patch) =>
    set((s) => (s.exportState ? { exportState: { ...s.exportState, ...patch } } : s)),

  closeExport: () => set({ exportState: null }),

  /**
   * Produce a file and remember where it came from.
   *
   * Three things happen that did not before: the file goes into the folder for
   * its purpose rather than into Downloads, its bytes get a checksum, and the
   * project state it was made from is recorded — which is what later answers
   * "what changed since we sent this".
   */
  runExport: async () => {
    const { project, exportState } = get();
    if (!project || !exportState) return { ok: false, reason: 'Nichts zu exportieren.' };
    // An LV that is not current goes out only when asked once.
    const question = staleExportQuestion(get());
    if (question && !exportState.allowStale) return { ok: false, reason: question, stale: true };

    const positions = project.positions.filter((p) => exportState.titles[p.title]);
    const titles = project.titles.filter((t) => exportState.titles[t.key]);
    const stamp = new Date();
    // The PDF is bytes, not text: `stationsDatei` keeps it apart rather than squeezing it through a
    // conversion that would corrupt it.
    const file = stationsFile({ titles, positions }, project, {
      format: exportState.format,
      version: exportState.version,
      sourceRefs: exportState.sourceRefs,
      pdfPrices: exportState.pdfPrices,
      pdfVat: exportState.pdfVat,
      stamp,
      summenRegel: sumsRuleNow(get()),
      allowMissingQuantity: exportState.allowMissingQuantity === true,
      mask: get().lvOptions.mask,
    });
    if ('blocked' in file) {
      // Nothing written; the caller shows the reason and offers the override.
      return { ok: false, reason: missingQuantityReason(file.blocked, 'ausdrücklich ohne Mengen exportieren') };
    }

    const qualifier =
      exportState.purpose === 'versendet'
        ? exportState.recipient
        : exportState.purpose === 'schnittstelle'
          ? exportState.tool
          : undefined;
    const fileName = outputFileName({
      label: file.label,
      extension: file.extension,
      date: stamp,
      ...(qualifier ? { qualifier } : {}),
    });

    await get().exportWrite(
      {
        fileName,
        content: file.content,
        mime: file.mime,
        kind: file.kind,
        what: `${file.kind.toUpperCase()} · ${positions.length} Positionen`,
        extra: file.withoutKind,
        note: file.note,
      },
      {
        purpose: exportState.purpose,
        ...(exportState.purpose === 'versendet' && exportState.recipient ? { recipient: exportState.recipient } : {}),
        ...(exportState.purpose === 'schnittstelle' ? { tool: exportState.tool } : {}),
      },
    );
    set({ exportState: null });
    return { ok: true };
  },

  exportWrite: async (file, target = { purpose: 'arbeitsstand' }) => {
    const { project, settings } = get();
    if (!project) return null;
    const at = now();
    const bytes = typeof file.content === 'string' ? null : file.content;
    // Every LV file — whatever its purpose — lies in the LV folder of the Gewerk.
    const placed = await placeOutput('lv', file.fileName, file.content, file.mime);
    const fileName = placed?.fileName ?? file.fileName;

    const record = await recordOutput(projectForRecord(get(), project) ?? project, unconfirmedCount(settings.rules), {
      id: nextOutputId(),
      fileName,
      kind: file.kind,
      purpose: target.purpose,
      // The checksum is over what was really written, which for a PDF is the
      // bytes — hashing an empty string would make every PDF identical.
      ...(bytes ? { bytes } : { content: file.content as string }),
      createdAt: at,
      folder: placed?.folder ?? null,
      ...(target.recipient ? { recipient: target.recipient } : {}),
      ...(target.tool ? { tool: target.tool } : {}),
    });

    const where = placed ? `${placed.folder}/` : 'Download ';
    const next: Project = {
      ...(get().project as Project),
      outputs: [record, ...(get().project as Project).outputs],
      log: appendLog(
        (get().project as Project).log,
        'export',
        `Export: ${file.what} · ${PURPOSE_LABEL[target.purpose]} → ${where}${fileName}${file.extra ? ` · ${file.extra}` : ''}`,
        at,
      ),
    };

    set({ project: next, dirty: true, saved: false });
    await placeLineage(placed, next, at);
    get().toast('Export erstellt', `${where}${fileName}${file.note ? ` · ${file.note}` : ''}`);
    return `${where}${fileName}`;
  },

  outputWrite: async (blockId, options = {}) => {
    const s = get();
    const instance = s.workflow.blocks.find((b) => b.id === blockId);
    if (!instance || !isOutputBlock(instance.definition)) {
      return { ok: false, reason: 'Kein Ausgabe-Baustein.' };
    }
    const name = blockById(instance.definition)?.name ?? instance.definition;
    const p: OutputPrepared | null = outputFromRun(s.runReport?.outputs.get(blockId)?.list, blockId);
    if (!p) return { ok: false, reason: `„${name}“ ist noch nicht gelaufen — erst die Kette ausführen.` };
    // The format of the config now: a format changed after the run is written as chosen, or refused
    // with its reason — never the old one silently.
    const formate = OUTPUT_FORMATE[p.outputBlock];
    const chosen = typeof instance.config.format === 'string' ? instance.config.format : p.format;
    const format = formate.formate.find((f) => f.id === chosen);
    if (!format) return { ok: false, reason: `Format „${chosen}“ gibt es bei „${name}“ nicht.` };
    if (format.geplant) return { ok: false, reason: format.geplant };
    if (!s.project) return { ok: false, reason: 'Kein Projekt geöffnet.' };

    const stamp = new Date();
    // Set by `station` when the GAEB gate stops the file.
    const gate: { blocked: MissingQuantity[] | null } = { blocked: null };
    const station = (f: ExportFormat, pdfPrices = false): ToWritingFile | null => {
      const lv = p.lv as NonNullable<OutputPrepared['lv']>;
      const d = stationsFile(lv, s.project as Project, {
        format: f,
        version: '3.3',
        sourceRefs: false,
        pdfPrices,
        pdfVat: 19,
        stamp,
        summenRegel: sumsRuleNow(get()),
        allowMissingQuantity: options.allowMissingQuantity === true,
        mask: get().lvOptions.mask,
      });
      if ('blocked' in d) {
        gate.blocked = d.blocked;
        return null;
      }
      const n = lv.positions.filter((x) => !x.flags.isRemoved).length;
      return {
        fileName: outputFileName({ label: d.label, extension: d.extension, date: stamp }),
        content: d.content,
        mime: d.mime,
        kind: d.kind,
        what: `${d.kind.toUpperCase()} · ${n} Positionen · Baustein „${name}“`,
        extra: d.withoutKind,
        note: d.note,
      } satisfies ToWritingFile;
    };
    const lvData = () => {
      const lv = p.lv as NonNullable<OutputPrepared['lv']>;
      return { name: lv.name, titles: lv.titles, positions: lv.positions };
    };

    let file: ToWritingFile | null = null;
    if (p.outputBlock === 'tabelle-gaeb') {
      if (p.lv) file = station(format.id as ExportFormat);
      else if (p.file) {
        if (chosen !== p.format) {
          return { ok: false, reason: `Die Datei wurde als ${p.format.toUpperCase()} vorbereitet — nach dem Formatwechsel erst die Kette ausführen.` };
        }
        file = { fileName: p.file.name, content: p.file.content, mime: p.file.mime, kind: p.format, what: `${p.format.toUpperCase()} aus einer Tabelle · Baustein „${name}“` };
      }
    } else if (p.outputBlock === 'pdf-schreiben') {
      file = station('pdf', format.id === 'bepreist');
    } else if (p.outputBlock === 'weitere-formate') {
      if (format.id === 'csv') file = station('csv');
      else if (format.id === 'word-lv') {
        const w = get().exportWordLv({}, lvData());
        if (w) file = { fileName: w.name, content: w.bytes, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'docx', what: `Word-LV · Baustein „${name}“` };
      } else {
        const x = get().exportExcelLv({ prices: format.id === 'excel-lv-preise', longText: true }, lvData());
        if (x) {
          file = {
            fileName: x.name,
            content: x.bytes,
            mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            kind: 'xlsx',
            what: `Excel-LV${format.id === 'excel-lv-preise' ? ' bepreist' : ''} · Baustein „${name}“`,
            note: x.hints[0] ?? '',
          };
        }
      }
    } else if (p.outputBlock === 'austausch-schreiben') {
      const lv = p.lv as NonNullable<OutputPrepared['lv']>;
      const project = s.project;
      const r = lvJson({
        name: project.name,
        datei: `${project.name}.gbn`,
        projektformat: SCHEMA_VERSION,
        lvs: [
          {
            spur: s.trackContext?.track ?? null,
            lvName: lv.name,
            gewerk: s.trackContext?.trade ?? (project.info.gewerk?.trim() || null),
            losNr: null,
            projekt: { ...project, titles: lv.titles, positions: lv.positions },
          },
        ],
      });
      if (!r.ok) return { ok: false, reason: r.grund };
      file = {
        fileName: `${project.name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'LV'}.lvstudio-lv.json`,
        content: `${JSON.stringify(r.lv, null, 2)}\n`,
        mime: 'application/json;charset=utf-8',
        kind: 'lvstudio-lv',
        what: `lvstudio-lv/1 · Baustein „${name}“`,
      };
    } else if (p.outputBlock === 'bericht-schreiben' && p.findings) {
      if (format.id === 'pdf') {
        const r = tableToPdf(p.findings, { datum: stamp, titel: p.findings.name });
        if (!r.ok) return { ok: false, reason: r.fehler };
        file = { fileName: r.ergebnis.dateiname, content: r.ergebnis.bytes, mime: 'application/pdf', kind: 'pdf', what: `Prüfbericht · ${p.findings.zeilen.length} Befunde · Baustein „${name}“` };
      } else {
        const r = tableToCsv(p.findings);
        if (!r.ok) return { ok: false, reason: r.fehler };
        file = { fileName: r.ergebnis.dateiname, content: r.ergebnis.text, mime: 'text/csv;charset=utf-8', kind: 'csv', what: `Befunde · ${p.findings.zeilen.length} Zeilen · Baustein „${name}“` };
      }
    }
    if (gate.blocked) {
      return { ok: false, reason: missingQuantityReason(gate.blocked, '„Trotzdem schreiben“ wählen'), missing: gate.blocked };
    }
    if (!file) return { ok: false, reason: `„${name}“ hat nichts zu schreiben — kein LV angekommen.` };
    const where = await get().exportWrite(file);
    return where ? { ok: true, text: `${name}: ${where}` } : { ok: false, reason: 'Kein Projekt geöffnet.' };
  },

  exportBreakdown: () => {
    const project = get().project;
    if (!project) return;
    const name = breakdownFileName(project.name);
    download(name, quantityBreakdownCsv(project.positions), 'text/csv;charset=utf-8');
    get().toast('Export erstellt', name);
  },

  exportLog: () => {
    const project = get().project;
    if (!project) return;
    const name = `${project.name.replace(/[^\wäöüÄÖÜß-]+/g, '_')}_Protokoll.csv`;
    download(name, logToCsv(project.log), 'text/csv;charset=utf-8');
    get().toast('Export erstellt', name);
  },

  toggleTemplateTrade: (trade) =>
    set((state) => ({
      templateTrades: state.templateTrades.includes(trade)
        ? state.templateTrades.filter((key) => key !== trade)
        : TRADES.filter(
            (entry) => entry.key === trade || state.templateTrades.includes(entry.key),
          ).map((entry) => entry.key),
    })),

  exportTemplatePart: async (part) => {
    const { settings, templateTrades, project } = get();
    if (templateTrades.length === 0) return;

    const stamp = new Date();
    const at = stamp.toISOString();
    const template = buildTemplate(takeoffBrief(templateTrades, settings.rules, settings.units), {
      module: flaechenManifest.key,
      title: TEMPLATE_TITLE,
      ...(project ? { project: project.name } : {}),
      createdAt: at,
    });

    const { render, extension, mime, label } = TEMPLATE_PARTS[part];
    const content = render(template);
    const fileName = outputFileName({
      label: `Messliste_${label}`,
      extension,
      date: stamp,
      qualifier:
        templateTrades.length === TRADES.length ? 'alle-Gewerke' : templateTrades.join('-'),
    });

    // A template is a round-trip file: the thing you need to reproduce the
    // interface when the filled-in list comes back. That is `schnittstelle`,
    // not a draft, so it is kept rather than treated as disposable. In the
    // project folder it lies with the Mengenermittlung of the Gewerk.
    const placed = await placeOutput('mengenermittlung', fileName, content, mime);
    const where = placed ? `${placed.folder}/` : 'Download ';
    const placedName = placed?.fileName ?? fileName;

    if (project) {
      const record = await recordOutput(projectForRecord(get(), project) ?? project, unconfirmedCount(settings.rules), {
        id: nextOutputId(),
        fileName: placedName,
        kind: extension,
        purpose: 'schnittstelle',
        content,
        createdAt: at,
        folder: placed?.folder ?? null,
        tool: 'Messliste',
      });
      const next: Project = {
        ...project,
        outputs: [record, ...project.outputs],
        log: appendLog(
          project.log,
          'export',
          `Messliste: ${label} · ${templateTrades.length} Gewerke · Regelstand ${template.meta.ruleStamp} → ${where}${placedName}`,
          at,
        ),
      };
      set({ project: next, dirty: true, saved: false });
      await placeLineage(placed, next, at);
    }

    get().toast(
      'Messliste erstellt',
      `${where}${placedName}${template.meta.rulesConfirmed ? '' : ' · Regeln unbestätigt'}`,
    );
  },

  setMode: (mode) => set({ mode }),
  setAppTheme: (appTheme) => set({ appTheme }),
  setAccent: (accent) => set({ accent }),
  setBackground: (background) => set({ background }),
  toggleNav: () => set((s) => ({ navOpen: !s.navOpen })),

  toast: (title, sub) => {
    toastId += 1;
    const id = toastId;
    set((s) => ({ toasts: [...s.toasts, sub === undefined ? { id, title } : { id, title, sub }] }));
    setTimeout(() => get().dismissToast(id), 3400);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

// Another workflow (another Spur, a loaded file) starts on its top level (0058): a path into
// the last one's nodes could name a node of the same id here.
useStore.subscribe((s, before) => {
  if (s.kitPath.length > 0 && s.workflow.id !== before.workflow.id) useStore.setState({ kitPath: [] });
});

/* ---------- derived selectors ---------- */

export function visiblePositions(
  positions: readonly Position[],
  filter: LvFilter,
  search: string,
): Position[] {
  const needle = search.trim().toLowerCase();
  return positions.filter((p) => {
    const byFilter =
      filter === 'all'
        ? true
        : filter === 'manual'
          ? Object.keys(p.overrides).length > 0
          : filter === 'new'
            ? p.flags.isNew === true
            : filter === 'removed'
              ? p.flags.isRemoved === true
              : Object.keys(p.conflicts).length > 0;
    if (!byFilter) return false;
    if (needle === '') return true;
    return (
      p.oz.toLowerCase().includes(needle) ||
      p.source.shortText.toLowerCase().includes(needle) ||
      p.source.longText.toLowerCase().includes(needle)
    );
  });
}

export function headerCounts(project: Project | null) {
  if (!project) return { manual: 0, conflicts: 0, positions: 0, net: 0 };
  return {
    manual: countManualChanges(project.positions),
    conflicts: countConflicts(project.positions),
    positions: project.positions.filter((p) => !p.flags.isRemoved).length,
    net: netTotal(project.positions),
  };
}

/** What moved in the LV since a produced file went out. */
export function changesSinceOutput(
  project: Project | null,
  record: OutputRecord,
): ChangesSince | null {
  if (!project) return null;
  return changesSince(record, project.positions);
}

export function changeSummary(project: Project | null, record: OutputRecord): string {
  const changes = changesSinceOutput(project, record);
  return changes ? summarise(changes) : '—';
}

/** Is there already a file of this kind from exactly this state? */
export function duplicateOf(
  project: Project | null,
  kind: string,
  unconfirmed: number,
): OutputRecord | undefined {
  if (!project) return undefined;
  return existingFor(project.outputs, kind, originOf(project, unconfirmed));
}

export function unconfirmedRules(settings: Settings): number {
  return unconfirmedCount(settings.rules);
}
