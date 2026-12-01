/**
 * The working state of a Spur that is not the LV, folded into the project
 * (`Project.arbeitsstand`, gbn/7) and back.
 *
 * Both apps lost notes, services, catalogue, check rules, list tables, door
 * and fixture lists on every Spur switch, because `useStore` held them beside
 * the project and `oeffneSpur` carried only project and workflow. Each app
 * then folded them into its own key (`settings.stapel`, `settings.reiter`).
 * This is the one place now: `projektMitArbeitsstand` before a project leaves
 * the store (Spur switch, `.gbn` save, autosave), `arbeitsstandFelder` when one
 * comes in (`loadProject`). A missing entry resets the field — a Spur that had
 * no notes must not show the previous Spur's.
 *
 * Not folded, deliberately:
 * - the parsed IFC model and its text. A project records what was taken from
 *   a model, not the model (decision in `BimState.model`); the store keeps the
 *   picks (type, fields, filters) and says „IFC erneut laden" after reopening.
 *   `useStapel` keeps the text per Spur in memory while the app runs.
 * - the check result: findings are recomputed by the next run, and a stored
 *   one would describe an LV that may have changed since.
 */
import type { Agreement } from '@lv-studio/abrechnung';
import { defaultCheckRules } from '@lv-studio/check';
import { EMPTY_SOURCE_VALUES, type SourceValuesState } from '@lv-studio/core';
import { normalizeOzMask, type OzMask, type Project, type SourceRef, type SumRule } from '@lv-studio/lv-model';
import { asBlockDefinition } from '@lv-studio/eigene-bausteine';
import { blockById, type Workflow, readWorkflow } from '@lv-studio/workflow';
import { base64ToBytes, bytesToBase64 } from './kette.js';
import { type M3WorkState, m3Load, m3Save, overarchingPer } from './m3/index.js';
import { ownBlocksLoad, ownBlocksSave } from './m4/own-blocks.js';
import {
  type FormSheetsWorkState,
  formSheetsLoad,
  formSheetsSave,
} from './m6/form-sheets.js';
import { type ConstructionWorkState, constructionLoad, constructionSave } from './m7/construction.js';
import type { BlockFile } from './runners.js';
import { EMPTY_MODULE_RESULTS, type ModuleResults } from './runners-module.js';
import { staleNow } from './source-loaded.js';
import type { StoreState } from './store.js';

/** A block's file as the project keeps it: text as text, bytes as base64 (JSON has no bytes). */
export interface SavedFile {
  name: string;
  role?: string;
  text?: string;
  base64?: string;
}

/**
 * Counts of the module results, kept with the Spur so the Fahrplan of a Spur
 * that is not open still says what was done (decision 0029). Recomputed on
 * every fold from the last run; a count nobody ran is left out.
 */
export interface ModuleFacts {
  referenceProducts?: number;
  productNamesOpen?: number;
  comparisons?: number;
  costCheck?: { state: 'erledigt' | 'offen'; count?: string };
  /** Übergeordnet (0040): positions with a quantity per step (BE, Gerüst, Planung/Stundenlohn). */
  overarchingPer?: Partial<Record<'baustelleneinrichtung' | 'geruest' | 'planung', number>>;
  /** Vergabe (0058): bidders in the last Preisspiegel. */
  bidComparisonBidders?: number;
}

export function fileSave(d: BlockFile): SavedFile {
  return {
    name: d.name,
    ...(d.rolle ? { role: d.rolle } : {}),
    ...(typeof d.inhalt === 'string' ? { text: d.inhalt } : { base64: bytesToBase64(d.inhalt) }),
  };
}

export function fileLoad(d: SavedFile): BlockFile {
  return {
    name: d.name,
    ...(d.role ? { rolle: d.role } : {}),
    inhalt: d.text ?? base64ToBytes(d.base64 ?? ''),
  };
}

/** The Fahrplan facts of the module blocks, from a run's results. */
export function moduleFactsFrom(e: ModuleResults): ModuleFacts {
  const out: ModuleFacts = {};
  if (e.leitfabrikate.length > 0) {
    out.referenceProducts = e.leitfabrikate.reduce((n, l) => n + l.liste.length, 0);
  }
  if (e.produktchecks.length > 0) {
    out.productNamesOpen = e.produktchecks.reduce(
      (n, c) => n + c.befunde.filter((b) => b.severity === 'auffaellig').length,
      0,
    );
  } else if (e.neutralisierungen.length > 0) {
    // A name left in without the office's phrase, or one with no criteria behind it.
    out.productNamesOpen = e.neutralisierungen.reduce(
      (n, x) => n + x.neutralisierung.meldungen.filter((m) => m.art !== 'info').length,
      0,
    );
  }
  if (e.vergleiche.length > 0) out.comparisons = e.vergleiche.length;
  if (e.kostenabgleiche.length > 0) {
    const rows = e.kostenabgleiche.flatMap((a) => [...a.abgleich.kg, ...a.abgleich.gewerke]);
    const conspicuous = rows.filter((z) => z.status === 'auffaellig').length;
    const checked = rows.filter((z) => z.status !== 'nicht-geprueft').length;
    out.costCheck =
      conspicuous > 0
        ? { state: 'offen', count: `${conspicuous} auffällig` }
        : checked === 0
          ? { state: 'offen', count: 'nicht geprüft' }
          : { state: 'erledigt', count: `${checked} im Band` };
  }
  if ((e.uebergeordnet ?? []).length > 0) out.overarchingPer = overarchingPer(e);
  const mirror = e.preisspiegel.at(-1);
  if (mirror) out.bidComparisonBidders = mirror.bieter.length;
  return out;
}

/** How the LV is numbered and whether a move renumbers its title. Per project. */
export interface LvOptions {
  mask: OzMask;
  autoNumber: boolean;
  /**
   * Which kinds enter the net total and the title subtotals (0047). Absent
   * keys take `STANDARD_SUMMENREGEL` (Zulage in, Bedarf mit GP out);
   * Bedarf ohne GP and Wahl alternativ are never in.
   */
  sumRule?: Partial<SumRule>;
}

export interface WorkState {
  workflow?: Workflow;
  notes?: StoreState['notes'];
  topics?: StoreState['topics'];
  services?: StoreState['services'];
  catalogue?: StoreState['catalogue'];
  checkRules?: StoreState['checkRules'];
  list?: {
    table: StoreState['listTable'];
    file: StoreState['listFile'];
    kind: StoreState['listKind'];
    mapping: StoreState['listMapping'];
    settings: StoreState['listSettings'];
    note: StoreState['listNote'];
  };
  fans?: {
    table: StoreState['fansTable'];
    file: StoreState['fansFile'];
    mapping: StoreState['fansMapping'];
    derived: StoreState['fansDerived'];
    note: StoreState['fansNote'];
  };
  doors?: { file: StoreState['doorFile']; warnings: StoreState['doorWarnings'] };
  fixtures?: { file: StoreState['fixtureFile']; warnings: StoreState['fixtureWarnings'] };
  /** The takeoff picks on the model. The model itself is not here. */
  bim?: {
    fileName: string | null;
    pickedType: string | null;
    pickedFields: string[];
    filters: StoreState['bim']['filters'];
    includeUnclear: boolean;
  };
  sourceValues?: SourceValuesState;
  lvOptions?: LvOptions;
  /** Files per block instance (0029). */
  blockFiles?: Record<string, SavedFile[]>;
  hints?: StoreState['hints'];
  equivalent?: string;
  costAssignment?: StoreState['costsAssignment'];
  /** How estimated EPs came about (0063); the planner's own record, never exported. */
  priceDetermination?: StoreState['priceDetermination'];
  /** Confirmed or turned-down pairs of returned files (0064 B). */
  assignments?: StoreState['assignments'];
  moduleFacts?: ModuleFacts;
  /** The round-3 areas' working state (0040), one entry per area. */
  m3?: M3WorkState;
  /** Own blocks the workflow uses (0043): definitions, so a shared project still runs. */
  ownBlocks?: unknown[];
  /** Formblätter (0053): own fields' values and the award's check list. */
  formSheets?: FormSheetsWorkState;
  /**
   * Abrechnung of this Vergabe (the tool of phase „Bau“, 0058): Auftrags-LV, Aufmaße, Nachträge,
   * Rechnungen. Called `bau` until gbn/16; the migration and the `.lvprojekt` reader rename it.
   */
  billing?: ConstructionWorkState;
  /** The Auftrags-LV a Vergabe Spur chose (0058), handed on as `auftrag`. */
  contract?: Agreement;
  /** Inputs loaded since the LV was last brought up to date; optional, no format bump. */
  pendingSources?: SourceRef[];
  /**
   * The inputs the project's LV was calculated from while it is not current (package
   * B): written only with `pendingSources`, so the export record of a reopened stale project names the
   * files the LV really came from. Optional, no format bump.
   */
  lvBasis?: LvBasis;
  /**
   * The blocks (report ids) that read „veraltet“ when the project was saved:
   * written only with `pendingSources`, so opening marks only what was not current, not a main LV
   * updated before saving. Optional, no format bump.
   */
  staleBlocks?: string[];
}

/** The source facts of the run that wrote the project's LV (`lvBasis` in the store). */
export interface LvBasis {
  sourceFile?: string;
  sourceRevision: number;
}

/** A stored `lvBasis`, or null when it is missing or not readable. */
function lvBasisFrom(raw: unknown): LvBasis | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { sourceFile?: unknown; sourceRevision?: unknown };
  if (typeof r.sourceRevision !== 'number') return null;
  return { ...(typeof r.sourceFile === 'string' ? { sourceFile: r.sourceFile } : {}), sourceRevision: r.sourceRevision };
}

/** The working state of the store, as stored in the project. Empty parts are left out. */
export function workStateFrom(s: StoreState): WorkState {
  const out: WorkState = { workflow: s.workflow };
  if (s.notes.length > 0) out.notes = s.notes;
  if (s.topics.length > 0) out.topics = s.topics;
  if (s.services.length > 0) out.services = s.services;
  if (s.catalogue.length > 0) out.catalogue = s.catalogue;
  if (JSON.stringify(s.checkRules) !== JSON.stringify(defaultCheckRules()))
    out.checkRules = s.checkRules;
  if (s.listTable || s.listFile) {
    out.list = {
      table: s.listTable,
      file: s.listFile,
      kind: s.listKind,
      mapping: s.listMapping,
      settings: s.listSettings,
      note: s.listNote,
    };
  }
  if (s.fansTable || s.fansFile) {
    out.fans = {
      table: s.fansTable,
      file: s.fansFile,
      mapping: s.fansMapping,
      derived: s.fansDerived,
      note: s.fansNote,
    };
  }
  if (s.doorFile) out.doors = { file: s.doorFile, warnings: s.doorWarnings };
  if (s.fixtureFile) out.fixtures = { file: s.fixtureFile, warnings: s.fixtureWarnings };
  const bimFile = s.bim.fileName ?? s.workStateBim?.fileName ?? null;
  if (bimFile) {
    out.bim = s.bim.fileName
      ? {
          fileName: s.bim.fileName,
          pickedType: s.bim.pickedType,
          pickedFields: s.bim.pickedFields,
          filters: s.bim.filters,
          includeUnclear: s.bim.includeUnclear,
        }
      : (s.workStateBim as NonNullable<WorkState['bim']>);
  }
  if (s.sourceValues.open.length > 0 || s.sourceValues.before !== null) out.sourceValues = s.sourceValues;
  out.lvOptions = s.lvOptions;
  const files = Object.entries(s.blockFiles).filter(([, list]) => list.length > 0);
  if (files.length > 0) {
    out.blockFiles = Object.fromEntries(
      files.map(([id, list]) => [id, list.map(fileSave)]),
    );
  }
  if (s.hints.length > 0) out.hints = s.hints;
  if (s.equivalent !== '') out.equivalent = s.equivalent;
  if (s.costsAssignment.length > 0) out.costAssignment = s.costsAssignment;
  if (Object.keys(s.priceDetermination).length > 0) out.priceDetermination = s.priceDetermination;
  if (s.assignments.length > 0) out.assignments = s.assignments;
  // The last run's counts; without a run in this session the stored ones stay.
  const facts = moduleFactsFrom(s.moduleResults);
  const saved = (s.project?.workState as WorkState | undefined)?.moduleFacts;
  if (Object.keys(facts).length > 0) out.moduleFacts = facts;
  else if (saved) out.moduleFacts = saved;
  const m3 = m3Save(s);
  if (m3) out.m3 = m3;
  const own = ownBlocksSave(s);
  if (own) out.ownBlocks = own;
  const formSheets = formSheetsSave(s);
  if (formSheets) out.formSheets = formSheets;
  const billing = constructionSave(s);
  if (billing) out.billing = billing;
  if (s.contract) out.contract = s.contract;
  if (s.pendingSources.length > 0) {
    out.pendingSources = s.pendingSources;
    if (s.lvBasis) out.lvBasis = s.lvBasis;
    // What reads „veraltet“ now; without a run in this session the set read from the file stays.
    const stale = s.runFingerprints ? [...staleNow(s)] : s.savedStale;
    if (stale) out.staleBlocks = stale;
  }
  return out;
}

/** The project with the store's working state folded in — what a Spur or a `.gbn` keeps. */
export function projectWithWorkState(s: StoreState): Project | null {
  if (!s.project) return null;
  return { ...s.project, workState: workStateFrom(s) as Record<string, unknown> };
}

/**
 * The store fields a project's working state sets. Every field is present:
 * what the project does not carry is reset to its empty value.
 */
export function workStateFields(
  project: Project,
  empty: Pick<StoreState, 'checkRules' | 'lvOptions'>,
): Partial<StoreState> {
  const a = (project.workState ?? {}) as WorkState;
  const own = ownBlocksLoad(a.ownBlocks);
  // Ports on wires a gbn/14 migration left alone because they touch an own block (0058):
  // the project brings its copies, so they are looked up there before they are registered.
  const finde = (id: string) =>
    blockById(id) ??
    (own.ownBlocksProject ?? []).map(asBlockDefinition).find((d) => d.id === id);
  return {
    ...(a.workflow ? { workflow: readWorkflow(a.workflow, finde) } : {}),
    notes: a.notes ?? [],
    topics: a.topics ?? [],
    services: a.services ?? [],
    catalogue: a.catalogue ?? [],
    checkRules: a.checkRules ?? empty.checkRules,
    listTable: a.list?.table ?? null,
    listFile: a.list?.file ?? null,
    listKind: a.list?.kind ?? null,
    listMapping: a.list?.mapping ?? [],
    listSettings: a.list?.settings ?? {},
    listNote: a.list?.note ?? '',
    fansTable: a.fans?.table ?? null,
    fansFile: a.fans?.file ?? null,
    fansMapping: a.fans?.mapping ?? null,
    fansDerived: a.fans?.derived ?? [],
    fansNote: a.fans?.note ?? '',
    openings: project.openings,
    doorFile: a.doors?.file ?? null,
    doorWarnings: a.doors?.warnings ?? [],
    fixtures: project.fixtures,
    fixtureFile: a.fixtures?.file ?? null,
    fixtureWarnings: a.fixtures?.warnings ?? [],
    sourceValues: a.sourceValues ?? EMPTY_SOURCE_VALUES,
    lvOptions: a.lvOptions ? { ...a.lvOptions, mask: normalizeOzMask(a.lvOptions.mask) } : empty.lvOptions,
    workStateBim: a.bim ?? null,
    ifcHint: a.bim?.fileName
      ? `IFC „${a.bim.fileName}“ erneut laden: das Modell wird nicht in der Projektdatei gespeichert, nur was daraus übernommen wurde.`
      : null,
    checkResult: null,
    readResult: null,
    blockFiles: Object.fromEntries(
      Object.entries(a.blockFiles ?? {}).map(([id, list]) => [id, list.map(fileLoad)]),
    ),
    hints: a.hints ?? [],
    equivalent: a.equivalent ?? '',
    costsAssignment: a.costAssignment ?? [],
    priceDetermination: a.priceDetermination ?? {},
    assignments: a.assignments ?? [],
    moduleResults: EMPTY_MODULE_RESULTS,
    pendingSources: Array.isArray(a.pendingSources) ? a.pendingSources : [],
    // The LV's source facts are the project's own until a run writes the LV, unless it was saved stale.
    lvBasis: Array.isArray(a.pendingSources) && a.pendingSources.length > 0 ? lvBasisFrom(a.lvBasis) : null,
    savedStale:
      Array.isArray(a.pendingSources) && a.pendingSources.length > 0 && Array.isArray(a.staleBlocks)
        ? a.staleBlocks.filter((x): x is string => typeof x === 'string')
        : null,
    ...m3Load(a.m3),
    ...formSheetsLoad(a.formSheets),
    ...constructionLoad(a.billing, a.contract),
    ...own,
  };
}
