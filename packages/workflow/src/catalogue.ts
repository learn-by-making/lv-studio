import { CATALOGUE_BLOCKS, WORKFLOW_NODES, workflowNode } from './blocks/index.js';
import type { BlockRole, Family } from './families.js';
import { isWorkflowNodeId, type WorkflowNodeId } from './nodes.js';
import type { FilePort } from './ports.js';
import type { StationGroupOverride } from './station-group.js';
import { extraBlock } from './extra-blocks.js';
import { blockOffered } from './block-status.js';

/**
 * The Baukasten — the catalogue of building blocks a workflow is composed of.
 *
 * The product idea in one sentence: *was du nicht brauchst, bleibt weg*. So a
 * block is not a screen and not a "module" in the navigation; it is a thing
 * with inputs and outputs that the planner plugs into a chain. The surface
 * trades generator is one block, a room list is another, a check is another.
 *
 * Availability is part of the data, not a separate list. A planned block is in
 * the catalogue, visible and describable, and says plainly that it cannot run
 * yet — which is better than hiding it and better than pretending.
 */

/**
 * What flows along a connection. Two blocks fit when an output meets an input of the same kind.
 *
 * Every table is one kind, the Datenart Liste (`list`, KA2): a room list, a door list, a
 * Kostenberechnung and a list of Leitfabrikate travel alike, each with its Listenart, and a
 * consumer reads the standard columns of the kind it needs and reports what is missing (`Liste`
 * in `@lv-studio/wandler`). Each kind belongs to one family (`PORT_FAMILY` in `ports.ts`).
 */
export type PortKind =
  /**
   * A Liste: rows with named columns plus its Listenart (Räume, Türen, Bauteile, Produkte, Kosten,
   * Termine, andere): a room list, a door list, a Kostenberechnung, IFC elements, a spreadsheet.
   */
  | 'list'
  /** LV positions with their sources and calculation path. */
  | 'positions'
  /**
   * A complete bill of quantities, titles and all. A GAEB file loaded at IN is an LV too (KA3: the
   * kinds `gaeb` and `lv` became one): the LV as read, carrying its file for a block that reads GAEB.
   */
  | 'lv'
  /** Free text blocks: preliminary notes, project description. */
  | 'text'
  /** Findings from a check, with severity and a place to jump to. */
  | 'findings'
  /** Prices per position: an estimate, offers. */
  | 'prices'
  /** What people wrote: PDF comments, open points, answers. */
  | 'notes'
  /** A building model (IFC), handed on from the block that holds it. Only on file ports. */
  | 'model'
  /**
   * A Dokument: every PDF, a plan as well as a printed LV, and the register of plans and documents
   * (KA3: the kinds `pdf` and `register` became one). The wire does not ask what the PDF is; the
   * Übersetzer that reads it says when it finds nothing that fits.
   */
  | 'pdf'
  /**
   * A schedule file (`bauablauf-plan/1`, a Bauzeitenplan as xlsx/csv), handed on from „Termine lesen"
   * to a block that reads a schedule (TRM). Only on file ports.
   */
  | 'termine';

export const PORT_KINDS: readonly PortKind[] = [
  'list',
  'positions',
  'lv',
  'text',
  'findings',
  'prices',
  'notes',
  'model',
  'pdf',
  'termine',
];

/**
 * The phase (Spur kind) a block usually sits in. The same twelve keys as
 * `PhaseKey` in `packages/stapel` (`ALL_PHASES`, in its order) — repeated here because stapel depends on
 * this package, not the other way round; a test in app-state keeps the two
 * lists equal.
 */
export type BlockPhase =
  /** The one LV track of a Gewerk (stapel `lv-erstellung`, `lvprojekt/4`); no block names it yet. */
  | 'lv-erstellung'
  | 'grundlagen'
  | 'produkte'
  | 'vorlagen'
  | 'mengen'
  | 'texte'
  | 'uebergeordnet'
  | 'export'
  | 'leselv'
  | 'vergabe'
  | 'bau'
  | 'offen';

export const BLOCK_PHASES: readonly BlockPhase[] = [
  'grundlagen',
  'lv-erstellung',
  'produkte',
  'vorlagen',
  'mengen',
  'texte',
  'uebergeordnet',
  'export',
  'leselv',
  'vergabe',
  'bau',
  'offen',
];

/**
 * Where a block stands. Only the helpers in `block-status.ts` and `retired.ts` read it; every
 * other place asks them (`isBuilt`, `inBeta`, `inPreparation`, `blockOffered`, `retiredRefusal`).
 * - `ready`: runs and is offered.
 * - `preparation` („in Vorbereitung“): runs; shown italic and grey, never offered for a new
 *   instance; a project that has one keeps it and it runs as before.
 * - `planned`: a description, no working code yet; it can be planned and wired, never run.
 * - `retired`: runs in a project that has it, offered nowhere; the reason is `retiredReason`.
 */
export type BlockStatus = 'ready' | 'preparation' | 'planned' | 'retired';

/**
 * The status and the retirement reason together, so the compiler refuses a retired block without
 * a reason and a reason on any other block.
 */
type BlockStatusFields =
  | {
      status: 'retired';
      /**
       * Why it is not offered, in German, with no successor block (`replacedBy` is for one
       * that has a successor): shown by `retiredRefusal` and `blockRetirement` in `retired.ts`.
       */
      retiredReason: string;
    }
  | { status: Exclude<BlockStatus, 'retired'>; retiredReason?: undefined };

/** `Id` is narrowed to a literal only for the shipped definitions (`defineBlock`); elsewhere it is any string. */
export type BlockDefinition<Id extends string = string> = BlockFields<Id> & BlockStatusFields;

/**
 * A block this build ships (`BLOCKS`, the Workflow nodes): its family, role and Kürzel are part of
 * its definition, so the compiler refuses a shipped block without them. An own block
 * (`eigen:<id>@<version>`) is a plain `BlockDefinition` and has none of them; its kind is read from
 * its ports (`overview.ts`), `classificationOf()` answers `null` for it and `blockCode()` takes its
 * Kürzel from its name.
 */
export type ShippedBlockDefinition<Id extends string = string> = BlockDefinition<Id> & ShippedFields;

interface ShippedFields {
  /**
   * The family by data structure, i.e. what the block gives out (rules in `families.ts`); `null` for
   * a Strukturbaustein (IN, OUT, Workflow) and an AI block, which belong to no family.
   */
  family: Family | null;
  /** The Art: Übersetzer, Hauptbaustein, Ausgabe, Ansicht or Strukturbaustein (`ROLE_NAME`). */
  role: BlockRole;
  /**
   * The block's own Kürzel: three characters (IN and OUT two and three), large in the middle of the
   * node and before its name in the create dialog. The family code (LIS …) is shared by many blocks
   * and says what kind of data, the Kürzel says which block. Only A–Z and 0–9, no umlauts: MFA, not
   * MFÄ. Eingang and Ausgang are IN and OUT. A Kürzel is never saved, only drawn. The compiler
   * demands one on every shipped block, a test keeps them unique and ASCII; read it with
   * `blockCode()`, which also answers for an own block.
   */
  code: string;
  /**
   * An Arbeitsbaustein: a main node where a person does not only confirm but works — several
   * inputs arrive, one sorts, adds by hand, compares, confirms, and the flow goes on. It carries a
   * mark in the graph and a double ring in the Fahrplan. The set is a proposal, to be confirmed; a
   * check that only asks for a confirmation is a Prüfpunkt (◆), not one of these. Only a block with
   * a page of its own is one: Listen → LV (LTL) is one; Übernehmen (UEB) becomes one
   * when it has its surface.
   */
  workBlock?: true;
  /**
   * The block holds exactly one file: loading another replaces it, whatever its name
   * (`blockFileLoad` in app-state). Such a block is **one source** for the Stände of its input
   * (gbn/19, `SourceRef` without `file`); every other block keeps one file per name, and each name
   * is a source of its own. Read it with `holdsOneFile()`, which answers `false` for an own block.
   */
  holdsOneFile?: true;
  /**
   * Where the rule of `station-group.ts` gives this block the wrong station group: the group (or
   * `null`: not a station) and why. A test refuses an override that equals the rule's answer.
   * `stationGroupOf()` reads it by id from the shipped definition, so a caller's copy of the
   * definition keeps it and an own block cannot claim one.
   */
  stationGroup?: StationGroupOverride;
  /**
   * The block's help text, in German (its tip in `@lv-studio/tipps` until that package went with
   * Stapel and Reiter, 08.12.2026). Derived from the catalogue's description but written as help: what the block
   * does, what it never does, and — for a block that cannot run — that it is „Vorschau“ or
   * „geplant“ and why. The compiler demands it on every block of the catalogue
   * (`CatalogueBlockDefinition`, also the replaced entries and the AI blocks); the Workflow node and
   * its IN are not in the catalogue and have none.
   */
  help?: BlockHelp;
}

/**
 * A block of the catalogue (`BLOCKS`): a shipped block with its help text, so the compiler refuses
 * a catalogue block without one. `defineBlock()` demands this shape.
 */
export type CatalogueBlockDefinition<Id extends string = string> = ShippedBlockDefinition<Id> & { help: BlockHelp };

/** A block's help text: a short line and a few sentences. */
export interface BlockHelp {
  /** ≤ 80 characters, shown on hover. */
  short: string;
  /** 2–4 sentences, shown in the popup and on the Hilfe page. */
  long: string;
}

interface BlockFields<Id extends string> {
  id: Id;
  name: string;
  /** One line, as it appears on the catalogue card. */
  description: string;
  inputs: PortKind[];
  outputs: PortKind[];
  /** A port's own name where the kind's name does not say it („LV-Teile“ on the LV block). */
  inputLabels?: Partial<Record<PortKind, string>>;
  outputLabels?: Partial<Record<PortKind, string>>;
  /** The block's own work chain, shown in its header when it is open. */
  steps?: string[];
  /** What the block brings along, for the catalogue detail panel. */
  contains?: string[];
  /** Where the block usually sits; absent for blocks used in several phases. */
  phase?: BlockPhase;
  /**
   * Files the block reads or writes at its edge (an IFC model, a GAEB file). A file port with a
   * `kind` is connectable: a wire of that kind feeds it, and without one the block reads
   * the file it holds. Without `kind` it is shown only.
   */
  files?: { inputs: FilePort[]; outputs: FilePort[] };
  /**
   * For an entry that stays only for saved workflows: the id of the block that
   * does its work. Such an entry is `planned` and says so.
   */
  replacedBy?: string;
}

/**
 * The id of a shipped catalogue block (`BLOCKS`), derived from the definitions. A table keyed by it
 * is checked by the compiler: a misspelt key is an error, and a `Record<BlockId, …>` misses none.
 * A stored `BlockInstance.definition` stays a string: a project can name an own block or a block
 * this build does not know. The Workflow node and its IN are not in `BLOCKS` (`WorkflowNodeId`).
 */
export type BlockId = (typeof CATALOGUE_BLOCKS)[number]['id'];

/**
 * The catalogue.
 *
 * Every block that is not `planned` has code behind it that runs today. Everything
 * else is in here so the shape of the kit is visible — and so a workflow that
 * references it can be drawn, saved and explained before it can be executed.
 */
export const BLOCKS: readonly CatalogueBlockDefinition[] = CATALOGUE_BLOCKS;

const BUILT_IN_IDS: ReadonlySet<string> = new Set(BLOCKS.map((block) => block.id));

/** Whether `id` (from stored data, any string) names a shipped catalogue block. */
export function isBuiltInBlockId(id: string): id is BlockId {
  return BUILT_IN_IDS.has(id);
}

/** The shipped blocks with the Workflow node and its IN, which `BLOCKS` leaves out. A Map, so `constructor` finds nothing. */
const SHIPPED: ReadonlyMap<string, ShippedBlockDefinition> = new Map(
  [...BLOCKS, ...WORKFLOW_NODES].map((block) => [block.id, block]),
);

/** The shipped definition for an id from stored data; `undefined` for an own or unknown block. */
export function shippedBlock(id: string): ShippedBlockDefinition | undefined {
  return SHIPPED.get(id);
}

/**
 * Whether a block (by its definition id from stored data) holds exactly one file (`holdsOneFile` on
 * its definition); `false` for an own or unknown block, which keeps one file per name.
 */
export function holdsOneFile(definitionId: string): boolean {
  return shippedBlock(definitionId)?.holdsOneFile === true;
}

/**
 * The entry of a table keyed by shipped block ids, for an id from stored data. An own or unknown
 * block has none, and neither has a name an object inherits (`constructor`).
 */
export function blockEntry<V>(table: Readonly<Partial<Record<BlockId | WorkflowNodeId, V>>>, id: string): V | undefined {
  return isBuiltInBlockId(id) || isWorkflowNodeId(id) ? table[id] : undefined;
}

/** The catalogue grouped by phase, in phase order; blocks without one under `null`. */
export function blocksByPhase(): { phase: BlockPhase | null; blocks: BlockDefinition[] }[] {
  const groups: { phase: BlockPhase | null; blocks: BlockDefinition[] }[] = BLOCK_PHASES.map(
    (phase) => ({ phase, blocks: BLOCKS.filter((block) => block.phase === phase) }),
  ).filter((group) => group.blocks.length > 0);
  const without = BLOCKS.filter((block) => block.phase === undefined);
  return without.length > 0 ? [...groups, { phase: null, blocks: without }] : groups;
}

export function blockById(id: string): BlockDefinition | undefined {
  return BLOCKS.find((block) => block.id === id) ?? workflowNode(id) ?? extraBlock(id);
}

/** Free-text search over name, description and contents, optionally within one family; only offered blocks. */
export function searchBlocks(query: string, family?: Family | 'alle'): BlockDefinition[] {
  const needle = query.trim().toLowerCase();
  return BLOCKS.filter((block) => {
    if (!blockOffered(block)) return false;
    if (family && family !== 'alle' && block.family !== family) return false;
    if (needle === '') return true;
    return (
      block.name.toLowerCase().includes(needle) ||
      block.description.toLowerCase().includes(needle) ||
      (block.contains ?? []).some((line) => line.toLowerCase().includes(needle))
    );
  });
}
