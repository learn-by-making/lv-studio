import type { SlotSourceKind } from '@lv-studio/lv-model';
import type { ProjectInfo } from '@lv-studio/projekt';
import type { TextBlock as NoteBlock } from '@lv-studio/vorbemerkungen';
import type { BlockId, BlockRunner, WorkflowKind } from '@lv-studio/workflow';
import type { RunnerContext } from '../runners.js';

/**
 * What the app does with a built-in block, beside its definition in the engine
 * (`packages/workflow/src/blocks/<id>.ts`). One record per block, in a file named by its id; a
 * field left out means the block takes the general path.
 */
export interface BlockBehaviour {
  /**
   * The workflow kind the block goes into in the LV track's graph, for a block no template of a
   * workflow kind holds, by the workflow Fassung 2 draws it in. Without it the block goes where its
   * template is (`templateKindOf`), else where its catalogue phase went (`OLD_LV_KINDS`), else into
   * Mengen (`kindForBlock`).
   */
  readonly kind?: WorkflowKind;
  /**
   * The blocks the module block takes its input from, when the app lays it into a chain by itself
   * (`blockInsert`): the module blocks carry tagged payloads that only some blocks read.
   * Not a connection rule — only `blockInsert` reads it, to name the preferred neighbours it wires
   * automatically, and every such wire still goes through `connect()`, which asks
   * `connectionProblem()` first. Present (also with `wireTo`, even empty) means: wire to these
   * neighbours and to nothing else, no generic feeder.
   */
  readonly wireFrom?: readonly BlockId[];
  /**
   * The blocks the module block's output goes to, read like `wireFrom`. An empty list is not the
   * same as none: it lays the block in unwired instead of by its ports.
   */
  readonly wireTo?: readonly BlockId[];
  /**
   * The slot of the project the block reads (`sourcesLoaded` in stack-store.ts, the runners): the
   * room list, the door list, the fixtures and the IFC model (the free list of „Listen → LV“ until
   * KA6, the Mengenfächer's component list until B5.24). Every other block reads no slot.
   */
  readonly slot?: SlotSourceKind;
  /**
   * The step of the LV track's Fahrplan (its facts: positions, prices, Kostenabgleich) whose state
   * and count a station of the same task takes over (`nodeStations`): an LVZ says „12 Pos.“ like
   * the step Mengen.
   */
  readonly step?: string;
  /**
   * Whether the block applies the project's rule values (`settings.rules`), so an open rule value
   * is a task at it. The Mengencheck's thresholds do not count: they have no way to be confirmed,
   * so a task to confirm them could never go.
   */
  readonly appliesRuleValues?: boolean;
  /**
   * Whether the block is one of the Übergeordnete Positionen, whose inputs `overarchingInputsSet`
   * keeps in its config.
   */
  readonly takesOverarchingInputs?: boolean;
  /**
   * What the block does when the workflow runs: given the inputs that reached it, the values it
   * hands on. Built over the run's context once per run by `buildRunners` (runners.ts), which
   * `runWorkflow` calls on the one execution path from the sources to an LV. A built-in block
   * without a runner here can be drawn and wired, not run (only own blocks run without a record).
   */
  readonly runner?: (context: RunnerContext) => BlockRunner;
  /**
   * The source of a Hauptbaustein of texts (NE12.5: Vorbemerkungen, Projektbeschreibung): the text it holds
   * until the planner writes there, from the project (the Vorbemerkungen's blocks, the Projektangaben). Its
   * page shows the text in the text editor; what she writes is kept by report id and a run never overwrites
   * it (`carryBlockText` in core). Absent: the block holds no text of its own.
   */
  readonly textSource?: (input: { notes: readonly NoteBlock[]; info: ProjectInfo }) => string;
  /**
   * The Gewerke the block calculates by (grilling 7 Dec 2026, Q18: a Gewerk is a property of the Übersetzer),
   * by name, as „Eigenschaften“ offers them for its property „Gewerk“ (config `gewerk`; NE16.10). The delivered
   * ones only; own Gewerke are not built yet. Absent: the block has no Gewerk.
   */
  readonly gewerke?: () => readonly string[];
}

/** A behaviour record with the id of the block it belongs to, so the index can check its key. */
export interface DefinedBehaviour<Id extends BlockId = BlockId> extends BlockBehaviour {
  readonly id: Id;
}

/** The behaviour of the built-in block `id`. The type parameter keeps the literal id. */
export function defineBehaviour<Id extends BlockId>(
  id: Id,
  behaviour: BlockBehaviour,
): DefinedBehaviour<Id> {
  return { id, ...behaviour };
}
