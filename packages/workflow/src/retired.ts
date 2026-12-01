import type { BlockDefinition, BlockPhase } from './catalogue.js';
import { blockById } from './catalogue.js';
import { allBlocks } from './nesting.js';
import type { Workflow } from './workflow.js';
import { WORKFLOW_KINDS, type WorkflowKind, type WorkflowKindDefinition, workflowKindOf } from './workflow-kinds.js';

/**
 * Retired Bausteine and workflow kinds.
 *
 * Retired means: no longer offered and not in a new project. A project that has one keeps it, and
 * it runs exactly as before — the mark changes no stored value and no run. Every list that offers
 * blocks or kinds asks `blockOffered` / `kindOffered`; every path that adds a new instance asks
 * `retiredRefusal` / `kindRetiredRefusal` and shows the reason it returns. Unlike `replacedBy`
 * there is no successor block: the work moved into the configuration of services or is a normal
 * position.
 */

/** What retires a block or a kind: the reason in plain German, as the planner reads it. */
export interface Retirement {
  reason: string;
}

/** The words the screens write beside a retired block or kind (a sign and a word, never colour alone). */
export const RETIRED_WORD = 'wird nicht mehr angeboten';

/** Is this block offered (in the Übersicht, the add dialog, the palettes, the create dialog)? */
export function blockOffered(def: { retired?: Retirement | undefined }): boolean {
  return def.retired === undefined;
}

/** The retirement of the block `definition` (a catalogue id), or null when it is offered or unknown. */
export function blockRetirement(definition: string): Retirement | null {
  return blockById(definition)?.retired ?? null;
}

/**
 * Why a new block of `definition` cannot be added, in German, or null when it may be. Asked by every
 * path that adds a new instance (store, Baukasten, create dialog). A block already in the graph is
 * not added, so it keeps running.
 */
export function retiredRefusal(definition: string | Pick<BlockDefinition, 'name' | 'retired'>): string | null {
  const def = typeof definition === 'string' ? blockById(definition) : definition;
  if (!def?.retired) return null;
  return `„${def.name}“ ${RETIRED_WORD}: ${def.retired.reason}`;
}

/** Is this workflow kind offered (the dialog „+ Workflow“, a new project)? */
export function kindOffered(def: Pick<WorkflowKindDefinition, 'retired'>): boolean {
  return def.retired === undefined;
}

/** The kinds the dialog „+ Workflow“ offers, in their order. */
export function offeredWorkflowKinds(): WorkflowKindDefinition[] {
  return WORKFLOW_KINDS.filter(kindOffered);
}

/** Why a new Workflow node of `kind` cannot be added, in German, or null when it may be. */
export function kindRetiredRefusal(kind: WorkflowKind): string | null {
  const def = WORKFLOW_KINDS.find((k) => k.kind === kind);
  if (!def?.retired) return null;
  return `„${def.label}“ ${RETIRED_WORD}: ${def.retired.reason}`;
}

/**
 * Does the graph hold, on any level, a block of a catalogue phase (`uebergeordnet`), or a Workflow
 * node of `kind`? The pages and Fahrplan steps of a retired phase stand only where it does.
 */
export function graphHasPhase(workflow: Workflow, phase: BlockPhase, kind?: WorkflowKind): boolean {
  return allBlocks(workflow).some(
    (f) => blockById(f.block.definition)?.phase === phase || (kind !== undefined && workflowKindOf(f.block) === kind),
  );
}
