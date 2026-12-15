import type { SpfModel } from '@lv-studio/bim';
import type { CheckReport } from '@lv-studio/bim-pruefung';
import type { CheckResult, CheckRules } from '@lv-studio/check';
import type { AssignmentFinding, GenerationResult } from '@lv-studio/core';
import type { Service } from '@lv-studio/leistungsfaecher';
import type {
  BlockText,
  BuildingOpening,
  Fixture,
  LvLayer,
  OutlineText,
  Position,
  Room,
  SourceTable,
  Title,
} from '@lv-studio/lv-model';
import type { ProposalResult } from '@lv-studio/module-api';
import type { ProjectInfo } from '@lv-studio/projekt';
import type { TextBlock } from '@lv-studio/vorbemerkungen';
import type { Message } from '@lv-studio/wandler';
import {
  type BlockRunner,
  type Bundle,
  blockById,
  collect,
  type PortKind,
  type RunReport,
  type Runners,
  valuesOf,
} from '@lv-studio/workflow';
import { behaviourRunners } from './blocks/index.js';
import { IN_RUNNER_ID, inReader } from './in-reader.js';
import { ownBlocksRunners } from './own-blocks/own-blocks.js';
import type { ListeOnWire } from './liste-read.js';
import type { ModuleContext } from './module-results.js';
import type { Settings } from './store.js';

/**
 * What each block actually does.
 *
 * The runner registry is the seam between the generic graph walker in
 * `@lv-studio/workflow` and this app's domain. The walker decides *what runs
 * when*; these functions decide *what running means*. Keeping them apart is
 * what lets a planner wire two room lists into one generator without anything
 * here knowing that is unusual.
 *
 * Sources hold rather than compute: a room list block has already been filled
 * in by the import step, so running it means handing over what it holds. The
 * work the planner does in a block's own screen is not re-done here.
 */

/**
 * What travels on the `list` port: one Datenart Liste (KA2), tagged `liste` and carrying its
 * Listenart, so a consumer takes the lists of the kind it reads and never guesses one from the
 * shape of its rows (`liste-read.ts`).
 */
export type ListPayload = ListeOnWire;

/**
 * A BIM check result on the `findings` port.
 *
 * Tagged, like `ListPayload`: the `findings` port also carries the
 * Mengencheck's `CheckResult`, and a model-check report read as one would be
 * a crash or, worse, a wrong screen. `checkResultsOf()` leaves these out;
 * `bimBerichteOf()` collects them.
 */
export interface BimFindings {
  kind: 'bim-pruefung';
  /** `bim-pruefung` or `modellvergleich`. */
  block: string;
  bericht: CheckReport;
  /** What reading the rule set or IDS file reported (unsupported facets …). */
  probleme: string[];
}

/**
 * An LV a block read or previewed, on the `lv` wire: „LV lesen“, „LV aus PDF lesen“ and LV-Morph's
 * preview. Blocks behind it read `titles` and `positions` like any LV. Tagged, because an untagged
 * LV on the wire is the one the `lv` block generated, and only that one becomes the project's LV
 * (`erzeugteLvs`) — a file that was only read must not replace what the planner has. The tag
 * `gaeb-lv` is kept for every read LV, from GAEB or from a PDF.
 */
export interface ReadLv extends GenerationResult {
  kind: 'gaeb-lv';
  /** The file it was read from. */
  datei: string;
  /** The texts beside Gliederungspunkte the file has (`Remark` beside `BoQCtgy`, GL.6). */
  outlineTexts?: OutlineText[];
  bericht: string[];
  /**
   * The reader's messages with their kind, step and line („LV aus PDF lesen“): what its page shows
   * as the check view. `bericht` holds the same as lines of text.
   */
  meldungen?: readonly Message[];
  /**
   * The GAEB file the LV was read from, where IN read it (KA3: a GAEB file is an LV on the wire): a
   * block that reads GAEB (Preisspiegel, AVA-Rückimport, LV-Vergleich) takes the file from here.
   */
  file?: BlockFile;
}

/** The LVs the `lv` block generated in a run; an LV a block only read or previewed is tagged and left out. */
export function generatedLvs(report: RunReport): GenerationResult[] {
  return collect<GenerationResult & { kind?: unknown }>(report, 'lv').filter((lv) => lv.kind === undefined);
}

/**
 * The Positionsliste with its quantities, from „Mengen zuordnen“ (MZU). Tagged like `ReadLv`: blocks
 * behind it read `titles` and `positions`, but it never becomes the project's LV by itself.
 */
export interface AssignedLv extends GenerationResult {
  kind: 'mengen-zugeordnet';
}

/** What „Mengen zuordnen“ reports on `findings`: every list position and quantity without partner. */
export interface AssignedQuantitiesFindings {
  kind: 'mengen-zuordnen';
  block: string;
  findings: AssignmentFinding[];
  assigned: number;
  total: number;
  bericht: string[];
}

/** An IFC model a block can read — the one the BIM block holds, or a second state. */
export interface IfcModelSource {
  /** File name, the way the planner picks it in a block's config. */
  name: string;
  /** The parsed model, or the file text („IFC → Tabelle" needs the text). */
  model: SpfModel | string;
  /** The file text beside a parsed model, where the app still has it (IFC → Tabelle, IFC-Ansicht). */
  text?: string;
}

/** A file a converter block holds, handed over by the app. */
export interface BlockFile {
  name: string;
  inhalt: string | Uint8Array;
  /** What the file is for where a block holds several (`vorlage`, `fremd`, a bidder). Optional. */
  rolle?: string;
}

/** A file a block wrote, for the app to offer as a download. */
export interface FiledFile {
  name: string;
  /** Text (GAEB, CSV, JSON) or bytes (xlsx, PDF, docx). */
  inhalt: string | Uint8Array;
  bericht: string[];
  /** Media type, where the block knows it. */
  mime?: string;
}

export interface RunnerContext extends Omit<ModuleContext, 'existing' | 'existingTitles'> {
  /** Rooms the room-list block holds, from the import step. */
  rooms: readonly Room[];
  /** Rooms of the loaded model, once its spaces were mapped („Modell → Liste“ reads them). */
  bimRooms: readonly Room[];
  /** Openings the door-list block holds — the building model's relations. */
  openings: readonly BuildingOpening[];
  /** Fixtures the fixture-list block holds. */
  fixtures: readonly Fixture[];
  /** The element list picked from the loaded model (its IFC type), once a type and columns were picked. */
  bimTable: { table: SourceTable; note: string; type?: string } | null;
  /** The project's master data, as the Projektbeschreibung block holds it. */
  info: ProjectInfo;
  /** The preliminary notes: the own blocks plus the generated ones. */
  notes: readonly TextBlock[];
  /** The service catalogue the Leistungsfächer block holds. */
  services: readonly Service[];
  /** The thresholds the Mengencheck block was configured with. */
  checkRules: CheckRules;
  /**
   * The positions the project already has.
   *
   * The LV block produces the LV the planner **has**, not a pristine
   * regeneration of it: unlocked fields, manual values and hand-written
   * positions survive a run, and a source value that moved under a manual one
   * becomes a conflict. Doing that here rather than afterwards means every
   * block downstream — the checks above all — sees the real thing.
   */
  existing: readonly Position[];
  /**
   * The titles the project already has, so a moved or renumbered title and a
   * hand-inserted one survive the run (gbn/7). Optional: without them the
   * generator's titles are taken as they are.
   */
  existingTitles?: readonly Title[];
  settings: Settings;
  moduleKey: string;
  /**
   * IFC models the BIM-Prüfung, „Modell → Liste“ and the model comparison
   * read. Optional: an app that does not pass them
   * gets „Kein IFC-Modell geladen", never an empty check.
   */
  ifcModelle?: readonly IfcModelSource[];
  /** The file a converter block holds, by block instance id. */
  files?: (instanceId: string) => BlockFile | undefined;
  /**
   * A file of the Ablage by its name (KA3): what an IN of another Workflow loaded. IN reads the
   * file of its plug among its own files first, then here.
   */
  ablageFile?: (name: string) => BlockFile | undefined;
  /**
   * The id of the LV block that makes the Gewerk's LV (`mainLvBlock()`): only it
   * carries the manual layer. Missing: every LV block does.
   */
  mainLv?: string;
  /**
   * The manual layer of an LV block that is not the main LV, by its instance id (NE10: every LV
   * block carries its own). Missing, or none yet: the block starts without one.
   */
  lvLayerOf?: (instanceId: string) => LvLayer | undefined;
  /** The report id (`wf-x/id`) of a block by its instance id: ids are unique in a Gewerk's graph. */
  reportIdOf?: (instanceId: string) => string | undefined;
  /**
   * The text the planner wrote in a Hauptbaustein of texts (NE12.5), by its instance id (kept by report id
   * in `Project.blockTexts`). Missing, or none: the block's text is its source.
   */
  blockTextOf?: (instanceId: string) => BlockText | undefined;
  /** The project's name, for the field „Projektname“ of a text when the Bauvorhaben is not given. */
  projectName?: string;
  /** Where a block that writes a file (Tabelle → GAEB) puts it. */
  ablegen?: (instanceId: string, file: FiledFile) => void;
}

/**
 * Which held files a wire of a file kind stands in for: a PDF wire for the PDFs a block
 * holds, a GAEB wire for its GAEB files. Recognised by the extension, as the readers do.
 */
const FILE_WIRE: Readonly<Partial<Record<PortKind, RegExp>>> = {
  pdf: /\.pdf$/i,
  // KA3: a GAEB file comes as an LV that carries its file (`ReadLv.file`).
  lv: /\.(x8\d|xml)$/i,
  // A schedule from „Termine lesen“: a Bauablauf plan or a Bauzeitenplan table.
  termine: /\.(json|xlsx|csv)$/i,
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** A file handed along a wire: a name and its content. */
function isBlockFile(v: unknown): v is BlockFile {
  return isRecord(v) && typeof v.name === 'string' && (typeof v.inhalt === 'string' || v.inhalt instanceof Uint8Array);
}

/**
 * The files a block reads during one run: files wired in come before the held ones, the
 * way a wired model comes before the loaded one (`modelFor`). A wire of a kind replaces the held
 * files of that kind; a held file of another kind stays (a Preisspiegel's budget table, a CSV of
 * comments), and so does a held file the planner chose by name in the block — an explicit choice is
 * not overruled by a wire. Without a wire the block reads what it holds.
 */
export function filesWithWire(
  kept: readonly BlockFile[],
  inputs: Bundle,
  config: Record<string, unknown>,
): BlockFile[] {
  const chosen = new Set(Object.values(config).filter((v): v is string => typeof v === 'string'));
  let out = [...kept];
  for (const [kind, pattern] of Object.entries(FILE_WIRE) as [PortKind, RegExp][]) {
    // Only files: an LV or a register on the same wire is no file; an LV read from GAEB brings its file.
    const atWire = valuesOf<unknown>(inputs, kind).flatMap((v) => {
      const f = isBlockFile(v) ? v : isRecord(v) && isBlockFile(v.file) ? v.file : null;
      return f ? [f] : [];
    });
    if (atWire.length === 0) continue;
    out = [...out.filter((d) => !pattern.test(d.name) || chosen.has(d.name)), ...atWire];
  }
  return out;
}

/**
 * Every runner, built over one context whose file lookups see the files wired into the block that
 * is running. `runWorkflow` runs one block at a time, so the files of one block are set
 * for its run and taken away after it.
 */
export function buildRunners(context: RunnerContext): Runners {
  const atWire = new Map<string, BlockFile[]>();
  const withWire: RunnerContext = {
    ...context,
    files: (id) => {
      const k = atWire.get(id);
      return k ? k.at(-1) : context.files?.(id);
    },
    fileList: (id) => atWire.get(id) ?? context.fileList?.(id) ?? [],
  };
  const runners = allRunners(withWire);
  return Object.fromEntries(
    Object.entries(runners).map(([id, runner]) => {
      const nimmt = (blockById(id)?.files?.inputs ?? []).some((p) => p.kind !== undefined && p.kind in FILE_WIRE);
      if (!nimmt) return [id, runner];
      const merged: BlockRunner = async (input) => {
        const wire = filesWithWire([], input.inputs, {}).length > 0;
        if (!wire) return runner(input);
        const kept = context.fileList?.(input.instance.id) ?? [];
        atWire.set(input.instance.id, filesWithWire(kept, input.inputs, input.instance.config));
        try {
          return await runner(input);
        } finally {
          atWire.delete(input.instance.id);
        }
      };
      return [id, merged];
    }),
  );
}

/**
 * The runners of the built-in blocks, from their behaviour records, and of the own blocks on this
 * machine. An own block's id (`eigen:<id>@<version>`) is made at run time, so no record can
 * name it, and it can never meet a built-in id.
 */
function allRunners(context: RunnerContext): Runners {
  return { ...behaviourRunners(context), ...ownBlocksRunners(context), [IN_RUNNER_ID]: inReader(context) };
}

// In a file of its own, so the behaviour records that use it import it without a cycle through here.
export { mergeResults } from './merge-results.js';
// Moved to a leaf file with the runners that use them, which import them without a cycle through here.
export {
  countText,
  modelFor,
  ruleSetFromConfig,
  sourceToTable,
  tableToSource,
} from './runner-helpers.js';

/** Every check result the chain produced, in run order. */
export function checkResultsOf(
  outputs: ReadonlyMap<string, Record<string, unknown[]> | undefined>,
  ran: readonly string[],
): CheckResult[] {
  // A BIM check report, a Produktcheck, a comparison … share the port and are
  // tagged with `kind`; none of them is a CheckResult.
  return ran.flatMap((id) =>
    valuesOf<unknown>(outputs.get(id), 'findings').filter(
      (value): value is CheckResult =>
        typeof value === 'object' &&
        value !== null &&
        typeof (value as { kind?: unknown }).kind !== 'string' &&
        Array.isArray((value as CheckResult).findings),
    ),
  );
}

/** The warnings of every proposal set that reached the LV. */
export function warningsOf(results: readonly ProposalResult[]) {
  return results.flatMap((result) => [...result.warnings]);
}

/** One price read by „Preise lesen“; a missing price stays `null`, never 0. */
export interface ReadPrice {
  oz: string | null;
  kurztext: string;
  einheit: string | null;
  ep: number | null;
  bieter: string | null;
}

/** What „Preise lesen“ hands on the `prices` wire. */
export interface PricesReadPayload {
  kind: 'preise-gelesen';
  block: string;
  datei: string;
  /**
   * `angebot` (X82/X84/X86), `preisdatenbank` (lvstudio-preisdatenbank/1, /2) or `preisliste` (a
   * workbook or CSV of Kurztext, Einheit, EP; matched by OZ where it has one, else by the same Kurztext).
   */
  art: 'angebot' | 'preisdatenbank' | 'preisliste';
  preise: ReadPrice[];
  bericht: string[];
  /** NE14: the Rolle of the plug the offer came from at IN (an offer read from the wire: `angebot`). */
  plugRole?: 'angebot';
  /** NE14: the offer's file, so a Preisspiegel behind reads the offer whole (an offer read from the wire). */
  file?: BlockFile;
}

/** What „Modell lesen“ reported; the model itself goes on the `model` wire. */
export interface ModelReadPayload {
  kind: 'modell-gelesen';
  block: string;
  datei: string;
  schema: string;
  objekte: number;
}

function isBimFindings(value: unknown): value is BimFindings {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { kind?: unknown }).kind === 'bim-pruefung'
  );
}

/** Every BIM check report the chain produced, in run order. */
export function bimReportsOf(
  outputs: ReadonlyMap<string, Record<string, unknown[]> | undefined>,
  ran: readonly string[],
): BimFindings[] {
  return ran.flatMap((id) =>
    valuesOf<CheckResult | BimFindings>(outputs.get(id), 'findings').filter(isBimFindings),
  );
}
