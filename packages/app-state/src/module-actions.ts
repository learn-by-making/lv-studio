/**
 * Store actions for the module blocks and the import paths the demo
 * loader takes too (`importGaebFile`, `adoptDoorList`,
 * `adoptFixtureList`).
 *
 * The rule of the house holds: a block's run produces what *could* change;
 * these actions are the planner's „ja" and write through core's paths —
 * `setOverride` for quantities and texts, `setzePreis` for the unit price —
 * so every value keeps its original, reason and timestamp, and a conflict is
 * never overwritten. Each action that changes the LV writes one log line and
 * one undo step.
 *
 * Kept apart from `store.ts` only for size; `useStore` spreads them in.
 */
import { sha256 } from '@lv-studio/archive';
import {
  appendLog,
  rememberStep,
  nextHistoryId,
  positionFromProposal,
  resolvePriceConflict,
  priceLocks,
  resetPrice,
  setOverride,
  setPrice,
  historyStep,
} from '@lv-studio/core';
import {
  DOOR_FIELDS,
  FIXTURE_FIELDS,
  parseDoors,
  parseFixtures,
  reconcileDoors,
  reconcileFixtures,
} from '@lv-studio/flaechen';
import { importGaeb } from '@lv-studio/gaeb';
import {
  costGroupPerPosition,
  setCostGroup,
  costGroupProposalsAsEntries,
  type PositionCostGroups,
  type PriceDetermination,
  pricingAdded,
  stepFromEstimatedPrice,
  type AssignmentEntry,
} from '@lv-studio/kosten';
import { readPositionsFile } from '@lv-studio/module-api';
import {
  asIncorporated,
  readAnswers as antwortenLesen,
  type HintStatus,
  type HintRow,
  hintTableXlsx,
  setTarget,
} from '@lv-studio/leselv';
import {
  type ColumnMapping,
  compareOz,
  type ManualChange,
  type Position,
  type Project,
  type SourceTable,
} from '@lv-studio/lv-model';
import {
  type Selection,
  type Decision,
  emptySelection,
  mark,
  clearMark,
} from '@lv-studio/lv-vergleich';
import {
  type Application,
  type ReimportConflict,
  type ReimportDecision as RueckimportEntscheidung,
  type StoredAssignment,
  ozKey,
  type ReimportOptions,
  compare as rueckimportVergleiche,
  apply,
} from '@lv-studio/rueckimport';
import { csvToTable, excelToTable } from '@lv-studio/wandler';
import { changeBlock, blockWithId, holdsOneFile } from '@lv-studio/workflow';
import type { StoreApi } from 'zustand';
import { blockInsertIn, DOOR_WORDS, FIXTURE_WORDS, columnsProposal, connectBlocks, listInsertIn } from './kette.js';
import { withDuplicatesSettled } from './check-marks.js';
import { adoptionSentence, estimateAdoption, estimatedPricesOf } from './estimate-marks.js';
import type { LvResult } from './lv-actions.js';
import { gaebOldHint } from './areas/quality.js';
import type { FiledFile, BlockFile } from './runners.js';
import { EMPTY_MODULE_RESULTS, lvStateFromFile, type ModuleResults } from './module-results.js';
import { ablageFileIn, inAt, inFilesInto, inFileWire, plugWireFirst, takesKind } from './ablage.js';
import { allBlocks, INPUT_NODE_ID, inRefusal, kindOfFile, type PortKind, plugFileSet } from '@lv-studio/workflow';

/** The Datenarten IN hands on from a file (`kindOfFile`). */
const IN_KINDS: readonly PortKind[] = ['list', 'model', 'lv', 'pdf', 'termine', 'positions'];
import { blockFileSource, projectWithStands, SAME_CONTENT_TEXT, type StandStep, standApply, standLoadOf, stepBytes } from './stands.js';
import { fileLoadedInput, originalBytesOf } from './folder-hooks.js';
import type { StoreState } from './store.js';

/** What `importGaebFile` does with the file: the LV itself, or a template to compare and adopt from. */
export type GaebAs = 'lv' | 'vorlage' | 'fremd';

/** The Spur the engine state belongs to, set by `useStapel` when a Spur is opened. */
export interface TrackContext {
  track: string | null;
  trade: string | null;
  name: string;
}

export interface ReimportResult {
  ok: boolean;
  text: string;
  /** Operations carried out (manual values and prices). */
  angewendet: number;
  /** Never applied: the planner decides each one. */
  konflikte: ReimportConflict[];
  nichtAngewendet: Application['nichtAngewendet'];
  /** Bidder comments of accepted rows, for the open points — never into a text. */
  bieterkommentare: Application['bieterkommentare'];
}

export interface ModuleActionsState {
  /** Files per block instance (`dateien`), folded into the project's working state. */
  blockFiles: Record<string, BlockFile[]>;
  /** What the module blocks produced in the last run. Recomputed, never saved. */
  moduleResults: ModuleResults;
  /**
   * Files the converter blocks (Wandler, Tabelle → GAEB) wrote in the last run,
   * by block instance, with their report. Recomputed, never saved.
   */
  filedFiles: Record<string, FiledFile>;
  /** The Hinweistabelle of the Lese-LV Spur: Nr, answer, status survive a run. */
  hints: HintRow[];
  /** The office's equivalence phrase (project setting; empty = not set, reported). */
  equivalent: string;
  /** The planner's KG/Gewerk assignments for the Kostenabgleich. */
  costsAssignment: AssignmentEntry[];
  /**
   * How each estimated EP came about, per position key: the planner's own record, saved in
   * the working state and never exported.
   */
  priceDetermination: PriceDetermination;
  /** Add the planner's note to a position's price record. */
  priceDeterminationNote: (positionKey: string, text: string) => void;
  /**
   * Pairs of a returned file the planner confirmed or turned down, per source (bidder or
   * file name); taken again on the next return as long as OZ and short text of the file stay.
   */
  assignments: StoredAssignment[];
  /** Confirm (`ja`) or turn down a proposed pair; replaces an earlier answer for the same file position. */
  assignmentDecide: (entry: Omit<StoredAssignment, 'am' | 'abgelehnt'>, yes: boolean) => void;
  trackContext: TrackContext | null;

  /** A GAEB file: `lv` = hand positions of this LV; `vorlage`/`fremd` = held by LV-Vergleich and Übernehmen. */
  importGaebFile: (
    file: File | { name: string; text: string },
    as: GaebAs,
  ) => Promise<LvResult>;
  /**
   * A door list into the Türliste block (columns proposed from the headings unless given); the
   * blocks that read it run again, the rest reads „veraltet“ (`sourceLoaded`). `step` says what its Stand does: a load (with the file's checksum and size where the
   * caller has the bytes, `standLoadOf`), going back to a Stand, or the same file read with another
   * mapping (`remap`). Default: a load without bytes. The same content as the active Stand changes
   * nothing and says so (`SAME_CONTENT_TEXT`).
   */
  adoptDoorList: (
    table: SourceTable,
    fileName: string,
    mapping?: ColumnMapping[],
    step?: StandStep,
  ) => Promise<LvResult>;
  /** A fixture list into the Einbauten block, then `sourceLoaded`; `step` as for the door list. */
  adoptFixtureList: (
    table: SourceTable,
    fileName: string,
    mapping?: ColumnMapping[],
    step?: StandStep,
  ) => Promise<LvResult>;
  /**
   * Put a file into a block (added and wired if missing). `ersetzen` (default
   * for single-file blocks) replaces what it held. Records the input with its
   * checksum. Returns the block instance id. Does not run the chain. Writes the file's Stand (2c,
   * facts only; the source is the block for a single-file block, else the file's name in it); a
   * file with the active Stand's content is not loaded again (`lastStand` says so).
   */
  blockFileLoad: (
    definition: string,
    file: BlockFile,
    /**
     * `original`: the file's bytes as loaded, filed into the project folder — needed
     * where `file` holds text; without them the bytes of `blockFileOf` or the text's UTF-8 are filed.
     */
    options?: { replace?: boolean; instanceId?: string; original?: Uint8Array },
  ) => Promise<string>;
  /**
   * KA3: a file for the block `definition` loaded at IN. The file decides its Datenart; it goes into
   * the Ablage (held by the IN on the block's level), a plug of that IN names it, and a wire from the
   * plug feeds the block. A block without an IN on its level, or one that does not take that Datenart,
   * holds the file itself as before (`atIn: false`). Does not run the chain.
   */
  inFileLoad: (
    definition: string,
    file: BlockFile,
    options?: { instanceId?: string; original?: Uint8Array; replace?: boolean },
  ) => Promise<InFileLoaded>;
  /**
   * KA3: a file loaded at the IN `inId` (on the level `path`) itself: into the Ablage and onto a
   * plug of its own, wired to nothing yet. Returns a German reason when IN does not read the file.
   */
  inFileAdd: (path: readonly string[], inId: string, file: BlockFile, options?: { wire?: boolean }) => Promise<string | null>;
  /**
   * KA3: a file loaded on the page of the Workflow node at `path` (a planner without the Baukasten):
   * at its IN (put there when missing), into the Ablage, on a plug of its own, wired into the first
   * block of the node that takes its Datenart and has none yet — the wire the Baukasten shows.
   */
  nodeFileAdd: (path: readonly string[], file: BlockFile) => Promise<string | null>;
  blockFileRemove: (instanceId: string, name: string) => void;
  /** Merge into a block instance's config (ticks, selection, options). */
  setBlockConfig: (instanceId: string, patch: Record<string, unknown>) => void;
  setEquivalent: (text: string) => void;
  /** Tick „Name nennen" in a „Herstellertexte neutralisieren“ (or Übernehmen) block. */
  setNameName: (instanceId: string, name: string, showName: boolean) => void;
  /** Mark a template position (übernehmen / prüfen / verwerfen) in an Übernehmen block; `null` removes the mark. */
  templateMark: (
    instanceId: string,
    fileName: string,
    positionKey: string,
    decision: Decision | null,
    note?: string,
  ) => LvResult;
  /** Mark every position of a held template at once. */
  templateAllMark: (
    instanceId: string,
    fileName: string,
    decision: Decision,
  ) => LvResult;
  /**
   * „Schätzpreise übernehmen“: the confirmed proposals of the SCH block at report id `block` (else
   * the last that ran) into the open LV as EPs by hand, their reason naming the source; `positionKeys`
   * narrows them. An EP by hand is never overwritten; a position without a proposal stays as it is.
   * Its text is the one sentence that says what went in and what was left (`adoptionSentence`).
   */
  estimatedPricesAdopt: (positionKeys?: readonly string[], block?: string) => LvResult;
  setManualPrice: (positionKey: string, unitPrice: number, reason: string) => LvResult;
  resetManualPrice: (positionKey: string) => LvResult;
  resolvePriceConflict: (positionKey: string, choice: 'source' | 'manual') => LvResult;
  /**
   * Apply a Rückimport: the block's options and decisions (or only `zeilen`),
   * recomputed against the LV as it is now. Conflicts are returned, never
   * applied. Re-runs the chain afterwards.
   */
  reimportApply: (
    instanceId?: string,
    selection?: { rows?: readonly string[] },
  ) => Promise<ReimportResult>;
  /** Answers from a returned table (our xlsx or the office's sheet) into the Hinweistabelle. */
  answersRead: (file: BlockFile) => Promise<LvResult>;
  /**
   * An outside tool's positions file (`lvstudio-positionen/1`) into the block „Positionen
   * aus Datei", wired to the LV, and the chain run — the normal merge, nothing written directly.
   * A file that is not one is refused before it is held.
   */
  positionsFileRead: (file: BlockFile) => Promise<LvResult>;
  /**
   * The Kostengruppe each position **has**: the planner's entries of `kostenZuordnung`
   * (position, title, LV), never a proposal. `null` where nobody decided one.
   */
  costGroupPerPosition: () => Record<string, PositionCostGroups | null>;
  /** Set the planner's KG on one position (`null` removes the entry); logged. */
  costGroupForPositionSet: (positionKey: string, costGroup: string | null) => LvResult;
  /**
   * Take the last Kostengruppen run's proposals over as the planner's entries, for the positions
   * named (default: all with a proposal). A KG the planner already set is kept; logged.
   */
  costGroupProposalsAdopt: (positionKeys?: readonly string[]) => LvResult;
  hintTargetSet: (nr: number, positionKey: string) => LvResult;
  /** Mark a comment as worked in (or rejected); writes the log. */
  hintIncorporated: (
    nr: number,
    details?: { answer?: string; status?: Exclude<HintStatus, 'offen'> },
  ) => LvResult;
  /** The Hinweistabelle as xlsx (with its marker line), for download. */
  hintTableFile: () => { name: string; bytes: Uint8Array } | null;
  setCostsAssignment: (entries: AssignmentEntry[]) => void;
}

type Set = StoreApi<StoreState>['setState'];
type Get = StoreApi<StoreState>['getState'];

/** The LV's name as the Kostengruppen runner gives it to `@lv-studio/kosten` (`Lv.name`). */
function lvNameFrom(s: StoreState): string {
  return s.trackContext?.name ?? s.project?.name ?? 'LV';
}

function now(): string {
  return new Date().toISOString();
}

const withoutProject: LvResult = { ok: false, grund: 'Kein Projekt geöffnet.' };

function bytesFrom(file: BlockFile): Uint8Array {
  return typeof file.inhalt === 'string' ? new TextEncoder().encode(file.inhalt) : file.inhalt;
}

/** The project with one more undo step. */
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

/**
 * Hand positions into the LV with the OZ they bring (a GAEB file, a
 * re-import): an OZ the LV already has is not taken twice, and that is said.
 */
function manualPositionsInsert(
  project: Project,
  created: readonly Position[],
  titles: readonly { key: string; name: string }[],
): { project: Project; uebernommen: Position[]; doppelt: number } {
  const taken = new Set(project.positions.map((p) => p.oz));
  const keys = new Set(project.positions.map((p) => p.key));
  const adopted = created.filter((p) => !taken.has(p.oz) && !keys.has(p.key));
  return {
    project: {
      ...project,
      titles: [
        ...project.titles,
        ...titles.filter((t) => !project.titles.some((x) => x.key === t.key)),
      ],
      positions: [...project.positions, ...adopted].sort((a, b) => compareOz(a.oz, b.oz)),
    },
    uebernommen: adopted,
    doppelt: created.length - adopted.length,
  };
}

/** What `inFileLoad` did: where the file went, and the source its Stand is kept under. */
export interface InFileLoaded {
  /** The block the file is for. */
  instanceId: string;
  /** True: loaded at IN and wired; false: held by the block itself. */
  atIn: boolean;
  /** The source of the file's Stand (`sourceLoaded` takes it). */
  source: ReturnType<typeof blockFileSource>;
  /**
   * Set when the file was not loaded: a block that reads its files from IN got a file IN does not
   * read. The German sentence names the formats IN reads.
   */
  refused?: string;
}

/** The start of a file's text, enough to find a JSON format's identifier. */
function headOf(file: BlockFile): string {
  return typeof file.inhalt === 'string' ? file.inhalt.slice(0, 600) : new TextDecoder().decode(file.inhalt.slice(0, 600));
}

export function moduleActions(set: Set, get: Get): ModuleActionsState {
  /** Put a definition into the open chain; returns its instance id. */
  /** The „Liste“ of a Listenart in the chain (KA2), as `block` puts any other block. */
  function listBlock(listType: string): string {
    const r = listInsertIn(get().workflow, listType);
    if (r.workflow !== get().workflow) set({ workflow: r.workflow });
    return r.instanceId;
  }

  function block(definition: string): string {
    // In the LV track's graph the block goes into the Workflow node of its kind.
    const r = blockInsertIn(get().workflow, definition);
    if (r.workflow !== get().workflow) set({ workflow: r.workflow });
    return r.instanceId;
  }

  async function inputRemember(file: BlockFile, kind: string): Promise<void> {
    const project = get().project;
    if (!project) return;
    const bytes = bytesFrom(file);
    set({
      project: {
        ...project,
        inputs: [
          ...project.inputs,
          {
            id: `in-${kind}-${project.inputs.length + 1}-${file.name}`,
            fileName: file.name,
            kind,
            importedAt: now(),
            checksum: await sha256(bytes),
            byteLength: bytes.byteLength,
          },
        ],
      },
    });
  }

  /** Change positions of the LV: one log line, one undo step. */
  function lvChange(
    label: string,
    positions: Position[],
    logText: string,
    extra: Partial<Project> = {},
  ): void {
    const project = get().project;
    if (!project) return;
    set({
      project: withStep(
        project,
        { ...project, ...extra, positions, log: appendLog(project.log, 'edit', logText, now()) },
        label,
      ),
      dirty: true,
      saved: false,
    });
  }

  function priceAction(
    positionKey: string,
    fn: (p: Position) => { position: Position; text: string } | { fehler: string },
    label: string,
  ): LvResult {
    const project = get().project;
    if (!project) return withoutProject;
    const target = project.positions.find((p) => p.key === positionKey);
    if (!target) return { ok: false, grund: `Position „${positionKey}“ gibt es nicht.` };
    const r = fn(target);
    if ('fehler' in r) return { ok: false, grund: r.fehler };
    lvChange(
      `${target.oz} ${label}`,
      project.positions.map((p) => (p.key === positionKey ? r.position : p)),
      r.text,
    );
    return { ok: true, keys: [positionKey], text: r.text };
  }

  function hintsSet(rows: HintRow[], logText?: string): void {
    const project = get().project;
    set({
      hints: rows,
      ...(project && logText
        ? { project: { ...project, log: appendLog(project.log, 'edit', logText, now()) } }
        : {}),
      dirty: true,
      saved: false,
    });
  }

  return {
    blockFiles: {},
    moduleResults: EMPTY_MODULE_RESULTS,
    filedFiles: {},
    hints: [],
    equivalent: '',
    costsAssignment: [],
    priceDetermination: {},
    assignments: [],
    trackContext: null,

    assignmentDecide: (entry, yes) => {
      const equal = (g: StoredAssignment) => g.quelle === entry.quelle && ozKey(g.dateiOz) === ozKey(entry.dateiOz);
      const at = now();
      const created: StoredAssignment = { ...entry, am: at, ...(yes ? {} : { abgelehnt: true }) };
      const project = get().project;
      const text = `Zuordnung ${yes ? 'bestätigt' : 'abgelehnt'}: ${entry.quelle}, Datei ${entry.dateiOz} → Position ${entry.positionKey} (${entry.grund})`;
      set({
        assignments: [...get().assignments.filter((g) => !equal(g)), created],
        ...(project ? { project: { ...project, log: appendLog(project.log, 'edit', text, at) } } : {}),
        dirty: true,
        saved: false,
      });
    },

    priceDeterminationNote: (positionKey, text) => {
      if (!text.trim()) return;
      set({
        priceDetermination: pricingAdded(get().priceDetermination, positionKey, { am: now(), art: 'notiz', ep: null, text: text.trim() }),
        dirty: true,
        saved: false,
      });
    },

    importGaebFile: async (file, as) => {
      const name = file.name;
      const text =
        'text' in file && typeof file.text === 'string' ? file.text : await (file as File).text();
      // GAEB 90 / 2000 are recognised, not read: said, never guessed at.
      const old = gaebOldHint(name, text);
      if (old) return { ok: false, grund: `${name}: ${old}` };
      let lv: ReturnType<typeof importGaeb>;
      try {
        lv = importGaeb(text, name);
      } catch (error) {
        return {
          ok: false,
          grund: `${name}: ${error instanceof Error ? error.message : 'unlesbar'}`,
        };
      }
      if (!get().project) get().newProject();
      const blockFile: BlockFile = { name, inhalt: text, ...(as !== 'lv' ? { rolle: as } : {}) };
      // The file's own bytes for the project folder, where it came as a File.
      const original = 'arrayBuffer' in file && typeof file.arrayBuffer === 'function' ? new Uint8Array(await file.arrayBuffer()) : undefined;

      if (as !== 'lv') {
        // A template is held, compared and adopted from — it is not the LV.
        const comparison = await get().blockFileLoad('lv-vergleich', blockFile, {
          replace: false,
          ...(original ? { original } : {}),
        });
        const adopt = await get().blockFileLoad('uebernehmen-bewerten', blockFile, {
          replace: false,
          ...(original ? { original } : {}),
        });
        const lvBlock = block('lv');
        set({
          workflow: connectBlocks(connectBlocks(get().workflow, adopt, lvBlock), lvBlock, comparison),
        });
        const project = get().project as Project;
        set({
          project: {
            ...project,
            log: appendLog(
              project.log,
              'import',
              `GAEB als ${as === 'vorlage' ? 'Vorlage' : 'Fremd-LV'} gelesen: ${name} · ${lv.positions.length} Positionen, ${lv.titles.length} Titel · Phase ${lv.phase}`,
              now(),
            ),
          },
        });
        await get().generateLv();
        return {
          ok: true,
          keys: [],
          text: `${name}: ${lv.positions.length} Positionen als ${as === 'vorlage' ? 'Vorlage' : 'Fremd-LV'}`,
          meldungen: lv.warnings,
        };
      }

      // The LV itself: hand positions, freely editable — no generator produced
      // them. A missing quantity is marked as missing (gbn/8), never a 0.
      const missing = new Set(lv.missingQuantity);
      const created = lv.positions.map((p) => (missing.has(p.key) ? { ...p, quantityMissing: true } : p));
      const before = get().project as Project;
      const r = manualPositionsInsert(before, created, lv.titles);
      let log = appendLog(
        before.log,
        'import',
        `GAEB gelesen: ${name} · ${r.uebernommen.length} Positionen als Handpositionen · Phase ${lv.phase}${missing.size > 0 ? ` · ${missing.size} ohne Menge` : ''}`,
        now(),
      );
      for (const w of lv.warnings.slice(0, 20)) log = appendLog(log, 'import', w, now());
      if (r.doppelt > 0) {
        log = appendLog(
          log,
          'import',
          `${r.doppelt} Position(en) mit schon vergebener OZ nicht übernommen`,
          now(),
        );
      }
      set({
        project: withStep(before, { ...r.project, log }, `GAEB ${name}`),
        dirty: true,
        saved: false,
      });
      await inputRemember(blockFile, 'gaeb');
      block('lv');
      return {
        ok: true,
        keys: r.uebernommen.map((p) => p.key),
        text: `${name}: ${r.uebernommen.length} Positionen übernommen`,
        meldungen: [
          ...lv.warnings,
          ...(r.doppelt > 0
            ? [`${r.doppelt} Position(en) mit schon vergebener OZ nicht übernommen`]
            : []),
        ],
      };
    },

    adoptDoorList: async (table, fileName, mapping, step = { kind: 'load' }) => {
      if (!get().project) return withoutProject;
      const used = mapping ?? columnsProposal(table.header, DOOR_FIELDS, DOOR_WORDS);
      const applied = standApply(get(), { kind: 'tuerliste' }, step, fileName, { table, mapping: used }, now());
      if (applied.outcome === 'same') {
        set({ lastStand: applied.notice });
        // A version without a link gets it now.
        await fileLoadedInput(applied.stand?.id, fileName, stepBytes(step));
        return { ok: true, keys: [], text: SAME_CONTENT_TEXT, meldungen: [SAME_CONTENT_TEXT] };
      }
      get().sourceValuesRemember(fileName);
      const parsed = parseDoors(table, used);
      const mismatches = reconcileDoors(get().rooms, parsed.openings);
      listBlock('tueren');
      const project = projectWithStands(get().project as Project, applied, now());
      set({
        openings: parsed.openings,
        doorFile: fileName,
        doorWarnings: [...parsed.warnings, ...mismatches],
        lastStand: applied.notice,
        project: {
          ...project,
          openings: parsed.openings,
          log: appendLog(
            project.log,
            'import',
            `Türliste gelesen: ${fileName} · ${parsed.openings.length} Türen · ${mismatches.length} Abweichung(en) zum Raumbuch`,
            now(),
          ),
        },
        dirty: true,
        saved: false,
      });
      // The file into the project folder, linked to its version (nothing without a folder).
      await fileLoadedInput(applied.stand?.id, fileName, stepBytes(step));
      // Loading does not recalculate: the Türliste block shows the doors, the rest reads „veraltet“.
      await get().sourceLoaded({ kind: 'tuerliste' });
      return parsed.openings.length === 0
        ? { ok: false, grund: `${fileName}: keine Tür gelesen` }
        : {
            ok: true,
            keys: [],
            text: `${parsed.openings.length} Türen`,
            meldungen: mismatches.map((m) => m.text),
          };
    },

    adoptFixtureList: async (table, fileName, mapping, step = { kind: 'load' }) => {
      if (!get().project) return withoutProject;
      const used = mapping ?? columnsProposal(table.header, FIXTURE_FIELDS, FIXTURE_WORDS);
      const applied = standApply(get(), { kind: 'einbauten' }, step, fileName, { table, mapping: used }, now());
      if (applied.outcome === 'same') {
        set({ lastStand: applied.notice });
        // A version without a link gets it now.
        await fileLoadedInput(applied.stand?.id, fileName, stepBytes(step));
        return { ok: true, keys: [], text: SAME_CONTENT_TEXT, meldungen: [SAME_CONTENT_TEXT] };
      }
      get().sourceValuesRemember(fileName);
      const parsed = parseFixtures(table, used);
      const stray = reconcileFixtures(get().rooms, parsed.fixtures);
      listBlock('bauteile');
      const project = projectWithStands(get().project as Project, applied, now());
      set({
        fixtures: parsed.fixtures,
        fixtureFile: fileName,
        fixtureWarnings: [...parsed.warnings, ...stray],
        lastStand: applied.notice,
        project: {
          ...project,
          fixtures: parsed.fixtures,
          log: appendLog(
            project.log,
            'import',
            `Einbauten gelesen: ${fileName} · ${parsed.fixtures.length} Einbauten · ${parsed.warnings.length + stray.length} Hinweis(e)`,
            now(),
          ),
        },
        dirty: true,
        saved: false,
      });
      // The file into the project folder, linked to its version (nothing without a folder).
      await fileLoadedInput(applied.stand?.id, fileName, stepBytes(step));
      // Loading does not recalculate: the Einbauten block shows the fixtures, the rest reads „veraltet“.
      await get().sourceLoaded({ kind: 'einbauten' });
      return parsed.fixtures.length === 0
        ? { ok: false, grund: `${fileName}: keine Einbauten gelesen` }
        : { ok: true, keys: [], text: `${parsed.fixtures.length} Einbauten` };
    },

    blockFileLoad: async (definition, file, options = {}) => {
      if (!get().project) get().newProject();
      const instanceId = options.instanceId ?? block(definition);
      const replace = options.replace ?? holdsOneFile(definition);
      // The file's Stand: facts only. The project keeps the bytes of the active file alone.
      const step = await standLoadOf(bytesFrom(file));
      // What is filed is the file as loaded: the original bytes where the block holds text.
      const original = options.original ?? originalBytesOf(file) ?? stepBytes(step);
      const applied = standApply(get(), blockFileSource(definition, instanceId, file.name), step, file.name, {}, now());
      if (applied.outcome === 'same') {
        set({ lastStand: applied.notice });
        await fileLoadedInput(applied.stand?.id, file.name, original);
        return instanceId;
      }
      const soFar = get().blockFiles[instanceId] ?? [];
      const list = replace ? [file] : [...soFar.filter((d) => d.name !== file.name), file];
      const project = get().project;
      set({
        blockFiles: { ...get().blockFiles, [instanceId]: list },
        ...(project ? { project: projectWithStands(project, applied, now()) } : {}),
        lastStand: applied.notice,
        dirty: true,
        saved: false,
      });
      await inputRemember(file, definition);
      await fileLoadedInput(applied.stand?.id, file.name, original);
      return instanceId;
    },

    inFileLoad: async (definition, file, options = {}) => {
      if (!get().project) get().newProject();
      const instanceId = options.instanceId ?? block(definition);
      const kind = kindOfFile(file.name, headOf(file));
      const wired = kind ? inFileWire(get().workflow, instanceId, file.name, kind) : null;
      const at = allBlocks(get().workflow).find((f) => f.block.id === instanceId)?.block;
      const fromIn = at ? IN_KINDS.some((k) => takesKind(at, k)) : false;
      if (!kind && fromIn) {
        return { instanceId, atIn: false, source: blockFileSource(definition, instanceId, file.name), refused: inRefusal(file.name, headOf(file)) ?? undefined };
      }
      if (!wired) {
        await get().blockFileLoad(definition, file, {
          instanceId,
          ...(options.original ? { original: options.original } : {}),
          ...(options.replace === undefined ? {} : { replace: options.replace }),
        });
        return { instanceId, atIn: false, source: blockFileSource(definition, instanceId, file.name) };
      }
      set({ workflow: wired.workflow, dirty: true, saved: false });
      await get().blockFileLoad(INPUT_NODE_ID, file, {
        instanceId: wired.inId,
        replace: false,
        ...(options.original ? { original: options.original } : {}),
      });
      return { instanceId, atIn: true, source: blockFileSource(INPUT_NODE_ID, wired.inId, file.name) };
    },

    inFileAdd: async (path, inId, file, options = {}) => {
      const refusal = inRefusal(file.name, headOf(file));
      if (refusal) return refusal;
      const kind = kindOfFile(file.name, headOf(file)) as NonNullable<ReturnType<typeof kindOfFile>>;
      const r = plugFileSet(get().workflow, path, inId, file.name, kind);
      if (!r.ok) return r.reason;
      set({ workflow: options.wire ? plugWireFirst(r.workflow, path, inId, r.plug, kind) : r.workflow, dirty: true, saved: false });
      await get().blockFileLoad(INPUT_NODE_ID, file, { instanceId: inId, replace: false });
      return null;
    },

    nodeFileAdd: async (path, file) => {
      const at = inAt(get().workflow, path);
      if (!at) return 'Dateien lädt nur IN eines Workflows.';
      set({ workflow: at.workflow });
      return get().inFileAdd(path, at.inId, file, { wire: true });
    },

    blockFileRemove: (instanceId, name) => {
      const soFar = get().blockFiles[instanceId] ?? [];
      set({
        blockFiles: {
          ...get().blockFiles,
          [instanceId]: soFar.filter((d) => d.name !== name),
        },
        dirty: true,
        saved: false,
      });
    },

    setBlockConfig: (instanceId, patch) => {
      // On the level the block sits on: a page changes its block inside a node, too.
      set({
        workflow: changeBlock(get().workflow, instanceId, (b) => ({ ...b, config: { ...b.config, ...patch } })),
        dirty: true,
        saved: false,
      });
    },

    setEquivalent: (text) => set({ equivalent: text, dirty: true, saved: false }),

    setNameName: (instanceId, name, showName) => {
      const b = blockWithId(get().workflow, instanceId)?.block;
      if (!b) return;
      const soFar = Array.isArray(b.config.nennen) ? (b.config.nennen as string[]) : [];
      const next = showName ? [...new Set([...soFar, name])] : soFar.filter((n) => n !== name);
      get().setBlockConfig(instanceId, { nennen: next });
    },

    templateMark: (instanceId, fileName, positionKey, decision, note = '') => {
      const b = blockWithId(get().workflow, instanceId)?.block;
      if (!b) return { ok: false, grund: 'Baustein nicht im Workflow.' };
      const file = (get().blockFiles[instanceId] ?? []).find((d) => d.name === fileName);
      if (!file) return { ok: false, grund: `„${fileName}“ ist im Baustein nicht geladen.` };
      const selection = (b.config.auswahl as Selection | undefined) ?? emptySelection();
      try {
        const next =
          decision === null
            ? clearMark(selection, fileName, positionKey)
            : mark(selection, lvStateFromFile(file), positionKey, decision, note);
        get().setBlockConfig(instanceId, { auswahl: next });
        return {
          ok: true,
          keys: [positionKey],
          text: `${positionKey}: ${decision ?? 'nicht gewählt'}`,
        };
      } catch (error) {
        return {
          ok: false,
          grund: error instanceof Error ? error.message : 'Markieren fehlgeschlagen.',
        };
      }
    },

    templateAllMark: (instanceId, fileName, decision) => {
      const b = blockWithId(get().workflow, instanceId)?.block;
      // The template the block holds, or (NE14) the one a plug of IN hands into it (Rolle Vorlage).
      const file =
        (get().blockFiles[instanceId] ?? []).find((d) => d.name === fileName) ??
        (inFilesInto(get().workflow, instanceId).includes(fileName) ? ablageFileIn(get().workflow, get().blockFiles, fileName) : undefined);
      if (!b || !file)
        return { ok: false, grund: `„${fileName}“ ist im Baustein nicht geladen.` };
      const state = lvStateFromFile(file);
      let selection = (b.config.auswahl as Selection | undefined) ?? emptySelection();
      for (const p of state.positions) selection = mark(selection, state, p.key, decision);
      get().setBlockConfig(instanceId, { auswahl: selection });
      return {
        ok: true,
        keys: state.positions.map((p) => p.key),
        text: `${state.positions.length} Positionen aus ${fileName}: ${decision}`,
      };
    },

    estimatedPricesAdopt: (positionKeys, block) => {
      const project = get().project;
      if (!project) return withoutProject;
      const payload = estimatedPricesOf(get(), block);
      if (!payload || payload.vorschlaege.length === 0) {
        return {
          ok: false,
          grund: 'Keine Schätzpreise — den Baustein „Schätzpreise“ zuerst laufen lassen.',
        };
      }
      // Only what the planner confirmed, never over an EP by hand (`estimateAdoption`).
      const plan = estimateAdoption(get().workflow, payload, project.positions, positionKeys);
      const at = now();
      const messages: string[] = [];
      const changed = new Map<string, Position>();
      let determination = get().priceDetermination;
      for (const t of plan.take) {
        const p = project.positions.find((x) => x.key === t.positionKey) as Position;
        const proposal = payload.vorschlaege.find((v) => v.positionKey === t.positionKey);
        const r = setPrice(p, t.unitPrice, t.reason, at);
        if ('fehler' in r) messages.push(r.fehler);
        else {
          changed.set(p.key, r.position);
          if (proposal) determination = pricingAdded(determination, p.key, stepFromEstimatedPrice(proposal, at));
        }
      }
      const text = adoptionSentence(plan, changed.size);
      if (changed.size === 0) return { ok: false, grund: messages.length > 0 ? `${text} ${messages.join(' · ')}` : text };
      set({ priceDetermination: determination });
      lvChange(
        'Schätzpreise übernehmen',
        project.positions.map((p) => changed.get(p.key) ?? p),
        `Schätzpreise als EP von Hand übernommen: ${[...changed.values()].map((p) => p.oz).join(', ')}`,
      );
      return { ok: true, keys: [...changed.keys()], text, meldungen: messages };
    },

    setManualPrice: (positionKey, unitPrice, reason) => {
      const r = priceAction(positionKey, (p) => setPrice(p, unitPrice, reason, now()), 'EP ändern');
      if (r.ok) {
        set({
          priceDetermination: pricingAdded(get().priceDetermination, positionKey, { am: now(), art: 'hand', ep: unitPrice, text: reason }),
        });
      }
      return r;
    },
    resetManualPrice: (positionKey) =>
      priceAction(positionKey, (p) => resetPrice(p), 'EP zurücksetzen'),
    resolvePriceConflict: (positionKey, choice) =>
      priceAction(positionKey, (p) => resolvePriceConflict(p, choice), 'EP-Konflikt'),

    reimportApply: async (instanceId, selection) => {
      const empty = (text: string): ReimportResult => ({
        ok: false,
        text,
        angewendet: 0,
        konflikte: [],
        nichtAngewendet: [],
        bieterkommentare: [],
      });
      const project = get().project;
      if (!project) return empty('Kein Projekt geöffnet.');
      const all = get().moduleResults.rueckimporte;
      const run = instanceId
        ? all.find((r) => r.block === instanceId)
        : all.length === 1
          ? all[0]
          : undefined;
      if (!run) {
        return empty(
          all.length > 1
            ? 'Mehrere Rückimporte — den Baustein wählen.'
            : 'Kein Rückimport gelaufen — Datei in „AVA-Rückimport“ laden und die Kette ausführen.',
        );
      }
      const b = blockWithId(get().workflow, run.block)?.block;
      const config = b?.config ?? {};
      // Against the LV as it is now — it may have changed since the run.
      const comparison = rueckimportVergleiche(
        project.positions,
        run.datei,
        get().assignments.filter((g) => g.quelle === run.datei.dateiName),
      );
      let decisions = (config.entscheidungen ?? {}) as Record<string, RueckimportEntscheidung>;
      if (selection?.rows) {
        const yes = new Set(selection.rows);
        decisions = Object.fromEntries(
          comparison.zeilen.map((z) => [z.id, yes.has(z.id) ? 'annehmen' : 'ablehnen']),
        );
      }
      const at = now();
      const application = apply({
        lvPositionen: project.positions,
        vergleich: comparison,
        optionen: (config.optionen ?? {}) as Partial<ReimportOptions>,
        entscheidungen: decisions,
        jetzt: at,
        preisSperren: priceLocks(project.positions),
      });

      let positions = [...project.positions];
      let history: ManualChange[] = [...project.manualHistory];
      let applied = 0;
      let determination = get().priceDetermination;
      const error: string[] = [];
      const replace = (p: Position) => {
        positions = positions.map((x) => (x.key === p.key ? p : x));
      };
      for (const op of application.operationen) {
        const p = positions.find((x) => x.key === op.positionKey);
        if (!p) continue;
        if (op.art === 'preis') {
          const r = setPrice(p, op.wert, op.grund, op.am);
          if ('fehler' in r) error.push(r.fehler);
          else {
            replace(r.position);
            applied += 1;
            // The price's record says which file position it came from and how it was matched.
            const z = comparison.zeilen.find((x) => x.id === op.zeilenId)?.zuordnung;
            const path = z ? ` · Datei-OZ ${z.dateiOz}, ${z.grund || 'gleiche OZ'}` : '';
            determination = pricingAdded(determination, p.key, { am: op.am, art: 'datei', ep: op.wert, text: `${op.grund}${path}` });
          }
        } else {
          const r = setOverride(p, op.feld, op.wert, op.grund, op.am, nextHistoryId(history));
          replace(r.position);
          history = [r.change, ...history];
          applied += 1;
        }
      }
      // Rows only in the file become hand positions with the file's OZ.
      const created = application.neuePositionen.map((v) => {
        const { module: _m, ...p } = positionFromProposal(v, { moduleKey: 'rueckimport' });
        return { ...p, manual: true } as Position;
      });
      let next: Project = { ...project, positions, manualHistory: history };
      let newText = '';
      if (created.length > 0) {
        const r = manualPositionsInsert(next, created, []);
        next = r.project;
        applied += r.uebernommen.length;
        newText = ` · ${r.uebernommen.length} neue Position(en)${r.doppelt > 0 ? `, ${r.doppelt} mit vergebener OZ nicht` : ''}`;
      }
      const text = `${application.grund}: ${applied} übernommen · ${application.konflikte.length} Konflikt(e) offen · ${application.nichtAngewendet.length} nicht angewendet${newText}`;
      set({
        project: withStep(
          project,
          {
            ...next,
            log: appendLog(project.log, 'update', text, at, {
              sections: [
                {
                  title: 'Übernommen',
                  rows: application.operationen.map((op) => ({
                    kind: op.art === 'preis' ? 'EP' : op.feld,
                    subject: op.oz,
                    before: op.vorher === null ? '—' : String(op.vorher),
                    after: String(op.wert),
                  })),
                },
                {
                  title: 'Konflikte (nicht überschrieben)',
                  rows: application.konflikte.map((k) => ({
                    kind: k.feld,
                    subject: k.oz,
                    before: k.lvWert === null ? '—' : String(k.lvWert),
                    after: `${String(k.dateiWert)} — ${k.grund}`,
                  })),
                },
              ],
            }),
          },
          application.grund,
        ),
        priceDetermination: determination,
        dirty: true,
        saved: false,
      });
      await get().generateLv();
      return {
        ok: error.length === 0,
        text: error.length > 0 ? `${text} · ${error.join(' ')}` : text,
        angewendet: applied,
        konflikte: application.konflikte,
        nichtAngewendet: application.nichtAngewendet,
        bieterkommentare: application.bieterkommentare,
      };
    },

    positionsFileRead: async (file) => {
      const text =
        typeof file.inhalt === 'string' ? file.inhalt : new TextDecoder().decode(file.inhalt);
      const r = readPositionsFile(text);
      if (!r.ok) return { ok: false, grund: `${file.name}: ${r.grund}` };
      if (r.ergebnis.proposals.length === 0)
        return { ok: false, grund: `${file.name}: keine übernehmbare Position.` };
      if (!get().project) get().newProject();
      const id = await get().blockFileLoad(
        'positionen-aus-datei',
        { name: file.name, inhalt: text },
        { replace: false },
      );
      const lvBlock = block('lv');
      set({ workflow: connectBlocks(get().workflow, id, lvBlock) });
      const project = get().project as Project;
      const tool = r.werkzeug.version
        ? `${r.werkzeug.name} ${r.werkzeug.version}`
        : r.werkzeug.name;
      const parts = [
        `${r.ergebnis.proposals.length} Positionen von ${tool}`,
        r.verworfen.length > 0 ? `${r.verworfen.length} nicht übernommen` : '',
        r.ohneMengenzeilen.length > 0 ? `${r.ohneMengenzeilen.length} ohne Mengenzeilen` : '',
      ].filter(Boolean);
      set({
        project: {
          ...project,
          log: appendLog(
            project.log,
            'import',
            `Positionsdatei gelesen: ${file.name} · ${parts.join(' · ')}`,
            now(),
          ),
        },
      });
      await get().generateLv();
      return {
        ok: true,
        keys: r.ergebnis.proposals.map((p) => p.key),
        text: `${file.name}: ${parts.join(' · ')}`,
        meldungen: r.ergebnis.warnings.map((w) => w.text),
      };
    },

    answersRead: async (file) => {
      const rows = get().hints;
      if (rows.length === 0) return { ok: false, grund: 'Noch keine Hinweistabelle.' };
      const bytes = bytesFrom(file);
      const read = /\.csv$/i.test(file.name)
        ? csvToTable(bytes, file.name, { zahlenErkennen: false })
        : await excelToTable(bytes, { zahlenErkennen: false });
      if (!read.ok) return { ok: false, grund: read.fehler };
      const r = antwortenLesen(rows, read.ergebnis);
      hintsSet(
        r.zeilen,
        `Antworten eingelesen: ${file.name} · ${r.uebernommen.length} übernommen · ${r.bericht.length} Hinweis(e)`,
      );
      return {
        ok: true,
        keys: [],
        text: `${r.uebernommen.length} Antwort(en) übernommen`,
        meldungen: r.bericht.map((m) => m.text),
      };
    },

    hintTargetSet: (nr, positionKey) => {
      const p = get().project?.positions.find((x) => x.key === positionKey);
      if (!p) return { ok: false, grund: `Position „${positionKey}“ gibt es nicht.` };
      hintsSet(setTarget(get().hints, nr, p));
      return { ok: true, keys: [positionKey], text: `Hinweis ${nr} → ${p.oz}` };
    },

    hintIncorporated: (nr, details = {}) => {
      const r = asIncorporated(get().hints, nr, details);
      if (!r.ok) return { ok: false, grund: r.fehler };
      hintsSet(r.zeilen, r.logText);
      return { ok: true, keys: [], text: r.logText };
    },

    hintTableFile: () => {
      const rows = get().hints;
      if (rows.length === 0) return null;
      const r = hintTableXlsx(rows, `Hinweise ${get().trackContext?.name ?? ''}`.trim());
      if (!r.ok) return null;
      return { name: r.ergebnis.dateiname, bytes: r.ergebnis.bytes };
    },

    setCostsAssignment: (entries) =>
      set({ costsAssignment: entries, dirty: true, saved: false }),

    costGroupPerPosition: () => {
      const project = get().project;
      if (!project) return {};
      return costGroupPerPosition(
        project.positions,
        project.titles,
        lvNameFrom(get()),
        get().costsAssignment,
      );
    },

    costGroupForPositionSet: (positionKey, costGroup) => {
      const project = get().project;
      const position = project?.positions.find((p) => p.key === positionKey);
      if (!project || !position) return { ok: false, grund: 'Position nicht gefunden.' };
      const r = setCostGroup(get().costsAssignment, lvNameFrom(get()), positionKey, costGroup);
      if (!r.ok) return r;
      const text =
        costGroup === null
          ? `Kostengruppe an ${position.oz} entfernt.`
          : `Kostengruppe ${costGroup.trim()} an ${position.oz} gesetzt.`;
      set({
        costsAssignment: r.tabelle,
        project: { ...project, log: appendLog(project.log, 'edit', text, now()) },
        dirty: true,
        saved: false,
      });
      return { ok: true, keys: [positionKey], text };
    },

    costGroupProposalsAdopt: (positionKeys) => {
      const project = get().project;
      if (!project) return { ok: false, grund: 'Kein Projekt offen.' };
      const run = get().moduleResults.kostengruppen.at(-1);
      if (!run)
        return {
          ok: false,
          grund: 'Noch keine Kostengruppen-Vorschläge — den Baustein ausführen.',
        };
      const r = costGroupProposalsAsEntries(
        run.ergebnis,
        get().costsAssignment,
        lvNameFrom(get()),
        positionKeys,
      );
      if (r.uebernommen.length === 0)
        return {
          ok: false,
          grund:
            r.behalten.length > 0
              ? `Nichts übernommen: ${r.behalten.length} Position(en) haben schon eine Kostengruppe vom Planer.`
              : 'Kein Vorschlag zum Übernehmen.',
        };
      const text = `${r.uebernommen.length} Kostengruppen-Vorschläge übernommen${
        r.behalten.length > 0 ? `, ${r.behalten.length} eigene Kostengruppe(n) behalten` : ''
      }.`;
      set({
        costsAssignment: r.tabelle,
        project: { ...project, log: appendLog(project.log, 'edit', text, now()) },
        dirty: true,
        saved: false,
      });
      return { ok: true, keys: r.uebernommen, text };
    },
  };
}
