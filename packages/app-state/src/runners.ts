import { parseSpf, type SpfModel, typeLabel } from '@lv-studio/bim';
import {
  evaluation,
  exampleRuleSets,
  type ItoDefinition,
  readIds,
  type CheckReport,
  type CheckModel,
  checkValue,
  checkModelOf,
  RULE_SET_FORMAT,
  type RuleSet,
  readRuleSet,
} from '@lv-studio/bim-pruefung';
import { type CheckResult, type CheckRules, runChecks } from '@lv-studio/check';
import { type AssignmentFinding, assignQuantities, carryManual, type GenerationResult, generateInto, type QuantityAssignment } from '@lv-studio/core';
import { generate } from '@lv-studio/flaechen';
import { importGaeb } from '@lv-studio/gaeb';
import { serviceFanResult, type Service } from '@lv-studio/leistungsfaecher';
import { generateFromList, type ListKind, type ListSettings } from '@lv-studio/list-lv';
import type {
  BuildingOpening,
  ColumnMapping,
  Fixture,
  Position,
  Room,
  SourceTable,
  Title,
} from '@lv-studio/lv-model';
import { type QuantityFanSettings, generateQuantityFan } from '@lv-studio/mengenfaecher';
import type { ProposalResult } from '@lv-studio/module-api';
import { readPriceDatabase, sourceOf } from '@lv-studio/preisdatenbank';
import { priceBasisFromFile } from '@lv-studio/kosten';
import { bidderNameOf, readAvaFile, readX84X86AsLv } from '@lv-studio/rueckimport';
import { type ProjectInfo, placeholdersOf, projectText } from '@lv-studio/projekt';
import { notesText, type TextBlock } from '@lv-studio/vorbemerkungen';
import {
  csvToTable,
  unitFromHeading,
  excelToTable,
  ifcToTable,
  type Message,
  columnKey,
  type ConvertedTable,
  tableToGaeb,
  headingOf,
  type ConverterResult,
  type CellValue,
  cellValue,
} from '@lv-studio/wandler';
import {
  FILE_FORMATS,
  type FileFormat,
  formatFromFileName,
  type ConversionOptions,
  convertFile,
} from '@lv-studio/wandler/drehscheibe';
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
import {
  type OutputPrepared,
  outputFormatChoice,
  reportOutput,
  lvAtInput,
  lvOutput,
} from './output.js';
import { m3Runners } from './m3/index.js';
import { fillNullPrices, fillsStillIn, type LvWithFills, mergeLvParts, offersFrom, pricedLvOut } from './price-fill.js';
import { gaebOldHint } from './m3/quality.js';
import { ownBlocksRunners } from './m4/own-blocks.js';
import { avaExchangeRunners } from './m5/ava-exchange.js';
import { type ModuleContext, moduleRunners } from './runners-module.js';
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
 * What travels on the `list` port.
 *
 * Tagged, not duck-typed. Two source blocks put lists on the same port, and
 * deciding which is which from the shape of the objects („it has a
 * `component`, so it must be a fixture") is the kind of guess this app refuses
 * everywhere else — it would break silently the day a third list looks similar.
 */
export type ListPayload =
  | { kind: 'openings'; items: BuildingOpening[] }
  | { kind: 'fixtures'; items: Fixture[] }
  /**
   * Any structured table: a spreadsheet, or an element list out of a model.
   * `hinweise` carries what a converter reported on the way (optional).
   */
  | { kind: 'table'; table: SourceTable; note: string; hinweise?: string[] };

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
 * An LV a block read or previewed, on the `lv` wire (0058 Nr. 3): „GAEB → LV“ and LV-Morph's
 * preview. Blocks behind it read `titles` and `positions` like any LV. Tagged, because an untagged
 * LV on the wire is the one the `lv` block generated, and only that one becomes the project's LV
 * (`erzeugteLvs`) — a file that was only read must not replace what the planner has.
 */
export interface ReadLv extends GenerationResult {
  kind: 'gaeb-lv';
  /** The file it was read from. */
  datei: string;
  bericht: string[];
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
  /** Text (GAEB, CSV, JSON) or bytes (xlsx, PDF, docx — 0042). */
  inhalt: string | Uint8Array;
  bericht: string[];
  /** Media type, where the block knows it (0042). */
  mime?: string;
}

export interface RunnerContext extends Omit<ModuleContext, 'existing' | 'existingTitles'> {
  /** Rooms the room-list block holds, from the import step. */
  rooms: readonly Room[];
  /** Rooms the IFC block holds, once its spaces were mapped. */
  bimRooms: readonly Room[];
  /** Openings the door-list block holds — the building model's relations. */
  openings: readonly BuildingOpening[];
  /** Fixtures the fixture-list block holds. */
  fixtures: readonly Fixture[];
  /** The element list the IFC block holds, once a type and columns were picked. */
  bimTable: { table: SourceTable; note: string } | null;
  /** What the „Listen → LV" block was configured with, in its own screen. */
  list: {
    table: SourceTable | null;
    kind: ListKind | null;
    mapping: readonly ColumnMapping[];
    settings: ListSettings;
  };
  /** The project's master data, as the Projektbeschreibung block holds it. */
  info: ProjectInfo;
  /** The preliminary notes: the own blocks plus the generated ones. */
  notes: readonly TextBlock[];
  /** The service catalogue the Leistungsfächer block holds. */
  services: readonly Service[];
  /** What the Mengenfächer block was configured with, in its own screen. */
  fans: { table: SourceTable | null; settings: QuantityFanSettings | null };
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
   * IFC models the BIM-Prüfung, the ITO, the model comparison and „IFC →
   * Tabelle" read. Optional (decision 0024): an app that does not pass them
   * gets „Kein IFC-Modell geladen", never an empty check.
   */
  ifcModelle?: readonly IfcModelSource[];
  /** The file a converter block holds, by block instance id. */
  files?: (instanceId: string) => BlockFile | undefined;
  /**
   * The id of the LV block that makes the Gewerk's LV (`mainLvBlock()`): only it
   * carries the manual layer. Missing: every LV block does, as before.
   */
  mainLv?: string;
  /** Where a block that writes a file (Tabelle → GAEB) puts it. */
  ablegen?: (instanceId: string, file: FiledFile) => void;
}

/**
 * Which held files a wire of a file kind stands in for (0058 4b): a PDF wire for the PDFs a block
 * holds, a GAEB wire for its GAEB files. Recognised by the extension, as the readers do.
 */
const FILE_WIRE: Readonly<Partial<Record<PortKind, RegExp>>> = {
  pdf: /\.pdf$/i,
  gaeb: /\.(x8\d|xml)$/i,
  // A schedule from „Termine lesen“: a Bauablauf plan or a Bauzeitenplan table.
  termine: /\.(json|xlsx|csv)$/i,
};

/**
 * The files a block reads during one run: files wired in come before the held ones (0058 4b), the
 * way a wired model comes before the loaded one (`modelFor`). A wire of a kind replaces the held
 * files of that kind; a held file of another kind stays (a Preisspiegel's budget table, a CSV of
 * comments), and so does a held file the planner chose by name in the block — an explicit choice is
 * not overruled by a wire. Without a wire the block reads what it holds, as before.
 */
export function filesWithWire(
  kept: readonly BlockFile[],
  inputs: Bundle,
  config: Record<string, unknown>,
): BlockFile[] {
  const chosen = new Set(Object.values(config).filter((v): v is string => typeof v === 'string'));
  let out = [...kept];
  for (const [kind, pattern] of Object.entries(FILE_WIRE) as [PortKind, RegExp][]) {
    const atWire = valuesOf<BlockFile>(inputs, kind);
    if (atWire.length === 0) continue;
    out = [...out.filter((d) => !pattern.test(d.name) || chosen.has(d.name)), ...atWire];
  }
  return out;
}

/**
 * Every runner, built over one context whose file lookups see the files wired into the block that
 * is running (0058 4b). `runWorkflow` runs one block at a time, so the files of one block are set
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
        const wire = Object.keys(FILE_WIRE).some((k) => (input.inputs[k as PortKind]?.length ?? 0) > 0);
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

function allRunners(context: RunnerContext): Runners {
  return {
    raumliste: () => {
      // An empty source block is a finding, not a silent pass: the report
      // should say „keine Raumliste geladen" rather than letting the chain
      // look as if it had one.
      if (context.rooms.length === 0) throw new Error('Keine Raumliste geladen.');
      return { rooms: [...context.rooms] };
    },

    bim: () => {
      // A model answers two questions, so the block has two outputs. Either
      // one alone is a result; only neither is a failure.
      const out: Record<string, unknown[]> = {};
      if (context.bimRooms.length > 0) out.rooms = [...context.bimRooms];
      if (context.bimTable) {
        const payload: ListPayload = {
          kind: 'table',
          table: context.bimTable.table,
          note: context.bimTable.note,
        };
        out.list = [payload];
      }
      if (Object.keys(out).length === 0) {
        throw new Error('Weder Räume noch Elementliste aus dem Modell übernommen.');
      }
      // The model itself on the file port (0058), for IFC blocks wired behind this one.
      if ((context.ifcModelle ?? []).length > 0) out.model = [...(context.ifcModelle ?? [])];
      return out;
    },

    tuerliste: () => {
      if (context.openings.length === 0) throw new Error('Keine Türliste geladen.');
      const payload: ListPayload = { kind: 'openings', items: [...context.openings] };
      return { list: [payload] };
    },

    einbauten: () => {
      if (context.fixtures.length === 0) throw new Error('Kein Einbauverzeichnis geladen.');
      const payload: ListPayload = { kind: 'fixtures', items: [...context.fixtures] };
      return { list: [payload] };
    },

    flaechengewerke: ({ inputs }) => {
      // Every room that arrived on any wire, de-duplicated by id: two sources
      // may well describe the same room, and counting it twice would be the
      // kind of silent doubling nobody finds again.
      const seen = new Map<string, Room>();
      for (const room of valuesOf<Room>(inputs, 'rooms')) {
        if (!seen.has(room.id)) seen.set(room.id, room);
      }
      const rooms = [...seen.values()];
      if (rooms.length === 0) throw new Error('Keine Räume angekommen.');

      // Reference data arrives on the `list` port, tagged. Without it the
      // relation positions simply do not appear — they are never estimated
      // from room data.
      const openings = new Map<string, BuildingOpening>();
      const fixtures = new Map<string, Fixture>();
      for (const payload of valuesOf<ListPayload>(inputs, 'list')) {
        // Explicit per kind rather than an else: a table on this wire is for
        // „Listen → LV", and silently reading it as fixtures is exactly what
        // the tag on the payload exists to prevent.
        if (payload.kind === 'openings') {
          for (const item of payload.items) if (!openings.has(item.id)) openings.set(item.id, item);
        } else if (payload.kind === 'fixtures') {
          for (const item of payload.items) if (!fixtures.has(item.id)) fixtures.set(item.id, item);
        }
      }

      return {
        positions: [
          generate({
            rooms,
            ...context.settings,
            openings: [...openings.values()],
            fixtures: [...fixtures.values()],
            relationUnits: context.settings.relationUnits,
          }),
        ],
      };
    },

    /**
     * „Listen → LV": the table the planner mapped, turned into positions.
     *
     * The column mapping belongs to one specific table — it names its
     * headings. So a table arriving on the wire is used only when its header
     * is the one that was mapped; a different header is **reported**, never
     * mapped by position. A list whose columns were silently shifted by one
     * produces a plausible LV describing the wrong work.
     */
    list2lv: ({ inputs }) => {
      const { table, kind, mapping, settings } = context.list;
      if (!table || !kind) throw new Error('Keine Liste zugeordnet.');

      const arrived = valuesOf<ListPayload>(inputs, 'list').filter(
        (payload): payload is Extract<ListPayload, { kind: 'table' }> => payload.kind === 'table',
      );
      const mismatched = arrived.filter(
        (payload) => payload.table.header.join('\u0000') !== table.header.join('\u0000'),
      );
      if (mismatched.length > 0) {
        throw new Error(
          `Die Spaltenzuordnung gehört zu einer anderen Liste (${mismatched[0]?.note ?? ''}). Liste im Block öffnen und Spalten neu zuordnen.`,
        );
      }

      const result = generateFromList(table, mapping, kind, settings, 'list2lv');
      if (result.proposals.length === 0) throw new Error('Die Liste ergab keine Positionen.');
      return { positions: [result] };
    },

    /**
     * The project's master data as a text block.
     *
     * A source that holds rather than computes, like every other source. It
     * refuses only when there is nothing at all to say — an LV head with a
     * heading and no content under it is worse than none.
     */
    projektbeschreibung: () => {
      const text = projectText(context.info);
      if (text === '') throw new Error('Noch keine Projektangaben eingetragen.');
      return { text: [text] };
    },

    /**
     * Leistungsfächer: positions and notes, together.
     *
     * Both outputs or neither. Taking the positions without the notes would
     * leave the Nebenleistungen nowhere — and a bidder who never reads which
     * services the unit prices are meant to cover prices a risk premium
     * instead. The block cannot emit one without the other.
     */
    leistungsfaecher: () => {
      const { positions, notes } = serviceFanResult(context.services, {
        titleKey: '00',
        titleName: 'Allgemeine Leistungen',
      });
      if (positions.proposals.length === 0 && notes === '') {
        throw new Error('Keine Leistungen aktiv.');
      }
      const out: Record<string, unknown[]> = {};
      if (positions.proposals.length > 0) out.positions = [positions];
      if (notes !== '') out.text = [notes];
      return out;
    },

    /**
     * The preliminary notes as a text block.
     *
     * Placeholders are filled from the master data, and a line whose
     * placeholder has no value is **left out** rather than printed with a gap
     * in it. An LV that says „Abzustimmen mit " has said something, and not
     * what anyone meant.
     */
    vorbemerkungen: () => {
      const text = notesText(context.notes, placeholdersOf(context.info));
      if (text === '') throw new Error('Keine Vorbemerkungen aktiv.');
      return { text: [text] };
    },

    /**
     * Mengenfächer: one component row into several positions.
     *
     * Like „Listen → LV" it holds its own configuration — which column is a
     * quantity, in which unit, divided how — because that belongs to one
     * specific table. A table arriving with a different header is reported
     * rather than mapped by position.
     */
    mengenfaecher: ({ inputs }) => {
      const { table, settings } = context.fans;
      if (!table || !settings) throw new Error('Keine Bauteilliste zugeordnet.');

      const arrived = valuesOf<ListPayload>(inputs, 'list').filter(
        (payload): payload is Extract<ListPayload, { kind: 'table' }> => payload.kind === 'table',
      );
      const mismatched = arrived.filter(
        (payload) => payload.table.header.join('\u0000') !== table.header.join('\u0000'),
      );
      if (mismatched.length > 0) {
        throw new Error(
          `Die Spaltenzuordnung gehört zu einer anderen Liste (${mismatched[0]?.note ?? ''}). Liste im Block öffnen und Spalten neu zuordnen.`,
        );
      }

      const result = generateQuantityFan(table, settings);
      if (result.proposals.length === 0) {
        throw new Error('Die Bauteilliste ergab keine Positionen.');
      }
      return { positions: [result] };
    },

    /**
     * The Mengencheck.
     *
     * It reads positions and returns findings, and that is all it can do — it
     * has no way of writing a position back, because the registry decides what
     * a block may produce and this one produces `findings`. „Der Check ist
     * gelaufen und die Menge ist anders" is a sentence that cannot occur.
     *
     * An empty result is a result: a run that found nothing is reported with
     * which checks were applied, so „keine Auffälligkeiten" can be told from
     * „nicht geprüft".
     */
    mengencheck: ({ inputs }) => {
      const results = valuesOf<ProposalResult>(inputs, 'positions');
      const lv = valuesOf<GenerationResult>(inputs, 'lv');
      const positions = lv.length > 0 ? lv.flatMap((entry) => entry.positions) : null;
      if (positions === null && results.length === 0) {
        throw new Error('Keine Positionen zum Prüfen angekommen.');
      }

      // Prefer the finished LV: its OZ numbers are the ones the planner sees,
      // and a finding that points at an OZ nobody can find is not a finding.
      const merged = positions === null ? mergeResults(results, context.moduleKey) : null;
      const checked = positions ?? merged?.positions ?? [];
      // The titles let the „Titel ohne Positionen" check run; without them it
      // is reported as not run, never as passed.
      const titles = lv.length > 0 ? lv.flatMap((entry) => entry.titles) : (merged?.titles ?? []);
      return {
        findings: [runChecks({ positions: checked, rules: context.checkRules, titles })],
      };
    },

    /**
     * The LV block (LVZ): positions and LV parts („LV-Teile“, the `lv` input) into one
     * LV, titles by key, a position key that arrives twice keeps the first and is said. Only the main
     * LV (`context.mainLv`, `mainLvBlock()`) carries the planner's manual layer; a part LV starts
     * empty of it. Prices on the `prices` input fill only empty prices (`fillNullPrices`).
     */
    lv: ({ instance, inputs }) => {
      const results = valuesOf<ProposalResult>(inputs, 'positions');
      const parts = valuesOf<GenerationResult>(inputs, 'lv');
      const main = context.mainLv === undefined || context.mainLv === instance.id;
      if (results.length === 0 && parts.length === 0) {
        // An LV of hand positions (a GAEB file read as the LV) is still the LV
        // the planner has: blocks behind it — Rückimport, Kostenabgleich —
        // read it. Nothing is generated; `carryManual` keeps what is there.
        if (main && context.existing.some((p) => p.manual === true && !p.flags.isRemoved)) {
          return {
            lv: [
              carryManual({ titles: [], positions: [] }, context.existing, context.existingTitles),
            ],
          };
        }
        throw new Error('Keine Positionen angekommen.');
      }
      const generated = results.length > 0 ? [mergeResults(results, context.moduleKey)] : [];
      const merged = parts.length > 0 ? mergeLvParts([...generated, ...parts]) : { lv: generated[0] as GenerationResult, warnings: [], fills: [] };
      const withManual = main ? carryManual(merged.lv, context.existing, context.existingTitles) : merged.lv;
      const offers = offersFrom(valuesOf<unknown>(inputs, 'prices'));
      const priced = offers.length > 0 ? fillNullPrices(withManual, offers) : { lv: withManual, fills: [], warnings: [] };
      const warnings = [...merged.warnings, ...priced.warnings];
      // What the parts were filled with comes along while it still holds (a Schätzpreis stays one).
      const fills = [...fillsStillIn(merged.fills, priced.lv), ...priced.fills];
      const lv: LvWithFills = {
        ...priced.lv,
        // Positions whose source row is gone are named in the log; the price fill does not carry them.
        ...(withManual.gone ? { gone: withManual.gone } : {}),
        ...(fills.length > 0 ? { priceFills: fills } : {}),
        ...(warnings.length > 0 ? { warnings } : {}),
      };
      return { lv: [lv] };
    },

    /**
     * Mengen zuordnen (MZU): the Positionsliste on `lv`, the calculated positions on
     * `positions`; matched by the block's assignments (`config.assignments`, list key → calculated
     * key) or the same key, never by text. The list goes on with its quantities, tagged so it never
     * becomes the project's LV by itself; what found no partner goes out as findings.
     */
    'assign-quantities': ({ instance, inputs }) => {
      const lists = valuesOf<GenerationResult>(inputs, 'lv');
      if (lists.length === 0) throw new Error('Keine Positionsliste angekommen (Eingang LV).');
      const results = valuesOf<ProposalResult>(inputs, 'positions');
      if (results.length === 0) throw new Error('Keine gerechneten Positionen angekommen (Eingang Positionen).');
      const titles = new Map<string, Title>();
      const positions: Position[] = [];
      const seen = new Set<string>();
      const twice: string[] = [];
      for (const l of lists) {
        for (const t of l.titles) if (!titles.has(t.key)) titles.set(t.key, t);
        for (const p of l.positions) {
          if (seen.has(p.key)) twice.push(p.key);
          else {
            seen.add(p.key);
            positions.push(p);
          }
        }
      }
      // One calculated key, or several whose sum the position takes; `open`: list key → why no
      // quantity is calculated.
      const raw = instance.config.assignments;
      const assignments: Record<string, QuantityAssignment> = {};
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
          if (typeof v === 'string') assignments[k] = v;
          else if (Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string')) assignments[k] = v as string[];
        }
      }
      const rawOpen = instance.config.open;
      const open: Record<string, string> = {};
      if (rawOpen && typeof rawOpen === 'object' && !Array.isArray(rawOpen)) {
        for (const [k, v] of Object.entries(rawOpen as Record<string, unknown>)) if (typeof v === 'string' && v.trim() !== '') open[k] = v.trim();
      }
      const r = assignQuantities({ titles: [...titles.values()], positions }, results.flatMap((x) => [...x.proposals]), assignments, open);
      const payload: AssignedQuantitiesFindings = {
        kind: 'mengen-zuordnen',
        block: instance.id,
        findings: r.findings,
        assigned: r.assigned,
        total: positions.length,
        bericht: [
          `${r.assigned} von ${positions.length} Position(en) mit Menge.`,
          ...(twice.length > 0 ? [`${twice.length} Position(en) kamen doppelt an, die erste gilt: ${twice.join(', ')}.`] : []),
        ],
      };
      const lv: AssignedLv = { kind: 'mengen-zugeordnet', titles: r.titles, positions: r.positions };
      return { lv: [lv], findings: [payload] };
    },

    ...modelRunners(context),
    ...converterRunners(context),
    // Ein- und Ausgabe-Bausteine.
    ...inputRunners(context),
    ...outputRunners(context),
    ...moduleRunners(context),
    // Round 3 (0040): Pläne, IFC-Ansicht, Vorlagen, Übergeordnet, Qualität, Produktmatrix, Post.
    ...m3Runners(context),
    // Own blocks without code (0043): one runner per definition on this machine.
    ...ownBlocksRunners(context),
    // AVA-Datenaustausch (0046).
    ...avaExchangeRunners(context),
  };
}

/**
 * Several proposal sets into one LV.
 *
 * Titles are merged by key and positions concatenated, then re-sorted by OZ by
 * `generateInto`. Two generators feeding one LV is a real chain — surface
 * trades plus, later, a second module — and the LV is the place where that has
 * to come together.
 */
export function mergeResults(
  results: readonly ProposalResult[],
  moduleKey: string,
): GenerationResult {
  if (results.length === 1) {
    return generateInto(results[0] as ProposalResult, { moduleKey });
  }

  const titles = new Map<string, { key: string; name: string }>();
  for (const result of results) {
    for (const title of result.titles) if (!titles.has(title.key)) titles.set(title.key, title);
  }

  return generateInto(
    {
      titles: [...titles.values()],
      proposals: results.flatMap((result) => [...result.proposals]),
      warnings: results.flatMap((result) => [...result.warnings]),
    },
    { moduleKey },
  );
}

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

/* ------------------------------------------------------------------ *
 * Blocks added in decision 0024: BIM checks and converters.
 * ------------------------------------------------------------------ */

function configText(config: Record<string, unknown>, key: string): string | undefined {
  const value = config[key];
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function configList(config: Record<string, unknown>, key: string): string[] | undefined {
  const value = config[key];
  if (!Array.isArray(value)) return undefined;
  return value.filter((entry): entry is string => typeof entry === 'string');
}

/**
 * The model a block reads: the one named in its config, or the only one.
 * Several and none named is a question, not a pick — the first model in a
 * list is not „the" model. A model on the block's file port (0058) comes
 * first: the block was wired on purpose; without a wire it reads what is loaded.
 */
export function modelFor(
  context: Pick<RunnerContext, 'ifcModelle'>,
  wanted: string | undefined,
  inputs?: Bundle,
): IfcModelSource {
  // The same file over two wires is one model (two BIM blocks of a Spur hand on the same one).
  const atWire = valuesOf<IfcModelSource>(inputs, 'model').filter(
    (m, i, all) => all.findIndex((x) => x.name === m.name) === i,
  );
  if (atWire.length > 0) {
    const fitting = wanted === undefined ? atWire : atWire.filter((m) => m.name === wanted);
    if (fitting.length === 1) return fitting[0] as IfcModelSource;
    if (fitting.length > 1) {
      throw new Error(
        `Mehrere Modelle am Eingang (${fitting.map((m) => m.name).join(', ')}) — im Baustein eines wählen.`,
      );
    }
  }
  const models = context.ifcModelle ?? [];
  if (models.length === 0) throw new Error('Kein IFC-Modell geladen.');
  if (wanted !== undefined) {
    const found = models.find((entry) => entry.name === wanted);
    if (!found) {
      throw new Error(
        `Modell „${wanted}“ ist nicht geladen (geladen: ${models.map((m) => m.name).join(', ')}).`,
      );
    }
    return found;
  }
  if (models.length > 1) {
    throw new Error(
      `Mehrere Modelle geladen (${models.map((m) => m.name).join(', ')}) — im Baustein eines wählen.`,
    );
  }
  return models[0] as IfcModelSource;
}

function checkModel(source: IfcModelSource): CheckModel {
  return checkModelOf(source.model, source.name);
}

/**
 * The rule set a BIM-Prüfung runs, from its config: a rule-set file
 * (`regelsatz`, lvstudio-regelsatz/1), an IDS file (`ids`) or one of the
 * shipped examples by name (`beispiel`). None is an error: which rules apply
 * is a decision, and a default set would check something nobody chose.
 */
export function ruleSetFromConfig(config: Record<string, unknown>): {
  regelsatz: RuleSet;
  probleme: string[];
} {
  const text = configText(config, 'regelsatz');
  const ids = configText(config, 'ids');
  const example = configText(config, 'beispiel');
  const given = [text, ids, example].filter((entry) => entry !== undefined).length;
  if (given === 0) {
    throw new Error('Kein Regelsatz gewählt (Regelsatz-Datei, IDS-Datei oder Beispiel).');
  }
  if (given > 1) {
    throw new Error('Regelsatz, IDS-Datei und Beispiel schließen sich aus — eines wählen.');
  }

  if (text !== undefined) {
    const read = readRuleSet(text);
    if (!read.regelsatz) throw new Error(`Regelsatz nicht lesbar: ${read.probleme.join(' ')}`);
    return { regelsatz: read.regelsatz, probleme: read.probleme };
  }
  if (ids !== undefined) {
    const read = readIds(ids);
    return {
      regelsatz: read.regelsatz,
      probleme: read.nichtUnterstuetzt.map((entry) => JSON.stringify(entry)),
    };
  }
  const found = exampleRuleSets().find((set) => set.name === example);
  if (!found) {
    throw new Error(
      `Beispiel-Regelsatz „${example}“ unbekannt (vorhanden: ${exampleRuleSets()
        .map((set) => set.name)
        .join(', ')}).`,
    );
  }
  return { regelsatz: found, probleme: [] };
}

function modelRunners(context: RunnerContext): Runners {
  return {
    /**
     * BIM-Prüfung — and IDS-Prüfung, which is the same block with an IDS file
     * in its config. It reads a model and returns a report; it has no way to
     * write the model back, the registry only lets it produce `findings`.
     */
    'bim-pruefung': ({ instance, inputs }) => {
      const { regelsatz: ruleSet, probleme: problems } = ruleSetFromConfig(instance.config);
      const model = checkModel(modelFor(context, configText(instance.config, 'modell'), inputs));
      const payload: BimFindings = {
        kind: 'bim-pruefung',
        block: 'bim-pruefung',
        bericht: checkValue(ruleSet, model),
        probleme: problems,
      };
      return { findings: [payload] };
    },

    /**
     * Two states of one model. Which one is older is the planner's to say: a
     * file name with a date in it is not evidence, so the block asks.
     */
    modellvergleich: ({ instance, inputs }) => {
      const beforeName = configText(instance.config, 'vorher');
      const afterName = configText(instance.config, 'nachher');
      if (beforeName === undefined || afterName === undefined) {
        throw new Error('Im Baustein wählen, welcher Stand der frühere und welcher der neue ist.');
      }
      if (beforeName === afterName) throw new Error('Beide Stände sind dieselbe Datei.');
      // Two model inputs (0058 4b): models wired in come first, found by the names chosen above.
      const before = checkModel(modelFor(context, beforeName, inputs));
      const after = checkModel(modelFor(context, afterName, inputs));
      const classes = configList(instance.config, 'klassen');
      const fields = configList(instance.config, 'felder');
      const ruleSet: RuleSet = {
        format: RULE_SET_FORMAT,
        name: 'Modellvergleich',
        spur: '',
        beschreibung: `${beforeName} → ${afterName}`,
        herkunft: 'planer',
        regeln: [
          {
            id: 'vergleich',
            titel: 'Modellvergleich',
            schwere: 'mittel',
            aktiv: true,
            parameter: {
              vorlage: 'vergleich',
              ...(classes ? { klassen: classes } : {}),
              ...(fields ? { felder: fields } : {}),
            },
          },
        ],
      };
      const payload: BimFindings = {
        kind: 'bim-pruefung',
        block: 'modellvergleich',
        bericht: checkValue(ruleSet, after, { vorher: before }),
        probleme: [],
      };
      return { findings: [payload] };
    },

    /**
     * Informationsauswertung: `auswertung()` builds the list with
     * `elementTable()`, the call the BIM block's element list makes, so the
     * selection stays in `selectElements()` and the list arrives in the one
     * shape „Listen → LV" reads.
     */
    informationsauswertung: ({ instance, inputs }) => {
      const definition = instance.config.definition as ItoDefinition | undefined;
      if (
        !definition ||
        typeof definition.klasse !== 'string' ||
        !Array.isArray(definition.spalten)
      ) {
        throw new Error('Keine Auswertung festgelegt (Klasse und Spalten).');
      }
      const model = checkModel(modelFor(context, configText(instance.config, 'modell'), inputs));
      const ito = evaluation(definition, model);
      if (ito.liste.count === 0) {
        throw new Error(`Die Auswertung ergab keine Elemente (${ito.liste.note}).`);
      }
      const payload: ListPayload = {
        kind: 'table',
        table: ito.liste.table,
        note: ito.listenName,
        ...(ito.probleme.length > 0 ? { hinweise: ito.probleme } : {}),
      };
      return { list: [payload] };
    },

    /** IFC → Tabelle: the spaces (default), or one element class, as a list. */
    'ifc-tabelle': ({ instance, inputs }) => {
      const source = modelFor(context, configText(instance.config, 'modell'), inputs);
      const text = typeof source.model === 'string' ? source.model : source.text;
      if (text === undefined) {
        throw new Error('„IFC → Tabelle“ braucht den Dateitext des Modells.');
      }
      const wanted = configText(instance.config, 'tabelle') ?? 'raeume';
      const result = ifcToTable(text, source.name, {
        ...(wanted === 'raeume' ? {} : { klassen: [wanted] }),
      });
      const unwrapped = ok(result);
      const label = typeLabel(wanted.toUpperCase());
      const table =
        wanted === 'raeume'
          ? unwrapped.raeume
          : unwrapped.elemente.find((entry) => entry.name === label);
      if (!table) throw new Error(`${label} kommt im Modell nicht vor.`);
      return { list: [tablePayload(table, source.name, result.bericht)] };
    },
  };
}

function converterRunners(context: RunnerContext): Runners {
  const fileOf = (instanceId: string): BlockFile => {
    const file = context.files?.(instanceId);
    if (!file) throw new Error('Keine Datei im Baustein geladen.');
    return file;
  };

  return {
    /**
     * „LV lesen“ (id `gaeb-tabelle`; „GAEB → LV“ since 0058 Nr. 3, the LV's Eingabe-Baustein since
     * 4g): the LV of a GAEB file on the `lv` wire, tagged as read, so it never becomes the project's
     * LV by itself (`erzeugteLvs`). X81–X83 through `importGaeb`, X84/X86 through the Rückimport's
     * adapter, marked as a draft — the same two readers as the Referenz-LVs, never a third.
     * GAEB 90/2000 and `lvstudio-lv/1` are refused with the reason. A missing quantity stays
     * missing (`mengeFehlt`), as when the file is opened as the LV.
     */
    'gaeb-tabelle': ({ instance }) => {
      const file = fileOf(instance.id);
      const text = asText(file);
      const old = gaebOldHint(file.name, text);
      if (old) throw new Error(`${file.name}: ${old}`);
      if (text.trimStart().startsWith('{')) {
        throw new Error(
          /"format"\s*:\s*"lvstudio-lv\/1"/.test(text)
            ? `${file.name}: lvstudio-lv/1 ist das Ausgabeformat für andere Werkzeuge; LV-Studio liest es noch nicht. Bitte eine GAEB-Datei laden.`
            : `${file.name}: keine GAEB-Datei.`,
        );
      }
      let read: ReturnType<typeof importGaeb>;
      let draft: string | null = null;
      try {
        const x = readX84X86AsLv(text, file.name);
        read = x?.lv ?? importGaeb(text, file.name);
        draft = x?.hinweis ?? null;
      } catch (error) {
        throw new Error(`${file.name}: ${error instanceof Error ? error.message : 'nicht lesbar.'}`);
      }
      const missing = new Set(read.missingQuantity);
      const phase = /\.x8([46])$/i.exec(file.name)?.[1];
      // The file itself goes on as well (0058 4b), for a block behind that reads GAEB.
      const payload: ReadLv = {
        kind: 'gaeb-lv',
        datei: file.name,
        titles: read.titles,
        positions: read.positions.map((p) => (missing.has(p.key) ? { ...p, quantityMissing: true } : p)),
        bericht: [
          draft
            ? `${read.positions.length} Positionen aus ${file.name}${phase ? ` (X8${phase})` : ''}.`
            : `${read.positions.length} Positionen aus ${file.name} (X${read.phase}, GAEB ${read.version}).`,
          ...(draft ? [draft] : []),
          ...read.warnings,
        ],
      };
      return { lv: [payload], gaeb: [file] };
    },

    'excel-tabelle': async ({ instance }) => {
      const file = fileOf(instance.id);
      if (typeof file.inhalt === 'string') {
        throw new Error('„Excel → Tabelle“ braucht die Datei als Bytes, nicht als Text.');
      }
      const sheet = instance.config.blatt;
      const result = /\.csv$/i.test(file.name)
        ? csvToTable(file.inhalt, file.name)
        : await excelToTable(file.inhalt, {
            ...(typeof sheet === 'string' || typeof sheet === 'number' ? { blatt: sheet } : {}),
          });
      return { list: [tablePayload(ok(result), file.name, result.bericht)] };
    },

    /**
     * „GAEB schreiben“ (id `tabelle-gaeb`; „Tabelle → GAEB“ before 4e). An LV on the wire is kept
     * for „Schreiben“, which writes it with the Export-Station's exporter (`stationsDatei`). A table
     * on the wire becomes a GAEB file in memory, as before: offered to the app (`ablegen`) and
     * handed on the `gaeb` wire (0058 4b) — nothing is written to disk until „Schreiben“.
     */
    'tabelle-gaeb': ({ instance, inputs }) => {
      if (valuesOf(inputs, 'lv').length > 0) {
        return { list: [lvOutput('tabelle-gaeb', instance, lvAtInput(inputs, fallbackLv(context)))] };
      }
      const tables = valuesOf<ListPayload>(inputs, 'list').filter(
        (payload): payload is Extract<ListPayload, { kind: 'table' }> => payload.kind === 'table',
      );
      if (tables.length === 0) throw new Error('Weder ein LV noch eine Tabelle angekommen.');
      if (tables.length > 1) {
        throw new Error(
          `${tables.length} Tabellen angekommen — eine GAEB-Datei entsteht aus einer.`,
        );
      }
      if (!context.ablegen) throw new Error('Keine Ablage für die erzeugte Datei vorhanden.');
      const payload = tables[0] as Extract<ListPayload, { kind: 'table' }>;
      // Without a chosen format the table decides, as before: X82 with prices, else X83.
      const { format, sperre: lock } = outputFormatChoice('tabelle-gaeb', instance.config);
      const chosen = typeof instance.config.format === 'string' && lock === null;
      const phase = chosen ? (format.id.slice(1) as '81' | '82' | '83') : undefined;
      const result = tableToGaeb(sourceToTable(payload.table, payload.note), phase ? { phase } : {});
      const file = ok(result);
      const report = result.bericht.map(messageText);
      context.ablegen(instance.id, { name: file.dateiname, inhalt: file.xml, bericht: report });
      const prepared: OutputPrepared = {
        kind: 'ausgabe',
        block: instance.id,
        outputBlock: 'tabelle-gaeb',
        format: chosen ? format.id : `x${/\.x8(\d)$/i.exec(file.dateiname)?.[1] === '2' ? '82' : '83'}`,
        formatLabel: chosen ? format.label : 'aus der Tabelle (X82 mit Preisen, sonst X83)',
        file: { name: file.dateiname, content: file.xml, mime: 'application/xml;charset=utf-8' },
        report: [`${file.dateiname} aus „${payload.note}“.`, ...report, lock ?? 'Wird erst mit „Schreiben“ geschrieben.'],
        lock,
      };
      // The file also goes on the wire (0058 4b), into a block that reads GAEB.
      const written: BlockFile = { name: file.dateiname, inhalt: file.xml };
      return { gaeb: [written], list: [prepared] };
    },

    /**
     * Wandler (0042): config `von` / `nach` (file formats; `von: 'tabelle'` takes
     * the table on the wire, `von` absent = from the file name). The written
     * file goes to `ablegen`; the table it passed through goes out on `list`.
     * A refused pair or an unreadable file is the block's reason, never an
     * empty result.
     */
    wandler: async ({ instance, inputs }) => {
      const afterText = configText(instance.config, 'nach') ?? 'tabelle';
      const isFormat = (f: string): f is FileFormat =>
        (FILE_FORMATS as readonly string[]).includes(f);
      if (afterText !== 'tabelle' && !isFormat(afterText)) {
        throw new Error(
          `„Wandler“: Zielformat „${afterText}“ unbekannt (${FILE_FORMATS.join(', ')}).`,
        );
      }
      const after = afterText as FileFormat | 'tabelle';
      const fromText = configText(instance.config, 'von');
      const c = instance.config;
      const options: ConversionOptions = {
        datum: new Date(context.now?.() ?? new Date().toISOString()),
      };
      if (typeof c.blatt === 'string' || typeof c.blatt === 'number') options.blatt = c.blatt;
      if (typeof c.wordTabelle === 'number') options.wordTabelle = c.wordTabelle;
      const ifcTable = configText(c, 'ifcTabelle');
      if (ifcTable) options.ifcTabelle = ifcTable;
      if (typeof c.quer === 'boolean') options.quer = c.quer;
      if (c.phase === '82' || c.phase === '83') options.phase = c.phase;
      if (c.preise === 'mit' || c.preise === 'ohne') options.preise = c.preise;

      let result: Awaited<ReturnType<typeof convertFile>>;
      let source: string;
      if (fromText === 'tabelle') {
        const tables = valuesOf<ListPayload>(inputs, 'list').filter(
          (payload): payload is Extract<ListPayload, { kind: 'table' }> => payload.kind === 'table',
        );
        if (tables.length !== 1) {
          throw new Error(
            tables.length === 0
              ? 'Keine Tabelle angekommen.'
              : `${tables.length} Tabellen angekommen — der Wandler wandelt eine.`,
          );
        }
        const payload = tables[0] as Extract<ListPayload, { kind: 'table' }>;
        source = payload.note;
        result = await convertFile(
          'tabelle',
          after,
          { tabelle: sourceToTable(payload.table, payload.note) },
          options,
        );
      } else {
        const file = fileOf(instance.id);
        const from = fromText ?? formatFromFileName(file.name);
        if (from === null || from === undefined || !isFormat(from)) {
          throw new Error(
            `„Wandler“: Ausgangsformat von „${file.name}“ nicht erkannt — bitte „von“ wählen.`,
          );
        }
        source = file.name;
        result = await convertFile(from, after, file, options);
      }
      if (!result.ok) throw new Error(result.fehler);
      const { datei: file, tabelle: table } = result.ergebnis;
      const report = result.bericht.map(
        (m) => (m.schritt ? `${m.schritt} · ` : '') + messageText(m),
      );
      if (file) {
        if (!context.ablegen) throw new Error('Keine Ablage für die erzeugte Datei vorhanden.');
        context.ablegen(instance.id, {
          name: file.name,
          inhalt: file.inhalt,
          bericht: report,
          mime: file.mime,
        });
      }
      return { list: [tablePayload(table, source, result.bericht)] };
    },
  };
}

/** The open project's LV, for an Ausgabe without a wire (as „Weitere Formate“ always did). */
function fallbackLv(context: RunnerContext) {
  return { name: context.lvName ?? 'LV', titles: context.existingTitles ?? [], positions: context.existing ?? [] };
}

/**
 * The Ausgabe-Bausteine of 4e that only prepare (see `ausgabe.ts`): what arrived is kept for
 * „Schreiben“, nothing is written here. „GAEB schreiben“ is in `wandlerRunners`, „Tabelle
 * schreiben“ (`weitere-formate`) in `m3/qualitaet.ts`.
 */
function outputRunners(context: RunnerContext): Runners {
  return {
    'pdf-schreiben': ({ instance, inputs }) => ({
      list: [lvOutput('pdf-schreiben', instance, lvAtInput(inputs, fallbackLv(context)))],
    }),
    'austausch-schreiben': ({ instance, inputs }) => ({
      list: [lvOutput('austausch-schreiben', instance, lvAtInput(inputs, fallbackLv(context)))],
    }),
    'bericht-schreiben': ({ instance, inputs }) => ({
      list: [reportOutput(instance, inputs, `Befunde ${context.lvName ?? 'LV'}`)],
    }),
  };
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
}

/** What „Modell lesen“ reported; the model itself goes on the `model` wire. */
export interface ModelReadPayload {
  kind: 'modell-gelesen';
  block: string;
  datei: string;
  schema: string;
  objekte: number;
}

/**
 * The Eingabe-Bausteine of 4g where no reader was: „Preise lesen“ and „Modell lesen“, each through
 * the reader the app already has. „LV lesen“ is `gaeb-tabelle` in `wandlerRunners`, „Termine lesen“
 * sits beside the Vergabeterminplan in `m3/uebergeordnet.ts`.
 */
function inputRunners(context: RunnerContext): Runners {
  const a = (instanceId: string, config: Record<string, unknown>, pattern: RegExp, what: string): BlockFile | null => {
    const list = (context.fileList?.(instanceId) ?? []).filter((d) => pattern.test(d.name));
    if (list.length === 0) return null;
    const wished = configText(config, 'datei');
    const file = wished ? list.find((d) => d.name === wished) : list.length === 1 ? list[0] : undefined;
    if (!file) {
      throw new Error(
        wished
          ? `„${wished}“ ist im Baustein nicht geladen.`
          : `Mehrere ${what} geladen (${list.map((d) => d.name).join(', ')}) — im Baustein eine wählen.`,
      );
    }
    return file;
  };

  return {
    /**
     * „Modell lesen“: the IFC file the block holds, parsed by the one IFC reader (`parseSpf`), or —
     * without one — the model the app has loaded (`modelFor`). Handed on the `model` wire; rooms
     * are not mapped here, that stays the BIM block's.
     */
    'modell-lesen': ({ instance }) => {
      const file = a(instance.id, instance.config, /\.ifc$/i, 'IFC-Dateien');
      let source: IfcModelSource;
      if (file) {
        const text = asText(file);
        try {
          source = { name: file.name, model: parseSpf(text), text };
        } catch (error) {
          throw new Error(`${file.name}: ${error instanceof Error ? error.message : 'nicht lesbar.'}`);
        }
      } else {
        source = modelFor(context, configText(instance.config, 'modell'));
      }
      const model = typeof source.model === 'string' ? parseSpf(source.model) : source.model;
      const report: ModelReadPayload = {
        kind: 'modell-gelesen',
        block: instance.id,
        datei: source.name,
        schema: model.schema,
        objekte: model.entities.size,
      };
      return { model: [{ ...source, model }], list: [report] };
    },

    /**
     * „Preise lesen“: an offer (X84; also X82/X86, which carry prices) through the AVA-Rückimport's
     * reader, or the office's price database file through its own reader. Writes nothing into the
     * Preisdatenbank — that is „In Preisdatenbank übernehmen“, on a click.
     */
    'preise-lesen': async ({ instance, inputs }) => {
      const file = a(instance.id, instance.config, /./, 'Dateien');
      if (!file) throw new Error('Keine Preisdatei im Baustein geladen (X84 oder Preisdatenbank).');
      if (/.(xlsx|xlsm|csv)$/i.test(file.name)) {
        // A price list: rows of Kurztext, Einheit, EP through the reader of the Schätzpreise.
        const bytes = typeof file.inhalt === 'string' ? new TextEncoder().encode(file.inhalt) : file.inhalt;
        const r = await priceBasisFromFile(bytes, file.name);
        if (!r.ok) throw new Error(`${file.name}: ${r.fehler}`);
        const rows = r.ergebnis.ansaetze;
        const without = rows.filter((x) => x.ep === null).length;
        const payload: PricesReadPayload = {
          kind: 'preise-gelesen',
          block: instance.id,
          datei: file.name,
          art: 'preisliste',
          preise: rows.map((x) => ({ oz: x.oz ?? '', kurztext: x.kurztext, einheit: x.einheit, ep: x.ep, bieter: null })),
          bericht: [
            `${rows.length} Preise aus der Preisliste ${file.name}.`,
            ...(without > 0 ? [`${without} Zeile(n) ohne Preis.`] : []),
            ...r.ergebnis.bericht.map((m) => m.text),
          ],
        };
        return pricedLvOut(inputs, payload);
      }
      const text = asText(file);
      if (text.trimStart().startsWith('{')) {
        const r = readPriceDatabase(text);
        if (!r.ok) throw new Error(`${file.name}: ${r.fehler}.`);
        const payload: PricesReadPayload = {
          kind: 'preise-gelesen',
          block: instance.id,
          datei: file.name,
          art: 'preisdatenbank',
          preise: r.db.eintraege.map((e) => ({ oz: e.oz, kurztext: e.kurztext, einheit: e.einheit, ep: e.ep, bieter: e.bieter || null })),
          bericht: [
            `${r.db.eintraege.length} Preise aus ${r.db.quellen.length} Quelle(n) der Preisdatenbank ${file.name}.`,
            ...(r.verworfen > 0 ? [`${r.verworfen} Eintrag/Einträge passten nicht und wurden nicht gelesen.`] : []),
            ...[...new Set(r.db.eintraege.map((e) => sourceOf(r.db, e)?.preisstand ?? null))].includes(null)
              ? ['Preise ohne Preisstand: sie werden nicht indexiert.']
              : [],
          ],
        };
        return pricedLvOut(inputs, payload);
      }
      const read = readAvaFile(text, file.name);
      if (!read.ok) throw new Error(`${file.name}: ${read.fehler}`);
      const bidder = configText(instance.config, 'bieter') ?? file.rolle ?? bidderNameOf(text);
      const rows = read.datei.positionen.filter((p) => !p.doppelt);
      const without = rows.filter((p) => p.ep === null).length;
      const payload: PricesReadPayload = {
        kind: 'preise-gelesen',
        block: instance.id,
        datei: file.name,
        art: 'angebot',
        preise: rows.map((p) => ({ oz: p.oz, kurztext: p.kurztext, einheit: p.einheit || null, ep: p.ep, bieter: bidder })),
        bericht: [
          `${rows.length} Positionen aus ${file.name} (X${read.datei.phase})${bidder ? `, Bieter ${bidder}` : ', Bieter nicht genannt'}.`,
          ...(without > 0 ? [`${without} Position(en) ohne Preis.`] : []),
          read.datei.hinweis,
          ...read.bericht.map((m) => m.text),
        ],
      };
      return pricedLvOut(inputs, payload);
    },
  };
}

function ok<T>(result: ConverterResult<T>): T {
  if (!result.ok) throw new Error(result.fehler);
  return result.ergebnis;
}

function asText(file: BlockFile): string {
  if (typeof file.inhalt === 'string') return file.inhalt;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(file.inhalt);
  } catch {
    // Not decoded by a guessed code page: a wrong one turns „ä" into „Ã¤" in
    // every text of the LV.
    throw new Error(`„${file.name}“ ist nicht UTF-8 — die Kodierung wird nicht geraten.`);
  }
}

function messageText(message: Message): string {
  return `${message.art}: ${message.text}`;
}

/**
 * A number as German text without rounding: 0.885 stays „0,885". `fmt()`
 * would write „0,89", and a list read back from that is a different list.
 */
export function countText(value: number): string {
  const plain = String(value);
  const text = /e/i.test(plain) ? value.toFixed(12).replace(/0+$/, '').replace(/\.$/, '') : plain;
  return text.replace('.', ',');
}

function cellText(value: CellValue | undefined): string {
  if (value == null) return '';
  return typeof value === 'number' ? countText(value) : value;
}

/** A converter's table onto the list port: headings with their unit, cells as text. */
export function tableToSource(table: ConvertedTable): SourceTable {
  return {
    header: table.spalten.map(headingOf),
    rows: table.zeilen.map((row) => table.spalten.map((column) => cellText(row[column.key]))),
    ...(table.zeilennummern ? { lines: [...table.zeilennummern] } : {}),
  };
}

/** A list from the port back into a converter's table; the unit comes from the heading only. */
export function sourceToTable(table: SourceTable, name: string): ConvertedTable {
  const used = new Set<string>();
  const columns = table.header.map((heading, index) => {
    const { label, einheit: unit } = unitFromHeading(heading);
    let key = columnKey(label, `spalte_${index + 1}`);
    while (used.has(key)) key = `${key}_${index + 1}`;
    used.add(key);
    return { key, label, ...(unit ? { einheit: unit } : {}) };
  });
  return {
    name,
    spalten: columns,
    zeilen: table.rows.map((row) =>
      Object.fromEntries(columns.map((column, index) => [column.key, cellValue(row[index] ?? '')])),
    ),
    hinweise: [],
    ...(table.lines ? { zeilennummern: [...table.lines] } : {}),
  };
}

function tablePayload(table: ConvertedTable, file: string, report: readonly Message[]): ListPayload {
  return {
    kind: 'table',
    table: tableToSource(table),
    note: `${table.name} aus ${file} · ${table.zeilen.length} Zeilen`,
    ...(report.length > 0 ? { hinweise: report.map(messageText) } : {}),
  };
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
